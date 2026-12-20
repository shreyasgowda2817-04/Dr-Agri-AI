from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse


def _make_user(user_id: str, role: UserRole, name: str = "Test User") -> UserResponse:
    return UserResponse(
        id=user_id,
        name=name,
        email=f"{user_id}@dragri.ai",
        phone="9876500000",
        role=role,
        created_at=datetime.now(timezone.utc),
    )


def _match_filter(doc: dict, flt: dict) -> bool:
    if not flt:
        return True
    for k, v in flt.items():
        if k == "$or":
            if not any(_match_filter(doc, sub) for sub in v):
                return False
            continue
        doc_val = doc.get(k)
        if isinstance(v, dict):
            if "$in" in v:
                if doc_val not in v["$in"]:
                    return False
            if "$nin" in v:
                if doc_val in v["$nin"]:
                    return False
            if "$ne" in v:
                if doc_val == v["$ne"]:
                    return False
            if "$in" in v:
                if doc_val not in v["$in"]:
                    return False
            if "$nin" in v:
                if doc_val in v["$nin"]:
                    return False
        else:
            if doc_val != v:
                return False
    return True


class _FakeCursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, field, direction=-1):
        self._docs.sort(key=lambda d: str(d.get(field) or ""), reverse=(direction == -1))
        return self

    def limit(self, n):
        self._docs = self._docs[:n]
        return self

    async def to_list(self, length=None):
        if length is None:
            return list(self._docs)
        return list(self._docs[:length])


class _FakeCollection:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def find(self, flt=None):
        matched = [dict(d) for d in self.docs if _match_filter(d, flt or {})]
        return _FakeCursor(matched)

    async def find_one(self, flt=None):
        for d in self.docs:
            if _match_filter(d, flt or {}):
                return dict(d)
        return None

    async def count_documents(self, flt=None):
        return sum(1 for d in self.docs if _match_filter(d, flt or {}))

    async def insert_one(self, doc):
        copied = dict(doc)
        if "_id" not in copied:
            copied["_id"] = copied.get("id") or f"oid-{len(self.docs) + 1}"
        self.docs.append(copied)
        return MagicMock(inserted_id=copied["_id"])

    async def update_one(self, flt, update, upsert=False):
        for d in self.docs:
            if _match_filter(d, flt):
                if "$set" in update:
                    d.update(update["$set"])
                return MagicMock(matched_count=1, modified_count=1)
        if upsert and "$set" in update:
            new_doc = dict(update["$set"])
            new_doc["_id"] = new_doc.get("id") or f"oid-{len(self.docs) + 1}"
            self.docs.append(new_doc)
            return MagicMock(matched_count=0, modified_count=1)
        return MagicMock(matched_count=0, modified_count=0)

    async def update_many(self, flt, update):
        count = 0
        for d in self.docs:
            if _match_filter(d, flt):
                if "$set" in update:
                    d.update(update["$set"])
                count += 1
        return MagicMock(matched_count=count, modified_count=count)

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


class _StatefulFakeDB:
    def __init__(self, seed=None):
        self._cols = {k: _FakeCollection(v) for k, v in (seed or {}).items()}

    def __getitem__(self, name: str):
        if name not in self._cols:
            self._cols[name] = _FakeCollection()
        return self._cols[name]


def test_delivery_rbac_and_strict_pii_isolation():
    now = datetime.now(timezone.utc)
    seed = {
        "users": [
            {"_id": "d1", "id": "driver-1", "name": "Ravi Driver", "email": "d1@dragri.ai", "role": "DELIVERY_PARTNER"},
            {"_id": "d2", "id": "driver-2", "name": "Sita Driver", "email": "d2@dragri.ai", "role": "DELIVERY_PARTNER"},
            {"_id": "f1", "id": "farmer-1", "name": "Ramesh Farmer", "email": "ramesh@farm.in", "phone": "9876543210", "role": "FARMER"},
            {"_id": "f2", "id": "farmer-2", "name": "Secret Buyer", "email": "secret@farm.in", "phone": "9999988888", "role": "FARMER"},
        ],
        "orders": [
            {"_id": "o1", "id": "ord-1", "order_ref": "ORD-1001", "user_id": "farmer-1", "total_amount": 850.0, "shipping_address": "Plot 4, Mandya | 12.5218 | 76.8951", "created_at": now},
            {"_id": "o2", "id": "ord-2", "order_ref": "ORD-1002", "user_id": "farmer-2", "total_amount": 1200.0, "shipping_address": "Private Plot, Mysuru | 12.2958 | 76.6394", "created_at": now},
            {"_id": "o3", "id": "ord-3", "order_ref": "ORD-1003", "user_id": "farmer-2", "total_amount": 400.0, "shipping_address": "Unmapped Village Near Tumkur", "created_at": now},
        ],
        "shipments": [
            {"_id": "s1", "id": "ship-1", "order_id": "ord-1", "driver_id": "driver-1", "status": "Pending", "updated_at": now},
            {"_id": "s2", "id": "ship-2", "order_id": "ord-2", "driver_id": "driver-2", "status": "Pending", "updated_at": now},
            {"_id": "s3", "id": "ship-3", "order_id": "ord-3", "driver_id": None, "status": "Pending", "updated_at": now},
        ],
    }
    db = _StatefulFakeDB(seed)
    client = TestClient(app)

    # 1. Unauthenticated blocked
    assert client.get("/api/v1/delivery/orders").status_code == 401

    # 2. Farmer blocked from delivery endpoints
    farmer = _make_user("farmer-1", UserRole.FARMER, "Ramesh")
    app.dependency_overrides[get_current_user] = lambda: farmer
    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        assert client.get("/api/v1/delivery/orders").status_code == 403
        assert client.get("/api/v1/delivery/routes/optimized").status_code == 403
        assert client.get("/api/v1/delivery/profile").status_code == 403
    finally:
        app.dependency_overrides.clear()

    # 3. Driver-1 sees ONLY ord-1 (never Secret Buyer ord-2 or unassigned ord-3)
    driver1 = _make_user("driver-1", UserRole.DELIVERY_PARTNER, "Ravi Driver")
    app.dependency_overrides[get_current_user] = lambda: driver1
    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        res = client.get("/api/v1/delivery/orders")
        assert res.status_code == 200
        data = res.json()
        assert len(data["orders"]) == 1
        assert data["orders"][0]["order_id"] == "ord-1"
        assert data["orders"][0]["customer_name"] == "Ramesh Farmer"
        assert data["orders"][0]["customer_phone"] == "9876543210"
        assert data["orders"][0]["lat"] == 12.5218
        assert data["orders"][0]["lng"] == 76.8951
        assert data["orders"][0]["has_coordinates"] is True

        # Cross-driver mutation blocked with 403
        assert client.patch("/api/v1/delivery/orders/ord-2/start").status_code == 403
        assert client.patch("/api/v1/delivery/orders/ord-2/issue", json={"reason": "Test"}).status_code == 403
        assert client.post("/api/v1/delivery/sync-offline", json=[{"order_id": "ord-2", "status": "Delivered", "timestamp": now.isoformat()}]).status_code == 403
    finally:
        app.dependency_overrides.clear()

    # 4. Admin sees unmapped ord-3 with has_coordinates=False and lat/lng=None (NO fake 19.9975 coords)
    admin = _make_user("admin-1", UserRole.ADMIN, "Admin")
    app.dependency_overrides[get_current_user] = lambda: admin
    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        ord_res = client.get("/api/v1/delivery/orders")
        assert ord_res.status_code == 200
        all_stops = {s["order_id"]: s for s in ord_res.json()["orders"]}
        assert all_stops["ord-3"]["has_coordinates"] is False
        assert all_stops["ord-3"]["lat"] is None
        assert all_stops["ord-3"]["lng"] is None
    finally:
        app.dependency_overrides.clear()


def test_delivery_lifecycle_transitions_and_driver_profile():
    now = datetime.now(timezone.utc)
    seed = {
        "users": [
            {"_id": "d1", "id": "driver-1", "name": "Ravi Driver", "email": "d1@dragri.ai", "role": "DELIVERY_PARTNER"},
            {"_id": "f1", "id": "farmer-1", "name": "Kiran", "email": "kiran@farm.in", "role": "FARMER"},
        ],
        "orders": [
            {"_id": "o1", "id": "ord-1", "order_ref": "ORD-201", "user_id": "farmer-1", "total_amount": 500.0, "shipping_address": "Hassan Farm | 13.0033 | 76.1004", "created_at": now},
            {"_id": "o2", "id": "ord-2", "order_ref": "ORD-202", "user_id": "farmer-1", "total_amount": 300.0, "shipping_address": "Belur Road", "created_at": now},
        ],
        "shipments": [
            {"_id": "s1", "id": "ship-1", "order_id": "ord-1", "driver_id": "driver-1", "status": "Assigned", "delivery_status": "Assigned", "updated_at": now},
            {"_id": "s2", "id": "ship-2", "order_id": "ord-2", "driver_id": "driver-1", "status": "Picked Up", "delivery_status": "Picked Up", "updated_at": now},
        ],
    }
    db = _StatefulFakeDB(seed)
    driver1 = _make_user("driver-1", UserRole.DELIVERY_PARTNER, "Ravi Driver")
    app.dependency_overrides[get_current_user] = lambda: driver1
    app.dependency_overrides[get_mongo_db] = lambda: db
    client = TestClient(app)

    try:
        # Strict state machine lifecycle: Assigned -> Accepted -> Picked Up -> Out for Delivery -> OTP -> Delivered
        assert client.patch("/api/v1/delivery/orders/ord-1/start").status_code == 400
        assert client.post("/api/v1/delivery/orders/ord-1/accept").status_code == 200
        assert client.post("/api/v1/delivery/orders/ord-1/pickup").status_code == 200
        s_res = client.patch("/api/v1/delivery/orders/ord-1/start")
        assert s_res.status_code == 200
        assert s_res.json()["status"] == "Out for Delivery"

        # OTP is NEVER returned to partner; retrieve via customer-only owner check
        import asyncio
        from app.services.delivery_engine import get_customer_active_otp
        otp_info = asyncio.run(get_customer_active_otp(db, "ord-1"))
        assert otp_info and len(otp_info["code"]) == 6

        # Confirm delivery via sync-offline requires valid OTP
        c_res = client.post("/api/v1/delivery/sync-offline", json=[{
            "order_id": "ord-1",
            "status": "Delivered",
            "otp": otp_info["code"],
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "notes": "Handed to farmer",
        }])
        assert c_res.status_code == 200
        assert c_res.json()["synced"] == 1

        # Report issue on second order (in Picked Up state)
        i_res = client.patch("/api/v1/delivery/orders/ord-2/issue", json={
            "reason": "Customer unavailable",
            "notes": "Gate locked, phone unreachable",
        })
        assert i_res.status_code == 200
        assert i_res.json()["status"] == "Delivery Failed"

        # Profile stats match DB records cleanly
        p_res = client.get("/api/v1/delivery/profile")
        assert p_res.status_code == 200
        stats = p_res.json()["stats"]
        assert stats["completed"] == 1
        assert stats["failed"] == 1
        assert stats["total"] == 2
        assert stats["completion_rate_pct"] == 50.0
    finally:
        app.dependency_overrides.clear()


def test_admin_redesign_endpoints_and_date_range_analytics():
    now = datetime.now(timezone.utc)
    old = now - timedelta(days=45)
    seed = {
        "users": [
            {"_id": "u1", "id": "farmer-1", "name": "Asha", "email": "asha@farm.in", "role": "FARMER", "created_at": now.isoformat()},
            {"_id": "u2", "id": "expert-1", "name": "Dr Rao", "email": "rao@agri.in", "role": "AGRONOMY_EXPERT", "is_verified": False, "created_at": old.isoformat()},
            {"_id": "u3", "id": "driver-1", "name": "Vikram", "email": "vikram@delivery.in", "role": "DELIVERY_PARTNER", "created_at": now.isoformat()},
        ],
        "orders": [
            {"_id": "o1", "id": "ord-recent", "order_ref": "ORD-R1", "user_id": "farmer-1", "total_amount": 1500.0, "status": "completed", "created_at": now.isoformat()},
            {"_id": "o2", "id": "ord-old", "order_ref": "ORD-O1", "user_id": "farmer-1", "total_amount": 2500.0, "status": "completed", "created_at": old.isoformat()},
        ],
        "shipments": [
            {"_id": "s1", "id": "ship-recent", "order_id": "ord-recent", "status": "Pending", "updated_at": now},
        ],
        "disease_reports": [
            {"_id": "r1", "id": "scan-1", "user_id": "farmer-1", "disease_name": "Tomato___Early_blight", "crop_name": "Tomato", "severity": "Moderate", "confidence": 0.89, "created_at": now.isoformat()},
        ],
        "ai_feedback": [
            {"_id": "fb1", "id": "fb-1", "user_id": "farmer-1", "is_helpful": True, "comment": "Accurate spray guidance", "disease_name": "Early Blight", "created_at": now.isoformat()},
        ],
    }
    db = _StatefulFakeDB(seed)
    admin = _make_user("admin-1", UserRole.ADMIN, "Admin")
    app.dependency_overrides[get_current_user] = lambda: admin
    app.dependency_overrides[get_mongo_db] = lambda: db
    client = TestClient(app)

    try:
        # All-time analytics
        all_res = client.get("/api/v1/admin/analytics")
        assert all_res.status_code == 200
        all_data = all_res.json()
        assert all_data["orders_total"] == 2
        assert all_data["orders_revenue_inr"] == 4000.0
        assert all_data["total_users"] == 3
        assert len(all_data["recent_orders"]) == 2
        assert any(p["type"] == "expert_verification" for p in all_data["pending_approvals"])
        assert "user_growth_by_day" in all_data["charts"]

        # Date-filtered (7 days) excludes 45-day-old order & user
        d7_res = client.get("/api/v1/admin/analytics?days=7")
        assert d7_res.status_code == 200
        d7_data = d7_res.json()
        assert d7_data["orders_total"] == 1
        assert d7_data["orders_revenue_inr"] == 1500.0
        assert d7_data["total_users"] == 2

        # Disease scans endpoint
        scans_res = client.get("/api/v1/admin/disease-scans")
        assert scans_res.status_code == 200
        assert len(scans_res.json()) == 1
        assert scans_res.json()[0]["farmer_name"] == "Asha"

        # Deliveries & assign partner + audit log
        deliv_res = client.get("/api/v1/admin/deliveries")
        assert deliv_res.status_code == 200
        assert len(deliv_res.json()["deliveries"]) == 1
        assert len(deliv_res.json()["drivers"]) == 1

        assign_bad = client.patch("/api/v1/admin/deliveries/ord-recent/assign", json={"driver_id": "farmer-1"})
        assert assign_bad.status_code == 400

        assign_ok = client.patch("/api/v1/admin/deliveries/ord-recent/assign", json={"driver_id": "driver-1"})
        assert assign_ok.status_code == 200
        assert assign_ok.json()["driver_id"] == "driver-1"
        assert len(db["audit_logs"].docs) == 1
        assert db["audit_logs"].docs[0]["action"] == "ASSIGN_DELIVERY"

        # Feedback endpoint
        fb_res = client.get("/api/v1/admin/feedback")
        assert fb_res.status_code == 200
        assert len(fb_res.json()) == 1
        assert fb_res.json()[0]["helpful"] is True
    finally:
        app.dependency_overrides.clear()
