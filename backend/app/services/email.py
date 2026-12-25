import asyncio
import html
import logging
import os
import re
import smtplib
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any, Deque, Dict, List, Optional

import httpx

from app.core.config import settings
from app.core.security import redact_sensitive_text
from app.services.notification_service import NotificationService

logger = logging.getLogger("dr_agri_ai.email")

_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")
_PLACEHOLDER_FRAGMENTS = ("your-", "replace-with", "changeme", "<api", "_placeholder")

_HTTPS_CONNECT_TIMEOUT = 4.0
_HTTPS_READ_TIMEOUT = 8.0
_SMTP_TIMEOUT = 8.0


def _mask_email(email: Optional[str]) -> str:
    raw = str(email or "").strip()
    if "@" not in raw:
        return "***"
    local, domain = raw.split("@", 1)
    if len(local) <= 2:
        masked_local = f"{local[:1]}***"
    else:
        masked_local = f"{local[:2]}***"
    return f"{masked_local}@{domain}"


def _clean_secret(env_name: str, attr_name: str) -> str:
    val = (os.getenv(env_name) or getattr(settings, attr_name, None) or "").strip()
    if not val:
        return ""
    low = val.lower()
    if any(frag in low for frag in _PLACEHOLDER_FRAGMENTS):
        return ""
    return val


_FREE_WEBMAIL_DOMAINS = {"gmail.com", "googlemail.com", "yahoo.com", "outlook.com", "hotmail.com", "live.com"}


def _is_valid_sender(email: str) -> bool:
    return bool(email and _EMAIL_RE.match(email.strip()))


def _email_domain(email: str) -> str:
    raw = str(email or "").strip().lower()
    return raw.split("@", 1)[1] if "@" in raw else ""


def _resolve_email_config() -> Dict[str, Any]:
    """Read live environment + Settings values cleanly without leaking secrets."""
    provider_pref = (_clean_secret("EMAIL_PROVIDER", "EMAIL_PROVIDER") or "auto").lower()
    if provider_pref not in ("auto", "sendgrid", "brevo", "resend", "smtp"):
        provider_pref = "auto"

    from_name = _clean_secret("EMAIL_FROM_NAME", "EMAIL_FROM_NAME") or "Dr Agri AI"

    smtp_user = _clean_secret("EMAIL_USER", "EMAIL_USER")
    smtp_pass = _clean_secret("EMAIL_PASS", "EMAIL_PASS")
    smtp_server = _clean_secret("SMTP_SERVER", "SMTP_SERVER") or "smtp.gmail.com"
    try:
        smtp_port = int(os.getenv("SMTP_PORT") or getattr(settings, "SMTP_PORT", 587) or 587)
    except (TypeError, ValueError):
        smtp_port = 587

    sg_key = _clean_secret("SENDGRID_API_KEY", "SENDGRID_API_KEY")
    sg_from = _clean_secret("SENDGRID_FROM_EMAIL", "SENDGRID_FROM_EMAIL") or smtp_user

    brevo_key = _clean_secret("BREVO_API_KEY", "BREVO_API_KEY")
    brevo_from = _clean_secret("BREVO_FROM_EMAIL", "BREVO_FROM_EMAIL") or sg_from or smtp_user

    rs_key = _clean_secret("RESEND_API_KEY", "RESEND_API_KEY")
    rs_from = _clean_secret("RESEND_FROM_EMAIL", "RESEND_FROM_EMAIL") or sg_from or smtp_user

    sendgrid_ready = bool(sg_key and _is_valid_sender(sg_from))
    brevo_is_smtp_key = bool(brevo_key and brevo_key.lower().startswith("xsmtpsib-"))
    brevo_ready = bool(brevo_key and not brevo_is_smtp_key and _is_valid_sender(brevo_from))
    resend_ready = bool(rs_key and _is_valid_sender(rs_from))
    smtp_ready = bool(_is_valid_sender(smtp_user) and smtp_pass)

    rs_domain = _email_domain(rs_from)
    resend_sandbox = bool(resend_ready and rs_domain == "resend.dev")
    resend_unverified_webmail = bool(resend_ready and rs_domain in _FREE_WEBMAIL_DOMAINS)

    config_issues: List[str] = []
    if sg_key and not _is_valid_sender(sg_from):
        config_issues.append("SENDGRID_API_KEY is set without a valid SENDGRID_FROM_EMAIL.")
    if brevo_is_smtp_key:
        config_issues.append(
            "BREVO_API_KEY starts with 'xsmtpsib-' (a Brevo SMTP key, not a REST API key). Generate an API key starting with 'xkeysib-' under Brevo -> SMTP & API -> API Keys."
        )
    elif brevo_key and not _is_valid_sender(brevo_from):
        config_issues.append("BREVO_API_KEY is set without a valid BREVO_FROM_EMAIL.")
    if rs_key and not _is_valid_sender(rs_from):
        config_issues.append("RESEND_API_KEY is set without a valid RESEND_FROM_EMAIL.")
    if resend_sandbox and not (sendgrid_ready or brevo_ready):
        config_issues.append(
            "Resend is using testing sender (onboarding@resend.dev), which only delivers to your Resend account email and blocks other recipients (HTTP 403). Verify a custom domain at resend.com/domains or configure Brevo/SendGrid HTTPS API."
        )
    elif resend_unverified_webmail and not (sendgrid_ready or brevo_ready):
        config_issues.append(
            f"RESEND_FROM_EMAIL uses unverified webmail domain ({rs_domain}); Resend requires a verified custom domain or configure Brevo/SendGrid HTTPS API."
        )
    if (smtp_user and not smtp_pass) or (smtp_pass and not smtp_user):
        config_issues.append("SMTP requires both EMAIL_USER and EMAIL_PASS.")
    if smtp_ready and not (sendgrid_ready or brevo_ready or resend_ready):
        is_hosted_prod = str(settings.ENVIRONMENT).lower() == "production" or bool(
            os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID")
        )
        if is_hosted_prod:
            config_issues.append(
                "Only SMTP is configured in production; Render restricts outbound SMTP ports. Configure SendGrid, Brevo, or Resend HTTPS API."
            )

    if provider_pref == "auto":
        chain: List[str] = []
        if sendgrid_ready:
            chain.append("sendgrid")
        if resend_ready and not (resend_sandbox or resend_unverified_webmail):
            chain.append("resend")
        if brevo_ready:
            chain.append("brevo")
        if resend_ready and (resend_sandbox or resend_unverified_webmail):
            chain.append("resend")
        if smtp_ready:
            chain.append("smtp")
    elif provider_pref == "sendgrid":
        chain = ["sendgrid"] if sendgrid_ready else []
    elif provider_pref == "brevo":
        chain = ["brevo"] if brevo_ready else []
    elif provider_pref == "resend":
        chain = ["resend"] if resend_ready else []
    else:
        chain = ["smtp"] if smtp_ready else []

    return {
        "provider_preference": provider_pref,
        "from_name": from_name,
        "sg_key": sg_key,
        "sg_from": sg_from,
        "sendgrid_ready": sendgrid_ready,
        "brevo_key": brevo_key,
        "brevo_from": brevo_from,
        "brevo_ready": brevo_ready,
        "rs_key": rs_key,
        "rs_from": rs_from,
        "resend_ready": resend_ready,
        "resend_sandbox": resend_sandbox or resend_unverified_webmail,
        "smtp_user": smtp_user,
        "smtp_pass": smtp_pass,
        "smtp_server": smtp_server,
        "smtp_port": smtp_port,
        "smtp_ready": smtp_ready,
        "chain": chain,
        "configured": len(chain) > 0,
        "config_issues": config_issues,
    }


def is_email_delivery_configured() -> bool:
    """Returns True when at least one valid email delivery provider is configured."""
    return bool(_resolve_email_config()["configured"])


@dataclass
class EmailHealthTracker:
    successful_submissions: int = 0
    failed_submissions: int = 0
    last_sanitized_error: Optional[str] = None
    last_error_at: Optional[str] = None
    last_successful_submission: Optional[str] = None
    last_successful_provider: Optional[str] = None
    recent_events: Deque[Dict[str, Any]] = field(default_factory=lambda: deque(maxlen=25))

    def record(
        self,
        *,
        request_id: str,
        provider: str,
        accepted: bool,
        status_code: Optional[int],
        reason: str,
        duration_ms: float,
        recipient_masked: str,
        purpose: str,
    ) -> None:
        ts = datetime.now(timezone.utc).isoformat()
        safe_reason = redact_sensitive_text(reason or ("Accepted by provider" if accepted else "Delivery failed"))
        delivery_stage = "accepted_by_provider" if accepted else "failed"

        if accepted:
            self.successful_submissions += 1
            self.last_successful_submission = ts
            self.last_successful_provider = provider
        else:
            self.failed_submissions += 1
            self.last_sanitized_error = f"[{provider}] {safe_reason}"
            self.last_error_at = ts

        event = {
            "request_id": request_id,
            "provider": provider,
            "status_code": status_code,
            "delivery_stage": delivery_stage,
            "reason": safe_reason,
            "duration_ms": round(duration_ms, 1),
            "recipient": recipient_masked,
            "purpose": purpose,
            "timestamp": ts,
        }
        self.recent_events.appendleft(event)

        log_fn = logger.info if accepted else logger.warning
        log_fn(
            "EMAIL_DELIVERY request_id=%s provider=%s status=%s stage=%s purpose=%s recipient=%s duration_ms=%.1f reason=%s",
            request_id,
            provider,
            status_code if status_code is not None else "n/a",
            delivery_stage,
            purpose,
            recipient_masked,
            duration_ms,
            safe_reason,
        )

    def snapshot(self) -> Dict[str, Any]:
        cfg = _resolve_email_config()
        primary = cfg["chain"][0] if cfg["chain"] else "none"
        return {
            "configured": cfg["configured"],
            "configured_provider": cfg["provider_preference"],
            "active_primary_provider": primary,
            "available_providers": cfg["chain"],
            "providers": {
                "sendgrid": {
                    "configured": cfg["sendgrid_ready"],
                    "from_email": _mask_email(cfg["sg_from"]) if cfg["sg_from"] else None,
                    "transport": "https",
                },
                "brevo": {
                    "configured": cfg["brevo_ready"],
                    "from_email": _mask_email(cfg["brevo_from"]) if cfg["brevo_from"] else None,
                    "transport": "https",
                },
                "resend": {
                    "configured": cfg["resend_ready"],
                    "from_email": _mask_email(cfg["rs_from"]) if cfg["rs_from"] else None,
                    "sandbox_only": cfg["resend_sandbox"],
                    "transport": "https",
                },
                "smtp": {
                    "configured": cfg["smtp_ready"],
                    "server": cfg["smtp_server"],
                    "port": cfg["smtp_port"],
                    "user": _mask_email(cfg["smtp_user"]) if cfg["smtp_user"] else None,
                    "transport": "smtp",
                },
            },
            "config_issues": cfg["config_issues"],
            "successful_submissions": self.successful_submissions,
            "failed_submissions": self.failed_submissions,
            "last_sanitized_error": self.last_sanitized_error,
            "last_error_at": self.last_error_at,
            "last_successful_submission": self.last_successful_submission,
            "last_successful_provider": self.last_successful_provider,
            "recent_events": list(self.recent_events),
        }

    def reset_for_tests(self) -> None:
        self.successful_submissions = 0
        self.failed_submissions = 0
        self.last_sanitized_error = None
        self.last_error_at = None
        self.last_successful_submission = None
        self.last_successful_provider = None
        self.recent_events.clear()


email_health_tracker = EmailHealthTracker()


def get_email_service_status() -> Dict[str, Any]:
    """Return safe configuration + runtime health diagnostics for Admin monitoring."""
    return email_health_tracker.snapshot()


def _extract_provider_error(resp: httpx.Response, provider: str) -> str:
    status = resp.status_code
    try:
        data = resp.json()
        if isinstance(data, dict):
            if provider == "sendgrid" and isinstance(data.get("errors"), list) and data["errors"]:
                msg = str(data["errors"][0].get("message") or "")
                return redact_sensitive_text(f"HTTP {status}: {msg}" if msg else f"HTTP {status}")
            if provider == "brevo" and data.get("message"):
                return redact_sensitive_text(f"HTTP {status}: {data['message']}")
            if provider == "resend" and data.get("message"):
                msg = str(data["message"])
                if status == 403 and "testing emails to your own email address" in msg.lower():
                    return (
                        "Resend sandbox restriction (HTTP 403): onboarding@resend.dev only sends to your "
                        "Resend account email. Verify a custom domain at resend.com/domains or configure Brevo/SendGrid."
                    )
                return redact_sensitive_text(f"HTTP {status}: {msg}")
    except Exception:
        pass
    return f"HTTP {status}"


async def _attempt_sendgrid(
    cfg: Dict[str, Any],
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str,
) -> Dict[str, Any]:
    payload = {
        "personalizations": [{"to": [{"email": to_email}]}],
        "from": {"email": cfg["sg_from"], "name": cfg["from_name"]},
        "subject": subject,
        "content": [
            {"type": "text/plain", "value": text_body},
            {"type": "text/html", "value": html_body},
        ],
    }
    timeout = httpx.Timeout(_HTTPS_READ_TIMEOUT, connect=_HTTPS_CONNECT_TIMEOUT)
    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(2):
            try:
                resp = await client.post(
                    "https://api.sendgrid.com/v3/mail/send",
                    headers={
                        "Authorization": f"Bearer {cfg['sg_key']}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                )
                if 200 <= resp.status_code < 300:
                    return {
                        "sent": True,
                        "provider": "sendgrid",
                        "status_code": resp.status_code,
                        "reason": f"Accepted by SendGrid (HTTP {resp.status_code})",
                        "permanent": False,
                    }
                detail = _extract_provider_error(resp, "sendgrid")
                is_permanent = resp.status_code in (400, 401, 403, 404, 422)
                if is_permanent:
                    if resp.status_code == 401:
                        detail = "Invalid SendGrid API credentials (HTTP 401)"
                    elif resp.status_code == 403:
                        detail = "Unverified SendGrid sender identity or forbidden API key (HTTP 403)"
                    return {
                        "sent": False,
                        "provider": "sendgrid",
                        "status_code": resp.status_code,
                        "reason": detail,
                        "permanent": True,
                    }
                # Transient (429 or 5xx): single short retry
                if attempt == 0:
                    await asyncio.sleep(0.35)
                    continue
                return {
                    "sent": False,
                    "provider": "sendgrid",
                    "status_code": resp.status_code,
                    "reason": "SendGrid rate limit exceeded (HTTP 429)" if resp.status_code == 429 else detail,
                    "permanent": False,
                }
            except (httpx.TimeoutException, httpx.ConnectError, httpx.NetworkError) as exc:
                if attempt == 0:
                    await asyncio.sleep(0.35)
                    continue
                return {
                    "sent": False,
                    "provider": "sendgrid",
                    "status_code": None,
                    "reason": f"SendGrid connection/timeout error ({type(exc).__name__})",
                    "permanent": False,
                }
            except Exception as exc:
                return {
                    "sent": False,
                    "provider": "sendgrid",
                    "status_code": None,
                    "reason": f"SendGrid unexpected error ({type(exc).__name__})",
                    "permanent": False,
                }
    return {"sent": False, "provider": "sendgrid", "status_code": None, "reason": "SendGrid failed", "permanent": False}


async def _attempt_brevo(
    cfg: Dict[str, Any],
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str,
) -> Dict[str, Any]:
    payload = {
        "sender": {"name": cfg["from_name"], "email": cfg["brevo_from"]},
        "to": [{"email": to_email}],
        "subject": subject,
        "textContent": text_body,
        "htmlContent": html_body,
    }
    timeout = httpx.Timeout(_HTTPS_READ_TIMEOUT, connect=_HTTPS_CONNECT_TIMEOUT)
    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(2):
            try:
                resp = await client.post(
                    "https://api.brevo.com/v3/smtp/email",
                    headers={
                        "api-key": cfg["brevo_key"],
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                    },
                    json=payload,
                )
                if 200 <= resp.status_code < 300:
                    return {
                        "sent": True,
                        "provider": "brevo",
                        "status_code": resp.status_code,
                        "reason": f"Accepted by Brevo (HTTP {resp.status_code})",
                        "permanent": False,
                    }
                detail = _extract_provider_error(resp, "brevo")
                is_permanent = resp.status_code in (400, 401, 403, 404, 422)
                if is_permanent:
                    if resp.status_code == 401:
                        detail = "Invalid Brevo API credentials (HTTP 401)"
                    elif resp.status_code == 403:
                        detail = "Unverified Brevo sender identity or forbidden API key (HTTP 403)"
                    return {
                        "sent": False,
                        "provider": "brevo",
                        "status_code": resp.status_code,
                        "reason": detail,
                        "permanent": True,
                    }
                if attempt == 0:
                    await asyncio.sleep(0.35)
                    continue
                return {
                    "sent": False,
                    "provider": "brevo",
                    "status_code": resp.status_code,
                    "reason": detail,
                    "permanent": False,
                }
            except (httpx.TimeoutException, httpx.ConnectError, httpx.NetworkError) as exc:
                if attempt == 0:
                    await asyncio.sleep(0.35)
                    continue
                return {
                    "sent": False,
                    "provider": "brevo",
                    "status_code": None,
                    "reason": f"Brevo connection/timeout error ({type(exc).__name__})",
                    "permanent": False,
                }
            except Exception as exc:
                return {
                    "sent": False,
                    "provider": "brevo",
                    "status_code": None,
                    "reason": f"Brevo unexpected error ({type(exc).__name__})",
                    "permanent": False,
                }
    return {"sent": False, "provider": "brevo", "status_code": None, "reason": "Brevo failed", "permanent": False}


async def _attempt_resend(
    cfg: Dict[str, Any],
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str,
) -> Dict[str, Any]:
    payload = {
        "from": f"{cfg['from_name']} <{cfg['rs_from']}>",
        "to": [to_email],
        "subject": subject,
        "text": text_body,
        "html": html_body,
    }
    timeout = httpx.Timeout(_HTTPS_READ_TIMEOUT, connect=_HTTPS_CONNECT_TIMEOUT)
    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(2):
            try:
                resp = await client.post(
                    "https://api.resend.com/emails",
                    headers={
                        "Authorization": f"Bearer {cfg['rs_key']}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                )
                if 200 <= resp.status_code < 300:
                    return {
                        "sent": True,
                        "provider": "resend",
                        "status_code": resp.status_code,
                        "reason": f"Accepted by Resend (HTTP {resp.status_code})",
                        "permanent": False,
                    }
                detail = _extract_provider_error(resp, "resend")
                is_permanent = resp.status_code in (400, 401, 403, 404, 422)
                if is_permanent:
                    return {
                        "sent": False,
                        "provider": "resend",
                        "status_code": resp.status_code,
                        "reason": detail,
                        "permanent": True,
                    }
                if attempt == 0:
                    await asyncio.sleep(0.35)
                    continue
                return {
                    "sent": False,
                    "provider": "resend",
                    "status_code": resp.status_code,
                    "reason": detail,
                    "permanent": False,
                }
            except (httpx.TimeoutException, httpx.ConnectError, httpx.NetworkError) as exc:
                if attempt == 0:
                    await asyncio.sleep(0.35)
                    continue
                return {
                    "sent": False,
                    "provider": "resend",
                    "status_code": None,
                    "reason": f"Resend connection/timeout error ({type(exc).__name__})",
                    "permanent": False,
                }
            except Exception as exc:
                return {
                    "sent": False,
                    "provider": "resend",
                    "status_code": None,
                    "reason": f"Resend unexpected error ({type(exc).__name__})",
                    "permanent": False,
                }
    return {"sent": False, "provider": "resend", "status_code": None, "reason": "Resend failed", "permanent": False}


def _send_otp_via_smtp_sync(
    to_email: str,
    ref_tag: str,
    subject: str,
    text_body: str,
    html_body: str,
    cfg: Optional[Dict[str, Any]] = None,
) -> dict:
    resolved = cfg or _resolve_email_config()
    sender_email = resolved["smtp_user"]
    sender_password = resolved["smtp_pass"]
    if not (sender_email and sender_password):
        return {
            "sent": False,
            "channel": "in_app_only",
            "provider": "smtp",
            "status_code": None,
            "reason": "SMTP credentials not configured",
            "permanent": True,
        }

    message = MIMEMultipart("alternative")
    message["Subject"] = subject
    message["From"] = f"{resolved['from_name']} <{sender_email}>"
    message["To"] = to_email
    message.attach(MIMEText(text_body, "plain", "utf-8"))
    message.attach(MIMEText(html_body, "html", "utf-8"))

    try:
        if int(resolved["smtp_port"]) == 465:
            server = smtplib.SMTP_SSL(resolved["smtp_server"], int(resolved["smtp_port"]), timeout=_SMTP_TIMEOUT)
        else:
            server = smtplib.SMTP(resolved["smtp_server"], int(resolved["smtp_port"]), timeout=_SMTP_TIMEOUT)
            server.starttls()
        with server:
            server.login(sender_email, sender_password)
            server.sendmail(sender_email, to_email, message.as_string())
        return {
            "sent": True,
            "channel": "email",
            "provider": "smtp",
            "status_code": 250,
            "reason": "Accepted by SMTP server",
            "permanent": False,
        }
    except smtplib.SMTPAuthenticationError:
        return {
            "sent": False,
            "channel": "in_app_only",
            "provider": "smtp",
            "status_code": 535,
            "reason": "SMTP authentication failed (App Password required for Gmail)",
            "permanent": True,
        }
    except (TimeoutError, OSError, smtplib.SMTPException) as exc:
        return {
            "sent": False,
            "channel": "in_app_only",
            "provider": "smtp",
            "status_code": None,
            "reason": f"SMTP network or timeout failure ({type(exc).__name__})",
            "permanent": False,
        }


async def send_transactional_email(
    to_email: str | None,
    subject: str,
    text_body: str,
    html_body: str,
    ref_tag: str = "auth",
    request_id: Optional[str] = None,
) -> dict:
    """
    Asynchronous transactional email dispatcher with strict HTTPS priority:
    1) SendGrid REST API
    2) Resend REST API
    3) Explicit SMTP fallback (where network ports permit)

    Never logs OTPs/passwords/keys/full emails; differentiates provider acceptance from
    delivery confirmation; enforces bounded timeouts & controlled fallback without retrying
    permanent auth/config failures.
    """
    req_id = request_id or f"email-{int(time.time() * 1000)}"
    clean_email = str(to_email or "").strip()
    masked = _mask_email(clean_email)
    if not clean_email or not _EMAIL_RE.match(clean_email):
        email_health_tracker.record(
            request_id=req_id,
            provider="validation",
            accepted=False,
            status_code=400,
            reason="Invalid or missing recipient email address",
            duration_ms=0.0,
            recipient_masked=masked,
            purpose=ref_tag,
        )
        return {
            "sent": False,
            "channel": "in_app_only",
            "delivery_stage": "validation_failed",
            "reason": "Invalid recipient email address",
            "request_id": req_id,
        }

    cfg = _resolve_email_config()
    if not cfg["configured"]:
        reason = cfg["config_issues"][0] if cfg["config_issues"] else "No transactional email provider is configured"
        email_health_tracker.record(
            request_id=req_id,
            provider=cfg["provider_preference"],
            accepted=False,
            status_code=503,
            reason=reason,
            duration_ms=0.0,
            recipient_masked=masked,
            purpose=ref_tag,
        )
        return {
            "sent": False,
            "channel": "in_app_only",
            "delivery_stage": "unconfigured",
            "provider": None,
            "reason": reason,
            "request_id": req_id,
        }

    last_failure: Optional[Dict[str, Any]] = None
    for provider in cfg["chain"]:
        t0 = time.perf_counter()
        if provider == "sendgrid":
            res = await _attempt_sendgrid(cfg, clean_email, subject, text_body, html_body)
        elif provider == "brevo":
            res = await _attempt_brevo(cfg, clean_email, subject, text_body, html_body)
        elif provider == "resend":
            res = await _attempt_resend(cfg, clean_email, subject, text_body, html_body)
        else:
            res = await asyncio.to_thread(_send_otp_via_smtp_sync, clean_email, ref_tag, subject, text_body, html_body, cfg)
        dur_ms = (time.perf_counter() - t0) * 1000

        email_health_tracker.record(
            request_id=req_id,
            provider=provider,
            accepted=bool(res.get("sent")),
            status_code=res.get("status_code"),
            reason=str(res.get("reason") or ""),
            duration_ms=dur_ms,
            recipient_masked=masked,
            purpose=ref_tag,
        )

        if res.get("sent"):
            return {
                "sent": True,
                "channel": "email",
                "delivery_stage": "accepted_by_provider",
                "provider": provider,
                "status_code": res.get("status_code"),
                "request_id": req_id,
            }
        last_failure = res

    return {
        "sent": False,
        "channel": "in_app_only",
        "delivery_stage": "failed",
        "provider": last_failure.get("provider") if last_failure else None,
        "status_code": last_failure.get("status_code") if last_failure else 503,
        "reason": last_failure.get("reason") if last_failure else "All configured providers failed",
        "request_id": req_id,
    }


def build_otp_email_content(
    otp_code: str,
    purpose_label: str = "Account Verification",
    expires_minutes: int = 5,
) -> tuple[str, str, str]:
    """Build responsive, dark-mode-ready Dr Agri AI HTML + plain-text OTP email."""
    safe_purpose = html.escape(str(purpose_label or "Account Verification"))
    safe_code = html.escape(str(otp_code))
    year = datetime.now(timezone.utc).year
    subject = "Your Dr Agri AI verification code"

    text_body = (
        f"Welcome to Dr Agri AI\n\n"
        f"Your {purpose_label} verification code is: {otp_code}\n\n"
        f"This code expires in {expires_minutes} minutes.\n"
        "Security warning: Never share this code with anyone, including Dr Agri AI support.\n"
        "If you did not request this verification code, please ignore this email.\n\n"
        f"© {year} Dr Agri AI"
    )

    html_body = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>{subject}</title>
  <style>
    @media (prefers-color-scheme: dark) {{
      .email-bg {{ background-color: #071A14 !important; }}
      .email-card {{ background-color: #0F2920 !important; border-color: #1E3B2F !important; }}
      .email-title {{ color: #FFFFFF !important; }}
      .email-body {{ color: #D1FAE5 !important; }}
      .email-muted {{ color: #94A3B8 !important; }}
      .otp-box {{ background-color: #071A14 !important; border-color: #D3F881 !important; }}
      .otp-digits {{ color: #D3F881 !important; }}
    }}
  </style>
</head>
<body class="email-bg" style="margin:0;padding:24px 12px;background-color:#F7F9F4;font-family:'DM Sans',Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-card" style="max-width:540px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background-color:#096B50;padding:22px 28px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="width:36px;height:36px;border-radius:10px;background-color:#D3F881;text-align:center;vertical-align:middle;font-size:20px;line-height:36px;font-weight:800;color:#096B50;">
                    &#127793;
                  </td>
                  <td style="padding-left:12px;">
                    <span style="display:block;font-size:18px;font-weight:800;color:#FFFFFF;letter-spacing:-0.01em;">Dr Agri AI</span>
                    <span style="display:block;font-size:12px;color:#D3F881;font-weight:600;">Smart Agricultural Platform</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p class="email-muted" style="margin:0 0 6px 0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#096B50;">{safe_purpose}</p>
              <h1 class="email-title" style="margin:0 0 12px 0;font-size:22px;line-height:1.3;font-weight:800;color:#103D32;">Welcome to Dr Agri AI</h1>
              <p class="email-body" style="margin:0 0 22px 0;font-size:15px;line-height:1.6;color:#334155;">
                Use the one-time 6-digit verification code below to continue securely. This code will remain valid for <strong>{expires_minutes} minutes</strong>.
              </p>

              <div class="otp-box" style="background-color:#ECFDF5;border:2px solid #096B50;border-radius:14px;padding:18px 16px;text-align:center;margin:0 0 22px 0;">
                <span class="otp-digits" style="display:inline-block;font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:800;letter-spacing:8px;color:#096B50;">{safe_code}</span>
              </div>

              <div style="background-color:#FFF7ED;border:1px solid #FED7AA;border-radius:12px;padding:12px 14px;margin:0 0 18px 0;">
                <p style="margin:0;font-size:13px;line-height:1.5;color:#9A3412;">
                  <strong>Security Notice:</strong> Never share this verification code with anyone, including Dr Agri AI staff or delivery partners.
                </p>
              </div>

              <p class="email-muted" style="margin:0;font-size:13px;line-height:1.5;color:#64748B;">
                If you did not request this verification code, no further action is needed — you can safely ignore this email.
              </p>
            </td>
          </tr>
          <tr>
            <td style="border-top:1px solid #E2E8F0;padding:16px 28px;text-align:center;">
              <p class="email-muted" style="margin:0;font-size:12px;color:#64748B;">
                &copy; {year} Dr Agri AI &bull; Empowering Farmers with AI &amp; Real-Time Advisory
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""
    return subject, text_body, html_body


async def send_auth_otp_email(
    to_email: str | None,
    otp_code: str,
    purpose_label: str = "Sign-In Verification",
    expires_minutes: int = 5,
    request_id: Optional[str] = None,
) -> dict:
    """Sends a 6-digit verification OTP email without logging codes or credentials."""
    subject, text_body, html_body = build_otp_email_content(otp_code, purpose_label, expires_minutes)
    return await send_transactional_email(
        to_email,
        subject,
        text_body,
        html_body,
        ref_tag="auth_otp",
        request_id=request_id,
    )


async def send_reset_password_email(
    to_email: str,
    reset_link: str,
    request_id: Optional[str] = None,
) -> dict:
    """Send password reset email via HTTPS transactional provider chain."""
    safe_link = html.escape(str(reset_link))
    year = datetime.now(timezone.utc).year
    subject = "Reset Your Password — Dr Agri AI"
    text_body = (
        "Hello,\n\n"
        "We received a request to reset your Dr Agri AI account password.\n"
        f"Open this link within 15 minutes to choose a new password:\n{reset_link}\n\n"
        "If you did not request this, you can safely ignore this email.\n"
    )
    html_body = f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0;padding:24px 12px;background-color:#F7F9F4;font-family:'DM Sans',Inter,Arial,sans-serif;">
  <div style="max-width:540px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">
    <div style="background-color:#096B50;padding:20px 28px;color:#FFFFFF;font-size:18px;font-weight:800;">Dr Agri AI</div>
    <div style="padding:28px;">
      <h2 style="margin:0 0 12px 0;color:#103D32;font-size:20px;">Reset Your Password</h2>
      <p style="color:#334155;font-size:15px;line-height:1.6;">We received a request to reset your password. Click below within 15 minutes to set a new password:</p>
      <div style="text-align:center;margin:26px 0;">
        <a href="{safe_link}" style="background-color:#096B50;color:#FFFFFF;padding:13px 26px;text-decoration:none;border-radius:10px;font-weight:700;display:inline-block;">Reset Password</a>
      </div>
      <p style="color:#64748B;font-size:13px;">If you did not request this, please ignore this email. Your account remains safe.</p>
    </div>
    <div style="border-top:1px solid #E2E8F0;padding:14px 28px;text-align:center;font-size:12px;color:#64748B;">&copy; {year} Dr Agri AI</div>
  </div>
</body>
</html>"""
    return await send_transactional_email(
        to_email,
        subject,
        text_body,
        html_body,
        ref_tag="password_reset",
        request_id=request_id,
    )


async def send_security_alert_email(
    to_email: str | None,
    event_title: str,
    details_text: str,
    request_id: Optional[str] = None,
) -> dict:
    """Best-effort security notification email for lockouts, 2FA changes, and password updates."""
    safe_title = html.escape(str(event_title))
    safe_details = html.escape(str(details_text))
    subject = f"Dr Agri AI Security Alert — {event_title}"
    text_body = f"{event_title}\n\n{details_text}\n\nIf this was not you, reset your password and revoke all active sessions immediately."
    html_body = f"""
    <html>
      <body style="font-family: Arial, sans-serif; background-color: #f8fafc; padding: 24px;">
        <div style="max-width: 520px; margin: 0 auto; background-color: #ffffff; border: 1px solid #fecaca; border-radius: 12px; padding: 28px;">
          <h2 style="color: #b91c1c; margin: 0 0 8px 0;">Security Alert: {safe_title}</h2>
          <p style="color: #334155; font-size: 14px; line-height: 1.5;">{safe_details}</p>
          <p style="color: #64748b; font-size: 12px; margin-top: 16px;">If this was not you, reset your password immediately and click "Log out all devices" in Account &amp; Security settings.</p>
        </div>
      </body>
    </html>
    """
    return await send_transactional_email(
        to_email,
        subject,
        text_body,
        html_body,
        ref_tag="security_alert",
        request_id=request_id,
    )


async def send_delivery_otp_email(
    to_email: str | None,
    order_ref: str,
    otp_code: str,
    expires_at_iso: str,
    request_id: Optional[str] = None,
) -> dict:
    """Sends a Delivery OTP email to the customer via transactional SendGrid/Resend/SMTP pipeline."""
    subject = f"Dr Agri AI Delivery OTP — Order {order_ref}"
    text_body = (
        f"Your Delivery OTP for order {order_ref} is: {otp_code}\n\n"
        f"Only share this code with your assigned delivery partner once you receive your order.\n"
        f"Valid until: {expires_at_iso}\n"
    )
    html_body = f"""
    <html>
      <body style="font-family: Arial, sans-serif; background-color: #f8fafc; padding: 24px;">
        <div style="max-width: 520px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px;">
          <h2 style="color: #096B50; margin: 0 0 8px 0;">Dr Agri AI</h2>
          <p style="color: #0f172a; font-size: 16px; font-weight: bold; margin: 0 0 12px 0;">Your Order {html.escape(order_ref)} is Out for Delivery</p>
          <p style="color: #475569; font-size: 14px; line-height: 1.5; margin: 0 0 20px 0;">
            Share the one-time verification code below with your assigned delivery partner <strong>only after</strong> you receive your package.
          </p>
          <div style="background-color: #ecfdf5; border: 2px solid #096B50; border-radius: 10px; padding: 16px; text-align: center; margin-bottom: 18px;">
            <span style="font-size: 30px; font-weight: 800; letter-spacing: 8px; color: #096B50;">{html.escape(otp_code)}</span>
          </div>
          <p style="color: #64748b; font-size: 12px; margin: 0;">Expires: {html.escape(expires_at_iso)}</p>
        </div>
      </body>
    </html>
    """
    res = await send_transactional_email(
        to_email,
        subject,
        text_body,
        html_body,
        ref_tag=order_ref,
        request_id=request_id,
    )
    if res.get("sent"):
        return {
            "sent": True,
            "channel": "email",
            "provider": res.get("provider"),
        }
    return {
        "sent": False,
        "channel": "in_app_only",
        "reason": res.get("reason") or "Delivery failed",
    }


async def send_purchase_receipt(user_email: str, order_id: str, amount: float) -> bool:
    """Send a marketplace purchase receipt email without blocking the event loop."""
    subject = f"Dr Agri Marketplace Order #{order_id}"
    body = (
        f"Thank you for your purchase of ₹{amount:.2f} on Dr Agri AI.\n"
        f"Order Reference: #{order_id}\n"
        "Your items are being prepared for dispatch."
    )
    await asyncio.to_thread(
        NotificationService.send_email,
        user_email=user_email,
        subject=subject,
        body=body,
    )
    return True
