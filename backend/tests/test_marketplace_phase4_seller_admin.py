from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

from bson import ObjectId
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_admin, get_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse


def _user(uid: str, role: UserRole = UserRole.FARMER, name: str | None = None) -> UserResponse:
    return UserResponse(
        id=uid,
        name=name or f"User {uid}",
        email=f"{uid}@dragri.ai",
        role=role,
        tier="basic",
        is_active=True,
        created_at=datetime.now(timezone.utc),
    )


def _match(doc: dict, query: dict | None) -> bool:
    if not query:
        return True
    for k, v in query.items():
        if k == "$or":
            if not any(_match(doc, sub) for sub in v):
                return False
        elif isinstance(v, dict):
            val = doc.get(k)
            if "$in" in v and val not in v["$in"]:
                return False
            if "$nin" in v and val in v["$nin"]:
                return False
            if "$exists" in v and ((val is not None) != bool(v["$exists"])):
                return False
            if "$ne" in v and val == v["$ne"]:
                return False
        else:
            if k == "id" and str(doc.get("id") or "") == str(v):
                continue
            if doc.get(k) != v:
                return False
    return True


def _cursor(rows):
    cur = MagicMock()
    cur.sort = MagicMock(return_value=cur)
    cur.skip = MagicMock(return_value=cur)
    cur.limit = MagicMock(return_value=cur)
    cur.to_list = AsyncMock(return_value=list(rows))
    return cur


class _Phase4DB:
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
                if "$set" in update:
                    t.update(update["$set"])
                if "$inc" in update:
                    for k, v in update["$inc"].items():
                        t[k] = (t.get(k) or 0) + v
                return MagicMock(matched_count=1, modified_count=1)
            if upsert:
                doc = {}
                for k, v in (query or {}).items():
                    if not isinstance(v, dict) and not k.startswith("$"):
                        doc[k] = v
                if "$set" in update:
                    doc.update(update["$set"])
                doc["_id"] = ObjectId()
                rows.append(doc)
                return MagicMock(matched_count=1, modified_count=1, upserted_id=doc["_id"])
            return MagicMock(matched_count=0, modified_count=0)

        async def find_one_and_update(query, update, return_document=True, upsert=False):
            await update_one(query, update, upsert=upsert)
            return await find_one(query)

        async def update_many(query, update):
            cnt = 0
            for d in rows:
                if _match(d, query):
                    if "$set" in update:
                        d.update(update["$set"])
                    cnt += 1
            return MagicMock(matched_count=cnt, modified_count=cnt)

        async def delete_one(query):
            for i, d in enumerate(rows):
                if _match(d, query):
                    rows.pop(i)
                    return MagicMock(deleted_count=1)
            return MagicMock(deleted_count=0)

        async def count_documents(query=None):
            return sum(1 for d in rows if _match(d, query))

        col.find_one = AsyncMock(side_effect=find_one)
        col.insert_one = AsyncMock(side_effect=insert_one)
        col.update_one = AsyncMock(side_effect=update_one)
        col.find_one_and_update = AsyncMock(side_effect=find_one_and_update)
        col.update_many = AsyncMock(side_effect=update_many)
        col.delete_one = AsyncMock(side_effect=delete_one)
        col.count_documents = AsyncMock(side_effect=count_documents)
        col.find = MagicMock(side_effect=lambda q=None, *a, **kw: _cursor([d for d in rows if _match(d, q)]))
        agg = MagicMock()
        agg.to_list = AsyncMock(return_value=[])
        col.aggregate.return_value = agg
        return col

    def __getitem__(self, name: str):
        if name not in self._cols:
            self._cols[name] = self._col(name)
        return self._cols[name]


def test_phase4_seller_onboarding_moderation_fulfillment_return_and_settlement():
    now = datetime.now(timezone.utc)
    rev1_oid = ObjectId()
    rev2_oid = ObjectId()
    db = _Phase4DB(
        {
            "users": [
                {"id": "seller-1", "name": "Kaveri Agro", "email": "seller-1@dragri.ai", "role": "FARMER", "is_active": True},
                {"id": "seller-2", "name": "Nandi Seeds", "email": "seller-2@dragri.ai", "role": "SELLER", "is_active": True},
                {"id": "farmer-1", "name": "Ramesh", "email": "farmer-1@dragri.ai", "role": "FARMER", "is_active": True},
                {"id": "admin-1", "name": "Admin", "email": "admin-1@dragri.ai", "role": "ADMIN", "is_active": True},
            ],
            "seller_profiles": [
                {"id": "sp-2", "user_id": "seller-2", "business_name": "Nandi Seeds", "verification_status": "approved", "commission_rate_pct": 8.0}
            ],
            "orders": [
                {
                    "id": "ord-p4",
                    "order_ref": "ORD-P4",
                    "user_id": "farmer-1",
                    "recipient_name": "Ramesh",
                    "pincode": "571401",
                    "items": [{"id": "prod-s1", "product_id": "prod-s1", "name": "Kaveri Ragi Seed", "price": 500.0, "quantity": 2}],
                    "total_amount": 1000.0,
                    "payment_method": "cod",
                    "payment_status": "cod_pending",
                    "delivery_status": "Confirmed",
                    "status": "Confirmed",
                    "created_at": now,
                },
                {
                    "id": "ord-p4-sale",
                    "order_ref": "ORD-P4-SALE",
                    "user_id": "farmer-1",
                    "recipient_name": "Ramesh",
                    "pincode": "571401",
                    "items": [{"id": "prod-s1", "product_id": "prod-s1", "seller_id": "seller-1", "name": "Kaveri Ragi Seed", "price": 500.0, "quantity": 2}],
                    "total_amount": 1000.0,
                    "payment_method": "online",
                    "payment_status": "paid",
                    "delivery_status": "Delivered",
                    "status": "completed",
                    "created_at": now,
                },
            ],
            "shipments": [
                {"id": "sh-p4", "order_id": "ord-p4", "order_ref": "ORD-P4", "delivery_status": "Confirmed", "status": "Confirmed"}
            ],
            "delivery_returns": [
                {
                    "id": "ret-p4",
                    "order_id": "ord-p4",
                    "order_ref": "ORD-P4",
                    "customer_id": "farmer-1",
                    "request_type": "refund",
                    "status": "requested",
                    "reason": "Damaged bag",
                    "items": [{"id": "prod-s1", "product_id": "prod-s1", "name": "Kaveri Ragi Seed", "quantity": 2}],
                }
            ],
            "reviews": [
                {"_id": rev1_oid, "product_id": "prod-s1", "user_id": "farmer-1", "user_name": "Ramesh", "rating": 5, "comment": "Great germination"},
                {"_id": rev2_oid, "product_id": "prod-s1", "user_id": "farmer-2", "user_name": "Fake Spam", "rating": 1, "comment": "Spam link"},
            ],
            "review_reports": [{"id": "rp-1", "review_id": str(rev2_oid), "reason": "Spam link"}],
        }
    )

    active_user = {"u": _user("seller-1", UserRole.FARMER, "Kaveri Agro")}
    admin_user = _user("admin-1", UserRole.ADMIN, "Root Admin")
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: active_user["u"]
    app.dependency_overrides[get_current_admin] = lambda: admin_user

    try:
        client = TestClient(app)

        # 1. Farmer submits KYC application -> status pending
        apply_res = client.post(
            "/api/v1/seller/apply",
            json={
                "business_name": "Kaveri Agro Inputs",
                "gstin": "29ABCDE1234F1Z5",
                "licence_number": "KA-SEED-2026",
                "pickup_address": "APMC Yard Mandya",
                "pincode": "571401",
                "bank_account_number": "123456789012",
                "ifsc": "SBIN0001234",
            },
        )
        assert apply_res.status_code == 200
        assert apply_res.json()["verification_status"] == "pending"
        assert "bank_account_number" not in apply_res.json()
        assert apply_res.json()["bank_account_last4"] == "9012"

        # 2. Unapproved seller blocked from listing products
        blocked_create = client.post(
            "/api/v1/seller/products",
            json={"name": "Blocked Seed", "category": "Seeds", "price": 200, "stock_quantity": 5},
        )
        assert blocked_create.status_code == 403

        # 3. Admin verifies seller & sets 10% commission -> user promoted to SELLER
        verify_res = client.patch(
            "/api/v1/admin/sellers/seller-1/verify",
            json={"verification_status": "approved", "commission_rate_pct": 10.0},
        )
        assert verify_res.status_code == 200
        assert db.store["users"][0]["role"] == "SELLER"

        # 4. Approved seller creates product -> enters pending moderation and stays hidden from /marketplace/supplies
        active_user["u"] = _user("seller-1", UserRole.SELLER, "Kaveri Agro")
        create_res = client.post(
            "/api/v1/seller/products",
            json={
                "name": "Kaveri Ragi Seed",
                "category": "Seeds",
                "brand": "Kaveri",
                "sku": "KAV-01",
                "pack_size": "2 kg",
                "price": 500.0,
                "stock_quantity": 18,
            },
        )
        assert create_res.status_code == 201
        created_prod = create_res.json()
        pid = created_prod["id"]
        assert created_prod["moderation_status"] == "pending"
        assert created_prod["is_active"] is False

        # Public marketplace does NOT show pending seller products
        pub_before = client.get("/api/v1/marketplace/supplies").json()
        assert all(p["id"] != pid for p in pub_before)

        # Cross-seller isolation: Seller 2 cannot modify Seller 1's product or order
        active_user["u"] = _user("seller-2", UserRole.SELLER, "Nandi Seeds")
        assert client.put(f"/api/v1/seller/products/{pid}", json={"name": "Hacked", "category": "Seeds", "price": 100}).status_code == 403
        assert client.delete(f"/api/v1/seller/products/{pid}").status_code == 403
        assert client.patch("/api/v1/seller/orders/ORD-P4/pack", json={"target_status": "Packed"}).status_code == 403

        # 5. Admin approves product -> now visible on /marketplace/supplies
        mod_res = client.patch(f"/api/v1/admin/products/{pid}/moderate", json={"moderation_status": "approved"})
        assert mod_res.status_code == 200
        assert mod_res.json()["is_active"] is True
        pub_after = client.get("/api/v1/marketplace/supplies").json()
        assert any(p["id"] == pid for p in pub_after)

        # 6. Link seeded order item to created product id and verify Seller 1 order packing
        db.store["orders"][0]["items"][0]["id"] = pid
        db.store["orders"][0]["items"][0]["product_id"] = pid
        db.store["orders"][0]["items"][0]["seller_id"] = "seller-1"
        db.store["delivery_returns"][0]["items"][0]["id"] = pid
        db.store["delivery_returns"][0]["items"][0]["product_id"] = pid
        db.store["delivery_returns"][0]["items"][0]["seller_id"] = "seller-1"

        active_user["u"] = _user("seller-1", UserRole.SELLER, "Kaveri Agro")
        s_orders = client.get("/api/v1/seller/orders").json()
        assert len(s_orders) == 2 and any(o["order_ref"] == "ORD-P4" for o in s_orders)

        pack_res = client.patch("/api/v1/seller/orders/ORD-P4/pack", json={"target_status": "Packed"})
        assert pack_res.status_code == 200 and pack_res.json()["delivery_status"] == "Packed"
        ready_res = client.patch("/api/v1/seller/orders/ORD-P4/pack", json={"target_status": "Ready for Pickup"})
        assert ready_res.status_code == 200 and ready_res.json()["delivery_status"] == "Ready for Pickup"

        # 7. Return QC by seller + Admin mark_received restores stock (+2 => 20) & writes inventory_log
        qc_res = client.patch("/api/v1/seller/returns/ret-p4/qc", json={"qc_status": "passed", "notes": "Seal intact"})
        assert qc_res.status_code == 200 and qc_res.json()["qc_status"] == "passed"

        # Seller blocked from admin return restock action, Admin succeeds and restores stock (+2 => 20)
        assert client.post("/api/v1/admin/delivery/returns/ret-p4/action", json={"action": "mark_received", "restock": True}).status_code == 403
        active_user["u"] = admin_user
        recv_res = client.post("/api/v1/admin/delivery/returns/ret-p4/action", json={"action": "mark_received", "restock": True})
        assert recv_res.status_code == 200
        restored_prod = next(p for p in db.store["products"] if p["id"] == pid)
        assert restored_prod["stock_quantity"] == 20
        assert any(l.get("action") == "RESTOCK" for l in db.store["inventory_logs"])

        # 8. Admin Coupon CRUD
        c_create = client.post(
            "/api/v1/admin/coupons",
            json={"code": "KHARIF15", "discount_type": "percent", "discount_value": 15, "min_order_amount": 500},
        )
        assert c_create.status_code == 201 and c_create.json()["code"] == "KHARIF15"
        c_list = client.get("/api/v1/admin/coupons").json()
        assert len(c_list) == 1
        c_upd = client.put(f"/api/v1/admin/coupons/{c_create.json()['id']}", json={"code": "KHARIF15", "discount_type": "percent", "discount_value": 12, "min_order_amount": 500, "is_active": False})
        assert c_upd.status_code == 200 and c_upd.json()["is_active"] is False

        # 9. Admin Review Moderation hides reported spam review and recalculates product rating to 5.0
        for r in db.store["reviews"]:
            r["product_id"] = pid
        rep_list = client.get("/api/v1/admin/reviews/reports?filter_by=reported").json()
        assert len(rep_list) == 1 and rep_list[0]["report_count"] == 1
        hide_res = client.patch(f"/api/v1/admin/reviews/{str(rev2_oid)}/moderate", json={"status": "hidden", "notes": "Spam link"})
        assert hide_res.status_code == 200
        assert restored_prod["rating"] == 5.0
        assert restored_prod["review_count"] == 1

        # 10. Admin Payouts & Settlement reflected in Seller Payouts ledger
        payouts_before = client.get("/api/v1/admin/payouts").json()
        s1_summary = next(x for x in payouts_before["summaries"] if x["seller_id"] == "seller-1")
        assert s1_summary["gross_sales_inr"] == 1000.0
        assert s1_summary["commission_inr"] == 100.0
        assert s1_summary["pending_payout_inr"] == 900.0

        settle_res = client.post(
            "/api/v1/admin/payouts/seller-1/settle",
            json={"amount_inr": 500.0, "payout_ref": "UTR-9988"},
        )
        assert settle_res.status_code == 201

        active_user["u"] = _user("seller-1", UserRole.SELLER, "Kaveri Agro")
        s_payouts = client.get("/api/v1/seller/payouts").json()
        assert s_payouts["gross_sales"] == 1000.0
        assert s_payouts["settled_amount"] == 500.0
        assert len(s_payouts["payouts"]) == 1
    finally:
        app.dependency_overrides.clear()
