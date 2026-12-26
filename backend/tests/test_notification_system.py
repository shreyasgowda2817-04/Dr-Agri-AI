"""Comprehensive unit & integration tests for Dr Agri AI Real-Time Notification System."""
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.core.security import create_access_token
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse
from app.services.notification_service import (
    is_in_quiet_hours,
    run_scheduled_notifications,
    send_notification,
)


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
                if "$ne" in v and doc.get(k) == v["$ne"]:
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
        if upsert:
            # MongoDB seeds an upsert document with equality filters and applies $setOnInsert.
            doc = {k: v for k, v in (flt or {}).items() if not k.startswith("$") and not isinstance(v, dict)}
            doc.update(upd.get("$setOnInsert", {}))
            doc.update(upd.get("$set", {}))
            self.docs.append(doc)
            return type("R", (), {"matched_count": 0, "modified_count": 1})()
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

    async def delete_one(self, flt):
        for i, d in enumerate(self.docs):
            if self._matches(d, flt):
                del self.docs[i]
                return type("R", (), {"deleted_count": 1})()
        return type("R", (), {"deleted_count": 0})()

    async def delete_many(self, flt):
        before = len(self.docs)
        self.docs = [d for d in self.docs if not self._matches(d, flt)]
        return type("R", (), {"deleted_count": before - len(self.docs)})()


class _FakeDB:
    def __init__(self, initial=None):
        self.cols = {k: _FakeCol(v) for k, v in (initial or {}).items()}

    def __getitem__(self, name):
        return self.cols.setdefault(name, _FakeCol())


def _mk_user(uid, role=UserRole.FARMER, lang="en-IN"):
    return UserResponse(
        id=uid,
        name=f"User {uid}",
        email=f"{uid}@dragri.in",
        role=role,
        preferred_language=lang,
        is_active=True,
    )


@pytest.mark.asyncio
async def test_notification_multilingual_dedup_otp_redaction_and_preferences():
    db = _FakeDB({
        "users": [
            {"id": "f-kn", "name": "Ravi", "email": "ravi@dragri.in", "role": "FARMER", "preferred_language": "kn-IN"},
            {"id": "f-hi", "name": "Amit", "email": "amit@dragri.in", "role": "FARMER", "preferred_language": "hi-IN"},
        ],
        "notification_preferences": [
            {"user_id": "f-kn", "push": True, "language": "kn"},
            {"user_id": "f-hi", "weather_alerts": False, "email": True, "sms": False, "timezone": "Asia/Kolkata", "language": "hi"},
        ],
    })

    # Kannada rendering + dedup check
    n1 = await send_notification(
        db, "f-kn", category="crop", title_key="crop.registered.title", body_key="crop.registered.body",
        params={"crop_name": "Ragi"}, dedup_key="crop_reg:1", channels=["in_app", "push"],
    )
    n1_dup = await send_notification(
        db, "f-kn", category="crop", title_key="crop.registered.title", body_key="crop.registered.body",
        params={"crop_name": "Ragi"}, dedup_key="crop_reg:1", channels=["in_app"],
    )
    assert n1["id"] == n1_dup["id"]
    assert "ಬೆಳೆ ನೋಂದಣಿಯಾಗಿದೆ" in n1["title"]
    assert n1["delivery_status"]["push"] in ("unconfigured", "library_missing", "no_devices")

    # OTP defense-in-depth redaction
    n_otp = await send_notification(
        db, "f-kn", category="delivery", title="Delivery OTP",
        message="Your OTP is 482913 please check app", channels=["in_app"],
    )
    assert "482913" not in n_otp["message"]
    assert "[in My Orders]" in n_otp["message"]

    # Preference respected: weather opted out for f-hi
    skipped = await send_notification(
        db, "f-hi", category="weather", title_key="weather.rain.title", body_key="weather.rain.body",
        params={"prob": 80},
    )
    assert skipped is None

    # Security notification bypasses preferences & quiet hours
    sec = await send_notification(
        db, "f-hi", category="security", title_key="welcome.title", body_key="welcome.body",
        params={"name": "Amit"}, bypass_prefs=True,
    )
    assert sec is not None
    assert "स्वागत" in sec["title"]


def test_quiet_hours_overnight_window_asia_kolkata():
    prefs = {"quiet_hours_enabled": True, "quiet_hours_start": "22:00", "quiet_hours_end": "07:00", "timezone": "Asia/Kolkata"}
    # 18:00 UTC = 23:30 IST (inside quiet hours)
    assert is_in_quiet_hours(prefs, datetime(2026, 12, 19, 18, 0, tzinfo=timezone.utc)) is True
    # 04:00 UTC = 09:30 IST (outside quiet hours)
    assert is_in_quiet_hours(prefs, datetime(2026, 12, 19, 4, 0, tzinfo=timezone.utc)) is False


def test_notifications_rest_ownership_crud_prefs_push_and_reconnect_missed():
    db = _FakeDB({
        "users": [
            {"id": "u1", "name": "Farmer One", "email": "u1@dragri.in", "role": "FARMER", "is_active": True},
            {"id": "u2", "name": "Farmer Two", "email": "u2@dragri.in", "role": "FARMER", "is_active": True},
        ],
        "notifications": [
            {"id": "n-u1-1", "user_id": "u1", "category": "order", "title": "Order 1", "message": "Placed", "priority": "high", "is_read": False, "created_at": datetime.now(timezone.utc)},
            {"id": "n-u1-2", "user_id": "u1", "category": "crop", "title": "Crop 1", "message": "Added", "priority": "normal", "is_read": False, "created_at": datetime.now(timezone.utc) - timedelta(hours=2)},
            {"id": "n-u2-1", "user_id": "u2", "category": "order", "title": "Secret", "message": "Private", "priority": "normal", "is_read": False, "created_at": datetime.now(timezone.utc)},
        ],
    })
    active = {"u": _mk_user("u1")}
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: active["u"]
    try:
        client = TestClient(app)
        # List scoped strictly to u1
        res = client.get("/api/v1/notifications?tab=all&page=1&limit=10")
        assert res.status_code == 200
        body = res.json()
        assert body["total"] == 2
        assert body["unread_count"] == 2
        assert body["important_count"] == 1

        # Important tab
        assert client.get("/api/v1/notifications?tab=important").json()["total"] == 1

        # Cross-user ownership enforcement: u2 cannot read/delete u1's notification
        active["u"] = _mk_user("u2")
        assert client.patch("/api/v1/notifications/n-u1-1/read").status_code == 404
        assert client.delete("/api/v1/notifications/n-u1-1").status_code == 404

        # u1 marks single read, clears read, marks all read
        active["u"] = _mk_user("u1")
        r_read = client.patch("/api/v1/notifications/n-u1-1/read")
        assert r_read.status_code == 200 and r_read.json()["unread_count"] == 1
        assert client.delete("/api/v1/notifications/clear-read").json()["deleted"] == 1
        assert client.patch("/api/v1/notifications/read-all").json()["unread_count"] == 0

        # Reconnect catch-up /missed
        since = (datetime.now(timezone.utc) - timedelta(minutes=30)).isoformat()
        assert client.get(f"/api/v1/notifications/missed?since={since}").status_code == 200

        # Preferences persistence
        put_p = client.put(
            "/api/v1/notifications/preferences",
            json={"quiet_hours_enabled": True, "quiet_hours_start": "21:30", "quiet_hours_end": "06:30", "reminder_frequency": "daily", "timezone": "Asia/Kolkata", "language": "kn"},
        )
        assert put_p.status_code == 200
        got_p = client.get("/api/v1/notifications/preferences").json()["preferences"]
        assert got_p["quiet_hours_enabled"] is True and got_p["language"] == "kn"
        assert got_p["mitra_proactive"] is False
        # A farmer opt-in persists independently without resetting existing preferences.
        assert client.put("/api/v1/notifications/preferences", json={"mitra_proactive": True}).status_code == 200
        saved = client.get("/api/v1/notifications/preferences").json()["preferences"]
        assert saved["mitra_proactive"] is True
        assert saved["quiet_hours_enabled"] is True and saved["language"] == "kn"
        active["u"] = _mk_user("u2")
        assert client.get("/api/v1/notifications/preferences").json()["preferences"]["mitra_proactive"] is False
        active["u"] = _mk_user("adm", role=UserRole.SUPER_ADMIN)
        assert client.put("/api/v1/notifications/preferences", json={"mitra_proactive": True}).status_code == 403
        active["u"] = _mk_user("u1")

        # Honest push config + subscribe + unsubscribe
        assert client.get("/api/v1/notifications/push/config").status_code == 200
        sub = client.post("/api/v1/notifications/push/subscribe", json={"endpoint": "https://push.example.com/abc", "keys": {"p256dh": "k", "auth": "a"}})
        assert sub.status_code == 201 and sub.json()["subscribed"] is True
        assert client.request("DELETE", "/api/v1/notifications/push/unsubscribe", json={"endpoint": "https://push.example.com/abc"}).status_code == 200
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_scheduler_deduplication_and_real_ws_push():
    now_dt = datetime.now(timezone.utc)
    db = _FakeDB({
        "users": [
            {"id": "adm-1", "name": "Admin", "role": "SUPER_ADMIN", "is_active": True},
            {"id": "f-1", "name": "Farmer", "role": "FARMER", "is_active": True, "subscription": {"status": "active", "plan_name": "Pro", "end_date": now_dt + timedelta(days=3)}},
        ],
        "crop_tasks": [
            {"id": "t-1", "user_id": "f-1", "task_type": "Irrigation", "title": "Irrigate Plot A", "scheduled_date": now_dt - timedelta(minutes=10), "is_completed": False},
        ],
        "warehouse_items": [
            {"id": "inv-1", "product_name": "Urea 50kg", "current_stock": 0, "reorder_threshold": 10},
        ],
        "shipments": [
            {"order_id": "ord-old", "order_ref": "ORD-OLD", "driver_id": None, "delivery_status": "Ready for Pickup", "updated_at": now_dt - timedelta(hours=2)},
        ],
    })
    first = await run_scheduled_notifications(db, now_utc=now_dt)
    assert first["tasks"] == 1
    assert first["inventory"] == 1
    assert first["unassigned_orders"] == 1
    assert first["subscriptions"] == 1

    # Re-running scheduler creates ZERO duplicates!
    second = await run_scheduled_notifications(db, now_utc=now_dt)
    assert second["tasks"] == 0
    assert second["inventory"] == 0
    assert second["unassigned_orders"] == 0
    assert second["subscriptions"] == 0

    # Real authenticated WebSocket receives live event
    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        client = TestClient(app)
        tok = create_access_token("f-1")
        with client.websocket_connect(f"/ws/notifications/f-1?token={tok}") as ws:
            welcome = ws.receive_json()
            assert welcome["type"] == "INFO"
            with patch("app.services.notification_service._send_notification_email_sync", return_value="unconfigured"):
                ws_notif = await send_notification(db, "f-1", category="system", title="Live Test", message="Hello WS", channels=["in_app", "email"])
            assert ws_notif["delivery_status"]["email"] == "unconfigured"
            pushed = ws.receive_json()
            assert pushed["type"] == "NOTIFICATION"
            assert pushed["notification"]["title"] == "Live Test"
    finally:
        app.dependency_overrides.clear()
