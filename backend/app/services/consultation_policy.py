"""Deterministic rules shared by consultation routes (no paid service or AI)."""
from datetime import datetime, timedelta, timezone, time
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import re
from uuid import UUID

# Seller and nursery-manager accounts already have a Farmer Platform workspace.
# Only these explicit non-staff roles may request their own consultations.
REQUESTER_ROLES = frozenset({"FARMER", "SELLER", "NURSERY_MANAGER"})
EXPERT_ROLES = {"AGRONOMY_EXPERT", "EXPERT", "AGRONOMIST", "SPECIALIST", "ADMIN", "SUPER_ADMIN"}
ACTIVE = ("calling", "accepted", "in_progress")
TERMINAL = ("completed", "cancelled", "declined", "missed")
SLOT_MINUTES = 30
MAX_QUEUE = 4
DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
LANGUAGES = {"en": "english", "kn": "kannada", "hi": "hindi", "te": "telugu", "ta": "tamil", "ಕನ್ನಡ": "kannada", "हिंदी": "hindi", "हिन्दी": "hindi", "ಇಂಗ್ಲಿಷ್": "english", "अंग्रेजी": "english"}
# No implicit expertise for administrators or accounts missing verification.
def verified_expert(doc):
    if not doc or doc.get("is_active") is False or doc.get("is_guest"):
        return False
    return (str(doc.get("role") or "").upper() in EXPERT_ROLES
            and doc.get("expert_verified") is True and doc.get("is_verified") is not False)

def identity(value):
    raw = str(value or "")
    try:
        return UUID(raw).hex
    except (ValueError, AttributeError):
        return raw.casefold() if re.fullmatch(r"[0-9a-fA-F]{24}", raw) else raw

def same_id(a, b):
    return bool(a and b and identity(a) == identity(b))

def farmer_owns(call, uid):
    return same_id(call.get("farmer_id"), uid)

def assigned(call, uid):
    # Once accepted, only the actual claimant is allowed to join or write.
    return same_id(call.get("accepted_by") or call.get("invited_expert_id") or call.get("expert_id"), uid)

def member(call, uid, expert=False):
    return farmer_owns(call, uid) if not expert else assigned(call, uid)

def can_share(call, uid, farmer_id):
    return (assigned(call, uid) and farmer_owns(call, farmer_id)
            and call.get("status") in ("accepted", "in_progress", "completed")
            and bool(call.get("accepted_by"))
            and call.get("consent_share_reports") is True)

def can_issue(call, uid, farmer_id):
    return (assigned(call, uid) and farmer_owns(call, farmer_id)
            and call.get("status") in ("accepted", "in_progress", "completed")
            and bool(call.get("accepted_by")))

def utc(value):
    if not isinstance(value, datetime):
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)

def language_name(value):
    q = str(value or "").lower().split("-")[0].strip()
    return LANGUAGES.get(q, q)

def profile_language(doc, language):
    if not language or language == "all":
        return True
    target = language_name(language)
    raw = doc.get("languages") or (doc.get("expert_profile") or {}).get("languages") or []
    return target in [language_name(x) for x in (raw if isinstance(raw, list) else re.split(r"[,;/]", str(raw)))]

def fee(doc):
    try:
        value = float((doc.get("expert_profile") or {}).get("fee_per_consultation", 0))
        return value if 0 <= value <= 100000 else None
    except (TypeError, ValueError):
        return None

# Whole words only. Preserve combining marks in Kannada and Hindi.
TOPICS = {
    "ragi": ("finger millet", "ರಾಗಿ", "रागी", "मंडुआ"),
    "rice": ("paddy", "ಭತ್ತ", "धान", "चावल"),
    "maize": ("corn", "ಮೆಕ್ಕೆಜೋಳ", "मक्का"),
    "tomato": ("tomatoes", "ಟೊಮೇಟೊ", "ಟೊಮಾಟೊ", "टमाटर"),
    "potato": ("potatoes", "ಆಲೂಗಡ್ಡೆ", "आलू"),
    "cotton": ("ಹತ್ತಿ", "कपास"),
    "sugarcane": ("ಕಬ್ಬು", "गन्ना"),
    "onion": ("ಈರುಳ್ಳಿ", "प्याज"),
    "blast": ("ಬೆಂಕಿ ರೋಗ", "ब्लास्ट"),
    "blight": ("अंगमारी", "झुलसा"),
    "rust": ("ತುಕ್ಕು", "रतुआ"),
    "pest": ("pests", "ಕೀಟ", "कीट"),
    "irrigation": ("ನೀರಾವರಿ", "सिंचाई"),
    "soil": ("ಮಣ್ಣು", "मिट्टी"),
    "fertilizer": ("fertiliser", "ಗೊಬ್ಬರ", "उर्वरक"),
    "disease": ("diseases", "ರೋಗ", "रोग"),
}

def topic_terms(value):
    words = " " + " ".join(re.findall(r"[a-z0-9\u0900-\u097f\u0c80-\u0cff]+", str(value).casefold())) + " "
    for key, aliases in TOPICS.items():
        for alias in aliases:
            words = words.replace(" " + alias + " ", " " + key + " ")
    return {word for word in words.split() if len(word) >= 3 and word not in {"the", "and", "for", "with", "crop", "help"}}

def match_groups(profile):
    # Only derive hints from fields already in the public directory.
    labels = [*(profile.get("crops") or []), *(profile.get("specializations") or [])]
    return {term: [term, *TOPICS.get(term, ())] for term in sorted(topic_terms(" ".join(map(str, labels))))}

def ranked_experts(docs, *, preferred_language=None, topic="", maximum_fee=None, busy=(), selected=None, available_only=True):
    """Match only genuine verified experts; language and price are hard constraints."""
    busy_ids = {identity(x) for x in busy}
    terms = topic_terms(topic)
    entries = []
    for doc in docs:
        if not verified_expert(doc):
            continue
        uid = str(doc.get("id") or doc.get("_id") or "")
        profile = doc.get("expert_profile") or {}
        price = fee(doc)
        if not uid or price is None or (available_only and (profile.get("is_available") is not True or identity(uid) in busy_ids)):
            continue
        if not profile_language(doc, preferred_language) or (maximum_fee is not None and price > maximum_fee):
            continue
        score = len(terms.intersection(match_groups(profile))) if terms else 0
        entries.append((0 if selected and same_id(selected, uid) else 1, -score, price, uid, doc))
    return [entry[-1] for entry in sorted(entries, key=lambda x: x[:-1])]

def working_schedule(profile):
    hours = profile.get("working_hours") or {}
    tz = ZoneInfo(str(hours.get("timezone", "Asia/Kolkata")))
    start = time.fromisoformat(str(hours.get("start", "09:00")))
    end = time.fromisoformat(str(hours.get("end", "18:00")))
    days = profile.get("available_days", list(DAYS[:5]))
    if start.tzinfo or end.tzinfo or start >= end or not days or any(d not in DAYS for d in days):
        raise ValueError("Invalid working schedule")
    return tz, start, end, days

def validate_slot(profile, when, now):
    """Appointments reserve a 30-minute slot, within the published schedule."""
    when = utc(when)
    now = utc(now)
    if not when or not now or when <= now or when > now + timedelta(days=30):
        raise ValueError("Choose a future slot within 30 days")
    try:
        tz, start, end, days = working_schedule(profile)
    except (ValueError, ZoneInfoNotFoundError):
        raise ValueError("Expert schedule is unavailable")
    local = when.astimezone(tz)
    if local.minute not in (0, 30) or when.minute not in (0, 30) or local.second or local.microsecond:
        raise ValueError("Choose a 30-minute slot")
    if local.strftime("%A") not in days or local.time() < start or (local + timedelta(minutes=SLOT_MINUTES)).time() > end or (local + timedelta(minutes=SLOT_MINUTES)).date() != local.date():
        raise ValueError("Slot is outside expert working hours")
    return when

def appointment_joinable(call, now):
    scheduled = utc(call.get("scheduled_time"))
    return bool(scheduled and scheduled - timedelta(minutes=10) <= utc(now) < scheduled + timedelta(minutes=SLOT_MINUTES))

def session_expired(call, now):
    # Only unaccepted invites time out. An accepted room can be resumed.
    expiry = utc(call.get("invitation_expires_at"))
    created = utc(call.get("created_at"))
    return call.get("status") == "calling" and ((expiry is not None and utc(now) >= expiry) or (created is not None and utc(now) >= created + timedelta(seconds=150)))

def public_case_summary(scans):
    """Describe stored observations only. Never invent weather, risk or diagnosis."""
    names = [str(s.get("disease_name") or "Unknown").replace("___", " ") for s in scans]
    counts = {name: names.count(name) for name in names}
    common = sorted(counts, key=lambda n: (-counts[n], n))[0] if counts else "None"
    confidence = [s.get("confidence_score", s.get("confidence")) for s in scans]
    values = [v for v in confidence if type(v) in (int, float) and 0 <= v <= 1]
    return common, round(sum(values) / len(values), 2) if values else None
