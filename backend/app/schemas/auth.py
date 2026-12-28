import uuid
from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class LoginRequest(BaseModel):
    email: str
    password: str
    remember_me: bool = False


class DoctorRegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=255)
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    license_number: str = Field(..., min_length=3, max_length=100)


class MFAVerifyRequest(BaseModel):
    challenge_id: str
    code: str = Field(..., min_length=6, max_length=6)


class MFAToggleRequest(BaseModel):
    enabled: bool


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=10)
    new_password: str = Field(..., min_length=8, max_length=128)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    full_name: str
    role: str
    license_number: Optional[str] = None
    is_active: bool
    is_verified: bool = True
    approval_status: str = "approved"
    mfa_enabled: bool = False
    can_access_clinical_records: bool = False
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str = ""
    token_type: str = "bearer"
    refresh_token: Optional[str] = None
    user: UserResponse
    mfa_required: bool = False
    mfa_challenge_id: Optional[str] = None
    dev_otp_hint: Optional[str] = None


class RefreshTokenRequest(BaseModel):
    refresh_token: str
