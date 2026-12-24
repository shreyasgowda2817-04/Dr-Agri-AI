import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, List, Optional

import razorpay
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app.api.dependencies import get_current_user
from app.core.config import settings
from app.core.database import get_mongo_db
from app.models.mongo_models import MongoInventoryLog, MongoOrder, MongoShipment
from app.models.user import UserResponse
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
    name: str
    price: float = 0.0
    quantity: int = Field(..., ge=1, le=500)


class CheckoutRequest(BaseModel):
    items: List[CartItem]
    coupon_code: str | None = None
    payment_method: str = "card"  # card, upi, cod
    shipping_address: str | None = None
    village: Optional[str] = None
    taluk: Optional[str] = None
    district: Optional[str] = None
    pincode: Optional[str] = None
    landmark: Optional[str] = None
    delivery_instructions: Optional[str] = None
    delivery_lat: Optional[float] = None
    delivery_lng: Optional[float] = None


class ReturnRequestBody(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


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
    for item in order.get("items", []):
        product = await db["products"].find_one({"id": item.get("id")})
        if not product:
            continue
        deduction = int(item.get("quantity", 1))
        updated_prod = await db["products"].find_one_and_update(
            {"id": item.get("id"), "stock_quantity": {"$gte": deduction}},
            {"$inc": {"stock_quantity": -deduction}},
            return_document=True,
        )
        previous_stock = product.get("stock_quantity", 0)
        new_stock = updated_prod.get("stock_quantity", max(0, previous_stock - deduction)) if updated_prod else max(0, previous_stock - deduction)

        log = MongoInventoryLog(
            user_id=user_id,
            item_id=item.get("id"),
            item_name=item.get("name") or product.get("name"),
            action="SALE_DEDUCTION",
            quantity_change=-deduction,
            previous_stock=previous_stock,
            new_stock=new_stock,
        )
        await db["inventory_logs"].insert_one(log.model_dump())
        await _sync_linked_warehouse_item(
            db, item.get("id"), item.get("name") or product.get("name"), -deduction, user_id, "SALE_DEDUCTION"
        )

    if order.get("id"):
        import inspect
        upd_ord = db["orders"].update_one({"id": order["id"]}, {"$set": {"stock_deducted": True}})
        if inspect.isawaitable(upd_ord):
            await upd_ord


@router.post("/create-checkout-session")
async def create_checkout_session(
    request: CheckoutRequest,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
) -> Any:
    """Creates a checkout session using server-verified catalog prices and stock."""
    if not request.items:
        raise HTTPException(status_code=400, detail="Cart cannot be empty.")

    subtotal = 0.0
    verified_items: List[dict] = []

    for item in request.items:
        product = await db["products"].find_one({"id": item.id})
        if not product:
            raise HTTPException(status_code=404, detail=f"Product {item.name} not found.")
        available = int(product.get("stock_quantity", 0))
        if available < item.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock for {product.get('name', item.name)}. Only {available} left.",
            )

        base_price = float(product.get("price", 0.0))
        prod_discount = float(product.get("discount_percentage", 0.0) or 0.0)
        unit_price = round(base_price * (1.0 - max(0.0, min(90.0, prod_discount)) / 100.0), 2)
        subtotal += unit_price * item.quantity
        verified_items.append(
            {
                "id": product["id"],
                "name": product.get("name", item.name),
                "price": unit_price,
                "quantity": item.quantity,
            }
        )

    discount_applied = 0.0
    if request.coupon_code:
        coupon = await db["coupons"].find_one({"code": request.coupon_code.upper(), "is_active": True})
        if coupon and (coupon.get("max_uses") is None or coupon.get("uses_count", 0) < coupon.get("max_uses")):
            discount_applied = round(subtotal * (coupon.get("discount_percentage", 0) / 100), 2)
            await db["coupons"].update_one({"id": coupon["id"]}, {"$inc": {"uses_count": 1}})

    # Validate optional GPS coordinates strictly (never substitute (0,0) or fake defaults)
    v_lat, v_lng, has_coords = validate_coords(request.delivery_lat, request.delivery_lng)
    if (request.delivery_lat is not None or request.delivery_lng is not None) and not has_coords:
        raise HTTPException(status_code=400, detail="Provided delivery GPS coordinates are invalid.")

    cfg = await get_delivery_settings(db)
    dist_km = haversine_km(cfg.get("pickup_lat"), cfg.get("pickup_lng"), v_lat, v_lng) if has_coords else None
    delivery_fee = calculate_delivery_charge(max(0.0, subtotal - discount_applied), dist_km, cfg)
    total_amount = round(max(0.0, subtotal - discount_applied + delivery_fee), 2)
    order_ref = "ORD-" + str(uuid.uuid4())[:8].upper()
    is_cod = request.payment_method == "cod"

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
    if request.pincode and request.pincode.strip():
        pin_clean = request.pincode.strip()
        if not pin_clean.isdigit() or len(pin_clean) != 6:
            raise HTTPException(status_code=400, detail="Delivery PIN code must be a valid 6-digit postal code.")

    addr_parts = [p.strip() for p in [request.shipping_address, request.village, request.taluk, request.district, request.pincode] if p and p.strip()]
    display_addr = request.shipping_address.strip() if request.shipping_address and request.shipping_address.strip() else (", ".join(addr_parts) or (current_user.location or ""))
    if len(display_addr.strip()) < 5:
        raise HTTPException(status_code=400, detail="Please enter a complete delivery street or village address and PIN code.")

    new_order = MongoOrder(
        user_id=str(current_user.id),
        order_ref=order_ref,
        items=verified_items,
        subtotal=round(subtotal, 2),
        discount_applied=round(discount_applied, 2),
        total_amount=total_amount,
        payment_method=request.payment_method,
        shipping_address=display_addr,
        status="completed" if is_cod else "pending",
        razorpay_order_id=rzp_order["id"] if rzp_order else None,
        created_at=now_dt,
    )
    order_doc = new_order.model_dump()
    order_doc.update({
        "order_type": "marketplace",
        "delivery_fee": delivery_fee,
        "delivery_status": "Order Placed",
        "payment_status": "cod_pending" if is_cod else "pending",
        "village": request.village,
        "taluk": request.taluk,
        "district": request.district,
        "pincode": request.pincode,
        "landmark": request.landmark,
        "delivery_instructions": request.delivery_instructions,
        "delivery_lat": v_lat if has_coords else None,
        "delivery_lng": v_lng if has_coords else None,
        "expected_delivery": now_dt + timedelta(days=3),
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
        await _deduct_stock_and_log(db, order_doc, str(current_user.id))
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


@router.post("/orders/{order_ref}/cancel")
async def cancel_order(
    order_ref: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Allow farmer to cancel orders strictly before pickup and restore stock."""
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

    if was_paid or order.get("payment_method") == "cod":
        for item in order.get("items", []):
            qty_restore = int(item.get("quantity", 1))
            prod = await db["products"].find_one({"id": item.get("id")})
            if prod:
                prev_s = int(prod.get("stock_quantity") or 0)
                await db["products"].update_one(
                    {"id": item.get("id")},
                    {"$inc": {"stock_quantity": qty_restore}},
                )
                restore_log = MongoInventoryLog(
                    user_id=str(current_user.id),
                    item_id=str(item.get("id") or ""),
                    item_name=item.get("name") or prod.get("name") or "Product",
                    action="RESTOCK_ON_CANCEL",
                    quantity_change=qty_restore,
                    previous_stock=prev_s,
                    new_stock=prev_s + qty_restore,
                )
                await db["inventory_logs"].insert_one(restore_log.model_dump())
            await _sync_linked_warehouse_item(
                db, item.get("id"), item.get("name"), qty_restore, str(current_user.id), "RESTOCK_ON_CANCEL"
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
    ret_doc = {
        "id": str(uuid.uuid4()),
        "order_id": oid,
        "order_ref": order_ref,
        "customer_id": str(current_user.id),
        "reason": payload.reason.strip(),
        "status": "requested",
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
    event_name = data.get("event")
    if event_name == "payment.captured":
        payment_entity = data.get("payload", {}).get("payment", {}).get("entity", {})
        rzp_order_id = payment_entity.get("order_id")
        rzp_payment_id = payment_entity.get("id")
        if rzp_order_id and rzp_payment_id:
            # Atomic transition guarantees duplicate webhook deliveries never double-deduct stock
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
                user_doc = await db["users"].find_one({"id": str(order["user_id"])})
                if user_doc and user_doc.get("email"):
                    import asyncio
                    asyncio.create_task(
                        send_purchase_receipt(user_doc["email"], order["order_ref"], order["total_amount"])
                    )

    return {"status": "ok"}
