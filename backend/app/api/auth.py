import secrets
import time
import uuid
from datetime import timedelta
from typing import Dict, Any

from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.db.models import User
from app.schemas.auth import (
    LoginRequest,
    DoctorRegisterRequest,
    MFAVerifyRequest,
    MFAToggleRequest,
    ForgotPasswordRequest,
    ResetPasswordRequest,
    TokenResponse,
    UserResponse,
    RefreshTokenRequest,
)
from app.core.security import (
    verify_password,
    get_password_hash,
    create_access_token,
    create_refresh_token,
    rotate_refresh_token,
    check_account_lockout,
    record_failed_login,
    record_successful_login,
    check_rate_limit,
    get_current_user,
    oauth2_scheme,
    revoke_token_jti,
    ACTIVE_REFRESH_TOKENS,
    record_audit,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])

_MFA_CHALLENGES: Dict[str, Dict[str, Any]] = {}
_RESET_TOKENS: Dict[str, Dict[str, Any]] = {}
_NON_PROD_ENVS = ("development", "dev", "local", "test", "testing")


def _is_non_prod() -> bool:
    return (settings.ENVIRONMENT or "development").lower().strip() in _NON_PROD_ENVS


def _prune_ephemeral(store: Dict[str, Dict[str, Any]]) -> None:
    now = time.time()
    expired = [k for k, v in store.items() if v.get("expires_at", 0) <= now]
    for k in expired:
        store.pop(k, None)


def _issue_session(user: User, remember_me: bool = False) -> tuple[str, str]:
    access_ttl = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    refresh_ttl = timedelta(days=30) if remember_me else timedelta(minutes=settings.REFRESH_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(data={"sub": str(user.id), "role": user.role}, expires_delta=access_ttl)
    refresh_token = create_refresh_token(data={"sub": str(user.id), "role": user.role}, expires_delta=refresh_ttl)
    return access_token, refresh_token


@router.post("/login", response_model=TokenResponse)
def login(
    login_data: LoginRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    ip = request.client.host if request.client else "127.0.0.1"
    check_rate_limit(f"login:{ip}", max_requests=10, window_seconds=60)
    check_account_lockout(login_data.email)

    user = db.query(User).filter(User.email == login_data.email).first()
    if not user or not verify_password(login_data.password, user.hashed_password):
        record_failed_login(login_data.email)
        record_audit(
            db=db,
            user=None,
            action="LOGIN_FAILED",
            resource_type="USER",
            resource_id=login_data.email,
            request=request,
            details={"reason": "Invalid credentials"}
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Inactive user account"
        )

    if user.role == "doctor" and user.approval_status != "approved":
        record_audit(
            db=db,
            user=user,
            action="LOGIN_BLOCKED_UNAPPROVED",
            resource_type="USER",
            resource_id=str(user.id),
            request=request,
            details={"approval_status": user.approval_status}
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Doctor account status is '{user.approval_status}'. Administrator approval is required before signing in."
        )

    record_successful_login(login_data.email)

    # Optional MFA / OTP step when enabled on account
    if user.mfa_enabled:
        _prune_ephemeral(_MFA_CHALLENGES)
        challenge_id = str(uuid.uuid4())
        otp_code = f"{secrets.randbelow(900000) + 100000}"
        _MFA_CHALLENGES[challenge_id] = {
            "user_id": str(user.id),
            "code": otp_code,
            "remember_me": login_data.remember_me,
            "attempts": 0,
            "expires_at": time.time() + 300,
        }
        record_audit(
            db=db,
            user=user,
            action="MFA_CHALLENGE_ISSUED",
            resource_type="USER",
            resource_id=str(user.id),
            request=request,
            details={"email": user.email, "role": user.role}
        )
        return TokenResponse(
            access_token="",
            token_type="bearer",
            user=UserResponse.model_validate(user),
            mfa_required=True,
            mfa_challenge_id=challenge_id,
            dev_otp_hint=otp_code if _is_non_prod() else None,
        )

    access_token, refresh_token = _issue_session(user, remember_me=login_data.remember_me)

    record_audit(
        db=db,
        user=user,
        action="LOGIN_SUCCESS",
        resource_type="USER",
        resource_id=str(user.id),
        request=request,
        details={"email": user.email, "role": user.role, "remember_me": login_data.remember_me}
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        refresh_token=refresh_token,
        user=UserResponse.model_validate(user)
    )


@router.post("/mfa/verify", response_model=TokenResponse)
def verify_mfa(
    payload: MFAVerifyRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    _prune_ephemeral(_MFA_CHALLENGES)
    challenge = _MFA_CHALLENGES.get(payload.challenge_id)
    if not challenge:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="MFA challenge expired or invalid. Please sign in again."
        )

    challenge["attempts"] = challenge.get("attempts", 0) + 1
    if challenge["attempts"] > 5:
        _MFA_CHALLENGES.pop(payload.challenge_id, None)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many invalid OTP attempts. Please sign in again."
        )

    if not secrets.compare_digest(challenge["code"], payload.code.strip()):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid verification code."
        )

    _MFA_CHALLENGES.pop(payload.challenge_id, None)
    user = db.query(User).filter(User.id == uuid.UUID(challenge["user_id"]), User.is_active == True).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account no longer active.")

    access_token, refresh_token = _issue_session(user, remember_me=bool(challenge.get("remember_me")))
    record_audit(
        db=db,
        user=user,
        action="MFA_LOGIN_SUCCESS",
        resource_type="USER",
        resource_id=str(user.id),
        request=request,
        details={"email": user.email, "role": user.role}
    )
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        refresh_token=refresh_token,
        user=UserResponse.model_validate(user)
    )


@router.post("/mfa/toggle", response_model=UserResponse)
def toggle_mfa(
    payload: MFAToggleRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    current_user.mfa_enabled = payload.enabled
    db.commit()
    db.refresh(current_user)
    record_audit(
        db=db,
        user=current_user,
        action="MFA_SETTINGS_UPDATED",
        resource_type="USER",
        resource_id=str(current_user.id),
        request=request,
        details={"mfa_enabled": payload.enabled}
    )
    return UserResponse.model_validate(current_user)


@router.post("/register-doctor", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register_doctor(
    payload: DoctorRegisterRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    """Doctor onboarding request. Account stays 'pending' until approved by an administrator."""
    ip = request.client.host if request.client else "127.0.0.1"
    check_rate_limit(f"register_doctor:{ip}", max_requests=10, window_seconds=300)

    clean_email = payload.email.strip().lower()
    if "@" not in clean_email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid email address.")

    existing = db.query(User).filter(User.email.ilike(clean_email)).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    new_doc = User(
        id=uuid.uuid4(),
        email=clean_email,
        hashed_password=get_password_hash(payload.password),
        full_name=payload.full_name.strip(),
        role="doctor",
        license_number=payload.license_number.strip(),
        is_active=True,
        is_verified=False,
        approval_status="pending",
        mfa_enabled=False,
        can_access_clinical_records=False,
    )
    db.add(new_doc)
    db.commit()
    db.refresh(new_doc)

    record_audit(
        db=db,
        user=None,
        action="DOCTOR_REGISTRATION_REQUESTED",
        resource_type="USER",
        resource_id=str(new_doc.id),
        request=request,
        details={"email": clean_email, "license_number": new_doc.license_number}
    )
    return UserResponse.model_validate(new_doc)


@router.post("/forgot-password")
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    """Non-enumerating password reset request. Dev/test environments return a hint token for testing."""
    ip = request.client.host if request.client else "127.0.0.1"
    check_rate_limit(f"forgot_pw:{ip}", max_requests=10, window_seconds=300)

    _prune_ephemeral(_RESET_TOKENS)
    clean_email = payload.email.strip().lower()
    user = db.query(User).filter(User.email.ilike(clean_email), User.is_active == True).first()

    dev_token = None
    if user:
        token = secrets.token_urlsafe(24)
        _RESET_TOKENS[token] = {
            "user_id": str(user.id),
            "expires_at": time.time() + 900,
        }
        record_audit(
            db=db,
            user=None,
            action="PASSWORD_RESET_REQUESTED",
            resource_type="USER",
            resource_id=str(user.id),
            request=request,
            details={"email": clean_email}
        )
        if _is_non_prod():
            dev_token = token

    resp = {
        "message": "If an account matches that email, password reset instructions have been issued."
    }
    if dev_token:
        resp["dev_reset_token"] = dev_token
    return resp


@router.post("/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    _prune_ephemeral(_RESET_TOKENS)
    entry = _RESET_TOKENS.pop(payload.token, None)
    if not entry:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reset token is invalid or expired."
        )

    user = db.query(User).filter(User.id == uuid.UUID(entry["user_id"]), User.is_active == True).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    user.hashed_password = get_password_hash(payload.new_password)
    db.commit()
    record_audit(
        db=db,
        user=user,
        action="PASSWORD_RESET_COMPLETED",
        resource_type="USER",
        resource_id=str(user.id),
        request=request,
        details={"email": user.email}
    )
    return {"message": "Password has been reset successfully. You can now sign in."}


@router.post("/refresh", response_model=TokenResponse)
def refresh_token(
    refresh_data: RefreshTokenRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    new_access, new_refresh, user = rotate_refresh_token(refresh_data.refresh_token, db)
    record_audit(
        db=db,
        user=user,
        action="TOKEN_ROTATED",
        resource_type="USER",
        resource_id=str(user.id),
        request=request,
        details={"email": user.email}
    )
    return TokenResponse(
        access_token=new_access,
        token_type="bearer",
        refresh_token=new_refresh,
        user=UserResponse.model_validate(user)
    )


@router.get("/me", response_model=UserResponse)
def get_current_user_profile(
    current_user: User = Depends(get_current_user)
):
    return UserResponse.model_validate(current_user)


@router.post("/logout")
def logout_session(
    request: Request,
    token: str = Depends(oauth2_scheme),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    refresh_token: str | None = None,
):
    """Revokes the active access token (and optional refresh token) server-side."""
    from jose import jwt, JWTError

    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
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

    record_audit(
        db=db,
        user=current_user,
        action="LOGOUT",
        resource_type="USER",
        resource_id=str(current_user.id),
        request=request,
        details={"email": current_user.email, "role": current_user.role},
    )
    return {"message": "Signed out and session token revoked."}
