from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock

from bson import ObjectId
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.api.routes.reports import _normalize_report_for_display
from app.api.routes.weather import compute_agricultural_summary
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse
from app.services.forecasting import forecasting_service


def _user(uid: str = "farmer-v2", role: UserRole = UserRole.FARMER) -> UserResponse:
    return UserResponse(
        id=uid,
        name="Basavaraj V2",
        email=f"{uid}@dragri.ai",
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


class _MockDB:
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


def test_ai03_no_scan_frequency_penalty_and_bounded_cohort():
    client = TestClient(app)
    db = _MockDB()
    farmer = _user("farmer-frequent", UserRole.FARMER)

    farms = [{"id": "f1", "user_id": farmer.id, "area_acres": 3.0, "soil_type": "Red", "water_source": "Drip"}]
    crops = [{"id": "c1", "user_id": farmer.id, "crop_name": "Tomato"}]
    healthy_reports = [
        {
            "id": f"r-{i}",
            "user_id": farmer.id,
            "disease_name": "Healthy",
            "severity": "Low",
            "is_uncertain": False,
            "created_at": datetime.now(timezone.utc) - timedelta(days=i),
        }
        for i in range(18)
    ]

    db["farm_plots"].find.return_value = _cursor(farms)
    db["crops"].find.return_value = _cursor(crops)
    db["disease_reports"].find.return_value = _cursor(healthy_reports)
    db["disease_reports"].count_documents = AsyncMock(return_value=len(healthy_reports))
    db["organizations"].find_one = AsyncMock(return_value={"id": "org-1", "name": "AgriInsure", "api_key": "ins-key-v2"})

    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer
    try:
        hs_resp = client.get("/api/v1/health-score")
        assert hs_resp.status_code == 200
        hs_data = hs_resp.json()
        # 700 base + 50 plot + 30 telemetry + 50 crops + 20 proactive monitoring = 850 (zero scan penalty!)
        assert hs_data["score"] == 850
        assert hs_data["cohort_scope"] == "last_20_reports"
        assert hs_data["sample_count"] == 18
        assert not any("High frequency of disease scans" in d for d in hs_data["details"])

        dossier_resp = client.get("/api/v1/finance/dossier")
        assert dossier_resp.status_code == 200
        ddata = dossier_resp.json()
        assert ddata["health_score"] == 820
        assert not any("High frequency of disease scans" in d for d in ddata["factors"])

        b2b_resp = client.get(
            f"/api/v1/b2b/insurance/score/{farmer.id}",
            headers={"x-api-key": "ins-key-v2"},
        )
        assert b2b_resp.status_code == 200
        assert b2b_resp.json()["health_score"] == 850
    finally:
        app.dependency_overrides.clear()


def test_ai01_legacy_likely_normalization_and_ai02_share_revoke_ratelimit():
    normalized = _normalize_report_for_display({
        "crop_name": "Tomato",
        "disease_name": "Early Blight",
        "severity": "Likely",
        "diagnostic_status": "Likely",
        "confidence_score": 82.0,
        "is_uncertain": False,
    })
    assert "likely" not in str(normalized["severity"]).lower()
    assert normalized["severity"] == "Medium"
    assert normalized["diagnostic_status"] == "preliminary"

    client = TestClient(app)
    db = _MockDB()
    rid = str(ObjectId())
    farmer = _user("farmer-share-rl", UserRole.FARMER)
    report_doc = {
        "_id": ObjectId(rid),
        "id": rid,
        "user_id": farmer.id,
        "scan_id": "SCAN-V2-SHARE",
        "image_url": "https://res.cloudinary.com/demo/image/upload/leaf.jpg",
        "crop_name": "Tomato",
        "disease_name": "Early Blight",
        "is_public": True,
        "share_consent": True,
        "share_token": "tok123",
    }
    db["disease_reports"].find_one = AsyncMock(return_value=report_doc)
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer
    try:
        # Revoke share consent via DELETE endpoint
        rev = client.delete(f"/api/v1/reports/{rid}/share")
        assert rev.status_code == 200
        assert rev.json()["revoked"] is True

        # Public route rejects revoked report
        report_doc["is_public"] = False
        report_doc["share_consent"] = False
        pub = client.get(f"/api/v1/reports/public/{rid}")
        assert pub.status_code == 403

        # Share rate limit triggers 429 on burst (> 10 within 60s)
        statuses = []
        for _ in range(11):
            r = client.post(f"/api/v1/reports/{rid}/share", json={"is_public": True, "expires_in_days": 7})
            statuses.append(r.status_code)
        assert statuses[:10] == [200] * 10
        assert statuses[10] == 429
    finally:
        app.dependency_overrides.clear()


def test_farm01_ist_overdue_vs_today_mutual_exclusion():
    client = TestClient(app)
    db = _MockDB()
    farmer = _user("farmer-tasks-v2", UserRole.FARMER)

    ist = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist)
    yesterday_dt = (now_ist.replace(hour=12, minute=0, second=0, microsecond=0) - timedelta(days=1)).astimezone(timezone.utc)
    today_dt = now_ist.replace(hour=14, minute=0, second=0, microsecond=0).astimezone(timezone.utc)

    tasks_store = [
        {
            "id": "tk-overdue",
            "crop_id": "c1",
            "user_id": farmer.id,
            "task_type": "Spray",
            "title": "Yesterday Neem Spray",
            "scheduled_date": yesterday_dt,
            "is_completed": False,
            "ai_adjusted": False,
        },
        {
            "id": "tk-today",
            "crop_id": "c1",
            "user_id": farmer.id,
            "task_type": "Irrigation",
            "title": "Afternoon Drip Irrigation",
            "scheduled_date": today_dt,
            "is_completed": False,
            "ai_adjusted": False,
        },
    ]
    db["crop_tasks"].find.return_value = _cursor(tasks_store)

    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer
    try:
        ov_resp = client.get("/api/v1/calendar/tasks?status_filter=overdue")
        td_resp = client.get("/api/v1/calendar/tasks?status_filter=today")
        assert ov_resp.status_code == 200
        assert td_resp.status_code == 200
        ov_ids = {t["id"] for t in ov_resp.json()}
        td_ids = {t["id"] for t in td_resp.json()}
        assert ov_ids == {"tk-overdue"}
        assert td_ids == {"tk-today"}
        assert ov_ids.isdisjoint(td_ids)
        assert ov_resp.json()[0]["due_bucket"] == "overdue"
        assert td_resp.json()[0]["due_bucket"] == "today"
    finally:
        app.dependency_overrides.clear()


def test_fin01_minor_unit_precision_and_duplicate_review():
    client = TestClient(app)
    db = _MockDB()
    farmer = _user("farmer-fin-v2", UserRole.FARMER)
    now_dt = datetime.now(timezone.utc)

    expenses_store = [
        {"id": "e1", "user_id": farmer.id, "category": "Seeds", "amount": 33.33, "date": now_dt},
        {"id": "e2", "user_id": farmer.id, "category": "Seeds", "amount": 33.33, "date": now_dt},
        {"id": "e3", "user_id": farmer.id, "category": "Labor", "amount": 0.1 + 0.2, "date": now_dt},
    ]
    revenues_store = [
        {"id": "rv1", "user_id": farmer.id, "source": "Tomato", "crop_name": "Tomato", "amount": 100.0, "date": now_dt},
    ]
    db["expenses"].find.return_value = _cursor(expenses_store)
    db["revenues"].find.return_value = _cursor(revenues_store)

    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer
    try:
        sum_resp = client.get("/api/v1/finance/summary")
        assert sum_resp.status_code == 200
        s = sum_resp.json()
        assert s["total_expenses"] == 66.96
        assert s["net_profit"] == 33.04

        dup_resp = client.get("/api/v1/finance/duplicates")
        assert dup_resp.status_code == 200
        dups = dup_resp.json()["duplicate_groups"]
        assert len(dups) == 1
        assert dups[0]["entry_type"] == "Expense"
        assert len(dups[0]["entries"]) == 2

        keep_resp = client.post(
            "/api/v1/finance/duplicates/resolve",
            json={"entry_type": "Expense", "action": "keep_both", "entry_ids": ["e1", "e2"]},
        )
        assert keep_resp.status_code == 200
        assert keep_resp.json()["status"] == "kept"

        del_resp = client.post(
            "/api/v1/finance/duplicates/resolve",
            json={"entry_type": "Expense", "action": "delete_duplicate", "entry_id": "e2"},
        )
        assert del_resp.status_code == 200
        assert del_resp.json()["status"] == "deleted"
    finally:
        app.dependency_overrides.clear()


def test_data01_and_data02_weather_advisory_and_recorded_date_guard(monkeypatch):
    # DATA-01: compute_agricultural_summary generates aligned advisory + metadata
    summary = compute_agricultural_summary({
        "current": {"temperature_2m": 26, "relative_humidity_2m": 60, "wind_speed_10m": 8, "precipitation": 0},
        "hourly": {
            "time": ["2026-12-25T06:00", "2026-12-25T07:00", "2026-12-25T08:00"],
            "precipitation_probability": [5, 10, 10],
            "wind_speed_10m": [6, 7, 8],
            "temperature_2m": [22, 24, 26],
        },
        "daily": {"precipitation_probability_max": [10], "uv_index_max": [5]},
    })
    assert summary["best_spray_window"] == "06:00 - 09:00"
    assert "06:00 - 09:00" in summary["spray_advisory"]
    assert summary["computed_at"]
    assert "label" in summary["product_label_limitation"].lower()

    # DATA-02: Yesterday's price record must never be tagged live even when API key is configured
    import asyncio
    db = _MockDB()
    ist = timezone(timedelta(hours=5, minutes=30))
    yesterday_str = (datetime.now(ist) - timedelta(days=1)).strftime("%Y-%m-%d")
    db["market_prices"].find.return_value = _cursor([
        {
            "state": "Karnataka",
            "district": "Bengaluru",
            "market": "KR Market",
            "commodity": "Tomato",
            "variety": "Local",
            "grade": "FAQ",
            "min_price": 1800,
            "max_price": 2400,
            "modal_price": 2100,
            "unit": "Quintal",
            "date": yesterday_str,
            "source": "data.gov.in Agmarknet Live API",
        }
    ])
    db["sync_metadata"].find_one = AsyncMock(return_value={"id": "agmarknet_sync", "last_successful_sync_at": "2026-12-24T09:00:00Z"})

    monkeypatch.setattr("app.services.forecasting.settings.DATA_GOV_API_KEY", "test-key", raising=False)
    res = asyncio.run(forecasting_service.get_latest_market_rates(state="Karnataka", commodity="Tomato", db=db))
    assert res["rates"][0]["price_status"] == "recorded"
    assert res["summary"]["live_data_available"] is False


def test_ops04_duplicate_refund_blocked_and_role01_farmer_forbidden():
    client = TestClient(app)
    db = _MockDB()
    admin = _user("adm-v2", UserRole.ADMIN)
    farmer = _user("farm-v2", UserRole.FARMER)

    already_refunded = {
        "id": "ord-ref-1",
        "order_ref": "ORD-REF-1",
        "status": "refunded",
        "payment_status": "refunded",
        "total_amount": 500.0,
        "refunded_amount": 500.0,
    }
    db["orders"].find_one = AsyncMock(return_value=already_refunded)

    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        # Admin refunding already-refunded order is blocked
        app.dependency_overrides[get_current_user] = lambda: admin
        r_dup = client.post("/api/v1/admin/orders/ORD-REF-1/refund", json={"reason": "Retry"})
        assert r_dup.status_code == 400

        # ROLE-01: Farmer denied admin endpoints cleanly with 403
        app.dependency_overrides[get_current_user] = lambda: farmer
        r_adm = client.get("/api/v1/admin/orders")
        r_deliv = client.get("/api/v1/admin/delivery/metrics")
        assert r_adm.status_code == 403
        assert r_deliv.status_code == 403
    finally:
        app.dependency_overrides.clear()
