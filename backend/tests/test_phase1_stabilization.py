from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest
from bson import ObjectId
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse
from app.services.subscription_service import get_user_subscription


def _user(user_id: str = "farmer-p1", role: UserRole = UserRole.FARMER) -> UserResponse:
    return UserResponse(
        id=user_id,
        name="Basavaraj",
        email=f"{user_id}@dragri.ai",
        role=role,
        created_at=datetime.now(timezone.utc),
    )


def _mock_cursor(rows):
    cur = MagicMock()
    cur.sort = MagicMock(return_value=cur)
    cur.skip = MagicMock(return_value=cur)
    cur.limit = MagicMock(return_value=cur)
    cur.to_list = AsyncMock(return_value=list(rows))
    return cur


class _InMemoryDB:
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
            col.find.return_value = _mock_cursor([])
            self._cols[name] = col
        return self._cols[name]


def test_bug01_owner_report_and_share_expiry():
    client = TestClient(app)
    db = _InMemoryDB()
    rid = str(ObjectId())
    owner_doc = {
        "_id": ObjectId(rid),
        "id": rid,
        "user_id": "farmer-p1",
        "scan_id": "SCAN-TEST-01",
        "image_url": "https://res.cloudinary.com/demo/image/upload/leaf.jpg",
        "crop_name": "Tomato",
        "disease_name": "Early Blight",
        "confidence_score": 89.2,
        "severity": "Medium",
        "is_public": False,
        "created_at": datetime.now(timezone.utc),
    }
    db["disease_reports"].find_one = AsyncMock(return_value=owner_doc)

    farmer = _user("farmer-p1", UserRole.FARMER)
    other = _user("farmer-other", UserRole.FARMER)
    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        # Owner gets private report via authenticated endpoint
        app.dependency_overrides[get_current_user] = lambda: farmer
        resp_owner = client.get(f"/api/v1/reports/{rid}")
        assert resp_owner.status_code == 200
        assert resp_owner.json()["disease_name"] == "Early Blight"

        # Enable share with 7-day expiry
        resp_share = client.post(
            f"/api/v1/reports/{rid}/share",
            json={"is_public": True, "include_location": False, "expires_in_days": 7},
        )
        assert resp_share.status_code == 200
        body = resp_share.json()
        assert body["is_public"] is True
        assert body["share_token"]
        assert body["share_expires_at"] is not None

        # Other authenticated user cannot access owner private report directly
        app.dependency_overrides[get_current_user] = lambda: other
        db["disease_reports"].find_one = AsyncMock(return_value=None)
        resp_other = client.get(f"/api/v1/reports/{rid}")
        assert resp_other.status_code == 404

        # Public share rejects expired link with 403
        expired_doc = {
            **owner_doc,
            "is_public": True,
            "share_token": "tok-exp",
            "share_expires_at": datetime.now(timezone.utc) - timedelta(hours=1),
        }
        db["disease_reports"].find_one = AsyncMock(return_value=expired_doc)
        resp_expired = client.get(f"/api/v1/reports/public/{rid}?token=tok-exp")
        assert resp_expired.status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_bug02_bug09_finance_validation_idempotency_edit_and_summary():
    client = TestClient(app)
    db = _InMemoryDB()
    farmer = _user("farmer-fin", UserRole.FARMER)
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer

    stored_expenses = []
    stored_revenues = []

    async def find_expense(query, *args, **kwargs):
        if "idempotency_key" in query:
            for item in stored_expenses:
                if item.get("user_id") == query["user_id"] and item.get("idempotency_key") == query["idempotency_key"]:
                    return item
        if "id" in query:
            for item in stored_expenses:
                if item.get("id") == query["id"] and item.get("user_id") == query["user_id"]:
                    return item
        return None

    async def insert_expense(doc):
        stored_expenses.append(dict(doc))
        return MagicMock(inserted_id=doc["id"])

    async def update_expense(query, update):
        for item in stored_expenses:
            if item.get("id") == query.get("id") and item.get("user_id") == query.get("user_id"):
                item.update(update.get("$set", {}))
                if "$push" in update:
                    for k, v in update["$push"].items():
                        item.setdefault(k, []).append(v)
                return MagicMock(matched_count=1, modified_count=1)
        return MagicMock(matched_count=0, modified_count=0)

    db["expenses"].find_one = AsyncMock(side_effect=find_expense)
    db["expenses"].insert_one = AsyncMock(side_effect=insert_expense)
    db["expenses"].update_one = AsyncMock(side_effect=update_expense)
    db["expenses"].find.side_effect = lambda *a, **kw: _mock_cursor(stored_expenses)
    db["revenues"].find.side_effect = lambda *a, **kw: _mock_cursor(
        stored_revenues
    )
    db["farms"].find.return_value = _mock_cursor([])
    db["crop_cycles"].find.return_value = _mock_cursor([])

    try:
        # Reject negative / zero amount
        bad = client.post(
            "/api/v1/finance/expenses",
            json={"category": "Seeds", "amount": 0, "description": "Zero test"},
        )
        assert bad.status_code == 400

        # Idempotent expense creation prevents duplicate click double-entry
        r1 = client.post(
            "/api/v1/finance/expenses",
            json={
                "category": "Fertilizer",
                "amount": 18086.0,
                "crop_name": "Maize",
                "season": "Monsoon Season",
                "description": "NPK",
                "idempotency_key": "idem-exp-1",
            },
        )
        r2 = client.post(
            "/api/v1/finance/expenses",
            json={
                "category": "Fertilizer",
                "amount": 18086.0,
                "crop_name": "Maize",
                "season": "Monsoon Season",
                "description": "NPK",
                "idempotency_key": "idem-exp-1",
            },
        )
        assert r1.status_code == 200
        assert r2.status_code == 200
        assert r1.json()["id"] == r2.json()["id"]
        assert len(stored_expenses) == 1

        # Add matching revenue entry directly in backing list to test net calculation
        stored_revenues.append(
            {
                "id": "rev-1",
                "user_id": "farmer-fin",
                "crop_name": "Tomato",
                "season": "Monsoon Season",
                "amount": 103629.0,
                "date": datetime.now(timezone.utc),
            }
        )

        # Edit expense & verify audit history recorded
        eid = stored_expenses[0]["id"]
        edit_resp = client.put(
            f"/api/v1/finance/expenses/{eid}",
            json={"amount": 15000.0, "edit_reason": "Corrected bill"},
        )
        assert edit_resp.status_code == 200
        assert len(stored_expenses[0]["edit_history"]) == 1

        # Summary returns canonical net_profit + matching total_expenses/total_expense aliases
        summary = client.get("/api/v1/finance/summary")
        assert summary.status_code == 200
        sdata = summary.json()
        assert sdata["total_revenue"] == 103629.0
        assert sdata["total_expenses"] == 15000.0
        assert sdata["total_expense"] == 15000.0
        assert sdata["net_profit"] == 88629.0

        # Dossier marks figures explicitly as self_reported with disclaimer
        dossier = client.get("/api/v1/finance/dossier")
        assert dossier.status_code == 200
        ddata = dossier.json()
        assert ddata["self_reported"] is True
        assert "self-reported" in ddata["disclaimer"].lower()
    finally:
        app.dependency_overrides.clear()


def test_bug03_schemes_repair_verified_and_approval_filtering():
    client = TestClient(app)
    db = _InMemoryDB()
    schemes_store = [
        {
            "id": "4f7bdadb-old",
            "title": "Pm-Kishan",
            "description": "Old corrupted link",
            "eligibility": "For All",
            "apply_link": "https://pmfby.gov.in/",
            "state": "All",
            "is_approved": True,
            "is_active": True,
        },
        {
            "id": "draft-1",
            "title": "Draft Unapproved Scheme",
            "description": "Internal draft",
            "eligibility": "Draft",
            "apply_link": "https://agricoop.gov.in/",
            "state": "Karnataka",
            "is_approved": False,
            "is_active": True,
        },
    ]

    async def find_one_scheme(query, *args, **kwargs):
        for s in schemes_store:
            if query.get("scheme_code") and s.get("scheme_code") == query["scheme_code"]:
                return s
            if "$or" in query:
                for cond in query["$or"]:
                    if cond.get("scheme_code") and s.get("scheme_code") == cond["scheme_code"]:
                        return s
                    t_cond = cond.get("title")
                    if isinstance(t_cond, dict) and t_cond.get("$regex"):
                        import re

                        if re.search(t_cond["$regex"], s.get("title", ""), re.I):
                            return s
        return None

    async def update_one_scheme(query, update):
        for s in schemes_store:
            if s["id"] == query.get("id"):
                s.update(update.get("$set", {}))
                return MagicMock(matched_count=1, modified_count=1)
        return MagicMock(matched_count=0, modified_count=0)

    async def insert_one_scheme(doc):
        schemes_store.append(dict(doc))
        return MagicMock(inserted_id=doc["id"])

    def find_schemes(query, *args, **kwargs):
        res = []
        for s in schemes_store:
            if query.get("is_approved") == {"$ne": False} and s.get("is_approved") is False:
                continue
            if query.get("is_active") == {"$ne": False} and s.get("is_active") is False:
                continue
            res.append(s)
        return _mock_cursor(res)

    db["schemes"].find_one = AsyncMock(side_effect=find_one_scheme)
    db["schemes"].update_one = AsyncMock(side_effect=update_one_scheme)
    db["schemes"].insert_one = AsyncMock(side_effect=insert_one_scheme)
    db["schemes"].find.side_effect = find_schemes

    admin = _user("admin-1", UserRole.ADMIN)
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: admin
    try:
        repair = client.post("/api/v1/schemes/repair-verified")
        assert repair.status_code == 200
        assert repair.json()["repaired"] >= 1

        pm_kisan = next(s for s in schemes_store if s.get("scheme_code") == "PM_KISAN")
        pmfby = next(s for s in schemes_store if s.get("scheme_code") == "PMFBY")
        assert pm_kisan["apply_link"].startswith("https://pmkisan.gov.in")
        assert pmfby["apply_link"].startswith("https://pmfby.gov.in")
        assert pm_kisan["apply_link"] != pmfby["apply_link"]

        public_list = client.get("/api/v1/schemes/").json()
        assert all(s["id"] != "draft-1" for s in public_list)

        admin_list = client.get("/api/v1/schemes/?include_unapproved=true").json()
        assert any(s["id"] == "draft-1" for s in admin_list)
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_bug06_lifetime_legacy_pro_does_not_fabricate_30_days():
    legacy_pro_user = {
        "id": "u-legacy",
        "email": "shreyas@dragri.ai",
        "tier": "pro",
        "subscription": None,
    }
    sub_status = await get_user_subscription(None, legacy_pro_user)
    assert sub_status.is_premium is True
    assert sub_status.is_lifetime is True
    assert sub_status.days_remaining is None
    assert sub_status.end_date is None
