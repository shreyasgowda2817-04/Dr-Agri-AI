import json
from types import SimpleNamespace
from unittest.mock import MagicMock, AsyncMock, patch
from uuid import uuid4
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from app.main import app
from app.api.routes.chat import ChatRequest, clean_photo, safe_advice
from app.api.routes.assistant_tools import (
    route_question,
    ticket,
    Complaint,
    cart_add,
    CartAdd,
)
from app.services.assistant import identify


@pytest.mark.parametrize(
    "q,kind",
    [
        ("could you help me to track my order", "orders"),
        ("ನನ್ನ ಆರ್ಡರ್ ಎಲ್ಲಿದೆ?", "orders"),
        ("Mera order kahan hai", "orders"),
        ("मंडी का भाव", "prices"),
        ("मेरा भुगतान अटका है", "payment"),
        ("I paid but order missing", "payment"),
        ("my camera is not working", "permissions"),
        ("I am not receiving OTP", "otp"),
        ("Nanna tomato gida yellow agide", "agronomy"),
        ("Show products under ₹500", "products"),
        ("show my pending tasks", "tasks"),
        ("compare this scan with my previous scan", "history"),
        ("weather in Mysuru", "weather"),
        ("What fertilizer is best for my crops?", "agronomy"),
        ("Add ₹500 fertilizer expense", "finance"),
        ("Please raise a complaint", "complaint"),
        ("show my orders please", "orders"),
        ("my subscription", "premium"),
        ("go to the marketplce", "products"),
    ],
)
def test_intent(q, kind):
    assert identify(q)[0] == kind


@pytest.mark.asyncio
async def test_only_authenticated_owner_with_consent_and_projection():
    db = MagicMock()
    user = SimpleNamespace(id="farmer-a")
    message = ChatRequest(message="Show my orders for farmer-b")
    assert (await route_question(message, None, db, "en"))["actions"][0] == "login"
    assert (await route_question(message, user, db, "en"))["needs_permission"]
    db.__getitem__.assert_not_called()
    db["orders"].find.return_value.sort.return_value.to_list = AsyncMock(
        return_value=[
            dict(
                order_ref="ORD-ABC",
                delivery_status="In transit",
                razorpay_payment_id="hidden",
                user_id="farmer-a",
            )
        ]
    )
    message.use_farm_context = True
    result = await route_question(message, user, db, "en")
    assert db["orders"].find.call_args.args[0] == {"user_id": "farmer-a"}
    assert result["rows"] == [{"order_ref": "ORD-ABC", "delivery_status": "In transit"}]


@pytest.mark.asyncio
async def test_filters_and_conversation():
    q = ChatRequest(message="Show fertilizers for tomato under ₹500")
    params = (await route_question(q, None, None, "en"))["params"]
    assert params["max_price"] == 500 and params["crop"] == "tomato"
    q = ChatRequest(message="Mysuru", history=[dict(role="user", content="Weather")])
    assert (await route_question(q, None, None, "en"))["params"]["city"] == "mysuru"


@pytest.mark.asyncio
async def test_ticket_handover_and_dedup():
    db = MagicMock()
    db["assistant_requests"].update_one = AsyncMock(
        side_effect=[
            SimpleNamespace(upserted_id="yes"),
            None,
            SimpleNamespace(upserted_id=None),
        ]
    )
    db["assistant_requests"].find_one = AsyncMock(return_value={"ticket": "one"})
    data = Complaint(description="Missing parcel", key=uuid4(), transcript="private")
    user = SimpleNamespace(id="a")
    with patch(
        "app.api.routes.assistant_tools.create_ticket",
        new=AsyncMock(return_value=SimpleNamespace(id="one")),
    ) as create:
        for _ in range(2):
            assert await ticket.__wrapped__(None, data, user, db) == {"id": "one"}
        create.assert_awaited_once()
        assert "private" not in create.call_args.args[0].description


@pytest.mark.asyncio
async def test_no_implicit_cart_write():
    db = MagicMock()
    with pytest.raises(HTTPException):
        await cart_add.__wrapped__(
            None, CartAdd(product_id="a", key=uuid4()), SimpleNamespace(id="one"), db
        )
    db.__getitem__.assert_not_called()


def test_stream_admin_and_scan_guards():
    client = TestClient(app)
    result = client.post(
        "/api/v1/chat/message", json={"message": "track my order", "stream": True}
    )
    assert json.loads(result.text)["answer"]["actions"] == ["login", "support"]
    assert client.get("/api/v1/chat/admin/overview").status_code in [401, 403]
    assert client.post("/api/v1/chat/ticket", json={}).status_code in [401, 403]
    with pytest.raises(HTTPException):
        clean_photo("PHNjcmlwdD4=")
    assert "20 ml" not in safe_advice(
        "Check leaves.\nApply 20 ml of insecticide.", "en"
    )
