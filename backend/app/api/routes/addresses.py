"""
Customer Saved Delivery Address Book API (/api/v1/addresses).

Strictly scoped to the authenticated user:
- Stores structured rural/urban Indian addresses (house number, apartment, street, village, post office, taluk, district, state, PIN, landmark, instructions).
- Validates optional GPS pin coordinates via validate_coords (never substitutes (0, 0) or defaults).
- Maintains a single default address per user cleanly.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.api.dependencies import get_current_user
from app.core.database import get_mongo_db
from app.models.user import UserResponse
from app.services.address_validation import (
    extract_address_fields,
    format_delivery_address,
    validate_indian_pincode,
)
from app.services.delivery_engine import serialize_dt, validate_coords

router = APIRouter()


class AddressPayload(BaseModel):
    label: str = Field(default="Home", min_length=1, max_length=40)
    address_type: Optional[str] = Field(default="Farm", max_length=30)
    recipient_name: Optional[str] = Field(default=None, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=24)
    recipient_phone: Optional[str] = Field(default=None, max_length=24)
    house_number: Optional[str] = Field(default=None, max_length=60)
    apartment_number: Optional[str] = Field(default=None, max_length=60)
    street_name: Optional[str] = Field(default=None, max_length=160)
    street_address: Optional[str] = Field(default=None, max_length=240)
    shipping_address: Optional[str] = Field(default=None, max_length=240)
    village: Optional[str] = Field(default=None, max_length=80)
    post_office: Optional[str] = Field(default=None, max_length=80)
    taluk: Optional[str] = Field(default=None, max_length=80)
    district: Optional[str] = Field(default=None, max_length=80)
    state: Optional[str] = Field(default="Karnataka", max_length=80)
    pincode: Optional[Any] = None
    pin_code: Optional[Any] = None
    landmark: Optional[str] = Field(default=None, max_length=160)
    delivery_instructions: Optional[str] = Field(default=None, max_length=240)
    lat: Optional[float] = None
    lng: Optional[float] = None
    is_default: bool = False


def _serialize_address(doc: Dict[str, Any]) -> Dict[str, Any]:
    lat, lng, has_coords = validate_coords(doc.get("lat"), doc.get("lng"))
    norm = extract_address_fields(doc)
    raw_pin = doc.get("pincode")
    pin_str = str(raw_pin).strip() if raw_pin is not None else norm["pincode"]
    norm["pincode"] = pin_str
    formatted = format_delivery_address(norm)
    phone_val = norm["phone"] or None
    return {
        "id": str(doc.get("id") or doc.get("_id")),
        "label": doc.get("label") or "Home",
        "address_type": doc.get("address_type") or "Farm",
        "recipient_name": norm["recipient_name"] or None,
        "phone": phone_val,
        "recipient_phone": phone_val,
        "house_number": norm["house_number"],
        "apartment_number": norm["apartment_number"],
        "street_name": norm["street_name"],
        "street_address": norm["street_address"] or formatted,
        "formatted_address": formatted,
        "village": norm["village"],
        "post_office": norm["post_office"],
        "taluk": norm["taluk"],
        "district": norm["district"],
        "state": norm["state"] or "Karnataka",
        "pincode": pin_str,
        "landmark": norm["landmark"],
        "delivery_instructions": norm["delivery_instructions"],
        "lat": lat if has_coords else None,
        "lng": lng if has_coords else None,
        "has_coordinates": has_coords,
        "is_default": bool(doc.get("is_default")),
        "created_at": serialize_dt(doc.get("created_at")),
        "updated_at": serialize_dt(doc.get("updated_at")),
    }


def _clean_coords(lat: Optional[float], lng: Optional[float]):
    if lat is None and lng is None:
        return None, None
    c_lat, c_lng, ok = validate_coords(lat, lng)
    if not ok:
        raise HTTPException(status_code=400, detail="Invalid GPS coordinates provided. Please re-pin your location.")
    return c_lat, c_lng


def _validate_saved_address_payload(payload: AddressPayload, fallback_name: Optional[str], fallback_phone: Optional[str]):
    fields = extract_address_fields(payload, fallback_name=fallback_name, fallback_phone=fallback_phone)
    field_errors: Dict[str, str] = {}
    missing_fields = []

    pin_val, pin_err = validate_indian_pincode(fields.get("raw_pincode"), required=False)
    if pin_err:
        field_errors["pincode"] = pin_err
        missing_fields.append("pincode")
    fields["pincode"] = pin_val or ""

    has_premise = bool(
        (fields["street_address"] and len(fields["street_address"]) >= 2)
        or (fields["house_number"] and (fields["village"] or fields["street_name"] or fields["district"]))
        or (fields["village"] and len(fields["village"]) >= 2)
        or (fields["street_name"] and len(fields["street_name"]) >= 2)
    )
    if not has_premise:
        field_errors["village"] = "Enter your village/town, house number, or street address."
        missing_fields.append("village")

    if field_errors:
        return None, JSONResponse(
            status_code=400,
            content={
                "detail": next(iter(field_errors.values())),
                "error_type": "address_validation",
                "missing_fields": missing_fields,
                "field_errors": field_errors,
            },
        )
    return fields, None


@router.get("")
@router.get("/")
async def list_saved_addresses(
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    docs = await db["saved_addresses"].find({"user_id": uid}).to_list(length=50)
    docs.sort(key=lambda d: (0 if d.get("is_default") else 1, str(d.get("created_at") or "")))
    return {"addresses": [_serialize_address(d) for d in docs]}


@router.post("", status_code=201)
@router.post("/", status_code=201)
async def create_saved_address(
    payload: AddressPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    existing_count = await db["saved_addresses"].count_documents({"user_id": uid})
    if existing_count >= 15:
        raise HTTPException(status_code=400, detail="Maximum of 15 saved addresses allowed per account.")

    c_lat, c_lng = _clean_coords(payload.lat, payload.lng)
    fields, err_resp = _validate_saved_address_payload(
        payload, current_user.name, getattr(current_user, "phone", None)
    )
    if err_resp is not None:
        return err_resp

    make_default = bool(payload.is_default or existing_count == 0)
    now_dt = datetime.now(timezone.utc)

    if make_default and existing_count > 0:
        await db["saved_addresses"].update_many({"user_id": uid, "is_default": True}, {"$set": {"is_default": False}})

    doc = {
        "id": str(uuid.uuid4()),
        "user_id": uid,
        "label": payload.label.strip(),
        "address_type": (payload.address_type or "Farm").strip(),
        "recipient_name": fields["recipient_name"] or None,
        "phone": fields["phone"] or None,
        "house_number": fields["house_number"],
        "apartment_number": fields["apartment_number"],
        "street_name": fields["street_name"],
        "street_address": fields["street_address"],
        "village": fields["village"],
        "post_office": fields["post_office"],
        "taluk": fields["taluk"],
        "district": fields["district"],
        "state": fields["state"] or "Karnataka",
        "pincode": fields["pincode"],
        "landmark": fields["landmark"],
        "delivery_instructions": fields["delivery_instructions"],
        "lat": c_lat,
        "lng": c_lng,
        "is_default": make_default,
        "created_at": now_dt,
        "updated_at": now_dt,
    }
    await db["saved_addresses"].insert_one(doc)
    return _serialize_address(doc)


@router.put("/{address_id}")
async def update_saved_address(
    address_id: str,
    payload: AddressPayload,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    existing = await db["saved_addresses"].find_one({"id": address_id, "user_id": uid})
    if not existing:
        raise HTTPException(status_code=404, detail="Saved address not found")

    c_lat, c_lng = _clean_coords(payload.lat, payload.lng)
    fields, err_resp = _validate_saved_address_payload(
        payload, existing.get("recipient_name"), existing.get("phone")
    )
    if err_resp is not None:
        return err_resp

    now_dt = datetime.now(timezone.utc)
    if payload.is_default:
        await db["saved_addresses"].update_many({"user_id": uid, "is_default": True}, {"$set": {"is_default": False}})

    updates = {
        "label": payload.label.strip(),
        "address_type": (payload.address_type or existing.get("address_type") or "Farm").strip(),
        "recipient_name": fields["recipient_name"] or None,
        "phone": fields["phone"] or None,
        "house_number": fields["house_number"],
        "apartment_number": fields["apartment_number"],
        "street_name": fields["street_name"],
        "street_address": fields["street_address"],
        "village": fields["village"],
        "post_office": fields["post_office"],
        "taluk": fields["taluk"],
        "district": fields["district"],
        "state": fields["state"] or existing.get("state") or "Karnataka",
        "pincode": fields["pincode"],
        "landmark": fields["landmark"],
        "delivery_instructions": fields["delivery_instructions"],
        "lat": c_lat,
        "lng": c_lng,
        "is_default": bool(payload.is_default or existing.get("is_default")),
        "updated_at": now_dt,
    }
    await db["saved_addresses"].update_one({"id": address_id, "user_id": uid}, {"$set": updates})
    merged = {**existing, **updates}
    return _serialize_address(merged)


@router.patch("/{address_id}/default")
async def set_default_address(
    address_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    existing = await db["saved_addresses"].find_one({"id": address_id, "user_id": uid})
    if not existing:
        raise HTTPException(status_code=404, detail="Saved address not found")
    await db["saved_addresses"].update_many({"user_id": uid, "is_default": True}, {"$set": {"is_default": False}})
    now_dt = datetime.now(timezone.utc)
    await db["saved_addresses"].update_one({"id": address_id, "user_id": uid}, {"$set": {"is_default": True, "updated_at": now_dt}})
    return _serialize_address({**existing, "is_default": True, "updated_at": now_dt})


@router.delete("/{address_id}")
async def delete_saved_address(
    address_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    uid = str(current_user.id)
    existing = await db["saved_addresses"].find_one({"id": address_id, "user_id": uid})
    if not existing:
        raise HTTPException(status_code=404, detail="Saved address not found")

    await db["saved_addresses"].delete_one({"id": address_id, "user_id": uid})
    if existing.get("is_default"):
        remaining = await db["saved_addresses"].find({"user_id": uid}).to_list(length=1)
        if remaining:
            await db["saved_addresses"].update_one({"id": remaining[0]["id"]}, {"$set": {"is_default": True}})
    return {"message": "Address deleted", "id": address_id}
