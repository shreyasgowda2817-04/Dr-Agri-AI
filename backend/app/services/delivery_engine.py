"""
Core Delivery Management Engine for Dr Agri AI.

Provides:
- Canonical 16-status backend-enforced order delivery state machine
- Legacy status normalization for backward compatibility
- Strict role-based transition permissions
- Strict GPS coordinate validation (rejects (0, 0), NaN, booleans, out-of-range)
- Real Haversine distance & delivery fee / partner earnings calculation
- Secure Delivery OTP generation, SHA-256 hash verification, expiry, single-use,
  attempt limits, and Fernet-encrypted customer-only retrieval
- Immutable delivery status history recording
- Atomic assignment helpers & eligible partner scoring
- Real-time WebSocket event emitter using existing ConnectionManager
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import math
import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

import httpx
from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings

logger = logging.getLogger("dr_agri_ai.delivery")

# ---------------------------------------------------------------------------
# 1. Canonical Lifecycle Statuses & Role Permissions
# ---------------------------------------------------------------------------

DELIVERY_STATUSES: Tuple[str, ...] = (
    "Order Placed",
    "Confirmed",
    "Processing",
    "Packed",
    "Ready for Pickup",
    "Assigned",
    "Accepted",
    "Picked Up",
    "Out for Delivery",
    "Delivered",
    "Delivery Failed",
    "Rescheduled",
    "Return Requested",
    "Return in Transit",
    "Returned",
    "Cancelled",
)

PAYMENT_STATUSES: Tuple[str, ...] = (
    "pending",
    "paid",
    "cod_pending",
    "cod_collected",
    "refund_pending",
    "refunded",
    "failed",
)

FAILURE_REASONS: Tuple[str, ...] = (
    "Customer unavailable",
    "Incorrect address",
    "Customer refused delivery",
    "Unable to contact customer",
    "Vehicle problem",
    "Damaged package",
    "Weather conditions",
    "Other",
)

VEHICLE_TYPES: Tuple[str, ...] = (
    "Bike",
    "Scooter",
    "Three-Wheeler",
    "Mini Truck",
    "Pickup Van",
    "Tempo",
)

# Maps legacy values stored in existing orders/shipments to canonical statuses
_LEGACY_STATUS_MAP: Dict[str, str] = {
    "pending": "Order Placed",
    "order placed": "Order Placed",
    "order_placed": "Order Placed",
    "placed": "Order Placed",
    "confirmed": "Confirmed",
    "completed": "Order Placed",  # legacy checkout stamped orders as 'completed' immediately
    "processing": "Processing",
    "packed": "Packed",
    "ready for pickup": "Ready for Pickup",
    "ready_for_pickup": "Ready for Pickup",
    "assigned": "Assigned",
    "offered": "Assigned",
    "accepted": "Accepted",
    "picked up": "Picked Up",
    "picked_up": "Picked Up",
    "shipped": "Picked Up",
    "in transit": "Out for Delivery",
    "in_transit": "Out for Delivery",
    "out for delivery": "Out for Delivery",
    "out_for_delivery": "Out for Delivery",
    "active": "Out for Delivery",
    "delivered": "Delivered",
    "failed": "Delivery Failed",
    "issue": "Delivery Failed",
    "delivery failed": "Delivery Failed",
    "delivery_failed": "Delivery Failed",
    "rescheduled": "Rescheduled",
    "return requested": "Return Requested",
    "return_requested": "Return Requested",
    "return in transit": "Return in Transit",
    "return_in_transit": "Return in Transit",
    "returned": "Returned",
    "cancelled": "Cancelled",
    "canceled": "Cancelled",
    "refund_pending": "Cancelled",
    "refunded": "Cancelled",
}

ACTIVE_DELIVERY_STATUSES = frozenset({"Assigned", "Accepted", "Picked Up", "Out for Delivery"})
LIVE_TRACKING_STATUSES = frozenset({"Picked Up", "Out for Delivery"})
TERMINAL_DELIVERY_STATUSES = frozenset({"Delivered", "Returned", "Cancelled"})

# Strict directed graph of valid next states
ALLOWED_TRANSITIONS: Dict[str, frozenset[str]] = {
    "Order Placed": frozenset({"Confirmed", "Processing", "Cancelled"}),
    "Confirmed": frozenset({"Processing", "Packed", "Cancelled"}),
    "Processing": frozenset({"Packed", "Cancelled"}),
    "Packed": frozenset({"Ready for Pickup", "Cancelled"}),
    "Ready for Pickup": frozenset({"Assigned", "Cancelled"}),
    "Assigned": frozenset({"Accepted", "Ready for Pickup", "Assigned", "Cancelled"}),
    "Accepted": frozenset({"Picked Up", "Ready for Pickup", "Assigned", "Cancelled"}),
    "Picked Up": frozenset({"Out for Delivery", "Delivery Failed"}),
    "Out for Delivery": frozenset({"Delivered", "Delivery Failed"}),
    "Delivery Failed": frozenset({"Rescheduled", "Assigned", "Return Requested", "Return in Transit", "Cancelled"}),
    "Rescheduled": frozenset({"Ready for Pickup", "Assigned", "Cancelled"}),
    "Delivered": frozenset({"Return Requested"}),
    "Return Requested": frozenset({"Return in Transit", "Delivered", "Cancelled"}),
    "Return in Transit": frozenset({"Returned"}),
    "Returned": frozenset(),
    "Cancelled": frozenset(),
}

# Which roles are allowed to trigger a transition INTO target_status
TRANSITION_ROLE_PERMISSIONS: Dict[str, frozenset[str]] = {
    "Confirmed": frozenset({"ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"}),
    "Processing": frozenset({"ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"}),
    "Packed": frozenset({"ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"}),
    "Ready for Pickup": frozenset({"ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"}),
    "Assigned": frozenset({"ADMIN", "SUPER_ADMIN"}),
    "Accepted": frozenset({"DELIVERY_PARTNER", "ADMIN", "SUPER_ADMIN"}),
    "Picked Up": frozenset({"DELIVERY_PARTNER", "ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"}),
    "Out for Delivery": frozenset({"DELIVERY_PARTNER", "ADMIN", "SUPER_ADMIN"}),
    "Delivered": frozenset({"DELIVERY_PARTNER", "ADMIN", "SUPER_ADMIN"}),
    "Delivery Failed": frozenset({"DELIVERY_PARTNER", "ADMIN", "SUPER_ADMIN"}),
    "Rescheduled": frozenset({"ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"}),
    "Return Requested": frozenset({"FARMER", "ADMIN", "SUPER_ADMIN", "AGRONOMY_EXPERT", "ADVERTISER", "NURSERY_MANAGER"}),
    "Return in Transit": frozenset({"ADMIN", "SUPER_ADMIN", "DELIVERY_PARTNER"}),
    "Returned": frozenset({"ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"}),
    "Cancelled": frozenset({"FARMER", "ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER", "AGRONOMY_EXPERT", "ADVERTISER", "NURSERY_MANAGER"}),
}

DEFAULT_DELIVERY_SETTINGS: Dict[str, Any] = {
    "_id": "default",
    "id": "default",
    "pickup_name": "Dr Agri Fulfillment Hub",
    "pickup_address": "",
    "pickup_lat": None,
    "pickup_lng": None,
    "auto_assign_enabled": True,
    "offer_timeout_seconds": 120,
    "otp_ttl_minutes": 30,
    "otp_max_attempts": 5,
    "base_delivery_fee": 40.0,
    "per_km_fee": 5.0,
    "free_delivery_threshold": 999.0,
    "partner_commission_base": 35.0,
    "partner_per_km_bonus": 4.0,
    "default_partner_capacity": 8,
    "return_window_days": 7,
    "stale_location_seconds": 120,
}


def normalize_role(role_val: Any) -> str:
    raw = role_val.value if hasattr(role_val, "value") else role_val
    return str(raw or "FARMER").strip().upper()


def normalize_delivery_status(raw_status: Any, shipment_status: Any = None) -> str:
    """
    Resolves canonical 16-state delivery status from shipment/order docs cleanly.
    Prioritizes explicit shipment delivery_status if present and valid.
    """
    for candidate in (shipment_status, raw_status):
        if candidate is None:
            continue
        txt = str(candidate).strip()
        if not txt:
            continue
        if txt in DELIVERY_STATUSES:
            return txt
        mapped = _LEGACY_STATUS_MAP.get(txt.lower())
        if mapped:
            return mapped
    return "Order Placed"


def classify_bucket(canonical_status: str) -> str:
    st = normalize_delivery_status(canonical_status)
    if st in {"Delivered", "Returned"}:
        return "completed"
    if st in {"Delivery Failed", "Cancelled"}:
        return "failed"
    if st in {"Picked Up", "Out for Delivery"}:
        return "active"
    if st in {"Return Requested", "Return in Transit"}:
        return "returns"
    return "assigned"


def validate_transition(current_status: str, target_status: str, actor_role: Any) -> Tuple[bool, str]:
    """
    Backend-enforced transition guard.
    Prevents illegal jumps (e.g., Order Placed -> Delivered, Delivered -> Out for Delivery)
    and unauthorized role actions.
    """
    cur = normalize_delivery_status(current_status)
    if target_status not in DELIVERY_STATUSES:
        return False, f"Unknown delivery status '{target_status}'."

    allowed_next = ALLOWED_TRANSITIONS.get(cur, frozenset())
    if target_status not in allowed_next:
        return False, f"Cannot transition order from '{cur}' to '{target_status}'."

    role_str = normalize_role(actor_role)
    permitted_roles = TRANSITION_ROLE_PERMISSIONS.get(target_status, frozenset({"ADMIN", "SUPER_ADMIN"}))
    if role_str not in permitted_roles:
        return False, f"Role '{role_str}' is not authorized to move order to '{target_status}'."

    # Customer self-cancel strictly before pickup
    if target_status == "Cancelled" and role_str not in {"ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"}:
        if cur in {"Picked Up", "Out for Delivery", "Delivered", "Returned"}:
            return False, "Order cannot be cancelled after pickup. Please request a return after delivery."

    return True, ""


def get_allowed_partner_actions(canonical_status: str, assignment_status: Optional[str] = None) -> List[str]:
    """Returns exact action keys valid for a delivery partner given current order status."""
    st = normalize_delivery_status(canonical_status)
    a_st = str(assignment_status or "").strip().lower()
    if st == "Assigned" or a_st == "offered":
        return ["accept", "reject"]
    if st == "Accepted":
        return ["pickup", "reject"]
    if st == "Picked Up":
        return ["start_delivery", "report_issue"]
    if st == "Out for Delivery":
        return ["verify_otp_deliver", "report_issue"]
    if st == "Return in Transit":
        return ["confirm_return_received"]
    return []


# ---------------------------------------------------------------------------
# 2. Coordinate Validation & Distance / Fee Math (Zero Fake Defaults)
# ---------------------------------------------------------------------------

def parse_finite_float(val: Any) -> Optional[float]:
    if val is None or isinstance(val, bool):
        return None
    try:
        num = float(val)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    return num


def validate_coords(lat: Any, lng: Any) -> Tuple[Optional[float], Optional[float], bool]:
    """
    Validates real GPS latitude/longitude strictly.
    Explicitly rejects (0, 0) null-island sentinel, booleans, strings, NaN/Inf,
    and out-of-bounds values. Never substitutes default coordinates.
    """
    lat_f = parse_finite_float(lat)
    lng_f = parse_finite_float(lng)
    if lat_f is None or lng_f is None:
        return None, None, False
    if not (-90.0 <= lat_f <= 90.0) or not (-180.0 <= lng_f <= 180.0):
        return None, None, False
    if abs(lat_f) < 1e-6 and abs(lng_f) < 1e-6:
        return None, None, False
    return round(lat_f, 6), round(lng_f, 6), True


def extract_order_coords(
    shipment: Optional[Dict[str, Any]],
    order: Optional[Dict[str, Any]],
) -> Tuple[str, Optional[float], Optional[float], bool]:
    """
    Extracts verified delivery address + coordinates strictly from shipment/order records.
    Never falls back to customer profile defaults or hardcoded city coordinates.
    """
    sh = shipment or {}
    ord_doc = order or {}
    raw_addr = str(ord_doc.get("shipping_address") or sh.get("shipping_address") or "").strip()
    parts = [p.strip() for p in raw_addr.split("|")] if raw_addr else []
    display_address = parts[0] if parts and parts[0] else ""
    if not display_address:
        addr_bits = [
            ord_doc.get("village"),
            ord_doc.get("taluk"),
            ord_doc.get("district"),
            ord_doc.get("pincode"),
        ]
        display_address = ", ".join(str(b).strip() for b in addr_bits if b and str(b).strip())
    if not display_address:
        display_address = "Address not provided"

    candidates = [
        (sh.get("delivery_lat"), sh.get("delivery_lng")),
        (sh.get("lat"), sh.get("lng")),
        (ord_doc.get("delivery_lat"), ord_doc.get("delivery_lng")),
        (ord_doc.get("lat"), ord_doc.get("lng")),
    ]
    if len(parts) >= 3:
        candidates.append((parts[1], parts[2]))

    for cand_lat, cand_lng in candidates:
        lat_v, lng_v, valid = validate_coords(cand_lat, cand_lng)
        if valid:
            return display_address, lat_v, lng_v, True

    return display_address, None, None, False


def haversine_km(
    lat1: Any,
    lng1: Any,
    lat2: Any,
    lng2: Any,
) -> Optional[float]:
    la1, lo1, ok1 = validate_coords(lat1, lng1)
    la2, lo2, ok2 = validate_coords(lat2, lng2)
    if not (ok1 and ok2):
        return None
    rad = math.radians
    dlat = rad(la2 - la1)
    dlng = rad(lo2 - lo1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(rad(la1)) * math.cos(rad(la2)) * math.sin(dlng / 2) ** 2
    )
    return round(6371.0 * 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a))), 2)


def calculate_delivery_charge(
    subtotal: float,
    distance_km: Optional[float],
    cfg: Optional[Dict[str, Any]] = None,
) -> float:
    s = {**DEFAULT_DELIVERY_SETTINGS, **(cfg or {})}
    if subtotal >= float(s.get("free_delivery_threshold", 999.0)):
        return 0.0
    base = max(0.0, float(s.get("base_delivery_fee", 40.0)))
    per_km = max(0.0, float(s.get("per_km_fee", 5.0)))
    km = max(0.0, float(distance_km)) if distance_km is not None else 0.0
    return round(base + km * per_km, 2)


def calculate_partner_earning(
    distance_km: Optional[float],
    cfg: Optional[Dict[str, Any]] = None,
) -> Tuple[float, float, float]:
    s = {**DEFAULT_DELIVERY_SETTINGS, **(cfg or {})}
    base = round(max(0.0, float(s.get("partner_commission_base", 35.0))), 2)
    per_km = max(0.0, float(s.get("partner_per_km_bonus", 4.0)))
    bonus = round((max(0.0, float(distance_km)) * per_km) if distance_km is not None else 0.0, 2)
    return base, bonus, round(base + bonus, 2)


# ---------------------------------------------------------------------------
# 3. Secure Delivery OTP (Fernet encrypted vault + salted SHA-256 verification)
# ---------------------------------------------------------------------------

def _get_fernet() -> Fernet:
    digest = hashlib.sha256(str(settings.SECRET_KEY).encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def hash_otp(otp: str, order_id: str, attempt_number: int) -> str:
    msg = f"{order_id}:{attempt_number}:{otp.strip()}".encode("utf-8")
    return hmac.new(str(settings.SECRET_KEY).encode("utf-8"), msg, hashlib.sha256).hexdigest()


def encrypt_otp_for_customer(otp: str) -> str:
    return _get_fernet().encrypt(otp.encode("utf-8")).decode("utf-8")


def decrypt_otp_for_customer(token: Optional[str]) -> Optional[str]:
    if not token:
        return None
    try:
        return _get_fernet().decrypt(token.encode("utf-8")).decode("utf-8")
    except (InvalidToken, ValueError, TypeError):
        return None


async def get_delivery_settings(db) -> Dict[str, Any]:
    doc = await db["delivery_settings"].find_one({"_id": "default"})
    if not doc:
        return dict(DEFAULT_DELIVERY_SETTINGS)
    merged = {**DEFAULT_DELIVERY_SETTINGS, **doc}
    merged.pop("_id", None)
    return merged


async def issue_delivery_otp(
    db,
    order_id: str,
    order_ref: str,
    attempt_number: int = 1,
    ttl_minutes: Optional[int] = None,
    max_attempts: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Invalidates any prior unused OTP for this order and creates a fresh
    cryptographically random 6-digit OTP bound to (order_id, attempt_number).
    """
    cfg = await get_delivery_settings(db)
    ttl = int(ttl_minutes if ttl_minutes is not None else cfg.get("otp_ttl_minutes", 30))
    max_att = int(max_attempts if max_attempts is not None else cfg.get("otp_max_attempts", 5))
    now_dt = datetime.now(timezone.utc)
    expires_at = now_dt + timedelta(minutes=max(5, ttl))

    otp_code = f"{secrets.randbelow(1_000_000):06d}"
    record = {
        "id": str(uuid.uuid4()),
        "order_id": order_id,
        "order_ref": order_ref,
        "attempt_number": attempt_number,
        "otp_hash": hash_otp(otp_code, order_id, attempt_number),
        "customer_otp_enc": encrypt_otp_for_customer(otp_code),
        "attempts_used": 0,
        "max_attempts": max(1, max_att),
        "is_used": False,
        "verified_at": None,
        "expires_at": expires_at,
        "created_at": now_dt,
    }

    # Invalidate older active OTPs for this order atomically
    await db["delivery_verifications"].update_many(
        {"order_id": order_id, "is_used": False},
        {"$set": {"is_used": True, "invalidated_at": now_dt}},
    )
    await db["delivery_verifications"].insert_one(record)
    return {"otp_code": otp_code, "expires_at": expires_at.isoformat(), "attempt_number": attempt_number, "verification_id": record["id"]}


async def get_customer_active_otp(db, order_id: str) -> Optional[Dict[str, Any]]:
    """
    Strictly for the authenticated customer who owns the order.
    Never call this from Delivery Partner routes or public tracking endpoints.
    """
    recs = await db["delivery_verifications"].find(
        {"order_id": order_id, "is_used": False}
    ).sort("created_at", -1).limit(1).to_list(length=1)
    if not recs:
        return None
    rec = recs[0]
    exp = rec.get("expires_at")
    exp_dt = _ensure_utc(exp)
    if exp_dt and exp_dt < datetime.now(timezone.utc):
        return None
    code = decrypt_otp_for_customer(rec.get("customer_otp_enc"))
    if not code:
        return None
    return {
        "code": code,
        "expires_at": exp_dt.isoformat() if exp_dt else None,
        "attempt_number": rec.get("attempt_number", 1),
        "attempts_remaining": max(0, int(rec.get("max_attempts", 5)) - int(rec.get("attempts_used", 0))),
    }


async def verify_delivery_otp(db, order_id: str, submitted_otp: str) -> Tuple[bool, str, Optional[Dict[str, Any]]]:
    """
    Verifies OTP against latest active verification record:
    - Rejects missing/malformed codes
    - Rejects expired OTPs
    - Enforces max attempt limits
    - Rejects already-used OTPs (prevents replay)
    - Uses constant-time hmac.compare_digest
    """
    clean = str(submitted_otp or "").strip()
    if len(clean) != 6 or not clean.isdigit():
        return False, "Enter the 6-digit delivery OTP from the customer.", None

    recs = await db["delivery_verifications"].find(
        {"order_id": order_id}
    ).sort("created_at", -1).limit(1).to_list(length=1)
    if not recs:
        return False, "No active delivery OTP exists for this order. Start delivery to generate one.", None

    rec = recs[0]
    if rec.get("is_used"):
        if rec.get("verified_at"):
            return False, "This delivery OTP has already been used.", None
        return False, "This delivery OTP is no longer active. Request a new OTP.", None

    now_dt = datetime.now(timezone.utc)
    exp_dt = _ensure_utc(rec.get("expires_at"))
    if exp_dt and exp_dt < now_dt:
        await db["delivery_verifications"].update_one(
            {"id": rec["id"]},
            {"$set": {"is_used": True, "expired_at": now_dt}},
        )
        return False, "Delivery OTP has expired. Ask the customer or generate a fresh OTP.", None

    attempts_used = int(rec.get("attempts_used", 0))
    max_attempts = int(rec.get("max_attempts", 5))
    if attempts_used >= max_attempts:
        await db["delivery_verifications"].update_one(
            {"id": rec["id"]},
            {"$set": {"is_used": True, "locked_at": now_dt}},
        )
        return False, "Maximum OTP verification attempts exceeded. Regenerate OTP or contact admin.", None

    expected_hash = str(rec.get("otp_hash") or "")
    candidate_hash = hash_otp(clean, order_id, int(rec.get("attempt_number", 1)))
    if not hmac.compare_digest(expected_hash, candidate_hash):
        new_used = attempts_used + 1
        updates: Dict[str, Any] = {"attempts_used": new_used}
        if new_used >= max_attempts:
            updates["is_used"] = True
            updates["locked_at"] = now_dt
        await db["delivery_verifications"].update_one({"id": rec["id"]}, {"$set": updates})
        remaining = max(0, max_attempts - new_used)
        return False, f"Incorrect delivery OTP. {remaining} attempts remaining.", None

    # Atomic single-use consumption prevents concurrent replay / duplicate delivery confirmation
    consumed = await db["delivery_verifications"].find_one_and_update(
        {"id": rec["id"], "is_used": False},
        {"$set": {"is_used": True, "verified_at": now_dt, "attempts_used": attempts_used + 1}},
        return_document=True,
    )
    if not consumed:
        return False, "This delivery OTP has already been verified.", None
    return True, "OTP verified successfully.", consumed


# ---------------------------------------------------------------------------
# 4. Datetime & Status History & Real-Time WebSocket Events
# ---------------------------------------------------------------------------

def _ensure_utc(val: Any) -> Optional[datetime]:
    if isinstance(val, datetime):
        return val if val.tzinfo else val.replace(tzinfo=timezone.utc)
    if isinstance(val, str) and val.strip():
        try:
            dt = datetime.fromisoformat(val.strip().replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def serialize_dt(val: Any) -> Optional[str]:
    dt = _ensure_utc(val)
    return dt.isoformat() if dt else None


async def record_status_event(
    db,
    order_id: str,
    order_ref: str,
    from_status: Optional[str],
    to_status: str,
    actor_id: str,
    actor_role: str,
    reason: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    event = {
        "id": str(uuid.uuid4()),
        "order_id": order_id,
        "order_ref": order_ref,
        "from_status": from_status,
        "to_status": to_status,
        "actor_id": str(actor_id),
        "actor_role": normalize_role(actor_role),
        "reason": (reason or "").strip() or None,
        "metadata": metadata or {},
        "timestamp": datetime.now(timezone.utc),
    }
    await db["delivery_status_history"].insert_one(event)
    return event


async def emit_delivery_event(
    event_type: str,
    payload: Dict[str, Any],
    target_user_ids: Optional[Sequence[str]] = None,
    notify_admins: bool = True,
) -> None:
    """
    Best-effort live WebSocket broadcast over existing ConnectionManager AND
    persistent MongoDB notifications for all non-heartbeat delivery events.
    """
    try:
        from app.api.websockets.notifications import manager

        msg = {
            "type": event_type,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            **payload,
        }
        sent: set[str] = set()
        for uid in target_user_ids or []:
            if uid and str(uid) not in sent:
                sent.add(str(uid))
                await manager.send_personal_message(msg, str(uid))
        if notify_admins and hasattr(manager, "send_to_admins"):
            await manager.send_to_admins(msg, exclude_user_ids=sent)
    except Exception:
        pass

    # Persist real notifications in MongoDB (skip high-frequency GPS location heartbeats)
    if event_type == "PARTNER_LOCATION_UPDATED":
        return
    try:
        from app.core.database import db_instance
        from app.services.notification_service import send_notification, notify_admins as _notify_admins

        db = db_instance.db
        if db is None:
            return
        order_id = str(payload.get("order_id") or "")
        order_ref = str(payload.get("order_ref") or order_id or "Order")
        status_val = str(payload.get("status") or "").strip()
        raw_msg = str(payload.get("message") or f"Order {order_ref} updated.")

        for uid in target_user_ids or []:
            if not uid:
                continue
            uid_s = str(uid)
            is_partner_offer = event_type == "DELIVERY_ASSIGNED" and str(payload.get("driver_id") or "") == uid_s
            is_otp_event = event_type in ("DELIVERY_OTP_REFRESHED",) or (
                event_type == "DELIVERY_STATUS_CHANGED" and status_val == "Out for Delivery"
            )
            if is_partner_offer:
                await send_notification(
                    db,
                    uid_s,
                    category="delivery",
                    title_key="delivery.offer.title",
                    body_key="delivery.offer.body",
                    params={"order_ref": order_ref},
                    priority="high",
                    entity_id=order_id,
                    entity_type="order",
                    action_url="/deliveries/requests",
                    actions=[
                        {"id": "accept", "label": "Accept", "method": "POST", "endpoint": f"/delivery/orders/{order_id}/accept"},
                    ],
                    channels=["in_app", "push"],
                    legacy_type="ORDER",
                )
            elif is_otp_event:
                await send_notification(
                    db,
                    uid_s,
                    category="delivery",
                    title_key="delivery.otp_notice.title",
                    body_key="delivery.otp_notice.body",
                    params={"order_ref": order_ref},
                    priority="high",
                    entity_id=order_id,
                    entity_type="order",
                    action_url=f"/tracking/{order_ref}",
                    channels=["in_app", "push"],
                    legacy_type="ORDER",
                )
            else:
                await send_notification(
                    db,
                    uid_s,
                    category="delivery",
                    title_key="delivery.status.title",
                    body_key="delivery.status.body",
                    params={"order_ref": order_ref, "status": status_val or "Update", "message": raw_msg},
                    priority="high" if status_val in ("Delivery Failed", "Cancelled") else "normal",
                    entity_id=order_id,
                    entity_type="order",
                    action_url=f"/tracking/{order_ref}",
                    channels=["in_app", "push"],
                    legacy_type="ORDER",
                )

        if notify_admins and event_type in ("DELIVERY_UNASSIGNED_ALERT", "DELIVERY_FAILED", "RETURN_UPDATED"):
            await _notify_admins(
                db,
                category="delivery",
                title_key="delivery.status.title",
                body_key="delivery.status.body",
                params={"order_ref": order_ref, "status": status_val or "Alert", "message": raw_msg},
                priority="high",
                entity_id=order_id,
                entity_type="order",
                action_url="/admin/failed-deliveries" if event_type == "DELIVERY_FAILED" else "/admin/unassigned-orders",
                dedup_key=f"adm_dlv:{event_type}:{order_id}:{status_val}",
                include_warehouse=True,
            )
    except Exception:
        pass


# ---------------------------------------------------------------------------
# 5. Eligible Partner Ranking & Auto-Assignment Engine
# ---------------------------------------------------------------------------

def _area_matches(service_areas: Any, order: Dict[str, Any]) -> bool:
    if not service_areas:
        return True
    if isinstance(service_areas, str):
        tokens = [t.strip().lower() for t in service_areas.split(",") if t.strip()]
    else:
        tokens = [str(t).strip().lower() for t in service_areas if str(t).strip()]
    if not tokens or "all" in tokens or "*" in tokens:
        return True
    haystack = " ".join(
        str(order.get(k) or "")
        for k in ("shipping_address", "village", "taluk", "district", "pincode")
    ).lower()
    return any(tok in haystack for tok in tokens)


async def score_eligible_partners(
    db,
    order: Dict[str, Any],
    shipment: Optional[Dict[str, Any]] = None,
    exclude_driver_ids: Optional[Sequence[str]] = None,
    require_online: bool = False,
    require_verified: bool = False,
) -> List[Dict[str, Any]]:
    """
    Returns enriched delivery partner profiles ranked for manual drawer & auto-assign.
    Computes genuine distance from pickup/order coordinates when valid; otherwise None.
    """
    cfg = await get_delivery_settings(db)
    excluded = {str(d) for d in (exclude_driver_ids or []) if d}

    users = await db["users"].find({"role": "DELIVERY_PARTNER"}).to_list(length=500)
    partner_docs = await db["delivery_partners"].find().to_list(length=500)
    partner_map = {str(p.get("user_id") or p.get("id")): p for p in partner_docs}
    all_shipments = await db["shipments"].find().to_list(length=1000)

    # Active workload count derived strictly from live DB shipments
    workload: Dict[str, int] = {}
    for sh in all_shipments:
        did = str(sh.get("driver_id") or "")
        if not did:
            continue
        st = normalize_delivery_status(sh.get("delivery_status") or sh.get("status"))
        if st in ACTIVE_DELIVERY_STATUSES:
            workload[did] = workload.get(did, 0) + 1

    pickup_lat, pickup_lng, has_pickup = validate_coords(cfg.get("pickup_lat"), cfg.get("pickup_lng"))
    _, dest_lat, dest_lng, has_dest = extract_order_coords(shipment, order)
    ref_lat, ref_lng = (pickup_lat, pickup_lng) if has_pickup else ((dest_lat, dest_lng) if has_dest else (None, None))

    ranked: List[Dict[str, Any]] = []
    for u in users:
        uid = str(u.get("id") or u.get("_id") or "")
        if not uid or uid in excluded:
            continue
        p = partner_map.get(uid, {})
        is_active = u.get("is_active", True) is not False and not p.get("is_suspended", False)
        is_verified = bool(p.get("is_verified", False))
        is_online = bool(p.get("is_online", False))
        max_cap = int(p.get("max_capacity") or cfg.get("default_partner_capacity", 8))
        cur_load = workload.get(uid, 0)
        rem_cap = max(0, max_cap - cur_load)
        area_ok = _area_matches(p.get("service_areas"), order)

        if require_online and (not is_online or not is_active):
            continue
        if require_verified and not is_verified:
            continue
        if (require_online or require_verified) and (rem_cap <= 0 or not area_ok):
            continue

        p_lat, p_lng, has_p_coords = validate_coords(p.get("last_lat"), p.get("last_lng"))
        dist_km = haversine_km(p_lat, p_lng, ref_lat, ref_lng) if (has_p_coords and ref_lat is not None) else None

        ranked.append({
            "user_id": uid,
            "name": u.get("name") or "Delivery Partner",
            "email": u.get("email"),
            "phone": u.get("phone"),
            "is_active": is_active,
            "is_suspended": bool(p.get("is_suspended", False)),
            "is_verified": is_verified,
            "is_online": is_online,
            "service_areas": p.get("service_areas") or [],
            "area_match": area_ok,
            "vehicle_type": p.get("vehicle_type") or "Bike",
            "vehicle_number": p.get("vehicle_number") or "",
            "max_capacity": max_cap,
            "current_workload": cur_load,
            "remaining_capacity": rem_cap,
            "rating": round(float(p.get("rating") or 0.0), 2),
            "rating_count": int(p.get("rating_count") or 0),
            "total_deliveries": int(p.get("total_deliveries") or 0),
            "distance_km": dist_km,
            "has_location": has_p_coords,
            "last_location_at": serialize_dt(p.get("last_location_at")),
            "eligible": bool(is_active and is_verified and is_online and rem_cap > 0 and area_ok),
        })

    ranked.sort(
        key=lambda x: (
            0 if x["eligible"] else 1,
            0 if x["is_online"] else 1,
            0 if x["is_verified"] else 1,
            x["distance_km"] if x["distance_km"] is not None else 1e9,
            x["current_workload"],
            -x["rating"],
        )
    )
    return ranked


async def attempt_auto_assign_order(
    db,
    order_id: str,
    actor_id: str,
    actor_role: str = "SYSTEM",
    exclude_driver_ids: Optional[Sequence[str]] = None,
) -> Dict[str, Any]:
    """
    Finds the highest-scoring eligible online verified partner and creates an
    atomic timed offer in `delivery_assignments`.
    If none exist, places the order in unassigned queue and alerts admins.
    """
    cfg = await get_delivery_settings(db)
    shipment = await db["shipments"].find_one({"$or": [{"order_id": order_id}, {"id": order_id}]})
    if not shipment:
        return {"assigned": False, "reason": "Shipment record not found"}

    order = await db["orders"].find_one({"id": shipment.get("order_id")})
    if not order:
        return {"assigned": False, "reason": "Order record not found"}

    # Include partners who already rejected or expired for this order
    prior_offers = await db["delivery_assignments"].find(
        {"order_id": shipment["order_id"], "status": {"$in": ["rejected", "expired"]}}
    ).to_list(length=100)
    excluded = {str(d) for d in (exclude_driver_ids or [])}
    excluded.update(str(o.get("driver_id")) for o in prior_offers if o.get("driver_id"))

    candidates = await score_eligible_partners(
        db,
        order,
        shipment=shipment,
        exclude_driver_ids=list(excluded),
        require_online=True,
        require_verified=True,
    )

    now_dt = datetime.now(timezone.utc)
    if not candidates:
        await db["shipments"].update_one(
            {"_id": shipment["_id"]},
            {
                "$set": {
                    "assignment_status": "unassigned",
                    "driver_id": None,
                    "offer_expires_at": None,
                    "updated_at": now_dt,
                }
            },
        )
        await emit_delivery_event(
            "DELIVERY_UNASSIGNED_ALERT",
            {
                "order_id": shipment["order_id"],
                "order_ref": order.get("order_ref"),
                "message": f"No eligible online delivery partner available for {order.get('order_ref')}. Queued for manual assignment.",
            },
            notify_admins=True,
        )
        return {"assigned": False, "queued": True, "reason": "No eligible online verified delivery partner available."}

    winner = candidates[0]
    timeout_sec = max(30, int(cfg.get("offer_timeout_seconds", 120)))
    expires_at = now_dt + timedelta(seconds=timeout_sec)

    cur_status = normalize_delivery_status(shipment.get("delivery_status") or shipment.get("status"))
    updated = await db["shipments"].find_one_and_update(
        {
            "_id": shipment["_id"],
            "$or": [
                {"driver_id": None},
                {"driver_id": ""},
                {"assignment_status": {"$in": ["unassigned", "rejected", "expired", None]}},
            ],
        },
        {
            "$set": {
                "driver_id": winner["user_id"],
                "delivery_status": "Assigned",
                "status": "Assigned",
                "assignment_status": "offered",
                "assignment_mode": "auto",
                "assigned_at": now_dt,
                "offer_expires_at": expires_at,
                "updated_at": now_dt,
            }
        },
        return_document=True,
    )
    if not updated:
        return {"assigned": False, "reason": "Order was already assigned concurrently."}

    assignment_doc = {
        "id": str(uuid.uuid4()),
        "order_id": shipment["order_id"],
        "order_ref": order.get("order_ref"),
        "driver_id": winner["user_id"],
        "driver_name": winner["name"],
        "mode": "auto",
        "status": "offered",
        "offered_at": now_dt,
        "expires_at": expires_at,
        "responded_at": None,
        "reject_reason": None,
        "assigned_by": str(actor_id),
    }
    await db["delivery_assignments"].insert_one(assignment_doc)
    await db["orders"].update_one(
        {"id": shipment["order_id"]},
        {"$set": {"delivery_status": "Assigned", "assigned_driver_id": winner["user_id"], "updated_at": now_dt}},
    )
    await record_status_event(
        db,
        order_id=shipment["order_id"],
        order_ref=str(order.get("order_ref") or shipment["order_id"]),
        from_status=cur_status,
        to_status="Assigned",
        actor_id=actor_id,
        actor_role=actor_role,
        reason=f"Auto-offered to {winner['name']} (expires in {timeout_sec}s)",
        metadata={"mode": "auto", "driver_id": winner["user_id"], "distance_km": winner["distance_km"]},
    )
    await emit_delivery_event(
        "DELIVERY_ASSIGNED",
        {
            "order_id": shipment["order_id"],
            "order_ref": order.get("order_ref"),
            "driver_id": winner["user_id"],
            "driver_name": winner["name"],
            "mode": "auto",
            "expires_at": expires_at.isoformat(),
            "message": f"New delivery request {order.get('order_ref')} offered to you.",
        },
        target_user_ids=[winner["user_id"]],
        notify_admins=True,
    )
    return {
        "assigned": True,
        "assignment": {
            **assignment_doc,
            "offered_at": now_dt.isoformat(),
            "expires_at": expires_at.isoformat(),
        },
        "partner": winner,
    }


async def expire_stale_delivery_offers(
    db,
    actor_id: str = "system",
    actor_role: str = "SYSTEM",
) -> Dict[str, Any]:
    """
    Expires pending auto-assignment offers whose expires_at has elapsed and
    atomically cascades each order to the next eligible online partner.
    Reused by both the FastAPI background worker and POST /admin/delivery/expire-offers.
    """
    now_dt = datetime.now(timezone.utc)
    offers = await db["delivery_assignments"].find({"status": "offered"}).to_list(length=200)
    expired_count = 0
    reassigned: List[Dict[str, Any]] = []
    for offer in offers:
        exp = _ensure_utc(offer.get("expires_at"))
        if not exp or exp > now_dt:
            continue
        changed = await db["delivery_assignments"].find_one_and_update(
            {"id": offer["id"], "status": "offered"},
            {"$set": {"status": "expired", "responded_at": now_dt}},
            return_document=True,
        )
        if not changed:
            continue
        expired_count += 1
        oid = str(offer.get("order_id"))
        driver_id = str(offer.get("driver_id"))
        await db["shipments"].update_one(
            {"order_id": oid, "driver_id": driver_id, "assignment_status": "offered"},
            {
                "$set": {
                    "driver_id": None,
                    "assignment_status": "expired",
                    "delivery_status": "Ready for Pickup",
                    "status": "Ready for Pickup",
                    "offer_expires_at": None,
                    "updated_at": now_dt,
                }
            },
        )
        await db["orders"].update_one(
            {"id": oid, "assigned_driver_id": driver_id},
            {"$set": {"assigned_driver_id": None, "delivery_status": "Ready for Pickup", "updated_at": now_dt}},
        )
        res = await attempt_auto_assign_order(
            db, oid, actor_id=actor_id, actor_role=actor_role, exclude_driver_ids=[driver_id]
        )
        reassigned.append({"order_id": oid, "result": res})
    return {"expired": expired_count, "cascaded": reassigned}


async def dispatch_delivery_otp_sms(
    phone: Optional[str],
    order_ref: str,
    otp_code: str,
    expires_at_iso: str,
) -> Dict[str, Any]:
    """
    Sends a Delivery OTP SMS via Twilio REST API when TWILIO_* env credentials
    are configured and a valid recipient phone exists. Otherwise returns an
    honest 'in_app_only' status without ever fabricating SMS delivery success.
    """
    account_sid = (os.getenv("TWILIO_ACCOUNT_SID") or getattr(settings, "TWILIO_ACCOUNT_SID", "") or "").strip()
    auth_token = (os.getenv("TWILIO_AUTH_TOKEN") or getattr(settings, "TWILIO_AUTH_TOKEN", "") or "").strip()
    from_number = (os.getenv("TWILIO_FROM_NUMBER") or getattr(settings, "TWILIO_FROM_NUMBER", "") or "").strip()
    clean_phone = str(phone or "").strip()

    if not (account_sid and auth_token and from_number):
        return {"sent": False, "channel": "in_app_only", "reason": "SMS gateway not configured"}
    if not clean_phone:
        return {"sent": False, "channel": "in_app_only", "reason": "Customer phone unavailable"}

    body_text = (
        f"Dr Agri AI: Your delivery OTP for order {order_ref} is {otp_code}. "
        f"Share only upon receiving your order. Valid until {expires_at_iso}."
    )
    url = f"https://api.twilio.com/2010-04-01/Accounts/{account_sid}/Messages.json"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                url,
                data={"To": clean_phone, "From": from_number, "Body": body_text},
                auth=(account_sid, auth_token),
            )
        if 200 <= resp.status_code < 300:
            data = resp.json() if resp.content else {}
            return {"sent": True, "channel": "sms", "sid": data.get("sid")}
        logger.warning("Twilio Delivery OTP SMS failed (%s) for %s", resp.status_code, order_ref)
        return {"sent": False, "channel": "in_app_only", "reason": f"SMS provider returned HTTP {resp.status_code}"}
    except Exception as exc:
        logger.warning("Twilio Delivery OTP SMS error for %s: %s", order_ref, exc)
        return {"sent": False, "channel": "in_app_only", "reason": "SMS provider unreachable"}


async def dispatch_delivery_otp(
    email: Optional[str],
    phone: Optional[str],
    order_ref: str,
    otp_code: str,
    expires_at_iso: str,
) -> Dict[str, Any]:
    """
    Primary channel: Email OTP (SendGrid REST API or SMTP via EMAIL_USER/EMAIL_PASS).
    Optional fallback: SMS OTP via Twilio if configured and email delivery did not succeed.
    Final honest fallback: 'in_app_only' (customer reads OTP inside My Orders / Order Tracking).
    """
    from app.services.email import send_delivery_otp_email

    email_res = await send_delivery_otp_email(email, order_ref, otp_code, expires_at_iso)
    if email_res.get("sent"):
        return {
            "sent": True,
            "channel": "email",
            "provider": email_res.get("provider"),
            "email_sent": True,
            "sms_sent": False,
        }

    sms_res = await dispatch_delivery_otp_sms(phone, order_ref, otp_code, expires_at_iso)
    if sms_res.get("sent"):
        return {
            "sent": True,
            "channel": "sms",
            "provider": "twilio",
            "email_sent": False,
            "sms_sent": True,
        }

    return {
        "sent": False,
        "channel": "in_app_only",
        "provider": None,
        "email_sent": False,
        "sms_sent": False,
        "reason": email_res.get("reason") or sms_res.get("reason") or "Delivery OTP provider unavailable",
    }
