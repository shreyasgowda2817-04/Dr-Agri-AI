"""Server-side WebRTC ICE/TURN configuration with temporary HMAC/provider credentials."""

from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import time
from typing import Any, Dict, List, Optional

import httpx

from app.core.config import settings

logger = logging.getLogger("dr_agri_ai.webrtc")

_DEFAULT_STUNS = [
    "stun:stun.l.google.com:19302",
    "stun:stun1.l.google.com:19302",
    "stun:stun2.l.google.com:19302",
    "stun:stun.cloudflare.com:3478",
]

_provider_cache: Dict[str, Any] = {"expires_at": 0.0, "servers": None}


def _split_urls(raw: Optional[str]) -> List[str]:
    if not raw or not isinstance(raw, str):
        return []
    return [u.strip() for u in raw.split(",") if u and u.strip()]


def build_ephemeral_hmac_credentials(
    user_id: str,
    secret: str,
    ttl_seconds: int = 3600,
) -> Dict[str, Any]:
    """Generate RFC/coturn TURN REST time-limited HMAC-SHA1 credentials without exposing the secret."""
    ttl = max(60, min(86400, int(ttl_seconds or 3600)))
    expiry = int(time.time()) + ttl
    # Derive an opaque short identifier rather than embedding raw PII
    user_digest = hashlib.sha256(str(user_id or "peer").encode("utf-8")).hexdigest()[:12]
    username = f"{expiry}:{user_digest}"
    digest = hmac.new(secret.encode("utf-8"), username.encode("utf-8"), hashlib.sha1).digest()
    credential = base64.b64encode(digest).decode("ascii")
    return {"username": username, "credential": credential, "ttl_seconds": ttl}


async def _fetch_metered_turn_servers(domain: str, api_key: str) -> Optional[List[Dict[str, Any]]]:
    """Fetch ephemeral ICE servers from Metered TURN API on the server only."""
    now = time.monotonic()
    cached = _provider_cache.get("servers")
    if cached and now < float(_provider_cache.get("expires_at") or 0):
        return [dict(item) for item in cached]

    clean_domain = domain.strip().removeprefix("https://").removeprefix("http://").strip("/")
    url = f"https://{clean_domain}/api/v1/turn/credentials"
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(url, params={"apiKey": api_key.strip()})
            resp.raise_for_status()
            payload = resp.json()
        if not isinstance(payload, list):
            return None
        valid: List[Dict[str, Any]] = []
        for entry in payload:
            if not isinstance(entry, dict) or not entry.get("urls"):
                continue
            item: Dict[str, Any] = {"urls": entry["urls"]}
            if entry.get("username"):
                item["username"] = entry["username"]
            if entry.get("credential"):
                item["credential"] = entry["credential"]
            valid.append(item)
        if valid:
            _provider_cache["servers"] = valid
            _provider_cache["expires_at"] = now + 300.0
            return [dict(item) for item in valid]
    except Exception as exc:
        logger.warning("Metered TURN credential fetch failed (%s); falling back.", type(exc).__name__)
    return None


def clear_ice_provider_cache() -> None:
    """Clear cached TURN provider credentials (for tests/rotation)."""
    _provider_cache["expires_at"] = 0.0
    _provider_cache["servers"] = None


async def build_ice_configuration(user_id: str, cfg=None) -> Dict[str, Any]:
    """Build WebRTC RTCConfiguration payload safely using backend environment variables."""
    cfg = cfg or settings
    stun_urls = _split_urls(getattr(cfg, "WEBRTC_STUN_URLS", None)) or list(_DEFAULT_STUNS)
    servers: List[Dict[str, Any]] = [{"urls": url} for url in stun_urls]
    turn_urls = _split_urls(getattr(cfg, "WEBRTC_TURN_URLS", None))
    static_secret = (getattr(cfg, "WEBRTC_TURN_STATIC_AUTH_SECRET", None) or "").strip()
    static_user = (getattr(cfg, "WEBRTC_TURN_USERNAME", None) or "").strip()
    static_cred = (getattr(cfg, "WEBRTC_TURN_CREDENTIAL", None) or "").strip()
    metered_domain = (getattr(cfg, "WEBRTC_METERED_DOMAIN", None) or "").strip()
    metered_key = (getattr(cfg, "WEBRTC_METERED_API_KEY", None) or "").strip()
    ttl_seconds = max(60, min(86400, int(getattr(cfg, "WEBRTC_TURN_TTL_SECONDS", 3600) or 3600)))

    credential_mode = "stun_only"
    turn_configured = False

    if metered_domain and metered_key:
        provider_servers = await _fetch_metered_turn_servers(metered_domain, metered_key)
        if provider_servers:
            # Keep configured STUN URLs and merge provider ICE/TURN servers without duplicates
            existing_urls = {s["urls"] for s in servers if isinstance(s.get("urls"), str)}
            for srv in provider_servers:
                u = srv.get("urls")
                if isinstance(u, str) and u in existing_urls:
                    continue
                servers.append(srv)
            turn_configured = any(
                "turn:" in str(srv.get("urls", "")).lower() or "turns:" in str(srv.get("urls", "")).lower()
                for srv in provider_servers
            )
            credential_mode = "provider_api" if turn_configured else credential_mode

    if not turn_configured and turn_urls and static_secret:
        creds = build_ephemeral_hmac_credentials(user_id, static_secret, ttl_seconds)
        servers.append({
            "urls": turn_urls if len(turn_urls) > 1 else turn_urls[0],
            "username": creds["username"],
            "credential": creds["credential"],
        })
        ttl_seconds = creds["ttl_seconds"]
        turn_configured = True
        credential_mode = "ephemeral_hmac"
    elif not turn_configured and turn_urls and static_user and static_cred:
        servers.append({
            "urls": turn_urls if len(turn_urls) > 1 else turn_urls[0],
            "username": static_user,
            "credential": static_cred,
        })
        turn_configured = True
        credential_mode = "static_server"

    raw_policy = str(getattr(cfg, "WEBRTC_ICE_TRANSPORT_POLICY", "all") or "all").strip().lower()
    ice_policy = "relay" if (raw_policy == "relay" and turn_configured) else "all"

    return {
        "iceServers": servers,
        "iceTransportPolicy": ice_policy,
        "turnConfigured": turn_configured,
        "credentialMode": credential_mode,
        "ttlSeconds": ttl_seconds if turn_configured else 0,
    }


def get_ice_status_summary(cfg=None) -> Dict[str, Any]:
    """Return non-secret ICE/TURN configuration readiness for admin diagnostics."""
    cfg = cfg or settings
    stun_urls = _split_urls(getattr(cfg, "WEBRTC_STUN_URLS", None)) or list(_DEFAULT_STUNS)
    turn_urls = _split_urls(getattr(cfg, "WEBRTC_TURN_URLS", None))
    has_hmac = bool(turn_urls and (getattr(cfg, "WEBRTC_TURN_STATIC_AUTH_SECRET", None) or "").strip())
    has_metered = bool(
        (getattr(cfg, "WEBRTC_METERED_DOMAIN", None) or "").strip()
        and (getattr(cfg, "WEBRTC_METERED_API_KEY", None) or "").strip()
    )
    has_static = bool(
        turn_urls
        and (getattr(cfg, "WEBRTC_TURN_USERNAME", None) or "").strip()
        and (getattr(cfg, "WEBRTC_TURN_CREDENTIAL", None) or "").strip()
    )
    mode = "provider_api" if has_metered else "ephemeral_hmac" if has_hmac else "static_server" if has_static else "stun_only"
    return {
        "stun_count": len(stun_urls),
        "turn_configured": has_metered or has_hmac or has_static,
        "credential_mode": mode,
    }
