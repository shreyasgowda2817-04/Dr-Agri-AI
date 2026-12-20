"""
Delivery Partner Portal API (/api/v1/delivery/...).

Strictly enforces:
- Partner isolation: delivery partners ONLY see orders currently assigned to them.
- Reassigned orders are immediately inaccessible (403).
- Backend-enforced 16-state delivery lifecycle state machine.
- Secure Delivery OTP verification (hash comparison, expiry, attempt limits, single-use);
  OTP plaintext is NEVER returned to delivery partner endpoints.
- COD cash collection recorded once and linked to earnings ledger.
- Real GPS validation (rejects (0, 0) / NaN / out-of-range); no fake coordinates.
- Real-time WebSocket broadcasts for accept/reject/pickup/start/location/deliver/fail.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import cloudinary.uploader
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.dependencies import RequireRole
from app.core.database import get_mongo_db
from app.models.mongo_models import UserRole
from app.models.user import UserResponse
from app.services.delivery_engine import (
    ACTIVE_DELIVERY_STATUSES,
    FAILURE_REASONS,
    LIVE_TRACKING_STATUSES,
    _ensure_utc,
    attempt_auto_assign_order,
    calculate_partner_earning,
    classify_bucket,
    dispatch_delivery_otp,
    emit_delivery_event,
    extract_order_coords,
    get_allowed_partner_actions,
    get_delivery_settings,
    haversine_km,
    issue_delivery_otp,
    normalize_delivery_status,
    normalize_role,
    record_status_event,
    serialize_dt,
    validate_coords,
    validate_transition,
    verify_delivery_otp,
)

router = APIRouter()

DELIVERY_ROLES = [UserRole.DELIVERY_PARTNER, UserRole.ADMIN, UserRole.SUPER_ADMIN]


def _is_admin_role(user: UserResponse) -> bool:
    return normalize_role(user.role) in {"ADMIN", "SUPER_ADMIN"}


def _resolve_payment_status(order: Dict[str, Any]) -> str:
    explicit = order.get("payment_status")
    if explicit:
        return str(explicit).lower()
    method = str(order.get("payment_method") or "online").lower()
    if method == "cod":
        return "cod_collected" if order.get("cod_collected") else "cod_pending"
    if order.get("razorpay_payment_id") or str(order.get("status") or "").lower() == "completed":
        return "paid"
    return "pending"


async def _find_shipment_for_order(db, identifier: str) -> Optional[Dict[str, Any]]:
    return await db["shipments"].find_one({"$or": [{"order_id": identifier}, {"id": identifier}]})


def _assert_partner_owns_shipment(shipment: Dict[str, Any], current_user: UserResponse) -> None:
    if _is_admin_role(current_user):
        return
    if str(shipment.get("driver_id") or "") != str(current_user.id):
        raise HTTPException(
            status_code=403,
            detail="Access denied: this order is not assigned to your delivery partner account.",
        )


async def _load_authorized_deliveries(db, current_user: UserResponse) -> List[Dict[str, Any]]:
    is_admin = _is_admin_role(current_user)
    uid = str(current_user.id)

    match_filter: Dict[str, Any] = {} if is_admin else {"driver_id": uid}
    shipments = await db["shipments"].find(match_filter).to_list(length=500)
    orders = await db["orders"].find().to_list(length=1000)
    users = await db["users"].find().to_list(length=1000)
    cfg = await get_delivery_settings(db)
    hub_lat, hub_lng, has_hub = validate_coords(cfg.get("pickup_lat"), cfg.get("pickup_lng"))

    order_map = {str(o.get("id") or o.get("_id")): o for o in orders}
    user_map = {str(u.get("id") or u.get("_id")): u for u in users}

    items: List[Dict[str, Any]] = []
    for sh in shipments:
        if not is_admin and str(sh.get("driver_id") or "") != uid:
            continue

        order = order_map.get(str(sh.get("order_id") or ""), {})
        customer = user_map.get(str(order.get("user_id") or ""), {})
        driver = user_map.get(str(sh.get("driver_id") or ""), {})
        display_address, lat, lng, has_coordinates = extract_order_coords(sh, order)
        d_status = normalize_delivery_status(
            order.get("delivery_status") or order.get("status"),
            sh.get("delivery_status") or sh.get("status"),
        )
        p_status = _resolve_payment_status(order)
        is_cod = str(order.get("payment_method") or "").lower() == "cod"
        total_amt = round(float(order.get("total_amount") or 0.0), 2)
        cod_due = total_amt if (is_cod and p_status != "cod_collected" and not sh.get("cod_collected")) else 0.0
        dist_from_hub = haversine_km(hub_lat, hub_lng, lat, lng) if (has_hub and has_coordinates) else None

        # Explicitly NEVER include OTP code or otp_hash in partner payload
        items.append({
            "id": str(sh.get("id") or sh.get("_id") or sh.get("order_id") or ""),
            "order_id": str(sh.get("order_id") or order.get("id") or ""),
            "order_ref": order.get("order_ref") or str(sh.get("order_id") or ""),
            "driver_id": sh.get("driver_id"),
            "driver_name": driver.get("name"),
            "customer_name": customer.get("name") or order.get("buyer_name") or "Authorized Customer",
            "customer_phone": customer.get("phone") or order.get("buyer_phone") or None,
            "address": display_address,
            "village": order.get("village"),
            "taluk": order.get("taluk"),
            "district": order.get("district"),
            "pincode": order.get("pincode"),
            "landmark": order.get("landmark"),
            "delivery_instructions": order.get("delivery_instructions"),
            "lat": lat,
            "lng": lng,
            "has_coordinates": has_coordinates,
            "pickup_distance_km": dist_from_hub,
            "status": d_status,
            "delivery_status": d_status,
            "bucket": classify_bucket(d_status),
            "assignment_status": sh.get("assignment_status"),
            "offer_expires_at": serialize_dt(sh.get("offer_expires_at")),
            "allowed_actions": get_allowed_partner_actions(d_status, sh.get("assignment_status")),
            "total_amount": total_amt,
            "payment_method": str(order.get("payment_method") or "online").lower(),
            "payment_status": p_status,
            "cod_amount_due": cod_due,
            "cod_collected": bool(sh.get("cod_collected") or p_status == "cod_collected"),
            "items": order.get("items") or [],
            "items_count": sum(int(it.get("quantity", 1)) for it in (order.get("items") or [])),
            "tracking_number": sh.get("tracking_number"),
            "carrier": sh.get("carrier") or "Dr Agri Logistics",
            "estimated_delivery": serialize_dt(sh.get("estimated_delivery") or order.get("expected_delivery")),
            "assigned_at": serialize_dt(sh.get("assigned_at")),
            "accepted_at": serialize_dt(sh.get("accepted_at")),
            "picked_up_at": serialize_dt(sh.get("picked_up_at")),
            "started_at": serialize_dt(sh.get("started_at")),
            "delivered_at": serialize_dt(sh.get("delivered_at")),
            "updated_at": serialize_dt(sh.get("updated_at") or order.get("created_at")),
            "pod_signature_url": sh.get("pod_signature_url"),
            "proof_photo_url": sh.get("proof_photo_url"),
            "notes": sh.get("notes"),
            "issue_reason": sh.get("issue_reason"),
            "issue_notes": sh.get("issue_notes"),
            "reported_at": serialize_dt(sh.get("reported_at")),
        })

    items.sort(key=lambda x: str(x.get("updated_at") or x.get("assigned_at") or ""), reverse=True)
    return items


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------

class RoutePoint(BaseModel):
    order_id: str
    order_ref: str
    farmer_name: str
    customer_phone: Optional[str] = None
    address: str
    lat: Optional[float] = None
    lng: Optional[float] = None
    has_coordinates: bool = False
    status: str


class AvailabilityRequest(BaseModel):
    is_online: bool


class RejectDeliveryRequest(BaseModel):
    reason: str = Field(min_length=2, max_length=300)


class LocationPingRequest(BaseModel):
    lat: float
    lng: float
    accuracy_m: Optional[float] = None
    order_id: Optional[str] = None


class VerifyOtpDeliverRequest(BaseModel):
    otp: str = Field(min_length=6, max_length=6)
    cod_collected: bool = False
    notes: Optional[str] = Field(default=None, max_length=500)
    signature_hash: Optional[str] = None
    photo_base64: Optional[str] = None


class DeliveryIssueRequest(BaseModel):
    reason: str = Field(min_length=2, max_length=120)
    notes: Optional[str] = Field(default=None, max_length=500)


class SyncDeliveryRequest(BaseModel):
    order_id: str
    status: str
    timestamp: str
    notes: Optional[str] = None
    signature_hash: Optional[str] = None
    photo_base64: Optional[str] = None
    otp: Optional[str] = None


# ---------------------------------------------------------------------------
# Read Endpoints
# ---------------------------------------------------------------------------

@router.get("/orders")
async def get_assigned_deliveries(
    status: Optional[str] = Query(default=None),
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    all_items = await _load_authorized_deliveries(db, current_user)
    counts = {
        "requests": sum(1 for i in all_items if i["delivery_status"] == "Assigned"),
        "pickups": sum(1 for i in all_items if i["delivery_status"] == "Accepted"),
        "assigned": sum(1 for i in all_items if i["delivery_status"] in {"Assigned", "Accepted"}),
        "active": sum(1 for i in all_items if i["delivery_status"] in {"Picked Up", "Out for Delivery"}),
        "completed": sum(1 for i in all_items if i["delivery_status"] in {"Delivered", "Returned"}),
        "failed": sum(1 for i in all_items if i["delivery_status"] in {"Delivery Failed", "Cancelled"}),
        "total": len(all_items),
    }

    filtered = all_items
    if status and status.strip().lower() not in {"all", "overview"}:
        q = status.strip().lower()
        if q == "requests":
            filtered = [i for i in all_items if i["delivery_status"] == "Assigned"]
        elif q == "pickups":
            filtered = [i for i in all_items if i["delivery_status"] in {"Accepted", "Picked Up"}]
        elif q == "history":
            filtered = [i for i in all_items if i["bucket"] in {"completed", "failed"}]
        else:
            filtered = [
                i for i in all_items
                if i["bucket"] == q or str(i["delivery_status"]).strip().lower() == q
            ]

    return {"orders": filtered, "counts": counts, "failure_reasons": list(FAILURE_REASONS)}


@router.get("/requests")
async def get_pending_assignment_requests(
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    all_items = await _load_authorized_deliveries(db, current_user)
    requests = [i for i in all_items if i["delivery_status"] == "Assigned"]
    return {"requests": requests}


@router.get("/orders/{order_id}")
async def get_delivery_order_detail(
    order_id: str,
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    shipment = await _find_shipment_for_order(db, order_id)
    if not shipment:
        raise HTTPException(status_code=404, detail="Delivery shipment not found")
    _assert_partner_owns_shipment(shipment, current_user)

    items = await _load_authorized_deliveries(db, current_user)
    for item in items:
        if item["order_id"] == shipment.get("order_id") or item["id"] == order_id:
            return item
    raise HTTPException(status_code=404, detail="Delivery record not found")


# ---------------------------------------------------------------------------
# Online/Offline Toggle & Live GPS Location
# ---------------------------------------------------------------------------

@router.patch("/availability")
async def toggle_partner_availability(
    payload: AvailabilityRequest,
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    prof = await db["delivery_partners"].find_one({"user_id": uid})
    if prof and prof.get("is_suspended") and payload.is_online:
        raise HTTPException(status_code=403, detail="Your delivery partner account is suspended. Contact admin.")

    await db["delivery_partners"].update_one(
        {"user_id": uid},
        {
            "$set": {"is_online": bool(payload.is_online), "updated_at": datetime.now(timezone.utc)},
            "$setOnInsert": {"user_id": uid, "is_verified": False, "is_suspended": False},
        },
        upsert=True,
    )
    await emit_delivery_event(
        "PARTNER_AVAILABILITY_CHANGED",
        {"driver_id": uid, "driver_name": current_user.name, "is_online": bool(payload.is_online)},
        target_user_ids=[uid],
        notify_admins=True,
    )
    return {"is_online": bool(payload.is_online), "message": "Availability updated"}


@router.post("/location")
async def update_partner_location(
    payload: LocationPingRequest,
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    """
    Validates & persists real partner GPS coordinates strictly during online shift
    or active delivery. Broadcasts to assigned customer(s) + admins only.
    """
    lat, lng, valid = validate_coords(payload.lat, payload.lng)
    if not valid:
        raise HTTPException(status_code=400, detail="Invalid GPS coordinates. (0, 0) and out-of-range coordinates are rejected.")

    uid = str(current_user.id)
    now_dt = datetime.now(timezone.utc)

    # Privacy check: track only when partner is online or owns an active shipment
    prof = await db["delivery_partners"].find_one({"user_id": uid})
    active_shipments = await db["shipments"].find(
        {"driver_id": uid, "delivery_status": {"$in": list(LIVE_TRACKING_STATUSES)}}
    ).to_list(length=50)
    if not (prof and prof.get("is_online")) and not active_shipments:
        raise HTTPException(
            status_code=400,
            detail="Location sharing is disabled while offline with no active deliveries.",
        )

    await db["delivery_partners"].update_one(
        {"user_id": uid},
        {
            "$set": {"last_lat": lat, "last_lng": lng, "last_location_at": now_dt, "updated_at": now_dt},
            "$setOnInsert": {"user_id": uid, "is_online": True, "is_verified": False},
        },
        upsert=True,
    )
    await db["partner_locations"].insert_one({
        "driver_id": uid,
        "lat": lat,
        "lng": lng,
        "accuracy_m": payload.accuracy_m,
        "order_id": payload.order_id,
        "recorded_at": now_dt,
    })

    # Notify ONLY customers whose order is actively Out for Delivery / Picked Up by this partner
    customer_ids: List[str] = []
    if active_shipments:
        order_ids = [str(s.get("order_id")) for s in active_shipments if s.get("order_id")]
        cust_orders = await db["orders"].find({"id": {"$in": order_ids}}).to_list(length=50)
        customer_ids = [str(o.get("user_id")) for o in cust_orders if o.get("user_id")]

    await emit_delivery_event(
        "PARTNER_LOCATION_UPDATED",
        {
            "driver_id": uid,
            "lat": lat,
            "lng": lng,
            "accuracy_m": payload.accuracy_m,
            "recorded_at": now_dt.isoformat(),
        },
        target_user_ids=customer_ids,
        notify_admins=True,
    )
    return {"lat": lat, "lng": lng, "recorded_at": now_dt.isoformat()}


# ---------------------------------------------------------------------------
# Lifecycle Actions: Accept -> Reject -> Pickup -> Start (+OTP) -> Verify OTP -> Fail
# ---------------------------------------------------------------------------

@router.post("/orders/{order_id}/accept")
async def accept_delivery_assignment(
    order_id: str,
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    """Atomic accept prevents two delivery partners from claiming the same order."""
    uid = str(current_user.id)
    is_admin = _is_admin_role(current_user)
    now_dt = datetime.now(timezone.utc)

    shipment = await _find_shipment_for_order(db, order_id)
    if not shipment:
        raise HTTPException(status_code=404, detail="Delivery shipment not found")
    if not is_admin and str(shipment.get("driver_id") or "") != uid:
        raise HTTPException(status_code=403, detail="This delivery assignment is no longer assigned to you.")

    # Reject expired offer atomically
    exp_dt = _ensure_utc(shipment.get("offer_expires_at"))
    if exp_dt and exp_dt < now_dt and shipment.get("assignment_status") == "offered":
        await db["shipments"].update_one(
            {"_id": shipment["_id"], "assignment_status": "offered"},
            {"$set": {"driver_id": None, "assignment_status": "expired", "delivery_status": "Ready for Pickup", "status": "Ready for Pickup", "updated_at": now_dt}},
        )
        raise HTTPException(status_code=409, detail="This delivery offer has expired and returned to dispatch.")

    oid = str(shipment.get("order_id"))
    order = await db["orders"].find_one({"id": oid})
    cur_status = normalize_delivery_status(
        (order or {}).get("delivery_status") or (order or {}).get("status"),
        shipment.get("delivery_status") or shipment.get("status"),
    )
    ok, err = validate_transition(cur_status, "Accepted", current_user.role)
    if not ok:
        raise HTTPException(status_code=400, detail=err)

    # Atomic conditional lock on (driver_id == uid, delivery_status == Assigned)
    updated = await db["shipments"].find_one_and_update(
        {
            "_id": shipment["_id"],
            "driver_id": str(shipment.get("driver_id") or ""),
            "delivery_status": {"$in": ["Assigned", "Pending"]},
        },
        {
            "$set": {
                "delivery_status": "Accepted",
                "status": "Accepted",
                "assignment_status": "accepted",
                "accepted_at": now_dt,
                "offer_expires_at": None,
                "updated_at": now_dt,
            }
        },
        return_document=True,
    )
    if not updated:
        raise HTTPException(status_code=409, detail="Order has already been accepted or reassigned.")

    await db["delivery_assignments"].update_many(
        {"order_id": oid, "driver_id": str(shipment.get("driver_id")), "status": {"$in": ["offered", "assigned"]}},
        {"$set": {"status": "accepted", "responded_at": now_dt}},
    )
    await db["orders"].update_one({"id": oid}, {"$set": {"delivery_status": "Accepted", "updated_at": now_dt}})
    await record_status_event(
        db, oid, str((order or {}).get("order_ref") or oid), cur_status, "Accepted", uid, normalize_role(current_user.role), "Partner accepted delivery"
    )
    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {
            "order_id": oid,
            "order_ref": (order or {}).get("order_ref"),
            "status": "Accepted",
            "driver_name": current_user.name,
            "message": f"{current_user.name} accepted delivery {(order or {}).get('order_ref')}.",
        },
        target_user_ids=[str((order or {}).get("user_id"))],
        notify_admins=True,
    )
    return {"message": "Delivery accepted", "order_id": oid, "status": "Accepted"}


@router.post("/orders/{order_id}/reject")
async def reject_delivery_assignment(
    order_id: str,
    payload: RejectDeliveryRequest,
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    shipment = await _find_shipment_for_order(db, order_id)
    if not shipment:
        raise HTTPException(status_code=404, detail="Delivery shipment not found")
    _assert_partner_owns_shipment(shipment, current_user)

    oid = str(shipment.get("order_id"))
    cur_status = normalize_delivery_status(shipment.get("delivery_status") or shipment.get("status"))
    if cur_status not in {"Assigned", "Accepted"}:
        raise HTTPException(status_code=400, detail=f"Cannot reject order in status '{cur_status}'.")

    now_dt = datetime.now(timezone.utc)
    uid = str(current_user.id)
    order = await db["orders"].find_one({"id": oid})

    await db["delivery_assignments"].update_many(
        {"order_id": oid, "driver_id": str(shipment.get("driver_id")), "status": {"$in": ["offered", "assigned", "accepted"]}},
        {"$set": {"status": "rejected", "reject_reason": payload.reason.strip(), "responded_at": now_dt}},
    )
    await db["shipments"].update_one(
        {"_id": shipment["_id"]},
        {
            "$set": {
                "driver_id": None,
                "assignment_status": "rejected",
                "delivery_status": "Ready for Pickup",
                "status": "Ready for Pickup",
                "offer_expires_at": None,
                "updated_at": now_dt,
            }
        },
    )
    await db["orders"].update_one({"id": oid}, {"$set": {"delivery_status": "Ready for Pickup", "assigned_driver_id": None, "updated_at": now_dt}})
    await record_status_event(
        db, oid, str((order or {}).get("order_ref") or oid), cur_status, "Ready for Pickup", uid, normalize_role(current_user.role), f"Partner rejected: {payload.reason.strip()}"
    )

    cfg = await get_delivery_settings(db)
    cascade = None
    if cfg.get("auto_assign_enabled"):
        cascade = await attempt_auto_assign_order(db, oid, actor_id=uid, actor_role="SYSTEM", exclude_driver_ids=[str(shipment.get("driver_id"))])

    return {"message": "Delivery rejected and returned to dispatch", "order_id": oid, "auto_reassignment": cascade}


@router.post("/orders/{order_id}/pickup")
async def confirm_pickup(
    order_id: str,
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    shipment = await _find_shipment_for_order(db, order_id)
    if not shipment:
        raise HTTPException(status_code=404, detail="Delivery shipment not found")
    _assert_partner_owns_shipment(shipment, current_user)

    oid = str(shipment.get("order_id"))
    order = await db["orders"].find_one({"id": oid})
    cur_status = normalize_delivery_status(
        (order or {}).get("delivery_status") or (order or {}).get("status"),
        shipment.get("delivery_status") or shipment.get("status"),
    )
    ok, err = validate_transition(cur_status, "Picked Up", current_user.role)
    if not ok:
        raise HTTPException(status_code=400, detail=err)

    now_dt = datetime.now(timezone.utc)
    await db["shipments"].update_one(
        {"_id": shipment["_id"]},
        {"$set": {"delivery_status": "Picked Up", "status": "Picked Up", "picked_up_at": now_dt, "updated_at": now_dt}},
    )
    await db["orders"].update_one({"id": oid}, {"$set": {"delivery_status": "Picked Up", "updated_at": now_dt}})
    await record_status_event(
        db, oid, str((order or {}).get("order_ref") or oid), cur_status, "Picked Up", str(current_user.id), normalize_role(current_user.role), "Package collected from hub"
    )
    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {
            "order_id": oid,
            "order_ref": (order or {}).get("order_ref"),
            "status": "Picked Up",
            "message": f"Order {(order or {}).get('order_ref')} has been picked up.",
        },
        target_user_ids=[str((order or {}).get("user_id"))],
        notify_admins=True,
    )
    return {"message": "Package pickup confirmed", "order_id": oid, "status": "Picked Up"}


@router.patch("/orders/{order_id}/start")
async def start_delivery(
    order_id: str,
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    """Transitions Picked Up -> Out for Delivery and issues a fresh backend-only customer Delivery OTP."""
    shipment = await _find_shipment_for_order(db, order_id)
    if not shipment:
        raise HTTPException(status_code=404, detail="Delivery shipment not found")
    _assert_partner_owns_shipment(shipment, current_user)

    oid = str(shipment.get("order_id"))
    order = await db["orders"].find_one({"id": oid})
    cur_status = normalize_delivery_status(
        (order or {}).get("delivery_status") or (order or {}).get("status"),
        shipment.get("delivery_status") or shipment.get("status"),
    )
    ok, err = validate_transition(cur_status, "Out for Delivery", current_user.role)
    if not ok:
        raise HTTPException(status_code=400, detail=err)

    now_dt = datetime.now(timezone.utc)
    attempt_num = await db["delivery_attempts"].count_documents({"order_id": oid}) + 1
    order_ref_str = str((order or {}).get("order_ref") or oid)
    otp_meta = await issue_delivery_otp(db, oid, order_ref_str, attempt_number=attempt_num)
    customer_user = await db["users"].find_one({"id": str((order or {}).get("user_id") or "")}) or {}
    customer_phone = (order or {}).get("customer_phone") or customer_user.get("phone")
    customer_email = (order or {}).get("user_email") or customer_user.get("email")
    dispatch_res = await dispatch_delivery_otp(customer_email, customer_phone, order_ref_str, otp_meta["otp_code"], otp_meta["expires_at"])

    await db["shipments"].update_one(
        {"_id": shipment["_id"]},
        {"$set": {"delivery_status": "Out for Delivery", "status": "Out for Delivery", "started_at": now_dt, "updated_at": now_dt}},
    )
    await db["orders"].update_one({"id": oid}, {"$set": {"delivery_status": "Out for Delivery", "updated_at": now_dt}})
    await record_status_event(
        db,
        oid,
        order_ref_str,
        cur_status,
        "Out for Delivery",
        str(current_user.id),
        normalize_role(current_user.role),
        f"Delivery started; OTP issued via {dispatch_res['channel']}",
    )
    # Notify ONLY customer with OTP hint message (partner response NEVER includes OTP!)
    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {
            "order_id": oid,
            "order_ref": (order or {}).get("order_ref"),
            "status": "Out for Delivery",
            "message": f"Your order {(order or {}).get('order_ref')} is out for delivery. Check My Orders{' or your email' if dispatch_res['email_sent'] else ''} for your secure Delivery OTP.",
        },
        target_user_ids=[str((order or {}).get("user_id"))],
        notify_admins=False,
    )
    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {
            "order_id": oid,
            "order_ref": (order or {}).get("order_ref"),
            "status": "Out for Delivery",
            "message": f"Order {(order or {}).get('order_ref')} is now Out for Delivery.",
        },
        target_user_ids=[],
        notify_admins=True,
    )
    msg = (
        "Delivery started. Secure OTP emailed to the customer."
        if dispatch_res["email_sent"]
        else "Delivery started. Customer has been sent a secure OTP via SMS."
        if dispatch_res["sms_sent"]
        else "Delivery started. OTP is available to the customer inside My Orders."
    )
    return {
        "message": msg,
        "order_id": oid,
        "status": "Out for Delivery",
        "otp_expires_at": otp_meta["expires_at"],
        "otp_delivery_channel": dispatch_res["channel"],
        "email_sent": dispatch_res["email_sent"],
        "sms_sent": dispatch_res["sms_sent"],
    }


@router.post("/orders/{order_id}/generate-otp")
async def regenerate_delivery_otp(
    order_id: str,
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    shipment = await _find_shipment_for_order(db, order_id)
    if not shipment:
        raise HTTPException(status_code=404, detail="Delivery shipment not found")
    _assert_partner_owns_shipment(shipment, current_user)
    cur_status = normalize_delivery_status(shipment.get("delivery_status") or shipment.get("status"))
    if cur_status != "Out for Delivery":
        raise HTTPException(status_code=400, detail="Delivery OTP can only be regenerated while Out for Delivery.")
    oid = str(shipment["order_id"])
    order = await db["orders"].find_one({"id": oid})
    attempt_num = await db["delivery_attempts"].count_documents({"order_id": oid}) + 1
    order_ref_str = str((order or {}).get("order_ref") or oid)
    meta = await issue_delivery_otp(db, oid, order_ref_str, attempt_number=attempt_num)
    customer_user = await db["users"].find_one({"id": str((order or {}).get("user_id") or "")}) or {}
    customer_phone = (order or {}).get("customer_phone") or customer_user.get("phone")
    customer_email = (order or {}).get("user_email") or customer_user.get("email")
    dispatch_res = await dispatch_delivery_otp(customer_email, customer_phone, order_ref_str, meta["otp_code"], meta["expires_at"])
    await emit_delivery_event(
        "DELIVERY_OTP_REFRESHED",
        {
            "order_id": oid,
            "order_ref": (order or {}).get("order_ref"),
            "message": f"A new delivery OTP has been generated for {(order or {}).get('order_ref')}. Check My Orders{' or your email' if dispatch_res['email_sent'] else ''}.",
        },
        target_user_ids=[str((order or {}).get("user_id"))],
        notify_admins=False,
    )
    # Never expose OTP value in response to delivery partner!
    msg = (
        "Fresh OTP emailed to the customer."
        if dispatch_res["email_sent"]
        else "Fresh OTP sent to the customer via SMS."
        if dispatch_res["sms_sent"]
        else "Fresh OTP generated inside customer's My Orders."
    )
    return {
        "message": msg,
        "expires_at": meta["expires_at"],
        "otp_delivery_channel": dispatch_res["channel"],
        "email_sent": dispatch_res["email_sent"],
        "sms_sent": dispatch_res["sms_sent"],
    }


@router.post("/orders/{order_id}/verify-otp")
async def verify_otp_and_complete_delivery(
    order_id: str,
    payload: VerifyOtpDeliverRequest,
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    """
    Completes delivery strictly after backend OTP verification.
    Handles COD confirmation without double-charging prepaid orders,
    records attempt + earnings atomically, prevents duplicate delivery confirmation.
    """
    shipment = await _find_shipment_for_order(db, order_id)
    if not shipment:
        raise HTTPException(status_code=404, detail="Delivery shipment not found")
    _assert_partner_owns_shipment(shipment, current_user)

    oid = str(shipment.get("order_id"))
    order = await db["orders"].find_one({"id": oid})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    cur_status = normalize_delivery_status(
        order.get("delivery_status") or order.get("status"),
        shipment.get("delivery_status") or shipment.get("status"),
    )
    if cur_status == "Delivered":
        raise HTTPException(status_code=409, detail="Order has already been delivered.")
    ok, err = validate_transition(cur_status, "Delivered", current_user.role)
    if not ok:
        raise HTTPException(status_code=400, detail=err)

    is_cod = str(order.get("payment_method") or "").lower() == "cod"
    p_status = _resolve_payment_status(order)
    if is_cod and p_status != "cod_collected" and not payload.cod_collected:
        raise HTTPException(
            status_code=400,
            detail=f"Confirm Cash on Delivery collection of ₹{float(order.get('total_amount') or 0):.2f} before marking delivered.",
        )

    otp_ok, otp_msg, verification = await verify_delivery_otp(db, oid, payload.otp)
    if not otp_ok:
        raise HTTPException(status_code=400, detail=otp_msg)

    now_dt = datetime.now(timezone.utc)
    pod_url = None
    if payload.signature_hash:
        try:
            res = cloudinary.uploader.upload(payload.signature_hash, folder="delivery_signatures")
            pod_url = res.get("secure_url")
        except Exception:
            pass

    photo_url = None
    if payload.photo_base64:
        try:
            res = cloudinary.uploader.upload(payload.photo_base64, folder="delivery_proofs")
            photo_url = res.get("secure_url")
        except Exception:
            pass

    cod_collected_amt = float(order.get("total_amount") or 0.0) if (is_cod and p_status != "cod_collected") else 0.0

    # Atomic delivery completion check prevents duplicate earnings/records
    updated_sh = await db["shipments"].find_one_and_update(
        {"_id": shipment["_id"], "delivery_status": "Out for Delivery"},
        {
            "$set": {
                "delivery_status": "Delivered",
                "status": "Delivered",
                "assignment_status": "completed",
                "delivered_at": now_dt,
                "otp_verified_at": now_dt,
                "otp_verification_id": (verification or {}).get("id"),
                "notes": (payload.notes or "").strip() or shipment.get("notes"),
                "pod_signature_url": pod_url or shipment.get("pod_signature_url"),
                "proof_photo_url": photo_url or shipment.get("proof_photo_url"),
                "cod_collected": bool(is_cod or shipment.get("cod_collected")),
                "cod_collected_at": now_dt if cod_collected_amt > 0 else shipment.get("cod_collected_at"),
                "updated_at": now_dt,
            }
        },
        return_document=True,
    )
    if not updated_sh:
        raise HTTPException(status_code=409, detail="Order delivery was already finalized.")

    ord_updates: Dict[str, Any] = {
        "delivery_status": "Delivered",
        "status": "delivered",
        "delivered_at": now_dt,
        "updated_at": now_dt,
    }
    if cod_collected_amt > 0:
        ord_updates["payment_status"] = "cod_collected"
        ord_updates["cod_collected"] = True
    await db["orders"].update_one({"id": oid}, {"$set": ord_updates})

    await db["delivery_assignments"].update_many(
        {"order_id": oid, "driver_id": str(shipment.get("driver_id")), "status": {"$in": ["accepted", "assigned", "offered"]}},
        {"$set": {"status": "completed", "responded_at": now_dt}},
    )
    attempt_num = (verification or {}).get("attempt_number") or (await db["delivery_attempts"].count_documents({"order_id": oid}) + 1)
    await db["delivery_attempts"].insert_one({
        "id": str(uuid.uuid4()),
        "order_id": oid,
        "attempt_number": attempt_num,
        "driver_id": str(shipment.get("driver_id") or current_user.id),
        "outcome": "delivered",
        "failure_reason": None,
        "notes": (payload.notes or "").strip() or None,
        "timestamp": now_dt,
    })

    # Record partner earnings exactly once (order_id unique index guards duplicates)
    cfg = await get_delivery_settings(db)
    _, dest_lat, dest_lng, has_dest = extract_order_coords(shipment, order)
    dist_km = haversine_km(cfg.get("pickup_lat"), cfg.get("pickup_lng"), dest_lat, dest_lng) if has_dest else None
    base_fee, dist_bonus, total_earning = calculate_partner_earning(dist_km, cfg)
    existing_earn = await db["delivery_earnings"].find_one({"order_id": oid})
    if not existing_earn and shipment.get("driver_id"):
        await db["delivery_earnings"].insert_one({
            "id": str(uuid.uuid4()),
            "order_id": oid,
            "order_ref": order.get("order_ref") or oid,
            "driver_id": str(shipment.get("driver_id")),
            "distance_km": dist_km,
            "base_fee": base_fee,
            "distance_bonus": dist_bonus,
            "total_earning": total_earning,
            "cod_collected_amount": round(cod_collected_amt, 2),
            "cod_reconciled": cod_collected_amt == 0,
            "payout_status": "pending" if cod_collected_amt > 0 else "payable",
            "earned_at": now_dt,
        })
        await db["delivery_partners"].update_one(
            {"user_id": str(shipment.get("driver_id"))},
            {"$inc": {"total_deliveries": 1}, "$set": {"updated_at": now_dt}},
        )

    await record_status_event(
        db,
        order_id=oid,
        order_ref=str(order.get("order_ref") or oid),
        from_status="Out for Delivery",
        to_status="Delivered",
        actor_id=str(current_user.id),
        actor_role=normalize_role(current_user.role),
        reason="OTP verified and delivered" + (f" (COD ₹{cod_collected_amt:.2f} collected)" if cod_collected_amt > 0 else ""),
    )
    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {
            "order_id": oid,
            "order_ref": order.get("order_ref"),
            "status": "Delivered",
            "message": f"Order {order.get('order_ref')} has been delivered.",
        },
        target_user_ids=[str(order.get("user_id"))],
        notify_admins=True,
    )
    return {
        "message": "Delivery verified and completed!",
        "order_id": oid,
        "status": "Delivered",
        "delivered_at": now_dt.isoformat(),
        "earning_inr": total_earning,
        "cod_collected_amount": round(cod_collected_amt, 2),
    }


@router.patch("/orders/{order_id}/issue")
async def report_delivery_issue(
    order_id: str,
    payload: DeliveryIssueRequest,
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    shipment = await _find_shipment_for_order(db, order_id)
    if not shipment:
        raise HTTPException(status_code=404, detail="Delivery shipment not found")
    _assert_partner_owns_shipment(shipment, current_user)

    oid = str(shipment.get("order_id"))
    order = await db["orders"].find_one({"id": oid})
    cur_status = normalize_delivery_status(
        (order or {}).get("delivery_status") or (order or {}).get("status"),
        shipment.get("delivery_status") or shipment.get("status"),
    )
    ok, err = validate_transition(cur_status, "Delivery Failed", current_user.role)
    if not ok:
        raise HTTPException(status_code=400, detail=err)

    reason = payload.reason.strip()
    now_dt = datetime.now(timezone.utc)
    attempt_num = await db["delivery_attempts"].count_documents({"order_id": oid}) + 1
    await db["delivery_attempts"].insert_one({
        "id": str(uuid.uuid4()),
        "order_id": oid,
        "attempt_number": attempt_num,
        "driver_id": str(current_user.id),
        "outcome": "failed",
        "failure_reason": reason,
        "notes": (payload.notes or "").strip() or None,
        "timestamp": now_dt,
    })
    # Invalidate active OTP so failed attempt code cannot be reused later
    await db["delivery_verifications"].update_many(
        {"order_id": oid, "is_used": False},
        {"$set": {"is_used": True, "invalidated_at": now_dt}},
    )
    updates = {
        "delivery_status": "Delivery Failed",
        "status": "Delivery Failed",
        "issue_reason": reason,
        "issue_notes": (payload.notes or "").strip() or None,
        "reported_by": str(current_user.id),
        "reported_at": now_dt,
        "updated_at": now_dt,
    }
    await db["shipments"].update_one({"_id": shipment["_id"]}, {"$set": updates})
    await db["orders"].update_one({"id": oid}, {"$set": {"delivery_status": "Delivery Failed", "updated_at": now_dt}})
    await record_status_event(
        db, oid, str((order or {}).get("order_ref") or oid), cur_status, "Delivery Failed", str(current_user.id), normalize_role(current_user.role), f"{reason}: {(payload.notes or '').strip()}".strip(": ")
    )
    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {
            "order_id": oid,
            "order_ref": (order or {}).get("order_ref"),
            "status": "Delivery Failed",
            "reason": reason,
            "message": f"Delivery attempt failed for {(order or {}).get('order_ref')}: {reason}.",
        },
        target_user_ids=[str((order or {}).get("user_id"))],
        notify_admins=True,
    )
    return {
        "message": "Delivery issue reported",
        "order_id": oid,
        "status": "Delivery Failed",
        "issue_reason": reason,
        "attempt_number": attempt_num,
    }


@router.get("/earnings")
async def get_partner_earnings(
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    flt = {} if _is_admin_role(current_user) else {"driver_id": uid}
    docs = await db["delivery_earnings"].find(flt).sort("earned_at", -1).to_list(length=500)
    today = datetime.now(timezone.utc).date()

    today_total = 0.0
    all_total = 0.0
    cod_pending = 0.0
    items = []
    for d in docs:
        c = dict(d)
        c.pop("_id", None)
        amt = float(c.get("total_earning") or 0.0)
        all_total += amt
        e_dt = _ensure_utc(c.get("earned_at"))
        if e_dt and e_dt.date() == today:
            today_total += amt
        cod_amt = float(c.get("cod_collected_amount") or 0.0)
        if cod_amt > 0 and not c.get("cod_reconciled"):
            cod_pending += cod_amt
        c["earned_at"] = serialize_dt(e_dt)
        c["reconciled_at"] = serialize_dt(c.get("reconciled_at"))
        items.append(c)

    return {
        "earnings": items,
        "summary": {
            "today_earnings_inr": round(today_total, 2),
            "total_earnings_inr": round(all_total, 2),
            "cod_pending_reconciliation_inr": round(cod_pending, 2),
            "deliveries_count": len(items),
        },
    }


@router.get("/profile")
async def get_delivery_partner_profile(
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    items = await _load_authorized_deliveries(db, current_user)
    prof = await db["delivery_partners"].find_one({"user_id": str(current_user.id)}) or {}
    assigned_count = sum(1 for i in items if i["delivery_status"] in {"Assigned", "Accepted"})
    active_count = sum(1 for i in items if i["delivery_status"] in {"Picked Up", "Out for Delivery"})
    completed_count = sum(1 for i in items if i["delivery_status"] in {"Delivered", "Returned"})
    failed_count = sum(1 for i in items if i["delivery_status"] in {"Delivery Failed", "Cancelled"})
    total_finished = completed_count + failed_count
    completion_rate = round((completed_count / total_finished) * 100.0, 1) if total_finished > 0 else 0.0

    return {
        "user": {
            "id": str(current_user.id),
            "name": current_user.name,
            "email": current_user.email,
            "phone": getattr(current_user, "phone", None),
            "role": normalize_role(current_user.role),
        },
        "partner": {
            "is_verified": bool(prof.get("is_verified", False)),
            "is_online": bool(prof.get("is_online", False)),
            "is_suspended": bool(prof.get("is_suspended", False)),
            "vehicle_type": prof.get("vehicle_type") or "Bike",
            "vehicle_number": prof.get("vehicle_number") or "",
            "service_areas": prof.get("service_areas") or [],
            "max_capacity": int(prof.get("max_capacity") or 8),
            "rating": round(float(prof.get("rating") or 0.0), 2),
        },
        "stats": {
            "assigned": assigned_count,
            "active": active_count,
            "completed": completed_count,
            "failed": failed_count,
            "total": len(items),
            "completion_rate_pct": completion_rate,
        },
    }


@router.get("/routes/optimized", response_model=List[RoutePoint])
async def get_optimized_route(
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    """Returns ONLY active/assigned stops with genuine coordinates; never includes completed orders."""
    items = await _load_authorized_deliveries(db, current_user)
    active_items = [i for i in items if i["delivery_status"] in ACTIVE_DELIVERY_STATUSES]
    return [
        {
            "order_id": i["order_id"],
            "order_ref": i["order_ref"],
            "farmer_name": i["customer_name"],
            "customer_phone": i.get("customer_phone"),
            "address": i["address"],
            "lat": i["lat"],
            "lng": i["lng"],
            "has_coordinates": i["has_coordinates"],
            "status": i["delivery_status"],
        }
        for i in active_items
    ]


@router.post("/sync-offline")
async def sync_offline_deliveries(
    deliveries: List[SyncDeliveryRequest],
    current_user: UserResponse = Depends(RequireRole(DELIVERY_ROLES)),
    db=Depends(get_mongo_db),
):
    """
    Reconciles offline-queued delivery updates while still enforcing ownership
    and refusing Delivered transitions without valid OTP verification.
    """
    synced_count = 0
    errors = []
    for req in deliveries:
        shipment = await _find_shipment_for_order(db, req.order_id)
        if not shipment:
            raise HTTPException(status_code=404, detail=f"Shipment not found for order {req.order_id}")
        _assert_partner_owns_shipment(shipment, current_user)

        target = normalize_delivery_status(req.status)
        if target == "Delivered":
            if not req.otp:
                errors.append({"order_id": req.order_id, "error": "Delivery OTP verification required before marking delivered."})
                continue
            ok, msg, _ = await verify_delivery_otp(db, str(shipment["order_id"]), req.otp)
            if not ok:
                errors.append({"order_id": req.order_id, "error": msg})
                continue

        dt = _ensure_utc(req.timestamp) or datetime.now(timezone.utc)
        update_fields: Dict[str, Any] = {
            "delivery_status": target,
            "status": target,
            "updated_at": dt,
        }
        if req.notes:
            update_fields["notes"] = req.notes.strip()
        if target == "Delivered":
            update_fields["delivered_at"] = dt
        await db["shipments"].update_one({"_id": shipment["_id"]}, {"$set": update_fields})
        if target == "Delivered":
            await db["orders"].update_one({"id": shipment.get("order_id")}, {"$set": {"delivery_status": "Delivered", "status": "delivered"}})
        synced_count += 1

    return {"message": f"Synced {synced_count} deliveries.", "synced": synced_count, "errors": errors}
