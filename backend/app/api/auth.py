from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.db.models import User
from app.schemas.auth import LoginRequest, TokenResponse, UserResponse, RefreshTokenRequest
from app.core.security import (
    verify_password,
    create_access_token,
    create_refresh_token,
    rotate_refresh_token,
    check_account_lockout,
    record_failed_login,
    record_successful_login,
    check_rate_limit,
    get_current_user,
    record_audit
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/login", response_model=TokenResponse)
def login(
    login_data: LoginRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    # Stage H Security: Rate limit login attempts per IP
    ip = request.client.host if request.client else "127.0.0.1"
    check_rate_limit(f"login:{ip}", max_requests=10, window_seconds=60)

    # Stage H Security: Account lockout check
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

    # Successful login: reset failed attempts
    record_successful_login(login_data.email)

    access_token = create_access_token(data={"sub": str(user.id), "role": user.role})
    refresh_token = create_refresh_token(data={"sub": str(user.id), "role": user.role})
    
    record_audit(
        db=db,
        user=user,
        action="LOGIN_SUCCESS",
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


@router.post("/refresh", response_model=TokenResponse)
def refresh_token(
    refresh_data: RefreshTokenRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    """
    Stage H: Refresh-token rotation.
    Validates the refresh token, revokes it, and issues a new access token and rotated refresh token.
    """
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
