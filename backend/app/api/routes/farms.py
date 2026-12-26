from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from typing import List, Optional
import math
from datetime import datetime, timedelta, timezone
import httpx
import urllib.parse
import uuid

from app.core.database import get_mongo_db
from app.api.dependencies import get_current_user, require_non_guest
from app.services import mitra_idempotency as idem_write
from app.models.user import UserResponse
from app.models.mongo_models import MongoFarmPlot, MongoCrop

router = APIRouter()

# ── Schemas ──────────────────────────────────────────────────────────────────

_VALID_PLOT_STATUSES = {
    "active": "Active",
    "fallow": "Fallow",
    "harvested": "Harvested",
    "preparing": "Preparing",
}


def _validate_plot_fields(
    *,
    name: Optional[str] = None,
    area_acres: Optional[float] = None,
    status_value: Optional[str] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    boundary_points: Optional[List[List[float]]] = None,
    require_core: bool = False,
):
    if require_core or name is not None:
        cleaned_name = (name or "").strip()
        if not cleaned_name:
            raise HTTPException(status_code=400, detail="Plot name is required.")
    if require_core or area_acres is not None:
        if area_acres is None or not math.isfinite(area_acres) or area_acres <= 0 or area_acres > 50000:
            raise HTTPException(status_code=400, detail="Plot area must be greater than zero acres.")
    if latitude is not None and (not math.isfinite(latitude) or latitude < -90 or latitude > 90):
        raise HTTPException(status_code=400, detail="Latitude must be between -90 and 90 degrees.")
    if longitude is not None and (not math.isfinite(longitude) or longitude < -180 or longitude > 180):
        raise HTTPException(status_code=400, detail="Longitude must be between -180 and 180 degrees.")
    if (latitude is None) != (longitude is None):
        raise HTTPException(status_code=400, detail="Both latitude and longitude are required together.")
    if boundary_points is not None:
        if len(boundary_points) > 0 and len(boundary_points) < 3:
            raise HTTPException(status_code=400, detail="Boundary polygon requires at least 3 GPS points.")
        for pt in boundary_points:
            if (
                not isinstance(pt, (list, tuple))
                or len(pt) != 2
                or not math.isfinite(pt[0])
                or not math.isfinite(pt[1])
                or pt[0] < -90
                or pt[0] > 90
                or pt[1] < -180
                or pt[1] > 180
            ):
                raise HTTPException(status_code=400, detail="Boundary points contain invalid GPS coordinates.")
    if status_value is not None:
        key = status_value.strip().lower()
        return _VALID_PLOT_STATUSES.get(key, "Active" if not key else status_value.strip())
    return None


class FarmCreate(BaseModel):
    name: str
    area_acres: float
    crop: str = "Mixed"
    status: str = "Active"
    location_name: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    soil_type: Optional[str] = None       # Clay | Loamy | Sandy | Silty | Peaty | Chalky
    water_source: Optional[str] = None    # Canal | Borewell | River | Rainwater | Tank
    irrigation_type: Optional[str] = None # Drip | Sprinkler | Flood | Manual
    description: Optional[str] = None
    boundary_points: Optional[List[List[float]]] = None

class FarmUpdate(BaseModel):
    name: Optional[str] = None
    area_acres: Optional[float] = None
    crop: Optional[str] = None
    status: Optional[str] = None
    location_name: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    soil_type: Optional[str] = None
    water_source: Optional[str] = None
    irrigation_type: Optional[str] = None
    description: Optional[str] = None
    boundary_points: Optional[List[List[float]]] = None

class CropCreate(BaseModel):
    idempotency_key: Optional[str] = None
    farm_id: str
    crop_name: str
    variety: Optional[str] = None
    planting_date: Optional[str] = None        # ISO date string YYYY-MM-DD
    expected_harvest_date: Optional[str] = None
    crop_stage: Optional[str] = None           # Seedling | Vegetative | Flowering | Fruiting | Harvest
    area_acres: Optional[float] = None
    notes: Optional[str] = None

class CropUpdate(CropCreate):
    farm_id: str = ""
    is_active: Optional[bool] = None
    actual_harvest_date: Optional[str] = None
    harvest_notes: Optional[str] = None


class CropPhotoPayload(BaseModel):
    image_url: str
    stage: Optional[str] = None
    notes: Optional[str] = None


class FarmActivityCreate(BaseModel):
    farm_id: str
    crop_id: Optional[str] = None
    activity_type: str = "Inspection"
    notes: str


# ── Farm Routes ───────────────────────────────────────────────────────────────

@router.get("/health-score")
async def get_my_health_score(
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Calculate the validated health score for the logged-in farmer without scan-frequency penalties."""
    from app.services.health_score import compute_farm_health_score

    result = await compute_farm_health_score(db, str(current_user.id), include_telemetry_bonus=True)
    return {
        "score": result["score"],
        "max_score": result["max_score"],
        "details": result["factors"],
        "cohort_scope": result["cohort_scope"],
        "sample_count": result["sample_count"],
        "active_disease_count": result["active_disease_count"],
    }


@router.get("/farms")
async def list_farms(
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Return all farms for the current user, each with their crops."""
    farms = await db["farm_plots"].find({"user_id": str(current_user.id)}).to_list(length=100)
    output = []
    for f in farms:
        # Load crops for each farm
        crops = await db["crops"].find({"farm_id": f["id"]}).to_list(length=100)
        
        f["crops"] = [_serialize_crop(c) for c in crops]
        f["created_at"] = f.get("created_at").isoformat() if f.get("created_at") else None
        
        # Remove mongo _id
        if "_id" in f: del f["_id"]
        output.append(f)
    return output


@router.post("/farms", status_code=status.HTTP_201_CREATED)
async def create_farm(
    data: FarmCreate,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Create a new farm for the current user."""
    normalized_status = _validate_plot_fields(
        name=data.name,
        area_acres=data.area_acres,
        status_value=data.status,
        latitude=data.latitude,
        longitude=data.longitude,
        boundary_points=data.boundary_points,
        require_core=True,
    )
    farm = MongoFarmPlot(
        user_id=str(current_user.id),
        name=data.name.strip(),
        area_acres=round(float(data.area_acres), 2),
        crop=(data.crop or "Mixed").strip() or "Mixed",
        status=normalized_status or "Active",
        location_name=data.location_name.strip() if data.location_name else None,
        latitude=data.latitude,
        longitude=data.longitude,
        soil_type=data.soil_type,
        water_source=data.water_source,
        irrigation_type=data.irrigation_type,
        description=data.description.strip() if data.description else None,
        boundary_points=data.boundary_points,
        created_at=datetime.now(timezone.utc)
    )
    farm_dict = farm.model_dump()
    await db["farm_plots"].insert_one(farm_dict)
    farm_dict.pop("_id", None)
    farm_dict["created_at"] = farm_dict["created_at"].isoformat()
    farm_dict["crops"] = []
    farm_dict["message"] = "Farm created successfully"
    return farm_dict


@router.put("/farms/{farm_id}")
async def update_farm(
    farm_id: str,
    data: FarmUpdate,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Update a farm owned by the current user."""
    farm = await db["farm_plots"].find_one({"id": farm_id, "user_id": str(current_user.id)})
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found")

    update_data = data.model_dump(exclude_unset=True)
    normalized_status = _validate_plot_fields(
        name=update_data.get("name"),
        area_acres=update_data.get("area_acres"),
        status_value=update_data.get("status"),
        latitude=update_data.get("latitude", farm.get("latitude")) if ("latitude" in update_data or "longitude" in update_data) else None,
        longitude=update_data.get("longitude", farm.get("longitude")) if ("latitude" in update_data or "longitude" in update_data) else None,
        boundary_points=update_data.get("boundary_points"),
        require_core=False,
    )
    if "name" in update_data and update_data["name"] is not None:
        update_data["name"] = update_data["name"].strip()
    if "area_acres" in update_data and update_data["area_acres"] is not None:
        update_data["area_acres"] = round(float(update_data["area_acres"]), 2)
    if normalized_status is not None:
        update_data["status"] = normalized_status
    if update_data:
        await db["farm_plots"].update_one(
            {"id": farm_id},
            {"$set": update_data}
        )

    updated = await db["farm_plots"].find_one({"id": farm_id, "user_id": str(current_user.id)}) or farm
    updated.pop("_id", None)
    if isinstance(updated.get("created_at"), datetime):
        updated["created_at"] = updated["created_at"].isoformat()
    crops = await db["crops"].find({"farm_id": farm_id}).to_list(length=100)
    updated["crops"] = [_serialize_crop(c) for c in crops]
    updated["message"] = "Farm updated"
    return updated


@router.delete("/farms/{farm_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_farm(
    farm_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Delete a farm and all its crops."""
    farm = await db["farm_plots"].find_one({"id": farm_id, "user_id": str(current_user.id)})
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found")
        
    await db["farm_plots"].delete_one({"id": farm_id})
    await db["crops"].delete_many({"farm_id": farm_id})

@router.get("/geocode")
async def geocode_location(q: str):
    try:
        url = f"https://nominatim.openstreetmap.org/search?format=json&limit=1&q={urllib.parse.quote(q)}"
        async with httpx.AsyncClient(timeout=5.0) as client:
            res = await client.get(url, headers={"User-Agent": "DrAgriAI-CropManager/1.0"})
            data = res.json() if res.status_code == 200 else []
            if data:
                return {"lat": float(data[0]["lat"]), "lon": float(data[0]["lon"])}
            return {"error": "Not found"}
    except Exception as e:
        return {"error": str(e)}


# ── Crop Stage, Timeline & Yield Helpers ──────────────────────────────────────

_CROP_CYCLE_DAYS = {
    "tomato": 80,
    "rice": 120,
    "paddy": 120,
    "wheat": 125,
    "maize": 105,
    "corn": 105,
    "potato": 90,
    "cotton": 155,
    "chilli": 130,
    "onion": 110,
    "soybean": 100,
    "groundnut": 115,
    "sugarcane": 300,
}

_YIELD_QTLS_PER_ACRE = {
    "tomato": (90, 125),
    "rice": (20, 28),
    "paddy": (20, 28),
    "wheat": (18, 24),
    "maize": (22, 30),
    "potato": (80, 110),
    "onion": (70, 95),
    "cotton": (8, 12),
    "chilli": (12, 18),
    "soybean": (9, 13),
}


def _compute_crop_telemetry(c: dict) -> dict:
    planting = c.get("planting_date")
    harvest = c.get("expected_harvest_date")
    name_key = (c.get("crop_name") or "").strip().lower().split("/")[0].strip()
    cycle_days = _CROP_CYCLE_DAYS.get(name_key, 100)

    if planting and not harvest and isinstance(planting, datetime):
        harvest = planting + timedelta(days=cycle_days)

    progress_pct = 0
    identified_stage = c.get("crop_stage") or "Seedling"
    now = datetime.now(timezone.utc)

    if planting and isinstance(planting, datetime):
        p_aware = planting if planting.tzinfo else planting.replace(tzinfo=timezone.utc)
        elapsed_days = max(0, (now - p_aware).days)
        progress_pct = min(100, max(5, int((elapsed_days / max(1, cycle_days)) * 100)))
        if progress_pct < 18:
            auto_stage = "Seedling"
        elif progress_pct < 48:
            auto_stage = "Vegetative"
        elif progress_pct < 68:
            auto_stage = "Flowering"
        elif progress_pct < 85:
            auto_stage = "Fruiting"
        elif progress_pct < 96:
            auto_stage = "Ripening"
        else:
            auto_stage = "Harvest"
        if not c.get("crop_stage"):
            identified_stage = auto_stage

    terminal_stages = {"harvested", "post-harvest", "closed"}
    is_active_crop = c.get("is_active", True) is not False and identified_stage.lower() not in terminal_stages
    is_harvest_overdue = False
    days_overdue = 0
    if is_active_crop and harvest and isinstance(harvest, datetime):
        h_aware = harvest if harvest.tzinfo else harvest.replace(tzinfo=timezone.utc)
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        if h_aware < today_start:
            is_harvest_overdue = True
            days_overdue = max(1, (today_start - h_aware).days)

    needs_stage_reconciliation = bool(
        is_harvest_overdue
        or (is_active_crop and is_harvest_overdue and identified_stage.lower() in {"seedling", "vegetative"})
    )

    area = float(c.get("area_acres") or 0)
    stage_validated = identified_stage in ("Vegetative", "Flowering", "Fruiting", "Ripening", "Harvest") or progress_pct >= 25
    yield_estimate = None
    if area > 0 and stage_validated:
        low_q, high_q = _YIELD_QTLS_PER_ACRE.get(name_key, (12, 18))
        yield_estimate = {
            "is_validated": True,
            "min_quintals": round(low_q * area, 1),
            "max_quintals": round(high_q * area, 1),
            "note": "Indicative yield estimate based on acreage & verified growth stage",
        }

    return {
        "computed_harvest": harvest,
        "growth_progress_pct": progress_pct,
        "identified_growth_stage": identified_stage,
        "yield_estimate": yield_estimate,
        "is_harvest_overdue": is_harvest_overdue,
        "days_overdue": days_overdue,
        "needs_stage_reconciliation": needs_stage_reconciliation,
    }


def _serialize_crop(c: dict) -> dict:
    tel = _compute_crop_telemetry(c)
    harvest_dt = tel["computed_harvest"] or c.get("expected_harvest_date")
    actual_harvest = c.get("actual_harvest_date")
    return {
        "id": c.get("id"),
        "farm_id": c.get("farm_id"),
        "crop_name": c.get("crop_name"),
        "variety": c.get("variety"),
        "planting_date": c.get("planting_date").isoformat() if c.get("planting_date") and hasattr(c.get("planting_date"), "isoformat") else None,
        "expected_harvest_date": harvest_dt.isoformat() if harvest_dt and hasattr(harvest_dt, "isoformat") else None,
        "actual_harvest_date": actual_harvest.isoformat() if actual_harvest and hasattr(actual_harvest, "isoformat") else actual_harvest,
        "crop_stage": tel["identified_growth_stage"],
        "growth_progress_pct": tel["growth_progress_pct"],
        "yield_estimate": tel["yield_estimate"],
        "is_harvest_overdue": tel["is_harvest_overdue"],
        "days_overdue": tel["days_overdue"],
        "needs_stage_reconciliation": tel["needs_stage_reconciliation"],
        "area_acres": c.get("area_acres"),
        "notes": c.get("notes"),
        "images": c.get("images") or [],
        "is_active": c.get("is_active", True),
        "created_at": c.get("created_at").isoformat() if c.get("created_at") and hasattr(c.get("created_at"), "isoformat") else None,
    }


@router.get("/crops")
async def list_crops(
    farm_id: Optional[str] = None,
    q: Optional[str] = Query(default=None, max_length=80),
    stage: Optional[str] = Query(default=None, max_length=40),
    is_active: Optional[bool] = None,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Return all crops for the current user, optionally filtered by farm, search query, stage, or active state."""
    query = {"user_id": str(current_user.id)}
    if farm_id:
        query["farm_id"] = farm_id

    crops_cursor = db["crops"].find(query).sort("created_at", -1)
    crops = await crops_cursor.to_list(length=100)
    serialized = [_serialize_crop(c) for c in crops]

    if q and q.strip():
        needle = q.strip().lower()
        serialized = [
            c for c in serialized
            if needle in (c.get("crop_name") or "").lower()
            or needle in (c.get("variety") or "").lower()
            or needle in (c.get("notes") or "").lower()
        ]
    if stage and stage.strip():
        s_clean = stage.strip().lower()
        if s_clean == "overdue":
            serialized = [c for c in serialized if c.get("is_harvest_overdue")]
        else:
            serialized = [c for c in serialized if (c.get("crop_stage") or "").lower() == s_clean]
    if is_active is not None:
        serialized = [c for c in serialized if bool(c.get("is_active", True)) is is_active]

    return serialized


@router.post("/crops", status_code=status.HTTP_201_CREATED)
async def create_crop(
    data: CropCreate,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Add a new crop to a farm with lifecycle date and plot acreage validation."""
    require_non_guest(current_user)
    uid = str(current_user.id)
    existing = await idem_write.previous(db, "crops", uid, data.idempotency_key, data)
    if existing:
        return _serialize_crop(existing)
    crop_name_clean = (data.crop_name or "").strip()
    if not crop_name_clean:
        raise HTTPException(status_code=400, detail="Crop name is required.")

    # Verify farm belongs to user
    farm = await db["farm_plots"].find_one({"id": data.farm_id, "user_id": str(current_user.id)})
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found or access denied")

    def parse_date(s):
        if not s:
            return None
        dt = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
        return datetime(dt.year, dt.month, dt.day, tzinfo=timezone.utc)

    p_dt = parse_date(data.planting_date)
    h_dt = parse_date(data.expected_harvest_date)
    if p_dt and h_dt and h_dt < p_dt:
        raise HTTPException(
            status_code=400,
            detail="Expected harvest date cannot be earlier than planting date.",
        )

    if data.area_acres is not None:
        if data.area_acres <= 0:
            raise HTTPException(status_code=400, detail="Crop area must be greater than zero acres.")
        plot_area = float(farm.get("area_acres") or 0)
        if plot_area > 0:
            existing_on_farm = await db["crops"].find(
                {"farm_id": data.farm_id, "user_id": str(current_user.id)}
            ).to_list(length=100)
            active_used = sum(
                float(x.get("area_acres") or 0)
                for x in existing_on_farm
                if x.get("is_active", True) is not False
                and str(x.get("crop_stage") or "").lower() not in {"harvested", "post-harvest", "closed"}
            )
            if data.area_acres > plot_area or (active_used + data.area_acres) > (plot_area + 1e-6):
                raise HTTPException(
                    status_code=400,
                    detail=f"Allocated crop acreage ({active_used + data.area_acres:.2f} ac) exceeds plot capacity ({plot_area:.2f} ac).",
                )

    crop = MongoCrop(
        farm_id=data.farm_id,
        user_id=str(current_user.id),
        crop_name=crop_name_clean,
        variety=data.variety,
        planting_date=p_dt,
        expected_harvest_date=h_dt,
        crop_stage=data.crop_stage,
        area_acres=data.area_acres,
        notes=data.notes,
        images=[],
        created_at=datetime.now(timezone.utc)
    )
    crop_dict = crop.model_dump()
    crop_dict, created = await idem_write.create(db, "crops", uid, data.idempotency_key, data, crop_dict)
    if not created:
        return _serialize_crop(crop_dict)
    try:
        from app.services.notification_service import send_notification
        await send_notification(
            db,
            str(current_user.id),
            category="crop",
            title_key="crop.registered.title",
            body_key="crop.registered.body",
            params={"crop_name": crop_dict.get("crop_name") or "Crop"},
            priority="low",
            entity_id=str(crop_dict.get("id")),
            entity_type="crop",
            action_url="/crops",
            dedup_key=f"crop_reg:{crop_dict.get('id')}",
        )
    except Exception:
        pass
    return _serialize_crop(crop_dict)


@router.put("/crops/{crop_id}")
async def update_crop(
    crop_id: str,
    data: CropUpdate,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Update a crop with date sequence and plot acreage validation."""
    crop = await db["crops"].find_one({"id": crop_id, "user_id": str(current_user.id)})
    if not crop:
        raise HTTPException(status_code=404, detail="Crop not found")

    update_data = data.model_dump(exclude_unset=True)
    if not update_data.get("farm_id"):
        update_data.pop("farm_id", None)

    for field in ("planting_date", "expected_harvest_date", "actual_harvest_date"):
        if field in update_data and isinstance(update_data[field], str):
            if update_data[field]:
                dt = datetime.fromisoformat(update_data[field].replace("Z", "+00:00"))
                update_data[field] = datetime(dt.year, dt.month, dt.day, tzinfo=timezone.utc)
            else:
                update_data[field] = None

    effective_planting = update_data.get("planting_date", crop.get("planting_date"))
    effective_harvest = update_data.get("expected_harvest_date", crop.get("expected_harvest_date"))
    if effective_planting and effective_harvest:
        p_aw = effective_planting if effective_planting.tzinfo else effective_planting.replace(tzinfo=timezone.utc)
        h_aw = effective_harvest if effective_harvest.tzinfo else effective_harvest.replace(tzinfo=timezone.utc)
        if h_aw < p_aw:
            raise HTTPException(status_code=400, detail="Expected harvest date cannot be earlier than planting date.")

    if "area_acres" in update_data and update_data["area_acres"] is not None:
        if float(update_data["area_acres"]) <= 0:
            raise HTTPException(status_code=400, detail="Crop area must be greater than zero acres.")
        target_farm_id = update_data.get("farm_id") or crop.get("farm_id")
        farm = await db["farm_plots"].find_one({"id": target_farm_id, "user_id": str(current_user.id)})
        plot_area = float(farm.get("area_acres") or 0) if farm else 0
        if plot_area > 0:
            others = await db["crops"].find({"farm_id": target_farm_id, "user_id": str(current_user.id)}).to_list(length=100)
            active_used = sum(
                float(x.get("area_acres") or 0)
                for x in others
                if x.get("id") != crop_id
                and x.get("is_active", True) is not False
                and str(x.get("crop_stage") or "").lower() not in {"harvested", "post-harvest", "closed"}
            )
            if (active_used + float(update_data["area_acres"])) > (plot_area + 1e-6):
                raise HTTPException(
                    status_code=400,
                    detail=f"Allocated crop acreage ({active_used + float(update_data['area_acres']):.2f} ac) exceeds plot capacity ({plot_area:.2f} ac).",
                )

    if str(update_data.get("crop_stage") or "").lower() in {"harvested", "post-harvest", "closed"}:
        update_data.setdefault("is_active", False)
        update_data.setdefault("actual_harvest_date", datetime.now(timezone.utc))

    if update_data:
        await db["crops"].update_one(
            {"id": crop_id},
            {"$set": update_data}
        )

    updated_crop = await db["crops"].find_one({"id": crop_id})
    return _serialize_crop(updated_crop)


@router.post("/crops/{crop_id}/close-harvest")
async def close_crop_harvest(
    crop_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Reconcile an overdue/completed crop cycle by marking it Harvested and closing active tracking."""
    crop = await db["crops"].find_one({"id": crop_id, "user_id": str(current_user.id)})
    if not crop:
        raise HTTPException(status_code=404, detail="Crop not found")

    now = datetime.now(timezone.utc)
    await db["crops"].update_one(
        {"id": crop_id},
        {
            "$set": {
                "crop_stage": "Post-Harvest",
                "is_active": False,
                "actual_harvest_date": now,
            }
        },
    )
    updated_crop = await db["crops"].find_one({"id": crop_id})
    return _serialize_crop(updated_crop)


@router.delete("/crops/{crop_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_crop(
    crop_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Delete a crop."""
    crop = await db["crops"].find_one({"id": crop_id, "user_id": str(current_user.id)})
    if not crop:
        raise HTTPException(status_code=404, detail="Crop not found")

    await db["crops"].delete_one({"id": crop_id})


@router.post("/crops/{crop_id}/photos")
async def add_crop_progress_photo(
    crop_id: str,
    payload: CropPhotoPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Log before-and-after crop growth photos for visual progression comparison."""
    crop = await db["crops"].find_one({"id": crop_id, "user_id": str(current_user.id)})
    if not crop:
        raise HTTPException(status_code=404, detail="Crop not found")

    photo_entry = {
        "id": str(uuid.uuid4()),
        "image_url": payload.image_url,
        "stage": payload.stage or crop.get("crop_stage") or "Observation",
        "notes": payload.notes or "",
        "captured_at": datetime.now(timezone.utc).isoformat(),
    }
    images = list(crop.get("images") or [])
    images.append(photo_entry)
    await db["crops"].update_one({"id": crop_id}, {"$set": {"images": images}})
    return {"success": True, "photo": photo_entry, "total_photos": len(images)}


@router.get("/farms/activities")
async def list_farm_activities(
    farm_id: Optional[str] = None,
    crop_id: Optional[str] = None,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    query = {"user_id": str(current_user.id)}
    if farm_id:
        query["farm_id"] = farm_id
    if crop_id:
        query["crop_id"] = crop_id
    logs = await db["farm_activities"].find(query).sort("logged_at", -1).to_list(length=100)
    for row in logs:
        row.pop("_id", None)
    return logs


@router.post("/farms/activities", status_code=status.HTTP_201_CREATED)
async def create_farm_activity(
    payload: FarmActivityCreate,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    farm = await db["farm_plots"].find_one({"id": payload.farm_id, "user_id": str(current_user.id)})
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found or access denied")
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": str(current_user.id),
        "farm_id": payload.farm_id,
        "crop_id": payload.crop_id,
        "activity_type": payload.activity_type,
        "notes": payload.notes,
        "logged_at": datetime.now(timezone.utc).isoformat(),
    }
    await db["farm_activities"].insert_one(doc)
    doc.pop("_id", None)
    return doc
