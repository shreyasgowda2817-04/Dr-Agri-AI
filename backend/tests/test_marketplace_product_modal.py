from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

from bson import ObjectId
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user, get_optional_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse


def _user(uid: str, role: UserRole = UserRole.FARMER) -> UserResponse:
    return UserResponse(
        id=uid,
        name="Test Kisan",
        email=f"{uid}@dragri.ai",
        role=role,
        tier="basic",
        is_active=True,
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
    def __init__(self, initial=None):
        self._cols = {}
        self._data = dict(initial or {})

    def __getitem__(self, name: str):
        if name not in self._cols:
            col = MagicMock()
            rows = self._data.get(name, [])
            col.find_one = AsyncMock(return_value=rows[0] if rows else None)
            col.insert_one = AsyncMock(return_value=MagicMock(inserted_id=ObjectId()))
            col.update_one = AsyncMock(return_value=MagicMock(matched_count=1, modified_count=1))
            col.find.return_value = _cursor(rows)
            agg = MagicMock()
            agg.to_list = AsyncMock(return_value=[])
            col.aggregate.return_value = agg
            self._cols[name] = col
        return self._cols[name]


def test_supplies_sanitizes_images_copy_subscriptions_and_specs():
    products = [
        {
            "id": "nur-1",
            "name": "Lemon Plant (Kagzi)",
            "category": "Nursery",
            "price": 177.54,
            "discount_percentage": 10.0,
            "stock_quantity": 25,
            "image_url": "/products/lemon_plant_kagzi.jpg",
            "description": "Premium grade Lemon Plant (Kagzi). Trusted by thousands of farmers for excellent results.",
            "target_crops": ["Lemon"],
            "is_organic": True,
        },
        {
            "id": "bad-img-1",
            "name": "Sample Fertilizer",
            "category": "Fertilizer",
            "price": 500.0,
            "discount_percentage": 0.0,
            "stock_quantity": 10,
            "image_url": "https://chatgpt.com/s/test-link",
            "images": ["https://share.google/abc", "/products/valid_npk.jpg"],
            "description": "NPK nutrition for vegetative growth.",
            "npk_ratio": "19:19:19",
            "dosage_per_acre": "2 kg per acre",
            "target_crops": ["Tomato"],
            "target_diseases": ["Tomato___healthy", "Nitrogen Deficiency"],
        },
    ]

    db = _MemDB({"products": products, "users": [], "crops": [], "disease_reports": []})
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_optional_current_user] = lambda: None

    try:
        client = TestClient(app)
        res = client.get("/api/v1/marketplace/supplies")
        assert res.status_code == 200
        data = res.json()
        assert len(data) == 2

        nursery = next(p for p in data if p["id"] == "nur-1")
        assert nursery["image_url"] == "/products/lemon_plant_kagzi.jpg"
        assert "Trusted by thousands" not in nursery["description"]
        assert nursery["is_subscription_eligible"] is False
        assert nursery["original_price"] > nursery["price"]
        assert any(s["label"] == "Dispatch Form" for s in nursery["specifications"])
        assert nursery["ai_guidance"]["recommended"] is False

        fert = next(p for p in data if p["id"] == "bad-img-1")
        assert fert["image_url"] == "/products/valid_npk.jpg"
        assert fert["images"] == ["/products/valid_npk.jpg"]
        assert fert["is_subscription_eligible"] is True
        assert any(s["label"] == "Nutrient Analysis" and s["value"] == "19:19:19" for s in fert["specifications"])
        issues_spec = next((s["value"] for s in fert["specifications"] if s["label"] == "Target Issues"), "")
        assert "healthy" not in issues_spec.lower()
        assert "Nitrogen Deficiency" in issues_spec
    finally:
        app.dependency_overrides.clear()


def test_ai_guidance_activates_only_on_matching_farmer_crop_or_scan():
    prod = {
        "id": "pest-tomato-1",
        "name": "Copper Oxychloride",
        "category": "Fungicide",
        "price": 320.0,
        "stock_quantity": 12,
        "target_crops": ["Tomato"],
        "target_diseases": ["Tomato Early Blight"],
    }
    farmer = _user("far-ai-1")
    db = _MemDB(
        {
            "products": [prod],
            "users": [],
            "crops": [{"user_id": "far-ai-1", "crop_name": "Tomato", "is_active": True}],
            "disease_reports": [{"user_id": "far-ai-1", "crop_name": "Tomato", "disease_name": "Tomato Early Blight"}],
        }
    )
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_optional_current_user] = lambda: farmer

    try:
        client = TestClient(app)
        res = client.get("/api/v1/marketplace/supplies")
        assert res.status_code == 200
        item = res.json()[0]
        assert item["ai_guidance"]["recommended"] is True
        assert "Tomato" in item["ai_guidance"]["explanation"]
        assert "limitations" in item["ai_guidance"] and len(item["ai_guidance"]["limitations"]) > 10
    finally:
        app.dependency_overrides.clear()


def test_supply_detail_and_verified_purchase_review():
    prod = {
        "id": "seed-ragi-1",
        "name": "Finger Millet (Ragi) MR-6 Seeds",
        "category": "Seeds",
        "price": 140.0,
        "stock_quantity": 40,
        "germination_rate": "85%",
    }
    db = _MemDB(
        {
            "products": [prod],
            "reviews": [{"product_id": "seed-ragi-1", "user_name": "Ramesh", "rating": 5, "comment": "Uniform germination", "verified_purchase": True}],
            "orders": [{"id": "ord-1", "user_id": "far-rev-1", "status": "delivered", "items": [{"id": "seed-ragi-1"}]}],
        }
    )
    farmer = _user("far-rev-1")
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_optional_current_user] = lambda: farmer
    app.dependency_overrides[get_current_user] = lambda: farmer

    try:
        client = TestClient(app)
        detail = client.get("/api/v1/marketplace/supplies/seed-ragi-1")
        assert detail.status_code == 200
        body = detail.json()
        assert body["id"] == "seed-ragi-1"
        assert len(body["reviews"]) == 1
        assert any(s["label"] == "Tested Germination" and s["value"] == "85%" for s in body["specifications"])

        post_rev = client.post(
            "/api/v1/marketplace/products/seed-ragi-1/reviews",
            json={"rating": 4, "comment": "Good seed vigor"},
        )
        assert post_rev.status_code == 200
        assert post_rev.json()["verified_purchase"] is True
    finally:
        app.dependency_overrides.clear()


def test_shipping_serviceability_validation_and_nursery_zone():
    db = _MemDB(
        {
            "delivery_settings": [{"free_delivery_threshold": 999.0, "standard_delivery_fee": 40.0}],
            "delivery_partners": [{"is_verified": True, "service_areas": ["560001", "560"]}],
        }
    )
    app.dependency_overrides[get_mongo_db] = lambda: db

    try:
        client = TestClient(app)

        bad = client.get("/api/v1/shipping/serviceability?pincode=0123")
        assert bad.status_code == 400

        blr_nursery = client.get("/api/v1/shipping/serviceability?pincode=560001&subtotal=320&category=Nursery")
        assert blr_nursery.status_code == 200
        assert blr_nursery.json()["serviceable"] is True
        assert blr_nursery.json()["estimated_delivery_from"]
        assert blr_nursery.json()["delivery_fee"] >= 0

        del_nursery = client.get("/api/v1/shipping/serviceability?pincode=110001&subtotal=320&category=Nursery")
        assert del_nursery.status_code == 200
        assert del_nursery.json()["serviceable"] is False
        assert "Nursery" in del_nursery.json()["reason"] or "nursery" in del_nursery.json()["reason"].lower()

        del_seeds = client.get("/api/v1/shipping/serviceability?pincode=110001&subtotal=1200&category=Seeds")
        assert del_seeds.status_code == 200
        assert del_seeds.json()["serviceable"] is True
    finally:
        app.dependency_overrides.clear()
