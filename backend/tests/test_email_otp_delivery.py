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
from app.core.security import get_password_hash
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


def _clear_email_settings(monkeypatch):
    for key in (
        "EMAIL_PROVIDER",
        "EMAIL_FROM_NAME",
        "SENDGRID_API_KEY",
        "SENDGRID_FROM_EMAIL",
        "BREVO_API_KEY",
        "BREVO_FROM_EMAIL",
        "BREVO_FROM_NAME",
        "RESEND_API_KEY",
        "RESEND_FROM_EMAIL",
        "EMAIL_USER",
        "EMAIL_PASS",
    ):
        monkeypatch.setenv(key, "")
        if hasattr(email_svc.settings, key):
            monkeypatch.setattr(email_svc.settings, key, "auto" if key == "EMAIL_PROVIDER" else ("Dr Agri AI" if key in ("EMAIL_FROM_NAME", "BREVO_FROM_NAME") else None))


def test_brevo_primary_priority_custom_name_and_multidomain_delivery(caplog, monkeypatch):
    email_svc.email_health_tracker.reset_for_tests()
    _clear_email_settings(monkeypatch)
    monkeypatch.setenv("EMAIL_PROVIDER", "auto")
    monkeypatch.setenv("BREVO_API_KEY", "xkeysib-valid-brevo-primary-key-1234567890")
    monkeypatch.setenv("BREVO_FROM_EMAIL", "alerts@dragri.in")
    monkeypatch.setenv("BREVO_FROM_NAME", "Dr Agri Support")
    monkeypatch.setenv("RESEND_API_KEY", "re_verified_domain_key_1234567890")
    monkeypatch.setenv("RESEND_FROM_EMAIL", "noreply@dragri.in")
    monkeypatch.setenv("SENDGRID_API_KEY", "SG.valid_sendgrid_key_1234567890")
    monkeypatch.setenv("SENDGRID_FROM_EMAIL", "sg@dragri.in")

    status = email_svc.get_email_service_status()
    assert status["active_primary_provider"] == "brevo"
    assert status["available_providers"] == ["brevo", "resend", "sendgrid"]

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
            return MagicMock(status_code=201, json=lambda: {"messageId": "<brevo-msg-1>"})

    recipients = [
        "farmer.one@gmail.com",
        "farmer.two@gmail.com",
        "grower@outlook.com",
        "harvest@yahoo.com",
    ]
    with caplog.at_level(logging.INFO), patch("app.services.email.httpx.AsyncClient", _FakeClient):
        for idx, recipient in enumerate(recipients):
            res = asyncio.run(
                email_svc.send_auth_otp_email(
                    recipient,
                    f"48291{idx}",
                    purpose_label="Sign-In Verification",
                    expires_minutes=5,
                    request_id=f"req-brevo-{idx}",
                )
            )
            assert res["sent"] is True
            assert res["provider"] == "brevo"
            assert res["delivery_stage"] == "accepted_by_provider"
            assert res["fallback_used"] is False
            assert res["fallback_status"] == "not_needed"
            assert f"48291{idx}" not in caplog.text
            assert recipient not in caplog.text

    assert len(posted) == 4
    assert all(url == "https://api.brevo.com/v3/smtp/email" for url, _, _ in posted)
    assert posted[0][2]["sender"] == {"name": "Dr Agri Support", "email": "alerts@dragri.in"}
    assert posted[0][2]["subject"] == "Your Dr Agri AI verification code"
    assert "482910" in posted[0][2]["htmlContent"]
    assert "prefers-color-scheme: dark" in posted[0][2]["htmlContent"]


def test_brevo_failure_and_verified_resend_fallback(monkeypatch):
    email_svc.email_health_tracker.reset_for_tests()
    _clear_email_settings(monkeypatch)
    monkeypatch.setenv("EMAIL_PROVIDER", "auto")
    monkeypatch.setenv("BREVO_API_KEY", "xkeysib-primary-brevo-key-1234567890")
    monkeypatch.setenv("BREVO_FROM_EMAIL", "alerts@dragri.in")
    monkeypatch.setenv("RESEND_API_KEY", "re_verified_domain_key_1234567890")
    monkeypatch.setenv("RESEND_FROM_EMAIL", "noreply@dragri.in")

    calls = []

    class _FakeFallbackClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            calls.append(url)
            if "brevo.com" in url:
                return MagicMock(status_code=503, json=lambda: {"code": "service_unavailable", "message": "Temporary outage"})
            return MagicMock(status_code=200, json=lambda: {"id": "rs_fallback_1"})

    async def _run():
        with patch("app.services.email.httpx.AsyncClient", _FakeFallbackClient):
            return await email_svc.send_auth_otp_email("farmer@outlook.com", "112233", request_id="req-fb-ok")

    res = asyncio.run(_run())
    assert res["sent"] is True
    assert res["provider"] == "resend"
    assert res["fallback_used"] is True
    assert res["fallback_status"] == "fallback_succeeded"
    assert calls == [
        "https://api.brevo.com/v3/smtp/email",
        "https://api.brevo.com/v3/smtp/email",
        "https://api.resend.com/emails",
    ]


def test_invalid_credentials_and_quota_exhaustion_no_retry_and_fallback(monkeypatch):
    email_svc.email_health_tracker.reset_for_tests()
    _clear_email_settings(monkeypatch)
    monkeypatch.setenv("EMAIL_PROVIDER", "auto")
    monkeypatch.setenv("BREVO_API_KEY", "xkeysib-bad-or-quota-key-1234567890")
    monkeypatch.setenv("BREVO_FROM_EMAIL", "alerts@dragri.in")
    monkeypatch.setenv("RESEND_API_KEY", "re_verified_domain_key_1234567890")
    monkeypatch.setenv("RESEND_FROM_EMAIL", "noreply@dragri.in")

    # 1. Invalid credentials (401) -> no retry on Brevo, immediate fallback to verified Resend
    calls_401 = []

    class _BadCredsClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            calls_401.append(url)
            if "brevo.com" in url:
                return MagicMock(status_code=401, json=lambda: {"code": "unauthorized", "message": "Key not found"})
            return MagicMock(status_code=200, json=lambda: {"id": "rs_recovered"})

    with patch("app.services.email.httpx.AsyncClient", _BadCredsClient):
        r401 = asyncio.run(email_svc.send_auth_otp_email("farmer@yahoo.com", "334455", request_id="req-401"))
    assert calls_401 == ["https://api.brevo.com/v3/smtp/email", "https://api.resend.com/emails"]
    assert r401["sent"] is True
    assert r401["provider"] == "resend"
    assert r401["fallback_used"] is True

    # 2. Quota exhaustion (402 / quota_exceeded) on Brevo + quota exhaustion on Resend -> both fail without retrying quota errors
    calls_quota = []

    class _QuotaExhaustedClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            calls_quota.append(url)
            if "brevo.com" in url:
                return MagicMock(status_code=402, json=lambda: {"code": "not_enough_credits", "message": "Daily credit quota exceeded"})
            return MagicMock(status_code=429, json=lambda: {"name": "quota_exceeded", "message": "Monthly email quota exceeded"})

    with patch("app.services.email.httpx.AsyncClient", _QuotaExhaustedClient):
        r_quota = asyncio.run(email_svc.send_auth_otp_email("farmer@gmail.com", "667788", request_id="req-quota"))
    assert calls_quota == ["https://api.brevo.com/v3/smtp/email", "https://api.resend.com/emails"]
    assert r_quota["sent"] is False
    assert r_quota["provider_error_code"] == "quota_exceeded"
    assert r_quota["fallback_status"] == "fallback_exhausted"


def test_resend_sandbox_never_used_for_public_otp_and_sanitizes_403(monkeypatch):
    email_svc.email_health_tracker.reset_for_tests()
    _clear_email_settings(monkeypatch)
    monkeypatch.setenv("EMAIL_PROVIDER", "auto")
    monkeypatch.setenv("RESEND_API_KEY", "re_dummy_sandbox_key_1234567890")
    monkeypatch.setenv("RESEND_FROM_EMAIL", "onboarding@resend.dev")

    status = email_svc.get_email_service_status()
    assert status["configured"] is False
    assert status["providers"]["resend"]["configured"] is False
    assert status["providers"]["resend"]["sandbox_only"] is True
    assert any("onboarding@resend.dev" in issue for issue in status["config_issues"])

    # Attempting delivery with only onboarding@resend.dev refuses public dispatch before calling Resend
    called = []

    class _ShouldNotCallClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, *a, **kw):
            called.append(a)
            return MagicMock(status_code=200)

    with patch("app.services.email.httpx.AsyncClient", _ShouldNotCallClient):
        blocked = asyncio.run(email_svc.send_auth_otp_email("other@gmail.com", "654321", request_id="req-sandbox-block"))
    assert called == []
    assert blocked["sent"] is False
    assert blocked["delivery_stage"] == "unconfigured"
    assert blocked["provider_error_code"] == "sandbox_restriction"

    # Even explicit EMAIL_PROVIDER=resend rejects onboarding@resend.dev and webmail senders
    monkeypatch.setenv("EMAIL_PROVIDER", "resend")
    assert email_svc.is_email_delivery_configured() is False

    # Sanitization helper strips personal account owner emails from upstream 403 payload
    fake_403 = MagicMock(
        status_code=403,
        json=lambda: {
            "message": "You can only send testing emails to your own email address (owner@gmail.com). To send emails to other recipients, please verify a domain at resend.com/domains."
        },
    )
    sanitized_msg, err_code, perm = email_svc._extract_provider_error_details(fake_403, "resend")
    assert perm is True
    assert err_code == "sandbox_restriction"
    assert "owner@gmail.com" not in sanitized_msg
    assert "onboarding@resend.dev" in sanitized_msg

    # Adding Brevo puts Brevo as primary while keeping unverified resend out of active chain
    monkeypatch.setenv("EMAIL_PROVIDER", "auto")
    monkeypatch.setenv("BREVO_API_KEY", "xkeysib-dummy-brevo-key-1234567890")
    monkeypatch.setenv("BREVO_FROM_EMAIL", "owner@gmail.com")
    status_with_brevo = email_svc.get_email_service_status()
    assert status_with_brevo["available_providers"] == ["brevo"]

    # Reject accidental xsmtpsib- SMTP key pasted into BREVO_API_KEY
    monkeypatch.setenv("BREVO_API_KEY", "xsmtpsib-accidental-smtp-key-1234567890")
    bad_brevo_status = email_svc.get_email_service_status()
    assert bad_brevo_status["providers"]["brevo"]["configured"] is False
    assert any("xsmtpsib-" in issue for issue in bad_brevo_status["config_issues"])


def test_full_otp_flows_registration_login_cooldown_attempts_duplicate_and_concurrent(caplog, monkeypatch):
    limiter.reset()
    _clear_email_settings(monkeypatch)
    monkeypatch.setenv("OTP_RESEND_COOLDOWN_SECONDS", "60")
    monkeypatch.setenv("OTP_EXPIRY_MINUTES", "5")
    monkeypatch.setenv("OTP_MAX_ATTEMPTS", "5")

    db = _MemDB()
    # Seed existing user (Outlook) and test registration flow (Gmail & Yahoo)
    db._cols["users"] = _MemCol(
        [
            {
                "id": "u-existing-1",
                "_id": "u-existing-1",
                "name": "Existing Farmer",
                "email": "existing.farmer@outlook.com",
                "role": "FARMER",
                "password_hash": get_password_hash("Farmer@2026"),
                "email_verified": False,
                "is_active": True,
                "created_at": datetime.now(timezone.utc),
            }
        ]
    )
    app.dependency_overrides[get_mongo_db] = lambda: db
    client = TestClient(app)

    orig_env = settings.ENVIRONMENT
    try:
        settings.ENVIRONMENT = "production"

        # 1. Both providers unavailable -> returns clean 503 with request_id, NEVER bypasses verification
        monkeypatch.setenv("EMAIL_PROVIDER", "auto")
        monkeypatch.setenv("BREVO_API_KEY", "xkeysib-down-1234567890")
        monkeypatch.setenv("BREVO_FROM_EMAIL", "alerts@dragri.in")
        monkeypatch.setenv("RESEND_API_KEY", "re_down_1234567890")
        monkeypatch.setenv("RESEND_FROM_EMAIL", "noreply@dragri.in")

        class _BothDownClient:
            def __init__(self, *a, **kw):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            async def post(self, url, headers=None, json=None):
                return MagicMock(status_code=503, json=lambda: {"message": "Upstream outage"})

        with patch("app.services.email.httpx.AsyncClient", _BothDownClient):
            down_res = client.post(
                "/api/v1/auth/email-otp/request",
                json={"email": "newfarmer@gmail.com"},
                headers={"X-Request-Id": "req-both-down"},
            )
        assert down_res.status_code == 503
        assert down_res.json()["request_id"] == "req-both-down"
        assert "Unable to send verification code" in down_res.json()["detail"]

        # 2. New user registration via Email OTP (Gmail) + Resend Cooldown (60s)
        delivered = []

        class _SuccessBrevoClient:
            def __init__(self, *a, **kw):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            async def post(self, url, headers=None, json=None):
                delivered.append((url, json["to"][0]["email"], json["htmlContent"]))
                return MagicMock(status_code=201, json=lambda: {"messageId": "<ok-1>"})

        with caplog.at_level(logging.INFO), patch("app.services.email.httpx.AsyncClient", _SuccessBrevoClient):
            reg_req = client.post("/api/v1/auth/email-otp/request", json={"email": "newfarmer@gmail.com"})
        assert reg_req.status_code == 200
        reg_body = reg_req.json()
        assert reg_body["expires_in_seconds"] == 300
        assert reg_body["resend_after_seconds"] == 60
        assert "dev_otp_preview" not in reg_body

        # Cooldown rejects immediate resend with 429 + Retry-After
        cooldown_res = client.post("/api/v1/auth/email-otp/request", json={"email": "newfarmer@gmail.com"})
        assert cooldown_res.status_code == 429
        assert "60 seconds" in cooldown_res.json()["detail"]
        assert int(cooldown_res.headers.get("retry-after", "0")) >= 1

        # Extract sent 6-digit OTP from email HTML content (not from API or logs)
        import re
        otp_match = re.search(r">(\d{6})<", delivered[-1][2])
        assert otp_match is not None
        reg_otp = otp_match.group(1)
        assert reg_otp not in caplog.text
        assert "newfarmer@gmail.com" not in caplog.text

        # Complete registration via OTP verify -> creates FARMER with email_verified=True
        reg_ver = client.post(
            "/api/v1/auth/email-otp/verify",
            json={
                "email": "newfarmer@gmail.com",
                "otp": reg_otp,
                "name": "Ravi Kumar",
                "is_registration": True,
                "accepted_terms": True,
            },
        )
        assert reg_ver.status_code == 200
        assert reg_ver.json()["user"]["role"] == "FARMER"
        assert reg_ver.json()["user"]["email_verified"] is True

        # 3. Existing user login via Email OTP (Outlook) -> wrong attempts lock after 5 -> fresh code -> concurrent verification
        with patch("app.services.email.httpx.AsyncClient", _SuccessBrevoClient):
            ex_req = client.post("/api/v1/auth/email-otp/request", json={"email": "existing.farmer@outlook.com"})
        assert ex_req.status_code == 200
        ex_otp = re.search(r">(\d{6})<", delivered[-1][2]).group(1)

        for _ in range(5):
            bad_try = client.post(
                "/api/v1/auth/email-otp/verify",
                json={"email": "existing.farmer@outlook.com", "otp": "000000"},
            )
            assert bad_try.status_code == 401
        locked_try = client.post(
            "/api/v1/auth/email-otp/verify",
            json={"email": "existing.farmer@outlook.com", "otp": ex_otp},
        )
        assert locked_try.status_code == 429

        # Request fresh code after max attempts invalidated previous record -> concurrent verification allows only 1
        with patch("app.services.email.httpx.AsyncClient", _SuccessBrevoClient):
            ex_req2 = client.post("/api/v1/auth/email-otp/request", json={"email": "existing.farmer@outlook.com"})
        assert ex_req2.status_code == 200
        ex_otp2 = re.search(r">(\d{6})<", delivered[-1][2]).group(1)

        from app.api.routes.auth import _verify_email_otp_record

        async def _race_verify():
            return await asyncio.gather(
                _verify_email_otp_record(db, "existing.farmer@outlook.com", ex_otp2, purpose="login"),
                _verify_email_otp_record(db, "existing.farmer@outlook.com", ex_otp2, purpose="login"),
                return_exceptions=True,
            )

        race_outcomes = asyncio.run(_race_verify())
        assert len([o for o in race_outcomes if o is None]) == 1
        assert len([o for o in race_outcomes if isinstance(o, Exception)]) == 1

        # 4. Duplicate simultaneous OTP requests for same Yahoo email -> strictly 1 email sent
        from app.api.routes.auth import _issue_email_otp

        before_count = len(delivered)

        async def _race_issue():
            with patch("app.services.email.httpx.AsyncClient", _SuccessBrevoClient):
                return await asyncio.gather(
                    _issue_email_otp(db, "concurrent.user@yahoo.com", purpose="login", request_id="dup-1"),
                    _issue_email_otp(db, "concurrent.user@yahoo.com", purpose="login", request_id="dup-2"),
                    return_exceptions=True,
                )

        issue_outcomes = asyncio.run(_race_issue())
        assert len([o for o in issue_outcomes if isinstance(o, dict)]) == 1
        assert len([o for o in issue_outcomes if isinstance(o, Exception)]) == 1
        assert len(delivered) == before_count + 1

        # 5. Expired OTP rejected cleanly
        db["email_otps"].docs[-1]["expires_at"] = datetime.now(timezone.utc) - timedelta(seconds=10)
        exp_res = client.post(
            "/api/v1/auth/email-otp/verify",
            json={"email": "concurrent.user@yahoo.com", "otp": "123456"},
        )
        assert exp_res.status_code == 400
        assert "expired" in exp_res.json()["detail"].lower()

        # 6. Email verification endpoint for signed-in user (/verify-email/request -> /verify-email/confirm)
        existing_user_resp = UserResponse(
            id="u-existing-1",
            name="Existing Farmer",
            email="existing.farmer@outlook.com",
            role="FARMER",
            is_verified=False,
            created_at=datetime.now(timezone.utc),
        )
        app.dependency_overrides[get_current_user] = lambda: existing_user_resp
        with patch("app.services.email.httpx.AsyncClient", _SuccessBrevoClient):
            ve_req = client.post("/api/v1/auth/verify-email/request")
        assert ve_req.status_code == 200
        ve_otp = re.search(r">(\d{6})<", delivered[-1][2]).group(1)
        ve_conf = client.post("/api/v1/auth/verify-email/confirm", json={"otp": ve_otp})
        assert ve_conf.status_code == 200
        assert ve_conf.json()["email_verified"] is True

        # Verify structured health tracker logging captures provider, masked recipient, status, error code, fallback_status & timestamp
        events = email_svc.get_email_service_status()["recent_events"]
        assert len(events) > 0
        latest_evt = events[0]
        assert latest_evt["provider"] == "brevo"
        assert latest_evt["delivery_stage"] == "accepted_by_provider"
        assert latest_evt["fallback_status"] == "not_needed"
        assert "provider_error_code" in latest_evt
        assert "timestamp" in latest_evt
        assert "existing.farmer@outlook.com" not in latest_evt["recipient"]
    finally:
        settings.ENVIRONMENT = orig_env
        app.dependency_overrides.clear()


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
        assert "brevo" in data["providers"]
        assert "resend" in data["providers"]

        with patch(
            "app.services.email.send_transactional_email",
            new=AsyncMock(return_value={"sent": True, "provider": "brevo", "delivery_stage": "accepted_by_provider"}),
        ):
            test_res = client.post("/api/v1/admin/email-health/test", json={"recipient_email": "verify@farm.in"})
            assert test_res.status_code == 200
            assert test_res.json()["sent"] is True
            assert len(db["audit_logs"].docs) >= 1
    finally:
        app.dependency_overrides.clear()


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
            return {"sent": True, "provider": "brevo"}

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


def test_password_signup_requires_brevo_verified_otp_and_rejects_unconfigured_delivery(monkeypatch):
    limiter.reset()
    _clear_email_settings(monkeypatch)
    db = _MemDB()
    app.dependency_overrides[get_mongo_db] = lambda: db
    client = TestClient(app)

    orig_env = settings.ENVIRONMENT
    try:
        settings.ENVIRONMENT = "test"
        signup_payload = {
            "name": "Kisan Proof",
            "email": "verified.signup@gmail.com",
            "password": "HarvestSecure#2026",
            "accepted_terms": True,
        }

        # Password signup refuses code generation without real email delivery proof even in non-production
        unconf_res = client.post("/api/v1/auth/register/request-otp", json=signup_payload)
        assert unconf_res.status_code == 503
        assert len(db["users"].docs) == 0

        # Configure Brevo primary provider -> sends 6-digit OTP and verifies registration
        monkeypatch.setenv("EMAIL_PROVIDER", "auto")
        monkeypatch.setenv("BREVO_API_KEY", "xkeysib-signup-test-key-1234567890")
        monkeypatch.setenv("BREVO_FROM_EMAIL", "alerts@dragri.in")
        delivered_html = []

        class _SignupBrevoClient:
            def __init__(self, *a, **kw):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            async def post(self, url, headers=None, json=None):
                delivered_html.append(json["htmlContent"])
                return MagicMock(status_code=201, json=lambda: {"messageId": "<signup-1>"})

        with patch("app.services.email.httpx.AsyncClient", _SignupBrevoClient):
            req_res = client.post("/api/v1/auth/register/request-otp", json=signup_payload)
        assert req_res.status_code == 200
        assert req_res.json()["resend_after_seconds"] == 60
        import re
        otp_code = re.search(r">(\d{6})<", delivered_html[0]).group(1)

        # Wrong OTP rejects cleanly before user creation
        bad_reg = client.post("/api/v1/auth/register", json={**signup_payload, "otp": "000000"})
        assert bad_reg.status_code == 401
        assert len(db["users"].docs) == 0

        # Valid OTP creates verified account
        ok_reg = client.post("/api/v1/auth/register", json={**signup_payload, "otp": otp_code})
        assert ok_reg.status_code == 201
        assert ok_reg.json()["user"]["email_verified"] is True
        assert len(db["users"].docs) == 1
    finally:
        settings.ENVIRONMENT = orig_env
        app.dependency_overrides.clear()
