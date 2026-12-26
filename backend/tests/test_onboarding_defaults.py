import copy
from datetime import datetime, timezone
from unittest.mock import MagicMock

from fastapi.testclient import TestClient
from pymongo.errors import PyMongoError
from starlette.requests import Request

from app.api.dependencies import get_current_user
from app.api.routes.auth import OnboardingRequest, _resolve_cookie_policy
from app.core.config import settings
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import MongoUser, UserRole
from app.models.user import UserResponse


def _make_user_doc(uid="farmer-onb-1", email="onb@farm.in"):
    doc = MongoUser(
        id=uid,
        name="Basavaraj",
        email=email,
        password_hash="hash",
        role=UserRole.FARMER,
        is_onboarded=False,
    ).model_dump()
    doc["_id"] = f"oid-{uid}"
    return doc


def _user_resp(doc):
    return UserResponse(
        id=doc["id"],
        name=doc["name"],
        email=doc["email"],
        role=doc["role"],
        is_onboarded=doc["is_onboarded"],
        created_at=datetime.now(timezone.utc),
    )


def test_skip_does_not_supply_farm_size_or_field_details():
    profile = OnboardingRequest()
    assert profile.farm_size is None
    assert profile.state is None
    assert profile.soil_type is None
    assert profile.irrigation is None
    assert OnboardingRequest(farm_size="0.75").farm_size == "0.75"
    assert OnboardingRequest(farm_size=4).farm_size == "4"


def test_onboarding_idempotency_key_deduplicates_retries_and_tracks_skip_flag():
    user1 = _make_user_doc("farmer-onb-1", "farmer1@farm.in")
    user2 = _make_user_doc("farmer-onb-2", "farmer2@farm.in")
    update_counts = {"calls": 0}

    class _Col:
        def __init__(self, docs=None, count_updates=False):
            self.docs = docs or []
            self.count_updates = count_updates

        async def find_one(self, flt):
            for d in self.docs:
                if all(d.get(k) == v for k, v in flt.items()):
                    return copy.deepcopy(d)
            return None

        async def insert_one(self, doc):
            self.docs.append(copy.deepcopy(doc))
            return MagicMock(inserted_id=doc.get("idempotency_key"))

        async def update_one(self, flt, upd):
            if self.count_updates:
                update_counts["calls"] += 1
            for d in self.docs:
                if all(d.get(k) == v for k, v in flt.items()):
                    if "$set" in upd:
                        d.update(copy.deepcopy(upd["$set"]))
                    return MagicMock(matched_count=1, modified_count=1)
            return MagicMock(matched_count=0, modified_count=0)

    class _DB:
        def __init__(self):
            self.cols = {
                "users": _Col([user1, user2], count_updates=True),
                "onboarding_idempotency": _Col([]),
            }

        def __getitem__(self, name):
            return self.cols.setdefault(name, _Col())

    db = _DB()
    active_user = {"doc": user1}
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: _user_resp(active_user["doc"])
    client = TestClient(app)

    try:
        payload = {
            "location": "Doddbelavangalla, Karnataka",
            "state": "Karnataka",
            "crops": ["Ragi"],
            "farm_size": 3,
            "onboarding_skipped": False,
            "is_onboarded": True,
        }
        r1 = client.post("/api/v1/auth/onboarding", headers={"X-Idempotency-Key": "idem-key-1"}, json=payload)
        assert r1.status_code == 200
        assert r1.json()["is_onboarded"] is True
        assert update_counts["calls"] == 1

        # Replaying the same idempotency key for the same user returns 200 without duplicating DB writes
        r2 = client.post("/api/v1/auth/onboarding", headers={"X-Idempotency-Key": "idem-key-1"}, json=payload)
        assert r2.status_code == 200
        assert r2.json()["is_onboarded"] is True
        assert update_counts["calls"] == 1

        # Same idempotency key on a DIFFERENT user is scoped independently
        active_user["doc"] = user2
        r3 = client.post(
            "/api/v1/auth/onboarding",
            headers={"X-Idempotency-Key": "idem-key-1"},
            json={"is_onboarded": True, "onboarding_skipped": True},
        )
        assert r3.status_code == 200
        assert update_counts["calls"] == 2
        assert user2["onboarding_skipped"] is True

        # Database write outage surfaces HTTP 503 cleanly instead of pretending success
        class _BrokenUsers(_Col):
            async def update_one(self, flt, upd):
                raise PyMongoError("connection reset")

        db.cols["users"] = _BrokenUsers([user2])
        r4 = client.post(
            "/api/v1/auth/onboarding",
            headers={"X-Idempotency-Key": "idem-key-2"},
            json={"is_onboarded": True},
        )
        assert r4.status_code == 503
    finally:
        app.dependency_overrides.clear()


def test_cookie_policy_http_dev_vs_production():
    orig_env = settings.ENVIRONMENT
    orig_front = settings.FRONTEND_URL
    orig_secure = settings.COOKIE_SECURE
    orig_same = settings.COOKIE_SAMESITE
    try:
        http_req = Request({"type": "http", "scheme": "http", "method": "POST", "path": "/", "headers": []})
        https_req = Request({"type": "http", "scheme": "https", "method": "POST", "path": "/", "headers": []})

        settings.ENVIRONMENT = "development"
        settings.FRONTEND_URL = "http://localhost:5173"
        assert _resolve_cookie_policy(http_req) == (False, "lax")

        settings.ENVIRONMENT = "production"
        settings.COOKIE_SECURE = True
        settings.COOKIE_SAMESITE = "none"
        assert _resolve_cookie_policy(https_req) == (True, "none")
    finally:
        settings.ENVIRONMENT = orig_env
        settings.FRONTEND_URL = orig_front
        settings.COOKIE_SECURE = orig_secure
        settings.COOKIE_SAMESITE = orig_same
