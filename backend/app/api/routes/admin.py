import inspect
import os
import uuid
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from bson import ObjectId
from pymongo.errors import DuplicateKeyError
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from pydantic import BaseModel, EmailStr, Field

from app.api.dependencies import get_current_admin
from app.core.config import settings
from app.core.database import get_mongo_db
from app.core.rate_limit import limiter
from app.core.security import get_password_hash
from app.models.mongo_models import MongoProduct, MongoUser, UserRole
from app.models.user import UserResponse

router = APIRouter()

DEFAULT_PLATFORM_SETTINGS: Dict[str, Any] = {
    "id": "global_platform_settings",
    "site_name": "Dr Agri AI",
    "support_email": "support@dragri.ai",
    "support_phone": "+91-800-000-0000",
    "maintenance_mode": False,
    "free_scan_limit": 5,
    "default_consultation_fee_inr": 199.0,
    "enable_ai_scan": True,
    "enable_consultations": True,
    "enable_marketplace": True,
    "announcements_banner": "",
}


async def record_admin_audit(
    db,
    current_admin: UserResponse,
    action: str,
    target_type: str,
    target_id: str,
    details: Optional[Dict[str, Any]] = None,
):
    """Persists an immutable admin audit trail record in MongoDB."""
    now_utc = datetime.now(timezone.utc)
    doc = {
        "id": str(uuid.uuid4()),
        "admin_id": str(getattr(current_admin, "id", "")),
        "admin_email": getattr(current_admin, "email", ""),
        "admin_name": getattr(current_admin, "name", ""),
        "action": action,
        "target_type": target_type,
        "target_id": str(target_id),
        "details": details or {},
        "created_at": now_utc,
        "timestamp": now_utc.isoformat(),
    }
    res = db["audit_logs"].insert_one(doc)
    if inspect.isawaitable(res):
        await res
    return doc


def _normalize_role_value(raw_role: Any) -> str:
    role_str = str(getattr(raw_role, "value", raw_role) or "FARMER").strip().upper()
    aliases = {
        "EXPERT": UserRole.AGRONOMY_EXPERT.value,
        "AGRONOMIST": UserRole.AGRONOMY_EXPERT.value,
        "AGRONOMY_EXPERT": UserRole.AGRONOMY_EXPERT.value,
        "SPECIALIST": UserRole.AGRONOMY_EXPERT.value,
        "ADMIN": UserRole.ADMIN.value,
        "ADMINISTRATOR": UserRole.ADMIN.value,
        "SUPER_ADMIN": UserRole.SUPER_ADMIN.value,
        "SUPERADMIN": UserRole.SUPER_ADMIN.value,
        "FARMER": UserRole.FARMER.value,
        "USER": UserRole.FARMER.value,
        "DELIVERY_PARTNER": UserRole.DELIVERY_PARTNER.value,
        "WAREHOUSE_MANAGER": UserRole.WAREHOUSE_MANAGER.value,
        "NURSERY_MANAGER": UserRole.NURSERY_MANAGER.value,
        "SELLER": UserRole.SELLER.value,
        "VENDOR": UserRole.SELLER.value,
        "SUPPLIER": UserRole.SELLER.value,
        "ADVERTISER": UserRole.ADVERTISER.value,
    }
    return aliases.get(role_str, role_str)


def _valid_role_or_400(raw_role: str) -> str:
    normalized = _normalize_role_value(raw_role)
    valid_roles = {r.value for r in UserRole}
    if normalized not in valid_roles:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid role '{raw_role}'. Must be one of: {sorted(valid_roles)}",
        )
    return normalized


def _build_id_filter(doc_id: str) -> Dict[str, Any]:
    candidates: List[Dict[str, Any]] = [{"id": doc_id}]
    try:
        candidates.append({"_id": ObjectId(doc_id)})
    except Exception:
        pass
    return candidates[0] if len(candidates) == 1 else {"$or": candidates}


async def _find_doc_by_id(collection, doc_id: str) -> Optional[dict]:
    doc = await collection.find_one({"id": doc_id})
    if not doc:
        try:
            doc = await collection.find_one({"_id": ObjectId(doc_id)})
        except Exception:
            doc = None
    return doc


def _serialize_admin_user(u: dict) -> dict:
    """Safely normalizes Mongo user docs without failing on legacy schemas or leaking hashes."""
    created_at = u.get("created_at")
    if isinstance(created_at, datetime):
        created_at = created_at.isoformat()
    uid = str(u.get("id") or u.get("_id") or "")
    role = _normalize_role_value(u.get("role", "FARMER"))
    is_active = u.get("is_active")
    if is_active is None:
        is_active = True
    is_verified = u.get("is_verified")
    if is_verified is None:
        is_verified = u.get("expert_verified") is True
    tier = u.get("tier") or "basic"
    return {
        "id": uid,
        "_id": str(u.get("_id", uid)) if u.get("_id") is not None else uid,
        "name": u.get("name") or "User",
        "email": u.get("email"),
        "role": role,
        "tier": tier,
        "is_active": bool(is_active),
        "is_verified": bool(is_verified),
        "is_premium": bool(u.get("is_premium", tier == "pro")),
        "is_guest": bool(u.get("is_guest", False)),
        "is_onboarded": bool(u.get("is_onboarded", False)),
        "phone": u.get("phone"),
        "location": u.get("location"),
        "district": u.get("district"),
        "village": u.get("village"),
        "preferred_language": u.get("preferred_language") or "en-US",
        "languages": u.get("languages"),
        "avatar_url": u.get("avatar_url"),
        "scan_count": int(u.get("scan_count") or 0),
        "expert_profile": u.get("expert_profile") or {},
        "created_at": created_at,
    }


async def _safe_count(collection, query: Optional[dict] = None) -> int:
    try:
        res = collection.count_documents(query or {})
        if inspect.isawaitable(res):
            return int(await res)
        return int(res)
    except Exception:
        return 0


async def _safe_find_list(collection, query: Optional[dict] = None, limit: int = 1000) -> List[dict]:
    try:
        cursor = collection.find(query or {})
        to_list_res = cursor.to_list(length=limit)
        if inspect.isawaitable(to_list_res):
            rows = await to_list_res
        else:
            rows = to_list_res
        return list(rows or [])
    except Exception:
        return []


# ─── User Management Routes ──────────────────────────────────────────────────

@router.get("/users")
async def get_all_users(
    search: Optional[str] = None,
    role: Optional[str] = None,
    status: Optional[str] = None,
    limit: int = 1000,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Fetch all users with safe normalization and optional filtering. Admin only."""
    capped_limit = max(1, min(int(limit) if isinstance(limit, int) else 1000, 2000))
    users = await db["users"].find().to_list(length=capped_limit)
    serialized = [_serialize_admin_user(u) for u in users]

    if isinstance(role, str) and role.upper() != "ALL":
        target_role = _normalize_role_value(role)
        serialized = [u for u in serialized if u["role"] == target_role]

    if isinstance(status, str) and status.lower() != "all":
        want_active = status.lower() == "active"
        serialized = [u for u in serialized if u["is_active"] is want_active]

    if isinstance(search, str) and search.strip():
        q = search.strip().lower()
        serialized = [
            u
            for u in serialized
            if q in (u.get("name") or "").lower()
            or q in (u.get("email") or "").lower()
            or q in (u.get("phone") or "").lower()
            or q in (u.get("location") or "").lower()
        ]

    return serialized


class AdminUserCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(..., min_length=6)
    role: str = "FARMER"
    languages: Optional[str] = "English, Hindi"
    phone: Optional[str] = None
    location: Optional[str] = None
    title: Optional[str] = None
    fee_per_consultation: float = 0.0
    is_verified: bool = True


@router.post("/users")
async def create_user_by_admin(
    payload: AdminUserCreate,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin creates a user with explicit role assignment (e.g. Expert, Admin, Partner)."""
    normalized_email = payload.email.strip().lower()
    existing = await db["users"].find_one({"email": normalized_email})
    if existing:
        raise HTTPException(status_code=400, detail="A user with this email already exists.")

    assigned_role = _valid_role_or_400(payload.role)
    new_user = MongoUser(
        name=payload.name.strip(),
        email=normalized_email,
        phone=payload.phone.strip() if payload.phone else None,
        location=payload.location.strip() if payload.location else None,
        role=UserRole(assigned_role),
        languages=payload.languages,
        is_onboarded=True,
        password_hash=get_password_hash(payload.password),
        created_at=datetime.now(timezone.utc),
    )
    user_doc = new_user.model_dump()
    user_doc["is_verified"] = payload.is_verified
    if assigned_role == UserRole.AGRONOMY_EXPERT.value:
        user_doc["expert_profile"] = {
            "title": payload.title or "Senior Agronomy Specialist",
            "fee_per_consultation": float(payload.fee_per_consultation or 0.0),
            "is_available": True,
        }

    await db["users"].insert_one(user_doc)
    await record_admin_audit(
        db,
        current_admin,
        action="CREATE_EXPERT" if assigned_role == UserRole.AGRONOMY_EXPERT.value else "CREATE_USER",
        target_type="user",
        target_id=user_doc["id"],
        details={"email": normalized_email, "role": assigned_role},
    )
    return _serialize_admin_user(user_doc)


class RoleUpdate(BaseModel):
    role: str


class UserAdminUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    languages: Optional[str] = None
    is_active: Optional[bool] = None
    is_verified: Optional[bool] = None
    tier: Optional[str] = None
    phone: Optional[str] = None
    location: Optional[str] = None


@router.put("/users/{user_id}/role")
async def update_user_role(
    user_id: str,
    role_update: RoleUpdate,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin updates a user's role safely with audit trail."""
    target_role = _valid_role_or_400(role_update.role)
    user = await _find_doc_by_id(db["users"], user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    resolved_id = str(user.get("id") or user.get("_id"))
    if resolved_id == str(current_admin.id) and target_role not in (UserRole.ADMIN.value, UserRole.SUPER_ADMIN.value):
        raise HTTPException(status_code=400, detail="Cannot remove your own Admin privileges.")

    await db["users"].update_one(
        _build_id_filter(user_id),
        {"$set": {"role": target_role}},
    )
    await record_admin_audit(
        db,
        current_admin,
        action="UPDATE_USER_ROLE",
        target_type="user",
        target_id=resolved_id,
        details={"previous_role": _normalize_role_value(user.get("role")), "new_role": target_role},
    )

    return {"message": "User role updated successfully", "new_role": target_role}


@router.put("/users/{user_id}")
async def update_user(
    user_id: str,
    update_data: UserAdminUpdate,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin updates a user's details, verification, or suspension status."""
    update_dict = update_data.model_dump(exclude_unset=True)
    if not update_dict:
        return {"message": "Nothing to update"}

    existing = await _find_doc_by_id(db["users"], user_id)
    if not existing:
        raise HTTPException(status_code=404, detail="User not found")

    resolved_id = str(existing.get("id") or existing.get("_id"))
    if resolved_id == str(current_admin.id) and update_dict.get("is_active") is False:
        raise HTTPException(status_code=400, detail="Cannot suspend your own active admin account.")

    email_conflict = "This email is already in use by another account."
    if update_dict.get("email"):
        email = update_dict["email"].strip().lower()
        update_dict["email"] = email
        owner = await db["users"].find_one({"email": email}, {"_id": 1, "id": 1})
        if owner and str(owner.get("id") or owner.get("_id")) != resolved_id:
            raise HTTPException(409, detail=email_conflict)

    if "is_verified" in update_dict:
        update_dict["expert_verified"] = bool(update_dict["is_verified"])

    # The unique index remains authoritative if two admins submit at once.
    target = {"_id": existing["_id"]} if "_id" in existing else {"id": resolved_id}
    try:
        result = await db["users"].update_one(target, {"$set": update_dict})
    except DuplicateKeyError as exc:
        details = exc.details or {}
        keys = details.get("keyPattern") or details.get("keyValue") or {}
        if "email" in keys or "index: email_1 " in str(exc):
            raise HTTPException(409, detail=email_conflict) from None
        raise HTTPException(409, detail="Another account already uses one of these details.") from None
    if result.matched_count == 0:
        raise HTTPException(404, detail="User not found")

    if update_dict.get("is_active") is False:
        try:
            await db["refresh_tokens"].update_many(
                {"user_id": resolved_id},
                {"$set": {"revoked": True, "revoked_at": datetime.now(timezone.utc)}},
            )
        except Exception:
            pass

    action = "UPDATE_USER"
    if "is_active" in update_dict:
        action = "SUSPEND_USER" if update_dict["is_active"] is False else "ACTIVATE_USER"
    elif "is_verified" in update_dict and _normalize_role_value(existing.get("role")) == UserRole.AGRONOMY_EXPERT.value:
        action = "VERIFY_EXPERT" if update_dict["is_verified"] else "UNVERIFY_EXPERT"

    await record_admin_audit(
        db,
        current_admin,
        action=action,
        target_type="user",
        target_id=resolved_id,
        details={"fields": sorted(update_dict.keys()), "changes": update_dict},
    )

    updated = await _find_doc_by_id(db["users"], user_id)
    return _serialize_admin_user(updated) if updated else {"message": "User updated"}


@router.delete("/users/{user_id}")
async def delete_user(
    user_id: str,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin deletes a user account and revokes active refresh tokens."""
    existing = await _find_doc_by_id(db["users"], user_id)
    if not existing:
        raise HTTPException(status_code=404, detail="User not found")

    resolved_id = str(existing.get("id") or existing.get("_id"))
    if resolved_id == str(current_admin.id):
        raise HTTPException(status_code=400, detail="Cannot delete your own active admin account.")

    result = await db["users"].delete_one(_build_id_filter(user_id))
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="User not found")

    try:
        await db["refresh_tokens"].delete_many({"user_id": resolved_id})
    except Exception:
        pass

    await record_admin_audit(
        db,
        current_admin,
        action="DELETE_USER",
        target_type="user",
        target_id=resolved_id,
        details={"email": existing.get("email"), "role": existing.get("role")},
    )
    return {"message": "User deleted"}


# ─── Product Management Routes ───────────────────────────────────────────────

class ProductCreate(BaseModel):
    name: str
    category: str
    brand: Optional[str] = None
    manufacturer: Optional[str] = None
    sku: Optional[str] = None
    pack_size: Optional[str] = None
    unit: Optional[str] = None
    description: Optional[str] = None
    price: float
    mrp: Optional[float] = None
    original_price: Optional[float] = None
    gst_rate: Optional[float] = None
    dosage_per_acre: Optional[str] = None
    usage_instructions: Optional[str] = None
    safety_precautions: Optional[str] = None
    storage_instructions: Optional[str] = None
    return_policy_days: Optional[int] = None
    is_organic: bool = False
    image_url: Optional[str] = None
    images: List[str] = []
    variants: List[Dict[str, Any]] = []
    target_crops: List[str] = []
    target_diseases: List[str] = []
    stock_quantity: int = 100
    discount_percentage: float = 0.0
    moderation_status: str = "approved"


class ProductUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    brand: Optional[str] = None
    manufacturer: Optional[str] = None
    sku: Optional[str] = None
    pack_size: Optional[str] = None
    unit: Optional[str] = None
    description: Optional[str] = None
    price: Optional[float] = None
    mrp: Optional[float] = None
    original_price: Optional[float] = None
    gst_rate: Optional[float] = None
    dosage_per_acre: Optional[str] = None
    usage_instructions: Optional[str] = None
    safety_precautions: Optional[str] = None
    storage_instructions: Optional[str] = None
    return_policy_days: Optional[int] = None
    is_organic: Optional[bool] = None
    image_url: Optional[str] = None
    images: Optional[List[str]] = None
    variants: Optional[List[Dict[str, Any]]] = None
    target_crops: Optional[List[str]] = None
    target_diseases: Optional[List[str]] = None
    stock_quantity: Optional[int] = None
    discount_percentage: Optional[float] = None
    moderation_status: Optional[str] = None


class BulkActionRequest(BaseModel):
    product_ids: List[str]
    action: str  # "delete" or "discount"
    discount_percentage: Optional[float] = None


@router.get("/products")
async def get_admin_products(
    search: Optional[str] = None,
    category: Optional[str] = None,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin endpoint listing all marketplace catalog products."""
    products = await db["products"].find().to_list(length=1000)
    results = []
    for p in products:
        row = dict(p)
        if "_id" in row:
            row["_id"] = str(row["_id"])
        if not row.get("id"):
            row["id"] = row.get("_id", "")
        row["price"] = float(row.get("price") or 0.0)
        row["stock_quantity"] = int(row.get("stock_quantity") or 0)
        row["discount_percentage"] = float(row.get("discount_percentage") or 0.0)
        results.append(row)

    if category and category.lower() != "all":
        results = [r for r in results if (r.get("category") or "").lower() == category.lower()]
    if search and search.strip():
        q = search.strip().lower()
        results = [
            r
            for r in results
            if q in (r.get("name") or "").lower()
            or q in (r.get("category") or "").lower()
            or q in (r.get("description") or "").lower()
        ]
    return results


_AUDIT_EXPECTED_CATEGORIES = {
    "seeds",
    "nursery",
    "fertilizer",
    "organic fertilizer",
    "bio fertilizer",
    "pesticide",
    "fungicide",
    "equipment",
    "farming tools",
    "irrigation",
    "machinery",
    "organic",
}
_AUDIT_GENERIC_BRANDS = {"", "dr agri catalog partner", "generic", "unknown", "n/a", "na", "none", "unbranded"}
_AUDIT_NON_SUBSCRIPTION_CATEGORIES = {"equipment", "farming tools", "irrigation", "machinery", "nursery", "seeds"}
_AUDIT_SYNTHETIC_CHEMICAL_KEYWORDS = ("npk", "urea", "dap", "mop", "cypermethrin", "imidacloprid", "carbendazim", "glyphosate", "chlorpyrifos", "mancozeb")


def _check_product_data_quality(p: dict, sellers_map: Dict[str, dict], public_dir: str) -> List[Dict[str, str]]:
    """Read-only 12-point product catalog data-quality audit (never modifies records)."""
    issues: List[Dict[str, str]] = []
    name = str(p.get("name") or "").strip()
    cat = str(p.get("category") or "").strip()
    cat_l = cat.lower()
    desc = str(p.get("description") or "").strip()

    # 1. Missing, broken, or local missing-file / blocked-host image
    img = str(p.get("image_url") or "").strip()
    bad_hosts = ("chatgpt.com", "share.google", "google.com/url", "localhost:0")
    if not img:
        issues.append({"code": "missing_image", "severity": "critical", "label": "Missing product image URL"})
    elif any(h in img.lower() for h in bad_hosts):
        issues.append({"code": "invalid_image_url", "severity": "critical", "label": "Blocked or non-direct image URL"})
    elif img.startswith("/") and not img.startswith("//") and public_dir and os.path.isdir(public_dir):
        disk_path = os.path.join(public_dir, img.lstrip("/").split("?")[0])
        if not os.path.isfile(disk_path):
            issues.append({"code": "broken_local_image", "severity": "critical", "label": f"Local image asset missing on disk: {img}"})

    # 2. Missing brand or manufacturer or placeholder brand
    brand = str(p.get("brand") or "").strip()
    manufacturer = str(p.get("manufacturer") or "").strip()
    if brand.lower() in _AUDIT_GENERIC_BRANDS and not manufacturer:
        issues.append({"code": "missing_brand_or_manufacturer", "severity": "warning", "label": "Missing verified manufacturer / brand"})

    # 3. Missing pack size / unit
    pack_val = str(p.get("pack_size") or p.get("weight") or p.get("unit") or "").strip()
    has_variants = isinstance(p.get("variants"), list) and len(p["variants"]) > 0
    if not pack_val and not has_variants:
        issues.append({"code": "missing_pack_size", "severity": "warning", "label": "Missing pack size, weight, or unit"})

    # 4. Irregular / unverified decimals or non-positive price
    try:
        price = float(p.get("price") or 0.0)
    except Exception:
        price = 0.0
    if price <= 0:
        issues.append({"code": "invalid_price", "severity": "critical", "label": "Selling price is zero or invalid"})
    elif round(price - round(price), 2) != 0 and abs(price * 100 - round(price * 100)) < 1e-6:
        cents = int(round((price % 1) * 100))
        if cents not in (0, 50, 99, 95):
            issues.append({"code": "irregular_decimal_price", "severity": "info", "label": f"Unrounded decimal price (₹{price:.2f})"})

    # 5. Discount mismatch with MRP
    disc = float(p.get("discount_percentage") or 0.0)
    orig = p.get("original_price") or p.get("mrp")
    if orig is not None:
        try:
            orig_f = float(orig)
            if orig_f > 0 and orig_f < price:
                issues.append({"code": "mrp_lower_than_price", "severity": "critical", "label": f"MRP (₹{orig_f}) is lower than selling price (₹{price})"})
            elif orig_f > price and disc <= 0:
                issues.append({"code": "discount_percentage_missing", "severity": "info", "label": "MRP exceeds price but discount_percentage is 0"})
        except Exception:
            pass
    elif disc > 0:
        issues.append({"code": "discount_without_mrp", "severity": "warning", "label": f"{disc:.0f}% discount claimed without stored MRP"})

    # 6. Stock quantity anomalies
    stock = p.get("stock_quantity")
    if stock is None or int(stock) < 0:
        issues.append({"code": "stock_anomaly", "severity": "critical", "label": "Missing or negative stock quantity"})
    elif int(stock) == 0 and bool(p.get("is_active", True)):
        issues.append({"code": "zero_stock_active", "severity": "info", "label": "Active product currently has 0 stock"})

    # 7. Missing or mismatched GST tax rate
    gst = p.get("gst_rate")
    if gst is None:
        issues.append({"code": "missing_gst_rate", "severity": "warning", "label": "GST rate missing (relying on category default)"})
    else:
        try:
            gst_f = float(gst)
            if gst_f < 0 or gst_f > 28:
                issues.append({"code": "invalid_gst_rate", "severity": "critical", "label": f"Invalid GST rate: {gst_f}%"})
            elif cat_l in ("seeds", "nursery") and gst_f > 0:
                issues.append({"code": "tax_category_mismatch", "severity": "warning", "label": f"Non-zero GST ({gst_f}%) on {cat}"})
        except Exception:
            issues.append({"code": "invalid_gst_rate", "severity": "critical", "label": "Non-numeric GST rate"})

    # 8. Generic or repetitive description
    if not desc or len(desc) < 25 or "trusted by thousands of farmers" in desc.lower():
        issues.append({"code": "generic_description", "severity": "warning", "label": "Missing or generic catalog description"})

    # 9. Unsupported organic claim on synthetic pesticides / NPK fertilizers
    if bool(p.get("is_organic")) and (
        cat_l in ("pesticide", "fungicide", "equipment")
        or any(k in name.lower() for k in _AUDIT_SYNTHETIC_CHEMICAL_KEYWORDS)
    ):
        issues.append({"code": "unsupported_organic_claim", "severity": "critical", "label": "Organic flag set on synthetic/chemical or equipment item"})

    # 10. Category completeness
    if not cat or cat_l not in _AUDIT_EXPECTED_CATEGORIES:
        issues.append({"code": "unrecognized_category", "severity": "warning", "label": f"Unrecognized category: {cat or 'Empty'}"})

    # 11. Seller link / verification status
    sid = str(p.get("seller_id") or "").strip()
    sname = str(p.get("seller_name") or "").strip()
    if not sid and (not sname or sname.lower() == "dr agri catalog partner"):
        issues.append({"code": "missing_seller_link", "severity": "warning", "label": "No registered seller linked to product"})
    elif sid and sid not in sellers_map and not sname:
        issues.append({"code": "orphan_seller_id", "severity": "warning", "label": f"Seller ID {sid} not found in users"})

    # 12. Subscription eligibility mismatch
    if p.get("is_subscription_eligible") is True and cat_l in _AUDIT_NON_SUBSCRIPTION_CATEGORIES:
        issues.append({"code": "unsupported_subscription_eligibility", "severity": "warning", "label": f"Subscription enabled on non-recurring category ({cat})"})

    return issues


@router.get("/products/data-quality-audit")
async def get_admin_products_data_quality_audit(
    severity: Optional[str] = None,
    issue_code: Optional[str] = None,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Read-only product catalog data quality audit across all 12 verification checks."""
    products = await db["products"].find().to_list(length=1000)
    sellers = await _safe_find_list(db["users"], {"role": {"$in": ["SELLER", "ADMIN"]}}, limit=500)
    sellers_map = {str(u.get("id") or u.get("_id") or ""): u for u in sellers if (u.get("id") or u.get("_id"))}
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))
    public_dir = os.path.join(repo_root, "frontend", "public")

    issue_counts: Dict[str, int] = {}
    severity_counts = {"critical": 0, "warning": 0, "info": 0}
    audited_rows = []
    products_with_issues = 0

    for raw in (products or []):
        pid = str(raw.get("id") or raw.get("_id") or "")
        issues = _check_product_data_quality(raw, sellers_map, public_dir)
        if issues:
            products_with_issues += 1
        for iss in issues:
            issue_counts[iss["code"]] = issue_counts.get(iss["code"], 0) + 1
            if iss["severity"] in severity_counts:
                severity_counts[iss["severity"]] += 1

        if severity and not any(i["severity"] == severity for i in issues):
            continue
        if issue_code and not any(i["code"] == issue_code for i in issues):
            continue
        if issues:
            audited_rows.append({
                "id": pid,
                "name": raw.get("name") or "Unnamed Product",
                "category": raw.get("category") or "Uncategorized",
                "price": float(raw.get("price") or 0.0),
                "stock_quantity": int(raw.get("stock_quantity") or 0),
                "image_url": raw.get("image_url"),
                "seller_name": raw.get("seller_name"),
                "is_active": bool(raw.get("is_active", True)),
                "issue_count": len(issues),
                "issues": issues,
            })

    audited_rows.sort(key=lambda r: (r["issue_count"], str(r["name"])), reverse=True)
    total_products = len(products or [])
    clean_products = max(0, total_products - products_with_issues)
    return {
        "read_only": True,
        "total_products": total_products,
        "clean_products": clean_products,
        "products_with_issues": products_with_issues,
        "severity_counts": severity_counts,
        "issue_counts": issue_counts,
        "items": audited_rows,
    }


@router.post("/products")
async def create_product(
    product: ProductCreate,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin creates a new product in the marketplace."""
    clean_payload = {k: v for k, v in product.model_dump().items() if v is not None}
    new_product = MongoProduct(**clean_payload)
    prod_dict = new_product.model_dump()
    await db["products"].insert_one(prod_dict)
    await record_admin_audit(
        db,
        current_admin,
        action="CREATE_PRODUCT",
        target_type="product",
        target_id=prod_dict.get("id", ""),
        details={"name": prod_dict.get("name"), "price": prod_dict.get("price")},
    )
    if "_id" in prod_dict:
        prod_dict["_id"] = str(prod_dict["_id"])
    return prod_dict


@router.put("/products/{product_id}")
async def update_product(
    product_id: str,
    product_update: ProductUpdate,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin updates an existing product."""
    product = await _find_doc_by_id(db["products"], product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    update_data = product_update.model_dump(exclude_unset=True)
    if update_data:
        await db["products"].update_one(_build_id_filter(product_id), {"$set": update_data})
        await record_admin_audit(
            db,
            current_admin,
            action="UPDATE_PRODUCT",
            target_type="product",
            target_id=str(product.get("id") or product_id),
            details={"fields": sorted(update_data.keys()), "changes": update_data},
        )

    updated_product = await _find_doc_by_id(db["products"], product_id)
    if updated_product and "_id" in updated_product:
        updated_product["_id"] = str(updated_product["_id"])
    return updated_product


@router.delete("/products/{product_id}")
async def delete_product(
    product_id: str,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin deletes a product."""
    existing = await _find_doc_by_id(db["products"], product_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Product not found")

    result = await db["products"].delete_one(_build_id_filter(product_id))
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")

    await record_admin_audit(
        db,
        current_admin,
        action="DELETE_PRODUCT",
        target_type="product",
        target_id=str(existing.get("id") or product_id),
        details={"name": existing.get("name")},
    )
    return {"message": "Product deleted successfully"}


@router.post("/products/bulk")
async def bulk_action_products(
    request: BulkActionRequest,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin performs a bulk action on multiple products."""
    if request.action == "delete":
        result = await db["products"].delete_many({"id": {"$in": request.product_ids}})
        await record_admin_audit(
            db,
            current_admin,
            action="BULK_DELETE_PRODUCTS",
            target_type="product",
            target_id=",".join(request.product_ids[:10]),
            details={"count": result.deleted_count},
        )
        return {"message": f"Successfully deleted {result.deleted_count} products"}

    if request.action == "discount":
        if request.discount_percentage is None:
            raise HTTPException(status_code=400, detail="discount_percentage is required for discount action")

        result = await db["products"].update_many(
            {"id": {"$in": request.product_ids}},
            {"$set": {"discount_percentage": request.discount_percentage}},
        )
        await record_admin_audit(
            db,
            current_admin,
            action="BULK_DISCOUNT_PRODUCTS",
            target_type="product",
            target_id=",".join(request.product_ids[:10]),
            details={"discount_percentage": request.discount_percentage, "count": result.modified_count},
        )
        return {"message": f"Successfully applied discount to {result.modified_count} products"}

    raise HTTPException(status_code=400, detail="Invalid action")


# ─── Experts & Consultations Administration ──────────────────────────────────

class ExpertCreateByAdmin(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(..., min_length=6)
    languages: str = "English, Hindi, Kannada"
    title: str = "Senior Agronomy Specialist"
    fee_per_consultation: float = 0.0
    specializations: List[str] = ["Crop Pathology", "Soil Science"]
    is_verified: bool = True


class ExpertVerifyUpdate(BaseModel):
    is_verified: bool


class ConsultationStatusUpdate(BaseModel):
    status: str


@router.get("/experts")
async def get_admin_experts(
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Lists real registered agronomy experts (never injects synthetic profiles)."""
    experts = await db["users"].find(
        {"role": {"$in": ["AGRONOMY_EXPERT", "EXPERT", "agronomy_expert", "expert"]}}
    ).to_list(length=500)

    reviews = await _safe_find_list(db["reviews"], limit=1000)
    review_ratings: Dict[str, List[float]] = {}
    for rev in reviews:
        eid = str(rev.get("expert_id") or "")
        if eid and rev.get("rating") is not None:
            review_ratings.setdefault(eid, []).append(float(rev["rating"]))

    results = []
    for e in experts:
        normalized = _serialize_admin_user(e)
        profile = normalized.get("expert_profile") or {}
        ratings = review_ratings.get(normalized["id"], [])
        avg_rating = round(sum(ratings) / len(ratings), 1) if ratings else 0.0
        results.append(
            {
                **normalized,
                "title": profile.get("title") or "Agronomy Expert",
                "price": float(profile.get("fee_per_consultation") or 0.0),
                "lang": normalized.get("languages") or "English",
                "is_available": bool(profile.get("is_available", True)),
                "rating": avg_rating,
                "review_count": len(ratings),
            }
        )
    return results



@router.post("/experts")
async def create_admin_expert(
    payload: ExpertCreateByAdmin,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin registers a verified AGRONOMY_EXPERT account."""
    normalized_email = payload.email.strip().lower()
    existing = await db["users"].find_one({"email": normalized_email})
    if existing:
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    new_user = MongoUser(
        name=payload.name.strip(),
        email=normalized_email,
        role=UserRole.AGRONOMY_EXPERT,
        languages=payload.languages,
        is_onboarded=True,
        password_hash=get_password_hash(payload.password),
        created_at=datetime.now(timezone.utc),
    )
    user_doc = new_user.model_dump()
    user_doc["is_verified"] = payload.is_verified
    user_doc["expert_verified"] = payload.is_verified
    user_doc["expert_profile"] = {
        "title": payload.title,
        "fee_per_consultation": float(payload.fee_per_consultation or 0.0),
        "specializations": payload.specializations,
        "is_available": True,
    }
    await db["users"].insert_one(user_doc)
    await record_admin_audit(
        db,
        current_admin,
        action="CREATE_EXPERT",
        target_type="user",
        target_id=user_doc["id"],
        details={"name": payload.name, "email": normalized_email, "is_verified": payload.is_verified},
    )
    serialized = _serialize_admin_user(user_doc)
    return {
        **serialized,
        "title": payload.title,
        "price": float(payload.fee_per_consultation or 0.0),
        "lang": payload.languages,
        "rating": 0.0,
    }


@router.patch("/experts/{expert_id}/verify")
async def verify_admin_expert(
    expert_id: str,
    payload: ExpertVerifyUpdate,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin verifies or unverifies an agronomy expert."""
    expert = await _find_doc_by_id(db["users"], expert_id)
    if not expert:
        raise HTTPException(status_code=404, detail="Expert not found")

    await db["users"].update_one(
        _build_id_filter(expert_id),
        {"$set": {"is_verified": payload.is_verified, "expert_verified": payload.is_verified}},
    )
    await record_admin_audit(
        db,
        current_admin,
        action="VERIFY_EXPERT" if payload.is_verified else "UNVERIFY_EXPERT",
        target_type="user",
        target_id=str(expert.get("id") or expert_id),
        details={"is_verified": payload.is_verified},
    )
    return {"id": str(expert.get("id") or expert_id), "is_verified": payload.is_verified}


@router.get("/consultations")
async def get_admin_consultations(
    status: Optional[str] = None,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Lists all platform consultation calls and scheduled appointments."""
    calls = await _safe_find_list(db["active_calls"], limit=300)
    legacy = await _safe_find_list(db["consultations"], limit=300)
    combined = []
    seen_ids = set()

    for row in calls + legacy:
        cid = str(row.get("id") or row.get("_id") or "")
        if not cid or cid in seen_ids:
            continue
        seen_ids.add(cid)
        item = {k: row.get(k) for k in ("farmer_id", "expert_id", "farmer_name", "expert_name", "status",
            "call_type", "created_at", "scheduled_time", "accepted_at", "connected_at", "completed_at")}
        item["id"] = cid
        combined.append(item)

    combined.sort(key=lambda x: str(x.get("created_at") or x.get("scheduled_at") or ""), reverse=True)
    if isinstance(status, str) and status.lower() != "all":
        combined = [c for c in combined if str(c.get("status", "")).lower() == status.lower()]
    return combined


@router.patch("/consultations/{call_id}/status")
async def update_admin_consultation_status(
    call_id: str,
    payload: ConsultationStatusUpdate,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin updates a consultation call or appointment status."""
    allowed = {"pending", "active", "accepted", "completed", "cancelled", "scheduled"}
    target_status = payload.status.strip().lower()
    if target_status not in allowed:
        raise HTTPException(status_code=400, detail=f"Invalid consultation status. Allowed: {sorted(allowed)}")

    found = await _find_doc_by_id(db["active_calls"], call_id)
    target_col = db["active_calls"]
    if not found:
        found = await _find_doc_by_id(db["consultations"], call_id)
        target_col = db["consultations"]
    if not found:
        raise HTTPException(status_code=404, detail="Consultation record not found")

    if target_status != "cancelled" or found.get("status") in ("completed", "cancelled", "declined", "missed"):
        raise HTTPException(409, "Admins may cancel open consultations, not fabricate or change finalized outcomes")
    guard = {"$and": [_build_id_filter(call_id), {"status": found.get("status")}]}
    changed = await target_col.update_one(guard, {"$set": {"status": "cancelled",
        "updated_at": datetime.now(timezone.utc), "live_farmer_id": None, "live_expert_id": None, "slot_reserved": False}})
    if not changed.matched_count:
        raise HTTPException(409, "Consultation changed. Refresh and retry.")
    await record_admin_audit(
        db,
        current_admin,
        action="UPDATE_CONSULTATION_STATUS",
        target_type="consultation",
        target_id=call_id,
        details={"previous_status": found.get("status"), "new_status": target_status},
    )
    return {"id": call_id, "status": target_status}


# ─── Global Inventory & Logs Administration ──────────────────────────────────

@router.get("/inventory")
async def get_admin_global_inventory(
    search: Optional[str] = None,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin view across all warehouse inventory items."""
    items = await db["warehouse_items"].find().to_list(length=500)
    results = []
    for item in items:
        stock = int(item.get("current_stock") or 0)
        threshold = int(item.get("reorder_threshold") or 10)
        row = {
            "id": str(item.get("id") or item.get("_id") or ""),
            "user_id": item.get("user_id"),
            "name": item.get("product_name") or item.get("name") or "Item",
            "category": item.get("category") or "General",
            "stock": stock,
            "threshold": threshold,
            "zone": item.get("warehouse_zone") or "Default",
            "status": "Low Stock" if stock <= threshold else "In Stock",
            "price_per_unit": float(item.get("price_per_unit") or 0.0),
        }
        results.append(row)

    if search and search.strip():
        q = search.strip().lower()
        results = [
            r for r in results
            if q in r["name"].lower() or q in r["category"].lower() or q in r["zone"].lower()
        ]
    return results



@router.get("/inventory/logs")
async def get_admin_inventory_logs(
    action: Optional[str] = None,
    limit: int = 200,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Lists platform-wide warehouse stock movements and order sale deductions."""
    capped = max(1, min(int(limit) if isinstance(limit, int) else 200, 500))
    query: Dict[str, Any] = {}
    if isinstance(action, str) and action.upper() != "ALL":
        query["action"] = action.upper()

    logs = await db["inventory_logs"].find(query).sort("timestamp", -1).limit(capped).to_list(length=capped)
    for row in logs:
        if "_id" in row:
            row["_id"] = str(row["_id"])
        if isinstance(row.get("timestamp"), datetime):
            row["timestamp"] = row["timestamp"].isoformat()
    return logs


# ─── FPO / B2B Inquiries Administration ──────────────────────────────────────

class B2BInquiryStatusUpdate(BaseModel):
    status: str


@router.get("/b2b-inquiries")
async def get_admin_b2b_inquiries(
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Lists FPO and institutional B2B buyer inquiries."""
    rows = await _safe_find_list(db["b2b_inquiries"], limit=200)
    for r in rows:
        if "_id" in r:
            r["_id"] = str(r["_id"])
    rows.sort(key=lambda x: str(x.get("created_at") or ""), reverse=True)
    return rows


@router.patch("/b2b-inquiries/{inquiry_id}")
async def update_b2b_inquiry_status(
    inquiry_id: str,
    payload: B2BInquiryStatusUpdate,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Moderates FPO / B2B inquiry status."""
    inq = await _find_doc_by_id(db["b2b_inquiries"], inquiry_id)
    if not inq:
        raise HTTPException(status_code=404, detail="B2B inquiry not found")

    new_status = payload.status.strip().lower()
    await db["b2b_inquiries"].update_one(
        _build_id_filter(inquiry_id),
        {"$set": {"status": new_status, "updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    await record_admin_audit(
        db,
        current_admin,
        action="UPDATE_B2B_INQUIRY",
        target_type="b2b_inquiry",
        target_id=str(inq.get("id") or inquiry_id),
        details={"previous_status": inq.get("status"), "new_status": new_status},
    )
    return {"id": str(inq.get("id") or inquiry_id), "status": new_status}


# ─── Orders & Payments Administration ────────────────────────────────────────

class OrderStatusUpdate(BaseModel):
    status: str


@router.get("/orders")
async def get_admin_orders(
    status: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 500,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Lists all platform orders and payments enriched with buyer details."""
    capped = max(1, min(int(limit) if isinstance(limit, int) else 500, 1000))
    orders = await db["orders"].find().sort("created_at", -1).limit(capped).to_list(length=capped)
    users = await _safe_find_list(db["users"], limit=1000)
    user_map = {str(u.get("id") or u.get("_id")): u for u in users}

    results = []
    for o in orders:
        row = dict(o)
        if "_id" in row:
            row["_id"] = str(row["_id"])
        row["id"] = str(row.get("id") or row.get("_id") or "")
        if isinstance(row.get("created_at"), datetime):
            row["created_at"] = row["created_at"].isoformat()
        buyer = user_map.get(str(row.get("user_id") or ""))
        row["user_name"] = buyer.get("name") if buyer else "Customer"
        row["user_email"] = buyer.get("email") if buyer else ""
        row["total_amount"] = float(row.get("total_amount") or 0.0)
        results.append(row)

    if isinstance(status, str) and status.lower() != "all":
        results = [r for r in results if str(r.get("status") or "").lower() == status.lower()]
    if isinstance(search, str) and search.strip():
        q = search.strip().lower()
        results = [
            r
            for r in results
            if q in str(r.get("order_ref") or "").lower()
            or q in str(r.get("user_name") or "").lower()
            or q in str(r.get("user_email") or "").lower()
            or q in str(r.get("razorpay_payment_id") or "").lower()
        ]
    return results



@router.patch("/orders/{order_ref}/status")
async def update_admin_order_status(
    order_ref: str,
    payload: OrderStatusUpdate,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Updates order status, syncs shipment status, and creates an audit log entry."""
    allowed = {"pending", "processing", "shipped", "delivered", "completed", "cancelled"}
    new_status = payload.status.strip().lower()
    if new_status not in allowed:
        raise HTTPException(status_code=400, detail=f"Invalid status. Allowed: {sorted(allowed)}")

    order = await db["orders"].find_one({"order_ref": order_ref})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    prev_status = order.get("status")
    now = datetime.now(timezone.utc)
    await db["orders"].update_one(
        {"order_ref": order_ref},
        {"$set": {"status": new_status, "updated_at": now.isoformat()}},
    )
    shipment_status_map = {
        "pending": ("Order Placed", "Pending"),
        "processing": ("Processing", "Processing"),
        "shipped": ("Out for Delivery", "In Transit"),
        "delivered": ("Delivered", "Delivered"),
        "completed": ("Delivered", "Completed"),
        "cancelled": ("Cancelled", "Cancelled"),
    }
    if new_status in shipment_status_map:
        del_status, ship_legacy_status = shipment_status_map[new_status]
        await db["orders"].update_one(
            {"order_ref": order_ref},
            {"$set": {"delivery_status": del_status, "updated_at": now.isoformat()}},
        )
        try:
            await db["shipments"].update_one(
                {"order_id": order.get("id")},
                {"$set": {"delivery_status": del_status, "status": ship_legacy_status, "updated_at": now}},
            )
            await db["delivery_status_history"].insert_one({
                "id": str(uuid.uuid4()),
                "order_id": str(order.get("id") or order_ref),
                "order_ref": order_ref,
                "from_status": str(order.get("delivery_status") or prev_status or "Order Placed"),
                "to_status": del_status,
                "actor_id": str(current_admin.id),
                "actor_role": _normalize_role_value(current_admin.role),
                "reason": "Admin order status update",
                "timestamp": now,
            })
        except Exception:
            pass

    await record_admin_audit(
        db,
        current_admin,
        action="UPDATE_ORDER_STATUS",
        target_type="order",
        target_id=order_ref,
        details={"previous_status": prev_status, "new_status": new_status},
    )
    return {"order_ref": order_ref, "status": new_status}


class OrderRefundRequest(BaseModel):
    reason: Optional[str] = "Admin processed refund"


@router.post("/orders/{order_ref}/refund")
async def admin_refund_order(
    order_ref: str,
    payload: OrderRefundRequest,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Initiates and audits a marketplace order refund. Never simulates Razorpay API refund success."""
    order = await db["orders"].find_one({"order_ref": order_ref})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if order.get("status") == "refunded" or str(order.get("payment_status") or "").lower() == "refunded":
        raise HTTPException(status_code=400, detail="Order is already refunded")

    total_paid = round(float(order.get("total_amount") or 0.0), 2)
    already_refunded = round(float(order.get("refunded_amount") or 0.0), 2)
    refundable_remaining = round(max(0.0, total_paid - already_refunded), 2)
    if total_paid > 0 and refundable_remaining <= 0:
        raise HTTPException(status_code=400, detail="Order has already been refunded in full.")

    payment_method = str(order.get("payment_method", "")).lower()
    razorpay_payment_id = order.get("razorpay_payment_id")

    if payment_method == "cod" or not razorpay_payment_id:
        new_status = "refunded_manual_pending" if payment_method != "cod" else "cancelled_cod"
        gateway_note = "Recorded in ledger; settle manually outside automated Razorpay API."
    elif not settings.RAZORPAY_KEY_ID or not settings.RAZORPAY_KEY_SECRET:
        raise HTTPException(
            status_code=503,
            detail="Razorpay API credentials are required to trigger an automated gateway refund.",
        )
    else:
        import razorpay

        client = razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))
        refund_payload: Dict[str, Any] = {"notes": {"reason": payload.reason or "Admin refund"}}
        if refundable_remaining > 0:
            refund_payload["amount"] = int(round(refundable_remaining * 100))
        refund_resp = client.payment.refund(razorpay_payment_id, refund_payload)
        new_status = "refunded"
        gateway_note = f"Razorpay refund ID: {refund_resp.get('id', 'created')}"

    await db["orders"].update_one(
        {"order_ref": order_ref},
        {
            "$set": {
                "status": new_status,
                "payment_status": "refunded" if new_status == "refunded" else order.get("payment_status"),
                "refunded_amount": round(already_refunded + refundable_remaining, 2) if new_status == "refunded" else already_refunded,
                "refund_reason": payload.reason,
                "refund_updated_at": datetime.now(timezone.utc).isoformat(),
            }
        },
    )
    await record_admin_audit(
        db,
        current_admin,
        action="ORDER_REFUND",
        target_type="order",
        target_id=order_ref,
        details={"status": new_status, "reason": payload.reason},
    )
    return {"order_ref": order_ref, "status": new_status, "detail": gateway_note}


# ─── AI Health, Analytics, Subscriptions, Errors & Settings ──────────────────

@router.get("/ai-health")
async def get_ai_health(current_admin: UserResponse = Depends(get_current_admin)):
    """Returns AI model health, active cooldowns, fallbacks, and diagnostics without leaking secrets."""
    from app.services.gemini_service import model_health_tracker

    return {
        "status": "ok",
        "primaryModel": settings.GEMINI_PRIMARY_MODEL,
        "fallbackModels": settings.get_gemini_fallback_models(),
        "configuredModelChain": settings.get_gemini_model_chain(),
        "diagnostics": model_health_tracker.get_diagnostics(),
    }


@router.post("/ai-health/reset")
async def reset_ai_health(
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin resets AI model health tracker and clears cooldown states."""
    from app.services.gemini_service import model_health_tracker

    model_health_tracker.reset_all()
    await record_admin_audit(
        db,
        current_admin,
        action="RESET_AI_HEALTH",
        target_type="ai_service",
        target_id="gemini_model_chain",
    )
    return {"message": "AI health tracker state reset successfully"}


class AdminTestEmailPayload(BaseModel):
    recipient_email: Optional[EmailStr] = None


@router.get("/email-health")
async def get_admin_email_health(
    current_admin: UserResponse = Depends(get_current_admin),
):
    """Returns configured transactional email provider health and sanitized event metrics (no secrets)."""
    from app.services.email import get_email_service_status

    return get_email_service_status()


@router.post("/email-health/test")
@limiter.limit("3/minute")
async def send_admin_test_email(
    request: Request,
    payload: AdminTestEmailPayload = AdminTestEmailPayload(),
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Protected admin-only endpoint to verify live transactional email provider submission."""
    from app.services.email import get_email_service_status, send_transactional_email

    target_email = str(payload.recipient_email or current_admin.email or "").strip().lower()
    if not target_email or "@" not in target_email:
        raise HTTPException(status_code=400, detail="A valid target email address is required.")

    req_id = getattr(request.state, "request_id", None) or str(uuid.uuid4())
    result = await send_transactional_email(
        to_email=target_email,
        subject="Dr Agri AI — Admin Transactional Email Diagnostic",
        text_body=(
            "This is an authorized Dr Agri AI Admin email delivery test.\n"
            f"Reference ID: {req_id}\n"
            "Provider acceptance confirms API/SMTP transport connectivity."
        ),
        html_body=(
            "<div style='font-family:sans-serif;padding:20px;border:1px solid #e2e8f0;border-radius:12px;'>"
            "<h2 style='color:#096B50;margin-top:0;'>Dr Agri AI — Email Service Diagnostic</h2>"
            "<p>Authorized admin diagnostic test succeeded in reaching the configured email provider.</p>"
            f"<p style='font-size:12px;color:#64748B;'>Reference ID: {req_id}</p></div>"
        ),
        ref_tag="admin_diagnostic",
        request_id=req_id,
    )
    await record_admin_audit(
        db,
        current_admin,
        action="TEST_EMAIL_SERVICE",
        target_type="email_service",
        target_id=result.get("provider") or "unconfigured",
        details={"sent": bool(result.get("sent")), "request_id": req_id},
    )
    return {
        **result,
        "status": get_email_service_status(),
    }


@router.post("/commodity/sync")
async def trigger_admin_market_sync(
    state: Optional[str] = None,
    crop: Optional[str] = None,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Triggers paginated Agmarknet sync from data.gov.in and logs an admin audit entry."""
    from app.services.forecasting import forecasting_service

    result = await forecasting_service.sync_live_agmarknet_rates(
        state=state,
        commodity=crop,
        limit=1000,
        max_pages=200,
        db=db,
    )
    await record_admin_audit(
        db,
        current_admin,
        action="SYNC_MARKET_DATA",
        target_type="commodity_market",
        target_id="agmarknet",
        details={
            "synced": result.get("synced", 0),
            "pages_fetched": result.get("pages_fetched", 0),
            "status": result.get("status"),
            "live_api_configured": result.get("live_api_configured", False),
        },
    )
    if not result.get("live_api_configured"):
        return {
            **result,
            "config_warning": "DATA_GOV_API_KEY is not configured on the backend. Set DATA_GOV_API_KEY to enable live Agmarknet daily sync.",
        }
    return result


@router.post("/commodity/import-csv")
async def import_market_prices_csv(
    file: UploadFile = File(...),
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Imports and validates a verified historical Agmarknet/APMC CSV dataset into MongoDB."""
    from app.services.forecasting import forecasting_service

    filename = str(file.filename or "")
    if not filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only .csv market datasets are supported.")

    raw_bytes = await file.read()
    if len(raw_bytes) > 15 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="CSV file exceeds 15 MB limit.")

    try:
        csv_text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        csv_text = raw_bytes.decode("latin-1", errors="ignore")

    result = await forecasting_service.import_verified_csv(
        csv_text,
        source_label=f"Verified Historical CSV ({filename})",
        db=db,
    )
    if result.get("imported", 0) == 0:
        raise HTTPException(
            status_code=400,
            detail=(result.get("errors") or ["No valid commodity records found in CSV."])[0],
        )

    await record_admin_audit(
        db,
        current_admin,
        action="IMPORT_MARKET_CSV",
        target_type="commodity_market",
        target_id=filename,
        details={"imported": result.get("imported"), "skipped": result.get("skipped")},
    )
    return result


@router.get("/audit-logs")
async def get_admin_audit_logs(
    limit: int = 100,
    action: Optional[str] = None,
    target_type: Optional[str] = None,
    search: Optional[str] = None,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Lists recent immutable administrative actions with actor, target, and timestamp."""
    capped = max(1, min(int(limit) if isinstance(limit, int) else 100, 500))
    query: Dict[str, Any] = {}
    if isinstance(action, str) and action.upper() != "ALL":
        query["action"] = action.upper()
    if isinstance(target_type, str) and target_type.lower() != "all":
        query["target_type"] = target_type

    logs = await db["audit_logs"].find(query).sort("timestamp", -1).limit(capped).to_list(length=capped)
    for row in logs:
        if "_id" in row:
            row["_id"] = str(row["_id"])
        if isinstance(row.get("timestamp"), datetime):
            row["timestamp"] = row["timestamp"].isoformat()

    if isinstance(search, str) and search.strip():
        q = search.strip().lower()
        logs = [
            row
            for row in logs
            if q in str(row.get("action") or "").lower()
            or q in str(row.get("target_type") or "").lower()
            or q in str(row.get("target_id") or "").lower()
            or q in str(row.get("admin_name") or "").lower()
            or q in str(row.get("admin_email") or "").lower()
        ]
    return logs


def _parse_iso_dt(val: Any) -> Optional[datetime]:
    if isinstance(val, datetime):
        return val if val.tzinfo else val.replace(tzinfo=timezone.utc)
    if isinstance(val, str) and val.strip():
        try:
            dt = datetime.fromisoformat(val.strip().replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except Exception:
            if len(val) >= 10:
                try:
                    return datetime.fromisoformat(val[:10]).replace(tzinfo=timezone.utc)
                except Exception:
                    return None
    return None


def _in_cutoff(doc: Dict[str, Any], cutoff: Optional[datetime], fields: tuple = ("created_at", "timestamp")) -> bool:
    if cutoff is None:
        return True
    for f in fields:
        dt = _parse_iso_dt(doc.get(f))
        if dt is not None:
            return dt >= cutoff
    return False


@router.get("/analytics")
async def get_admin_analytics(
    days: Optional[int] = Query(default=None, ge=1, le=3650),
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Aggregates real database metrics across users, scans, consultations, orders, subscriptions, ads, AI usage, and support."""
    days_val = days if isinstance(days, int) else None
    cutoff = datetime.now(timezone.utc) - timedelta(days=days_val) if days_val else None

    all_users = await _safe_find_list(db["users"], limit=1000)
    scoped_users = [u for u in all_users if _in_cutoff(u, cutoff, ("created_at",))] if cutoff else all_users
    total_users = len(scoped_users) if (cutoff or len(all_users) > 0) else await _safe_count(db["users"], {})
    active_farmers = sum(
        1 for u in scoped_users
        if _normalize_role_value(u.get("role", "FARMER")) == "FARMER" and u.get("is_active") is not False
    )
    verified_experts = sum(
        1 for u in scoped_users
        if _normalize_role_value(u.get("role", "")) == "AGRONOMY_EXPERT"
        and u.get("is_active") is not False
        and u.get("is_verified") is not False
    )
    active_premium_users = await _safe_count(db["users"], {"tier": "pro"})
    active_subscriptions = await _safe_count(db["subscriptions"], {"status": "active"})
    if active_subscriptions == 0 and active_premium_users > 0:
        active_subscriptions = active_premium_users

    all_scans = await _safe_find_list(db["disease_reports"], limit=1000)
    scoped_scans = [s for s in all_scans if _in_cutoff(s, cutoff, ("created_at",))] if cutoff else all_scans
    total_scans = len(scoped_scans) if (cutoff or len(all_scans) > 0) else await _safe_count(db["disease_reports"], {})
    uncertain_scans = sum(1 for s in scoped_scans if s.get("is_uncertain") is True)
    consultations_total = await _safe_count(db["consultations"], {})
    active_calls_count = await _safe_count(db["active_calls"], {})
    products_total = await _safe_count(db["products"], {})
    pending_ads = await _safe_count(db["ads"], {"status": "pending"})
    active_ads = await _safe_count(db["ads"], {"status": {"$in": ["approved", "active"]}})
    open_tickets = await _safe_count(db["tickets"], {"status": {"$nin": ["RESOLVED", "CLOSED"]}})
    error_logs_count = await _safe_count(db["error_logs"], {})
    b2b_inquiries = await _safe_count(db["b2b_inquiries"], {})
    ai_feedback_count = await _safe_count(db["ai_feedback"], {})

    all_orders = await _safe_find_list(db["orders"], limit=1000)
    orders = [o for o in all_orders if _in_cutoff(o, cutoff, ("created_at",))] if cutoff else all_orders
    orders_total = len(orders)

    gmv_inr = 0.0
    collected_inr = 0.0
    pending_payments_inr = 0.0
    refunds_inr = 0.0
    subscription_revenue_inr = 0.0
    marketplace_revenue_inr = 0.0

    for o in orders:
        amt = float(o.get("total_amount") or 0.0)
        st_l = str(o.get("status") or "").lower()
        p_st_l = str(o.get("payment_status") or "").lower()
        pm_l = str(o.get("payment_method") or "").lower()
        items_list = o.get("items") or []
        is_sub = str(o.get("order_type") or "").lower() == "subscription" or (
            bool(items_list) and all(str(it.get("id") or "").startswith("sub_") for it in items_list)
        )

        if st_l in {"cancelled", "cancelled_cod"}:
            continue
        if st_l in {"refunded", "refund_pending"} or p_st_l in {"refunded", "refund_pending"}:
            refunds_inr += amt
            continue

        gmv_inr += amt
        is_paid = (
            p_st_l in {"paid", "cod_collected"}
            or bool(o.get("razorpay_payment_id"))
            or (pm_l != "cod" and st_l == "completed")
        )
        if is_paid:
            collected_inr += amt
            if is_sub:
                subscription_revenue_inr += amt
            else:
                marketplace_revenue_inr += amt
        else:
            pending_payments_inr += amt

    orders_revenue = round(collected_inr if collected_inr > 0 else gmv_inr, 2)

    user_map = {str(u.get("id") or u.get("_id")): u for u in all_users}

    # Real chart series aggregations built strictly from DB records
    role_counts = Counter(_normalize_role_value(u.get("role", "FARMER")) for u in scoped_users)
    users_by_role = [{"role": k, "count": v} for k, v in role_counts.items()]

    order_status_counts = Counter(str(o.get("status") or "pending").lower() for o in orders)
    orders_by_status = [{"status": k, "count": v} for k, v in order_status_counts.items()]

    disease_counts = Counter(
        str(s.get("disease_name") or s.get("disease") or "Unspecified").replace("___", " ").strip()
        for s in scoped_scans
    )
    scans_by_disease = [{"name": k, "count": v} for k, v in disease_counts.most_common(6)]

    rev_by_day: Dict[str, float] = {}
    for o in orders:
        if str(o.get("status", "")).lower() in {"cancelled", "cancelled_cod", "refunded"}:
            continue
        dt = _parse_iso_dt(o.get("created_at"))
        if dt:
            day_label = dt.strftime("%Y-%m-%d")
            rev_by_day[day_label] = round(rev_by_day.get(day_label, 0.0) + float(o.get("total_amount") or 0.0), 2)
    chart_limit = min(max(days_val or 14, 7), 90)
    revenue_by_day = [{"date": d, "revenue": rev_by_day[d]} for d in sorted(rev_by_day.keys())[-chart_limit:]]

    signups_by_day: Dict[str, int] = {}
    for u in scoped_users:
        dt = _parse_iso_dt(u.get("created_at"))
        if dt:
            day_label = dt.strftime("%Y-%m-%d")
            signups_by_day[day_label] = signups_by_day.get(day_label, 0) + 1
    user_growth_by_day = [{"date": d, "users": signups_by_day[d]} for d in sorted(signups_by_day.keys())[-chart_limit:]]

    # Recent orders (latest 8 from filtered set)
    def _sort_dt(doc: Dict[str, Any]) -> str:
        dt = _parse_iso_dt(doc.get("created_at"))
        return dt.isoformat() if dt else ""

    sorted_orders = sorted(orders, key=_sort_dt, reverse=True)[:8]
    recent_orders: List[Dict[str, Any]] = []
    for o in sorted_orders:
        u = user_map.get(str(o.get("user_id") or ""))
        dt = _parse_iso_dt(o.get("created_at"))
        recent_orders.append({
            "id": str(o.get("id") or o.get("_id") or ""),
            "order_ref": o.get("order_ref") or str(o.get("id") or ""),
            "buyer_name": (u or {}).get("name") or o.get("buyer_name") or "Customer",
            "buyer_email": (u or {}).get("email") or "",
            "total_amount": round(float(o.get("total_amount") or 0.0), 2),
            "status": o.get("status") or "pending",
            "payment_method": o.get("payment_method") or "online",
            "created_at": dt.isoformat() if dt else None,
        })

    # Pending approvals aggregated strictly from real DB collections
    pending_approvals: List[Dict[str, Any]] = []
    for u in all_users:
        norm_role = _normalize_role_value(u.get("role", ""))
        if norm_role == "AGRONOMY_EXPERT" and u.get("is_verified") is False:
            pending_approvals.append({
                "type": "expert_verification",
                "id": str(u.get("id") or u.get("_id") or ""),
                "title": f"Expert verification: {u.get('name') or u.get('email')}",
                "subtitle": u.get("email") or "Agronomy Specialist",
                "tab": "experts",
                "created_at": _sort_dt(u),
            })

    pending_ad_docs = await _safe_find_list(db["ads"], limit=50)
    for ad in pending_ad_docs:
        if str(ad.get("status") or "").lower() == "pending":
            pending_approvals.append({
                "type": "ad_approval",
                "id": str(ad.get("id") or ad.get("_id") or ""),
                "title": f"Ad review: {ad.get('title') or 'Sponsored Listing'}",
                "subtitle": ad.get("sponsor_name") or ad.get("category") or "Advertisement",
                "tab": "ads",
                "created_at": _sort_dt(ad),
            })

    ticket_docs = await _safe_find_list(db["tickets"], limit=50)
    for tk in ticket_docs:
        if str(tk.get("status") or "").upper() not in {"RESOLVED", "CLOSED"}:
            pending_approvals.append({
                "type": "support_ticket",
                "id": str(tk.get("id") or tk.get("_id") or ""),
                "title": f"Ticket: {tk.get('subject') or tk.get('title') or 'Support Request'}",
                "subtitle": tk.get("priority") or tk.get("status") or "OPEN",
                "tab": "tickets",
                "created_at": _sort_dt(tk),
            })

    audit_docs = await _safe_find_list(db["audit_logs"], limit=8)
    recent_activities: List[Dict[str, Any]] = []
    for log in sorted(audit_docs, key=lambda d: str(d.get("created_at") or d.get("timestamp") or ""), reverse=True)[:8]:
        recent_activities.append({
            "id": str(log.get("id") or log.get("_id") or ""),
            "action": log.get("action") or "ADMIN_ACTION",
            "target_type": log.get("target_type") or "system",
            "target_id": log.get("target_id") or "",
            "admin_email": log.get("admin_email") or "admin",
            "created_at": log.get("created_at") or log.get("timestamp"),
        })

    from app.services.gemini_service import model_health_tracker
    from app.services.forecasting import forecasting_service

    diagnostics = model_health_tracker.get_diagnostics() or {}
    models_diag = diagnostics.get("models") or {}
    runtime_requests = sum(int(m.get("total_requests", 0)) for m in models_diag.values() if isinstance(m, dict))
    runtime_successes = sum(int(m.get("total_successes", 0)) for m in models_diag.values() if isinstance(m, dict))

    data_gov_configured = bool((getattr(settings, "DATA_GOV_API_KEY", None) or "").strip())
    agmarknet_monitoring = {
        "data_gov_api_configured": data_gov_configured,
        "resource_id": getattr(settings, "DATA_GOV_AGMARKNET_RESOURCE_ID", "9ef84268-d588-465a-a308-a864a43d0070"),
        "status": "idle" if data_gov_configured else "unconfigured",
        "last_sync_attempt_at": None,
        "last_successful_sync_at": None,
        "records_synced": 0,
        "last_error": None,
        "config_warning": (
            None
            if data_gov_configured
            else "Set DATA_GOV_API_KEY on the backend to enable live Agmarknet daily sync."
        ),
        "counts": {},
    }
    try:
        sync_stat = await forecasting_service.get_sync_status(db=db)
        mkt_catalog = await forecasting_service.get_dynamic_catalog(db=db)
        agmarknet_monitoring.update({
            "data_gov_api_configured": sync_stat.get("live_api_configured", data_gov_configured),
            "resource_id": sync_stat.get("resource_id") or agmarknet_monitoring["resource_id"],
            "status": sync_stat.get("status") or agmarknet_monitoring["status"],
            "last_sync_attempt_at": sync_stat.get("last_sync_attempt_at"),
            "last_successful_sync_at": sync_stat.get("last_successful_sync_at"),
            "records_synced": sync_stat.get("records_synced", 0),
            "last_error": sync_stat.get("last_error"),
            "sync_logs": sync_stat.get("sync_logs", []),
            "counts": mkt_catalog.get("counts", {}),
        })
    except Exception:
        pass

    return {
        "days_filter": days_val,
        "total_users": total_users,
        "active_farmers": active_farmers,
        "verified_experts": verified_experts,
        "active_premium_users": active_premium_users,
        "active_subscriptions": active_subscriptions,
        "total_scans": total_scans,
        "uncertain_scans": uncertain_scans,
        "consultations_total": consultations_total + active_calls_count,
        "products_total": products_total,
        "orders_total": orders_total,
        "orders_revenue_inr": orders_revenue,
        "revenue_breakdown": {
            "gross_merchandise_value_inr": round(gmv_inr, 2),
            "collected_payments_inr": round(collected_inr, 2),
            "pending_payments_inr": round(pending_payments_inr, 2),
            "refunds_total_inr": round(refunds_inr, 2),
            "subscription_revenue_inr": round(subscription_revenue_inr, 2),
            "marketplace_revenue_inr": round(marketplace_revenue_inr, 2),
        },
        "pending_ads": pending_ads,
        "active_ads": active_ads,
        "open_tickets": open_tickets,
        "pending_tickets": open_tickets,
        "error_logs_count": error_logs_count,
        "b2b_inquiries": b2b_inquiries,
        "recent_orders": recent_orders,
        "pending_approvals": pending_approvals[:12],
        "recent_activities": recent_activities,
        "system_health": {
            "database": "connected",
            "ai_runtime_requests": runtime_requests,
            "ai_runtime_successes": runtime_successes,
            "error_logs_count": error_logs_count,
            "gemini_configured": bool(settings.GEMINI_API_KEY),
            "data_gov_api_configured": data_gov_configured,
        },
        "agmarknet_monitoring": agmarknet_monitoring,
        "ai_api_usage": {
            "total_persisted_scans": total_scans,
            "uncertain_scans": uncertain_scans,
            "ai_feedback_entries": ai_feedback_count,
            "runtime_model_requests": runtime_requests,
            "runtime_model_successes": runtime_successes,
        },
        "ai_diagnostics": diagnostics,
        "charts": {
            "users_by_role": users_by_role,
            "orders_by_status": orders_by_status,
            "scans_by_disease": scans_by_disease,
            "revenue_by_day": revenue_by_day,
            "user_growth_by_day": user_growth_by_day,
        },
    }


class SubscriptionAdminUpdate(BaseModel):
    status: Optional[str] = None
    extend_days: Optional[int] = Field(default=None, ge=1, le=3650)


@router.get("/subscriptions")
async def get_admin_subscriptions(
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Returns subscription records and upcoming expiry status calculated from real database records."""
    subs = await db["subscriptions"].find().sort("created_at", -1).limit(200).to_list(length=200)
    users = await _safe_find_list(db["users"], limit=1000)
    user_map = {str(u.get("id") or u.get("_id")): u for u in users}

    now = datetime.now(timezone.utc)
    expiring_threshold = now + timedelta(days=7)
    expiring_soon_count = 0
    results = []
    for sub in subs:
        row = dict(sub)
        if "_id" in row:
            row["_id"] = str(row["_id"])
        row["id"] = str(row.get("id") or row.get("_id") or "")
        u = user_map.get(str(row.get("user_id") or ""))
        if u and not row.get("user_email"):
            row["user_email"] = u.get("email")
        if u and not row.get("user_name"):
            row["user_name"] = u.get("name")

        end_dt = row.get("end_date")
        if isinstance(end_dt, str):
            try:
                end_dt = datetime.fromisoformat(end_dt.replace("Z", "+00:00"))
            except Exception:
                end_dt = None
        if isinstance(end_dt, datetime) and end_dt.tzinfo is None:
            end_dt = end_dt.replace(tzinfo=timezone.utc)
        expiring_soon = bool(
            isinstance(end_dt, datetime)
            and row.get("status") in ("active", "cancelled")
            and now < end_dt <= expiring_threshold
        )
        if expiring_soon:
            expiring_soon_count += 1
        row["expiring_soon"] = expiring_soon
        if isinstance(row.get("end_date"), datetime):
            row["end_date"] = row["end_date"].isoformat()
        if isinstance(row.get("start_date"), datetime):
            row["start_date"] = row["start_date"].isoformat()
        results.append(row)

    return {
        "total": len(results),
        "expiring_soon_count": expiring_soon_count,
        "subscriptions": results,
    }


@router.patch("/subscriptions/{sub_id}")
async def update_admin_subscription(
    sub_id: str,
    payload: SubscriptionAdminUpdate,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Admin updates subscription status or extends active duration with audit trail."""
    sub = await _find_doc_by_id(db["subscriptions"], sub_id)
    if not sub:
        raise HTTPException(status_code=404, detail="Subscription record not found")

    update_fields: Dict[str, Any] = {}
    if payload.status:
        norm_status = payload.status.strip().lower()
        if norm_status not in {"active", "cancelled", "expired"}:
            raise HTTPException(status_code=400, detail="Invalid subscription status.")
        update_fields["status"] = norm_status

    if payload.extend_days:
        now = datetime.now(timezone.utc)
        current_end = sub.get("end_date")
        if isinstance(current_end, str):
            try:
                current_end = datetime.fromisoformat(current_end.replace("Z", "+00:00"))
            except Exception:
                current_end = now
        if not isinstance(current_end, datetime):
            current_end = now
        if current_end.tzinfo is None:
            current_end = current_end.replace(tzinfo=timezone.utc)
        base_dt = max(now, current_end)
        update_fields["end_date"] = base_dt + timedelta(days=payload.extend_days)

    if not update_fields:
        return {"message": "Nothing to update"}

    update_fields["updated_at"] = datetime.now(timezone.utc)
    await db["subscriptions"].update_one(_build_id_filter(sub_id), {"$set": update_fields})

    user_id = str(sub.get("user_id") or "")
    if user_id and "status" in update_fields:
        new_tier = "pro" if update_fields["status"] == "active" else "basic"
        await db["users"].update_one(_build_id_filter(user_id), {"$set": {"tier": new_tier}})

    await record_admin_audit(
        db,
        current_admin,
        action="UPDATE_SUBSCRIPTION",
        target_type="subscription",
        target_id=str(sub.get("id") or sub_id),
        details={"previous_status": sub.get("status"), **{k: str(v) for k, v in update_fields.items()}},
    )
    return {"id": str(sub.get("id") or sub_id), **{k: (v.isoformat() if isinstance(v, datetime) else v) for k, v in update_fields.items()}}


def _redact_sensitive_payload(val: Any) -> Any:
    """Scrub API keys, bearer tokens, Razorpay keys, and DB URIs before returning error logs."""
    import re
    if isinstance(val, dict):
        cleaned = {}
        for k, v in val.items():
            kl = str(k).lower()
            if any(tok in kl for tok in ("password", "secret", "token", "api_key", "authorization", "auth_header")):
                cleaned[k] = "[REDACTED]"
            else:
                cleaned[k] = _redact_sensitive_payload(v)
        return cleaned
    if isinstance(val, list):
        return [_redact_sensitive_payload(x) for x in val]
    if isinstance(val, str):
        s = re.sub(r"AIza[0-9A-Za-z\-_]{20,}", "[REDACTED_GOOGLE_KEY]", val)
        s = re.sub(r"rzp_(live|test)_[0-9A-Za-z]{8,}", "[REDACTED_RAZORPAY_KEY]", s)
        s = re.sub(r"mongodb(\+srv)?://[^\s\"']+", "[REDACTED_MONGO_URI]", s)
        s = re.sub(r"(Bearer\s+)[A-Za-z0-9\._\-]{16,}", r"\1[REDACTED_TOKEN]", s, flags=re.IGNORECASE)
        return s
    return val


@router.get("/error-logs")
async def get_admin_error_logs(
    limit: int = 100,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Lists persisted backend error events captured by error monitoring with secret redaction."""
    capped = max(1, min(int(limit) if isinstance(limit, int) else 100, 300))
    logs = await db["error_logs"].find().sort("timestamp", -1).limit(capped).to_list(length=capped)
    sanitized = []
    for item in logs:
        if "_id" in item:
            item["_id"] = str(item["_id"])
        sanitized.append(_redact_sensitive_payload(item))
    return sanitized


@router.post("/error-logs/{error_id}/resolve")
async def resolve_error_log(
    error_id: str,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Marks a logged backend incident as acknowledged/resolved and writes audit log."""
    existing = await _find_doc_by_id(db["error_logs"], error_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Error log record not found")

    await db["error_logs"].update_one(
        _build_id_filter(error_id),
        {"$set": {"resolved": True, "resolved_at": datetime.now(timezone.utc).isoformat()}},
    )
    await record_admin_audit(
        db,
        current_admin,
        action="RESOLVE_ERROR_LOG",
        target_type="error_log",
        target_id=error_id,
    )
    return {"id": error_id, "resolved": True}


# ─── System Settings Administration ──────────────────────────────────────────

class PlatformSettingsUpdate(BaseModel):
    site_name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    support_email: Optional[str] = None
    support_phone: Optional[str] = None
    maintenance_mode: Optional[bool] = None
    free_scan_limit: Optional[int] = Field(default=None, ge=1, le=500)
    default_consultation_fee_inr: Optional[float] = Field(default=None, ge=0.0, le=50000.0)
    enable_ai_scan: Optional[bool] = None
    enable_consultations: Optional[bool] = None
    enable_marketplace: Optional[bool] = None
    announcements_banner: Optional[str] = Field(default=None, max_length=300)


@router.get("/settings")
async def get_admin_system_settings(
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Returns persisted platform settings plus non-secret external service readiness."""
    stored = await db["platform_settings"].find_one({"id": "global_platform_settings"})
    merged = {**DEFAULT_PLATFORM_SETTINGS}
    if stored:
        stored_clean = dict(stored)
        stored_clean.pop("_id", None)
        merged.update(stored_clean)

    merged["environment"] = settings.ENVIRONMENT
    merged["integrations"] = {
        "gemini_ai_configured": bool(settings.GEMINI_API_KEY),
        "openweather_configured": bool(settings.OPENWEATHERMAP_API_KEY),
        "razorpay_configured": bool(settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET),
        "cloudinary_configured": bool(settings.CLOUDINARY_CLOUD_NAME and settings.CLOUDINARY_API_KEY),
        "google_oauth_configured": bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET),
        "twilio_sms_configured": bool(settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN),
        "smtp_configured": bool(settings.EMAIL_USER and settings.EMAIL_PASS),
    }
    return merged


@router.put("/settings")
async def update_admin_system_settings(
    payload: PlatformSettingsUpdate,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Updates persisted platform settings in MongoDB and logs an audit entry."""
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No settings fields provided.")

    updates["id"] = "global_platform_settings"
    updates["updated_at"] = datetime.now(timezone.utc).isoformat()
    updates["updated_by"] = getattr(current_admin, "email", str(current_admin.id))

    await db["platform_settings"].update_one(
        {"id": "global_platform_settings"},
        {"$set": updates},
        upsert=True,
    )
    await record_admin_audit(
        db,
        current_admin,
        action="UPDATE_SYSTEM_SETTINGS",
        target_type="platform_settings",
        target_id="global_platform_settings",
        details={"updated_fields": sorted(k for k in updates.keys() if k not in {"id", "updated_at", "updated_by"})},
    )
    return await get_admin_system_settings(current_admin=current_admin, db=db)


# ─── Agriculture Disease Scans, Deliveries & Feedback ────────────────────────

@router.get("/disease-scans")
async def get_admin_disease_scans(
    search: Optional[str] = None,
    severity: Optional[str] = None,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Lists persisted crop disease diagnostic scans across all farmers."""
    scans = await _safe_find_list(db["disease_reports"], limit=300)
    users = await _safe_find_list(db["users"], limit=1000)
    user_map = {str(u.get("id") or u.get("_id")): u for u in users}

    results: List[Dict[str, Any]] = []
    for s in scans:
        row = dict(s)
        if "_id" in row:
            row["_id"] = str(row["_id"])
        row["id"] = str(row.get("id") or row.get("_id") or "")
        u = user_map.get(str(row.get("user_id") or ""))
        row["farmer_name"] = (u or {}).get("name") or row.get("farmer_name") or "Farmer"
        row["farmer_email"] = (u or {}).get("email") or ""
        dt = _parse_iso_dt(row.get("created_at"))
        if dt:
            row["created_at"] = dt.isoformat()
        results.append(row)

    results.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)

    if search and search.strip():
        q = search.strip().lower()
        results = [
            r for r in results
            if q in str(r.get("disease_name") or r.get("disease") or "").lower()
            or q in str(r.get("crop_name") or r.get("crop") or "").lower()
            or q in str(r.get("farmer_name") or "").lower()
            or q in str(r.get("farmer_email") or "").lower()
        ]
    if severity and severity.strip().lower() != "all":
        sev = severity.strip().lower()
        results = [r for r in results if str(r.get("severity") or "").lower() == sev]

    return results



class AssignDeliveryPayload(BaseModel):
    driver_id: str
    status: Optional[str] = None


@router.get("/deliveries")
async def get_admin_deliveries(
    status: Optional[str] = None,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Returns all shipments enriched with order, customer, and assigned delivery partner details."""
    shipments = await _safe_find_list(db["shipments"], limit=500)
    orders = await _safe_find_list(db["orders"], limit=1000)
    users = await _safe_find_list(db["users"], limit=1000)

    order_map = {str(o.get("id") or o.get("_id")): o for o in orders}
    user_map = {str(u.get("id") or u.get("_id")): u for u in users}

    drivers = [
        {
            "id": str(u.get("id") or u.get("_id")),
            "name": u.get("name") or u.get("email"),
            "email": u.get("email"),
            "phone": u.get("phone"),
            "is_active": u.get("is_active") is not False,
        }
        for u in users
        if _normalize_role_value(u.get("role", "")) == "DELIVERY_PARTNER"
    ]

    deliveries: List[Dict[str, Any]] = []
    for sh in shipments:
        order = order_map.get(str(sh.get("order_id") or ""))
        customer = user_map.get(str((order or {}).get("user_id") or ""))
        driver = user_map.get(str(sh.get("driver_id") or ""))
        updated_dt = _parse_iso_dt(sh.get("updated_at") or sh.get("delivered_at"))
        created_dt = _parse_iso_dt((order or {}).get("created_at") or sh.get("assigned_at"))
        deliveries.append({
            "id": str(sh.get("id") or sh.get("_id") or sh.get("order_id") or ""),
            "order_id": str(sh.get("order_id") or ""),
            "order_ref": (order or {}).get("order_ref") or str(sh.get("order_id") or ""),
            "status": sh.get("status") or "Pending",
            "driver_id": sh.get("driver_id"),
            "driver_name": (driver or {}).get("name") or None,
            "customer_name": (customer or {}).get("name") or "Customer",
            "customer_phone": (customer or {}).get("phone"),
            "shipping_address": (order or {}).get("shipping_address") or "",
            "total_amount": round(float((order or {}).get("total_amount") or 0.0), 2),
            "carrier": sh.get("carrier"),
            "tracking_number": sh.get("tracking_number"),
            "issue_reason": sh.get("issue_reason"),
            "issue_notes": sh.get("issue_notes"),
            "created_at": created_dt.isoformat() if created_dt else None,
            "updated_at": updated_dt.isoformat() if updated_dt else None,
        })

    deliveries.sort(key=lambda d: str(d.get("updated_at") or d.get("created_at") or ""), reverse=True)
    if status and status.strip().lower() != "all":
        target = status.strip().lower()
        deliveries = [d for d in deliveries if str(d.get("status") or "").lower() == target]

    return {"deliveries": deliveries, "drivers": drivers}


@router.patch("/deliveries/{order_id}/assign")
async def assign_delivery_driver(
    order_id: str,
    payload: AssignDeliveryPayload,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Assigns a delivery partner to a shipment/order and writes an immutable admin audit entry."""
    driver = await _find_doc_by_id(db["users"], payload.driver_id)
    if not driver or _normalize_role_value(driver.get("role", "")) != "DELIVERY_PARTNER":
        raise HTTPException(status_code=400, detail="Valid DELIVERY_PARTNER account is required.")

    shipment = await db["shipments"].find_one({"$or": [{"order_id": order_id}, {"id": order_id}]})
    if not shipment:
        raise HTTPException(status_code=404, detail="Shipment not found for this order.")

    now_iso = datetime.now(timezone.utc).isoformat()
    updates: Dict[str, Any] = {
        "driver_id": str(driver.get("id") or driver.get("_id")),
        "assigned_at": now_iso,
        "assigned_by": str(current_admin.id),
        "updated_at": datetime.now(timezone.utc),
    }
    if payload.status:
        updates["status"] = payload.status

    await db["shipments"].update_one({"_id": shipment["_id"]}, {"$set": updates})
    await record_admin_audit(
        db,
        current_admin,
        action="ASSIGN_DELIVERY",
        target_type="shipment",
        target_id=str(shipment.get("order_id") or order_id),
        details={"driver_id": updates["driver_id"], "driver_name": driver.get("name"), "status": updates.get("status", shipment.get("status"))},
    )
    return {"message": "Delivery partner assigned", "order_id": shipment.get("order_id"), "driver_id": updates["driver_id"], "driver_name": driver.get("name")}


@router.get("/feedback")
async def get_admin_feedback(
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    """Aggregates real farmer AI scan feedback and consultation ratings from MongoDB."""
    ai_fb = await _safe_find_list(db["ai_feedback"], limit=200)
    consultations = await _safe_find_list(db["consultations"], limit=200)
    users = await _safe_find_list(db["users"], limit=1000)
    user_map = {str(u.get("id") or u.get("_id")): u for u in users}

    items: List[Dict[str, Any]] = []
    for f in ai_fb:
        u = user_map.get(str(f.get("user_id") or ""))
        dt = _parse_iso_dt(f.get("created_at") or f.get("timestamp"))
        items.append({
            "id": str(f.get("id") or f.get("_id") or ""),
            "source": "ai_scan",
            "user_name": (u or {}).get("name") or f.get("user_name") or "Farmer",
            "user_email": (u or {}).get("email") or "",
            "rating": f.get("rating") or (5 if f.get("is_helpful") else 2 if f.get("is_helpful") is False else None),
            "helpful": f.get("is_helpful"),
            "comment": f.get("comment") or f.get("feedback") or f.get("reason") or "",
            "context": f.get("disease_name") or f.get("scan_id") or "Disease Diagnosis",
            "created_at": dt.isoformat() if dt else None,
        })

    for c in consultations:
        if c.get("rating") is not None or c.get("review"):
            u = user_map.get(str(c.get("user_id") or c.get("farmer_id") or ""))
            dt = _parse_iso_dt(c.get("updated_at") or c.get("created_at"))
            items.append({
                "id": str(c.get("id") or c.get("_id") or ""),
                "source": "consultation",
                "user_name": (u or {}).get("name") or c.get("farmer_name") or "Farmer",
                "user_email": (u or {}).get("email") or "",
                "rating": c.get("rating"),
                "helpful": (c.get("rating") or 0) >= 4 if c.get("rating") is not None else None,
                "comment": c.get("review") or c.get("feedback") or "",
                "context": f"Expert Consultation ({c.get('status') or 'Completed'})",
                "created_at": dt.isoformat() if dt else None,
            })

    items.sort(key=lambda x: str(x.get("created_at") or ""), reverse=True)
    return items


# ─── Marketplace Governance: Sellers, Moderation, Coupons, Reviews, Payouts ──

class SellerVerifyPayload(BaseModel):
    verification_status: str  # approved | rejected | suspended
    commission_rate_pct: Optional[float] = Field(default=None, ge=0.0, le=50.0)
    rejection_reason: Optional[str] = Field(default=None, max_length=400)


class ProductModerationPayload(BaseModel):
    moderation_status: str  # approved | rejected | pending
    rejection_reason: Optional[str] = Field(default=None, max_length=400)


class CouponPayload(BaseModel):
    code: str = Field(..., min_length=3, max_length=32)
    discount_type: str = "percent"  # percent | flat
    discount_value: float = Field(..., gt=0)
    min_order_amount: float = Field(default=0.0, ge=0.0)
    max_discount_amount: Optional[float] = Field(default=None, ge=0.0)
    usage_limit: int = Field(default=0, ge=0)
    expires_at: Optional[str] = None
    is_active: bool = True
    description: Optional[str] = None


class ReviewModerationPayload(BaseModel):
    status: str  # approved | hidden | removed
    notes: Optional[str] = None


class SellerSettlePayload(BaseModel):
    amount_inr: float = Field(..., gt=0)
    payout_ref: Optional[str] = None
    notes: Optional[str] = None


@router.get("/sellers")
async def list_admin_sellers(
    status: str = Query(default="all"),
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    query: Dict[str, Any] = {}
    if status != "all":
        query["verification_status"] = status.strip().lower()
    profiles = await _safe_find_list(db["seller_profiles"], query, limit=500)
    results = []
    for p in profiles:
        doc = {k: (str(v) if k == "_id" else v) for k, v in p.items()}
        doc.pop("bank_account_number", None)
        results.append(doc)
    results.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    return results



@router.patch("/sellers/{seller_id}/verify")
async def verify_admin_seller(
    seller_id: str,
    payload: SellerVerifyPayload,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    next_status = payload.verification_status.strip().lower()
    if next_status not in {"approved", "rejected", "suspended", "pending"}:
        raise HTTPException(status_code=400, detail="verification_status must be approved, rejected, suspended, or pending")

    prof = await db["seller_profiles"].find_one({"$or": [{"user_id": seller_id}, {"id": seller_id}]})
    if not prof:
        raise HTTPException(status_code=404, detail="Seller profile not found")

    now_dt = datetime.now(timezone.utc)
    updates: Dict[str, Any] = {
        "verification_status": next_status,
        "rejection_reason": payload.rejection_reason if next_status in {"rejected", "suspended"} else None,
        "reviewed_by": str(current_admin.id),
        "reviewed_at": now_dt,
        "updated_at": now_dt,
    }
    if payload.commission_rate_pct is not None:
        updates["commission_rate_pct"] = float(payload.commission_rate_pct)

    await db["seller_profiles"].update_one({"_id": prof["_id"]}, {"$set": updates})
    target_uid = str(prof.get("user_id") or seller_id)
    if next_status == "approved":
        user_doc = await _find_doc_by_id(db["users"], target_uid)
        if user_doc and _normalize_role_value(user_doc.get("role")) not in {"ADMIN", "SUPER_ADMIN", "NURSERY_MANAGER"}:
            user_filter = {"_id": user_doc["_id"]} if "_id" in user_doc else {"id": target_uid}
            await db["users"].update_one(user_filter, {"$set": {"role": UserRole.SELLER.value}})

    await record_admin_audit(
        db,
        current_admin,
        action="VERIFY_SELLER",
        target_type="seller_profile",
        target_id=target_uid,
        details={"verification_status": next_status, "commission_rate_pct": updates.get("commission_rate_pct")},
    )
    try:
        from app.services.notification_service import send_notification
        await send_notification(
            db,
            target_uid,
            category="marketplace",
            title_key="seller.verification.title",
            body_key="seller.verification.body",
            params={"status": next_status, "business": prof.get("business_name") or "Seller Store"},
            priority="high",
            entity_id=target_uid,
            entity_type="seller_profile",
            action_url="/seller",
            dedup_key=f"seller_verify:{target_uid}:{next_status}",
        )
    except Exception:
        pass
    return {"user_id": target_uid, "verification_status": next_status}


@router.get("/products/moderation")
async def list_products_for_moderation(
    moderation_status: str = Query(default="pending"),
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    query: Dict[str, Any] = {}
    if moderation_status != "all":
        query["moderation_status"] = moderation_status.strip().lower()
    docs = await _safe_find_list(db["products"], query, limit=500)
    out = []
    for d in docs:
        row = {k: (str(v) if k == "_id" else v) for k, v in d.items()}
        row["id"] = str(row.get("id") or row.get("product_id") or row.get("_id") or "")
        out.append(row)
    out.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    return out


@router.patch("/products/{product_id}/moderate")
async def moderate_admin_product(
    product_id: str,
    payload: ProductModerationPayload,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    status_val = payload.moderation_status.strip().lower()
    if status_val not in {"approved", "rejected", "pending"}:
        raise HTTPException(status_code=400, detail="moderation_status must be approved, rejected, or pending")

    prod = await _find_doc_by_id(db["products"], product_id)
    if not prod:
        prod = await db["products"].find_one({"product_id": product_id})
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")

    now_dt = datetime.now(timezone.utc)
    updates = {
        "moderation_status": status_val,
        "rejection_reason": payload.rejection_reason if status_val == "rejected" else None,
        "is_active": status_val == "approved",
        "moderated_by": str(current_admin.id),
        "moderated_at": now_dt,
        "updated_at": now_dt,
    }
    await db["products"].update_one({"_id": prod["_id"]}, {"$set": updates})
    await record_admin_audit(
        db,
        current_admin,
        action="MODERATE_PRODUCT",
        target_type="product",
        target_id=str(prod.get("id") or product_id),
        details={"name": prod.get("name"), "moderation_status": status_val, "reason": payload.rejection_reason},
    )
    seller_uid = prod.get("seller_id")
    if seller_uid:
        try:
            from app.services.notification_service import send_notification
            await send_notification(
                db,
                str(seller_uid),
                category="marketplace",
                title_key="seller.product_moderated.title",
                body_key="seller.product_moderated.body",
                params={"product": prod.get("name") or "Product", "status": status_val},
                priority="high" if status_val == "rejected" else "normal",
                entity_id=str(prod.get("id") or product_id),
                entity_type="product",
                action_url="/seller/products",
                dedup_key=f"prod_mod:{product_id}:{status_val}:{now_dt.isoformat()}",
            )
        except Exception:
            pass
    return {"id": str(prod.get("id") or product_id), "moderation_status": status_val, "is_active": status_val == "approved"}


@router.get("/coupons")
async def list_admin_coupons(
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    docs = await _safe_find_list(db["coupons"], limit=300)
    out = [{k: (str(v) if k == "_id" else v) for k, v in d.items()} for d in docs]
    out.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    return out


@router.post("/coupons", status_code=201)
async def create_admin_coupon(
    payload: CouponPayload,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    code_clean = payload.code.strip().upper()
    existing = await db["coupons"].find_one({"code": code_clean})
    if existing:
        raise HTTPException(status_code=400, detail=f"Coupon '{code_clean}' already exists.")
    if payload.discount_type not in {"percent", "flat"}:
        raise HTTPException(status_code=400, detail="discount_type must be percent or flat")
    if payload.discount_type == "percent" and payload.discount_value > 90:
        raise HTTPException(status_code=400, detail="Percentage discount cannot exceed 90%")

    now_dt = datetime.now(timezone.utc)
    doc = {
        "id": str(uuid.uuid4()),
        "code": code_clean,
        "discount_type": payload.discount_type,
        "discount_value": float(payload.discount_value),
        "min_order_amount": float(payload.min_order_amount),
        "max_discount_amount": float(payload.max_discount_amount) if payload.max_discount_amount is not None else None,
        "usage_limit": int(payload.usage_limit),
        "used_count": 0,
        "expires_at": payload.expires_at,
        "is_active": bool(payload.is_active),
        "description": payload.description,
        "created_by": str(current_admin.id),
        "created_at": now_dt,
    }
    await db["coupons"].insert_one(doc)
    await record_admin_audit(db, current_admin, "CREATE_COUPON", "coupon", doc["id"], {"code": code_clean})
    doc.pop("_id", None)
    return doc


@router.put("/coupons/{coupon_id}")
async def update_admin_coupon(
    coupon_id: str,
    payload: CouponPayload,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    existing = await db["coupons"].find_one({"$or": [{"id": coupon_id}, {"code": coupon_id.upper()}]})
    if not existing:
        raise HTTPException(status_code=404, detail="Coupon not found")
    updates = payload.model_dump()
    updates["code"] = payload.code.strip().upper()
    updates["updated_at"] = datetime.now(timezone.utc)
    await db["coupons"].update_one({"_id": existing["_id"]}, {"$set": updates})
    await record_admin_audit(db, current_admin, "UPDATE_COUPON", "coupon", coupon_id, {"code": updates["code"], "is_active": updates["is_active"]})
    return {"id": existing.get("id") or coupon_id, **updates}


@router.delete("/coupons/{coupon_id}")
async def delete_admin_coupon(
    coupon_id: str,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    res = await db["coupons"].delete_one({"$or": [{"id": coupon_id}, {"code": coupon_id.upper()}]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Coupon not found")
    await record_admin_audit(db, current_admin, "DELETE_COUPON", "coupon", coupon_id, {})
    return {"message": "Coupon deleted", "id": coupon_id}


@router.get("/reviews/reports")
async def list_admin_review_reports(
    filter_by: str = Query(default="all"),
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    docs = await _safe_find_list(db["reviews"], limit=500)
    rep_docs = await _safe_find_list(db["review_reports"], limit=1000)
    reports_by_review: Dict[str, List[Dict[str, Any]]] = {}
    for rp in rep_docs:
        rid = str(rp.get("review_id") or "")
        if rid:
            reports_by_review.setdefault(rid, []).append({k: (str(v) if k == "_id" else v) for k, v in rp.items()})

    out = []
    for d in docs:
        row = {k: (str(v) if k == "_id" else v) for k, v in d.items()}
        rid = str(row.get("id") or row.get("_id") or "")
        row["id"] = rid
        reports = reports_by_review.get(rid, []) or (row.get("reports") or [])
        row["reports"] = reports
        row["report_count"] = len(reports)
        cur_mod = str(row.get("moderation_status") or row.get("status") or "published").lower()
        row["moderation_status"] = cur_mod
        row["status"] = "approved" if cur_mod in {"published", "approved"} else cur_mod
        if filter_by == "reported" and len(reports) == 0:
            continue
        if filter_by in {"approved", "published", "hidden", "removed"}:
            target = "approved" if filter_by in {"approved", "published"} else filter_by
            if row["status"] != target:
                continue
        out.append(row)
    out.sort(key=lambda r: (r.get("report_count", 0), str(r.get("created_at") or "")), reverse=True)
    return out


@router.patch("/reviews/{review_id}/moderate")
async def moderate_admin_review(
    review_id: str,
    payload: ReviewModerationPayload,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    status_val = payload.status.strip().lower()
    if status_val not in {"approved", "published", "hidden", "removed"}:
        raise HTTPException(status_code=400, detail="status must be approved, hidden, or removed")
    mod_status = "published" if status_val in {"approved", "published"} else status_val

    rev = await _find_doc_by_id(db["reviews"], review_id)
    if not rev:
        raise HTTPException(status_code=404, detail="Review not found")
    now_dt = datetime.now(timezone.utc)
    await db["reviews"].update_one(
        {"_id": rev["_id"]},
        {"$set": {
            "moderation_status": mod_status,
            "status": status_val,
            "moderation_notes": payload.notes,
            "moderated_by": str(current_admin.id),
            "moderated_at": now_dt,
        }},
    )
    pid = str(rev.get("product_id") or "")
    if pid:
        active_revs = await _safe_find_list(db["reviews"], {"product_id": pid}, limit=1000)
        visible = [
            r for r in active_revs
            if str(r.get("moderation_status") or r.get("status") or "published").lower() not in {"hidden", "removed"}
        ]
        avg_r = round(sum(float(r.get("rating") or 0) for r in visible) / len(visible), 2) if visible else 0.0
        await db["products"].update_one(
            {"$or": [{"id": pid}, {"product_id": pid}]},
            {"$set": {"average_rating": avg_r, "rating": avg_r, "review_count": len(visible)}},
        )
    await record_admin_audit(db, current_admin, "MODERATE_REVIEW", "product_review", review_id, {"status": status_val, "notes": payload.notes})
    return {"id": review_id, "status": status_val, "moderation_status": mod_status}


@router.get("/payouts")
async def list_admin_seller_payouts(
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    profiles = await _safe_find_list(db["seller_profiles"], limit=500)
    products = await _safe_find_list(db["products"], limit=2000)
    prod_seller: Dict[str, str] = {}
    for p in products:
        if p.get("seller_id"):
            for k in (p.get("id"), p.get("product_id")):
                if k:
                    prod_seller[str(k)] = str(p["seller_id"])

    orders = await _safe_find_list(db["orders"], limit=2000)
    payouts = await _safe_find_list(db["seller_payouts"], limit=1000)
    gross_by_seller: Dict[str, float] = {}
    order_count_by_seller: Dict[str, int] = {}
    for o in orders:
        st = str(o.get("status") or "").lower()
        dst = str(o.get("delivery_status") or "").lower()
        if st in {"cancelled", "failed", "refunded"} or dst in {"cancelled", "returned"}:
            continue
        matched_sellers = set()
        for it in o.get("items") or []:
            pid = str(it.get("product_id") or it.get("id") or "")
            sid = str(it.get("seller_id") or prod_seller.get(pid) or "")
            if not sid:
                continue
            line_amt = float(it.get("price") or 0) * int(it.get("quantity") or 1)
            gross_by_seller[sid] = round(gross_by_seller.get(sid, 0.0) + line_amt, 2)
            matched_sellers.add(sid)
        for sid in matched_sellers:
            order_count_by_seller[sid] = order_count_by_seller.get(sid, 0) + 1

    settled_by_seller: Dict[str, float] = {}
    for py in payouts:
        sid = str(py.get("seller_id") or "")
        if sid and str(py.get("status") or "settled") == "settled":
            amt = float(py.get("amount_inr") if py.get("amount_inr") is not None else (py.get("amount") or 0.0))
            settled_by_seller[sid] = round(settled_by_seller.get(sid, 0.0) + amt, 2)

    summaries = []
    seen_ids = set()
    for prof in profiles:
        sid = str(prof.get("user_id") or "")
        if not sid:
            continue
        seen_ids.add(sid)
        comm_pct = float(prof.get("commission_rate_pct") or 8.0)
        gross = gross_by_seller.get(sid, 0.0)
        commission = round(gross * (comm_pct / 100.0), 2)
        net = round(max(0.0, gross - commission), 2)
        settled = settled_by_seller.get(sid, 0.0)
        pending = round(max(0.0, net - settled), 2)
        summaries.append({
            "seller_id": sid,
            "business_name": prof.get("business_name") or prof.get("owner_name") or "Seller",
            "owner_email": prof.get("owner_email"),
            "verification_status": prof.get("verification_status"),
            "commission_rate_pct": comm_pct,
            "orders_count": order_count_by_seller.get(sid, 0),
            "gross_sales_inr": gross,
            "commission_inr": commission,
            "net_payable_inr": net,
            "settled_inr": settled,
            "pending_payout_inr": pending,
        })

    for sid, gross in gross_by_seller.items():
        if sid in seen_ids:
            continue
        comm = round(gross * 0.08, 2)
        net = round(max(0.0, gross - comm), 2)
        settled = settled_by_seller.get(sid, 0.0)
        summaries.append({
            "seller_id": sid,
            "business_name": f"Seller {sid[:8]}",
            "verification_status": "unknown",
            "commission_rate_pct": 8.0,
            "orders_count": order_count_by_seller.get(sid, 0),
            "gross_sales_inr": gross,
            "commission_inr": comm,
            "net_payable_inr": net,
            "settled_inr": settled,
            "pending_payout_inr": round(max(0.0, net - settled), 2),
        })

    clean_payouts = [{k: (str(v) if k == "_id" else v) for k, v in p.items()} for p in payouts]
    clean_payouts.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    return {"summaries": summaries, "payouts": clean_payouts}


@router.post("/payouts/{seller_id}/settle", status_code=201)
async def settle_admin_seller_payout(
    seller_id: str,
    payload: SellerSettlePayload,
    current_admin: UserResponse = Depends(get_current_admin),
    db=Depends(get_mongo_db),
):
    now_dt = datetime.now(timezone.utc)
    doc = {
        "id": str(uuid.uuid4()),
        "seller_id": seller_id,
        "amount": round(float(payload.amount_inr), 2),
        "amount_inr": round(float(payload.amount_inr), 2),
        "payout_ref": payload.payout_ref or f"SET-{uuid.uuid4().hex[:8].upper()}",
        "notes": payload.notes,
        "status": "settled",
        "settled_by": str(current_admin.id),
        "created_at": now_dt,
    }
    await db["seller_payouts"].insert_one(doc)
    await record_admin_audit(db, current_admin, "SETTLE_SELLER_PAYOUT", "seller_payout", doc["id"], {"seller_id": seller_id, "amount_inr": doc["amount_inr"], "payout_ref": doc["payout_ref"]})
    try:
        from app.services.notification_service import send_notification
        await send_notification(
            db,
            seller_id,
            category="marketplace",
            title_key="seller.payout_settled.title",
            body_key="seller.payout_settled.body",
            params={"amount": doc["amount_inr"], "ref": doc["payout_ref"]},
            priority="normal",
            entity_id=doc["id"],
            entity_type="seller_payout",
            action_url="/seller/payouts",
            dedup_key=f"seller_payout:{doc['id']}",
        )
    except Exception:
        pass
    doc.pop("_id", None)
    return doc
