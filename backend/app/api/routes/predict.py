import asyncio
import base64
import io
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import cloudinary
import cloudinary.uploader
import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from PIL import Image

from app.api.dependencies import get_current_user
from app.core.config import settings
from app.core.database import get_mongo_db
from app.models.report import DiseaseReportResponse
from app.models.user import UserResponse
from app.services.ml_service import (
    detect_image_mime,
    fallback_agronomy_inference,
    get_ai_service_status,
    predict_image,
)
from app.services.subscription_service import is_user_premium


def get_emergency_fallback_diagnosis(language: str = "en") -> dict:
    """Honest service-unavailable payload when ml_service encounters an unexpected error."""
    return fallback_agronomy_inference(
        b"",
        language=language,
        error_code="AI_UNAVAILABLE",
        reason="Unexpected error inside analysis pipeline.",
    )


if settings.CLOUDINARY_CLOUD_NAME:
    cloudinary.config(
        cloud_name=settings.CLOUDINARY_CLOUD_NAME,
        api_key=settings.CLOUDINARY_API_KEY,
        api_secret=settings.CLOUDINARY_API_SECRET,
        secure=True,
    )

router = APIRouter()
FREE_TIER_SCAN_LIMIT = 5
UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)


def _localized_unclear_msg(language: str = "en") -> str:
    lang_code = (language or "en")[:2].lower()
    if lang_code == "hi":
        return "हम आपकी फसल को स्पष्ट रूप से पहचान नहीं पाए। कृपया प्राकृतिक दिन की रोशनी में दूसरी फोटो लें।"
    if lang_code == "kn":
        return "ನಿಮ್ಮ ಬೆಳೆಯನ್ನು ಸ್ಪಷ್ಟವಾಗಿ ಗುರುತಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನೈಸರ್ಗಿಕ ಹಗಲು ಬೆಳಕಿನಲ್ಲಿ ಮತ್ತೊಂದು ಫೋಟೋ ತೆಗೆಯಿರಿ."
    return "We could not clearly identify your crop. Please take another photo in natural daylight."


def _localized_uncertain_msg(language: str = "en") -> str:
    lang_code = (language or "en")[:2].lower()
    if lang_code == "hi":
        return "हम समस्या की पुष्टि नहीं कर पाए। कृपया दूसरी साफ फोटो लें या कृषि विशेषज्ञ से सलाह लें।"
    if lang_code == "kn":
        return "ಸಮಸ್ಯೆಯನ್ನು ಖಚಿತವಾಗಿ ಗುರುತಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮತ್ತೊಂದು ಸ್ಪಷ್ಟ ಫೋಟೋ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ."
    return "We could not confidently identify the problem. Try another photo or consult an expert."


def _localized_unavailable_msg(language: str = "en") -> str:
    lang_code = (language or "en")[:2].lower()
    if lang_code == "hi":
        return "विश्लेषण अभी अस्थायी रूप से उपलब्ध नहीं है। कृपया थोड़ी देर बाद फिर प्रयास करें।"
    if lang_code == "kn":
        return "ವಿಶ್ಲೇಷಣೆ ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ."
    return "Analysis is temporarily unavailable. Please try again."


@router.get("/status")
async def get_ml_status(
    current_user: UserResponse = Depends(get_current_user),
):
    """Non-secret AI vision service availability status for Scan UI."""
    return get_ai_service_status()


@router.get("/quota")
async def get_scan_quota(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Transparent scan quota endpoint for Free vs Premium farmers (Section 15.05)."""
    is_premium = await is_user_premium(db, current_user.id)
    user_dict = await db["users"].find_one({"id": str(current_user.id)})
    scans_used = int(user_dict.get("scan_count", 0)) if user_dict else 0
    return {
        "is_premium": is_premium,
        "tier": "pro" if is_premium else "free",
        "scans_used": scans_used,
        "limit": None if is_premium else FREE_TIER_SCAN_LIMIT,
        "remaining": None if is_premium else max(0, FREE_TIER_SCAN_LIMIT - scans_used),
    }


def _upload_or_encode(file_bytes: bytes, content_type: str) -> str:
    if settings.CLOUDINARY_CLOUD_NAME:
        try:
            upload_result = cloudinary.uploader.upload(file_bytes, folder="crop_disease_scans")
            url = upload_result.get("secure_url")
            if url:
                return url
        except Exception:
            pass
    encoded = base64.b64encode(file_bytes).decode("utf-8")
    return f"data:{content_type or 'image/jpeg'};base64,{encoded}"


def _parse_optional_pct(val: Any) -> Optional[float]:
    if val is None or isinstance(val, bool):
        return None
    try:
        num = float(str(val).replace("%", "").strip())
    except Exception:
        return None
    if num < 0:
        return None
    if 0.0 < num <= 1.0:
        num = num * 100.0
    if num > 100.0:
        return None
    return round(num, 1)


def _is_generic_placeholder(text: Optional[str]) -> bool:
    if not text or not isinstance(text, str):
        return True
    low = text.strip().lower()
    return low in {
        "",
        "unknown",
        "none",
        "null",
        "n/a",
        "unconfirmed",
        "unverified image",
        "unconfirmed crop",
        "unclear leaf",
        "uncertain",
        "uncertain leaf image",
        "image quality issue",
        "potential foliar stress (unconfirmed)",
        "crop plant (verification recommended)",
    }


def _normalize_scan_labels(crop_raw: Optional[str], disease_raw: Optional[str]) -> tuple[Optional[str], Optional[str]]:
    """Clean PlantVillage-style underscores (Tomato___Early_blight -> Tomato / Early Blight)."""
    crop_clean = None
    if crop_raw and not _is_generic_placeholder(crop_raw):
        crop_part = str(crop_raw).split("___")[0].replace("_", " ").strip()
        crop_clean = " ".join(crop_part.split()) if crop_part else None
        if _is_generic_placeholder(crop_clean):
            crop_clean = None

    disease_clean = None
    if disease_raw and not _is_generic_placeholder(disease_raw):
        raw_str = str(disease_raw).strip()
        if "___" in raw_str:
            parts = raw_str.split("___", 1)
            if not crop_clean and parts[0].strip():
                candidate_crop = " ".join(parts[0].replace("_", " ").split())
                if not _is_generic_placeholder(candidate_crop):
                    crop_clean = candidate_crop
            raw_str = parts[1]
        d_norm = " ".join(raw_str.replace("_", " ").split())
        if crop_clean and d_norm.lower().startswith(crop_clean.lower() + " "):
            d_norm = d_norm[len(crop_clean):].strip()
        if d_norm and not _is_generic_placeholder(d_norm):
            disease_clean = d_norm.title() if d_norm.islower() or "_" in str(disease_raw) else d_norm

    return crop_clean, disease_clean


@router.post("/predict", status_code=status.HTTP_201_CREATED)
async def predict_disease(
    file: Optional[UploadFile] = File(None),
    files: Optional[List[UploadFile]] = File(None),
    latitude: Optional[float] = Form(None),
    longitude: Optional[float] = Form(None),
    language: Optional[str] = Form("en"),
    plot_id: Optional[str] = Form(None),
    crop_name: Optional[str] = Form(None),
    symptoms: Optional[str] = Form(None),
    parent_report_id: Optional[str] = Form(None),
    idempotency_key: Optional[str] = Form(None),
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    try:
        language = language if isinstance(language, str) else "en"
        latitude = latitude if isinstance(latitude, (int, float)) else None
        longitude = longitude if isinstance(longitude, (int, float)) else None
        plot_id = plot_id.strip() if isinstance(plot_id, str) and plot_id.strip() else None
        crop_hint = crop_name.strip()[:80] if isinstance(crop_name, str) and crop_name.strip() else None
        symptoms_note = symptoms.strip()[:400] if isinstance(symptoms, str) and symptoms.strip() else None
        parent_id = parent_report_id.strip() if isinstance(parent_report_id, str) and parent_report_id.strip() else None
        idem_key = idempotency_key.strip()[:120] if isinstance(idempotency_key, str) and idempotency_key.strip() else None

        if idem_key:
            existing_report = await db["disease_reports"].find_one(
                {"user_id": str(current_user.id), "idempotency_key": idem_key}
            )
            if existing_report:
                if "_id" in existing_report:
                    existing_report["_id"] = str(existing_report["_id"])
                    existing_report["id"] = existing_report["_id"]
                return existing_report

        upload_list: List[UploadFile] = []
        if isinstance(files, (list, tuple)):
            upload_list.extend([f for f in files if f is not None and hasattr(f, "read")])
        if file is not None and hasattr(file, "read"):
            upload_list.insert(0, file)

        if not upload_list:
            raise HTTPException(status_code=400, detail="Please attach at least one crop image.")

        for up in upload_list[:3]:
            if not up.content_type or not up.content_type.startswith("image/"):
                raise HTTPException(status_code=400, detail="All uploaded files must be valid images (JPG, PNG, or WebP).")

        user_dict = await db["users"].find_one({"id": current_user.id})
        is_premium = await is_user_premium(db, current_user.id)

        if not is_premium and user_dict and user_dict.get("scan_count", 0) >= FREE_TIER_SCAN_LIMIT:
            raise HTTPException(
                status_code=402,
                detail={
                    "code": "SCAN_LIMIT_REACHED",
                    "message": f"Free plan limit of {FREE_TIER_SCAN_LIMIT} scans reached. Upgrade to Pro to continue.",
                    "scans_used": user_dict.get("scan_count", 0),
                    "limit": FREE_TIER_SCAN_LIMIT,
                },
            )

        raw_images: List[tuple[bytes, str]] = []
        for up in upload_list[:3]:
            b = await up.read()
            if b:
                real_mime = detect_image_mime(b, up.content_type or "image/jpeg")
                raw_images.append((b, real_mime))

        if not raw_images:
            raise HTTPException(status_code=400, detail="Uploaded image file is empty.")

        primary_bytes, primary_mime = raw_images[0]
        extra_images = raw_images[1:] if len(raw_images) > 1 else None

        try:
            prediction_result = await asyncio.to_thread(
                predict_image,
                primary_bytes,
                language=language or "en",
                extra_images=extra_images,
                mime_type=primary_mime,
                crop_hint=crop_hint,
                symptoms_note=symptoms_note,
            )
            if isinstance(prediction_result, list) and prediction_result:
                prediction_result = prediction_result[0]
            if not isinstance(prediction_result, dict):
                prediction_result = get_emergency_fallback_diagnosis(language=language or "en")
        except TypeError:
            # Compatibility if a test mocks predict_image with legacy signature
            try:
                prediction_result = await asyncio.to_thread(
                    predict_image,
                    primary_bytes,
                    language=language or "en",
                    extra_images=extra_images,
                    mime_type=primary_mime,
                )
            except Exception as exc:
                print(f"ML Inference error: {exc}")
                prediction_result = get_emergency_fallback_diagnosis(language=language or "en")
        except Exception as e:
            print(f"ML Inference error: {e}")
            prediction_result = get_emergency_fallback_diagnosis(language=language or "en")

        if not isinstance(prediction_result, dict):
            prediction_result = get_emergency_fallback_diagnosis(language=language or "en")

        raw_status = str(prediction_result.get("status") or "").lower()

        # STRICT RULE: Never convert an API outage / auth error / timeout / invalid JSON
        # into a fake disease report or deduct user scan quota.
        if raw_status == "service_unavailable" or prediction_result.get("is_service_error"):
            err_msg = _localized_unavailable_msg(language)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={
                    "code": "ANALYSIS_UNAVAILABLE",
                    "diagnostic_status": "unavailable",
                    "error_code": prediction_result.get("error_code") or "AI_UNAVAILABLE",
                    "retryable": True,
                    "message": err_msg,
                },
            )

        image_urls = [_upload_or_encode(b, mime) for b, mime in raw_images]
        image_url = image_urls[0]

        is_rejected_non_plant = raw_status == "unsupported_image"

        # Do not deduct scan quota on rejected blurry or non-plant photos
        if user_dict and not is_rejected_non_plant:
            try:
                await db["users"].update_one({"id": current_user.id}, {"$inc": {"scan_count": 1}})
            except Exception as inc_err:
                print(f"User scan count increment warning: {inc_err}")

        diag = prediction_result.get("diagnosis") if isinstance(prediction_result.get("diagnosis"), dict) else {}
        crop_info = prediction_result.get("crop") if isinstance(prediction_result.get("crop"), dict) else {}

        # Extract crop & disease names strictly without inventing either
        extracted_crop = (
            crop_info.get("name")
            or crop_info.get("crop_name")
            or crop_info.get("identified_crop")
            or (prediction_result.get("crop") if isinstance(prediction_result.get("crop"), str) else None)
            or prediction_result.get("crop_name")
        )
        extracted_disease = (
            diag.get("disease_name")
            or diag.get("name")
            or diag.get("disease")
            or (prediction_result.get("diagnosis") if isinstance(prediction_result.get("diagnosis"), str) else None)
            or prediction_result.get("disease_name")
        )
        crop_name_out, disease_name_out = _normalize_scan_labels(extracted_crop, extracted_disease)

        # Parse confidence strictly — NEVER fabricate 65.0 or 42.0 defaults
        confidence_val = diag.get("confidence")
        if confidence_val is None:
            confidence_val = diag.get("confidence_score")
        if confidence_val is None:
            confidence_val = prediction_result.get("confidence")
        if confidence_val is None:
            confidence_val = prediction_result.get("confidence_score")
        if confidence_val is None:
            confidence_val = crop_info.get("confidence")

        conf_score = _parse_optional_pct(confidence_val)

        # Distinguish unclear/non-plant vs uncertain crop/diagnosis vs valid prediction.
        # Prevent high-confidence unknown reports (e.g. disease="Unknown" with 90%+ score).
        is_uncertain = bool(
            is_rejected_non_plant
            or raw_status == "uncertain_crop"
            or prediction_result.get("crop_detected") is False
            or prediction_result.get("is_uncertain")
            or (conf_score is not None and conf_score < 55.0)
            or not disease_name_out
            or not crop_name_out
        )
        if not disease_name_out or not crop_name_out or is_rejected_non_plant:
            conf_score = None

        # Severity validation — NEVER fabricate "Moderate" or "Unconfirmed" pretending it's a grade
        raw_severity = diag.get("severity") or prediction_result.get("severity")
        if is_uncertain:
            severity = "Unconfirmed"
            is_validated_severity = False
        elif raw_severity and str(raw_severity).strip().lower() not in ("unconfirmed", "unknown", "none", "n/a"):
            sev_low = str(raw_severity).lower()
            if "high" in sev_low or "crit" in sev_low or "sev" in sev_low:
                severity = "High"
            elif "low" in sev_low or "mild" in sev_low or (disease_name_out and "healthy" in disease_name_out.lower()):
                severity = "Low"
            elif "mod" in sev_low or "med" in sev_low:
                severity = "Moderate"
            else:
                severity = None
            is_validated_severity = severity is not None
        elif disease_name_out and "healthy" in disease_name_out.lower():
            severity = "Low"
            is_validated_severity = True
        else:
            severity = None
            is_validated_severity = False

        # Helpers for treatments
        new_treat = prediction_result.get("treatments") if isinstance(prediction_result.get("treatments"), dict) else {}
        org = new_treat.get("organic") or prediction_result.get("organic_treatments") or {}
        if not isinstance(org, dict):
            org = {"disease_control": org if isinstance(org, list) else ([org] if org else [])}
        chem = new_treat.get("chemical") or prediction_result.get("chemical_treatments") or {}
        if not isinstance(chem, dict):
            chem = {"disease_control": chem if isinstance(chem, list) else ([chem] if chem else [])}
        sprays_data = prediction_result.get("sprays") if isinstance(prediction_result.get("sprays"), dict) else {}

        def ensure_list(val):
            if isinstance(val, list):
                return val
            if isinstance(val, dict):
                return [val]
            if isinstance(val, str) and val.strip():
                return [val.strip()]
            return []

        def extract_item_name(item):
            if isinstance(item, str):
                return item
            if isinstance(item, dict):
                return item.get("name") or item.get("active_ingredient") or item.get("purpose") or str(item)
            return str(item)

        ORGANIC_KEYWORDS = [
            "neem", "bacillus", "trichoderma", "pseudomonas", "compost", "vermicompost",
            "fym", "manure", "bio-", "biofertilizer", "organic", "sanitation", "debris",
            "cultural", "rotation", "mulch", "botanical", "garlic", "panchagavya", "jeevamrut",
            "biological", "subtilis", "fluorescens",
        ]
        CHEMICAL_EXCLUSIONS = [
            "copper", "mancozeb", "urea", "dap", "npk", "strepto", "carbendazim",
            "oxychloride", "hydroxide", "azoxy", "fungicide", "bactericide", "chemical", "pesticide",
        ]

        def is_pure_organic(name: str) -> bool:
            low = name.lower()
            if any(c in low for c in CHEMICAL_EXCLUSIONS):
                return False
            return any(k in low for k in ORGANIC_KEYWORDS) or "sanitation" in low or "pruning" in low

        def normalize_name(text: str) -> str:
            cleaned = re.sub(r"\(.*?\)", "", text.lower())
            cleaned = re.sub(r"\b\d+(\.\d+)?\s*(g|ml|kg|%|wp|ec|sc|ppm)\b", "", cleaned)
            cleaned = re.sub(r"[^a-z0-9]", "", cleaned)
            return cleaned[:12]

        deduped_organic = []
        deduped_chemical = []
        recommended_products = []
        extracted_fertilizers = []

        if not is_uncertain:
            raw_org = (
                ensure_list(org.get("disease_control"))
                + ensure_list(org.get("biological"))
                + ensure_list(org.get("cultural"))
                + ensure_list(org.get("nutrition"))
                + ensure_list(sprays_data.get("organic_biological_sprays"))
                + ensure_list(sprays_data.get("organic_sprays"))
                + ensure_list(prediction_result.get("organic_remedies"))
            )
            seen_org = set()
            for item in raw_org:
                name_str = extract_item_name(item).strip()
                if not name_str:
                    continue
                if any(c in name_str.lower() for c in CHEMICAL_EXCLUSIONS):
                    continue
                norm = normalize_name(name_str)
                if norm and norm not in seen_org:
                    seen_org.add(norm)
                    deduped_organic.append(item if isinstance(item, dict) else name_str)

            raw_chem = (
                ensure_list(chem.get("disease_control"))
                + ensure_list(chem.get("sprays"))
                + ensure_list(chem.get("fertilizers"))
                + ensure_list(sprays_data.get("chemical_sprays"))
                + ensure_list(prediction_result.get("chemical_treatment_options"))
                + ensure_list(prediction_result.get("ai_recommended_products"))
                + ensure_list(prediction_result.get("recommended_products"))
            )
            seen_chem = set()

            for item in raw_chem:
                if isinstance(item, dict):
                    c_name = (item.get("name") or item.get("active_ingredient") or item.get("product_name") or "").strip()
                    if not c_name or is_pure_organic(c_name):
                        continue
                    norm = normalize_name(c_name)
                    if norm in seen_chem:
                        continue
                    seen_chem.add(norm)
                    deduped_chemical.append({
                        "name": c_name,
                        "category": item.get("chemical_category") or item.get("category") or "Treatment Option",
                        "method": item.get("application_method") or item.get("method") or "Follow label",
                        "dosage": item.get("dosage") or item.get("dosage_per_acre") or "Follow product label",
                        "waiting_period": item.get("waiting_period") or item.get("waitingDays") or "Check label",
                    })
                elif isinstance(item, str) and item.strip():
                    c_name = item.strip()
                    if is_pure_organic(c_name):
                        continue
                    norm = normalize_name(c_name)
                    if norm in seen_chem:
                        continue
                    seen_chem.add(norm)
                    deduped_chemical.append({
                        "name": c_name,
                        "category": "Treatment Option",
                        "method": "Follow label",
                        "dosage": "Follow product label",
                        "waiting_period": "Check label",
                    })

            # Product matching strictly for confirmed/preliminary non-healthy diseases
            if disease_name_out and "healthy" not in disease_name_out.lower():
                all_products = await db["products"].find().to_list(length=100)
                for p in all_products:
                    targets = p.get("target_diseases") or []
                    if (
                        disease_name_out in targets
                        or disease_name_out.split("___")[-1].replace("_", " ") in targets
                        or any(disease_name_out.lower() in t.lower() or t.lower() in disease_name_out.lower() for t in targets)
                    ):
                        recommended_products.append({
                            "id": p["id"],
                            "name": p["name"],
                            "price": p["price"],
                            "dosage_per_acre": p.get("dosage_per_acre"),
                            "image_url": p.get("image_url"),
                        })

            fert_list = ensure_list(org.get("nutrition")) + ensure_list(chem.get("fertilizers"))
            extracted_fertilizers = [item if isinstance(item, dict) else extract_item_name(item) for item in fert_list if item]

        old_treatment = {
            "organic_remedies": deduped_organic,
            "pesticides": deduped_chemical,
            "fertilizers": extracted_fertilizers,
            "preventive_measures": ensure_list(prediction_result.get("prevention") or prediction_result.get("preventive_measures")) if not is_uncertain else [],
        }

        # Plot association
        farm_plot_name = None
        if plot_id:
            try:
                from bson import ObjectId
                plot_q: Dict[str, Any] = {"user_id": str(current_user.id)}
                try:
                    plot_q["_id"] = ObjectId(plot_id)
                except Exception:
                    plot_q["id"] = plot_id
                plot_doc = await db["farm_plots"].find_one(plot_q)
                if plot_doc:
                    farm_plot_name = plot_doc.get("name")
            except Exception as plot_err:
                print(f"Farm plot lookup notice: {plot_err}")

        # Real-time Weather Intelligence (strictly when coordinates supplied)
        weather_snapshot = None
        spray_time = None
        weather_intelligence = None

        if latitude is not None and longitude is not None:
            try:
                async with httpx.AsyncClient(timeout=4.0) as client:
                    resp = await client.get(
                        f"https://api.open-meteo.com/v1/forecast?latitude={latitude}&longitude={longitude}"
                        f"&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation"
                        f"&hourly=precipitation_probability&forecast_days=1"
                    )
                    if resp.status_code == 200:
                        wdata = resp.json()
                        cur = wdata.get("current", {})
                        temp = cur.get("temperature_2m")
                        hum = cur.get("relative_humidity_2m")
                        wind = cur.get("wind_speed_10m")
                        precip = cur.get("precipitation")
                        hourly = wdata.get("hourly", {})
                        rain_probs = hourly.get("precipitation_probability") or []
                        max_rain_prob = max(rain_probs[:12]) if rain_probs else None

                        weather_snapshot = {
                            "temperature": f"{temp}°C" if temp is not None else None,
                            "humidity": f"{hum}%" if hum is not None else None,
                            "wind_speed": f"{wind} km/h" if wind is not None else None,
                            "rain_probability": f"{max_rain_prob}%" if max_rain_prob is not None else None,
                        }

                        if wind is not None and wind > 14:
                            spray_window_status = "delay"
                            spray_time = "Delay spray due to high winds"
                            spray_reason = f"Wind speed of {wind} km/h exceeds safe spraying limits."
                        elif (max_rain_prob is not None and max_rain_prob > 35) or (precip is not None and precip > 0):
                            spray_window_status = "delay"
                            spray_time = "Delay spray due to expected rain"
                            spray_reason = f"Rain chance is {max_rain_prob or 0}%. Wait for dry leaves before spraying."
                        elif temp is not None and temp > 32:
                            spray_window_status = "suboptimal"
                            spray_time = "Spray early morning (5:30 - 7:30 AM)"
                            spray_reason = f"Current temperature ({temp}°C) is high for daytime spraying."
                        else:
                            spray_window_status = "optimal"
                            spray_time = "Good conditions (early morning or late evening)"
                            spray_reason = f"Wind {wind} km/h, Temp {temp}°C, Humidity {hum}%."

                        conducive = (
                            f"High humidity ({hum}%) can encourage fungal leaf diseases."
                            if hum is not None and hum > 75 else None
                        )
                        weather_intelligence = {
                            "source": "Open-Meteo",
                            "observed_at": datetime.now(timezone.utc).isoformat(),
                            "freshness": "Live",
                            "temperature": temp,
                            "humidity": hum,
                            "wind_speed": wind,
                            "rain_probability": max_rain_prob,
                            "condition": "Humid" if hum is not None and hum > 70 else "Normal",
                            "conducive_conditions": conducive,
                            "spray_window": {
                                "status": spray_window_status,
                                "recommended_time": spray_time,
                                "reason": spray_reason,
                            },
                        }
            except Exception as weather_err:
                print(f"Weather fetch notice: {weather_err}")

        # Disease Category Deduction
        raw_cat = str(
            prediction_result.get("disease_category")
            or diag.get("disease_category")
            or diag.get("disease_type")
            or ""
        ).lower()
        d_low = (disease_name_out or "").lower()
        if is_rejected_non_plant or is_uncertain or not disease_name_out:
            disease_category = "unknown"
        elif "healthy" in d_low or "healthy" in raw_cat:
            disease_category = "healthy"
        elif "bacter" in raw_cat or "bacter" in d_low or "xanthomonas" in d_low:
            disease_category = "bacterial"
        elif "fung" in raw_cat or any(w in d_low for w in ["blight", "mildew", "rust", "rot", "spot", "anthracnose", "scab", "wilt", "blast"]):
            disease_category = "fungal"
        elif "vir" in raw_cat or any(w in d_low for w in ["virus", "mosaic", "curl"]):
            disease_category = "viral"
        elif "pest" in raw_cat or any(w in d_low for w in ["borer", "aphid", "mite", "thrip", "caterpillar", "bug"]):
            disease_category = "pest"
        elif "nutri" in raw_cat or any(w in d_low for w in ["deficiency", "chlorosis", "nitrogen", "zinc", "iron"]):
            disease_category = "nutrient_deficiency"
        elif "abiotic" in raw_cat or any(w in d_low for w in ["scorch", "burn", "frost", "drought"]):
            disease_category = "abiotic_stress"
        else:
            disease_category = "unknown"

        diffs = [] if is_uncertain else (prediction_result.get("differential_diagnoses") or diag.get("differential_diagnoses") or [])

        # NEVER fabricate affected area percentage (no 16% / 28% defaults)
        raw_affected = prediction_result.get("affected_area_percentage")
        if raw_affected is None:
            raw_affected = diag.get("affected_area_percentage")
        affected_area_pct = None if is_uncertain else _parse_optional_pct(raw_affected)

        recovery_plan = None if is_uncertain else prediction_result.get("recovery_plan")
        if not is_uncertain and (not isinstance(recovery_plan, dict) or not recovery_plan.get("immediate_actions")):
            recovery_plan = None

        diagnostic_status = "needs_retake" if is_uncertain else "preliminary"

        if is_rejected_non_plant:
            uncertainty_warning = (
                prediction_result.get("uncertainty_warning")
                or prediction_result.get("message")
                or _localized_unclear_msg(language)
            )
            evidence_notes = None
        elif is_uncertain:
            uncertainty_warning = (
                prediction_result.get("uncertainty_warning")
                or prediction_result.get("message")
                or _localized_uncertain_msg(language)
            )
            evidence_notes = prediction_result.get("evidence_notes") or diag.get("evidence_notes")
        else:
            uncertainty_warning = prediction_result.get("uncertainty_warning")
            if conf_score is not None and conf_score < 70 and not uncertainty_warning:
                uncertainty_warning = (
                    "This result is preliminary. Please double-check the leaves or ask a crop expert before spraying."
                )
            evidence_notes = prediction_result.get("evidence_notes") or diag.get("evidence_notes")

        scan_id = f"SCAN-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
        follow_up_date = (datetime.now(timezone.utc) + timedelta(days=7)).strftime("%Y-%m-%d")

        initial_timeline = [
            {
                "timeline_id": f"tl-{uuid.uuid4().hex[:8]}",
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "event_type": "initial_scan",
                "title": "Follow-Up Scan" if parent_id else "Crop Scan Recorded",
                "description": (
                    uncertainty_warning
                    if is_uncertain
                    else f"Observed {crop_name_out or 'crop'} — {disease_name_out or 'assessment recorded'}."
                ),
                "image_url": image_url,
                "status": "active",
            }
        ]

        provider_name = prediction_result.get("_provider") or (
            "Google Gemini" if settings.GEMINI_API_KEY else ("ML Microservice" if settings.ML_SERVICE_URL else "Unknown")
        )
        model_info = {
            "provider": provider_name,
            "model_id": prediction_result.get("_model_used"),
            "report_version": "v3.0",
            "calibrated": False,
            "confidence_metric": "Uncalibrated AI match" if conf_score is not None else "Not available",
        }

        report_data = {
            "user_id": str(current_user.id),
            "image_url": image_url,
            "images": image_urls,
            "quality_metrics": prediction_result.get("quality_metrics"),
            "image_quality_issues": prediction_result.get("image_quality_issues") or [],
            "scan_id": scan_id,
            "idempotency_key": idem_key,
            "parent_report_id": parent_id,
            "farm_plot_id": plot_id,
            "farm_plot_name": farm_plot_name,
            "crop_hint": crop_hint,
            "farmer_symptoms": symptoms_note,
            "diagnostic_status": diagnostic_status,
            "is_uncertain": is_uncertain,
            "is_validated_severity": is_validated_severity,
            "follow_up_date": follow_up_date,
            "is_public": False,
            "share_consent": False,
            "schema_version": "v3.0",
            "crop_name": crop_name_out or "Unknown",
            "disease_name": disease_name_out or "Unknown",
            "confidence_score": conf_score,
            "severity": severity,
            "recommended_treatment": old_treatment,
            "weather_snapshot": weather_snapshot,
            "chart_data": None,
            "spray_time": spray_time,
            "recommended_products": recommended_products,
            "status": raw_status or ("uncertain_crop" if is_uncertain else "success"),
            "crop_detected": False if is_rejected_non_plant else prediction_result.get("crop_detected", not is_uncertain),
            "crop": {**crop_info, "name": crop_name_out} if crop_info else ({"name": crop_name_out} if crop_name_out else None),
            "diagnosis": {**diag, "disease_name": disease_name_out, "confidence": conf_score, "severity": severity} if diag else None,
            "disease_category": disease_category,
            "affected_area_percentage": affected_area_pct,
            "differential_diagnoses": diffs,
            "evidence_notes": evidence_notes,
            "uncertainty_warning": uncertainty_warning,
            "symptoms_observed": [] if is_uncertain else ensure_list(prediction_result.get("symptoms_observed") or prediction_result.get("symptoms") or diag.get("visible_symptoms")),
            "disease_overview": None if is_uncertain else prediction_result.get("disease_overview"),
            "treatments": None if is_uncertain else prediction_result.get("treatments"),
            "chemical_treatment_options": [] if is_uncertain else ensure_list(prediction_result.get("chemical_treatment_options")),
            "sprays": None if is_uncertain else prediction_result.get("sprays"),
            "ai_recommended_products": [] if is_uncertain else ensure_list(prediction_result.get("recommended_products")),
            "application_instructions": None if is_uncertain else prediction_result.get("application_instructions"),
            "prevention": [] if is_uncertain else ensure_list(prediction_result.get("prevention")),
            "safety_precautions": [] if is_uncertain else ensure_list(prediction_result.get("safety_precautions")),
            "farmer_action_plan": None if is_uncertain else prediction_result.get("farmer_action_plan"),
            "warning": prediction_result.get("warning"),
            "expert_consultation_required": bool(is_uncertain or prediction_result.get("expert_consultation_required", False)),
            "recovery_plan": recovery_plan,
            "weather_intelligence": weather_intelligence,
            "model_info": model_info,
            "recovery_timeline": initial_timeline,
            "created_at": datetime.now(timezone.utc),
        }

        insert_result = await db["disease_reports"].insert_one(report_data)
        created_report = await db["disease_reports"].find_one({"_id": insert_result.inserted_id})
        created_report["_id"] = str(created_report["_id"])
        created_report["id"] = created_report["_id"]
        try:
            from app.services.notification_service import send_notification
            await send_notification(
                db,
                str(current_user.id),
                category="scan",
                title_key="scan.completed.title",
                body_key="scan.completed.body",
                params={
                    "disease": (disease_name_out or "Needs Clearer Photo").replace("___", " "),
                    "crop": crop_name_out or "Crop",
                },
                priority="high" if str(severity or "").lower() in ("high", "severe", "critical") else "normal",
                entity_id=created_report["id"],
                entity_type="disease_report",
                action_url=f"/reports/{created_report['id']}",
                dedup_key=f"scan_done:{created_report['id']}",
                channels=["in_app", "push"],
            )
        except Exception:
            pass

        try:
            return DiseaseReportResponse(**created_report)
        except Exception:
            return created_report
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        with open("crash.log", "w") as f:
            f.write(traceback.format_exc())
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "ANALYSIS_UNAVAILABLE",
                "diagnostic_status": "unavailable",
                "error_code": "PIPELINE_ERROR",
                "retryable": True,
                "message": "Analysis is temporarily unavailable. Please try again.",
            },
        )
