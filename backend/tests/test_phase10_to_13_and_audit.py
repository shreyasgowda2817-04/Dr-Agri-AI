from collections import defaultdict
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api.dependencies import RequireRole, get_current_user
from app.main import app
from app.api.routes.admin import (
    OrderRefundRequest,
    ProductCreate,
    RoleUpdate,
    admin_refund_order,
    create_product,
    get_admin_analytics,
    get_admin_audit_logs,
    get_admin_subscriptions,
    update_user_role,
)
from app.api.routes.b2b import (
    B2BInquiryRequest,
    create_b2b_inquiry,
    get_b2b_partners,
    verify_b2b_api_key,
)
from app.api.routes.mlops import get_drift_metrics, trigger_model_retraining
from app.api.routes.oauth import _is_google_oauth_configured, login_google
from app.api.routes.public import get_public_platform_stats
from app.api.routes.reports import get_regional_outbreaks
from app.api.routes.cms import (
    CommunityPostCreate,
    CommunityReplyCreate,
    add_community_reply,
    create_community_post,
)
from app.api.routes.farms import FarmCreate, FarmUpdate, create_farm, update_farm
from app.core.config import settings
from app.models.user import UserResponse, UserRole
from app.services.agronomy_service import calculate_irrigation


def _make_user(uid="u-1", role=UserRole.FARMER):
    return UserResponse(
        id=uid,
        name="Test Actor",
        email=f"{uid}@dragri.ai",
        role=role,
        location="Mysuru",
    )


class _MockMongoDB(defaultdict):
    def __getattr__(self, item):
        return self[item]


def _make_mock_db():
    collections = _MockMongoDB(MagicMock)
    for col in collections.values():
        col.find_one = AsyncMock(return_value=None)
        col.insert_one = AsyncMock()
        col.update_one = AsyncMock(return_value=SimpleNamespace(matched_count=1))
        col.delete_one = AsyncMock(return_value=SimpleNamespace(deleted_count=1))
        col.count_documents = AsyncMock(return_value=0)
    return collections


@pytest.mark.asyncio
async def test_b2b_no_dummy_seeding_or_hardcoded_keys(monkeypatch):
    monkeypatch.delenv("B2B_API_KEYS_JSON", raising=False)
    db = _make_mock_db()
    db["organizations"].find = MagicMock(
        return_value=MagicMock(to_list=AsyncMock(return_value=[]))
    )
    db["organizations"].find_one = AsyncMock(return_value=None)

    partners = await get_b2b_partners(db=db)
    assert partners == []
    db["organizations"].insert_one.assert_not_called()

    with pytest.raises(HTTPException) as exc:
        await verify_b2b_api_key(x_api_key="sk_bank_12345", db=db)
    assert exc.value.status_code == 401

    db["b2b_inquiries"].insert_one = AsyncMock()
    inquiry = await create_b2b_inquiry(
        B2BInquiryRequest(
            partner_id="org-1",
            partner_name="Mandya Co-op",
            crop_name="Tomato",
            volume_tons=12.5,
        ),
        current_user=_make_user(),
        db=db,
    )
    assert inquiry["status"] == "submitted"
    assert inquiry["crop_name"] == "Tomato"
    db["b2b_inquiries"].insert_one.assert_awaited_once()


def test_agronomy_irrigation_deterministic():
    res1 = calculate_irrigation("Tomato", 28.0, "Loamy", 2.0)
    res2 = calculate_irrigation("Tomato", 28.0, "Loamy", 2.0)
    assert res1["daily_average_liters"] == res2["daily_average_liters"]
    assert res1["schedule"] == res2["schedule"]
    assert len({d["liters_recommended"] for d in res1["schedule"]}) == 1


@pytest.mark.asyncio
async def test_oauth_requires_real_credentials(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", None, raising=False)
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_SECRET", None, raising=False)
    assert _is_google_oauth_configured() is False

    req = SimpleNamespace(headers={})
    with pytest.raises(HTTPException) as exc:
        await login_google(req)
    assert exc.value.status_code == 503


@pytest.mark.asyncio
async def test_public_stats_real_counts_and_no_fabricated_reviews():
    db = _make_mock_db()
    db["disease_reports"].count_documents = AsyncMock(return_value=14)
    db["users"].count_documents = AsyncMock(return_value=3)
    db["products"].count_documents = AsyncMock(return_value=9)
    db["crops"].count_documents = AsyncMock(return_value=7)
    db["reviews"].find = MagicMock(
        return_value=MagicMock(
            sort=MagicMock(
                return_value=MagicMock(
                    limit=MagicMock(return_value=MagicMock(to_list=AsyncMock(return_value=[])))
                )
            )
        )
    )

    stats = await get_public_platform_stats(db=db)
    assert stats["scans_completed"] == 14
    assert stats["verified_experts"] == 3
    assert stats["marketplace_products"] == 9
    assert stats["verified_reviews"] == []


@pytest.mark.asyncio
async def test_admin_rbac_audit_trail_analytics_and_refund_guard(monkeypatch):
    farmer = _make_user("farmer-1", UserRole.FARMER)
    role_guard = RequireRole([UserRole.ADMIN, UserRole.SUPER_ADMIN])
    with pytest.raises(HTTPException) as exc_rbac:
        await role_guard(current_user=farmer)
    assert exc_rbac.value.status_code == 403

    # Verify HTTP RBAC via FastAPI route too
    app.dependency_overrides[get_current_user] = lambda: farmer
    try:
        client = TestClient(app)
        resp = client.get("/api/v1/admin/analytics")
        assert resp.status_code == 403
    finally:
        app.dependency_overrides.clear()

    admin = _make_user("admin-1", UserRole.SUPER_ADMIN)
    db = _make_mock_db()
    db["users"].find_one = AsyncMock(return_value={"id": "u-2", "role": "FARMER"})
    db["users"].update_one = AsyncMock()
    db["audit_logs"].insert_one = AsyncMock()
    db["products"].insert_one = AsyncMock()

    await update_user_role("u-2", RoleUpdate(role="AGRONOMY_EXPERT"), current_admin=admin, db=db)
    await create_product(
        ProductCreate(name="Neem Cake", category="Organic Fertilizer", price=299.0),
        current_admin=admin,
        db=db,
    )
    assert db["audit_logs"].insert_one.await_count == 2

    db["audit_logs"].find = MagicMock(
        return_value=MagicMock(
            sort=MagicMock(
                return_value=MagicMock(
                    limit=MagicMock(return_value=MagicMock(to_list=AsyncMock(return_value=[{"id": "a1", "action": "CREATE_PRODUCT"}])))
                )
            )
        )
    )
    logs = await get_admin_audit_logs(current_admin=admin, db=db)
    assert len(logs) == 1

    db["users"].count_documents = AsyncMock(return_value=5)
    db["disease_reports"].count_documents = AsyncMock(return_value=2)
    db["consultations"].count_documents = AsyncMock(return_value=1)
    db["products"].count_documents = AsyncMock(return_value=4)
    db["ads"].count_documents = AsyncMock(return_value=0)
    db["tickets"].count_documents = AsyncMock(return_value=0)
    db["error_logs"].count_documents = AsyncMock(return_value=0)
    db["b2b_inquiries"].count_documents = AsyncMock(return_value=1)
    db["orders"].find = MagicMock(
        return_value=MagicMock(to_list=AsyncMock(return_value=[{"total_amount": 450.0, "status": "completed"}]))
    )
    analytics = await get_admin_analytics(current_admin=admin, db=db)
    assert analytics["total_users"] == 5
    assert analytics["orders_revenue_inr"] == 450.0

    soon = datetime.now(timezone.utc) + timedelta(days=3)
    db["subscriptions"].find = MagicMock(
        return_value=MagicMock(
            sort=MagicMock(
                return_value=MagicMock(
                    limit=MagicMock(
                        return_value=MagicMock(
                            to_list=AsyncMock(
                                return_value=[{"id": "sub1", "status": "active", "end_date": soon}]
                            )
                        )
                    )
                )
            )
        )
    )
    sub_res = await get_admin_subscriptions(current_admin=admin, db=db)
    assert sub_res["expiring_soon_count"] == 1

    monkeypatch.setattr(settings, "RAZORPAY_KEY_ID", "", raising=False)
    monkeypatch.setattr(settings, "RAZORPAY_KEY_SECRET", "", raising=False)
    db["orders"].find_one = AsyncMock(
        return_value={"order_ref": "ORD-1", "payment_method": "upi", "razorpay_payment_id": "pay_123", "status": "completed"}
    )
    with pytest.raises(HTTPException) as exc_refund:
        await admin_refund_order("ORD-1", OrderRefundRequest(reason="damaged"), current_admin=admin, db=db)
    assert exc_refund.value.status_code == 503


@pytest.mark.asyncio
async def test_mlops_zero_mock_drift_and_blocked_retrain():
    admin = _make_user("admin-1", UserRole.SUPER_ADMIN)
    db = _make_mock_db()
    db.disease_reports.aggregate = MagicMock(
        return_value=MagicMock(to_list=AsyncMock(return_value=[]))
    )
    db.training_jobs.insert_one = AsyncMock()

    metrics = await get_drift_metrics(current_admin=admin, db_mongo=db)
    assert metrics["class_failures"] == []
    assert metrics["regional_drift"] == []
    assert metrics["retraining_available"] is False

    with pytest.raises(HTTPException) as exc:
        await trigger_model_retraining(current_admin=admin, db_mongo=db)
    assert exc.value.status_code == 501


@pytest.mark.asyncio
async def test_regional_outbreaks_masks_single_farm_privacy():
    db = _make_mock_db()
    db["disease_reports"].find = MagicMock(
        return_value=MagicMock(
            sort=MagicMock(
                return_value=MagicMock(
                    limit=MagicMock(
                        return_value=MagicMock(
                            to_list=AsyncMock(
                                return_value=[
                                    {"user_id": "f1", "region": "Mandya", "disease_name": "Tomato___Early_blight"},
                                    {"user_id": "f2", "region": "Mandya", "disease_name": "Tomato___Early_blight"},
                                    {"user_id": "f3", "region": "Hassan", "disease_name": "Potato___Late_blight"},
                                ]
                            )
                        )
                    )
                )
            )
        )
    )
    res = await get_regional_outbreaks(crop=None, current_user=_make_user(), db=db)
    regions_map = {r["region"]: r for r in res["regions"]}
    assert "Mandya" in regions_map
    assert "Hassan" not in regions_map
    assert "Combined Low-Density Districts (Privacy Masked)" in regions_map


@pytest.mark.asyncio
async def test_farm_boundary_points_and_community_discussion_persistence():
    farmer = _make_user("farmer-2", UserRole.FARMER)
    db = _make_mock_db()
    db["farm_plots"].insert_one = AsyncMock()
    boundary = [[12.5, 76.9], [12.51, 76.9], [12.51, 76.91]]

    created = await create_farm(
        FarmCreate(name="Canal Plot", area_acres=3.5, boundary_points=boundary),
        current_user=farmer,
        db=db,
    )
    assert created["boundary_points"] == boundary

    new_boundary = [[12.5, 76.9], [12.52, 76.92], [12.5, 76.93]]
    base_doc = {"id": created["id"], "user_id": "farmer-2", "name": "Canal Plot", "area_acres": 3.5}
    db["farm_plots"].find_one = AsyncMock(side_effect=[base_doc, {**base_doc, "boundary_points": new_boundary}])
    db["farm_plots"].update_one = AsyncMock()
    db["crops"].find = MagicMock(return_value=MagicMock(to_list=AsyncMock(return_value=[])))
    updated = await update_farm(
        created["id"],
        FarmUpdate(name="Canal Plot", area_acres=3.5, boundary_points=new_boundary),
        current_user=farmer,
        db=db,
    )
    assert updated["boundary_points"] == new_boundary

    db["community_posts"].insert_one = AsyncMock()
    post = await create_community_post(
        CommunityPostCreate(title="Yellowing tomato leaves", content="Seeing lower leaf chlorosis after heavy rain", crop_tag="Tomato"),
        current_user=farmer,
        db=db,
    )
    assert post["title"] == "Yellowing tomato leaves"

    expert = _make_user("expert-1", UserRole.AGRONOMY_EXPERT)
    db["community_posts"].find_one = AsyncMock(return_value=post)
    db["community_posts"].update_one = AsyncMock()
    reply = await add_community_reply(
        post["id"],
        CommunityReplyCreate(message="Check drainage and consider neem oil / micronutrient foliar spray."),
        current_user=expert,
        db=db,
    )
    assert reply["author_role"] == "AGRONOMY_EXPERT"
