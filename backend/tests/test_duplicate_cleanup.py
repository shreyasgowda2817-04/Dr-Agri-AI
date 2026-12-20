import asyncio
import importlib.util
from unittest.mock import patch

from fastapi.routing import APIWebSocketRoute

from app.api.dependencies import _normalize_user_doc
from app.api.websockets import notifications as ws_notifications
from app.main import app
from app.models.user import UserRole
from app.services.email import send_purchase_receipt


def test_role_normalization_handles_legacy_aliases():
    farmer = _normalize_user_doc({"_id": "u1", "name": "Farmer One", "email": "f@example.com", "role": "user"}, "u1")
    expert = _normalize_user_doc({"_id": "u2", "name": "Expert Two", "email": "e@example.com", "role": "agronomist"}, "u2")
    admin = _normalize_user_doc({"_id": "u3", "name": "Admin Three", "email": "a@example.com", "role": "administrator"}, "u3")
    super_admin = _normalize_user_doc({"_id": "u4", "name": "Super Four", "email": "s@example.com", "role": "superadmin"}, "u4")

    assert farmer.role == UserRole.FARMER
    assert expert.role == UserRole.AGRONOMY_EXPERT
    assert admin.role == UserRole.ADMIN
    assert super_admin.role == UserRole.SUPER_ADMIN


def test_email_service_consolidated_without_legacy_mock_module():
    assert importlib.util.find_spec("app.services.email_service") is None
    with patch("app.services.email.NotificationService.send_email") as mock_send:
        ok = asyncio.run(send_purchase_receipt("farmer@example.com", "ORD-101", 499.0))
        assert ok is True
        mock_send.assert_called_once()
        kwargs = mock_send.call_args.kwargs
        assert kwargs["user_email"] == "farmer@example.com"
        assert "ORD-101" in kwargs["subject"]
        assert "499.00" in kwargs["body"]


def test_websocket_routes_have_no_duplicate_double_prefix():
    mount_prefixes = [
        ir.include_context.prefix
        for ir in app.routes
        if getattr(ir, "original_router", None) is ws_notifications.router
    ]
    assert mount_prefixes == [""]

    ws_paths = [
        route.path
        for route in ws_notifications.router.routes
        if isinstance(route, APIWebSocketRoute)
    ]
    assert ws_paths == [
        "/ws/notifications",
        "/ws/notifications/{user_id}",
        "/api/v1/notifications/ws/{user_id}",
    ]
