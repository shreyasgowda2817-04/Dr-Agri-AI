from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock
from fastapi.testclient import TestClient

from app.main import app
from app.core.database import get_mongo_db
from app.api.dependencies import get_current_admin, get_current_user, get_optional_current_user
from app.models.user import UserResponse


class _Cursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, *args, **kwargs):
        return self

    def limit(self, n):
        return _Cursor(self._docs[:n])

    async def to_list(self, length=100):
        return self._docs[:length]


class _Collection:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def find(self, query=None):
        if not query:
            return _Cursor(self.docs)
        out = []
        for d in self.docs:
            match = True
            for k, v in query.items():
                if k == "is_active" and bool(d.get("is_active")) != bool(v):
                    match = False
                    break
            if match:
                out.append(d)
        return _Cursor(out)

    async def find_one(self, query=None):
        for d in self.docs:
            if not query:
                return d
            if "code" in query and d.get("code") == query["code"]:
                if "is_active" not in query or bool(d.get("is_active")) == bool(query["is_active"]):
                    return d
        return None


class _FakeDB:
    def __init__(self, collections):
        self._cols = {k: _Collection(v) for k, v in collections.items()}

    def __getitem__(self, name):
        return self._cols.setdefault(name, _Collection([]))


def _admin():
    return UserResponse(
        id="adm-stage2",
        name="Platform Admin",
        email="admin@dragri.ai",
        role="ADMIN",
        is_verified=True,
        created_at=datetime.now(timezone.utc),
    )


def _farmer():
    return UserResponse(
        id="far-stage2",
        name="Ramesh",
        email="ramesh@dragri.ai",
        role="FARMER",
        is_verified=True,
        created_at=datetime.now(timezone.utc),
    )


def test_active_offers_normalizes_admin_percent_coupon_and_skips_zero_and_expired():
    future_iso = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()
    past_iso = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    db = _FakeDB(
        {
            "coupons": [
                {
                    "id": "c-shrey12",
                    "code": "SHREY12",
                    "discount_type": "percent",
                    "discount_value": 10.0,
                    "discount_percentage": None,
                    "usage_limit": 0,
                    "used_count": 0,
                    "expires_at": None,
                    "max_discount_amount": 123.0,
                    "is_active": True,
                },
                {
                    "id": "c-zero",
                    "code": "ZERO0",
                    "discount_type": "percent",
                    "discount_value": 0.0,
                    "is_active": True,
                },
                {
                    "id": "c-expired",
                    "code": "OLD15",
                    "discount_type": "percent",
                    "discount_value": 15.0,
                    "expires_at": past_iso,
                    "is_active": True,
                },
                {
                    "id": "c-valid-flat",
                    "code": "SAVE50",
                    "discount_type": "flat",
                    "discount_value": 50.0,
                    "expires_at": future_iso,
                    "usage_limit": 10,
                    "used_count": 2,
                    "is_active": True,
                },
            ],
            "delivery_settings": [
                {"id": "delivery_settings_v1", "free_delivery_configured": True, "free_delivery_above": 999.0}
            ],
        }
    )
    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        client = TestClient(app)
        res = client.get("/api/v1/marketplace/offers")
        assert res.status_code == 200
        body = res.json()
        codes = [c["code"] for c in body["coupons"]]
        assert "SHREY12" in codes
        assert "SAVE50" in codes
        assert "ZERO0" not in codes
        assert "OLD15" not in codes
        shrey = next(c for c in body["coupons"] if c["code"] == "SHREY12")
        assert shrey["discount_type"] == "percentage"
        assert shrey["discount_percentage"] == 10.0
        assert shrey["max_discount_cap"] == 123.0
    finally:
        app.dependency_overrides.clear()


def test_recommendations_hide_unverified_chemical_fbt_and_out_of_stock():
    products = [
        {
            "id": "pest-1",
            "name": "Cypermethrin 10% EC",
            "category": "Pesticide",
            "price": 320.0,
            "stock_quantity": 10,
            "target_crops": ["Cotton"],
        },
        {
            "id": "fung-1",
            "name": "Carbendazim 50% WP",
            "category": "Fungicide",
            "price": 210.0,
            "stock_quantity": 0,
            "target_crops": ["Cotton"],
        },
        {
            "id": "equip-1",
            "name": "Knapsack Sprayer",
            "category": "Equipment",
            "price": 2400.0,
            "stock_quantity": 5,
        },
    ]
    db = _FakeDB({"products": products, "users": [], "orders": []})
    db["products"].find_one = AsyncMock(return_value=products[0])
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_optional_current_user] = _farmer
    try:
        client = TestClient(app)
        res = client.get("/api/v1/marketplace/recommendations?product_id=pest-1")
        assert res.status_code == 200
        body = res.json()
        # Never invent chemical/equipment FBT pairs without verified past order co-occurrence
        assert body["frequently_bought_together"] == []
        # Out-of-stock Fungicide excluded from related recommendations
        assert all(int(p.get("stock_quantity") or 0) > 0 for p in body["related_products"])
    finally:
        app.dependency_overrides.clear()


def test_admin_product_data_quality_audit_flags_all_anomalies_read_only():
    products = [
        {
            "id": "bad-prod",
            "name": "Generic Pesticide Mix",
            "category": "Pesticide",
            "brand": "Dr Agri Catalog Partner",
            "price": 124.37,
            "discount_percentage": 15,
            "stock_quantity": 10,
            "is_organic": True,
            "is_subscription_eligible": True,
            "image_url": "https://chatgpt.com/s/blocked-link",
            "description": "Trusted by thousands of farmers for excellent results.",
        },
        {
            "id": "seed-bad-sub",
            "name": "Hybrid Maize Seeds",
            "category": "Seeds",
            "brand": "Kaveri Seeds",
            "pack_size": "5 kg",
            "price": 500.0,
            "original_price": 450.0,
            "gst_rate": 5.0,
            "stock_quantity": 15,
            "is_subscription_eligible": True,
            "image_url": "https://cdn.example.com/maize.jpg",
            "seller_id": "sel-1",
            "description": "Certified high-yield hybrid maize seed lot suitable for kharif sowing.",
        },
    ]
    sellers = [{"id": "sel-1", "role": "SELLER", "name": "Kaveri Depot"}]
    db = _FakeDB({"products": products, "users": sellers})
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_admin] = _admin
    try:
        client = TestClient(app)
        res = client.get("/api/v1/admin/products/data-quality-audit")
        assert res.status_code == 200
        body = res.json()
        assert body["read_only"] is True
        assert body["total_products"] == 2
        assert body["products_with_issues"] == 2
        codes = body["issue_counts"]
        assert codes.get("invalid_image_url", 0) >= 1
        assert codes.get("missing_brand_or_manufacturer", 0) >= 1
        assert codes.get("missing_pack_size", 0) >= 1
        assert codes.get("unsupported_organic_claim", 0) >= 1
        assert codes.get("mrp_lower_than_price", 0) >= 1
        assert codes.get("tax_category_mismatch", 0) >= 1
        assert codes.get("unsupported_subscription_eligibility", 0) >= 1
    finally:
        app.dependency_overrides.clear()
