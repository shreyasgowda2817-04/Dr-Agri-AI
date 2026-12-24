from fastapi import Depends, HTTPException, status, Request
from fastapi.security import OAuth2PasswordBearer
import jwt
from pydantic import ValidationError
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


def _normalize_user_doc(user_dict: dict, fallback_id: str) -> UserResponse:
    if not user_dict.get("id"):
        user_dict["id"] = str(user_dict.get("_id", fallback_id))
    role_val = user_dict.get("role")
    if isinstance(role_val, str):
        user_dict["role"] = _ROLE_ALIASES.get(role_val.strip().upper(), role_val)
    return UserResponse.model_validate(user_dict)


async def _resolve_user_from_token(token: str, db, *, raise_on_error: bool) -> Optional[UserResponse]:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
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

    user_dict = await db["users"].find_one({"id": user_id})
    if user_dict is None:
        try:
            from bson import ObjectId
            user_dict = await db["users"].find_one({"_id": ObjectId(user_id)})
        except Exception:
            pass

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

def RequireRole(allowed_roles: List[UserRole]):
    async def role_checker(current_user: UserResponse = Depends(get_current_user)):
        if not current_user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Not authenticated"
            )
        user_role_str = str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role).upper()
        allowed_values = [str(r.value if hasattr(r, "value") else r).upper() for r in allowed_roles]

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
    return current_user
