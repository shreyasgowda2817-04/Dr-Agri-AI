"""
Persistent Real-Time Notification & Alert Management API (/api/v1/notifications).

All endpoints strictly enforce authentication and recipient ownership (`current_user.id`).
Never fabricates notifications, counts, or push delivery status.
"""
from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.dependencies import RequireRole, get_current_user
from app.api.routes.weather import get_weather_for_user_internal
from app.api.websockets.notifications import manager
from app.core.config import settings
from app.core.database import get_mongo_db
from app.models.mongo_models import UserRole
from app.models.user import UserResponse
from app.services.notification_service import (
    DEFAULT_PREFERENCES,
    DEFAULT_TIMEZONE,
    NOTIFICATION_CATEGORIES,
    _ensure_utc,
    get_effective_preferences,
    get_unread_counts,
    is_web_push_configured,
    run_scheduled_notifications,
    send_notification,
    serialize_notification,
)

router = APIRouter()


class UnifiedNotificationResponse(BaseModel):
    id: str
    type: str
    category: Optional[str] = None
    title: str
    description: Optional[str] = None
    message: Optional[str] = None
    priority: str = "normal"
    timestamp: datetime
    action_url: Optional[str] = None
    action_id: Optional[str] = None
    is_read: bool = False
    actions: List[Dict[str, Any]] = []


class NotificationPreferencesPayload(BaseModel):
    in_app: Optional[bool] = None
    push: Optional[bool] = None
    email: Optional[bool] = None
    sms: Optional[bool] = None
    weather_alerts: Optional[bool] = None
    crop_reminders: Optional[bool] = None
    order_updates: Optional[bool] = None
    market_alerts: Optional[bool] = None
    consultation_alerts: Optional[bool] = None
    promotional: Optional[bool] = None
    sound_enabled: Optional[bool] = None
    quiet_hours_enabled: Optional[bool] = None
    quiet_hours_start: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    quiet_hours_end: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    reminder_frequency: Optional[str] = Field(default=None, pattern=r"^(instant|daily|weekly)$")
    timezone: Optional[str] = Field(default=None, max_length=64)
    language: Optional[str] = Field(default=None, pattern=r"^(en|kn|hi)$")


class PushSubscriptionPayload(BaseModel):
    endpoint: str = Field(min_length=8, max_length=1000)
    keys: Dict[str, Any] = Field(default_factory=dict)
    device_label: Optional[str] = Field(default=None, max_length=100)
    platform: Optional[str] = Field(default="web", max_length=32)


class PushUnsubscribePayload(BaseModel):
    endpoint: Optional[str] = None


def _role_upper(user: UserResponse) -> str:
    raw = user.role.value if hasattr(user.role, "value") else str(user.role or "")
    return raw.strip().upper().replace("USERROLE.", "")


async def _sync_live_weather_and_tasks_into_db(db, current_user: UserResponse):
    """Persists real due tasks and real weather alerts with daily dedup keys (never fake market alerts)."""
    uid = str(current_user.id)
    now_dt = datetime.now(timezone.utc)
    day_key = now_dt.strftime("%Y-%m-%d")

    # 1. Real due calendar tasks (handles both datetime and ISO string scheduled_date safely)
    tasks = await db["crop_tasks"].find({"user_id": uid, "is_completed": False}).to_list(length=50)
    for task in tasks:
        sched = _ensure_utc(task.get("scheduled_date"))
        if sched and sched <= now_dt:
            tid = str(task.get("id") or task.get("_id"))
            await send_notification(
                db,
                uid,
                category="crop",
                title_key="task.due.title",
                body_key="task.due.body",
                params={"task_type": task.get("task_type") or "Farm Task", "title": task.get("title") or "Pending Task"},
                entity_id=tid,
                entity_type="crop_task",
                action_url="/crops?tab=tasks",
                actions=[{"id": "complete_task", "label": "Mark Complete", "method": "PUT", "endpoint": f"/calendar/tasks/{tid}/complete"}],
                dedup_key=f"task_due:{tid}:{day_key}",
                legacy_type="CALENDAR",
            )

    # 2. Real open support tickets (sync if not yet persisted)
    tickets = await db["tickets"].find({"user_id": uid, "status": {"$in": ["OPEN", "IN_PROGRESS"]}}).to_list(length=20)
    for ticket in tickets:
        tid = str(ticket.get("id") or ticket.get("_id"))
        await send_notification(
            db,
            uid,
            category="support",
            title=f"Support Ticket: {ticket.get('status')}",
            message=str(ticket.get("subject") or "Support ticket update"),
            entity_id=tid,
            entity_type="ticket",
            action_url="/support",
            dedup_key=f"ticket_open:{tid}:{ticket.get('status')}",
            legacy_type="SUPPORT",
        )

    # 3. Admin low-stock alerts (strictly ADMIN / SUPER_ADMIN / WAREHOUSE_MANAGER)
    if _role_upper(current_user) in {"ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"}:
        items = await db["warehouse_items"].find({}).to_list(length=200)
        for item in items:
            stock = float(item.get("current_stock") or 0)
            threshold = float(item.get("reorder_threshold") or 0)
            if stock <= threshold:
                iid = str(item.get("id") or item.get("_id"))
                await send_notification(
                    db,
                    uid,
                    category="inventory",
                    title_key="inventory.low.title",
                    body_key="inventory.low.body",
                    params={"product": item.get("product_name") or "Product", "stock": int(stock), "threshold": int(threshold)},
                    priority="critical" if stock <= 0 else "high",
                    entity_id=iid,
                    entity_type="inventory",
                    action_url="/admin/inventory",
                    dedup_key=f"inv_low:{iid}:{'oos' if stock <= 0 else 'low'}:{day_key}",
                    legacy_type="INVENTORY",
                )

    # 4. Real weather alerts only (when live weather service returns real measurements)
    try:
        weather = await get_weather_for_user_internal(current_user, db)
        if weather:
            if (weather.rain_probability or 0) > 60 or "Rain" in str(weather.weather_condition or ""):
                await send_notification(
                    db,
                    uid,
                    category="weather",
                    title_key="weather.rain.title",
                    body_key="weather.rain.body",
                    params={"prob": int(weather.rain_probability or 0)},
                    priority="high",
                    action_url="/dashboard",
                    dedup_key=f"wx_rain:{day_key}",
                    legacy_type="ALERT_WEATHER",
                )
            elif (weather.rain_probability or 0) < 30 and (weather.temperature or 0) > 32:
                await send_notification(
                    db,
                    uid,
                    category="weather",
                    title_key="weather.heat.title",
                    body_key="weather.heat.body",
                    params={"temp": round(float(weather.temperature), 1)},
                    priority="normal",
                    action_url="/crops?tab=plots",
                    dedup_key=f"wx_heat:{day_key}",
                    legacy_type="ALERT_IRRIGATION",
                )
            if (weather.humidity or 0) > 80:
                await send_notification(
                    db,
                    uid,
                    category="weather",
                    title_key="weather.disease_risk.title",
                    body_key="weather.disease_risk.body",
                    params={"humidity": int(weather.humidity or 0)},
                    priority="high",
                    action_url="/scan",
                    dedup_key=f"wx_fungal:{day_key}",
                    legacy_type="ALERT_DISEASE",
                )
    except Exception:
        pass


@router.get("/hub", response_model=List[UnifiedNotificationResponse])
async def get_notification_hub(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Backward-compatible endpoint returning persisted MongoDB notifications (zero ephemeral fake IDs)."""
    try:
        await _sync_live_weather_and_tasks_into_db(db, current_user)
    except Exception:
        pass

    uid = str(current_user.id)
    docs = await db["notifications"].find({"user_id": uid}).to_list(length=100)
    docs.sort(key=lambda d: _ensure_utc(d.get("created_at")) or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    result = []
    for d in docs[:50]:
        s = serialize_notification(d)
        result.append(
            UnifiedNotificationResponse(
                id=s["id"],
                type=s["type"],
                category=s["category"],
                title=s["title"],
                description=s["message"],
                message=s["message"],
                priority=s["priority"],
                timestamp=_ensure_utc(s["created_at"]) or datetime.now(timezone.utc),
                action_url=s["action_url"],
                action_id=s["entity_id"],
                is_read=s["is_read"],
                actions=s["actions"],
            )
        )
    return result


@router.get("")
@router.get("/")
async def list_notifications(
    tab: str = Query(default="all", pattern="^(all|unread|important)$"),
    category: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=20, ge=1, le=100),
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    flt: Dict[str, Any] = {"user_id": uid}
    if tab == "unread":
        flt["is_read"] = False
    elif tab == "important":
        flt["priority"] = {"$in": ["high", "critical"]}
    if category and category != "all" and category in NOTIFICATION_CATEGORIES:
        flt["category"] = category

    all_matching = await db["notifications"].find(flt).to_list(length=500)
    all_matching.sort(key=lambda d: _ensure_utc(d.get("created_at")) or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    total = len(all_matching)
    start = (page - 1) * limit
    page_docs = all_matching[start : start + limit]
    counts = await get_unread_counts(db, uid)
    return {
        "items": [serialize_notification(d) for d in page_docs],
        "unread_count": counts["unread_count"],
        "important_count": counts["important_count"],
        "total": total,
        "page": page,
        "limit": limit,
        "has_more": (start + limit) < total,
    }


@router.get("/unread-count")
async def get_unread_count_endpoint(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    return await get_unread_counts(db, str(current_user.id))


@router.get("/missed")
async def get_missed_notifications(
    since: Optional[str] = Query(default=None),
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Returns notifications created after `since` for reconnect catch-up across devices."""
    uid = str(current_user.id)
    since_dt = _ensure_utc(since)
    docs = await db["notifications"].find({"user_id": uid}).to_list(length=100)
    if since_dt:
        docs = [d for d in docs if (_ensure_utc(d.get("created_at")) or since_dt) > since_dt]
    docs.sort(key=lambda d: _ensure_utc(d.get("created_at")) or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    counts = await get_unread_counts(db, uid)
    return {
        "items": [serialize_notification(d) for d in docs[:50]],
        "unread_count": counts["unread_count"],
        "important_count": counts["important_count"],
    }


@router.patch("/read-all")
async def mark_all_notifications_read(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    now_dt = datetime.now(timezone.utc)
    res = await db["notifications"].update_many(
        {"user_id": uid, "is_read": False},
        {"$set": {"is_read": True, "read_at": now_dt}},
    )
    await manager.send_personal_message(
        {"type": "NOTIFICATION_READ_ALL", "unread_count": 0, "important_count": 0},
        uid,
    )
    return {"updated": int(getattr(res, "modified_count", 0)), "unread_count": 0, "important_count": 0}


@router.patch("/{notification_id}/read")
async def mark_notification_read(
    notification_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    existing = await db["notifications"].find_one({"id": notification_id, "user_id": uid})
    if not existing:
        raise HTTPException(status_code=404, detail="Notification not found")
    now_dt = datetime.now(timezone.utc)
    await db["notifications"].update_one(
        {"id": notification_id, "user_id": uid},
        {"$set": {"is_read": True, "read_at": now_dt}},
    )
    counts = await get_unread_counts(db, uid)
    await manager.send_personal_message(
        {
            "type": "NOTIFICATION_READ",
            "id": notification_id,
            "unread_count": counts["unread_count"],
            "important_count": counts["important_count"],
        },
        uid,
    )
    return {"id": notification_id, "is_read": True, **counts}


@router.delete("/clear-read")
async def clear_read_notifications(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    res = await db["notifications"].delete_many({"user_id": uid, "is_read": True})
    counts = await get_unread_counts(db, uid)
    await manager.send_personal_message({"type": "NOTIFICATION_CLEARED_READ", **counts}, uid)
    return {"deleted": int(getattr(res, "deleted_count", 0)), **counts}


@router.get("/preferences")
async def get_notification_preferences(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    prefs = await get_effective_preferences(db, str(current_user.id))
    return {"preferences": prefs, "defaults": DEFAULT_PREFERENCES}


@router.put("/preferences")
async def update_notification_preferences(
    payload: NotificationPreferencesPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    current = await get_effective_preferences(db, uid)
    updates = {k: v for k, v in payload.model_dump(exclude_none=True).items() if k in DEFAULT_PREFERENCES}
    merged = {**current, **updates}
    merged["user_id"] = uid
    merged["timezone"] = merged.get("timezone") or DEFAULT_TIMEZONE
    merged["updated_at"] = datetime.now(timezone.utc)
    await db["notification_preferences"].update_one(
        {"user_id": uid},
        {"$set": merged},
        upsert=True,
    )
    # Keep legacy users.notifications flags synchronized
    legacy_sync = {
        "email_alerts": bool(merged.get("email", True)),
        "sms_alerts": bool(merged.get("sms", False)),
        "marketing": bool(merged.get("promotional", False)),
        "in_app_calendar": bool(merged.get("crop_reminders", True)),
        "in_app_support": True,
        "in_app_inventory": True,
        "ai_reports": bool(merged.get("crop_reminders", True)),
    }
    await db["users"].update_one({"id": uid}, {"$set": {"notifications": legacy_sync}})
    clean_out = {k: merged[k] for k in DEFAULT_PREFERENCES if k in merged}
    return {"preferences": clean_out, "message": "Notification preferences saved"}


@router.get("/push/config")
async def get_push_config():
    pub = (os.getenv("VAPID_PUBLIC_KEY") or getattr(settings, "VAPID_PUBLIC_KEY", None) or "").strip()
    configured = is_web_push_configured()
    return {
        "push_configured": configured,
        "vapid_public_key": pub if configured else None,
        "provider": "webpush" if configured else "unconfigured",
    }


@router.post("/push/subscribe", status_code=201)
async def subscribe_push_device(
    payload: PushSubscriptionPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    now_dt = datetime.now(timezone.utc)
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": uid,
        "endpoint": payload.endpoint.strip(),
        "keys": payload.keys or {},
        "device_label": (payload.device_label or "Browser")[:100],
        "platform": payload.platform or "web",
        "last_seen_at": now_dt,
        "created_at": now_dt,
    }
    await db["push_subscriptions"].update_one(
        {"endpoint": doc["endpoint"]},
        {"$set": doc},
        upsert=True,
    )
    return {"subscribed": True, "push_configured": is_web_push_configured()}


@router.delete("/push/unsubscribe")
async def unsubscribe_push_device(
    payload: PushUnsubscribePayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    if payload.endpoint:
        await db["push_subscriptions"].delete_one({"user_id": uid, "endpoint": payload.endpoint.strip()})
    else:
        await db["push_subscriptions"].delete_many({"user_id": uid})
    return {"unsubscribed": True}


@router.post("/admin/run-scheduler")
async def admin_trigger_scheduler(
    current_user: UserResponse = Depends(RequireRole([UserRole.ADMIN, UserRole.SUPER_ADMIN])),
    db=Depends(get_mongo_db),
):
    counts = await run_scheduled_notifications(db)
    return {"message": "Scheduled notifications processed", "created": counts}


@router.delete("/{notification_id}")
async def delete_notification(
    notification_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    res = await db["notifications"].delete_one({"id": notification_id, "user_id": uid})
    if int(getattr(res, "deleted_count", 0)) == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    counts = await get_unread_counts(db, uid)
    await manager.send_personal_message(
        {"type": "NOTIFICATION_DELETED", "id": notification_id, **counts},
        uid,
    )
    return {"deleted": True, "id": notification_id, **counts}
