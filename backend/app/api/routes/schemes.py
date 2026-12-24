from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from typing import List, Optional
from bson import ObjectId
from app.api.dependencies import get_mongo_db, RequireRole
from app.models.user import UserResponse, UserRole
import uuid

router = APIRouter()

VERIFIED_SCHEME_CATALOG = [
    {
        "scheme_code": "PM_KISAN",
        "title": "PM-KISAN (Pradhan Mantri Kisan Samman Nidhi)",
        "category": "Income Support",
        "description": "Central Sector income support scheme providing ₹6,000 per year in three equal four-monthly installments of ₹2,000 directly into bank accounts of eligible cultivable landholding farmer families.",
        "eligibility": "Landholding farmer families with cultivable land as per state land records, subject to statutory exclusion criteria (institutional landholders, constitutional post holders, serving/retired officers, taxpayers). Not unconditional for all.",
        "apply_link": "https://pmkisan.gov.in/",
        "official_source": "Ministry of Agriculture & Farmers Welfare, Govt. of India",
        "kannada_summary": "ಅರ್ಹ ಕೃಷಿ ಭೂಮಿ ಹೊಂದಿರುವ ರೈತ ಕುಟುಂಬಗಳಿಗೆ ವರ್ಷಕ್ಕೆ ₹6,000 ಆರ್ಥಿಕ ನೆರವನ್ನು ₹2,000ರ ಮೂರು ಕಂತುಗಳಲ್ಲಿ ನೇರವಾಗಿ ಬ್ಯಾಂಕ್ ಖಾತೆಗೆ ವರ್ಗಾಯಿಸುವ ಕೇಂದ್ರ ಯೋಜನೆ.",
        "hindi_summary": "पात्र कृषि भूमि धारक किसान परिवारों को प्रति वर्ष ₹6,000 की आर्थिक सहायता तीन ₹2,000 किस्तों में सीधे बैंक खाते में देने वाली केंद्रीय योजना।",
        "max_land_area_acres": None,
        "state": "All India",
        "last_verified_at": "2026-12-24",
        "reviewer_name": "Agricultural Desk",
        "is_approved": True,
        "is_active": True,
    },
    {
        "scheme_code": "PMFBY",
        "title": "PMFBY (Pradhan Mantri Fasal Bima Yojana)",
        "category": "Crop Insurance",
        "description": "National crop insurance scheme protecting farmers against yield loss caused by non-preventable natural calamities, localized risks, and post-harvest losses for notified crops in notified areas.",
        "eligibility": "Farmers cultivating notified crops in notified insurance units during Kharif (2% farmer premium cap) or Rabi (1.5% farmer premium cap), plus commercial/horticultural crops (5% cap), enrolled within seasonal cut-off dates.",
        "apply_link": "https://pmfby.gov.in/",
        "official_source": "Department of Agriculture & Farmers Welfare, Govt. of India",
        "kannada_summary": "ಪ್ರಕೃತಿ ವಿಕೋಪ, ಮಳೆ ಕೊರತೆ ಅಥವಾ ಅತಿವೃಷ್ಟಿಯಿಂದ ಅಧಿಸೂಚಿತ ಬೆಳೆಗಳಿಗೆ ಉಂಟಾಗುವ ನಷ್ಟಕ್ಕೆ ವಿಮಾ ರಕ್ಷಣೆ ನೀಡುವ ರಾಷ್ಟ್ರೀಯ ಬೆಳೆ ವಿಮಾ ಯೋಜನೆ.",
        "hindi_summary": "प्राकृतिक आपदाओं से अधिसूचित फसलों को होने वाले नुकसान की भरपाई के लिए राष्ट्रीय फसल बीमा योजना।",
        "max_land_area_acres": None,
        "state": "All India",
        "last_verified_at": "2026-12-24",
        "reviewer_name": "Agricultural Desk",
        "is_approved": True,
        "is_active": True,
    },
    {
        "scheme_code": "KCC",
        "title": "Kisan Credit Card (KCC) & Interest Subvention",
        "category": "Agricultural Credit",
        "description": "Short-term institutional crop cultivation credit and allied animal husbandry/fisheries working capital at concessional interest rates through scheduled commercial banks, RRBs, and cooperative banks.",
        "eligibility": "Individual or joint owner-cultivators, tenant farmers, oral lessees, and SHGs engaged in crop production or allied activities subject to bank KYC and land/lease verification.",
        "apply_link": "https://www.myscheme.gov.in/schemes/kcc",
        "official_source": "Reserve Bank of India / NABARD / myScheme Portal",
        "kannada_summary": "ಬೆಳೆ ಬೆಳೆಯಲು ಮತ್ತು ಕೃಷಿ ಚಟುವಟಿಕೆಗಳಿಗೆ ಬ್ಯಾಂಕುಗಳ ಮೂಲಕ ಕಡಿಮೆ ಬಡ್ಡಿದರದಲ್ಲಿ ಅಲ್ಪಾವಧಿ ಕೃಷಿ ಸಾಲ ಸೌಲಭ್ಯ ಒದಗಿಸುವ ಕಿಸಾನ್ ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್ ಯೋಜನೆ.",
        "hindi_summary": "फसल खेती व पशुपालन हेतु बैंकों से रियायती ब्याज दर पर अल्पकालिक कार्यशील पूंजी ऋण प्रदान करने वाली किसान क्रेडिट कार्ड योजना।",
        "max_land_area_acres": None,
        "state": "All India",
        "last_verified_at": "2026-12-24",
        "reviewer_name": "Agricultural Desk",
        "is_approved": True,
        "is_active": True,
    },
    {
        "scheme_code": "KA_KRISHI_BHAGYA",
        "title": "Karnataka Krishi Bhagya & Raitha Mitra Support",
        "category": "Irrigation & State Subsidy",
        "description": "Karnataka state dryland agriculture support covering farm ponds (Krishi Honda), polythene lining, diesel/solar lift pumps, and micro-irrigation equipment subsidies.",
        "eligibility": "Dryland farmers residing in notified dryland taluks of Karnataka holding registered FRUITS Farmer ID (FID), subject to annual district budget allocation and category priority norms.",
        "apply_link": "https://raitamitra.karnataka.gov.in/",
        "official_source": "Department of Agriculture, Government of Karnataka",
        "kannada_summary": "ಕರ್ನಾಟಕದ ಒಣಭೂಮಿ ರೈತರಿಗೆ ಕೃಷಿ ಹೊಂಡ, ಪಾಲಿಥಿನ್ ಹಾಸು, ಡೀಸೆಲ್/ಸೋಲಾರ್ ಪಂಪ್ ಸೆಟ್ ಮತ್ತು ಹನಿ ನೀರಾವರಿ ಉಪಕರಣಗಳಿಗೆ ರಾಜ್ಯ ಸರ್ಕಾರದ ಸಹಾಯಧನ.",
        "hindi_summary": "कर्नाटक के शुष्क खेती वाले किसानों के लिए कृषि तालाब, सूक्ष्म सिंचाई व पंप सेट पर राज्य सरकार की सब्सिडी सहायता।",
        "max_land_area_acres": None,
        "state": "Karnataka",
        "last_verified_at": "2026-12-24",
        "reviewer_name": "Agricultural Desk",
        "is_approved": True,
        "is_active": True,
    },
]


class SchemeBase(BaseModel):
    title: str
    description: str
    eligibility: str
    apply_link: str
    max_land_area_acres: Optional[float] = None
    state: Optional[str] = None
    category: Optional[str] = None
    official_source: Optional[str] = None
    last_verified_at: Optional[str] = None
    kannada_summary: Optional[str] = None
    hindi_summary: Optional[str] = None
    reviewer_name: Optional[str] = None
    is_approved: bool = True
    is_active: bool = True
    expiry_note: Optional[str] = None
    scheme_code: Optional[str] = None


class SchemeCreate(SchemeBase):
    pass


class SchemeUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    eligibility: Optional[str] = None
    apply_link: Optional[str] = None
    max_land_area_acres: Optional[float] = None
    state: Optional[str] = None
    category: Optional[str] = None
    official_source: Optional[str] = None
    last_verified_at: Optional[str] = None
    kannada_summary: Optional[str] = None
    hindi_summary: Optional[str] = None
    reviewer_name: Optional[str] = None
    is_approved: Optional[bool] = None
    is_active: Optional[bool] = None
    expiry_note: Optional[str] = None
    scheme_code: Optional[str] = None


class SchemeResponse(SchemeBase):
    id: str


class SchemeRequest(BaseModel):
    land_area_acres: float
    state: str


@router.get("/", response_model=List[SchemeResponse])
async def list_all_schemes(
    state: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    include_unapproved: bool = Query(False),
    db=Depends(get_mongo_db),
):
    query = {}
    if not include_unapproved:
        query["is_approved"] = {"$ne": False}
        query["is_active"] = {"$ne": False}
    if state and state.strip():
        query["$or"] = [
            {"state": {"$regex": f"^{state.strip()}$", "$options": "i"}},
            {"state": "All India"},
            {"state": None},
            {"state": {"$exists": False}},
        ]
    if category and category.strip():
        query["category"] = {"$regex": category.strip(), "$options": "i"}

    cursor = db["schemes"].find(query)
    schemes = await cursor.to_list(length=100)
    for s in schemes:
        if "_id" in s:
            s["_id"] = str(s["_id"])
        if not s.get("id") and "_id" in s:
            s["id"] = s["_id"]
    return schemes


@router.post("/repair-verified")
async def repair_and_seed_verified_schemes(
    current_user: UserResponse = Depends(RequireRole([UserRole.ADMIN, UserRole.SUPER_ADMIN])),
    db=Depends(get_mongo_db),
):
    """
    Reconciles mismatched PM-KISAN / PMFBY records and upserts verified PM-KISAN, PMFBY,
    KCC, and Karnataka state scheme entries non-destructively.
    """
    repaired = 0
    created = 0
    now_iso = datetime.now(timezone.utc).isoformat()

    # Repair known legacy corrupted Pm-Kishan / pmfby.gov.in row if present
    existing_all = await db["schemes"].find({}).to_list(length=100)
    pm_kisan_seed = VERIFIED_SCHEME_CATALOG[0]
    for doc in existing_all:
        title_l = str(doc.get("title") or "").lower()
        link_l = str(doc.get("apply_link") or "").lower()
        if ("kisan" in title_l or "kishan" in title_l) and ("pmfby" in link_l or "fasal bima" in str(doc.get("description") or "").lower()):
            match_filter = {"_id": doc["_id"]} if "_id" in doc else {"id": doc.get("id")}
            await db["schemes"].update_one(
                match_filter,
                {"$set": {**pm_kisan_seed, "repaired_at": now_iso}},
            )
            repaired += 1

    # Ensure each canonical verified scheme code exists once
    for item in VERIFIED_SCHEME_CATALOG:
        found = await db["schemes"].find_one({
            "$or": [
                {"scheme_code": item["scheme_code"]},
                {"apply_link": item["apply_link"]},
            ]
        })
        if not found:
            doc = dict(item)
            doc["id"] = str(uuid.uuid4())
            doc["created_at"] = now_iso
            await db["schemes"].insert_one(doc)
            created += 1

    return {"repaired": repaired, "created": created, "total_catalog": len(VERIFIED_SCHEME_CATALOG)}


@router.post("/", response_model=SchemeResponse)
async def create_scheme(
    scheme: SchemeCreate,
    current_user: UserResponse = Depends(RequireRole([UserRole.ADMIN, UserRole.SUPER_ADMIN])),
    db=Depends(get_mongo_db),
):
    scheme_dict = scheme.model_dump()
    scheme_dict["id"] = str(uuid.uuid4())
    scheme_dict.setdefault("last_verified_at", datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    await db["schemes"].insert_one(scheme_dict)
    try:
        from app.api.routes.admin import record_admin_audit
        await record_admin_audit(db, current_user, "CREATE_SCHEME", "scheme", scheme_dict["id"], {"title": scheme.title})
    except Exception:
        pass
    scheme_dict["_id"] = str(scheme_dict.pop("_id", ""))
    return scheme_dict


@router.put("/{scheme_id}", response_model=SchemeResponse)
async def update_scheme(
    scheme_id: str,
    scheme_update: SchemeUpdate,
    current_user: UserResponse = Depends(RequireRole([UserRole.ADMIN, UserRole.SUPER_ADMIN])),
    db=Depends(get_mongo_db),
):
    existing = await db["schemes"].find_one({"id": scheme_id})
    filter_q = {"id": scheme_id}
    if not existing:
        try:
            existing = await db["schemes"].find_one({"_id": ObjectId(scheme_id)})
            if existing:
                filter_q = {"_id": ObjectId(scheme_id)}
        except Exception:
            pass
    if not existing:
        raise HTTPException(status_code=404, detail="Scheme not found")

    update_data = scheme_update.model_dump(exclude_unset=True)
    if update_data:
        await db["schemes"].update_one(filter_q, {"$set": update_data})
        try:
            from app.api.routes.admin import record_admin_audit
            await record_admin_audit(db, current_user, "UPDATE_SCHEME", "scheme", scheme_id, {"fields": sorted(update_data.keys())})
        except Exception:
            pass

    updated = await db["schemes"].find_one(filter_q)
    updated["_id"] = str(updated["_id"])
    if not updated.get("id"):
        updated["id"] = updated["_id"]
    return updated


@router.delete("/{scheme_id}")
async def delete_scheme(
    scheme_id: str,
    current_user: UserResponse = Depends(RequireRole([UserRole.ADMIN, UserRole.SUPER_ADMIN])),
    db=Depends(get_mongo_db),
):
    res = await db["schemes"].delete_one({"id": scheme_id})
    if res.deleted_count == 0:
        try:
            res = await db["schemes"].delete_one({"_id": ObjectId(scheme_id)})
        except Exception:
            pass
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Scheme not found")
    try:
        from app.api.routes.admin import record_admin_audit
        await record_admin_audit(db, current_user, "DELETE_SCHEME", "scheme", scheme_id)
    except Exception:
        pass
    return {"message": "Scheme deleted successfully"}


@router.post("/recommend", response_model=List[SchemeResponse])
async def recommend_schemes(request: SchemeRequest, db=Depends(get_mongo_db)):
    and_filters: list = [
        {"is_approved": {"$ne": False}},
        {"is_active": {"$ne": False}},
    ]
    if request.land_area_acres:
        and_filters.append({
            "$or": [
                {"max_land_area_acres": {"$exists": False}},
                {"max_land_area_acres": None},
                {"max_land_area_acres": {"$gte": request.land_area_acres}},
            ]
        })
    if request.state and request.state.strip():
        and_filters.append({
            "$or": [
                {"state": {"$regex": f"^{request.state.strip()}$", "$options": "i"}},
                {"state": "All India"},
                {"state": None},
                {"state": {"$exists": False}},
            ]
        })

    cursor = db["schemes"].find({"$and": and_filters})
    schemes = await cursor.to_list(length=50)
    for s in schemes:
        if "_id" in s:
            s["_id"] = str(s["_id"])
        if not s.get("id") and "_id" in s:
            s["id"] = s["_id"]
    return schemes
