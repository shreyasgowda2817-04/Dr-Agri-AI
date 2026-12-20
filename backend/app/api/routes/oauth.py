from datetime import datetime, timedelta, timezone
import os
from urllib.parse import urlparse

import certifi
from authlib.integrations.starlette_client import OAuth, OAuthError
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import RedirectResponse

# Fix Mac SSL issues for Authlib HTTPX client
os.environ["SSL_CERT_FILE"] = certifi.where()

from app.core.config import settings
from app.core.database import get_mongo_db
from app.core.security import create_access_token, create_refresh_token, hash_token
from app.models.mongo_models import MongoRefreshToken, MongoUser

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
    if os.environ.get("VERCEL_URL"):
        abs_redirect_uri = f"https://{os.environ['VERCEL_URL']}/api/v1/oauth/google/callback"
    elif "localhost" not in base_url and "127.0.0.1" not in base_url:
        abs_redirect_uri = f"{base_url}/api/v1/oauth/google/callback"
    else:
        abs_redirect_uri = "http://localhost:8000/api/v1/oauth/google/callback"
    return await oauth.google.authorize_redirect(request, abs_redirect_uri)


@router.get("/google/callback")
async def auth_google_callback(request: Request, db=Depends(get_mongo_db)):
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
        except OAuthError as error:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Could not validate credentials: {error.error}",
            )

        user_info = token.get("userinfo")
        if not user_info or not user_info.get("email"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Failed to retrieve user information from Google.",
            )

        email = str(user_info["email"]).strip().lower()
        name = user_info.get("name") or email.split("@")[0]

    user_dict = await db["users"].find_one({"email": email})
    if not user_dict:
        new_user = MongoUser(
            name=name,
            email=email,
            role="FARMER",
            password_hash="oauth2_managed",
            created_at=datetime.now(timezone.utc),
        )
        await db["users"].insert_one(new_user.model_dump())
        user_dict = new_user.model_dump()

    if user_dict.get("is_active") is False:
        raise HTTPException(status_code=403, detail="Account is deactivated.")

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

    default_front = (
        f"https://{os.environ['VERCEL_URL']}"
        if os.environ.get("VERCEL_URL")
        else getattr(settings, "FRONTEND_URL", "http://localhost:5173")
    )
    session_origin = request.session.get("oauth_frontend_url")
    frontend_url = session_origin if _is_allowed_origin(session_origin or "") else default_front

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
        domain=settings.COOKIE_DOMAIN,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600,
        path="/",
    )
    return redirect_resp
