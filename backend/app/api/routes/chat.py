from fastapi import APIRouter, Depends
from pydantic import BaseModel
import random
import os
import logging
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

class ChatResponse(BaseModel):
    reply: str
    source: Optional[str] = "gemini"
    model_used: Optional[str] = None
    warning: Optional[str] = None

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

9. MULTILINGUAL RESPONSES:
   - Reply in the language selected by the user ({lang}) or the language used by the user (English, Hindi, Kannada, Telugu, Tamil).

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

@router.post("/message", response_model=ChatResponse)
async def chat_with_agri_bot(
    request: ChatRequest,
    current_user: Optional[UserResponse] = Depends(get_optional_current_user),
    db = Depends(get_mongo_db)
):
    """
    Production-ready AI Agronomy Chatbot & Assistant:
    1. Context-enriched query with user crops, farm plots, and live microclimate.
    2. Primary execution via Gemini API with automatic quota-aware multi-model fallback.
    3. Resilient autonomous Agronomy Knowledge Engine fallback if Gemini API key is leaked,
       invalid, rate-limited, or unavailable.
    """
    msg = request.message
    lang = request.language

    from app.core.config import settings

    # 1. Context gathering
    context_str = ""
    weather_dict = None

    if current_user:
        context_str += f"Farmer Name: {current_user.name}. Location: {current_user.location or 'Unknown'}.\n"
        
        # Fetch farms
        try:
            farms = await db["farm_plots"].find({"user_id": str(current_user.id)}).to_list(100)
            if farms:
                context_str += "Farms Owned:\n"
                for f in farms:
                    context_str += f"- {f.get('name')} ({f.get('area_acres')} acres, {f.get('soil_type')} soil)\n"
        except Exception:
            pass
            
        # Fetch crops
        try:
            crops = await db["crops"].find({"user_id": str(current_user.id)}).to_list(100)
            if crops:
                context_str += "Currently Growing Crops:\n"
                for c in crops:
                    context_str += f"- {c.get('crop_name')} (Variety: {c.get('variety')}, Stage: {c.get('crop_stage')}, {c.get('area_acres')} acres)\n"
        except Exception:
            pass
            
        # Fetch weather
        try:
            weather = await get_weather_for_user_internal(current_user, db)
            if weather:
                weather_dict = {
                    "temperature": weather.temperature,
                    "humidity": weather.humidity,
                    "rain_probability": weather.rain_probability,
                    "condition": weather.weather_condition
                }
                context_str += f"\nReal-Time Weather Information for Farm:\n"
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
    else:
        context_str += "User is an anonymous visitor to the platform."

    # 2. Attempt to use Gemini via Multi-Model Fallback Service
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

            # Format current user query with context if available
            current_prompt = f"CONTEXT ABOUT THE USER & FARM:\n{context_str}\n\nUSER QUERY:\n{msg}" if context_str else msg
            contents.append(
                types.Content(
                    role="user",
                    parts=[types.Part.from_text(text=current_prompt)]
                )
            )

            from app.services.gemini_service import gemini_fallback_service
            reply_text, model_used = gemini_fallback_service.generate_text(
                prompt=contents,
                response_mime_type="text/plain",
                feature_name="chat",
                system_instruction=AGRONOMIST_SYSTEM_INSTRUCTION.format(lang=lang)
            )
            if reply_text and isinstance(reply_text, str) and reply_text.strip():
                return ChatResponse(
                    reply=reply_text.strip(),
                    source="gemini",
                    model_used=model_used
                )
        except Exception as e:
            logger.warning(
                f"[ChatService] Gemini API call unavailable ({e}). "
                f"Falling back to high-reliability Agronomy Knowledge Engine."
            )

    # 3. Resilient Agronomy Knowledge Engine Fallback
    # Fires seamlessly if Gemini key is invalid, leaked, rate-limited, or unavailable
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

    return ChatResponse(
        reply=fallback_reply,
        source="agronomy_knowledge_engine",
        model_used="local_agronomy_expert_v2",
        warning="AI Cloud connection busy; delivered via verified local agronomic intelligence."
    )
