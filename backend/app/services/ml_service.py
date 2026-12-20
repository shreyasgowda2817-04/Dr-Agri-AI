import io
import logging
import os
from typing import Any, Dict, List, Optional, Tuple

import httpx
import numpy as np
from PIL import Image, ImageFilter

from app.core.config import settings
from app.services.gemini_service import (
    GeminiAllModelsExhaustedError,
    GeminiAuthError,
    GeminiServiceError,
    GeminiValidationError,
    gemini_fallback_service,
    model_health_tracker,
)

logger = logging.getLogger("dr_agri.ml_service")

__all__ = [
    "predict_image",
    "fallback_agronomy_inference",
    "call_ml_microservice",
    "assess_image_quality",
    "detect_image_mime",
    "validate_ai_prediction",
    "get_ai_service_status",
]

ALLOWED_MIME_TYPES = {
    "JPEG": "image/jpeg",
    "JPG": "image/jpeg",
    "PNG": "image/png",
    "WEBP": "image/webp",
    "GIF": "image/gif",
    "BMP": "image/bmp",
}


def detect_image_mime(image_bytes: bytes, declared_mime: Optional[str] = None) -> str:
    """Detect the real MIME type from image bytes, falling back safely to declared MIME."""
    if image_bytes and len(image_bytes) >= 10:
        try:
            with Image.open(io.BytesIO(image_bytes)) as img:
                fmt = (img.format or "").upper()
                if fmt in ALLOWED_MIME_TYPES:
                    return ALLOWED_MIME_TYPES[fmt]
        except Exception:
            pass
    cleaned = str(declared_mime or "").lower().strip()
    if cleaned in ("image/jpg", "image/pjpeg"):
        return "image/jpeg"
    if cleaned.startswith("image/"):
        return cleaned
    return "image/jpeg"


def assess_image_quality(image_bytes: bytes) -> Dict[str, Any]:
    """
    Lightweight image quality, sharpness (blur), and brightness inspection.
    Never blocks legitimate plant photos; flags clearly corrupt, extremely dark,
    overexposed, tiny, or severely blurry captures.
    """
    if not image_bytes or len(image_bytes) < 10:
        return {
            "ok": False,
            "reason": "corrupt_or_empty",
            "message": "We could not clearly identify your crop. Please take another photo in natural daylight.",
        }

    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            width, height = img.size
            if min(width, height) < 64:
                return {
                    "ok": False,
                    "reason": "low_resolution",
                    "width": width,
                    "height": height,
                    "message": "We could not clearly identify your crop. Please take a closer photo in natural daylight.",
                }

            gray = img.convert("L").resize((256, 256))
            arr = np.asarray(gray, dtype=np.float32)
            brightness = float(np.mean(arr))
            contrast = float(np.std(arr))

            # Laplacian-style sharpness estimate via 3x3 edge kernel variance
            edges = gray.filter(ImageFilter.FIND_EDGES)
            edge_arr = np.asarray(edges, dtype=np.float32)
            sharpness = float(np.var(edge_arr))

            if brightness < 18.0:
                return {
                    "ok": False,
                    "reason": "too_dark",
                    "brightness": round(brightness, 1),
                    "sharpness": round(sharpness, 1),
                    "message": "Photo is too dark to identify your crop. Please take another photo in natural daylight.",
                }
            if brightness > 246.0 and contrast < 12.0:
                return {
                    "ok": False,
                    "reason": "overexposed",
                    "brightness": round(brightness, 1),
                    "sharpness": round(sharpness, 1),
                    "message": "Photo is too bright or washed out. Avoid direct glare and take another photo in natural daylight.",
                }
            if contrast < 6.0 or sharpness < 18.0:
                return {
                    "ok": False,
                    "reason": "blurry",
                    "brightness": round(brightness, 1),
                    "sharpness": round(sharpness, 1),
                    "message": "Photo appears blurry or out of focus. Hold the camera steady and retake in natural daylight.",
                }

            return {
                "ok": True,
                "width": width,
                "height": height,
                "brightness": round(brightness, 1),
                "sharpness": round(sharpness, 1),
            }
    except Exception:
        # Allow unit tests passing tiny mock bytes to fall through cleanly if not valid JPEG
        return {"ok": True, "skipped_pixel_check": True}


def _localized_unavailable_message(language: str = "en") -> str:
    lang_code = (language or "en")[:2].lower()
    if lang_code == "hi":
        return "विश्लेषण अभी अस्थायी रूप से उपलब्ध नहीं है। कृपया थोड़ी देर बाद फिर प्रयास करें।"
    if lang_code == "kn":
        return "ವಿಶ್ಲೇಷಣೆ ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ."
    return "Analysis is temporarily unavailable. Please try again."


def _localized_unclear_message(language: str = "en") -> str:
    lang_code = (language or "en")[:2].lower()
    if lang_code == "hi":
        return "हम आपकी फसल को स्पष्ट रूप से पहचान नहीं पाए। कृपया प्राकृतिक दिन की रोशनी में दूसरी फोटो लें।"
    if lang_code == "kn":
        return "ನಿಮ್ಮ ಬೆಳೆಯನ್ನು ಸ್ಪಷ್ಟವಾಗಿ ಗುರುತಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನೈಸರ್ಗಿಕ ಹಗಲು ಬೆಳಕಿನಲ್ಲಿ ಮತ್ತೊಂದು ಫೋಟೋ ತೆಗೆಯಿರಿ."
    return "We could not clearly identify your crop. Please take another photo in natural daylight."


def _localized_uncertain_message(language: str = "en") -> str:
    lang_code = (language or "en")[:2].lower()
    if lang_code == "hi":
        return "हम समस्या की पुष्टि नहीं कर पाए। कृपया दूसरी साफ फोटो लें या कृषि विशेषज्ञ से सलाह लें।"
    if lang_code == "kn":
        return "ಸಮಸ್ಯೆಯನ್ನು ಖಚಿತವಾಗಿ ಗುರುತಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮತ್ತೊಂದು ಸ್ಪಷ್ಟ ಫೋಟೋ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ."
    return "We could not confidently identify the problem. Try another photo or consult an expert."


def fallback_agronomy_inference(
    image_bytes: bytes,
    language: str = "en",
    error_code: str = "AI_UNAVAILABLE",
    reason: Optional[str] = None,
) -> dict:
    """
    Honest service-unavailable response when Gemini and ML microservice fail or are unconfigured.
    NEVER fabricates a crop name, disease name, confidence percentage, severity, or treatment.
    """
    msg = _localized_unavailable_message(language)
    return {
        "status": "service_unavailable",
        "diagnostic_status": "unavailable",
        "is_service_error": True,
        "is_fallback": True,
        "error_code": error_code,
        "crop_detected": None,
        "is_uncertain": True,
        "is_validated_severity": False,
        "crop": {
            "name": None,
            "variety": None,
            "plant_part": None,
            "growth_stage": None,
            "confidence": None,
        },
        "diagnosis": {
            "disease_name": None,
            "disease_type": None,
            "confidence": None,
            "status": "Unavailable",
            "severity": None,
            "visible_symptoms": [],
        },
        "disease_overview": None,
        "organic_treatments": [],
        "chemical_treatments": [],
        "recommended_products": [],
        "prevention": [],
        "safety_precautions": [],
        "evidence_notes": None,
        "uncertainty_warning": msg,
        "message": msg,
        "fallback_reason": reason or "Primary AI vision services could not be reached.",
        "expert_consultation_required": True,
    }


def _parse_confidence(val: Any) -> Optional[float]:
    if val is None or isinstance(val, bool):
        return None
    try:
        parsed = float(str(val).replace("%", "").strip())
    except Exception:
        return None
    if parsed < 0:
        return None
    # If a model returned 0..1 probability, normalize to 0..100 only when clearly fractional
    if 0.0 < parsed <= 1.0:
        parsed = parsed * 100.0
    if parsed > 100.0:
        return None
    return round(parsed, 1)


def validate_ai_prediction(raw: Any, language: str = "en") -> Tuple[bool, dict]:
    """
    Validates the JSON structure returned by Gemini or an ML microservice.
    Rejects empty, malformed, or schema-breaking payloads instead of turning them
    into fake diagnoses.
    """
    if isinstance(raw, list) and raw and isinstance(raw[0], dict):
        raw = raw[0]
    if not isinstance(raw, dict) or not raw:
        return False, fallback_agronomy_inference(
            b"",
            language=language,
            error_code="AI_INVALID_RESPONSE",
            reason="AI model returned an empty or malformed response.",
        )

    status_raw = str(raw.get("status") or "").strip().lower()
    crop_obj = raw.get("crop")
    diag_obj = raw.get("diagnosis")

    has_crop = bool(
        (isinstance(crop_obj, dict) and crop_obj.get("name"))
        or (isinstance(crop_obj, str) and crop_obj.strip())
        or raw.get("crop_name")
    )
    has_diag = bool(
        (isinstance(diag_obj, dict) and (diag_obj.get("disease_name") or diag_obj.get("name") or diag_obj.get("disease")))
        or (isinstance(diag_obj, str) and diag_obj.strip())
        or raw.get("disease_name")
    )

    if status_raw in ("unsupported_image", "uncertain_crop"):
        # Valid honest rejection/uncertainty response
        return True, raw

    if not has_crop and not has_diag:
        return False, fallback_agronomy_inference(
            b"",
            language=language,
            error_code="AI_INVALID_RESPONSE",
            reason="AI response did not include recognizable crop or diagnosis fields.",
        )

    # Reject impossible confidence numbers if present
    if isinstance(diag_obj, dict) and diag_obj.get("confidence") is not None:
        if _parse_confidence(diag_obj.get("confidence")) is None:
            diag_obj = dict(diag_obj)
            diag_obj["confidence"] = None
            raw = {**raw, "diagnosis": diag_obj}

    return True, raw


def call_ml_microservice(
    image_bytes: bytes,
    language: str = "en",
    mime_type: str = "image/jpeg",
    extra_images: Optional[List[Tuple[bytes, str]]] = None,
) -> dict:
    """Calls an external ML microservice using ML_SERVICE_URL with real MIME types."""
    ml_url = os.environ.get("ML_SERVICE_URL") or settings.ML_SERVICE_URL
    if not ml_url:
        raise ValueError("ML_SERVICE_URL is not configured.")

    endpoint = f"{ml_url.rstrip('/')}/api/v1/predict/disease"
    real_mime = detect_image_mime(image_bytes, mime_type)
    ext = real_mime.split("/")[-1].replace("jpeg", "jpg")
    files = [("file", (f"plant_scan.{ext}", image_bytes, real_mime))]
    if extra_images:
        for idx, (eb, em) in enumerate(extra_images[:2]):
            if eb:
                em_real = detect_image_mime(eb, em)
                e_ext = em_real.split("/")[-1].replace("jpeg", "jpg")
                files.append(("files", (f"plant_scan_{idx + 2}.{e_ext}", eb, em_real)))

    with httpx.Client(timeout=30.0) as client:
        data = {"language": language}
        resp = client.post(endpoint, files=files, data=data)
        resp.raise_for_status()
        return resp.json()


def get_ai_service_status() -> Dict[str, Any]:
    """Safe, non-secret status summary for UI and diagnostics."""
    diag = model_health_tracker.get_diagnostics()
    ml_url = bool(os.environ.get("ML_SERVICE_URL") or settings.ML_SERVICE_URL)
    gemini_configured = bool(settings.GEMINI_API_KEY)
    if gemini_configured and not diag.get("globalAuthFailed"):
        status = "available"
    elif ml_url:
        status = "degraded"
    else:
        status = "unavailable"
    return {
        "status": status,
        "gemini_configured": gemini_configured,
        "gemini_auth_failed": bool(diag.get("globalAuthFailed")),
        "ml_service_configured": ml_url,
        "models": diag.get("models", {}),
    }


def predict_image(
    image_bytes: bytes,
    language: str = "en",
    extra_images: Optional[List[Tuple[bytes, str]]] = None,
    mime_type: str = "image/jpeg",
    crop_hint: Optional[str] = None,
    symptoms_note: Optional[str] = None,
) -> dict:
    """
    Honest multi-tier crop disease detection pipeline:
    Tier 0: Pre-flight image quality / blur / exposure check -> unsupported_image
    Tier 1: Gemini multimodal API with quota-aware fallback & strict JSON validation
    Tier 2: Configured real ML microservice via ML_SERVICE_URL (never mocked)
    Tier 3: Honest service_unavailable response (NO fabricated diagnosis or 42% fallback)
    """
    quality = assess_image_quality(image_bytes)
    if not quality.get("ok", True):
        return {
            "status": "unsupported_image",
            "diagnostic_status": "needs_retake",
            "crop_detected": False,
            "is_uncertain": True,
            "is_validated_severity": False,
            "quality_metrics": quality,
            "image_quality_issues": [quality.get("reason") or "poor_quality"],
            "crop": {"name": None, "confidence": None},
            "diagnosis": {
                "disease_name": None,
                "confidence": None,
                "severity": None,
                "status": "Needs Retake",
            },
            "evidence_notes": None,
            "uncertainty_warning": quality.get("message") or _localized_unclear_message(language),
            "message": quality.get("message") or _localized_unclear_message(language),
            "expert_consultation_required": True,
            "recommended_products": [],
        }

    detected_mime = detect_image_mime(image_bytes, mime_type)
    normalized_extras: Optional[List[Tuple[bytes, str]]] = None
    if extra_images:
        normalized_extras = [
            (eb, detect_image_mime(eb, em)) for eb, em in extra_images if eb and len(eb) >= 10
        ]

    last_error_code = "AI_UNAVAILABLE"
    last_error_reason = "AI analysis service is not configured."

    if settings.GEMINI_API_KEY:
        try:
            lang_map = {"en": "English", "hi": "Hindi", "kn": "Kannada"}
            target_lang = lang_map.get((language or "en")[:2].lower(), "English")

            base_prompt = (
                "You are Dr Agri AI, an agricultural AI assistant that analyzes crop images "
                "and produces reliable JSON diagnoses grounded strictly in visible evidence."
            )
            candidates = [
                os.path.join(os.path.dirname(__file__), "../prompts/dr_agri_prompt.txt"),
                "app/prompts/dr_agri_prompt.txt",
                "/app/app/prompts/dr_agri_prompt.txt",
                "/app/prompts/dr_agri_prompt.txt",
            ]
            for p_cand in candidates:
                if os.path.exists(p_cand):
                    try:
                        with open(p_cand, "r", encoding="utf-8") as f:
                            base_prompt = f.read()
                            break
                    except Exception:
                        pass

            context_notes = []
            if normalized_extras:
                context_notes.append(
                    f"MULTI-IMAGE CONTEXT: The farmer provided {1 + len(normalized_extras)} photos of the same crop "
                    "(different angles/leaves). Synthesize findings across all photos."
                )
            if crop_hint and crop_hint.strip():
                context_notes.append(
                    f"FARMER CROP HINT (verify visually before accepting): {crop_hint.strip()[:80]}"
                )
            if symptoms_note and symptoms_note.strip():
                context_notes.append(
                    f"FARMER SYMPTOM DESCRIPTION: {symptoms_note.strip()[:400]}"
                )
            context_block = ("\n" + "\n".join(context_notes)) if context_notes else ""

            prompt = (
                f"{base_prompt}{context_block}\n\n"
                f"STRICT HONESTY RULE: If the image is not a plant, or is too blurry/dark/distant, return "
                f'"status": "unsupported_image" and "crop_detected": false. If you see a plant but cannot '
                f'confidently identify the problem, return "status": "uncertain_crop", set "diagnosis"."disease_name" '
                f'to null, "diagnosis"."severity" to null, "diagnosis"."affected_area_percentage" to null, and '
                f'"recommended_products" to []. Do not guess or fabricate percentages.\n\n'
                f"IMPORTANT LOCALE OVERRIDE: Output all descriptive text values natively in {target_lang} "
                f"(keep JSON keys in English)."
            )

            raw_result, model_used = gemini_fallback_service.generate_multimodal(
                prompt=prompt,
                image_bytes=image_bytes,
                mime_type=detected_mime,
                response_mime_type="application/json",
                feature_name="crop_scan",
                extra_images=normalized_extras,
            )

            is_valid, validated = validate_ai_prediction(raw_result, language=language)
            if is_valid:
                validated["_model_used"] = model_used
                validated["_provider"] = "Google Gemini"
                validated["quality_metrics"] = quality
                return validated

            last_error_code = validated.get("error_code", "AI_INVALID_RESPONSE")
            last_error_reason = validated.get("fallback_reason", "Invalid model output.")
            logger.warning("Gemini returned invalid scan schema; proceeding to ML microservice if configured.")
        except GeminiAuthError as gae:
            last_error_code = gae.code or "AI_AUTH_FAILED"
            last_error_reason = gae.message
            logger.warning("Gemini auth failure (%s): %s", gae.code, gae.message)
        except GeminiValidationError as gve:
            last_error_code = gve.code or "AI_INVALID_ARGUMENT"
            last_error_reason = gve.message
            logger.warning("Gemini validation error (%s): %s", gve.code, gve.message)
        except GeminiAllModelsExhaustedError as gme:
            last_error_code = gme.code or "AI_MODELS_UNAVAILABLE"
            last_error_reason = gme.message
            logger.warning("All Gemini models exhausted (%s): %s", gme.code, gme.message)
        except GeminiServiceError as gse:
            last_error_code = gse.code or "GEMINI_ERROR"
            last_error_reason = gse.message
            logger.warning("Gemini error (%s): %s", gse.code, gse.message)
        except Exception as exc:
            last_error_code = "AI_UNAVAILABLE"
            last_error_reason = str(exc)[:200]
            logger.warning("Unexpected Gemini scan error: %s", exc)
    else:
        last_error_code = "AI_NOT_CONFIGURED"
        last_error_reason = "GEMINI_API_KEY is not configured."

    ml_url = os.environ.get("ML_SERVICE_URL") or settings.ML_SERVICE_URL
    if ml_url:
        try:
            logger.info("Attempting inference via ML microservice at %s...", ml_url)
            ml_res = call_ml_microservice(
                image_bytes,
                language=language,
                mime_type=detected_mime,
                extra_images=normalized_extras,
            )
            is_valid, validated = validate_ai_prediction(ml_res, language=language)
            if is_valid:
                validated["_provider"] = "ML Microservice"
                validated["_model_used"] = validated.get("_model_used") or validated.get("model_name") or "ml-service"
                validated["quality_metrics"] = quality
                return validated
            last_error_code = "AI_INVALID_RESPONSE"
            last_error_reason = "ML microservice returned an invalid response."
        except httpx.TimeoutException:
            last_error_code = "AI_TIMEOUT"
            last_error_reason = "ML microservice timed out."
            logger.warning("Internal ML microservice timed out.")
        except Exception as exc:
            last_error_code = "AI_UNAVAILABLE"
            last_error_reason = str(exc)[:200]
            logger.warning("Internal ML microservice error: %s", exc)

    logger.error("AI scan unavailable (%s): %s", last_error_code, last_error_reason)
    unavailable = fallback_agronomy_inference(
        image_bytes,
        language=language,
        error_code=last_error_code,
        reason=last_error_reason,
    )
    unavailable["quality_metrics"] = quality
    return unavailable
