import copy
import logging
from datetime import datetime, timezone
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import get_mongo_db
from app.core.rate_limit import limiter
from app.core.security import compute_totp_code, get_password_hash
from app.main import app


def _match(doc, flt):
    if not flt:
        return True
    for k, v in flt.items():
        if k == "$or":
            if not any(_match(doc, sub) for sub in v):
                return False
            continue
        if doc.get(k) != v:
            return False
    return True


def _apply_update(doc, upd):
    if "$set" in upd:
        for k, v in upd["$set"].items():
            doc[k] = copy.deepcopy(v)
    if "$inc" in upd:
        for k, v in upd["$inc"].items():
            doc[k] = (doc.get(k) or 0) + v


class _MemCursor:
    def __init__(self, docs):
        self._docs = [copy.deepcopy(d) for d in docs]

    def sort(self, key, direction=1):
        self._docs.sort(key=lambda d: str(d.get(key) or ""), reverse=(direction == -1))
        return self

    async def to_list(self, length=None):
        return [copy.deepcopy(d) for d in (self._docs[:length] if length else self._docs)]


class _MemCol:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    async def find_one(self, flt=None):
        for d in self.docs:
            if _match(d, flt):
                return copy.deepcopy(d)
        return None

    def find(self, flt=None):
        return _MemCursor([d for d in self.docs if _match(d, flt)])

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

    async def update_many(self, flt, upd):
        count = 0
        for d in self.docs:
            if _match(d, flt):
                _apply_update(d, upd)
                count += 1
        return MagicMock(matched_count=count, modified_count=count)


class _MemDB:
    def __init__(self, cols=None):
        self._cols = {k: _MemCol(v) for k, v in (cols or {}).items()}

    def __getitem__(self, name):
        return self._cols.setdefault(name, _MemCol())


def test_admin_2fa_enrollment_unlocks_admin_portal_and_updates_session_without_relogin(caplog):
    limiter.reset()
    admin_password = "AdminSecure#2026"
    db = _MemDB(
        {
            "users": [
                {
                    "id": "adm-2fa-test",
                    "_id": "adm-2fa-test",
                    "name": "Shreyas Admin",
                    "email": "admin2fa@dragri.in",
                    "role": "ADMIN",
                    "password_hash": get_password_hash(admin_password),
                    "is_active": True,
                    "is_onboarded": True,
                    "two_factor_enabled": False,
                    "token_version": 0,
                    "created_at": datetime.now(timezone.utc),
                },
                {
                    "id": "farmer-2fa-test",
                    "_id": "farmer-2fa-test",
                    "name": "Ramesh Farmer",
                    "email": "farmer2fa@dragri.in",
                    "role": "FARMER",
                    "password_hash": get_password_hash(admin_password),
                    "is_active": True,
                    "is_onboarded": True,
                    "two_factor_enabled": False,
                    "token_version": 0,
                    "created_at": datetime.now(timezone.utc),
                },
            ]
        }
    )

    app.dependency_overrides[get_mongo_db] = lambda: db
    orig_env = settings.ENVIRONMENT
    orig_req_2fa = settings.REQUIRE_ADMIN_2FA
    client = TestClient(app)

    try:
        settings.ENVIRONMENT = "production"
        settings.REQUIRE_ADMIN_2FA = True

        # 1. Admin logs in without 2FA -> gets mfa_enrollment_required=True
        login_res = client.post(
            "/api/v1/auth/login",
            data={"username": "admin2fa@dragri.in", "password": admin_password},
        )
        assert login_res.status_code == 200
        login_data = login_res.json()
        assert login_data["user"]["role"] == "ADMIN"
        assert login_data["user"]["two_factor_enabled"] is False
        assert login_data["user"]["mfa_enrollment_required"] is True

        pre_2fa_token = login_data["access_token"]
        pre_headers = {"Authorization": f"Bearer {pre_2fa_token}"}

        # 2. Pre-2FA admin is blocked from admin endpoints with 403 + X-MFA-Required: enroll
        blocked_admin = client.get("/api/v1/admin/email-health", headers=pre_headers)
        assert blocked_admin.status_code == 403
        assert blocked_admin.headers.get("X-MFA-Required") == "enroll"

        # 3. Farmer is always blocked from admin routes (403 without enroll hint)
        farmer_login = client.post(
            "/api/v1/auth/login",
            data={"username": "farmer2fa@dragri.in", "password": admin_password},
        ).json()
        farmer_admin_try = client.get(
            "/api/v1/admin/email-health",
            headers={"Authorization": f"Bearer {farmer_login['access_token']}"},
        )
        assert farmer_admin_try.status_code == 403
        assert farmer_admin_try.headers.get("X-MFA-Required") is None

        # 4. Admin starts 2FA setup
        with caplog.at_level(logging.INFO):
            setup_res = client.post("/api/v1/auth/2fa/setup", headers=pre_headers)
            assert setup_res.status_code == 200
            setup_data = setup_res.json()
            secret = setup_data["secret"]
            assert setup_data["requires_current_password"] is True
            assert "otpauth://totp/" in setup_data["otpauth_uri"]

            # Wrong TOTP code rejected cleanly
            bad_enable = client.post(
                "/api/v1/auth/2fa/enable",
                headers=pre_headers,
                json={"code": "000000", "current_password": admin_password},
            )
            assert bad_enable.status_code == 401

            # Missing current password rejected with specific message
            no_pw = client.post(
                "/api/v1/auth/2fa/enable",
                headers=pre_headers,
                json={"code": compute_totp_code(secret)},
            )
            assert no_pw.status_code == 401
            assert "Current password" in no_pw.json()["detail"]

            # Valid TOTP + current password enables 2FA cleanly
            ok_enable = client.post(
                "/api/v1/auth/2fa/enable",
                headers=pre_headers,
                json={"code": compute_totp_code(secret), "current_password": admin_password},
            )
            assert ok_enable.status_code == 200
            enable_data = ok_enable.json()
            assert enable_data["enabled"] is True
            assert len(enable_data["backup_codes"]) == 8
            assert enable_data["user"]["two_factor_enabled"] is True
            assert enable_data["user"]["mfa_enrollment_required"] is False

            # Ensure 2FA secret and backup codes were never logged
            assert secret not in caplog.text
            for bc in enable_data["backup_codes"]:
                assert bc not in caplog.text

        # 5. Rotated session works immediately without manual logout, while stale pre-2FA access token is revoked
        post_headers = {"Authorization": f"Bearer {enable_data['access_token']}"}
        me_res = client.get("/api/v1/auth/me", headers=post_headers)
        assert me_res.status_code == 200
        assert me_res.json()["two_factor_enabled"] is True
        assert me_res.json()["mfa_enrollment_required"] is False

        allowed_admin = client.get("/api/v1/admin/email-health", headers=post_headers)
        assert allowed_admin.status_code == 200

        stale_me = client.get("/api/v1/auth/me", headers=pre_headers)
        assert stale_me.status_code == 401

        # Refresh token from second browser tab returns updated user with mfa_enrollment_required=False
        refreshed = client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": login_data["refresh_token"]},
        )
        assert refreshed.status_code == 200
        assert refreshed.json()["user"]["two_factor_enabled"] is True
        assert refreshed.json()["user"]["mfa_enrollment_required"] is False
    finally:
        settings.ENVIRONMENT = orig_env
        settings.REQUIRE_ADMIN_2FA = orig_req_2fa
        app.dependency_overrides.clear()
