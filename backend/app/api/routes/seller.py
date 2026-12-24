"""
Seller Portal API (/api/v1/seller/...).

Provides dedicated multi-vendor agricultural storefront management:
- Seller registration / KYC onboarding & licence verification status
- Scoped Seller Product & Variant management (all new/updated items enter 'pending' admin moderation)
- Stock adjustments synchronized cleanly with warehouse inventory logs
- Scoped Incoming Orders & Packing transitions via canonical delivery state machine
- Return QC inspection, Sales analytics, Commission & Settlement payouts ledger
- Customer Review viewing & official seller responses
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.models.mongo_models import MongoInventoryLog, MongoProduct
from app.models.user import UserResponse
from app.services.delivery_engine import (
    emit_delivery_event,
    normalize_delivery_status,
    normalize_role,
    record_status_event,
    serialize_dt,
)
from app.services.notification_service import notify_admins

router = APIRouter()


class SellerApplyPayload(BaseModel):
    business_name: str = Field(..., min_length=2, max_length=120)
    gstin: Optional[str] = Field(default=None, max_length=20)
    pan: Optional[str] = Field(default=None, max_length=15)
    licence_number: Optional[str] = Field(default=None, max_length=80)
    pickup_address: str = Field(..., min_length=5, max_length=240)
    village: Optional[str] = None
    district: Optional[str] = None
    state: str = "Karnataka"
    pincode: str = Field(..., min_length=6, max_length=6)
    bank_account_holder: Optional[str] = None
    bank_account_number: Optional[str] = None
    ifsc: Optional[str] = None
    bio: Optional[str] = Field(default=None, max_length=500)


class SellerProductPayload(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    category: str = Field(..., min_length=2, max_length=60)
    brand: Optional[str] = None
    sku: Optional[str] = None
    pack_size: Optional[str] = None
    unit: Optional[str] = None
    price: float = Field(..., gt=0)
    mrp: Optional[float] = None
    discount_percentage: float = Field(default=0.0, ge=0.0, le=90.0)
    gst_rate: Optional[float] = Field(default=None, ge=0.0, le=28.0)
    stock_quantity: int = Field(default=0, ge=0)
    description: Optional[str] = None
    dosage_per_acre: Optional[str] = None
    usage_instructions: Optional[str] = None
    safety_precautions: Optional[str] = None
    return_policy_days: Optional[int] = Field(default=None, ge=0, le=30)
    is_organic: bool = False
    image_url: Optional[str] = None
    images: List[str] = []
    target_crops: List[str] = []
    target_diseases: List[str] = []
    variants: List[Dict[str, Any]] = []


class SellerStockUpdatePayload(BaseModel):
    stock_quantity: int = Field(..., ge=0, le=100000)
    reason: Optional[str] = "Seller manual stock adjustment"


class SellerPackPayload(BaseModel):
    target_status: str  # Processing | Packed | Ready for Pickup
    notes: Optional[str] = None


class SellerReturnQCPayload(BaseModel):
    qc_status: str  # passed | failed
    notes: Optional[str] = None


class SellerReviewReplyPayload(BaseModel):
    reply: str = Field(..., min_length=2, max_length=600)


async def _get_seller_context(user: UserResponse, db) -> Dict[str, Any]:
    uid = str(user.id)
    role_val = normalize_role(user.role)
    profile = await db["seller_profiles"].find_one({"user_id": uid})
    is_admin = role_val in {"ADMIN", "SUPER_ADMIN"}
    is_verified_role = role_val in {"SELLER", "NURSERY_MANAGER"} or (
        profile and profile.get("verification_status") == "approved"
    )
    return {
        "uid": uid,
        "role": role_val,
        "profile": profile,
        "is_admin": is_admin,
        "is_approved_seller": bool(is_admin or is_verified_role),
    }


def _sanitize_seller_profile(doc: Optional[dict]) -> Optional[dict]:
    if not doc:
        return None
    out = dict(doc)
    out.pop("_id", None)
    raw_acct = str(out.pop("bank_account_number", "") or "")
    if raw_acct and not out.get("bank_account_last4"):
        out["bank_account_last4"] = raw_acct[-4:]
    out["created_at"] = serialize_dt(out.get("created_at"))
    out["updated_at"] = serialize_dt(out.get("updated_at"))
    return out


async def _require_seller(current_user: UserResponse, db) -> Dict[str, Any]:
    ctx = await _get_seller_context(current_user, db)
    if not ctx["is_approved_seller"]:
        raise HTTPException(
            status_code=403,
            detail="Approved Seller account required. Apply for seller verification first.",
        )
    return ctx


@router.post("/apply")
async def apply_seller_account(
    payload: SellerApplyPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Submits seller KYC & business details for administrator verification."""
    if not payload.pincode.isdigit() or len(payload.pincode) != 6:
        raise HTTPException(status_code=400, detail="Valid 6-digit Indian PIN code is required.")

    uid = str(current_user.id)
    now_dt = datetime.now(timezone.utc)
    existing = await db["seller_profiles"].find_one({"user_id": uid})
    last4 = (payload.bank_account_number or "").strip()[-4:] or (existing or {}).get("bank_account_last4")
    doc = {
        "id": (existing or {}).get("id") or str(uuid.uuid4()),
        "user_id": uid,
        "owner_name": current_user.name,
        "owner_email": current_user.email,
        "business_name": payload.business_name.strip(),
        "gstin": (payload.gstin or "").strip().upper() or None,
        "pan": (payload.pan or "").strip().upper() or None,
        "licence_number": (payload.licence_number or "").strip() or None,
        "pickup_address": payload.pickup_address.strip(),
        "village": (payload.village or "").strip() or None,
        "district": (payload.district or "").strip() or None,
        "state": payload.state.strip(),
        "pincode": payload.pincode.strip(),
        "bank_account_holder": (payload.bank_account_holder or "").strip() or current_user.name,
        "bank_account_last4": last4,
        "ifsc": (payload.ifsc or "").strip().upper() or None,
        "bio": (payload.bio or "").strip() or None,
        "commission_rate_pct": float((existing or {}).get("commission_rate_pct") or 8.0),
        "verification_status": "approved" if normalize_role(current_user.role) in {"ADMIN", "SUPER_ADMIN", "SELLER"} else "pending",
        "rejection_reason": None,
        "created_at": (existing or {}).get("created_at") or now_dt,
        "updated_at": now_dt,
    }
    await db["seller_profiles"].update_one({"user_id": uid}, {"$set": doc}, upsert=True)
    try:
        await notify_admins(
            db,
            category="marketplace",
            title_key="admin.seller.apply.title",
            body_key="admin.seller.apply.body",
            params={"business": doc["business_name"], "user": current_user.name},
            priority="normal",
            entity_id=uid,
            entity_type="seller_profile",
            action_url="/admin/sellers",
            dedup_key=f"seller_apply:{uid}",
        )
    except Exception:
        pass
    return _sanitize_seller_profile(doc)


@router.get("/profile")
async def get_my_seller_profile(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _get_seller_context(current_user, db)
    prof = _sanitize_seller_profile(ctx["profile"])
    return {
        "applied": bool(prof),
        "verification_status": (prof or {}).get("verification_status")
        or ("approved" if ctx["is_approved_seller"] else "not_applied"),
        "profile": prof,
    }


@router.put("/profile")
async def update_my_seller_profile(
    payload: SellerApplyPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    existing = await db["seller_profiles"].find_one({"user_id": uid})
    if not existing:
        raise HTTPException(status_code=404, detail="Seller profile not found. Submit /seller/apply first.")
    last4 = (payload.bank_account_number or "").strip()[-4:] or existing.get("bank_account_last4")
    updates = {
        "business_name": payload.business_name.strip(),
        "gstin": (payload.gstin or "").strip().upper() or existing.get("gstin"),
        "pan": (payload.pan or "").strip().upper() or existing.get("pan"),
        "licence_number": (payload.licence_number or "").strip() or existing.get("licence_number"),
        "pickup_address": payload.pickup_address.strip(),
        "village": (payload.village or "").strip() or existing.get("village"),
        "district": (payload.district or "").strip() or existing.get("district"),
        "state": payload.state.strip(),
        "pincode": payload.pincode.strip(),
        "bank_account_holder": (payload.bank_account_holder or "").strip() or existing.get("bank_account_holder"),
        "bank_account_last4": last4,
        "ifsc": (payload.ifsc or "").strip().upper() or existing.get("ifsc"),
        "bio": (payload.bio or "").strip() or existing.get("bio"),
        "updated_at": datetime.now(timezone.utc),
    }
    await db["seller_profiles"].update_one({"user_id": uid}, {"$set": updates})
    return _sanitize_seller_profile({**existing, **updates})


@router.get("/products")
async def list_seller_products(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _require_seller(current_user, db)
    rows = await db["products"].find({"seller_id": ctx["uid"]}).to_list(300)
    out = []
    for r in (rows or []):
        d = dict(r)
        d.pop("_id", None)
        d["created_at"] = serialize_dt(d.get("created_at"))
        out.append(d)
    return out


@router.post("/products", status_code=201)
async def create_seller_product(
    payload: SellerProductPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _require_seller(current_user, db)
    prof = ctx["profile"] or {}
    seller_name = prof.get("business_name") or current_user.name
    now_dt = datetime.now(timezone.utc)
    prod = MongoProduct(
        name=payload.name.strip(),
        category=payload.category.strip(),
        brand=(payload.brand or seller_name).strip(),
        sku=payload.sku,
        pack_size=payload.pack_size,
        unit=payload.unit,
        description=payload.description,
        price=round(float(payload.price), 2),
        mrp=round(float(payload.mrp), 2) if payload.mrp else None,
        discount_percentage=float(payload.discount_percentage or 0.0),
        gst_rate=float(payload.gst_rate) if payload.gst_rate is not None else 5.0,
        stock_quantity=int(payload.stock_quantity),
        dosage_per_acre=payload.dosage_per_acre,
        usage_instructions=payload.usage_instructions,
        safety_precautions=payload.safety_precautions,
        return_policy_days=payload.return_policy_days if payload.return_policy_days is not None else (0 if payload.category.lower() == "nursery" else 7),
        is_organic=bool(payload.is_organic),
        seller_id=ctx["uid"],
        seller_name=seller_name,
        image_url=payload.image_url or (payload.images[0] if payload.images else None),
        images=payload.images,
        target_crops=payload.target_crops,
        target_diseases=payload.target_diseases,
        variants=payload.variants,
        moderation_status="approved" if ctx["is_admin"] else "pending",
        is_active=bool(ctx["is_admin"]),
        created_at=now_dt,
    )
    prod_dict = prod.model_dump()
    await db["products"].insert_one(prod_dict)
    prod_dict.pop("_id", None)
    try:
        await notify_admins(
            db,
            category="marketplace",
            title_key="admin.product.moderate.title",
            body_key="admin.product.moderate.body",
            params={"product": prod.name, "seller": seller_name},
            priority="normal",
            entity_id=prod.id,
            entity_type="product",
            action_url="/admin/moderation",
            dedup_key=f"prod_mod:{prod.id}",
        )
    except Exception:
        pass
    return prod_dict


@router.put("/products/{product_id}")
async def update_seller_product(
    product_id: str,
    payload: SellerProductPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _require_seller(current_user, db)
    existing = await db["products"].find_one({"id": product_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Product not found")
    if not ctx["is_admin"] and str(existing.get("seller_id") or "") != ctx["uid"]:
        raise HTTPException(status_code=403, detail="You can only modify your own catalog products.")

    updates = {
        "name": payload.name.strip(),
        "category": payload.category.strip(),
        "brand": (payload.brand or existing.get("brand") or current_user.name).strip(),
        "sku": payload.sku or existing.get("sku"),
        "pack_size": payload.pack_size,
        "unit": payload.unit,
        "description": payload.description,
        "price": round(float(payload.price), 2),
        "mrp": round(float(payload.mrp), 2) if payload.mrp else None,
        "discount_percentage": float(payload.discount_percentage or 0.0),
        "gst_rate": float(payload.gst_rate) if payload.gst_rate is not None else float(existing.get("gst_rate") or 5.0),
        "stock_quantity": int(payload.stock_quantity),
        "dosage_per_acre": payload.dosage_per_acre,
        "usage_instructions": payload.usage_instructions,
        "safety_precautions": payload.safety_precautions,
        "is_organic": bool(payload.is_organic),
        "image_url": payload.image_url or (payload.images[0] if payload.images else existing.get("image_url")),
        "images": payload.images or existing.get("images") or [],
        "target_crops": payload.target_crops,
        "target_diseases": payload.target_diseases,
        "variants": payload.variants,
        "moderation_status": "approved" if ctx["is_admin"] else "pending",
        "is_active": bool(ctx["is_admin"]),
        "rejection_reason": None,
        "updated_at": datetime.now(timezone.utc),
    }
    await db["products"].update_one({"id": product_id}, {"$set": updates})
    merged = {**existing, **updates}
    merged.pop("_id", None)
    return merged


@router.patch("/products/{product_id}/stock")
async def adjust_seller_product_stock(
    product_id: str,
    payload: SellerStockUpdatePayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _require_seller(current_user, db)
    existing = await db["products"].find_one({"id": product_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Product not found")
    if not ctx["is_admin"] and str(existing.get("seller_id") or "") != ctx["uid"]:
        raise HTTPException(status_code=403, detail="Not authorized to edit another seller's inventory.")

    prev_stock = int(existing.get("stock_quantity") or 0)
    new_stock = int(payload.stock_quantity)
    await db["products"].update_one({"id": product_id}, {"$set": {"stock_quantity": new_stock}})
    log = MongoInventoryLog(
        user_id=ctx["uid"],
        item_id=product_id,
        item_name=existing.get("name") or "Product",
        action="SELLER_STOCK_UPDATE",
        quantity_change=new_stock - prev_stock,
        previous_stock=prev_stock,
        new_stock=new_stock,
    )
    await db["inventory_logs"].insert_one(log.model_dump())
    return {"product_id": product_id, "stock_quantity": new_stock}


@router.delete("/products/{product_id}")
async def delete_seller_product(
    product_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _require_seller(current_user, db)
    existing = await db["products"].find_one({"id": product_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Product not found")
    if not ctx["is_admin"] and str(existing.get("seller_id") or "") != ctx["uid"]:
        raise HTTPException(status_code=403, detail="Not authorized to delete another seller's product.")
    await db["products"].delete_one({"id": product_id})
    return {"message": "Product deleted", "id": product_id}


@router.get("/orders")
async def list_seller_orders(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Returns incoming marketplace orders scoped strictly to items owned by this seller."""
    ctx = await _require_seller(current_user, db)
    uid = ctx["uid"]
    seller_prods = await db["products"].find({"seller_id": uid}).to_list(500)
    seller_pids = {str(p.get("id")) for p in (seller_prods or []) if p.get("id")}
    orders = await db["orders"].find().sort("created_at", -1).to_list(500)
    shipments = await db["shipments"].find().to_list(500)
    sh_map = {str(s.get("order_id")): s for s in (shipments or [])}

    scoped_orders = []
    for o in (orders or []):
        matched_items = [
            it
            for it in (o.get("items") or [])
            if str(it.get("seller_id") or "") == uid or str(it.get("id") or it.get("product_id") or "") in seller_pids
        ]
        if not matched_items:
            continue
        oid = str(o.get("id") or "")
        sh = sh_map.get(oid, {})
        d_status = normalize_delivery_status(o.get("delivery_status") or o.get("status"), sh.get("delivery_status") or sh.get("status"))
        seller_subtotal = round(sum(float(it.get("price") or 0.0) * int(it.get("quantity") or 1) for it in matched_items), 2)
        scoped_orders.append({
            "id": oid,
            "order_ref": o.get("order_ref"),
            "items": matched_items,
            "seller_subtotal": seller_subtotal,
            "payment_method": o.get("payment_method"),
            "payment_status": o.get("payment_status"),
            "delivery_status": d_status,
            "recipient_name": o.get("recipient_name"),
            "destination_summary": ", ".join(p for p in [o.get("district"), o.get("state"), o.get("pincode")] if p) or o.get("shipping_address"),
            "created_at": serialize_dt(o.get("created_at")),
        })
    return scoped_orders


@router.patch("/orders/{order_ref}/pack")
async def seller_pack_order(
    order_ref: str,
    payload: SellerPackPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _require_seller(current_user, db)
    allowed = {"Processing", "Packed", "Ready for Pickup"}
    if payload.target_status not in allowed:
        raise HTTPException(status_code=400, detail=f"Sellers can transition preparation only to: {sorted(allowed)}")

    order = await db["orders"].find_one({"order_ref": order_ref})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    seller_prods = await db["products"].find({"seller_id": ctx["uid"]}).to_list(300)
    seller_pids = {str(p.get("id")) for p in (seller_prods or [])}
    owns_item = any(
        str(it.get("seller_id") or "") == ctx["uid"] or str(it.get("id") or it.get("product_id") or "") in seller_pids
        for it in (order.get("items") or [])
    )
    if not ctx["is_admin"] and not owns_item:
        raise HTTPException(status_code=403, detail="Not authorized to fulfill another seller's order.")

    oid = str(order["id"])
    sh = await db["shipments"].find_one({"order_id": oid}) or {}
    cur_status = normalize_delivery_status(order.get("delivery_status") or order.get("status"), sh.get("delivery_status") or sh.get("status"))
    now_dt = datetime.now(timezone.utc)
    await db["orders"].update_one({"id": oid}, {"$set": {"delivery_status": payload.target_status, "updated_at": now_dt}})
    await db["shipments"].update_one({"order_id": oid}, {"$set": {"delivery_status": payload.target_status, "status": payload.target_status, "updated_at": now_dt}})
    await record_status_event(
        db, oid, order_ref, cur_status, payload.target_status, ctx["uid"], ctx["role"],
        payload.notes or f"Updated by seller to {payload.target_status}",
    )
    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {"order_id": oid, "order_ref": order_ref, "status": payload.target_status, "message": f"Order {order_ref} is now {payload.target_status}."},
        target_user_ids=[str(order.get("user_id") or "")],
        notify_admins=True,
    )
    return {"order_ref": order_ref, "delivery_status": payload.target_status}


@router.get("/returns")
async def list_seller_returns(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _require_seller(current_user, db)
    seller_prods = await db["products"].find({"seller_id": ctx["uid"]}).to_list(300)
    seller_pids = {str(p.get("id")) for p in (seller_prods or [])}
    rets = await db["delivery_returns"].find().to_list(200)
    out = []
    for r in (rets or []):
        matched = any(
            str(it.get("seller_id") or "") == ctx["uid"] or str(it.get("id") or it.get("product_id") or "") in seller_pids
            for it in (r.get("items") or [])
        )
        if not ctx["is_admin"] and not matched:
            continue
        d = dict(r)
        d.pop("_id", None)
        d["created_at"] = serialize_dt(d.get("created_at"))
        d["updated_at"] = serialize_dt(d.get("updated_at"))
        out.append(d)
    return out


@router.patch("/returns/{return_id}/qc")
async def submit_seller_return_qc(
    return_id: str,
    payload: SellerReturnQCPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _require_seller(current_user, db)
    ret = await db["delivery_returns"].find_one({"id": return_id})
    if not ret:
        raise HTTPException(status_code=404, detail="Return record not found")
    qc = payload.qc_status.strip().lower()
    if qc not in {"passed", "failed"}:
        raise HTTPException(status_code=400, detail="QC status must be 'passed' or 'failed'.")
    await db["delivery_returns"].update_one(
        {"id": return_id},
        {"$set": {"qc_status": qc, "qc_notes": payload.notes, "qc_checked_by": ctx["uid"], "updated_at": datetime.now(timezone.utc)}},
    )
    return {"return_id": return_id, "qc_status": qc}


@router.get("/analytics")
@router.get("/payouts")
async def get_seller_analytics_and_payouts(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _require_seller(current_user, db)
    uid = ctx["uid"]
    commission_pct = float((ctx["profile"] or {}).get("commission_rate_pct") or 8.0)

    seller_prods = await db["products"].find({"seller_id": uid}).to_list(500)
    seller_pids = {str(p.get("id")) for p in (seller_prods or []) if p.get("id")}
    orders = await db["orders"].find({"status": {"$nin": ["cancelled", "cancelled_cod", "refunded", "failed"]}}).to_list(500)

    gross_sales = 0.0
    order_count = 0
    for o in (orders or []):
        st_l = str(o.get("status") or "").lower()
        dst_l = str(o.get("delivery_status") or "").lower()
        if st_l in {"cancelled", "cancelled_cod", "refunded", "failed"} or dst_l in {"cancelled", "returned"}:
            continue
        matched = [
            it
            for it in (o.get("items") or [])
            if str(it.get("seller_id") or "") == uid or str(it.get("id") or it.get("product_id") or "") in seller_pids
        ]
        if matched:
            order_count += 1
            gross_sales += sum(float(it.get("price") or 0.0) * int(it.get("quantity") or 1) for it in matched)

    gross_sales = round(gross_sales, 2)
    platform_fee = round(gross_sales * (commission_pct / 100.0), 2)
    gst_on_fee = round(platform_fee * 0.18, 2)
    net_earnings = round(max(0.0, gross_sales - platform_fee - gst_on_fee), 2)

    payout_rows = await db["seller_payouts"].find({"seller_id": uid}).to_list(100)
    clean_payouts = []
    settled_total = 0.0
    for row in (payout_rows or []):
        d = dict(row)
        d.pop("_id", None)
        d["created_at"] = serialize_dt(d.get("created_at"))
        amt = float(d.get("amount_inr") if d.get("amount_inr") is not None else (d.get("amount") or 0.0))
        d["amount"] = amt
        d["amount_inr"] = amt
        settled_total += amt
        clean_payouts.append(d)

    pending_balance = round(max(0.0, net_earnings - settled_total), 2)
    low_stock_count = sum(1 for p in (seller_prods or []) if int(p.get("stock_quantity") or 0) <= 5)

    return {
        "total_products": len(seller_prods or []),
        "pending_approval_products": sum(1 for p in (seller_prods or []) if str(p.get("moderation_status") or "approved") == "pending"),
        "low_stock_count": low_stock_count,
        "total_orders": order_count,
        "gross_sales": gross_sales,
        "commission_rate_pct": commission_pct,
        "platform_commission": platform_fee,
        "gst_on_commission": gst_on_fee,
        "net_earnings": net_earnings,
        "settled_amount": round(settled_total, 2),
        "pending_settlement": pending_balance,
        "payouts": clean_payouts,
    }


@router.get("/reviews")
async def list_seller_product_reviews(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _require_seller(current_user, db)
    seller_prods = await db["products"].find({"seller_id": ctx["uid"]}).to_list(300)
    pmap = {str(p.get("id")): p.get("name") for p in (seller_prods or []) if p.get("id")}
    if not pmap:
        return []
    revs = await db["reviews"].find({"product_id": {"$in": list(pmap.keys())}}).to_list(200)
    out = []
    for r in (revs or []):
        d = dict(r)
        d["_id"] = str(d.get("_id"))
        d["product_name"] = pmap.get(str(d.get("product_id")), "Product")
        out.append(d)
    return out


@router.post("/reviews/{review_id}/reply")
async def reply_to_product_review(
    review_id: str,
    payload: SellerReviewReplyPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    ctx = await _require_seller(current_user, db)
    rev = None
    try:
        rev = await db["reviews"].find_one({"_id": ObjectId(review_id)})
    except Exception:
        rev = await db["reviews"].find_one({"_id": review_id})
    if not rev:
        raise HTTPException(status_code=404, detail="Review not found")
    prod = await db["products"].find_one({"id": rev.get("product_id")})
    if not ctx["is_admin"] and (not prod or str(prod.get("seller_id") or "") != ctx["uid"]):
        raise HTTPException(status_code=403, detail="You can only reply to reviews on your own products.")

    now_dt = datetime.now(timezone.utc)
    await db["reviews"].update_one(
        {"_id": rev.get("_id")},
        {"$set": {"seller_reply": payload.reply.strip(), "seller_replied_at": now_dt}},
    )
    return {"review_id": review_id, "seller_reply": payload.reply.strip(), "seller_replied_at": now_dt.isoformat()}
