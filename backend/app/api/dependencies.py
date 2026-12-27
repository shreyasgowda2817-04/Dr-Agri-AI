from fastapi import Depends, HTTPException, status, Request
from fastapi.security import OAuth2PasswordBearer
import jwt
from pydantic import ValidationError
from pymongo.errors import PyMongoError
from typing import Optional, List

from app.core.config import settings
from app.core.database import get_mongo_db
from app.models.user import UserResponse
from app.models.mongo_models import UserRole
from app.core.security import ALGORITHM

oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_V1_STR}/auth/login"
)

_ROLE_ALIASES = {
    "EXPERT": UserRole.AGRONOMY_EXPERT.value,
    "AGRONOMY_EXPERT": UserRole.AGRONOMY_EXPERT.value,
    "AGRONOMIST": UserRole.AGRONOMY_EXPERT.value,
    "SPECIALIST": UserRole.AGRONOMY_EXPERT.value,
    "ADMIN": UserRole.ADMIN.value,
    "ADMINISTRATOR": UserRole.ADMIN.value,
    "SUPER_ADMIN": UserRole.SUPER_ADMIN.value,
    "SUPERADMIN": UserRole.SUPER_ADMIN.value,
    "SELLER": UserRole.SELLER.value,
    "VENDOR": UserRole.SELLER.value,
    "SUPPLIER": UserRole.SELLER.value,
    "FARMER": UserRole.FARMER.value,
    "USER": UserRole.FARMER.value,
}


def require_mongo_db(db):
    """Fail fast with HTTP 503 if MongoDB is temporarily unavailable instead of raising a 500 TypeError."""
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Our service is temporarily unavailable. Please try again later.",
        )
    return db


def serialize_user_response(user_dict: dict, fallback_id: str) -> UserResponse:
    """Safely normalize any legacy or modern Mongo user document into a valid UserResponse."""
    from datetime import datetime, timezone
    cleaned = dict(user_dict)
    resolved_id = str(cleaned.get("id") or cleaned.get("_id") or fallback_id)
    cleaned["id"] = resolved_id
    if "_id" in cleaned:
        cleaned["_id"] = str(cleaned["_id"])

    raw_name = str(cleaned.get("name") or "").strip()
    if len(raw_name) < 2:
        cleaned["name"] = "Dr Agri User"
    elif len(raw_name) > 50:
        cleaned["name"] = raw_name[:50]
    else:
        cleaned["name"] = raw_name

    role_val = cleaned.get("role")
    if isinstance(role_val, str):
        cleaned["role"] = _ROLE_ALIASES.get(role_val.strip().upper(), role_val)

    if isinstance(cleaned.get("languages"), list):
        cleaned["languages"] = ", ".join(str(x).strip() for x in cleaned["languages"] if str(x).strip())
    elif cleaned.get("languages") is not None and not isinstance(cleaned.get("languages"), str):
        cleaned["languages"] = str(cleaned["languages"])

    for dict_key in ("farm_details", "notifications", "privacy_settings"):
        if cleaned.get(dict_key) is not None and not isinstance(cleaned.get(dict_key), dict):
            cleaned[dict_key] = None

    for key, default in (
        ("is_onboarded", False),
        ("scan_count", 0),
        ("tier", "basic"),
        ("preferred_language", "en-US"),
        ("appearance", "system"),
        ("is_active", True),
        ("is_premium", False),
        ("is_guest", False),
        ("email_verified", False),
        ("two_factor_enabled", False),
    ):
        if cleaned.get(key) is None:
            cleaned[key] = default
    if cleaned.get("created_at") is None:
        cleaned["created_at"] = datetime.now(timezone.utc)
    role_upper = str(cleaned.get("role") or "").upper()
    cleaned["backup_codes_remaining"] = len(cleaned.get("backup_codes_hashes") or [])
    cleaned["mfa_enrollment_required"] = bool(
        (getattr(settings, "REQUIRE_ADMIN_2FA", False) or settings.ENVIRONMENT.lower() == "production")
        and role_upper in {"ADMIN", "SUPER_ADMIN"}
        and not cleaned.get("two_factor_enabled")
    )
    return UserResponse.model_validate(cleaned)


def _normalize_user_doc(user_dict: dict, fallback_id: str) -> UserResponse:
    return serialize_user_response(user_dict, fallback_id)


async def _resolve_user_from_token(token: str, db, *, raise_on_error: bool) -> Optional[UserResponse]:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if db is None:
        if raise_on_error:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Our service is temporarily unavailable. Please try again later.",
            )
        return None
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
        user_id: Optional[str] = payload.get("sub")
        token_type: str = payload.get("type", "access")
        if user_id is None or token_type != "access":
            if raise_on_error:
                raise credentials_exception
            return None
    except (jwt.PyJWTError, ValidationError):
        if raise_on_error:
            raise credentials_exception
        return None

    try:
        user_dict = await db["users"].find_one({"id": user_id})
        if user_dict is None:
            try:
                from bson import ObjectId
                user_dict = await db["users"].find_one({"_id": ObjectId(user_id)})
            except Exception:
                pass
    except PyMongoError:
        if raise_on_error:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Our service is temporarily unavailable. Please try again later.",
            )
        return None

    if user_dict is None:
        if raise_on_error:
            raise credentials_exception
        return None

    if user_dict.get("is_active") is False:
        if raise_on_error:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is deactivated. Contact support for assistance.",
            )
        return None

    # Enforce monotonic token_version invalidation (logout-all, password reset/change, 2FA toggle)
    current_tv = int(user_dict.get("token_version") or 0)
    token_tv = int(payload.get("tv") or 0)
    if current_tv != token_tv:
        if raise_on_error:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session was revoked due to a security update. Please log in again.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return None

    locked_until = user_dict.get("locked_until")
    if locked_until:
        from datetime import datetime, timezone
        lock_dt = locked_until
        if isinstance(lock_dt, str):
            try:
                lock_dt = datetime.fromisoformat(lock_dt.replace("Z", "+00:00"))
            except Exception:
                lock_dt = None
        if isinstance(lock_dt, datetime):
            if lock_dt.tzinfo is None:
                lock_dt = lock_dt.replace(tzinfo=timezone.utc)
            if lock_dt > datetime.now(timezone.utc):
                if raise_on_error:
                    raise HTTPException(
                        status_code=status.HTTP_423_LOCKED,
                        detail="Account is temporarily locked due to suspicious or repeated failed logins.",
                    )
                return None

    return _normalize_user_doc(user_dict, user_id)


async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db = Depends(get_mongo_db),
) -> UserResponse:
    user = await _resolve_user_from_token(token, db, raise_on_error=True)
    return user


async def get_optional_current_user(
    request: Request,
    db = Depends(get_mongo_db),
) -> Optional[UserResponse]:
    auth = request.headers.get("Authorization")
    if not auth or not auth.startswith("Bearer "):
        return None
    return await _resolve_user_from_token(auth.split(" ", 1)[1], db, raise_on_error=False)

def require_non_guest(current_user: UserResponse, action: str = "perform this operation") -> None:
    if getattr(current_user, "is_guest", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Guest demo accounts cannot {action}. Create a free farmer account to continue.",
        )


def RequireRole(allowed_roles: List[UserRole]):
    async def role_checker(current_user: UserResponse = Depends(get_current_user)):
        if not current_user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Not authenticated"
            )
        user_role_str = str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role).upper()
        allowed_values = [str(r.value if hasattr(r, "value") else r).upper() for r in allowed_roles]

        if getattr(current_user, "is_guest", False) and allowed_values != ["FARMER"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Demo sessions are restricted to read-only farmer demonstration features.",
            )

        is_allowed = user_role_str in allowed_values
        if not is_allowed and UserRole.AGRONOMY_EXPERT.value in allowed_values:
            if user_role_str in ["ADMIN", "SUPER_ADMIN", "EXPERT", "AGRONOMIST", "AGRONOMY_EXPERT"]:
                is_allowed = True

        if not is_allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Operation not permitted. Requires one of: {allowed_values}"
            )
        return current_user
    return role_checker

async def get_current_admin(current_user: UserResponse = Depends(RequireRole([UserRole.ADMIN, UserRole.SUPER_ADMIN]))) -> UserResponse:
    if (getattr(settings, "REQUIRE_ADMIN_2FA", False) or settings.ENVIRONMENT.lower() == "production") and not getattr(current_user, "two_factor_enabled", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator accounts must enable Two-Factor Authentication (2FA) in Account & Security before using admin endpoints.",
            headers={"X-MFA-Required": "enroll"},
        )
    return current_user
