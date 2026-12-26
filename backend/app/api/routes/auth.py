import asyncio
import base64
import hashlib
import hmac
import inspect
import json
import logging
import os
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import cloudinary
import cloudinary.uploader
import jwt
from bson import ObjectId
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import APIRouter, Depends, File, Header, HTTPException, Request, Response, UploadFile, status
from pydantic import BaseModel, EmailStr, Field, field_validator
from pymongo.errors import PyMongoError

from app.api.dependencies import get_current_user, require_mongo_db, require_non_guest, serialize_user_response

logger = logging.getLogger(__name__)
from app.core.config import settings
from app.core.database import get_mongo_db
from app.core.rate_limit import limiter
from app.core.security import (
    ALGORITHM,
    build_totp_uri,
    create_access_token,
    create_mfa_challenge_token,
    create_refresh_token,
    create_reset_token,
    dummy_verify_password,
    generate_backup_codes,
    generate_totp_secret,
    get_password_hash,
    hash_token,
    normalize_backup_code,
    validate_password_policy,
    verify_password,
    verify_totp_code,
)
from app.models.mongo_models import MongoRefreshToken, MongoUser, UserRole
from app.models.user import UserCreate, UserResponse
from app.services.email import (
    is_email_delivery_configured,
    send_auth_otp_email,
    send_reset_password_email,
    send_security_alert_email,
)

if settings.CLOUDINARY_CLOUD_NAME:
    cloudinary.config(
        cloud_name=settings.CLOUDINARY_CLOUD_NAME,
        api_key=settings.CLOUDINARY_API_KEY,
        api_secret=settings.CLOUDINARY_API_SECRET,
        secure=True,
    )

router = APIRouter()


async def _maybe_await(res: Any) -> Any:
    if inspect.isawaitable(res):
        return await res
    return res


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if not dt or not isinstance(dt, datetime):
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _mask_email(email: Optional[str]) -> str:
    raw = str(email or "").strip()
    if "@" not in raw:
        return "***"
    local, dom = raw.split("@", 1)
    prefix = local[:2] if len(local) > 2 else local[:1]
    return f"{prefix}***@{dom}"


def _client_meta(request: Optional[Request]) -> tuple[str, str]:
    if not request:
        return "Unknown", "Web Browser"
    xff = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    ip = xff or (request.client.host if request.client else "Unknown")
    ua = (request.headers.get("user-agent") or "Web Browser")[:200]
    return ip, ua


async def _record_security_event(
    db,
    user_id: Optional[str],
    event_type: str,
    request: Optional[Request] = None,
    details: Optional[Dict[str, Any]] = None,
) -> None:
    """Append an immutable security audit event (non-blocking on minimal unit test DB doubles)."""
    if db is None or not user_id:
        return
    ip, ua = _client_meta(request)
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": str(user_id),
        "event_type": event_type,
        "ip_address": ip,
        "user_agent": ua,
        "details": details or {},
        "created_at": datetime.now(timezone.utc),
    }
    try:
        await _maybe_await(db["security_audit_logs"].insert_one(doc))
    except Exception:
        pass


async def _find_user_by_identifier(db, user_id: str) -> Optional[dict]:
    user_dict = await db["users"].find_one({"id": user_id})
    if not user_dict:
        try:
            user_dict = await db["users"].find_one({"_id": ObjectId(user_id)})
        except Exception:
            pass
    return user_dict


def _safe_int(value: Any, default: int = 0) -> int:
    try:
        return int(value) if value is not None else default
    except (TypeError, ValueError):
        return default


def _user_db_filter(user_dict: dict, fallback_id: Optional[str] = None) -> dict:
    if user_dict and user_dict.get("_id") is not None:
        return {"_id": user_dict["_id"]}
    uid = (user_dict.get("id") if user_dict else None) or fallback_id
    return {"id": str(uid)}


async def _safe_user_update(db, user_dict: dict, set_fields: Dict[str, Any], *, fallback_id: Optional[str] = None) -> None:
    if db is None or not set_fields:
        return
    try:
        await _maybe_await(db["users"].update_one(_user_db_filter(user_dict, fallback_id), {"$set": set_fields}))
    except Exception as exc:
        logger.warning("Non-blocking user metadata update skipped (%s)", type(exc).__name__)


def _schedule_background_alert(coro) -> None:
    """Dispatch non-blocking security/alert emails without risking login failure or unhandled task logs."""
    try:
        task = asyncio.create_task(coro)

        def _on_done(t):
            try:
                t.result()
            except Exception as exc:
                logger.warning("Background alert delivery failed (%s)", type(exc).__name__)

        task.add_done_callback(_on_done)
    except Exception as exc:
        logger.warning("Could not schedule background alert (%s)", type(exc).__name__)


def _extract_refresh_token(request: Request, payload: Any = None) -> Optional[str]:
    token = request.cookies.get("refresh_token")
    if not token and payload and getattr(payload, "refresh_token", None):
        token = payload.refresh_token
    if not token:
        token = request.headers.get("X-Refresh-Token")
    return token


def _serialize_user_response(user_dict: dict, user_id: str) -> UserResponse:
    return serialize_user_response(user_dict, user_id)


async def _issue_session_tokens(
    request: Request,
    response: Response,
    db,
    user_dict: dict,
    *,
    remember_me: bool = True,
    family_id: Optional[str] = None,
    mfa_verified: bool = False,
) -> dict:
    require_mongo_db(db)
    user_id = str(user_dict.get("id") or user_dict.get("_id"))
    token_version = _safe_int(user_dict.get("token_version"), 0)
    fam_id = family_id or str(uuid.uuid4())
    refresh_ttl = (
        timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
        if remember_me
        else timedelta(hours=12)
    )
    access_token = create_access_token(
        subject=user_id,
        token_version=token_version,
        mfa_verified=mfa_verified,
    )
    refresh_token = create_refresh_token(subject=user_id, expires_delta=refresh_ttl, family_id=fam_id)

    ip, ua = _client_meta(request)
    refresh_record = MongoRefreshToken(
        user_id=user_id,
        token_hash=hash_token(refresh_token),
        family_id=fam_id,
        remember_me=bool(remember_me),
        expires_at=datetime.now(timezone.utc) + refresh_ttl,
        user_agent=ua,
        ip_address=ip,
    )
    try:
        await db["refresh_tokens"].insert_one(refresh_record.model_dump())
    except PyMongoError as exc:
        req_id = getattr(request.state, "request_id", None) if request else None
        logger.error("Session creation DB failure request_id=%s endpoint=%s exc=%s", req_id, request.url.path if request else "auth", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Our service is temporarily unavailable. Please try again later.",
        )
    set_refresh_cookie(response, refresh_token, remember_me=bool(remember_me), request=request)

    user_response = _serialize_user_response(user_dict, user_id)
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "remember_me": bool(remember_me),
        "user": user_response,
    }


def _resolve_cookie_policy(request: Optional[Request] = None) -> tuple[bool, str]:
    """Use SameSite=None;Secure in production HTTPS, and Lax without Secure on local HTTP dev."""
    if settings.ENVIRONMENT.lower() == "production":
        return bool(settings.COOKIE_SECURE), str(settings.COOKIE_SAMESITE or "none")
    scheme = (request.url.scheme if request and request.url else "").lower()
    if scheme == "http" or "localhost" in str(settings.FRONTEND_URL).lower() or "127.0.0.1" in str(settings.FRONTEND_URL).lower():
        return False, "lax"
    return bool(settings.COOKIE_SECURE), str(settings.COOKIE_SAMESITE or "none")


def set_refresh_cookie(
    response: Response,
    refresh_token: str,
    *,
    remember_me: bool = True,
    request: Optional[Request] = None,
):
    """Set secure HttpOnly cookie for refresh token (session-scoped when remember_me is False)."""
    cookie_domain = (getattr(settings, "COOKIE_DOMAIN", None) or "").strip() or None
    secure_flag, samesite_val = _resolve_cookie_policy(request)
    cookie_kwargs: Dict[str, Any] = {
        "key": "refresh_token",
        "value": refresh_token,
        "httponly": True,
        "secure": secure_flag,
        "samesite": samesite_val,
        "domain": cookie_domain,
        "path": "/",
    }
    if remember_me:
        cookie_kwargs["max_age"] = settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600
    response.set_cookie(**cookie_kwargs)


def clear_refresh_cookie(response: Response, request: Optional[Request] = None):
    """Clear refresh token cookie on logout or invalid session."""
    cookie_domain = (getattr(settings, "COOKIE_DOMAIN", None) or "").strip() or None
    secure_flag, samesite_val = _resolve_cookie_policy(request)
    response.delete_cookie(
        key="refresh_token",
        path="/",
        secure=secure_flag,
        samesite=samesite_val,
        domain=cookie_domain,
    )


async def _issue_mfa_challenge(request: Request, db, user_dict: dict, *, remember_me: bool = True) -> Dict[str, Any]:
    """Creates a tracked short-lived MFA challenge when 2FA is active."""
    user_id = str(user_dict.get("id") or user_dict.get("_id"))
    mfa_token = create_mfa_challenge_token(subject=user_id, remember_me=remember_me)
    decoded = jwt.decode(mfa_token, settings.SECRET_KEY, algorithms=[ALGORITHM])
    now = datetime.now(timezone.utc)
    try:
        await _maybe_await(
            db["mfa_challenges"].insert_one(
                {
                    "jti": decoded["jti"],
                    "user_id": user_id,
                    "attempts": 0,
                    "expires_at": now + timedelta(minutes=5),
                    "created_at": now,
                }
            )
        )
    except Exception:
        pass
    await _record_security_event(db, user_id, "LOGIN_MFA_CHALLENGED", request)
    methods = ["totp", "backup_code"]
    email = str(user_dict.get("email") or "")
    if email and "@" in email and not email.endswith(".dragri.local"):
        methods.append("email_otp")
    return {
        "requires_2fa": True,
        "mfa_token": mfa_token,
        "mfa_methods": methods,
        "email_hint": _mask_email(email),
        "remember_me": bool(remember_me),
    }


def _sms_provider_configured() -> bool:
    return bool(
        (settings.TWILIO_ACCOUNT_SID or "").strip()
        and (settings.TWILIO_AUTH_TOKEN or "").strip()
        and (settings.TWILIO_FROM_NUMBER or "").strip()
    )


def _email_provider_configured() -> bool:
    return is_email_delivery_configured()


@router.get("/providers")
async def list_auth_providers():
    """Report genuinely configured and enabled authentication methods without exposing credentials."""
    is_prod = settings.ENVIRONMENT.lower() == "production"
    google_configured = bool((settings.GOOGLE_CLIENT_ID or "").strip() and (settings.GOOGLE_CLIENT_SECRET or "").strip())
    return {
        "password": True,
        "mobile_otp": _sms_provider_configured(),
        "email_otp": _email_provider_configured(),
        "google_oauth": google_configured,
        "webauthn_passkey": True,
        "guest_demo": bool(getattr(settings, "ALLOW_DEMO_AUTH", False) or not is_prod),
        "require_admin_2fa": bool(getattr(settings, "REQUIRE_ADMIN_2FA", False) or is_prod),
        "is_production": is_prod,
    }


class VerifiedRegistration(UserCreate):
    otp: str = Field(..., pattern=r"^[0-9]{6}$")


def _validate_registration(user_in: UserCreate):
    if not user_in.email:
        raise HTTPException(status_code=400, detail="Email is required for email registration.")
    if user_in.accepted_terms is not True:
        raise HTTPException(status_code=400, detail="Please accept the Terms of Service and Privacy Policy to continue.")

    normalized_email = user_in.email.strip().lower()
    normalized_phone = _normalize_phone(user_in.phone) if user_in.phone else None
    try:
        validate_password_policy(user_in.password, email=normalized_email, name=user_in.name)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))

    return normalized_email, normalized_phone


@router.post("/register/request-otp")
@limiter.limit("5/minute")
async def request_signup_code(request: Request, user_in: UserCreate, db=Depends(get_mongo_db)):
    require_mongo_db(db)
    email, normalized_phone = _validate_registration(user_in)
    if await db["users"].find_one({"email": email}):
        raise HTTPException(status_code=409, detail="An account with this email already exists. Please sign in instead.")
    if normalized_phone and await db["users"].find_one({"phone": normalized_phone}):
        raise HTTPException(status_code=400, detail="An account with this mobile number already exists. Please sign in instead.")
    return await _issue_email_otp(
        db,
        email,
        purpose="password_signup",
        purpose_label="Create your Dr Agri AI account",
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/register", status_code=status.HTTP_201_CREATED)
@limiter.limit("5/minute")
async def register(request: Request, response: Response, user_in: VerifiedRegistration, db=Depends(get_mongo_db)) -> Any:
    """Register a new farmer account with enforced password policy and session tracking."""
    require_mongo_db(db)
    normalized_email, normalized_phone = _validate_registration(user_in)
    await _verify_email_otp_record(db, normalized_email, user_in.otp, purpose="password_signup")

    try:
        existing_user = await db["users"].find_one({"email": normalized_email})
        if existing_user:
            raise HTTPException(
                status_code=400,
                detail="An account with this email already exists. Please sign in instead.",
            )

        if normalized_phone:
            existing_phone = await db["users"].find_one({"phone": normalized_phone})
            if existing_phone:
                raise HTTPException(
                    status_code=400,
                    detail="An account with this mobile number already exists. Please sign in instead.",
                )

        # Security: Public registration always creates a FARMER account regardless of client payload
        now = datetime.now(timezone.utc)
        new_user = MongoUser(
            name=user_in.name.strip(),
            email=normalized_email,
            phone=normalized_phone,
            preferred_language=user_in.preferred_language or "en-US",
            role=UserRole.FARMER,
            password_hash=get_password_hash(user_in.password),
            email_verified=True,
            token_version=0,
            created_at=now,
        )
        user_doc = new_user.model_dump()
        if user_in.accepted_terms:
            user_doc["terms_accepted_at"] = now

        await db["users"].insert_one(user_doc)
    except HTTPException:
        raise
    except PyMongoError as exc:
        logger.error("Register DB failure request_id=%s exc=%s", getattr(request.state, "request_id", None), type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Our service is temporarily unavailable. Please try again later.",
        )

    try:
        from app.services.notification_service import send_notification
        await send_notification(
            db,
            str(new_user.id),
            category="security",
            title_key="welcome.title",
            body_key="welcome.body",
            params={"name": new_user.name},
            priority="normal",
            action_url="/crops?tab=plots",
            dedup_key=f"welcome:{new_user.id}",
            bypass_prefs=True,
        )
    except Exception:
        pass
    await _record_security_event(db, str(new_user.id), "REGISTER_SUCCESS", request)
    session_payload = await _issue_session_tokens(request, response, db, new_user.model_dump())
    user_dump = session_payload["user"].model_dump()
    return {**session_payload, **user_dump}


class RefreshTokenPayload(BaseModel):
    refresh_token: Optional[str] = None


@router.post("/login")
@limiter.limit("10/minute")
async def login(request: Request, response: Response, db=Depends(get_mongo_db)) -> Any:
    """
    Production-grade password login with constant-time miss resistance,
    per-account brute-force lockout, MFA step-up challenge, and remember_me session scope.
    """
    require_mongo_db(db)
    email = ""
    password = ""
    remember_me = True

    content_type = request.headers.get("content-type", "")
    if "application/json" in content_type:
        try:
            body = await request.json()
            email = (body.get("email") or body.get("username") or "").strip().lower()
            password = body.get("password") or ""
            if "remember_me" in body:
                remember_me = bool(body.get("remember_me"))
        except Exception:
            pass

    if not email:
        try:
            form = await request.form()
            email = (form.get("username") or form.get("email") or "").strip().lower()
            password = form.get("password") or ""
            if "remember_me" in form:
                remember_me = str(form.get("remember_me")).lower() not in {"false", "0", "no"}
        except Exception:
            pass

    if not email or not password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email and password are required.",
        )

    try:
        user_dict = await db["users"].find_one({"email": email})
        if not user_dict:
            user_dict = await db["users"].find_one({"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}})
    except PyMongoError as exc:
        req_id = getattr(request.state, "request_id", None)
        logger.error("Login user lookup DB failure request_id=%s exc=%s", req_id, type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Our service is temporarily unavailable. Please try again later.",
        )

    stored_hash = user_dict.get("password_hash") or user_dict.get("hashed_password") if user_dict else None
    if not user_dict or not stored_hash or stored_hash in ("oauth2_managed", "otp_only", "guest_demo"):
        dummy_verify_password(password)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if user_dict.get("is_active") is False:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated. Contact support for assistance.",
        )

    now = datetime.now(timezone.utc)
    locked_until_raw = user_dict.get("locked_until")
    if isinstance(locked_until_raw, str):
        try:
            locked_until_raw = datetime.fromisoformat(locked_until_raw.replace("Z", "+00:00"))
        except Exception:
            locked_until_raw = None
    locked_until = _ensure_utc(locked_until_raw)
    if locked_until and locked_until > now:
        remaining_mins = max(1, int((locked_until - now).total_seconds() // 60) + 1)
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail=f"Account temporarily locked due to repeated failed attempts. Try again in {remaining_mins} minute(s) or reset your password.",
        )

    try:
        valid_pw = verify_password(password, str(stored_hash))
    except Exception:
        valid_pw = False

    user_id = str(user_dict.get("id") or user_dict.get("_id"))
    if not valid_pw:
        current_fails = _safe_int(user_dict.get("failed_login_attempts"), 0)
        next_fails = current_fails + 1
        max_fails = max(3, int(getattr(settings, "MAX_FAILED_LOGIN_ATTEMPTS", 5)))
        lock_mins = max(5, int(getattr(settings, "ACCOUNT_LOCKOUT_MINUTES", 15)))
        if next_fails >= max_fails:
            lock_until = now + timedelta(minutes=lock_mins)
            await _safe_user_update(db, user_dict, {"failed_login_attempts": 0, "locked_until": lock_until}, fallback_id=user_id)
            await _record_security_event(db, user_id, "LOGIN_LOCKED", request, {"failed_attempts": next_fails})
            if user_dict.get("email"):
                _schedule_background_alert(
                    send_security_alert_email(
                        user_dict["email"],
                        "Account Temporarily Locked",
                        f"Your Dr Agri AI account had {next_fails} consecutive failed sign-in attempts and has been locked for {lock_mins} minutes.",
                    )
                )
            raise HTTPException(
                status_code=status.HTTP_423_LOCKED,
                detail=f"Too many failed attempts. Account locked for {lock_mins} minutes.",
            )

        await _safe_user_update(db, user_dict, {"failed_login_attempts": next_fails}, fallback_id=user_id)
        await _record_security_event(db, user_id, "LOGIN_FAILED", request, {"attempt": next_fails})
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Clear prior failure counters & stamp latest login metadata safely
    ip, _ = _client_meta(request)
    await _safe_user_update(
        db,
        user_dict,
        {"failed_login_attempts": 0, "locked_until": None, "last_login_at": now, "last_login_ip": ip},
        fallback_id=user_id,
    )
    user_dict["failed_login_attempts"] = 0
    user_dict["locked_until"] = None
    user_dict["last_login_at"] = now
    user_dict["last_login_ip"] = ip

    if user_dict.get("two_factor_enabled") and user_dict.get("totp_secret"):
        return await _issue_mfa_challenge(request, db, user_dict, remember_me=remember_me)

    await _record_security_event(db, user_id, "LOGIN_SUCCESS", request, {"method": "password"})
    return await _issue_session_tokens(request, response, db, user_dict, remember_me=remember_me)


@router.post("/refresh")
async def refresh_session(
    request: Request,
    response: Response,
    payload: Optional[RefreshTokenPayload] = None,
    db=Depends(get_mongo_db),
) -> Any:
    """
    Rotate authentication session with 30s concurrency grace window
    AND replay-theft detection that revokes the entire session family on reuse.
    """
    require_mongo_db(db)
    token = _extract_refresh_token(request, payload)
    if not token:
        try:
            body = await request.json()
            if isinstance(body, dict):
                token = body.get("refresh_token")
        except Exception:
            pass

    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No refresh session found. Please log in.")

    try:
        jwt_payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
        user_id: str = jwt_payload.get("sub")
        token_type: str = jwt_payload.get("type")
        if not user_id or token_type != "refresh":
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type.")
    except jwt.ExpiredSignatureError:
        clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired. Please log in again.")
    except (jwt.PyJWTError, Exception):
        clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh session.")

    t_hash = hash_token(token)
    try:
        session_record = await db["refresh_tokens"].find_one({"token_hash": t_hash})
    except PyMongoError as exc:
        logger.error("Refresh session DB lookup failure request_id=%s exc=%s", getattr(request.state, "request_id", None), type(exc).__name__)
        raise HTTPException(status_code=503, detail="Our service is temporarily unavailable. Please try again later.")
    if not session_record:
        clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has been revoked or is invalid.")

    if session_record.get("revoked_at"):
        clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has been logged out. Please log in again.")

    now = datetime.now(timezone.utc)
    expires_at = _ensure_utc(session_record.get("expires_at"))
    if expires_at and expires_at <= now:
        clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired. Please log in again.")

    in_grace_window = False
    if session_record.get("revoked"):
        rotated_at = _ensure_utc(session_record.get("rotated_at"))
        if rotated_at and (now - rotated_at).total_seconds() <= 30:
            in_grace_window = True
        else:
            # Refresh token replay outside concurrency grace window -> revoke entire token family!
            fam_id = session_record.get("family_id")
            revoke_filter = {"family_id": fam_id, "revoked_at": None} if fam_id else {"user_id": user_id, "revoked_at": None}
            try:
                await _maybe_await(
                    db["refresh_tokens"].update_many(
                        revoke_filter,
                        {"$set": {"revoked": True, "revoked_at": now}},
                    )
                )
                await _maybe_await(
                    db["users"].update_one(
                        {"id": str(user_id)},
                        {"$inc": {"token_version": 1}},
                    )
                )
            except Exception:
                pass
            await _record_security_event(db, str(user_id), "REFRESH_REPLAY_DETECTED", request, {"family_id": fam_id})
            clear_refresh_cookie(response)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session terminated due to suspicious token reuse. Please log in again.",
            )

    user_dict = await _find_user_by_identifier(db, user_id)
    if not user_dict:
        clear_refresh_cookie(response)
        raise HTTPException(status_code=401, detail="User account not found.")

    if user_dict.get("is_active") is False:
        clear_refresh_cookie(response)
        raise HTTPException(status_code=403, detail="Account is deactivated.")

    uid = str(user_dict.get("id") or user_dict.get("_id"))
    user_response = _serialize_user_response(user_dict, uid)
    rem_me = bool(session_record.get("remember_me", True))

    if in_grace_window:
        return {
            "access_token": create_access_token(
                subject=uid,
                token_version=int(user_dict.get("token_version") or 0),
            ),
            "refresh_token": token,
            "token_type": "bearer",
            "remember_me": rem_me,
            "user": user_response,
        }

    await db["refresh_tokens"].update_one(
        {"_id": session_record["_id"]},
        {"$set": {"revoked": True, "rotated_at": now}},
    )

    return await _issue_session_tokens(
        request,
        response,
        db,
        user_dict,
        remember_me=rem_me,
        family_id=session_record.get("family_id"),
    )


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    payload: Optional[RefreshTokenPayload] = None,
    db=Depends(get_mongo_db),
):
    """Log out user, revoke refresh session in database, and clear cookies."""
    token = _extract_refresh_token(request, payload)
    if not token:
        try:
            body = await request.json()
            if isinstance(body, dict):
                token = body.get("refresh_token")
        except Exception:
            pass

    if token:
        t_hash = hash_token(token)
        await db["refresh_tokens"].update_many(
            {"token_hash": t_hash},
            {"$set": {"revoked": True, "revoked_at": datetime.now(timezone.utc)}},
        )

    clear_refresh_cookie(response)
    return {"message": "Logged out successfully"}


@router.get("/sessions")
async def list_active_sessions(
    request: Request,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """List active devices and sessions for the current user (Section 03.13)."""
    now = datetime.now(timezone.utc)
    current_token = _extract_refresh_token(request)
    current_hash = hash_token(current_token) if current_token else None

    cursor = db["refresh_tokens"].find(
        {
            "user_id": str(current_user.id),
            "revoked": {"$ne": True},
            "revoked_at": None,
            "expires_at": {"$gt": now},
        }
    ).sort("created_at", -1)
    rows = await cursor.to_list(length=50)

    sessions = []
    for row in rows:
        created_at = _ensure_utc(row.get("created_at"))
        expires_at = _ensure_utc(row.get("expires_at"))
        sessions.append(
            {
                "id": row.get("id") or str(row.get("_id")),
                "user_agent": row.get("user_agent") or "Web Browser",
                "ip_address": row.get("ip_address") or "Unknown",
                "created_at": created_at.isoformat() if created_at else None,
                "expires_at": expires_at.isoformat() if expires_at else None,
                "is_current": bool(current_hash and row.get("token_hash") == current_hash),
            }
        )
    return {"sessions": sessions}


@router.delete("/sessions/{session_id}")
async def revoke_session(
    session_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Revoke a specific device session owned by the current user."""
    res = await db["refresh_tokens"].update_one(
        {"id": session_id, "user_id": str(current_user.id)},
        {"$set": {"revoked": True, "revoked_at": datetime.now(timezone.utc)}},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Session not found")
    return {"message": "Session revoked successfully"}


@router.post("/logout-all")
async def logout_all_sessions(
    request: Request,
    response: Response,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Revoke all active refresh sessions AND immediately invalidate existing access tokens via token_version."""
    now = datetime.now(timezone.utc)
    uid = str(current_user.id)
    await db["refresh_tokens"].update_many(
        {"user_id": uid, "revoked_at": None},
        {"$set": {"revoked": True, "revoked_at": now}},
    )
    try:
        await _maybe_await(db["users"].update_one({"id": uid}, {"$inc": {"token_version": 1}}))
    except Exception:
        pass
    await _record_security_event(db, uid, "LOGOUT_ALL_DEVICES", request)
    clear_refresh_cookie(response)
    return {"message": "Logged out from all active devices."}


# ─── Mobile Number OTP Authentication (Section 03.02) ─────────────────────────

def _normalize_phone(phone: str) -> str:
    digits = re.sub(r"[^\d+]", "", (phone or "").strip())
    if not digits:
        return ""
    if not digits.startswith("+"):
        # Default to +91 for 10-digit Indian mobile numbers
        if len(digits) == 10:
            digits = "+91" + digits
        else:
            digits = "+" + digits
    return digits


class OtpRequestPayload(BaseModel):
    phone: str = Field(..., min_length=8, max_length=20)
    preferred_language: Optional[str] = "en-US"


class OtpVerifyPayload(BaseModel):
    phone: str = Field(..., min_length=8, max_length=20)
    otp: str = Field(..., min_length=4, max_length=8)
    name: Optional[str] = None
    preferred_language: Optional[str] = "en-US"
    remember_me: bool = True
    is_registration: bool = False
    accepted_terms: Optional[bool] = None


@router.post("/otp/request")
@limiter.limit("5/minute")
async def request_mobile_otp(request: Request, payload: OtpRequestPayload, db=Depends(get_mongo_db)):
    """Send a 6-digit OTP to a mobile phone number cleanly (never faking success on SMS failure)."""
    phone = _normalize_phone(payload.phone)
    if len(re.sub(r"\D", "", phone)) < 10:
        raise HTTPException(status_code=400, detail="Please enter a valid 10-digit mobile number.")

    now = datetime.now(timezone.utc)
    existing = await db["otp_codes"].find_one({"phone": phone})
    if existing and existing.get("created_at"):
        created_at = _ensure_utc(existing.get("created_at"))
        expires_at = _ensure_utc(existing.get("expires_at"))
        if created_at and expires_at and expires_at > now:
            elapsed = (now - created_at).total_seconds()
            if elapsed < 30:
                wait_secs = max(1, int(30 - elapsed))
                raise HTTPException(
                    status_code=429,
                    detail=f"Please wait {wait_secs} seconds before requesting another OTP.",
                )

    sms_configured = _sms_provider_configured()
    if not sms_configured and settings.ENVIRONMENT.lower() == "production":
        raise HTTPException(
            status_code=503,
            detail="Mobile SMS sign-in is not configured on this server. Use Email & Password or Google Sign-In.",
        )

    otp_code = f"{secrets.randbelow(900000) + 100000}"

    # Invalidate older unused OTPs for this phone
    await db["otp_codes"].delete_many({"phone": phone})
    await db["otp_codes"].insert_one(
        {
            "id": str(uuid.uuid4()),
            "phone": phone,
            "otp_hash": hash_token(f"{phone}:{otp_code}"),
            "attempts": 0,
            "created_at": now,
            "expires_at": now + timedelta(minutes=5),
        }
    )

    delivery_mode = "sms"
    if sms_configured:
        from app.services.notification_service import NotificationService
        try:
            sms_status = await asyncio.to_thread(
                NotificationService.send_sms,
                phone,
                f"Your Dr Agri AI verification code is {otp_code}. Valid for 5 minutes.",
            )
        except Exception as exc:
            logger.warning("Mobile SMS OTP failed (%s)", type(exc).__name__)
            sms_status = "failed"
        if sms_status != "delivered":
            await db["otp_codes"].delete_many({"phone": phone})
            raise HTTPException(
                status_code=503,
                detail="Failed to send SMS OTP. Please verify your mobile number or try again later.",
            )
    else:
        delivery_mode = "sandbox_preview"

    resp: Dict[str, Any] = {
        "message": "OTP sent successfully.",
        "phone": phone,
        "expires_in_seconds": 300,
        "resend_after_seconds": 30,
        "delivery_mode": delivery_mode,
    }
    if delivery_mode == "sandbox_preview" and settings.ENVIRONMENT.lower() != "production":
        resp["dev_otp_preview"] = otp_code
    return resp


@router.post("/otp/verify")
@limiter.limit("10/minute")
async def verify_mobile_otp(
    request: Request,
    response: Response,
    payload: OtpVerifyPayload,
    db=Depends(get_mongo_db),
):
    """Verify mobile OTP, create or fetch farmer account, and issue session."""
    if payload.is_registration and payload.accepted_terms is False:
        raise HTTPException(status_code=400, detail="Please accept the Terms of Service and Privacy Policy to continue.")

    phone = _normalize_phone(payload.phone)
    record = await db["otp_codes"].find_one({"phone": phone})
    now = datetime.now(timezone.utc)

    if not record:
        raise HTTPException(status_code=400, detail="OTP expired or not requested. Please request a new code.")

    expires_at = _ensure_utc(record.get("expires_at"))
    if expires_at and expires_at <= now:
        await db["otp_codes"].delete_one({"phone": phone})
        raise HTTPException(status_code=400, detail="OTP has expired. Please request a new code.")

    if record.get("attempts", 0) >= 5:
        await db["otp_codes"].delete_one({"phone": phone})
        raise HTTPException(status_code=429, detail="Too many failed OTP attempts. Please request a new code.")

    expected_hash = hash_token(f"{phone}:{payload.otp.strip()}")
    if not secrets.compare_digest(expected_hash, record.get("otp_hash", "")):
        await db["otp_codes"].update_one({"phone": phone}, {"$inc": {"attempts": 1}})
        raise HTTPException(status_code=401, detail="Invalid OTP code.")

    await db["otp_codes"].delete_one({"phone": phone})

    user_dict = await db["users"].find_one({"phone": phone})
    if user_dict and payload.is_registration:
        raise HTTPException(
            status_code=409,
            detail="An account with this mobile number already exists. Please sign in instead.",
        )

    if not user_dict:
        clean_digits = re.sub(r"\D", "", phone)[-10:]
        synthetic_email = f"farmer_{clean_digits}@mobile.dragri.local"
        user_obj = MongoUser(
            name=(payload.name or f"Farmer {clean_digits[-4:]}").strip(),
            email=synthetic_email,
            phone=phone,
            preferred_language=payload.preferred_language or "en-US",
            role=UserRole.FARMER,
            password_hash="otp_only",
            created_at=now,
        )
        user_dict = user_obj.model_dump()
        if payload.accepted_terms:
            user_dict["terms_accepted_at"] = now
        await db["users"].insert_one(user_dict)

    if user_dict.get("is_active") is False:
        raise HTTPException(status_code=403, detail="Account is deactivated.")

    if user_dict.get("two_factor_enabled") and user_dict.get("totp_secret"):
        return await _issue_mfa_challenge(request, db, user_dict, remember_me=payload.remember_me)

    uid = str(user_dict.get("id") or user_dict.get("_id"))
    await _record_security_event(db, uid, "LOGIN_MOBILE_OTP_SUCCESS", request)
    return await _issue_session_tokens(request, response, db, user_dict, remember_me=payload.remember_me)


# ─── Email OTP Sign-In & Verification + Full 2FA / TOTP Security ────────────

class EmailOtpRequestPayload(BaseModel):
    email: EmailStr
    preferred_language: Optional[str] = "en-US"


class EmailOtpVerifyPayload(BaseModel):
    email: EmailStr
    otp: str = Field(..., min_length=4, max_length=8)
    name: Optional[str] = None
    preferred_language: Optional[str] = "en-US"
    remember_me: bool = True
    is_registration: bool = False
    accepted_terms: Optional[bool] = None


_otp_issue_locks: Dict[str, asyncio.Lock] = {}


def _get_otp_lock(key: str) -> asyncio.Lock:
    if len(_otp_issue_locks) > 5000:
        _otp_issue_locks.clear()
    lock = _otp_issue_locks.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _otp_issue_locks[key] = lock
    return lock


def _hash_email_otp(email: str, purpose: str, otp_code: str) -> str:
    secret = (settings.SECRET_KEY or "dev-fallback-key").encode("utf-8")
    msg = f"{email.strip().lower()}:{purpose}:{otp_code.strip()}".encode("utf-8")
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()


def _otp_expiry_minutes() -> int:
    try:
        return max(1, min(60, int(os.getenv("OTP_EXPIRY_MINUTES") or getattr(settings, "OTP_EXPIRY_MINUTES", 5) or 5)))
    except (TypeError, ValueError):
        return 5


def _otp_cooldown_seconds() -> int:
    try:
        return max(
            0,
            min(600, int(os.getenv("OTP_RESEND_COOLDOWN_SECONDS") or getattr(settings, "OTP_RESEND_COOLDOWN_SECONDS", 60) or 60)),
        )
    except (TypeError, ValueError):
        return 60


def _otp_max_attempts() -> int:
    try:
        return max(1, min(20, int(os.getenv("OTP_MAX_ATTEMPTS") or getattr(settings, "OTP_MAX_ATTEMPTS", 5) or 5)))
    except (TypeError, ValueError):
        return 5


async def _issue_email_otp(
    db,
    email: str,
    purpose: str = "login",
    purpose_label: str = "Sign-In Verification",
    ttl_minutes: Optional[int] = None,
    request_id: Optional[str] = None,
) -> Dict[str, Any]:
    normalized_email = email.strip().lower()
    req_id = request_id or str(uuid.uuid4())
    lock = _get_otp_lock(f"{normalized_email}:{purpose}")
    effective_ttl = ttl_minutes if ttl_minutes is not None else _otp_expiry_minutes()
    cooldown_seconds = _otp_cooldown_seconds()

    async with lock:
        now = datetime.now(timezone.utc)
        existing = await db["email_otps"].find_one({"email": normalized_email, "purpose": purpose})
        if existing and existing.get("created_at"):
            created_at = _ensure_utc(existing.get("created_at"))
            expires_at = _ensure_utc(existing.get("expires_at"))
            if created_at and expires_at and expires_at > now:
                elapsed = (now - created_at).total_seconds()
                if elapsed < cooldown_seconds:
                    wait_secs = max(1, int(cooldown_seconds - elapsed))
                    raise HTTPException(
                        status_code=429,
                        detail=f"Please wait {cooldown_seconds} seconds before requesting another code.",
                        headers={"Retry-After": str(wait_secs)},
                    )

        # Per-email 15-minute request quota across IP rotations
        rate_col = db["email_otp_rate_limits"]
        rate_rec = await rate_col.find_one({"email": normalized_email})
        recent_ts = (
            [
                float(ts)
                for ts in (rate_rec.get("timestamps") or [])
                if isinstance(ts, (int, float)) and (now.timestamp() - float(ts)) < 900
            ]
            if rate_rec
            else []
        )
        if len(recent_ts) >= 10:
            raise HTTPException(
                status_code=429,
                detail="Too many attempts. Please wait before trying again.",
                headers={"Retry-After": "60"},
            )

        provider_configured = _email_provider_configured()
        if not provider_configured and settings.ENVIRONMENT.lower() == "production":
            logger.warning("EMAIL_OTP_UNCONFIGURED request_id=%s purpose=%s", req_id, purpose)
            raise HTTPException(
                status_code=503,
                detail="Unable to send verification code. Please try again shortly or continue with Google.",
            )

        otp_code = f"{secrets.randbelow(900000) + 100000}"
        otp_hash = _hash_email_otp(normalized_email, purpose, otp_code)
        await db["email_otps"].delete_many({"email": normalized_email, "purpose": purpose})
        await db["email_otps"].insert_one(
            {
                "id": str(uuid.uuid4()),
                "email": normalized_email,
                "purpose": purpose,
                "otp_hash": otp_hash,
                "attempts": 0,
                "created_at": now,
                "expires_at": now + timedelta(minutes=effective_ttl),
            }
        )
        await rate_col.delete_many({"email": normalized_email})
        await rate_col.insert_one({"email": normalized_email, "timestamps": recent_ts + [now.timestamp()]})

        mail_status = await send_auth_otp_email(
            normalized_email,
            otp_code,
            purpose_label,
            effective_ttl,
            request_id=req_id,
        )
        mail_sent = bool(mail_status.get("sent")) if isinstance(mail_status, dict) else bool(mail_status)

        if (provider_configured or purpose == "password_signup") and not mail_sent:
            await db["email_otps"].delete_many({"email": normalized_email, "purpose": purpose})
            raise HTTPException(
                status_code=503,
                detail="Unable to send verification code. Please try again shortly or continue with Google.",
            )

        resp: Dict[str, Any] = {
            "message": "Verification code sent to your email." if mail_sent else "Email verification code generated.",
            "email": _mask_email(normalized_email),
            "expires_in_seconds": effective_ttl * 60,
            "resend_after_seconds": cooldown_seconds,
            "delivery_mode": "email" if mail_sent else "sandbox_preview",
            "delivery_stage": mail_status.get("delivery_stage") if isinstance(mail_status, dict) else ("accepted_by_provider" if mail_sent else "sandbox_preview"),
        }
        if not mail_sent and settings.ENVIRONMENT.lower() != "production":
            resp["dev_otp_preview"] = otp_code
        return resp


async def _verify_email_otp_record(db, email: str, otp: str, purpose: str = "login") -> None:
    normalized_email = email.strip().lower()
    max_attempts = _otp_max_attempts()
    record = await db["email_otps"].find_one({"email": normalized_email, "purpose": purpose})
    now = datetime.now(timezone.utc)
    if not record:
        raise HTTPException(status_code=400, detail="Your code has expired. Request a new code.")
    exp = _ensure_utc(record.get("expires_at"))
    if exp and exp <= now:
        await db["email_otps"].delete_one({"email": normalized_email, "purpose": purpose})
        raise HTTPException(status_code=400, detail="Your code has expired. Request a new code.")
    if int(record.get("attempts") or 0) >= max_attempts:
        await db["email_otps"].delete_one({"email": normalized_email, "purpose": purpose})
        raise HTTPException(status_code=429, detail="Too many failed code attempts. Request a new verification code.")
    expected_hash = _hash_email_otp(normalized_email, purpose, otp.strip())
    if not secrets.compare_digest(expected_hash, str(record.get("otp_hash") or "")):
        await db["email_otps"].update_one({"email": normalized_email, "purpose": purpose}, {"$inc": {"attempts": 1}})
        raise HTTPException(status_code=401, detail="Incorrect verification code. Please try again.")

    # Atomic single-use deletion to prevent concurrent duplicate verifications
    if hasattr(db["email_otps"], "find_one_and_delete"):
        consumed = await db["email_otps"].find_one_and_delete({"email": normalized_email, "purpose": purpose, "otp_hash": expected_hash})
        if not consumed:
            raise HTTPException(status_code=400, detail="Your code has expired. Request a new code.")
    else:
        await db["email_otps"].delete_one({"email": normalized_email, "purpose": purpose})


@router.post("/email-otp/request")
@limiter.limit("5/minute")
async def request_email_otp(
    request: Request,
    payload: EmailOtpRequestPayload,
    db=Depends(get_mongo_db),
):
    """Send a single-use 6-digit verification code to user's email (Brevo HTTPS primary / verified Resend secondary)."""
    req_id = getattr(request.state, "request_id", None) or str(uuid.uuid4())
    return await _issue_email_otp(
        db,
        str(payload.email),
        purpose="login",
        purpose_label="Sign-In Verification",
        request_id=req_id,
    )


@router.post("/email-otp/verify")
@limiter.limit("10/minute")
async def verify_email_otp(
    request: Request,
    response: Response,
    payload: EmailOtpVerifyPayload,
    db=Depends(get_mongo_db),
):
    """Verify email OTP, mark email verified, honor 2FA if active, and create session."""
    if payload.is_registration and payload.accepted_terms is False:
        raise HTTPException(status_code=400, detail="Please accept the Terms of Service and Privacy Policy to continue.")

    normalized_email = str(payload.email).strip().lower()
    await _verify_email_otp_record(db, normalized_email, payload.otp, purpose="login")

    now = datetime.now(timezone.utc)
    user_dict = await db["users"].find_one({"email": normalized_email})
    if user_dict and payload.is_registration:
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists. Please sign in instead.",
        )

    if not user_dict:
        fallback_name = (payload.name or normalized_email.split("@")[0]).strip()[:50] or "Farmer"
        user_obj = MongoUser(
            name=fallback_name,
            email=normalized_email,
            preferred_language=payload.preferred_language or "en-US",
            role=UserRole.FARMER,
            password_hash="otp_only",
            email_verified=True,
            created_at=now,
        )
        user_dict = user_obj.model_dump()
        if payload.accepted_terms:
            user_dict["terms_accepted_at"] = now
        await db["users"].insert_one(user_dict)
    else:
        if user_dict.get("is_active") is False:
            raise HTTPException(status_code=403, detail="Account is deactivated.")
        try:
            await _maybe_await(
                db["users"].update_one(
                    {"_id": user_dict["_id"]},
                    {"$set": {"email_verified": True, "failed_login_attempts": 0, "locked_until": None, "last_login_at": now}},
                )
            )
        except Exception:
            pass
        user_dict["email_verified"] = True
        if user_dict.get("two_factor_enabled") and user_dict.get("totp_secret"):
            return await _issue_mfa_challenge(request, db, user_dict, remember_me=payload.remember_me)

    uid = str(user_dict.get("id") or user_dict.get("_id"))
    await _record_security_event(db, uid, "LOGIN_EMAIL_OTP_SUCCESS", request)
    return await _issue_session_tokens(request, response, db, user_dict, remember_me=payload.remember_me)


@router.post("/verify-email/request")
@limiter.limit("5/minute")
async def request_verify_own_email(
    request: Request,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Send an email verification code to the currently logged-in user's registered email."""
    if not current_user.email or current_user.email.endswith(".dragri.local"):
        raise HTTPException(status_code=400, detail="Add a valid email address in your profile first.")
    req_id = getattr(request.state, "request_id", None) or str(uuid.uuid4())
    return await _issue_email_otp(
        db,
        current_user.email,
        purpose="email_verify",
        purpose_label="Confirm Email Address",
        request_id=req_id,
    )


class VerifyEmailConfirmPayload(BaseModel):
    otp: str = Field(..., min_length=4, max_length=8)


@router.post("/verify-email/confirm")
async def confirm_own_email(
    request: Request,
    payload: VerifyEmailConfirmPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Confirm ownership of registered email address."""
    if not current_user.email:
        raise HTTPException(status_code=400, detail="No email configured.")
    await _verify_email_otp_record(db, current_user.email, payload.otp, purpose="email_verify")
    await db["users"].update_one({"id": str(current_user.id)}, {"$set": {"email_verified": True}})
    await _record_security_event(db, str(current_user.id), "EMAIL_VERIFIED", request)
    return {"email_verified": True, "message": "Email address verified successfully."}


class TwoFactorEnablePayload(BaseModel):
    code: str = Field(..., min_length=6, max_length=8)
    current_password: Optional[str] = None
    email_otp: Optional[str] = Field(default=None, min_length=4, max_length=8)


class TwoFactorDisablePayload(BaseModel):
    code: str = Field(..., min_length=4, max_length=16)
    current_password: Optional[str] = None


class TwoFactorVerifyLoginPayload(BaseModel):
    mfa_token: str
    code: str = Field(..., min_length=4, max_length=16)
    method: str = Field(default="totp")
    remember_me: bool = True


class MfaChallengeTokenPayload(BaseModel):
    mfa_token: str


def _get_password_hash_value(user_dict: dict) -> str:
    return str(user_dict.get("password_hash") or user_dict.get("hashed_password") or "")


def _requires_password_confirmation(user_dict: dict) -> bool:
    stored_hash = _get_password_hash_value(user_dict)
    return bool(stored_hash and stored_hash not in ("oauth2_managed", "otp_only", "guest_demo"))


def _verify_user_current_password_if_applicable(user_dict: dict, current_password: Optional[str]) -> None:
    if _requires_password_confirmation(user_dict):
        if not current_password or not str(current_password).strip():
            raise HTTPException(
                status_code=401,
                detail="Current password is required to verify this security change.",
            )
        stored_hash = _get_password_hash_value(user_dict)
        try:
            valid_pw = verify_password(current_password, stored_hash)
        except Exception:
            valid_pw = False
        if not valid_pw:
            raise HTTPException(status_code=401, detail="Current password verification failed.")


async def _verify_2fa_setup_reauth(
    db,
    user_dict: dict,
    current_password: Optional[str],
    email_otp: Optional[str],
) -> None:
    """Confirm ownership via current password OR a freshly issued email verification OTP."""
    if not _requires_password_confirmation(user_dict):
        return
    if email_otp and str(email_otp).strip():
        user_email = str(user_dict.get("email") or "").strip().lower()
        if not user_email or user_email.endswith(".dragri.local"):
            raise HTTPException(status_code=400, detail="Email verification code is unavailable for this account.")
        await _verify_email_otp_record(db, user_email, str(email_otp).strip(), purpose="mfa_setup_reauth")
        return
    _verify_user_current_password_if_applicable(user_dict, current_password)


@router.post("/2fa/setup-email-otp")
@limiter.limit("5/minute")
async def send_two_factor_setup_email_otp(
    request: Request,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Send a 6-digit email verification code as an alternative to typing current password during 2FA setup."""
    require_non_guest(current_user, "configure two-factor authentication")
    user_dict = await _find_user_by_identifier(db, current_user.id)
    if not user_dict:
        raise HTTPException(status_code=404, detail="User not found.")
    user_email = str(user_dict.get("email") or "").strip().lower()
    if not user_email or user_email.endswith(".dragri.local"):
        raise HTTPException(status_code=400, detail="Add a verified email address first to use email verification.")
    req_id = getattr(request.state, "request_id", None) or str(uuid.uuid4())
    return await _issue_email_otp(
        db,
        user_email,
        purpose="mfa_setup_reauth",
        purpose_label="Two-Factor Setup Verification",
        request_id=req_id,
    )


@router.post("/2fa/setup")
async def setup_two_factor(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Generate a new Base32 TOTP authenticator secret and otpauth URI without activating yet."""
    require_non_guest(current_user, "configure two-factor authentication")
    user_dict = await _find_user_by_identifier(db, current_user.id)
    if not user_dict:
        raise HTTPException(status_code=404, detail="User not found.")

    secret = generate_totp_secret()
    await db["users"].update_one(
        _user_db_filter(user_dict, str(current_user.id)),
        {"$set": {"pending_totp_secret": secret}},
    )
    account_label = user_dict.get("email") or user_dict.get("phone") or str(current_user.id)
    return {
        "secret": secret,
        "otpauth_uri": build_totp_uri(secret, account_label),
        "issuer": "Dr Agri AI",
        "requires_current_password": _requires_password_confirmation(user_dict),
    }


@router.post("/2fa/enable")
async def enable_two_factor(
    request: Request,
    response: Response,
    payload: TwoFactorEnablePayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Confirm authenticator 6-digit code, activate 2FA, rotate token_version, and return single-use backup codes."""
    require_non_guest(current_user, "enable two-factor authentication")
    user_dict = await _find_user_by_identifier(db, current_user.id)
    if not user_dict:
        raise HTTPException(status_code=404, detail="User not found.")

    await _verify_2fa_setup_reauth(db, user_dict, payload.current_password, payload.email_otp)
    pending_secret = user_dict.get("pending_totp_secret")
    if not pending_secret:
        raise HTTPException(status_code=400, detail="Start 2FA setup first before enabling.")

    ok, matched_step = verify_totp_code(pending_secret, payload.code)
    if not ok or matched_step is None:
        raise HTTPException(status_code=401, detail="Invalid 6-digit authenticator code. Check your clock sync and retry.")

    plain_codes, hashed_codes = generate_backup_codes(8)
    new_tv = int(user_dict.get("token_version") or 0) + 1
    try:
        await _maybe_await(
            db["users"].update_one(
                _user_db_filter(user_dict, str(current_user.id)),
                {
                    "$set": {
                        "two_factor_enabled": True,
                        "totp_secret": pending_secret,
                        "pending_totp_secret": None,
                        "last_totp_step": matched_step,
                        "backup_codes_hashes": hashed_codes,
                        "token_version": new_tv,
                    }
                },
            )
        )
    except PyMongoError as exc:
        logger.error("Enable 2FA DB failure request_id=%s exc=%s", getattr(request.state, "request_id", None), type(exc).__name__)
        raise HTTPException(status_code=503, detail="Our service is temporarily unavailable. Please try again later.")
    user_dict["two_factor_enabled"] = True
    user_dict["mfa_enrollment_required"] = False
    user_dict["token_version"] = new_tv
    user_dict["backup_codes_hashes"] = hashed_codes

    await _record_security_event(db, str(current_user.id), "MFA_ENABLED", request)
    if user_dict.get("email") and not str(user_dict["email"]).endswith(".dragri.local"):
        _schedule_background_alert(
            send_security_alert_email(
                user_dict["email"],
                "Two-Factor Authentication Enabled",
                "Authenticator-based 2FA is now active on your Dr Agri AI account. Keep your 8 recovery backup codes stored offline.",
            )
        )
    rem_me = True
    existing_rt = _extract_refresh_token(request)
    if existing_rt:
        try:
            sess_rec = await db["refresh_tokens"].find_one({"token_hash": hash_token(existing_rt)})
            if sess_rec is not None and "remember_me" in sess_rec:
                rem_me = bool(sess_rec.get("remember_me"))
        except Exception:
            pass
    fresh_session = await _issue_session_tokens(
        request,
        response,
        db,
        user_dict,
        remember_me=rem_me,
        mfa_verified=True,
    )
    return {
        "enabled": True,
        "backup_codes": plain_codes,
        "access_token": fresh_session["access_token"],
        "refresh_token": fresh_session["refresh_token"],
        "remember_me": fresh_session.get("remember_me", rem_me),
        "user": fresh_session["user"],
    }


@router.post("/2fa/disable")
async def disable_two_factor(
    request: Request,
    response: Response,
    payload: TwoFactorDisablePayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Verify current password + TOTP/backup code, disable 2FA, and rotate token_version."""
    require_mongo_db(db)
    user_dict = await _find_user_by_identifier(db, current_user.id)
    if not user_dict or not user_dict.get("two_factor_enabled"):
        raise HTTPException(status_code=400, detail="Two-factor authentication is not currently enabled.")

    _verify_user_current_password_if_applicable(user_dict, payload.current_password)
    secret = user_dict.get("totp_secret") or ""
    ok_totp, _ = verify_totp_code(secret, payload.code, last_used_step=user_dict.get("last_totp_step"))
    backup_hash = hash_token(normalize_backup_code(payload.code))
    ok_backup = backup_hash in (user_dict.get("backup_codes_hashes") or [])
    if not (ok_totp or ok_backup):
        raise HTTPException(status_code=401, detail="Invalid authenticator or backup recovery code.")

    new_tv = _safe_int(user_dict.get("token_version"), 0) + 1
    await _maybe_await(
        db["users"].update_one(
            _user_db_filter(user_dict, str(current_user.id)),
            {
                "$set": {
                    "two_factor_enabled": False,
                    "totp_secret": None,
                    "pending_totp_secret": None,
                    "last_totp_step": None,
                    "backup_codes_hashes": [],
                    "token_version": new_tv,
                }
            },
        )
    )
    user_dict["two_factor_enabled"] = False
    user_dict["backup_codes_hashes"] = []
    user_dict["token_version"] = new_tv

    await _record_security_event(db, str(current_user.id), "MFA_DISABLED", request)
    if user_dict.get("email") and not str(user_dict["email"]).endswith(".dragri.local"):
        _schedule_background_alert(
            send_security_alert_email(
                user_dict["email"],
                "Two-Factor Authentication Disabled",
                "Two-factor authentication was disabled on your account. If this was not you, reset your password immediately.",
            )
        )
    fresh_session = await _issue_session_tokens(request, response, db, user_dict)
    return {
        "enabled": False,
        "access_token": fresh_session["access_token"],
        "refresh_token": fresh_session["refresh_token"],
        "user": fresh_session["user"],
    }


@router.post("/2fa/backup-codes/regenerate")
async def regenerate_backup_codes(
    request: Request,
    payload: TwoFactorEnablePayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Invalidate previous recovery codes and issue 8 fresh single-use codes."""
    user_dict = await _find_user_by_identifier(db, current_user.id)
    if not user_dict or not user_dict.get("two_factor_enabled"):
        raise HTTPException(status_code=400, detail="Enable 2FA before regenerating backup codes.")

    _verify_user_current_password_if_applicable(user_dict, payload.current_password)
    ok_totp, step = verify_totp_code(user_dict.get("totp_secret") or "", payload.code, last_used_step=user_dict.get("last_totp_step"))
    if not ok_totp:
        raise HTTPException(status_code=401, detail="Enter a current 6-digit authenticator code to regenerate recovery codes.")

    plain_codes, hashed_codes = generate_backup_codes(8)
    await db["users"].update_one(
        {"_id": user_dict["_id"]},
        {"$set": {"backup_codes_hashes": hashed_codes, "last_totp_step": step}},
    )
    await _record_security_event(db, str(current_user.id), "MFA_BACKUP_CODES_REGENERATED", request)
    return {"backup_codes": plain_codes, "backup_codes_remaining": len(plain_codes)}


def _decode_mfa_challenge_jwt(mfa_token: str) -> dict:
    try:
        payload = jwt.decode(mfa_token, settings.SECRET_KEY, algorithms=[ALGORITHM])
        if payload.get("type") != "mfa_challenge" or not payload.get("sub") or not payload.get("jti"):
            raise HTTPException(status_code=401, detail="Invalid 2FA verification token.")
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="2FA verification session expired. Please sign in again.")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid 2FA verification session.")


@router.post("/2fa/email-otp")
@limiter.limit("5/minute")
async def send_mfa_email_otp(
    request: Request,
    payload: MfaChallengeTokenPayload,
    db=Depends(get_mongo_db),
):
    """Send a fallback 2FA verification code via email while user completes challenge."""
    decoded = _decode_mfa_challenge_jwt(payload.mfa_token)
    user_dict = await _find_user_by_identifier(db, decoded["sub"])
    if not user_dict or not user_dict.get("email"):
        raise HTTPException(status_code=400, detail="Email 2FA is unavailable for this account.")
    req_id = getattr(request.state, "request_id", None) or str(uuid.uuid4())
    return await _issue_email_otp(
        db,
        user_dict["email"],
        purpose="mfa_2fa",
        purpose_label="Two-Factor Sign-In",
        request_id=req_id,
    )


@router.post("/2fa/verify-login")
@limiter.limit("10/minute")
async def verify_two_factor_login(
    request: Request,
    response: Response,
    payload: TwoFactorVerifyLoginPayload,
    db=Depends(get_mongo_db),
):
    """Verify TOTP / single-use Backup Code / Email 2FA OTP to finish sign-in and mint session tokens."""
    decoded = _decode_mfa_challenge_jwt(payload.mfa_token)
    uid = str(decoded["sub"])
    jti = str(decoded["jti"])
    remember_me = bool(payload.remember_me if "rm" not in decoded else decoded["rm"])

    challenge_rec = await db["mfa_challenges"].find_one({"jti": jti, "user_id": uid})
    if challenge_rec and int(challenge_rec.get("attempts") or 0) >= 5:
        await _maybe_await(db["mfa_challenges"].delete_one({"jti": jti}))
        raise HTTPException(status_code=429, detail="Too many failed 2FA attempts. Sign in with password again.")

    user_dict = await _find_user_by_identifier(db, uid)
    if not user_dict or not user_dict.get("two_factor_enabled"):
        raise HTTPException(status_code=401, detail="Account or 2FA state invalid.")
    if user_dict.get("is_active") is False:
        raise HTTPException(status_code=403, detail="Account is deactivated.")

    method = str(payload.method or "totp").strip().lower()
    verified = False
    if method == "totp":
        ok_totp, step = verify_totp_code(
            user_dict.get("totp_secret") or "",
            payload.code,
            last_used_step=user_dict.get("last_totp_step"),
        )
        if ok_totp and step is not None:
            verified = True
            await db["users"].update_one({"_id": user_dict["_id"]}, {"$set": {"last_totp_step": step}})
    elif method == "backup_code":
        b_hash = hash_token(normalize_backup_code(payload.code))
        if b_hash in (user_dict.get("backup_codes_hashes") or []):
            verified = True
            await db["users"].update_one({"_id": user_dict["_id"]}, {"$pull": {"backup_codes_hashes": b_hash}})
            user_dict["backup_codes_hashes"] = [h for h in (user_dict.get("backup_codes_hashes") or []) if h != b_hash]
    elif method == "email_otp":
        if not user_dict.get("email"):
            raise HTTPException(status_code=400, detail="Account email unavailable.")
        await _verify_email_otp_record(db, user_dict["email"], payload.code, purpose="mfa_2fa")
        verified = True
    else:
        raise HTTPException(status_code=400, detail="Unsupported 2FA verification method.")

    if not verified:
        try:
            await _maybe_await(db["mfa_challenges"].update_one({"jti": jti}, {"$inc": {"attempts": 1}}))
        except Exception:
            pass
        await _record_security_event(db, uid, "LOGIN_2FA_FAILED", request, {"method": method})
        raise HTTPException(status_code=401, detail="Invalid two-factor verification code.")

    try:
        await _maybe_await(db["mfa_challenges"].delete_one({"jti": jti}))
    except Exception:
        pass
    await _record_security_event(db, uid, "LOGIN_2FA_SUCCESS", request, {"method": method})
    return await _issue_session_tokens(request, response, db, user_dict, remember_me=remember_me, mfa_verified=True)


@router.get("/security-events")
async def list_security_events(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Returns the user's recent authentication & session security audit timeline."""
    uid = str(current_user.id)
    cursor = db["security_audit_logs"].find({"user_id": uid}).sort("created_at", -1)
    rows = await cursor.to_list(length=30)
    events = []
    for row in rows:
        ts = _ensure_utc(row.get("created_at"))
        events.append(
            {
                "id": str(row.get("id") or row.get("_id")),
                "event_type": row.get("event_type"),
                "ip_address": row.get("ip_address") or "Unknown",
                "user_agent": row.get("user_agent") or "Web Browser",
                "details": row.get("details") or {},
                "created_at": ts.isoformat() if ts else None,
            }
        )
    return {"events": events}


# ─── Guest Demonstration Session (Section 03.06) ──────────────────────────────

@router.post("/guest-demo")
@limiter.limit("10/minute")
async def start_guest_demo(request: Request, response: Response, db=Depends(get_mongo_db)):
    """Provision an isolated demo farmer session when enabled (disabled in production unless explicitly allowed)."""
    require_mongo_db(db)
    if settings.ENVIRONMENT.lower() == "production" and not settings.ALLOW_DEMO_AUTH:
        raise HTTPException(status_code=403, detail="Guest demonstration login is disabled in production.")
    demo_email = "demo_farmer@dragri.ai"
    try:
        user_dict = await db["users"].find_one({"email": demo_email})
        if not user_dict:
            demo_user = MongoUser(
                name="Guest Farmer (Demo)",
                email=demo_email,
                role=UserRole.FARMER,
                password_hash="guest_demo",
                location="Mandya, Karnataka",
                district="Mandya",
                village="Maddur",
                is_onboarded=True,
                is_guest=True,
                preferred_language="en-US",
                farm_details={"primary_crop": "Tomato", "total_acreage": "4", "type": "Smallholder"},
                created_at=datetime.now(timezone.utc),
            )
            user_dict = demo_user.model_dump()
            await db["users"].insert_one(user_dict)
    except PyMongoError as exc:
        logger.error("Guest demo DB failure request_id=%s exc=%s", getattr(request.state, "request_id", None), type(exc).__name__)
        raise HTTPException(status_code=503, detail="Our service is temporarily unavailable. Please try again later.")

    uid = str(user_dict.get("id") or user_dict.get("_id"))
    await _record_security_event(db, uid, "GUEST_DEMO_LOGIN", request)
    return await _issue_session_tokens(request, response, db, user_dict, remember_me=False)


# ─── Optional Passkey / Biometric WebAuthn (Section 03.14) ────────────────────

class PasskeyRegisterVerifyPayload(BaseModel):
    credential_id: str
    public_key_spki_b64: str
    client_data_json_b64: str
    device_name: Optional[str] = "Biometric Passkey"


class PasskeyLoginOptionsPayload(BaseModel):
    email: Optional[str] = None


class PasskeyLoginVerifyPayload(BaseModel):
    credential_id: str
    client_data_json_b64: str
    authenticator_data_b64: str
    signature_b64: str


def _b64url_decode(data: str) -> bytes:
    padding = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode(data + padding)


def _validate_webauthn_origin(client_data: dict) -> None:
    """Verify WebAuthn clientDataJSON origin belongs to an approved Dr Agri AI origin."""
    origin = (client_data.get("origin") or "").strip().rstrip("/")
    if not origin:
        raise HTTPException(status_code=400, detail="Missing WebAuthn origin in clientDataJSON.")

    allowed = {
        settings.RP_ORIGIN.strip().rstrip("/"),
        settings.FRONTEND_URL.strip().rstrip("/"),
        f"https://{settings.RP_ID}".strip().rstrip("/"),
        f"http://{settings.RP_ID}:5173",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
    }
    for item in (settings.ALLOWED_FRONTEND_ORIGINS or "").split(","):
        cleaned = item.strip().rstrip("/")
        if cleaned:
            allowed.add(cleaned)

    if origin not in allowed:
        raise HTTPException(status_code=400, detail="Untrusted WebAuthn origin.")


@router.post("/passkey/register/options")
async def passkey_register_options(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    challenge = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode("utf-8").rstrip("=")
    now = datetime.now(timezone.utc)
    await db["webauthn_challenges"].insert_one(
        {
            "challenge": challenge,
            "user_id": str(current_user.id),
            "purpose": "register",
            "expires_at": now + timedelta(minutes=5),
        }
    )
    return {
        "challenge": challenge,
        "rp": {"name": settings.RP_NAME, "id": settings.RP_ID},
        "user": {
            "id": base64.urlsafe_b64encode(str(current_user.id).encode("utf-8")).decode("utf-8").rstrip("="),
            "name": current_user.email or current_user.phone or current_user.id,
            "displayName": current_user.name,
        },
        "pubKeyCredParams": [{"type": "public-key", "alg": -7}],
        "authenticatorSelection": {"userVerification": "preferred"},
        "timeout": 60000,
    }


@router.post("/passkey/register/verify")
async def passkey_register_verify(
    payload: PasskeyRegisterVerifyPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    try:
        client_data = json.loads(_b64url_decode(payload.client_data_json_b64).decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid clientDataJSON.")

    if client_data.get("type") != "webauthn.create":
        raise HTTPException(status_code=400, detail="Invalid WebAuthn registration type.")
    _validate_webauthn_origin(client_data)

    challenge = client_data.get("challenge")
    ch_doc = await db["webauthn_challenges"].find_one_and_delete(
        {"challenge": challenge, "user_id": str(current_user.id), "purpose": "register"}
    )
    if not ch_doc:
        raise HTTPException(status_code=400, detail="Passkey registration challenge expired or invalid.")

    # Validate SPKI EC public key is parseable
    try:
        spki_bytes = _b64url_decode(payload.public_key_spki_b64)
        serialization.load_der_public_key(spki_bytes)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid passkey public key format.")

    passkey_doc = {
        "credential_id": payload.credential_id,
        "public_key_spki_b64": payload.public_key_spki_b64,
        "device_name": payload.device_name or "Biometric Passkey",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db["users"].update_one(
        {"id": str(current_user.id)},
        {"$push": {"passkeys": passkey_doc}},
    )
    return {"message": "Passkey registered successfully.", "passkey": passkey_doc}


@router.post("/passkey/login/options")
async def passkey_login_options(
    payload: Optional[PasskeyLoginOptionsPayload] = None,
    db=Depends(get_mongo_db),
):
    challenge = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode("utf-8").rstrip("=")
    now = datetime.now(timezone.utc)
    allow_credentials = []

    if payload and payload.email:
        user_doc = await db["users"].find_one({"email": payload.email.strip().lower()})
        if user_doc:
            for pk in user_doc.get("passkeys", []):
                allow_credentials.append({"type": "public-key", "id": pk["credential_id"]})

    await db["webauthn_challenges"].insert_one(
        {
            "challenge": challenge,
            "purpose": "login",
            "expires_at": now + timedelta(minutes=5),
        }
    )
    return {
        "challenge": challenge,
        "rpId": settings.RP_ID,
        "allowCredentials": allow_credentials,
        "userVerification": "preferred",
        "timeout": 60000,
    }


@router.post("/passkey/login/verify")
@limiter.limit("10/minute")
async def passkey_login_verify(
    request: Request,
    response: Response,
    payload: PasskeyLoginVerifyPayload,
    db=Depends(get_mongo_db),
):
    try:
        client_data_bytes = _b64url_decode(payload.client_data_json_b64)
        client_data = json.loads(client_data_bytes.decode("utf-8"))
        auth_data_bytes = _b64url_decode(payload.authenticator_data_b64)
        signature_bytes = _b64url_decode(payload.signature_b64)
    except Exception:
        raise HTTPException(status_code=400, detail="Malformed passkey assertion payload.")

    if client_data.get("type") != "webauthn.get":
        raise HTTPException(status_code=400, detail="Invalid WebAuthn assertion type.")
    _validate_webauthn_origin(client_data)

    ch_doc = await db["webauthn_challenges"].find_one_and_delete(
        {"challenge": client_data.get("challenge"), "purpose": "login"}
    )
    if not ch_doc:
        raise HTTPException(status_code=401, detail="Passkey login challenge expired or invalid.")

    user_dict = await db["users"].find_one({"passkeys.credential_id": payload.credential_id})
    if not user_dict:
        raise HTTPException(status_code=401, detail="Passkey credential not recognized.")

    if user_dict.get("is_active") is False:
        raise HTTPException(status_code=403, detail="Account is deactivated.")

    matching_pk = next(
        (pk for pk in user_dict.get("passkeys", []) if pk.get("credential_id") == payload.credential_id),
        None,
    )
    if not matching_pk:
        raise HTTPException(status_code=401, detail="Passkey credential mismatch.")

    try:
        pub_key = serialization.load_der_public_key(_b64url_decode(matching_pk["public_key_spki_b64"]))
        signed_data = auth_data_bytes + hashlib.sha256(client_data_bytes).digest()
        pub_key.verify(signature_bytes, signed_data, ec.ECDSA(hashes.SHA256()))
    except Exception:
        raise HTTPException(status_code=401, detail="Passkey signature verification failed.")

    uid = str(user_dict.get("id") or user_dict.get("_id"))
    await _record_security_event(db, uid, "LOGIN_PASSKEY_SUCCESS", request, {"credential_id": payload.credential_id[:24]})
    return await _issue_session_tokens(request, response, db, user_dict)


@router.get("/me", response_model=UserResponse)
async def read_users_me(current_user: UserResponse = Depends(get_current_user)) -> Any:
    """Get current user profile."""
    return current_user


class OnboardingRequest(BaseModel):
    location: Optional[str] = ""
    crops: List[str] = []
    farm_size: Optional[str] = None
    preferred_language: Optional[str] = None
    state: Optional[str] = None
    district: Optional[str] = None
    village: Optional[str] = None
    farm_type: Optional[str] = None
    soil_type: Optional[str] = None
    irrigation: Optional[str] = None
    alert_preferences: Optional[List[str]] = None
    onboarding_step: Optional[int] = None
    is_onboarded: Optional[bool] = True
    onboarding_skipped: Optional[bool] = None
    idempotency_key: Optional[str] = None

    @field_validator("farm_size", mode="before")
    @classmethod
    def coerce_farm_size(cls, v):
        if v is None or v == "":
            return None
        return str(v)


@router.post("/onboarding", response_model=UserResponse)
async def complete_onboarding(
    data: OnboardingRequest,
    x_idempotency_key: Optional[str] = Header(default=None, alias="X-Idempotency-Key"),
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
) -> Any:
    """Save partial or completed 5-step farmer onboarding profile idempotently."""
    require_mongo_db(db)
    user_dict = await _find_user_by_identifier(db, current_user.id)
    if not user_dict:
        raise HTTPException(status_code=404, detail="User not found")

    idem_raw = (x_idempotency_key or data.idempotency_key or "").strip()[:128]
    scoped_idem = f"{current_user.id}:{idem_raw}" if idem_raw else None
    if scoped_idem:
        try:
            prior = await db["onboarding_idempotency"].find_one({"idempotency_key": scoped_idem})
            if prior:
                return _serialize_user_response(
                    user_dict,
                    str(user_dict.get("id") or user_dict.get("_id") or current_user.id),
                )
        except Exception:
            pass

    existing_farm = dict(user_dict.get("farm_details") or {})
    if data.crops:
        existing_farm["primary_crop"] = data.crops[0]
        existing_farm["crops"] = data.crops
    if data.farm_size:
        existing_farm["total_acreage"] = data.farm_size
    if data.farm_type:
        existing_farm["type"] = data.farm_type
    if data.soil_type:
        existing_farm["soil_type"] = data.soil_type
    if data.irrigation:
        existing_farm["irrigation"] = data.irrigation
    if data.alert_preferences is not None:
        existing_farm["alert_preferences"] = data.alert_preferences

    update_fields: Dict[str, Any] = {
        "farm_details": existing_farm,
        "onboarding_updated_at": datetime.now(timezone.utc),
    }
    if data.is_onboarded is not None:
        update_fields["is_onboarded"] = bool(data.is_onboarded)
    if data.onboarding_skipped is not None:
        update_fields["onboarding_skipped"] = bool(data.onboarding_skipped)
    if data.onboarding_step is not None:
        update_fields["onboarding_step"] = int(data.onboarding_step)
    loc_val = (data.location or "").strip() or ", ".join(
        p for p in [(data.village or "").strip(), (data.district or "").strip(), (data.state or "").strip()] if p
    )
    if loc_val:
        update_fields["location"] = loc_val
    if data.preferred_language:
        update_fields["preferred_language"] = data.preferred_language
    if data.district:
        update_fields["district"] = data.district
    if data.village:
        update_fields["village"] = data.village
    if data.state:
        existing_farm["state"] = data.state

    try:
        await _maybe_await(db["users"].update_one(_user_db_filter(user_dict, current_user.id), {"$set": update_fields}))
    except PyMongoError as exc:
        logger.error("Onboarding DB update failure (%s)", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Our service is temporarily unavailable. Please try again later.")

    if scoped_idem:
        try:
            await _maybe_await(
                db["onboarding_idempotency"].insert_one(
                    {
                        "idempotency_key": scoped_idem,
                        "user_id": str(current_user.id),
                        "completed_at": datetime.now(timezone.utc),
                    }
                )
            )
        except Exception:
            pass

    updated_user = await _find_user_by_identifier(db, current_user.id) or {**user_dict, **update_fields}
    return _serialize_user_response(updated_user, str(updated_user.get("id") or updated_user.get("_id") or current_user.id))


class ProfileUpdateRequest(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    location: Optional[str] = None
    district: Optional[str] = None
    village: Optional[str] = None
    preferred_language: Optional[str] = None
    avatar_url: Optional[str] = None
    farm_details: Optional[dict] = None
    notifications: Optional[dict] = None
    privacy_settings: Optional[dict] = None
    appearance: Optional[str] = None


@router.put("/profile", response_model=UserResponse)
async def update_profile(
    data: ProfileUpdateRequest,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
) -> Any:
    """Update the current user's profile fields."""
    require_mongo_db(db)
    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return current_user

    user_dict = await _find_user_by_identifier(db, current_user.id)
    if not user_dict:
        raise HTTPException(status_code=404, detail="User not found")

    await _safe_user_update(db, user_dict, update_data, fallback_id=current_user.id)

    updated_user = await _find_user_by_identifier(db, current_user.id) or user_dict
    return _serialize_user_response(updated_user, str(updated_user.get("id") or updated_user.get("_id") or current_user.id))


@router.post("/avatar", response_model=UserResponse)
async def upload_avatar(
    file: UploadFile = File(...),
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Upload a new profile picture and update the user's avatar_url."""
    require_mongo_db(db)
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image.")

    file_bytes = await file.read()
    image_url = ""
    if settings.CLOUDINARY_CLOUD_NAME:
        try:
            upload_result = cloudinary.uploader.upload(file_bytes, folder="avatars")
            image_url = upload_result.get("secure_url")
        except Exception as e:
            logger.warning("Cloudinary avatar upload failed (%s)", type(e).__name__)
            raise HTTPException(status_code=503, detail="Failed to upload image to cloud storage. Please try again.")
    else:
        encoded = base64.b64encode(file_bytes).decode("utf-8")
        image_url = f"data:{file.content_type};base64,{encoded}"

    user_dict = await _find_user_by_identifier(db, current_user.id)
    if user_dict:
        await _safe_user_update(db, user_dict, {"avatar_url": image_url}, fallback_id=current_user.id)
    updated_user = await _find_user_by_identifier(db, current_user.id) or user_dict or {"id": current_user.id, "avatar_url": image_url}
    return _serialize_user_response(updated_user, str(updated_user.get("id") or updated_user.get("_id") or current_user.id))


class ChangePasswordRequest(BaseModel):
    old_password: str
    new_password: str


@router.put("/change-password")
async def change_password(
    request: Request,
    response: Response,
    data: ChangePasswordRequest,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Securely change password, enforce policy, and immediately invalidate other sessions via token_version."""
    require_non_guest(current_user, "modify password settings")
    user_dict = await _find_user_by_identifier(db, current_user.id)
    if not user_dict:
        raise HTTPException(status_code=404, detail="User not found.")

    stored_hash = user_dict.get("password_hash", "")
    if stored_hash in ("oauth2_managed", "otp_only", "guest_demo"):
        raise HTTPException(status_code=400, detail="Password login is not enabled for this account.")

    if not verify_password(data.old_password, stored_hash):
        raise HTTPException(status_code=400, detail="Incorrect old password.")

    if data.new_password == data.old_password:
        raise HTTPException(status_code=400, detail="New password must be different from your current password.")

    try:
        validate_password_policy(
            data.new_password,
            email=user_dict.get("email"),
            name=user_dict.get("name"),
        )
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))

    now = datetime.now(timezone.utc)
    new_hash = get_password_hash(data.new_password)
    new_tv = int(user_dict.get("token_version") or 0) + 1
    await db["users"].update_one(
        {"_id": user_dict["_id"]},
        {"$set": {"password_hash": new_hash, "token_version": new_tv, "password_updated_at": now}},
    )
    user_dict["password_hash"] = new_hash
    user_dict["token_version"] = new_tv
    try:
        await _maybe_await(
            db["refresh_tokens"].update_many(
                {"user_id": str(current_user.id), "revoked_at": None},
                {"$set": {"revoked": True, "revoked_at": now}},
            )
        )
    except Exception:
        pass
    await _record_security_event(db, str(current_user.id), "PASSWORD_CHANGED", request)
    if user_dict.get("email") and not str(user_dict["email"]).endswith(".dragri.local"):
        _schedule_background_alert(
            send_security_alert_email(
                user_dict["email"],
                "Password Changed",
                "Your Dr Agri AI password was updated and all other logged-in sessions were terminated.",
            )
        )
    fresh = await _issue_session_tokens(request, response, db, user_dict)
    return {
        "message": "Password changed successfully",
        "access_token": fresh["access_token"],
        "refresh_token": fresh["refresh_token"],
    }


def _is_usable_frontend_url(url: str) -> bool:
    if not url or not (url.startswith("https://") or url.startswith("http://")):
        return False
    low = url.lower()
    if any(tok in low for tok in ("your_frontend_url", "your-", "placeholder", "replace-with")):
        return False
    return True


def _resolve_reset_frontend_url(request: Request) -> str:
    configured = (os.getenv("FRONTEND_URL") or getattr(settings, "FRONTEND_URL", "") or "").strip().rstrip("/")
    req_origin = (request.headers.get("origin") or "").strip().rstrip("/")
    if req_origin:
        allowed = [o.strip().rstrip("/") for o in (settings.ALLOWED_FRONTEND_ORIGINS or "").split(",") if o.strip()]
        is_vercel_origin = req_origin.startswith("https://") and req_origin.endswith(".vercel.app")
        if req_origin in allowed or req_origin == "https://dragri-ai.vercel.app" or is_vercel_origin:
            if (
                not _is_usable_frontend_url(configured)
                or "localhost" in configured.lower()
                or "127.0.0.1" in configured.lower()
                or req_origin == configured
            ):
                return req_origin
    if not _is_usable_frontend_url(configured):
        return "https://dragri-ai.vercel.app"
    if settings.ENVIRONMENT.lower() == "production" and (
        "localhost" in configured.lower() or "127.0.0.1" in configured.lower()
    ):
        return "https://dragri-ai.vercel.app"
    return configured


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


@router.post("/forgot-password")
@limiter.limit("5/minute")
async def forgot_password(request: Request, data: ForgotPasswordRequest, db=Depends(get_mongo_db)):
    """Send single-use password reset email without leaking account existence."""
    require_mongo_db(db)
    normalized_email = data.email.strip().lower()
    try:
        user_dict = await db["users"].find_one({"email": normalized_email})
        if not user_dict:
            return {"message": "If an account with that email exists, a reset link has been sent."}

        uid = str(user_dict.get("id") or user_dict.get("_id"))
        expires = timedelta(minutes=15)
        reset_token = create_reset_token(subject=uid, expires_delta=expires)
        decoded = jwt.decode(reset_token, settings.SECRET_KEY, algorithms=[ALGORITHM])

        await db["password_reset_tokens"].insert_one(
            {
                "jti": decoded["jti"],
                "user_id": uid,
                "used": False,
                "expires_at": datetime.now(timezone.utc) + expires,
            }
        )
    except PyMongoError as exc:
        logger.error("Forgot password DB failure request_id=%s exc=%s", getattr(request.state, "request_id", None), type(exc).__name__)
        raise HTTPException(status_code=503, detail="Our service is temporarily unavailable. Please try again later.")

    req_id = getattr(request.state, "request_id", None) or str(uuid.uuid4())
    frontend_base = _resolve_reset_frontend_url(request)
    reset_link = f"{frontend_base}/reset-password?token={reset_token}"
    raw_reset = send_reset_password_email(user_dict["email"], reset_link, request_id=req_id)
    mail_status = await raw_reset if inspect.isawaitable(raw_reset) else raw_reset
    success = bool(mail_status.get("sent")) if isinstance(mail_status, dict) else bool(mail_status)
    if not success and settings.ENVIRONMENT.lower() == "production":
        raise HTTPException(
            status_code=503,
            detail="Unable to send reset email right now. Please try again later.",
        )

    resp: Dict[str, Any] = {"message": "If an account with that email exists, a reset link has been sent."}
    if not success and settings.ENVIRONMENT.lower() != "production":
        resp["dev_reset_link"] = reset_link
    return resp


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str


@router.post("/reset-password")
async def reset_password(data: ResetPasswordRequest, request: Request = None, db=Depends(get_mongo_db)):
    """Reset password using dedicated single-use reset token and revoke existing sessions."""
    try:
        payload = jwt.decode(data.token, settings.SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
        token_type = payload.get("type")
        jti = payload.get("jti")
        if user_id is None or token_type != "reset" or not jti:
            raise HTTPException(status_code=400, detail="Invalid reset token.")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=400, detail="Reset link has expired.")
    except jwt.PyJWTError:
        raise HTTPException(status_code=400, detail="Invalid reset link.")

    try:
        validate_password_policy(data.new_password)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))

    token_record = await db["password_reset_tokens"].find_one_and_update(
        {"jti": jti, "user_id": user_id, "used": False},
        {"$set": {"used": True, "used_at": datetime.now(timezone.utc)}},
    )
    if not token_record:
        raise HTTPException(status_code=400, detail="Reset link has already been used or is invalid.")

    user_dict = await _find_user_by_identifier(db, user_id)
    if not user_dict:
        raise HTTPException(status_code=404, detail="User not found.")

    now = datetime.now(timezone.utc)
    new_hash = get_password_hash(data.new_password)
    await db["users"].update_one(
        {"_id": user_dict["_id"]},
        {
            "$set": {"password_hash": new_hash, "failed_login_attempts": 0, "locked_until": None, "password_updated_at": now},
            "$inc": {"token_version": 1},
        },
    )
    # Revoke all existing refresh sessions on password reset
    await db["refresh_tokens"].update_many(
        {"user_id": str(user_id), "revoked_at": None},
        {"$set": {"revoked": True, "revoked_at": now}},
    )
    await _record_security_event(db, str(user_id), "PASSWORD_RESET", request, {"method": "email_reset_token"})

    return {"message": "Password reset successfully. You can now log in."}


@router.delete("/account")
async def delete_account(
    response: Response,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Permanently delete user account and cascade-remove personal user records."""
    require_non_guest(current_user, "delete the demonstration account")
    uid = str(current_user.id)
    result = await db["users"].delete_one({"id": uid})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="User not found")

    for collection in [
        "refresh_tokens",
        "disease_reports",
        "farm_plots",
        "crops",
        "crop_tasks",
        "expenses",
        "revenues",
        "org_members",
        "subscriptions",
        "tickets",
    ]:
        try:
            await db[collection].delete_many({"user_id": uid})
        except Exception:
            pass

    clear_refresh_cookie(response)
    return {"message": "Account successfully deleted"}
