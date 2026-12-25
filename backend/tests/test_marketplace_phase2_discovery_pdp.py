from datetime import datetime, timezone
import io
from unittest.mock import AsyncMock, MagicMock

from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user, get_optional_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse


def _user(uid: str, role: UserRole = UserRole.FARMER) -> UserResponse:
    return UserResponse(
        id=uid,
        name="Farmer Kumar",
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


class _Phase2DB:
    def __init__(self, initial=None):
        self._cols = {}
        self.store = {k: list(v) for k, v in (initial or {}).items()}

    def _col(self, name: str):
        if name not in self.store:
            self.store[name] = []
        rows = self.store[name]
        col = MagicMock()
        col.find_one = AsyncMock(return_value=rows[0] if rows else None)
        col.insert_one = AsyncMock(return_value=MagicMock(inserted_id="oid-1"))
        col.update_one = AsyncMock(return_value=MagicMock(matched_count=1))
        col.find = MagicMock(side_effect=lambda q=None, *a, **kw: _cursor(rows))
        agg = MagicMock()
        agg.to_list = AsyncMock(return_value=[])
        col.aggregate.return_value = agg
        return col

    def __getitem__(self, name: str):
        if name not in self._cols:
            self._cols[name] = self._col(name)
        return self._cols[name]


def test_phase2_faceted_filtering_pagination_and_moderation_hide():
    products = [
        {
            "id": "p1",
            "name": "Tomato Arka Samrat Seeds",
            "category": "Seeds",
            "brand": "IIHR Seeds",
            "price": 180.0,
            "stock_quantity": 25,
            "average_rating": 4.8,
            "review_count": 12,
            "is_organic": False,
            "target_crops": ["Tomato"],
            "moderation_status": "approved",
        },
        {
            "id": "p2",
            "name": "Organic Vermicompost Gold",
            "category": "Organic Fertilizer",
            "brand": "GreenEarth",
            "price": 350.0,
            "stock_quantity": 10,
            "average_rating": 4.2,
            "review_count": 5,
            "is_organic": True,
            "target_crops": ["Tomato", "Chilli"],
            "moderation_status": "approved",
        },
        {
            "id": "p3-unapproved",
            "name": "Pending Seller Pesticide",
            "category": "Pesticide",
            "price": 500.0,
            "stock_quantity": 10,
            "moderation_status": "pending",
        },
    ]
    db = _Phase2DB({"products": products, "users": [], "crops": [], "disease_reports": []})
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_optional_current_user] = lambda: None

    try:
        client = TestClient(app)

        # Unapproved items must NEVER appear in public storefront
        res_all = client.get("/api/v1/marketplace/supplies")
        assert res_all.status_code == 200
        ids = [p["id"] for p in res_all.json()]
        assert "p3-unapproved" not in ids
        assert len(ids) == 2

        # Paginated + faceted response
        res_pag = client.get("/api/v1/marketplace/supplies?paginated=true&organic_only=true&min_rating=4&limit=1")
        assert res_pag.status_code == 200
        body = res_pag.json()
        assert body["total"] == 1
        assert body["items"][0]["id"] == "p2"
        assert "GreenEarth" in body["facets"]["brands"]

        # Popularity sort & offers business config response
        res_pop = client.get("/api/v1/marketplace/supplies?sort=popularity")
        assert res_pop.status_code == 200
        assert res_pop.json()[0]["id"] == "p1"

        res_offers = client.get("/api/v1/marketplace/offers")
        assert res_offers.status_code == 200
        offers_body = res_offers.json()
        assert "coupons" in offers_body
        assert offers_body["delivery_offer"]["free_delivery_configured"] is True
        assert offers_body["delivery_offer"]["free_delivery_above"] == 999.0

        # Autocomplete suggestions
        auto = client.get("/api/v1/marketplace/autocomplete?q=Tomato")
        assert auto.status_code == 200
        labels = [s["label"] for s in auto.json()["suggestions"]]
        assert "Tomato Arka Samrat Seeds" in labels
        assert "Tomato" in labels
    finally:
        app.dependency_overrides.clear()


def test_phase2_recommendations_pdp_variants_and_image_upload():
    products = [
        {
            "id": "seed-tom",
            "name": "Tomato Seeds Pack",
            "category": "Seeds",
            "price": 150.0,
            "stock_quantity": 20,
            "target_crops": ["Tomato"],
            "variants": [
                {"variant_id": "10g", "label": "10g", "price": 150.0, "stock_quantity": 20},
                {"variant_id": "50g", "label": "50g", "price": 620.0, "stock_quantity": 8},
            ],
        },
        {
            "id": "bio-fert",
            "name": "Trichoderma Bio Enricher",
            "category": "Bio Fertilizer",
            "price": 240.0,
            "stock_quantity": 14,
            "target_crops": ["Tomato"],
        },
    ]
    farmer = _user("far-rec")
    db = _Phase2DB(
        {
            "products": products,
            "users": [],
            "crops": [{"user_id": "far-rec", "crop_name": "Tomato", "is_active": True}],
            "disease_reports": [],
            "orders": [],
        }
    )
    db["products"].find_one = AsyncMock(return_value=products[0])

    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_optional_current_user] = lambda: farmer
    app.dependency_overrides[get_current_user] = lambda: farmer

    try:
        client = TestClient(app)

        detail = client.get("/api/v1/marketplace/supplies/seed-tom")
        assert detail.status_code == 200
        assert len(detail.json()["variants"]) == 2
        assert detail.json()["ai_guidance"]["recommended"] is True

        rec = client.get("/api/v1/marketplace/recommendations?product_id=seed-tom")
        assert rec.status_code == 200
        rb = rec.json()
        assert len(rb["based_on_crops"]) >= 1
        assert len(rb["frequently_bought_together"]) >= 1
        assert rb["frequently_bought_together"][0]["id"] == "bio-fert"

        # Upload image validation rejects non-image MIME
        bad_up = client.post(
            "/api/v1/marketplace/upload-image",
            files={"file": ("script.txt", b"hello", "text/plain")},
        )
        assert bad_up.status_code == 400
    finally:
        app.dependency_overrides.clear()
