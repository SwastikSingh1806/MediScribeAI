"""
Centralized Authentication Service for MediScribe AI.

Serves all three separate login interfaces (Doctor, Patient, Administrator) from a
single, auditable, maintainable authentication core:
- Unified bcrypt password verification & hashing
- Unified TTL-bounded MFA/OTP challenge store
- Unified non-enumerating password reset token store (scoped by subject_type)
- Unified JWT issuance ('access' for staff, 'patient_access' for patients) with jti
- Unified server-side session revocation on logout
- Unified rate limiting, lockout, and immutable audit logging
"""

import secrets
import time
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Optional, Tuple

from fastapi import HTTPException, Request, status
from jose import JWTError, jwt
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    ACTIVE_REFRESH_TOKENS,
    check_account_lockout,
    check_rate_limit,
    create_access_token,
    create_refresh_token,
    is_token_jti_revoked,
    record_audit,
    record_failed_login,
    record_successful_login,
    revoke_token_jti,
    verify_password,
)
from app.db.models import Patient, User

_NON_PROD_ENVS = ("development", "dev", "local", "test", "testing")
_MFA_CHALLENGES: Dict[str, Dict[str, Any]] = {}
_RESET_TOKENS: Dict[str, Dict[str, Any]] = {}
_MAX_EPHEMERAL_KEYS = 1024


def is_non_prod() -> bool:
    return (settings.ENVIRONMENT or "development").lower().strip() in _NON_PROD_ENVS


def _prune_ephemeral(store: Dict[str, Dict[str, Any]], now: Optional[float] = None) -> None:
    now = time.time() if now is None else now
    expired = [k for k, v in store.items() if v.get("expires_at", 0) <= now]
    for k in expired:
        store.pop(k, None)


def _client_ip(request: Optional[Request]) -> str:
    return request.client.host if request and request.client else "127.0.0.1"


# ------------------------------------------------------------------
# Token Issuance & Revocation (Single Source of Truth)
# ------------------------------------------------------------------

def issue_staff_session(user: User, remember_me: bool = False) -> Tuple[str, str]:
    access_ttl = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    refresh_ttl = timedelta(days=30) if remember_me else timedelta(minutes=settings.REFRESH_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(data={"sub": str(user.id), "role": user.role}, expires_delta=access_ttl)
    refresh_token = create_refresh_token(data={"sub": str(user.id), "role": user.role}, expires_delta=refresh_ttl)
    return access_token, refresh_token


def issue_patient_session(patient: Patient, remember_me: bool = False) -> str:
    ttl = timedelta(days=30) if remember_me else timedelta(hours=24)
    expire = datetime.now(timezone.utc) + ttl
    payload = {
        "sub": str(patient.id),
        "role": "patient",
        "patient_id": str(patient.id),
        "mrn": patient.mrn,
        "full_name": f"{patient.first_name} {patient.last_name}",
        "exp": expire,
        "jti": str(uuid.uuid4()),
        "type": "patient_access",
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def revoke_session_tokens(access_token: str, refresh_token: Optional[str] = None) -> None:
    try:
        payload = jwt.decode(access_token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        revoke_token_jti(payload.get("jti"), payload.get("exp"))
    except JWTError:
        pass

    if refresh_token:
        try:
            r_payload = jwt.decode(refresh_token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
            r_jti = r_payload.get("jti")
            if r_jti:
                ACTIVE_REFRESH_TOKENS.discard(r_jti)
        except JWTError:
            pass


def decode_and_verify_token(token: str) -> Dict[str, Any]:
    """Decodes HS256 JWT and verifies it has not been revoked server-side."""
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if is_token_jti_revoked(payload.get("jti")):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session token has been revoked",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return payload


# ------------------------------------------------------------------
# Unified MFA / OTP Challenge Management
# ------------------------------------------------------------------

def issue_mfa_challenge(user: User, remember_me: bool = False) -> Tuple[str, Optional[str]]:
    now = time.time()
    _prune_ephemeral(_MFA_CHALLENGES, now)
    if len(_MFA_CHALLENGES) >= _MAX_EPHEMERAL_KEYS:
        _prune_ephemeral(_MFA_CHALLENGES, now)

    challenge_id = str(uuid.uuid4())
    otp_code = f"{secrets.randbelow(900000) + 100000}"
    _MFA_CHALLENGES[challenge_id] = {
        "user_id": str(user.id),
        "code": otp_code,
        "remember_me": remember_me,
        "attempts": 0,
        "expires_at": now + 300,
    }
    return challenge_id, (otp_code if is_non_prod() else None)


def verify_mfa_challenge(challenge_id: str, code: str, db: Session) -> Tuple[User, bool]:
    _prune_ephemeral(_MFA_CHALLENGES)
    challenge = _MFA_CHALLENGES.get(challenge_id)
    if not challenge:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="MFA challenge expired or invalid. Please sign in again.",
        )

    challenge["attempts"] = challenge.get("attempts", 0) + 1
    if challenge["attempts"] > 5:
        _MFA_CHALLENGES.pop(challenge_id, None)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many invalid OTP attempts. Please sign in again.",
        )

    if not secrets.compare_digest(challenge["code"], code.strip()):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid verification code.",
        )

    _MFA_CHALLENGES.pop(challenge_id, None)
    user = db.query(User).filter(User.id == uuid.UUID(challenge["user_id"]), User.is_active == True).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account no longer active.")
    return user, bool(challenge.get("remember_me"))


# ------------------------------------------------------------------
# Unified Password Reset Management (Staff + Patients)
# ------------------------------------------------------------------

def issue_password_reset_token(subject_type: str, subject_id: str, ttl_seconds: int = 900) -> Optional[str]:
    """Issues a single-use password reset token scoped to ('user' | 'patient')."""
    now = time.time()
    _prune_ephemeral(_RESET_TOKENS, now)
    token = secrets.token_urlsafe(24)
    _RESET_TOKENS[token] = {
        "subject_type": subject_type,
        "subject_id": subject_id,
        "expires_at": now + ttl_seconds,
    }
    return token if is_non_prod() else None


def consume_password_reset_token(token: str, expected_subject_type: str) -> str:
    """Atomically consumes a reset token only when expiry and subject_type match."""
    now = time.time()
    _prune_ephemeral(_RESET_TOKENS, now)
    entry = _RESET_TOKENS.get(token)
    if not entry or entry.get("expires_at", 0) <= now or entry.get("subject_type") != expected_subject_type:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reset token is invalid or expired.",
        )
    _RESET_TOKENS.pop(token, None)
    return entry["subject_id"]


# ------------------------------------------------------------------
# Unified Authentication Flows (Called by Separate Portal Endpoints)
# ------------------------------------------------------------------

def authenticate_staff(
    db: Session,
    email: str,
    password: str,
    remember_me: bool = False,
    request: Optional[Request] = None,
) -> Dict[str, Any]:
    """Centralized login handler for Doctor and Administrator accounts."""
    ip = _client_ip(request)
    check_rate_limit(f"login:{ip}", max_requests=10, window_seconds=60)
    check_account_lockout(email)

    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(password, user.hashed_password):
        record_failed_login(email)
        record_audit(
            db=db,
            user=None,
            action="LOGIN_FAILED",
            resource_type="USER",
            resource_id=email,
            request=request,
            details={"reason": "Invalid credentials"},
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Inactive user account",
        )

    if user.role == "doctor" and user.approval_status != "approved":
        record_audit(
            db=db,
            user=user,
            action="LOGIN_BLOCKED_UNAPPROVED",
            resource_type="USER",
            resource_id=str(user.id),
            request=request,
            details={"approval_status": user.approval_status},
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Doctor account status is '{user.approval_status}'. Administrator approval is required before signing in.",
        )

    record_successful_login(email)

    if user.mfa_enabled:
        challenge_id, dev_otp = issue_mfa_challenge(user, remember_me=remember_me)
        record_audit(
            db=db,
            user=user,
            action="MFA_CHALLENGE_ISSUED",
            resource_type="USER",
            resource_id=str(user.id),
            request=request,
            details={"email": user.email, "role": user.role},
        )
        return {
            "user": user,
            "mfa_required": True,
            "mfa_challenge_id": challenge_id,
            "dev_otp_hint": dev_otp,
            "access_token": "",
            "refresh_token": None,
        }

    access_token, refresh_token = issue_staff_session(user, remember_me=remember_me)
    record_audit(
        db=db,
        user=user,
        action="LOGIN_SUCCESS",
        resource_type="USER",
        resource_id=str(user.id),
        request=request,
        details={"email": user.email, "role": user.role, "remember_me": remember_me},
    )
    return {
        "user": user,
        "mfa_required": False,
        "mfa_challenge_id": None,
        "dev_otp_hint": None,
        "access_token": access_token,
        "refresh_token": refresh_token,
    }


def authenticate_patient_password(
    db: Session,
    identifier: str,
    password: str,
    remember_me: bool = False,
    request: Optional[Request] = None,
) -> Tuple[Patient, str]:
    """Centralized email/phone + password login handler for Patient accounts."""
    ip = _client_ip(request)
    check_rate_limit(f"patient_login:{ip}", max_requests=10, window_seconds=60)

    ident = identifier.strip()
    patient = db.query(Patient).filter(
        or_(Patient.email.ilike(ident), Patient.phone == ident)
    ).first()

    if not patient or not patient.hashed_password or not verify_password(password, patient.hashed_password):
        record_audit(
            db=db,
            user=None,
            action="PATIENT_LOGIN_FAILED",
            resource_type="PATIENT",
            resource_id=ident,
            request=request,
            details={"reason": "Invalid credentials"},
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email/phone or password.",
        )

    token = issue_patient_session(patient, remember_me=remember_me)
    record_audit(
        db=db,
        user=None,
        action="PATIENT_LOGIN_SUCCESS",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"patient_mrn": patient.mrn, "remember_me": remember_me},
    )
    return patient, token


def authenticate_patient_mrn(
    db: Session,
    mrn: str,
    date_of_birth_str: str,
    request: Optional[Request] = None,
) -> Tuple[Patient, str]:
    """Centralized MRN + required DOB login handler for Patient accounts."""
    ip = _client_ip(request)
    check_rate_limit(f"portal_login:{ip}", max_requests=10, window_seconds=60)

    clean_mrn = mrn.strip()
    try:
        req_dob = date.fromisoformat(date_of_birth_str.strip())
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid date_of_birth format. Expected YYYY-MM-DD.",
        )

    patient = db.query(Patient).filter(Patient.mrn.ilike(clean_mrn)).first()
    if not patient or patient.date_of_birth != req_dob:
        record_audit(
            db=db,
            user=None,
            action="PORTAL_LOGIN_FAILED",
            resource_type="PATIENT",
            resource_id=clean_mrn,
            request=request,
            details={"reason": "Invalid MRN or date of birth"},
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid MRN or date of birth.",
        )

    token = issue_patient_session(patient, remember_me=False)
    record_audit(
        db=db,
        user=None,
        action="PORTAL_LOGIN_SUCCESS",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"patient_mrn": patient.mrn},
    )
    return patient, token
