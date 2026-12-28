from datetime import datetime, timezone, timedelta
from typing import Optional, List
import uuid
import bcrypt
from fastapi import Depends, HTTPException, status, Request
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.db.models import User, AuditLog

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8")[:72],
            hashed_password.encode("utf-8")
        )
    except Exception:
        return False


def get_password_hash(password: str) -> str:
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(password.encode("utf-8")[:72], salt).decode("utf-8")


import hmac
import hashlib
import time

ACTIVE_REFRESH_TOKENS: set[str] = set()
REVOKED_ACCESS_TOKENS: dict[str, float] = {}
LOGIN_ATTEMPTS: dict[str, dict] = {}
RATE_LIMIT_BUCKETS: dict[str, list[float]] = {}
_MAX_IN_MEMORY_KEYS = 1024


def _prune_revoked_tokens(now: Optional[float] = None) -> int:
    now = time.time() if now is None else now
    expired = [jti for jti, exp in REVOKED_ACCESS_TOKENS.items() if exp <= now]
    for jti in expired:
        REVOKED_ACCESS_TOKENS.pop(jti, None)
    return len(expired)


def revoke_token_jti(jti: Optional[str], exp: Optional[float] = None) -> None:
    if not jti:
        return
    now = time.time()
    if len(REVOKED_ACCESS_TOKENS) >= _MAX_IN_MEMORY_KEYS:
        _prune_revoked_tokens(now)
    REVOKED_ACCESS_TOKENS[jti] = float(exp) if exp else (now + settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60)


def is_token_jti_revoked(jti: Optional[str]) -> bool:
    if not jti:
        return False
    exp = REVOKED_ACCESS_TOKENS.get(jti)
    if exp is None:
        return False
    if exp <= time.time():
        REVOKED_ACCESS_TOKENS.pop(jti, None)
        return False
    return True


def _prune_login_attempts(now: Optional[datetime] = None) -> int:
    """Remove expired lockouts and stale failed-login records to bound memory usage."""
    now = now or datetime.now(timezone.utc)
    ttl = timedelta(minutes=settings.ACCOUNT_LOCKOUT_MINUTES)
    stale_keys = []
    for key, record in LOGIN_ATTEMPTS.items():
        locked_until = record.get("locked_until")
        last_attempt = record.get("last_attempt")
        if locked_until and now >= locked_until:
            stale_keys.append(key)
        elif not locked_until and last_attempt and (now - last_attempt) >= ttl:
            stale_keys.append(key)
    for key in stale_keys:
        LOGIN_ATTEMPTS.pop(key, None)
    return len(stale_keys)


def _prune_rate_limit_buckets(now: Optional[float] = None, window_seconds: int = 60) -> int:
    """Remove rate-limit keys whose timestamps have all fallen outside the window."""
    now = time.time() if now is None else now
    cutoff = now - window_seconds
    stale_keys = []
    for key, timestamps in RATE_LIMIT_BUCKETS.items():
        active = [t for t in timestamps if t > cutoff]
        if active:
            RATE_LIMIT_BUCKETS[key] = active
        else:
            stale_keys.append(key)
    for key in stale_keys:
        RATE_LIMIT_BUCKETS.pop(key, None)
    return len(stale_keys)


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    now_utc = datetime.now(timezone.utc)
    if expires_delta:
        expire = now_utc + expires_delta
    else:
        expire = now_utc + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire, "jti": str(uuid.uuid4()), "type": "access"})
    return jwt.encode(to_encode, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def create_refresh_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    now_utc = datetime.now(timezone.utc)
    if expires_delta:
        expire = now_utc + expires_delta
    else:
        expire = now_utc + timedelta(minutes=settings.REFRESH_TOKEN_EXPIRE_MINUTES)
    jti = str(uuid.uuid4())
    to_encode.update({"exp": expire, "jti": jti, "type": "refresh"})
    ACTIVE_REFRESH_TOKENS.add(jti)
    return jwt.encode(to_encode, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def rotate_refresh_token(refresh_token: str, db: Session) -> tuple[str, str, User]:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired refresh token",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(refresh_token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        if payload.get("type") != "refresh":
            raise credentials_exception
        jti = payload.get("jti")
        if not jti or jti not in ACTIVE_REFRESH_TOKENS:
            raise credentials_exception
        user_id_str = payload.get("sub")
        if not user_id_str:
            raise credentials_exception
        user_id = uuid.UUID(user_id_str)
    except (JWTError, ValueError):
        raise credentials_exception

    user = db.query(User).filter(User.id == user_id, User.is_active == True).first()
    if not user:
        raise credentials_exception

    # Invalidate previous token
    ACTIVE_REFRESH_TOKENS.discard(jti)

    # Issue new token pair
    new_access_token = create_access_token(data={"sub": str(user.id), "role": user.role})
    new_refresh_token = create_refresh_token(data={"sub": str(user.id), "role": user.role})

    return new_access_token, new_refresh_token, user


def check_account_lockout(email: str):
    record = LOGIN_ATTEMPTS.get(email)
    if not record:
        return
    locked_until = record.get("locked_until")
    if locked_until:
        now = datetime.now(timezone.utc)
        if now < locked_until:
            remaining_mins = max(1, int((locked_until - now).total_seconds() / 60))
            raise HTTPException(
                status_code=status.HTTP_423_LOCKED,
                detail=f"Account locked due to multiple failed login attempts. Please retry after {remaining_mins} minute(s)."
            )
        else:
            # Lockout expired, reset attempts
            del LOGIN_ATTEMPTS[email]


def record_failed_login(email: str):
    now = datetime.now(timezone.utc)
    if len(LOGIN_ATTEMPTS) >= _MAX_IN_MEMORY_KEYS:
        _prune_login_attempts(now)
    record = LOGIN_ATTEMPTS.setdefault(email, {"failed_count": 0, "locked_until": None, "last_attempt": now})
    record["failed_count"] += 1
    record["last_attempt"] = now
    if record["failed_count"] >= settings.MAX_FAILED_LOGIN_ATTEMPTS:
        record["locked_until"] = now + timedelta(minutes=settings.ACCOUNT_LOCKOUT_MINUTES)


def record_successful_login(email: str):
    LOGIN_ATTEMPTS.pop(email, None)


def check_rate_limit(key: str, max_requests: int = 20, window_seconds: int = 60):
    now = time.time()
    if len(RATE_LIMIT_BUCKETS) >= _MAX_IN_MEMORY_KEYS:
        _prune_rate_limit_buckets(now, window_seconds)
    timestamps = RATE_LIMIT_BUCKETS.setdefault(key, [])
    # Remove timestamps older than window
    cutoff = now - window_seconds
    RATE_LIMIT_BUCKETS[key] = [t for t in timestamps if t > cutoff]
    if len(RATE_LIMIT_BUCKETS[key]) >= max_requests:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please wait before submitting more requests."
        )
    RATE_LIMIT_BUCKETS[key].append(now)


def generate_signed_file_token(storage_key: str, expires_in_seconds: int = 900) -> dict:
    expires_at = int(time.time()) + expires_in_seconds
    payload_str = f"{storage_key}:{expires_at}"
    sig = hmac.new(settings.FILE_SIGNING_SECRET.encode(), payload_str.encode(), hashlib.sha256).hexdigest()
    return {
        "storage_key": storage_key,
        "expires_at": expires_at,
        "signature": sig
    }


def verify_signed_file_token(storage_key: str, expires_at: int, signature: str) -> bool:
    if time.time() > expires_at:
        return False
    payload_str = f"{storage_key}:{expires_at}"
    expected_sig = hmac.new(settings.FILE_SIGNING_SECRET.encode(), payload_str.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected_sig, signature)


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db)
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        if payload.get("type") != "access":
            raise credentials_exception
        if is_token_jti_revoked(payload.get("jti")):
            raise credentials_exception
        user_id_str: str = payload.get("sub")
        if user_id_str is None:
            raise credentials_exception
        user_id = uuid.UUID(user_id_str)
    except (JWTError, ValueError):
        raise credentials_exception

    user = db.query(User).filter(User.id == user_id, User.is_active == True).first()
    if user is None:
        raise credentials_exception
    return user


def require_role(allowed_roles: List[str]):
    def role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied: Requires one of the following roles: {allowed_roles}"
            )
        return current_user
    return role_checker


def record_audit(
    db: Session,
    user: Optional[User],
    action: str,
    resource_type: str,
    resource_id: str,
    request: Optional[Request] = None,
    details: Optional[dict] = None
) -> AuditLog:
    ip_addr = request.client.host if request and request.client else "127.0.0.1"
    audit = AuditLog(
        id=uuid.uuid4(),
        user_id=user.id if user else None,
        action=action,
        resource_type=resource_type,
        resource_id=str(resource_id),
        ip_address=ip_addr,
        details_json=details or {},
        timestamp=datetime.now(timezone.utc)
    )
    db.add(audit)
    db.commit()
    return audit
