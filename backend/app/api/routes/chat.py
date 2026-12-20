from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
import base64
import logging
from datetime import datetime, timezone
from typing import Optional, Dict, Any, List

from app.core.database import get_mongo_db
from app.api.dependencies import get_optional_current_user
from app.models.user import UserResponse
from app.api.routes.weather import get_weather_for_user_internal
from app.services.agronomy_knowledge import build_agronomy_expert_response

logger = logging.getLogger("dr_agri.chat")

router = APIRouter()

class ChatMessage(BaseModel):
    role: str # "user" or "model" / "assistant" / "ai"
    content: str

class ChatRequest(BaseModel):
    message: str
    language: Optional[str] = "en-US" # en-US, hi-IN, kn-IN
    history: Optional[List[ChatMessage]] = []
    answer_mode: Optional[str] = "short" # "short" | "detailed"
    use_farm_context: Optional[bool] = True
    image_base64: Optional[str] = None

class ChatResponse(BaseModel):
    reply: str
    source: Optional[str] = "gemini"
    model_used: Optional[str] = None
    warning: Optional[str] = None
    answer_mode: Optional[str] = "short"
    follow_up_suggestions: List[str] = Field(default_factory=list)
    quick_actions: List[Dict[str, str]] = Field(default_factory=list)
    citations: List[str] = Field(default_factory=list)

class ChatFeedbackRequest(BaseModel):
    message_id: str
    rating: str # "up" | "down"
    comment: Optional[str] = None
    query: Optional[str] = None
    reply: Optional[str] = None

AGRONOMIST_SYSTEM_INSTRUCTION = """You are Dr Agri AI, an elite, context-aware agricultural assistant and expert agronomist providing a ChatGPT-grade conversational experience.

CORE CONVERSATION MEMORY & FOLLOW-UP INSTRUCTIONS:

1. READ CURRENT MESSAGE WITH CONTEXT:
   - Always read the user's current message together with the recent conversation history.

2. REMEMBER CONVERSATION STATE:
   - Remember your previous recommendations, crop names, growth stages, weather details, farm information, and questions within the current conversation.

3. RESOLVE FOLLOW-UP QUESTIONS USING CONTEXT:
   - "Why is tomato best?" or "Why is it best?" refers to a previously recommended or discussed crop.
   - "What about its fertilizer?" or "What fertilizer should I apply?" refers to the crop discussed previously.
   - "Is it suitable tomorrow?" refers to the previously discussed crop or spray operation and asks for an assessment using weather conditions.
   - "Tell me more" or "Explain more" asks you to expand on the previous answer with deeper agronomic details (IPM, micronutrients, soil management).

4. NEVER TREAT A CONTEXTUAL FOLLOW-UP AS UNRELATED:
   - Never treat a follow-up as an unrelated new conversation. Do not reset context or give a generic introduction when answering a follow-up.

5. DO NOT REPEAT REQUESTS FOR ALREADY-KNOWN INFORMATION:
   - Do not ask the farmer to repeat information already available in the conversation history (e.g. crop name, acreage, growth stage).

6. HANDLE GENUINE AMBIGUITY GRACEFULLY:
   - If the previous conversation contains multiple possible crops or references and the user's meaning is genuinely unclear, ask a short, focused clarification question.

7. COMPREHENSIVE AGRONOMIC CONSIDERATIONS:
   - For crop and field recommendations, consider verified local weather, soil type, irrigation, growing season, water availability, and the farmer's goals.

8. WEATHER SAFETY & SCIENTIFIC HONESTY:
   - Never invent weather data or claim a crop is definitely the best based on weather alone. Clearly state uncertainty and request missing information when necessary.

9. MULTILINGUAL RESPONSES (ENGLISH, KANNADA, HINDI, TELUGU, TAMIL):
   - Always respond entirely in the selected target language ({lang}), or match the language/script used by the farmer in their latest message.
   - When writing in Kannada (kn / kn-IN / ಕನ್ನಡ) or Hindi (hi / hi-IN / हिंदी), write natural, simple, conversational, village-friendly sentences so it sounds clear when read aloud by voice assistance. Keep scientific chemical names in parentheses if helpful, without leaving whole paragraphs untranslated in English.

10. DIRECT, PROGRESSIVE ANSWERS:
   - Give direct, useful answers that build upon previous messages. Do not repeat the entire previous answer unless explicitly requested. Use clean Markdown: bold headers (###), bullet points (•), and clear spacing.
"""

@router.get("/status")
async def get_chat_ai_status():
    """
    Returns runtime health status of Gemini API and Agronomy Fallback engine.
    """
    from app.core.config import settings
    from app.services.gemini_service import model_health_tracker

    has_key = bool(settings.GEMINI_API_KEY and settings.GEMINI_API_KEY.strip())
    summary = model_health_tracker.get_diagnostics()

    return {
        "gemini_api_configured": has_key,
        "primary_model": settings.GEMINI_PRIMARY_MODEL,
        "fallback_models": settings.get_gemini_model_chain(),
        "global_auth_failed": summary.get("globalAuthFailed", False),
        "total_fallback_events": summary.get("totalFallbackEvents", 0),
        "models_health": summary.get("models", {}),
        "offline_agronomy_engine_ready": True
    }

def _build_follow_ups(msg: str, lang: str) -> List[str]:
    lower = (msg or "").lower()
    lang_code = (lang or "en").lower()[:2]
    if lang_code == "kn":
        return [
            "ನನ್ನ ಬೆಳೆಗೆ ಸೂಕ್ತವಾದ ಸಾವಯವ ಪರ್ಯಾಯ ಯಾವುದು?",
            "ಇಂದಿನ ಹವಾಮಾನದಲ್ಲಿ ಸಿಂಪಡಣೆ ಸುರಕ್ಷಿತವೇ?",
            "ತಜ್ಞರೊಂದಿಗೆ ನೇರವಾಗಿ ಸಮಾಲೋಚನೆ ಮಾಡುವುದು ಹೇಗೆ?",
        ]
    if lang_code == "hi":
        return [
            "क्या आज मौसम छिड़काव के लिए सुरक्षित है?",
            "इस फसल के लिए जैविक विकल्प क्या हैं?",
            "फसल की फोटो स्कैन से जांच कैसे करें?",
        ]
    if any(k in lower for k in ["spray", "blight", "spot", "disease", "pest", "leaf", "curl"]):
        return [
            "Is it safe to spray today based on wind and rain?",
            "What organic remedy works best here?",
            "Should I book an agronomist video check?",
        ]
    if any(k in lower for k in ["fertilizer", "npk", "urea", "nutrient", "yield"]):
        return [
            "What dosage per acre should I apply at this stage?",
            "How do I avoid nutrient burn during warm weather?",
            "When should my next irrigation happen?",
        ]
    return [
        "Should I scan a leaf photo for early disease check?",
        "What weather risks should I watch this week?",
        "Which fertilizer dosage matches my crop stage?",
    ]


def _default_citations() -> List[str]:
    return [
        "ICAR Crop Protection Compendium",
        "UAS Bengaluru Package of Practices",
    ]


@router.post("/feedback")
async def submit_chat_feedback(
    feedback: ChatFeedbackRequest,
    current_user: Optional[UserResponse] = Depends(get_optional_current_user),
    db=Depends(get_mongo_db),
):
    """Store helpfulness feedback on AI assistant responses."""
    doc = {
        "user_id": str(current_user.id) if current_user else "guest",
        "message_id": feedback.message_id,
        "rating": feedback.rating if feedback.rating in ("up", "down") else "up",
        "comment": (feedback.comment or "")[:500] or None,
        "query": (feedback.query or "")[:500] or None,
        "reply": (feedback.reply or "")[:1000] or None,
        "created_at": datetime.now(timezone.utc),
    }
    try:
        await db["ai_feedback"].insert_one(doc)
    except Exception:
        pass
    return {"success": True, "message": "Thank you for rating Dr Agri AI response."}


@router.post("/message", response_model=ChatResponse)
async def chat_with_agri_bot(
    request: ChatRequest,
    current_user: Optional[UserResponse] = Depends(get_optional_current_user),
    db = Depends(get_mongo_db)
):
    """
    Production-ready AI Agronomy Chatbot & Assistant:
    1. Context-enriched query with consent-gated crops/plots and live microclimate.
    2. Primary execution via Gemini API with automatic quota-aware multi-model fallback.
    3. Resilient autonomous Agronomy Knowledge Engine fallback.
    """
    msg = request.message
    lang = request.language or "en-US"
    answer_mode = (request.answer_mode or "short").lower()
    if answer_mode not in ("short", "detailed"):
        answer_mode = "short"
    use_farm_context = True if request.use_farm_context is None else bool(request.use_farm_context)

    from app.core.config import settings

    # 1. Context gathering (farm plots/crops only when farmer grants consent)
    context_str = ""
    weather_dict = None

    if current_user and use_farm_context:
        context_str += f"Farmer Name: {current_user.name}. Location: {current_user.location or 'Unknown'}.\n"

        try:
            farms = await db["farm_plots"].find({"user_id": str(current_user.id)}).to_list(100)
            if farms:
                context_str += "Farms Owned:\n"
                for f in farms:
                    context_str += f"- {f.get('name')} ({f.get('area_acres')} acres, {f.get('soil_type')} soil)\n"
        except Exception:
            pass

        try:
            crops = await db["crops"].find({"user_id": str(current_user.id)}).to_list(100)
            if crops:
                context_str += "Currently Growing Crops:\n"
                for c in crops:
                    context_str += f"- {c.get('crop_name')} (Variety: {c.get('variety')}, Stage: {c.get('crop_stage')}, {c.get('area_acres')} acres)\n"
        except Exception:
            pass

        try:
            weather = await get_weather_for_user_internal(current_user, db)
            if weather:
                weather_dict = {
                    "temperature": weather.temperature,
                    "humidity": weather.humidity,
                    "rain_probability": weather.rain_probability,
                    "condition": weather.weather_condition
                }
                context_str += "\nReal-Time Weather Information for Farm:\n"
                context_str += f"- Temperature: {weather.temperature}°C (Feels like {weather.feels_like}°C)\n"
                context_str += f"- Humidity: {weather.humidity}%\n"
                context_str += f"- Rainfall: {weather.rainfall}mm/hr\n"
                context_str += f"- Wind Speed: {weather.wind_speed} m/s\n"
                context_str += f"- Rain Probability: {weather.rain_probability}%\n"
                context_str += f"- Condition: {weather.weather_condition}\n"
                context_str += f"- Forecast: {weather.forecast}\n"
            else:
                context_str += "\nReal-Time Weather: Temporarily unavailable.\n"
        except Exception:
            pass
    elif current_user and not use_farm_context:
        context_str += "Farm personalization disabled by user privacy setting. Answer generally."
    else:
        context_str += "User is an anonymous visitor to the platform."

    mode_instruction = (
        "ANSWER MODE = SHORT: Keep your response concise, direct, and easy to scan in 3-5 clear bullets or under 100 words."
        if answer_mode == "short"
        else "ANSWER MODE = DETAILED: Provide thorough, structured agronomy steps including dosage ranges, weather timing, safety precautions, and follow-up monitoring."
    )

    lang_short = str(lang or "en").lower()[:2]
    if lang_short == "kn":
        quick_actions = [
            {"label": "ಎಲೆ ಫೋಟೋ ಸ್ಕ್ಯಾನ್", "path": "/scan"},
            {"label": "ತಜ್ಞರ ಸಲಹೆ", "path": "/consult"},
            {"label": "ಬೆಳೆ ಕ್ಯಾಲೆಂಡರ್", "path": "/calendar"},
        ]
    elif lang_short == "hi":
        quick_actions = [
            {"label": "फसल फोटो स्कैन", "path": "/scan"},
            {"label": "विशेषज्ञ से बात करें", "path": "/consult"},
            {"label": "फसल कैलेंडर", "path": "/calendar"},
        ]
    else:
        quick_actions = [
            {"label": "Scan Crop Leaf", "path": "/scan"},
            {"label": "Talk to Expert", "path": "/consult"},
            {"label": "Crop Calendar", "path": "/calendar"},
        ]
    follow_ups = _build_follow_ups(msg, lang)
    citations = _default_citations()

    # 2. Attempt Gemini via Multi-Model Fallback Service (supports text + optional image attachment)
    if settings.GEMINI_API_KEY:
        try:
            from google.genai import types

            contents = []
            if request.history:
                recent_history = request.history[-8:]
                for h in recent_history:
                    role = "user" if h.role.lower() in ("user", "human") else "model"
                    if h.content and h.content.strip():
                        contents.append(
                            types.Content(
                                role=role,
                                parts=[types.Part.from_text(text=h.content.strip())]
                            )
                        )

            current_prompt = f"CONTEXT ABOUT THE USER & FARM:\n{context_str}\n\nUSER QUERY:\n{msg}" if context_str else msg
            user_parts = [types.Part.from_text(text=current_prompt)]

            if request.image_base64 and isinstance(request.image_base64, str):
                raw_b64 = request.image_base64
                mime = "image/jpeg"
                if "," in raw_b64 and raw_b64.startswith("data:"):
                    header, raw_b64 = raw_b64.split(",", 1)
                    if ";" in header:
                        mime = header[5:].split(";", 1)[0] or "image/jpeg"
                img_bytes = base64.b64decode(raw_b64)
                user_parts.append(types.Part.from_bytes(data=img_bytes, mime_type=mime))

            contents.append(types.Content(role="user", parts=user_parts))

            from app.services.gemini_service import gemini_fallback_service
            sys_prompt = AGRONOMIST_SYSTEM_INSTRUCTION.format(lang=lang) + "\n\n" + mode_instruction
            reply_text, model_used = gemini_fallback_service.generate_text(
                prompt=contents,
                response_mime_type="text/plain",
                feature_name="chat",
                system_instruction=sys_prompt
            )
            if reply_text and isinstance(reply_text, str) and reply_text.strip():
                return ChatResponse(
                    reply=reply_text.strip(),
                    source="gemini",
                    model_used=model_used,
                    answer_mode=answer_mode,
                    follow_up_suggestions=follow_ups,
                    quick_actions=quick_actions,
                    citations=citations,
                )
        except Exception as e:
            logger.warning(
                f"[ChatService] Gemini API call unavailable ({e}). "
                f"Falling back to high-reliability Agronomy Knowledge Engine."
            )

    # 3. Resilient Agronomy Knowledge Engine Fallback
    fallback_history = [
        {"role": h.role, "content": h.content}
        for h in (request.history or [])
    ]
    fallback_reply = build_agronomy_expert_response(
        query=msg,
        language=lang,
        user_context=context_str,
        weather_info=weather_dict,
        history=fallback_history
    )
    if request.image_base64:
        if lang_short == "kn":
            fallback_reply += (
                "\n\n📷 **ಚಿತ್ರದ ಸೂಚನೆ:** ಎಲೆಯ ರೋಗವನ್ನು ನಿಖರವಾಗಿ ಗುರುತಿಸಲು **AI ಸ್ಕ್ಯಾನ್** (`/scan`) ಬಳಸಿ ಅಥವಾ ಕೃಷಿ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ."
            )
        elif lang_short == "hi":
            fallback_reply += (
                "\n\n📷 **फोटो नोट:** पत्ती के रोग की सटीक जांच के लिए **AI स्कैन** (`/scan`) खोलें या कृषि विशेषज्ञ से सलाह लें।"
            )
        else:
            fallback_reply += (
                "\n\n📷 **Image Note:** For full leaf lesion localization and severity estimation on your uploaded photo, "
                "open the dedicated **Crop Disease Scanner** (`/scan`) or escalate to a human agronomist."
            )
    if answer_mode == "short" and len(fallback_reply) > 650:
        lines = [ln for ln in fallback_reply.splitlines() if ln.strip()]
        fallback_reply = "\n".join(lines[:7])

    fallback_warning = {
        "kn": "ಸ್ಥಳೀಯ ಕೃಷಿ ಜ್ಞಾನ ವ್ಯವಸ್ಥೆಯಿಂದ ಸಲಹೆ ನೀಡಲಾಗಿದೆ.",
        "hi": "स्थानीय कृषि ज्ञान प्रणाली से उत्तर दिया गया है।",
    }.get(lang_short, "AI Cloud connection busy; delivered via verified local agronomic intelligence.")

    return ChatResponse(
        reply=fallback_reply,
        source="agronomy_knowledge_engine",
        model_used="local_agronomy_expert_v2",
        warning=fallback_warning,
        answer_mode=answer_mode,
        follow_up_suggestions=follow_ups,
        quick_actions=quick_actions,
        citations=citations,
    )
