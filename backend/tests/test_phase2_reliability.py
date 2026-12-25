from datetime import datetime, timedelta, timezone
from io import BytesIO
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from bson import ObjectId
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse


def _user(user_id: str, role: UserRole = UserRole.FARMER) -> UserResponse:
    return UserResponse(
        id=user_id,
        name="Test Actor",
        email=f"{user_id}@dragri.ai",
        role=role,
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
            col.insert_one = AsyncMock(return_value=MagicMock(inserted_id=str(ObjectId())))
            col.update_one = AsyncMock(return_value=MagicMock(matched_count=1, modified_count=1))
            col.update_many = AsyncMock(return_value=MagicMock(matched_count=1, modified_count=1))
            col.delete_one = AsyncMock(return_value=MagicMock(deleted_count=1))
            col.count_documents = AsyncMock(return_value=0)
            col.find.return_value = _cursor([])
            self._cols[name] = col
        return self._cols[name]


def test_bug07_predict_idempotency_normalizes_labels_and_blocks_high_confidence_unknowns():
    client = TestClient(app)
    db = _MemDB()
    farmer = _user("f-scan-1", UserRole.FARMER)
    db["users"].find_one = AsyncMock(return_value={"id": "f-scan-1", "scan_count": 0, "tier": "free"})

    stored_reports = []

    async def find_report(query, *args, **kwargs):
        for r in stored_reports:
            if query.get("idempotency_key") and r.get("idempotency_key") == query["idempotency_key"]:
                return r
            if query.get("_id") and str(r.get("_id")) == str(query["_id"]):
                return r
        return None

    async def insert_report(doc):
        d = dict(doc)
        oid = ObjectId()
        d["_id"] = oid
        d["id"] = str(oid)
        stored_reports.append(d)
        return MagicMock(inserted_id=oid)

    db["disease_reports"].find_one = AsyncMock(side_effect=find_report)
    db["disease_reports"].insert_one = AsyncMock(side_effect=insert_report)

    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer

    fake_png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 100
    try:
        # 1. Raw PlantVillage label normalized cleanly & idempotent repeat reuses report without 2nd inference
        mock_pred = {
            "status": "success",
            "crop": {"name": "Tomato"},
            "diagnosis": {"disease_name": "Tomato___Early_blight", "confidence": 89.4, "severity": "Moderate"},
            "_provider": "TestML",
        }
        with patch("app.api.routes.predict.predict_image", return_value=mock_pred) as pred_mock:
            r1 = client.post(
                "/api/v1/ml/predict",
                data={"idempotency_key": "idem-scan-xyz"},
                files={"file": ("leaf.png", BytesIO(fake_png), "image/png")},
            )
            r2 = client.post(
                "/api/v1/ml/predict",
                data={"idempotency_key": "idem-scan-xyz"},
                files={"file": ("leaf.png", BytesIO(fake_png), "image/png")},
            )
            assert r1.status_code == 201
            assert r2.status_code == 201
            assert r1.json()["crop_name"] == "Tomato"
            assert r1.json()["disease_name"] == "Early Blight"
            assert r1.json()["id"] == r2.json()["id"]
            assert pred_mock.call_count == 1

        # 2. Contradictory Unknown disease with 92% confidence must NOT remain high-confidence
        bad_unknown_pred = {
            "status": "success",
            "crop": {"name": "Tomato"},
            "diagnosis": {"disease_name": "Unknown", "confidence": 92.0, "severity": "Moderate"},
            "_provider": "TestML",
        }
        with patch("app.api.routes.predict.predict_image", return_value=bad_unknown_pred):
            r3 = client.post(
                "/api/v1/ml/predict",
                data={"idempotency_key": "idem-scan-unknown"},
                files={"file": ("blurry.png", BytesIO(fake_png), "image/png")},
            )
            assert r3.status_code == 201
            body = r3.json()
            assert body["is_uncertain"] is True
            assert body["confidence_score"] is None
    finally:
        app.dependency_overrides.clear()


def test_fr03_agronomist_access_and_legacy_report_normalization():
    client = TestClient(app)
    db = _MemDB()
    oid = ObjectId()
    rid = str(oid)
    legacy_doc = {
        "_id": oid,
        "id": rid,
        "user_id": "farmer-10",
        "image_url": "https://res.cloudinary.com/demo/image/upload/leaf.jpg",
        "crop_name": "Crop Plant (Verification Recommended)",
        "disease_name": "Tomato___Late_blight",
        "confidence_score": 88.0,
        "diagnostic_status": "preliminary",
        "created_at": datetime.now(timezone.utc),
    }

    async def find_report(query, *args, **kwargs):
        if query.get("_id") == oid:
            if query.get("user_id") and query["user_id"] != "farmer-10":
                return None
            return dict(legacy_doc)
        return None

    db["disease_reports"].find_one = AsyncMock(side_effect=find_report)
    db["disease_reports"].find.return_value = _cursor([dict(legacy_doc)])

    expert = _user("exp-77", UserRole.AGRONOMY_EXPERT)
    other_farmer = _user("farmer-99", UserRole.FARMER)
    admin = _user("adm-1", UserRole.ADMIN)

    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        # Unrelated farmer blocked
        app.dependency_overrides[get_current_user] = lambda: other_farmer
        assert client.get(f"/api/v1/reports/{rid}").status_code == 404

        # Unlinked agronomist blocked
        app.dependency_overrides[get_current_user] = lambda: expert
        db["consultations"].find_one = AsyncMock(return_value=None)
        assert client.get(f"/api/v1/reports/{rid}").status_code == 404

        # Linked agronomist via active consultation succeeds & receives normalized label
        db["consultations"].find_one = AsyncMock(return_value={"id": "c-1", "expert_id": "exp-77", "farmer_id": "farmer-10"})
        res = client.get(f"/api/v1/reports/{rid}")
        assert res.status_code == 200
        assert res.json()["disease_name"] == "Late Blight"

        # Non-admin cannot run normalize-legacy
        assert client.post("/api/v1/reports/normalize-legacy").status_code == 403

        # Admin runs non-destructive legacy label hygiene
        app.dependency_overrides[get_current_user] = lambda: admin
        norm = client.post("/api/v1/reports/normalize-legacy")
        assert norm.status_code == 200
        assert norm.json()["updated"] == 1
    finally:
        app.dependency_overrides.clear()


def test_fr04_crop_lifecycle_validation_and_overdue_harvest_closure():
    client = TestClient(app)
    db = _MemDB()
    farmer = _user("farmer-crops", UserRole.FARMER)
    farm_doc = {"id": "plot-1", "user_id": "farmer-crops", "name": "South Plot", "area_acres": 2.5}
    crops_store = [
        {
            "id": "crop-overdue",
            "farm_id": "plot-1",
            "user_id": "farmer-crops",
            "crop_name": "Maize",
            "crop_stage": "Seedling",
            "planting_date": datetime(2026, 7, 1, tzinfo=timezone.utc),
            "expected_harvest_date": datetime(2026, 11, 19, tzinfo=timezone.utc),
            "area_acres": 1.5,
            "is_active": True,
            "images": [],
            "created_at": datetime(2026, 7, 1, tzinfo=timezone.utc),
        }
    ]

    db["farm_plots"].find_one = AsyncMock(return_value=farm_doc)

    async def find_crop(query, *args, **kwargs):
        for c in crops_store:
            if c["id"] == query.get("id") and (not query.get("user_id") or c["user_id"] == query["user_id"]):
                return c
        return None

    async def update_crop_doc(query, update):
        for c in crops_store:
            if c["id"] == query.get("id"):
                c.update(update.get("$set", {}))
                return MagicMock(matched_count=1, modified_count=1)
        return MagicMock(matched_count=0, modified_count=0)

    db["crops"].find_one = AsyncMock(side_effect=find_crop)
    db["crops"].update_one = AsyncMock(side_effect=update_crop_doc)
    db["crops"].find.side_effect = lambda *a, **kw: _cursor(crops_store)

    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer
    try:
        # 1. Impossible date order rejected
        bad_dates = client.post(
            "/api/v1/crops",
            json={
                "farm_id": "plot-1",
                "crop_name": "Tomato",
                "planting_date": "2026-10-15",
                "expected_harvest_date": "2026-09-01",
                "area_acres": 0.5,
            },
        )
        assert bad_dates.status_code == 400

        # 2. Exceeding plot capacity (1.5 already active + 1.5 > 2.5 ac) rejected
        over_acres = client.post(
            "/api/v1/crops",
            json={
                "farm_id": "plot-1",
                "crop_name": "Tomato",
                "planting_date": "2026-10-15",
                "expected_harvest_date": "2027-01-15",
                "area_acres": 1.5,
            },
        )
        assert over_acres.status_code == 400

        # 3. Overdue harvest flagged on listing & closed cleanly via close-harvest
        listed = client.get("/api/v1/crops").json()
        assert listed[0]["is_harvest_overdue"] is True
        assert listed[0]["needs_stage_reconciliation"] is True

        closed = client.post("/api/v1/crops/crop-overdue/close-harvest")
        assert closed.status_code == 200
        assert closed.json()["crop_stage"] == "Post-Harvest"
        assert closed.json()["is_active"] is False
        assert closed.json()["is_harvest_overdue"] is False
    finally:
        app.dependency_overrides.clear()


def test_bug04_bug05_fr09_delivery_scope_blocker_and_checkout_address_validation():
    client = TestClient(app)
    db = _MemDB()
    admin = _user("adm-del", UserRole.ADMIN)
    farmer = _user("far-del", UserRole.FARMER)

    orders_rows = [
        {"id": "o1", "order_ref": "ORD-1", "user_id": "far-del", "items": [{"id": "p1", "quantity": 1}], "total_amount": 500, "payment_method": "cod", "status": "completed", "delivery_status": "Order Placed", "shipping_address": "Mandya"},
        {"id": "o2", "order_ref": "SUB-1", "order_type": "subscription", "user_id": "far-del", "items": [{"id": "sub_monthly", "quantity": 1}], "total_amount": 99, "status": "completed"},
    ]
    partners_rows = [
        {"id": "dp-1", "user_id": "dp-u1", "is_online": False, "is_verified": True, "is_suspended": False, "max_capacity": 8},
    ]
    dp_users = [
        {"id": "dp-u1", "name": "Ravi Driver", "role": "DELIVERY_PARTNER", "is_active": True},
        {"id": "far-del", "name": "Kumar", "role": "FARMER"},
    ]

    db["orders"].count_documents = AsyncMock(return_value=2)
    db["orders"].find.return_value = _cursor(orders_rows)
    db["orders"].find_one = AsyncMock(return_value=orders_rows[0])
    db["delivery_partners"].find.return_value = _cursor(partners_rows)
    db["users"].find.return_value = _cursor(dp_users)
    db["products"].find_one = AsyncMock(return_value={"id": "p1", "name": "Neem Oil", "price": 200.0, "stock_quantity": 10})

    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        app.dependency_overrides[get_current_user] = lambda: admin
        m = client.get("/api/v1/admin/delivery/metrics").json()
        assert m["raw_platform_orders"] == 2
        assert m["total_orders"] == 1
        assert m["excluded_digital_orders"] == 1

        elig = client.get("/api/v1/admin/delivery/eligible-partners/o1").json()
        assert elig["dispatch_blocker"] == "all_partners_offline"
        assert "offline" in elig["dispatch_blocker_message"].lower()

        app.dependency_overrides[get_current_user] = lambda: farmer
        bad_pin = client.post(
            "/api/v1/payments/create-checkout-session",
            json={
                "items": [{"id": "p1", "name": "Neem Oil", "price": 200.0, "quantity": 1}],
                "payment_method": "cod",
                "shipping_address": "Main Road, Doddaballapura",
                "pincode": "123",
            },
        )
        assert bad_pin.status_code == 400
    finally:
        app.dependency_overrides.clear()


def test_my_farm_plot_validation_and_crop_query_filters():
    client = TestClient(app)
    db = _MemDB()
    farmer = _user("far-myfarm", UserRole.FARMER)

    farms_store = []
    crops_store = [
        {
            "id": "c-rice",
            "user_id": "far-myfarm",
            "farm_id": "plot-1",
            "crop_name": "Paddy",
            "variety": "Pusa Basmati",
            "crop_stage": "Flowering",
            "area_acres": 2.0,
            "is_active": True,
        },
        {
            "id": "c-ragi",
            "user_id": "far-myfarm",
            "farm_id": "plot-1",
            "crop_name": "Ragi",
            "variety": "GPU-28",
            "crop_stage": "Vegetative",
            "area_acres": 1.0,
            "is_active": True,
        },
    ]

    async def insert_farm(doc):
        farms_store.append(dict(doc))
        return MagicMock(inserted_id=doc["id"])

    db["farm_plots"].insert_one = AsyncMock(side_effect=insert_farm)
    db["crops"].find.side_effect = lambda *a, **kw: _cursor(crops_store)

    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer
    try:
        # 1. Non-positive acreage rejected
        bad_area = client.post("/api/v1/farms", json={"name": "Zero Plot", "area_acres": 0})
        assert bad_area.status_code == 400

        # 2. Out-of-bounds GPS latitude rejected
        bad_gps = client.post(
            "/api/v1/farms",
            json={"name": "Bad GPS", "area_acres": 2.0, "latitude": 120.5, "longitude": 77.5},
        )
        assert bad_gps.status_code == 400

        # 3. Under-3 vertex polygon rejected
        bad_poly = client.post(
            "/api/v1/farms",
            json={"name": "Short Poly", "area_acres": 2.0, "boundary_points": [[12.5, 76.5], [12.6, 76.6]]},
        )
        assert bad_poly.status_code == 400

        # 4. Valid plot normalizes status casing cleanly
        good_plot = client.post(
            "/api/v1/farms",
            json={"name": "Mandya Plot", "area_acres": 3.5, "status": "fallow", "latitude": 12.52, "longitude": 76.89},
        )
        assert good_plot.status_code == 201
        assert good_plot.json()["status"] == "Fallow"

        # 5. Crop search (?q=basmati) and stage (?stage=Vegetative) filter without breaking unfiltered GET
        all_crops = client.get("/api/v1/crops").json()
        assert len(all_crops) == 2

        by_search = client.get("/api/v1/crops?q=basmati").json()
        assert [c["id"] for c in by_search] == ["c-rice"]

        by_stage = client.get("/api/v1/crops?stage=Vegetative").json()
        assert [c["id"] for c in by_stage] == ["c-ragi"]
    finally:
        app.dependency_overrides.clear()
