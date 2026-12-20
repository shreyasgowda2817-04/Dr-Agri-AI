from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.main import app
from app.models.mongo_models import UserRole
from app.models.user import UserResponse


def _make_user(user_id: str, role: UserRole) -> UserResponse:
    return UserResponse(
        id=user_id,
        name="Admin Actor" if role in (UserRole.ADMIN, UserRole.SUPER_ADMIN) else "Regular User",
        email=f"{user_id}@dragri.ai",
        role=role,
        created_at=datetime.now(timezone.utc),
    )


def _collection_mock():
    col = MagicMock()
    col.find_one = AsyncMock(return_value=None)
    col.insert_one = AsyncMock(return_value=MagicMock(inserted_id="oid-1"))
    col.update_one = AsyncMock(return_value=MagicMock(matched_count=1, modified_count=1))
    col.update_many = AsyncMock(return_value=MagicMock(matched_count=1, modified_count=1))
    col.delete_one = AsyncMock(return_value=MagicMock(deleted_count=1))
    col.delete_many = AsyncMock(return_value=MagicMock(deleted_count=1))
    col.count_documents = AsyncMock(return_value=0)
    cursor = MagicMock()
    cursor.sort.return_value = cursor
    cursor.limit.return_value = cursor
    cursor.to_list = AsyncMock(return_value=[])
    col.find.return_value = cursor
    return col


class _MockDB:
    def __init__(self):
        self._cols = {}

    def __getitem__(self, name: str):
        if name not in self._cols:
            self._cols[name] = _collection_mock()
        return self._cols[name]


def test_admin_endpoints_enforce_authentication_and_rbac():
    client = TestClient(app)

    # 1. Unauthenticated requests -> 401
    for path in [
        "/api/v1/admin/users",
        "/api/v1/admin/analytics",
        "/api/v1/admin/products",
        "/api/v1/admin/orders",
        "/api/v1/admin/audit-logs",
        "/api/v1/admin/settings",
    ]:
        resp = client.get(path)
        assert resp.status_code == 401, f"{path} returned {resp.status_code}"

    # 2. Authenticated FARMER or AGRONOMY_EXPERT -> 403
    farmer = _make_user("farmer-99", UserRole.FARMER)
    expert = _make_user("expert-99", UserRole.AGRONOMY_EXPERT)
    for caller in (farmer, expert):
        app.dependency_overrides[get_current_user] = lambda u=caller: u
        try:
            for path in [
                "/api/v1/admin/users",
                "/api/v1/admin/analytics",
                "/api/v1/admin/orders",
                "/api/v1/admin/settings",
                "/api/v1/admin/audit-logs",
            ]:
                resp = client.get(path)
                assert resp.status_code == 403, f"{caller.role} on {path} returned {resp.status_code}"
        finally:
            app.dependency_overrides.clear()


def test_admin_users_handles_legacy_docs_and_audit_logs_are_immutable():
    admin = _make_user("super-1", UserRole.SUPER_ADMIN)
    db = _MockDB()
    # Include a legacy phone/guest record with 1-char name, missing id (only _id), and lowercase 'admin' role
    legacy_rows = [
        {"_id": "507f1f77bcf86cd799439011", "name": "A", "email": None, "role": "admin", "password_hash": "secret_hash"},
        {"id": "u-farmer", "name": "Suresh", "email": "suresh@farm.in", "role": "FARMER", "is_active": False},
    ]
    db["users"].find.return_value.to_list = AsyncMock(return_value=legacy_rows)

    app.dependency_overrides[get_current_user] = lambda: admin
    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        client = TestClient(app)
        res = client.get("/api/v1/admin/users")
        assert res.status_code == 200
        body = res.json()
        assert len(body) == 2
        assert body[0]["role"] == "ADMIN"
        assert "password_hash" not in body[0]
        assert body[1]["is_active"] is False

        # Audit logs reject mutations (immutable ledger)
        assert client.put("/api/v1/admin/audit-logs", json={}).status_code == 405
        assert client.delete("/api/v1/admin/audit-logs").status_code == 405
        assert client.post("/api/v1/admin/audit-logs", json={}).status_code == 405
    finally:
        app.dependency_overrides.clear()


def test_admin_mutations_record_audit_logs_and_guard_self_lockout():
    admin = _make_user("admin-root", UserRole.SUPER_ADMIN)
    db = _MockDB()

    app.dependency_overrides[get_current_user] = lambda: admin
    app.dependency_overrides[get_mongo_db] = lambda: db
    try:
        client = TestClient(app)

        # Self-demotion & self-deletion blocked cleanly with 400
        db["users"].find_one = AsyncMock(return_value={"id": "admin-root", "role": "SUPER_ADMIN"})
        assert client.put("/api/v1/admin/users/admin-root/role", json={"role": "FARMER"}).status_code == 400
        assert client.put("/api/v1/admin/users/admin-root", json={"is_active": False}).status_code == 400
        assert client.delete("/api/v1/admin/users/admin-root").status_code == 400

        # Suspend target user -> revokes refresh tokens + logs SUSPEND_USER
        db["users"].find_one = AsyncMock(return_value={"id": "u-5", "role": "FARMER", "is_active": True})
        res_susp = client.put("/api/v1/admin/users/u-5", json={"is_active": False})
        assert res_susp.status_code == 200
        assert db["refresh_tokens"].update_many.await_count == 1
        assert db["audit_logs"].insert_one.await_args_list[-1].args[0]["action"] == "SUSPEND_USER"

        # Expert verification -> logs VERIFY_EXPERT
        db["users"].find_one = AsyncMock(return_value={"id": "exp-2", "role": "AGRONOMY_EXPERT"})
        res_exp = client.patch("/api/v1/admin/experts/exp-2/verify", json={"is_verified": True})
        assert res_exp.status_code == 200
        assert db["audit_logs"].insert_one.await_args_list[-1].args[0]["action"] == "VERIFY_EXPERT"

        # Order status update -> updates shipment + logs UPDATE_ORDER_STATUS
        db["orders"].find_one = AsyncMock(return_value={"id": "ord-id-1", "order_ref": "ORD-ABC", "status": "processing"})
        res_ord = client.patch("/api/v1/admin/orders/ORD-ABC/status", json={"status": "shipped"})
        assert res_ord.status_code == 200
        assert db["shipments"].update_one.await_count == 1
        assert db["audit_logs"].insert_one.await_args_list[-1].args[0]["action"] == "UPDATE_ORDER_STATUS"

        # Subscription update -> syncs user tier + logs UPDATE_SUBSCRIPTION
        db["subscriptions"].find_one = AsyncMock(
            return_value={"id": "sub-1", "user_id": "u-5", "status": "active", "end_date": datetime.now(timezone.utc) + timedelta(days=5)}
        )
        res_sub = client.patch("/api/v1/admin/subscriptions/sub-1", json={"status": "cancelled", "extend_days": 15})
        assert res_sub.status_code == 200
        assert db["audit_logs"].insert_one.await_args_list[-1].args[0]["action"] == "UPDATE_SUBSCRIPTION"

        # System settings GET & PUT -> persists to platform_settings + logs UPDATE_SYSTEM_SETTINGS
        db["platform_settings"].find_one = AsyncMock(return_value={"id": "global_platform_settings", "site_name": "Dr Agri AI", "free_scan_limit": 8})
        res_set = client.put("/api/v1/admin/settings", json={"free_scan_limit": 8, "maintenance_mode": False})
        assert res_set.status_code == 200
        assert res_set.json()["free_scan_limit"] == 8
        assert "integrations" in res_set.json()
        assert db["audit_logs"].insert_one.await_args_list[-1].args[0]["action"] == "UPDATE_SYSTEM_SETTINGS"
    finally:
        app.dependency_overrides.clear()
