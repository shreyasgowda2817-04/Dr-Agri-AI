import io
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from bson import ObjectId
from fastapi import HTTPException
from PIL import Image
from starlette.requests import Request
from starlette.responses import Response

from app.api.routes.ads import get_eligible_ads, resume_my_campaign
from app.api.routes.auth import (
    OtpRequestPayload,
    OtpVerifyPayload,
    ResetPasswordRequest,
    VerifiedRegistration,
    register,
    request_mobile_otp,
    request_signup_code,
    reset_password,
    verify_mobile_otp,
)
from app.api.routes.calendar import complete_task
from app.api.routes.organizations import delete_organization, get_all_organizations
from app.api.routes.payments import VerifyPaymentRequest, verify_payment
from app.api.routes.predict import predict_disease
from app.api.routes.subscriptions import VerifySubscriptionPaymentRequest, verify_subscription_payment
from app.api.routes.weather import WEATHER_CACHE, get_weather_for_user_internal
from app.core.security import create_access_token, create_reset_token, hash_token
from app.models.mongo_models import UserRole
from app.models.user import UserCreate, UserResponse
from app.services.ml_service import assess_image_quality


from collections import defaultdict


def _make_mock_db():
    collections = defaultdict(MagicMock)
    db = MagicMock()
    db.__getitem__.side_effect = lambda name: collections[name]
    return db


def _make_request(client_ip="127.0.0.1"):
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/",
        "headers": [(b"user-agent", b"pytest-client")],
        "client": (client_ip, 12345),
    }
    return Request(scope)


def _farmer_user(uid="farmer_1"):
    return UserResponse(
        id=uid,
        name="Ramesh",
        email="ramesh@example.com",
        role=UserRole.FARMER,
        is_active=True,
        tier="basic",
        location="Mandya, Karnataka",
    )


@pytest.mark.asyncio
async def test_public_register_blocks_admin_role_escalation():
    stored_otps = []
    mock_db = _make_mock_db()
    mock_db["users"].find_one = AsyncMock(return_value=None)
    mock_db["users"].insert_one = AsyncMock()
    mock_db["refresh_tokens"].insert_one = AsyncMock()
    mock_db["email_otps"].delete_many = AsyncMock()
    mock_db["email_otps"].insert_one = AsyncMock(side_effect=lambda doc: stored_otps.append(doc))
    mock_db["email_otps"].find_one = AsyncMock(side_effect=lambda q: stored_otps[-1] if stored_otps else None)
    mock_db["email_otps"].find_one_and_delete = AsyncMock(side_effect=lambda q: stored_otps.pop() if stored_otps else None)
    mock_db["email_otp_rate_limits"].find_one = AsyncMock(return_value=None)
    mock_db["email_otp_rate_limits"].delete_many = AsyncMock()
    mock_db["email_otp_rate_limits"].insert_one = AsyncMock()
    mock_db["security_audit_logs"].insert_one = AsyncMock()

    sent_mock = AsyncMock(return_value={"sent": True, "channel": "email"})
    challenge_payload = UserCreate(
        name="Sneaky User",
        email="sneaky@example.com",
        password="StrongPassword123",
        role=UserRole.ADMIN,
        accepted_terms=True,
    )
    with patch("app.api.routes.auth._email_provider_configured", return_value=True), patch(
        "app.api.routes.auth.send_auth_otp_email", new=sent_mock
    ):
        await request_signup_code(_make_request(), challenge_payload, db=mock_db)
    sent_otp = sent_mock.call_args.args[1]

    payload = VerifiedRegistration(
        name="Sneaky User",
        email="sneaky@example.com",
        password="StrongPassword123",
        role=UserRole.ADMIN,
        accepted_terms=True,
        otp=sent_otp,
    )
    res = await register(_make_request(), Response(), payload, db=mock_db)
    assert res["user"].role == UserRole.FARMER
    inserted_user = mock_db["users"].insert_one.call_args[0][0]
    assert inserted_user["role"] == UserRole.FARMER


@pytest.mark.asyncio
async def test_mobile_otp_request_and_verify_flow():
    stored_otps = []
    mock_db = _make_mock_db()
    mock_db["otp_codes"].delete_many = AsyncMock()
    mock_db["otp_codes"].delete_one = AsyncMock()

    async def insert_otp(doc):
        stored_otps.append(doc)

    mock_db["otp_codes"].insert_one = AsyncMock(side_effect=insert_otp)
    mock_db["otp_codes"].find_one = AsyncMock(side_effect=lambda q: stored_otps[-1] if stored_otps else None)
    mock_db["otp_codes"].update_one = AsyncMock()
    mock_db["users"].find_one = AsyncMock(return_value=None)
    mock_db["users"].insert_one = AsyncMock()
    mock_db["refresh_tokens"].insert_one = AsyncMock()

    req_res = await request_mobile_otp(
        _make_request(),
        OtpRequestPayload(phone="9876543210"),
        db=mock_db,
    )
    assert req_res["phone"] == "+919876543210"
    otp_code = req_res["dev_otp_preview"]

    # Wrong OTP fails
    with pytest.raises(HTTPException) as bad_exc:
        await verify_mobile_otp(
            _make_request(),
            Response(),
            OtpVerifyPayload(phone="9876543210", otp="000000"),
            db=mock_db,
        )
    assert bad_exc.value.status_code == 401

    # Valid OTP succeeds and creates farmer session
    ok_res = await verify_mobile_otp(
        _make_request(),
        Response(),
        OtpVerifyPayload(phone="9876543210", otp=otp_code),
        db=mock_db,
    )
    assert "access_token" in ok_res
    assert ok_res["user"].phone == "+919876543210"


@pytest.mark.asyncio
async def test_reset_password_rejects_regular_access_token_and_replay():
    mock_db = MagicMock()
    access_jwt = create_access_token("u1")
    with pytest.raises(HTTPException) as exc:
        await reset_password(ResetPasswordRequest(token=access_jwt, new_password="NewPassword@123"), db=mock_db)
    assert exc.value.status_code == 400

    # Valid reset token works once and fails on replay
    reset_jwt = create_reset_token("u1")
    mock_db["password_reset_tokens"].find_one_and_update = AsyncMock(side_effect=[{"jti": "x"}, None])
    mock_db["users"].find_one = AsyncMock(return_value={"_id": ObjectId(), "id": "u1"})
    mock_db["users"].update_one = AsyncMock()
    mock_db["refresh_tokens"].update_many = AsyncMock()

    ok = await reset_password(ResetPasswordRequest(token=reset_jwt, new_password="NewPassword@123"), db=mock_db)
    assert "successfully" in ok["message"].lower()

    with pytest.raises(HTTPException) as replay_exc:
        await reset_password(ResetPasswordRequest(token=reset_jwt, new_password="NewPassword@123"), db=mock_db)
    assert replay_exc.value.status_code == 400


@pytest.mark.asyncio
async def test_subscription_mock_order_rejected_when_mock_disabled():
    mock_db = MagicMock()
    mock_db["subscriptions"].find_one = AsyncMock(return_value=None)
    farmer = _farmer_user()
    req = VerifySubscriptionPaymentRequest(
        plan_id="monthly",
        razorpay_order_id="order_mock_attacker123",
        razorpay_payment_id="pay_fake",
        razorpay_signature="sig_fake",
    )
    with patch("app.api.routes.subscriptions.settings.ALLOW_MOCK_PAYMENTS", False):
        with pytest.raises(HTTPException) as exc:
            await verify_subscription_payment(req, current_user=farmer, db=mock_db)
        assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_ad_resume_blocked_for_pending_and_ad_outage_safe():
    mock_db = MagicMock()
    adv = UserResponse(id="adv_1", name="SeedCo", email="adv@seed.co", role=UserRole.ADVERTISER, is_active=True)

    # Pending ad cannot be resumed directly
    mock_db["ads"].find_one = AsyncMock(return_value={"id": "ad_1", "advertiser_id": "adv_1", "status": "pending"})
    with pytest.raises(HTTPException) as exc:
        await resume_my_campaign("ad_1", current_user=adv, db=mock_db)
    assert exc.value.status_code == 400

    # Ad outage leaves endpoint gracefully empty
    mock_db["ads"].find.side_effect = RuntimeError("DB timeout")
    ads = await get_eligible_ads(placement="dashboard", current_user=None, db=mock_db)
    assert ads == []


@pytest.mark.asyncio
async def test_payment_verify_idempotency_deducts_stock_once():
    mock_db = _make_mock_db()
    farmer = _farmer_user()
    order_doc = {
        "id": "ord_1",
        "order_ref": "ORD-1234",
        "user_id": farmer.id,
        "status": "pending",
        "total_amount": 500.0,
        "items": [{"id": "prod_1", "name": "Neem Oil", "quantity": 2}],
    }
    mock_db["orders"].find_one = AsyncMock(side_effect=[None, order_doc, None, {**order_doc, "status": "completed"}])
    mock_db["orders"].find_one_and_update = AsyncMock(side_effect=[{**order_doc, "status": "completed"}, None])
    mock_db["products"].find_one = AsyncMock(return_value={"id": "prod_1", "name": "Neem Oil", "stock_quantity": 10})
    mock_db["products"].find_one_and_update = AsyncMock(return_value={"id": "prod_1", "stock_quantity": 8})
    mock_db["inventory_logs"].insert_one = AsyncMock()
    mock_db["shipments"].update_one = AsyncMock()
    mock_db["delivery_status_history"].insert_one = AsyncMock()

    mock_rzp = MagicMock()
    mock_rzp.utility.verify_payment_signature = MagicMock()

    req = VerifyPaymentRequest(
        razorpay_payment_id="pay_123",
        razorpay_order_id="order_123",
        razorpay_signature="sig_123",
        order_ref="ORD-1234",
    )

    with patch("app.api.routes.payments.rzp_client", mock_rzp), patch("app.api.routes.payments.send_purchase_receipt", AsyncMock()):
        res1 = await verify_payment(req, current_user=farmer, db=mock_db)
        assert res1["order_id"] == "ord_1"
        assert mock_db["products"].find_one_and_update.call_count == 1

        # Second repeat notification must be idempotent and NOT deduct stock again
        res2 = await verify_payment(req, current_user=farmer, db=mock_db)
        assert res2.get("idempotent") is True
        assert mock_db["products"].find_one_and_update.call_count == 1


@pytest.mark.asyncio
async def test_calendar_complete_marks_completed_and_weather_uses_farm_coordinates():
    mock_db = MagicMock()
    farmer = _farmer_user()
    mock_db["crop_tasks"].update_one = AsyncMock(return_value=MagicMock(matched_count=1))

    res = await complete_task("task_1", current_user=farmer, db=mock_db)
    assert res["is_completed"] is True
    update_arg = mock_db["crop_tasks"].update_one.call_args[0][1]["$set"]
    assert update_arg["is_completed"] is True

    # Weather uses farms.py latitude/longitude fields
    WEATHER_CACHE.clear()
    mock_cursor = MagicMock()
    mock_cursor.to_list = AsyncMock(return_value=[{"latitude": 12.52, "longitude": 76.90, "location_name": "Mandya Plot"}])
    mock_db["farm_plots"].find.return_value = mock_cursor

    with patch("app.api.routes.weather.settings.OPENWEATHERMAP_API_KEY", "test_key"), patch(
        "app.api.routes.weather.fetch_weather_from_api",
        AsyncMock(return_value=MagicMock(location_name="Mandya Plot", is_stale=False)),
    ) as mock_fetch:
        w = await get_weather_for_user_internal(farmer, mock_db)
        assert w.location_name == "Mandya Plot"
        mock_fetch.assert_awaited_once()
        assert mock_fetch.call_args[0][0] == 12.52
        assert mock_fetch.call_args[0][1] == 76.90


def test_image_quality_flags_dark_and_blurry_images():
    # Pure black image -> too_dark
    buf_dark = io.BytesIO()
    Image.new("RGB", (200, 200), (0, 0, 0)).save(buf_dark, format="JPEG")
    dark_res = assess_image_quality(buf_dark.getvalue())
    assert dark_res["ok"] is False
    assert dark_res["reason"] == "too_dark"

    # Flat uniform mid-gray image -> blurry / low contrast
    buf_flat = io.BytesIO()
    Image.new("RGB", (200, 200), (120, 120, 120)).save(buf_flat, format="JPEG")
    flat_res = assess_image_quality(buf_flat.getvalue())
    assert flat_res["ok"] is False
    assert flat_res["reason"] == "blurry"


@pytest.mark.asyncio
async def test_uncertain_scan_withholds_products_and_unconfirmed_severity():
    farmer = _farmer_user()
    mock_db = _make_mock_db()
    mock_db["users"].find_one = AsyncMock(return_value={"id": farmer.id, "tier": "basic", "scan_count": 0})
    mock_db["users"].update_one = AsyncMock()
    mock_db["products"].find.return_value.to_list = AsyncMock(return_value=[{"id": "p1", "name": "Copper", "price": 250, "target_diseases": ["Early Blight"]}])
    inserted_id = ObjectId()
    stored_doc = {}

    async def insert_report(doc):
        stored_doc.update(doc)
        stored_doc["_id"] = inserted_id
        return MagicMock(inserted_id=inserted_id)

    mock_db["disease_reports"].insert_one = AsyncMock(side_effect=insert_report)
    mock_db["disease_reports"].find_one = AsyncMock(side_effect=lambda q: dict(stored_doc))

    buf = io.BytesIO()
    # Textured green leaf-like synthetic image so pixel quality passes
    img = Image.new("RGB", (256, 256), (40, 130, 50))
    for i in range(0, 256, 8):
        for j in range(0, 256, 8):
            img.putpixel((i, j), (180, 210, 90))
    img.save(buf, format="JPEG")

    upload = MagicMock()
    upload.content_type = "image/jpeg"
    upload.read = AsyncMock(return_value=buf.getvalue())

    uncertain_ai = {
        "status": "uncertain_crop",
        "crop_detected": False,
        "crop": {"name": "Unknown", "confidence": 35.0},
        "diagnosis": {"disease_name": "Unclear Leaf", "confidence": 30.0},
    }

    with patch("app.api.routes.predict.predict_image", return_value=uncertain_ai), patch(
        "app.api.routes.predict._upload_or_encode", return_value="data:image/jpeg;base64,abc"
    ):
        report = await predict_disease(file=upload, current_user=farmer, db=mock_db)
        assert report.diagnostic_status == "needs_retake"
        assert report.is_uncertain is True
        assert report.is_validated_severity is False
        assert report.severity == "Unconfirmed"
        assert report.recommended_products == []
        assert report.expert_consultation_required is True
