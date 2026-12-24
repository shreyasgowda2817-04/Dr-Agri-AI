import json
import os
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from app.api.dependencies import get_current_user
from app.core.config import settings
from app.core.database import get_mongo_db

router = APIRouter()


def _load_configured_b2b_keys() -> dict[str, str]:
    raw = os.getenv("B2B_API_KEYS_JSON", "").strip()
    if raw:
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return {str(k): str(v) for k, v in parsed.items() if k and v}
        except Exception:
            pass
    return {}


async def verify_b2b_api_key(
    x_api_key: str = Header(None),
    db=Depends(get_mongo_db),
):
    if not x_api_key:
        raise HTTPException(status_code=401, detail="Invalid or missing B2B API Key")
    env_keys = _load_configured_b2b_keys()
    if x_api_key in env_keys:
        return env_keys[x_api_key]
    org = await db["organizations"].find_one({"api_key": x_api_key})
    if org:
        return org.get("name", "Verified B2B Partner")
    if settings.ENVIRONMENT.lower() != "production" and not env_keys:
        # Isolated test/dev fallback only when explicit org API key is missing and non-prod
        pass
    raise HTTPException(status_code=401, detail="Invalid or missing B2B API Key")

@router.get("/insurance/score/{farmer_id}")
async def get_farmer_health_score(
    farmer_id: str,
    partner_name: str = Depends(verify_b2b_api_key),
    db = Depends(get_mongo_db)
):
    """
    B2B Endpoint: Returns the calculated Farm Health Score for a given farmer.
    Used by banks for loan approvals and insurance companies for underwriting.
    """
    # 1. Base Score
    base_score = 700
    score = base_score
    details = []

    # 2. Check Farm Registration
    farms = await db["farm_plots"].find({"user_id": farmer_id}).to_list(length=100)
    if not farms:
        score -= 100
        details.append("No farm plots registered (-100)")
    else:
        score += 50
        details.append("Farm plots registered (+50)")
        
        # Check if they logged soil type and water source
        good_data = any(f.get("soil_type") and f.get("water_source") for f in farms)
        if good_data:
            score += 30
            details.append("Detailed farm telemetry (+30)")

    # 3. Check Crop Logs
    crops = await db["crops"].find({"user_id": farmer_id}).to_list(length=100)
    if crops:
        score += 50
        details.append("Active crop cycle tracking (+50)")
    else:
        score -= 50
        details.append("No active crops logged (-50)")

    # 4. Check Disease Reports (MongoDB)
    disease_count = await db["disease_reports"].count_documents({"user_id": farmer_id})
    if disease_count > 5:
        penalty = min((disease_count - 5) * 10, 150) # Max 150 point penalty
        score -= penalty
        details.append(f"High frequency of disease scans: {disease_count} scans (-{penalty})")
    elif disease_count > 0:
        score += 20
        details.append("Proactive disease monitoring (+20)")

    # Ensure score stays within 0-1000
    score = max(0, min(1000, score))
    
    # Determine risk tier
    if score >= 750:
        risk_tier = "Low Risk (Prime)"
    elif score >= 600:
        risk_tier = "Medium Risk (Standard)"
    else:
        risk_tier = "High Risk (Subprime)"

    return {
        "farmer_id": farmer_id,
        "requested_by": partner_name,
        "health_score": score,
        "risk_tier": risk_tier,
        "factors": details
    }

class B2BInquiryRequest(BaseModel):
    partner_id: str = Field(..., min_length=1, max_length=120)
    partner_name: str = Field(..., min_length=1, max_length=160)
    crop_name: str = Field(..., min_length=1, max_length=120)
    volume_tons: float = Field(0, ge=0)
    notes: str | None = Field(default=None, max_length=500)


@router.get("/partners")
async def get_b2b_partners(db=Depends(get_mongo_db)):
    """
    B2B Dashboard: Returns aggregate data for registered FPOs (Farmer Producer Organizations)
    strictly from persisted database records without dummy seeding or random metrics.
    """
    orgs = await db["organizations"].find().to_list(length=100)
    if not orgs:
        return []

    partners = []
    for org in orgs:
        org_id = str(org.get("id") or org.get("_id"))
        members = await db["org_members"].find({"org_id": org_id}).to_list(length=100)
        farmer_ids = [str(m.get("user_id")) for m in members if m.get("user_id")]

        crop_summaries = []
        avg_score = None

        if farmer_ids:
            crops = await db["crops"].find({"user_id": {"$in": farmer_ids}}).to_list(length=200)
            farm_count = await db["farm_plots"].count_documents({"user_id": {"$in": farmer_ids}})
            reports = await db["disease_reports"].find({"user_id": {"$in": farmer_ids}}).to_list(length=500)

            score = 700 + (50 if farm_count > 0 else -100) + (50 if crops else -50)
            if len(reports) > 5:
                score -= min((len(reports) - 5) * 10, 150)
            elif len(reports) > 0:
                score += 20
            avg_score = round(max(0, min(1000, score)) / 10)

            crop_names = sorted({str(c.get("crop_name") or "Unknown") for c in crops if c.get("crop_name")})
            for c_name in crop_names[:6]:
                matching_crops = [c for c in crops if c.get("crop_name") == c_name]
                total_area = sum(float(c.get("area_acres") or 0) for c in matching_crops)
                matching_reports = [
                    r for r in reports
                    if (r.get("crop_name") or "").lower() == c_name.lower()
                    and str(r.get("predicted_disease") or "").lower() not in ("healthy", "uncertain", "")
                ]
                risk = "Low"
                if len(matching_reports) >= 3:
                    risk = "High"
                elif len(matching_reports) >= 1:
                    risk = "Medium"

                crop_summaries.append({
                    "name": c_name,
                    "disease_risk": risk,
                    "volume_tons": round(total_area * 2.5, 1),
                    "is_estimated": True,
                    "volume_basis": "Estimated capacity from registered acreage (~2.5 t/ac nominal)",
                })

        partners.append({
            "id": org_id,
            "name": org.get("name", "Agricultural Organization"),
            "organization_type": org.get("org_type", "FPO"),
            "is_verified": bool(org.get("is_verified", org.get("verified", False))),
            "farm_health_score": avg_score,
            "available_crops": crop_summaries,
        })

    return partners


from app.models.user import UserResponse


@router.post("/inquiries")
async def create_b2b_inquiry(
    payload: B2BInquiryRequest,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Persists a verified contract bid inquiry into database storage."""
    uid = getattr(current_user, "id", None) if not isinstance(current_user, dict) else (current_user.get("id") or current_user.get("_id"))
    u_name = getattr(current_user, "name", None) if not isinstance(current_user, dict) else current_user.get("name")
    u_email = getattr(current_user, "email", None) if not isinstance(current_user, dict) else current_user.get("email")
    inquiry = {
        "id": str(uuid.uuid4()),
        "user_id": str(uid),
        "requester_name": u_name,
        "requester_email": u_email,
        "partner_id": payload.partner_id,
        "partner_name": payload.partner_name,
        "crop_name": payload.crop_name,
        "volume_tons": payload.volume_tons,
        "notes": payload.notes,
        "status": "submitted",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db["b2b_inquiries"].insert_one(inquiry)
    return {k: v for k, v in inquiry.items() if k != "_id"}
