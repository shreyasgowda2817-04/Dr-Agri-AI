import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import razorpay
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.api.dependencies import get_current_user, require_non_guest
from app.core.config import settings
from app.core.database import get_mongo_db
from app.models.mongo_models import MongoInventoryLog, MongoOrder, MongoShipment
from app.models.user import UserResponse
from app.services.address_validation import validate_delivery_address, validate_indian_pincode
from app.services.email import send_purchase_receipt
from app.services.delivery_engine import (
    _ensure_utc,
    calculate_delivery_charge,
    emit_delivery_event,
    get_customer_active_otp,
    get_delivery_settings,
    haversine_km,
    normalize_delivery_status,
    normalize_role,
    record_status_event,
    serialize_dt,
    validate_coords,
)

# Initialize Razorpay Client if keys are available
rzp_client = None
if settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET:
    rzp_client = razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))

router = APIRouter()


class CartItem(BaseModel):
    id: str
    product_id: Optional[str] = None
    variant_id: Optional[str] = None
    purchase_mode: str = "onetime"
    name: str
    price: float = 0.0
    quantity: int = Field(..., ge=1, le=500)


class CouponValidateRequest(BaseModel):
    code: str
    items: List[CartItem] = []
    subtotal: Optional[float] = None


class CheckoutRequest(BaseModel):
    items: List[CartItem]
    coupon_code: str | None = None
    payment_method: str = "card"  # card, upi, cod
    delivery_slot: str = "standard"  # standard, express
    shipping_address: str | None = None
    street_address: Optional[str] = None
    house_number: Optional[str] = None
    apartment_number: Optional[str] = None
    street_name: Optional[str] = None
    recipient_name: Optional[str] = None
    recipient_phone: Optional[str] = None
    phone: Optional[str] = None
    village: Optional[str] = None
    post_office: Optional[str] = None
    taluk: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None
    pincode: Optional[Any] = None
    pin_code: Optional[Any] = None
    landmark: Optional[str] = None
    delivery_instructions: Optional[str] = None
    delivery_lat: Optional[float] = None
    delivery_lng: Optional[float] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    idempotency_key: Optional[str] = None


class ReturnRequestBody(BaseModel):
    reason: str = Field(min_length=3, max_length=300)
    request_type: str = "refund"  # refund | replacement
    items: Optional[List[Dict[str, Any]]] = None
    evidence_photos: List[str] = []


class RateDeliveryBody(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: Optional[str] = Field(default=None, max_length=400)


class VerifyPaymentRequest(BaseModel):
    razorpay_payment_id: str
    razorpay_order_id: str
    razorpay_signature: str
    order_ref: str


async def _sync_linked_warehouse_item(db, item_id: Optional[str], item_name: Optional[str], delta: int, user_id: str, action: str) -> None:
    """Keep linked warehouse_items stock synchronized with marketplace product sales and cancellations."""
    import inspect
    conds = []
    if item_id:
        conds.extend([{"product_id": item_id}, {"sku": item_id}, {"id": item_id}])
    if item_name:
        conds.append({"product_name": item_name})
    if not conds:
        return
    try:
        wh_call = db["warehouse_items"].find_one({"$or": conds})
        wh_item = await wh_call if inspect.isawaitable(wh_call) else wh_call
        if not isinstance(wh_item, dict):
            return
        prev_wh = int(wh_item.get("current_stock") or 0)
        new_wh = max(0, prev_wh + int(delta))
        upd_call = db["warehouse_items"].update_one(
            {"id": wh_item.get("id")},
            {"$set": {"current_stock": new_wh}},
        )
        if inspect.isawaitable(upd_call):
            await upd_call
        wh_log = MongoInventoryLog(
            user_id=str(user_id),
            item_id=str(wh_item.get("id") or item_id or ""),
            item_name=wh_item.get("product_name") or item_name or "Warehouse Item",
            action=action,
            quantity_change=int(delta),
            previous_stock=prev_wh,
            new_stock=new_wh,
        )
        log_call = db["inventory_logs"].insert_one(wh_log.model_dump())
        if inspect.isawaitable(log_call):
            await log_call
    except Exception:
        return


async def _deduct_stock_and_log(db, order: dict, user_id: str) -> None:
    """Deduct inventory stock atomically and log each item deduction once per completed order."""
    if order.get("stock_deducted"):
        return
    shortages = []
    for item in order.get("items", []):
        pid = item.get("id") or item.get("product_id")
        if not pid:
            continue
        product = await db["products"].find_one({"id": pid})
        if not product:
            continue
        deduction = int(item.get("quantity", 1))
        updated_prod = await db["products"].find_one_and_update(
            {"id": pid, "stock_quantity": {"$gte": deduction}},
            {"$inc": {"stock_quantity": -deduction}},
            return_document=True,
        )
        previous_stock = int(product.get("stock_quantity") or 0)
        if not updated_prod:
            shortages.append(item.get("name") or product.get("name") or pid)
            new_stock = previous_stock
        else:
            new_stock = int(updated_prod.get("stock_quantity", max(0, previous_stock - deduction)))

        log = MongoInventoryLog(
            user_id=user_id,
            item_id=pid,
            item_name=item.get("name") or product.get("name"),
            action="SALE_DEDUCTION",
            quantity_change=-deduction if updated_prod else 0,
            previous_stock=previous_stock,
            new_stock=new_stock,
        )
        await db["inventory_logs"].insert_one(log.model_dump())
        if updated_prod:
            await _sync_linked_warehouse_item(
                db, pid, item.get("name") or product.get("name"), -deduction, user_id, "SALE_DEDUCTION"
            )

    if order.get("id"):
        import inspect
        upd_ord = db["orders"].update_one(
            {"id": order["id"]},
            {"$set": {"stock_deducted": not bool(shortages), "stock_shortage": bool(shortages), "shortage_items": shortages}},
        )
        if inspect.isawaitable(upd_ord):
            await upd_ord


def _default_gst_rate_for_category(category: str) -> float:
    low = str(category or "").strip().lower()
    if any(k in low for k in ("seed", "nursery", "organic")):
        return 0.0
    if "fertilizer" in low:
        return 5.0
    return 18.0


async def _resolve_verified_items(db, req_items: List[CartItem]):
    subtotal = 0.0
    gst_total = 0.0
    verified_items: List[dict] = []
    recurring_cats = {"fertilizer", "organic fertilizer", "bio fertilizer", "pesticide", "fungicide"}

    for item in req_items:
        pid = item.product_id or item.id
        product = await db["products"].find_one({"id": pid})
        if not product:
            raise HTTPException(status_code=404, detail=f"Product {item.name} not found.")
        if product.get("is_active") is False or str(product.get("moderation_status") or "approved").lower() != "approved":
            raise HTTPException(status_code=400, detail=f"Product {product.get('name', item.name)} is unavailable.")

        variants = product.get("variants") if isinstance(product.get("variants"), list) else []
        selected_var = None
        if item.variant_id and variants:
            selected_var = next(
                (v for v in variants if str(v.get("variant_id") or v.get("id") or "") == str(item.variant_id)),
                None,
            )
            if not selected_var:
                raise HTTPException(status_code=400, detail=f"Invalid variant selected for {product.get('name', item.name)}.")

        available = int((selected_var or product).get("stock_quantity", 0))
        if available < item.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock for {product.get('name', item.name)}. Only {available} left.",
            )

        base_price = round(float((selected_var or product).get("price", 0.0)), 2)
        cat_str = str(product.get("category") or "")
        eligible_sub = bool(product.get("is_subscription_eligible")) or (cat_str.strip().lower() in recurring_cats)
        sub_active = eligible_sub and item.purchase_mode == "subscribe"
        unit_price = round(base_price * (0.9 if sub_active else 1.0), 2)
        gst_rate = float(
            (selected_var or product).get("gst_rate")
            if (selected_var or product).get("gst_rate") is not None
            else _default_gst_rate_for_category(cat_str)
        )
        line_total = unit_price * item.quantity
        # Selling price is GST-inclusive; expose tax component transparently
        line_gst = round(line_total - (line_total / (1.0 + gst_rate / 100.0)), 2) if gst_rate > 0 else 0.0

        subtotal += line_total
        gst_total += line_gst
        verified_items.append(
            {
                "id": product["id"],
                "product_id": product["id"],
                "variant_id": str(selected_var.get("variant_id")) if selected_var else item.variant_id,
                "variant_label": (selected_var.get("label") or selected_var.get("pack_size")) if selected_var else (product.get("pack_size") or product.get("unit")),
                "name": product.get("name", item.name),
                "category": cat_str,
                "price": unit_price,
                "quantity": item.quantity,
                "gst_rate": gst_rate,
                "gst_amount": line_gst,
                "purchase_mode": "subscribe" if sub_active else "onetime",
                "seller_id": product.get("seller_id"),
                "seller_name": product.get("seller_name"),
            }
        )
    return round(subtotal, 2), round(gst_total, 2), verified_items


async def _evaluate_coupon(db, code: Optional[str], subtotal: float, user_id: str, verified_items: List[dict]) -> dict:
    clean_code = str(code or "").strip().upper()
    if not clean_code:
        return {"valid": False, "discount": 0.0, "coupon": None, "reason": "No coupon code entered."}

    coupon = await db["coupons"].find_one({"code": clean_code, "is_active": True})
    if not coupon:
        return {"valid": False, "discount": 0.0, "coupon": None, "reason": "Coupon code is invalid or inactive."}

    now_dt = datetime.now(timezone.utc)
    if coupon.get("valid_from"):
        vf = _ensure_utc(coupon["valid_from"])
        if vf and vf > now_dt:
            return {"valid": False, "discount": 0.0, "coupon": coupon, "reason": "This coupon is not active yet."}
    exp_raw = coupon.get("expires_at") or coupon.get("valid_until")
    if exp_raw:
        vu = _ensure_utc(exp_raw)
        if vu and vu < now_dt:
            return {"valid": False, "discount": 0.0, "coupon": coupon, "reason": "This coupon has expired."}

    max_uses = coupon.get("usage_limit") if coupon.get("usage_limit") is not None else coupon.get("max_uses")
    uses_cnt = int(coupon.get("used_count") if coupon.get("used_count") is not None else (coupon.get("uses_count") or 0))
    if max_uses is not None and int(max_uses) > 0 and uses_cnt >= int(max_uses):
        return {"valid": False, "discount": 0.0, "coupon": coupon, "reason": "Coupon usage limit reached."}

    min_amt = float(coupon.get("min_order_amount") or 0.0)
    if subtotal < min_amt:
        return {"valid": False, "discount": 0.0, "coupon": coupon, "reason": f"Minimum order amount ₹{min_amt:.0f} required."}

    if coupon.get("first_order_only"):
        try:
            prior_cnt = await db["orders"].count_documents({"user_id": user_id, "status": "completed"})
            if prior_cnt > 0:
                return {"valid": False, "discount": 0.0, "coupon": coupon, "reason": "Valid only on your first completed order."}
        except Exception:
            pass

    if coupon.get("per_user_limit"):
        try:
            used_by_user = await db["orders"].count_documents({
                "user_id": user_id,
                "coupon_code": clean_code,
                "status": "completed",
            })
            if used_by_user >= int(coupon["per_user_limit"]):
                return {"valid": False, "discount": 0.0, "coupon": coupon, "reason": "Per-user redemption limit reached for this coupon."}
        except Exception:
            pass

    applicable_cats = [str(c).strip().lower() for c in (coupon.get("applicable_categories") or []) if str(c).strip()]
    eligible_subtotal = subtotal
    if applicable_cats and verified_items:
        eligible_subtotal = sum(
            float(it["price"]) * int(it["quantity"])
            for it in verified_items
            if str(it.get("category") or "").strip().lower() in applicable_cats
        )
        if eligible_subtotal <= 0:
            return {"valid": False, "discount": 0.0, "coupon": coupon, "reason": f"Applicable only on {', '.join(coupon.get('applicable_categories') or [])}."}

    dtype = str(coupon.get("discount_type") or "percentage").lower()
    dval = float(coupon.get("discount_value") if coupon.get("discount_value") is not None else (coupon.get("discount_percentage") or 0.0))
    if dtype == "flat":
        discount = min(eligible_subtotal, round(dval, 2))
    else:
        discount = round(eligible_subtotal * (max(0.0, min(90.0, dval)) / 100.0), 2)
    cap = coupon.get("max_discount_cap")
    if cap is not None and float(cap) > 0:
        discount = min(discount, round(float(cap), 2))

    return {"valid": True, "discount": discount, "coupon": coupon, "reason": None}


@router.post("/coupons/validate")
async def validate_coupon_endpoint(
    payload: CouponValidateRequest,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Non-mutating coupon validation returning verified discount breakdown."""
    verified_items: List[dict] = []
    if payload.items:
        subtotal, _, verified_items = await _resolve_verified_items(db, payload.items)
    else:
        subtotal = round(float(payload.subtotal or 0.0), 2)

    ev = await _evaluate_coupon(db, payload.code, subtotal, str(current_user.id), verified_items)
    if not ev["valid"]:
        raise HTTPException(status_code=400, detail=ev["reason"] or "Invalid coupon code")
    return {
        "valid": True,
        "code": payload.code.strip().upper(),
        "discount_amount": ev["discount"],
        "subtotal": subtotal,
        "discounted_subtotal": round(max(0.0, subtotal - ev["discount"]), 2),
        "description": (ev["coupon"] or {}).get("description") or "Coupon applied successfully.",
    }


@router.post("/checkout/quote")
async def get_checkout_quote(
    request: CheckoutRequest,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Computes server-authoritative totals, GST component, delivery fee, and product shipping eligibility."""
    if not request.items:
        raise HTTPException(status_code=400, detail="Cart cannot be empty.")

    subtotal, gst_total, verified_items = await _resolve_verified_items(db, request.items)
    discount_applied = 0.0
    coupon_reason = None
    if request.coupon_code and request.coupon_code.strip():
        ev = await _evaluate_coupon(db, request.coupon_code, subtotal, str(current_user.id), verified_items)
        if ev["valid"]:
            discount_applied = ev["discount"]
        else:
            coupon_reason = ev["reason"]

    raw_lat = request.delivery_lat if request.delivery_lat is not None else request.lat
    raw_lng = request.delivery_lng if request.delivery_lng is not None else request.lng
    v_lat, v_lng, has_coords = validate_coords(raw_lat, raw_lng)
    cfg = await get_delivery_settings(db)
    dist_km = haversine_km(cfg.get("pickup_lat"), cfg.get("pickup_lng"), v_lat, v_lng) if has_coords else None
    delivery_fee = calculate_delivery_charge(max(0.0, subtotal - discount_applied), dist_km, cfg)
    if request.delivery_slot == "express":
        delivery_fee = round(delivery_fee + 35.0, 2)

    raw_pin = request.pincode if request.pincode is not None else request.pin_code
    pin_clean, pin_err = validate_indian_pincode(raw_pin, required=False)
    serviceability_warnings: List[str] = []
    has_nursery = any(str(it.get("category") or "").strip().lower() == "nursery" for it in verified_items)
    if pin_err:
        serviceability_warnings.append(pin_err)
    elif pin_clean and has_nursery and not pin_clean.startswith(("5", "6")):
        serviceability_warnings.append("Live nursery saplings ship only within South India hub PIN codes (5xxxxx–6xxxxx).")

    total_amount = round(max(0.0, subtotal - discount_applied + delivery_fee), 2)
    min_days, max_days = (1, 2) if request.delivery_slot == "express" else (2, 4)
    now_dt = datetime.now(timezone.utc)
    return {
        "items": verified_items,
        "subtotal": subtotal,
        "discount_applied": discount_applied,
        "coupon_valid": bool(request.coupon_code and not coupon_reason),
        "coupon_error": coupon_reason,
        "delivery_fee": delivery_fee,
        "free_delivery_above": float(cfg.get("free_delivery_threshold", 999.0)),
        "gst_total": gst_total,
        "cgst": round(gst_total / 2.0, 2),
        "sgst": round(gst_total / 2.0, 2),
        "total_amount": total_amount,
        "estimated_delivery_from": (now_dt + timedelta(days=min_days)).date().isoformat(),
        "estimated_delivery_to": (now_dt + timedelta(days=max_days)).date().isoformat(),
        "serviceability_warnings": serviceability_warnings,
        "cod_eligible": total_amount <= 15000.0 and not has_nursery or total_amount <= 5000.0,
    }


@router.post("/create-checkout-session")
async def create_checkout_session(
    request: CheckoutRequest,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
) -> Any:
    """Creates a checkout session using server-verified catalog prices, idempotency protection, and stock checks."""
    require_non_guest(current_user, "place real marketplace orders or payments")
    if not request.items:
        raise HTTPException(status_code=400, detail="Cart cannot be empty.")

    uid = str(current_user.id)
    if request.idempotency_key:
        try:
            existing_idem = await db["orders"].find_one({"user_id": uid, "idempotency_key": request.idempotency_key})
            if isinstance(existing_idem, dict) and existing_idem.get("order_ref"):
                is_cod_existing = existing_idem.get("payment_method") == "cod"
                return {
                    "order_id": existing_idem.get("id"),
                    "order_ref": existing_idem.get("order_ref"),
                    "delivery_fee": float(existing_idem.get("delivery_fee") or 0.0),
                    "total": float(existing_idem.get("total_amount") or 0.0),
                    "razorpay_order_id": existing_idem.get("razorpay_order_id"),
                    "razorpay_key_id": settings.RAZORPAY_KEY_ID if not is_cod_existing else None,
                    "payment_type": "cod" if is_cod_existing else "razorpay",
                    "idempotent": True,
                }
        except Exception:
            pass

    subtotal, gst_total, verified_items = await _resolve_verified_items(db, request.items)

    discount_applied = 0.0
    applied_coupon_doc = None
    if request.coupon_code and request.coupon_code.strip():
        ev = await _evaluate_coupon(db, request.coupon_code, subtotal, uid, verified_items)
        if ev["valid"]:
            discount_applied = ev["discount"]
            applied_coupon_doc = ev["coupon"]

    raw_lat = request.delivery_lat if request.delivery_lat is not None else request.lat
    raw_lng = request.delivery_lng if request.delivery_lng is not None else request.lng
    v_lat, v_lng, has_coords = validate_coords(raw_lat, raw_lng)
    if (raw_lat is not None or raw_lng is not None) and not has_coords:
        raise HTTPException(status_code=400, detail="Provided delivery GPS coordinates are invalid.")

    addr_ok, norm_addr, field_errors, missing_fields, addr_err_msg = validate_delivery_address(
        request,
        require_pincode=True,
        require_structured_rural_or_street=True,
        fallback_location=None,
        fallback_name=current_user.name,
        fallback_phone=getattr(current_user, "phone", None),
    )
    if not addr_ok:
        return JSONResponse(
            status_code=400,
            content={
                "detail": addr_err_msg,
                "error_type": "address_validation",
                "missing_fields": missing_fields,
                "field_errors": field_errors,
            },
        )

    cfg = await get_delivery_settings(db)
    dist_km = haversine_km(cfg.get("pickup_lat"), cfg.get("pickup_lng"), v_lat, v_lng) if has_coords else None
    delivery_fee = calculate_delivery_charge(max(0.0, subtotal - discount_applied), dist_km, cfg)
    if request.delivery_slot == "express":
        delivery_fee = round(delivery_fee + 35.0, 2)
    total_amount = round(max(0.0, subtotal - discount_applied + delivery_fee), 2)
    order_ref = "ORD-" + str(uuid.uuid4())[:8].upper()
    is_cod = request.payment_method == "cod"

    pin_clean = norm_addr["pincode"]
    has_nursery = any(str(it.get("category") or "").strip().lower() == "nursery" for it in verified_items)
    if has_nursery and not pin_clean.startswith(("5", "6")):
        return JSONResponse(
            status_code=400,
            content={
                "detail": "Live nursery saplings ship only within South India hub PIN codes (5xxxxx–6xxxxx).",
                "error_type": "address_validation",
                "missing_fields": ["pincode"],
                "field_errors": {
                    "pincode": "Live nursery saplings ship only within South India hub PIN codes (5xxxxx–6xxxxx)."
                },
            },
        )

    rzp_order = None
    if not is_cod:
        if not rzp_client:
            raise HTTPException(status_code=503, detail="Razorpay is not configured on the server.")
        rzp_order = rzp_client.order.create(
            {
                "amount": int(round(total_amount * 100)),
                "currency": "INR",
                "receipt": order_ref,
                "payment_capture": 1,
            }
        )

    now_dt = datetime.now(timezone.utc)
    display_addr = norm_addr["formatted_address"]

    new_order = MongoOrder(
        user_id=uid,
        order_ref=order_ref,
        items=verified_items,
        subtotal=round(subtotal, 2),
        discount_applied=round(discount_applied, 2),
        delivery_fee=delivery_fee,
        gst_total=gst_total,
        total_amount=total_amount,
        coupon_code=applied_coupon_doc.get("code") if applied_coupon_doc else None,
        payment_method=request.payment_method,
        shipping_address=display_addr,
        status="completed" if is_cod else "pending",
        razorpay_order_id=rzp_order["id"] if rzp_order else None,
        idempotency_key=request.idempotency_key,
        invoice_number=f"INV-{order_ref}",
        created_at=now_dt,
    )
    order_doc = new_order.model_dump()
    order_doc.update({
        "order_type": "marketplace",
        "delivery_slot": request.delivery_slot,
        "delivery_fee": delivery_fee,
        "gst_total": gst_total,
        "delivery_status": "Order Placed",
        "payment_status": "cod_pending" if is_cod else "pending",
        "recipient_name": norm_addr["recipient_name"] or current_user.name,
        "recipient_phone": norm_addr["recipient_phone"] or getattr(current_user, "phone", None),
        "house_number": norm_addr["house_number"] or None,
        "apartment_number": norm_addr["apartment_number"] or None,
        "street_name": norm_addr["street_name"] or None,
        "village": norm_addr["village"] or None,
        "post_office": norm_addr["post_office"] or None,
        "taluk": norm_addr["taluk"] or None,
        "district": norm_addr["district"] or None,
        "state": norm_addr["state"] or None,
        "pincode": pin_clean,
        "landmark": norm_addr["landmark"] or None,
        "delivery_instructions": norm_addr["delivery_instructions"] or None,
        "delivery_lat": v_lat if has_coords else None,
        "delivery_lng": v_lng if has_coords else None,
        "expected_delivery": now_dt + timedelta(days=1 if request.delivery_slot == "express" else 3),
        "updated_at": now_dt,
    })
    await db["orders"].insert_one(order_doc)

    new_shipment = MongoShipment(
        order_id=new_order.id,
        status="Order Placed",
        carrier="Dr Agri Logistics",
        estimated_delivery=now_dt + timedelta(days=3),
        updated_at=now_dt,
    )
    sh_doc = new_shipment.model_dump()
    sh_doc.update({
        "delivery_status": "Order Placed",
        "assignment_status": "unassigned",
        "delivery_lat": v_lat if has_coords else None,
        "delivery_lng": v_lng if has_coords else None,
    })
    await db["shipments"].insert_one(sh_doc)
    await record_status_event(
        db,
        order_id=new_order.id,
        order_ref=order_ref,
        from_status=None,
        to_status="Order Placed",
        actor_id=str(current_user.id),
        actor_role=normalize_role(current_user.role),
        reason="Order placed via COD" if is_cod else "Awaiting online payment confirmation",
    )

    if is_cod:
        await _deduct_stock_and_log(db, order_doc, uid)
        if applied_coupon_doc and applied_coupon_doc.get("id"):
            await db["coupons"].update_one({"id": applied_coupon_doc["id"]}, {"$inc": {"uses_count": 1}})
        try:
            await db["carts"].update_one({"user_id": uid}, {"$set": {"items": [], "updated_at": now_dt}})
        except Exception:
            pass
        await emit_delivery_event(
            "DELIVERY_STATUS_CHANGED",
            {"order_id": new_order.id, "order_ref": order_ref, "status": "Order Placed", "message": f"New COD order {order_ref} placed."},
            target_user_ids=[str(current_user.id)],
            notify_admins=True,
        )
        import asyncio
        asyncio.create_task(send_purchase_receipt(current_user.email, order_ref, total_amount))
        return {
            "order_id": new_order.id,
            "order_ref": order_ref,
            "delivery_fee": delivery_fee,
            "total": total_amount,
            "message": "Order placed successfully (COD)!",
            "payment_type": "cod",
        }

    return {
        "order_id": new_order.id,
        "order_ref": order_ref,
        "delivery_fee": delivery_fee,
        "total": total_amount,
        "razorpay_order_id": rzp_order["id"],
        "razorpay_key_id": settings.RAZORPAY_KEY_ID,
        "payment_type": "razorpay",
    }


@router.post("/verify-payment")
async def verify_payment(
    request: VerifyPaymentRequest,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Idempotent Razorpay signature verification, order completion, and atomic stock deduction."""
    require_non_guest(current_user, "verify real payments")
    if not rzp_client:
        raise HTTPException(status_code=503, detail="Razorpay is not configured on the server.")

    try:
        rzp_client.utility.verify_payment_signature(
            {
                "razorpay_order_id": request.razorpay_order_id,
                "razorpay_payment_id": request.razorpay_payment_id,
                "razorpay_signature": request.razorpay_signature,
            }
        )
    except razorpay.errors.SignatureVerificationError:
        raise HTTPException(status_code=400, detail="Invalid payment signature")
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))

    # Duplicate transaction prevention: if payment_id was already recorded, treat as idempotent success
    existing_by_payment = await db["orders"].find_one(
        {"razorpay_payment_id": request.razorpay_payment_id, "user_id": str(current_user.id)}
    )
    if existing_by_payment:
        return {"message": "Payment already verified successfully", "order_id": existing_by_payment["id"], "idempotent": True}

    existing_order = await db["orders"].find_one({"order_ref": request.order_ref, "user_id": str(current_user.id)})
    if not existing_order:
        raise HTTPException(status_code=404, detail="Order not found")

    if existing_order.get("razorpay_order_id") and existing_order.get("razorpay_order_id") != request.razorpay_order_id:
        raise HTTPException(status_code=400, detail="Razorpay order ID does not match this order.")

    if existing_order.get("status") == "completed":
        return {"message": "Payment already verified successfully", "order_id": existing_order["id"], "idempotent": True}

    # Atomic state transition prevents concurrent duplicate verification from deducting stock twice
    updated_order = await db["orders"].find_one_and_update(
        {
            "order_ref": request.order_ref,
            "user_id": str(current_user.id),
            "status": {"$ne": "completed"},
        },
        {
            "$set": {
                "status": "completed",
                "payment_status": "paid",
                "delivery_status": "Confirmed",
                "razorpay_payment_id": request.razorpay_payment_id,
                "razorpay_order_id": request.razorpay_order_id,
                "updated_at": datetime.now(timezone.utc),
            }
        },
        return_document=True,
    )

    if not updated_order:
        return {"message": "Payment already verified successfully", "order_id": existing_order["id"], "idempotent": True}

    await db["shipments"].update_one(
        {"order_id": updated_order["id"]},
        {"$set": {"delivery_status": "Confirmed", "status": "Confirmed", "updated_at": datetime.now(timezone.utc)}},
    )
    await record_status_event(
        db,
        updated_order["id"],
        updated_order["order_ref"],
        "Order Placed",
        "Confirmed",
        str(current_user.id),
        normalize_role(current_user.role),
        "Prepaid payment verified via Razorpay",
    )
    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {"order_id": updated_order["id"], "order_ref": updated_order["order_ref"], "status": "Confirmed", "message": f"Paid order {updated_order['order_ref']} confirmed and awaiting packing."},
        target_user_ids=[str(current_user.id)],
        notify_admins=True,
    )
    try:
        from app.services.notification_service import send_notification
        await send_notification(
            db,
            str(current_user.id),
            category="order",
            title_key="order.paid.title",
            body_key="order.paid.body",
            params={"order_ref": updated_order["order_ref"], "amount": f"₹{float(updated_order.get('total_amount') or 0):,.2f}"},
            priority="normal",
            entity_id=str(updated_order["id"]),
            entity_type="order",
            action_url=f"/tracking/{updated_order['order_ref']}",
            dedup_key=f"order_paid:{updated_order['id']}",
            channels=["in_app", "push"],
            legacy_type="ORDER",
        )
    except Exception:
        pass

    await _deduct_stock_and_log(db, updated_order, str(current_user.id))
    if updated_order.get("coupon_code"):
        try:
            await db["coupons"].update_one({"code": updated_order["coupon_code"]}, {"$inc": {"uses_count": 1}})
        except Exception:
            pass
    try:
        await db["carts"].update_one({"user_id": str(current_user.id)}, {"$set": {"items": [], "updated_at": datetime.now(timezone.utc)}})
    except Exception:
        pass

    import asyncio
    asyncio.create_task(send_purchase_receipt(current_user.email, updated_order["order_ref"], updated_order["total_amount"]))
    return {"message": "Payment verified successfully", "order_id": updated_order["id"]}


@router.get("/orders")
async def get_order_history(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Returns the authenticated customer's order history with live delivery tracking metadata & owner-only OTP."""
    uid = str(current_user.id)
    orders_cursor = db["orders"].find({"user_id": uid}).sort("created_at", -1)
    orders = await orders_cursor.to_list(length=100)
    shipments = await db["shipments"].find().to_list(length=500)
    sh_map = {str(s.get("order_id")): s for s in shipments}
    users = await db["users"].find({"role": "DELIVERY_PARTNER"}).to_list(length=500)
    umap = {str(u.get("id") or u.get("_id")): u for u in users}
    cfg = await get_delivery_settings(db)
    return_days = int(cfg.get("return_window_days", 7))
    now_dt = datetime.now(timezone.utc)

    results = []
    for o in orders:
        oid = str(o.get("id") or "")
        sh = sh_map.get(oid, {})
        d_status = normalize_delivery_status(o.get("delivery_status") or o.get("status"), sh.get("delivery_status") or sh.get("status"))
        p_method = str(o.get("payment_method") or "online").lower()
        p_status = o.get("payment_status") or (
            "refunded" if o.get("status") == "refunded"
            else "refund_pending" if o.get("status") == "refund_pending"
            else ("cod_collected" if o.get("cod_collected") or sh.get("cod_collected") else "cod_pending") if p_method == "cod"
            else ("paid" if o.get("razorpay_payment_id") or o.get("status") == "completed" else "pending")
        )
        driver_id = sh.get("driver_id") or o.get("assigned_driver_id")
        driver = umap.get(str(driver_id or ""), {}) if driver_id else {}
        delivered_dt = _ensure_utc(sh.get("delivered_at") or o.get("delivered_at"))
        can_cancel = d_status in {"Order Placed", "Confirmed", "Processing", "Packed", "Ready for Pickup", "Assigned"}
        can_return = bool(
            d_status == "Delivered"
            and delivered_dt
            and (now_dt - delivered_dt).days <= return_days
        )
        otp_info = await get_customer_active_otp(db, oid) if d_status == "Out for Delivery" else None

        results.append({
            "id": oid,
            "order_ref": o.get("order_ref"),
            "items": o.get("items"),
            "subtotal": o.get("subtotal"),
            "delivery_fee": float(o.get("delivery_fee") or 0.0),
            "total_amount": o.get("total_amount"),
            "payment_method": p_method,
            "payment_status": p_status,
            "delivery_status": d_status,
            "status": d_status,
            "expected_delivery": serialize_dt(sh.get("estimated_delivery") or o.get("expected_delivery")),
            "assigned_partner_name": driver.get("name") if d_status in {"Assigned", "Accepted", "Picked Up", "Out for Delivery"} else None,
            "delivery_otp": otp_info,
            "can_cancel": can_cancel,
            "can_return": can_return,
            "delivery_rating": o.get("delivery_rating"),
            "created_at": serialize_dt(o.get("created_at")),
        })
    return results


@router.get("/orders/{order_ref}")
async def get_single_order_detail(
    order_ref: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Returns full order summary, breakdown, delivery info, and return state for confirmation/order views."""
    uid = str(current_user.id)
    o = await db["orders"].find_one({"order_ref": order_ref, "user_id": uid})
    if not o:
        raise HTTPException(status_code=404, detail="Order not found")
    oid = str(o.get("id") or "")
    sh = await db["shipments"].find_one({"order_id": oid}) or {}
    ret = await db["delivery_returns"].find_one({"order_id": oid})
    d_status = normalize_delivery_status(o.get("delivery_status") or o.get("status"), sh.get("delivery_status") or sh.get("status"))
    p_method = str(o.get("payment_method") or "online").lower()
    p_status = o.get("payment_status") or ("paid" if o.get("status") == "completed" and p_method != "cod" else ("cod_pending" if p_method == "cod" else "pending"))
    return {
        "id": oid,
        "order_ref": o.get("order_ref"),
        "invoice_number": o.get("invoice_number") or f"INV-{o.get('order_ref')}",
        "items": o.get("items") or [],
        "subtotal": float(o.get("subtotal") or 0.0),
        "discount_applied": float(o.get("discount_applied") or 0.0),
        "delivery_fee": float(o.get("delivery_fee") or 0.0),
        "gst_total": float(o.get("gst_total") or 0.0),
        "total_amount": float(o.get("total_amount") or 0.0),
        "payment_method": p_method,
        "payment_status": p_status,
        "delivery_status": d_status,
        "status": o.get("status"),
        "shipping_address": o.get("shipping_address"),
        "expected_delivery": serialize_dt(sh.get("estimated_delivery") or o.get("expected_delivery")),
        "return_request": {
            "id": ret.get("id"),
            "request_type": ret.get("request_type", "refund"),
            "status": ret.get("status"),
            "reason": ret.get("reason"),
        } if ret else None,
        "created_at": serialize_dt(o.get("created_at")),
    }


@router.get("/returns")
async def list_customer_returns(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    rows = await db["delivery_returns"].find({"customer_id": uid}).to_list(100)
    out = []
    for r in (rows or []):
        d = dict(r)
        d.pop("_id", None)
        d["created_at"] = serialize_dt(d.get("created_at"))
        d["updated_at"] = serialize_dt(d.get("updated_at"))
        out.append(d)
    return out


@router.post("/orders/{order_ref}/cancel")
async def cancel_order(
    order_ref: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Allow farmer to cancel orders strictly before pickup and restore stock."""
    require_non_guest(current_user, "cancel live orders")
    order = await db["orders"].find_one({"order_ref": order_ref, "user_id": str(current_user.id)})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if order.get("status") in ["cancelled", "refunded"]:
        return {"message": "Order already cancelled", "order_ref": order_ref, "status": order.get("status")}

    shipment = await db["shipments"].find_one({"order_id": order["id"]}) or {}
    d_status = normalize_delivery_status(order.get("delivery_status") or order.get("status"), shipment.get("delivery_status") or shipment.get("status"))
    if d_status in {"Picked Up", "Out for Delivery", "Delivered", "Returned"}:
        raise HTTPException(status_code=400, detail="Order cannot be cancelled after pickup. Request a return after delivery.")

    was_paid = str(order.get("payment_status") or "").lower() == "paid" or (
        order.get("status") == "completed" and order.get("payment_method") != "cod"
    )
    new_status = "refund_pending" if was_paid else "cancelled"
    now_dt = datetime.now(timezone.utc)

    await db["orders"].update_one(
        {"id": order["id"]},
        {"$set": {"status": new_status, "delivery_status": "Cancelled", "payment_status": "refund_pending" if was_paid else "failed", "cancelled_at": now_dt, "updated_at": now_dt}},
    )
    try:
        from app.services.notification_service import send_notification, notify_admins
        await send_notification(
            db,
            str(current_user.id),
            category="order",
            title_key="order.refund.title",
            body_key="order.refund.body",
            params={"order_ref": order["order_ref"], "status": new_status},
            priority="high",
            entity_id=str(order["id"]),
            entity_type="order",
            action_url=f"/tracking/{order['order_ref']}",
            dedup_key=f"order_cancel:{order['id']}:{new_status}",
            legacy_type="ORDER",
        )
        if was_paid:
            await notify_admins(
                db,
                category="order",
                title_key="order.refund.title",
                body_key="order.refund.body",
                params={"order_ref": order["order_ref"], "status": "refund_pending"},
                priority="high",
                entity_id=str(order["id"]),
                entity_type="order",
                action_url="/admin/refunds",
                dedup_key=f"adm_refund:{order['id']}",
            )
    except Exception:
        pass
    await db["shipments"].update_one(
        {"order_id": order["id"]},
        {"$set": {"status": "Cancelled", "delivery_status": "Cancelled", "driver_id": None, "assignment_status": "cancelled", "updated_at": now_dt}},
    )
    await record_status_event(db, order["id"], order_ref, d_status, "Cancelled", str(current_user.id), normalize_role(current_user.role), "Cancelled by customer")

    if (was_paid or order.get("payment_method") == "cod") and order.get("stock_deducted", True):
        for item in order.get("items", []):
            pid = item.get("id") or item.get("product_id")
            if not pid:
                continue
            qty_restore = int(item.get("quantity", 1))
            prod = await db["products"].find_one({"id": pid})
            if prod:
                prev_s = int(prod.get("stock_quantity") or 0)
                await db["products"].update_one(
                    {"id": pid},
                    {"$inc": {"stock_quantity": qty_restore}},
                )
                restore_log = MongoInventoryLog(
                    user_id=str(current_user.id),
                    item_id=str(pid),
                    item_name=item.get("name") or prod.get("name") or "Product",
                    action="RESTOCK_ON_CANCEL",
                    quantity_change=qty_restore,
                    previous_stock=prev_s,
                    new_stock=prev_s + qty_restore,
                )
                await db["inventory_logs"].insert_one(restore_log.model_dump())
            await _sync_linked_warehouse_item(
                db, pid, item.get("name"), qty_restore, str(current_user.id), "RESTOCK_ON_CANCEL"
            )

    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {"order_id": order["id"], "order_ref": order_ref, "status": "Cancelled", "message": f"Order {order_ref} was cancelled by customer."},
        target_user_ids=[str(current_user.id), str(shipment.get("driver_id") or "")],
        notify_admins=True,
    )
    return {"message": "Order cancelled successfully", "order_ref": order_ref, "status": new_status}


@router.post("/orders/{order_ref}/return")
async def request_order_return(
    order_ref: str,
    payload: ReturnRequestBody,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    require_non_guest(current_user, "request returns")
    order = await db["orders"].find_one({"order_ref": order_ref, "user_id": str(current_user.id)})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    oid = str(order["id"])
    shipment = await db["shipments"].find_one({"order_id": oid}) or {}
    d_status = normalize_delivery_status(order.get("delivery_status") or order.get("status"), shipment.get("delivery_status") or shipment.get("status"))
    if d_status != "Delivered":
        raise HTTPException(status_code=400, detail="Returns can only be requested for delivered orders.")

    existing = await db["delivery_returns"].find_one({"order_id": oid, "status": {"$in": ["requested", "approved", "in_transit"]}})
    if existing:
        raise HTTPException(status_code=409, detail="A return request is already active for this order.")

    cfg = await get_delivery_settings(db)
    delivered_dt = _ensure_utc(shipment.get("delivered_at") or order.get("delivered_at"))
    if delivered_dt and (datetime.now(timezone.utc) - delivered_dt).days > int(cfg.get("return_window_days", 7)):
        raise HTTPException(status_code=400, detail="The return window for this order has expired.")

    now_dt = datetime.now(timezone.utc)
    req_type = str(payload.request_type or "refund").strip().lower()
    if req_type not in {"refund", "replacement"}:
        req_type = "refund"
    ret_doc = {
        "id": str(uuid.uuid4()),
        "order_id": oid,
        "order_ref": order_ref,
        "customer_id": str(current_user.id),
        "request_type": req_type,
        "items": payload.items or order.get("items") or [],
        "evidence_photos": payload.evidence_photos or [],
        "reason": payload.reason.strip(),
        "status": "requested",
        "qc_status": "pending",
        "previous_delivery_status": "Delivered",
        "pickup_driver_id": None,
        "created_at": now_dt,
        "updated_at": now_dt,
    }
    await db["delivery_returns"].insert_one(ret_doc)
    await db["shipments"].update_one({"order_id": oid}, {"$set": {"delivery_status": "Return Requested", "status": "Return Requested", "updated_at": now_dt}})
    await db["orders"].update_one({"id": oid}, {"$set": {"delivery_status": "Return Requested", "updated_at": now_dt}})
    await record_status_event(db, oid, order_ref, "Delivered", "Return Requested", str(current_user.id), normalize_role(current_user.role), payload.reason.strip())
    await emit_delivery_event(
        "RETURN_UPDATED",
        {"return_id": ret_doc["id"], "order_id": oid, "order_ref": order_ref, "status": "requested", "message": f"Return requested for order {order_ref}."},
        target_user_ids=[str(current_user.id)],
        notify_admins=True,
    )
    return {"message": "Return request submitted", "return_id": ret_doc["id"], "status": "requested"}


@router.post("/orders/{order_ref}/rate-delivery")
async def rate_delivery(
    order_ref: str,
    payload: RateDeliveryBody,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    order = await db["orders"].find_one({"order_ref": order_ref, "user_id": str(current_user.id)})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    oid = str(order["id"])
    shipment = await db["shipments"].find_one({"order_id": oid}) or {}
    d_status = normalize_delivery_status(order.get("delivery_status") or order.get("status"), shipment.get("delivery_status") or shipment.get("status"))
    if d_status != "Delivered":
        raise HTTPException(status_code=400, detail="Delivery rating is available after delivery completes.")
    if order.get("delivery_rating"):
        raise HTTPException(status_code=409, detail="You have already rated this delivery.")

    now_dt = datetime.now(timezone.utc)
    await db["orders"].update_one(
        {"id": oid},
        {"$set": {"delivery_rating": payload.rating, "delivery_rating_comment": (payload.comment or "").strip() or None, "delivery_rated_at": now_dt}},
    )
    driver_id = shipment.get("driver_id") or order.get("assigned_driver_id")
    if driver_id:
        prof = await db["delivery_partners"].find_one({"user_id": str(driver_id)}) or {}
        old_avg = float(prof.get("rating") or 0.0)
        old_cnt = int(prof.get("rating_count") or 0)
        new_cnt = old_cnt + 1
        new_avg = round(((old_avg * old_cnt) + payload.rating) / new_cnt, 2)
        await db["delivery_partners"].update_one(
            {"user_id": str(driver_id)},
            {"$set": {"rating": new_avg, "rating_count": new_cnt, "updated_at": now_dt}, "$setOnInsert": {"user_id": str(driver_id)}},
            upsert=True,
        )
    return {"message": "Thank you for rating your delivery!", "rating": payload.rating}


@router.post("/upgrade-to-pro")
async def upgrade_to_pro(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Legacy endpoint creating a Razorpay order for Pro upgrade."""
    require_non_guest(current_user, "upgrade subscriptions")
    if not rzp_client:
        raise HTTPException(status_code=503, detail="Razorpay is not configured on the server.")
    rzp_order = rzp_client.order.create(
        {"amount": 999 * 100, "currency": "INR", "receipt": "UPG-" + str(current_user.id)[:8], "payment_capture": 1}
    )
    return {
        "razorpay_order_id": rzp_order["id"],
        "razorpay_key_id": settings.RAZORPAY_KEY_ID,
        "amount": 999,
        "currency": "INR",
        "payment_type": "razorpay",
    }


@router.post("/verify-upgrade")
async def verify_upgrade(
    request: VerifyPaymentRequest,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Idempotent Razorpay signature verification for legacy Pro upgrade."""
    if not rzp_client:
        raise HTTPException(status_code=503, detail="Razorpay is not configured on the server.")

    existing = await db["orders"].find_one({"razorpay_payment_id": request.razorpay_payment_id})
    if existing:
        return {"message": "Upgrade already verified", "tier": "pro", "idempotent": True}

    try:
        rzp_client.utility.verify_payment_signature(
            {
                "razorpay_order_id": request.razorpay_order_id,
                "razorpay_payment_id": request.razorpay_payment_id,
                "razorpay_signature": request.razorpay_signature,
            }
        )
    except razorpay.errors.SignatureVerificationError:
        raise HTTPException(status_code=400, detail="Invalid payment signature")

    await db["users"].update_one({"id": str(current_user.id)}, {"$set": {"tier": "pro", "scan_count": 0}})
    sub_order = MongoOrder(
        user_id=str(current_user.id),
        order_ref=request.order_ref or "SUB-" + str(uuid.uuid4())[:8].upper(),
        items=[{"id": "sub_pro", "name": "Pro Tier Subscription", "price": 999.00, "quantity": 1}],
        subtotal=999.00,
        discount_applied=0.0,
        total_amount=999.00,
        payment_method="razorpay",
        razorpay_order_id=request.razorpay_order_id,
        razorpay_payment_id=request.razorpay_payment_id,
        status="completed",
        created_at=datetime.now(timezone.utc),
    )
    await db["orders"].insert_one(sub_order.model_dump())
    return {"message": "Upgrade successful", "tier": "pro"}


@router.post("/cancel-subscription")
async def cancel_subscription(current_user: UserResponse = Depends(get_current_user), db=Depends(get_mongo_db)):
    require_non_guest(current_user, "modify subscriptions")
    await db["users"].update_one({"id": str(current_user.id)}, {"$set": {"tier": "basic"}})
    return {"message": "Subscription cancelled successfully", "tier": "basic"}


@router.post("/webhook/razorpay")
async def razorpay_webhook(request: Request, db=Depends(get_mongo_db)):
    """Idempotent Razorpay webhook handler (one paid order, one receipt, one stock deduction)."""
    webhook_secret = getattr(settings, "RAZORPAY_WEBHOOK_SECRET", None)
    if not webhook_secret or not rzp_client:
        raise HTTPException(status_code=400, detail="Webhook not configured")

    payload = await request.body()
    signature = request.headers.get("X-Razorpay-Signature", "")

    try:
        rzp_client.utility.verify_webhook_signature(payload.decode("utf-8"), signature, webhook_secret)
    except razorpay.errors.SignatureVerificationError:
        raise HTTPException(status_code=400, detail="Invalid signature")
    except Exception:
        raise HTTPException(status_code=400, detail="Webhook verification failed")

    data = json.loads(payload)
    event_id = request.headers.get("X-Razorpay-Event-Id")
    if event_id:
        try:
            existing_ev = await db["webhook_events"].find_one({"event_id": event_id})
            if isinstance(existing_ev, dict):
                return {"status": "ok", "idempotent": True}
            await db["webhook_events"].insert_one({"event_id": event_id, "event": data.get("event"), "received_at": datetime.now(timezone.utc)})
        except Exception:
            pass

    event_name = data.get("event")
    if event_name == "payment.captured":
        payment_entity = data.get("payload", {}).get("payment", {}).get("entity", {})
        rzp_order_id = payment_entity.get("order_id")
        rzp_payment_id = payment_entity.get("id")
        if rzp_order_id and rzp_payment_id:
            order = await db["orders"].find_one_and_update(
                {"razorpay_order_id": rzp_order_id, "payment_status": {"$ne": "paid"}},
                {"$set": {"status": "completed", "payment_status": "paid", "delivery_status": "Confirmed", "razorpay_payment_id": rzp_payment_id, "updated_at": datetime.now(timezone.utc)}},
                return_document=True,
            )
            if order:
                await db["shipments"].update_one(
                    {"order_id": order["id"]},
                    {"$set": {"delivery_status": "Confirmed", "status": "Confirmed", "updated_at": datetime.now(timezone.utc)}},
                )
                await record_status_event(db, order["id"], order["order_ref"], "Order Placed", "Confirmed", "RAZORPAY_WEBHOOK", "SYSTEM", "Payment captured webhook")
                await _deduct_stock_and_log(db, order, str(order["user_id"]))
                if order.get("coupon_code"):
                    try:
                        await db["coupons"].update_one({"code": order["coupon_code"]}, {"$inc": {"uses_count": 1}})
                    except Exception:
                        pass
                user_doc = await db["users"].find_one({"id": str(order["user_id"])})
                if user_doc and user_doc.get("email"):
                    import asyncio
                    asyncio.create_task(
                        send_purchase_receipt(user_doc["email"], order["order_ref"], order["total_amount"])
                    )
    elif event_name == "payment.failed":
        payment_entity = data.get("payload", {}).get("payment", {}).get("entity", {})
        rzp_order_id = payment_entity.get("order_id")
        if rzp_order_id:
            await db["orders"].update_one(
                {"razorpay_order_id": rzp_order_id, "payment_status": {"$ne": "paid"}},
                {"$set": {"status": "payment_failed", "payment_status": "failed", "updated_at": datetime.now(timezone.utc)}},
            )
    elif event_name == "refund.processed":
        refund_entity = data.get("payload", {}).get("refund", {}).get("entity", {})
        rzp_payment_id = refund_entity.get("payment_id")
        if rzp_payment_id:
            await db["orders"].update_one(
                {"razorpay_payment_id": rzp_payment_id},
                {"$set": {"status": "refunded", "payment_status": "refunded", "updated_at": datetime.now(timezone.utc)}},
            )

    return {"status": "ok"}
