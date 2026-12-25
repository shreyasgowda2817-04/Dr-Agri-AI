import hashlib
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import cloudinary
import cloudinary.uploader
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status

from app.api.dependencies import (
    RequireRole,
    get_current_admin,
    get_current_user,
    get_optional_current_user,
)
from app.core.config import settings
from app.core.database import get_mongo_db
from app.models.ad import (
    AdAnalyticsSummary,
    AdCampaignResponse,
    AdCampaignStatsResponse,
    AdCreateRequest,
    AdPlacement,
    AdPublicResponse,
    AdStatus,
    AdStatusUpdateRequest,
    AdUpdateRequest,
    MongoAdCampaign,
    MongoAdEvent,
)
from app.models.mongo_models import UserRole
from app.models.user import UserResponse
from app.services.subscription_service import is_user_premium

router = APIRouter()

VALID_PLACEMENTS = {p.value for p in AdPlacement}
ACTIVE_SERVING_STATUSES = {AdStatus.APPROVED.value, AdStatus.ACTIVE.value}
ALLOWED_ADMIN_STATUSES = {s.value for s in AdStatus}


def _safe_dt(val: Any) -> Optional[datetime]:
    if val is None:
        return None
    if isinstance(val, datetime):
        return val.replace(tzinfo=timezone.utc) if val.tzinfo is None else val.astimezone(timezone.utc)
    if isinstance(val, str):
        try:
            parsed = datetime.fromisoformat(val.replace("Z", "+00:00"))
            return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed.astimezone(timezone.utc)
        except Exception:
            return None
    return None


def _clean_tags(items: Optional[List[str]]) -> List[str]:
    if not items:
        return []
    seen = set()
    out = []
    for raw in items:
        val = str(raw or "").strip()
        if not val:
            continue
        low = val.lower()
        if low not in seen:
            seen.add(low)
            out.append(val)
    return out


def _validate_safe_url(raw_url: str, field_name: str, allow_internal_route: bool = False) -> str:
    cleaned = str(raw_url or "").strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail=f"{field_name} is required.")
    low = cleaned.lower()
    if low.startswith("javascript:") or low.startswith("data:") or low.startswith("vbscript:"):
        raise HTTPException(status_code=400, detail=f"Invalid URL scheme in {field_name}.")
    if low.startswith("http://") or low.startswith("https://"):
        return cleaned
    if allow_internal_route and cleaned.startswith("/") and not cleaned.startswith("//"):
        return cleaned
    if cleaned.startswith("/uploads/"):
        return cleaned
    raise HTTPException(
        status_code=400,
        detail=f"{field_name} must use http://, https://, or a valid internal platform path.",
    )


def _get_client_hash(request: Request, user_id: Optional[str] = None) -> str:
    ip = request.client.host if request.client else "127.0.0.1"
    ua = request.headers.get("user-agent", "")
    raw = f"{ip}:{ua}:{user_id or ''}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _format_campaign_response(ad: Dict[str, Any], adv_user: Optional[Dict[str, Any]] = None) -> AdCampaignResponse:
    impressions = int(ad.get("impressions_count") or 0)
    clicks = int(ad.get("clicks_count") or 0)
    ctr = round((clicks / impressions * 100), 2) if impressions > 0 else 0.0
    return AdCampaignResponse(
        id=ad["id"],
        advertiser_id=ad["advertiser_id"],
        advertiser_name=ad.get("advertiser_name", "Advertiser"),
        advertiser_email=ad.get("advertiser_email"),
        title=ad["title"],
        description=ad["description"],
        image_url=ad["image_url"],
        destination_url=ad["destination_url"],
        call_to_action=ad.get("call_to_action", "Learn More"),
        placement=ad.get("placement", AdPlacement.ALL.value),
        category=ad.get("category", "General"),
        target_crops=list(ad.get("target_crops") or []),
        target_states=list(ad.get("target_states") or []),
        budget_inr=float(ad.get("budget_inr") or 0.0),
        spent_inr=round(float(ad.get("spent_inr") or 0.0), 2),
        daily_cap_inr=float(ad["daily_cap_inr"]) if ad.get("daily_cap_inr") is not None else None,
        cpm_rate=float(ad.get("cpm_rate") or 20.0),
        cpc_rate=float(ad.get("cpc_rate") or 2.0),
        start_date=ad["start_date"],
        end_date=ad["end_date"],
        status=ad.get("status", AdStatus.PENDING.value),
        rejection_reason=ad.get("rejection_reason"),
        impressions_count=impressions,
        clicks_count=clicks,
        ctr_percent=ctr,
        created_at=ad.get("created_at", datetime.now(timezone.utc)),
        advertiser_active=(adv_user.get("is_active") is not False) if adv_user else None,
        advertiser_verified=(adv_user.get("is_verified") is not False) if adv_user else None,
    )


async def _get_today_spend_for_ad(db, ad_id: str, now_dt: datetime) -> float:
    try:
        start_of_day = now_dt.replace(hour=0, minute=0, second=0, microsecond=0)
        events = await db["ad_events"].find(
            {"ad_id": ad_id, "timestamp": {"$gte": start_of_day}}
        ).to_list(length=5000)
        if not isinstance(events, list):
            return 0.0
        total = 0.0
        for ev in events:
            if not isinstance(ev, dict):
                continue
            ev_dt = _safe_dt(ev.get("timestamp"))
            if ev_dt and ev_dt < start_of_day:
                continue
            if ev.get("cost_inr") is not None:
                total += float(ev.get("cost_inr") or 0.0)
            elif ev.get("event_type") == "click":
                total += 2.0
            elif ev.get("event_type") == "impression":
                total += 0.02
        return round(total, 4)
    except Exception:
        return 0.0


# ─── Public Farmer-Facing Ad Delivery ───────────────────────────────────────

@router.get("/public", response_model=List[AdPublicResponse])
async def get_eligible_ads(
    placement: Optional[str] = Query("all", description="Placement filter: dashboard, marketplace, prices, pdp, all"),
    crop: Optional[str] = Query(None, description="Optional contextual crop name"),
    state: Optional[str] = Query(None, description="Optional contextual state name"),
    limit: int = Query(6, ge=1, le=10),
    current_user: Optional[UserResponse] = Depends(get_optional_current_user),
    db=Depends(get_mongo_db),
):
    """
    Returns verified active advertisements for farmers with optional crop/region relevance ranking.
    ENFORCES PREMIUM AD-FREE GUARANTEE: If caller has an active premium subscription,
    returns empty list immediately. No ads served, zero bandwidth, zero impressions.
    """
    if current_user:
        try:
            if await is_user_premium(db, current_user.id):
                return []
        except Exception:
            pass

    now = datetime.now(timezone.utc)
    query: Dict[str, Any] = {
        "status": {"$in": list(ACTIVE_SERVING_STATUSES)},
        "start_date": {"$lte": now},
        "end_date": {"$gte": now},
        "$expr": {"$lt": ["$spent_inr", "$budget_inr"]},
    }

    if placement and placement != "all":
        query["placement"] = {"$in": [placement, "all"]}

    try:
        cursor = db["ads"].find(query).limit(50)
        ads = await cursor.to_list(length=50)
    except Exception:
        # Section 15: Advertising outage must never block farmer reports or core dashboard
        return []

    if not isinstance(ads, list):
        return []

    # Gather optional farmer crop & region context cleanly without blocking
    farmer_crops: List[str] = []
    if crop:
        farmer_crops.append(crop.strip().lower())
    farmer_state = (state or "").strip().lower()

    if current_user:
        loc_val = str(getattr(current_user, "location", "") or "").strip().lower()
        if not farmer_state and loc_val:
            farmer_state = loc_val
        try:
            crop_docs = await db["crops"].find({"user_id": str(current_user.id)}).to_list(length=50)
            if isinstance(crop_docs, list):
                for cdoc in crop_docs:
                    cname = str(cdoc.get("crop_name") or cdoc.get("name") or "").strip().lower()
                    if cname and cname not in farmer_crops:
                        farmer_crops.append(cname)
        except Exception:
            pass

    scored_candidates: List[tuple[float, AdPublicResponse]] = []
    user_cache: Dict[str, Optional[Dict[str, Any]]] = {}

    for ad in ads:
        if not isinstance(ad, dict):
            continue
        if ad.get("status") not in ACTIVE_SERVING_STATUSES:
            continue
        s_dt = _safe_dt(ad.get("start_date"))
        e_dt = _safe_dt(ad.get("end_date"))
        if s_dt and s_dt > now:
            continue
        if e_dt and e_dt < now:
            continue

        budget = float(ad.get("budget_inr") or 0.0)
        spent = float(ad.get("spent_inr") or 0.0)
        if budget <= 0 or spent >= budget:
            continue

        ad_place = str(ad.get("placement") or "all")
        if placement and placement != "all" and ad_place not in {placement, "all"}:
            continue

        adv_id = str(ad.get("advertiser_id") or "")
        if adv_id:
            if adv_id not in user_cache:
                user_cache[adv_id] = await db["users"].find_one({"id": adv_id})
            adv_user = user_cache[adv_id]
            if adv_user and (adv_user.get("is_active") is False or adv_user.get("is_verified") is False):
                continue

        daily_cap = ad.get("daily_cap_inr")
        if daily_cap is not None and float(daily_cap) > 0:
            today_spent = await _get_today_spend_for_ad(db, ad["id"], now)
            if today_spent >= float(daily_cap):
                continue

        t_crops = [str(c).strip() for c in (ad.get("target_crops") or []) if str(c).strip()]
        t_states = [str(s).strip() for s in (ad.get("target_states") or []) if str(s).strip()]

        # Respect explicit state targeting when farmer location context exists
        matched_state = None
        if t_states:
            lower_states = [s.lower() for s in t_states]
            if "all" not in lower_states and "all india" not in lower_states and farmer_state:
                hit_states = [s for s in t_states if s.lower() in farmer_state or farmer_state in s.lower()]
                if not hit_states:
                    continue
                matched_state = hit_states[0]

        matched_crop = None
        if t_crops and farmer_crops:
            for tc in t_crops:
                tl = tc.lower()
                if any(tl in fc or fc in tl for fc in farmer_crops):
                    matched_crop = tc
                    break

        score = 0.0
        reasons: List[str] = []
        if matched_crop:
            score += 50.0
            reasons.append(f"Relevant to crop: {matched_crop}")
        elif t_crops:
            score += 5.0
        else:
            score += 15.0

        if matched_state:
            score += 30.0
            reasons.append(f"Region: {matched_state}")

        if placement and placement != "all" and ad_place == placement:
            score += 15.0

        # Fair rotation tie-breaker favoring newer / lower-impression active campaigns
        impr = int(ad.get("impressions_count") or 0)
        score += round(10.0 / (1.0 + impr / 100.0), 3)

        match_reason = " • ".join(reasons) if reasons else "Verified agricultural partner"

        scored_candidates.append(
            (
                score,
                AdPublicResponse(
                    id=ad["id"],
                    title=ad["title"],
                    description=ad["description"],
                    image_url=ad["image_url"],
                    destination_url=ad["destination_url"],
                    call_to_action=ad.get("call_to_action", "Learn More"),
                    advertiser_name=ad.get("advertiser_name", "Sponsored Partner"),
                    placement=ad_place,
                    category=ad.get("category", "General"),
                    target_crops=t_crops,
                    match_reason=match_reason,
                ),
            )
        )

    scored_candidates.sort(key=lambda pair: pair[0], reverse=True)
    return [item for _, item in scored_candidates[:limit]]


# ─── Analytics & Event Tracking (Anti-Fraud & Debounced) ─────────────────────

async def _validate_billable_ad(db, ad_id: str, current_user: Optional[UserResponse]) -> tuple[Optional[Dict[str, Any]], Optional[str]]:
    ad = await db["ads"].find_one({"id": ad_id})
    if not ad:
        raise HTTPException(status_code=404, detail="Ad campaign not found")
    if current_user and str(current_user.id) == str(ad.get("advertiser_id") or ""):
        return ad, "ignored_owner"
    if ad.get("status") not in ACTIVE_SERVING_STATUSES:
        return ad, "ignored_inactive"
    now = datetime.now(timezone.utc)
    s_dt = _safe_dt(ad.get("start_date"))
    e_dt = _safe_dt(ad.get("end_date"))
    if (s_dt and s_dt > now) or (e_dt and e_dt < now):
        return ad, "ignored_out_of_schedule"
    budget = float(ad.get("budget_inr") or 0.0)
    spent = float(ad.get("spent_inr") or 0.0)
    if budget <= 0 or spent >= budget:
        return ad, "ignored_budget_exhausted"
    daily_cap = ad.get("daily_cap_inr")
    if daily_cap is not None and float(daily_cap) > 0:
        if await _get_today_spend_for_ad(db, ad_id, now) >= float(daily_cap):
            return ad, "ignored_daily_cap"
    return ad, None


async def _notify_budget_exhausted(db, ad: Dict[str, Any]):
    try:
        from app.services.notification_service import send_notification
        adv_id = str(ad.get("advertiser_id") or "")
        if not adv_id:
            return
        await send_notification(
            db,
            adv_id,
            category="ads",
            title_key="ads.budget_exhausted.title",
            body_key="ads.budget_exhausted.body",
            params={"title": ad.get("title", "Campaign"), "budget": round(float(ad.get("budget_inr") or 0), 2)},
            priority="normal",
            entity_id=ad["id"],
            entity_type="ad_campaign",
            action_url="/advertiser",
            dedup_key=f"ad_budget_exhausted:{ad['id']}",
        )
    except Exception:
        pass


@router.post("/{ad_id}/impression")
async def track_ad_impression(
    ad_id: str,
    request: Request,
    placement: Optional[str] = Query(None),
    current_user: Optional[UserResponse] = Depends(get_optional_current_user),
    db=Depends(get_mongo_db),
):
    """
    Records an ad impression with debounce anti-fraud protection.
    Premium users, inactive campaigns, and campaign owners never trigger billable impressions.
    """
    if current_user and await is_user_premium(db, current_user.id):
        return {"status": "ignored_premium"}

    ad, skip_reason = await _validate_billable_ad(db, ad_id, current_user)
    if skip_reason:
        return {"status": skip_reason}

    client_hash = _get_client_hash(request, str(current_user.id) if current_user else None)
    now = datetime.now(timezone.utc)

    # Debounce: check if same client triggered impression within 15 seconds
    cutoff = now - timedelta(seconds=15)
    existing = await db["ad_events"].find_one({
        "ad_id": ad_id,
        "event_type": "impression",
        "client_hash": client_hash,
        "timestamp": {"$gte": cutoff},
    })
    if existing:
        return {"status": "debounced"}

    cpm_rate = float(ad.get("cpm_rate") or 20.0)
    budget = float(ad.get("budget_inr") or 0.0)
    prev_spent = float(ad.get("spent_inr") or 0.0)
    cost_per_impression = round(cpm_rate / 1000.0, 4)
    new_spent = min(budget, round(prev_spent + cost_per_impression, 4))
    new_status = AdStatus.EXPIRED.value if new_spent >= budget else ad.get("status")

    await db["ads"].update_one(
        {"id": ad_id},
        {
            "$inc": {"impressions_count": 1},
            "$set": {"spent_inr": new_spent, "status": new_status, "updated_at": now},
        },
    )

    event = MongoAdEvent(
        ad_id=ad_id,
        event_type="impression",
        placement=placement if placement in VALID_PLACEMENTS else ad.get("placement"),
        user_id=str(current_user.id) if current_user else None,
        client_hash=client_hash,
        cost_inr=round(new_spent - prev_spent, 4),
        timestamp=now,
    )
    await db["ad_events"].insert_one(event.model_dump())

    if new_status == AdStatus.EXPIRED.value:
        await _notify_budget_exhausted(db, ad)

    return {"status": "recorded"}


@router.post("/{ad_id}/click")
async def track_ad_click(
    ad_id: str,
    request: Request,
    placement: Optional[str] = Query(None),
    current_user: Optional[UserResponse] = Depends(get_optional_current_user),
    db=Depends(get_mongo_db),
):
    """
    Records an ad click and applies CPC rate up to remaining budget cap.
    Premium users, inactive campaigns, and campaign owners never trigger billable clicks.
    """
    if current_user and await is_user_premium(db, current_user.id):
        return {"status": "ignored_premium"}

    ad, skip_reason = await _validate_billable_ad(db, ad_id, current_user)
    if skip_reason:
        return {"status": skip_reason, "destination_url": ad.get("destination_url") if ad else None}

    client_hash = _get_client_hash(request, str(current_user.id) if current_user else None)
    now = datetime.now(timezone.utc)

    # Debounce duplicate rapid clicks
    cutoff = now - timedelta(seconds=10)
    existing = await db["ad_events"].find_one({
        "ad_id": ad_id,
        "event_type": "click",
        "client_hash": client_hash,
        "timestamp": {"$gte": cutoff},
    })
    if existing:
        return {"status": "debounced", "destination_url": ad.get("destination_url")}

    cpc_rate = float(ad.get("cpc_rate") or 2.0)
    budget = float(ad.get("budget_inr") or 0.0)
    prev_spent = float(ad.get("spent_inr") or 0.0)
    new_spent = min(budget, round(prev_spent + cpc_rate, 2))
    new_status = AdStatus.EXPIRED.value if new_spent >= budget else ad.get("status")

    await db["ads"].update_one(
        {"id": ad_id},
        {
            "$inc": {"clicks_count": 1},
            "$set": {"spent_inr": new_spent, "status": new_status, "updated_at": now},
        },
    )

    event = MongoAdEvent(
        ad_id=ad_id,
        event_type="click",
        placement=placement if placement in VALID_PLACEMENTS else ad.get("placement"),
        user_id=str(current_user.id) if current_user else None,
        client_hash=client_hash,
        cost_inr=round(new_spent - prev_spent, 2),
        timestamp=now,
    )
    await db["ad_events"].insert_one(event.model_dump())

    if new_status == AdStatus.EXPIRED.value:
        await _notify_budget_exhausted(db, ad)

    return {
        "status": "recorded",
        "destination_url": ad.get("destination_url"),
    }


# ─── Advertiser Portal Endpoints ───────────────────────────────────────────

get_current_advertiser = RequireRole([UserRole.ADVERTISER, UserRole.ADMIN, UserRole.SUPER_ADMIN])


@router.post("/upload-image")
async def upload_ad_creative(
    file: UploadFile = File(...),
    current_user: UserResponse = Depends(get_current_advertiser),
):
    """Uploads an ad banner/card creative image (JPG/PNG/WebP up to 5 MB) to Cloudinary or /uploads/ads."""
    allowed_types = {"image/jpeg", "image/jpg", "image/png", "image/webp"}
    ctype = (file.content_type or "").lower()
    if ctype not in allowed_types:
        raise HTTPException(status_code=400, detail="Only JPG, PNG, or WebP creative images are permitted.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded creative file is empty.")
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Creative image size must not exceed 5 MB.")

    # Basic magic-byte check to reject disguised non-image binaries
    is_jpeg = content[:3] == b"\xff\xd8\xff"
    is_png = content[:8] == b"\x89PNG\r\n\x1a\n"
    is_webp = content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    if not (is_jpeg or is_png or is_webp):
        raise HTTPException(status_code=400, detail="Invalid or corrupted image file content.")

    if settings.CLOUDINARY_CLOUD_NAME and settings.CLOUDINARY_API_KEY and settings.CLOUDINARY_API_SECRET:
        try:
            cloudinary.config(
                cloud_name=settings.CLOUDINARY_CLOUD_NAME,
                api_key=settings.CLOUDINARY_API_KEY,
                api_secret=settings.CLOUDINARY_API_SECRET,
                secure=True,
            )
            res = cloudinary.uploader.upload(content, folder="dr_agri_ads", resource_type="image")
            return {"url": res["secure_url"], "storage": "cloudinary"}
        except Exception:
            pass

    ext_map = {"image/png": "png", "image/webp": "webp", "image/jpeg": "jpg", "image/jpg": "jpg"}
    ext = ext_map.get(ctype, "jpg")
    os.makedirs(os.path.join("uploads", "ads"), exist_ok=True)
    fname = f"{uuid.uuid4().hex}.{ext}"
    fpath = os.path.join("uploads", "ads", fname)
    with open(fpath, "wb") as f:
        f.write(content)
    return {"url": f"/uploads/ads/{fname}", "storage": "local"}


@router.get("/my-campaigns", response_model=List[AdCampaignResponse])
async def get_my_campaigns(
    current_user: UserResponse = Depends(get_current_advertiser),
    db=Depends(get_mongo_db),
):
    """Returns campaigns owned by the authenticated advertiser."""
    cursor = db["ads"].find({"advertiser_id": str(current_user.id)}).sort("created_at", -1)
    campaigns = await cursor.to_list(length=100)
    return [_format_campaign_response(c) for c in campaigns]


@router.post("/campaigns", response_model=AdCampaignResponse)
async def create_ad_campaign(
    campaign_in: AdCreateRequest,
    current_user: UserResponse = Depends(get_current_advertiser),
    db=Depends(get_mongo_db),
):
    """
    Submits a new advertisement campaign.
    Campaigns remain in 'pending' status until verified and approved by an administrator.
    """
    if current_user.is_active is False:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Suspended advertiser accounts cannot create campaigns.")
    if campaign_in.end_date <= campaign_in.start_date:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Campaign end date must be after start date.",
        )

    if campaign_in.budget_inr < 50.0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Minimum campaign budget is ₹50 INR.",
        )

    if campaign_in.daily_cap_inr is not None and campaign_in.daily_cap_inr > campaign_in.budget_inr:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Daily budget cap cannot exceed total campaign budget.",
        )

    placement_val = campaign_in.placement if campaign_in.placement in VALID_PLACEMENTS else AdPlacement.ALL.value
    img_url = _validate_safe_url(campaign_in.image_url, "image_url", allow_internal_route=False)
    dest_url = _validate_safe_url(campaign_in.destination_url, "destination_url", allow_internal_route=True)

    new_campaign = MongoAdCampaign(
        advertiser_id=str(current_user.id),
        advertiser_name=current_user.name,
        advertiser_email=current_user.email,
        title=campaign_in.title.strip(),
        description=campaign_in.description.strip(),
        image_url=img_url,
        destination_url=dest_url,
        call_to_action=(campaign_in.call_to_action or "Learn More").strip(),
        placement=placement_val,
        category=(campaign_in.category or "General").strip(),
        target_crops=_clean_tags(campaign_in.target_crops),
        target_states=_clean_tags(campaign_in.target_states),
        budget_inr=round(float(campaign_in.budget_inr), 2),
        daily_cap_inr=round(float(campaign_in.daily_cap_inr), 2) if campaign_in.daily_cap_inr else None,
        start_date=campaign_in.start_date,
        end_date=campaign_in.end_date,
        status=AdStatus.PENDING.value,
    )

    doc = new_campaign.model_dump()
    await db["ads"].insert_one(doc)
    try:
        from app.services.notification_service import notify_admins
        await notify_admins(
            db,
            category="ads",
            title_key="ads.approval.title",
            body_key="ads.approval.body",
            params={"title": campaign_in.title},
            priority="normal",
            entity_id=doc.get("id"),
            entity_type="ad_campaign",
            action_url="/admin/ads",
            dedup_key=f"ad_pending:{doc.get('id')}",
        )
    except Exception:
        pass
    return _format_campaign_response(doc)


@router.put("/campaigns/{ad_id}", response_model=AdCampaignResponse)
async def update_my_campaign(
    ad_id: str,
    campaign_up: AdUpdateRequest,
    current_user: UserResponse = Depends(get_current_advertiser),
    db=Depends(get_mongo_db),
):
    """
    Allows campaign owner (or Admin) to update creative copy, targeting, budget, or schedule.
    Non-admin edits transition the campaign to 'pending' moderation review and clear rejection notes.
    """
    role_val = str(getattr(current_user.role, "value", current_user.role) or "").upper()
    is_admin = role_val in {"ADMIN", "SUPER_ADMIN"}

    campaign = await db["ads"].find_one({"id": ad_id})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    if not is_admin and str(campaign.get("advertiser_id") or "") != str(current_user.id):
        raise HTTPException(status_code=403, detail="You can only edit your own advertising campaigns.")

    updates: Dict[str, Any] = {}
    if campaign_up.title is not None:
        updates["title"] = campaign_up.title.strip()
    if campaign_up.description is not None:
        updates["description"] = campaign_up.description.strip()
    if campaign_up.image_url is not None:
        updates["image_url"] = _validate_safe_url(campaign_up.image_url, "image_url", allow_internal_route=False)
    if campaign_up.destination_url is not None:
        updates["destination_url"] = _validate_safe_url(campaign_up.destination_url, "destination_url", allow_internal_route=True)
    if campaign_up.call_to_action is not None:
        updates["call_to_action"] = campaign_up.call_to_action.strip() or "Learn More"
    if campaign_up.placement is not None:
        if campaign_up.placement not in VALID_PLACEMENTS:
            raise HTTPException(status_code=400, detail=f"Placement must be one of {sorted(VALID_PLACEMENTS)}")
        updates["placement"] = campaign_up.placement
    if campaign_up.category is not None:
        updates["category"] = campaign_up.category.strip() or "General"
    if campaign_up.target_crops is not None:
        updates["target_crops"] = _clean_tags(campaign_up.target_crops)
    if campaign_up.target_states is not None:
        updates["target_states"] = _clean_tags(campaign_up.target_states)

    spent_already = float(campaign.get("spent_inr") or 0.0)
    new_budget = float(campaign_up.budget_inr) if campaign_up.budget_inr is not None else float(campaign.get("budget_inr") or 0.0)
    if campaign_up.budget_inr is not None:
        if new_budget < 50.0:
            raise HTTPException(status_code=400, detail="Minimum campaign budget is ₹50 INR.")
        if new_budget < spent_already:
            raise HTTPException(status_code=400, detail=f"Budget cannot be lower than already spent amount (₹{spent_already:.2f}).")
        updates["budget_inr"] = round(new_budget, 2)

    if campaign_up.daily_cap_inr is not None:
        cap = float(campaign_up.daily_cap_inr)
        if cap == 0.0:
            updates["daily_cap_inr"] = None
        elif cap > new_budget:
            raise HTTPException(status_code=400, detail="Daily cap cannot exceed total campaign budget.")
        else:
            updates["daily_cap_inr"] = round(cap, 2)

    eff_start = _safe_dt(campaign_up.start_date or campaign.get("start_date"))
    eff_end = _safe_dt(campaign_up.end_date or campaign.get("end_date"))
    if eff_start and eff_end and eff_end <= eff_start:
        raise HTTPException(status_code=400, detail="Campaign end date must be after start date.")
    if campaign_up.start_date is not None:
        updates["start_date"] = campaign_up.start_date
    if campaign_up.end_date is not None:
        updates["end_date"] = campaign_up.end_date

    if not updates:
        return _format_campaign_response(campaign)

    now = datetime.now(timezone.utc)
    updates["updated_at"] = now
    if not is_admin:
        updates["status"] = AdStatus.PENDING.value
        updates["rejection_reason"] = None
    elif campaign.get("status") == AdStatus.EXPIRED.value and new_budget > spent_already:
        updates["status"] = AdStatus.ACTIVE.value

    await db["ads"].update_one({"id": ad_id}, {"$set": updates})
    merged = {**campaign, **updates}

    if not is_admin:
        try:
            from app.services.notification_service import notify_admins
            await notify_admins(
                db,
                category="ads",
                title_key="ads.approval.title",
                body_key="ads.approval.body",
                params={"title": merged.get("title", "Campaign")},
                priority="normal",
                entity_id=ad_id,
                entity_type="ad_campaign",
                action_url="/admin/ads",
                dedup_key=f"ad_edit:{ad_id}:{now.isoformat()}",
            )
        except Exception:
            pass

    return _format_campaign_response(merged)


@router.patch("/campaigns/{ad_id}/pause")
async def pause_my_campaign(
    ad_id: str,
    current_user: UserResponse = Depends(get_current_advertiser),
    db=Depends(get_mongo_db),
):
    """Allows advertiser to pause their active campaign."""
    campaign = await db["ads"].find_one({"id": ad_id, "advertiser_id": str(current_user.id)})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    await db["ads"].update_one(
        {"id": ad_id},
        {"$set": {"status": AdStatus.PAUSED.value, "updated_at": datetime.now(timezone.utc)}},
    )
    return {"message": "Campaign paused successfully", "status": AdStatus.PAUSED.value}


@router.patch("/campaigns/{ad_id}/resume")
async def resume_my_campaign(
    ad_id: str,
    current_user: UserResponse = Depends(get_current_advertiser),
    db=Depends(get_mongo_db),
):
    """Allows advertiser to resume a previously approved, paused campaign."""
    campaign = await db["ads"].find_one({"id": ad_id, "advertiser_id": str(current_user.id)})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    if campaign.get("status") != AdStatus.PAUSED.value:
        raise HTTPException(
            status_code=400,
            detail="Only paused campaigns can be resumed. Pending or rejected campaigns require administrator approval.",
        )

    await db["ads"].update_one(
        {"id": ad_id},
        {"$set": {"status": AdStatus.ACTIVE.value, "updated_at": datetime.now(timezone.utc)}},
    )
    return {"message": "Campaign resumed successfully", "status": AdStatus.ACTIVE.value}


@router.delete("/campaigns/{ad_id}")
async def delete_my_campaign(
    ad_id: str,
    current_user: UserResponse = Depends(get_current_advertiser),
    db=Depends(get_mongo_db),
):
    """Allows advertiser (or Admin) to remove a campaign."""
    role_val = str(getattr(current_user.role, "value", current_user.role) or "").upper()
    is_admin = role_val in {"ADMIN", "SUPER_ADMIN"}
    query = {"id": ad_id} if is_admin else {"id": ad_id, "advertiser_id": str(current_user.id)}
    campaign = await db["ads"].find_one(query)
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    await db["ads"].delete_one({"id": ad_id})
    return {"message": "Campaign deleted successfully"}


async def _compute_campaign_stats(db, campaign: Dict[str, Any]) -> AdCampaignStatsResponse:
    ad_id = campaign["id"]
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=14)
    start_of_today = now.replace(hour=0, minute=0, second=0, microsecond=0)

    try:
        events = await db["ad_events"].find(
            {"ad_id": ad_id, "timestamp": {"$gte": cutoff}}
        ).to_list(length=5000)
        if not isinstance(events, list):
            events = []
    except Exception:
        events = []

    daily_map: Dict[str, Dict[str, Any]] = {}
    placement_map: Dict[str, Dict[str, int]] = {}
    today_spent = 0.0

    for ev in events:
        if not isinstance(ev, dict):
            continue
        ts = _safe_dt(ev.get("timestamp")) or now
        day_key = ts.strftime("%Y-%m-%d")
        bucket = daily_map.setdefault(day_key, {"date": day_key, "impressions": 0, "clicks": 0, "spent_inr": 0.0})

        ev_type = ev.get("event_type")
        ev_cost = float(ev.get("cost_inr")) if ev.get("cost_inr") is not None else (2.0 if ev_type == "click" else 0.02)

        if ev_type == "impression":
            bucket["impressions"] += 1
        elif ev_type == "click":
            bucket["clicks"] += 1
        bucket["spent_inr"] = round(bucket["spent_inr"] + ev_cost, 2)

        if ts >= start_of_today:
            today_spent = round(today_spent + ev_cost, 2)

        pl = str(ev.get("placement") or campaign.get("placement") or "all")
        p_bucket = placement_map.setdefault(pl, {"placement": pl, "impressions": 0, "clicks": 0})
        if ev_type == "impression":
            p_bucket["impressions"] += 1
        elif ev_type == "click":
            p_bucket["clicks"] += 1

    daily_series = [daily_map[k] for k in sorted(daily_map.keys())]
    placement_breakdown = sorted(placement_map.values(), key=lambda x: x["impressions"], reverse=True)

    impr = int(campaign.get("impressions_count") or 0)
    clicks = int(campaign.get("clicks_count") or 0)
    ctr = round((clicks / impr * 100), 2) if impr > 0 else 0.0
    budget = float(campaign.get("budget_inr") or 0.0)
    spent = round(float(campaign.get("spent_inr") or 0.0), 2)

    return AdCampaignStatsResponse(
        ad_id=ad_id,
        title=campaign.get("title", "Campaign"),
        status=campaign.get("status", AdStatus.PENDING.value),
        impressions_count=impr,
        clicks_count=clicks,
        ctr_percent=ctr,
        spent_inr=spent,
        budget_inr=budget,
        remaining_budget_inr=round(max(0.0, budget - spent), 2),
        daily_cap_inr=float(campaign["daily_cap_inr"]) if campaign.get("daily_cap_inr") is not None else None,
        today_spent_inr=today_spent,
        daily_series=daily_series,
        placement_breakdown=placement_breakdown,
    )


@router.get("/campaigns/{ad_id}/stats", response_model=AdCampaignStatsResponse)
async def get_my_campaign_stats(
    ad_id: str,
    current_user: UserResponse = Depends(get_current_advertiser),
    db=Depends(get_mongo_db),
):
    role_val = str(getattr(current_user.role, "value", current_user.role) or "").upper()
    is_admin = role_val in {"ADMIN", "SUPER_ADMIN"}
    campaign = await db["ads"].find_one({"id": ad_id})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    if not is_admin and str(campaign.get("advertiser_id") or "") != str(current_user.id):
        raise HTTPException(status_code=403, detail="Access denied for this campaign telemetry.")
    return await _compute_campaign_stats(db, campaign)


# ─── Admin Moderation & Platform Analytics ───────────────────────────────────

@router.get("/admin/all", response_model=List[AdCampaignResponse])
async def admin_get_all_campaigns(
    status_filter: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    admin_user: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin endpoint to inspect all platform advertising campaigns."""
    query: Dict[str, Any] = {}
    if status_filter and status_filter != "all":
        query["status"] = status_filter
    if search:
        query["$or"] = [
            {"title": {"$regex": search, "$options": "i"}},
            {"advertiser_name": {"$regex": search, "$options": "i"}},
            {"description": {"$regex": search, "$options": "i"}},
        ]

    cursor = db["ads"].find(query).sort("created_at", -1)
    campaigns = await cursor.to_list(length=200)

    user_cache: Dict[str, Optional[Dict[str, Any]]] = {}
    results = []
    for c in campaigns:
        adv_id = str(c.get("advertiser_id") or "")
        if adv_id and adv_id not in user_cache:
            try:
                user_cache[adv_id] = await db["users"].find_one({"id": adv_id})
            except Exception:
                user_cache[adv_id] = None
        results.append(_format_campaign_response(c, user_cache.get(adv_id)))
    return results


@router.get("/admin/analytics", response_model=AdAnalyticsSummary)
async def admin_get_ad_analytics(
    admin_user: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Platform-wide advertising analytics summary for Dr Agri AI."""
    cursor = db["ads"].find({})
    campaigns = await cursor.to_list(length=500)

    total_campaigns = len(campaigns)
    pending_count = sum(1 for c in campaigns if c.get("status") == AdStatus.PENDING.value)
    approved_count = sum(1 for c in campaigns if c.get("status") == AdStatus.APPROVED.value)
    active_count = sum(1 for c in campaigns if c.get("status") == AdStatus.ACTIVE.value)
    paused_count = sum(1 for c in campaigns if c.get("status") == AdStatus.PAUSED.value)
    rejected_count = sum(1 for c in campaigns if c.get("status") == AdStatus.REJECTED.value)
    expired_count = sum(1 for c in campaigns if c.get("status") == AdStatus.EXPIRED.value)

    total_impressions = sum(int(c.get("impressions_count") or 0) for c in campaigns)
    total_clicks = sum(int(c.get("clicks_count") or 0) for c in campaigns)
    total_budget = sum(float(c.get("budget_inr") or 0.0) for c in campaigns)
    total_spent = sum(float(c.get("spent_inr") or 0.0) for c in campaigns)

    avg_ctr = round((total_clicks / total_impressions * 100), 2) if total_impressions > 0 else 0.0

    return AdAnalyticsSummary(
        total_campaigns=total_campaigns,
        pending_count=pending_count,
        approved_count=approved_count,
        active_count=active_count,
        paused_count=paused_count,
        rejected_count=rejected_count,
        expired_count=expired_count,
        total_impressions=total_impressions,
        total_clicks=total_clicks,
        average_ctr_percent=avg_ctr,
        total_budget_inr=round(total_budget, 2),
        total_spent_inr=round(total_spent, 2),
    )


@router.get("/admin/{ad_id}/stats", response_model=AdCampaignStatsResponse)
async def admin_get_campaign_stats(
    ad_id: str,
    admin_user: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    campaign = await db["ads"].find_one({"id": ad_id})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    return await _compute_campaign_stats(db, campaign)


@router.patch("/admin/{ad_id}/status")
async def admin_update_ad_status(
    ad_id: str,
    update: AdStatusUpdateRequest,
    admin_user: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """
    Admin control to Approve (set active), Reject (with feedback), Pause, or Resume ads.
    """
    next_status = str(update.status or "").strip().lower()
    if next_status not in ALLOWED_ADMIN_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid ad status. Allowed: {sorted(ALLOWED_ADMIN_STATUSES)}")

    campaign = await db["ads"].find_one({"id": ad_id})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    if next_status == AdStatus.REJECTED.value and not (update.rejection_reason and update.rejection_reason.strip()):
        raise HTTPException(status_code=400, detail="Provide a rejection reason when rejecting a campaign.")

    now = datetime.now(timezone.utc)
    update_doc: Dict[str, Any] = {
        "status": next_status,
        "updated_at": now,
    }
    if next_status == AdStatus.ACTIVE.value:
        update_doc["rejection_reason"] = None
    elif update.rejection_reason is not None:
        update_doc["rejection_reason"] = update.rejection_reason.strip()

    await db["ads"].update_one({"id": ad_id}, {"$set": update_doc})

    try:
        from app.api.routes.admin import record_admin_audit
        await record_admin_audit(
            db,
            admin_user,
            action=f"AD_STATUS_{next_status.upper()}",
            target_type="ad_campaign",
            target_id=ad_id,
            details={"rejection_reason": update_doc.get("rejection_reason")},
        )
    except Exception:
        pass

    adv_id = str(campaign.get("advertiser_id") or "")
    if adv_id:
        try:
            from app.services.notification_service import send_notification
            reason_suffix = f" Reason: {update_doc['rejection_reason']}" if update_doc.get("rejection_reason") else ""
            await send_notification(
                db,
                adv_id,
                category="ads",
                title_key="ads.status.title",
                body_key="ads.status.body",
                params={"title": campaign.get("title", "Campaign"), "status": next_status, "reason_suffix": reason_suffix},
                priority="high" if next_status == AdStatus.REJECTED.value else "normal",
                entity_id=ad_id,
                entity_type="ad_campaign",
                action_url="/advertiser",
                dedup_key=f"ad_status:{ad_id}:{next_status}:{now.isoformat()}",
            )
        except Exception:
            pass

    return {
        "message": f"Campaign status updated to {next_status}",
        "ad_id": ad_id,
        "status": next_status,
    }
