"""Assistant operations. No user-provided collection names or database filters."""

import asyncio
import hashlib
import os
import re
import uuid
from collections import Counter
from datetime import datetime, timezone
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from app.api.dependencies import get_current_admin, get_current_user, require_non_guest
from app.core.database import get_mongo_db
from app.core.rate_limit import limiter
from app.services.assistant import records, SCOPED, identify, localized, market_crop
from app.services import mitra_runtime as runtime
from app.services import mitra_personal as personal
from app.services import mitra_briefing as proactive
from app.api.routes.support import TicketCreate, create_ticket

router = APIRouter()


class Question(BaseModel):
    question: str = Field(min_length=4, max_length=160)
    answer: str = Field(min_length=2, max_length=1200)
    lang: Literal["en", "kn", "hi"]


async def lookup(db, lang, q):
    if db is None or re.search(r"today|tomorrow|forecast|weather|market price|latest|ಇಂದು|ನಾಳೆ|ಹವಾಮಾನ|ಬೆಲೆ|आज|कल|मौसम|भाव", q, re.I):
        return None, False
    key = runtime.cache_key(lang, q)
    # Verify current editorial revision on every hit (works across processes).
    try:
        row = await asyncio.wait_for(db["assistant_faq"].find_one(
            {"_id": hashlib.sha256((lang + q.strip().casefold()).encode()).hexdigest()}
        ), 1)
        if not row:
            return None, False
        cached = runtime.faq_get(key)
        if cached and cached == row["answer"]:
            return cached, True
        runtime.faq_put(key, row["answer"])
        return row["answer"], False
    except Exception:
        return None, False


@router.put("/admin/faq")
async def save_faq(
    body: Question, admin=Depends(get_current_admin), db=Depends(get_mongo_db)
):
    if sensitive(body.answer) or sensitive(body.question):
        raise HTTPException(400, "Remove private data.")
    key = hashlib.sha256(
        (body.lang + body.question.strip().casefold()).encode()
    ).hexdigest()
    await db["assistant_faq"].replace_one({"_id": key}, body.model_dump(), upsert=True)
    runtime.invalidate_faq()
    return {"saved": True}


@router.delete("/admin/faq/{key}")
async def delete_faq(
    key: str, admin=Depends(get_current_admin), db=Depends(get_mongo_db)
):
    await db["assistant_faq"].delete_one({"_id": key})
    runtime.invalidate_faq()
    return {"deleted": True}


async def event(db, user, thread, kind, lang, source, elapsed, **extra):
    if db is None:
        return
    try:
        await asyncio.wait_for(
            db["assistant_events"].insert_one(
                dict(
                    user_id=str(user.id) if user and not getattr(user, "is_guest", False) else None,
                    thread=thread,
                    topic=kind,
                    lang=lang[:2],
                    source=source,
                    ms=round(elapsed * 1000),
                    at=datetime.now(timezone.utc),
                    **extra,
                )
            ),
            1,
        )
    except Exception:
        # Telemetry failures must never replay an action or block a reply.
        pass


class RuntimeConfig(BaseModel):
    enabled: bool
    user_rpm: int = Field(ge=1, le=60)
    global_rpm: int = Field(ge=1, le=500)
    global_rpd: int = Field(ge=1, le=100000)


@router.get("/admin/runtime")
async def runtime_status(admin=Depends(get_current_admin), db=Depends(get_mongo_db)):
    from datetime import timedelta
    now = datetime.now(timezone.utc)
    ist = timezone(timedelta(hours=5, minutes=30))
    local = now.astimezone(ist)
    day = local.replace(hour=0, minute=0, second=0, microsecond=0)
    month = day.replace(day=1)

    async def aggregate(start):
        rows = await db["assistant_events"].aggregate([
            {"$match": {"at": {"$gte": start}, "source": {"$ne": "interaction"}}},
            {"$group": {"_id": None, "commands": {"$sum": 1},
                "local": {"$sum": {"$cond": [{"$in": ["$source", ["assistant", "agronomy_knowledge_engine"]]}, 1, 0]}},
                "ai": {"$sum": {"$cond": [{"$eq": ["$source", "gemini"]}, 1, 0]}},
                "failed": {"$sum": {"$cond": ["$failed", 1, 0]}},
                "requests": {"$sum": {"$ifNull": ["$gemini_requests", 0]}},
                "provider_errors": {"$sum": {"$ifNull": ["$provider_errors", 0]}},
                "tokens": {"$sum": {"$ifNull": ["$tokens", 0]}},
                "cache_hits": {"$sum": {"$cond": ["$cache_hit", 1, 0]}},
                "faq_lookups": {"$sum": {"$cond": [{"$eq": ["$topic", "faq"]}, 1, 0]}},
                "average_ms": {"$avg": "$ms"}}},
        ]).to_list(1)
        result = rows[0] if rows else {k: 0 for k in ("commands", "local", "ai", "failed", "requests", "provider_errors", "tokens", "cache_hits", "faq_lookups")}
        result.pop("_id", None)
        return result

    users = await db["assistant_events"].aggregate([
        {"$match": {"user_id": {"$ne": None}, "source": {"$ne": "interaction"}}},
        {"$group": {"_id": "$user_id"}}, {"$count": "count"}
    ]).to_list(1)
    return {**await runtime.snapshot(db), "today": await aggregate(day), "month": await aggregate(month),
            "retained_users": users[0]["count"] if users else 0,
            "ratings": {k: await db["ai_feedback"].count_documents({"rating": k}) for k in ["up", "down"]}}


@router.put("/admin/runtime")
async def change_runtime(body: RuntimeConfig, admin=Depends(get_current_admin), db=Depends(get_mongo_db)):
    maximum = runtime.limits()
    values = body.model_dump()
    if any(values[k] > maximum[k] for k in ("user_rpm", "global_rpm", "global_rpd")) or (body.enabled and not maximum["enabled"]):
        raise HTTPException(400, "Settings exceed server ceilings.")
    await db["mitra_config"].update_one({"_id": "limits"}, {"$set": values}, upsert=True)
    return await runtime.snapshot(db)


@router.get("/admin/overview")
async def overview(admin=Depends(get_current_admin), db=Depends(get_mongo_db)):
    events = await db["assistant_events"].find({}).sort("at", -1).to_list(5000)
    replies = [x for x in events if x["source"] != "interaction"]

    def counts(k):
        return dict(Counter(x[k] for x in replies))

    src = counts("source")
    tokens = sum(x.get("tokens", 0) for x in replies)
    rate = os.getenv("ASSISTANT_USD_PER_MILLION_TOKENS")
    return dict(
        messages=len(replies),
        conversations=len(
            {(x["user_id"], x["thread"]) for x in replies if x["thread"]}
        ),
        users=len({x["user_id"] for x in replies if x["user_id"]}),
        average_ms=(
            round(sum(x["ms"] for x in replies) / len(replies)) if replies else None
        ),
        topics=counts("topic"),
        languages=counts("lang"),
        sources=src,
        failed=sum(bool(x.get("failed")) for x in replies),
        unanswered=dict(Counter(x["topic"] for x in replies if x.get("unanswered"))),
        interactions=dict(
            Counter(x["topic"] for x in events if x["source"] == "interaction")
        ),
        tokens=tokens or None,
        estimated_usd=(
            round(tokens * float(rate) / 1e6, 5)
            if tokens and rate and re.fullmatch(r"\d+(\.\d+)?", rate)
            else None
        ),
        ratings={
            k: await db["ai_feedback"].count_documents({"rating": k})
            for k in ["up", "down"]
        },
        tickets={
            k: await db["tickets"].count_documents({"status": k})
            for k in ["OPEN", "ASSIGNED", "IN_PROGRESS", "RESOLVED", "CLOSED"]
        },
        faq=await db["assistant_faq"].find({}).to_list(200),
    )


@router.post("/interaction/{kind}")
@limiter.limit("30/minute")
async def interaction(
    request: Request,
    kind: Literal["product", "compare", "cart", "report", "support"],
    user=Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    await event(db, user, None, kind, "", "interaction", 0)
    return {"ok": True}


class Complaint(BaseModel):
    key: uuid.UUID
    description: str = Field(min_length=6, max_length=900)
    share: bool = False
    transcript: str = Field(default="", max_length=1800)


@router.post("/ticket")
@limiter.limit("5/minute")
async def ticket(
    request: Request,
    body: Complaint,
    user=Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    require_non_guest(user)
    description = body.description.strip()
    if body.share and body.transcript:
        description += "\n\nShared conversation:\n" + body.transcript
    if len(description) < 6 or sensitive(description):
        raise HTTPException(400, "Remove credentials and private codes before sharing.")
    key = f"{user.id}:{body.key}"
    result = await db["assistant_requests"].update_one(
        {"_id": key}, {"$setOnInsert": {"at": datetime.now(timezone.utc)}}, upsert=True
    )
    if not result.upserted_id:
        previous = await db["assistant_requests"].find_one({"_id": key})
        if previous.get("ticket"):
            return {"id": previous["ticket"]}
        raise HTTPException(409, "Check existing tickets before resubmitting.")
    created = await create_ticket(
        TicketCreate(
            subject="Assistant • " + body.description[:64], description=description
        ),
        user,
        db,
    )
    await db["assistant_requests"].update_one(
        {"_id": key}, {"$set": {"ticket": created.id}}
    )
    return {"id": created.id}


def sensitive(text):
    return bool(
        re.search(
            r"(?i)(?:otp|pin|password|passcode|secret|api.?key|token)\s*(?:is|=|:)?\s*[\w-]*\d{3,}|(?:password|secret|token)\s*(?:is |:|=)\s*\S+|\b\d{6}\b|(?:\d[ -]?){13,19}|xkeysib-|sk-[a-zA-Z0-9]{15}",
            text,
        )
    )


async def route_question(body, user, db, lang):
    if sensitive(body.message):
        return dict(
            intent="privacy",
            reply=localized(
                "Remove private numbers or credentials and ask again.|ಖಾಸಗಿ ಸಂಖ್ಯೆ ತೆಗೆದು ಮತ್ತೆ ಕೇಳಿ.|निजी जानकारी हटाकर फिर पूछें।",
                lang,
            ),
            actions=["support"],
        )
    if body.image_base64:
        return None
    briefing_kind = proactive.intent(body.message)
    if briefing_kind:
        try:
            return await proactive.briefing(body, user, db, briefing_kind, lang)
        except Exception:
            return {"intent": "farm_briefing", "state": "unavailable",
                    "reply": localized("Farm briefing is temporarily unavailable. Try again later.|ಕೃಷಿ ಸಾರಾಂಶ ಈಗ ಲಭ್ಯವಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.|खेती का सारांश अभी उपलब्ध नहीं है। बाद में कोशिश करें।", lang)}
    personal_intent = personal.intent(body.message, body.history or [])
    if personal_intent:
        if not user or getattr(user, "is_guest", False):
            return {"intent": "personal_memory", "reply": localized(
                "Sign in to use your saved preferences.|ಉಳಿಸಿದ ಆಯ್ಕೆಗಳಿಗೆ ಲಾಗಿನ್ ಮಾಡಿ.|सहेजी पसंद के लिए साइन इन करें।", lang), "actions": ["login"]}
        if not getattr(body, "use_memory", False):
            return {"intent": "personal_memory", "reply": localized(
                "Open Mitra settings and turn on saved preferences for this chat. Then ask again.|ಮಿತ್ರ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಈ ಚಾಟ್‌ಗೆ ಉಳಿಸಿದ ಆಯ್ಕೆ ಸಕ್ರಿಯಗೊಳಿಸಿ.|मित्रा सेटिंग में इस चैट के लिए सहेजी पसंद चालू करें।", lang)}
        try:
            return await asyncio.wait_for(personal.get_personal(db, str(user.id), personal_intent, lang), 6)
        except Exception:
            return {"intent": "personal_memory", "reply": localized(
                "Saved preferences or crop records are temporarily unavailable.|ಉಳಿಸಿದ ಆಯ್ಕೆ ಅಥವಾ ಬೆಳೆ ದಾಖಲೆ ಲಭ್ಯವಿಲ್ಲ.|सहेजी पसंद या फसल रिकॉर्ड अभी उपलब्ध नहीं हैं।", lang), "state": "unavailable"}
    key, actions, copy, q = identify(body.message, body.history or [])
    if not copy:
        answer, hit = await lookup(db, lang[:2], q)
        return dict(intent="faq", reply=answer, actions=["support"], cache_hit=hit) if answer else None
    out = dict(intent=key, reply=localized(copy, lang), actions=actions)
    if key == "price_history":
        if not market_crop(q):
            return {**out, "reply": localized("Which crop's dated price history would you like?|ಯಾವ ಬೆಳೆಯ ದಿನಾಂಕದ ಬೆಲೆ ಇತಿಹಾಸ ಬೇಕು?|किस फसल का तारीख वाला भाव इतिहास चाहिए?", lang), "state": "empty"}
        try:
            out["rows"] = await asyncio.wait_for(records(db, None, key, q), 4)
        except Exception:
            return dict(**out, state="unavailable")
        out["state"] = "ready" if out["rows"] else "empty"
    if key in SCOPED or key in ("finance", "cart", "wishlist"):

        if not user or getattr(user, "is_guest", False):
            out.update(
                actions=["login", "support"],
                reply=localized(
                    "Sign in to see your records.|ವಿವರ ನೋಡಲು ಲಾಗಿನ್ ಮಾಡಿ.|अपनी जानकारी देखने के लिए साइन इन करें।",
                    lang,
                ),
            )
            return out
        if not body.use_farm_context:
            out["needs_permission"] = True
            out["reply"] = localized(
                "Allow access for this answer to check your records.|ಈ ಉತ್ತರಕ್ಕಾಗಿ ನಿಮ್ಮ ವಿವರ ನೋಡಲು ಅನುಮತಿ ನೀಡಿ.|इस जवाब के लिए अपना रिकॉर्ड देखने की अनुमति दें।",
                lang,
            )
            return out
        if key == "finance" and re.search(r"\b(add|record|log|serisi|jodo)\b|ಸೇರಿಸಿ|ದಾಖಲಿಸಿ|जोड़|दर्ज", q):
            out["reply"] = localized(
                "Review the amount and confirm on screen to save. Nothing has been recorded yet.|ಮೊತ್ತ ಪರಿಶೀಲಿಸಿ ಪರದೆಯ ಮೇಲೆ ದೃಢೀಕರಿಸಿ. ಇನ್ನೂ ಉಳಿಸಿಲ್ಲ.|राशि जाँचकर स्क्रीन पर पुष्टि करें। अभी कुछ दर्ज नहीं हुआ है।",
                lang,
            )
            out["params"] = {"entry_review": True}
            return out
        try:
            if key == "cart":
                from app.api.routes.marketplace import get_server_cart

                cart = await get_server_cart(user, db)
                out["rows"] = [
                    {k: r.get(k) for k in ("name", "quantity", "price")}
                    for r in cart["items"][:5]
                ]
            elif key == "wishlist":
                from app.api.routes.marketplace import (
                    get_wishlist,
                    _is_public_catalog_product,
                )

                saved = await get_wishlist(user, db)
                products = (
                    await db["products"]
                    .find({"id": {"$in": saved["product_ids"][:10]}})
                    .to_list(10)
                )
                out["rows"] = [
                    {"name": r.get("name"), "price": r.get("price")}
                    for r in products
                    if _is_public_catalog_product(r)
                ]
            else:
                out["rows"] = await asyncio.wait_for(
                    records(db, str(user.id), key, q), 4
                )
            out["state"] = "ready" if out["rows"] else "empty"
        except Exception:
            out["state"] = "unavailable"
    if key == "complaint" and (not user or getattr(user, "is_guest", False)):
        out.update(
            actions=["login", "support"],
            reply=localized(
                "Sign in to submit and track a complaint.|ದೂರು ನೀಡಲು ಲಾಗಿನ್ ಮಾಡಿ.|शिकायत करने के लिए साइन इन करें।",
                lang,
            ),
        )
    if key == "expert":
        out["actions"] = ["expert", "appointments"]
        # Read the public verified directory only for explicit matching commands.
        if db is not None and re.search(r"find|available|match|recommend|ಹುಡುಕಿ|ತಜ್ಞ|खोज|विशेषज्ञ", q, re.I):
            try:
                from app.api.routes.consultations import get_experts
                language = next((name for name, aliases in [
                    ("kannada", ("kannada", "ಕನ್ನಡ", "कन्नड़")),
                    ("hindi", ("hindi", "ಹಿಂದಿ", "हिंदी")),
                    ("english", ("english", "ಇಂಗ್ಲಿಷ್", "अंग्रेजी")),
                ] if any(alias in q.casefold() for alias in aliases)), None)
                directory = await asyncio.wait_for(get_experts(db=db, language=language, topic=q[:500]), timeout=3)
                names = [e["name"] for e in directory if e.get("is_available")][:3]
                if names:
                    out["reply"] = localized("Available verified experts:|ಲಭ್ಯವಿರುವ ಪರಿಶೀಲಿತ ತಜ್ಞರು:|उपलब्ध सत्यापित विशेषज्ञ:", lang) + " " + ", ".join(names) + ". " + localized("Open consultations to review fees and request a session.|ಶುಲ್ಕ ನೋಡಿ ಸಮಾಲೋಚನೆ ಕೋರಲು ತೆರೆಯಿರಿ.|शुल्क देखने और सत्र का अनुरोध करने के लिए परामर्श खोलें।", lang)
                else:
                    out["reply"] = localized("No matching verified expert is currently available. Check appointment slots.|ಹೊಂದುವ ತಜ್ಞರು ಈಗ ಲಭ್ಯವಿಲ್ಲ. ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಸಮಯ ನೋಡಿ.|अभी कोई उपयुक्त सत्यापित विशेषज्ञ उपलब्ध नहीं है। अपॉइंटमेंट समय देखें।", lang)
            except Exception:
                out["reply"] = localized("Expert availability could not be checked. Open consultations to retry.|ತಜ್ಞರ ಲಭ್ಯತೆ ಪರಿಶೀಲಿಸಲಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.|विशेषज्ञ उपलब्धता जाँची नहीं जा सकी। फिर प्रयास करें।", lang)
    if key == "products":
        price = re.search(
            r"(?:under|below|within|less than|upto|up to)\s*₹?\s*([\d,]+)", q
        )
        crop = re.search(r"\b(tomato|onion|potato|wheat|rice|maize|chilli|ragi)\b", q)
        item = re.search(
            r"fertili[zs]er|seed|equipment|compost|urea|organic|sprayer|neem|tractor|dap\b",
            q,
        )
        out["params"] = {"limit": 4, "paginated": True}
        if crop:
            out["params"]["crop"] = crop[1]
        if price:
            out["params"]["max_price"] = int(price[1].replace(",", "")[:9] or "0")
        if item:
            if item[0] == "organic":
                out["params"]["organic_only"] = True
            else:
                out["params"]["q"] = item[0]
    if key in ("prices", "weather"):
        city = re.search(r"(?:\bin |\bat |\bfor )([a-z ]{2,50})", q)
        place = (
            re.split(r" tomorrow| today| next | this ", city[1])[0].strip()
            if city
            else ""
        )
        if place in {"tomorrow", "today", "next week", "this week"}:
            place = ""
        if key == "weather":
            for native, city_name in {
                "ಬೆಂಗಳೂರು": "Bengaluru",
                "बेंगलुरु": "Bengaluru",
                "ಮೈಸೂರು": "Mysuru",
                "मैसूर": "Mysuru",
                "ದೊಡ್ಡಬಳ್ಳಾಪುರ": "Doddaballapur",
            }.items():
                if native in q:
                    place = city_name
            out["params"] = {
                "city": place
                or (getattr(user, "location", None) if body.use_farm_context else None)
            }
        else:
            # Match whole crop names, not "rice" inside "price".
            crop = market_crop(q)
            out["params"] = {"limit": 5}
            if crop:
                out["params"]["crop"] = crop
            if place:
                out["params"]["search"] = place
    return out


class CartAdd(BaseModel):
    key: uuid.UUID
    product_id: str = Field(min_length=1, max_length=100)
    confirmed: bool = False


@router.post("/cart")
@limiter.limit("20/minute")
async def cart_add(
    request: Request,
    body: CartAdd,
    user=Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    from app.api.routes.marketplace import add_server_cart_item, get_server_cart
    from app.models.marketplace import CartItemPayload

    require_non_guest(user)
    if not body.confirmed:
        raise HTTPException(400, "Confirm before adding a product.")
    key = f"cart:{user.id}:{body.key}"
    result = await db["assistant_requests"].update_one(
        {"_id": key}, {"$setOnInsert": {"at": datetime.now(timezone.utc), "product_id": body.product_id}}, upsert=True
    )
    if not result.upserted_id:
        prior = await db["assistant_requests"].find_one({"_id": key})
        if prior and prior.get("product_id") == body.product_id and prior.get("complete"):
            return await get_server_cart(user, db)
        raise HTTPException(409, "Check cart before retrying.")
    cart = await add_server_cart_item(
        CartItemPayload(product_id=body.product_id), user, db
    )
    await db["assistant_requests"].update_one(
        {"_id": key}, {"$set": {"complete": True}}
    )
    return cart
