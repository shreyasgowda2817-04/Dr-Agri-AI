"""
Comprehensive end-to-end backend tests for Dr Agri AI Delivery Management System.

Covers all mandatory lifecycle, RBAC, atomic assignment, auto-assignment,
GPS validation, Delivery OTP security, COD reconciliation, failures, rescheduling,
returns, rating, and duplicate prevention scenarios against an isolated stateful mock DB.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse
from app.services.delivery_engine import (
    get_customer_active_otp,
    haversine_km,
    validate_coords,
)


def _match_filter(doc: dict, flt: dict) -> bool:
    for k, v in (flt or {}).items():
        if k == "$or":
            if not any(_match_filter(doc, sub) for sub in v):
                return False
            continue
        doc_val = doc.get(k)
        if isinstance(v, dict):
            if "$ne" in v and doc_val == v["$ne"]:
                return False
            if "$in" in v and doc_val not in v["$in"]:
                return False
            if "$nin" in v and doc_val in v["$nin"]:
                return False
            if "$gte" in v and (doc_val is None or doc_val < v["$gte"]):
                return False
        else:
            if doc_val != v:
                return False
    return True


class _Cursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, field, direction=-1):
        self._docs.sort(key=lambda d: str(d.get(field) or ""), reverse=(direction == -1))
        return self

    def limit(self, n):
        self._docs = self._docs[:n]
        return self

    async def to_list(self, length=None):
        return list(self._docs[:length]) if length else list(self._docs)


class _Col:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def find(self, flt=None, *a, **kw):
        return _Cursor([dict(d) for d in self.docs if _match_filter(d, flt or {})])

    async def find_one(self, flt=None, *a, **kw):
        for d in self.docs:
            if _match_filter(d, flt or {}):
                return dict(d)
        return None

    async def count_documents(self, flt=None):
        return sum(1 for d in self.docs if _match_filter(d, flt or {}))

    async def insert_one(self, doc):
        c = dict(doc)
        c.setdefault("_id", c.get("id") or f"oid-{len(self.docs) + 1}")
        self.docs.append(c)
        return MagicMock(inserted_id=c["_id"])

    async def insert_many(self, docs):
        for d in docs:
            await self.insert_one(d)
        return MagicMock()

    async def update_one(self, flt, update, upsert=False):
        for d in self.docs:
            if _match_filter(d, flt):
                if "$set" in update:
                    d.update(update["$set"])
                if "$inc" in update:
                    for k, delta in update["$inc"].items():
                        d[k] = (d.get(k) or 0) + delta
                return MagicMock(matched_count=1, modified_count=1)
        if upsert:
            new_doc = {}
            for k, v in flt.items():
                if not isinstance(v, dict):
                    new_doc[k] = v
            if "$setOnInsert" in update:
                new_doc.update(update["$setOnInsert"])
            if "$set" in update:
                new_doc.update(update["$set"])
            new_doc.setdefault("_id", new_doc.get("id") or f"oid-{len(self.docs) + 1}")
            self.docs.append(new_doc)
            return MagicMock(matched_count=0, modified_count=1)
        return MagicMock(matched_count=0, modified_count=0)

    async def update_many(self, flt, update):
        n = 0
        for d in self.docs:
            if _match_filter(d, flt):
                if "$set" in update:
                    d.update(update["$set"])
                n += 1
        return MagicMock(matched_count=n, modified_count=n)

    async def find_one_and_update(self, flt, update, return_document=False):
        for d in self.docs:
            if _match_filter(d, flt):
                before = dict(d)
                if "$set" in update:
                    d.update(update["$set"])
                if "$inc" in update:
                    for k, delta in update["$inc"].items():
                        d[k] = (d.get(k) or 0) + delta
                return dict(d) if return_document else before
        return None


class _DB:
    def __init__(self, seed=None):
        self.cols = {k: _Col(v) for k, v in (seed or {}).items()}

    def __getitem__(self, name):
        if name not in self.cols:
            self.cols[name] = _Col()
        return self.cols[name]


def _user(uid: str, role: UserRole, name: str, email: str = None) -> UserResponse:
    return UserResponse(
        id=uid,
        name=name,
        email=email or f"{uid}@dragri.test",
        role=role,
        is_onboarded=True,
        created_at=datetime.now(timezone.utc),
    )


def _seed_env():
    now = datetime.now(timezone.utc)
    return _DB({
        "users": [
            {"_id": "a1", "id": "admin-1", "name": "Shreyas Admin", "email": "admin@dragri.test", "role": "SUPER_ADMIN", "is_active": True},
            {"_id": "w1", "id": "wh-1", "name": "Warehouse Mgr", "email": "wh@dragri.test", "role": "WAREHOUSE_MANAGER", "is_active": True},
            {"_id": "c1", "id": "cust-1", "name": "Kiran Farmer", "email": "kiran@farm.in", "phone": "9876500001", "role": "FARMER", "is_active": True},
            {"_id": "c2", "id": "cust-2", "name": "Other Buyer", "email": "other@farm.in", "phone": "9876500002", "role": "FARMER", "is_active": True},
            {"_id": "d1", "id": "drv-1", "name": "Ravi Driver", "email": "ravi@del.in", "phone": "9000000001", "role": "DELIVERY_PARTNER", "is_active": True},
            {"_id": "d2", "id": "drv-2", "name": "Sita Driver", "email": "sita@del.in", "phone": "9000000002", "role": "DELIVERY_PARTNER", "is_active": True},
        ],
        "delivery_partners": [
            {"_id": "dp1", "user_id": "drv-1", "is_verified": True, "is_online": True, "is_suspended": False, "service_areas": ["Mandya"], "vehicle_type": "Mini Truck", "max_capacity": 5, "rating": 4.8, "rating_count": 5, "last_lat": 12.5220, "last_lng": 76.8950, "last_location_at": now},
            {"_id": "dp2", "user_id": "drv-2", "is_verified": True, "is_online": True, "is_suspended": False, "service_areas": ["Mysuru"], "vehicle_type": "Bike", "max_capacity": 5, "rating": 4.5, "rating_count": 2, "last_lat": 12.2958, "last_lng": 76.6394, "last_location_at": now},
        ],
        "delivery_settings": [
            {
                "_id": "default", "id": "default",
                "pickup_name": "Mandya Hub",
                "pickup_address": "Mandya Market Yard",
                "pickup_lat": 12.5218, "pickup_lng": 76.8951,
                "auto_assign_enabled": True,
                "offer_timeout_seconds": 120,
                "otp_ttl_minutes": 30,
                "otp_max_attempts": 3,
                "base_delivery_fee": 40.0, "per_km_fee": 5.0, "free_delivery_threshold": 999.0,
                "partner_commission_base": 35.0, "partner_per_km_bonus": 4.0,
                "default_partner_capacity": 8, "return_window_days": 7, "stale_location_seconds": 120,
            }
        ],
        "products": [
            {"_id": "p1", "id": "prod-1", "name": "Hybrid Paddy Seed", "price": 500.0, "stock_quantity": 20, "discount_percentage": 0}
        ],
    })


def test_coordinate_validation_rejects_null_island_and_bad_values():
    assert validate_coords(0, 0) == (None, None, False)
    assert validate_coords(0.0, 0.0) == (None, None, False)
    assert validate_coords(95.0, 76.8) == (None, None, False)
    assert validate_coords(12.5, 200.0) == (None, None, False)
    assert validate_coords(None, 76.8) == (None, None, False)
    assert validate_coords(True, False) == (None, None, False)
    assert validate_coords("bad", 76.8) == (None, None, False)
    assert validate_coords(12.5218, 76.8951) == (12.5218, 76.8951, True)
    assert haversine_km(0, 0, 12.5, 76.8) is None
    assert haversine_km(12.5218, 76.8951, 12.2958, 76.6394) > 30


def test_full_end_to_end_delivery_lifecycle_cod_otp_returns_and_rbac():
    db = _seed_env()
    client = TestClient(app)
    app.dependency_overrides[get_mongo_db] = lambda: db

    admin = _user("admin-1", UserRole.SUPER_ADMIN, "Shreyas Admin")
    wh = _user("wh-1", UserRole.WAREHOUSE_MANAGER, "Warehouse Mgr")
    cust1 = _user("cust-1", UserRole.FARMER, "Kiran Farmer")
    cust2 = _user("cust-2", UserRole.FARMER, "Other Buyer")
    drv1 = _user("drv-1", UserRole.DELIVERY_PARTNER, "Ravi Driver")
    drv2 = _user("drv-2", UserRole.DELIVERY_PARTNER, "Sita Driver")

    try:
        # 1. Customer places COD order (reject invalid GPS (0,0) first!)
        app.dependency_overrides[get_current_user] = lambda: cust1
        bad_gps = client.post("/api/v1/payments/create-checkout-session", json={
            "items": [{"id": "prod-1", "name": "Hybrid Paddy Seed", "price": 500, "quantity": 1}],
            "payment_method": "cod", "shipping_address": "Mandya Farm Plot 9",
            "delivery_lat": 0, "delivery_lng": 0,
        })
        assert bad_gps.status_code == 400

        with patch("app.api.routes.payments.send_purchase_receipt", AsyncMock()):
            order_res = client.post("/api/v1/payments/create-checkout-session", json={
                "items": [{"id": "prod-1", "name": "Hybrid Paddy Seed", "price": 500, "quantity": 1}],
                "payment_method": "cod",
                "shipping_address": "Mandya Farm Plot 9",
                "village": "Mandya", "district": "Mandya", "pincode": "571401",
                "delivery_lat": 12.5300, "delivery_lng": 76.9000,
            })
        assert order_res.status_code == 200
        order_id = order_res.json()["order_id"]
        order_ref = order_res.json()["order_ref"]
        assert order_res.json()["delivery_fee"] > 0

        # Illegal direct jump: Order Placed -> Delivered blocked!
        app.dependency_overrides[get_current_user] = lambda: admin
        assert client.patch(f"/api/v1/admin/delivery/orders/{order_id}/transition", json={"status": "Delivered"}).status_code == 400

        # 2. Admin confirms order -> 3. Warehouse packs & marks Ready for Pickup (auto-assigns closest Mandya online partner drv-1!)
        assert client.patch(f"/api/v1/admin/delivery/orders/{order_id}/transition", json={"status": "Confirmed"}).status_code == 200
        app.dependency_overrides[get_current_user] = lambda: wh
        assert client.patch(f"/api/v1/admin/delivery/orders/{order_id}/transition", json={"status": "Processing"}).status_code == 200
        assert client.patch(f"/api/v1/admin/delivery/orders/{order_id}/transition", json={"status": "Packed"}).status_code == 200
        ready_res = client.patch(f"/api/v1/admin/delivery/orders/{order_id}/transition", json={"status": "Ready for Pickup"})
        assert ready_res.status_code == 200
        assert ready_res.json()["auto_assignment"]["assigned"] is True
        assert ready_res.json()["auto_assignment"]["partner"]["user_id"] == "drv-1"

        # 4. Two partners race to accept: drv-2 gets 403; drv-1 rejects -> returns to dispatch
        app.dependency_overrides[get_current_user] = lambda: drv2
        assert client.post(f"/api/v1/delivery/orders/{order_id}/accept").status_code == 403

        app.dependency_overrides[get_current_user] = lambda: drv1
        rej = client.post(f"/api/v1/delivery/orders/{order_id}/reject", json={"reason": "Vehicle breakdown"})
        assert rej.status_code == 200

        # 5. Admin manually assigns drv-2, then reassigns back to drv-1 -> drv-2 loses access immediately!
        app.dependency_overrides[get_current_user] = lambda: admin
        elig = client.get(f"/api/v1/admin/delivery/eligible-partners/{order_id}")
        assert elig.status_code == 200 and len(elig.json()["partners"]) == 2
        assert client.post(f"/api/v1/admin/delivery/orders/{order_id}/assign", json={"driver_id": "drv-2"}).status_code == 200
        assert client.post(f"/api/v1/admin/delivery/orders/{order_id}/assign", json={"driver_id": "drv-1"}).status_code == 200

        app.dependency_overrides[get_current_user] = lambda: drv2
        assert client.get(f"/api/v1/delivery/orders/{order_id}").status_code == 403

        # 6. drv-1 accepts -> double-accept returns 400/409 -> picks up -> starts delivery (issues OTP!)
        app.dependency_overrides[get_current_user] = lambda: drv1
        assert client.post(f"/api/v1/delivery/orders/{order_id}/accept").status_code == 200
        assert client.post(f"/api/v1/delivery/orders/{order_id}/accept").status_code in (400, 409)
        assert client.post(f"/api/v1/delivery/orders/{order_id}/pickup").status_code == 200
        with patch("app.api.routes.delivery.dispatch_delivery_otp", AsyncMock(return_value={"sent": False, "channel": "in_app_only", "email_sent": False, "sms_sent": False})):
            start_res = client.patch(f"/api/v1/delivery/orders/{order_id}/start")
        assert start_res.status_code == 200
        start_json = start_res.json()
        for forbidden_key in ("otp_code", "otp", "otp_hash", "customer_otp_enc", "code"):
            assert forbidden_key not in start_json
        assert start_json["otp_delivery_channel"] in ("email", "in_app_only", "sms")

        # GPS validation: reject (0, 0), accept real Mandya ping
        assert client.post("/api/v1/delivery/location", json={"lat": 0, "lng": 0}).status_code == 400
        assert client.post("/api/v1/delivery/location", json={"lat": 12.5280, "lng": 76.8980, "order_id": order_id}).status_code == 200

        # Partner payload MUST NEVER expose OTP plaintext
        p_detail = client.get(f"/api/v1/delivery/orders/{order_id}").json()
        assert "delivery_otp" not in p_detail and "otp_hash" not in p_detail

        # Unauthorized customer blocked from tracking cust-1 order
        app.dependency_overrides[get_current_user] = lambda: cust2
        assert client.get(f"/api/v1/shipping/orders/{order_ref}/tracking").status_code == 403

        # Authorized customer sees OTP + active live GPS!
        app.dependency_overrides[get_current_user] = lambda: cust1
        track = client.get(f"/api/v1/shipping/orders/{order_ref}/tracking")
        assert track.status_code == 200
        td = track.json()
        assert td["live_tracking_active"] is True
        assert td["live_location"]["lat"] == 12.528
        otp_code = td["delivery_otp"]["code"]
        assert len(otp_code) == 6 and otp_code.isdigit()

        # Customer cannot cancel after pickup!
        assert client.post(f"/api/v1/payments/orders/{order_ref}/cancel").status_code == 400

        # 7. Incorrect OTP rejected; COD required before completing
        app.dependency_overrides[get_current_user] = lambda: drv1
        wrong_otp = "000000" if otp_code != "000000" else "999999"
        assert client.post(f"/api/v1/delivery/orders/{order_id}/verify-otp", json={"otp": otp_code, "cod_collected": False}).status_code == 400
        assert client.post(f"/api/v1/delivery/orders/{order_id}/verify-otp", json={"otp": wrong_otp, "cod_collected": True}).status_code == 400

        # Valid OTP completes delivery, records COD + earning once, blocks duplicate replay
        ok_del = client.post(f"/api/v1/delivery/orders/{order_id}/verify-otp", json={"otp": otp_code, "cod_collected": True})
        assert ok_del.status_code == 200
        assert ok_del.json()["status"] == "Delivered"
        assert ok_del.json()["cod_collected_amount"] > 0

        # Duplicate confirmation blocked!
        assert client.post(f"/api/v1/delivery/orders/{order_id}/verify-otp", json={"otp": otp_code, "cod_collected": True}).status_code == 409
        # Delivered order cannot restart delivery!
        assert client.patch(f"/api/v1/delivery/orders/{order_id}/start").status_code == 400

        # Customer live GPS sharing stops automatically on Delivered!
        app.dependency_overrides[get_current_user] = lambda: cust1
        post_track = client.get(f"/api/v1/shipping/orders/{order_ref}/tracking").json()
        assert post_track["live_tracking_active"] is False
        assert post_track["live_location"] is None
        assert post_track["delivery_otp"] is None

        # Customer rates delivery -> partner rating updates!
        assert client.post(f"/api/v1/payments/orders/{order_ref}/rate-delivery", json={"rating": 5, "comment": "Fast!"}).status_code == 200

        # Customer requests return -> Admin approves -> assigns pickup -> marks received -> refunds!
        ret_res = client.post(f"/api/v1/payments/orders/{order_ref}/return", json={"reason": "Wrong seed variety"})
        assert ret_res.status_code == 200
        ret_id = ret_res.json()["return_id"]

        app.dependency_overrides[get_current_user] = lambda: admin
        assert client.post(f"/api/v1/admin/delivery/returns/{ret_id}/action", json={"action": "approve"}).status_code == 200
        assert client.post(f"/api/v1/admin/delivery/returns/{ret_id}/action", json={"action": "assign_pickup", "driver_id": "drv-1"}).status_code == 200
        assert client.post(f"/api/v1/admin/delivery/returns/{ret_id}/action", json={"action": "mark_received"}).status_code == 200
        assert client.post(f"/api/v1/admin/delivery/returns/{ret_id}/action", json={"action": "refund"}).status_code == 200

        # Admin COD reconciliation + 9 real metrics
        earns = client.get("/api/v1/admin/delivery/earnings").json()["earnings"]
        assert len(earns) == 1
        assert client.patch(f"/api/v1/admin/delivery/earnings/{earns[0]['id']}/reconcile").status_code == 200
        metrics = client.get("/api/v1/admin/delivery/metrics").json()
        assert metrics["total_orders"] == 1
        assert metrics["online_delivery_partners"] == 2
    finally:
        app.dependency_overrides.clear()


def test_expired_otp_failure_reschedule_and_offer_timeout():
    db = _seed_env()
    client = TestClient(app)
    app.dependency_overrides[get_mongo_db] = lambda: db
    admin = _user("admin-1", UserRole.SUPER_ADMIN, "Admin")
    cust1 = _user("cust-1", UserRole.FARMER, "Kiran")
    drv1 = _user("drv-1", UserRole.DELIVERY_PARTNER, "Ravi")

    try:
        # Place order via marketplace (verifies NO fake 19.9975 Nashik default!)
        app.dependency_overrides[get_current_user] = lambda: cust1
        mk_res = client.post("/api/v1/marketplace/orders", json={
            "items": [{"product_id": "prod-1", "name": "Hybrid Paddy Seed", "quantity": 1, "price": 500}],
            "total_amount": 500.0, "shipping_address": "Mandya Rural",
        })
        assert mk_res.status_code == 200
        oid = mk_res.json()["order_id"]
        saved_sh = asyncio.run(db["shipments"].find_one({"order_id": oid}))
        assert saved_sh["delivery_lat"] is None and saved_sh["delivery_lng"] is None

        # Assign drv-1 with an expired offer -> expire-offers expires it & cascades!
        app.dependency_overrides[get_current_user] = lambda: admin
        assert client.post(f"/api/v1/admin/delivery/orders/{oid}/assign", json={"driver_id": "drv-1"}).status_code == 200
        asyncio.run(db["delivery_assignments"].update_one(
            {"order_id": oid},
            {"$set": {"status": "offered", "expires_at": datetime.now(timezone.utc) - timedelta(seconds=10)}},
        ))
        asyncio.run(db["shipments"].update_one({"order_id": oid}, {"$set": {"assignment_status": "offered"}}))
        exp_res = client.post("/api/v1/admin/delivery/expire-offers").json()
        assert exp_res["expired"] == 1

        # Test expired OTP rejection + Delivery Failed + Reschedule
        assert client.post(f"/api/v1/admin/delivery/orders/{oid}/assign", json={"driver_id": "drv-1"}).status_code == 200
        app.dependency_overrides[get_current_user] = lambda: drv1
        assert client.post(f"/api/v1/delivery/orders/{oid}/accept").status_code == 200
        assert client.post(f"/api/v1/delivery/orders/{oid}/pickup").status_code == 200
        with patch("app.api.routes.delivery.dispatch_delivery_otp", AsyncMock(return_value={"sent": False, "channel": "in_app_only", "email_sent": False, "sms_sent": False})):
            assert client.patch(f"/api/v1/delivery/orders/{oid}/start").status_code == 200

        otp_info = asyncio.run(get_customer_active_otp(db, oid))
        asyncio.run(db["delivery_verifications"].update_one(
            {"order_id": oid},
            {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(minutes=5)}},
        ))
        exp_otp = client.post(f"/api/v1/delivery/orders/{oid}/verify-otp", json={"otp": otp_info["code"], "cod_collected": True})
        assert exp_otp.status_code == 400 and "expired" in exp_otp.json()["detail"].lower()

        fail_res = client.patch(f"/api/v1/delivery/orders/{oid}/issue", json={"reason": "Customer unavailable", "notes": "Gate locked"})
        assert fail_res.status_code == 200 and fail_res.json()["status"] == "Delivery Failed"

        app.dependency_overrides[get_current_user] = lambda: admin
        resch = client.post(f"/api/v1/admin/delivery/orders/{oid}/reschedule", json={
            "expected_delivery": (datetime.now(timezone.utc) + timedelta(days=2)).isoformat(),
            "reason": "Customer requested Friday",
        })
        assert resch.status_code == 200
        assert len(client.get(f"/api/v1/admin/delivery/orders/{oid}/history").json()["attempts"]) == 1
    finally:
        app.dependency_overrides.clear()
