from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse
from app.services.address_validation import format_delivery_address, validate_indian_pincode


def _farmer(uid: str = "far-addr-1") -> UserResponse:
    return UserResponse(
        id=uid,
        name="Basavaraj Gowda",
        email=f"{uid}@dragri.ai",
        phone="9876543210",
        role=UserRole.FARMER,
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


class _CheckoutDB:
    def __init__(self, initial=None):
        self._cols = {}
        self.store = {k: list(v) for k, v in (initial or {}).items()}

    def _matches(self, doc, query):
        for k, v in (query or {}).items():
            if k == "$or":
                if not any(self._matches(doc, sub) for sub in v):
                    return False
            elif isinstance(v, dict):
                if "$gte" in v and (doc.get(k) or 0) < v["$gte"]:
                    return False
                if "$ne" in v and doc.get(k) == v["$ne"]:
                    return False
                if "$in" in v and doc.get(k) not in v["$in"]:
                    return False
            elif doc.get(k) != v:
                return False
        return True

    def _col(self, name: str):
        if name not in self.store:
            self.store[name] = []
        rows = self.store[name]
        col = MagicMock()

        async def find_one(query=None, *a, **kw):
            for d in rows:
                if self._matches(d, query):
                    return d
            return None

        async def insert_one(doc):
            rows.append(dict(doc))
            return MagicMock(inserted_id=doc.get("id"))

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
                if self._matches(d, query):
                    if "$set" in update:
                        d.update(update["$set"])
            return MagicMock(matched_count=1)

        async def find_one_and_update(query, update, return_document=True):
            t = await find_one(query)
            if not t:
                return None
            if "$set" in update:
                t.update(update["$set"])
            if "$inc" in update:
                for k, v in update["$inc"].items():
                    t[k] = (t.get(k) or 0) + v
            return t

        col.find_one = AsyncMock(side_effect=find_one)
        col.insert_one = AsyncMock(side_effect=insert_one)
        col.update_one = AsyncMock(side_effect=update_one)
        col.update_many = AsyncMock(side_effect=update_many)
        col.find_one_and_update = AsyncMock(side_effect=find_one_and_update)
        col.count_documents = AsyncMock(return_value=len(rows))
        col.find = MagicMock(side_effect=lambda q=None, *a, **kw: _cursor([r for r in rows if self._matches(r, q)]))
        return col

    def __getitem__(self, name: str):
        if name not in self._cols:
            self._cols[name] = self._col(name)
        return self._cols[name]


def test_format_and_indian_pincode_string_validation():
    pin, err = validate_indian_pincode("571401", required=True)
    assert pin == "571401" and err is None

    # Reject non-string, leading zero, short, alpha
    for bad in (571401, "056001", "56001", "5600012", "5600A1", ""):
        p_val, p_err = validate_indian_pincode(bad, required=True)
        assert p_val is None and p_err

    # Strips empty tokens, duplicate commas, and duplicate location tokens
    cleaned = format_delivery_address({
        "house_number": "12/A, ",
        "apartment_number": "",
        "street_name": None,
        "shipping_address": "12/A, , Kiragavalu",
        "village": "Kiragavalu",
        "post_office": "Kiragavalu SO",
        "taluk": "Malavalli",
        "district": "Mandya",
        "state": "Karnataka",
        "pincode": "571401",
    })
    assert cleaned == "12/A, Kiragavalu, Kiragavalu SO, Malavalli, Mandya, Karnataka, 571401"
    assert ", ," not in cleaned


def test_rural_and_urban_addresses_cod_razorpay_and_field_validation():
    db = _CheckoutDB({
        "products": [
            {"id": "seed-1", "name": "Ragi Indaf-9", "category": "Seeds", "price": 450.0, "stock_quantity": 25, "is_active": True, "moderation_status": "approved"},
            {"id": "sapling-1", "name": "Coconut Sapling", "category": "Nursery", "price": 300.0, "stock_quantity": 10, "is_active": True, "moderation_status": "approved"},
        ],
        "delivery_settings": [{"free_delivery_threshold": 999.0, "base_delivery_fee": 40.0}],
    })
    farmer = _farmer()
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: farmer

    mock_rzp = MagicMock()
    mock_rzp.order.create = MagicMock(side_effect=[{"id": "order_rzp_rural_1"}, {"id": "order_rzp_urban_2"}])
    mock_rzp.utility.verify_payment_signature = MagicMock()

    try:
        client = TestClient(app)

        # 1. Save rural village address WITHOUT optional apartment_number, street_name, or landmark
        save_rural = client.post("/api/v1/addresses", json={
            "label": "Village Farm",
            "house_number": "No 4",
            "village": "Kiragavalu",
            "post_office": "Kiragavalu SO",
            "taluk": "Malavalli",
            "district": "Mandya",
            "state": "Karnataka",
            "pincode": "571401",
        })
        assert save_rural.status_code == 201
        rural_body = save_rural.json()
        assert rural_body["formatted_address"] == "No 4, Kiragavalu, Kiragavalu SO, Malavalli, Mandya, Karnataka, 571401"
        assert rural_body["pincode"] == "571401"

        # 2. Regression check: short shipping_address="No 4" WITH structured rural village/district/pincode MUST succeed for COD
        with patch("app.api.routes.payments.send_purchase_receipt", AsyncMock()):
            cod_res = client.post("/api/v1/payments/create-checkout-session", json={
                "items": [{"id": "seed-1", "name": "Tampered", "price": 1.0, "quantity": 2}],
                "payment_method": "cod",
                "shipping_address": "No 4",
                "house_number": "No 4",
                "village": "Kiragavalu",
                "post_office": "Kiragavalu SO",
                "taluk": "Malavalli",
                "district": "Mandya",
                "state": "Karnataka",
                "pincode": "571401",
                "idempotency_key": "idem-rural-cod-1",
            })
        assert cod_res.status_code == 200
        cod_json = cod_res.json()
        assert cod_json["payment_type"] == "cod"
        assert cod_json["total"] == 940.0  # server price 2*450 + 40 delivery (ignores 1.0 client price)
        assert db.store["orders"][0]["shipping_address"] == "No 4, Kiragavalu, Kiragavalu SO, Malavalli, Mandya, Karnataka, 571401"

        # 3. Retry with same idempotency_key returns existing COD order cleanly without double-deducting stock
        cod_retry = client.post("/api/v1/payments/create-checkout-session", json={
            "items": [{"id": "seed-1", "name": "Ragi Indaf-9", "price": 450.0, "quantity": 2}],
            "payment_method": "cod",
            "shipping_address": "No 4",
            "village": "Kiragavalu",
            "district": "Mandya",
            "state": "Karnataka",
            "pincode": "571401",
            "idempotency_key": "idem-rural-cod-1",
        })
        assert cod_retry.status_code == 200
        assert cod_retry.json()["idempotent"] is True
        assert db.store["products"][0]["stock_quantity"] == 23

        # 4. Invalid integer or leading-zero PIN returns structured address_validation response
        bad_int_pin = client.post("/api/v1/payments/create-checkout-session", json={
            "items": [{"id": "seed-1", "name": "Ragi", "quantity": 1}],
            "payment_method": "cod",
            "village": "Kiragavalu",
            "district": "Mandya",
            "state": "Karnataka",
            "pincode": 571401,
        })
        assert bad_int_pin.status_code == 400
        assert bad_int_pin.json()["error_type"] == "address_validation"
        assert "pincode" in bad_int_pin.json()["missing_fields"]

        # 5. Missing district/taluk/post_office alongside village fails with specific field
        bad_region = client.post("/api/v1/payments/create-checkout-session", json={
            "items": [{"id": "seed-1", "name": "Ragi", "quantity": 1}],
            "payment_method": "cod",
            "village": "Rampura",
            "pincode": "571401",
        })
        assert bad_region.status_code == 400
        assert bad_region.json()["error_type"] == "address_validation"
        assert "district" in bad_region.json()["missing_fields"]

        # 6. Urban address + Razorpay checkout + signature verify
        with patch("app.api.routes.payments.rzp_client", mock_rzp), patch("app.api.routes.payments.send_purchase_receipt", AsyncMock()):
            rzp_res = client.post("/api/v1/payments/create-checkout-session", json={
                "items": [{"id": "seed-1", "name": "Ragi Indaf-9", "quantity": 1}],
                "payment_method": "upi",
                "house_number": "42",
                "apartment_number": "Flat 304, Palm Grove",
                "street_name": "1st Main, Sahakara Nagar",
                "district": "Bengaluru Urban",
                "state": "Karnataka",
                "pincode": "560092",
                "landmark": "Near Hebbal Lake",
                "idempotency_key": "idem-urban-upi-1",
            })
            assert rzp_res.status_code == 200
            rzp_json = rzp_res.json()
            assert rzp_json["payment_type"] == "razorpay"
            assert db.store["orders"][1]["shipping_address"] == "42, Flat 304, Palm Grove, 1st Main, Sahakara Nagar, Bengaluru Urban, Karnataka, 560092"

            ver = client.post("/api/v1/payments/verify-payment", json={
                "razorpay_payment_id": "pay_urban_1",
                "razorpay_order_id": rzp_json["razorpay_order_id"],
                "razorpay_signature": "sig_ok",
                "order_ref": rzp_json["order_ref"],
            })
            assert ver.status_code == 200
            assert db.store["products"][0]["stock_quantity"] == 22

        # 7. Nursery PIN restriction returns structured address_validation referencing pincode
        nursery_pin = client.post("/api/v1/payments/create-checkout-session", json={
            "items": [{"id": "sapling-1", "name": "Coconut Sapling", "quantity": 1}],
            "payment_method": "cod",
            "village": "Sonipat",
            "district": "Sonipat",
            "state": "Haryana",
            "pincode": "131001",
        })
        assert nursery_pin.status_code == 400
        assert nursery_pin.json()["error_type"] == "address_validation"
        assert "pincode" in nursery_pin.json()["missing_fields"]
    finally:
        app.dependency_overrides.clear()
