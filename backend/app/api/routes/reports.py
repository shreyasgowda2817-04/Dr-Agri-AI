import re
import uuid
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from bson import ObjectId
from bson.errors import InvalidId

from app.core.database import get_mongo_db
from app.models.user import UserResponse
from app.models.report import DiseaseReportResponse
from app.api.dependencies import get_current_user

router = APIRouter()


# ── Schemas for Recovery Tracking & Expert Consultation ───────────────────────

class TimelineEventCreate(BaseModel):
    event_type: str = Field(..., description="treatment_applied, foliar_spray, field_inspection, note, followup_scan")
    title: str = Field(..., min_length=2, max_length=100)
    notes: Optional[str] = None
    recovery_status: Optional[str] = Field(None, description="improving, stable, worsening, resolved")
    treatment_name: Optional[str] = None
    cost: Optional[float] = None
    image_url: Optional[str] = None


class ExpertReviewRequest(BaseModel):
    notes: Optional[str] = None
    urgency: Optional[str] = "Normal"  # Normal, High, Critical


class ShareConsentRequest(BaseModel):
    is_public: bool = True
    include_location: bool = False


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/history")
async def get_user_reports(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    crop: Optional[str] = Query(None),
    diagnostic_status: Optional[str] = Query(None),
    paginated: bool = Query(False),
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """
    Fetch scan reports for the authenticated user, ordered by most recent first.
    Enforces strict user ownership. Supports optional pagination.
    """
    user_id_str = str(current_user.id)
    query: Dict[str, Any] = {"user_id": user_id_str}
    
    if isinstance(crop, str) and crop.strip():
        query["crop_name"] = {"$regex": crop.strip(), "$options": "i"}
    if isinstance(diagnostic_status, str) and diagnostic_status.strip():
        query["diagnostic_status"] = diagnostic_status.strip()

    is_paginated = bool(paginated) if isinstance(paginated, bool) else False
    page_num = int(page) if isinstance(page, int) and page >= 1 else 1
    limit_num = int(limit) if isinstance(limit, int) and 1 <= limit <= 100 else 20

    total = await db["disease_reports"].count_documents(query)
    skip = (page_num - 1) * limit_num
    cursor = db["disease_reports"].find(query).sort("created_at", -1).skip(skip).limit(limit_num)

    reports = await cursor.to_list(length=limit_num)
    valid_reports = []
    for report in reports:
        report["_id"] = str(report["_id"])
        report["id"] = report["_id"]
        try:
            valid_reports.append(DiseaseReportResponse(**report))
        except Exception as e:
            # Fallback mapping if legacy doc is missing required pydantic fields
            report["created_at"] = report.get("created_at") or datetime.now(timezone.utc)
            valid_reports.append(DiseaseReportResponse(**report))

    if is_paginated:
        total_pages = (total + limit_num - 1) // limit_num if total > 0 else 1
        return {
            "items": valid_reports,
            "total": total,
            "page": page_num,
            "limit": limit_num,
            "total_pages": total_pages
        }

    return valid_reports


@router.get("/regional-outbreaks")
async def get_regional_outbreaks(
    crop: Optional[str] = Query(None),
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """
    Aggregated anonymous regional disease outbreak monitor (Phase 11).
    Strips all farmer IDs, emails, plot names, and GPS coordinates, and rolls up
    single-farm clusters into a combined summary so individual farms cannot be identified.
    """
    match_stage: Dict[str, Any] = {
        "is_uncertain": {"$ne": True},
        "disease_name": {"$nin": ["healthy", "Healthy", "Uncertain", None, ""]},
    }
    if isinstance(crop, str) and crop.strip():
        match_stage["crop_name"] = {"$regex": crop.strip(), "$options": "i"}

    cursor = db["disease_reports"].find(match_stage).sort("created_at", -1).limit(500)
    docs = await cursor.to_list(length=500)

    buckets: Dict[str, Dict[str, Any]] = {}
    for d in docs:
        region_key = str(d.get("region") or d.get("district") or "Unspecified District").strip()
        disease_label = str(d.get("disease_name") or "Unknown").replace("___", " - ").replace("_", " ")
        user_key = str(d.get("user_id") or "")
        entry = buckets.setdefault(
            region_key,
            {"region": region_key, "farms": set(), "total_detections": 0, "diseases": {}},
        )
        if user_key:
            entry["farms"].add(user_key)
        entry["total_detections"] += 1
        entry["diseases"][disease_label] = entry["diseases"].get(disease_label, 0) + 1

    # k-anonymity guard: regions with < 2 distinct farmers are combined to protect farm privacy
    MIN_DISTINCT_FARMS = 2
    masked_combined: Dict[str, int] = {}
    masked_total = 0
    outbreaks = []

    for region_key, data in buckets.items():
        if len(data["farms"]) < MIN_DISTINCT_FARMS and region_key != "Unspecified District":
            masked_total += data["total_detections"]
            for dis, cnt in data["diseases"].items():
                masked_combined[dis] = masked_combined.get(dis, 0) + cnt
            continue
        sorted_diseases = sorted(data["diseases"].items(), key=lambda x: x[1], reverse=True)
        outbreaks.append({
            "region": region_key,
            "total_detections": data["total_detections"],
            "distinct_farms_threshold_met": len(data["farms"]) >= MIN_DISTINCT_FARMS,
            "top_diseases": [{"disease": dis, "count": cnt} for dis, cnt in sorted_diseases[:3]],
        })

    if masked_total > 0:
        sorted_masked = sorted(masked_combined.items(), key=lambda x: x[1], reverse=True)
        outbreaks.append({
            "region": "Combined Low-Density Districts (Privacy Masked)",
            "total_detections": masked_total,
            "distinct_farms_threshold_met": False,
            "top_diseases": [{"disease": dis, "count": cnt} for dis, cnt in sorted_masked[:3]],
        })

    return {
        "privacy_k_threshold": MIN_DISTINCT_FARMS,
        "regions": outbreaks,
    }


@router.get("/{report_id}", response_model=DiseaseReportResponse)
async def get_report_by_id(
    report_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """
    Fetch a specific disease report by ID.
    Enforces user ownership to prevent unauthorized cross-farmer access.
    """
    try:
        obj_id = ObjectId(report_id)
        report = await db["disease_reports"].find_one({
            "_id": obj_id,
            "user_id": str(current_user.id)
        })
    except InvalidId:
        # Fallback query by string id if stored that way
        report = await db["disease_reports"].find_one({
            "$or": [{"id": report_id}, {"report_id": report_id}, {"scan_id": report_id}],
            "user_id": str(current_user.id)
        })

    if not report:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Report not found or access denied."
        )

    report["_id"] = str(report["_id"])
    report["id"] = report["_id"]
    return DiseaseReportResponse(**report)


@router.post("/{report_id}/share")
async def update_report_share_consent(
    report_id: str,
    payload: ShareConsentRequest,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Explicit farmer consent toggle for creating or revoking a public report share link."""
    try:
        obj_id = ObjectId(report_id)
        filter_query = {"_id": obj_id, "user_id": str(current_user.id)}
    except InvalidId:
        filter_query = {"id": report_id, "user_id": str(current_user.id)}

    report = await db["disease_reports"].find_one(filter_query)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found or access denied.")

    share_token = report.get("share_token") or uuid.uuid4().hex[:16]
    await db["disease_reports"].update_one(
        filter_query,
        {
            "$set": {
                "is_public": bool(payload.is_public),
                "share_consent": bool(payload.is_public),
                "share_include_location": bool(payload.include_location),
                "share_token": share_token,
                "shared_at": datetime.now(timezone.utc) if payload.is_public else None,
            }
        }
    )
    return {
        "is_public": bool(payload.is_public),
        "share_token": share_token,
        "include_location": bool(payload.include_location),
    }


@router.get("/{report_id}/previous", response_model=Optional[DiseaseReportResponse])
async def get_previous_scan_for_comparison(
    report_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """
    Fetch a linked prior scan for recovery comparison ONLY when genuinely related:
    1. Explicit parent_report_id follow-up link (same owner), OR
    2. Matching farm_plot_id AND matching identified crop_name (never generic/unidentified crops).
    """
    try:
        obj_id = ObjectId(report_id)
        current_report = await db["disease_reports"].find_one({"_id": obj_id, "user_id": str(current_user.id)})
    except InvalidId:
        current_report = await db["disease_reports"].find_one({"id": report_id, "user_id": str(current_user.id)})

    if not current_report:
        raise HTTPException(status_code=404, detail="Report not found or access denied.")

    # 1. Explicit follow-up link
    parent_id = current_report.get("parent_report_id")
    if parent_id:
        try:
            parent_doc = await db["disease_reports"].find_one({"_id": ObjectId(parent_id), "user_id": str(current_user.id)})
        except InvalidId:
            parent_doc = await db["disease_reports"].find_one({"$or": [{"id": parent_id}, {"scan_id": parent_id}], "user_id": str(current_user.id)})
        if parent_doc and parent_doc.get("_id") != current_report.get("_id"):
            parent_doc["_id"] = str(parent_doc["_id"])
            parent_doc["id"] = parent_doc["_id"]
            return DiseaseReportResponse(**parent_doc)

    # 2. Strict same-plot AND same identified crop (never compare unrelated scans)
    generic_crops = {"", "unknown", "none", "unconfirmed", "unconfirmed crop", "unverified image", "crop plant (verification recommended)"}
    plot_id = current_report.get("farm_plot_id")
    crop_name = str(current_report.get("crop_name") or "").strip()
    if not plot_id or crop_name.lower() in generic_crops:
        return None

    prev_query: Dict[str, Any] = {
        "user_id": str(current_user.id),
        "_id": {"$ne": current_report["_id"]},
        "farm_plot_id": plot_id,
        "crop_name": {"$regex": f"^{re.escape(crop_name)}$", "$options": "i"},
        "created_at": {"$lt": current_report.get("created_at", datetime.now(timezone.utc))},
    }

    cursor = db["disease_reports"].find(prev_query).sort("created_at", -1).limit(1)
    prev_docs = await cursor.to_list(length=1)
    if not prev_docs:
        return None
    prev = prev_docs[0]
    prev["_id"] = str(prev["_id"])
    prev["id"] = prev["_id"]
    return DiseaseReportResponse(**prev)


@router.get("/public/{report_id}", response_model=DiseaseReportResponse)
async def get_public_report(
    report_id: str,
    token: Optional[str] = Query(None),
    db = Depends(get_mongo_db)
):
    """
    Fetch a public/shared report by ID ONLY when the farmer granted share consent.
    Sanitizes private owner internals before returning.
    """
    try:
        obj_id = ObjectId(report_id)
        report = await db["disease_reports"].find_one({"_id": obj_id})
    except InvalidId:
        report = await db["disease_reports"].find_one({
            "$or": [{"id": report_id}, {"report_id": report_id}, {"scan_id": report_id}]
        })

    if not report:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Public report not found or link has expired."
        )

    if not (report.get("is_public") or report.get("share_consent")):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This report is private and has not been shared by the owner."
        )

    if report.get("share_token") and token and token != report.get("share_token"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid share token for this report."
        )

    report["_id"] = str(report["_id"])
    report["id"] = report["_id"]
    # Mask owner id and private location unless consented
    report["user_id"] = "anonymous-shared"
    if not report.get("share_include_location"):
        report["farm_plot_id"] = None
        report["farm_plot_name"] = None
    return DiseaseReportResponse(**report)


@router.post("/{report_id}/timeline")
async def add_timeline_event(
    report_id: str,
    event: TimelineEventCreate,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """
    Appends a farmer action, treatment log, inspection, or follow-up note
    to the report's recovery timeline.
    """
    try:
        obj_id = ObjectId(report_id)
        filter_query = {"_id": obj_id, "user_id": str(current_user.id)}
    except InvalidId:
        filter_query = {"id": report_id, "user_id": str(current_user.id)}

    report = await db["disease_reports"].find_one(filter_query)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found or access denied.")

    new_timeline_item = {
        "timeline_id": f"tl-{uuid.uuid4().hex[:8]}",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "event_type": event.event_type,
        "title": event.title,
        "notes": event.notes,
        "recovery_status": event.recovery_status,
        "treatment_name": event.treatment_name,
        "cost": event.cost,
        "image_url": event.image_url,
        "recorded_by": current_user.name or "Farmer"
    }

    update_fields: Dict[str, Any] = {
        "updated_at": datetime.now(timezone.utc)
    }
    if event.recovery_status:
        update_fields["current_recovery_status"] = event.recovery_status

    await db["disease_reports"].update_one(
        filter_query,
        {
            "$push": {"recovery_timeline": new_timeline_item},
            "$set": update_fields
        }
    )

    updated_report = await db["disease_reports"].find_one(filter_query)
    updated_report["_id"] = str(updated_report["_id"])
    updated_report["id"] = updated_report["_id"]
    return {
        "success": True,
        "message": "Recovery timeline updated successfully.",
        "timeline_item": new_timeline_item,
        "report": DiseaseReportResponse(**updated_report)
    }


@router.post("/{report_id}/request-expert")
async def request_expert_review(
    report_id: str,
    request: ExpertReviewRequest,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """
    Farmer requests a qualified agronomist review for this diagnosis.
    Enforces report ownership.
    """
    try:
        obj_id = ObjectId(report_id)
        filter_query = {"_id": obj_id, "user_id": str(current_user.id)}
    except InvalidId:
        filter_query = {"id": report_id, "user_id": str(current_user.id)}

    report = await db["disease_reports"].find_one(filter_query)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found or access denied.")

    review_data = {
        "status": "pending",
        "requested_at": datetime.now(timezone.utc).isoformat(),
        "farmer_notes": request.notes,
        "urgency": request.urgency or "Normal"
    }

    timeline_item = {
        "timeline_id": f"tl-{uuid.uuid4().hex[:8]}",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "event_type": "expert_requested",
        "title": "Expert Review Requested",
        "notes": f"Submitted for Agronomist Verification ({request.urgency} priority)",
        "recorded_by": current_user.name or "Farmer"
    }

    await db["disease_reports"].update_one(
        filter_query,
        {
            "$set": {
                "expert_review": review_data,
                "expert_consultation_required": True,
                "updated_at": datetime.now(timezone.utc)
            },
            "$push": {"recovery_timeline": timeline_item}
        }
    )

    return {
        "success": True,
        "message": "Scan report submitted to the Agronomy Expert queue.",
        "expert_review": review_data
    }


@router.delete("/{report_id}")
async def delete_report(
    report_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """
    Farmer deletes their own report. Enforces strict ownership.
    """
    try:
        obj_id = ObjectId(report_id)
        filter_query = {"_id": obj_id, "user_id": str(current_user.id)}
    except InvalidId:
        filter_query = {"id": report_id, "user_id": str(current_user.id)}

    result = await db["disease_reports"].delete_one(filter_query)
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Report not found or access denied.")

    return {"success": True, "message": "Report deleted successfully."}
