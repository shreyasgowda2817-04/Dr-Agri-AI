from datetime import datetime, timedelta, timezone
import hmac
import hashlib
import json
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse


def _user(uid: str, role: UserRole = UserRole.FARMER) -> UserResponse:
    return UserResponse(
        id=uid,
        name=f"User {uid}",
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


class _StatefulDB:
    def __init__(self, initial=None):
        self._cols = {}
        self.store = {k: list(v) for k, v in (initial or {}).items()}

    def _col(self, name: str):
        if name not in self.store:
            self.store[name] = []
        rows = self.store[name]

        col = MagicMock()

        def _matches(doc, query):
            if not query:
                return True
            for k, v in query.items():
                if k == "$or":
                    if not any(_matches(doc, sub) for sub in v):
                        return False
                    continue
                if isinstance(v, dict):
                    if "$ne" in v and doc.get(k) == v["$ne"]:
                        return False
                    if "$gte" in v and (doc.get(k) or 0) < v["$gte"]:
                        return False
                    if "$in" in v and doc.get(k) not in v["$in"]:
                        return False
                    if "$nin" in v and doc.get(k) in v["$nin"]:
                        return False
                else:
                    if doc.get(k) != v:
                        return False
            return True

        async def find_one(query=None, *a, **kw):
            for d in rows:
                if _matches(d, query):
                    return d
            return None

        async def insert_one(doc):
            rows.append(dict(doc))
            return MagicMock(inserted_id=doc.get("_id") or doc.get("id") or "id-1")

        async def update_one(query, update, upsert=False):
            target = await find_one(query)
            if target is None:
                if upsert:
                    new_doc = dict(query)
                    if "$set" in update:
                        new_doc.update(update["$set"])
                    if "$inc" in update:
                        for k, inc in update["$inc"].items():
                            new_doc[k] = (new_doc.get(k) or 0) + inc
                    rows.append(new_doc)
                    return MagicMock(matched_count=0, modified_count=1, upserted_id="up-1")
                return MagicMock(matched_count=0, modified_count=0)
            if "$set" in update:
                target.update(update["$set"])
            if "$inc" in update:
                for k, inc in update["$inc"].items():
                    target[k] = (target.get(k) or 0) + inc
            return MagicMock(matched_count=1, modified_count=1)

        async def find_one_and_update(query, update, return_document=False):
            target = await find_one(query)
            if target is None:
                return None
            if "$set" in update:
                target.update(update["$set"])
            if "$inc" in update:
                for k, inc in update["$inc"].items():
                    target[k] = (target.get(k) or 0) + inc
            return dict(target)

        async def delete_one(query):
            for i, d in enumerate(rows):
                if _matches(d, query):
                    rows.pop(i)
                    return MagicMock(deleted_count=1)
            return MagicMock(deleted_count=0)

        async def count_documents(query=None):
            return sum(1 for d in rows if _matches(d, query))

        def find(query=None, *a, **kw):
            matched = [dict(d) for d in rows if _matches(d, query)]
            return _cursor(matched)

        col.find_one = AsyncMock(side_effect=find_one)
        col.insert_one = AsyncMock(side_effect=insert_one)
        col.update_one = AsyncMock(side_effect=update_one)
        col.find_one_and_update = AsyncMock(side_effect=find_one_and_update)
        col.delete_one = AsyncMock(side_effect=delete_one)
        col.count_documents = AsyncMock(side_effect=count_documents)
        col.find = MagicMock(side_effect=find)
        agg = MagicMock()
        agg.to_list = AsyncMock(return_value=[])
        col.aggregate.return_value = agg
        return col

    def __getitem__(self, name: str):
        if name not in self._cols:
            self._cols[name] = self._col(name)
        return self._cols[name]


def test_phase1_server_cart_variants_wishlist_and_stock_cap():
    db = _StatefulDB(
        {
            "products": [
                {
                    "id": "seed-1",
                    "name": "Tomato Hybrid Seeds",
                    "category": "Seeds",
                    "price": 240.0,
                    "stock_quantity": 3,
                    "variants": [
                        {"variant_id": "v10g", "label": "10g Packet", "price": 240.0, "stock_quantity": 3},
                        {"variant_id": "v50g", "label": "50g Tin", "price": 980.0, "stock_quantity": 2},
                    ],
                }
            ]
        }
    )
    farmer = _user("far-cart-1")
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer

    try:
        client = TestClient(app)

        # Add more than stock -> clamped to 3
        r1 = client.post(
            "/api/v1/marketplace/cart/items",
            json={"product_id": "seed-1", "variant_id": "v10g", "quantity": 10},
        )
        assert r1.status_code == 200
        cart = r1.json()
        assert len(cart["items"]) == 1
        assert cart["items"][0]["quantity"] == 3
        assert cart["subtotal"] == 720.0

        # Add second variant independently
        r2 = client.post(
            "/api/v1/marketplace/cart/items",
            json={"product_id": "seed-1", "variant_id": "v50g", "quantity": 1},
        )
        assert r2.status_code == 200
        assert len(r2.json()["items"]) == 2

        # Save-for-later toggle moves variant out of active subtotal
        r3 = client.patch(
            "/api/v1/marketplace/cart/items/seed-1::v50g",
            json={"save_for_later": True},
        )
        assert r3.status_code == 200
        assert len(r3.json()["items"]) == 1
        assert len(r3.json()["saved_for_later"]) == 1
        assert r3.json()["subtotal"] == 720.0

        # Wishlist roundtrip
        w1 = client.post("/api/v1/marketplace/wishlist/seed-1")
        assert w1.status_code == 200
        assert "seed-1" in w1.json()["product_ids"]
    finally:
        app.dependency_overrides.clear()


def test_phase1_coupon_validation_checkout_quote_and_idempotency():
    now = datetime.now(timezone.utc)
    db = _StatefulDB(
        {
            "products": [
                {
                    "id": "fert-npk",
                    "name": "NPK 19:19:19",
                    "category": "Fertilizer",
                    "price": 500.0,
                    "stock_quantity": 15,
                    "gst_rate": 5.0,
                }
            ],
            "coupons": [
                {
                    "id": "c-valid",
                    "code": "KISAN20",
                    "discount_type": "percentage",
                    "discount_percentage": 20.0,
                    "discount_value": 20.0,
                    "min_order_amount": 400.0,
                    "max_discount_cap": 150.0,
                    "is_active": True,
                },
                {
                    "id": "c-expired",
                    "code": "OLD10",
                    "discount_type": "percentage",
                    "discount_percentage": 10.0,
                    "valid_until": now - timedelta(days=2),
                    "is_active": True,
                },
            ],
            "delivery_settings": [{"free_delivery_threshold": 999.0, "base_delivery_fee": 40.0}],
        }
    )
    farmer = _user("far-q-1")
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer

    try:
        client = TestClient(app)

        # Client price manipulation attempt in /checkout/quote is ignored (server uses 500)
        q_res = client.post(
            "/api/v1/payments/checkout/quote",
            json={
                "items": [{"id": "fert-npk", "name": "NPK", "price": 1.0, "quantity": 2}],
                "coupon_code": "KISAN20",
                "pincode": "560001",
            },
        )
        assert q_res.status_code == 200
        q_body = q_res.json()
        assert q_body["subtotal"] == 1000.0
        assert q_body["discount_applied"] == 150.0  # 20% of 1000 capped at 150
        assert q_body["gst_total"] > 0

        # Expired coupon fails cleanly without burning uses
        bad_cp = client.post("/api/v1/payments/coupons/validate", json={"code": "OLD10", "subtotal": 1000})
        assert bad_cp.status_code == 400

        # Idempotent checkout session prevents duplicate orders on retry
        co_payload = {
            "items": [{"id": "fert-npk", "name": "NPK 19:19:19", "price": 1.0, "quantity": 2}],
            "coupon_code": "KISAN20",
            "payment_method": "cod",
            "shipping_address": "Mandya Main Road, Karnataka",
            "pincode": "571401",
            "idempotency_key": "idem-co-1",
        }
        co1 = client.post("/api/v1/payments/create-checkout-session", json=co_payload)
        co2 = client.post("/api/v1/payments/create-checkout-session", json=co_payload)
        assert co1.status_code == 200 and co2.status_code == 200
        assert co1.json()["order_ref"] == co2.json()["order_ref"]
        assert co2.json().get("idempotent") is True
        assert db.store["products"][0]["stock_quantity"] == 13  # deducted once!

        # Direct marketplace order blocks missing product and negative quantities
        bad_qty = client.post(
            "/api/v1/marketplace/orders",
            json={
                "items": [{"product_id": "fert-npk", "name": "NPK", "quantity": -2, "price": 500}],
                "total_amount": -1000,
                "shipping_address": "Bengaluru Rural",
            },
        )
        assert bad_qty.status_code == 422

        ghost = client.post(
            "/api/v1/marketplace/orders",
            json={
                "items": [{"product_id": "nonexistent", "name": "Ghost", "quantity": 1, "price": 1}],
                "total_amount": 1,
                "shipping_address": "Bengaluru Rural",
            },
        )
        assert ghost.status_code == 404

        # PDF Invoice authorization & binary PDF generation
        inv_ok = client.get(f"/api/v1/invoices/{co1.json()['order_ref']}/pdf")
        assert inv_ok.status_code == 200
        assert inv_ok.content.startswith(b"%PDF")

        stranger = _user("far-stranger")
        app.dependency_overrides[get_current_user] = lambda: stranger
        inv_denied = client.get(f"/api/v1/invoices/{co1.json()['order_ref']}/pdf")
        assert inv_denied.status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_phase1_razorpay_order_binding_and_webhook_dedup():
    db = _StatefulDB(
        {
            "orders": [
                {
                    "id": "ord-bind-1",
                    "order_ref": "ORD-BIND1",
                    "user_id": "far-bind-1",
                    "status": "pending",
                    "payment_status": "pending",
                    "total_amount": 1000.0,
                    "razorpay_order_id": "order_real_1000",
                    "items": [{"id": "p1", "name": "Seed", "quantity": 1, "price": 1000.0}],
                }
            ],
            "products": [{"id": "p1", "name": "Seed", "stock_quantity": 5}],
        }
    )
    farmer = _user("far-bind-1")
    mock_rzp = MagicMock()
    mock_rzp.utility.verify_payment_signature = MagicMock()
    mock_rzp.utility.verify_webhook_signature = MagicMock()

    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer

    try:
        client = TestClient(app)
        with patch("app.api.routes.payments.rzp_client", mock_rzp), patch("app.api.routes.payments.settings.RAZORPAY_WEBHOOK_SECRET", "whsec_test"):
            # Order mismatch attack must return 400
            mismatch = client.post(
                "/api/v1/payments/verify-payment",
                json={
                    "razorpay_payment_id": "pay_fake_1",
                    "razorpay_order_id": "order_cheap_10",
                    "razorpay_signature": "sig_valid",
                    "order_ref": "ORD-BIND1",
                },
            )
            assert mismatch.status_code == 400

            # Duplicate webhook event IDs are processed once
            payload = {"event": "payment.failed", "payload": {"payment": {"entity": {"order_id": "order_real_1000"}}}}
            w1 = client.post(
                "/api/v1/payments/webhook/razorpay",
                json=payload,
                headers={"X-Razorpay-Signature": "sig", "X-Razorpay-Event-Id": "evt_1"},
            )
            w2 = client.post(
                "/api/v1/payments/webhook/razorpay",
                json=payload,
                headers={"X-Razorpay-Signature": "sig", "X-Razorpay-Event-Id": "evt_1"},
            )
            assert w1.status_code == 200 and w2.status_code == 200
            assert w2.json().get("idempotent") is True
            assert db.store["orders"][0]["payment_status"] == "failed"
    finally:
        app.dependency_overrides.clear()
