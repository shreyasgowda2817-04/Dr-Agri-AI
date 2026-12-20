"""
Order & Shipment Tracking API (/api/v1/shipping/...).

Provides:
- Authenticated customer/admin/assigned-partner tracking endpoint with:
  - Full backend status timeline from `delivery_status_history`
  - Live partner GPS strictly while Picked Up / Out for Delivery (stops automatically on Delivered!)
  - Owner-only Delivery OTP display (NEVER leaked to delivery partners or public)
  - Payment status, cancellation & return eligibility, delivery rating
- Backward-compatible public provenance endpoint (NO PII, NO OTP, NO partner location)
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.models.user import UserResponse
from app.services.delivery_engine import (
    LIVE_TRACKING_STATUSES,
    _ensure_utc,
    extract_order_coords,
    get_customer_active_otp,
    get_delivery_settings,
    normalize_delivery_status,
    normalize_role,
    serialize_dt,
    validate_coords,
)

router = APIRouter()


def _build_timeline_from_history(order: Dict[str, Any], history_docs: List[Dict[str, Any]], current_status: str) -> List[Dict[str, Any]]:
    if history_docs:
        timeline = []
        for ev in history_docs:
            timeline.append({
                "timestamp": serialize_dt(ev.get("timestamp")),
                "title": ev.get("to_status") or current_status,
                "description": ev.get("reason") or f"Order moved to {ev.get('to_status')}.",
                "icon": (
                    "Order" if ev.get("to_status") in {"Order Placed", "Confirmed"}
                    else "Package" if ev.get("to_status") in {"Processing", "Packed", "Ready for Pickup"}
                    else "Truck" if ev.get("to_status") in {"Assigned", "Accepted", "Picked Up", "Out for Delivery", "Return in Transit"}
                    else "CheckCircle" if ev.get("to_status") in {"Delivered", "Returned"}
                    else "Clock"
                ),
                "completed": True,
            })
        return timeline

    order_date = serialize_dt(order.get("created_at"))
    seq = ["Order Placed", "Confirmed", "Packed", "Out for Delivery", "Delivered"]
    idx = seq.index(current_status) if current_status in seq else 0
    return [
        {
            "timestamp": order_date if i <= idx else None,
            "title": step,
            "description": f"Status: {step}" if i <= idx else f"Pending {step.lower()}.",
            "icon": "Order" if i == 0 else ("Package" if i in (1, 2) else ("Truck" if i == 3 else "CheckCircle")),
            "completed": i <= idx,
        }
        for i, step in enumerate(seq)
    ]


@router.get("/orders/{order_ref}/tracking")
async def get_authenticated_order_tracking(
    order_ref: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    order = await db["orders"].find_one({"order_ref": order_ref})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    uid = str(current_user.id)
    role_str = normalize_role(current_user.role)
    oid = str(order["id"])
    shipment = await db["shipments"].find_one({"order_id": oid}) or {}

    is_owner = str(order.get("user_id") or "") == uid
    is_admin = role_str in {"ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"}
    is_assigned_partner = bool(shipment.get("driver_id") and str(shipment.get("driver_id")) == uid)

    if not (is_owner or is_admin or is_assigned_partner):
        raise HTTPException(status_code=403, detail="Not authorized to track this order.")

    current_status = normalize_delivery_status(
        order.get("delivery_status") or order.get("status"),
        shipment.get("delivery_status") or shipment.get("status"),
    )
    p_method = str(order.get("payment_method") or "online").lower()
    p_status = order.get("payment_status") or (
        "refunded" if order.get("status") == "refunded"
        else "refund_pending" if order.get("status") == "refund_pending"
        else ("cod_collected" if order.get("cod_collected") or shipment.get("cod_collected") else "cod_pending") if p_method == "cod"
        else ("paid" if order.get("razorpay_payment_id") or order.get("status") == "completed" else "pending")
    )

    display_addr, dest_lat, dest_lng, has_dest = extract_order_coords(shipment, order)
    history_docs = await db["delivery_status_history"].find({"order_id": oid}).sort("timestamp", 1).to_list(length=100)
    timeline = _build_timeline_from_history(order, history_docs, current_status)

    cfg = await get_delivery_settings(db)
    stale_sec = int(cfg.get("stale_location_seconds", 120))
    now_dt = datetime.now(timezone.utc)

    # Partner details & live GPS strictly during active transit (stops sharing after Delivered!)
    partner_info = None
    live_location = None
    driver_id = shipment.get("driver_id") or order.get("assigned_driver_id")
    if driver_id and current_status in {"Assigned", "Accepted", "Picked Up", "Out for Delivery"}:
        driver_user = await db["users"].find_one({"id": str(driver_id)}) or {}
        partner_prof = await db["delivery_partners"].find_one({"user_id": str(driver_id)}) or {}
        partner_info = {
            "name": driver_user.get("name") or "Delivery Partner",
            "phone": driver_user.get("phone"),
            "vehicle_type": partner_prof.get("vehicle_type") or "Bike",
            "vehicle_number": partner_prof.get("vehicle_number") or "",
            "rating": round(float(partner_prof.get("rating") or 0.0), 2),
        }
        if current_status in LIVE_TRACKING_STATUSES:
            p_lat, p_lng, has_p = validate_coords(partner_prof.get("last_lat"), partner_prof.get("last_lng"))
            last_dt = _ensure_utc(partner_prof.get("last_location_at"))
            age_sec = (now_dt - last_dt).total_seconds() if last_dt else None
            if has_p:
                live_location = {
                    "lat": p_lat,
                    "lng": p_lng,
                    "last_updated": serialize_dt(last_dt),
                    "age_seconds": int(age_sec) if age_sec is not None else None,
                    "is_stale": age_sec is None or age_sec > stale_sec,
                }

    # Strictly OWNER-only OTP (NEVER returned to delivery partner!)
    otp_info = await get_customer_active_otp(db, oid) if (is_owner and current_status == "Out for Delivery") else None

    delivered_dt = _ensure_utc(shipment.get("delivered_at") or order.get("delivered_at"))
    can_cancel = is_owner and current_status in {"Order Placed", "Confirmed", "Processing", "Packed", "Ready for Pickup", "Assigned"}
    can_return = bool(
        is_owner
        and current_status == "Delivered"
        and delivered_dt
        and (now_dt - delivered_dt).days <= int(cfg.get("return_window_days", 7))
    )

    return {
        "order_id": oid,
        "order_ref": order.get("order_ref"),
        "items": order.get("items") or [],
        "subtotal": float(order.get("subtotal") or 0.0),
        "delivery_fee": float(order.get("delivery_fee") or 0.0),
        "total": float(order.get("total_amount") or 0.0),
        "payment_method": p_method,
        "payment_status": p_status,
        "current_status": current_status,
        "delivery_status": current_status,
        "carrier": shipment.get("carrier") or "Dr Agri Logistics",
        "tracking_number": shipment.get("tracking_number"),
        "shipping_address": display_addr,
        "landmark": order.get("landmark"),
        "delivery_instructions": order.get("delivery_instructions"),
        "destination": {"lat": dest_lat, "lng": dest_lng, "has_coordinates": has_dest},
        "estimated_delivery": serialize_dt(shipment.get("estimated_delivery") or order.get("expected_delivery")),
        "delivered_at": serialize_dt(delivered_dt),
        "partner": partner_info,
        "live_location": live_location,
        "live_tracking_active": bool(current_status in LIVE_TRACKING_STATUSES),
        "delivery_otp": otp_info,
        "can_cancel": can_cancel,
        "can_return": can_return,
        "delivery_rating": order.get("delivery_rating"),
        "timeline": timeline,
        "updated_at": serialize_dt(shipment.get("updated_at") or order.get("updated_at") or order.get("created_at")),
    }


@router.get("/{order_ref}")
async def get_shipment_status(
    order_ref: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    order = await db["orders"].find_one({"order_ref": order_ref, "user_id": str(current_user.id)})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    shipment = await db["shipments"].find_one({"order_id": order["id"]})
    if not shipment:
        return {
            "status": normalize_delivery_status(order.get("delivery_status") or order.get("status")),
            "carrier": "Dr Agri Logistics",
            "tracking_number": None,
            "estimated_delivery": None,
            "updated_at": serialize_dt(order.get("created_at")),
        }

    return {
        "status": normalize_delivery_status(order.get("delivery_status") or order.get("status"), shipment.get("delivery_status") or shipment.get("status")),
        "carrier": shipment.get("carrier") or "Dr Agri Logistics",
        "tracking_number": shipment.get("tracking_number"),
        "estimated_delivery": serialize_dt(shipment.get("estimated_delivery")),
        "updated_at": serialize_dt(shipment.get("updated_at")),
    }


@router.get("/track/public/{order_ref}")
async def get_public_tracking(
    order_ref: str,
    db=Depends(get_mongo_db),
):
    """Public provenance tracking: NO customer PII, NO OTP, NO live partner GPS."""
    order = await db["orders"].find_one({"order_ref": order_ref})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    oid = str(order["id"])
    shipment = await db["shipments"].find_one({"order_id": oid}) or {}
    current_status = normalize_delivery_status(
        order.get("delivery_status") or order.get("status"),
        shipment.get("delivery_status") or shipment.get("status"),
    )
    history_docs = await db["delivery_status_history"].find({"order_id": oid}).sort("timestamp", 1).to_list(length=100)
    timeline = _build_timeline_from_history(order, history_docs, current_status)

    return {
        "order_ref": order.get("order_ref"),
        "current_status": current_status,
        "delivery_status": current_status,
        "carrier": shipment.get("carrier") or "Dr Agri Logistics",
        "tracking_number": shipment.get("tracking_number"),
        "items": order.get("items") or [],
        "total": float(order.get("total_amount") or 0.0),
        "timeline": timeline,
        "estimated_delivery": serialize_dt(shipment.get("estimated_delivery") or order.get("expected_delivery")),
    }
