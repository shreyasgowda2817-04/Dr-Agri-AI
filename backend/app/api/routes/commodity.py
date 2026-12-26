import asyncio
from datetime import datetime, timezone
import re
from typing import Literal, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.models.user import UserResponse
from app.services.forecasting import _normalize_commodity, forecasting_service
from app.services.mitra_briefing import official_quote, meets_target, bounded

router = APIRouter()


class PredictionRequest(BaseModel):
    crop: str
    state: str
    district: str
    market: str
    horizonDays: Optional[int] = 7


class PriceAlertCreate(BaseModel):
    crop: str = Field(..., min_length=2, max_length=60)
    state: str = Field(..., min_length=2, max_length=80)
    district: str = Field(..., min_length=2, max_length=80)
    market: str = Field(..., min_length=2, max_length=80)
    target_price: float = Field(..., gt=0)
    condition: Literal["above", "below"] = "above"


@router.get("/catalog")
async def get_commodity_catalog(
    refresh: bool = False,
    db=Depends(get_mongo_db),
):
    """
    Returns dynamic States, Districts, Markets, Commodities, Varieties, Grades,
    and ML forecast eligibility discovered from stored & synced Agmarknet records.
    """
    return await forecasting_service.get_dynamic_catalog(db=db, force_refresh=refresh)


@router.get("/commodities")
async def get_distinct_commodities(
    state: Optional[str] = None,
    district: Optional[str] = None,
    market: Optional[str] = None,
    category: Optional[str] = None,
    search: Optional[str] = None,
    db=Depends(get_mongo_db),
):
    """
    Retrieves distinct available commodities from the complete MongoDB collection,
    independent of paginated /rates results and ML prediction model limits.
    """
    return await forecasting_service.get_distinct_commodities(
        state=state,
        district=district,
        market=market,
        category=category,
        search=search,
        db=db,
    )


@router.get("/rates")
async def get_commodity_rates(
    state: Optional[str] = None,
    crop: Optional[str] = None,
    district: Optional[str] = None,
    market: Optional[str] = None,
    variety: Optional[str] = None,
    grade: Optional[str] = None,
    category: Optional[str] = None,
    search: Optional[str] = None,
    page: int = 1,
    limit: int = 60,
    sync_live: bool = False,
    db=Depends(get_mongo_db),
):
    """
    APMC commodity rate comparison across mandis without restricting to a hardcoded crop list.
    """
    return await forecasting_service.get_latest_market_rates(
        state=state,
        commodity=crop,
        district=district,
        market=market,
        variety=variety,
        grade=grade,
        category=category,
        search=search,
        page=page,
        limit=limit,
        sync_live=sync_live,
        db=db,
    )


@router.post("/predict")
async def get_crop_prediction(
    req: PredictionRequest,
    db=Depends(get_mongo_db),
):
    """
    AI Price Predictor Engine
    Evaluates any commodity using genuine MongoDB market_prices history (>= 30 days required).
    """
    crop_clean = _normalize_commodity(req.crop)
    if not crop_clean:
        return {
            "predictionAvailable": False,
            "errorCode": "INVALID_CROP",
            "message": "Please select a commodity to evaluate price forecasts.",
        }

    active_db = forecasting_service._get_db(db)
    if active_db is not None:
        existing_match = await active_db["market_prices"].find_one(
            {"commodity": re.compile(f"^{re.escape(crop_clean)}$", re.IGNORECASE)}
        )
        if existing_match is None:
            return {
                "predictionAvailable": False,
                "errorCode": "CROP_NOT_FOUND",
                "message": f"No historical market records exist yet for '{crop_clean}'. Price lookup works once records are synced; ML prediction activates at 30+ daily observations.",
            }

    result = await forecasting_service.generate_forecast(
        state=req.state,
        district=req.district,
        market=req.market,
        commodity=crop_clean,
        horizon_days=req.horizonDays or 7,
        db=active_db,
    )

    if result.get("predictionAvailable"):
        latest = float(result.get("latestMarketPrice") or 0)
        predicted = float(result.get("predictedPrice") or 0)
        pct = ((predicted - latest) / latest) * 100 if latest > 0 else 0.0

        if pct > 5:
            rec = "HOLD"
            col = "blue"
            msg = f"Prices expected to rise by {pct:.1f}%. Consider holding if storage is dry."
        elif pct < -5:
            rec = "SELL NOW"
            col = "orange"
            msg = f"Prices expected to soften by {abs(pct):.1f}%. Consider selling into strong markets now."
        else:
            rec = "STABLE"
            col = "green"
            msg = "Prices expected to remain steady over the forecast window."

        result["expectedChangePct"] = round(pct, 2)
        result["recommendation"] = rec
        result["action_color"] = col
        result["message"] = msg

    return result


@router.get("/alerts")
async def list_price_alerts(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Returns farmer's MongoDB-persisted price alerts enriched with latest known market price."""
    active_db = forecasting_service._get_db(db)
    uid = str(current_user.id)
    alerts = await active_db["price_alerts"].find({"user_id": uid}).sort("created_at", -1).to_list(length=50)

    out = []
    # Bound concurrent lookups and total enrichment time; never hold the route
    # open for 50 sequential timeouts. Missing verification yields no current quote.
    semaphore = asyncio.Semaphore(5)
    now = datetime.now(timezone.utc)

    async def quote_for(alert):
        async with semaphore:
            return await bounded(official_quote(active_db, alert, now), 2)

    results = [None] * len(alerts)

    async def fill(i, alert):
        results[i] = await quote_for(alert)

    try:
        await asyncio.wait_for(asyncio.gather(*(fill(i, alert) for i, alert in enumerate(alerts))), 5)
    except asyncio.TimeoutError:
        pass
    for alert, quote in zip(alerts, results):
        item = dict(alert)
        item.pop("_id", None)
        if item.get("created_at") and hasattr(item["created_at"], "isoformat"):
            item["created_at"] = item["created_at"].isoformat()

        item["current_price"] = quote["price"] if quote else None
        item["price_date"] = quote["date"] if quote else None
        item["price_source"] = quote["source"] if quote else None
        item["triggered_now"] = meets_target(item, quote)
        out.append(item)

    return {"alerts": out}


@router.post("/alerts")
async def create_price_alert(
    payload: PriceAlertCreate,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Creates a persistent Mandi Price Watch Alert in MongoDB and fires a real market notification if triggered."""
    active_db = forecasting_service._get_db(db)
    uid = str(current_user.id)
    crop_title = payload.crop.strip().capitalize()

    doc = {
        "id": f"pa_{uuid.uuid4().hex[:12]}",
        "user_id": uid,
        "crop": crop_title,
        "state": payload.state.strip(),
        "district": payload.district.strip(),
        "market": payload.market.strip(),
        "target_price": round(float(payload.target_price), 2),
        "condition": payload.condition,
        "is_active": True,
        "created_at": datetime.now(timezone.utc),
    }
    await active_db["price_alerts"].insert_one(dict(doc))

    quote = await bounded(official_quote(active_db, doc, datetime.now(timezone.utc)), 3)
    curr_price = quote["price"] if quote else None
    triggered = meets_target(doc, quote)

    if triggered and curr_price is not None:
        try:
            from app.services.notification_service import send_notification

            await send_notification(
                active_db,
                uid,
                category="market",
                title_key="market.alert.title",
                body_key="market.alert.body",
                params={
                    "crop": doc["crop"],
                    "market": doc["market"],
                    "price": int(round(curr_price)),
                    "target": int(round(doc["target_price"])),
                },
                priority="normal",
                entity_id=doc["id"],
                entity_type="price_alert",
                action_url="/prices",
                dedup_key=f"price_alert:{doc['id']}:{quote['date']}",
            )
        except Exception:
            pass

    return {
        **doc,
        "created_at": doc["created_at"].isoformat(),
        "current_price": curr_price,
        "price_date": quote["date"] if quote else None,
        "price_source": quote["source"] if quote else None,
        "triggered_now": triggered,
    }


@router.delete("/alerts/{alert_id}")
async def delete_price_alert(
    alert_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    active_db = forecasting_service._get_db(db)
    uid = str(current_user.id)
    res = await active_db["price_alerts"].delete_one({"id": alert_id, "user_id": uid})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Price alert not found")
    return {"status": "deleted", "id": alert_id}
