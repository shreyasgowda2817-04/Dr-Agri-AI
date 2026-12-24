from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

from bson import ObjectId
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse


def _user(uid: str, role: UserRole = UserRole.FARMER) -> UserResponse:
    return UserResponse(
        id=uid,
        name=f"Farmer {uid}",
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


class _Phase3DB:
    def __init__(self, initial=None):
        self._cols = {}
        self.store = {k: list(v) for k, v in (initial or {}).items()}

    def _col(self, name: str):
        if name not in self.store:
            self.store[name] = []
        rows = self.store[name]
        col = MagicMock()

        async def find_one(query=None, *a, **kw):
            for d in rows:
                ok = True
                for k, v in (query or {}).items():
                    if k == "$or":
                        if not any(all(d.get(sk) == sv for sk, sv in sub.items()) for sub in v):
                            ok = False
                            break
                    elif d.get(k) != v:
                        ok = False
                        break
                if ok:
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
                if "$set" in update:
                    t.update(update["$set"])
                if "$inc" in update:
                    for k, v in update["$inc"].items():
                        t[k] = (t.get(k) or 0) + v
                return MagicMock(matched_count=1, modified_count=1)
            return MagicMock(matched_count=0, modified_count=0)

        async def update_many(query, update):
            for d in rows:
                if all(d.get(k) == v for k, v in (query or {}).items()):
                    if "$set" in update:
                        d.update(update["$set"])
            return MagicMock(matched_count=1)

        async def delete_one(query):
            for i, d in enumerate(rows):
                if all(d.get(k) == v for k, v in (query or {}).items()):
                    rows.pop(i)
                    return MagicMock(deleted_count=1)
            return MagicMock(deleted_count=0)

        col.find_one = AsyncMock(side_effect=find_one)
        col.insert_one = AsyncMock(side_effect=insert_one)
        col.update_one = AsyncMock(side_effect=update_one)
        col.update_many = AsyncMock(side_effect=update_many)
        col.delete_one = AsyncMock(side_effect=delete_one)
        col.count_documents = AsyncMock(return_value=len(rows))
        col.find = MagicMock(side_effect=lambda q=None, *a, **kw: _cursor(rows))
        agg = MagicMock()
        agg.to_list = AsyncMock(return_value=[])
        col.aggregate.return_value = agg
        return col

    def __getitem__(self, name: str):
        if name not in self._cols:
            self._cols[name] = self._col(name)
        return self._cols[name]


def test_phase3_address_default_order_detail_and_replacement_return():
    now = datetime.now(timezone.utc)
    rev_oid = ObjectId()
    db = _Phase3DB(
        {
            "saved_addresses": [
                {"id": "addr-1", "user_id": "f1", "label": "Home", "street_address": "1st Cross", "pincode": "560001", "is_default": True},
                {"id": "addr-2", "user_id": "f1", "label": "Farm", "street_address": "Plot 9", "pincode": "571401", "is_default": False},
            ],
            "orders": [
                {
                    "id": "ord-1",
                    "order_ref": "ORD-P3",
                    "user_id": "f1",
                    "items": [{"id": "seed-1", "name": "Ragi Seed", "price": 140.0, "quantity": 2}],
                    "subtotal": 280.0,
                    "discount_applied": 0.0,
                    "delivery_fee": 40.0,
                    "gst_total": 0.0,
                    "total_amount": 320.0,
                    "payment_method": "cod",
                    "payment_status": "cod_collected",
                    "delivery_status": "Delivered",
                    "status": "completed",
                    "shipping_address": "Plot 9, Mandya",
                    "created_at": now,
                }
            ],
            "shipments": [{"order_id": "ord-1", "delivery_status": "Delivered", "delivered_at": now}],
            "products": [{"id": "seed-1", "name": "Ragi Seed", "stock_quantity": 10}],
            "reviews": [{"_id": rev_oid, "product_id": "seed-1", "user_id": "f2", "user_name": "Babu", "rating": 5, "comment": "Nice", "helpful_count": 0, "helpful_voter_ids": []}],
        }
    )
    farmer = _user("f1")
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer

    try:
        client = TestClient(app)

        # Invalid PIN rejected on address create
        bad_addr = client.post("/api/v1/addresses", json={"label": "Field", "street_address": "Mandya Road", "pincode": "001122"})
        assert bad_addr.status_code == 400

        # Toggle default address
        def_res = client.patch("/api/v1/addresses/addr-2/default")
        assert def_res.status_code == 200
        assert def_res.json()["is_default"] is True

        # Single order detail for confirmation & orders view
        detail = client.get("/api/v1/payments/orders/ORD-P3")
        assert detail.status_code == 200
        assert detail.json()["total_amount"] == 320.0

        # Request replacement instead of refund
        ret = client.post(
            "/api/v1/payments/orders/ORD-P3/return",
            json={"request_type": "replacement", "reason": "Damaged torn bag on arrival"},
        )
        assert ret.status_code == 200
        assert db.store["delivery_returns"][0]["request_type"] == "replacement"

        rets = client.get("/api/v1/payments/returns")
        assert rets.status_code == 200
        assert len(rets.json()) == 1

        # Helpful vote toggle + abuse report
        h1 = client.post(f"/api/v1/marketplace/reviews/{str(rev_oid)}/helpful")
        assert h1.status_code == 200 and h1.json()["helpful_count"] == 1
        h2 = client.post(f"/api/v1/marketplace/reviews/{str(rev_oid)}/helpful")
        assert h2.status_code == 200 and h2.json()["helpful_count"] == 0

        rep = client.post(f"/api/v1/marketplace/reviews/{str(rev_oid)}/report", json={"reason": "Spam link"})
        assert rep.status_code == 200
        assert len(db.store["review_reports"]) == 1
    finally:
        app.dependency_overrides.clear()
