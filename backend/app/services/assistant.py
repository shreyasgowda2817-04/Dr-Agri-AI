"""Curated multilingual retrieval and read-only, owner-scoped assistant tools."""

import re
from datetime import datetime, timezone, timedelta
from difflib import get_close_matches
from app.services.agronomy_knowledge import detect_crops_in_text, dialogue_slots

# First match wins. Actions are symbols, never URLs from an LLM.
GUIDES = [
    (
        "otp",
        r"otp|verification code|ಒಟಿಪಿ|ओटीपी",
        "login support",
        "Check the email spelling and spam folder. Wait for the resend timer and use only the newest code. Never share a code with support.|ಇಮೇಲ್ ಮತ್ತು ಸ್ಪ್ಯಾಮ್ ಪರಿಶೀಲಿಸಿ. ಸಮಯ ಮುಗಿದ ಮೇಲೆ ಹೊಸ ಕೋಡ್ ಕೇಳಿ. ಕೋಡ್ ಹಂಚಿಕೊಳ್ಳಬೇಡಿ.|ईमेल और स्पैम देखें। टाइमर के बाद नया कोड माँगें। कोड किसी को न दें।",
    ),
    (
        "password",
        r"password|ಪಾಸ್‌ವರ್ಡ್|पासवर्ड",
        "reset login",
        "Open Forgot password, enter your registered email and follow the reset instructions.|ನೋಂದಾಯಿತ ಇಮೇಲ್ ಬಳಸಿ ಪಾಸ್‌ವರ್ಡ್ ಬದಲಿಸಿ.|पंजीकृत ईमेल से पासवर्ड रीसेट करें।",
    ),
    (
        "register",
        r"register|sign ?up|create.*account|ನೋಂದಣಿ|पंजीकरण",
        "register login",
        "Open Create Account, enter your details and verify your email. For Google sign-in, choose Continue with Google on the login screen.|ಖಾತೆ ತೆರೆಯಲು ವಿವರಗಳನ್ನು ನಮೂದಿಸಿ ಮತ್ತು ಇಮೇಲ್ ದೃಢೀಕರಿಸಿ.|खाता बनाने के लिए विवरण भरें और ईमेल सत्यापित करें।",
    ),
    (
        "login",
        r"log ?in|sign ?in|google auth|ಲಾಗಿನ್|लॉगिन",
        "login reset support",
        "Use your registered email or Continue with Google. If sign-in fails, check your connection and try password recovery.|ನೋಂದಾಯಿತ ಇಮೇಲ್ ಅಥವಾ Google ಮೂಲಕ ಪ್ರವೇಶಿಸಿ.|अपने ईमेल या Google से साइन इन करें।",
    ),
    (
        "permissions",
        r"camera|microphone|permission|gps|ಕ್ಯಾಮೆರಾ|कैमरा|mic\b",
        "settings support",
        "Open browser site settings. Allow only the camera, microphone or location you need. Reload the page and try again.|ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಅಗತ್ಯ ಅನುಮತಿ ನೀಡಿ. ಪುಟ ಮರುಲೋಡ್ ಮಾಡಿ.|ब्राउज़र में ज़रूरी अनुमति दें और पेज दोबारा खोलें।",
    ),
    (
        "failure",
        r"upload.*(fail|error)|scan.*(fail|error|working)|slow|not loading|connection|call.*(fail|error|connect)|bug|ದೋಷ|त्रुटि",
        "support scan",
        "Check connectivity and site permissions. For scans use a clear JPEG or PNG. If it still fails, send support the error and time, without secrets.|ಸಂಪರ್ಕ ಮತ್ತು ಅನುಮತಿ ಪರಿಶೀಲಿಸಿ. ಸಮಸ್ಯೆ ಮುಂದುವರಿದರೆ ಸಹಾಯ ಪಡೆಯಿರಿ.|कनेक्शन और अनुमति जाँचें। समस्या बनी रहे तो सहायता लें।",
    ),
    (
        "payment",
        r"payment|paid|money deducted|upi|refund|return.*(item|product|order)|cancel.*order|ಪಾವತಿ|ಮರುಪಾವತಿ|भुगतान|रिफंड|पैसे कट",
        "orders support",
        "Check the order and payment status in My Orders before paying again. For a missing payment, return or cancellation, contact support with the order reference. Never share a PIN or OTP.|ಮತ್ತೆ ಪಾವತಿಸುವ ಮುನ್ನ ಆರ್ಡರ್ ಪರಿಶೀಲಿಸಿ. ಸಹಾಯಕ್ಕೆ ಆರ್ಡರ್ ಸಂಖ್ಯೆ ಮಾತ್ರ ನೀಡಿ. PIN ಹಂಚಬೇಡಿ.|फिर से भुगतान से पहले ऑर्डर जाँचें। सहायता को ऑर्डर नंबर दें, PIN या OTP नहीं।",
    ),
    (
        "tickets",
        r"ticket status|my tickets?|complaint status|ಟಿಕೆಟ್|शिकायत की स्थिति",
        "support",
        "Open a ticket to read replies or add details.|ಉತ್ತರ ನೋಡಲು ಟಿಕೆಟ್ ತೆರೆಯಿರಿ.|जवाब देखने के लिए टिकट खोलें।",
    ),
    (
        "complaint",
        r"complain|escalat|raise.*ticket|feedback|human support|ದೂರು|शिकायत",
        "support",
        "Describe the issue and review it before sharing with support. Leave out passwords and payment details.|ಸಮಸ್ಯೆಯನ್ನು ವಿವರಿಸಿ. ಖಾಸಗಿ ಮಾಹಿತಿ ಹಂಚಬೇಡಿ.|समस्या बताएँ। गोपनीय जानकारी न भेजें।",
    ),
    (
        "orders",
        r"\bord-[a-z0-9]+|\b(ord[ae]?rs?|odrer|oder|tracking|track|parcel|delivery|shipment)\b|ಆರ್ಡರ್|ಡೆಲಿವರಿ|ऑर्डर|डिलीवरी",
        "orders support",
        "Open **My Orders** to check delivery updates. Select an order to see its tracking details.|ಸ್ಥಿತಿ ನೋಡಲು **ನನ್ನ ಆರ್ಡರ್‌ಗಳು** ತೆರೆಯಿರಿ. ಆರ್ಡರ್ ಆಯ್ಕೆ ಮಾಡಿ.|डिलीवरी देखने के लिए **मेरे ऑर्डर** खोलें और ऑर्डर चुनें।",
    ),
    (
        "wishlist",
        r"wish ?list|saved products|ಇಷ್ಟಪಟ್ಟ|पसंदीदा",
        "shop",
        "Open the marketplace and choose the heart icon to review saved products.|ಮಾರುಕಟ್ಟೆಯಲ್ಲಿ ಹೃದಯದ ಗುರುತು ಆಯ್ಕೆ ಮಾಡಿ.|बाज़ार में दिल का चिह्न चुनें।",
    ),
    (
        "cart",
        r"\bcart\b|ಕಾರ್ಟ್|कार्ट",
        "cart shop",
        "Review quantities and prices in your cart before checkout.|ಕಾರ್ಟ್‌ನಲ್ಲಿ ಬೆಲೆ ಮತ್ತು ಪ್ರಮಾಣ ಪರಿಶೀಲಿಸಿ.|कार्ट में कीमत और मात्रा जाँचें।",
    ),
    (
        "price_history",
        r"(?:history|historical|trend).*price|price.*(?:history|trend|last week)",
        "prices",
        "Recent recorded quotes, newest first. Compare the same market and grade.|ಇತ್ತೀಚಿನ ಬೆಲೆಗಳು. ಒಂದೇ ಮಾರುಕಟ್ಟೆ ಹೋಲಿಸಿ.|हाल के भाव। एक ही मंडी की तुलना करें।",
    ),
    (
        "prices",
        r"mandi|apmc|market (rate|price)|commodity|(?:tomato|onion|potato|ragi|rice|wheat|maize|chilli|crop).*price|ಬೆಲೆ|ಮಂಡಿ|मंडी|भाव",
        "prices",
        "Compare dated market quotes. Check the unit and market before selling.|ದಿನಾಂಕ, ಮಾರುಕಟ್ಟೆ ಮತ್ತು ಘಟಕ ಪರಿಶೀಲಿಸಿ.|तारीख, मंडी और इकाई जाँचें।",
    ),
    (
        "products",
        r"show.*(?:fertili|seeds)|marketplace|shopping|shop\b|products?|buy|purchase|compare these|under ₹|show.*(fertili|seeds|organic|equipment)|ಖರೀದಿ|ಅಂಗಡಿ|खरीद|उत्पाद|दुकान",
        "shop cart",
        "Compare price, pack size and availability. Open a product to check seller and delivery details.|ಬೆಲೆ, ಪ್ರಮಾಣ ಮತ್ತು ಲಭ್ಯತೆ ಹೋಲಿಸಿ.|कीमत, मात्रा और उपलब्धता की तुलना करें।",
    ),
    (
        "history",
        r"previous.*(scan|report|disease)|last scan|compare.*scan|scan.*(history|yesterday|report)|my scans|ಹಿಂದಿನ|पिछल.*स्कैन",
        "history scan expert",
        "Compare the crop, date and possible diagnosis. A scan is an estimate. Ask an expert before treatment.|ದಿನಾಂಕ ಮತ್ತು ಅಂದಾಜು ರೋಗ ಹೋಲಿಸಿ. ಚಿಕಿತ್ಸೆ ಮೊದಲು ತಜ್ಞರನ್ನು ಕೇಳಿ.|तारीख और संभावित रोग की तुलना करें। उपचार से पहले विशेषज्ञ से पूछें।",
    ),
    (
        "scan",
        r"\bscan|photo|image|ಸ್ಕ್ಯಾನ್|ಫೋಟೋ|स्कैन|फोटो",
        "scan history expert",
        "Use the camera or attachment button. Photograph one affected leaf in daylight, then review and confirm the upload. A scan cannot confirm a diagnosis.|ಬೆಳಕಿನಲ್ಲಿ ಎಲೆಯ ಫೋಟೋ ತೆಗೆದು ಪರಿಶೀಲಿಸಿ ಕಳುಹಿಸಿ. ಫಲಿತಾಂಶ ಅಂದಾಜು ಮಾತ್ರ.|रोशनी में पत्ते की तस्वीर लें और जाँचकर भेजें। परिणाम केवल अनुमान है।",
    ),
    (
        "weather",
        r"weather|\brain(?:fall|ing|s)?\b|forecast|humidity|temperature|wind speed|ma(le|ley) bar|ಮಳೆ|ಹವಾಮಾನ|मौसम|बारिश",
        "weather",
        "Check the location and forecast date. Rain probability is an estimate. Check soil moisture before watering.|ಸ್ಥಳ, ದಿನಾಂಕ ಮತ್ತು ಮಣ್ಣಿನ ತೇವಾಂಶ ಪರಿಶೀಲಿಸಿ.|जगह, तारीख और मिट्टी की नमी जाँचें।",
    ),
    (
        "finance",
        r"finance|kharchu|spend|spent|income|revenue|expense|profit|budget|loss|ಖರ್ಚು|ಆದಾಯ|लाभ|खर्च|आय\b",
        "finance",
        "Review this month’s recorded income and expenses. Open Finance to check individual entries or reports.|ಈ ತಿಂಗಳ ಆದಾಯ ಮತ್ತು ಖರ್ಚು ಪರಿಶೀಲಿಸಿ.|इस महीने की आय और खर्च देखें।",
    ),
    (
        "appointments",
        r"my appointment|any appointment|upcoming consultation|ನನ್ನ ಭೇಟಿ|मेरी अपॉइंटमेंट",
        "expert",
        "Check the scheduled time and booking status before joining.|ಭೇಟಿಯ ಸಮಯ ಮತ್ತು ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ.|समय और बुकिंग की स्थिति देखें।",
    ),
    (
        "expert",
        r"expert|consult|appointment|video call|audio call|agronomist|ತಜ್ಞ|विशेषज्ञ",
        "expert",
        "Open consultations to check availability and select a call or appointment. Confirm the time and fee before booking.|ಲಭ್ಯತೆ, ಸಮಯ ಮತ್ತು ಶುಲ್ಕ ಪರಿಶೀಲಿಸಿ.|उपलब्धता, समय और शुल्क जाँचें।",
    ),
    (
        "tasks",
        r"tasks?|kelasa|pending work|calendar|do.*farm today|ಕೆಲಸ|कार्य|(?:आज|कल).*काम",
        "calendar crops",
        "Review pending tasks in date order. Update completed work in the calendar.|ಬಾಕಿ ಕೆಲಸಗಳನ್ನು ಕ್ಯಾಲೆಂಡರ್‌ನಲ್ಲಿ ನೋಡಿ.|कैलेंडर में बाकी काम देखें।",
    ),
    (
        "crops",
        r"^(show |list )?(my crops|my farms)|registered crops|crop age|ನನ್ನ ಬೆಳೆಗಳು|मेरी फसलें",
        "crops farm",
        "Check planting dates and crop stages in My Crops.|ನನ್ನ ಬೆಳೆಗಳಲ್ಲಿ ಹಂತ ಪರಿಶೀಲಿಸಿ.|मेरी फसलें में चरण देखें।",
    ),
    (
        "farm",
        r"add.*(farm|crop|plot)|ನನ್ನ ಜಮೀನು|खेत जोड़",
        "farm crops",
        "Add your farm details first, then select that plot when registering a crop.|ಮೊದಲು ಜಮೀನಿನ ವಿವರ ಸೇರಿಸಿ, ನಂತರ ಬೆಳೆ ಸೇರಿಸಿ.|पहले खेत जोड़ें फिर फसल चुनें।",
    ),
    (
        "schemes",
        r"scheme|subsid|pm kisan|ಯೋಜನೆ|योजना",
        "schemes",
        "Review eligibility, dates and required documents. Confirm details on the official scheme portal.|ಅಧಿಕೃತ ತಾಣದಲ್ಲಿ ಅರ್ಹತೆ ಪರಿಶೀಲಿಸಿ.|आधिकारिक पोर्टल पर पात्रता जाँचें।",
    ),
    (
        "notifications",
        r"notification|alerts|ಅಧಿಸೂಚನೆ|सूचना",
        "notifications settings",
        "Review your alerts and adjust preferences in Settings.|ಸೂಚನೆಗಳನ್ನು ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಬದಲಿಸಿ.|सेटिंग्स में सूचनाएँ बदलें।",
    ),
    (
        "premium",
        r"premium|subscription|upgrade plan",
        "plans manage",
        "Review pricing and benefits before choosing a plan. Check your active subscription under Manage.|ಚಂದಾ ವಿವರ ಪರಿಶೀಲಿಸಿ.|सदस्यता विवरण देखें।",
    ),
    (
        "settings",
        r"profile|settings|language|privacy|delete.*account|ಭಾಷೆ|भाषा",
        "settings profile privacy support",
        "Check profile and language preferences in Settings. For account deletion, contact support and review the privacy policy.|ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಭಾಷೆ ಮತ್ತು ಪ್ರೊಫೈಲ್ ಪರಿಶೀಲಿಸಿ.|सेटिंग्स में भाषा और प्रोफ़ाइल देखें।",
    ),
    (
        "support",
        r"^help$|app support|customer (care|support)|how to use|navigate|ಸಹಾಯ|सहायता",
        "support scan shop",
        "Tell me what you were trying to do and where it stopped. You can also open a support ticket.|ಸಮಸ್ಯೆ ವಿವರಿಸಿ ಅಥವಾ ಸಹಾಯ ಕೇಳಿ.|अपनी समस्या बताएँ या टिकट खोलें।",
    ),
]
LANGS = ["en", "kn", "hi"]


def localized(text, lang):
    return text.split("|")[LANGS.index(lang[:2]) if lang[:2] in LANGS else 0]


def market_crop(query):
    crops = detect_crops_in_text(query)
    if re.search(r"\bragi\b|ರಾಗಿ|रागी", query, re.I):
        crops.append("ragi")
    return crops[0] if len(crops) == 1 else None


def identify(message, history=()):
    q = message.casefold().strip(" ?!.।")
    topic = None
    navigation = {
        "open dashboard": "dashboard", "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ತೆರೆಯಿರಿ": "dashboard", "डैशबोर्ड खोलो": "dashboard",
        "open profile": "profile", "open my profile": "profile", "ಪ್ರೊಫೈಲ್ ತೆರೆಯಿರಿ": "profile", "प्रोफ़ाइल खोलो": "profile",
        "open finance": "finance", "ಹಣಕಾಸು ತೆರೆಯಿರಿ": "finance", "खाता खोलो": "finance",
        "open calendar": "calendar", "open tasks": "calendar", "ಕ್ಯಾಲೆಂಡರ್ ತೆರೆಯಿರಿ": "calendar", "कैलेंडर खोलो": "calendar",
        "open marketplace": "shop", "ಮಾರುಕಟ್ಟೆ ತೆರೆಯಿರಿ": "shop", "बाज़ार खोलो": "shop",
        "open settings": "settings", "ಸೆಟ್ಟಿಂಗ್‌ಗಳು ತೆರೆಯಿರಿ": "settings", "सेटिंग्स खोलो": "settings",
        "open notifications": "notifications", "ಸೂಚನೆ ತೆರೆಯಿರಿ": "notifications", "सूचनाएँ खोलो": "notifications",
    }
    if q in navigation:
        return "navigation", [navigation[q]], "Open the requested page.|ಅಗತ್ಯ ಪುಟ ತೆರೆಯಿರಿ.|चाहा गया पेज खोलें।", q
    # A request for spray safety needs an advisory/clarification, not just a
    # generic weather card. The agronomy engine cannot approve a spray window.
    if dialogue_slots(q)["spray_weather"]:
        return "agronomy", [], None, q
    if re.fullmatch(r"(?:and |what about )?(?:tomorrow|today|yesterday|ನಾಳೆ|ಇಂದು|ನಿನ್ನೆ|कल|आज|naale|ivattu|aaj|kal)", q):
        previous = next((x.content for x in reversed(history) if x.role == "user"), "")
        if previous:
            prior = identify(previous)[0]
            if prior in ("tasks", "history"):
                topic = prior
    if re.search(r"what (?:should|can|do) i do (?:on my farm )?(?:today|tomorrow)|daily farm plan|ಇಂದು ಏನು ಮಾಡ|आज क्या कर|ivattu enu mad|aaj kya kar", q):
        topic = "tasks"
    if re.search(r"ನನ್ನ ಸ್ಕ್ಯಾನ್|मेरे स्कैन|nanna last scan|which crop did i scan|yesterday[’']s scan", q):
        topic = "history"

    if re.search(r"ಖರ್ಚ|खर्च|kharchu|kharcha|ಆದಾಯ|आमदनी", q):
        topic = "finance"
    for term, intent in (
        ("nanna bele", "my crops"),
        ("nanna order", "my order"),
        ("mausam", "weather"),
        ("barish", "rain"),
        ("havamaana", "weather"),
        ("havaamana", "weather"),
        ("sahaaya", "app support"),
        ("shikayat", "complaint"),
        ("kharcha", "expense"),
        ("kharid", "buy"),
        ("beej", "seed"),
        ("बाजार", "marketplace"),
        ("ಆರ್ಡರ", "order"),
        ("ಬೆಲೆಗಳು", "prices"),
    ):
        q = q.replace(term, intent)
    if re.search(
        r"\b(yellow|curling|disease|spots|wilting|drying)\b|ರೋಗ|बीमारी", q
    ) and not re.search(r"scan|history|report|expert|buy|support|photo", q):
        return "agronomy", [], None, q
    if not topic and re.fullmatch(
        r"(and |what about )?(tomorrow|yesterday|next week|today|its status|cheaper|under ₹?\d+|ನಾಳೆ|कल)",
        q,
    ):
        for item in reversed(history):
            if item.role == "user":
                q = item.content.casefold() + " " + q
                break
    if (
        re.fullmatch(r"[a-zA-Z ]{2,45}", q)
        and history
        and len(q.split()) <= 3
        and not re.search(
            r"order|scan|help|cart|finance|shop|market|crop|expert|weather|price|farm|hi$|thanks|tomorrow|today",
            q,
        )
    ):
        last = next(
            (x.content.lower() for x in reversed(history) if x.role == "user"), ""
        )
        if last in {"weather", "forecast", "check weather"}:
            q = "weather in " + q
    for key, pattern, actions, copy in GUIDES:
        if key == topic or (not topic and re.search(pattern, q)):
            return key, actions.split(), copy, q
    tokens = re.findall("[a-z]{6,}", q)
    for token in tokens[:10]:
        suggestions = get_close_matches(
            token,
            [
                "marketplace",
                "weather",
                "tracking",
                "password",
                "appointment",
                "expenses",
                "support",
                "fertilizer",
            ],
            1,
            0.84,
        )
        if suggestions and suggestions[0] != token:
            return identify(q.replace(token, suggestions[0]))
    return "agronomy", [], None, q


SCOPED = {
    "orders": (
        "orders",
        "created_at",
        ["order_ref", "delivery_status", "status", "total_amount", "created_at"],
    ),
    "tickets": ("tickets", "created_at", ["id", "subject", "status", "updated_at"]),
    "history": (
        "disease_reports",
        "created_at",
        ["crop_name", "disease_name", "is_uncertain", "created_at"],
    ),
    "tasks": ("crop_tasks", "scheduled_date", ["title", "task_type", "scheduled_date"]),
    "crops": (
        "crops",
        "planting_date",
        ["crop_name", "crop_stage", "variety", "planting_date"],
    ),
    "appointments": (
        "active_calls",
        "created_at",
        ["scheduled_time", "scheduled_at", "status", "created_at"],
    ),
    "notifications": (
        "notifications",
        "created_at",
        ["title", "title_key", "created_at"],
    ),
}


async def records(db, uid, key, q):
    if key == "price_history":
        match = {
            "source": {
                "$not": {"$regex": "demo|seed|simulat|mock|sample", "$options": "i"}
            }
        }
        crop = market_crop(q)
        if not crop:
            return []
        match["commodity"] = {"$regex": "^" + re.escape(crop) + "$", "$options": "i"}
        location = re.search(r"\bin ([a-z ]{2,40})", q)
        if location:
            match["market"] = {"$regex": location[1].strip(), "$options": "i"}
        docs = (
            await db["market_prices"]
            .find(
                match,
                {
                    "_id": 0,
                    "commodity": 1,
                    "market": 1,
                    "district": 1,
                    "date": 1,
                    "modal_price": 1,
                    "unit": 1,
                    "fetched_at": 1,
                    "grade": 1,
                    "source": 1,
                },
            )
            .sort("date", -1)
            .to_list(10)
        )
        return docs
    if key == "finance":
        start = datetime.now(timezone(timedelta(hours=5, minutes=30))).replace(
            day=1, hour=0, minute=0, second=0, microsecond=0
        )
        end = (start + timedelta(days=32)).replace(day=1)
        match = {"user_id": uid, "date": {"$gte": start, "$lt": end}}
        crop = re.search(r"\b(tomato|onion|rice|ragi|wheat|maize|chilli|potato)\b", q)
        if crop:
            match["crop_name"] = {"$regex": "^" + crop[1] + "$", "$options": "i"}

        async def total(collection):
            rows = (
                await db[collection]
                .aggregate(
                    [
                        {"$match": match},
                        {"$group": {"_id": None, "sum": {"$sum": "$amount"}}},
                    ]
                )
                .to_list(1)
            )
            return round(rows[0]["sum"], 2) if rows else 0

        income, expense = await total("revenues"), await total("expenses")
        return [
            {
                "month": start.strftime("%Y-%m"),
                "crop": crop[1] if crop else None,
                "income": income,
                "expenses": expense,
                "net": round(income - expense, 2),
            }
        ]
    table, sort, fields = SCOPED[key]
    query = {"farmer_id" if key == "appointments" else "user_id": uid}
    if key == "tasks":
        query["is_completed"] = False
    if key == "appointments":
        query.update(
            status="scheduled", scheduled_time={"$gte": datetime.now(timezone.utc)}
        )
        sort = "scheduled_time"
    if key == "orders":
        ref = re.search(r"\bord-[a-z0-9-]+\b", q)
        if ref:
            query["order_ref"] = ref[0].upper()
    if key in ("tasks", "history"):
        offset = None
        if re.search(r"tomorrow|ನಾಳೆ|naale", q):
            offset = 1
        elif re.search(r"yesterday|ನಿನ್ನೆ", q):
            offset = -1
        elif re.search(r"कल|\bkal\b", q):
            offset = 1 if key == "tasks" else -1
        elif re.search(r"today|ಇಂದು|ಇವತ್ತು|ivattu|आज|\baaj\b|daily farm plan", q):
            offset = 0
        if offset is not None:
            ist = timezone(timedelta(hours=5, minutes=30))
            start = datetime.now(ist).replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=offset)
            query[sort] = {"$gte": start, "$lt": start + timedelta(days=1)}
    docs = (
        await db[table]
        .find(query, {k: 1 for k in fields})
        .sort(sort, 1 if key in ("tasks", "appointments") else -1)
        .to_list(4)
    )
    result = []
    for d in docs:
        row = {k: d[k] for k in fields if d.get(k) != None}
        if key == "history":
            row["id"] = str(d["_id"])
        if key == "crops" and isinstance(row.get("planting_date"), datetime):
            row["age_days"] = (
                datetime.now(timezone.utc).date() - row["planting_date"].date()
            ).days
        result.append(row)
    return result
