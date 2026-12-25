from datetime import datetime, timedelta, timezone
import logging
import os
from urllib.parse import urlparse

import certifi
from authlib.integrations.starlette_client import OAuth, OAuthError
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import RedirectResponse
from pymongo.errors import PyMongoError

# Fix Mac SSL issues for Authlib HTTPX client
os.environ["SSL_CERT_FILE"] = certifi.where()

from app.core.config import settings
from app.core.database import get_mongo_db
from app.core.security import create_access_token, create_mfa_challenge_token, create_refresh_token, hash_token
from app.models.mongo_models import MongoRefreshToken, MongoUser

logger = logging.getLogger("dr_agri_ai.oauth")

router = APIRouter()

def _is_google_oauth_configured() -> bool:
    cid = (getattr(settings, "GOOGLE_CLIENT_ID", None) or "").strip()
    csec = (getattr(settings, "GOOGLE_CLIENT_SECRET", None) or "").strip()
    return bool(cid and csec)


oauth = OAuth()
oauth.register(
    name="google",
    server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
    client_id=(getattr(settings, "GOOGLE_CLIENT_ID", None) or "").strip(),
    client_secret=(getattr(settings, "GOOGLE_CLIENT_SECRET", None) or "").strip(),
    client_kwargs={
        "scope": "openid email profile",
        "prompt": "select_account",
    },
)


def _is_allowed_origin(origin: str) -> bool:
    if not origin:
        return False
    allowed = [o.strip().rstrip("/") for o in settings.ALLOWED_FRONTEND_ORIGINS.split(",") if o.strip()]
    allowed.append(settings.FRONTEND_URL.rstrip("/"))
    if os.environ.get("VERCEL_URL"):
        allowed.append(f"https://{os.environ['VERCEL_URL']}".rstrip("/"))
    parsed = urlparse(origin)
    if parsed.scheme == "https" and parsed.netloc.endswith(".vercel.app"):
        return True
    return origin.rstrip("/") in allowed


@router.get("/login/google")
async def login_google(request: Request):
    if not _is_google_oauth_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google OAuth is not configured on this server. Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
        )
    referer = request.headers.get("referer")
    if referer:
        parsed = urlparse(referer)
        candidate = f"{parsed.scheme}://{parsed.netloc}"
        if _is_allowed_origin(candidate):
            request.session["oauth_frontend_url"] = candidate

    base_url = str(request.base_url).rstrip("/")
    forwarded_proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
    if os.environ.get("VERCEL_URL"):
        abs_redirect_uri = f"https://{os.environ['VERCEL_URL']}/api/v1/oauth/google/callback"
    elif "localhost" not in base_url and "127.0.0.1" not in base_url:
        if forwarded_proto == "https" or settings.ENVIRONMENT.lower() == "production" or base_url.startswith("http://"):
            base_url = base_url.replace("http://", "https://", 1)
        abs_redirect_uri = f"{base_url}/api/v1/oauth/google/callback"
    else:
        abs_redirect_uri = "http://localhost:8000/api/v1/oauth/google/callback"
    return await oauth.google.authorize_redirect(request, abs_redirect_uri)


@router.get("/google/callback")
async def auth_google_callback(request: Request, db=Depends(get_mongo_db)):
    raw_front = (os.getenv("FRONTEND_URL") or getattr(settings, "FRONTEND_URL", "") or "").strip().rstrip("/")
    is_valid_front = (
        (raw_front.startswith("https://") or raw_front.startswith("http://"))
        and not any(tok in raw_front.lower() for tok in ("your_frontend_url", "your-", "placeholder", "replace-with"))
    )
    default_front = (
        f"https://{os.environ['VERCEL_URL']}"
        if os.environ.get("VERCEL_URL")
        else (raw_front if is_valid_front else "https://dragri-ai.vercel.app")
    )
    session_origin = request.session.get("oauth_frontend_url")
    frontend_url = session_origin if _is_allowed_origin(session_origin or "") else default_front

    # Handle user-cancelled or errored consent cleanly without raw server trace/error page
    if request.query_params.get("error"):
        err_code = str(request.query_params.get("error"))[:40]
        return RedirectResponse(url=f"{frontend_url.rstrip('/')}/login?oauth_error={err_code}")

    google_sub: str | None = None
    if request.query_params.get("demo") == "true" and settings.ALLOW_DEMO_AUTH and settings.ENVIRONMENT.lower() != "production":
        email = "google_demo@dragri.ai"
        name = "Google Demo User"
    else:
        if not _is_google_oauth_configured():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Google OAuth is not configured on this server.",
            )
        try:
            token = await oauth.google.authorize_access_token(request)
        except OAuthError:
            return RedirectResponse(url=f"{frontend_url.rstrip('/')}/login?oauth_error=oauth_failed")

        user_info = token.get("userinfo")
        if not user_info or not user_info.get("email"):
            return RedirectResponse(url=f"{frontend_url.rstrip('/')}/login?oauth_error=missing_email")

        # Prevent account pre-hijacking: require Google-verified email before auto-linking existing accounts
        if user_info.get("email_verified") is not True:
            return RedirectResponse(url=f"{frontend_url.rstrip('/')}/login?oauth_error=email_unverified")

        email = str(user_info["email"]).strip().lower()
        name = user_info.get("name") or email.split("@")[0]
        google_sub = str(user_info.get("sub") or "") or None

    if db is None:
        return RedirectResponse(url=f"{frontend_url.rstrip('/')}/login?oauth_error=service_unavailable")

    try:
        user_dict = await db["users"].find_one({"email": email})
        if not user_dict:
            new_user = MongoUser(
                name=name,
                email=email,
                role="FARMER",
                password_hash="oauth2_managed",
                email_verified=True,
                created_at=datetime.now(timezone.utc),
            )
            doc = new_user.model_dump()
            if google_sub:
                doc["google_sub"] = google_sub
            await db["users"].insert_one(doc)
            user_dict = doc
        else:
            existing_sub = user_dict.get("google_sub")
            if existing_sub and google_sub and existing_sub != google_sub:
                return RedirectResponse(url=f"{frontend_url.rstrip('/')}/login?oauth_error=account_conflict")
            if google_sub and not existing_sub and user_dict.get("_id") is not None:
                try:
                    await db["users"].update_one({"_id": user_dict["_id"]}, {"$set": {"google_sub": google_sub}})
                except Exception:
                    pass

        if user_dict.get("is_active") is False:
            return RedirectResponse(url=f"{frontend_url.rstrip('/')}/login?oauth_error=account_disabled")

        user_id = str(user_dict.get("id") or user_dict.get("_id"))

        # Honor Two-Factor Authentication for OAuth sign-ins just like password login
        if user_dict.get("two_factor_enabled") and user_dict.get("totp_secret"):
            import jwt as _jwt
            mfa_token = create_mfa_challenge_token(subject=user_id, remember_me=True)
            try:
                decoded = _jwt.decode(mfa_token, settings.SECRET_KEY, algorithms=["HS256"])
                await db["mfa_challenges"].insert_one({
                    "jti": decoded["jti"],
                    "user_id": user_id,
                    "attempts": 0,
                    "expires_at": datetime.now(timezone.utc) + timedelta(minutes=5),
                    "created_at": datetime.now(timezone.utc),
                })
            except Exception:
                pass
            return RedirectResponse(url=f"{frontend_url.rstrip('/')}/login#mfa_token={mfa_token}")

        token_version = int(user_dict.get("token_version") or 0)
        access_token = create_access_token(subject=user_id, token_version=token_version, mfa_verified=False)
        refresh_token = create_refresh_token(subject=user_id)

        now = datetime.now(timezone.utc)
        xff = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
        ip_addr = xff or (request.client.host if request.client else "Unknown")
        ua = (request.headers.get("user-agent") or "Web Browser")[:200]
        refresh_record = MongoRefreshToken(
            user_id=user_id,
            token_hash=hash_token(refresh_token),
            expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
            user_agent=ua,
            ip_address=ip_addr,
        )
        await db["refresh_tokens"].insert_one(refresh_record.model_dump())
        if user_dict.get("_id") is not None:
            try:
                await db["users"].update_one(
                    {"_id": user_dict["_id"]},
                    {"$set": {"email_verified": True, "last_login_at": now, "last_login_ip": ip_addr, "failed_login_attempts": 0, "locked_until": None}},
                )
            except Exception:
                pass
    except PyMongoError as exc:
        logger.error("Google OAuth DB failure (%s)", type(exc).__name__)
        return RedirectResponse(url=f"{frontend_url.rstrip('/')}/login?oauth_error=service_unavailable")

    cookie_domain = (getattr(settings, "COOKIE_DOMAIN", None) or "").strip() or None
    # Pass tokens in URL fragment (#) so they are never logged in HTTP referer/server access logs
    redirect_resp = RedirectResponse(
        url=f"{frontend_url.rstrip('/')}/dashboard#token={access_token}&refresh_token={refresh_token}"
    )
    redirect_resp.set_cookie(
        key="refresh_token",
        value=refresh_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        domain=cookie_domain,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600,
        path="/",
    )
    return redirect_resp
