from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock

from bson import ObjectId
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_admin, get_current_user, get_optional_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse


def _user(uid: str, role: UserRole = UserRole.FARMER, tier: str = "basic", location: str | None = None) -> UserResponse:
    return UserResponse(
        id=uid,
        name=f"User {uid}",
        email=f"{uid}@dragri.ai",
        role=role,
        tier=tier,
        location=location,
        is_active=True,
        is_verified=True,
        created_at=datetime.now(timezone.utc),
    )


def _match(doc: dict, query: dict | None) -> bool:
    if not query:
        return True
    for k, v in query.items():
        if k == "$expr":
            # Support {"$lt": ["$spent_inr", "$budget_inr"]}
            lt = v.get("$lt")
            if lt and len(lt) == 2:
                lhs = doc.get(lt[0].lstrip("$")) or 0
                rhs = doc.get(lt[1].lstrip("$")) or 0
                if not (lhs < rhs):
                    return False
        elif k == "$or":
            if not any(_match(doc, sub) for sub in v):
                return False
        elif isinstance(v, dict):
            val = doc.get(k)
            if "$in" in v and val not in v["$in"]:
                return False
            if "$gte" in v:
                if val is None or val < v["$gte"]:
                    return False
            if "$lte" in v:
                if val is None or val > v["$lte"]:
                    return False
            if "$regex" in v:
                if v["$regex"].lower() not in str(val or "").lower():
                    return False
        else:
            if doc.get(k) != v:
                return False
    return True


def _cursor(rows):
    cur = MagicMock()
    cur.sort = MagicMock(return_value=cur)
    cur.limit = MagicMock(return_value=cur)
    cur.to_list = AsyncMock(return_value=list(rows))
    return cur


class _AdsDB:
    def __init__(self, initial=None):
        self._cols = {}
        self.store = {}
        for k, v in (initial or {}).items():
            self.store[k] = [({"_id": ObjectId(), **d} if "_id" not in d else dict(d)) for d in v]

    def _col(self, name: str):
        if name not in self.store:
            self.store[name] = []
        rows = self.store[name]
        col = MagicMock()

        async def find_one(query=None, *a, **kw):
            for d in rows:
                if _match(d, query):
                    return d
            return None

        async def insert_one(doc):
            d = dict(doc)
            if "_id" not in d:
                d["_id"] = ObjectId()
            rows.append(d)
            return MagicMock(inserted_id=d["_id"])

        async def update_one(query, update, upsert=False):
            t = await find_one(query)
            if t:
                if "$inc" in update:
                    for k, v in update["$inc"].items():
                        t[k] = (t.get(k) or 0) + v
                if "$set" in update:
                    t.update(update["$set"])
                return MagicMock(matched_count=1, modified_count=1)
            return MagicMock(matched_count=0, modified_count=0)

        async def delete_one(query):
            for i, d in enumerate(rows):
                if _match(d, query):
                    rows.pop(i)
                    return MagicMock(deleted_count=1)
            return MagicMock(deleted_count=0)

        col.find_one = AsyncMock(side_effect=find_one)
        col.insert_one = AsyncMock(side_effect=insert_one)
        col.update_one = AsyncMock(side_effect=update_one)
        col.delete_one = AsyncMock(side_effect=delete_one)
        col.find = MagicMock(side_effect=lambda q=None, *a, **kw: _cursor([d for d in rows if _match(d, q)]))
        return col

    def __getitem__(self, name: str):
        if name not in self._cols:
            self._cols[name] = self._col(name)
        return self._cols[name]


def test_ads_targeting_security_edit_stats_and_budget_caps(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    now = datetime.now(timezone.utc)
    db = _AdsDB(
        {
            "users": [
                {"id": "adv-1", "name": "Kaveri Crop Care", "email": "adv1@dragri.ai", "role": "ADVERTISER", "is_active": True, "is_verified": True},
                {"id": "adv-2", "name": "Other Advertiser", "email": "adv2@dragri.ai", "role": "ADVERTISER", "is_active": True, "is_verified": True},
                {"id": "farmer-ka", "name": "Siddappa", "role": "FARMER", "tier": "basic", "location": "Mandya, Karnataka"},
                {"id": "farmer-pro", "name": "Pro Farmer", "role": "FARMER", "tier": "pro", "subscription": {"status": "active", "end_date": now + timedelta(days=30)}},
                {"id": "admin-1", "name": "Admin", "role": "ADMIN", "is_active": True},
            ],
            "crops": [{"id": "c-1", "user_id": "farmer-ka", "crop_name": "Tomato"}],
            "subscriptions": [{"user_id": "farmer-pro", "status": "active", "end_date": now + timedelta(days=30)}],
            "ads": [
                {
                    "id": "ad-ka-tomato",
                    "advertiser_id": "adv-1",
                    "advertiser_name": "Kaveri Crop Care",
                    "title": "Tomato Early Blight Shield",
                    "description": "Targeted bio-copper formulation for healthy tomato yields.",
                    "image_url": "https://cdn.example.com/tomato.png",
                    "destination_url": "/marketplace/product/p-tomato",
                    "call_to_action": "View Product",
                    "placement": "dashboard",
                    "category": "Crop Protection",
                    "target_crops": ["Tomato"],
                    "target_states": ["Karnataka"],
                    "budget_inr": 100.0,
                    "spent_inr": 98.0,
                    "cpc_rate": 2.0,
                    "cpm_rate": 20.0,
                    "start_date": now - timedelta(days=2),
                    "end_date": now + timedelta(days=10),
                    "status": "active",
                    "impressions_count": 5,
                    "clicks_count": 1,
                },
                {
                    "id": "ad-mh-only",
                    "advertiser_id": "adv-2",
                    "advertiser_name": "Other Advertiser",
                    "title": "Maharashtra Soybeans Pack",
                    "description": "Soybean rhizobium inoculant for Vidarbha.",
                    "image_url": "https://cdn.example.com/soy.png",
                    "destination_url": "https://example.com/soy",
                    "placement": "all",
                    "target_crops": ["Soybean"],
                    "target_states": ["Maharashtra"],
                    "budget_inr": 500.0,
                    "spent_inr": 0.0,
                    "start_date": now - timedelta(days=1),
                    "end_date": now + timedelta(days=10),
                    "status": "active",
                    "impressions_count": 0,
                    "clicks_count": 0,
                },
                {
                    "id": "ad-pending",
                    "advertiser_id": "adv-1",
                    "advertiser_name": "Kaveri Crop Care",
                    "title": "Pending Bio Booster",
                    "description": "Awaiting admin moderation approval before going live.",
                    "image_url": "https://cdn.example.com/pending.png",
                    "destination_url": "https://example.com/pending",
                    "placement": "all",
                    "budget_inr": 200.0,
                    "spent_inr": 0.0,
                    "start_date": now - timedelta(days=1),
                    "end_date": now + timedelta(days=10),
                    "status": "pending",
                    "impressions_count": 0,
                    "clicks_count": 0,
                },
            ],
        }
    )

    active_user = {"u": _user("farmer-ka", UserRole.FARMER, location="Mandya, Karnataka")}
    admin_user = _user("admin-1", UserRole.ADMIN)
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: active_user["u"]
    app.dependency_overrides[get_optional_current_user] = lambda: active_user["u"]
    app.dependency_overrides[get_current_admin] = lambda: admin_user

    try:
        client = TestClient(app)

        # 1. Contextual Karnataka Tomato farmer gets matching Tomato/Karnataka ad only (MH-only & pending excluded)
        pub_res = client.get("/api/v1/ads/public?placement=dashboard")
        assert pub_res.status_code == 200
        pub_ads = pub_res.json()
        assert len(pub_ads) == 1
        assert pub_ads[0]["id"] == "ad-ka-tomato"
        assert "Tomato" in (pub_ads[0].get("match_reason") or "")
        assert "Karnataka" in (pub_ads[0].get("match_reason") or "")

        # 2. Premium farmer receives strictly 0 ads & impression/click ignored
        active_user["u"] = _user("farmer-pro", UserRole.FARMER, tier="pro")
        assert client.get("/api/v1/ads/public?placement=dashboard").json() == []
        assert client.post("/api/v1/ads/ad-ka-tomato/impression").json()["status"] == "ignored_premium"

        # 3. Inactive (pending) campaign cannot be billed for impressions/clicks
        active_user["u"] = _user("farmer-ka", UserRole.FARMER)
        assert client.post("/api/v1/ads/ad-pending/impression").json()["status"] == "ignored_inactive"
        assert client.post("/api/v1/ads/ad-pending/click").json()["status"] == "ignored_inactive"

        # 4. Advertiser self-impression / self-click blocked cleanly
        active_user["u"] = _user("adv-1", UserRole.ADVERTISER)
        assert client.post("/api/v1/ads/ad-ka-tomato/impression").json()["status"] == "ignored_owner"
        assert client.post("/api/v1/ads/ad-ka-tomato/click").json()["status"] == "ignored_owner"

        # 5. Farmer click hits budget_inr (98 + 2 = 100) and auto-expires campaign!
        active_user["u"] = _user("farmer-ka", UserRole.FARMER)
        clk = client.post("/api/v1/ads/ad-ka-tomato/click?placement=dashboard")
        assert clk.status_code == 200
        assert clk.json()["status"] == "recorded"
        ka_ad = next(a for a in db.store["ads"] if a["id"] == "ad-ka-tomato")
        assert ka_ad["spent_inr"] == 100.0
        assert ka_ad["status"] == "expired"
        assert client.post("/api/v1/ads/ad-ka-tomato/impression").json()["status"] == "ignored_inactive"

        # 6. Advertiser upload-image validates magic bytes and uploads real PNG
        active_user["u"] = _user("adv-1", UserRole.ADVERTISER)
        bad_up = client.post(
            "/api/v1/ads/upload-image",
            files={"file": ("bad.png", b"not-a-png", "image/png")},
        )
        assert bad_up.status_code == 400
        valid_png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
        good_up = client.post(
            "/api/v1/ads/upload-image",
            files={"file": ("banner.png", valid_png, "image/png")},
        )
        assert good_up.status_code == 200
        assert good_up.json()["url"].startswith("/uploads/ads/")

        # 7. Reject javascript: XSS destination URL on create, accept safe edit + resubmit
        xss_create = client.post(
            "/api/v1/ads/campaigns",
            json={
                "title": "Bad XSS Ad",
                "description": "Trying invalid javascript URL injection",
                "image_url": good_up.json()["url"],
                "destination_url": "javascript:alert(1)",
                "budget_inr": 200,
                "start_date": now.isoformat(),
                "end_date": (now + timedelta(days=5)).isoformat(),
            },
        )
        assert xss_create.status_code == 400

        # Edit ad-ka-tomato -> budget cannot go below spent (100), raising budget resets to pending moderation
        low_budget = client.put("/api/v1/ads/campaigns/ad-ka-tomato", json={"budget_inr": 60.0})
        assert low_budget.status_code == 400
        upd = client.put(
            "/api/v1/ads/campaigns/ad-ka-tomato",
            json={"budget_inr": 300.0, "daily_cap_inr": 50.0, "image_url": good_up.json()["url"]},
        )
        assert upd.status_code == 200
        assert upd.json()["status"] == "pending"
        assert upd.json()["daily_cap_inr"] == 50.0

        # Cross-advertiser edit isolation -> 403
        active_user["u"] = _user("adv-2", UserRole.ADVERTISER)
        assert client.put("/api/v1/ads/campaigns/ad-ka-tomato", json={"title": "Hijacked"}).status_code == 403

        # 8. Advertiser 14-day stats include recorded click event & placement breakdown
        active_user["u"] = _user("adv-1", UserRole.ADVERTISER)
        stats_res = client.get("/api/v1/ads/campaigns/ad-ka-tomato/stats")
        assert stats_res.status_code == 200
        st = stats_res.json()
        assert st["remaining_budget_inr"] == 200.0
        assert st["placement_breakdown"][0]["placement"] == "dashboard"
        assert st["placement_breakdown"][0]["clicks"] == 1

        # 9. Admin rejection requires reason; admin approval writes audit log & notifies advertiser
        bad_rej = client.patch("/api/v1/ads/admin/ad-ka-tomato/status", json={"status": "rejected", "rejection_reason": ""})
        assert bad_rej.status_code == 400
        ok_rej = client.patch("/api/v1/ads/admin/ad-ka-tomato/status", json={"status": "rejected", "rejection_reason": "Verify dosage label"})
        assert ok_rej.status_code == 200
        assert any(n.get("title_key") == "ads.status.title" for n in db.store["notifications"])
        assert any(a.get("action") == "AD_STATUS_REJECTED" for a in db.store["audit_logs"])
    finally:
        app.dependency_overrides.clear()
