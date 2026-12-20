from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from typing import List, Optional
from bson import ObjectId
from app.api.dependencies import get_mongo_db, get_current_user, RequireRole
from app.models.user import UserResponse, UserRole
import uuid

router = APIRouter()

class SchemeBase(BaseModel):
    title: str
    description: str
    eligibility: str
    apply_link: str
    max_land_area_acres: Optional[float] = None
    state: Optional[str] = None

class SchemeCreate(SchemeBase):
    pass

class SchemeUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    eligibility: Optional[str] = None
    apply_link: Optional[str] = None
    max_land_area_acres: Optional[float] = None
    state: Optional[str] = None

class SchemeResponse(SchemeBase):
    id: str

class SchemeRequest(BaseModel):
    land_area_acres: float
    state: str

@router.get("/", response_model=List[SchemeResponse])
async def list_all_schemes(db = Depends(get_mongo_db)):
    cursor = db["schemes"].find({})
    schemes = await cursor.to_list(length=100)
    for s in schemes:
        s["_id"] = str(s["_id"])
        if not s.get("id"):
            s["id"] = s["_id"]
    return schemes

@router.post("/", response_model=SchemeResponse)
async def create_scheme(
    scheme: SchemeCreate, 
    current_user: UserResponse = Depends(RequireRole([UserRole.ADMIN, UserRole.SUPER_ADMIN])),
    db = Depends(get_mongo_db)
):
    scheme_dict = scheme.model_dump()
    scheme_dict["id"] = str(uuid.uuid4())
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
    db = Depends(get_mongo_db)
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
    db = Depends(get_mongo_db)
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
async def recommend_schemes(request: SchemeRequest, db = Depends(get_mongo_db)):
    query = {}
    
    if request.land_area_acres:
        query["$or"] = [
            {"max_land_area_acres": {"$exists": False}},
            {"max_land_area_acres": None},
            {"max_land_area_acres": {"$gte": request.land_area_acres}}
        ]
        
    cursor = db["schemes"].find(query)
    schemes = await cursor.to_list(length=20)
    
    for s in schemes:
        s["_id"] = str(s["_id"])
    return schemes
