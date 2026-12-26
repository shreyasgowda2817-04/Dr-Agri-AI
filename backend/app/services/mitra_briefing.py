"""Phase 13 — deterministic owner-scoped briefings and bounded in-app reminders.

No Gemini calls, automatic farm writes, paid channels, or unverified live data.
"""
import asyncio
import math
import os
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from app.services.assistant import localized

IST = ZoneInfo("Asia/Kolkata")
COMMANDS = {
    "daily": (
        "daily farm briefing", "my daily farm briefing", "today's farm briefing", "today farm briefing",
        "daily farm summary", "my daily farm summary", "daily farm report", "my daily farm report",
        "today's farm summary", "today's farm report", "farm briefing today", "farm briefing for today",
        "farm summary today", "farm report for today", "my farm report for today",
        "farming report for today", "my farming report for today", "daily farming report", "my farm briefing",
        "ಇಂದಿನ ಕೃಷಿ ಸಾರಾಂಶ", "ನನ್ನ ಇಂದಿನ ಕೃಷಿ ಸಾರಾಂಶ", "ಇಂದಿನ ನನ್ನ ಕೃಷಿ ಸಾರಾಂಶ",
        "ಇಂದಿನ ಕೃಷಿ ವರದಿ", "ಇವತ್ತಿನ ಕೃಷಿ ಸಾರಾಂಶ", "ದೈನಂದಿನ ಕೃಷಿ ಸಾರಾಂಶ",
        "आज की खेती का सारांश", "आज मेरी खेती का सारांश", "आज का कृषि सारांश",
        "आज की खेती की रिपोर्ट", "मेरी आज की खेती की रिपोर्ट", "दैनिक खेती का सारांश", "दैनिक कृषि रिपोर्ट",
    ),
    "weekly": (
        "weekly farm report", "my weekly farm report", "weekly farm summary", "my weekly farm summary",
        "weekly farming report", "my weekly farming report", "weekly farming summary",
        "farm report for this week", "my farm report for this week", "farming report for this week",
        "my farming report for this week", "farm report for the past week", "my farm report for the past week",
        "farm report for the last seven days", "my farm report for the last seven days",
        "ವಾರದ ಕೃಷಿ ವರದಿ", "ನನ್ನ ವಾರದ ಕೃಷಿ ವರದಿ", "ಈ ವಾರದ ಕೃಷಿ ವರದಿ", "ಈ ವಾರದ ನನ್ನ ಕೃಷಿ ವರದಿ",
        "ವಾರದ ಕೃಷಿ ಸಾರಾಂಶ", "ಸಾಪ್ತಾಹಿಕ ಕೃಷಿ ವರದಿ",
        "साप्ताहिक खेती की रिपोर्ट", "मेरी साप्ताहिक खेती की रिपोर्ट", "साप्ताहिक कृषि रिपोर्ट",
        "इस हफ्ते की खेती की रिपोर्ट", "मेरी इस हफ्ते की खेती की रिपोर्ट", "इस सप्ताह की कृषि रिपोर्ट",
        "पिछले सात दिनों की खेती की रिपोर्ट",
    ),
    "market": (
        "my market watch", "market watch", "my price alerts", "my market alerts", "my saved price alerts",
        "my saved market watch", "saved market watch", "market watch list",
        "ನನ್ನ ಮಾರುಕಟ್ಟೆ ಎಚ್ಚರಿಕೆಗಳು", "ನನ್ನ ಬೆಲೆ ಎಚ್ಚರಿಕೆಗಳು", "ನನ್ನ ಮಾರುಕಟ್ಟೆ ಬೆಲೆ ಎಚ್ಚರಿಕೆಗಳು",
        "ನನ್ನ ಮಾರುಕಟ್ಟೆ ಎಚ್ಚರಿಕೆಗಳನ್ನು", "ನನ್ನ ಬೆಲೆ ಎಚ್ಚರಿಕೆಗಳನ್ನು", "ನನ್ನ ಬೆಲೆ ಎಚ್ಚರಿಕೆ",
        "मेरे मंडी भाव अलर्ट", "मेरे बाजार भाव अलर्ट", "मेरे बाज़ार भाव अलर्ट", "मेरे मूल्य अलर्ट", "मेरे मंडी के भाव अलर्ट",
    ),
}
COMMAND_MAP = {q: kind for kind, questions in COMMANDS.items() for q in questions}
ENGLISH_COMMANDS = tuple((tuple(q.split()), kind) for q, kind in COMMAND_MAP.items() if q.isascii())
REQUEST_PREFIXES = (
    "could you please show me", "can you please show me", "could you show me", "can you show me",
    "could you please show", "can you please show", "could you show", "can you show",
    "please show me", "tell me about", "show me", "give me", "tell me", "what is", "what's", "show", "get", "open",
)
POLITE_WORDS = ("please", "ದಯವಿಟ್ಟು", "कृपया")
REQUEST_SUFFIXES = ("ತೋರಿಸಿ", "ತೋರಿಸು", "ಕೊಡಿ", "ನೀಡಿ", "ಹೇಳಿ", "दिखाइए", "दिखाएं", "दिखाओ", "बताइए", "बताओ", "दीजिए", "दो")
TYPO_WORDS = frozenset("daily weekly farm farming briefing summary report market watch price alerts saved today".split())
OFFICIAL_SOURCE = "Agmarknet Official Live API"


def _remove_prefix(text, phrases):
    for phrase in phrases:
        if text.startswith(phrase + " ") or text.startswith(phrase + ", "):
            return text[len(phrase):].lstrip(" ,")
    return text


def _remove_suffix(text, phrases):
    for phrase in phrases:
        if text.endswith(" " + phrase):
            return text[:-len(phrase)].rstrip(" ,")
    return text


def _one_typo(actual, expected):
    """Single Latin-letter insertion, deletion, substitution or transposition only."""
    if expected == "farm" and actual in {"form", "from"}:
        # Common speech-to-text homophones/mishearings, only inside a full command.
        return True
    if expected not in TYPO_WORDS or not actual.isascii() or not actual.isalpha():
        return False
    if len(actual) == len(expected):
        differs = [i for i, (a, b) in enumerate(zip(actual, expected)) if a != b]
        return len(differs) == 1 or (len(differs) == 2 and differs[1] == differs[0] + 1
                                    and actual[differs[0]] == expected[differs[1]]
                                    and actual[differs[1]] == expected[differs[0]])
    if abs(len(actual) - len(expected)) != 1:
        return False
    short, long = sorted((actual, expected), key=len)
    return any(long[:i] + long[i + 1:] == short for i in range(len(long)))


def intent(message):
    """Recognize one bounded, read-only briefing request; never parse embedded commands.

    Whole-phrase aliases support all three languages. Only short English commands
    may tolerate one misspelled content word, with two other exact words. Role,
    record-consent, sensitive-text and photo safeguards remain at the existing route.
    """
    if not isinstance(message, str) or len(message) > 160:
        return None
    q = unicodedata.normalize("NFKC", message).casefold().replace("’", "'")
    q = q.replace("\u200c", "").replace("\u200d", "")
    q = " ".join(q.split()).strip(" ?!.।,؟")
    q = _remove_prefix(q, POLITE_WORDS)
    q = _remove_suffix(q, POLITE_WORDS)
    q = _remove_prefix(q, REQUEST_PREFIXES)
    q = _remove_suffix(q, REQUEST_SUFFIXES)
    if q in COMMAND_MAP:
        return COMMAND_MAP[q]
    words = tuple(q.split())
    if not q.isascii() or not 3 <= len(words) <= 9:
        return None
    matches = set()
    for expected, kind in ENGLISH_COMMANDS:
        if len(words) != len(expected):
            continue
        differences = [(actual, target) for actual, target in zip(words, expected) if actual != target]
        if len(differences) == 1 and _one_typo(*differences[0]):
            matches.add(kind)
    return next(iter(matches)) if len(matches) == 1 else None


def farmer(user):
    role = getattr(user, "role", None)
    return bool(user and getattr(user, "id", None) and not getattr(user, "is_guest", False)
                and getattr(user, "is_active", True)
                and str(getattr(role, "value", role)).upper() == "FARMER")


def local_zone(name):
    try:
        return ZoneInfo(name or "Asia/Kolkata")
    except (TypeError, ValueError, KeyError):
        return IST


def day_start(now, zone=IST):
    return now.astimezone(zone).replace(hour=0, minute=0, second=0, microsecond=0)


def number(value, low=None, high=None):
    try:
        if value is None or isinstance(value, bool):
            return None
        n = float(value)
        return n if math.isfinite(n) and (low is None or n >= low) and (high is None or n <= high) else None
    except (TypeError, ValueError, OverflowError):
        return None


def iso(value):
    if isinstance(value, datetime):
        return value.isoformat()
    return None


def weather_snapshot(weather, now):
    """Do not treat stale cache, bad values or unavailable forecasts as fresh."""
    if not weather or getattr(weather, "is_stale", True):
        return None
    ts = number(getattr(weather, "retrieved_at", None))
    if ts is None or not -60 <= now.timestamp() - ts <= 1800:
        return None
    source = getattr(weather, "source", "")
    if source not in {"OpenWeatherMap", "Open-Meteo"}:
        return None
    temp = number(getattr(weather, "temperature", None), -60, 65)
    humidity = number(getattr(weather, "humidity", None), 0, 100)
    wind = number(getattr(weather, "wind_speed", None), 0, 100)
    forecast = str(getattr(weather, "forecast", "") or "")
    rain = number(getattr(weather, "rain_probability", None), 0, 100) if getattr(weather, "forecast_available", False) and forecast and "unavailable" not in forecast.lower() and "no forecast" not in forecast.lower() else None
    risks = []
    if rain is not None and rain >= 60:
        risks.append("rain")
    if temp is not None and temp >= 35:
        risks.append("heat")
    if humidity is not None and humidity >= 80:
        risks.append("humidity")
    if wind is not None and wind >= 6:
        risks.append("wind")
    return {"temperature": temp, "humidity": humidity, "wind_mps": wind, "rain_probability": rain,
            "source": source, "fetched_at": datetime.fromtimestamp(ts, timezone.utc).isoformat(), "risks": risks}


def crop_filter(uid):
    return {"user_id": uid, "is_active": {"$ne": False}, "crop_stage": {"$nin": ["Post-Harvest", "post-harvest", "POST-HARVEST"]}}


async def daily_records(db, uid, now, zone=IST):
    start = day_start(now, zone).astimezone(timezone.utc)
    end = (day_start(now, zone) + timedelta(days=1)).astimezone(timezone.utc)
    base = {"user_id": uid, "is_completed": False}
    due = {**base, "scheduled_date": {"$gte": start, "$lt": end}}
    late = {**base, "scheduled_date": {"$lt": start}}
    due_count, late_count, crop_count, tasks, crops = await asyncio.gather(
        db["crop_tasks"].count_documents(due), db["crop_tasks"].count_documents(late),
        db["crops"].count_documents(crop_filter(uid)),
        db["crop_tasks"].find({**base, "scheduled_date": {"$lt": end}},
            {"title": 1, "task_type": 1, "scheduled_date": 1, "_id": 0}).sort("scheduled_date", 1).to_list(5),
        db["crops"].find(crop_filter(uid), {"crop_name": 1, "crop_stage": 1, "_id": 0}).to_list(5),
    )
    return {"due": due_count, "overdue": late_count, "active_crops": crop_count,
            "tasks": [{"title": str(x.get("title") or x.get("task_type") or "")[:100],
                       "scheduled_date": iso(x.get("scheduled_date"))} for x in tasks],
            "crops": [{"name": str(x.get("crop_name") or "")[:100],
                       "stage": str(x.get("crop_stage") or "")[:60]} for x in crops]}


async def ledger_total(db, collection, query):
    rows = await db[collection].aggregate([
        {"$match": query},
        {"$group": {"_id": None, "total": {"$sum": "$amount"},
                    "invalid": {"$sum": {"$cond": [{"$isNumber": "$amount"}, 0, 1]}}}},
    ]).to_list(1)
    if not rows:
        return 0.0
    if rows[0].get("invalid"):
        return None
    value = number(rows[0].get("total"))
    return round(value, 2) if value is not None else None


async def weekly_records(db, uid, now, zone=IST):
    # Previous seven completed local calendar days; today is excluded.
    end = day_start(now, zone).astimezone(timezone.utc)
    start = (day_start(now, zone) - timedelta(days=7)).astimezone(timezone.utc)
    window = {"$gte": start, "$lt": end}
    scope = {"user_id": uid}
    completed, pending, scans, expenses, revenues = await asyncio.gather(
        db["crop_tasks"].count_documents({**scope, "is_completed": True, "completed_at": window}),
        db["crop_tasks"].count_documents({**scope, "is_completed": False}),
        db["disease_reports"].count_documents({**scope, "created_at": window}),
        ledger_total(db, "expenses", {**scope, "date": window}),
        ledger_total(db, "revenues", {**scope, "date": window}),
    )
    return {"from": start.astimezone(zone).date().isoformat(),
            "to": (end.astimezone(zone) - timedelta(days=1)).date().isoformat(),
            "completed": completed, "pending": pending, "scans": scans,
            "expenses": expenses, "revenues": revenues}


async def official_quote(db, watch, now, include_trend=False):
    """Today's official, dated quintal rate only. Missing inputs fail closed."""
    fields = {k: str(watch.get(k) or "").strip() for k in ("state", "district", "market", "crop")}
    if not all(fields.values()) or any(len(v) > 120 for v in fields.values()):
        return None
    # Agmarknet stores date-only records at naive midnight, not an observation time.
    start = datetime.combine(now.astimezone(IST).date(), datetime.min.time())
    identity = {("commodity" if k == "crop" else k): re.compile("^" + re.escape(v) + "$", re.I)
                for k, v in fields.items()}
    query = {**identity, "source": OFFICIAL_SOURCE, "date": {"$gte": start, "$lt": start + timedelta(days=1)}}
    row = await db["market_prices"].find_one(query, sort=[("date", -1)])
    if not row or row.get("source") != OFFICIAL_SOURCE or row.get("is_demo_seed"):
        return None
    date = row.get("date")
    price = number(row.get("modal_price"), 0.01)
    if not isinstance(date, datetime) or date.date() != start.date() or price is None:
        return None
    if str(row.get("unit") or "").strip().casefold() not in {"quintal", "qtl", "quintals"}:
        return None
    quote = {"price": round(price, 2), "date": start.date().isoformat(), "source": OFFICIAL_SOURCE}
    # A trend is optional, and compares the same grade/variety over a dated prior observation.
    if include_trend and row.get("variety") and row.get("grade"):
        previous = await db["market_prices"].find_one(
            {**identity, "source": OFFICIAL_SOURCE, "variety": row["variety"], "grade": row["grade"],
             "date": {"$gte": start - timedelta(days=7), "$lt": start}}, sort=[("date", -1)])
        before = number((previous or {}).get("modal_price"), 0.01)
        prior_date = (previous or {}).get("date")
        if (before is not None and isinstance(prior_date, datetime)
                and start.date() - timedelta(days=7) <= prior_date.date() < start.date()
                and previous.get("source") == OFFICIAL_SOURCE and not previous.get("is_demo_seed")
                and str(previous.get("unit") or "").casefold() in {"quintal", "qtl", "quintals"}):
            quote.update(previous_date=prior_date.date().isoformat(), change_pct=round((price - before) / before * 100, 1))
    return quote


def meets_target(watch, quote):
    target = number(watch.get("target_price"), 0.01)
    if not quote or target is None:
        return False
    cond = watch.get("condition")
    return (cond == "above" and quote["price"] >= target) or (cond == "below" and quote["price"] <= target)


async def market_records(db, uid, now, limit=5):
    watches = await db["price_alerts"].find({"user_id": uid, "is_active": {"$ne": False}}).sort("created_at", -1).to_list(limit)
    quotes = await asyncio.gather(*(official_quote(db, w, now, include_trend=True) for w in watches))
    return [{"id": str(w.get("id") or ""), "crop": str(w.get("crop") or "")[:100],
             "market": str(w.get("market") or "")[:100], "target": number(w.get("target_price"), 0.01),
             "condition": w.get("condition"), "quote": q, "triggered": meets_target(w, q)}
            for w, q in zip(watches, quotes) if w.get("id")]


async def bounded(coro, seconds=4):
    try:
        return await asyncio.wait_for(coro, seconds)
    except Exception:
        return None


async def briefing(body, user, db, kind, lang, weather_loader=None, now=None):
    actions = {"daily": ["calendar", "crops", "weather", "notifications"],
               "weekly": ["calendar", "finance", "history"], "market": ["prices", "notifications"]}[kind]
    out = {"intent": "farm_briefing", "actions": actions}
    if not farmer(user):
        return {**out, "actions": ["login"] if not user or getattr(user, "is_guest", False) else [],
                "reply": localized("Sign in with a farmer account to view farm briefings.|ಕೃಷಿ ಸಾರಾಂಶಕ್ಕಾಗಿ ರೈತ ಖಾತೆಗೆ ಲಾಗಿನ್ ಮಾಡಿ.|खेती के सारांश के लिए किसान खाते से साइन इन करें।", lang)}
    if not body.use_farm_context:
        return {**out, "needs_permission": True,
                "reply": localized("Allow local access to your records for this briefing. Nothing is sent to Gemini.|ಈ ಸಾರಾಂಶಕ್ಕಾಗಿ ಸ್ಥಳೀಯ ದಾಖಲೆಗಳ ಅನುಮತಿ ನೀಡಿ. Gemini ಗೆ ಕಳುಹಿಸುವುದಿಲ್ಲ.|इस सारांश के लिए स्थानीय रिकॉर्ड की अनुमति दें। Gemini को कुछ नहीं भेजा जाएगा।", lang)}
    now = now or datetime.now(timezone.utc)
    uid = str(user.id)
    if db is None:
        return {**out, "state": "unavailable", "reply": localized(
            "Farm records are temporarily unavailable.|ಕೃಷಿ ದಾಖಲೆಗಳು ಈಗ ಲಭ್ಯವಿಲ್ಲ.|खेती के रिकॉर्ड अभी उपलब्ध नहीं हैं।", lang)}
    pref = await bounded(db["notification_preferences"].find_one({"user_id": uid}), 1) or {}
    zone = local_zone(pref.get("timezone"))
    data = {"kind": kind, "as_of": now.isoformat(), "timezone": str(zone)}
    if kind == "daily":
        if weather_loader is None:
            from app.api.routes.weather import get_weather_for_user_internal
            weather_loader = get_weather_for_user_internal
        records, weather = await asyncio.gather(bounded(daily_records(db, uid, now, zone)),
                                                bounded(weather_loader(user, db), 5))
        data.update(records=records, weather=weather_snapshot(weather, now))
    elif kind == "weekly":
        data["records"] = await bounded(weekly_records(db, uid, now, zone))
    else:
        data["records"] = await bounded(market_records(db, uid, now))
    return {**out, "reply": localized("Here is your local farm briefing. Review the dated records below.|ಇದು ನಿಮ್ಮ ಸ್ಥಳೀಯ ಕೃಷಿ ಸಾರಾಂಶ. ದಿನಾಂಕದ ವಿವರ ಪರಿಶೀಲಿಸಿ.|यह आपका स्थानीय खेती का सारांश है। नीचे तारीख सहित रिकॉर्ड देखें।", lang),
            "state": "unavailable" if data["records"] is None else "ready",
            "params": {"briefing": data}}


async def publish_weather_notices(db, uid, snapshot, now, send):
    """Existing weather notification keys, plus a cautious wind notice; no unsafe spray guarantees."""
    if not snapshot:
        return 0
    rules = [
        ("rain", "wx_rain", "weather.rain", {"prob": int(snapshot["rain_probability"] or 0)}, "high", "/weather"),
        ("heat", "wx_heat", "weather.heat", {"temp": snapshot["temperature"]}, "normal", "/weather"),
        ("humidity", "wx_fungal", "weather.disease_risk", {"humidity": int(snapshot["humidity"] or 0)}, "normal", "/scan"),
        ("wind", "wx_wind", "mitra.wind", {"wind": snapshot["wind_mps"]}, "normal", "/weather"),
    ]
    count = 0
    for risk, prefix, template, params, priority, url in rules:
        if risk not in snapshot["risks"]:
            continue
        if risk == "heat" and (snapshot["rain_probability"] is None or snapshot["rain_probability"] >= 30):
            continue  # legacy heat template assumes low rain chance
        key = f"{prefix}:{now.strftime('%Y-%m-%d')}"
        if await db["notifications"].find_one({"user_id": uid, "dedup_key": key}):
            continue
        if await send(db, uid, category="weather", title_key=template + ".title",
                      body_key=template + ".body", params=params, priority=priority,
                      action_url=url, dedup_key=key, channels=["in_app"]):
            count += 1
    return count


async def run_daily_reminders(db, now, get_preferences, send, quiet, batch=10, claim=None):
    """Reuse the existing notification worker; bounded, opt-in, deduplicated, in-app only.

    A due-time index provides fair progress across batches. Missing data never becomes zero.
    A later retry uses the same notification dedup key, even after a worker restart.
    """
    if os.getenv("MITRA_PROACTIVE_ENABLED", "true").strip().lower() != "true":
        return 0
    prefs = db["notification_preferences"]
    due_filter = {"mitra_proactive": True, "$or": [{"mitra_next_due_at": {"$lte": now}},
                                                  {"mitra_next_due_at": {"$exists": False}}]}
    due = await prefs.find(due_filter, {"user_id": 1, "_id": 0}).sort([("mitra_next_due_at", 1), ("user_id", 1)]).to_list(max(1, min(batch, 20)))
    count = 0
    for item in due:
        uid = str(item.get("user_id") or "")
        if not uid:
            continue
        update_filter = {"user_id": uid, "mitra_proactive": True}
        next_due = now + timedelta(minutes=30)
        try:
            async def work():
                user = await db["users"].find_one({"id": uid, "role": "FARMER", "is_active": {"$ne": False}, "is_guest": {"$ne": True}})
                if not user:
                    return 0, now + timedelta(days=1)
                pref = await get_preferences(db, uid, user)
                zone = local_zone(pref.get("timezone"))
                local = now.astimezone(zone)
                morning = local.replace(hour=8, minute=0, second=0, microsecond=0)
                tomorrow = (morning + timedelta(days=1)).astimezone(timezone.utc)
                if not pref.get("mitra_proactive") or not pref.get("in_app", True):
                    return 0, tomorrow
                if local.hour < 8:
                    return 0, morning.astimezone(timezone.utc)
                if local.hour >= 21:
                    return 0, tomorrow
                if quiet(pref, now):
                    return 0, min(now + timedelta(minutes=30), tomorrow)
                created = 0
                day = local.date().isoformat()
                key = "mitra_daily:" + day
                if pref.get("crop_reminders", True) and not await db["notifications"].find_one({"user_id": uid, "dedup_key": key}):
                    records = await daily_records(db, uid, now, zone)
                    if records["active_crops"] or records["due"] or records["overdue"]:
                        if await send(db, uid, category="crop", title_key="mitra.daily.title",
                                      body_key="mitra.daily.body", params={"crops": records["active_crops"], "due": records["due"], "overdue": records["overdue"]},
                                      action_url="/agronomy", dedup_key=key, channels=["in_app"]):
                            created += 1
                if pref.get("market_alerts", True):
                    for watch in await market_records(db, uid, now, limit=10):
                        if not watch["triggered"]:
                            continue
                        quote = watch["quote"]
                        dedup = f"price_alert:{watch['id']}:{quote['date']}"
                        if await db["notifications"].find_one({"user_id": uid, "dedup_key": dedup}):
                            continue
                        if await send(db, uid, category="market", title_key="mitra.market.title",
                                      body_key="mitra.market.body", params={"crop": watch["crop"], "market": watch["market"], "price": quote["price"], "date": quote["date"]},
                                      entity_id=watch["id"], entity_type="price_alert", action_url="/prices",
                                      dedup_key=dedup, channels=["in_app"]):
                            created += 1
                # Optional background weather uses the same free weather integration,
                # one claimed attempt/day/farmer. Off by default to protect provider budgets.
                if (claim and pref.get("weather_alerts", True) and
                        os.getenv("MITRA_PROACTIVE_WEATHER_ENABLED", "false").strip().lower() == "true"):
                    if await claim(db, f"mitra_weather:{uid}:{day}"):
                        from types import SimpleNamespace
                        from app.api.routes.weather import get_weather_for_user_internal
                        weather_user = SimpleNamespace(id=uid, village=user.get("village"), district=user.get("district"), location=user.get("location"))
                        weather = await bounded(get_weather_for_user_internal(weather_user, db), 5)
                        created += await publish_weather_notices(db, uid, weather_snapshot(weather, now), now, send)
                # Recheck market watches in the daytime; one daily briefing per local date.
                return created, min(now + timedelta(hours=2), tomorrow)
            made, next_due = await asyncio.wait_for(work(), 8)
            count += made
        except Exception:
            # Retry transient failures later; do not block other farmers or invent alerts.
            pass
        try:
            await asyncio.wait_for(prefs.update_one(update_filter, {"$set": {"mitra_next_due_at": next_due}}), 2)
        except Exception:
            pass
    return count
