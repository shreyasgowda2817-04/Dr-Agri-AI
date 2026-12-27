from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
from typing import List, Optional, Dict, Any
import cloudinary
import cloudinary.uploader
import os
from app.core.config import settings
from app.services.delivery_engine import (
    emit_delivery_event,
    get_delivery_settings,
    record_status_event,
    validate_coords,
)
from app.api.dependencies import get_current_user, get_optional_current_user, require_non_guest
from app.models.user import UserResponse
from app.models.marketplace import (
    Product,
    CropListing,
    Bid,
    ProductReview,
    CartItemPayload,
    CartMergePayload,
    CartItemUpdatePayload,
    ReviewReportPayload,
)
from app.models.mongo_models import MongoOrder, MongoShipment, MongoWarehouseItem, MongoInventoryLog
from app.services.notification_service import NotificationService
from app.core.database import get_mongo_db
from datetime import datetime, timezone
from bson import ObjectId
import inspect
import random
import re
import string
import uuid
from pydantic import BaseModel, Field

router = APIRouter()

_BLOCKED_IMAGE_HOSTS = ("chatgpt.com", "share.google", "google.com/url", "localhost:0")
_HEALTHY_TOKENS = {"healthy", "tomato___healthy", "normal", "none", "unknown", ""}
_RECURRING_CATEGORIES = {"fertilizer", "organic fertilizer", "bio fertilizer", "pesticide", "fungicide"}


def _is_valid_image_url(url: Optional[str]) -> bool:
    if not url or not isinstance(url, str):
        return False
    u = url.strip()
    if not u:
        return False
    low = u.lower()
    if any(h in low for h in _BLOCKED_IMAGE_HOSTS):
        return False
    if u.startswith("/") and not u.startswith("//"):
        return True
    if low.startswith(("https://", "http://", "data:image/")):
        return True
    return False


def _sanitize_product_description(desc: Optional[str], name: str, category: str) -> str:
    cleaned = str(desc or "").strip()
    cleaned = re.sub(
        r"\bTrusted by thousands of farmers for excellent results\.?",
        "",
        cleaned,
        flags=re.IGNORECASE,
    ).strip()
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .-")
    if not cleaned or cleaned.lower() == f"premium grade {name.lower()}":
        return f"{name} ({category}) listed in the Dr Agri AI agricultural catalog. Review verified specifications and dosage details before use."
    return cleaned


def _build_category_specifications(p: dict, seller_name: str, seller_verified: bool) -> List[Dict[str, str]]:
    cat = str(p.get("category") or "General")
    cat_l = cat.lower()
    pid = str(p.get("id") or "")
    has_seller = bool(seller_name and seller_name != "Dr Agri Catalog Partner")
    seller_val = f"{seller_name}{' (Verified)' if seller_verified else ''}" if has_seller else "Not specified by seller"
    specs: List[Dict[str, str]] = [
        {"label": "Category", "value": cat},
        {"label": "Catalog SKU", "value": str(p.get("sku") or (f"AGRI-{pid[:6].upper()}" if pid else "Catalog Item"))},
        {"label": "Manufacturer / Brand", "value": str(p.get("manufacturer") or p.get("brand")) if (p.get("manufacturer") or p.get("brand")) else "Not specified by seller"},
        {"label": "Seller", "value": seller_val},
    ]
    if p.get("pack_size") or p.get("weight") or p.get("unit"):
        specs.append({"label": "Pack / Unit", "value": str(p.get("pack_size") or p.get("weight") or p.get("unit"))})
    if p.get("dosage_per_acre"):
        specs.append({"label": "Dosage per Acre", "value": str(p.get("dosage_per_acre"))})
    if cat_l == "nursery":
        if p.get("variety"):
            specs.append({"label": "Variety / Rootstock", "value": str(p.get("variety"))})
        if p.get("plant_age_months"):
            specs.append({"label": "Plant Age", "value": f"{p.get('plant_age_months')} months"})
        specs.append({"label": "Dispatch Form", "value": str(p.get("dispatch_form") or "Live nursery polybag / root ball")})
    elif cat_l == "seeds":
        if p.get("variety"):
            specs.append({"label": "Seed Variety", "value": str(p.get("variety"))})
        if p.get("germination_rate"):
            specs.append({"label": "Tested Germination", "value": str(p.get("germination_rate"))})
        if p.get("sowing_season"):
            specs.append({"label": "Suitable Season", "value": str(p.get("sowing_season"))})
    elif "fertilizer" in cat_l:
        if p.get("npk_ratio"):
            specs.append({"label": "Nutrient Analysis", "value": str(p.get("npk_ratio"))})
        if p.get("is_organic"):
            specs.append({"label": "Classification", "value": "Organic Fertilizer (Seller-declared)"})
    elif cat_l in ("pesticide", "fungicide"):
        if p.get("active_ingredient"):
            specs.append({"label": "Active Ingredient", "value": str(p.get("active_ingredient"))})
        if p.get("pre_harvest_interval_days"):
            specs.append({"label": "Pre-Harvest Interval", "value": f"{p.get('pre_harvest_interval_days')} days"})
    elif cat_l in ("equipment", "farming tools", "irrigation", "machinery"):
        if p.get("material"):
            specs.append({"label": "Build Material", "value": str(p.get("material"))})
        if p.get("warranty_months"):
            specs.append({"label": "Warranty", "value": f"{p.get('warranty_months')} months"})

    crops_list = [str(c).strip() for c in (p.get("target_crops") or []) if str(c).strip()]
    if crops_list:
        specs.append({"label": "Target Crops", "value": ", ".join(crops_list)})
    diseases_list = [
        str(d).replace("___", " ").replace("_", " ").strip()
        for d in (p.get("target_diseases") or [])
        if str(d).strip().lower() not in _HEALTHY_TOKENS
    ]
    if diseases_list:
        specs.append({"label": "Target Issues", "value": ", ".join(dict.fromkeys(diseases_list))})
    return specs


def _compute_ai_guidance(
    p: dict,
    farmer_crops: Optional[List[dict]],
    farmer_reports: Optional[List[dict]],
) -> Dict[str, Any]:
    if not farmer_crops and not farmer_reports:
        return {
            "recommended": False,
            "matched_on": [],
            "explanation": "No active crop plots or crop disease scans on your account match this item yet.",
            "limitations": "AI guidance activates only when your registered crops or recent scan reports match the product's verified use case.",
        }

    crop_names = {
        str(c.get("crop_name") or "").strip().lower()
        for c in (farmer_crops or [])
        if c.get("crop_name") and c.get("is_active", True) is not False
    }
    report_crops = {
        str(r.get("crop_name") or "").strip().lower()
        for r in (farmer_reports or [])
        if r.get("crop_name") and str(r.get("crop_name") or "").strip().lower() not in _HEALTHY_TOKENS
    }
    report_diseases = {
        str(r.get("disease_name") or "").replace("___", " ").replace("_", " ").strip().lower()
        for r in (farmer_reports or [])
        if not r.get("is_uncertain")
        and str(r.get("disease_name") or "").strip().lower() not in _HEALTHY_TOKENS
    }
    all_user_crops = {c for c in (crop_names | report_crops) if c}

    prod_crops = [str(c).strip() for c in (p.get("target_crops") or []) if str(c).strip()]
    prod_diseases = [
        str(d).replace("___", " ").replace("_", " ").strip()
        for d in (p.get("target_diseases") or [])
        if str(d).strip().lower() not in _HEALTHY_TOKENS
    ]
    matched_on: List[str] = []

    for pc in prod_crops:
        if any(pc.lower() in uc or uc in pc.lower() for uc in all_user_crops):
            matched_on.append(f"Registered crop: {pc}")

    for pd_item in prod_diseases:
        if any(pd_item.lower() in rd or rd in pd_item.lower() for rd in report_diseases):
            matched_on.append(f"Scan report match: {pd_item}")

    if matched_on:
        dedup = list(dict.fromkeys(matched_on))[:4]
        return {
            "recommended": True,
            "matched_on": dedup,
            "explanation": f"Relevant based on {', '.join(dedup)}.",
            "limitations": "Advisory support only based on logged records; confirm field severity, weather window, and printed label dosage before applying.",
        }

    return {
        "recommended": False,
        "matched_on": [],
        "explanation": "This product does not directly match your currently registered crop cycles or active scan diagnoses.",
        "limitations": "Guidance covers only crops and confirmed scan reports saved in your account.",
    }


def _default_gst_rate(category: str) -> float:
    low = str(category or "").strip().lower()
    if any(k in low for k in ("seed", "nursery", "organic")):
        return 0.0
    if "fertilizer" in low:
        return 5.0
    return 18.0


def _enrich_variant(v: dict, fallback_gst: float) -> dict:
    v_copy = dict(v or {})
    price = round(float(v_copy.get("price") or 0.0), 2)
    disc = max(0.0, min(90.0, float(v_copy.get("discount_percentage") or 0.0)))
    orig = v_copy.get("original_price") or v_copy.get("mrp")
    if orig and float(orig) > price:
        orig_p = round(float(orig), 2)
    elif disc > 0 and price > 0:
        orig_p = round(price / (1.0 - disc / 100.0), 2)
    else:
        orig_p = price
    v_copy["variant_id"] = str(v_copy.get("variant_id") or v_copy.get("id") or v_copy.get("sku") or v_copy.get("label") or "default")
    v_copy["label"] = str(v_copy.get("label") or v_copy.get("pack_size") or "Standard")
    v_copy["price"] = price
    v_copy["original_price"] = orig_p
    v_copy["discount_percentage"] = disc
    v_copy["stock_quantity"] = int(v_copy.get("stock_quantity") or 0)
    v_copy["gst_rate"] = float(v_copy.get("gst_rate") if v_copy.get("gst_rate") is not None else fallback_gst)
    v_copy["image_url"] = str(v_copy["image_url"]).strip() if _is_valid_image_url(v_copy.get("image_url")) else None
    if v_copy.get("sku"):
        v_copy["sku"] = str(v_copy["sku"])
    return v_copy


def _enrich_product(
    raw: dict,
    sellers_map: Dict[str, dict],
    rev_stats_map: Dict[str, Dict[str, Any]],
    farmer_crops: Optional[List[dict]] = None,
    farmer_reports: Optional[List[dict]] = None,
    order_counts_map: Optional[Dict[str, int]] = None,
) -> dict:
    p = dict(raw)
    p.pop("_id", None)
    pid = str(p.get("id") or "")
    cat = str(p.get("category") or "Other")
    name = str(p.get("name") or "Agricultural Product")

    raw_imgs = []
    if isinstance(p.get("images"), list):
        raw_imgs.extend(p["images"])
    if p.get("image_url"):
        raw_imgs.insert(0, p["image_url"])
    valid_imgs = list(dict.fromkeys(str(u).strip() for u in raw_imgs if _is_valid_image_url(u)))
    p["images"] = valid_imgs
    p["image_url"] = valid_imgs[0] if valid_imgs else None

    seller_id = str(p.get("seller_id") or "")
    seller_doc = sellers_map.get(seller_id) if seller_id else None
    if seller_doc:
        seller_name = seller_doc.get("name") or p.get("seller_name") or "Verified Supplier"
        seller_verified = bool(seller_doc.get("is_verified", True)) and seller_doc.get("is_active", True) is not False
    elif p.get("seller_name"):
        seller_name = str(p.get("seller_name"))
        seller_verified = bool(p.get("seller_verified", False))
    else:
        seller_name = "Dr Agri Catalog Partner"
        seller_verified = False

    raw_brand = str(raw.get("brand") or "").strip()
    raw_manufacturer = str(raw.get("manufacturer") or "").strip()
    raw_pack_size = str(raw.get("pack_size") or raw.get("weight") or raw.get("unit") or "").strip()

    p["seller_name"] = seller_name
    p["seller_verified"] = seller_verified
    p["seller_profile_present"] = bool(seller_doc or str(raw.get("seller_name") or "").strip())
    p["brand"] = raw_brand if raw_brand else seller_name
    p["brand_verified"] = bool(raw_brand)
    p["manufacturer"] = raw_manufacturer or (raw_brand or None)
    p["manufacturer_verified"] = bool(raw_manufacturer or raw_brand)
    p["pack_size_verified"] = bool(raw_pack_size)
    p["tax_verified"] = raw.get("gst_rate") is not None
    p["storage_instructions"] = str(raw.get("storage_instructions") or "").strip() or None
    p["sku"] = str(p.get("sku") or (f"AGRI-{pid[:6].upper()}" if pid else "AGRI-ITEM"))
    p["gst_rate"] = float(p.get("gst_rate") if p.get("gst_rate") is not None else _default_gst_rate(cat))
    p["return_policy_days"] = int(
        p.get("return_policy_days")
        if p.get("return_policy_days") is not None
        else (0 if cat.strip().lower() == "nursery" else 7)
    )
    p["moderation_status"] = str(p.get("moderation_status") or "approved")
    p["is_active"] = bool(p.get("is_active", True))

    disc = max(0.0, min(90.0, float(p.get("discount_percentage") or 0.0)))
    price = round(float(p.get("price") or 0.0), 2)
    explicit_orig = p.get("original_price") or p.get("mrp")
    if explicit_orig and float(explicit_orig) > price:
        orig_price = round(float(explicit_orig), 2)
    elif disc > 0 and price > 0:
        orig_price = round(price / (1.0 - disc / 100.0), 2)
    else:
        orig_price = price

    p["price"] = price
    p["discount_percentage"] = disc
    p["original_price"] = orig_price
    p["mrp_verified"] = bool(explicit_orig and float(explicit_orig) > price)

    raw_variants = p.get("variants") if isinstance(p.get("variants"), list) else []
    p["variants"] = [_enrich_variant(v, p["gst_rate"]) for v in raw_variants]

    if pid in rev_stats_map:
        p["average_rating"] = round(float(rev_stats_map[pid]["avg"]), 1)
        p["review_count"] = int(rev_stats_map[pid]["count"])
    elif p.get("review_count") and int(p.get("review_count") or 0) > 0:
        p["average_rating"] = round(float(p.get("average_rating") or 0.0), 1)
        p["review_count"] = int(p.get("review_count") or 0)
    else:
        p["average_rating"] = 0.0
        p["review_count"] = 0

    if order_counts_map and pid in order_counts_map:
        p["order_count"] = int(order_counts_map[pid])
    else:
        p["order_count"] = int(p.get("order_count") or 0)

    explicit_sub = p.get("is_subscription_eligible")
    if isinstance(explicit_sub, bool):
        p["is_subscription_eligible"] = explicit_sub
    else:
        p["is_subscription_eligible"] = cat.strip().lower() in _RECURRING_CATEGORIES

    p["description"] = _sanitize_product_description(p.get("description"), name, cat)
    p["certification_label"] = (
        str(p["certification_label"])
        if p.get("certification_label")
        else ("Organic Input (Refer packaging certificate)" if p.get("is_organic") else None)
    )
    p["specifications"] = _build_category_specifications(p, seller_name, seller_verified)
    p["ai_guidance"] = _compute_ai_guidance(p, farmer_crops, farmer_reports)
    return p


async def _load_marketplace_context(db, current_user: Optional[UserResponse]):
    sellers_map: Dict[str, dict] = {}
    rev_stats_map: Dict[str, Dict[str, Any]] = {}
    farmer_crops: List[dict] = []
    farmer_reports: List[dict] = []
    try:
        sellers = await db["users"].find({"is_active": {"$ne": False}}).to_list(500)
        if isinstance(sellers, list):
            for u in sellers:
                uid = str(u.get("id") or u.get("_id") or "")
                if uid:
                    sellers_map[uid] = u
    except Exception:
        pass
    try:
        agg_cur = db["reviews"].aggregate([
            {"$match": {"product_id": {"$exists": True, "$ne": None}}},
            {"$group": {"_id": "$product_id", "avg": {"$avg": "$rating"}, "count": {"$sum": 1}}},
        ])
        rev_rows = await agg_cur.to_list(500)
        if isinstance(rev_rows, list):
            for row in rev_rows:
                if row.get("_id"):
                    rev_stats_map[str(row["_id"])] = {"avg": row.get("avg") or 0.0, "count": row.get("count") or 0}
    except Exception:
        pass
    if current_user:
        uid = str(current_user.id)
        try:
            crops_res = await db["crops"].find({"user_id": uid}).to_list(100)
            if isinstance(crops_res, list):
                farmer_crops = crops_res
        except Exception:
            pass
        try:
            rep_res = await db["disease_reports"].find({"user_id": uid}).to_list(50)
            if isinstance(rep_res, list):
                farmer_reports = rep_res
        except Exception:
            pass
    return sellers_map, rev_stats_map, farmer_crops, farmer_reports


def _is_public_catalog_product(prod: dict) -> bool:
    if prod.get("is_active") is False:
        return False
    mod_status = str(prod.get("moderation_status") or "approved").strip().lower()
    return mod_status == "approved"


def _item_key(product_id: str, variant_id: Optional[str] = None) -> str:
    return f"{product_id}::{variant_id}" if variant_id else str(product_id)


def _resolve_cart_entry_pricing(prod: dict, variant_id: Optional[str], purchase_mode: str = "onetime") -> dict:
    cat = str(prod.get("category") or "")
    variants = prod.get("variants") if isinstance(prod.get("variants"), list) else []
    selected_var = None
    if variant_id and variants:
        selected_var = next((v for v in variants if str(v.get("variant_id") or v.get("id") or "") == str(variant_id)), None)
    base_price = round(float((selected_var or prod).get("price") or 0.0), 2)
    stock_avail = int((selected_var or prod).get("stock_quantity") or 0)
    eligible_sub = bool(prod.get("is_subscription_eligible")) or (cat.strip().lower() in _RECURRING_CATEGORIES)
    sub_active = eligible_sub and purchase_mode == "subscribe"
    unit_price = round(base_price * (0.9 if sub_active else 1.0), 2)
    gst_rate = float((selected_var or prod).get("gst_rate") if (selected_var or prod).get("gst_rate") is not None else _default_gst_rate(cat))
    return {
        "unit_price": unit_price,
        "base_price": base_price,
        "stock_quantity": stock_avail,
        "variant_id": str(selected_var.get("variant_id")) if selected_var else None,
        "variant_label": (selected_var.get("label") or selected_var.get("pack_size")) if selected_var else (prod.get("pack_size") or prod.get("unit")),
        "purchase_mode": "subscribe" if sub_active else "onetime",
        "gst_rate": gst_rate,
    }


async def _hydrate_server_cart(db, cart_doc: Optional[dict]) -> dict:
    entries = list((cart_doc or {}).get("items") or [])
    if not entries:
        return {"items": [], "saved_for_later": [], "subtotal": 0.0, "total_quantity": 0}
    prods = await db["products"].find().to_list(500)
    pmap = {str(p.get("id") or ""): p for p in (prods or [])}
    active_items: List[dict] = []
    saved_items: List[dict] = []
    subtotal = 0.0
    total_qty = 0

    for entry in entries:
        pid = str(entry.get("product_id") or "")
        prod = pmap.get(pid)
        if not prod or not _is_public_catalog_product(prod):
            continue
        pricing = _resolve_cart_entry_pricing(prod, entry.get("variant_id"), entry.get("purchase_mode", "onetime"))
        qty = max(1, min(int(entry.get("quantity") or 1), max(1, pricing["stock_quantity"]))) if pricing["stock_quantity"] > 0 else 1
        img = prod.get("image_url") if _is_valid_image_url(prod.get("image_url")) else None
        hydrated = {
            "item_key": _item_key(pid, pricing["variant_id"]),
            "id": pid,
            "product_id": pid,
            "name": prod.get("name"),
            "category": prod.get("category"),
            "brand": prod.get("brand") or prod.get("seller_name") or "Dr Agri Catalog Partner",
            "seller_id": prod.get("seller_id"),
            "price": pricing["unit_price"],
            "base_price": pricing["base_price"],
            "quantity": qty,
            "stock_quantity": pricing["stock_quantity"],
            "variant_id": pricing["variant_id"],
            "variant_label": pricing["variant_label"],
            "purchase_mode": pricing["purchase_mode"],
            "gst_rate": pricing["gst_rate"],
            "image_url": img,
            "save_for_later": bool(entry.get("save_for_later")),
        }
        if hydrated["save_for_later"]:
            saved_items.append(hydrated)
        else:
            active_items.append(hydrated)
            subtotal += pricing["unit_price"] * qty
            total_qty += qty

    return {
        "items": active_items,
        "saved_for_later": saved_items,
        "subtotal": round(subtotal, 2),
        "total_quantity": total_qty,
    }


def _score_product_relevance(p: dict, q_low: str) -> int:
    name_l = str(p.get("name") or "").lower()
    cat_l = str(p.get("category") or "").lower()
    brand_l = str(p.get("brand") or "").lower()
    desc_l = str(p.get("description") or "").lower()
    crops_l = " ".join(str(c).lower() for c in (p.get("target_crops") or []))
    if name_l.startswith(q_low):
        return 100
    if q_low in name_l:
        return 80
    if q_low in crops_l or q_low in brand_l:
        return 60
    if q_low in cat_l:
        return 50
    if q_low in desc_l:
        return 30
    return 0


@router.get("/supplies")
async def get_supplies(
    q: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    brand: Optional[str] = Query(default=None),
    crop: Optional[str] = Query(default=None),
    min_price: Optional[float] = Query(default=None, ge=0.0),
    max_price: Optional[float] = Query(default=None, ge=0.0),
    min_rating: Optional[float] = Query(default=None, ge=0.0, le=5.0),
    in_stock: bool = Query(default=False),
    organic_only: bool = Query(default=False),
    verified_only: bool = Query(default=False),
    discounted_only: bool = Query(default=False),
    featured: bool = Query(default=False),
    sort: str = Query(default="relevance"),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=48, ge=1, le=200),
    paginated: bool = Query(default=False),
    current_user: Optional[UserResponse] = Depends(get_optional_current_user),
    db = Depends(get_mongo_db),
):
    """Returns verified, approved catalog of farming supplies with optional filtering, sorting & pagination."""
    products = await db["products"].find().to_list(500)
    visible = [p for p in (products or []) if _is_public_catalog_product(p)]
    sellers_map, rev_stats_map, farmer_crops, farmer_reports = await _load_marketplace_context(db, current_user)
    order_counts_map: Dict[str, int] = {}
    try:
        ord_cur = db["orders"].aggregate([
            {"$match": {"delivery_status": {"$ne": "Cancelled"}, "status": {"$ne": "cancelled"}}},
            {"$unwind": "$items"},
            {"$group": {"_id": "$items.id", "qty": {"$sum": {"$ifNull": ["$items.quantity", 1]}}}},
        ])
        ord_rows = await ord_cur.to_list(500)
        if isinstance(ord_rows, list):
            for row in ord_rows:
                if row.get("_id"):
                    order_counts_map[str(row["_id"])] = int(row.get("qty") or 0)
    except Exception:
        order_counts_map = {}

    enriched = [
        _enrich_product(p, sellers_map, rev_stats_map, farmer_crops, farmer_reports, order_counts_map)
        for p in visible
    ]

    all_brands = sorted({str(p.get("brand") or "").strip() for p in enriched if str(p.get("brand") or "").strip()})
    all_categories = sorted({str(p.get("category") or "").strip() for p in enriched if str(p.get("category") or "").strip()})
    all_crops = sorted({str(c).strip() for p in enriched for c in (p.get("target_crops") or []) if str(c).strip()})
    prices = [float(p.get("price") or 0.0) for p in enriched]

    filtered = enriched
    if category and category.strip().lower() not in ("", "all"):
        cat_low = category.strip().lower()
        filtered = [p for p in filtered if str(p.get("category") or "").strip().lower() == cat_low]
    if brand and brand.strip().lower() not in ("", "all"):
        br_low = brand.strip().lower()
        filtered = [p for p in filtered if str(p.get("brand") or "").strip().lower() == br_low]
    if crop and crop.strip().lower() not in ("", "all"):
        cr_low = crop.strip().lower()
        filtered = [
            p for p in filtered
            if any(cr_low in str(tc).lower() for tc in (p.get("target_crops") or []))
            or cr_low in str(p.get("name") or "").lower()
            or cr_low in str(p.get("description") or "").lower()
        ]
    if min_price is not None:
        filtered = [p for p in filtered if float(p.get("price") or 0.0) >= min_price]
    if max_price is not None:
        filtered = [p for p in filtered if float(p.get("price") or 0.0) <= max_price]
    if min_rating is not None and min_rating > 0:
        filtered = [p for p in filtered if float(p.get("average_rating") or 0.0) >= min_rating]
    if in_stock:
        filtered = [p for p in filtered if int(p.get("stock_quantity") or 0) > 0]
    if organic_only:
        filtered = [p for p in filtered if bool(p.get("is_organic"))]
    if verified_only:
        filtered = [p for p in filtered if bool(p.get("seller_verified"))]
    if discounted_only:
        filtered = [
            p for p in filtered
            if float(p.get("discount_percentage") or 0) > 0 or float(p.get("original_price") or 0) > float(p.get("price") or 0)
        ]
    if featured:
        filtered = [p for p in filtered if bool(p.get("is_featured")) or float(p.get("discount_percentage") or 0) > 0]

    q_clean = str(q or "").strip().lower()
    if q_clean:
        scored = [(p, _score_product_relevance(p, q_clean)) for p in filtered]
        filtered = [p for p, sc in scored if sc > 0]
        if sort == "relevance":
            scored_map = {p["id"]: sc for p, sc in scored}
            filtered.sort(key=lambda item: (scored_map.get(item["id"], 0), float(item.get("average_rating") or 0.0)), reverse=True)

    if sort == "popularity":
        filtered.sort(
            key=lambda item: (
                int(item.get("order_count") or 0),
                int(item.get("review_count") or 0),
                float(item.get("average_rating") or 0.0),
            ),
            reverse=True,
        )
    elif sort == "price_asc":
        filtered.sort(key=lambda item: float(item.get("price") or 0.0))
    elif sort == "price_desc":
        filtered.sort(key=lambda item: float(item.get("price") or 0.0), reverse=True)
    elif sort == "rating":
        filtered.sort(key=lambda item: (float(item.get("average_rating") or 0.0), int(item.get("review_count") or 0)), reverse=True)
    elif sort == "newest":
        filtered.sort(key=lambda item: str(item.get("created_at") or ""), reverse=True)
    elif sort == "name":
        filtered.sort(key=lambda item: str(item.get("name") or "").lower())

    if not paginated:
        return filtered

    total = len(filtered)
    pages = max(1, (total + limit - 1) // limit)
    safe_page = min(page, pages)
    start = (safe_page - 1) * limit
    slice_items = filtered[start : start + limit]
    return {
        "items": slice_items,
        "total": total,
        "page": safe_page,
        "limit": limit,
        "pages": pages,
        "facets": {
            "brands": all_brands,
            "categories": all_categories,
            "crops": all_crops,
            "price_min": min(prices) if prices else 0.0,
            "price_max": max(prices) if prices else 0.0,
        },
    }


@router.get("/autocomplete")
async def marketplace_autocomplete(
    q: str = Query(..., min_length=1, max_length=80),
    db=Depends(get_mongo_db),
):
    q_low = q.strip().lower()
    products = await db["products"].find().to_list(500)
    visible = [p for p in (products or []) if _is_public_catalog_product(p)]
    suggestions: List[dict] = []
    seen = set()

    for p in visible:
        name = str(p.get("name") or "").strip()
        if q_low in name.lower() and name.lower() not in seen:
            seen.add(name.lower())
            suggestions.append({
                "type": "product",
                "id": str(p.get("id")),
                "label": name,
                "category": p.get("category"),
                "price": float(p.get("price") or 0.0),
            })
        if len(suggestions) >= 6:
            break

    cats = sorted({str(p.get("category") or "").strip() for p in visible if p.get("category")})
    for c in cats:
        if q_low in c.lower() and f"cat:{c.lower()}" not in seen:
            seen.add(f"cat:{c.lower()}")
            suggestions.append({"type": "category", "label": c, "category": c})

    crops = sorted({str(tc).strip() for p in visible for tc in (p.get("target_crops") or []) if tc})
    for cr in crops:
        if q_low in cr.lower() and f"crop:{cr.lower()}" not in seen:
            seen.add(f"crop:{cr.lower()}")
            suggestions.append({"type": "crop", "label": cr})

    return {"suggestions": suggestions[:10]}


@router.get("/recommendations")
async def get_marketplace_recommendations(
    product_id: Optional[str] = Query(default=None),
    limit: int = Query(default=8, ge=1, le=20),
    current_user: Optional[UserResponse] = Depends(get_optional_current_user),
    db=Depends(get_mongo_db),
):
    """Returns transparent crop-based, related, and co-occurring recommendations (distinct from ads)."""
    products = await db["products"].find().to_list(500)
    visible = [p for p in (products or []) if _is_public_catalog_product(p)]
    sellers_map, rev_stats_map, farmer_crops, farmer_reports = await _load_marketplace_context(db, current_user)
    enriched = [
        _enrich_product(p, sellers_map, rev_stats_map, farmer_crops, farmer_reports)
        for p in visible
    ]

    based_on_crops = [
        p for p in enriched
        if p.get("ai_guidance", {}).get("recommended")
        and p.get("id") != product_id
        and int(p.get("stock_quantity") or 0) > 0
    ][:limit]

    anchor = next((p for p in enriched if p.get("id") == product_id), None) if product_id else None
    related_products: List[dict] = []
    frequently_bought_together: List[dict] = []

    if anchor:
        a_cat = str(anchor.get("category") or "").lower()
        a_crops = {str(c).lower() for c in (anchor.get("target_crops") or []) if c}
        scored_rel = []
        for cand in enriched:
            if cand["id"] == anchor["id"] or int(cand.get("stock_quantity") or 0) <= 0:
                continue
            score = 0
            if str(cand.get("category") or "").lower() == a_cat:
                score += 3
            c_crops = {str(c).lower() for c in (cand.get("target_crops") or []) if c}
            score += 2 * len(a_crops & c_crops)
            if score > 0:
                scored_rel.append((cand, score))
        scored_rel.sort(key=lambda pair: (pair[1], float(pair[0].get("average_rating") or 0.0)), reverse=True)
        related_products = [pair[0] for pair in scored_rel[:limit]]

        # Check real verified order co-occurrence first (never fabricate chemical mixes)
        try:
            co_counts: Dict[str, int] = {}
            past_orders = await db["orders"].find({"status": {"$nin": ["cancelled", "cancelled_cod"]}}).limit(200).to_list(200)
            for ord_doc in (past_orders or []):
                pids_in_ord = {str(it.get("id") or it.get("product_id") or "") for it in (ord_doc.get("items") or [])}
                if anchor["id"] in pids_in_ord:
                    for other_pid in pids_in_ord:
                        if other_pid and other_pid != anchor["id"]:
                            co_counts[other_pid] = co_counts.get(other_pid, 0) + 1
            if co_counts:
                emap = {p["id"]: p for p in enriched if int(p.get("stock_quantity") or 0) > 0}
                ranked_ids = sorted(co_counts.keys(), key=lambda pid: co_counts[pid], reverse=True)
                frequently_bought_together = [emap[pid] for pid in ranked_ids if pid in emap][:3]
        except Exception:
            pass

        # Only pair non-chemical seed/nursery inputs with verified crop-matched bio/organic nutrients;
        # never invent chemical-to-chemical combinations without verified purchase history.
        if not frequently_bought_together and a_cat in ("seeds", "nursery") and a_crops:
            safe_bio_targets = ("bio fertilizer", "organic fertilizer")
            frequently_bought_together = [
                p for p in enriched
                if p["id"] != anchor["id"]
                and str(p.get("category") or "").lower() in safe_bio_targets
                and int(p.get("stock_quantity") or 0) > 0
                and bool(a_crops & {str(c).lower() for c in (p.get("target_crops") or []) if c})
            ][:3]

    return {
        "based_on_crops": based_on_crops,
        "related_products": related_products,
        "frequently_bought_together": frequently_bought_together,
        "source_note": "Generated from catalog attributes, your registered farm crops, and historical orders (never sponsored).",
    }


@router.get("/sellers/{seller_id}")
async def get_public_seller_storefront(
    seller_id: str,
    current_user: Optional[UserResponse] = Depends(get_optional_current_user),
    db=Depends(get_mongo_db),
):
    """Public storefront profile & approved catalog for a verified marketplace seller (no bank/GST/PII)."""
    profile = await db["seller_profiles"].find_one({"user_id": seller_id})
    user_doc = await db["users"].find_one({"id": seller_id})
    if not profile and not user_doc:
        raise HTTPException(status_code=404, detail="Seller storefront not found")

    products = await db["products"].find({"seller_id": seller_id}).to_list(300)
    visible = [p for p in (products or []) if _is_public_catalog_product(p)]
    sellers_map, rev_stats_map, farmer_crops, farmer_reports = await _load_marketplace_context(db, current_user)
    enriched = [
        _enrich_product(p, sellers_map, rev_stats_map, farmer_crops, farmer_reports)
        for p in visible
    ]
    rated = [float(p["average_rating"]) for p in enriched if float(p.get("review_count") or 0) > 0]
    avg_seller_rating = round(sum(rated) / len(rated), 1) if rated else 0.0

    return {
        "seller_id": seller_id,
        "business_name": (profile or {}).get("business_name") or (user_doc or {}).get("name") or "Agri Seller",
        "is_verified": (profile or {}).get("verification_status") == "approved" or bool((user_doc or {}).get("is_verified")),
        "district": (profile or {}).get("district") or (user_doc or {}).get("district"),
        "state": (profile or {}).get("state"),
        "description": (profile or {}).get("bio") or "Verified agricultural inputs partner on Dr Agri AI.",
        "average_rating": avg_seller_rating,
        "product_count": len(enriched),
        "products": enriched,
    }


@router.post("/upload-image")
async def upload_marketplace_image(
    file: UploadFile = File(...),
    current_user: UserResponse = Depends(get_current_user),
):
    """Validates and uploads product or review imagery cleanly (Cloudinary if configured, else /uploads/products)."""
    allowed_types = {"image/jpeg", "image/jpg", "image/png", "image/webp"}
    if (file.content_type or "").lower() not in allowed_types:
        raise HTTPException(status_code=400, detail="Only JPG, PNG, or WebP images are permitted.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image size must not exceed 5 MB.")

    if settings.CLOUDINARY_CLOUD_NAME and settings.CLOUDINARY_API_KEY and settings.CLOUDINARY_API_SECRET:
        try:
            cloudinary.config(
                cloud_name=settings.CLOUDINARY_CLOUD_NAME,
                api_key=settings.CLOUDINARY_API_KEY,
                api_secret=settings.CLOUDINARY_API_SECRET,
                secure=True,
            )
            res = cloudinary.uploader.upload(content, folder="dr_agri_products", resource_type="image")
            return {"url": res["secure_url"], "storage": "cloudinary"}
        except Exception:
            pass

    ext_map = {"image/png": "png", "image/webp": "webp", "image/jpeg": "jpg", "image/jpg": "jpg"}
    ext = ext_map.get((file.content_type or "").lower(), "jpg")
    os.makedirs(os.path.join("uploads", "products"), exist_ok=True)
    fname = f"{uuid.uuid4().hex}.{ext}"
    fpath = os.path.join("uploads", "products", fname)
    with open(fpath, "wb") as f:
        f.write(content)
    return {"url": f"/uploads/products/{fname}", "storage": "local"}


@router.get("/supplies/{product_id}")
async def get_supply_detail(
    product_id: str,
    current_user: Optional[UserResponse] = Depends(get_optional_current_user),
    db = Depends(get_mongo_db),
):
    """Fetch complete details for a single marketplace product."""
    prod = await db["products"].find_one({"id": product_id})
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    user_role = str(getattr(current_user.role, "value", current_user.role) or "").upper() if current_user else ""
    is_owner_or_admin = bool(
        current_user and (user_role in {"ADMIN", "SUPER_ADMIN"} or str(prod.get("seller_id") or "") == str(current_user.id))
    )
    if not is_owner_or_admin and not _is_public_catalog_product(prod):
        raise HTTPException(status_code=404, detail="Product not found")
    sellers_map, rev_stats_map, farmer_crops, farmer_reports = await _load_marketplace_context(db, current_user)
    enriched = _enrich_product(prod, sellers_map, rev_stats_map, farmer_crops, farmer_reports)
    try:
        revs = await db["reviews"].find({"product_id": product_id}).to_list(100)
        visible_revs = []
        for r in (revs or []):
            if str(r.get("moderation_status") or "published").lower() in {"hidden", "removed"}:
                continue
            row = dict(r)
            if "_id" in row:
                row["_id"] = str(row["_id"])
            visible_revs.append(row)
        enriched["reviews"] = visible_revs
    except Exception:
        enriched["reviews"] = []
    return enriched


@router.get("/cart")
async def get_server_cart(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    cart_doc = await db["carts"].find_one({"user_id": uid})
    return await _hydrate_server_cart(db, cart_doc)


@router.post("/cart/items")
async def add_server_cart_item(
    payload: CartItemPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    prod = await db["products"].find_one({"id": payload.product_id})
    if not prod or not _is_public_catalog_product(prod):
        raise HTTPException(status_code=404, detail="Product not found or unavailable.")
    pricing = _resolve_cart_entry_pricing(prod, payload.variant_id, payload.purchase_mode)
    if pricing["stock_quantity"] <= 0 and not payload.save_for_later:
        raise HTTPException(status_code=400, detail="Product is currently out of stock.")

    now_dt = datetime.now(timezone.utc)
    cart_doc = await db["carts"].find_one({"user_id": uid}) or {"user_id": uid, "items": []}
    entries = list(cart_doc.get("items") or [])
    key = _item_key(payload.product_id, pricing["variant_id"])
    matched = False
    for entry in entries:
        if _item_key(entry.get("product_id"), entry.get("variant_id")) == key:
            next_qty = (entry.get("quantity") or 0) + payload.quantity
            if pricing["stock_quantity"] > 0 and next_qty > pricing["stock_quantity"]:
                next_qty = pricing["stock_quantity"]
            entry["quantity"] = max(1, next_qty)
            entry["save_for_later"] = bool(payload.save_for_later)
            entry["purchase_mode"] = pricing["purchase_mode"]
            matched = True
            break
    if not matched:
        init_qty = min(payload.quantity, pricing["stock_quantity"]) if pricing["stock_quantity"] > 0 else 1
        entries.append({
            "product_id": payload.product_id,
            "variant_id": pricing["variant_id"],
            "quantity": max(1, init_qty),
            "purchase_mode": pricing["purchase_mode"],
            "save_for_later": bool(payload.save_for_later),
            "added_at": now_dt,
        })
    await db["carts"].update_one(
        {"user_id": uid},
        {"$set": {"user_id": uid, "items": entries, "updated_at": now_dt}},
        upsert=True,
    )
    return await _hydrate_server_cart(db, {"user_id": uid, "items": entries})


@router.patch("/cart/items/{item_key}")
async def update_server_cart_item(
    item_key: str,
    payload: CartItemUpdatePayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    cart_doc = await db["carts"].find_one({"user_id": uid})
    if not cart_doc:
        raise HTTPException(status_code=404, detail="Cart item not found")
    entries = list(cart_doc.get("items") or [])
    idx = next((i for i, e in enumerate(entries) if _item_key(e.get("product_id"), e.get("variant_id")) == item_key), None)
    if idx is None:
        raise HTTPException(status_code=404, detail="Cart item not found")

    if payload.quantity == 0:
        entries.pop(idx)
    else:
        entry = entries[idx]
        prod = await db["products"].find_one({"id": entry.get("product_id")})
        if not prod:
            entries.pop(idx)
        else:
            next_var = payload.variant_id if payload.variant_id is not None else entry.get("variant_id")
            next_mode = payload.purchase_mode if payload.purchase_mode is not None else entry.get("purchase_mode", "onetime")
            pricing = _resolve_cart_entry_pricing(prod, next_var, next_mode)
            if payload.quantity is not None:
                if pricing["stock_quantity"] > 0 and payload.quantity > pricing["stock_quantity"]:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Only {pricing['stock_quantity']} unit(s) available in stock.",
                    )
                entry["quantity"] = payload.quantity
            entry["variant_id"] = pricing["variant_id"]
            entry["purchase_mode"] = pricing["purchase_mode"]
            if payload.save_for_later is not None:
                entry["save_for_later"] = bool(payload.save_for_later)
    now_dt = datetime.now(timezone.utc)
    await db["carts"].update_one(
        {"user_id": uid},
        {"$set": {"items": entries, "updated_at": now_dt}},
        upsert=True,
    )
    return await _hydrate_server_cart(db, {"user_id": uid, "items": entries})


@router.delete("/cart/items/{item_key}")
async def remove_server_cart_item(
    item_key: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    cart_doc = await db["carts"].find_one({"user_id": uid}) or {"items": []}
    entries = [e for e in (cart_doc.get("items") or []) if _item_key(e.get("product_id"), e.get("variant_id")) != item_key]
    await db["carts"].update_one(
        {"user_id": uid},
        {"$set": {"items": entries, "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return await _hydrate_server_cart(db, {"user_id": uid, "items": entries})


@router.delete("/cart")
async def clear_server_cart(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    await db["carts"].update_one(
        {"user_id": uid},
        {"$set": {"items": [], "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return {"items": [], "saved_for_later": [], "subtotal": 0.0, "total_quantity": 0}


@router.post("/cart/merge")
async def merge_guest_cart(
    payload: CartMergePayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    cart_doc = await db["carts"].find_one({"user_id": uid}) or {"user_id": uid, "items": []}
    entries = list(cart_doc.get("items") or [])
    prods = await db["products"].find().to_list(500)
    pmap = {str(p.get("id") or ""): p for p in (prods or [])}
    now_dt = datetime.now(timezone.utc)

    for g in payload.items:
        prod = pmap.get(g.product_id)
        if not prod or not _is_public_catalog_product(prod):
            continue
        pricing = _resolve_cart_entry_pricing(prod, g.variant_id, g.purchase_mode)
        if pricing["stock_quantity"] <= 0 and not g.save_for_later:
            continue
        key = _item_key(g.product_id, pricing["variant_id"])
        existing = next((e for e in entries if _item_key(e.get("product_id"), e.get("variant_id")) == key), None)
        if existing:
            next_qty = max(int(existing.get("quantity") or 1), g.quantity)
            if pricing["stock_quantity"] > 0:
                next_qty = min(next_qty, pricing["stock_quantity"])
            existing["quantity"] = max(1, next_qty)
        else:
            qty = min(g.quantity, pricing["stock_quantity"]) if pricing["stock_quantity"] > 0 else 1
            entries.append({
                "product_id": g.product_id,
                "variant_id": pricing["variant_id"],
                "quantity": max(1, qty),
                "purchase_mode": pricing["purchase_mode"],
                "save_for_later": bool(g.save_for_later),
                "added_at": now_dt,
            })
    await db["carts"].update_one(
        {"user_id": uid},
        {"$set": {"user_id": uid, "items": entries, "updated_at": now_dt}},
        upsert=True,
    )
    return await _hydrate_server_cart(db, {"user_id": uid, "items": entries})


@router.get("/wishlist")
async def get_wishlist(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    doc = await db["wishlists"].find_one({"user_id": uid}) or {}
    return {"product_ids": list(doc.get("product_ids") or [])}


@router.post("/wishlist/{product_id}")
async def add_to_wishlist(
    product_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    prod = await db["products"].find_one({"id": product_id})
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    doc = await db["wishlists"].find_one({"user_id": uid}) or {}
    ids = list(dict.fromkeys([*list(doc.get("product_ids") or []), product_id]))
    await db["wishlists"].update_one(
        {"user_id": uid},
        {"$set": {"user_id": uid, "product_ids": ids, "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return {"product_ids": ids}


@router.delete("/wishlist/{product_id}")
async def remove_from_wishlist(
    product_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    doc = await db["wishlists"].find_one({"user_id": uid}) or {}
    ids = [pid for pid in (doc.get("product_ids") or []) if pid != product_id]
    await db["wishlists"].update_one(
        {"user_id": uid},
        {"$set": {"user_id": uid, "product_ids": ids, "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return {"product_ids": ids}


@router.post("/recently-viewed/{product_id}")
async def record_recently_viewed(
    product_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    now_dt = datetime.now(timezone.utc)
    await db["recently_viewed"].update_one(
        {"user_id": uid, "product_id": product_id},
        {"$set": {"user_id": uid, "product_id": product_id, "viewed_at": now_dt}},
        upsert=True,
    )
    return {"ok": True}


@router.get("/recently-viewed")
async def get_recently_viewed(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    rows = await db["recently_viewed"].find({"user_id": uid}).sort("viewed_at", -1).limit(12).to_list(12)
    pids = [str(r.get("product_id")) for r in (rows or []) if r.get("product_id")]
    if not pids:
        return []
    prods = await db["products"].find({"id": {"$in": pids}}).to_list(50)
    pmap = {str(p.get("id")): p for p in (prods or []) if _is_public_catalog_product(p)}
    sellers_map, rev_stats_map, farmer_crops, farmer_reports = await _load_marketplace_context(db, current_user)
    return [
        _enrich_product(pmap[pid], sellers_map, rev_stats_map, farmer_crops, farmer_reports)
        for pid in pids
        if pid in pmap
    ]


def _parse_offer_dt(val: Any) -> Optional[datetime]:
    if not val:
        return None
    if isinstance(val, datetime):
        return val if val.tzinfo else val.replace(tzinfo=timezone.utc)
    try:
        dt = datetime.fromisoformat(str(val).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return None


@router.get("/offers")
async def get_active_offers(db=Depends(get_mongo_db)):
    """Returns active coupons & delivery threshold offers configured in MongoDB business settings."""
    now_dt = datetime.now(timezone.utc)
    coupons = []
    try:
        coupons = await db["coupons"].find({"is_active": True}).to_list(50)
    except Exception:
        coupons = []
    active_coupons = []
    for c in (coupons or []):
        code = str(c.get("code") or "").strip().upper()
        if not code:
            continue
        limit_val = c.get("usage_limit") if c.get("usage_limit") is not None else c.get("max_uses")
        used_val = int(c.get("used_count") if c.get("used_count") is not None else (c.get("uses_count") or 0))
        if limit_val is not None and int(limit_val) > 0 and used_val >= int(limit_val):
            continue
        vu_utc = _parse_offer_dt(c.get("expires_at") or c.get("valid_until"))
        if vu_utc and vu_utc < now_dt:
            continue
        raw_dtype = str(c.get("discount_type") or "percentage").strip().lower()
        norm_dtype = "flat" if raw_dtype == "flat" else "percentage"
        raw_dval = c.get("discount_value") if c.get("discount_value") is not None else c.get("discount_percentage")
        dval = float(raw_dval or 0.0)
        if dval <= 0:
            continue
        pct_val = dval if norm_dtype == "percentage" else float(c.get("discount_percentage") or 0.0)
        max_cap = c.get("max_discount_cap") if c.get("max_discount_cap") is not None else c.get("max_discount_amount")
        active_coupons.append({
            "id": str(c.get("id") or c.get("_id") or ""),
            "code": code,
            "discount_type": norm_dtype,
            "discount_percentage": round(pct_val, 2),
            "discount_value": round(dval, 2),
            "min_order_amount": float(c.get("min_order_amount") or 0.0),
            "max_discount_cap": float(max_cap) if max_cap is not None else None,
            "description": c.get("description") or f"Save on eligible agricultural inputs with {code}",
        })

    delivery_offer = {
        "free_delivery_configured": False,
        "free_delivery_above": None,
        "base_delivery_fee": 40.0,
    }
    try:
        cfg = await get_delivery_settings(db)
        raw_threshold = cfg.get("free_delivery_threshold")
        base_fee = float(cfg.get("base_delivery_fee", 40.0))
        if raw_threshold is not None and float(raw_threshold) > 0:
            delivery_offer = {
                "free_delivery_configured": True,
                "free_delivery_above": float(raw_threshold),
                "base_delivery_fee": base_fee,
            }
        else:
            delivery_offer["base_delivery_fee"] = base_fee
    except Exception:
        pass

    return {"coupons": active_coupons, "delivery_offer": delivery_offer}

@router.post("/listings", response_model=CropListing)
async def create_crop_listing(listing: CropListing, current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    """Farmers use this to post their yield predictions to wholesale buyers."""
    if float(listing.quantity_tons or 0) <= 0 or float(listing.asking_price_per_ton or 0) <= 0:
        raise HTTPException(status_code=400, detail="Quantity and asking price must be greater than zero.")
    listing.farmer_id = str(current_user.id)
    listing_dict = listing.model_dump(by_alias=True, exclude={"id"})
    
    result = await db["listings"].insert_one(listing_dict)
    listing_dict["_id"] = str(result.inserted_id)
    return listing_dict

@router.get("/listings")
async def get_crop_listings(db = Depends(get_mongo_db)):
    """Corporate buyers use this to view available wholesale crops."""
    listings = await db["listings"].find({"status": "Active"}).to_list(100)
    for l in listings:
        l["_id"] = str(l["_id"])
    return listings

@router.post("/bids", response_model=Bid)
async def place_bid(bid: Bid, current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    """Buyers place a bid on a farmer's crop listing."""
    if float(bid.bid_amount_per_ton or 0) <= 0:
        raise HTTPException(status_code=400, detail="Bid amount must be greater than zero.")
    listing = await db["listings"].find_one({"_id": ObjectId(bid.listing_id)})
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")
    if listing.get("status") != "Active":
        raise HTTPException(status_code=400, detail="Listing is no longer accepting bids.")
    if str(listing.get("farmer_id") or "") == str(current_user.id):
        raise HTTPException(status_code=400, detail="You cannot place a bid on your own listing.")
    bid.buyer_id = str(current_user.id)
    bid_dict = bid.model_dump(by_alias=True, exclude={"id"})
    
    result = await db["bids"].insert_one(bid_dict)
    bid_dict["_id"] = str(result.inserted_id)
    return bid_dict

@router.get("/listings/{listing_id}/bids")
async def get_listing_bids(listing_id: str, current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    """Farmers view bids on their own listings (admins allowed)."""
    listing = await db["listings"].find_one({"_id": ObjectId(listing_id)})
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")
    if listing.get("farmer_id") != str(current_user.id) and current_user.role not in ["ADMIN", "SUPER_ADMIN"]:
        raise HTTPException(status_code=403, detail="Not authorized to view bids for this listing")
    bids = await db["bids"].find({"listing_id": listing_id}).to_list(100)
    for b in bids:
        b["_id"] = str(b["_id"])
    return bids

@router.post("/bids/{bid_id}/accept")
async def accept_bid(bid_id: str, current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    """Farmers accept a bid atomically."""
    bid = await db["bids"].find_one({"_id": ObjectId(bid_id)})
    if not bid:
        raise HTTPException(status_code=404, detail="Bid not found")

    listing = await db["listings"].find_one({"_id": ObjectId(bid["listing_id"])})
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")
    if listing.get("farmer_id") != str(current_user.id):
        raise HTTPException(status_code=403, detail="Not authorized to accept this bid")

    claimed = await db["listings"].find_one_and_update(
        {"_id": ObjectId(bid["listing_id"]), "status": "Active"},
        {"$set": {"status": "Sold"}},
        return_document=True,
    )
    if not claimed and hasattr(claimed, "__class__"):
        pass
    if claimed is None and listing.get("status") != "Active":
        raise HTTPException(status_code=409, detail="This listing has already been sold.")

    await db["bids"].update_many({"listing_id": bid["listing_id"]}, {"$set": {"status": "Rejected"}})
    await db["bids"].update_one({"_id": ObjectId(bid_id)}, {"$set": {"status": "Accepted"}})
    
    return {"message": "Bid accepted! The buyer will be notified to complete the payment."}

async def _recalc_product_rating(db, product_id: str) -> None:
    try:
        pipeline = [
            {"$match": {"product_id": product_id, "moderation_status": {"$nin": ["hidden", "removed"]}}},
            {"$group": {"_id": "$product_id", "avg_rating": {"$avg": "$rating"}, "count": {"$sum": 1}}},
        ]
        aggr = await db["reviews"].aggregate(pipeline).to_list(1)
        if aggr:
            stats = aggr[0]
            await db["products"].update_one(
                {"id": product_id},
                {"$set": {"average_rating": stats["avg_rating"], "review_count": stats["count"]}},
            )
        else:
            await db["products"].update_one(
                {"id": product_id},
                {"$set": {"average_rating": 0.0, "review_count": 0}},
            )
    except Exception:
        pass


async def _find_review_by_id(db, review_id: str) -> Optional[dict]:
    doc = None
    try:
        doc = await db["reviews"].find_one({"_id": ObjectId(review_id)})
    except Exception:
        pass
    if not doc:
        doc = await db["reviews"].find_one({"_id": review_id})
    if not doc:
        doc = await db["reviews"].find_one({"id": review_id})
    return doc


@router.get("/products/{product_id}/reviews")
async def get_product_reviews(product_id: str, db = Depends(get_mongo_db)):
    """Fetch published reviews for a product."""
    reviews = await db["reviews"].find({"product_id": product_id}).to_list(200)
    visible = []
    for r in (reviews or []):
        if str(r.get("moderation_status") or "published").lower() in {"hidden", "removed"}:
            continue
        row = dict(r)
        if "_id" in row:
            row["_id"] = str(row["_id"])
        visible.append(row)
    return visible


@router.post("/products/{product_id}/reviews", response_model=ProductReview)
async def submit_review(product_id: str, review: ProductReview, current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    """Submit a review, check purchase verification, and update product average rating."""
    review.product_id = product_id
    review.user_id = str(current_user.id)
    review.user_name = current_user.name
    try:
        ord_match = await db["orders"].find_one({
            "user_id": str(current_user.id),
            "status": {"$nin": ["cancelled", "cancelled_cod"]},
            "$or": [{"items.id": product_id}, {"items.product_id": product_id}],
        })
        review.verified_purchase = bool(ord_match)
    except Exception:
        review.verified_purchase = False
    review_dict = review.model_dump(by_alias=True, exclude={"id"})
    
    result = await db["reviews"].insert_one(review_dict)
    review_dict["_id"] = str(result.inserted_id)
    
    await _recalc_product_rating(db, product_id)
    return review_dict


@router.post("/reviews/{review_id}/helpful")
async def toggle_review_helpful(
    review_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    rev = await _find_review_by_id(db, review_id)
    if not rev:
        raise HTTPException(status_code=404, detail="Review not found")
    uid = str(current_user.id)
    voters = list(rev.get("helpful_voter_ids") or [])
    if uid in voters:
        voters = [v for v in voters if v != uid]
        voted = False
    else:
        voters.append(uid)
        voted = True
    count = len(voters)
    await db["reviews"].update_one(
        {"_id": rev.get("_id")},
        {"$set": {"helpful_voter_ids": voters, "helpful_count": count}},
    )
    return {"review_id": review_id, "helpful_count": count, "voted": voted}


@router.post("/reviews/{review_id}/report")
async def report_review_abuse(
    review_id: str,
    payload: ReviewReportPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    rev = await _find_review_by_id(db, review_id)
    if not rev:
        raise HTTPException(status_code=404, detail="Review not found")
    doc = {
        "id": str(uuid.uuid4()),
        "review_id": str(rev.get("_id") or review_id),
        "product_id": rev.get("product_id"),
        "reporter_id": str(current_user.id),
        "reporter_name": current_user.name,
        "reason": payload.reason.strip(),
        "details": (payload.details or "").strip() or None,
        "status": "open",
        "created_at": datetime.now(timezone.utc),
    }
    await db["review_reports"].insert_one(doc)
    return {"message": "Review reported for moderation", "report_id": doc["id"]}


@router.put("/reviews/{review_id}")
async def update_own_review(
    review_id: str,
    payload: ProductReview,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    rev = await _find_review_by_id(db, review_id)
    if not rev:
        raise HTTPException(status_code=404, detail="Review not found")
    if str(rev.get("user_id") or "") != str(current_user.id):
        raise HTTPException(status_code=403, detail="You can only edit your own review.")
    updates = {
        "rating": payload.rating,
        "title": payload.title,
        "comment": payload.comment,
        "photos": payload.photos,
        "edited_at": datetime.now(timezone.utc),
    }
    await db["reviews"].update_one({"_id": rev.get("_id")}, {"$set": updates})
    await _recalc_product_rating(db, str(rev.get("product_id") or ""))
    merged = {**rev, **updates}
    merged["_id"] = str(merged.get("_id"))
    return merged


@router.delete("/reviews/{review_id}")
async def delete_own_review(
    review_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    rev = await _find_review_by_id(db, review_id)
    if not rev:
        raise HTTPException(status_code=404, detail="Review not found")
    role_val = str(getattr(current_user.role, "value", current_user.role) or "").upper()
    if str(rev.get("user_id") or "") != str(current_user.id) and role_val not in {"ADMIN", "SUPER_ADMIN"}:
        raise HTTPException(status_code=403, detail="Not authorized to delete this review.")
    await db["reviews"].delete_one({"_id": rev.get("_id")})
    await _recalc_product_rating(db, str(rev.get("product_id") or ""))
    return {"message": "Review removed"}

class OrderItem(BaseModel):
    product_id: str
    variant_id: Optional[str] = None
    name: str
    quantity: int = Field(..., ge=1, le=500)
    price: float = Field(default=0.0, ge=0.0)


class OrderRequest(BaseModel):
    items: List[OrderItem]
    total_amount: float = 0.0
    shipping_address: Optional[str] = None
    street_address: Optional[str] = None
    house_number: Optional[str] = None
    apartment_number: Optional[str] = None
    street_name: Optional[str] = None
    recipient_name: Optional[str] = None
    recipient_phone: Optional[str] = None
    phone: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    delivery_lat: Optional[float] = None
    delivery_lng: Optional[float] = None
    village: Optional[str] = None
    post_office: Optional[str] = None
    taluk: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None
    pincode: Optional[Any] = None
    pin_code: Optional[Any] = None
    landmark: Optional[str] = None
    delivery_instructions: Optional[str] = None


@router.post("/orders")
async def create_order(order: OrderRequest, current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    """Creates a new marketplace order with atomic stock deduction and strictly server-verified pricing."""
    from fastapi.responses import JSONResponse
    from app.services.address_validation import validate_delivery_address

    require_non_guest(current_user, "place marketplace orders")
    if not order.items:
        raise HTTPException(status_code=400, detail="Order must contain at least one item.")

    addr_ok, norm_addr, field_errors, missing_fields, err_msg = validate_delivery_address(
        order,
        require_pincode=False,
        require_structured_rural_or_street=True,
        fallback_location=None,
        fallback_name=current_user.name,
        fallback_phone=getattr(current_user, "phone", None),
    )
    if not addr_ok:
        return JSONResponse(
            status_code=400,
            content={
                "detail": err_msg,
                "error_type": "address_validation",
                "missing_fields": missing_fields,
                "field_errors": field_errors,
            },
        )

    ref_code = "ORD-" + "".join(random.choices(string.ascii_uppercase + string.digits, k=6))
    raw_lat = order.delivery_lat if order.delivery_lat is not None else order.lat
    raw_lng = order.delivery_lng if order.delivery_lng is not None else order.lng
    v_lat, v_lng, has_coords = validate_coords(raw_lat, raw_lng)
    now_dt = datetime.now(timezone.utc)

    verified_items = []
    computed_total = 0.0
    deducted_records = []

    for item in order.items:
        prod = await db["products"].find_one({"id": item.product_id})
        if not prod:
            raise HTTPException(status_code=404, detail=f"Product '{item.name}' not found in catalog.")
        if not _is_public_catalog_product(prod):
            raise HTTPException(status_code=400, detail=f"Product '{prod.get('name', item.name)}' is not available for purchase.")
        pricing = _resolve_cart_entry_pricing(prod, item.variant_id, "onetime")
        avail = int(prod.get("stock_quantity") or 0)
        if avail < item.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock for {prod.get('name', item.name)}. Only {avail} left.",
            )
        unit_p = pricing["base_price"]
        item_dict = {
            "id": prod["id"],
            "product_id": prod["id"],
            "variant_id": pricing["variant_id"],
            "variant_label": pricing["variant_label"],
            "name": prod.get("name", item.name),
            "quantity": item.quantity,
            "price": unit_p,
            "gst_rate": pricing["gst_rate"],
            "seller_id": prod.get("seller_id"),
        }
        computed_total += unit_p * item.quantity
        verified_items.append(item_dict)

    # Atomic stock deduction before inserting order (roll back earlier deductions if any item races out)
    for idx_item in verified_items:
        qty = int(idx_item["quantity"])
        pid = idx_item["id"]
        prod_snap = await db["products"].find_one({"id": pid})
        prev_s = int((prod_snap or {}).get("stock_quantity") or 0)
        updated_prod = await db["products"].find_one_and_update(
            {"id": pid, "stock_quantity": {"$gte": qty}},
            {"$inc": {"stock_quantity": -qty}},
            return_document=True,
        )
        if not updated_prod:
            for rb in deducted_records:
                await db["products"].update_one({"id": rb["id"]}, {"$inc": {"stock_quantity": rb["qty"]}})
            raise HTTPException(status_code=400, detail=f"Insufficient stock for {idx_item['name']}.")
        deducted_records.append({"id": pid, "qty": qty})
        new_s = int(updated_prod.get("stock_quantity", max(0, prev_s - qty)))
        await db["inventory_logs"].insert_one(MongoInventoryLog(
            user_id=str(current_user.id),
            item_id=pid,
            item_name=idx_item["name"],
            action="SALE_DEDUCTION",
            quantity_change=-qty,
            previous_stock=prev_s,
            new_stock=new_s,
        ).model_dump())

    final_total = round(computed_total, 2)
    new_order = MongoOrder(
        user_id=str(current_user.id),
        order_ref=ref_code,
        items=verified_items,
        subtotal=final_total,
        total_amount=final_total,
        payment_method="cod",
        status="completed",
        shipping_address=norm_addr["formatted_address"],
        invoice_number=f"INV-{ref_code}",
        created_at=now_dt,
    )
    order_dict = new_order.model_dump()
    order_dict.update({
        "order_type": "marketplace",
        "stock_deducted": bool(deducted_records),
        "delivery_status": "Order Placed",
        "payment_status": "cod_pending",
        "recipient_name": norm_addr["recipient_name"] or current_user.name,
        "recipient_phone": norm_addr["recipient_phone"] or getattr(current_user, "phone", None),
        "house_number": norm_addr["house_number"] or None,
        "apartment_number": norm_addr["apartment_number"] or None,
        "street_name": norm_addr["street_name"] or None,
        "delivery_lat": v_lat if has_coords else None,
        "delivery_lng": v_lng if has_coords else None,
        "village": norm_addr["village"] or None,
        "post_office": norm_addr["post_office"] or None,
        "taluk": norm_addr["taluk"] or None,
        "district": norm_addr["district"] or None,
        "state": norm_addr["state"] or None,
        "pincode": norm_addr["pincode"] or None,
        "landmark": norm_addr["landmark"] or None,
        "delivery_instructions": norm_addr["delivery_instructions"] or None,
        "updated_at": now_dt,
    })
    await db["orders"].insert_one(order_dict)

    email_body = f"Hello {current_user.name},\n\nYour order {ref_code} has been successfully placed!\nTotal: INR {final_total:.2f}\n\nThank you for shopping with Dr Agri AI."
    NotificationService.send_email(
        user_email=current_user.email,
        subject=f"Dr Agri Order Confirmation - {ref_code}",
        body=email_body,
        user_prefs=current_user.notifications,
    )

    new_shipment = MongoShipment(
        order_id=order_dict["id"],
        status="Order Placed",
        updated_at=now_dt,
    )
    sh_dict = new_shipment.model_dump()
    sh_dict.update({
        "delivery_status": "Order Placed",
        "assignment_status": "unassigned",
        "delivery_lat": v_lat if has_coords else None,
        "delivery_lng": v_lng if has_coords else None,
    })
    await db["shipments"].insert_one(sh_dict)
    await record_status_event(db, order_dict["id"], ref_code, None, "Order Placed", str(current_user.id), str(current_user.role), "Order placed")
    await emit_delivery_event(
        "DELIVERY_STATUS_CHANGED",
        {"order_id": order_dict["id"], "order_ref": ref_code, "status": "Order Placed", "message": f"New order {ref_code} placed."},
        target_user_ids=[str(current_user.id)],
        notify_admins=True,
    )
    return {"message": "Order placed successfully", "order_id": order_dict["id"], "order_ref": ref_code, "total": final_total}
