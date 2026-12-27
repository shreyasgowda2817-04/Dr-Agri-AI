from collections import defaultdict
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from bson import ObjectId

from app.api.routes.calendar import complete_task, create_task, CropTaskCreate
from app.api.routes.chat import (
    ChatFeedbackRequest,
    ChatRequest,
    chat_with_agri_bot,
    submit_chat_feedback,
)
from app.api.routes.consultations import (
    CallRequest,
    cancel_call,
    get_call_status,
    get_farmer_crops,
    initiate_call,
)
from app.api.routes.farms import CropPhotoPayload, _serialize_crop, add_crop_progress_photo
from app.api.routes.finance import get_finance_summary, parse_receipt_ocr
from app.models.user import UserResponse, UserRole


def _make_farmer(uid="farmer-p6", role=UserRole.FARMER):
    return UserResponse(
        id=uid,
        name="Basavaraj",
        email=f"{uid}@farm.in",
        role=role,
        location="Mandya",
    )


def _make_mock_db():
    collections = defaultdict(MagicMock)
    for col in collections.values():
        col.find_one = AsyncMock(return_value=None)
        col.insert_one = AsyncMock()
        col.update_one = AsyncMock()
    return collections


@pytest.mark.asyncio
async def test_phase6_chat_modes_consent_and_feedback():
    db = _make_mock_db()
    db["farm_plots"].find = MagicMock(
        return_value=MagicMock(to_list=AsyncMock(return_value=[{"name": "Secret Plot", "area_acres": 4}]))
    )
    db["crops"].find = MagicMock(return_value=MagicMock(to_list=AsyncMock(return_value=[])))

    farmer = _make_farmer()
    req = ChatRequest(
        message="What fertilizer should I apply for tomato?",
        language="en-US",
        answer_mode="short",
        use_farm_context=False,
    )
    res = await chat_with_agri_bot(req, current_user=farmer, db=db)
    assert res.answer_mode == "short"
    assert len(res.follow_up_suggestions) > 0
    assert len(res.citations) > 0
    assert any(a["path"] == "/consult" for a in res.quick_actions)
    # Opting out of farm context must avoid reading user farm_plots
    db["farm_plots"].find.assert_not_called()

    db["ai_feedback"].insert_one = AsyncMock()
    fb = await submit_chat_feedback(
        ChatFeedbackRequest(message_id="m1", rating="up", query="fertilizer", reply="use npk"),
        current_user=farmer,
        db=db,
    )
    assert fb["success"] is True
    db["ai_feedback"].insert_one.assert_awaited_once()


@pytest.mark.asyncio
async def test_phase7_crop_telemetry_photos_and_plot_isolated_tasks():
    planting = datetime.now(timezone.utc) - timedelta(days=45)
    serialized = _serialize_crop(
        {
            "id": "crop-1",
            "farm_id": "plot-a",
            "crop_name": "Tomato",
            "planting_date": planting,
            "area_acres": 2.0,
        }
    )
    assert serialized["growth_progress_pct"] >= 50
    assert serialized["expected_harvest_date"] is not None
    assert serialized["yield_estimate"]["is_validated"] is True
    assert serialized["yield_estimate"]["min_quintals"] == 180.0

    # Photo upload
    db = _make_mock_db()
    farmer = _make_farmer()
    db["crops"].find_one = AsyncMock(return_value={"id": "crop-1", "user_id": farmer.id, "images": []})
    db["crops"].update_one = AsyncMock()
    photo_res = await add_crop_progress_photo(
        "crop-1",
        CropPhotoPayload(image_url="data:image/jpeg;base64,abc", stage="Flowering", notes="Healthy bloom"),
        current_user=farmer,
        db=db,
    )
    assert photo_res["success"] is True
    assert photo_res["total_photos"] == 1

    # Register same crop on two plots & complete task on plot A -> plot B unchanged
    tasks_store = {}
    crops_map = {
        "tom-a": {"id": "tom-a", "user_id": farmer.id, "farm_id": "plot-a", "crop_name": "Tomato"},
        "tom-b": {"id": "tom-b", "user_id": farmer.id, "farm_id": "plot-b", "crop_name": "Tomato"},
    }

    async def find_crop(filt):
        cid = filt.get("id")
        doc = crops_map.get(cid)
        if doc and doc.get("user_id") == filt.get("user_id"):
            return dict(doc)
        return None

    async def insert_task(doc):
        tasks_store[doc["id"]] = dict(doc)

    async def complete_only_matching(filt, update):
        tid = filt["id"]
        if tid in tasks_store and tasks_store[tid]["user_id"] == filt["user_id"]:
            tasks_store[tid].update(update["$set"])
            return SimpleNamespace(matched_count=1)
        return SimpleNamespace(matched_count=0)

    db["crops"].find_one = AsyncMock(side_effect=find_crop)
    db["crop_tasks"].insert_one = AsyncMock(side_effect=insert_task)
    db["crop_tasks"].update_one = AsyncMock(side_effect=complete_only_matching)

    task_a = await create_task(
        CropTaskCreate(crop_id="tom-a", farm_id="plot-a", task_type="Water", title="Irrigate Plot A"),
        current_user=farmer,
        db=db,
    )
    task_b = await create_task(
        CropTaskCreate(crop_id="tom-b", farm_id="plot-b", task_type="Water", title="Irrigate Plot B"),
        current_user=farmer,
        db=db,
    )

    await complete_task(task_a["id"], current_user=farmer, db=db)
    assert tasks_store[task_a["id"]]["is_completed"] is True
    assert tasks_store[task_b["id"]]["is_completed"] is False


@pytest.mark.asyncio
async def test_phase8_sequential_expert_queue_expiry_cancel_and_consent():
    # Phase 15 hardens the same lifecycle: only verified explicit assignments,
    # CAS rotation and a 403 for access without consent.
    from test_consultations import test_queue_expiry_and_no_shared_default, test_unauthorized_and_consent
    await test_queue_expiry_and_no_shared_default()
    await test_unauthorized_and_consent()


@pytest.mark.asyncio
async def test_phase9_finance_exact_math_and_receipt_ocr():
    db = _make_mock_db()
    farmer = _make_farmer()

    db["expenses"].find = MagicMock(
        return_value=MagicMock(
            to_list=AsyncMock(
                return_value=[
                    {"id": "e1", "category": "Seeds", "amount": 1250.0, "date": datetime.now(timezone.utc)}
                ]
            )
        )
    )
    db["revenues"].find = MagicMock(
        return_value=MagicMock(
            to_list=AsyncMock(
                return_value=[
                    {"id": "r1", "source": "Tomato", "crop_name": "Tomato", "amount": 5000.0, "date": datetime.now(timezone.utc)}
                ]
            )
        )
    )
    db["farm_plots"].find = MagicMock(
        return_value=MagicMock(to_list=AsyncMock(return_value=[{"id": "f1", "area_acres": 2.5}]))
    )

    summary = await get_finance_summary(current_user=farmer, db=db)
    assert summary["total_revenue"] == 5000.0
    assert summary["total_expenses"] == 1250.0
    assert summary["net_profit"] == 3750.0
    assert summary["cost_per_acre"] == 500.0
    assert summary["roi_percent"] == 300.0

    ocr = await parse_receipt_ocr(file=None, ocr_text="Hybrid Tomato Seeds Total Rs 1250.00", current_user=farmer)
    assert ocr["suggested_amount"] == 1250.0
    assert ocr["suggested_category"] == "Seeds"
