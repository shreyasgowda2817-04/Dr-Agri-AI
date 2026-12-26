from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from typing import List, Dict, Any, Optional
import re
import math
from app.services import mitra_idempotency as idem_write
from app.api.dependencies import get_current_user, require_non_guest
from app.models.user import UserResponse
from app.models.finance import ExpenseItem, RevenueItem, FarmPlot
from app.models.mongo_models import MongoExpense, MongoRevenue, MongoFarmPlot, MongoCrop
from app.core.database import get_mongo_db
from datetime import datetime, timezone
import uuid

router = APIRouter()

@router.post("/expenses", response_model=ExpenseItem)
async def create_expense(expense: ExpenseItem, current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    require_non_guest(current_user)
    if not math.isfinite(float(expense.amount or 0)) or float(expense.amount or 0) <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than zero.")

    uid = str(current_user.id)
    if expense.farm_id and not await db["farm_plots"].find_one({"id": expense.farm_id, "user_id": uid}):
        raise HTTPException(404, "Farm not found")
    idem = (expense.idempotency_key or "").strip() or None
    if idem:
        existing = await idem_write.previous(db, "expenses", uid, idem, expense)
        if not existing:
            existing = await db["expenses"].find_one({"user_id": uid, "idempotency_key": idem})
        if existing:
            return ExpenseItem.model_validate(existing)

    new_expense = MongoExpense(
        user_id=uid,
        farm_id=expense.farm_id,
        crop_name=expense.crop_name,
        season=expense.season,
        category=expense.category,
        amount=expense.amount,
        description=expense.description,
        receipt_url=expense.receipt_url,
        date=expense.date
    )
    exp_dict = new_expense.model_dump()
    if idem:
        exp_dict["idempotency_key"] = idem
    exp_dict, _ = await idem_write.create(db, "expenses", uid, idem, expense, exp_dict)
    return ExpenseItem.model_validate(exp_dict)

@router.post("/revenues", response_model=RevenueItem)
async def create_revenue(revenue: RevenueItem, current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    require_non_guest(current_user)
    if not math.isfinite(float(revenue.amount or 0)) or float(revenue.amount or 0) <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than zero.")

    uid = str(current_user.id)
    if revenue.farm_id and not await db["farm_plots"].find_one({"id": revenue.farm_id, "user_id": uid}):
        raise HTTPException(404, "Farm not found")
    idem = (revenue.idempotency_key or "").strip() or None
    if idem:
        existing = await idem_write.previous(db, "revenues", uid, idem, revenue)
        if not existing:
            existing = await db["revenues"].find_one({"user_id": uid, "idempotency_key": idem})
        if existing:
            res_existing = RevenueItem.model_validate({**existing, "crop_name": existing.get("crop_name") or existing.get("source") or "Crop Sale"})
            return res_existing

    new_revenue = MongoRevenue(
        user_id=uid,
        farm_id=revenue.farm_id,
        crop_name=revenue.crop_name,
        season=revenue.season,
        source=revenue.crop_name,
        amount=revenue.amount,
        description=revenue.description,
        date=revenue.date
    )
    rev_dict = new_revenue.model_dump()
    if idem:
        rev_dict["idempotency_key"] = idem
    rev_dict, _ = await idem_write.create(db, "revenues", uid, idem, revenue, rev_dict)

    res = RevenueItem.model_validate(rev_dict)
    res.crop_name = rev_dict["source"]
    return res

@router.put("/expenses/{entry_id}")
async def update_expense(
    entry_id: str,
    payload: Dict[str, Any],
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db),
):
    uid = str(current_user.id)
    existing = await db["expenses"].find_one({"id": entry_id, "user_id": uid})
    if not existing:
        raise HTTPException(status_code=404, detail="Expense entry not found")
    updates: Dict[str, Any] = {}
    for field in ("category", "crop_name", "farm_id", "season", "description"):
        if field in payload:
            updates[field] = payload[field]
    if "amount" in payload:
        amt = float(payload["amount"] or 0)
        if amt <= 0:
            raise HTTPException(status_code=400, detail="Amount must be greater than zero.")
        updates["amount"] = amt
    if not updates:
        return {"status": "unchanged", "id": entry_id}
    audit_item = {
        "edited_at": datetime.now(timezone.utc).isoformat(),
        "actor_id": uid,
        "previous_amount": existing.get("amount"),
        "fields": sorted(updates.keys()),
    }
    updates["updated_at"] = datetime.now(timezone.utc)
    await db["expenses"].update_one(
        {"id": entry_id, "user_id": uid},
        {"$set": updates, "$push": {"edit_history": audit_item}},
    )
    return {"status": "updated", "id": entry_id, **updates}

@router.put("/revenues/{entry_id}")
async def update_revenue(
    entry_id: str,
    payload: Dict[str, Any],
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db),
):
    uid = str(current_user.id)
    existing = await db["revenues"].find_one({"id": entry_id, "user_id": uid})
    if not existing:
        raise HTTPException(status_code=404, detail="Revenue entry not found")
    updates: Dict[str, Any] = {}
    if "crop_name" in payload:
        updates["crop_name"] = payload["crop_name"]
        updates["source"] = payload["crop_name"]
    for field in ("farm_id", "season", "description"):
        if field in payload:
            updates[field] = payload[field]
    if "amount" in payload:
        amt = float(payload["amount"] or 0)
        if amt <= 0:
            raise HTTPException(status_code=400, detail="Amount must be greater than zero.")
        updates["amount"] = amt
    if not updates:
        return {"status": "unchanged", "id": entry_id}
    audit_item = {
        "edited_at": datetime.now(timezone.utc).isoformat(),
        "actor_id": uid,
        "previous_amount": existing.get("amount"),
        "fields": sorted(updates.keys()),
    }
    updates["updated_at"] = datetime.now(timezone.utc)
    await db["revenues"].update_one(
        {"id": entry_id, "user_id": uid},
        {"$set": updates, "$push": {"edit_history": audit_item}},
    )
    return {"status": "updated", "id": entry_id, **updates}

@router.post("/farms", response_model=FarmPlot)
async def create_farm(farm: FarmPlot, current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    new_farm = MongoFarmPlot(
        user_id=str(current_user.id),
        name=farm.name,
        area_acres=farm.area_size,
        crop=farm.crop_type or "Unknown"
    )
    farm_dict = new_farm.model_dump()
    await db["farm_plots"].insert_one(farm_dict)
    
    res = FarmPlot(
        id=farm_dict["id"],
        user_id=farm_dict["user_id"],
        name=farm_dict["name"],
        area_size=farm_dict["area_acres"],
        crop_type=farm_dict["crop"],
        created_at=farm_dict["created_at"]
    )
    return res

@router.get("/farms", response_model=List[FarmPlot])
async def get_farms(current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db)):
    farms = await db["farm_plots"].find({"user_id": str(current_user.id)}).to_list(length=100)
    
    formatted_farms = []
    for f in farms:
        res = FarmPlot(
            id=f.get("id"),
            user_id=f.get("user_id"),
            name=f.get("name"),
            area_size=f.get("area_acres"),
            crop_type=f.get("crop"),
            created_at=f.get("created_at")
        )
        formatted_farms.append(res)
        
    return formatted_farms

@router.get("/summary", response_model=Dict[str, Any])
async def get_finance_summary(
    farm_id: Optional[str] = Query(None),
    crop_name: Optional[str] = Query(None),
    season: Optional[str] = Query(None),
    fy: Optional[str] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db),
):
    user_id = str(current_user.id)
    base_query: Dict[str, Any] = {"user_id": user_id}
    if isinstance(farm_id, str) and farm_id:
        base_query["farm_id"] = farm_id
    if isinstance(crop_name, str) and crop_name:
        base_query["crop_name"] = crop_name
    if isinstance(season, str) and season:
        base_query["season"] = season

    dt_filter: Dict[str, Any] = {}
    if isinstance(fy, str) and "-" in fy:
        try:
            start_yr = int(fy.split("-")[0])
            dt_filter["$gte"] = datetime(start_yr, 4, 1, tzinfo=timezone.utc)
            dt_filter["$lt"] = datetime(start_yr + 1, 4, 1, tzinfo=timezone.utc)
        except Exception:
            pass
    if isinstance(start_date, str) and start_date.strip():
        try:
            dt_filter["$gte"] = datetime.fromisoformat(start_date.strip().replace("Z", "+00:00"))
        except Exception:
            pass
    if isinstance(end_date, str) and end_date.strip():
        try:
            dt_filter["$lte"] = datetime.fromisoformat(end_date.strip().replace("Z", "+00:00"))
        except Exception:
            pass
    if dt_filter:
        base_query["date"] = dt_filter

    expenses = await db["expenses"].find(base_query).to_list(length=1000)
    total_exp_paise = sum(int(round(float(exp.get("amount", 0) or 0) * 100)) for exp in expenses)
    total_expenses = round(total_exp_paise / 100.0, 2)

    expense_by_category_paise: Dict[str, int] = {}
    for exp in expenses:
        cat = exp.get("category", "Unknown")
        expense_by_category_paise[cat] = expense_by_category_paise.get(cat, 0) + int(round(float(exp.get("amount", 0) or 0) * 100))
    chart_data = [{"name": k, "value": round(v / 100.0, 2)} for k, v in expense_by_category_paise.items()]

    rev_query = dict(base_query)
    if "crop_name" in rev_query:
        cn = rev_query.pop("crop_name")
        rev_query["$or"] = [{"crop_name": cn}, {"source": cn}]
    revenues = await db["revenues"].find(rev_query).to_list(length=1000)
    total_rev_paise = sum(int(round(float(rev.get("amount", 0) or 0) * 100)) for rev in revenues)
    total_revenue = round(total_rev_paise / 100.0, 2)

    net_profit = round((total_rev_paise - total_exp_paise) / 100.0, 2)

    farms = await db["farm_plots"].find({"user_id": user_id}).to_list(length=100)
    if isinstance(farm_id, str) and farm_id:
        farms_filtered = [f for f in farms if f.get("id") == farm_id]
    else:
        farms_filtered = farms
    total_acres = round(sum(float(f.get("area_acres", 0) or 0) for f in farms_filtered), 2)
    cost_per_acre = round(total_expenses / total_acres, 2) if total_acres > 0 else None
    roi_percent = round((net_profit / total_expenses) * 100, 1) if total_expenses > 0 else None

    crop_totals: Dict[str, Dict[str, int]] = {}
    monthly_totals: Dict[str, Dict[str, int]] = {}

    transactions = []
    for exp in expenses:
        amt_paise = int(round(float(exp.get("amount", 0) or 0) * 100))
        amt = round(amt_paise / 100.0, 2)
        dt = exp.get("date")
        dt_iso = dt.isoformat() if dt and hasattr(dt, "isoformat") else (str(dt) if dt else None)
        month_key = dt_iso[:7] if dt_iso and len(dt_iso) >= 7 else "Unknown"
        crop_key = exp.get("crop_name") or "General"
        crop_totals.setdefault(crop_key, {"revenue": 0, "expenses": 0})["expenses"] += amt_paise
        monthly_totals.setdefault(month_key, {"revenue": 0, "expenses": 0})["expenses"] += amt_paise
        transactions.append({
            "id": f"EXP-{exp.get('id')}",
            "type": "Expense",
            "category": exp.get("category"),
            "crop_name": exp.get("crop_name"),
            "farm_id": exp.get("farm_id"),
            "season": exp.get("season"),
            "amount": amt,
            "date": dt_iso,
            "description": exp.get("description")
        })

    for rev in revenues:
        amt_paise = int(round(float(rev.get("amount", 0) or 0) * 100))
        amt = round(amt_paise / 100.0, 2)
        dt = rev.get("date")
        dt_iso = dt.isoformat() if dt and hasattr(dt, "isoformat") else (str(dt) if dt else None)
        month_key = dt_iso[:7] if dt_iso and len(dt_iso) >= 7 else "Unknown"
        crop_key = rev.get("crop_name") or rev.get("source") or "General"
        crop_totals.setdefault(crop_key, {"revenue": 0, "expenses": 0})["revenue"] += amt_paise
        monthly_totals.setdefault(month_key, {"revenue": 0, "expenses": 0})["revenue"] += amt_paise
        transactions.append({
            "id": f"REV-{rev.get('id')}",
            "type": "Revenue",
            "category": rev.get("source"),
            "crop_name": rev.get("crop_name") or rev.get("source"),
            "farm_id": rev.get("farm_id"),
            "season": rev.get("season"),
            "amount": amt,
            "date": dt_iso,
            "description": rev.get("description")
        })

    transactions.sort(key=lambda x: x["date"] or "", reverse=True)

    by_crop = [
        {
            "crop_name": k,
            "revenue": round(v["revenue"] / 100.0, 2),
            "expenses": round(v["expenses"] / 100.0, 2),
            "net_profit": round((v["revenue"] - v["expenses"]) / 100.0, 2),
        }
        for k, v in crop_totals.items()
    ]
    monthly_breakdown = [
        {
            "month": k,
            "revenue": round(v["revenue"] / 100.0, 2),
            "expenses": round(v["expenses"] / 100.0, 2),
            "net_profit": round((v["revenue"] - v["expenses"]) / 100.0, 2),
        }
        for k, v in sorted(monthly_totals.items())
    ]

    return {
        "total_expenses": total_expenses,
        "total_expense": total_expenses,
        "total_revenue": total_revenue,
        "net_profit": net_profit,
        "net_balance": net_profit,
        "total_acres": total_acres,
        "cost_per_acre": cost_per_acre,
        "roi_percent": roi_percent,
        "by_crop": by_crop,
        "monthly_breakdown": monthly_breakdown,
        "expense_breakdown": chart_data,
        "transactions": transactions
    }


def _ist_date_key(val: Any) -> str:
    from datetime import timedelta

    ist_tz = timezone(timedelta(hours=5, minutes=30))
    if isinstance(val, datetime):
        dt = val if val.tzinfo else val.replace(tzinfo=timezone.utc)
        return dt.astimezone(ist_tz).strftime("%Y-%m-%d")
    raw = str(val or "")
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(ist_tz).strftime("%Y-%m-%d")
    except Exception:
        return raw[:10]


@router.get("/duplicates")
async def find_duplicate_transactions(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Detect probable same-day duplicate ledger entries for farmer confirmation (never auto-deletes)."""
    uid = str(current_user.id)
    expenses = await db["expenses"].find({"user_id": uid}).to_list(length=1000)
    revenues = await db["revenues"].find({"user_id": uid}).to_list(length=1000)

    groups: Dict[tuple, List[Dict[str, Any]]] = {}
    for row in expenses:
        if row.get("duplicate_reviewed"):
            continue
        paise = int(round(float(row.get("amount") or 0) * 100))
        key = ("Expense", str(row.get("category") or "").strip().lower(), paise, _ist_date_key(row.get("date")))
        groups.setdefault(key, []).append({
            "id": str(row.get("id")),
            "type": "Expense",
            "category": row.get("category"),
            "crop_name": row.get("crop_name"),
            "amount": round(paise / 100.0, 2),
            "date": row.get("date").isoformat() if hasattr(row.get("date"), "isoformat") else str(row.get("date") or ""),
            "description": row.get("description"),
        })

    for row in revenues:
        if row.get("duplicate_reviewed"):
            continue
        paise = int(round(float(row.get("amount") or 0) * 100))
        cat = str(row.get("crop_name") or row.get("source") or "").strip().lower()
        key = ("Revenue", cat, paise, _ist_date_key(row.get("date")))
        groups.setdefault(key, []).append({
            "id": str(row.get("id")),
            "type": "Revenue",
            "category": row.get("crop_name") or row.get("source"),
            "crop_name": row.get("crop_name") or row.get("source"),
            "amount": round(paise / 100.0, 2),
            "date": row.get("date").isoformat() if hasattr(row.get("date"), "isoformat") else str(row.get("date") or ""),
            "description": row.get("description"),
        })

    duplicates = [
        {"group_key": "|".join(map(str, k)), "entry_type": k[0], "date": k[3], "amount": round(k[2] / 100.0, 2), "entries": items}
        for k, items in groups.items()
        if len(items) > 1
    ]
    return {"duplicate_groups": duplicates, "count": len(duplicates)}


@router.post("/duplicates/resolve")
async def resolve_duplicate_transaction(
    payload: Dict[str, Any],
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Explicit farmer confirmation to either delete a duplicate entry or keep both."""
    uid = str(current_user.id)
    entry_type = str(payload.get("entry_type") or "").strip().lower()
    col_name = "expenses" if entry_type == "expense" else "revenues" if entry_type == "revenue" else None
    if not col_name:
        raise HTTPException(status_code=400, detail="entry_type must be Expense or Revenue")

    action = str(payload.get("action") or "").strip().lower()
    entry_id = str(payload.get("entry_id") or "").strip()
    if action == "delete_duplicate":
        if not entry_id:
            raise HTTPException(status_code=400, detail="entry_id is required")
        res = await db[col_name].delete_one({"id": entry_id, "user_id": uid})
        if res.deleted_count == 0:
            raise HTTPException(status_code=404, detail="Ledger entry not found")
        return {"status": "deleted", "id": entry_id}

    if action == "keep_both":
        entry_ids = [str(eid) for eid in (payload.get("entry_ids") or ([entry_id] if entry_id else [])) if eid]
        if not entry_ids:
            raise HTTPException(status_code=400, detail="entry_ids required to mark kept")
        await db[col_name].update_many(
            {"id": {"$in": entry_ids}, "user_id": uid},
            {"$set": {"duplicate_reviewed": True, "updated_at": datetime.now(timezone.utc)}},
        )
        return {"status": "kept", "ids": entry_ids}

    raise HTTPException(status_code=400, detail="action must be delete_duplicate or keep_both")


@router.post("/receipt-ocr")
async def parse_receipt_ocr(
    file: Optional[UploadFile] = File(None),
    ocr_text: Optional[str] = Form(None),
    current_user: UserResponse = Depends(get_current_user),
):
    """Extract expense amount & category from uploaded receipt photo or text with local regex fallback."""
    from app.core.config import settings

    extracted_amount = None
    suggested_category = "Fertilizer"
    suggested_description = "Farm supply receipt"
    mode = "local_parser"

    if file is not None and hasattr(file, "read") and settings.GEMINI_API_KEY:
        try:
            raw_bytes = await file.read()
            if raw_bytes:
                from google.genai import types
                from app.services.gemini_service import gemini_fallback_service

                prompt = [
                    types.Part.from_text(
                        text='Read this agricultural receipt and reply in JSON keys: amount (number), category (Seeds/Fertilizer/Pesticide/Labor/Equipment/Other), description (short text).'
                    ),
                    types.Part.from_bytes(data=raw_bytes, mime_type=file.content_type or "image/jpeg"),
                ]
                reply_text, _ = gemini_fallback_service.generate_text(
                    prompt=prompt,
                    response_mime_type="application/json",
                    feature_name="receipt_ocr",
                )
                import json
                parsed = json.loads(reply_text)
                extracted_amount = float(parsed.get("amount")) if parsed.get("amount") else None
                suggested_category = parsed.get("category") or suggested_category
                suggested_description = parsed.get("description") or suggested_description
                mode = "gemini_vision"
        except Exception:
            pass

    source_text = ocr_text or (file.filename if file and hasattr(file, "filename") else "") or ""
    if extracted_amount is None and source_text:
        m = re.findall(r"(?:rs\.?|inr|₹|\btotal\b[:\s]*)?\s*(\d{2,6}(?:\.\d{1,2})?)", source_text, re.I)
        if m:
            nums = [float(x) for x in m]
            extracted_amount = max(nums)

    lower_txt = source_text.lower()
    if any(k in lower_txt for k in ("seed", "hybrid")):
        suggested_category = "Seeds"
    elif any(k in lower_txt for k in ("fungicide", "pesticide", "neem", "spray")):
        suggested_category = "Pesticide"
    elif any(k in lower_txt for k in ("labor", "wage", "worker")):
        suggested_category = "Labor"
    elif any(k in lower_txt for k in ("pump", "pipe", "tool", "sprayer")):
        suggested_category = "Equipment"

    return {
        "suggested_amount": extracted_amount,
        "suggested_category": suggested_category,
        "suggested_description": suggested_description,
        "extraction_mode": mode,
    }

@router.get("/dossier")
async def generate_agricredit_dossier(
    current_user: UserResponse = Depends(get_current_user), 
    db = Depends(get_mongo_db)
):
    """
    Aggregates financial, agronomic, and disease data to generate an AgriCredit Loan Dossier.
    Calculates Farm Health Score dynamically.
    """
    user_id = str(current_user.id)
    from app.services.health_score import compute_farm_health_score

    farms = await db["farm_plots"].find({"user_id": user_id}).to_list(length=100)
    crops = await db["crops"].find({"user_id": user_id}).to_list(length=100)
    hs = await compute_farm_health_score(db, user_id, farms=farms, crops=crops, include_telemetry_bonus=False)
    score = hs["score"]
    details = hs["factors"]
    risk_tier = hs["risk_tier"]

    # Financials (integer minor-unit paise precision)
    expenses_docs = await db["expenses"].find({"user_id": user_id}).to_list(length=1000)
    expenses_paise = sum(int(round(float(exp.get("amount", 0) or 0) * 100)) for exp in expenses_docs)

    revenues_docs = await db["revenues"].find({"user_id": user_id}).to_list(length=1000)
    revenues_paise = sum(int(round(float(rev.get("amount", 0) or 0) * 100)) for rev in revenues_docs)

    expenses = round(expenses_paise / 100.0, 2)
    revenues = round(revenues_paise / 100.0, 2)
    profit = round((revenues_paise - expenses_paise) / 100.0, 2)

    return {
        "farmer_name": current_user.name,
        "farmer_email": current_user.email,
        "health_score": score,
        "risk_tier": risk_tier,
        "factors": details,
        "cohort_scope": hs["cohort_scope"],
        "sample_count": hs["sample_count"],
        "total_farms": len(farms),
        "total_area_acres": sum(f.get("area_acres", 0) for f in farms),
        "active_crops": [c.get("crop_name", "Unknown") for c in crops],
        "financials": {
            "annual_revenue": revenues,
            "annual_expenses": expenses,
            "net_profit": profit
        },
        "self_reported": True,
        "disclaimer": "Farmer-entered self-reported ledger summary; not a certified bank or audited financial statement.",
        "generated_at": datetime.now(timezone.utc).isoformat()
    }
