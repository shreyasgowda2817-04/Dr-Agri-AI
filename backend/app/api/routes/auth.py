import base64
import hashlib
import json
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
from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile, status
from pydantic import BaseModel, EmailStr, Field

from app.api.dependencies import get_current_user
from app.core.config import settings
from app.core.database import get_mongo_db
from app.core.rate_limit import limiter
from app.core.security import (
    ALGORITHM,
    create_access_token,
    create_refresh_token,
    create_reset_token,
    get_password_hash,
    hash_token,
    verify_password,
)
from app.models.mongo_models import MongoRefreshToken, MongoUser, UserRole
from app.models.user import UserCreate, UserResponse
from app.services.email import send_reset_password_email

if settings.CLOUDINARY_CLOUD_NAME:
    cloudinary.config(
        cloud_name=settings.CLOUDINARY_CLOUD_NAME,
        api_key=settings.CLOUDINARY_API_KEY,
        api_secret=settings.CLOUDINARY_API_SECRET,
        secure=True,
    )

router = APIRouter()


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if not dt or not isinstance(dt, datetime):
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


async def _find_user_by_identifier(db, user_id: str) -> Optional[dict]:
    user_dict = await db["users"].find_one({"id": user_id})
    if not user_dict:
        try:
            user_dict = await db["users"].find_one({"_id": ObjectId(user_id)})
        except Exception:
            pass
    return user_dict


def _extract_refresh_token(request: Request, payload: Any = None) -> Optional[str]:
    token = request.cookies.get("refresh_token")
    if not token and payload and getattr(payload, "refresh_token", None):
        token = payload.refresh_token
    if not token:
        token = request.headers.get("X-Refresh-Token")
    return token


async def _issue_session_tokens(request: Request, response: Response, db, user_dict: dict) -> dict:
    user_id = str(user_dict.get("id") or user_dict.get("_id"))
    access_token = create_access_token(subject=user_id)
    refresh_token = create_refresh_token(subject=user_id)

    refresh_record = MongoRefreshToken(
        user_id=user_id,
        token_hash=hash_token(refresh_token),
        expires_at=datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
        user_agent=request.headers.get("user-agent"),
        ip_address=request.client.host if request.client else None,
    )
    await db["refresh_tokens"].insert_one(refresh_record.model_dump())
    set_refresh_cookie(response, refresh_token)

    normalized = dict(user_dict)
    normalized["id"] = user_id
    if "_id" in normalized:
        normalized["_id"] = str(normalized["_id"])
    user_response = UserResponse.model_validate(normalized)
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "user": user_response,
    }


def set_refresh_cookie(response: Response, refresh_token: str):
    """Set secure HttpOnly cookie for refresh token."""
    response.set_cookie(
        key="refresh_token",
        value=refresh_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        domain=settings.COOKIE_DOMAIN,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600,
        path="/",
    )


def clear_refresh_cookie(response: Response):
    """Clear refresh token cookie on logout or invalid session."""
    response.delete_cookie(
        key="refresh_token",
        path="/",
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        domain=settings.COOKIE_DOMAIN,
    )


@router.post("/register", status_code=status.HTTP_201_CREATED)
@limiter.limit("5/minute")
async def register(request: Request, response: Response, user_in: UserCreate, db=Depends(get_mongo_db)) -> Any:
    """Register a new farmer account in MongoDB, create persistent session, and return tokens."""
    if not user_in.email:
        raise HTTPException(status_code=400, detail="Email is required for email registration.")

    normalized_email = user_in.email.strip().lower()
    existing_user = await db["users"].find_one({"email": normalized_email})
    if existing_user:
        raise HTTPException(
            status_code=400,
            detail="The user with this email already exists in the system.",
        )

    # Security: Public registration always creates a FARMER account regardless of client payload
    new_user = MongoUser(
        name=user_in.name.strip(),
        email=normalized_email,
        phone=user_in.phone.strip() if user_in.phone else None,
        preferred_language=user_in.preferred_language or "en-US",
        role=UserRole.FARMER,
        password_hash=get_password_hash(user_in.password),
        created_at=datetime.now(timezone.utc),
    )

    await db["users"].insert_one(new_user.model_dump())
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
    session_payload = await _issue_session_tokens(request, response, db, new_user.model_dump())
    user_dump = session_payload["user"].model_dump()
    return {**session_payload, **user_dump}


class RefreshTokenPayload(BaseModel):
    refresh_token: Optional[str] = None


@router.post("/login")
@limiter.limit("10/minute")
async def login(request: Request, response: Response, db=Depends(get_mongo_db)) -> Any:
    """OAuth2 form-data or JSON compatible token login with secure refresh cookie."""
    email = ""
    password = ""

    content_type = request.headers.get("content-type", "")
    if "application/json" in content_type:
        try:
            body = await request.json()
            email = (body.get("email") or body.get("username") or "").strip().lower()
            password = body.get("password") or ""
        except Exception:
            pass

    if not email:
        try:
            form = await request.form()
            email = (form.get("username") or form.get("email") or "").strip().lower()
            password = form.get("password") or ""
        except Exception:
            pass

    if not email or not password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email and password are required.",
        )

    user_dict = await db["users"].find_one({"email": email})
    if not user_dict:
        user_dict = await db["users"].find_one({"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}})

    stored_hash = user_dict.get("password_hash") or user_dict.get("hashed_password") if user_dict else None
    if not user_dict or not stored_hash or stored_hash in ("oauth2_managed", "otp_only", "guest_demo"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        valid_pw = verify_password(password, stored_hash)
    except Exception:
        valid_pw = False

    if not valid_pw:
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

    return await _issue_session_tokens(request, response, db, user_dict)


@router.post("/refresh")
async def refresh_session(
    request: Request,
    response: Response,
    payload: Optional[RefreshTokenPayload] = None,
    db=Depends(get_mongo_db),
) -> Any:
    """Restore or refresh authentication session with rotation and 30s concurrency grace window."""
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
    session_record = await db["refresh_tokens"].find_one({"token_hash": t_hash})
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
            clear_refresh_cookie(response)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session expired after token rotation. Please log in again.",
            )

    user_dict = await _find_user_by_identifier(db, user_id)
    if not user_dict:
        clear_refresh_cookie(response)
        raise HTTPException(status_code=401, detail="User account not found.")

    if user_dict.get("is_active") is False:
        clear_refresh_cookie(response)
        raise HTTPException(status_code=403, detail="Account is deactivated.")

    normalized = dict(user_dict)
    normalized["id"] = str(normalized.get("id") or normalized.get("_id"))
    if "_id" in normalized:
        normalized["_id"] = str(normalized["_id"])
    user_response = UserResponse.model_validate(normalized)

    if in_grace_window:
        # Avoid spinning new refresh rows during concurrent in-flight requests
        return {
            "access_token": create_access_token(subject=normalized["id"]),
            "refresh_token": token,
            "token_type": "bearer",
            "user": user_response,
        }

    await db["refresh_tokens"].update_one(
        {"_id": session_record["_id"]},
        {"$set": {"revoked": True, "rotated_at": now}},
    )

    return await _issue_session_tokens(request, response, db, normalized)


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
    response: Response,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Revoke all active refresh sessions across all devices for this user."""
    await db["refresh_tokens"].update_many(
        {"user_id": str(current_user.id), "revoked_at": None},
        {"$set": {"revoked": True, "revoked_at": datetime.now(timezone.utc)}},
    )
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


@router.post("/otp/request")
@limiter.limit("5/minute")
async def request_mobile_otp(request: Request, payload: OtpRequestPayload, db=Depends(get_mongo_db)):
    """Send a 6-digit OTP to a mobile phone number (Twilio if configured, sandbox preview in dev)."""
    phone = _normalize_phone(payload.phone)
    if len(re.sub(r"\D", "", phone)) < 10:
        raise HTTPException(status_code=400, detail="Please enter a valid mobile number.")

    otp_code = f"{secrets.randbelow(900000) + 100000}"
    now = datetime.now(timezone.utc)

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
    if settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN and settings.TWILIO_FROM_NUMBER:
        try:
            from app.services.notification_service import NotificationService
            await NotificationService.send_sms(
                phone,
                f"Your Dr Agri AI verification code is {otp_code}. Valid for 5 minutes.",
            )
        except Exception as exc:
            print(f"[OTP SMS warning] {exc}")
            delivery_mode = "sandbox_preview"
    else:
        delivery_mode = "sandbox_preview"

    resp: Dict[str, Any] = {
        "message": "OTP sent successfully.",
        "phone": phone,
        "expires_in_seconds": 300,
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
    """Verify mobile OTP, create or fetch farmer account, and issue persistent session."""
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
        await db["users"].insert_one(user_dict)

    if user_dict.get("is_active") is False:
        raise HTTPException(status_code=403, detail="Account is deactivated.")

    return await _issue_session_tokens(request, response, db, user_dict)


# ─── Guest Demonstration Session (Section 03.06) ──────────────────────────────

@router.post("/guest-demo")
@limiter.limit("10/minute")
async def start_guest_demo(request: Request, response: Response, db=Depends(get_mongo_db)):
    """Provision an isolated demo farmer session so users can preview scans and dashboard flows."""
    demo_email = "demo_farmer@dragri.ai"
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

    return await _issue_session_tokens(request, response, db, user_dict)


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

    return await _issue_session_tokens(request, response, db, user_dict)


@router.get("/me", response_model=UserResponse)
async def read_users_me(current_user: UserResponse = Depends(get_current_user)) -> Any:
    """Get current user profile."""
    return current_user


class OnboardingRequest(BaseModel):
    location: str
    crops: List[str]
    farm_size: str
    preferred_language: Optional[str] = None
    district: Optional[str] = None
    village: Optional[str] = None


@router.post("/onboarding", response_model=UserResponse)
async def complete_onboarding(
    data: OnboardingRequest,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
) -> Any:
    """Complete user onboarding and update profile."""
    user_dict = await _find_user_by_identifier(db, current_user.id)
    if not user_dict:
        raise HTTPException(status_code=404, detail="User not found")

    update_fields: Dict[str, Any] = {
        "location": data.location,
        "is_onboarded": True,
        "farm_details": {
            **(user_dict.get("farm_details") or {}),
            "primary_crop": data.crops[0] if data.crops else "Mixed",
            "crops": data.crops,
            "total_acreage": data.farm_size,
        },
    }
    if data.preferred_language:
        update_fields["preferred_language"] = data.preferred_language
    if data.district:
        update_fields["district"] = data.district
    if data.village:
        update_fields["village"] = data.village

    await db["users"].update_one({"_id": user_dict["_id"]}, {"$set": update_fields})

    updated_user = await db["users"].find_one({"_id": user_dict["_id"]})
    updated_user["_id"] = str(updated_user["_id"])
    if "id" not in updated_user:
        updated_user["id"] = updated_user["_id"]
    return UserResponse.model_validate(updated_user)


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
    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return current_user

    user_dict = await _find_user_by_identifier(db, current_user.id)
    if not user_dict:
        raise HTTPException(status_code=404, detail="User not found")

    await db["users"].update_one({"_id": user_dict["_id"]}, {"$set": update_data})

    updated_user = await db["users"].find_one({"_id": user_dict["_id"]})
    updated_user["_id"] = str(updated_user["_id"])
    if "id" not in updated_user:
        updated_user["id"] = updated_user["_id"]
    return UserResponse.model_validate(updated_user)


@router.post("/avatar", response_model=UserResponse)
async def upload_avatar(
    file: UploadFile = File(...),
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Upload a new profile picture and update the user's avatar_url."""
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image.")

    file_bytes = await file.read()
    image_url = ""
    if settings.CLOUDINARY_CLOUD_NAME:
        try:
            upload_result = cloudinary.uploader.upload(file_bytes, folder="avatars")
            image_url = upload_result.get("secure_url")
        except Exception as e:
            print(f"Cloudinary upload failed: {e}")
            raise HTTPException(status_code=500, detail="Failed to upload image to cloud storage.")
    else:
        encoded = base64.b64encode(file_bytes).decode("utf-8")
        image_url = f"data:{file.content_type};base64,{encoded}"

    await db["users"].update_one({"id": current_user.id}, {"$set": {"avatar_url": image_url}})
    updated_user = await db["users"].find_one({"id": current_user.id})
    return UserResponse.model_validate(updated_user)


class ChangePasswordRequest(BaseModel):
    old_password: str
    new_password: str


@router.put("/change-password")
async def change_password(
    data: ChangePasswordRequest,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Securely change user password."""
    user_dict = await _find_user_by_identifier(db, current_user.id)
    if not user_dict:
        raise HTTPException(status_code=404, detail="User not found.")

    stored_hash = user_dict.get("password_hash", "")
    if stored_hash in ("oauth2_managed", "otp_only", "guest_demo"):
        raise HTTPException(status_code=400, detail="Password login is not enabled for this account.")

    if not verify_password(data.old_password, stored_hash):
        raise HTTPException(status_code=400, detail="Incorrect old password.")

    if len(data.new_password) < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters.")

    new_hash = get_password_hash(data.new_password)
    await db["users"].update_one({"_id": user_dict["_id"]}, {"$set": {"password_hash": new_hash}})
    return {"message": "Password changed successfully"}


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


@router.post("/forgot-password")
@limiter.limit("5/minute")
async def forgot_password(request: Request, data: ForgotPasswordRequest, db=Depends(get_mongo_db)):
    """Send single-use password reset email without leaking account existence."""
    normalized_email = data.email.strip().lower()
    user_dict = await db["users"].find_one({"email": normalized_email})
    if not user_dict:
        return {"message": "If an account with that email exists, a reset link has been sent."}

    expires = timedelta(minutes=15)
    reset_token = create_reset_token(subject=str(user_dict["id"]), expires_delta=expires)
    decoded = jwt.decode(reset_token, settings.SECRET_KEY, algorithms=[ALGORITHM])

    await db["password_reset_tokens"].insert_one(
        {
            "jti": decoded["jti"],
            "user_id": str(user_dict["id"]),
            "used": False,
            "expires_at": datetime.now(timezone.utc) + expires,
        }
    )

    reset_link = f"{settings.FRONTEND_URL}/reset-password?token={reset_token}"
    success = send_reset_password_email(user_dict["email"], reset_link)
    if not success and settings.ENVIRONMENT.lower() == "production":
        raise HTTPException(status_code=500, detail="Failed to send reset email. Check server configuration.")

    resp: Dict[str, Any] = {"message": "If an account with that email exists, a reset link has been sent."}
    if not success and settings.ENVIRONMENT.lower() != "production":
        resp["dev_reset_link"] = reset_link
    return resp


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str


@router.post("/reset-password")
async def reset_password(data: ResetPasswordRequest, db=Depends(get_mongo_db)):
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

    if len(data.new_password) < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters.")

    token_record = await db["password_reset_tokens"].find_one_and_update(
        {"jti": jti, "user_id": user_id, "used": False},
        {"$set": {"used": True, "used_at": datetime.now(timezone.utc)}},
    )
    if not token_record:
        raise HTTPException(status_code=400, detail="Reset link has already been used or is invalid.")

    user_dict = await _find_user_by_identifier(db, user_id)
    if not user_dict:
        raise HTTPException(status_code=404, detail="User not found.")

    new_hash = get_password_hash(data.new_password)
    await db["users"].update_one({"_id": user_dict["_id"]}, {"$set": {"password_hash": new_hash}})
    # Revoke all existing refresh sessions on password reset
    await db["refresh_tokens"].update_many(
        {"user_id": str(user_id), "revoked_at": None},
        {"$set": {"revoked": True, "revoked_at": datetime.now(timezone.utc)}},
    )

    return {"message": "Password reset successfully. You can now log in."}


@router.delete("/account")
async def delete_account(
    response: Response,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Permanently delete user account and cascade-remove personal user records."""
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
