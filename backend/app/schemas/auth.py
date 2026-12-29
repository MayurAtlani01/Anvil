from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class UserCreate(BaseModel):
    email: str
    password: str
    full_name: Optional[str] = ""


class UserLogin(BaseModel):
    email: str
    password: str
    platform: str = "website"
    device_info: Optional[str] = None


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    anvilId: str = Field(..., alias="anvil_id", serialization_alias="anvilId")
    email: str
    fullName: Optional[str] = Field("", alias="full_name", serialization_alias="fullName")
    isActive: bool = Field(True, alias="is_active", serialization_alias="isActive")
    emailVerified: bool = Field(False, alias="email_verified", serialization_alias="emailVerified")
    createdAt: datetime = Field(..., alias="created_at", serialization_alias="createdAt")


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse


class RefreshRequest(BaseModel):
    refresh_token: Optional[str] = None
    platform: str = "website"


class LogoutRequest(BaseModel):
    refresh_token: Optional[str] = None


class VerifyEmailRequest(BaseModel):
    token: str


class ResendVerificationRequest(BaseModel):
    email: str


class ForgotPasswordRequest(BaseModel):
    email: str


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str


class AuthorizeRequest(BaseModel):
    client_id: str
    redirect_uri: str
    code_challenge: str
    code_challenge_method: str = "S256"
    state: str


class AuthorizeResponse(BaseModel):
    code: str
    state: str
    redirect_uri: str


class TokenExchangeRequest(BaseModel):
    code: str
    code_verifier: str
    client_id: str
    redirect_uri: str


class OAuthCallbackRequest(BaseModel):
    code: str = Field(..., min_length=1, max_length=2048)
    state: str = Field(..., min_length=1, max_length=256)
    device_info: Optional[str] = None


class SessionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    platform: str
    device_info: Optional[str] = None
    created_at: datetime
    expires_at: datetime
    is_current: bool = False
