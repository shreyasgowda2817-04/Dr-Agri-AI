import asyncio
import copy
import logging
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_admin, get_current_user
from app.core.config import settings
from app.core.database import get_mongo_db
from app.core.rate_limit import limiter
from app.main import app
from app.models.user import UserResponse
from app.services import email as email_svc


def _match(doc, flt):
    for k, v in (flt or {}).items():
        if doc.get(k) != v:
            return False
    return True


def _apply_update(doc, upd):
    if "$set" in upd:
        doc.update(copy.deepcopy(upd["$set"]))
    if "$inc" in upd:
        for k, v in upd["$inc"].items():
            doc[k] = (doc.get(k) or 0) + v


class _MemCol:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    async def find_one(self, flt=None):
        for d in self.docs:
            if _match(d, flt):
                return copy.deepcopy(d)
        return None

    async def find_one_and_delete(self, flt=None):
        for i, d in enumerate(self.docs):
            if _match(d, flt):
                return copy.deepcopy(self.docs.pop(i))
        return None

    async def insert_one(self, doc):
        entry = copy.deepcopy(doc)
        entry.setdefault("_id", str(len(self.docs) + 1))
        self.docs.append(entry)
        return MagicMock(inserted_id=entry["_id"])

    async def update_one(self, flt, upd):
        for d in self.docs:
            if _match(d, flt):
                _apply_update(d, upd)
                return MagicMock(matched_count=1, modified_count=1)
        return MagicMock(matched_count=0, modified_count=0)

    async def delete_one(self, flt):
        for i, d in enumerate(self.docs):
            if _match(d, flt):
                self.docs.pop(i)
                return MagicMock(deleted_count=1)
        return MagicMock(deleted_count=0)

    async def delete_many(self, flt):
        before = len(self.docs)
        self.docs = [d for d in self.docs if not _match(d, flt)]
        return MagicMock(deleted_count=before - len(self.docs))


class _MemDB:
    def __init__(self):
        self._cols = {}

    def __getitem__(self, name):
        return self._cols.setdefault(name, _MemCol())


def _admin():
    return UserResponse(
        id="adm-email-1",
        name="Admin User",
        email="admin@dragri.ai",
        role="ADMIN",
        is_verified=True,
        created_at=datetime.now(timezone.utc),
    )


def _farmer():
    return UserResponse(
        id="far-email-1",
        name="Ramesh",
        email="ramesh@dragri.ai",
        role="FARMER",
        is_verified=True,
        created_at=datetime.now(timezone.utc),
    )


def test_transactional_email_priority_sendgrid_success_and_html_template(monkeypatch):
    email_svc.email_health_tracker.reset_for_tests()
    monkeypatch.setenv("EMAIL_PROVIDER", "auto")
    monkeypatch.setenv("SENDGRID_API_KEY", "SG.valid_test_key_1234567890")
    monkeypatch.setenv("SENDGRID_FROM_EMAIL", "verified@dragri.in")
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    monkeypatch.delenv("EMAIL_USER", raising=False)
    monkeypatch.delenv("EMAIL_PASS", raising=False)

    posted = []

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            posted.append((url, headers, json))
            return MagicMock(status_code=202, json=lambda: {})

    async def _run():
        with patch("app.services.email.httpx.AsyncClient", _FakeClient):
            return await email_svc.send_auth_otp_email(
                "farmer@farm.in",
                "482913",
                purpose_label="Sign-In Verification",
                expires_minutes=5,
                request_id="req-sg-ok",
            )

    res = asyncio.run(_run())
    assert res["sent"] is True
    assert res["provider"] == "sendgrid"
    assert res["delivery_stage"] == "accepted_by_provider"
    assert res["request_id"] == "req-sg-ok"
    assert posted[0][0] == "https://api.sendgrid.com/v3/mail/send"
    body = posted[0][2]
    assert body["subject"] == "Your Dr Agri AI verification code"
    assert "482913" in body["content"][1]["value"]
    assert "5 minutes" in body["content"][1]["value"]
    assert "prefers-color-scheme: dark" in body["content"][1]["value"]


def test_transactional_email_no_retry_on_401_403_and_controlled_fallback_to_resend(monkeypatch):
    email_svc.email_health_tracker.reset_for_tests()
    monkeypatch.setenv("EMAIL_PROVIDER", "auto")
    monkeypatch.setenv("SENDGRID_API_KEY", "SG.bad_key_1234567890")
    monkeypatch.setenv("SENDGRID_FROM_EMAIL", "unverified@dragri.in")
    monkeypatch.setenv("RESEND_API_KEY", "re_valid_test_key_1234567890")
    monkeypatch.setenv("RESEND_FROM_EMAIL", "onboarding@resend.dev")

    calls = []

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            calls.append(url)
            if "sendgrid.com" in url:
                return MagicMock(status_code=403, json=lambda: {"errors": [{"message": "The from address does not match a verified Sender Identity"}]})
            return MagicMock(status_code=200, json=lambda: {"id": "rs_123"})

    async def _run():
        with patch("app.services.email.httpx.AsyncClient", _FakeClient):
            return await email_svc.send_auth_otp_email("farmer@farm.in", "112233", request_id="req-fallback")

    res = asyncio.run(_run())
    # SendGrid 403 must NOT retry; controlled fallback sends once via Resend
    assert calls == ["https://api.sendgrid.com/v3/mail/send", "https://api.resend.com/emails"]
    assert res["sent"] is True
    assert res["provider"] == "resend"


def test_transactional_email_timeout_and_rate_limit_retry_then_fallback(monkeypatch):
    email_svc.email_health_tracker.reset_for_tests()
    monkeypatch.setenv("EMAIL_PROVIDER", "auto")
    monkeypatch.setenv("SENDGRID_API_KEY", "SG.timeout_test_key_1234")
    monkeypatch.setenv("SENDGRID_FROM_EMAIL", "verified@dragri.in")
    monkeypatch.setenv("RESEND_API_KEY", "re_valid_test_key_5678")
    monkeypatch.setenv("RESEND_FROM_EMAIL", "onboarding@resend.dev")

    sg_calls = {"count": 0}
    rs_calls = {"count": 0}

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            if "sendgrid.com" in url:
                sg_calls["count"] += 1
                if sg_calls["count"] == 1:
                    raise httpx.ReadTimeout("Timed out")
                return MagicMock(status_code=429, json=lambda: {"errors": [{"message": "Too many requests"}]})
            rs_calls["count"] += 1
            return MagicMock(status_code=200, json=lambda: {"id": "rs_ok"})

    async def _run():
        with patch("app.services.email.httpx.AsyncClient", _FakeClient):
            return await email_svc.send_auth_otp_email("farmer@farm.in", "998877", request_id="req-timeout")

    res = asyncio.run(_run())
    assert sg_calls["count"] == 2  # single transient retry
    assert rs_calls["count"] == 1  # controlled fallback
    assert res["sent"] is True
    assert res["provider"] == "resend"


def test_otp_security_expiry_reuse_concurrent_and_production_503(caplog, monkeypatch):
    limiter.reset()
    db = _MemDB()
    app.dependency_overrides[get_mongo_db] = lambda: db
    client = TestClient(app)

    orig_env = settings.ENVIRONMENT
    try:
        # 1. Invalid email validation
        bad_fmt = client.post("/api/v1/auth/email-otp/request", json={"email": "not-an-email"})
        assert bad_fmt.status_code == 422

        # 2. Missing provider in production returns 503 + request_id cleanly without exposing OTP
        settings.ENVIRONMENT = "production"
        with patch("app.api.routes.auth._email_provider_configured", return_value=False):
            unconf = client.post(
                "/api/v1/auth/email-otp/request",
                json={"email": "prod@farm.in"},
                headers={"X-Request-Id": "req-prod-unconf"},
            )
        assert unconf.status_code == 503
        assert unconf.json()["request_id"] == "req-prod-unconf"
        assert "Unable to send verification code" in unconf.json()["detail"]

        # 3. Valid production request hides dev preview, expires in 5 min, logs without leaking OTP or full email
        settings.ENVIRONMENT = "production"
        sent_mock = AsyncMock(return_value={"sent": True, "provider": "sendgrid", "request_id": "req-log-check"})
        with caplog.at_level(logging.INFO), patch("app.api.routes.auth._email_provider_configured", return_value=True), patch(
            "app.api.routes.auth.send_auth_otp_email", new=sent_mock
        ):
            ok_req = client.post("/api/v1/auth/email-otp/request", json={"email": "secrettest@farm.in"})
        assert ok_req.status_code == 200
        body = ok_req.json()
        assert body["expires_in_seconds"] == 300
        assert "dev_otp_preview" not in body
        code = sent_mock.call_args.args[1]
        assert code not in caplog.text
        assert "secrettest@farm.in" not in caplog.text

        # Wrong OTP returns clean message
        bad_otp = client.post("/api/v1/auth/email-otp/verify", json={"email": "secrettest@farm.in", "otp": "123123"})
        assert bad_otp.status_code == 401
        assert "Incorrect verification code" in bad_otp.json()["detail"]

        # 4. Concurrent verification race: only 1 succeeds
        from app.api.routes.auth import _verify_email_otp_record
        async def _race():
            return await asyncio.gather(
                _verify_email_otp_record(db, "secrettest@farm.in", code, purpose="login"),
                _verify_email_otp_record(db, "secrettest@farm.in", code, purpose="login"),
                return_exceptions=True,
            )

        outcomes = asyncio.run(_race())
        successes = [o for o in outcomes if o is None]
        errors = [o for o in outcomes if isinstance(o, Exception)]
        assert len(successes) == 1
        assert len(errors) == 1

        # 5. Expired OTP rejected cleanly
        limiter.reset()
        expired_hash_req = client.post("/api/v1/auth/email-otp/request", json={"email": "expired@farm.in"})
        # Use patch in non-prod to seed, then force expiration in memory DB
        with patch("app.api.routes.auth._email_provider_configured", return_value=True), patch(
            "app.api.routes.auth.send_auth_otp_email", new=AsyncMock(return_value={"sent": True})
        ):
            client.post("/api/v1/auth/email-otp/request", json={"email": "expired@farm.in"})
        db["email_otps"].docs[-1]["expires_at"] = datetime.now(timezone.utc) - timedelta(seconds=10)
        exp_verify = client.post("/api/v1/auth/email-otp/verify", json={"email": "expired@farm.in", "otp": "000000"})
        assert exp_verify.status_code == 400
        assert "expired" in exp_verify.json()["detail"].lower()
    finally:
        settings.ENVIRONMENT = orig_env
        app.dependency_overrides.clear()


def test_admin_email_health_monitoring_and_rbac():
    limiter.reset()
    db = _MemDB()
    email_svc.email_health_tracker.reset_for_tests()
    app.dependency_overrides[get_mongo_db] = lambda: db
    client = TestClient(app)
    try:
        app.dependency_overrides[get_current_admin] = _admin
        res = client.get("/api/v1/admin/email-health")
        assert res.status_code == 200
        data = res.json()
        assert "configured_provider" in data
        assert "successful_submissions" in data
        assert "failed_submissions" in data
        assert "sendgrid" in data["providers"]
        assert "resend" in data["providers"]

        with patch(
            "app.services.email.send_transactional_email",
            new=AsyncMock(return_value={"sent": True, "provider": "sendgrid", "delivery_stage": "accepted_by_provider"}),
        ):
            test_res = client.post("/api/v1/admin/email-health/test", json={"recipient_email": "verify@farm.in"})
            assert test_res.status_code == 200
            assert test_res.json()["sent"] is True
            assert len(db["audit_logs"].docs) >= 1
    finally:
        app.dependency_overrides.clear()


def _clear_email_settings(monkeypatch):
    for key in (
        "EMAIL_PROVIDER",
        "SENDGRID_API_KEY",
        "SENDGRID_FROM_EMAIL",
        "BREVO_API_KEY",
        "BREVO_FROM_EMAIL",
        "RESEND_API_KEY",
        "RESEND_FROM_EMAIL",
        "EMAIL_USER",
        "EMAIL_PASS",
    ):
        monkeypatch.setenv(key, "")
        if hasattr(email_svc.settings, key):
            monkeypatch.setattr(email_svc.settings, key, "" if key == "EMAIL_PROVIDER" else None)


def test_render_smtp_only_flags_config_issue(monkeypatch):
    email_svc.email_health_tracker.reset_for_tests()
    _clear_email_settings(monkeypatch)
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("EMAIL_PROVIDER", "auto")
    monkeypatch.setenv("EMAIL_USER", "alerts@example.com")
    monkeypatch.setenv("EMAIL_PASS", "app-pass-placeholder")

    status = email_svc.get_email_service_status()
    assert status["active_primary_provider"] == "smtp"
    assert any("Render restricts outbound SMTP ports" in issue for issue in status["config_issues"])


def test_resend_sandbox_flags_warning_sanitizes_403_and_prioritizes_brevo(monkeypatch):
    email_svc.email_health_tracker.reset_for_tests()
    _clear_email_settings(monkeypatch)
    monkeypatch.setenv("EMAIL_PROVIDER", "auto")
    monkeypatch.setenv("RESEND_API_KEY", "re_dummy_sandbox_key_1234567890")
    monkeypatch.setenv("RESEND_FROM_EMAIL", "onboarding@resend.dev")

    status = email_svc.get_email_service_status()
    assert status["providers"]["resend"]["sandbox_only"] is True
    assert any("onboarding@resend.dev" in issue for issue in status["config_issues"])

    class _ResendSandbox403Client:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            return MagicMock(
                status_code=403,
                json=lambda: {
                    "message": "You can only send testing emails to your own email address (owner@gmail.com). To send emails to other recipients, please verify a domain at resend.com/domains."
                },
            )

    async def _run_sandbox_fail():
        with patch("app.services.email.httpx.AsyncClient", _ResendSandbox403Client):
            return await email_svc.send_auth_otp_email("other@gmail.com", "654321", request_id="req-rs-sandbox")

    fail_res = asyncio.run(_run_sandbox_fail())
    assert fail_res["sent"] is False
    assert fail_res["status_code"] == 403
    assert "owner@gmail.com" not in fail_res["reason"]
    assert "onboarding@resend.dev" in fail_res["reason"]

    # Adding Brevo automatically bypasses the @resend.dev sandbox in auto mode
    monkeypatch.setenv("BREVO_API_KEY", "xkeysib-dummy-brevo-key-1234567890")
    monkeypatch.setenv("BREVO_FROM_EMAIL", "owner@gmail.com")
    status_with_brevo = email_svc.get_email_service_status()
    assert status_with_brevo["available_providers"][0] == "brevo"
    assert status_with_brevo["config_issues"] == []

    brevo_calls = []

    class _BrevoClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            brevo_calls.append((url, headers, json))
            return MagicMock(status_code=201, json=lambda: {"messageId": "<brevo-1>"})

    async def _run_brevo():
        with patch("app.services.email.httpx.AsyncClient", _BrevoClient):
            return await email_svc.send_auth_otp_email("other@gmail.com", "778899", request_id="req-brevo-ok")

    ok_res = asyncio.run(_run_brevo())
    assert ok_res["sent"] is True
    assert ok_res["provider"] == "brevo"
    assert brevo_calls[0][0] == "https://api.brevo.com/v3/smtp/email"
    assert brevo_calls[0][2]["sender"]["email"] == "owner@gmail.com"
    assert brevo_calls[0][2]["to"] == [{"email": "other@gmail.com"}]
    assert "778899" in brevo_calls[0][2]["htmlContent"]

    # Reject accidental xsmtpsib- SMTP key pasted into BREVO_API_KEY cleanly with clear diagnostic
    monkeypatch.setenv("BREVO_API_KEY", "xsmtpsib-accidental-smtp-key-1234567890")
    bad_brevo_status = email_svc.get_email_service_status()
    assert bad_brevo_status["providers"]["brevo"]["configured"] is False
    assert any("xsmtpsib-" in issue for issue in bad_brevo_status["config_issues"])


def test_forgot_password_rejects_placeholder_frontend_url(monkeypatch):
    limiter.reset()
    db = _MemDB()
    db._cols["users"] = _MemCol(
        [
            {
                "id": "u-reset-1",
                "_id": "u-reset-1",
                "name": "Shreyas",
                "email": "resettest@dragri.in",
                "role": "ADMIN",
                "password_hash": "hash",
                "created_at": datetime.now(timezone.utc),
            }
        ]
    )
    app.dependency_overrides[get_mongo_db] = lambda: db
    client = TestClient(app)
    orig_front = settings.FRONTEND_URL
    orig_env = settings.ENVIRONMENT
    try:
        settings.FRONTEND_URL = "YOUR_FRONTEND_URL"
        settings.ENVIRONMENT = "production"
        sent_links = []

        async def _fake_reset(to_email, reset_link, request_id=None):
            sent_links.append((to_email, reset_link))
            return {"sent": True, "provider": "resend"}

        with patch("app.api.routes.auth.send_reset_password_email", new=_fake_reset):
            res = client.post(
                "/api/v1/auth/forgot-password",
                json={"email": "resettest@dragri.in"},
                headers={"Origin": "https://dragri-ai.vercel.app"},
            )
        assert res.status_code == 200
        assert len(sent_links) == 1
        assert sent_links[0][1].startswith("https://dragri-ai.vercel.app/reset-password?token=")
        assert "YOUR_FRONTEND_URL" not in sent_links[0][1]
    finally:
        settings.FRONTEND_URL = orig_front
        settings.ENVIRONMENT = orig_env
        app.dependency_overrides.clear()
