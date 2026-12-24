from fastapi import APIRouter, Depends, HTTPException
from typing import List, Optional, Dict, Any
from app.services.delivery_engine import record_status_event, validate_coords, emit_delivery_event
from app.api.dependencies import get_current_user, get_optional_current_user
from app.models.user import UserResponse
from app.models.marketplace import Product, CropListing, Bid, ProductReview
from app.models.mongo_models import MongoOrder, MongoShipment, MongoWarehouseItem, MongoInventoryLog
from app.services.notification_service import NotificationService
from app.core.database import get_mongo_db
from datetime import datetime, timezone
from bson import ObjectId
import inspect
import random
import re
import string
from pydantic import BaseModel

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
    specs: List[Dict[str, str]] = [
        {"label": "Category", "value": cat},
        {"label": "Catalog SKU", "value": str(p.get("sku") or (f"AGRI-{pid[:6].upper()}" if pid else "Catalog Item"))},
        {"label": "Seller", "value": f"{seller_name}{' (Verified)' if seller_verified else ''}"},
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
        specs.append({"label": "Care Guidance", "value": "Inspect leaf turgor on arrival; transplant during cool morning or evening hours."})
    elif cat_l == "seeds":
        if p.get("variety"):
            specs.append({"label": "Seed Variety", "value": str(p.get("variety"))})
        if p.get("germination_rate"):
            specs.append({"label": "Tested Germination", "value": str(p.get("germination_rate"))})
        if p.get("sowing_season"):
            specs.append({"label": "Suitable Season", "value": str(p.get("sowing_season"))})
        specs.append({"label": "Seed Lot Verification", "value": "Check printed lot number and test date on packet before sowing."})
    elif "fertilizer" in cat_l:
        if p.get("npk_ratio"):
            specs.append({"label": "Nutrient Analysis", "value": str(p.get("npk_ratio"))})
        specs.append({"label": "Origin Grade", "value": "Organic Input" if p.get("is_organic") else "Conventional Nutrient Input"})
        specs.append({"label": "Application Check", "value": "Follow soil test rates and avoid excess application before heavy rain."})
    elif cat_l in ("pesticide", "fungicide"):
        if p.get("active_ingredient"):
            specs.append({"label": "Active Ingredient", "value": str(p.get("active_ingredient"))})
        if p.get("pre_harvest_interval_days"):
            specs.append({"label": "Pre-Harvest Interval", "value": f"{p.get('pre_harvest_interval_days')} days"})
        specs.append({"label": "Safety Requirement", "value": "Wear gloves and mask while mixing; read statutory bottle leaflet."})
    elif cat_l == "equipment":
        if p.get("material"):
            specs.append({"label": "Build Material", "value": str(p.get("material"))})
        if p.get("warranty_months"):
            specs.append({"label": "Warranty", "value": f"{p.get('warranty_months')} months"})
        specs.append({"label": "Handling & Storage", "value": "Clean and dry after field operation; store away from moisture."})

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


def _enrich_product(
    raw: dict,
    sellers_map: Dict[str, dict],
    rev_stats_map: Dict[str, Dict[str, Any]],
    farmer_crops: Optional[List[dict]] = None,
    farmer_reports: Optional[List[dict]] = None,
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

    p["seller_name"] = seller_name
    p["seller_verified"] = seller_verified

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

    if pid in rev_stats_map:
        p["average_rating"] = round(float(rev_stats_map[pid]["avg"]), 1)
        p["review_count"] = int(rev_stats_map[pid]["count"])
    elif p.get("review_count") and int(p.get("review_count") or 0) > 0:
        p["average_rating"] = round(float(p.get("average_rating") or 0.0), 1)
        p["review_count"] = int(p.get("review_count") or 0)
    else:
        p["average_rating"] = 0.0
        p["review_count"] = 0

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


@router.get("/supplies")
async def get_supplies(
    current_user: Optional[UserResponse] = Depends(get_optional_current_user),
    db = Depends(get_mongo_db),
):
    """Returns verified catalog of farming supplies enriched with pricing, images, and context-aware AI guidance."""
    products = await db["products"].find().to_list(200)
    sellers_map, rev_stats_map, farmer_crops, farmer_reports = await _load_marketplace_context(db, current_user)
    return [
        _enrich_product(p, sellers_map, rev_stats_map, farmer_crops, farmer_reports)
        for p in (products or [])
    ]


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
    sellers_map, rev_stats_map, farmer_crops, farmer_reports = await _load_marketplace_context(db, current_user)
    enriched = _enrich_product(prod, sellers_map, rev_stats_map, farmer_crops, farmer_reports)
    try:
        revs = await db["reviews"].find({"product_id": product_id}).to_list(100)
        for r in (revs or []):
            if "_id" in r:
                r["_id"] = str(r["_id"])
        enriched["reviews"] = revs or []
    except Exception:
        enriched["reviews"] = []
    return enriched

@router.post("/listings", response_model=CropListing)
async def create_crop_listing(listing: CropListing, current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    """Farmers use this to post their yield predictions to wholesale buyers."""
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
    """Farmers accept a bid."""
    bid = await db["bids"].find_one({"_id": ObjectId(bid_id)})
    if not bid:
        raise HTTPException(status_code=404, detail="Bid not found")
        
    listing = await db["listings"].find_one({"_id": ObjectId(bid["listing_id"])})
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")
    if listing.get("farmer_id") != str(current_user.id):
        raise HTTPException(status_code=403, detail="Not authorized to accept this bid")
        
    # Mark bid as Accepted, all others as Rejected
    await db["bids"].update_many({"listing_id": bid["listing_id"]}, {"$set": {"status": "Rejected"}})
    await db["bids"].update_one({"_id": ObjectId(bid_id)}, {"$set": {"status": "Accepted"}})
    
    # Mark listing as Sold
    await db["listings"].update_one({"_id": ObjectId(bid["listing_id"])}, {"$set": {"status": "Sold"}})
    
    return {"message": "Bid accepted! The buyer will be notified to complete the payment."}

@router.get("/products/{product_id}/reviews")
async def get_product_reviews(product_id: str, db = Depends(get_mongo_db)):
    """Fetch reviews for a product."""
    reviews = await db["reviews"].find({"product_id": product_id}).to_list(100)
    for r in reviews:
        r["_id"] = str(r["_id"])
    return reviews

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
            "items.id": product_id,
        })
        review.verified_purchase = bool(ord_match)
    except Exception:
        review.verified_purchase = False
    review_dict = review.model_dump(by_alias=True, exclude={"id"})
    
    result = await db["reviews"].insert_one(review_dict)
    review_dict["_id"] = str(result.inserted_id)
    
    # Update Mongo Product average rating
    pipeline = [
        {"$match": {"product_id": product_id}},
        {"$group": {"_id": "$product_id", "avg_rating": {"$avg": "$rating"}, "count": {"$sum": 1}}}
    ]
    aggr = await db["reviews"].aggregate(pipeline).to_list(1)
    if aggr:
        stats = aggr[0]
        await db["products"].update_one(
            {"id": product_id},
            {"$set": {
                "average_rating": stats["avg_rating"],
                "review_count": stats["count"]
            }}
        )
    
    return review_dict

class OrderItem(BaseModel):
    product_id: str
    name: str
    quantity: int
    price: float

class OrderRequest(BaseModel):
    items: List[OrderItem]
    total_amount: float
    shipping_address: str
    lat: Optional[float] = None
    lng: Optional[float] = None
    village: Optional[str] = None
    taluk: Optional[str] = None
    district: Optional[str] = None
    pincode: Optional[str] = None
    landmark: Optional[str] = None
    delivery_instructions: Optional[str] = None

@router.post("/orders")
async def create_order(order: OrderRequest, current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    """Creates a new marketplace order with atomic stock checks and warehouse inventory sync."""
    if not order.items:
        raise HTTPException(status_code=400, detail="Order must contain at least one item.")
    if not order.shipping_address or len(order.shipping_address.strip()) < 5:
        raise HTTPException(status_code=400, detail="Valid delivery street or village address is required.")

    ref_code = "ORD-" + "".join(random.choices(string.ascii_uppercase + string.digits, k=6))
    v_lat, v_lng, has_coords = validate_coords(order.lat, order.lng)
    now_dt = datetime.now(timezone.utc)

    verified_items = []
    computed_total = 0.0
    stock_deducted_any = False

    for item in order.items:
        prod = await db["products"].find_one({"id": item.product_id})
        item_dict = item.model_dump()
        if prod:
            avail = int(prod.get("stock_quantity") or 0)
            if avail < item.quantity:
                raise HTTPException(
                    status_code=400,
                    detail=f"Insufficient stock for {prod.get('name', item.name)}. Only {avail} left.",
                )
            base_p = float(prod.get("price") or 0.0)
            disc_p = float(prod.get("discount_percentage") or 0.0)
            unit_p = round(base_p * (1.0 - max(0.0, min(90.0, disc_p)) / 100.0), 2)
            item_dict["price"] = unit_p
            computed_total += unit_p * item.quantity
        else:
            computed_total += float(item.price or 0.0) * item.quantity
        verified_items.append(item_dict)

    final_total = round(computed_total if computed_total > 0 else float(order.total_amount), 2)

    new_order = MongoOrder(
        user_id=str(current_user.id),
        order_ref=ref_code,
        items=verified_items,
        subtotal=final_total,
        total_amount=final_total,
        payment_method="cod",
        status="pending",
        shipping_address=order.shipping_address.strip(),
        created_at=now_dt
    )
    order_dict = new_order.model_dump()
    for item in verified_items:
        prod = await db["products"].find_one({"id": item.get("product_id")})
        if prod:
            qty = int(item.get("quantity", 1))
            updated_prod = await db["products"].find_one_and_update(
                {"id": item.get("product_id"), "stock_quantity": {"$gte": qty}},
                {"$inc": {"stock_quantity": -qty}},
                return_document=True,
            )
            prev_s = int(prod.get("stock_quantity") or 0)
            new_s = int(updated_prod.get("stock_quantity", max(0, prev_s - qty))) if updated_prod else max(0, prev_s - qty)
            await db["inventory_logs"].insert_one(MongoInventoryLog(
                user_id=str(current_user.id),
                item_id=str(item.get("product_id")),
                item_name=item.get("name") or prod.get("name") or "Product",
                action="SALE_DEDUCTION",
                quantity_change=-qty,
                previous_stock=prev_s,
                new_stock=new_s,
            ).model_dump())
            stock_deducted_any = True

    order_dict.update({
        "order_type": "marketplace",
        "stock_deducted": stock_deducted_any,
        "delivery_status": "Order Placed",
        "payment_status": "cod_pending",
        "delivery_lat": v_lat if has_coords else None,
        "delivery_lng": v_lng if has_coords else None,
        "village": order.village,
        "taluk": order.taluk,
        "district": order.district,
        "pincode": order.pincode,
        "landmark": order.landmark,
        "delivery_instructions": order.delivery_instructions,
        "updated_at": now_dt,
    })
    await db["orders"].insert_one(order_dict)

    # Trigger Email Notification
    email_body = f"Hello {current_user.name},\n\nYour order {ref_code} has been successfully placed!\nTotal: INR {order.total_amount}\n\nThank you for shopping with Dr Agri AI."
    NotificationService.send_email(
        user_email=current_user.email,
        subject=f"Dr Agri Order Confirmation - {ref_code}",
        body=email_body,
        user_prefs=current_user.notifications
    )

    new_shipment = MongoShipment(
        order_id=order_dict["id"],
        status="Order Placed",
        updated_at=now_dt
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
    
    # Auto-add purchased items to user's warehouse inventory
    inventory_items_to_insert = []
    for item in order.items:
        existing_item = await db["warehouse_items"].find_one({"user_id": str(current_user.id), "product_name": item.name})
        if existing_item:
            await db["warehouse_items"].update_one(
                {"id": existing_item["id"]},
                {"$inc": {"current_stock": item.quantity}}
            )
        else:
            inv_item = MongoWarehouseItem(
                user_id=str(current_user.id),
                product_name=item.name,
                category="Marketplace Purchase",
                warehouse_zone="Receiving Dock",
                current_stock=item.quantity,
                reorder_threshold=5,
                price_per_unit=item.price
            )
            inventory_items_to_insert.append(inv_item.model_dump())
            
    if inventory_items_to_insert:
        await db["warehouse_items"].insert_many(inventory_items_to_insert)
    
    return {"message": "Order placed successfully", "order_id": order_dict["id"]}
