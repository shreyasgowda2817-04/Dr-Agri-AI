"""
Admin & Warehouse Delivery Management API (/api/v1/admin/delivery/...).

Provides:
- Real MongoDB delivery metrics (9 KPIs)
- Full order lifecycle state machine transitions (ADMIN, SUPER_ADMIN, WAREHOUSE_MANAGER)
- Eligible partner ranking & atomic manual assignment / reassignment
- Configurable automatic assignment & expired offer cascading
- Delivery Partner CRUD, verification, suspension, capacity, service areas, vehicle mgmt
- Live fleet tracking with real last-updated & stale detection
- Failed delivery attempts, rescheduling, return workflow
- Partner earnings ledger & COD cash reconciliation
- Delivery performance reports & persisted delivery settings
"""
from __future__ import annotations

import uuid
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.dependencies import RequireRole
from app.core.database import get_mongo_db
from app.core.security import get_password_hash
from app.models.mongo_models import MongoUser, UserRole
from app.models.user import UserResponse
from app.services.delivery_engine import (
    ACTIVE_DELIVERY_STATUSES,
    ALLOWED_TRANSITIONS,
    FAILURE_REASONS,
    LIVE_TRACKING_STATUSES,
    VEHICLE_TYPES,
    _ensure_utc,
    attempt_auto_assign_order,
    classify_bucket,
    emit_delivery_event,
    expire_stale_delivery_offers,
    extract_order_coords,
    get_delivery_settings,
    haversine_km,
    normalize_delivery_status,
    normalize_role,
    record_status_event,
    score_eligible_partners,
    serialize_dt,
    validate_coords,
    validate_transition,
)

router = APIRouter()

ADMIN_OR_WAREHOUSE = [UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.WAREHOUSE_MANAGER]
ADMIN_ONLY = [UserRole.ADMIN, UserRole.SUPER_ADMIN]


def _clean_doc(doc: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(doc)
    out.pop("_id", None)
    return out


async def _write_audit(db, actor: UserResponse, action: str, target_type: str, target_id: str, details: Dict[str, Any]):
    try:
        await db["audit_logs"].insert_one({
            "id": str(uuid.uuid4()),
            "admin_id": str(actor.id),
            "admin_name": actor.name,
            "admin_email": actor.email,
            "action": action,
            "target_type": target_type,
            "target_id": str(target_id),
            "details": details,
            "created_at": datetime.now(timezone.utc),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
    except Exception:
        pass


def _resolve_payment_status(order: Dict[str, Any]) -> str:
    explicit = order.get("payment_status")
    if explicit:
        return str(explicit).lower()
    method = str(order.get("payment_method") or "online").lower()
    st = str(order.get("status") or "").lower()
    if st == "refunded":
        return "refunded"
    if st == "refund_pending":
        return "refund_pending"
    if method == "cod":
        return "cod_collected" if order.get("cod_collected") else "cod_pending"
    if order.get("razorpay_payment_id") or st == "completed":
        return "paid"
    return "pending"


async def _build_enriched_orders(db, limit: int = 500) -> List[Dict[str, Any]]:
    orders = await db["orders"].find().sort("created_at", -1).limit(limit).to_list(length=limit)
    shipments = await db["shipments"].find().to_list(length=1000)
    users = await db["users"].find().to_list(length=1000)
    partners = await db["delivery_partners"].find().to_list(length=500)
    attempts = await db["delivery_attempts"].find().to_list(length=2000)

    sh_map = {str(s.get("order_id")): s for s in shipments}
    user_map = {str(u.get("id") or u.get("_id")): u for u in users}
    partner_map = {str(p.get("user_id") or p.get("id")): p for p in partners}
    attempt_counts: Counter = Counter(str(a.get("order_id")) for a in attempts)

    rows: List[Dict[str, Any]] = []
    for o in orders:
        oid = str(o.get("id") or o.get("_id") or "")
        # Exclude pure digital subscriptions from physical logistics queues
        if str(o.get("order_type") or "").lower() == "subscription":
            continue
        items = o.get("items") or []
        if items and all(str(it.get("id") or "").startswith("sub_") for it in items):
            continue
        sh = sh_map.get(oid, {})
        customer = user_map.get(str(o.get("user_id") or ""), {})
        driver_id = sh.get("driver_id") or o.get("assigned_driver_id")
        driver = user_map.get(str(driver_id or ""), {}) if driver_id else {}
        partner = partner_map.get(str(driver_id or ""), {}) if driver_id else {}

        display_address, lat, lng, has_coords = extract_order_coords(sh, o)
        d_status = normalize_delivery_status(o.get("delivery_status") or o.get("status"), sh.get("delivery_status") or sh.get("status"))
        p_status = _resolve_payment_status(o)

        rows.append({
            "id": str(sh.get("id") or oid),
            "order_id": oid,
            "order_ref": o.get("order_ref") or oid,
            "customer_id": str(o.get("user_id") or ""),
            "customer_name": customer.get("name") or o.get("buyer_name") or "Customer",
            "customer_phone": customer.get("phone") or o.get("buyer_phone"),
            "shipping_address": display_address,
            "village": o.get("village"),
            "taluk": o.get("taluk"),
            "district": o.get("district"),
            "pincode": o.get("pincode"),
            "landmark": o.get("landmark"),
            "delivery_instructions": o.get("delivery_instructions"),
            "lat": lat,
            "lng": lng,
            "has_coordinates": has_coords,
            "items": items,
            "items_count": sum(int(it.get("quantity", 1)) for it in items),
            "total_amount": round(float(o.get("total_amount") or 0.0), 2),
            "delivery_fee": round(float(o.get("delivery_fee") or 0.0), 2),
            "payment_method": str(o.get("payment_method") or "online").lower(),
            "payment_status": p_status,
            "cod_collected": bool(sh.get("cod_collected") or o.get("cod_collected")),
            "delivery_status": d_status,
            "status": d_status,
            "bucket": classify_bucket(d_status),
            "assignment_status": sh.get("assignment_status") or ("assigned" if driver_id else "unassigned"),
            "assignment_mode": sh.get("assignment_mode"),
            "driver_id": str(driver_id) if driver_id else None,
            "driver_name": driver.get("name"),
            "driver_phone": driver.get("phone"),
            "driver_vehicle": partner.get("vehicle_type"),
            "expected_delivery": serialize_dt(sh.get("estimated_delivery") or o.get("expected_delivery")),
            "offer_expires_at": serialize_dt(sh.get("offer_expires_at")),
            "assigned_at": serialize_dt(sh.get("assigned_at")),
            "picked_up_at": serialize_dt(sh.get("picked_up_at")),
            "started_at": serialize_dt(sh.get("started_at")),
            "delivered_at": serialize_dt(sh.get("delivered_at")),
            "created_at": serialize_dt(o.get("created_at")),
            "updated_at": serialize_dt(sh.get("updated_at") or o.get("updated_at") or o.get("created_at")),
            "attempts_count": attempt_counts.get(oid, 0),
            "issue_reason": sh.get("issue_reason"),
            "issue_notes": sh.get("issue_notes"),
            "pod_signature_url": sh.get("pod_signature_url"),
            "proof_photo_url": sh.get("proof_photo_url"),
            "allowed_transitions": sorted(ALLOWED_TRANSITIONS.get(d_status, frozenset())),
        })
    return rows


# ---------------------------------------------------------------------------
# Request Schemas
# ---------------------------------------------------------------------------

class TransitionRequest(BaseModel):
    status: str
    reason: Optional[str] = Field(default=None, max_length=400)


class AssignOrderRequest(BaseModel):
    driver_id: str
    expected_delivery: Optional[str] = None
    reason: Optional[str] = None


class RescheduleRequest(BaseModel):
    expected_delivery: str
    reason: Optional[str] = Field(default=None, max_length=300)


class CreatePartnerRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: str = Field(min_length=4, max_length=180)
    password: str = Field(min_length=6, max_length=120)
    phone: Optional[str] = None
    service_areas: List[str] = Field(default_factory=list)
    vehicle_type: str = "Bike"
    vehicle_number: Optional[str] = None
    max_capacity: int = Field(default=8, ge=1, le=50)
    is_verified: bool = False


class UpdatePartnerRequest(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    service_areas: Optional[List[str]] = None
    vehicle_type: Optional[str] = None
    vehicle_number: Optional[str] = None
    max_capacity: Optional[int] = Field(default=None, ge=1, le=50)
    is_online: Optional[bool] = None


class PartnerVerifyRequest(BaseModel):
    is_verified: bool


class PartnerSuspendRequest(BaseModel):
    is_suspended: bool
    reason: Optional[str] = None


class ReturnActionRequest(BaseModel):
    action: str  # approve | reject | assign_pickup | mark_received | refund
    driver_id: Optional[str] = None
    notes: Optional[str] = None
    restock: bool = True
    issue_replacement: bool = False


class DeliverySettingsUpdate(BaseModel):
    pickup_name: Optional[str] = None
    pickup_address: Optional[str] = None
    pickup_lat: Optional[float] = None
    pickup_lng: Optional[float] = None
    auto_assign_enabled: Optional[bool] = None
    offer_timeout_seconds: Optional[int] = Field(default=None, ge=30, le=3600)
    otp_ttl_minutes: Optional[int] = Field(default=None, ge=5, le=180)
    otp_max_attempts: Optional[int] = Field(default=None, ge=1, le=10)
    base_delivery_fee: Optional[float] = Field(default=None, ge=0)
    per_km_fee: Optional[float] = Field(default=None, ge=0)
    free_delivery_threshold: Optional[float] = Field(default=None, ge=0)
    partner_commission_base: Optional[float] = Field(default=None, ge=0)
    partner_per_km_bonus: Optional[float] = Field(default=None, ge=0)
    default_partner_capacity: Optional[int] = Field(default=None, ge=1, le=50)
    return_window_days: Optional[int] = Field(default=None, ge=1, le=60)
    stale_location_seconds: Optional[int] = Field(default=None, ge=30, le=1800)


# ---------------------------------------------------------------------------
# 1. Dashboard Metrics
# ---------------------------------------------------------------------------

def _diagnose_dispatch_blocker(partners: List[Dict[str, Any]]) -> tuple[Optional[str], Optional[str]]:
    if not partners:
        return "no_partners_registered", "No delivery partners are registered yet."
    if any(p.get("eligible") for p in partners):
        return None, None
    active_p = [p for p in partners if p.get("is_active") and not p.get("is_suspended")]
    if not active_p:
        return "all_partners_suspended", "All registered delivery partners are inactive or suspended."
    online_p = [p for p in active_p if p.get("is_online")]
    if not online_p:
        return "all_partners_offline", "All active delivery partners are currently offline. Partners must toggle Online Duty or be manually assigned."
    verified_p = [p for p in online_p if p.get("is_verified")]
    if not verified_p:
        return "partners_unverified", "Online delivery partners await admin profile verification."
    area_p = [p for p in verified_p if p.get("area_match")]
    if not area_p:
        return "service_area_mismatch", "No online verified partner covers this delivery district/PIN service area."
    return "capacity_exhausted", "All matching online verified partners have reached maximum active delivery capacity."


@router.get("/metrics")
async def get_delivery_metrics(
    current_user: UserResponse = Depends(RequireRole(ADMIN_OR_WAREHOUSE)),
    db=Depends(get_mongo_db),
):
    raw_orders_total = await db["orders"].count_documents({})
    rows = await _build_enriched_orders(db, limit=1000)
    today = datetime.now(timezone.utc).date()

    partners = await db["delivery_partners"].find().to_list(length=500)
    online_partners = sum(
        1 for p in partners if p.get("is_online") and not p.get("is_suspended")
    )
    pending_returns = await db["delivery_returns"].count_documents(
        {"status": {"$in": ["requested", "approved", "in_transit"]}}
    )

    delivered_today = 0
    for r in rows:
        if r["delivery_status"] == "Delivered" and r.get("delivered_at"):
            dt = _ensure_utc(r["delivered_at"])
            if dt and dt.date() == today:
                delivered_today += 1

    excluded_digital = max(0, int(raw_orders_total) - len(rows))
    unpaid_pending = sum(
        1
        for r in rows
        if r["payment_method"] != "cod" and r["payment_status"] == "pending"
    )
    scope_note = (
        f"{len(rows)} physical delivery order(s)"
        + (f" ({excluded_digital} digital subscription order(s) excluded from logistics)" if excluded_digital > 0 else "")
    )

    return {
        "total_orders": len(rows),
        "raw_platform_orders": int(raw_orders_total),
        "excluded_digital_orders": excluded_digital,
        "unpaid_pending_orders": unpaid_pending,
        "scope_note": scope_note,
        "unassigned_orders": sum(
            1
            for r in rows
            if not r["driver_id"]
            and r["delivery_status"]
            in {"Order Placed", "Confirmed", "Processing", "Packed", "Ready for Pickup", "Rescheduled"}
        ),
        "assigned_orders": sum(
            1 for r in rows if r["driver_id"] and r["delivery_status"] in {"Assigned", "Accepted"}
        ),
        "ready_for_pickup": sum(1 for r in rows if r["delivery_status"] == "Ready for Pickup"),
        "out_for_delivery": sum(1 for r in rows if r["delivery_status"] in {"Picked Up", "Out for Delivery"}),
        "delivered_today": delivered_today,
        "failed_deliveries": sum(1 for r in rows if r["delivery_status"] == "Delivery Failed"),
        "online_delivery_partners": online_partners,
        "pending_returns": int(pending_returns),
    }


# ---------------------------------------------------------------------------
# 2. Orders Queue & State Machine Transitions
# ---------------------------------------------------------------------------

@router.get("/orders")
async def list_delivery_orders(
    status: Optional[str] = Query(default=None),
    unassigned: bool = Query(default=False),
    search: Optional[str] = Query(default=None),
    current_user: UserResponse = Depends(RequireRole(ADMIN_OR_WAREHOUSE)),
    db=Depends(get_mongo_db),
):
    rows = await _build_enriched_orders(db, limit=500)
    if unassigned:
        rows = [
            r
            for r in rows
            if not r["driver_id"]
            and r["delivery_status"]
            in {"Order Placed", "Confirmed", "Processing", "Packed", "Ready for Pickup", "Rescheduled"}
        ]
    if status and status.strip().lower() not in {"all", ""}:
        q = status.strip().lower()
        rows = [
            r
            for r in rows
            if r["delivery_status"].lower() == q or r["bucket"].lower() == q
        ]
    if search and search.strip():
        s = search.strip().lower()
        rows = [
            r
            for r in rows
            if s in str(r["order_ref"]).lower()
            or s in str(r["customer_name"]).lower()
            or s in str(r["shipping_address"]).lower()
            or s in str(r.get("driver_name") or "").lower()
        ]
    return {"orders": rows, "total": len(rows)}


@router.get("/orders/{order_id}/history")
async def get_order_history_and_attempts(
    order_id: str,
    current_user: UserResponse = Depends(RequireRole(ADMIN_OR_WAREHOUSE)),
    db=Depends(get_mongo_db),
):
    history = await db["delivery_status_history"].find({"order_id": order_id}).sort("timestamp", 1).to_list(length=200)
    attempts = await db["delivery_attempts"].find({"order_id": order_id}).sort("attempt_number", 1).to_list(length=50)
    assignments = await db["delivery_assignments"].find({"order_id": order_id}).sort("offered_at", -1).to_list(length=50)

    def _fmt(arr):
        out = []
        for item in arr:
            d = _clean_doc(item)
            for k in ("timestamp", "offered_at", "expires_at", "responded_at"):
                if k in d and d[k] is not None:
                    d[k] = serialize_dt(d[k])
            out.append(d)
        return out

    return {
        "order_id": order_id,
        "history": _fmt(history),
        "attempts": _fmt(attempts),
        "assignments": _fmt(assignments),
    }


@router.patch("/orders/{order_id}/transition")
async def transition_order_status(
    order_id: str,
    payload: TransitionRequest,
    current_user: UserResponse = Depends(RequireRole(ADMIN_OR_WAREHOUSE)),
    db=Depends(get_mongo_db),
):
    order = await db["orders"].find_one({"$or": [{"id": order_id}, {"order_ref": order_id}]})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    oid = str(order["id"])
    shipment = await db["shipments"].find_one({"order_id": oid})
    if not shipment:
        shipment = {
            "id": str(uuid.uuid4()),
            "order_id": oid,
            "status": "Order Placed",
            "delivery_status": "Order Placed",
            "updated_at": datetime.now(timezone.utc),
        }
        await db["shipments"].insert_one(shipment)

    cur_status = normalize_delivery_status(
        order.get("delivery_status") or order.get("status"),
        shipment.get("delivery_status") or shipment.get("status"),
    )
    ok, err = validate_transition(cur_status, payload.status, current_user.role)
    if not ok:
        raise HTTPException(status_code=400, detail=err)

    now_dt = datetime.now(timezone.utc)
    sh_updates: Dict[str, Any] = {
        "delivery_status": payload.status,
        "status": payload.status,
        "updated_at": now_dt,
    }
    ord_updates: Dict[str, Any] = {
        "delivery_status": payload.status,
        "updated_at": now_dt,
    }
    if payload.status == "Cancelled":
        ord_updates["status"] = "cancelled"
        sh_updates["driver_id"] = None
        sh_updates["assignment_status"] = "cancelled"
    elif payload.status == "Delivered":
        sh_updates["delivered_at"] = now_dt
        ord_updates["status"] = "delivered"

    await db["shipments"].update_one({"order_id": oid}, {"$set": sh_updates})
    await db["orders"].update_one({"id": oid}, {"$set": ord_updates})
    await record_status_event(
        db,
        order_id=oid,
        order_ref=str(order.get("order_ref") or oid),
        from_status=cur_status,
        to_status=payload.status,
        actor_id=str(current_user.id),
        actor_role=normalize_role(current_user.role),
        reason=payload.reason,
    )
    await _write_audit(
        db,
        current_user,
        "DELIVERY_STATUS_TRANSITION",
        "order",
        oid,
        {"from": cur_status, "to": payload.status, "reason": payload.reason},
    )
    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {
            "order_id": oid,
            "order_ref": order.get("order_ref"),
            "status": payload.status,
            "message": f"Order {order.get('order_ref')} updated to {payload.status}.",
        },
        target_user_ids=[str(order.get("user_id")), str(shipment.get("driver_id") or "")],
        notify_admins=True,
    )

    # Optionally auto-assign when moving into Ready for Pickup
    auto_result = None
    if payload.status == "Ready for Pickup":
        cfg = await get_delivery_settings(db)
        if cfg.get("auto_assign_enabled") and not shipment.get("driver_id"):
            auto_result = await attempt_auto_assign_order(
                db, oid, actor_id=str(current_user.id), actor_role=normalize_role(current_user.role)
            )

    return {
        "message": f"Order moved to {payload.status}",
        "order_id": oid,
        "order_ref": order.get("order_ref"),
        "delivery_status": payload.status,
        "auto_assignment": auto_result,
    }


# ---------------------------------------------------------------------------
# 3. Manual & Auto Assignment + Reassignment + Reschedule
# ---------------------------------------------------------------------------

@router.get("/eligible-partners/{order_id}")
async def get_eligible_partners(
    order_id: str,
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    order = await db["orders"].find_one({"$or": [{"id": order_id}, {"order_ref": order_id}]})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    shipment = await db["shipments"].find_one({"order_id": str(order["id"])})
    partners = await score_eligible_partners(db, order, shipment=shipment)
    blocker_code, blocker_msg = _diagnose_dispatch_blocker(partners)
    return {
        "order_id": str(order["id"]),
        "order_ref": order.get("order_ref"),
        "partners": partners,
        "dispatch_blocker": blocker_code,
        "dispatch_blocker_message": blocker_msg,
    }


@router.post("/orders/{order_id}/assign")
async def manual_assign_delivery(
    order_id: str,
    payload: AssignOrderRequest,
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    order = await db["orders"].find_one({"$or": [{"id": order_id}, {"order_ref": order_id}]})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    oid = str(order["id"])

    driver = await db["users"].find_one({"id": payload.driver_id, "role": "DELIVERY_PARTNER"})
    if not driver or driver.get("is_active") is False:
        raise HTTPException(status_code=404, detail="Active delivery partner account not found.")

    partner_doc = await db["delivery_partners"].find_one({"user_id": payload.driver_id})
    if partner_doc and partner_doc.get("is_suspended"):
        raise HTTPException(status_code=400, detail="Selected delivery partner is currently suspended.")

    shipment = await db["shipments"].find_one({"order_id": oid})
    if not shipment:
        shipment = {
            "id": str(uuid.uuid4()),
            "order_id": oid,
            "status": "Order Placed",
            "delivery_status": "Order Placed",
            "updated_at": datetime.now(timezone.utc),
        }
        await db["shipments"].insert_one(shipment)

    cur_status = normalize_delivery_status(
        order.get("delivery_status") or order.get("status"),
        shipment.get("delivery_status") or shipment.get("status"),
    )
    if cur_status in {"Delivered", "Returned", "Cancelled", "Picked Up", "Out for Delivery"}:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot assign or reassign order while status is '{cur_status}'.",
        )

    prev_driver_id = shipment.get("driver_id")
    now_dt = datetime.now(timezone.utc)
    cfg = await get_delivery_settings(db)
    timeout_sec = max(30, int(cfg.get("offer_timeout_seconds", 120)))
    expires_at = now_dt + timedelta(seconds=timeout_sec)

    est_dt = _ensure_utc(payload.expected_delivery) if payload.expected_delivery else (
        _ensure_utc(shipment.get("estimated_delivery")) or (now_dt + timedelta(days=2))
    )

    # Atomic update prevents conflicting simultaneous assignments to the same version
    updated = await db["shipments"].find_one_and_update(
        {"order_id": oid, "delivery_status": {"$nin": ["Delivered", "Returned", "Cancelled"]}},
        {
            "$set": {
                "driver_id": payload.driver_id,
                "delivery_status": "Assigned",
                "status": "Assigned",
                "assignment_status": "assigned",
                "assignment_mode": "manual",
                "assigned_at": now_dt,
                "assigned_by": str(current_user.id),
                "offer_expires_at": expires_at,
                "estimated_delivery": est_dt,
                "updated_at": now_dt,
            }
        },
        return_document=True,
    )
    if not updated:
        raise HTTPException(status_code=409, detail="Order could not be assigned due to a concurrent update.")

    if prev_driver_id and str(prev_driver_id) != str(payload.driver_id):
        await db["delivery_assignments"].update_many(
            {"order_id": oid, "driver_id": str(prev_driver_id), "status": {"$in": ["offered", "assigned", "accepted"]}},
            {"$set": {"status": "reassigned", "responded_at": now_dt}},
        )
        await emit_delivery_event(
            "DELIVERY_REASSIGNED",
            {
                "order_id": oid,
                "order_ref": order.get("order_ref"),
                "message": f"Order {order.get('order_ref')} has been reassigned by admin.",
            },
            target_user_ids=[str(prev_driver_id)],
            notify_admins=False,
        )

    await db["delivery_assignments"].insert_one({
        "id": str(uuid.uuid4()),
        "order_id": oid,
        "order_ref": order.get("order_ref"),
        "driver_id": payload.driver_id,
        "driver_name": driver.get("name"),
        "mode": "manual",
        "status": "assigned",
        "offered_at": now_dt,
        "expires_at": expires_at,
        "responded_at": None,
        "reject_reason": None,
        "assigned_by": str(current_user.id),
    })

    await db["orders"].update_one(
        {"id": oid},
        {"$set": {"delivery_status": "Assigned", "assigned_driver_id": payload.driver_id, "expected_delivery": est_dt, "updated_at": now_dt}},
    )
    await record_status_event(
        db,
        order_id=oid,
        order_ref=str(order.get("order_ref") or oid),
        from_status=cur_status,
        to_status="Assigned",
        actor_id=str(current_user.id),
        actor_role=normalize_role(current_user.role),
        reason=payload.reason or f"Assigned to {driver.get('name')}",
        metadata={"mode": "manual", "driver_id": payload.driver_id, "previous_driver_id": prev_driver_id},
    )
    await _write_audit(
        db,
        current_user,
        "DELIVERY_ASSIGNED",
        "order",
        oid,
        {"driver_id": payload.driver_id, "driver_name": driver.get("name"), "previous_driver_id": prev_driver_id},
    )
    await emit_delivery_event(
        "DELIVERY_ASSIGNED",
        {
            "order_id": oid,
            "order_ref": order.get("order_ref"),
            "driver_id": payload.driver_id,
            "driver_name": driver.get("name"),
            "mode": "manual",
            "expires_at": expires_at.isoformat(),
            "message": f"Order {order.get('order_ref')} assigned to {driver.get('name')}.",
        },
        target_user_ids=[payload.driver_id, str(order.get("user_id"))],
        notify_admins=True,
    )
    return {
        "message": f"Assigned to {driver.get('name')}",
        "order_id": oid,
        "driver_id": payload.driver_id,
        "driver_name": driver.get("name"),
        "delivery_status": "Assigned",
        "expires_at": expires_at.isoformat(),
    }


@router.post("/orders/{order_id}/auto-assign")
async def trigger_auto_assign(
    order_id: str,
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    result = await attempt_auto_assign_order(
        db, order_id, actor_id=str(current_user.id), actor_role=normalize_role(current_user.role)
    )
    return result


@router.post("/expire-offers")
async def expire_timed_out_offers(
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    """Expires pending auto-assignment offers past expires_at and offers next eligible partner."""
    return await expire_stale_delivery_offers(db, actor_id=str(current_user.id), actor_role="SYSTEM")


@router.post("/orders/{order_id}/reschedule")
async def reschedule_failed_delivery(
    order_id: str,
    payload: RescheduleRequest,
    current_user: UserResponse = Depends(RequireRole(ADMIN_OR_WAREHOUSE)),
    db=Depends(get_mongo_db),
):
    order = await db["orders"].find_one({"$or": [{"id": order_id}, {"order_ref": order_id}]})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    oid = str(order["id"])
    shipment = await db["shipments"].find_one({"order_id": oid})
    if not shipment:
        raise HTTPException(status_code=404, detail="Shipment not found")

    cur_status = normalize_delivery_status(
        order.get("delivery_status") or order.get("status"),
        shipment.get("delivery_status") or shipment.get("status"),
    )
    ok, err = validate_transition(cur_status, "Rescheduled", current_user.role)
    if not ok:
        raise HTTPException(status_code=400, detail=err)

    new_dt = _ensure_utc(payload.expected_delivery)
    if not new_dt:
        raise HTTPException(status_code=400, detail="Provide a valid ISO expected delivery date.")

    now_dt = datetime.now(timezone.utc)
    await db["shipments"].update_one(
        {"order_id": oid},
        {
            "$set": {
                "delivery_status": "Rescheduled",
                "status": "Rescheduled",
                "estimated_delivery": new_dt,
                "driver_id": None,
                "assignment_status": "unassigned",
                "updated_at": now_dt,
            }
        },
    )
    await db["orders"].update_one(
        {"id": oid},
        {"$set": {"delivery_status": "Rescheduled", "expected_delivery": new_dt, "updated_at": now_dt}},
    )
    await record_status_event(
        db,
        order_id=oid,
        order_ref=str(order.get("order_ref") or oid),
        from_status=cur_status,
        to_status="Rescheduled",
        actor_id=str(current_user.id),
        actor_role=normalize_role(current_user.role),
        reason=payload.reason or f"Rescheduled for {new_dt.date().isoformat()}",
    )
    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {
            "order_id": oid,
            "order_ref": order.get("order_ref"),
            "status": "Rescheduled",
            "expected_delivery": new_dt.isoformat(),
            "message": f"Order {order.get('order_ref')} rescheduled for {new_dt.date().isoformat()}.",
        },
        target_user_ids=[str(order.get("user_id"))],
        notify_admins=True,
    )
    return {"message": "Delivery rescheduled", "order_id": oid, "expected_delivery": new_dt.isoformat()}


# ---------------------------------------------------------------------------
# 4. Delivery Partners Management
# ---------------------------------------------------------------------------

@router.get("/partners")
async def list_delivery_partners(
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    cfg = await get_delivery_settings(db)
    users = await db["users"].find({"role": "DELIVERY_PARTNER"}).to_list(length=500)
    profiles = await db["delivery_partners"].find().to_list(length=500)
    shipments = await db["shipments"].find().to_list(length=1000)

    prof_map = {str(p.get("user_id")): p for p in profiles}
    load_map: Counter = Counter()
    done_map: Counter = Counter()
    fail_map: Counter = Counter()
    for sh in shipments:
        did = str(sh.get("driver_id") or "")
        if not did:
            continue
        st = normalize_delivery_status(sh.get("delivery_status") or sh.get("status"))
        if st in ACTIVE_DELIVERY_STATUSES:
            load_map[did] += 1
        elif st == "Delivered":
            done_map[did] += 1
        elif st == "Delivery Failed":
            fail_map[did] += 1

    out = []
    for u in users:
        uid = str(u.get("id") or u.get("_id"))
        p = prof_map.get(uid, {})
        max_cap = int(p.get("max_capacity") or cfg.get("default_partner_capacity", 8))
        cur_load = load_map.get(uid, 0)
        done = done_map.get(uid, 0)
        failed = fail_map.get(uid, 0)
        total_fin = done + failed
        out.append({
            "user_id": uid,
            "name": u.get("name"),
            "email": u.get("email"),
            "phone": u.get("phone"),
            "is_active": u.get("is_active", True) is not False,
            "is_suspended": bool(p.get("is_suspended", False)),
            "is_verified": bool(p.get("is_verified", False)),
            "is_online": bool(p.get("is_online", False)),
            "service_areas": p.get("service_areas") or [],
            "vehicle_type": p.get("vehicle_type") or "Bike",
            "vehicle_number": p.get("vehicle_number") or "",
            "max_capacity": max_cap,
            "current_workload": cur_load,
            "remaining_capacity": max(0, max_cap - cur_load),
            "completed_deliveries": done,
            "failed_deliveries": failed,
            "success_rate_pct": round((done / total_fin) * 100, 1) if total_fin > 0 else 0.0,
            "rating": round(float(p.get("rating") or 0.0), 2),
            "rating_count": int(p.get("rating_count") or 0),
            "last_lat": p.get("last_lat"),
            "last_lng": p.get("last_lng"),
            "last_location_at": serialize_dt(p.get("last_location_at")),
            "created_at": serialize_dt(u.get("created_at")),
        })
    return {"partners": out, "vehicle_types": list(VEHICLE_TYPES)}


@router.post("/partners")
async def create_delivery_partner(
    payload: CreatePartnerRequest,
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    email = payload.email.strip().lower()
    if await db["users"].find_one({"email": email}):
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    new_user = MongoUser(
        name=payload.name.strip(),
        email=email,
        password_hash=get_password_hash(payload.password),
        role=UserRole.DELIVERY_PARTNER,
        phone=(payload.phone or "").strip() or None,
        is_onboarded=True,
        is_active=True,
    )
    await db["users"].insert_one(new_user.model_dump())

    profile = {
        "user_id": new_user.id,
        "is_verified": bool(payload.is_verified),
        "is_online": False,
        "is_suspended": False,
        "service_areas": [a.strip() for a in payload.service_areas if a.strip()],
        "vehicle_type": payload.vehicle_type,
        "vehicle_number": (payload.vehicle_number or "").strip(),
        "max_capacity": int(payload.max_capacity),
        "rating": 0.0,
        "rating_count": 0,
        "total_deliveries": 0,
        "last_lat": None,
        "last_lng": None,
        "last_location_at": None,
        "created_at": datetime.now(timezone.utc),
        "updated_at": datetime.now(timezone.utc),
    }
    await db["delivery_partners"].insert_one(profile)
    await _write_audit(db, current_user, "CREATE_DELIVERY_PARTNER", "delivery_partner", new_user.id, {"email": email, "vehicle_type": payload.vehicle_type})
    try:
        from app.services.notification_service import notify_admins
        await notify_admins(
            db,
            category="delivery",
            title_key="admin.partner_new.title",
            body_key="admin.partner_new.body",
            params={"name": payload.name},
            priority="normal",
            entity_id=str(new_user.id),
            entity_type="delivery_partner",
            action_url="/admin/delivery-partners",
            dedup_key=f"partner_new:{new_user.id}",
        )
    except Exception:
        pass
    return {"message": "Delivery partner created", "user_id": new_user.id, "email": email}


@router.patch("/partners/{user_id}")
async def update_delivery_partner(
    user_id: str,
    payload: UpdatePartnerRequest,
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    u = await db["users"].find_one({"id": user_id, "role": "DELIVERY_PARTNER"})
    if not u:
        raise HTTPException(status_code=404, detail="Delivery partner not found")

    user_updates: Dict[str, Any] = {}
    if payload.name is not None:
        user_updates["name"] = payload.name.strip()
    if payload.phone is not None:
        user_updates["phone"] = payload.phone.strip() or None
    if user_updates:
        await db["users"].update_one({"id": user_id}, {"$set": user_updates})

    prof_updates: Dict[str, Any] = {"updated_at": datetime.now(timezone.utc)}
    for k in ("service_areas", "vehicle_type", "vehicle_number", "max_capacity", "is_online"):
        val = getattr(payload, k)
        if val is not None:
            prof_updates[k] = [a.strip() for a in val if a.strip()] if k == "service_areas" else val
    await db["delivery_partners"].update_one(
        {"user_id": user_id},
        {"$set": prof_updates, "$setOnInsert": {"user_id": user_id, "is_verified": False, "is_suspended": False}},
        upsert=True,
    )
    await _write_audit(db, current_user, "UPDATE_DELIVERY_PARTNER", "delivery_partner", user_id, {k: v for k, v in prof_updates.items() if k != "updated_at"})
    return {"message": "Delivery partner updated", "user_id": user_id}


@router.patch("/partners/{user_id}/verify")
async def verify_delivery_partner(
    user_id: str,
    payload: PartnerVerifyRequest,
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    u = await db["users"].find_one({"id": user_id, "role": "DELIVERY_PARTNER"})
    if not u:
        raise HTTPException(status_code=404, detail="Delivery partner not found")
    await db["delivery_partners"].update_one(
        {"user_id": user_id},
        {"$set": {"is_verified": payload.is_verified, "updated_at": datetime.now(timezone.utc)}, "$setOnInsert": {"user_id": user_id}},
        upsert=True,
    )
    await _write_audit(db, current_user, "VERIFY_DELIVERY_PARTNER" if payload.is_verified else "REVOKE_PARTNER_VERIFICATION", "delivery_partner", user_id, {"is_verified": payload.is_verified})
    return {"message": "Partner verification updated", "user_id": user_id, "is_verified": payload.is_verified}


@router.patch("/partners/{user_id}/status")
async def toggle_partner_suspension(
    user_id: str,
    payload: PartnerSuspendRequest,
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    u = await db["users"].find_one({"id": user_id, "role": "DELIVERY_PARTNER"})
    if not u:
        raise HTTPException(status_code=404, detail="Delivery partner not found")
    await db["users"].update_one({"id": user_id}, {"$set": {"is_active": not payload.is_suspended}})
    updates: Dict[str, Any] = {"is_suspended": payload.is_suspended, "updated_at": datetime.now(timezone.utc)}
    if payload.is_suspended:
        updates["is_online"] = False
    await db["delivery_partners"].update_one(
        {"user_id": user_id},
        {"$set": updates, "$setOnInsert": {"user_id": user_id}},
        upsert=True,
    )
    await _write_audit(db, current_user, "SUSPEND_PARTNER" if payload.is_suspended else "ACTIVATE_PARTNER", "delivery_partner", user_id, {"reason": payload.reason})
    return {"message": "Partner status updated", "user_id": user_id, "is_suspended": payload.is_suspended}


# ---------------------------------------------------------------------------
# 5. Live Fleet Tracking, Failed Deliveries, Returns, Earnings, Reports, Settings
# ---------------------------------------------------------------------------

@router.get("/live-tracking")
async def get_live_fleet_tracking(
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    cfg = await get_delivery_settings(db)
    stale_sec = int(cfg.get("stale_location_seconds", 120))
    now_dt = datetime.now(timezone.utc)

    users = await db["users"].find({"role": "DELIVERY_PARTNER"}).to_list(length=500)
    user_map = {str(u.get("id") or u.get("_id")): u for u in users}
    profiles = await db["delivery_partners"].find().to_list(length=500)
    rows = await _build_enriched_orders(db, limit=500)
    active_stops = [
        r for r in rows if r["delivery_status"] in ACTIVE_DELIVERY_STATUSES and r["has_coordinates"]
    ]

    partner_markers = []
    for p in profiles:
        uid = str(p.get("user_id") or "")
        u = user_map.get(uid, {})
        lat, lng, valid = validate_coords(p.get("last_lat"), p.get("last_lng"))
        last_dt = _ensure_utc(p.get("last_location_at"))
        age_sec = (now_dt - last_dt).total_seconds() if last_dt else None
        is_stale = age_sec is None or age_sec > stale_sec
        active_count = sum(1 for r in rows if r["driver_id"] == uid and r["delivery_status"] in LIVE_TRACKING_STATUSES)
        if p.get("is_online") or active_count > 0:
            partner_markers.append({
                "user_id": uid,
                "name": u.get("name") or "Delivery Partner",
                "vehicle_type": p.get("vehicle_type") or "Bike",
                "is_online": bool(p.get("is_online")),
                "active_deliveries": active_count,
                "lat": lat if valid else None,
                "lng": lng if valid else None,
                "has_location": valid,
                "last_location_at": serialize_dt(last_dt),
                "age_seconds": int(age_sec) if age_sec is not None else None,
                "is_stale": is_stale,
            })

    p_lat, p_lng, has_hub = validate_coords(cfg.get("pickup_lat"), cfg.get("pickup_lng"))
    return {
        "hub": {
            "name": cfg.get("pickup_name"),
            "address": cfg.get("pickup_address"),
            "lat": p_lat if has_hub else None,
            "lng": p_lng if has_hub else None,
            "has_location": has_hub,
        },
        "partners": partner_markers,
        "active_stops": active_stops,
        "stale_threshold_seconds": stale_sec,
    }


@router.get("/failed")
async def get_failed_deliveries(
    current_user: UserResponse = Depends(RequireRole(ADMIN_OR_WAREHOUSE)),
    db=Depends(get_mongo_db),
):
    rows = await _build_enriched_orders(db, limit=500)
    failed = [r for r in rows if r["delivery_status"] == "Delivery Failed"]
    attempts = await db["delivery_attempts"].find().sort("timestamp", -1).to_list(length=1000)
    att_map: Dict[str, List[Dict[str, Any]]] = {}
    for a in attempts:
        oid = str(a.get("order_id") or "")
        d = _clean_doc(a)
        d["timestamp"] = serialize_dt(d.get("timestamp"))
        att_map.setdefault(oid, []).append(d)
    for r in failed:
        r["attempts"] = att_map.get(r["order_id"], [])
    return {"orders": failed, "failure_reasons": list(FAILURE_REASONS)}


@router.get("/returns")
async def list_returns(
    current_user: UserResponse = Depends(RequireRole(ADMIN_OR_WAREHOUSE)),
    db=Depends(get_mongo_db),
):
    docs = await db["delivery_returns"].find().sort("created_at", -1).to_list(length=500)
    users = await db["users"].find().to_list(length=1000)
    umap = {str(u.get("id") or u.get("_id")): u.get("name") for u in users}
    out = []
    for d in docs:
        c = _clean_doc(d)
        c["customer_name"] = umap.get(str(c.get("customer_id") or ""), "Customer")
        c["pickup_driver_name"] = umap.get(str(c.get("pickup_driver_id") or "")) if c.get("pickup_driver_id") else None
        c["created_at"] = serialize_dt(c.get("created_at"))
        c["updated_at"] = serialize_dt(c.get("updated_at"))
        out.append(c)
    return {"returns": out}


@router.post("/returns/{return_id}/action")
async def act_on_return(
    return_id: str,
    payload: ReturnActionRequest,
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    ret = await db["delivery_returns"].find_one({"id": return_id})
    if not ret:
        raise HTTPException(status_code=404, detail="Return request not found")
    oid = str(ret["order_id"])
    order = await db["orders"].find_one({"id": oid})
    now_dt = datetime.now(timezone.utc)
    act = payload.action.strip().lower()

    if act == "approve":
        new_ret_st = "approved"
        new_del_st = "Return Requested"
    elif act == "reject":
        new_ret_st = "rejected"
        new_del_st = "Delivered"
    elif act == "assign_pickup":
        if not payload.driver_id:
            raise HTTPException(status_code=400, detail="Select a delivery partner for return pickup.")
        new_ret_st = "in_transit"
        new_del_st = "Return in Transit"
    elif act == "mark_received":
        new_ret_st = "received"
        new_del_st = "Returned"
    elif act == "refund":
        new_ret_st = "refunded"
        new_del_st = "Returned"
    else:
        raise HTTPException(status_code=400, detail=f"Unknown return action '{payload.action}'.")

    ret_updates: Dict[str, Any] = {"status": new_ret_st, "updated_at": now_dt, "admin_notes": payload.notes}
    if payload.driver_id:
        ret_updates["pickup_driver_id"] = payload.driver_id
    await db["delivery_returns"].update_one({"id": return_id}, {"$set": ret_updates})

    sh_updates: Dict[str, Any] = {"delivery_status": new_del_st, "status": new_del_st, "updated_at": now_dt}
    ord_updates: Dict[str, Any] = {"delivery_status": new_del_st, "updated_at": now_dt}
    if act == "assign_pickup":
        sh_updates["driver_id"] = payload.driver_id
    if act == "mark_received":
        ret_updates["qc_status"] = "passed"
        if payload.restock and not ret.get("restocked_at"):
            restock_items = ret.get("items") or (order or {}).get("items") or []
            for item in restock_items:
                qty = int(item.get("quantity") or 1)
                pid = str(item.get("product_id") or item.get("id") or "")
                if not pid or qty <= 0:
                    continue
                prod_doc = await db["products"].find_one({"$or": [{"id": pid}, {"product_id": pid}]})
                if prod_doc:
                    prev_stock = int(prod_doc.get("stock_quantity") or 0)
                    new_stock = prev_stock + qty
                    await db["products"].update_one(
                        {"_id": prod_doc["_id"]},
                        {"$set": {"stock_quantity": new_stock, "updated_at": now_dt}},
                    )
                    try:
                        await db["inventory_logs"].insert_one({
                            "id": str(uuid.uuid4()),
                            "item_id": str(prod_doc.get("id") or pid),
                            "item_name": prod_doc.get("name") or item.get("name") or "Returned Product",
                            "action": "RESTOCK",
                            "previous_stock": prev_stock,
                            "new_stock": new_stock,
                            "quantity_change": qty,
                            "reason": f"Return received ({return_id})",
                            "actor_id": str(current_user.id),
                            "timestamp": now_dt,
                        })
                    except Exception:
                        pass
            ret_updates["restocked_at"] = now_dt
        if (payload.issue_replacement or ret.get("request_type") == "replacement") and order and not ret.get("replacement_order_ref"):
            rep_id = str(uuid.uuid4())
            rep_ref = f"REP-{str(order.get('order_ref') or oid)[-6:]}-{uuid.uuid4().hex[:4].upper()}"
            rep_doc = {
                "id": rep_id,
                "order_ref": rep_ref,
                "parent_order_ref": order.get("order_ref"),
                "is_replacement": True,
                "user_id": order.get("user_id"),
                "user_name": order.get("user_name"),
                "user_email": order.get("user_email"),
                "phone": order.get("phone"),
                "shipping_address": order.get("shipping_address"),
                "pincode": order.get("pincode"),
                "lat": order.get("lat"),
                "lng": order.get("lng"),
                "items": ret.get("items") or order.get("items") or [],
                "total_amount": 0.0,
                "delivery_fee": 0.0,
                "payment_method": "replacement",
                "payment_status": "paid",
                "status": "Confirmed",
                "delivery_status": "Confirmed",
                "created_at": now_dt,
                "updated_at": now_dt,
            }
            await db["orders"].insert_one(rep_doc)
            await db["shipments"].insert_one({
                "id": str(uuid.uuid4()),
                "order_id": rep_id,
                "order_ref": rep_ref,
                "user_id": order.get("user_id"),
                "delivery_status": "Confirmed",
                "status": "Confirmed",
                "assignment_status": "unassigned",
                "created_at": now_dt,
                "updated_at": now_dt,
            })
            ret_updates["replacement_order_ref"] = rep_ref
            await db["delivery_returns"].update_one({"id": return_id}, {"$set": ret_updates})
    if act == "refund":
        if str((order or {}).get("status") or "").lower() == "refunded" or str((order or {}).get("payment_status") or "").lower() == "refunded":
            raise HTTPException(status_code=400, detail="Order has already been refunded.")
        total_paid = round(float((order or {}).get("total_amount") or 0.0), 2)
        already_refunded = round(float((order or {}).get("refunded_amount") or 0.0), 2)
        refund_amt = round(max(0.0, total_paid - already_refunded), 2)
        if refund_amt <= 0:
            raise HTTPException(status_code=400, detail="Refundable balance is zero; duplicate refund blocked.")
        ord_updates["payment_status"] = "refund_pending"
        ord_updates["status"] = "refund_pending"
        rzp_pay_id = (order or {}).get("razorpay_payment_id")
        if rzp_pay_id and str((order or {}).get("payment_method") or "").lower() != "cod" and refund_amt > 0:
            from app.core.config import settings as app_settings
            if app_settings.RAZORPAY_KEY_ID and app_settings.RAZORPAY_KEY_SECRET:
                try:
                    import razorpay
                    client = razorpay.Client(auth=(app_settings.RAZORPAY_KEY_ID, app_settings.RAZORPAY_KEY_SECRET))
                    rzp_refund = client.payment.refund(rzp_pay_id, {"amount": int(round(refund_amt * 100)), "notes": {"return_id": return_id}})
                    ord_updates["razorpay_refund_id"] = rzp_refund.get("id")
                    ord_updates["payment_status"] = "refunded"
                    ord_updates["status"] = "refunded"
                    ord_updates["refunded_amount"] = round(already_refunded + refund_amt, 2)
                except Exception as exc:
                    ord_updates["refund_error"] = str(exc)
    if act == "mark_received" and (ret_updates.get("restocked_at") or ret_updates.get("replacement_order_ref")):
        await db["delivery_returns"].update_one({"id": return_id}, {"$set": ret_updates})
    await db["shipments"].update_one({"order_id": oid}, {"$set": sh_updates})
    await db["orders"].update_one({"id": oid}, {"$set": ord_updates})
    await record_status_event(
        db,
        order_id=oid,
        order_ref=str((order or {}).get("order_ref") or ret.get("order_ref") or oid),
        from_status=ret.get("previous_delivery_status") or "Return Requested",
        to_status=new_del_st,
        actor_id=str(current_user.id),
        actor_role=normalize_role(current_user.role),
        reason=payload.notes or f"Return action: {act}",
    )
    await _write_audit(db, current_user, f"RETURN_{act.upper()}", "return", return_id, {"order_id": oid, "notes": payload.notes})
    await emit_delivery_event(
        "RETURN_UPDATED",
        {
            "return_id": return_id,
            "order_id": oid,
            "order_ref": ret.get("order_ref"),
            "status": new_ret_st,
            "message": f"Return for {ret.get('order_ref')} updated to {new_ret_st}.",
        },
        target_user_ids=[str(ret.get("customer_id")), str(payload.driver_id or "")],
        notify_admins=True,
    )
    return {"message": f"Return updated to {new_ret_st}", "return_id": return_id, "status": new_ret_st}


@router.get("/earnings")
async def list_partner_earnings(
    driver_id: Optional[str] = Query(default=None),
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    flt = {"driver_id": driver_id} if driver_id else {}
    docs = await db["delivery_earnings"].find(flt).sort("earned_at", -1).to_list(length=1000)
    users = await db["users"].find({"role": "DELIVERY_PARTNER"}).to_list(length=500)
    umap = {str(u.get("id") or u.get("_id")): u.get("name") for u in users}

    rows = []
    total_payout = 0.0
    total_cod = 0.0
    unreconciled_cod = 0.0
    for d in docs:
        c = _clean_doc(d)
        c["driver_name"] = umap.get(str(c.get("driver_id") or ""), "Partner")
        c["earned_at"] = serialize_dt(c.get("earned_at"))
        c["reconciled_at"] = serialize_dt(c.get("reconciled_at"))
        total_payout += float(c.get("total_earning") or 0.0)
        cod_amt = float(c.get("cod_collected_amount") or 0.0)
        total_cod += cod_amt
        if cod_amt > 0 and not c.get("cod_reconciled"):
            unreconciled_cod += cod_amt
        rows.append(c)

    return {
        "earnings": rows,
        "summary": {
            "total_payout_inr": round(total_payout, 2),
            "total_cod_collected_inr": round(total_cod, 2),
            "unreconciled_cod_inr": round(unreconciled_cod, 2),
            "records": len(rows),
        },
    }


@router.patch("/earnings/{earning_id}/reconcile")
async def reconcile_cod_cash(
    earning_id: str,
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    now_dt = datetime.now(timezone.utc)
    updated = await db["delivery_earnings"].find_one_and_update(
        {"id": earning_id},
        {"$set": {"cod_reconciled": True, "reconciled_by": str(current_user.id), "reconciled_at": now_dt, "payout_status": "settled"}},
        return_document=True,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Earnings record not found")
    await _write_audit(db, current_user, "COD_RECONCILED", "delivery_earning", earning_id, {"order_id": updated.get("order_id"), "amount": updated.get("cod_collected_amount")})
    try:
        from app.services.notification_service import send_notification
        if updated.get("driver_id"):
            await send_notification(
                db,
                str(updated["driver_id"]),
                category="delivery",
                title_key="delivery.settled.title",
                body_key="delivery.settled.body",
                params={"order_ref": updated.get("order_ref") or updated.get("order_id")},
                priority="normal",
                entity_id=earning_id,
                entity_type="earning",
                action_url="/deliveries/earnings",
                dedup_key=f"settled:{earning_id}",
            )
    except Exception:
        pass
    return {"message": "Cash reconciled and payout marked settled", "id": earning_id}


@router.get("/reports")
async def get_delivery_reports(
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    rows = await _build_enriched_orders(db, limit=2000)
    status_counts = Counter(r["delivery_status"] for r in rows)
    attempts = await db["delivery_attempts"].find().to_list(length=2000)
    failure_reasons = Counter(
        str(a.get("failure_reason") or "Other")
        for a in attempts
        if str(a.get("outcome") or "").lower() == "failed"
    )
    delivered = [r for r in rows if r["delivery_status"] == "Delivered"]
    failed = [r for r in rows if r["delivery_status"] == "Delivery Failed"]
    total_finished = len(delivered) + len(failed)
    success_rate = round((len(delivered) / total_finished) * 100.0, 1) if total_finished > 0 else 0.0

    # Average fulfillment duration in hours (created -> delivered)
    durations_h: List[float] = []
    for r in delivered:
        c_dt = _ensure_utc(r.get("created_at"))
        d_dt = _ensure_utc(r.get("delivered_at"))
        if c_dt and d_dt and d_dt >= c_dt:
            durations_h.append((d_dt - c_dt).total_seconds() / 3600.0)
    avg_hours = round(sum(durations_h) / len(durations_h), 1) if durations_h else None

    return {
        "total_orders": len(rows),
        "delivered_count": len(delivered),
        "failed_count": len(failed),
        "success_rate_pct": success_rate,
        "avg_fulfillment_hours": avg_hours,
        "status_breakdown": [{"status": k, "count": v} for k, v in status_counts.items()],
        "failure_breakdown": [{"reason": k, "count": v} for k, v in failure_reasons.items()],
    }


@router.get("/settings")
async def read_delivery_settings(
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    return await get_delivery_settings(db)


@router.put("/settings")
async def update_delivery_settings(
    payload: DeliverySettingsUpdate,
    current_user: UserResponse = Depends(RequireRole(ADMIN_ONLY)),
    db=Depends(get_mongo_db),
):
    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    if "pickup_lat" in updates or "pickup_lng" in updates:
        existing = await get_delivery_settings(db)
        lat_c = updates.get("pickup_lat", existing.get("pickup_lat"))
        lng_c = updates.get("pickup_lng", existing.get("pickup_lng"))
        v_lat, v_lng, ok = validate_coords(lat_c, lng_c)
        if not ok:
            raise HTTPException(status_code=400, detail="Pickup hub coordinates must be valid non-zero latitude/longitude.")
        updates["pickup_lat"] = v_lat
        updates["pickup_lng"] = v_lng
    updates["updated_at"] = datetime.now(timezone.utc)
    updates["updated_by"] = str(current_user.id)
    await db["delivery_settings"].update_one({"_id": "default"}, {"$set": updates}, upsert=True)
    await _write_audit(db, current_user, "UPDATE_DELIVERY_SETTINGS", "delivery_settings", "default", {k: v for k, v in updates.items() if k != "updated_at"})
    return await get_delivery_settings(db)
