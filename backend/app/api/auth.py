import uuid
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session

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
    get_password_hash,
    rotate_refresh_token,
    check_rate_limit,
    get_current_user,
    oauth2_scheme,
    record_audit,
)
from app.services.auth_service import (
    authenticate_staff,
    consume_password_reset_token,
    issue_password_reset_token,
    issue_staff_session,
    revoke_session_tokens,
    verify_mfa_challenge,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/login", response_model=TokenResponse)
def login(
    login_data: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    result = authenticate_staff(
        db=db,
        email=login_data.email,
        password=login_data.password,
        remember_me=login_data.remember_me,
        request=request,
    )
    return TokenResponse(
        access_token=result["access_token"],
        token_type="bearer",
        refresh_token=result["refresh_token"],
        user=UserResponse.model_validate(result["user"]),
        mfa_required=result["mfa_required"],
        mfa_challenge_id=result["mfa_challenge_id"],
        dev_otp_hint=result["dev_otp_hint"],
    )


@router.post("/mfa/verify", response_model=TokenResponse)
def verify_mfa(
    payload: MFAVerifyRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    user, remember_me = verify_mfa_challenge(payload.challenge_id, payload.code, db)
    access_token, refresh_token = issue_staff_session(user, remember_me=remember_me)
    record_audit(
        db=db,
        user=user,
        action="MFA_LOGIN_SUCCESS",
        resource_type="USER",
        resource_id=str(user.id),
        request=request,
        details={"email": user.email, "role": user.role},
    )
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        refresh_token=refresh_token,
        user=UserResponse.model_validate(user),
    )


@router.post("/mfa/toggle", response_model=UserResponse)
def toggle_mfa(
    payload: MFAToggleRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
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
        details={"mfa_enabled": payload.enabled},
    )
    return UserResponse.model_validate(current_user)


@router.post("/register-doctor", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register_doctor(
    payload: DoctorRegisterRequest,
    request: Request,
    db: Session = Depends(get_db),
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
        details={"email": clean_email, "license_number": new_doc.license_number},
    )
    return UserResponse.model_validate(new_doc)


@router.post("/forgot-password")
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Non-enumerating password reset request using centralized AuthService."""
    ip = request.client.host if request.client else "127.0.0.1"
    check_rate_limit(f"forgot_pw:{ip}", max_requests=10, window_seconds=300)

    clean_email = payload.email.strip().lower()
    user = db.query(User).filter(User.email.ilike(clean_email), User.is_active == True).first()

    dev_token = None
    if user:
        dev_token = issue_password_reset_token("user", str(user.id))
        record_audit(
            db=db,
            user=None,
            action="PASSWORD_RESET_REQUESTED",
            resource_type="USER",
            resource_id=str(user.id),
            request=request,
            details={"email": clean_email},
        )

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
    db: Session = Depends(get_db),
):
    subject_id = consume_password_reset_token(payload.token, expected_subject_type="user")
    user = db.query(User).filter(User.id == uuid.UUID(subject_id), User.is_active == True).first()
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
        details={"email": user.email},
    )
    return {"message": "Password has been reset successfully. You can now sign in."}


@router.post("/refresh", response_model=TokenResponse)
def refresh_token(
    refresh_data: RefreshTokenRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    new_access, new_refresh, user = rotate_refresh_token(refresh_data.refresh_token, db)
    record_audit(
        db=db,
        user=user,
        action="TOKEN_ROTATED",
        resource_type="USER",
        resource_id=str(user.id),
        request=request,
        details={"email": user.email},
    )
    return TokenResponse(
        access_token=new_access,
        token_type="bearer",
        refresh_token=new_refresh,
        user=UserResponse.model_validate(user),
    )


@router.get("/me", response_model=UserResponse)
def get_current_user_profile(
    current_user: User = Depends(get_current_user),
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
    """Revokes the active access token (and optional refresh token) via centralized AuthService."""
    revoke_session_tokens(token, refresh_token=refresh_token)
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
