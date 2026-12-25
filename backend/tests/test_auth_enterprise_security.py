import copy
import time
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from bson import ObjectId
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_admin, get_current_user
from app.api.routes.auth import _validate_webauthn_origin
from app.core.config import settings
from app.core.database import get_mongo_db
from app.core.rate_limit import limiter
from app.core.security import compute_totp_code, decode_token, get_password_hash
from app.main import app, lifespan
from app.models.mongo_models import UserRole
from app.models.user import UserResponse


class _StatefulCursor:
    def __init__(self, docs):
        self._docs = [copy.deepcopy(d) for d in docs]

    def sort(self, key, direction=1):
        reverse = direction == -1
        self._docs.sort(key=lambda d: str(d.get(key) or ""), reverse=reverse)
        return self

    def skip(self, n):
        self._docs = self._docs[n:]
        return self

    def limit(self, n):
        self._docs = self._docs[:n]
        return self

    async def to_list(self, length=None):
        if length is None:
            return [copy.deepcopy(d) for d in self._docs]
        return [copy.deepcopy(d) for d in self._docs[:length]]


def _match(doc, flt):
    if not flt:
        return True
    for k, v in flt.items():
        if k == "$or":
            if not any(_match(doc, sub) for sub in v):
                return False
            continue
        if "." in k:
            parent, child = k.split(".", 1)
            arr = doc.get(parent)
            if isinstance(arr, list):
                if not any(isinstance(el, dict) and el.get(child) == v for el in arr):
                    return False
                continue
        val = doc.get(k)
        if isinstance(v, dict):
            if "$regex" in v:
                import re

                flags = re.IGNORECASE if "i" in str(v.get("$options", "")) else 0
                if not val or not re.search(v["$regex"], str(val), flags):
                    return False
            elif "$gt" in v:
                if val is None or val <= v["$gt"]:
                    return False
        else:
            if val is None and v is None:
                continue
            if val != v:
                return False
    return True


def _apply_update(doc, update):
    if "$set" in update:
        for k, v in update["$set"].items():
            doc[k] = copy.deepcopy(v)
    if "$inc" in update:
        for k, v in update["$inc"].items():
            doc[k] = (doc.get(k) or 0) + v
    if "$push" in update:
        for k, v in update["$push"].items():
            doc.setdefault(k, []).append(copy.deepcopy(v))
    if "$pull" in update:
        for k, v in update["$pull"].items():
            if k in doc and isinstance(doc[k], list):
                doc[k] = [item for item in doc[k] if item != v]


class _StatefulCollection:
    def __init__(self):
        self.docs = []

    def __bool__(self):
        raise NotImplementedError(
            "Collection objects do not implement truth value testing or bool(). Compare with None instead."
        )

    async def find_one(self, flt=None):
        for doc in self.docs:
            if _match(doc, flt or {}):
                return copy.deepcopy(doc)
        return None

    async def find_one_and_delete(self, flt=None):
        for idx, doc in enumerate(self.docs):
            if _match(doc, flt or {}):
                popped = self.docs.pop(idx)
                return copy.deepcopy(popped)
        return None

    async def insert_one(self, doc):
        entry = copy.deepcopy(doc)
        if "_id" not in entry:
            entry["_id"] = str(ObjectId())
        self.docs.append(entry)
        return MagicMock(inserted_id=entry["_id"])

    async def update_one(self, flt, update):
        for doc in self.docs:
            if _match(doc, flt):
                _apply_update(doc, update)
                return MagicMock(matched_count=1, modified_count=1)
        return MagicMock(matched_count=0, modified_count=0)

    async def update_many(self, flt, update):
        count = 0
        for doc in self.docs:
            if _match(doc, flt):
                _apply_update(doc, update)
                count += 1
        return MagicMock(matched_count=count, modified_count=count)

    async def delete_one(self, flt):
        for idx, doc in enumerate(self.docs):
            if _match(doc, flt):
                self.docs.pop(idx)
                return MagicMock(deleted_count=1)
        return MagicMock(deleted_count=0)

    async def delete_many(self, flt):
        before = len(self.docs)
        self.docs = [d for d in self.docs if not _match(d, flt)]
        return MagicMock(deleted_count=before - len(self.docs))

    async def count_documents(self, flt=None):
        return sum(1 for d in self.docs if _match(d, flt or {}))

    def find(self, flt=None):
        return _StatefulCursor([d for d in self.docs if _match(d, flt or {})])


class _StatefulDB:
    def __init__(self):
        self.cols = {}

    def __bool__(self):
        raise NotImplementedError(
            "Database objects do not implement truth value testing or bool(). Compare with None instead."
        )

    def __getitem__(self, name):
        if name not in self.cols:
            self.cols[name] = _StatefulCollection()
        return self.cols[name]


@pytest.fixture
def stateful_auth_client():
    try:
        if hasattr(limiter, "reset"):
            limiter.reset()
        elif hasattr(limiter, "_storage") and hasattr(limiter._storage, "reset"):
            limiter._storage.reset()
    except Exception:
        pass
    db = _StatefulDB()
    app.dependency_overrides[get_mongo_db] = lambda: db
    client = TestClient(app)
    yield client, db
    app.dependency_overrides.clear()


def _signup_code(client, data):
    sender = AsyncMock(return_value={"sent": True, "channel": "email"})
    with patch("app.api.routes.auth._email_provider_configured", return_value=True), patch(
        "app.api.routes.auth.send_auth_otp_email", new=sender
    ):
        response = client.post("/api/v1/auth/register/request-otp", json=data)
    assert response.status_code == 200
    assert "dev_otp_preview" not in response.json()
    return sender.call_args.args[1]


def _signup(client, json):
    data = {**json, "accepted_terms": True}
    code = _signup_code(client, data)
    return client.post("/api/v1/auth/register", json={**data, "otp": code})


def test_password_signup_requires_email_proof(stateful_auth_client):
    client, db = stateful_auth_client
    data = dict(name="Field User", email="proof@farm.in", password="HarvestSecure#2026", accepted_terms=True)
    url = "/api/v1/auth/register"
    assert client.post(url, json=data).status_code == 422
    code = _signup_code(client, data)
    assert client.post(url, json={**data, "otp": "000000"}).status_code == 401
    assert client.post(url, json={**data, "email": "other@farm.in", "otp": code}).status_code == 400
    assert not db["users"].docs
    assert client.post(url, json={**data, "otp": code}).status_code == 201
    assert db["users"].docs[0]["email_verified"] is True
    assert client.post(url, json={**data, "otp": code}).status_code == 400
    assert len(db["users"].docs) == 1


def test_password_policy_rejects_weak_and_personal_passwords(stateful_auth_client):
    client, _ = stateful_auth_client

    # Common weak password rejected
    res_common = client.post(
        "/api/v1/auth/register/request-otp",
        json={"accepted_terms": True, "name": "Ramesh Gowda", "email": "ramesh@farm.in", "password": "password123"},
    )
    assert res_common.status_code == 400
    assert "common" in res_common.json()["detail"].lower()

    # Personal email prefix reused in password rejected
    res_personal = client.post(
        "/api/v1/auth/register/request-otp",
        json={"accepted_terms": True, "name": "Ramesh Gowda", "email": "ramesh@farm.in", "password": "Ramesh@2026"},
    )
    assert res_personal.status_code == 400
    assert "email" in res_personal.json()["detail"].lower()

    # Too few character classes (only lowercase + digit = 2 classes)
    res_classes = client.post(
        "/api/v1/auth/register/request-otp",
        json={"accepted_terms": True, "name": "Suresh", "email": "suresh@farm.in", "password": "farmer2026"},
    )
    assert res_classes.status_code == 400

    # Compliant 3-of-4 password succeeds cleanly
    res_ok = _signup(
        client,
        json={"name": "Basavaraj", "email": "basavaraj@farm.in", "password": "KisanCrop@2026"},
    )
    assert res_ok.status_code in (200, 201)
    assert res_ok.json()["access_token"]
    assert res_ok.json()["user"]["email"] == "basavaraj@farm.in"


def test_bruteforce_lockout_and_success_reset(stateful_auth_client):
    client, db = stateful_auth_client
    _signup(
        client,
        json={"name": "Lock Test", "email": "locktest@farm.in", "password": "ValidCrop@2026"},
    )

    for _ in range(4):
        bad = client.post(
            "/api/v1/auth/login",
            data={"username": "locktest@farm.in", "password": "WrongPassword!9"},
        )
        assert bad.status_code == 401

    # 5th bad attempt triggers 423 Locked
    locked_res = client.post(
        "/api/v1/auth/login",
        data={"username": "locktest@farm.in", "password": "WrongPassword!9"},
    )
    assert locked_res.status_code == 423

    # Even valid password is blocked while locked
    blocked_valid = client.post(
        "/api/v1/auth/login",
        data={"username": "locktest@farm.in", "password": "ValidCrop@2026"},
    )
    assert blocked_valid.status_code == 423

    # Simulate lockout expiration -> login succeeds and failed counter resets
    db["users"].docs[0]["locked_until"] = datetime.now(timezone.utc) - timedelta(minutes=1)
    ok = client.post(
        "/api/v1/auth/login",
        data={"username": "locktest@farm.in", "password": "ValidCrop@2026"},
    )
    assert ok.status_code == 200
    assert db["users"].docs[0]["failed_login_attempts"] == 0


def test_token_version_instant_revocation_and_refresh_replay_theft(stateful_auth_client):
    client, db = stateful_auth_client
    reg = _signup(
        client,
        json={"name": "Session Owner", "email": "owner@farm.in", "password": "FirstCrop@2026"},
    )
    assert reg.status_code in (200, 201)
    old_access = reg.json()["access_token"]
    rt1 = reg.json()["refresh_token"]

    # Rotate refresh token once -> rt2 valid
    rot = client.post("/api/v1/auth/refresh", json={"refresh_token": rt1})
    assert rot.status_code == 200
    rt2 = rot.json()["refresh_token"]
    assert rt2 != rt1

    # Simulate past concurrency grace window (>30s) and clear legit cookie (attacker replays stolen rt1)
    for tok_doc in db["refresh_tokens"].docs:
        if tok_doc.get("rotated_at") is not None:
            tok_doc["rotated_at"] = datetime.now(timezone.utc) - timedelta(seconds=60)
    client.cookies.clear()

    # Replaying rt1 triggers family-wide theft revocation (401 on rt1 AND rt2 subsequently)
    replay = client.post("/api/v1/auth/refresh", json={"refresh_token": rt1})
    assert replay.status_code == 401
    after_theft = client.post("/api/v1/auth/refresh", json={"refresh_token": rt2})
    assert after_theft.status_code == 401

    replay_events = [e for e in db["security_audit_logs"].docs if e["event_type"] == "REFRESH_REPLAY_DETECTED"]
    assert len(replay_events) >= 1

    # Replay theft also bumped token_version, immediately invalidating old_access
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {old_access}"}).status_code == 401

    # Fresh login issues clean token -> change password bumps token_version again & invalidates prior token
    relogin = client.post(
        "/api/v1/auth/login",
        json={"email": "owner@farm.in", "password": "FirstCrop@2026"},
    )
    assert relogin.status_code == 200
    fresh_access = relogin.json()["access_token"]

    chg = client.put(
        "/api/v1/auth/change-password",
        headers={"Authorization": f"Bearer {fresh_access}"},
        json={"old_password": "FirstCrop@2026", "new_password": "SecondCrop@2027"},
    )
    assert chg.status_code == 200
    new_access = chg.json()["access_token"]

    old_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {fresh_access}"})
    assert old_me.status_code == 401

    new_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {new_access}"})
    assert new_me.status_code == 200


def test_remember_me_session_vs_persistent_lifetime(stateful_auth_client):
    client, db = stateful_auth_client
    reg = _signup(
        client,
        json={"name": "Brief Window", "email": "brief@farm.in", "password": "KisanCrop@2026"},
    )
    assert reg.status_code in (200, 201)

    res_short = client.post(
        "/api/v1/auth/login",
        json={"email": "brief@farm.in", "password": "KisanCrop@2026", "remember_me": False},
    )
    assert res_short.status_code == 200
    rt_payload = decode_token(res_short.json()["refresh_token"])
    ttl_hours = (rt_payload["exp"] - rt_payload["iat"]) / 3600
    assert ttl_hours <= 12.1

    set_cookie = res_short.headers.get("set-cookie", "").lower()
    # Session cookie omits Max-Age / Expires when remember_me=False
    assert "max-age=" not in set_cookie

    res_long = client.post(
        "/api/v1/auth/login",
        json={"email": "brief@farm.in", "password": "KisanCrop@2026", "remember_me": True},
    )
    assert res_long.status_code == 200
    rt_long = decode_token(res_long.json()["refresh_token"])
    assert (rt_long["exp"] - rt_long["iat"]) / 86400 >= 29.0


def test_email_otp_signin_attempt_limit_and_verification(stateful_auth_client):
    client, db = stateful_auth_client

    # Failure when configured email delivery fails must raise 503 (never fake success)
    with patch("app.api.routes.auth._email_provider_configured", return_value=True), patch(
        "app.api.routes.auth.send_auth_otp_email", new=AsyncMock(return_value={"sent": False, "channel": "in_app_only"})
    ):
        fail_req = client.post("/api/v1/auth/email-otp/request", json={"email": "mailfarmer@farm.in"})
        assert fail_req.status_code == 503

    # Delivered email must NOT expose OTP in response JSON
    sent_mock = AsyncMock(return_value={"sent": True, "channel": "email"})
    with patch("app.api.routes.auth._email_provider_configured", return_value=True), patch(
        "app.api.routes.auth.send_auth_otp_email", new=sent_mock
    ):
        req = client.post("/api/v1/auth/email-otp/request", json={"email": "mailfarmer@farm.in"})
        assert req.status_code == 200
        assert "dev_otp_preview" not in req.json()
        sent_code = sent_mock.call_args.args[1]

        # Rapid resend within 30s throttled with 429
        rapid = client.post("/api/v1/auth/email-otp/request", json={"email": "mailfarmer@farm.in"})
        assert rapid.status_code == 429

        # Wrong attempts up to cap
        for _ in range(5):
            bad = client.post(
                "/api/v1/auth/email-otp/verify",
                json={"email": "mailfarmer@farm.in", "otp": "000000"},
            )
            assert bad.status_code == 401

        capped = client.post(
            "/api/v1/auth/email-otp/verify",
            json={"email": "mailfarmer@farm.in", "otp": sent_code},
        )
        assert capped.status_code == 429

        # Request fresh code after exhaustion and verify cleanly
        sent_mock2 = AsyncMock(return_value={"sent": True, "channel": "email"})
        with patch("app.api.routes.auth.send_auth_otp_email", new=sent_mock2):
            req2 = client.post("/api/v1/auth/email-otp/request", json={"email": "mailfarmer@farm.in"})
            assert req2.status_code == 200
            code2 = sent_mock2.call_args.args[1]
            ok = client.post(
                "/api/v1/auth/email-otp/verify",
                json={"email": "mailfarmer@farm.in", "otp": code2, "remember_me": False},
            )
            assert ok.status_code == 200
            assert ok.json()["user"]["email_verified"] is True

        # Duplicate registration check rejects existing email with 409
        sent_mock3 = AsyncMock(return_value={"sent": True, "channel": "email"})
        with patch("app.api.routes.auth.send_auth_otp_email", new=sent_mock3):
            client.post("/api/v1/auth/email-otp/request", json={"email": "mailfarmer@farm.in"})
            code3 = sent_mock3.call_args.args[1]
            dup = client.post(
                "/api/v1/auth/email-otp/verify",
                json={"email": "mailfarmer@farm.in", "otp": code3, "is_registration": True, "accepted_terms": True},
            )
            assert dup.status_code == 409


def test_totp_2fa_setup_challenge_replay_backup_codes_and_email_fallback(stateful_auth_client):
    client, db = stateful_auth_client
    reg = _signup(
        client,
        json={"name": "Two Factor User", "email": "mfa@farm.in", "password": "MfaFarmer@2026"},
    )
    token = reg.json()["access_token"]

    # 1. Start 2FA setup
    setup_res = client.post("/api/v1/auth/2fa/setup", headers={"Authorization": f"Bearer {token}"})
    assert setup_res.status_code == 200
    secret = setup_res.json()["secret"]
    assert "otpauth://totp/" in setup_res.json()["otpauth_uri"]

    # 2. Enable 2FA with valid TOTP + current password
    t0 = int(time.time())
    totp_code = compute_totp_code(secret, for_time=t0)
    with patch("app.core.security.time.time", return_value=t0):
        enable_res = client.post(
            "/api/v1/auth/2fa/enable",
            headers={"Authorization": f"Bearer {token}"},
            json={"code": totp_code, "current_password": "MfaFarmer@2026"},
        )
    assert enable_res.status_code == 200
    backup_codes = enable_res.json()["backup_codes"]
    assert len(backup_codes) == 8
    active_token = enable_res.json()["access_token"]

    # Old token invalidated immediately after enabling 2FA
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401

    # 3. Password login now stops at MFA challenge without issuing session tokens
    login_step1 = client.post(
        "/api/v1/auth/login",
        json={"email": "mfa@farm.in", "password": "MfaFarmer@2026", "remember_me": True},
    )
    assert login_step1.status_code == 200
    step1_data = login_step1.json()
    assert step1_data["requires_2fa"] is True
    assert step1_data["mfa_token"]
    assert "access_token" not in step1_data

    # 4. Same TOTP step used during enable MUST be rejected (anti-replay)
    with patch("app.core.security.time.time", return_value=t0):
        replay_totp = client.post(
            "/api/v1/auth/2fa/verify-login",
            json={"mfa_token": step1_data["mfa_token"], "method": "totp", "code": totp_code},
        )
    assert replay_totp.status_code == 401

    # Next TOTP time step succeeds
    next_time = t0 + 35
    next_totp = compute_totp_code(secret, for_time=next_time)
    with patch("app.core.security.time.time", return_value=next_time):
        ok_totp = client.post(
            "/api/v1/auth/2fa/verify-login",
            json={"mfa_token": step1_data["mfa_token"], "method": "totp", "code": next_totp},
        )
        assert ok_totp.status_code == 200
        assert ok_totp.json()["access_token"]

    # 5. Single-use Backup Code login works once and cannot be reused
    login_step1_b = client.post(
        "/api/v1/auth/login",
        json={"email": "mfa@farm.in", "password": "MfaFarmer@2026"},
    ).json()
    code_one = backup_codes[0]
    ok_backup = client.post(
        "/api/v1/auth/2fa/verify-login",
        json={"mfa_token": login_step1_b["mfa_token"], "method": "backup_code", "code": code_one},
    )
    assert ok_backup.status_code == 200

    login_step1_c = client.post(
        "/api/v1/auth/login",
        json={"email": "mfa@farm.in", "password": "MfaFarmer@2026"},
    ).json()
    reuse_backup = client.post(
        "/api/v1/auth/2fa/verify-login",
        json={"mfa_token": login_step1_c["mfa_token"], "method": "backup_code", "code": code_one},
    )
    assert reuse_backup.status_code == 401

    # 6. Email 2FA fallback
    em_sent_mock = AsyncMock(return_value={"sent": True, "channel": "email"})
    with patch("app.api.routes.auth._email_provider_configured", return_value=True), patch(
        "app.api.routes.auth.send_auth_otp_email", new=em_sent_mock
    ):
        em_res = client.post(
            "/api/v1/auth/2fa/email-otp",
            json={"mfa_token": login_step1_c["mfa_token"]},
        )
        assert em_res.status_code == 200
        em_code = em_sent_mock.call_args.args[1]
        ok_em = client.post(
            "/api/v1/auth/2fa/verify-login",
            json={"mfa_token": login_step1_c["mfa_token"], "method": "email_otp", "code": em_code},
        )
        assert ok_em.status_code == 200
        active_token = ok_em.json()["access_token"]

    # 7. Security audit events timeline works & disables cleanly with backup code #1
    events_res = client.get("/api/v1/auth/security-events", headers={"Authorization": f"Bearer {active_token}"})
    assert events_res.status_code == 200
    assert any(e["event_type"] == "MFA_ENABLED" for e in events_res.json()["events"])

    disable_res = client.post(
        "/api/v1/auth/2fa/disable",
        headers={"Authorization": f"Bearer {active_token}"},
        json={"code": backup_codes[1], "current_password": "MfaFarmer@2026"},
    )
    assert disable_res.status_code == 200
    assert disable_res.json()["enabled"] is False


def test_production_guards_demo_secret_and_webauthn_origin(stateful_auth_client):
    client, _ = stateful_auth_client

    # Guest demo blocked in production unless ALLOW_DEMO_AUTH=True
    with patch.object(settings, "ENVIRONMENT", "production"), patch.object(settings, "ALLOW_DEMO_AUTH", False):
        demo_res = client.post("/api/v1/auth/guest-demo")
        assert demo_res.status_code == 403

    # Default SECRET_KEY in production aborts lifespan startup guard
    import asyncio

    with patch.object(settings, "ENVIRONMENT", "production"), patch.object(
        settings, "SECRET_KEY", "your-super-secret-key-change-in-production"
    ):
        async def _enter_lifespan():
            async with lifespan(app):
                pass

        with pytest.raises(RuntimeError):
            asyncio.run(_enter_lifespan())

    # Untrusted WebAuthn origin blocked
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc:
        _validate_webauthn_origin({"origin": "https://phishing.attacker.example"})
    assert exc.value.status_code == 400


def test_providers_endpoint_admin_mfa_and_guest_isolation(stateful_auth_client):
    client, db = stateful_auth_client

    # Providers discovery returns clean capability flags without leaking secrets
    prov = client.get("/api/v1/auth/providers")
    assert prov.status_code == 200
    pdata = prov.json()
    assert pdata["password"] is True
    assert "TWILIO" not in str(pdata)

    # Configured SMS provider failing returns honest 503 and deletes pending OTP
    with patch("app.api.routes.auth._sms_provider_configured", return_value=True), patch(
        "app.services.notification_service.NotificationService.send_sms", return_value="failed"
    ):
        sms_fail = client.post("/api/v1/auth/otp/request", json={"phone": "9876543210"})
        assert sms_fail.status_code == 503

    # Guest demo works cleanly & is blocked from real checkout/orders/settings changes
    demo_res = client.post("/api/v1/auth/guest-demo")
    assert demo_res.status_code == 200
    demo_tok = demo_res.json()["access_token"]
    assert demo_res.json()["user"]["is_guest"] is True

    order_try = client.post(
        "/api/v1/payments/create-checkout-session",
        headers={"Authorization": f"Bearer {demo_tok}"},
        json={"items": [{"id": "p1", "name": "Seeds", "quantity": 1}], "shipping_address": "12 Main Rd", "pincode": "560001"},
    )
    assert order_try.status_code == 403

    # Admin MFA requirement enforced when REQUIRE_ADMIN_2FA=True
    from fastapi import HTTPException
    import asyncio

    admin_no_mfa = UserResponse(
        id="adm-nomfa",
        name="Admin Test",
        email="adm@dragri.ai",
        role=UserRole.ADMIN,
        two_factor_enabled=False,
    )
    admin_with_mfa = UserResponse(
        id="adm-mfa",
        name="Admin MFA",
        email="adm2@dragri.ai",
        role=UserRole.ADMIN,
        two_factor_enabled=True,
    )
    with patch.object(settings, "REQUIRE_ADMIN_2FA", True):
        with pytest.raises(HTTPException) as adm_exc:
            asyncio.run(get_current_admin(admin_no_mfa))
        assert adm_exc.value.status_code == 403

        verified_admin = asyncio.run(get_current_admin(admin_with_mfa))
        assert verified_admin.id == "adm-mfa"


def test_legacy_mongo_user_null_fields_serialize_without_500(stateful_auth_client):
    client, db = stateful_auth_client
    db["users"].docs.append(
        {
            "_id": ObjectId(),
            "email": "legacy@farm.in",
            "name": "A",  # short legacy name (<2 chars)
            "password_hash": get_password_hash("LegacyCrop@2026"),
            "role": "farmer",
            "is_onboarded": None,
            "tier": None,
            "preferred_language": None,
            "appearance": None,
            "created_at": None,
        }
    )

    bad = client.post(
        "/api/v1/auth/login",
        data={"username": "legacy@farm.in", "password": "WrongPassword!9"},
    )
    assert bad.status_code == 401

    ok = client.post(
        "/api/v1/auth/login",
        data={"username": "legacy@farm.in", "password": "LegacyCrop@2026"},
    )
    assert ok.status_code == 200
    assert ok.json()["user"]["name"] == "Dr Agri User"
    assert ok.json()["user"]["role"] == "FARMER"

    # /auth/me & /auth/forgot-password & /auth/profile must also succeed when "id" is omitted and farm_details is corrupt
    tok = ok.json()["access_token"]
    db["users"].docs[-1]["farm_details"] = ["unexpected_list"]
    me_res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok}"})
    assert me_res.status_code == 200
    assert me_res.json()["farm_details"] is None

    prof_res = client.put(
        "/api/v1/auth/profile",
        headers={"Authorization": f"Bearer {tok}"},
        json={"district": "Mandya"},
    )
    assert prof_res.status_code == 200
    assert prof_res.json()["district"] == "Mandya"

    with patch("app.api.routes.auth.send_reset_password_email", return_value=False):
        fp_res = client.post("/api/v1/auth/forgot-password", json={"email": "legacy@farm.in"})
        assert fp_res.status_code == 200


def test_cross_device_sessions_db_outage_503_and_structured_request_id(stateful_auth_client):
    from pymongo.errors import ServerSelectionTimeoutError
    from app.core.security import redact_sensitive_text

    client, db = stateful_auth_client
    reg = _signup(
        client,
        json={"name": "Device Farmer", "email": "devices@farm.in", "password": "HarvestSecure#2026"},
    )
    assert reg.status_code == 201

    # 1. Sign in simultaneously from Mobile Android Chrome & iPhone Safari without overwriting sessions
    mob = client.post(
        "/api/v1/auth/login",
        headers={"User-Agent": "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile"},
        json={"email": "devices@farm.in", "password": "HarvestSecure#2026", "remember_me": True},
    )
    ios = client.post(
        "/api/v1/auth/login",
        headers={"User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1"},
        json={"email": "devices@farm.in", "password": "HarvestSecure#2026", "remember_me": False},
    )
    assert mob.status_code == 200 and ios.status_code == 200
    assert mob.headers.get("x-request-id")

    # Cookie-blocked / Incognito browser restores cleanly via X-Refresh-Token header
    ios_rt = ios.json()["refresh_token"]
    ref_res = client.post("/api/v1/auth/refresh", headers={"X-Refresh-Token": ios_rt})
    assert ref_res.status_code == 200
    assert ref_res.json()["access_token"]

    sessions_res = client.get("/api/v1/auth/sessions", headers={"Authorization": f"Bearer {mob.json()['access_token']}"})
    assert sessions_res.status_code == 200
    uas = [s["user_agent"] for s in sessions_res.json()["sessions"]]
    assert any("Android" in ua for ua in uas)
    assert any("iPhone" in ua for ua in uas)

    # 2. Non-critical security alert email exception must never block lockout response
    with patch("app.api.routes.auth.send_security_alert_email", side_effect=RuntimeError("SMTP blocked")):
        for idx in range(5):
            attempt = client.post(
                "/api/v1/auth/login",
                json={"email": "devices@farm.in", "password": "WrongPass!99"},
            )
            assert attempt.status_code in (401, 423)

    # 3. Database connection loss returns clean HTTP 503 instead of HTTP 500
    app.dependency_overrides[get_mongo_db] = lambda: None
    down_res = client.post(
        "/api/v1/auth/login",
        json={"email": "devices@farm.in", "password": "HarvestSecure#2026"},
    )
    assert down_res.status_code == 503
    assert "temporarily unavailable" in down_res.json()["detail"].lower()
    app.dependency_overrides[get_mongo_db] = lambda: db

    # 4. PyMongo transient error returns clean HTTP 503
    with patch.object(db["users"], "find_one", side_effect=ServerSelectionTimeoutError("timeout")):
        pymongo_down = client.post(
            "/api/v1/auth/login",
            json={"email": "devices@farm.in", "password": "HarvestSecure#2026"},
        )
        assert pymongo_down.status_code == 503

    # 5. Sensitive credentials redacted before error logging
    scrubbed = redact_sensitive_text(
        "Failed connecting mongodb+srv://user:pass@cluster.mongodb.net/db with Bearer eyJhbGciOiJIUzI1NiJ9.aaa.bbb password=MySecret123"
    )
    assert "MySecret123" not in scrubbed
    assert "eyJhbGci" not in scrubbed
    assert "cluster.mongodb.net" not in scrubbed
