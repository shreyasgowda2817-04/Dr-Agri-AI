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
from app.services.assistant import records, SCOPED, identify, localized
from app.api.routes.support import TicketCreate, create_ticket

router = APIRouter()


class Question(BaseModel):
    question: str = Field(min_length=4, max_length=160)
    answer: str = Field(min_length=2, max_length=1200)
    lang: Literal["en", "kn", "hi"]


async def lookup(db, lang, q):
    if db is None:
        return None
    try:
        # Only editorial content. No private data or history is indexed.
        rows = await asyncio.wait_for(
            db["assistant_faq"].find({"lang": lang}).to_list(200), 1
        )
        tokens = set(q.casefold().split())

        def relevance(row):
            words = set(row["question"].lower().split())
            return len(words & tokens) / max(1, len(words | tokens))

        best = max(rows, key=relevance, default=None)
        if best and relevance(best) >= 0.72:
            return best["answer"]
    except Exception:
        return None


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
    return {"saved": True}


@router.delete("/admin/faq/{key}")
async def delete_faq(
    key: str, admin=Depends(get_current_admin), db=Depends(get_mongo_db)
):
    await db["assistant_faq"].delete_one({"_id": key})
    return {"deleted": True}


async def event(db, user, thread, kind, lang, source, elapsed, **extra):
    if db is None:
        return
    try:
        await asyncio.wait_for(
            db["assistant_events"].insert_one(
                dict(
                    user_id=str(user.id) if user else None,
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
    key, actions, copy, q = identify(body.message, body.history or [])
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
    if not copy:
        answer = await lookup(db, lang[:2], q)
        return dict(intent="faq", reply=answer, actions=["support"]) if answer else None
    out = dict(intent=key, reply=localized(copy, lang), actions=actions)
    if key == "price_history":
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
            crop = re.search(
                r"tomato|onion|potato|wheat|rice|maize|chilli|ragi|ಟೊಮೇಟೊ|टमाटर", q
            )
            out["params"] = {"limit": 5}
            if crop:
                out["params"]["crop"] = crop[0] if crop[0].isascii() else "tomato"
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
    key = f"cart:{user.id}:{body.key}:{body.product_id}"
    result = await db["assistant_requests"].update_one(
        {"_id": key}, {"$setOnInsert": {"at": datetime.now(timezone.utc)}}, upsert=True
    )
    if not result.upserted_id:
        prior = await db["assistant_requests"].find_one({"_id": key})
        if prior and prior.get("complete"):
            return await get_server_cart(user, db)
        raise HTTPException(409, "Check cart before retrying.")
    cart = await add_server_cart_item(
        CartItemPayload(product_id=body.product_id), user, db
    )
    await db["assistant_requests"].update_one(
        {"_id": key}, {"$set": {"complete": True}}
    )
    return cart
