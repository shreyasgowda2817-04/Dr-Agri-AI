"""Tests for saved customer address book, Twilio SMS OTP fallback, and auto-expire worker."""
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse
from app.services.delivery_engine import dispatch_delivery_otp_sms, expire_stale_delivery_offers


class _FakeCursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, *a, **kw):
        return self

    def limit(self, n):
        self._docs = self._docs[:n]
        return self

    async def to_list(self, length=None):
        return list(self._docs[:length]) if length else list(self._docs)


class _FakeCol:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def _matches(self, doc, flt):
        if not flt:
            return True
        for k, v in flt.items():
            if isinstance(v, dict):
                if "$in" in v and doc.get(k) not in v["$in"]:
                    return False
                if "$nin" in v and doc.get(k) in v["$nin"]:
                    return False
            elif doc.get(k) != v:
                return False
        return True

    def find(self, flt=None):
        return _FakeCursor([d for d in self.docs if self._matches(d, flt)])

    async def find_one(self, flt=None):
        for d in self.docs:
            if self._matches(d, flt):
                return dict(d)
        return None

    async def count_documents(self, flt=None):
        return sum(1 for d in self.docs if self._matches(d, flt))

    async def insert_one(self, doc):
        d = dict(doc)
        d.setdefault("_id", d.get("id", f"id-{len(self.docs)+1}"))
        self.docs.append(d)
        return type("R", (), {"inserted_id": d["_id"]})()

    async def update_one(self, flt, upd, upsert=False):
        for i, d in enumerate(self.docs):
            if self._matches(d, flt):
                if "$set" in upd:
                    d.update(upd["$set"])
                self.docs[i] = d
                return type("R", (), {"matched_count": 1, "modified_count": 1})()
        return type("R", (), {"matched_count": 0, "modified_count": 0})()

    async def update_many(self, flt, upd):
        cnt = 0
        for i, d in enumerate(self.docs):
            if self._matches(d, flt):
                if "$set" in upd:
                    d.update(upd["$set"])
                self.docs[i] = d
                cnt += 1
        return type("R", (), {"modified_count": cnt})()

    async def find_one_and_update(self, flt, upd, return_document=False):
        for i, d in enumerate(self.docs):
            if self._matches(d, flt):
                if "$set" in upd:
                    d.update(upd["$set"])
                self.docs[i] = d
                return dict(d)
        return None

    async def delete_one(self, flt):
        for i, d in enumerate(self.docs):
            if self._matches(d, flt):
                del self.docs[i]
                return type("R", (), {"deleted_count": 1})()
        return type("R", (), {"deleted_count": 0})()


class _FakeDB:
    def __init__(self, initial=None):
        self.cols = {k: _FakeCol(v) for k, v in (initial or {}).items()}

    def __getitem__(self, name):
        return self.cols.setdefault(name, _FakeCol())


def _user(uid="farmer-1"):
    return UserResponse(
        id=uid,
        name="Basavaraj",
        email=f"{uid}@example.com",
        role=UserRole.FARMER,
        is_active=True,
    )


def test_saved_addresses_crud_isolation_and_coord_validation():
    db = _FakeDB()
    active_user = {"u": _user("farmer-1")}
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: active_user["u"]
    try:
        client = TestClient(app)

        # Reject invalid (0,0) coordinates
        bad = client.post(
            "/api/v1/addresses",
            json={"label": "Bad", "street_address": "Plot 1", "lat": 0.0, "lng": 0.0},
        )
        assert bad.status_code == 400

        # First valid address becomes default automatically
        r1 = client.post(
            "/api/v1/addresses",
            json={
                "label": "Home",
                "street_address": "Plot 14, Mandya Main Road",
                "village": "Mandya",
                "district": "Mandya",
                "pincode": "571401",
                "lat": 12.5218,
                "lng": 76.8951,
            },
        )
        assert r1.status_code == 201
        a1 = r1.json()
        assert a1["is_default"] is True
        assert a1["has_coordinates"] is True

        # Second address with is_default=True switches default cleanly
        r2 = client.post(
            "/api/v1/addresses",
            json={"label": "North Farm", "street_address": "Survey 42, Maddur", "is_default": True},
        )
        assert r2.status_code == 201
        a2 = r2.json()
        assert a2["is_default"] is True

        # Update address
        upd = client.put(
            f"/api/v1/addresses/{a1['id']}",
            json={"label": "Home Updated", "street_address": "Plot 15, Mandya", "lat": 12.522, "lng": 76.896},
        )
        assert upd.status_code == 200
        assert upd.json()["label"] == "Home Updated"

        # Another user cannot see, update, or delete farmer-1's addresses
        active_user["u"] = _user("farmer-2")
        assert client.get("/api/v1/addresses").json()["addresses"] == []
        assert client.delete(f"/api/v1/addresses/{a1['id']}").status_code == 404

        # Delete default address -> remaining address promoted to default
        active_user["u"] = _user("farmer-1")
        assert client.delete(f"/api/v1/addresses/{a2['id']}").status_code == 200
        remaining = client.get("/api/v1/addresses").json()["addresses"]
        assert len(remaining) == 1
        assert remaining[0]["id"] == a1["id"]
        assert remaining[0]["is_default"] is True
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_dispatch_delivery_otp_sms_honest_fallback_and_success(monkeypatch):
    # Unconfigured Twilio -> honest in_app_only fallback
    monkeypatch.delenv("TWILIO_ACCOUNT_SID", raising=False)
    monkeypatch.delenv("TWILIO_AUTH_TOKEN", raising=False)
    monkeypatch.delenv("TWILIO_FROM_NUMBER", raising=False)
    res_unconf = await dispatch_delivery_otp_sms("+919876543210", "ORD-1", "123456", "12:00")
    assert res_unconf["sent"] is False
    assert res_unconf["channel"] == "in_app_only"

    # Configured Twilio -> posts to REST endpoint and returns channel='sms'
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", "AC_test")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "tok_test")
    monkeypatch.setenv("TWILIO_FROM_NUMBER", "+15005550006")
    fake_resp = type("Resp", (), {"status_code": 201, "content": b'{"sid":"SM123"}', "json": lambda self: {"sid": "SM123"}})()
    mock_post = AsyncMock(return_value=fake_resp)
    with patch("app.services.delivery_engine.httpx.AsyncClient.post", mock_post):
        res_sent = await dispatch_delivery_otp_sms("+919876543210", "ORD-1", "123456", "12:00")
    assert res_sent == {"sent": True, "channel": "sms", "sid": "SM123"}
    assert mock_post.called


@pytest.mark.asyncio
async def test_send_delivery_otp_email_sendgrid_smtp_and_priority(monkeypatch):
    from app.services.delivery_engine import dispatch_delivery_otp
    from app.services.email import send_delivery_otp_email

    # 1. SendGrid REST API path
    monkeypatch.setenv("SENDGRID_API_KEY", "SG.test_key")
    monkeypatch.setenv("SENDGRID_FROM_EMAIL", "noreply@dragri.in")
    fake_sg = type("Resp", (), {"status_code": 202})()
    mock_sg_post = AsyncMock(return_value=fake_sg)
    with patch("app.services.email.httpx.AsyncClient.post", mock_sg_post):
        sg_res = await send_delivery_otp_email("farmer@example.com", "ORD-SG", "482913", "12:30")
    assert sg_res == {"sent": True, "channel": "email", "provider": "sendgrid"}
    assert mock_sg_post.called

    # 2. SMTP path (when SendGrid REST key is unset)
    monkeypatch.delenv("SENDGRID_API_KEY", raising=False)
    monkeypatch.delenv("SENDGRID_FROM_EMAIL", raising=False)
    from app.core.config import settings as app_settings
    monkeypatch.setattr(app_settings, "EMAIL_USER", "sender@example.com")
    monkeypatch.setattr(app_settings, "EMAIL_PASS", "app_pass")
    monkeypatch.setattr(app_settings, "SMTP_SERVER", "smtp.sendgrid.net")
    monkeypatch.setattr(app_settings, "SMTP_PORT", 587)
    with patch("app.services.email.smtplib.SMTP") as mock_smtp:
        smtp_res = await send_delivery_otp_email("farmer@example.com", "ORD-SMTP", "654321", "12:45")
    assert smtp_res == {"sent": True, "channel": "email", "provider": "smtp"}
    assert mock_smtp.called

    # 3. Email takes priority over SMS in dispatch_delivery_otp
    with patch("app.services.email.send_delivery_otp_email", AsyncMock(return_value={"sent": True, "channel": "email", "provider": "smtp"})) as mock_email, \
         patch("app.services.delivery_engine.dispatch_delivery_otp_sms", AsyncMock()) as mock_sms:
        res = await dispatch_delivery_otp("farmer@example.com", "+919876543210", "ORD-1", "111222", "13:00")
    assert res["channel"] == "email"
    assert res["email_sent"] is True
    assert res["sms_sent"] is False
    assert mock_email.called
    assert not mock_sms.called


@pytest.mark.asyncio
async def test_expire_stale_delivery_offers_cascades_and_clears_assignment():
    past = datetime.now(timezone.utc) - timedelta(minutes=5)
    db = _FakeDB(
        {
            "orders": [{"id": "ord-x", "order_ref": "ORD-X", "user_id": "f1", "delivery_status": "Assigned", "assigned_driver_id": "d1"}],
            "shipments": [{"id": "sh-x", "order_id": "ord-x", "order_ref": "ORD-X", "driver_id": "d1", "assignment_status": "offered", "delivery_status": "Assigned"}],
            "delivery_assignments": [{"id": "asgn-x", "order_id": "ord-x", "driver_id": "d1", "status": "offered", "expires_at": past}],
            "delivery_partners": [],
            "users": [],
            "delivery_settings": [{"key": "default", "auto_assign_enabled": True, "offer_timeout_seconds": 60}],
        }
    )
    res = await expire_stale_delivery_offers(db, actor_id="system", actor_role="SYSTEM")
    assert res["expired"] == 1
    assert db["delivery_assignments"].docs[0]["status"] == "expired"
    assert db["shipments"].docs[0]["driver_id"] is None
    assert db["shipments"].docs[0]["delivery_status"] == "Ready for Pickup"
    assert db["orders"].docs[0]["assigned_driver_id"] is None
