"""Phase 12: opt-in, owner-scoped memory and deterministic crop-care plans.

No raw conversation storage, external model calls, arbitrary tools, chemical
recommendations, or background task execution. Calendar writes use Phase 10's
existing idempotent create endpoint/service after a separate confirmation.
"""
import asyncio
import hashlib
import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

IST = timezone(timedelta(hours=5, minutes=30))
MEMORY = "mitra_memory"
PLANS = "mitra_plans"
Focus = Literal["general", "crop_health", "water_review", "market_review"]


class MemoryChoice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consent: Literal[True]
    crop_id: str = Field(min_length=1, max_length=128)
    focus: Focus = "general"

    @field_validator("consent", mode="before")
    @classmethod
    def require_true(cls, value):
        if value is not True:
            raise ValueError("Explicit consent required.")
        return value


class Confirmation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirmed: Literal[True]

    @field_validator("confirmed", mode="before")
    @classmethod
    def require_true(cls, value):
        if value is not True:
            raise ValueError("Explicit confirmation required.")
        return value


# Only explicit commands can access memory or create a preview. A free-text
# prompt, model reply, URL or embedded instructions cannot select a tool.
COMMANDS = {
    "my crop plan": "plan",
    "my personalized crop plan": "plan",
    "plan my crop": "plan",
    "create my crop plan": "plan",
    "prepare my crop plan": "plan",
    "ನನ್ನ ಬೆಳೆಯ ಯೋಜನೆ": "plan",
    "ನನ್ನ ಬೆಳೆ ಯೋಜನೆ": "plan",
    "मेरी फसल की योजना": "plan",
    "मेरी फसल का प्लान": "plan",
    "my crop summary": "summary",
    "show my saved crop": "summary",
    "my crop care": "summary",
    "ನನ್ನ ಬೆಳೆಯ ವಿವರ": "summary",
    "मेरी फसल का सारांश": "summary",
    "my crop plan tomorrow": "plan",
    "tomorrow crop plan": "plan",
    "ನಾಳೆಯ ಬೆಳೆ ಯೋಜನೆ": "plan",
    "कल की फसल योजना": "plan",
}

FOLLOWUPS = {
    "what about tomorrow": "plan", "and tomorrow": "plan", "tomorrow": "plan",
    "what should i do next": "plan", "what next": "plan",
    "ನಾಳೆ": "plan", "ಮುಂದೇನು": "plan", "कल": "plan", "आगे क्या करूँ": "plan",
    "what about today": "summary", "and today": "summary", "today": "summary", "ಇಂದು": "summary", "आज": "summary",
}

# Canonical titles are stable across language changes/retries. Preview uses
# localized labels and also shows the exact calendar title to be saved.
TASKS = {
    "leaves": ("Inspect leaves and new growth", "ಎಲೆ ಮತ್ತು ಹೊಸ ಬೆಳವಣಿಗೆ ಪರಿಶೀಲಿಸಿ", "पत्तियों और नई वृद्धि की जाँच करें"),
    "seedling": ("Inspect seedlings and soil surface", "ಮೊಳಕೆ ಮತ್ತು ಮಣ್ಣಿನ ಮೇಲ್ಮೈ ಪರಿಶೀಲಿಸಿ", "पौध और मिट्टी की सतह जाँचें"),
    "flower": ("Observe flowers and fruit set", "ಹೂವು ಮತ್ತು ಕಾಯಿ ಕಟ್ಟುವಿಕೆ ಗಮನಿಸಿ", "फूल और फल बनने की स्थिति देखें"),
    "fruit": ("Inspect fruit and visible damage", "ಕಾಯಿ ಮತ್ತು ಗೋಚರ ಹಾನಿ ಪರಿಶೀಲಿಸಿ", "फल और दिखाई देने वाली क्षति देखें"),
    "harvest": ("Review crop maturity with an expert", "ತಜ್ಞರೊಂದಿಗೆ ಬೆಳೆ ಪಕ್ವತೆ ಪರಿಶೀಲಿಸಿ", "विशेषज्ञ के साथ फसल की परिपक्वता जाँचें"),
    "water": ("Check soil moisture and drainage", "ಮಣ್ಣಿನ ತೇವಾಂಶ ಮತ್ತು ನೀರು ಹರಿಯುವಿಕೆ ಪರಿಶೀಲಿಸಿ", "मिट्टी की नमी और जल निकासी जाँचें"),
    "pests": ("Record visible pest or leaf changes", "ಕೀಟ ಅಥವಾ ಎಲೆಯ ಬದಲಾವಣೆ ದಾಖಲಿಸಿ", "दिखने वाले कीट या पत्तियों के बदलाव दर्ज करें"),
    "market": ("Review dated market quotes", "ದಿನಾಂಕ ಇರುವ ಮಾರುಕಟ್ಟೆ ಬೆಲೆ ಪರಿಶೀಲಿಸಿ", "दिनांक वाले मंडी भाव देखें"),
}


def normalize(text):
    return " ".join(str(text or "").casefold().strip().rstrip("?!।.").strip().split())


def intent(text, history=()):
    q = normalize(text)
    if q in COMMANDS:
        return COMMANDS[q]
    if q in FOLLOWUPS:
        prior = next((normalize(h.content) for h in reversed(history) if h.role == "user"), "")
        # Only a recognized previous user topic (never an AI instruction).
        if prior in COMMANDS:
            return FOLLOWUPS[q]
    return None


def local(text, lang):
    items = text.split("|")
    return items[{"kn": 1, "hi": 2}.get(str(lang or "en")[:2], 0)]


def utc(value):
    if not isinstance(value, datetime):
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def now_utc():
    return datetime.now(timezone.utc)


def owner(user):
    if user is None or getattr(user, "is_guest", False):
        raise HTTPException(403, "Sign in with your farmer account.")
    return str(user.id)


async def read(db, uid):
    return await db[MEMORY].find_one({"_id": uid})


async def active_crop(db, uid, crop_id):
    # Confirm current ownership of both crop and associated plot.
    crop = await db["crops"].find_one({"id": crop_id, "user_id": uid})
    if not crop or crop.get("is_active") is False or str(crop.get("crop_stage", "")).casefold() == "post-harvest":
        return None
    if not crop.get("farm_id") or not await db["farm_plots"].find_one({"id": crop["farm_id"], "user_id": uid}):
        return None
    return crop


def public_crop(crop):
    return {"id": str(crop["id"]), "crop_name": str(crop.get("crop_name") or "")[:120],
            "crop_stage": str(crop.get("crop_stage") or "")[:80]}


async def settings_view(db, uid):
    row = await read(db, uid)
    # Bounded owner-only choices. Do not include acreage, notes, names, GPS or private transactions.
    crops = await db["crops"].find({"user_id": uid, "is_active": {"$ne": False}},
        {"id": 1, "crop_name": 1, "crop_stage": 1, "farm_id": 1, "is_active": 1}).to_list(50)
    choices = [public_crop(c) for c in crops if c.get("id") and c.get("farm_id") and str(c.get("crop_stage", "")).casefold() != "post-harvest"]
    return {
        "enabled": bool(row),
        "crop_id": row.get("crop_id") if row else None,
        "focus": row.get("focus", "general") if row else "general",
        "updated_at": row.get("updated_at") if row else None,
        "crops": choices,
    }


async def save(db, uid, choice):
    if not await active_crop(db, uid, choice.crop_id):
        raise HTTPException(404, "Choose an active crop on your own farm.")
    row = {"_id": uid, "crop_id": choice.crop_id, "focus": choice.focus,
           "revision": str(uuid.uuid4()), "updated_at": now_utc()}
    await db[MEMORY].replace_one({"_id": uid}, row, upsert=True)
    return {"enabled": True, "crop_id": row["crop_id"], "focus": row["focus"], "updated_at": row["updated_at"]}


async def forget(db, uid):
    # No stored profile on disable. Existing calendar records are not deleted.
    await db[MEMORY].delete_one({"_id": uid})
    await db[PLANS].delete_many({"user_id": uid})
    return {"enabled": False, "deleted": True}


def choose_steps(stage, focus):
    stage = str(stage or "").casefold().strip()
    first = {
        "seedling": "seedling", "flowering": "flower", "fruiting": "fruit",
        "ripening": "harvest", "harvest": "harvest",
    }.get(stage, "leaves")
    second = {"crop_health": "pests", "market_review": "market"}.get(focus, "water")
    return (first, second)


def build_steps(crop, focus, now):
    tomorrow = now.astimezone(IST).date() + timedelta(days=1)
    steps = []
    for kind, hour in zip(choose_steps(crop.get("crop_stage"), focus), (8, 16)):
        scheduled = datetime(tomorrow.year, tomorrow.month, tomorrow.day, hour, tzinfo=IST).astimezone(timezone.utc)
        # Same crop, task and date across any repeated plan -> same calendar write key.
        digest = hashlib.sha256(f"{crop['id']}:{kind}:{scheduled.isoformat()}".encode()).hexdigest()
        steps.append({"kind": kind, "title": TASKS[kind][0], "scheduled_date": scheduled, "key": "mitra12-" + digest})
    return steps


def public_step(step, lang):
    return {"title": step["title"], "label": TASKS[step["kind"]][{"kn": 1, "hi": 2}.get(str(lang or "en")[:2], 0)],
            "scheduled_date": step["scheduled_date"]}


async def get_personal(db, uid, kind, lang, now=None):
    now = now or now_utc()
    row = await read(db, uid)
    if not row:
        return {"intent": "personal_memory", "reply": local(
            "No memory is saved. Open Mitra settings, select a crop and save your preferences.|ಮಿತ್ರ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಬೆಳೆ ಆಯ್ಕೆ ಮಾಡಿ ಉಳಿಸಿ.|मित्रा सेटिंग में फसल चुनकर पसंद सहेजें।", lang),
            "actions": ["crops"]}
    crop = await active_crop(db, uid, row["crop_id"])
    if not crop:
        return {"intent": "personal_memory", "reply": local(
            "Your saved crop is unavailable. Choose an active crop again in Mitra settings.|ಉಳಿಸಿದ ಬೆಳೆ ಲಭ್ಯವಿಲ್ಲ. ಮತ್ತೆ ಸಕ್ರಿಯ ಬೆಳೆ ಆಯ್ಕೆ ಮಾಡಿ.|सहेजी फसल उपलब्ध नहीं है। सक्रिय फसल दोबारा चुनें।", lang),
            "actions": ["crops"]}
    # Current pending records are bounded and scoped to both account and crop.
    tasks = await db["crop_tasks"].find(
        {"user_id": uid, "crop_id": crop["id"], "is_completed": False},
        {"title": 1, "scheduled_date": 1, "_id": 0},
    ).sort("scheduled_date", 1).to_list(4)
    personal = {"crop": public_crop(crop), "focus": row["focus"],
                "pending_tasks": [{"title": str(t.get("title") or "")[:150], "scheduled_date": t.get("scheduled_date")} for t in tasks],
                "ideas": [TASKS[k][{"kn": 1, "hi": 2}.get(str(lang or "en")[:2], 0)] for k in choose_steps(crop.get("crop_stage"), row["focus"])]}
    actions = ["calendar", "crops", "expert"]
    if row["focus"] == "market_review":
        actions.append("prices")
    if row["focus"] == "water_review":
        actions.append("weather")
    response = {"intent": "personal_memory", "reply": local(
        "Here is your saved crop, recorded pending work and suggested checks. Check conditions in the field; these are observations, not a treatment or irrigation schedule.|ನಿಮ್ಮ ಬೆಳೆ, ಬಾಕಿ ಕೆಲಸ ಮತ್ತು ಪರಿಶೀಲನೆಗಳು ಇಲ್ಲಿವೆ. ಹೊಲದ ಸ್ಥಿತಿ ನೋಡಿ; ಇದು ಚಿಕಿತ್ಸೆ ಅಥವಾ ನೀರಾವರಿ ವೇಳಾಪಟ್ಟಿ ಅಲ್ಲ.|आपकी फसल, बाकी काम और सुझाई गई जाँचें यहाँ हैं। खेत की स्थिति देखें; यह उपचार या सिंचाई का कार्यक्रम नहीं है।", lang),
        "params": {"personal": personal}, "actions": actions}
    if kind != "plan":
        return response
    steps = build_steps(crop, row["focus"], now)
    plan = {"_id": str(uuid.uuid4()), "user_id": uid, "crop_id": crop["id"], "farm_id": crop["farm_id"],
            "revision": row["revision"], "steps": steps, "expires_at": now + timedelta(minutes=30)}
    await db[PLANS].insert_one(plan)
    response.update(intent="personal_plan", reply=local(
        "Here are two suggested checks for tomorrow. Review the existing work, dates and titles. Nothing has been added to your calendar yet.|ನಾಳೆಗೆ ಎರಡು ಪರಿಶೀಲನೆಗಳಿವೆ. ಈಗಿನ ಕೆಲಸ, ದಿನಾಂಕ ಮತ್ತು ಶೀರ್ಷಿಕೆ ನೋಡಿ. ಇನ್ನೂ ಕ್ಯಾಲೆಂಡರ್‌ಗೆ ಸೇರಿಸಿಲ್ಲ.|कल के लिए दो जाँचें सुझाई गई हैं। बाकी काम, तारीख और शीर्षक देखें। अभी कैलेंडर में कुछ नहीं जोड़ा गया है।", lang))
    response["params"]["plan"] = {"id": plan["_id"], "expires_at": plan["expires_at"], "steps": [public_step(s, lang) for s in steps]}
    return response


async def validate_plan(db, uid, plan, now):
    if utc(plan.get("expires_at")) is None or utc(plan["expires_at"]) <= now:
        raise HTTPException(409, "Plan expired. Request a new preview.")
    row = await read(db, uid)
    if not row or row.get("revision") != plan["revision"] or row.get("crop_id") != plan["crop_id"]:
        raise HTTPException(409, "Memory changed. Request a new preview.")
    crop = await active_crop(db, uid, plan["crop_id"])
    if not crop or crop.get("farm_id") != plan["farm_id"]:
        raise HTTPException(409, "Crop or farm changed. Request a new preview.")
    # Plan is invalid if crop stage changed since preview (different checks).
    planned = tuple(s["kind"] for s in plan["steps"])
    if planned != choose_steps(crop.get("crop_stage"), row["focus"]):
        raise HTTPException(409, "Crop stage changed. Request a new preview.")


async def confirm(db, user, plan_id, create_task, now=None):
    """Sequential confirmed writes. Return partial status, never claim atomic rollback."""
    uid = owner(user)
    plan = await db[PLANS].find_one({"_id": str(plan_id), "user_id": uid})
    if not plan:
        raise HTTPException(404, "Plan not found. Request a new preview.")
    current = now or now_utc()
    await asyncio.wait_for(validate_plan(db, uid, plan, current), 5)
    results = []
    blocked = False
    for step in plan["steps"]:
        if blocked:
            results.append({"title": step["title"], "status": "not_attempted"})
            continue
        try:
            await asyncio.wait_for(validate_plan(db, uid, plan, now or now_utc()), 5)
            # Calendar is the authoritative writer and enforces scoped ownership + idempotency.
            saved = await asyncio.wait_for(create_task(plan, step), 12)
            if not saved or not saved.get("id"):
                raise RuntimeError("unconfirmed write")
            results.append({"title": step["title"], "status": "confirmed", "task_id": str(saved["id"])})
        except Exception:
            results.append({"title": step["title"], "status": "unconfirmed"})
            blocked = True
    return {"complete": all(r["status"] == "confirmed" for r in results), "steps": results}
