from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user, get_optional_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse
from app.services.gemini_service import ModelHealthTracker


def _user(uid: str, role: UserRole, tier: str = "basic", is_active: bool = True) -> UserResponse:
    return UserResponse(
        id=uid,
        name=f"User {uid}",
        email=f"{uid}@dragri.ai",
        role=role,
        tier=tier,
        is_active=is_active,
        created_at=datetime.now(timezone.utc),
    )


def _cursor(rows):
    cur = MagicMock()
    cur.sort = MagicMock(return_value=cur)
    cur.skip = MagicMock(return_value=cur)
    cur.limit = MagicMock(return_value=cur)
    cur.to_list = AsyncMock(return_value=list(rows))
    return cur


class _MemDB:
    def __init__(self):
        self._cols = {}

    def __getitem__(self, name: str):
        if name not in self._cols:
            col = MagicMock()
            col.find_one = AsyncMock(return_value=None)
            col.insert_one = AsyncMock(return_value=MagicMock(inserted_id="oid-1"))
            col.update_one = AsyncMock(return_value=MagicMock(matched_count=1, modified_count=1))
            col.update_many = AsyncMock(return_value=MagicMock(matched_count=1, modified_count=1))
            col.delete_one = AsyncMock(return_value=MagicMock(deleted_count=1))
            col.count_documents = AsyncMock(return_value=0)
            col.find.return_value = _cursor([])
            agg = MagicMock()
            agg.to_list = AsyncMock(return_value=[])
            col.aggregate.return_value = agg
            self._cols[name] = col
        return self._cols[name]


def test_fr08_fr11_marketplace_order_stock_and_warehouse_sync_with_cancel_restore():
    client = TestClient(app)
    db = _MemDB()
    farmer = _user("far-ord", UserRole.FARMER)
    wh_mgr = _user("wh-1", UserRole.WAREHOUSE_MANAGER)

    products = [{"id": "prod-neem", "name": "Neem Oil 500ml", "price": 250.0, "stock_quantity": 5}]
    wh_items = [{"id": "wh-item-1", "product_id": "prod-neem", "product_name": "Neem Oil 500ml", "category": "Pesticide", "current_stock": 5, "reorder_threshold": 2, "warehouse_zone": "A1", "user_id": "wh-1"}]
    orders = []
    inv_logs = []

    async def find_product(query, *a, **kw):
        for p in products:
            if p["id"] == query.get("id"):
                return p
        return None

    async def find_and_upd_product(query, update, **kw):
        for p in products:
            if p["id"] == query.get("id"):
                req_min = (query.get("stock_quantity") or {}).get("$gte", 0)
                if p["stock_quantity"] >= req_min:
                    p["stock_quantity"] += update.get("$inc", {}).get("stock_quantity", 0)
                    return dict(p)
        return None

    async def upd_product(query, update):
        for p in products:
            if p["id"] == query.get("id"):
                if "$inc" in update:
                    p["stock_quantity"] += update["$inc"].get("stock_quantity", 0)
                if "$set" in update:
                    p.update(update["$set"])

    async def find_wh(query, *a, **kw):
        for w in wh_items:
            if "$or" in query:
                for cond in query["$or"]:
                    for k, v in cond.items():
                        if w.get(k) == v:
                            return w
            elif w.get("id") == query.get("id"):
                return w
        return None

    async def upd_wh(query, update):
        for w in wh_items:
            if w["id"] == query.get("id"):
                w.update(update.get("$set", {}))

    async def insert_order(doc):
        orders.append(dict(doc))
        return MagicMock(inserted_id=doc["id"])

    async def find_order(query, *a, **kw):
        for o in orders:
            if o.get("order_ref") == query.get("order_ref") and o.get("user_id") == query.get("user_id"):
                return o
        return None

    async def insert_log(doc):
        inv_logs.append(dict(doc))
        return MagicMock(inserted_id="log-1")

    db["products"].find_one = AsyncMock(side_effect=find_product)
    db["products"].find_one_and_update = AsyncMock(side_effect=find_and_upd_product)
    db["products"].update_one = AsyncMock(side_effect=upd_product)
    db["warehouse_items"].find_one = AsyncMock(side_effect=find_wh)
    db["warehouse_items"].update_one = AsyncMock(side_effect=upd_wh)
    db["warehouse_items"].find.return_value = _cursor(wh_items)
    db["orders"].insert_one = AsyncMock(side_effect=insert_order)
    db["orders"].find_one = AsyncMock(side_effect=find_order)
    db["inventory_logs"].insert_one = AsyncMock(side_effect=insert_log)

    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        app.dependency_overrides[get_current_user] = lambda: farmer

        # Insufficient stock rejected atomically (order qty 8 > 5 available)
        over = client.post(
            "/api/v1/marketplace/orders",
            json={
                "items": [{"product_id": "prod-neem", "name": "Neem Oil 500ml", "quantity": 8, "price": 250.0}],
                "total_amount": 2000.0,
                "shipping_address": "Mandya Cross Road",
            },
        )
        assert over.status_code == 400

        # Valid checkout deducts product stock via /payments/create-checkout-session COD -> syncs warehouse
        co = client.post(
            "/api/v1/payments/create-checkout-session",
            json={
                "items": [{"id": "prod-neem", "name": "Neem Oil 500ml", "price": 250.0, "quantity": 2}],
                "payment_method": "cod",
                "shipping_address": "Doddaballapura Farm Road, Bengaluru Rural",
                "pincode": "561203",
            },
        )
        assert co.status_code == 200
        order_ref = co.json()["order_ref"]
        assert products[0]["stock_quantity"] == 3
        assert wh_items[0]["current_stock"] == 3

        # Warehouse manager sees shared inventory
        app.dependency_overrides[get_current_user] = lambda: wh_mgr
        wh_list = client.get("/api/v1/inventory/stock").json()
        assert len(wh_list) == 1
        assert wh_list[0]["stock"] == 3

        # Customer cancels order before pickup -> restores both product & warehouse stock
        app.dependency_overrides[get_current_user] = lambda: farmer
        can = client.post(f"/api/v1/payments/orders/{order_ref}/cancel")
        assert can.status_code == 200
        assert products[0]["stock_quantity"] == 5
        assert wh_items[0]["current_stock"] == 5
        assert any(l["action"] == "RESTOCK_ON_CANCEL" for l in inv_logs)
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_fr10_fr12_bug10_experts_b2b_and_ads_honesty():
    client = TestClient(app)
    db = _MemDB()
    now = datetime.now(timezone.utc)

    # Experts: account verification alone is insufficient; explicitly approved active expert with zero reviews has 0.0 (not fake 5.0)
    db["users"].find.side_effect = lambda q, *a, **kw: _cursor(
        [
            {"id": "exp-unv", "name": "Unverified", "role": "AGRONOMY_EXPERT", "is_verified": False},
            {"id": "exp-unapproved", "name": "Account verified only", "role": "AGRONOMY_EXPERT", "is_verified": True},
            {"id": "exp-disabled", "name": "Disabled expert", "role": "AGRONOMY_EXPERT", "is_verified": True, "expert_verified": True, "is_active": False},
            {"id": "exp-ver", "name": "Dr. Asha", "role": "AGRONOMY_EXPERT", "is_verified": True, "expert_verified": True, "is_active": True, "expert_profile": {"title": "Soil Expert"}},
        ]
    )

    # B2B partners: estimated harvest labeled
    db["organizations"].find.return_value = _cursor([{"id": "fpo-1", "name": "Mandya Growers FPO", "org_type": "Co-op", "is_verified": False}])
    db["org_members"].find.return_value = _cursor([{"org_id": "fpo-1", "user_id": "f1"}])
    db["crops"].find.return_value = _cursor([{"user_id": "f1", "crop_name": "Ragi", "area_acres": 4.0}])
    db["farm_plots"].count_documents = AsyncMock(return_value=1)
    db["disease_reports"].find.return_value = _cursor([])

    # Ads: suspended advertiser filtered out; premium user sees 0 ads
    db["ads"].find.return_value = _cursor([
        {
            "id": "ad-ok",
            "advertiser_id": "adv-1",
            "advertiser_name": "AgriSeeds",
            "title": "Seeds",
            "description": "Quality seeds",
            "image_url": "https://img/a.png",
            "destination_url": "https://example.com",
            "budget_inr": 500.0,
            "spent_inr": 10.0,
            "start_date": now - timedelta(days=1),
            "end_date": now + timedelta(days=5),
            "status": "active",
        }
    ])
    db["users"].find_one = AsyncMock(return_value={"id": "adv-1", "is_active": True, "is_verified": True})

    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        experts = client.get("/api/v1/consultations/experts").json()
        assert len(experts) == 1
        assert experts[0]["name"] == "Dr. Asha"
        assert experts[0]["rating"] == 0.0

        partners = client.get("/api/v1/b2b/partners").json()
        assert partners[0]["is_verified"] is False
        assert partners[0]["available_crops"][0]["is_estimated"] is True

        # Premium farmer -> strictly 0 ads
        prem_farmer = _user("prem-1", UserRole.FARMER, tier="pro")
        app.dependency_overrides[get_current_user] = lambda: prem_farmer
        app.dependency_overrides[get_optional_current_user] = lambda: prem_farmer
        with patch("app.api.routes.ads.is_user_premium", AsyncMock(return_value=True)):
            assert client.get("/api/v1/ads/public").json() == []
    finally:
        app.dependency_overrides.clear()


def test_section12_security_gate_ai_idle_secret_redaction_and_revenue_separation():
    # 1. AI Tracker must report IDLE before real requests run (never fake HEALTHY)
    tracker = ModelHealthTracker()
    tracker._get_or_init_model_state("gemini-2.5-flash")
    diag = tracker.get_diagnostics()
    assert diag["models"]["gemini-2.5-flash"]["status"] == "IDLE"
    assert diag["models"]["gemini-2.5-flash"]["totalRequests"] == 0

    client = TestClient(app)
    db = _MemDB()
    admin = _user("adm-sec", UserRole.ADMIN)
    farmer = _user("far-sec", UserRole.FARMER)
    driver = _user("drv-sec", UserRole.DELIVERY_PARTNER)
    advertiser = _user("adv-sec", UserRole.ADVERTISER)

    # Error logs contain secret patterns -> must be redacted cleanly
    db["error_logs"].find.return_value = _cursor([
        {
            "id": "err-1",
            "path": "/api/v1/ml/predict",
            "status_code": 500,
            "error": "Key failed: AIzaSyD1234567890ABCDEFGHIJKLMNOP with rzp_live_abc1234567890 and Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",
            "api_key": "secret-value-123",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    ])
    db["orders"].find.return_value = _cursor([
        {"id": "o1", "total_amount": 1000.0, "status": "completed", "payment_status": "paid", "payment_method": "online", "items": [{"id": "p1"}], "created_at": datetime.now(timezone.utc)},
        {"id": "o2", "total_amount": 799.0, "order_type": "subscription", "status": "completed", "payment_status": "paid", "payment_method": "online", "items": [{"id": "sub_yearly"}], "created_at": datetime.now(timezone.utc)},
        {"id": "o3", "total_amount": 300.0, "status": "refunded", "payment_status": "refunded", "items": [{"id": "p2"}], "created_at": datetime.now(timezone.utc)},
        {"id": "o4", "total_amount": 400.0, "status": "pending", "payment_status": "pending", "payment_method": "online", "items": [{"id": "p3"}], "created_at": datetime.now(timezone.utc)},
    ])

    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        # Role-based access security matrix (T-10)
        for non_admin in (farmer, driver, advertiser):
            app.dependency_overrides[get_current_user] = lambda u=non_admin: u
            assert client.get("/api/v1/admin/analytics").status_code == 403
            assert client.get("/api/v1/admin/error-logs").status_code == 403

        app.dependency_overrides[get_current_user] = lambda: farmer
        assert client.get("/api/v1/ads/my-campaigns").status_code == 403
        assert client.get("/api/v1/admin/delivery/metrics").status_code == 403

        # Admin gets redacted logs and separated revenue metrics
        app.dependency_overrides[get_current_user] = lambda: admin
        err_logs = client.get("/api/v1/admin/error-logs").json()
        assert "[REDACTED_GOOGLE_KEY]" in err_logs[0]["error"]
        assert "[REDACTED_RAZORPAY_KEY]" in err_logs[0]["error"]
        assert "[REDACTED_TOKEN]" in err_logs[0]["error"]
        assert err_logs[0]["api_key"] == "[REDACTED]"

        analytics = client.get("/api/v1/admin/analytics").json()
        rb = analytics["revenue_breakdown"]
        assert rb["collected_payments_inr"] == 1799.0
        assert rb["marketplace_revenue_inr"] == 1000.0
        assert rb["subscription_revenue_inr"] == 799.0
        assert rb["refunds_total_inr"] == 300.0
        assert rb["pending_payments_inr"] == 400.0
        assert rb["gross_merchandise_value_inr"] == 2199.0
    finally:
        app.dependency_overrides.clear()
