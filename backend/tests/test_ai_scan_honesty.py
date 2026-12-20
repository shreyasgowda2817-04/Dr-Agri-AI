import io
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from bson import ObjectId
from fastapi import HTTPException
from PIL import Image

from app.api.routes.predict import get_ml_status, predict_disease
from app.api.routes.reports import get_previous_scan_for_comparison
from app.models.mongo_models import UserRole
from app.models.user import UserResponse
from app.services.gemini_service import (
    GeminiAllModelsExhaustedError,
    GeminiAuthError,
)
from app.services.ml_service import (
    detect_image_mime,
    predict_image,
    validate_ai_prediction,
)


def _textured_leaf_bytes(fmt="JPEG") -> bytes:
    img = Image.new("RGB", (256, 256), (40, 130, 50))
    for i in range(0, 256, 8):
        for j in range(0, 256, 8):
            img.putpixel((i, j), (185, 215, 85))
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def _farmer(uid="farmer_scan_1"):
    return UserResponse(
        id=uid,
        name="Savitha",
        email="savitha@farm.in",
        role=UserRole.FARMER,
        is_active=True,
        tier="basic",
    )


def _mock_db():
    cols = defaultdict(MagicMock)
    db = MagicMock()
    db.__getitem__.side_effect = lambda name: cols[name]
    return db


def _upload(raw: bytes, content_type="image/jpeg"):
    up = MagicMock()
    up.content_type = content_type
    up.read = AsyncMock(return_value=raw)
    return up


def test_detect_image_mime_from_magic_bytes():
    assert detect_image_mime(_textured_leaf_bytes("PNG"), "image/jpeg") == "image/png"
    assert detect_image_mime(_textured_leaf_bytes("JPEG"), "application/octet-stream") == "image/jpeg"
    assert detect_image_mime(_textured_leaf_bytes("WEBP"), "image/jpg") == "image/webp"


def test_validate_ai_prediction_rejects_empty_or_invalid_schema():
    ok_empty, out_empty = validate_ai_prediction({})
    assert ok_empty is False
    assert out_empty["status"] == "service_unavailable"
    assert out_empty["diagnosis"]["confidence"] is None

    ok_bad, out_bad = validate_ai_prediction({"foo": "bar"})
    assert ok_bad is False
    assert out_bad["error_code"] == "AI_INVALID_RESPONSE"

    # Valid honest uncertain_crop payload passes validation
    ok_unc, _ = validate_ai_prediction({"status": "uncertain_crop", "crop_detected": True})
    assert ok_unc is True


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "exc",
    [
        GeminiAuthError("API key leaked"),
        GeminiAllModelsExhaustedError("429 quota exhausted"),
    ],
)
async def test_api_outage_returns_503_without_saving_report_or_deducting_quota(exc):
    farmer = _farmer()
    db = _mock_db()
    db["users"].find_one = AsyncMock(return_value={"id": farmer.id, "scan_count": 1})
    db["users"].update_one = AsyncMock()
    db["disease_reports"].insert_one = AsyncMock()

    with patch("app.core.config.settings.GEMINI_API_KEY", "test-key"), \
         patch("app.core.config.settings.ML_SERVICE_URL", None), \
         patch("app.services.gemini_service.gemini_fallback_service.generate_multimodal", side_effect=exc):
        with pytest.raises(HTTPException) as err:
            await predict_disease(file=_upload(_textured_leaf_bytes()), current_user=farmer, db=db)

    assert err.value.status_code == 503
    assert err.value.detail["code"] == "ANALYSIS_UNAVAILABLE"
    assert "temporarily unavailable" in err.value.detail["message"].lower()
    db["disease_reports"].insert_one.assert_not_awaited()
    db["users"].update_one.assert_not_awaited()


@pytest.mark.asyncio
async def test_invalid_json_from_model_returns_503_not_fake_diagnosis():
    farmer = _farmer()
    db = _mock_db()
    db["users"].find_one = AsyncMock(return_value={"id": farmer.id, "scan_count": 0})
    db["users"].update_one = AsyncMock()
    db["disease_reports"].insert_one = AsyncMock()

    with patch("app.core.config.settings.GEMINI_API_KEY", "test-key"), \
         patch("app.core.config.settings.ML_SERVICE_URL", None), \
         patch(
             "app.services.gemini_service.gemini_fallback_service.generate_multimodal",
             return_value=({"unexpected": "garbage"}, "gemini-2.5-flash"),
         ):
        with pytest.raises(HTTPException) as err:
            await predict_disease(file=_upload(_textured_leaf_bytes()), current_user=farmer, db=db)

    assert err.value.status_code == 503
    db["disease_reports"].insert_one.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "crop,disease,severity,conf,expected_cat",
    [
        ("Tomato", "Healthy", "Low", 94.0, "healthy"),
        ("Tomato", "Early Blight", "Moderate", 88.0, "fungal"),
        ("Rice / Paddy", "Leaf Blast", "High", 82.0, "fungal"),
        ("Maize", "Healthy", "Low", 91.0, "healthy"),
        ("Chili", "Nitrogen Deficiency", "Moderate", 76.0, "nutrient_deficiency"),
        ("Cotton", "Aphid Infestation", "Moderate", 79.0, "pest"),
    ],
)
async def test_distinct_crop_diagnoses_do_not_fabricate_affected_area_or_chart(
    crop, disease, severity, conf, expected_cat
):
    farmer = _farmer()
    db = _mock_db()
    db["users"].find_one = AsyncMock(return_value={"id": farmer.id, "scan_count": 0})
    db["users"].update_one = AsyncMock()
    db["products"].find.return_value.to_list = AsyncMock(return_value=[])
    oid = ObjectId()
    stored = {}

    async def insert_one(doc):
        stored.update(doc)
        stored["_id"] = oid
        return MagicMock(inserted_id=oid)

    db["disease_reports"].insert_one = AsyncMock(side_effect=insert_one)
    db["disease_reports"].find_one = AsyncMock(side_effect=lambda q: dict(stored))

    mocked_model_out = {
        "status": "success",
        "crop_detected": True,
        "crop": {"name": crop, "confidence": conf},
        "diagnosis": {
            "disease_name": disease,
            "confidence": conf,
            "severity": severity,
        },
        "treatments": {"organic": {"disease_control": ["Sanitation"]}},
        "prevention": ["Crop rotation"],
    }

    with patch("app.core.config.settings.GEMINI_API_KEY", "test-key"), \
         patch("app.services.gemini_service.gemini_fallback_service.generate_multimodal", return_value=(mocked_model_out, "gemini-2.5-flash")), \
         patch("app.api.routes.predict._upload_or_encode", return_value="https://cdn.example/img.jpg"):
        report = await predict_disease(
            file=_upload(_textured_leaf_bytes("PNG"), "image/png"),
            files=[_upload(_textured_leaf_bytes("JPEG"), "image/jpeg")],
            crop_name=crop,
            symptoms="spots on lower leaves",
            current_user=farmer,
            db=db,
        )

    assert report.crop_name == crop
    assert report.disease_name == disease
    assert report.disease_category == expected_cat
    assert report.confidence_score == conf
    assert report.affected_area_percentage is None
    assert report.chart_data is None
    assert report.crop_hint == crop
    assert report.farmer_symptoms == "spots on lower leaves"
    assert len(report.images) == 2
    assert report.model_info["provider"] == "Google Gemini"
    assert report.model_info["model_id"] == "gemini-2.5-flash"


@pytest.mark.asyncio
async def test_non_plant_image_does_not_deduct_quota_or_show_products():
    farmer = _farmer()
    db = _mock_db()
    db["users"].find_one = AsyncMock(return_value={"id": farmer.id, "scan_count": 2})
    db["users"].update_one = AsyncMock()
    db["products"].find.return_value.to_list = AsyncMock(return_value=[{"id": "p1", "name": "Copper", "price": 200, "target_diseases": ["Blight"]}])
    oid = ObjectId()
    stored = {}

    async def insert_one(doc):
        stored.update(doc)
        stored["_id"] = oid
        return MagicMock(inserted_id=oid)

    db["disease_reports"].insert_one = AsyncMock(side_effect=insert_one)
    db["disease_reports"].find_one = AsyncMock(side_effect=lambda q: dict(stored))

    non_plant = {
        "status": "unsupported_image",
        "crop_detected": False,
        "crop": {"name": None, "confidence": None},
        "diagnosis": {"disease_name": None, "confidence": None, "severity": None},
    }

    with patch("app.core.config.settings.GEMINI_API_KEY", "test-key"), \
         patch("app.services.gemini_service.gemini_fallback_service.generate_multimodal", return_value=(non_plant, "gemini-2.5-flash")), \
         patch("app.api.routes.predict._upload_or_encode", return_value="https://cdn.example/car.jpg"):
        report = await predict_disease(file=_upload(_textured_leaf_bytes()), current_user=farmer, db=db)

    assert report.diagnostic_status == "needs_retake"
    assert report.is_uncertain is True
    assert report.confidence_score is None
    assert report.affected_area_percentage is None
    assert report.recommended_products == []
    assert "clearly identify your crop" in report.uncertainty_warning.lower()
    db["users"].update_one.assert_not_awaited()


def test_predict_image_passes_multi_image_crop_hint_and_symptoms():
    captured = {}

    def fake_gen(prompt, image_bytes, mime_type, **kwargs):
        captured["prompt"] = prompt
        captured["mime_type"] = mime_type
        captured["extra_images"] = kwargs.get("extra_images")
        return {
            "status": "success",
            "crop_detected": True,
            "crop": {"name": "Tomato", "confidence": 86},
            "diagnosis": {"disease_name": "Early Blight", "confidence": 84, "severity": "Moderate"},
        }, "gemini-2.5-flash"

    with patch("app.core.config.settings.GEMINI_API_KEY", "test-key"), \
         patch("app.services.gemini_service.gemini_fallback_service.generate_multimodal", side_effect=fake_gen):
        res = predict_image(
            _textured_leaf_bytes("PNG"),
            language="en",
            extra_images=[(_textured_leaf_bytes("JPEG"), "image/jpeg")],
            mime_type="image/jpeg",
            crop_hint="Tomato",
            symptoms_note="concentric brown rings on bottom leaves",
        )

    assert res["status"] == "success"
    assert captured["mime_type"] == "image/png"
    assert len(captured["extra_images"]) == 1
    assert "Tomato" in captured["prompt"]
    assert "concentric brown rings" in captured["prompt"]


@pytest.mark.asyncio
async def test_previous_scan_comparison_requires_same_plot_and_crop_or_explicit_link():
    farmer = _farmer()
    db = _mock_db()
    cur_oid = ObjectId()
    prev_oid = ObjectId()
    now = datetime.now(timezone.utc)

    # Case 1: unidentified crop -> never auto-compare
    db["disease_reports"].find_one = AsyncMock(return_value={
        "_id": cur_oid,
        "user_id": farmer.id,
        "crop_name": "Unknown",
        "farm_plot_id": "plot-1",
        "created_at": now,
    })
    assert await get_previous_scan_for_comparison(str(cur_oid), current_user=farmer, db=db) is None

    # Case 2: same plot AND same crop queries both fields strictly
    db["disease_reports"].find_one = AsyncMock(return_value={
        "_id": cur_oid,
        "user_id": farmer.id,
        "crop_name": "Tomato",
        "farm_plot_id": "plot-1",
        "created_at": now,
    })
    mock_cur = MagicMock()
    mock_cur.sort.return_value = mock_cur
    mock_cur.limit.return_value = mock_cur
    mock_cur.to_list = AsyncMock(return_value=[{
        "_id": prev_oid,
        "id": str(prev_oid),
        "user_id": farmer.id,
        "image_url": "https://cdn/prev.jpg",
        "crop_name": "Tomato",
        "disease_name": "Early Blight",
        "created_at": now - timedelta(days=7),
    }])
    db["disease_reports"].find.return_value = mock_cur
    prev = await get_previous_scan_for_comparison(str(cur_oid), current_user=farmer, db=db)
    assert prev is not None
    query_used = db["disease_reports"].find.call_args[0][0]
    assert query_used["farm_plot_id"] == "plot-1"
    assert "crop_name" in query_used

    # Case 3: explicit parent_report_id link returns that exact report
    db["disease_reports"].find_one = AsyncMock(side_effect=[
        {"_id": cur_oid, "user_id": farmer.id, "parent_report_id": str(prev_oid), "crop_name": "Tomato", "created_at": now},
        {"_id": prev_oid, "id": str(prev_oid), "user_id": farmer.id, "image_url": "https://cdn/p.jpg", "crop_name": "Tomato", "disease_name": "Early Blight", "created_at": now - timedelta(days=5)},
    ])
    linked = await get_previous_scan_for_comparison(str(cur_oid), current_user=farmer, db=db)
    assert linked is not None
    assert linked.id == str(prev_oid)


@pytest.mark.asyncio
async def test_ml_status_endpoint_never_leaks_api_key():
    farmer = _farmer()
    status_out = await get_ml_status(current_user=farmer)
    assert "status" in status_out
    assert "api_key" not in str(status_out).lower()
