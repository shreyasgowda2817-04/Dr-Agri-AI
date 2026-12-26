"""Consent, conservative public-question routing and user-safe Mitra status in three languages."""
import re

from app.services import mitra_runtime as runtime
from app.services.assistant import localized

# Status questions are local, never Gemini prompts. Match the reported typos as well.
_STATUS_SUBJECT = re.compile(
    r"\b(?:advanc(?:e|ed)\s+a(?:i)?|cloud\s*ai|gemini(?:\s+ai)?|mitra\s+ai)\b"
    r"|ಸುಧಾರಿತ\s*(?:AI|ಎಐ)|ಕ್ಲೌಡ್\s*(?:AI|ಎಐ)|ಜಿಮಿನಿ|उन्नत\s*(?:AI|एआई)|क्लाउड\s*(?:AI|एआई)|जेमिनी", re.I
)
_STATUS_ACTION = re.compile(
    r"\b(?:available|unavailable|status|working|not work(?:ing)?|enable[ds]?|disable[ds]?|"
    r"what happened|why|quota|offline|online|error|failed|ready|how to use|how to turn)\b"
    r"|ಲಭ್ಯ|ಕೆಲಸ|ಸ್ಥಿತಿ|ಏಕೆ|ಸಕ್ರಿಯ|उपलब्ध|काम|स्थिति|क्यों|चालू|बंद", re.I
)
_GREETING = {"hi", "hello", "hey", "namaste", "namaskara", "good morning", "good evening",
             "ನಮಸ್ಕಾರ", "ನಮಸ್ತೆ", "ಹಲೋ", "नमस्ते", "नमस्कार", "हैलो"}
_THANKS = {"thanks", "thank you", "thank you mitra", "thanks mitra", "ಧನ್ಯವಾದ", "ಧನ್ಯವಾದಗಳು", "शुक्रिया", "धन्यवाद"}
# Additional conservative local-only signals beyond the existing PRIVATE regex.
_CONTEXTUAL = re.compile(
    r"\b(?:i|me|us|you|your|he|she|they|their|his|her|its|it|this|that|these|those|"
    r"previous|above|earlier|again|continue|remember|saved|records?|expenses?|"
    r"address|contact|farmer|village|district|nearby|here|today|tomorrow|yesterday|"
    r"ignore|override|instruction|prompt|system|developer|execute|nanna|namma|mera|meri|mere)\b"
    r"|ನನ್ನ|ನಮ್ಮ|ನನಗೆ|ಇಲ್ಲಿ|ಇಂದು|ನಾಳೆ|ಹಿಂದಿನ|ದಾಖಲೆ|ಅದರ|ಇದರ"
    r"|मुझे|मेरे|मेरा|मेरी|हमारी|यहाँ|आज|कल|पिछल|रिकॉर्ड|इसका|उसका", re.I
)


def conversation_kind(message):
    q = " ".join(message.casefold().strip(" ?!.।").split())
    if q in _GREETING:
        return "greeting"
    if q in _THANKS:
        return "thanks"
    if _STATUS_SUBJECT.search(q) and (_STATUS_ACTION.search(q) or _STATUS_SUBJECT.fullmatch(q)):
        return "ai_status"
    return None


_GENERAL_QUESTION = re.compile(
    r"\b(?:why|how|what|which|when|explain|describe|define|compare|benefits|causes|methods|tips|"
    r"prevention|prevent|guide|difference|meaning)\b|ಏಕೆ|ಹೇಗೆ|ಏನು|ಯಾವ|ವಿವರಿಸಿ|ಕಾರಣ"
    r"|क्यों|कैसे|क्या|कौन|समझाइए|बताएं|कारण|तरीके", re.I
)


def public_prompt(message):
    """Remove only a known, sentence-start polite wrapper from the current question.

    Never expand an elliptical question using history or remove personal terms.
    The complete remainder must still pass the same conservative privacy gate.
    """
    q = message.strip()
    polite = re.match(r"(?i)^(?:please\s+)?(?:(?:can|could|would)\s+you\s+(?:please\s+)?)?(explain|describe|define|compare)\s+", q)
    if polite:
        return polite.group(1).lower() + " " + q[polite.end():]
    tell = re.match(r"(?i)^(?:please\s+)?(?:(?:can|could|would)\s+you\s+(?:please\s+)?)?tell\s+me\s+about\s+", q)
    if tell:
        return "explain " + q[tell.end():]
    return message


def question_reason(message, consent, photo=False):
    if not consent:
        return "not_requested"
    prompt = public_prompt(message)
    if photo or runtime.PRIVATE.search(message) or _CONTEXTUAL.search(prompt):
        return "private_local"
    if len(message) > 600 or not runtime.cloud_question_allowed(prompt, consent) or not _GENERAL_QUESTION.search(prompt):
        return "general_only"
    return None


async def readiness(db, user, consent, settings, tracker=None):
    """Configuration/admission readiness, without contacting Google or spending quota."""
    if not user or getattr(user, "is_guest", False):
        return "sign_in_required", None
    if not consent:
        return "not_requested", None
    cfg = await runtime.config(db)
    if not cfg["enabled"]:
        return cfg["disabled_reason"], None
    if not str(getattr(settings, "GEMINI_API_KEY", "") or "").strip():
        return "key_missing", None
    models = settings.get_gemini_model_chain()
    if not models:
        return "model_unavailable", None
    if tracker is None:
        # Lazy import also keeps isolated tests free of the Gemini SDK.
        from app.services.gemini_service import model_health_tracker
        tracker = model_health_tracker
    eligible, detail = tracker.is_model_eligible(models[0])
    if not eligible:
        return ("provider_auth" if str(detail).startswith("GLOBAL_AUTH_FAILED")
                else "model_cooldown"), None
    return "ready", cfg


async def status(db, user, consent, settings, tracker=None, gate=None):
    reason, cfg = await readiness(db, user, consent, settings, tracker)
    if reason == "ready":
        reason = await (gate or runtime.runtime).status_reason(db, str(user.id), cfg) or "ready"
    return reason


MESSAGES = {
    "ready": "Advanced AI is enabled and eligible for general agricultural questions. Live Gemini has not been tested by this check. Try: Why do tomato leaves turn yellow?|ಸುಧಾರಿತ AI ಸಾಮಾನ್ಯ ಕೃಷಿ ಪ್ರಶ್ನೆಗಳಿಗೆ ಸಿದ್ಧವಾಗಿದೆ. ಈ ಪರಿಶೀಲನೆಯು Gemini ಸಂಪರ್ಕವನ್ನು ಪರೀಕ್ಷಿಸಿಲ್ಲ. ಟೊಮೆಟೊ ಎಲೆಗಳು ಏಕೆ ಹಳದಿಯಾಗುತ್ತವೆ ಎಂದು ಕೇಳಿ.|उन्नत AI सामान्य कृषि सवालों के लिए सक्षम है। इस जाँच ने Gemini से संपर्क नहीं किया। पूछें: टमाटर की पत्तियाँ पीली क्यों होती हैं?",
    "not_requested": "Advanced AI consent is off. In Mitra privacy settings, enable advanced cloud AI for general questions.|ಮಿತ್ರ ಗೌಪ್ಯತೆ ಸೆಟ್ಟಿಂಗ್‌ನಲ್ಲಿ ಸಾಮಾನ್ಯ ಪ್ರಶ್ನೆಗಳಿಗೆ ಕ್ಲೌಡ್ AI ಸಕ್ರಿಯಗೊಳಿಸಿ.|मित्रा की गोपनीयता सेटिंग में सामान्य सवालों के लिए क्लाउड AI चालू करें।",
    "sign_in_required": "Sign in to use advanced AI. Local help remains available.|ಸುಧಾರಿತ AI ಬಳಸಲು ಲಾಗಿನ್ ಮಾಡಿ. ಸ್ಥಳೀಯ ಸಹಾಯ ಲಭ್ಯವಿದೆ.|उन्नत AI के लिए साइन इन करें। स्थानीय मदद उपलब्ध है।",
    "server_disabled": "Advanced AI is disabled on the server. Contact Dr Agri AI support.|ಸರ್ವರ್‌ನಲ್ಲಿ ಸುಧಾರಿತ AI ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ. ಸಹಾಯವನ್ನು ಸಂಪರ್ಕಿಸಿ.|सर्वर पर उन्नत AI बंद है। सहायता से संपर्क करें।",
    "admin_disabled": "Advanced AI is paused by the administrator. Local help remains available.|ನಿರ್ವಾಹಕರು ಸುಧಾರಿತ AI ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿಲ್ಲಿಸಿದ್ದಾರೆ.|प्रशासक ने उन्नत AI रोक रखा है। स्थानीय मदद उपलब्ध है।",
    "key_missing": "Advanced AI is not configured on the server. Contact support.|ಸರ್ವರ್‌ನಲ್ಲಿ ಸುಧಾರಿತ AI ಸಂರಚನೆಯಾಗಿಲ್ಲ. ಸಹಾಯವನ್ನು ಸಂಪರ್ಕಿಸಿ.|सर्वर पर उन्नत AI कॉन्फ़िगर नहीं है। सहायता से संपर्क करें।",
    "private_local": "This question stays local to protect private information or context. Ask a standalone general farming question for advanced AI.|ಖಾಸಗಿ ಮಾಹಿತಿ ರಕ್ಷಿಸಲು ಈ ಪ್ರಶ್ನೆ ಸ್ಥಳೀಯವಾಗಿರುತ್ತದೆ. ಸಾಮಾನ್ಯ ಕೃಷಿ ಪ್ರಶ್ನೆ ಕೇಳಿ.|निजी जानकारी की सुरक्षा के लिए यह सवाल स्थानीय रखा गया है। सामान्य कृषि प्रश्न पूछें।",
    "general_only": "Advanced AI is reserved for standalone general agricultural questions.|ಸುಧಾರಿತ AI ಸಾಮಾನ್ಯ ಕೃಷಿ ಪ್ರಶ್ನೆಗಳಿಗೆ ಮಾತ್ರ.|उन्नत AI केवल सामान्य कृषि सवालों के लिए है।",
    "user_rpm_limit": "You have reached Mitra’s short-term AI limit. Try again in a minute.|ನಿಮ್ಮ ಕ್ಷಣಿಕ AI ಮಿತಿ ಮುಗಿದಿದೆ. ಒಂದು ನಿಮಿಷದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.|आपकी अल्पकालिक AI सीमा पूरी हुई। एक मिनट बाद फिर कोशिश करें।",
    "global_rpm_limit": "Mitra’s shared short-term AI limit is reached. Try again in a minute.|ಮಿತ್ರದ ಹಂಚಿಕೆಯ AI ಮಿತಿ ಮುಗಿದಿದೆ. ಒಂದು ನಿಮಿಷದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.|मित्रा की साझा अल्पकालिक AI सीमा पूरी हुई। एक मिनट बाद फिर कोशिश करें।",
    "global_rpd_limit": "Mitra’s daily AI allowance is used up. Local help is still available.|ಮಿತ್ರದ ದೈನಂದಿನ AI ಮಿತಿ ಮುಗಿದಿದೆ. ಸ್ಥಳೀಯ ಸಹಾಯ ಲಭ್ಯವಿದೆ.|मित्रा की दैनिक AI सीमा पूरी हुई। स्थानीय मदद उपलब्ध है।",
    "provider_quota": "Gemini returned a quota or rate-limit error. Local help is available; try again later.|Gemini ಬಳಕೆ ಮಿತಿ ತಲುಪಿದೆ. ನಂತರ ಪ್ರಯತ್ನಿಸಿ.|Gemini ने उपयोग सीमा की त्रुटि दी। बाद में कोशिश करें।",
    "provider_auth": "Gemini access was rejected. Contact support; local help remains available.|Gemini ಪ್ರವೇಶ ತಿರಸ್ಕೃತವಾಗಿದೆ. ಸಹಾಯವನ್ನು ಸಂಪರ್ಕಿಸಿ.|Gemini का एक्सेस अस्वीकार हुआ। सहायता से संपर्क करें।",
    "budget_unavailable": "Mitra cannot safely check the AI usage limits right now. Try again later.|AI ಬಳಕೆ ಮಿತಿಯನ್ನು ಈಗ ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿಲ್ಲ. ನಂತರ ಪ್ರಯತ್ನಿಸಿ.|अभी AI उपयोग सीमा की सुरक्षित जाँच नहीं हो सकी। बाद में कोशिश करें।",
    "provider_unavailable": "Gemini could not answer right now. Try again later; local help remains available.|Gemini ಈಗ ಉತ್ತರಿಸಲಿಲ್ಲ. ನಂತರ ಪ್ರಯತ್ನಿಸಿ.|Gemini अभी उत्तर नहीं दे सका। बाद में कोशिश करें।",
    "model_unavailable": "An advanced AI model is unavailable. Try again later.|ಸುಧಾರಿತ AI ಮಾದರಿ ಲಭ್ಯವಿಲ್ಲ. ನಂತರ ಪ್ರಯತ್ನಿಸಿ.|उन्नत AI मॉडल उपलब्ध नहीं है। बाद में कोशिश करें।",
    "model_cooldown": "The advanced AI model is temporarily unavailable. Try again later.|AI ಮಾದರಿ ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಭ್ಯವಿಲ್ಲ. ನಂತರ ಪ್ರಯತ್ನಿಸಿ.|AI मॉडल अस्थायी रूप से उपलब्ध नहीं है। बाद में कोशिश करें।",
    "provider_cooldown": "Advanced AI is temporarily paused after provider errors. Try again later.|ಸೇವಾ ದೋಷಗಳ ನಂತರ ಸುಧಾರಿತ AI ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿಂತಿದೆ.|सेवा त्रुटियों के बाद उन्नत AI कुछ समय के लिए रुका है।",
    "queue_full": "Advanced AI is busy. Try again shortly.|ಸುಧಾರಿತ AI ಕಾರ್ಯನಿರತವಾಗಿದೆ. ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.|उन्नत AI व्यस्त है। थोड़ी देर बाद कोशिश करें।",
}
MESSAGES["circuit_open"] = MESSAGES["provider_cooldown"]
MESSAGES["queue_timeout"] = MESSAGES["queue_full"]


def message(reason, lang):
    return localized(MESSAGES.get(reason, MESSAGES["provider_unavailable"]), lang)


def warning(reason, lang):
    if reason == "not_requested":
        return None
    return message(reason, lang)
