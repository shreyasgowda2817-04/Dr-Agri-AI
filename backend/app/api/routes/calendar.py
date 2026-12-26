from datetime import datetime, timedelta, timezone
from typing import List, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict

from app.api.dependencies import get_current_user, require_non_guest
from app.services import mitra_idempotency as idem_write
from app.api.routes.weather import geocode_location, get_weather_code_status
from app.core.config import settings
from app.core.database import get_mongo_db
from app.models.mongo_models import MongoCropTask
from app.models.user import UserResponse

router = APIRouter()

VALID_RECURRENCES = ("none", "daily", "every_3_days", "weekly")
VALID_PRIORITIES = ("high", "normal", "low")


class CropTaskResponse(BaseModel):
    id: str
    crop_id: str
    farm_id: Optional[str] = None
    plot_name: Optional[str] = None
    task_type: str
    title: str
    description: Optional[str] = None
    scheduled_date: datetime
    is_completed: bool
    completed_at: Optional[datetime] = None
    ai_adjusted: bool
    reason: Optional[str] = None
    priority: str = "normal"
    recurrence: str = "none"
    due_bucket: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class CropTaskCreate(BaseModel):
    idempotency_key: Optional[str] = None
    crop_id: str
    farm_id: Optional[str] = None
    task_type: str = "Inspection"
    title: str
    description: Optional[str] = None
    scheduled_date: Optional[datetime] = None
    priority: str = "normal"
    recurrence: str = "none"
    due_bucket: Optional[str] = None


class CropTaskUpdate(BaseModel):
    crop_id: Optional[str] = None
    farm_id: Optional[str] = None
    task_type: Optional[str] = None
    title: Optional[str] = None
    description: Optional[str] = None
    scheduled_date: Optional[datetime] = None
    priority: Optional[str] = None
    recurrence: Optional[str] = None
    is_completed: Optional[bool] = None


class PredictResponse(BaseModel):
    message: str
    tasks_shifted: int
    tasks_created: int = 0


@router.get("/tasks", response_model=List[CropTaskResponse])
async def get_tasks(
    farm_id: Optional[str] = Query(None),
    include_completed: bool = Query(False),
    status_filter: Optional[str] = Query(None, description="pending | completed | overdue | today"),
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Fetch farming tasks for the farmer, optionally scoped to a specific farm plot."""
    query: dict = {"user_id": current_user.id}
    if status_filter == "completed":
        query["is_completed"] = True
    elif status_filter in ("pending", "overdue", "today"):
        query["is_completed"] = False
    elif not include_completed:
        query["is_completed"] = False
    if farm_id:
        query["farm_id"] = farm_id

    tasks_cursor = db["crop_tasks"].find(query).sort("scheduled_date", 1)
    tasks = await tasks_cursor.to_list(length=200)

    farm_map: dict[str, str] = {}
    try:
        farms = await db["farm_plots"].find({"user_id": str(current_user.id)}).to_list(length=50)
        if isinstance(farms, list):
            farm_map = {str(f.get("id")): f.get("name") for f in farms if f.get("id") and f.get("name")}
    except Exception:
        pass

    ist_tz = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist_tz)
    today_start_ist = now_ist.replace(hour=0, minute=0, second=0, microsecond=0)
    today_end_ist = today_start_ist + timedelta(days=1)
    today_start = today_start_ist.astimezone(timezone.utc)
    today_end = today_end_ist.astimezone(timezone.utc)

    filtered = []
    for t in tasks:
        if t.get("farm_id") and not t.get("plot_name") and str(t["farm_id"]) in farm_map:
            t["plot_name"] = farm_map[str(t["farm_id"])]
        t.setdefault("priority", "normal")
        t.setdefault("recurrence", "none")

        sched = t.get("scheduled_date")
        if isinstance(sched, str):
            try:
                sched = datetime.fromisoformat(sched.replace("Z", "+00:00"))
            except ValueError:
                sched = None
        if sched and sched.tzinfo is None:
            sched = sched.replace(tzinfo=timezone.utc)

        if t.get("is_completed"):
            t["due_bucket"] = "completed"
        elif sched and sched < today_start:
            t["due_bucket"] = "overdue"
        elif sched and today_start <= sched < today_end:
            t["due_bucket"] = "today"
        else:
            t["due_bucket"] = "upcoming"

        if status_filter == "overdue" and t["due_bucket"] != "overdue":
            continue
        if status_filter == "today" and t["due_bucket"] != "today":
            continue
        filtered.append(t)

    return filtered


@router.post("/tasks", response_model=CropTaskResponse)
async def create_task(
    payload: CropTaskCreate,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Create a plot-isolated task (Water, Fertilize, Spray, Weed, Inspection, Harvest)."""
    require_non_guest(current_user)
    uid = str(current_user.id)
    previous = await idem_write.previous(db, "crop_tasks", uid, payload.idempotency_key, payload)
    if previous:
        return previous
    crop = await db["crops"].find_one({"id": payload.crop_id, "user_id": current_user.id})
    if payload.crop_id == "general":
        if not payload.farm_id or not await db["farm_plots"].find_one({"id": payload.farm_id, "user_id": uid}):
            raise HTTPException(404, "Farm not found.")
    elif not crop or (payload.farm_id and payload.farm_id != crop.get("farm_id")):
        raise HTTPException(404, "Crop or farm not found.")
    farm_id = payload.farm_id or (crop.get("farm_id") if isinstance(crop, dict) else None)
    priority = payload.priority if payload.priority in VALID_PRIORITIES else "normal"
    recurrence = payload.recurrence if payload.recurrence in VALID_RECURRENCES else "none"

    new_task = MongoCropTask(
        crop_id=payload.crop_id,
        farm_id=farm_id,
        user_id=current_user.id,
        task_type=payload.task_type,
        title=payload.title,
        description=payload.description,
        scheduled_date=payload.scheduled_date or (datetime.now(timezone.utc) + timedelta(days=1)),
        is_completed=False,
        ai_adjusted=False,
        priority=priority,
        recurrence=recurrence,
    )
    doc = new_task.model_dump()
    doc, created = await idem_write.create(db, "crop_tasks", uid, payload.idempotency_key, payload, doc)
    if not created:
        return doc
    try:
        from app.services.notification_service import send_notification
        sched_str = doc["scheduled_date"].strftime("%d %b %Y") if hasattr(doc["scheduled_date"], "strftime") else str(doc["scheduled_date"])[:10]
        await send_notification(
            db,
            str(current_user.id),
            category="crop",
            title_key="task.created.title",
            body_key="task.created.body",
            params={"task_type": payload.task_type, "title": payload.title, "date": sched_str},
            priority="low",
            entity_id=doc["id"],
            entity_type="crop_task",
            action_url="/crops?tab=tasks",
            dedup_key=f"task_created:{doc['id']}",
            legacy_type="CALENDAR",
        )
    except Exception:
        pass
    return doc


@router.put("/tasks/{task_id}", response_model=CropTaskResponse)
async def update_task(
    task_id: str,
    payload: CropTaskUpdate,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Edit task details, reschedule date, change priority/recurrence, or reopen completed task."""
    existing = await db["crop_tasks"].find_one({"id": task_id, "user_id": current_user.id})
    if not isinstance(existing, dict):
        raise HTTPException(status_code=404, detail="Task not found")

    updates: dict = {}
    if payload.title is not None and payload.title.strip():
        updates["title"] = payload.title.strip()
    if payload.description is not None:
        updates["description"] = payload.description.strip() or None
    if payload.task_type is not None:
        updates["task_type"] = payload.task_type
    if payload.farm_id is not None:
        updates["farm_id"] = payload.farm_id or None
    if payload.crop_id is not None:
        updates["crop_id"] = payload.crop_id
    if payload.scheduled_date is not None:
        updates["scheduled_date"] = payload.scheduled_date
        updates["ai_adjusted"] = False
        updates["reason"] = None
    if payload.priority is not None and payload.priority in VALID_PRIORITIES:
        updates["priority"] = payload.priority
    if payload.recurrence is not None and payload.recurrence in VALID_RECURRENCES:
        updates["recurrence"] = payload.recurrence
    if payload.is_completed is not None:
        updates["is_completed"] = payload.is_completed
        updates["completed_at"] = datetime.now(timezone.utc) if payload.is_completed else None

    if updates:
        await db["crop_tasks"].update_one(
            {"id": task_id, "user_id": current_user.id},
            {"$set": updates},
        )
        existing.update(updates)
        if updates.get("is_completed"):
            try:
                await db["notifications"].update_many(
                    {"user_id": str(current_user.id), "entity_id": task_id, "entity_type": "crop_task"},
                    {"$set": {"is_read": True, "is_resolved": True, "resolved_at": datetime.now(timezone.utc)}},
                )
            except Exception:
                pass
    existing.setdefault("priority", "normal")
    existing.setdefault("recurrence", "none")
    return existing


@router.put("/tasks/{task_id}/complete")
async def complete_task(
    task_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Mark a specific plot task completed and auto-schedule the next cycle if recurring."""
    now_utc = datetime.now(timezone.utc)
    existing = None
    try:
        cand = await db["crop_tasks"].find_one({"id": task_id, "user_id": current_user.id})
        if isinstance(cand, dict):
            existing = cand
    except Exception:
        existing = None

    result = await db["crop_tasks"].update_one(
        {"id": task_id, "user_id": current_user.id},
        {"$set": {"is_completed": True, "completed_at": now_utc}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Task not found")

    try:
        await db["notifications"].update_many(
            {"user_id": str(current_user.id), "entity_id": task_id, "entity_type": "crop_task"},
            {"$set": {"is_read": True, "is_resolved": True, "resolved_at": now_utc}},
        )
    except Exception:
        pass

    next_task_id = None
    if existing and existing.get("recurrence") in ("daily", "every_3_days", "weekly"):
        delta_days = {"daily": 1, "every_3_days": 3, "weekly": 7}[existing["recurrence"]]
        base_dt = existing.get("scheduled_date") or now_utc
        if isinstance(base_dt, str):
            base_dt = datetime.fromisoformat(base_dt.replace("Z", "+00:00"))
        if base_dt.tzinfo is None:
            base_dt = base_dt.replace(tzinfo=timezone.utc)
        next_dt = max(now_utc, base_dt) + timedelta(days=delta_days)
        next_doc = MongoCropTask(
            crop_id=existing.get("crop_id") or "general",
            farm_id=existing.get("farm_id"),
            user_id=current_user.id,
            task_type=existing.get("task_type") or "Inspection",
            title=existing.get("title") or "Farm Task",
            description=existing.get("description"),
            scheduled_date=next_dt,
            is_completed=False,
            ai_adjusted=False,
            priority=existing.get("priority") or "normal",
            recurrence=existing["recurrence"],
        ).model_dump()
        await db["crop_tasks"].insert_one(next_doc)
        next_task_id = next_doc["id"]

    return {"status": "success", "task_id": task_id, "is_completed": True, "next_task_id": next_task_id}


@router.delete("/tasks/{task_id}")
async def delete_task(
    task_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    result = await db["crop_tasks"].delete_one({"id": task_id, "user_id": current_user.id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Task not found")
    return {"status": "deleted"}


async def _fetch_plot_weather_metrics(lat: float, lon: float) -> dict:
    """Fetches real forecast metrics (OWM when configured, else Open-Meteo) for weather-based task adjustment."""
    metrics = {
        "description": "unavailable",
        "will_rain": False,
        "high_wind": False,
        "high_heat": False,
        "rain_probability": 0.0,
        "wind_speed_kmh": 0.0,
        "temp_max": 0.0,
        "source": None,
    }
    api_key = settings.OPENWEATHERMAP_API_KEY
    if api_key:
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                res = await client.get(
                    f"https://api.openweathermap.org/data/2.5/forecast?lat={lat}&lon={lon}&appid={api_key}&units=metric"
                )
                if res.status_code == 200:
                    data = res.json()
                    forecast_list = data.get("list") or []
                    if forecast_list:
                        idx = min(8, len(forecast_list) - 1)
                        slot = forecast_list[idx]
                        desc = slot["weather"][0]["description"].lower()
                        pop = float(slot.get("pop", 0) or 0) * 100
                        wind_kmh = float((slot.get("wind") or {}).get("speed", 0) or 0) * 3.6
                        temp = float((slot.get("main") or {}).get("temp_max") or (slot.get("main") or {}).get("temp") or 0)
                        metrics.update(
                            {
                                "description": desc,
                                "will_rain": pop >= 45 or any(k in desc for k in ("rain", "storm", "drizzle")),
                                "high_wind": wind_kmh > 15,
                                "high_heat": temp >= 35,
                                "rain_probability": round(pop, 1),
                                "wind_speed_kmh": round(wind_kmh, 1),
                                "temp_max": round(temp, 1),
                                "source": "OpenWeatherMap",
                            }
                        )
                        return metrics
        except Exception as e:
            print(f"OWM forecast failed in calendar predict: {e}")

    # Genuine key-free Open-Meteo fallback
    try:
        om_url = (
            f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
            "&daily=weather_code,temperature_2m_max,precipitation_probability_max,wind_speed_10m_max"
            "&forecast_days=2&timezone=auto"
        )
        async with httpx.AsyncClient(timeout=7.0) as client:
            res = await client.get(om_url, headers={"User-Agent": "DrAgriAI/1.0"})
            if res.status_code == 200:
                daily = (res.json() or {}).get("daily") or {}
                idx = 1 if len(daily.get("precipitation_probability_max") or []) > 1 else 0
                pop = float((daily.get("precipitation_probability_max") or [0])[idx] or 0)
                w_code = int((daily.get("weather_code") or [0])[idx] or 0)
                wind_kmh = float((daily.get("wind_speed_10m_max") or [0])[idx] or 0)
                temp_max = float((daily.get("temperature_2m_max") or [0])[idx] or 0)
                desc = get_weather_code_status(w_code).lower()
                metrics.update(
                    {
                        "description": desc,
                        "will_rain": pop >= 45 or w_code in (51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99),
                        "high_wind": wind_kmh > 15,
                        "high_heat": temp_max >= 35,
                        "rain_probability": round(pop, 1),
                        "wind_speed_kmh": round(wind_kmh, 1),
                        "temp_max": round(temp_max, 1),
                        "source": "Open-Meteo",
                    }
                )
    except Exception as e:
        print(f"Open-Meteo forecast failed in calendar predict: {e}")

    return metrics


async def _fetch_rain_signal(lat: float, lon: float) -> tuple[str, bool]:
    m = await _fetch_plot_weather_metrics(lat, lon)
    return m["description"], bool(m["will_rain"])


def _build_stage_tasks(crop: dict, user_id: str, now_utc: datetime) -> list[dict]:
    crop_name = crop.get("crop_name") or "Crop"
    stage = str(crop.get("crop_stage") or "Vegetative").lower()
    farm_id = crop.get("farm_id")
    crop_id = crop["id"]

    if "seed" in stage:
        specs = [
            ("Water", f"Light nursery irrigation for {crop_name}", "Keep root zone evenly moist without waterlogging", 1, "every_3_days"),
            ("Inspection", f"Check seedling emergence & damping-off ({crop_name})", "Inspect stems early morning", 3, "weekly"),
            ("Weed", f"Remove early weeds around {crop_name}", "Clear competing weeds before fertilizer", 4, "none"),
        ]
    elif "flower" in stage:
        specs = [
            ("Water", f"Critical flowering irrigation ({crop_name})", "Consistent moisture improves flower retention", 1, "every_3_days"),
            ("Spray", f"Preventive pest & micronutrient spray ({crop_name})", "Apply Boron / neem spray only during calm morning", 2, "none"),
            ("Fertilize", f"Apply flowering potash feed ({crop_name})", "Potassium boost at blossom onset", 3, "none"),
        ]
    elif "fruit" in stage or "ripen" in stage or "harvest" in stage:
        specs = [
            ("Water", f"Controlled irrigation for {crop_name}", "Avoid excess water near maturity to prevent fruit crack", 1, "every_3_days"),
            ("Inspection", f"Check fruit borer & mature pods ({crop_name})", "Inspect ripening zone and upload scan if spotted", 2, "weekly"),
            ("Harvest", f"Plan harvest window for {crop_name}", "Schedule pickers in cool morning hours", 5, "none"),
        ]
    else:
        specs = [
            ("Water", f"Irrigate {crop_name}", "Irrigate during early morning or evening", 1, "every_3_days"),
            ("Fertilize", f"Apply vegetative nutrients to {crop_name}", "Split basal/top-dress NPK based on soil card", 3, "none"),
            ("Inspection", f"Inspect leaves & scan {crop_name}", "Check underside of leaves for spots or pests", 5, "weekly"),
        ]

    return [
        MongoCropTask(
            crop_id=crop_id,
            farm_id=farm_id,
            user_id=user_id,
            task_type=ttype,
            title=title,
            description=desc,
            scheduled_date=now_utc + timedelta(days=days),
            recurrence=rec,
        ).model_dump()
        for ttype, title, desc, days, rec in specs
    ]


@router.post("/predict", response_model=PredictResponse)
async def predict_calendar_shifts(
    farm_id: Optional[str] = Query(None),
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Generates stage-aware reminders per crop plot and shifts tasks using real plot weather forecast."""
    crop_query = {"user_id": current_user.id}
    if farm_id:
        crop_query["farm_id"] = farm_id
    crops = await db["crops"].find(crop_query).to_list(length=100)
    if not crops:
        return {"message": "No crops found to schedule.", "tasks_shifted": 0, "tasks_created": 0}

    now_utc = datetime.now(timezone.utc)
    active_query = {"user_id": current_user.id, "is_completed": False}
    if farm_id:
        active_query["farm_id"] = farm_id
    active_tasks = await db["crop_tasks"].find(active_query).to_list(length=200)
    crops_with_tasks = {t.get("crop_id") for t in active_tasks}

    new_tasks = []
    for crop in crops:
        if crop["id"] in crops_with_tasks:
            continue
        new_tasks.extend(_build_stage_tasks(crop, current_user.id, now_utc))

    if new_tasks:
        await db["crop_tasks"].insert_many(new_tasks)
        active_tasks = await db["crop_tasks"].find(active_query).to_list(length=200)

    crop_farm_map = {c["id"]: c.get("farm_id") for c in crops}
    farm_weather_cache: dict[str, dict] = {}
    fallback_coords = None
    profile_loc = current_user.village or current_user.district or current_user.location

    tasks_shifted = 0
    last_desc = "unavailable"

    for task in active_tasks:
        fid = task.get("farm_id") or crop_farm_map.get(task.get("crop_id")) or "profile"
        if fid not in farm_weather_cache:
            farm = await db["farm_plots"].find_one({"id": fid, "user_id": current_user.id}) if fid != "profile" else None
            lat = farm.get("latitude") or farm.get("location_lat") if isinstance(farm, dict) else None
            lon = farm.get("longitude") or farm.get("location_lon") if isinstance(farm, dict) else None
            if (lat is None or lon is None) and isinstance(farm, dict):
                plot_place = farm.get("location_name") or farm.get("village")
                if plot_place:
                    lat, lon = await geocode_location(plot_place, settings.OPENWEATHERMAP_API_KEY)
            if lat is None or lon is None:
                if fallback_coords is None and profile_loc:
                    fallback_coords = await geocode_location(profile_loc, settings.OPENWEATHERMAP_API_KEY)
                if fallback_coords and fallback_coords[0] is not None:
                    lat, lon = fallback_coords

            if lat is not None and lon is not None:
                farm_weather_cache[fid] = await _fetch_plot_weather_metrics(float(lat), float(lon))
            else:
                farm_weather_cache[fid] = {"description": "location_unavailable", "will_rain": False, "high_wind": False, "high_heat": False}

        metrics = farm_weather_cache[fid]
        weather_desc = metrics.get("description", "unavailable")
        if weather_desc not in ("unavailable", "location_unavailable"):
            last_desc = f"{weather_desc} (rain {metrics.get('rain_probability', 0)}%, wind {metrics.get('wind_speed_kmh', 0)} km/h)"

        will_rain = bool(metrics.get("will_rain"))
        high_wind = bool(metrics.get("high_wind"))
        high_heat = bool(metrics.get("high_heat"))

        sched = task["scheduled_date"]
        if isinstance(sched, str):
            sched = datetime.fromisoformat(sched.replace("Z", "+00:00"))
        if sched.tzinfo is None:
            sched = sched.replace(tzinfo=timezone.utc)

        if task.get("ai_adjusted"):
            continue

        ttype = task.get("task_type")
        if ttype == "Water" and will_rain:
            await db["crop_tasks"].update_one(
                {"id": task["id"]},
                {
                    "$set": {
                        "scheduled_date": sched + timedelta(days=2),
                        "ai_adjusted": True,
                        "reason": f"Delayed by 2 days due to '{weather_desc}' ({int(metrics.get('rain_probability', 0))}% rain probability).",
                    }
                },
            )
            tasks_shifted += 1
        elif ttype == "Water" and high_heat:
            await db["crop_tasks"].update_one(
                {"id": task["id"]},
                {
                    "$set": {
                        "ai_adjusted": True,
                        "reason": f"Water before 8 AM or after 5 PM ({metrics.get('temp_max', '--')}°C heat reduces afternoon uptake).",
                    }
                },
            )
            tasks_shifted += 1
        elif ttype == "Fertilize" and will_rain:
            await db["crop_tasks"].update_one(
                {"id": task["id"]},
                {
                    "$set": {
                        "scheduled_date": sched + timedelta(days=1),
                        "ai_adjusted": True,
                        "reason": f"Delayed by 1 day to prevent nutrient runoff from '{weather_desc}'.",
                    }
                },
            )
            tasks_shifted += 1
        elif ttype == "Spray" and (will_rain or high_wind):
            cause = "wind drift risk" if high_wind and not will_rain else f"'{weather_desc}' wash-off risk"
            await db["crop_tasks"].update_one(
                {"id": task["id"]},
                {
                    "$set": {
                        "scheduled_date": sched + timedelta(days=1),
                        "ai_adjusted": True,
                        "reason": f"Delayed by 1 day due to {cause} ({metrics.get('wind_speed_kmh', 0)} km/h wind).",
                    }
                },
            )
            tasks_shifted += 1

    return {
        "message": f"AI schedule complete. Plot weather: {last_desc}.",
        "tasks_shifted": tasks_shifted,
        "tasks_created": len(new_tasks),
    }
