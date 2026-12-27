"""
Unified Indian Rural & Urban Delivery Address Normalization & Validation.

Supports:
- Rural Indian delivery hierarchy (house_number, village, post_office, taluk, district, state, pincode)
- Urban delivery hierarchy (house_number, apartment_number, street_name, street_address, landmark, state, pincode)
- Backward-compatible field aliases across saved addresses (/addresses), checkout (/payments/*), and orders (/marketplace/orders)
- Strict 6-digit Indian PIN code validation as a string (^[1-9]\\d{5}$)
- Clean comma/whitespace deduplication without stray or double commas
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

INDIAN_PIN_RE = re.compile(r"^[1-9]\d{5}$")
EMBEDDED_PIN_RE = re.compile(r"\b([1-9]\d{5})\b")

FIELD_LABELS: Dict[str, str] = {
    "recipient_name": "Recipient Name",
    "phone": "Mobile Number",
    "recipient_phone": "Mobile Number",
    "house_number": "House / Plot Number",
    "apartment_number": "Apartment / Flat Number",
    "street_name": "Street / Road Name",
    "street_address": "House / Village / Street Address",
    "shipping_address": "Delivery Address",
    "village": "Village / Town",
    "post_office": "Post Office",
    "taluk": "Taluk",
    "district": "District",
    "state": "State",
    "pincode": "6-Digit PIN Code",
    "landmark": "Landmark",
}


def _clean_str(val: Any) -> str:
    if val is None or isinstance(val, bool):
        return ""
    if isinstance(val, (int, float)):
        return str(val).strip()
    if not isinstance(val, str):
        return ""
    collapsed = re.sub(r"\s+", " ", val.strip())
    return collapsed.strip(" ,;")


def _split_clean_tokens(value: str) -> List[str]:
    if not value:
        return []
    tokens = []
    for raw in value.split(","):
        cleaned = re.sub(r"\s+", " ", raw.strip(" \t\r\n;"))
        if cleaned:
            tokens.append(cleaned)
    return tokens


def format_delivery_address(fields: Dict[str, Any]) -> str:
    """Builds a readable single-line address without empty tokens, duplicate tokens, or duplicate commas."""
    ordered_keys = (
        "house_number",
        "apartment_number",
        "street_name",
        "street_address",
        "shipping_address",
        "village",
        "post_office",
        "taluk",
        "district",
        "state",
        "pincode",
    )
    parts: List[str] = []
    seen_lower: set[str] = set()
    for key in ordered_keys:
        val = _clean_str(fields.get(key))
        if not val:
            continue
        for token in _split_clean_tokens(val):
            low = token.lower()
            if low in seen_lower:
                continue
            seen_lower.add(low)
            parts.append(token)
    return ", ".join(parts)


def extract_address_fields(source: Any, fallback_name: Optional[str] = None, fallback_phone: Optional[str] = None) -> Dict[str, Any]:
    """Normalizes field aliases from a dict or Pydantic model into a canonical dictionary."""
    if hasattr(source, "model_dump"):
        data = source.model_dump()
    elif isinstance(source, dict):
        data = dict(source)
    else:
        data = {}

    def pick(*keys: str) -> str:
        for k in keys:
            v = _clean_str(data.get(k))
            if v:
                return v
        return ""

    raw_pin = None
    for pk in ("pincode", "pin_code", "postal_code", "zip_code"):
        if pk in data and data.get(pk) is not None and data.get(pk) != "":
            raw_pin = data.get(pk)
            break

    street_primary = pick("street_address", "shipping_address", "address_line_1")
    house_number = pick("house_number", "house_no", "door_no", "plot_number", "house_or_plot")
    apartment_number = pick("apartment_number", "apartment", "flat_no", "building")
    street_name = pick("street_name", "street")
    village = pick("village", "village_or_town", "town", "locality", "city")
    post_office = pick("post_office", "post", "po")
    taluk = pick("taluk", "tehsil", "sub_district", "block")
    district = pick("district")
    state = pick("state")
    landmark = pick("landmark")
    delivery_instructions = pick("delivery_instructions", "instructions")
    recipient_name = pick("recipient_name", "name", "full_name") or _clean_str(fallback_name)
    recipient_phone = pick("recipient_phone", "phone", "mobile", "phone_number") or _clean_str(fallback_phone)

    normalized: Dict[str, Any] = {
        "label": pick("label") or "Farm",
        "address_type": pick("address_type") or "Farm",
        "recipient_name": recipient_name,
        "phone": recipient_phone,
        "recipient_phone": recipient_phone,
        "house_number": house_number,
        "apartment_number": apartment_number,
        "street_name": street_name,
        "street_address": street_primary,
        "shipping_address": street_primary,
        "village": village,
        "post_office": post_office,
        "taluk": taluk,
        "district": district,
        "state": state,
        "raw_pincode": raw_pin,
        "pincode": _clean_str(raw_pin) if isinstance(raw_pin, str) else "",
        "landmark": landmark,
        "delivery_instructions": delivery_instructions,
        "is_default": bool(data.get("is_default", False)),
    }

    if not normalized["street_address"]:
        # Build clean primary line from house/apartment/street or rural village/post_office when street_address omitted
        primary_tokens = {
            "house_number": house_number,
            "apartment_number": apartment_number,
            "street_name": street_name,
        }
        if not (house_number or street_name):
            primary_tokens["village"] = village
            primary_tokens["post_office"] = post_office
        normalized["street_address"] = format_delivery_address(primary_tokens)
        normalized["shipping_address"] = normalized["street_address"]

    normalized["formatted_address"] = format_delivery_address(normalized)
    return normalized


def validate_indian_pincode(raw_pin: Any, *, required: bool = False) -> Tuple[Optional[str], Optional[str]]:
    """
    Validates Indian PIN code strictly as a 6-digit string (^[1-9]\\d{5}$).
    Returns (clean_pin_or_none, error_message_or_none).
    """
    if raw_pin is None or (isinstance(raw_pin, str) and not raw_pin.strip()):
        if required:
            return None, "Please enter a valid 6-digit Indian PIN code."
        return None, None

    if not isinstance(raw_pin, str):
        return None, "PIN code must be provided as a 6-digit string."

    cleaned = raw_pin.strip()
    if not INDIAN_PIN_RE.match(cleaned):
        return None, "Please enter a valid 6-digit Indian postal PIN code (cannot start with 0)."

    return cleaned, None


def validate_delivery_address(
    source: Any,
    *,
    require_pincode: bool = False,
    require_structured_rural_or_street: bool = True,
    fallback_location: Optional[str] = None,
    fallback_name: Optional[str] = None,
    fallback_phone: Optional[str] = None,
) -> Tuple[bool, Dict[str, Any], Dict[str, str], List[str], str]:
    """
    Validates normalized rural or urban delivery address.
    Returns (is_valid, normalized_fields, field_errors, missing_fields, summary_message).
    """
    fields = extract_address_fields(source, fallback_name=fallback_name, fallback_phone=fallback_phone)
    field_errors: Dict[str, str] = {}
    missing_fields: List[str] = []

    raw_pin = fields.get("raw_pincode")
    # If explicit pincode omitted, check if a valid 6-digit Indian PIN is embedded in shipping_address
    if (raw_pin is None or (isinstance(raw_pin, str) and not raw_pin.strip())) and fields.get("formatted_address"):
        match = EMBEDDED_PIN_RE.search(fields["formatted_address"])
        if match:
            raw_pin = match.group(1)

    pin_val, pin_err = validate_indian_pincode(raw_pin, required=require_pincode)
    if pin_err:
        field_errors["pincode"] = pin_err
        missing_fields.append("pincode")
    fields["pincode"] = pin_val or ""

    # Rebuild formatted_address cleanly with verified pin_val
    fields["formatted_address"] = format_delivery_address(fields)

    has_premise = bool(
        fields["house_number"]
        or fields["street_name"]
        or fields["street_address"]
        or fields["village"]
    )
    has_rural_region = bool(fields["village"] and (fields["district"] or fields["taluk"] or fields["post_office"]))
    has_urban_region = bool(
        (fields["street_address"] or fields["street_name"] or fields["house_number"])
        and (fields["district"] or fields["village"] or fields["pincode"])
    )

    meaningful_len = len(re.sub(r"[\s,;-]+", "", fields["formatted_address"]))

    if not fields["formatted_address"] and fallback_location and _clean_str(fallback_location):
        fields["formatted_address"] = _clean_str(fallback_location)
        fields["street_address"] = fields["formatted_address"]
        meaningful_len = len(re.sub(r"[\s,;-]+", "", fields["formatted_address"]))

    if not has_premise or meaningful_len < 5:
        if not fields["village"] and not fields["street_address"] and not fields["house_number"]:
            field_errors["village"] = "Enter your village/town, house number, or street address."
            missing_fields.append("village")
        else:
            field_errors["street_address"] = "Please include your village, post office, or district alongside house/plot number."
            missing_fields.append("street_address")
    elif require_structured_rural_or_street:
        raw_src = source.model_dump() if hasattr(source, "model_dump") else (source if isinstance(source, dict) else {})
        explicit_street = bool(
            _clean_str(raw_src.get("street_address"))
            or _clean_str(raw_src.get("shipping_address"))
            or _clean_str(raw_src.get("address_line_1"))
            or fields["street_name"]
        )
        # Rural address without a street/manual address line must include district, taluk, or post office
        if fields["village"] and not explicit_street and not (fields["district"] or fields["taluk"] or fields["post_office"]):
            field_errors["district"] = "Please enter your district, taluk, or post office."
            missing_fields.append("district")
        else:
            only_tiny_house = (
                bool(fields["house_number"] or fields["street_address"])
                and len(fields["street_address"] or fields["house_number"]) < 5
                and not (fields["village"] or fields["district"] or fields["taluk"] or fields["post_office"])
            )
            if only_tiny_house:
                field_errors["district"] = "Please enter your district, taluk, or post office."
                missing_fields.append("district")

    if fields["phone"]:
        digits = re.sub(r"\D", "", fields["phone"])
        if len(digits) < 10 or len(digits) > 13:
            field_errors["phone"] = "Please enter a valid 10-digit Indian mobile number."
            missing_fields.append("phone")

    # Deduplicate missing_fields while keeping order
    dedup_missing: List[str] = []
    for f in missing_fields:
        if f not in dedup_missing:
            dedup_missing.append(f)

    if field_errors:
        primary_msg = next(iter(field_errors.values()))
        return False, fields, field_errors, dedup_missing, primary_msg

    return True, fields, {}, [], ""
