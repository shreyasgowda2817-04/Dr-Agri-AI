from pydantic import BaseModel, EmailStr, Field, field_validator
from typing import Optional
from datetime import datetime, timezone
from app.models.mongo_models import UserRole

class UserBase(BaseModel):
    name: str = Field(..., min_length=2, max_length=50)
    email: EmailStr
    role: UserRole = Field(default=UserRole.FARMER)

    @field_validator("role", mode="before")
    @classmethod
    def normalize_role(cls, v):
        if isinstance(v, UserRole):
            return v
        if isinstance(v, str):
            v_upper = v.strip().upper()
            if v_upper in ["EXPERT", "AGRONOMY_EXPERT", "AGRONOMIST", "SPECIALIST"]:
                return UserRole.AGRONOMY_EXPERT
            if v_upper in ["ADMIN", "ADMINISTRATOR"]:
                return UserRole.ADMIN
            if v_upper in ["SUPER_ADMIN", "SUPERADMIN"]:
                return UserRole.SUPER_ADMIN
            if v_upper in ["FARMER", "USER"]:
                return UserRole.FARMER
            try:
                return UserRole(v_upper)
            except ValueError:
                return UserRole.FARMER
        return v
    phone: Optional[str] = None
    location: Optional[str] = None
    is_onboarded: bool = False
    district: Optional[str] = None
    village: Optional[str] = None
    preferred_language: str = "en-US"
    languages: Optional[str] = None
    avatar_url: Optional[str] = None
    farm_details: Optional[dict] = None
    notifications: Optional[dict] = None
    privacy_settings: Optional[dict] = None
    appearance: str = "system"
    is_active: bool = True

class UserCreate(UserBase):
    password: str = Field(..., min_length=8)
    email: Optional[EmailStr] = None
    accepted_terms: Optional[bool] = None

class UserInDB(UserBase):
    id: Optional[str] = Field(default=None)
    password_hash: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    model_config = {
        "from_attributes": True
    }

class UserResponse(UserBase):
    id: str
    email: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    tier: str = "basic"
    scan_count: int = 0
    subscription: Optional[dict] = None
    is_premium: bool = False
    is_guest: bool = False
    email_verified: bool = False
    two_factor_enabled: bool = False
    mfa_enrollment_required: bool = False
    backup_codes_remaining: int = 0
    last_login_at: Optional[datetime] = None
    
    model_config = {
        "from_attributes": True
    }
