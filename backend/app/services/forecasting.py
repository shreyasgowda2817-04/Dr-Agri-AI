import asyncio
import csv
from datetime import datetime, timedelta, timezone
import inspect
import io
import math
import os
import re
import time
from typing import Any, Dict, List, Optional

import httpx
import numpy as np
import pandas as pd
from fastapi.params import Depends as DependsType
from pymongo import UpdateOne
from sklearn.ensemble import RandomForestRegressor

from app.core.config import _BACKEND_ENV_FILE, settings
from app.core.database import db_instance

IST = timezone(timedelta(hours=5, minutes=30))

CATEGORY_RULES = [
    ("Flowers", ("rose", "jasmine", "marigold", "chrysanthemum", "lily", "gerbera", "carnation", "lotus", "tuberose", "kakada", "mallige", "flower")),
    ("Spices", ("chilli", "chillies", "turmeric", "ginger", "garlic", "coriander", "cumin", "jeera", "pepper", "cardamom", "cloves", "tamarind", "fenugreek", "fennel", "ajwain", "nutmeg")),
    ("Pulses", ("tur", "arhar", "red gram", "green gram", "moong", "black gram", "urad", "bengal gram", "chana", "alasande", "cowpea", "avare", "gram", "lentil", "masur", "horse gram", "peas", "dal")),
    ("Cereals", ("paddy", "rice", "wheat", "maize", "ragi", "jowar", "bajra", "barley", "oats", "sorghum", "millet", "foxtail", "navane", "kodo")),
    ("Oilseeds", ("groundnut", "ground nut", "soybean", "soyabean", "sunflower", "sesame", "sesamum", "gingelly", "castor", "linseed", "mustard", "safflower", "niger", "copra")),
    ("Fruits", ("mango", "banana", "apple", "orange", "grapes", "pomegranate", "papaya", "guava", "sapota", "chikoo", "borehannu", "watermelon", "muskmelon", "karbuja", "pineapple", "coconut", "lemon", "lime", "custard apple", "jackfruit", "pear", "plum", "litchi", "mosambi")),
    ("Vegetables", ("tomato", "onion", "potato", "brinjal", "cabbage", "cauliflower", "okra", "bhindi", "beans", "carrot", "radish", "raddish", "pumpkin", "cucumber", "cucumbar", "gourd", "drumstick", "capsicum", "spinach", "beetroot", "sweet potato", "tapioca", "elephant yam", "pea")),
    ("Commercial Crops", ("arecanut", "cotton", "sugarcane", "coffee", "tea", "rubber", "tobacco", "jute", "cashew", "cocoa", "betel")),
]

CROP_MULTILINGUAL_ALIASES: Dict[str, tuple] = {
    "tomato": ("tomato", "tomatoes", "tamatar", "tamoto", "tameta", "ಟೊಮೆಟೊ", "टमाटर"),
    "onion": ("onion", "onions", "pyaz", "pyaaz", "kanda", "eerulli", "irulli", "vengayam", "ಈರುಳ್ಳಿ", "प्याज"),
    "potato": ("potato", "potatoes", "aloo", "aalu", "alu", "batata", "batate", "alugadde", "ಆಲೂಗಡ್ಡೆ", "आलू"),
    "ragi": ("ragi", "raagi", "finger millet", "nachni", "mandua", "ರಾಗಿ", "रागी"),
    "paddy": ("paddy", "rice", "dhan", "dhaan", "chawal", "bhatta", "akki", "nellu", "ಭತ್ತ", "ಅಕ್ಕಿ", "धान", "चावल"),
    "wheat": ("wheat", "gehu", "gehun", "godhi", "ಗೋಧಿ", "गेहूं"),
    "maize": ("maize", "corn", "makka", "makkai", "bhutta", "mekkejola", "ಮೆಕ್ಕೆಜೋಳ", "ಮಕ್ಕಜೋಳ", "मक्का"),
    "jowar": ("jowar", "sorghum", "jola", "ಜೋಳ", "ज्वार"),
    "bajra": ("bajra", "pearl millet", "sajje", "cumbu", "ಸಜ್ಜೆ", "बाजरा"),
    "foxtail": ("foxtail millet", "navane", "kangni", "ನವಣೆ", "कंगनी"),
    "arecanut": ("arecanut", "areca", "betelnut", "supari", "adike", "adake", "paak", "ಅಡಿಕೆ", "सुपारी"),
    "coconut": ("coconut", "copra", "nariyal", "tengu", "elaneer", "ತೆಂಗು", "ತೆಂಗಿನಕಾಯಿ", "ಎಳನೀರು", "नारियल"),
    "groundnut": ("groundnut", "peanut", "peanuts", "moongfali", "mungfali", "shengdana", "kadalekai", "shenga", "ಕಡಲೆಕಾಯಿ", "ಶೇಂಗಾ", "मूंगफली"),
    "soyabean": ("soyabean", "soybean", "soya", "ಸೋಯಾಬೀನ್", "सोयाबीन"),
    "sunflower": ("sunflower", "surajmukhi", "ಸೂರ್ಯಕಾಂತಿ", "सूरजमुखी"),
    "cotton": ("cotton", "kapas", "kappas", "hatti", "ಹತ್ತಿ", "कपास"),
    "sugarcane": ("sugarcane", "ganna", "kabbu", "jaggery", "gur", "bella", "ಕಬ್ಬು", "ಬೆಲ್ಲ", "गन्ना", "गुड़"),
    "coffee": ("coffee", "kaapi", "kafi", "arabica", "robusta", "ಕಾಫಿ", "कॉफी"),
    "tur": ("tur", "toor", "tuvar", "arhar", "red gram", "togari", "ತೊಗರಿ", "ತೊಗರಿಬೇಳೆ", "अरहर", "तूर"),
    "bengal gram": ("bengal gram", "chana", "channa", "gram", "chickpea", "kadale", "ಕಡಲೆ", "चना"),
    "green gram": ("green gram", "moong", "mung", "hesaru", "ಹೆಸರುಕಾಳು", "मूंग"),
    "black gram": ("black gram", "urad", "urd", "uddina", "ಉದ್ದಿನಕಾಳು", "उड़द"),
    "horse gram": ("horse gram", "kulthi", "huruli", "hurali", "ಹುರುಳಿ", "कुलथी"),
    "chilli": ("chilli", "chili", "chilly", "chillies", "mirch", "mirchi", "menasinkayi", "byadgi", "ಮೆಣಸಿನಕಾಯಿ", "मिर्च"),
    "turmeric": ("turmeric", "haldi", "arishina", "arisina", "ಅರಿಶಿನ", "हल्दी"),
    "ginger": ("ginger", "adrak", "sonth", "shunti", "ಶುಂಠಿ", "अदरक"),
    "garlic": ("garlic", "lahsun", "lasun", "bellulli", "ಬೆಳ್ಳುಳ್ಳಿ", "लहसुन"),
    "coriander": ("coriander", "dhaniya", "kothmir", "kottambari", "ಕೊತ್ತಂಬರಿ", "धनिया"),
    "mango": ("mango", "mangoes", "aam", "mavina", "mavu", "ಮಾವು", "ಮಾವಿನಹಣ್ಣು", "आम"),
    "banana": ("banana", "bananas", "kela", "balehannu", "bale", "yelakki", "elakki", "ಬಾಳೆಹಣ್ಣು", "केला"),
    "pomegranate": ("pomegranate", "anar", "dalimbe", "daalimbe", "ದಾಳಿಂಬೆ", "अनार"),
    "grapes": ("grapes", "angoor", "drakshi", "ದ್ರಾಕ್ಷಿ", "अंगूर"),
    "sapota": ("sapota", "chikoo", "chiku", "chikoos", "ಸಪೋಟ", "ಚಿಕ್ಕು", "चीकू"),
    "mousambi": ("mousambi", "mosambi", "sweet lime", "ಮೂಸಂಬಿ", "मौसंबी"),
    "rose": ("rose", "gulab", "gulabi", "ಗುಲಾಬಿ", "गुलाब"),
    "jasmine": ("jasmine", "mallige", "kakada", "chameli", "mogra", "ಮಲ್ಲಿಗೆ", "चमेली"),
    "marigold": ("marigold", "genda", "chendu", "ಚೆಂಡು ಹೂ", "गेंदा"),
    "ladies finger": ("ladies finger", "lady finger", "okra", "bhindi", "bhendi", "bendekai", "ಬೆಂಡೆಕಾಯಿ", "भिंडी"),
    "bottle gourd": ("bottle gourd", "lauki", "ghiya", "dudhi", "sorekayi", "ಸೋರೆಕಾಯಿ", "लौकी"),
    "bitter gourd": ("bitter gourd", "karela", "hagalkai", "ಹಾಗಲಕಾಯಿ", "करेला"),
    "beans": ("beans", "french beans", "cluster beans", "avare", "ಬೀನ್ಸ್", "फलियां"),
    "brinjal": ("brinjal", "eggplant", "aubergine", "baingan", "badanekai", "ಬದನೆಕಾಯಿ", "बैंगन"),
    "cabbage": ("cabbage", "patta gobhi", "band gobhi", "elekosu", "ಎಲೆಕೋಸು", "पत्ता गोभी"),
    "cauliflower": ("cauliflower", "phool gobhi", "gobi", "hookosu", "ಹೂಕೋಸು", "फूलगोभी"),
    "carrot": ("carrot", "carrots", "gajar", "gajjari", "ಕ್ಯಾರೆಟ್", "गाजर"),
}

_NLP_STOPWORDS = {
    "what", "whats", "is", "the", "of", "for", "in", "at", "to", "on", "show", "me",
    "find", "get", "check", "search", "tell", "price", "prices", "rate", "rates",
    "cost", "market", "mandi", "apmc", "today", "live", "current", "latest", "crop",
    "commodity", "ka", "ki", "ke", "se", "bhav", "daam", "batao", "dikhao", "bele",
    "dhara", "torisu", "ಬೆಲೆ", "ದರ", "ತೋರಿಸು", "भाव", "दाम", "रेट", "बताओ", "मंडी",
}


def _levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    al, bl = len(a), len(b)
    if al == 0:
        return bl
    if bl == 0:
        return al
    dp = [[0] * (bl + 1) for _ in range(al + 1)]
    for i in range(al + 1):
        dp[i][0] = i
    for j in range(bl + 1):
        dp[0][j] = j
    for i in range(1, al + 1):
        for j in range(1, bl + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            dp[i][j] = min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                dp[i][j] = min(dp[i][j], dp[i - 2][j - 2] + 1)
    return dp[al][bl]


def _singularize(word: str) -> str:
    if word.endswith("ies") and len(word) > 4:
        return f"{word[:-3]}y"
    if word.endswith("oes") and len(word) > 4:
        return word[:-2]
    if word.endswith("es") and len(word) > 4 and not word.endswith("ses"):
        return word[:-1]
    if word.endswith("s") and len(word) > 4 and not word.endswith("ss"):
        return word[:-1]
    return word


def classify_commodity_category(commodity_name: Optional[str]) -> str:
    low = str(commodity_name or "").strip().lower()
    if not low:
        return "Other Crops"
    for category, keywords in CATEGORY_RULES:
        if any(kw in low for kw in keywords):
            return category
    return "Other Crops"


def resolve_multilingual_search_terms(search: Optional[str]) -> List[str]:
    q_raw = str(search or "").strip().lower()
    if not q_raw:
        return []
    cleaned = re.sub(r"[?!.,;:'\"/()\[\]{}]+", " ", q_raw).strip()
    words = [w for w in cleaned.split() if w]
    meaningful = [w for w in words if w not in _NLP_STOPWORDS] or words
    normalized = " ".join(meaningful).strip()

    query_tokens = {normalized}
    for w in meaningful:
        query_tokens.add(w)
        query_tokens.add(_singularize(w))

    terms = set(query_tokens)
    direct_matched_entries = []
    fuzzy_matched_entries = []

    for canonical, aliases in CROP_MULTILINGUAL_ALIASES.items():
        alias_lows = [a.lower() for a in aliases]
        is_direct = False
        is_fuzzy = False
        for tok in query_tokens:
            if any(
                (tok == a)
                or ((len(tok) >= 3 or not tok.isascii()) and tok in a)
                or ((len(a) >= 3 or not a.isascii()) and a in tok)
                for a in alias_lows
            ):
                is_direct = True
                break
            if len(tok) >= 4 and tok.isascii():
                for a in alias_lows:
                    if len(a) >= 4 and a.isascii():
                        max_d = 2 if min(len(a), len(tok)) >= 8 else 1
                        if abs(len(a) - len(tok)) <= max_d and _levenshtein(a, tok) <= max_d:
                            is_fuzzy = True
                            break
        if is_direct:
            direct_matched_entries.append((canonical, alias_lows))
        elif is_fuzzy:
            fuzzy_matched_entries.append((canonical, alias_lows))

    # Only use fuzzy expansion when no direct alias/crop token matched (prevents 'potatoes' matching 'tomatoes')
    for canonical, alias_lows in (direct_matched_entries or fuzzy_matched_entries):
        terms.add(canonical)
        terms.update(alias_lows)
    return list(terms)


def _matches_nlp_text(candidate_texts: List[str], search_terms: List[str], raw_search: Optional[str]) -> bool:
    if not search_terms:
        return True
    combined_words = set()
    for text in candidate_texts:
        low = str(text or "").lower()
        for term in search_terms:
            if term and term in low:
                return True
        for w in re.split(r"[^a-z0-9\u0900-\u0cff]+", low):
            if len(w) >= 4:
                combined_words.add(w)
    # Fuzzy check against market/district/crop words directly for typos like 'tomtao' or 'banglore'
    q_norm = " ".join(
        w for w in re.sub(r"[?!.,;:'\"/()\[\]{}]+", " ", str(raw_search or "").lower()).split()
        if w and w not in _NLP_STOPWORDS
    )
    for tok in (q_norm.split() if q_norm else []):
        if len(tok) >= 4 and tok.isascii():
            max_d = 2 if len(tok) >= 7 else 1
            if any(abs(len(w) - len(tok)) <= max_d and _levenshtein(w, tok) <= max_d for w in combined_words):
                return True
    return False


def _get_data_gov_api_key() -> str:
    return (getattr(settings, "DATA_GOV_API_KEY", None) or "").strip()


def _ci_exact(value: str):
    return re.compile(f"^{re.escape(str(value or '').strip())}$", re.IGNORECASE)


def _is_demo_source(source_text: Optional[str]) -> bool:
    low = str(source_text or "").lower()
    return "demo" in low or "seed" in low or "simulat" in low


def _normalize_label(raw: Any) -> str:
    return re.sub(r"\s+", " ", str(raw or "").strip())


def _normalize_commodity(raw: Any) -> str:
    clean = _normalize_label(raw)
    if not clean:
        return ""
    if clean.islower() or clean.isupper():
        return " ".join(part.capitalize() for part in clean.split(" "))
    return clean


def _parse_market_date(raw_date: Any) -> datetime:
    if isinstance(raw_date, datetime):
        return raw_date.replace(tzinfo=None)
    text = str(raw_date or "").strip()
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d-%b-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(text[:11], fmt)
        except ValueError:
            continue
    return datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)


def _parse_market_date_strict(raw_date: Any) -> Optional[datetime]:
    if isinstance(raw_date, datetime):
        return raw_date.replace(tzinfo=None, hour=0, minute=0, second=0, microsecond=0)
    text = str(raw_date or "").strip()
    if not text:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d-%b-%Y", "%Y/%m/%d"):
        try:
            length = 11 if "%b" in fmt else 10
            return datetime.strptime(text[:length], fmt)
        except ValueError:
            continue
    return None


async def _maybe_await(value: Any) -> Any:
    if inspect.isawaitable(value):
        return await value
    return value


class MarketForecastingService:
    MIN_REQUIRED_HISTORY = 30
    CATALOG_CACHE_TTL_SECONDS = 600

    def __init__(self):
        self._catalog_cache: Optional[Dict[str, Any]] = None
        self._catalog_cache_ts: float = 0.0
        self._catalog_cache_db_id: Optional[int] = None

    def invalidate_cache(self):
        self._catalog_cache = None
        self._catalog_cache_ts = 0.0
        self._catalog_cache_db_id = None

    def _get_db(self, db=None):
        if db is not None and not isinstance(db, DependsType):
            return db
        return db_instance.db

    async def _record_sync_status(self, active_db, fields: Dict[str, Any]) -> None:
        if active_db is None:
            return
        try:
            await _maybe_await(
                active_db["market_sync_status"].update_one(
                    {"_id": "agmarknet_sync"},
                    {"$set": fields},
                    upsert=True,
                )
            )
            log_entry = {
                "timestamp": fields.get("last_sync_attempt_at") or datetime.now(timezone.utc).isoformat(),
                "status": fields.get("status") or "unknown",
                "records_synced": int(fields.get("records_synced") or 0),
                "pages_fetched": int(fields.get("pages_fetched") or 0),
                "error": fields.get("last_error"),
                "source": fields.get("source"),
            }
            if hasattr(active_db["market_sync_logs"], "insert_one"):
                await _maybe_await(active_db["market_sync_logs"].insert_one(log_entry))
        except Exception:
            pass

    async def get_sync_status(self, db=None) -> Dict[str, Any]:
        active_db = self._get_db(db)
        live_api_configured = bool(_get_data_gov_api_key())
        resource_id = getattr(settings, "DATA_GOV_AGMARKNET_RESOURCE_ID", "9ef84268-d588-465a-a308-a864a43d0070")
        default_status: Dict[str, Any] = {
            "live_api_configured": live_api_configured,
            "resource_id": resource_id,
            "status": "idle" if live_api_configured else "unconfigured",
            "last_sync_attempt_at": None,
            "last_successful_sync_at": None,
            "records_synced": 0,
            "pages_fetched": 0,
            "total_available": None,
            "last_error": None,
            "sync_logs": [],
        }
        if active_db is None:
            return default_status
        try:
            doc = await _maybe_await(active_db["market_sync_status"].find_one({"_id": "agmarknet_sync"}))
            logs: List[dict] = []
            try:
                logs_cur = active_db["market_sync_logs"].find({}).sort("timestamp", -1)
                if hasattr(logs_cur, "to_list"):
                    raw_logs = await _maybe_await(logs_cur.to_list(length=20))
                    if isinstance(raw_logs, list):
                        for item in raw_logs:
                            clean_log = dict(item)
                            clean_log.pop("_id", None)
                            logs.append(clean_log)
            except Exception:
                logs = []

            if isinstance(doc, dict):
                merged = {**default_status, **{k: v for k, v in doc.items() if k != "_id"}}
                merged["live_api_configured"] = live_api_configured
                merged["resource_id"] = resource_id
                merged["sync_logs"] = logs
                if not live_api_configured and merged.get("status") not in ("ok",):
                    merged["status"] = "unconfigured"
                return merged
            default_status["sync_logs"] = logs
        except Exception:
            pass
        return default_status

    async def _upsert_ogd_records(
        self,
        active_db,
        records: List[dict],
        seen_keys: set,
        *,
        default_state: Optional[str] = None,
        default_commodity: Optional[str] = None,
        source_label: str = "Agmarknet Official Live API",
    ) -> int:
        if active_db is None or not records:
            return 0
        col = active_db["market_prices"]
        use_bulk = hasattr(col, "bulk_write") and "Mock" not in type(col).__name__
        page_groups: Dict[tuple, dict] = {}
        single_ops = []
        now_utc = datetime.now(timezone.utc)

        for rec in records:
            try:
                rec_state = _normalize_label(rec.get("state") or rec.get("State") or default_state or "")
                rec_dist = _normalize_label(rec.get("district") or rec.get("District") or "")
                rec_market = _normalize_label(rec.get("market") or rec.get("Market") or "")
                rec_crop = _normalize_commodity(rec.get("commodity") or rec.get("Commodity") or default_commodity or "")
                rec_variety = _normalize_label(rec.get("variety") or rec.get("Variety") or "FAQ") or "FAQ"
                rec_grade = _normalize_label(rec.get("grade") or rec.get("Grade") or "FAQ") or "FAQ"
                modal_val = float(rec.get("modal_price") or rec.get("Modal_Price") or 0)
                min_val = float(rec.get("min_price") or rec.get("Min_Price") or modal_val or 0)
                max_val = float(rec.get("max_price") or rec.get("Max_Price") or modal_val or 0)
                if not (rec_state and rec_dist and rec_market and rec_crop) or modal_val <= 0:
                    continue

                raw_dt = rec.get("arrival_date") or rec.get("Arrival_Date")
                arr_dt = _parse_market_date(raw_dt)
                dedup_id = (
                    rec_state.lower(),
                    rec_dist.lower(),
                    rec_market.lower(),
                    rec_crop.lower(),
                    arr_dt.strftime("%Y-%m-%d"),
                    rec_variety.lower(),
                    rec_grade.lower(),
                )
                if dedup_id in seen_keys:
                    continue
                seen_keys.add(dedup_id)

                doc = {
                    "state": rec_state,
                    "district": rec_dist,
                    "market": rec_market,
                    "commodity": rec_crop,
                    "variety": rec_variety,
                    "grade": rec_grade,
                    "min_price": round(min_val, 2),
                    "max_price": round(max_val, 2),
                    "modal_price": round(modal_val, 2),
                    "unit": "Quintal",
                    "date": arr_dt,
                    "source": source_label,
                    "fetched_at": now_utc,
                }
                if use_bulk:
                    group_key = (rec_state, rec_dist, rec_market, rec_crop, arr_dt)
                    entry = page_groups.get(group_key)
                    if entry is None:
                        page_groups[group_key] = {
                            "doc": doc,
                            "modal_samples": [doc["modal_price"]],
                            "varieties": {rec_variety},
                            "grades": {rec_grade},
                        }
                    else:
                        entry["doc"]["min_price"] = min(entry["doc"]["min_price"], doc["min_price"])
                        entry["doc"]["max_price"] = max(entry["doc"]["max_price"], doc["max_price"])
                        entry["modal_samples"].append(doc["modal_price"])
                        entry["doc"]["modal_price"] = round(float(np.median(entry["modal_samples"])), 2)
                        entry["varieties"].add(rec_variety)
                        entry["grades"].add(rec_grade)
                else:
                    single_ops.append((doc, rec_variety, rec_grade))
            except Exception:
                continue

        if use_bulk and page_groups:
            bulk_ops = [
                UpdateOne(
                    {
                        "state": grp["doc"]["state"],
                        "district": grp["doc"]["district"],
                        "market": grp["doc"]["market"],
                        "commodity": grp["doc"]["commodity"],
                        "date": grp["doc"]["date"],
                    },
                    {
                        "$set": grp["doc"],
                        "$addToSet": {
                            "varieties": {"$each": sorted(grp["varieties"])},
                            "grades": {"$each": sorted(grp["grades"])},
                        },
                    },
                    upsert=True,
                )
                for grp in page_groups.values()
            ]
            await _maybe_await(col.bulk_write(bulk_ops, ordered=False))
            return len(bulk_ops)

        written = 0
        for doc, rv, rg in single_ops:
            await _maybe_await(
                col.update_one(
                    {
                        "state": doc["state"],
                        "district": doc["district"],
                        "market": doc["market"],
                        "commodity": doc["commodity"],
                        "date": doc["date"],
                    },
                    {
                        "$set": doc,
                        "$addToSet": {
                            "varieties": rv,
                            "grades": rg,
                        },
                    },
                    upsert=True,
                )
            )
            written += 1
        return written

    async def fetch_historical_agmarknet_series(
        self,
        state: str,
        district: str,
        market: str,
        commodity: str,
        max_pages: int = 3,
        db=None,
    ) -> int:
        """
        Hydrates genuine historical daily Agmarknet prices from data.gov.in historical dataset
        (35985678-0d79-46b4-9ed6-6f13308a1d24) when fewer than MIN_REQUIRED_HISTORY days exist locally.
        Never fabricates prices or alters market/district attribution.
        """
        api_key = _get_data_gov_api_key()
        active_db = self._get_db(db)
        if not api_key or active_db is None:
            return 0

        hist_rid = getattr(
            settings,
            "DATA_GOV_HISTORICAL_RESOURCE_ID",
            "35985678-0d79-46b4-9ed6-6f13308a1d24",
        )
        url = f"https://api.data.gov.in/resource/{hist_rid}"
        page_limit = 500
        seen_keys = set()
        total_written = 0

        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                base_params: Dict[str, Any] = {
                    "api-key": api_key,
                    "format": "json",
                    "limit": page_limit,
                    "filters[State]": state.strip(),
                    "filters[District]": district.strip(),
                    "filters[Market]": market.strip(),
                    "filters[Commodity]": commodity.strip(),
                }
                probe = await client.get(
                    url,
                    params={**base_params, "offset": 0},
                    headers={"User-Agent": "DrAgriAI/1.0"},
                )
                if probe.status_code != 200:
                    return 0

                payload0 = probe.json() or {}
                total_avail = int(payload0.get("total") or 0)
                first_recs = payload0.get("records") or []

                # Prefer most recent window when a mandi has multi-year history
                if total_avail > page_limit * max_pages:
                    start_offset = max(0, total_avail - (page_limit * max_pages))
                    offset = start_offset
                else:
                    total_written += await self._upsert_ogd_records(
                        active_db,
                        first_recs,
                        seen_keys,
                        default_state=state,
                        default_commodity=commodity,
                        source_label="Agmarknet Historical OGD API",
                    )
                    offset = len(first_recs)

                fetched_pages = 0 if total_avail > page_limit * max_pages else 1
                while fetched_pages < max_pages and offset < total_avail:
                    res = await client.get(
                        url,
                        params={**base_params, "offset": offset},
                        headers={"User-Agent": "DrAgriAI/1.0"},
                    )
                    if res.status_code != 200:
                        break
                    recs = (res.json() or {}).get("records") or []
                    if not recs:
                        break
                    total_written += await self._upsert_ogd_records(
                        active_db,
                        recs,
                        seen_keys,
                        default_state=state,
                        default_commodity=commodity,
                        source_label="Agmarknet Historical OGD API",
                    )
                    offset += len(recs)
                    fetched_pages += 1
                    if len(recs) < page_limit:
                        break
        except Exception:
            return total_written

        if total_written > 0:
            self.invalidate_cache()
        return total_written

    async def sync_live_agmarknet_rates(
        self,
        state: Optional[str] = None,
        commodity: Optional[str] = None,
        district: Optional[str] = None,
        market: Optional[str] = None,
        limit: int = 1000,
        max_pages: int = 200,
        db=None,
    ) -> Dict[str, Any]:
        """
        Syncs full paginated mandi arrival prices from India OGD (api.data.gov.in / Agmarknet)
        ONLY when DATA_GOV_API_KEY is configured. Never fabricates live rates.
        """
        api_key = _get_data_gov_api_key()
        active_db = self._get_db(db)
        now_iso = datetime.now(timezone.utc).isoformat()

        if not api_key:
            await self._record_sync_status(
                active_db,
                {
                    "status": "unconfigured",
                    "last_sync_attempt_at": now_iso,
                    "last_error": None,
                },
            )
            return {
                "synced": 0,
                "pages_fetched": 0,
                "total_available": 0,
                "live_api_configured": False,
                "source": None,
                "status": "unconfigured",
            }

        resource_id = getattr(settings, "DATA_GOV_AGMARKNET_RESOURCE_ID", "9ef84268-d588-465a-a308-a864a43d0070")
        url = f"https://api.data.gov.in/resource/{resource_id}"
        page_limit = max(1, min(int(limit or 1000), 1000))
        page_cap = max(1, min(int(max_pages or 200), 500))

        inserted_or_updated = 0
        pages_fetched = 0
        total_available: Optional[int] = None
        seen_keys = set()
        sync_error: Optional[str] = None

        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                offset = 0
                while pages_fetched < page_cap:
                    params: Dict[str, Any] = {
                        "api-key": api_key,
                        "format": "json",
                        "limit": page_limit,
                        "offset": offset,
                    }
                    if state and state.strip():
                        params["filters[state]"] = state.strip()
                    if commodity and commodity.strip() and commodity.strip().lower() != "all":
                        params["filters[commodity]"] = commodity.strip()
                    if district and district.strip():
                        params["filters[district]"] = district.strip()
                    if market and market.strip():
                        params["filters[market]"] = market.strip()

                    res = None
                    last_exc: Optional[Exception] = None
                    for attempt in range(3):
                        try:
                            res = await client.get(
                                url,
                                params=params,
                                headers={"User-Agent": "DrAgriAI/1.0"},
                            )
                            if res.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                                await asyncio.sleep(0.15 * (attempt + 1))
                                continue
                            break
                        except (httpx.TimeoutException, httpx.TransportError) as exc:
                            last_exc = exc
                            if attempt < 2:
                                await asyncio.sleep(0.15 * (attempt + 1))
                                continue

                    if res is None:
                        sync_error = str(last_exc or "Network failure contacting data.gov.in")
                        break
                    if res.status_code != 200:
                        sync_error = f"HTTP {res.status_code}"
                        break

                    payload = res.json() or {}
                    records = payload.get("records") or []
                    if total_available is None and payload.get("total") is not None:
                        try:
                            total_available = int(payload.get("total"))
                        except (TypeError, ValueError):
                            total_available = None

                    pages_fetched += 1
                    if not records:
                        break

                    inserted_or_updated += await self._upsert_ogd_records(
                        active_db,
                        records,
                        seen_keys,
                        default_state=state,
                        default_commodity=commodity,
                        source_label="Agmarknet Official Live API",
                    )

                    offset += len(records)
                    if len(records) < page_limit:
                        break
                    if total_available is not None and offset >= total_available:
                        break
        except Exception as exc:
            sync_error = str(exc)

        if sync_error and inserted_or_updated == 0:
            await self._record_sync_status(
                active_db,
                {
                    "status": "error",
                    "last_sync_attempt_at": now_iso,
                    "last_error": sync_error,
                    "pages_fetched": pages_fetched,
                },
            )
            return {
                "synced": 0,
                "pages_fetched": pages_fetched,
                "total_available": total_available,
                "live_api_configured": True,
                "error": sync_error,
                "status": "error",
            }

        self.invalidate_cache()
        status_payload = {
            "status": "ok" if not sync_error else "partial",
            "last_sync_attempt_at": now_iso,
            "last_successful_sync_at": datetime.now(timezone.utc).isoformat(),
            "records_synced": inserted_or_updated,
            "pages_fetched": pages_fetched,
            "total_available": total_available,
            "source": "Agmarknet Official Live API",
            "last_error": sync_error,
        }
        await self._record_sync_status(active_db, status_payload)

        return {
            "synced": inserted_or_updated,
            "pages_fetched": pages_fetched,
            "total_available": total_available,
            "live_api_configured": True,
            "source": "Agmarknet Official Live API",
            "status": status_payload["status"],
            "last_successful_sync_at": status_payload["last_successful_sync_at"],
            **({"error": sync_error} if sync_error else {}),
        }

    async def import_verified_csv(
        self,
        csv_content: str,
        source_label: str = "Verified Historical CSV Dataset",
        db=None,
    ) -> Dict[str, Any]:
        """
        Validates and imports historical Agmarknet/APMC CSV datasets into MongoDB `market_prices`.
        Rejects missing locations/commodities, invalid dates, and non-positive or inconsistent prices.
        """
        active_db = self._get_db(db)
        text = (csv_content or "").strip()
        if not text:
            return {"imported": 0, "skipped": 0, "errors": ["CSV file is empty."], "status": "error"}

        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames:
            return {"imported": 0, "skipped": 0, "errors": ["CSV header row is missing."], "status": "error"}

        imported = 0
        skipped = 0
        errors: List[str] = []
        seen_keys = set()

        def _pick(row_norm: Dict[str, str], *aliases: str) -> str:
            for a in aliases:
                if a in row_norm and row_norm[a] != "":
                    return row_norm[a]
            return ""

        for row_idx, raw_row in enumerate(reader, start=2):
            row_norm = {
                re.sub(r"[^a-z0-9]+", "_", str(k or "").strip().lower()).strip("_"): str(v or "").strip()
                for k, v in (raw_row or {}).items()
                if k is not None
            }
            rec_state = _normalize_label(_pick(row_norm, "state", "state_name"))
            rec_dist = _normalize_label(_pick(row_norm, "district", "district_name"))
            rec_market = _normalize_label(_pick(row_norm, "market", "market_name", "mandi"))
            rec_crop = _normalize_commodity(_pick(row_norm, "commodity", "crop"))
            rec_variety = _normalize_label(_pick(row_norm, "variety")) or "FAQ"
            rec_grade = _normalize_label(_pick(row_norm, "grade")) or "FAQ"
            raw_dt = _pick(row_norm, "arrival_date", "date", "price_date", "reported_date")
            arr_dt = _parse_market_date_strict(raw_dt)

            if not (rec_state and rec_dist and rec_market and rec_crop):
                skipped += 1
                if len(errors) < 20:
                    errors.append(f"Row {row_idx}: missing required state, district, market, or commodity.")
                continue
            if arr_dt is None:
                skipped += 1
                if len(errors) < 20:
                    errors.append(f"Row {row_idx}: invalid arrival date '{raw_dt}'.")
                continue

            try:
                modal_val = float(_pick(row_norm, "modal_price", "modal_x0020_price", "modal_price_rs_quintal"))
                raw_min = _pick(row_norm, "min_price", "min_x0020_price", "min_price_rs_quintal")
                raw_max = _pick(row_norm, "max_price", "max_x0020_price", "max_price_rs_quintal")
                min_val = float(raw_min) if raw_min else modal_val
                max_val = float(raw_max) if raw_max else modal_val
            except (TypeError, ValueError):
                skipped += 1
                if len(errors) < 20:
                    errors.append(f"Row {row_idx}: non-numeric price value.")
                continue

            if modal_val <= 0 or min_val <= 0 or max_val <= 0 or min_val > modal_val or modal_val > max_val:
                skipped += 1
                if len(errors) < 20:
                    errors.append(f"Row {row_idx}: inconsistent or non-positive prices ({min_val}/{modal_val}/{max_val}).")
                continue

            dedup_id = (
                rec_state.lower(),
                rec_dist.lower(),
                rec_market.lower(),
                rec_crop.lower(),
                arr_dt.strftime("%Y-%m-%d"),
                rec_variety.lower(),
                rec_grade.lower(),
            )
            if dedup_id in seen_keys:
                skipped += 1
                continue
            seen_keys.add(dedup_id)

            doc = {
                "state": rec_state,
                "district": rec_dist,
                "market": rec_market,
                "commodity": rec_crop,
                "variety": rec_variety,
                "grade": rec_grade,
                "min_price": round(min_val, 2),
                "max_price": round(max_val, 2),
                "modal_price": round(modal_val, 2),
                "unit": _normalize_label(_pick(row_norm, "unit")) or "Quintal",
                "date": arr_dt,
                "source": source_label,
                "fetched_at": datetime.now(timezone.utc),
            }
            if active_db is not None:
                await _maybe_await(
                    active_db["market_prices"].update_one(
                        {
                            "state": rec_state,
                            "district": rec_dist,
                            "market": rec_market,
                            "commodity": rec_crop,
                            "date": arr_dt,
                        },
                        {
                            "$set": doc,
                            "$addToSet": {
                                "varieties": rec_variety,
                                "grades": rec_grade,
                            },
                        },
                        upsert=True,
                    )
                )
            imported += 1

        if imported > 0:
            self.invalidate_cache()
            await self._record_sync_status(
                active_db,
                {
                    "status": "ok",
                    "last_successful_sync_at": datetime.now(timezone.utc).isoformat(),
                    "records_synced": imported,
                    "source": source_label,
                    "last_error": None,
                },
            )

        return {
            "imported": imported,
            "skipped": skipped,
            "errors": errors,
            "source": source_label,
            "status": "ok" if imported > 0 else "error",
        }

    async def get_distinct_commodities(
        self,
        state: Optional[str] = None,
        district: Optional[str] = None,
        market: Optional[str] = None,
        category: Optional[str] = None,
        search: Optional[str] = None,
        db=None,
    ) -> Dict[str, Any]:
        """Retrieves distinct commodities directly from the complete MongoDB collection."""
        active_db = self._get_db(db)
        if active_db is None:
            return {
                "commodities": [],
                "count": 0,
                "state": state,
                "district": district,
                "market": market,
                "category": category,
                "commodity_categories": {},
            }

        query: Dict[str, Any] = {}
        if state and state.strip() and state.strip().lower() != "all":
            query["state"] = _ci_exact(state)
        if district and district.strip() and district.strip().lower() != "all":
            query["district"] = _ci_exact(district)
        if market and market.strip() and market.strip().lower() != "all":
            query["market"] = _ci_exact(market)

        commodities: Optional[List[str]] = None
        try:
            raw = await _maybe_await(active_db["market_prices"].distinct("commodity", query))
            if isinstance(raw, list):
                commodities = sorted(
                    {_normalize_commodity(c) for c in raw if _normalize_commodity(c)},
                    key=str.lower,
                )
        except Exception:
            commodities = None

        if commodities is None:
            cursor = active_db["market_prices"].find(query, {"commodity": 1})
            docs = await _maybe_await(cursor.to_list(length=None)) if hasattr(cursor, "to_list") else []
            if not isinstance(docs, list):
                docs = []
            commodities = sorted(
                {_normalize_commodity(d.get("commodity")) for d in docs if _normalize_commodity(d.get("commodity"))},
                key=str.lower,
            )

        if category and category.strip() and category.strip().lower() != "all":
            cat_low = category.strip().lower()
            commodities = [c for c in commodities if classify_commodity_category(c).lower() == cat_low]

        if search and search.strip():
            terms = resolve_multilingual_search_terms(search)
            commodities = [
                c
                for c in commodities
                if _matches_nlp_text([c, classify_commodity_category(c)], terms, search)
            ]

        return {
            "commodities": commodities,
            "count": len(commodities),
            "state": state,
            "district": district,
            "market": market,
            "category": category,
            "commodity_categories": {c: classify_commodity_category(c) for c in commodities},
        }

    async def get_dynamic_catalog(
        self,
        db=None,
        force_refresh: bool = False,
    ) -> Dict[str, Any]:
        """
        Builds a dynamic catalog of every State, District, Market, Commodity, Variety,
        and Grade stored in MongoDB `market_prices`, separating price lookup availability
        from ML prediction eligibility (>= MIN_REQUIRED_HISTORY daily observations).
        """
        active_db = self._get_db(db)
        now_ts = time.monotonic()
        if (
            not force_refresh
            and active_db is not None
            and self._catalog_cache is not None
            and self._catalog_cache_db_id == id(active_db)
            and (now_ts - self._catalog_cache_ts) < self.CATALOG_CACHE_TTL_SECONDS
        ):
            return self._catalog_cache

        sync_status = await self.get_sync_status(db=active_db)
        empty_catalog = {
            "states": [],
            "districts_by_state": {},
            "markets_by_district": {},
            "commodities": [],
            "categories": [],
            "commodity_categories": {},
            "commodities_by_category": {},
            "commodities_by_state": {},
            "commodities_by_market": {},
            "varieties_by_commodity": {},
            "grades_by_commodity": {},
            "prediction_supported_commodities": [],
            "prediction_supported_keys": [],
            "counts": {
                "states": 0,
                "districts": 0,
                "markets": 0,
                "commodities": 0,
                "prediction_supported_commodities": 0,
                "total_records": 0,
            },
            "sync_status": sync_status,
            "live_api_configured": sync_status["live_api_configured"],
        }
        if active_db is None:
            return empty_catalog

        grouped_rows: Optional[List[dict]] = None
        try:
            pipeline = [
                {
                    "$group": {
                        "_id": {
                            "state": "$state",
                            "district": "$district",
                            "market": "$market",
                            "commodity": "$commodity",
                        },
                        "count": {"$sum": 1},
                        "varieties": {"$addToSet": "$variety"},
                        "grades": {"$addToSet": "$grade"},
                        "variety_arrays": {"$push": "$varieties"},
                        "grade_arrays": {"$push": "$grades"},
                    }
                }
            ]
            agg_cur = active_db["market_prices"].aggregate(pipeline, allowDiskUse=True)
            if hasattr(agg_cur, "to_list"):
                res = await _maybe_await(agg_cur.to_list(length=None))
                if isinstance(res, list):
                    grouped_rows = res
        except Exception:
            grouped_rows = None

        if grouped_rows is None:
            docs_cur = active_db["market_prices"].find(
                {},
                {
                    "state": 1,
                    "district": 1,
                    "market": 1,
                    "commodity": 1,
                    "variety": 1,
                    "grade": 1,
                    "varieties": 1,
                    "grades": 1,
                },
            )
            raw_docs = await _maybe_await(docs_cur.to_list(length=None)) if hasattr(docs_cur, "to_list") else []
            if not isinstance(raw_docs, list):
                raw_docs = []
            buckets: Dict[tuple, dict] = {}
            for d in raw_docs:
                st = _normalize_label(d.get("state"))
                dt = _normalize_label(d.get("district"))
                mk = _normalize_label(d.get("market"))
                cm = _normalize_commodity(d.get("commodity"))
                if not (st and cm):
                    continue
                k = (st, dt, mk, cm)
                b = buckets.setdefault(
                    k,
                    {
                        "_id": {"state": st, "district": dt, "market": mk, "commodity": cm},
                        "count": 0,
                        "varieties": set(),
                        "grades": set(),
                    },
                )
                b["count"] += 1
                if d.get("variety"):
                    b["varieties"].add(_normalize_label(d.get("variety")))
                for v in d.get("varieties") or []:
                    if v:
                        b["varieties"].add(_normalize_label(v))
                if d.get("grade"):
                    b["grades"].add(_normalize_label(d.get("grade")))
                for g in d.get("grades") or []:
                    if g:
                        b["grades"].add(_normalize_label(g))
            grouped_rows = list(buckets.values())

        states_set = set()
        districts_by_state: Dict[str, set] = {}
        markets_by_district: Dict[str, set] = {}
        commodities_set = set()
        commodities_by_state: Dict[str, set] = {}
        commodities_by_market: Dict[str, set] = {}
        varieties_by_commodity: Dict[str, set] = {}
        grades_by_commodity: Dict[str, set] = {}
        pred_commodities_set = set()
        pred_keys: List[str] = []
        total_records = 0

        for row in grouped_rows:
            ident = row.get("_id") or {}
            st = _normalize_label(ident.get("state"))
            dt = _normalize_label(ident.get("district"))
            mk = _normalize_label(ident.get("market"))
            cm = _normalize_commodity(ident.get("commodity"))
            obs_count = int(row.get("count") or 0)
            total_records += obs_count

            if not (st and cm):
                continue

            states_set.add(st)
            commodities_set.add(cm)
            commodities_by_state.setdefault(st, set()).add(cm)

            if dt:
                districts_by_state.setdefault(st, set()).add(dt)
                if mk:
                    dist_key = f"{st}||{dt}"
                    markets_by_district.setdefault(dist_key, set()).add(mk)
                    mkt_key = f"{st}||{dt}||{mk}"
                    commodities_by_market.setdefault(mkt_key, set()).add(cm)
                    if obs_count >= self.MIN_REQUIRED_HISTORY:
                        pred_commodities_set.add(cm)
                        pred_keys.append(f"{mkt_key}||{cm}")

            v_set = varieties_by_commodity.setdefault(cm, set())
            for v in row.get("varieties") or []:
                if v:
                    v_set.add(_normalize_label(v))
            for arr in row.get("variety_arrays") or []:
                if isinstance(arr, list):
                    for v in arr:
                        if v:
                            v_set.add(_normalize_label(v))

            g_set = grades_by_commodity.setdefault(cm, set())
            for g in row.get("grades") or []:
                if g:
                    g_set.add(_normalize_label(g))
            for arr in row.get("grade_arrays") or []:
                if isinstance(arr, list):
                    for g in arr:
                        if g:
                            g_set.add(_normalize_label(g))

        sorted_states = sorted(states_set, key=str.lower)
        all_markets_unique = set()
        for mk_set in markets_by_district.values():
            all_markets_unique.update(mk_set)
        all_districts_unique = sum(len(v) for v in districts_by_state.values())
        sorted_commodities = sorted(commodities_set, key=str.lower)
        commodity_categories = {c: classify_commodity_category(c) for c in sorted_commodities}
        commodities_by_category: Dict[str, List[str]] = {}
        for c, cat in commodity_categories.items():
            commodities_by_category.setdefault(cat, []).append(c)

        catalog = {
            "states": sorted_states,
            "districts_by_state": {k: sorted(v, key=str.lower) for k, v in districts_by_state.items()},
            "markets_by_district": {k: sorted(v, key=str.lower) for k, v in markets_by_district.items()},
            "commodities": sorted_commodities,
            "categories": sorted(commodities_by_category.keys(), key=str.lower),
            "commodity_categories": commodity_categories,
            "commodities_by_category": commodities_by_category,
            "commodities_by_state": {k: sorted(v, key=str.lower) for k, v in commodities_by_state.items()},
            "commodities_by_market": {k: sorted(v, key=str.lower) for k, v in commodities_by_market.items()},
            "varieties_by_commodity": {k: sorted(v, key=str.lower) for k, v in varieties_by_commodity.items()},
            "grades_by_commodity": {k: sorted(v, key=str.lower) for k, v in grades_by_commodity.items()},
            "prediction_supported_commodities": sorted(pred_commodities_set, key=str.lower),
            "prediction_supported_keys": sorted(pred_keys),
            "counts": {
                "states": len(sorted_states),
                "districts": all_districts_unique,
                "markets": len(all_markets_unique),
                "commodities": len(commodities_set),
                "categories": len(commodities_by_category),
                "prediction_supported_commodities": len(pred_commodities_set),
                "total_records": total_records,
            },
            "sync_status": sync_status,
            "live_api_configured": sync_status["live_api_configured"],
        }

        self._catalog_cache = catalog
        self._catalog_cache_ts = now_ts
        self._catalog_cache_db_id = id(active_db)
        return catalog

    async def get_historical_data(
        self,
        state: str,
        district: str,
        market: str,
        commodity: str,
        db=None,
    ):
        active_db = self._get_db(db)
        if active_db is None:
            return []

        cursor = active_db["market_prices"].find({
            "state": _ci_exact(state),
            "district": _ci_exact(district),
            "market": _ci_exact(market),
            "commodity": _ci_exact(commodity),
        }).sort("date", 1)

        records = await _maybe_await(cursor.to_list(length=1000))
        return records if isinstance(records, list) else []

    async def get_latest_market_rates(
        self,
        state: Optional[str] = None,
        commodity: Optional[str] = None,
        district: Optional[str] = None,
        market: Optional[str] = None,
        variety: Optional[str] = None,
        grade: Optional[str] = None,
        category: Optional[str] = None,
        search: Optional[str] = None,
        page: int = 1,
        limit: int = 60,
        sync_live: bool = False,
        db=None,
    ) -> Dict[str, Any]:
        active_db = self._get_db(db)
        live_api_configured = bool(_get_data_gov_api_key())

        if sync_live and live_api_configured:
            await self.sync_live_agmarknet_rates(
                state=state,
                commodity=commodity,
                district=district,
                market=market,
                limit=1000,
                max_pages=5 if (state or commodity) else 20,
                db=active_db,
            )

        sync_status = await self.get_sync_status(db=active_db)

        if active_db is None:
            return {
                "rates": [],
                "summary": {
                    "markets_count": 0,
                    "total_results": 0,
                    "page": 1,
                    "limit": max(1, min(int(limit or 60), 200)),
                    "total_pages": 1,
                    "highest_market": None,
                    "highest_price": None,
                    "lowest_market": None,
                    "lowest_price": None,
                    "average_modal_price": None,
                    "latest_date": None,
                    "is_demo_seed": False,
                    "live_api_configured": live_api_configured,
                    "live_data_available": False,
                    "showing_previously_recorded": False,
                    "last_successful_sync_at": sync_status.get("last_successful_sync_at"),
                },
            }

        query: Dict[str, Any] = {}
        if state and state.strip() and state.strip().lower() != "all":
            query["state"] = _ci_exact(state)
        if commodity and commodity.strip() and commodity.strip().lower() != "all":
            query["commodity"] = _ci_exact(commodity)
        if district and district.strip() and district.strip().lower() != "all":
            query["district"] = _ci_exact(district)
        if market and market.strip() and market.strip().lower() != "all":
            query["market"] = _ci_exact(market)

        grouped: Dict[tuple, List[dict]] = {}
        bucket_counts: Dict[tuple, int] = {}
        search_terms = resolve_multilingual_search_terms(search)
        variety_low = str(variety or "").strip().lower()
        grade_low = str(grade or "").strip().lower()
        category_low = str(category or "").strip().lower()
        today_ist = datetime.now(IST).date()

        # Use server-side aggregation on real MongoDB so large collections never truncate at 5000 rows
        agg_used = False
        try:
            agg_pipeline: List[Dict[str, Any]] = []
            if query:
                agg_pipeline.append({"$match": query})
            agg_pipeline.extend([
                {"$sort": {"date": -1}},
                {
                    "$group": {
                        "_id": {
                            "state": {"$toLower": "$state"},
                            "district": {"$toLower": "$district"},
                            "market": {"$toLower": "$market"},
                            "commodity": {"$toLower": "$commodity"},
                        },
                        "obs_count": {"$sum": 1},
                        "recent_docs": {"$push": "$$ROOT"},
                    }
                },
                {
                    "$project": {
                        "obs_count": 1,
                        "recent_docs": {"$slice": ["$recent_docs", 2]},
                    }
                },
            ])
            agg_cur = active_db["market_prices"].aggregate(agg_pipeline, allowDiskUse=True)
            if hasattr(agg_cur, "to_list"):
                agg_rows = await _maybe_await(agg_cur.to_list(length=None))
                if isinstance(agg_rows, list):
                    agg_used = True
                    for row in agg_rows:
                        recent = row.get("recent_docs") or []
                        if not recent:
                            continue
                        latest = recent[0]
                        m_name = str(latest.get("market") or "").strip()
                        d_name = str(latest.get("district") or "").strip()
                        c_name = str(latest.get("commodity") or "").strip()
                        s_name = str(latest.get("state") or "").strip()
                        v_name = str(latest.get("variety") or "FAQ").strip()
                        g_name = str(latest.get("grade") or "FAQ").strip()
                        if not (m_name and c_name):
                            continue
                        if search_terms and not _matches_nlp_text(
                            [m_name, d_name, c_name, v_name, g_name, s_name, classify_commodity_category(c_name)],
                            search_terms,
                            search,
                        ):
                            continue
                        if category_low and category_low != "all" and classify_commodity_category(c_name).lower() != category_low:
                            continue
                        key = (s_name.lower(), d_name.lower(), m_name.lower(), c_name.lower())
                        grouped[key] = recent
                        bucket_counts[key] = int(row.get("obs_count") or len(recent))
        except Exception:
            agg_used = False

        if not agg_used:
            cursor = active_db["market_prices"].find(query).sort("date", -1)
            docs = await _maybe_await(cursor.to_list(length=None))
            if not isinstance(docs, list):
                docs = []

            for doc in docs:
                m_name = str(doc.get("market") or "").strip()
                d_name = str(doc.get("district") or "").strip()
                c_name = str(doc.get("commodity") or "").strip()
                s_name = str(doc.get("state") or "").strip()
                v_name = str(doc.get("variety") or "FAQ").strip()
                g_name = str(doc.get("grade") or "FAQ").strip()
                if not (m_name and c_name):
                    continue
                if search_terms and not _matches_nlp_text(
                    [m_name, d_name, c_name, v_name, g_name, s_name, classify_commodity_category(c_name)],
                    search_terms,
                    search,
                ):
                    continue
                if category_low and category_low != "all" and classify_commodity_category(c_name).lower() != category_low:
                    continue
                key = (s_name.lower(), d_name.lower(), m_name.lower(), c_name.lower())
                bucket_counts[key] = bucket_counts.get(key, 0) + 1
                bucket = grouped.setdefault(key, [])
                if len(bucket) < 2:
                    bucket.append(doc)

        rates: List[dict] = []
        any_demo = False
        any_live = False
        any_live_recent = False

        for key, bucket in grouped.items():
            latest = bucket[0]
            prev = bucket[1] if len(bucket) > 1 else None
            all_varieties = [str(x).strip() for x in (latest.get("varieties") or []) if x] or [str(latest.get("variety") or "FAQ").strip()]
            all_grades = [str(x).strip() for x in (latest.get("grades") or []) if x] or [str(latest.get("grade") or "FAQ").strip()]

            if variety_low and variety_low != "all":
                if not any(v.lower() == variety_low for v in all_varieties) and str(latest.get("variety") or "").strip().lower() != variety_low:
                    continue
            if grade_low and grade_low != "all":
                if not any(g.lower() == grade_low for g in all_grades) and str(latest.get("grade") or "").strip().lower() != grade_low:
                    continue

            modal_p = float(latest.get("modal_price") or 0)
            prev_p = float(prev.get("modal_price") or 0) if prev else None
            change_pct = round(((modal_p - prev_p) / prev_p) * 100, 2) if (prev_p and prev_p > 0) else None
            src = latest.get("source") or "Recorded APMC Dataset"
            is_demo = _is_demo_source(src)
            if is_demo:
                any_demo = True
            else:
                any_live = True

            dt_val = latest.get("date")
            if hasattr(dt_val, "date"):
                dt_date = dt_val.date()
                date_str = dt_val.strftime("%Y-%m-%d")
            else:
                date_str = str(dt_val or "")[:10]
                try:
                    dt_date = datetime.strptime(date_str, "%Y-%m-%d").date()
                except ValueError:
                    dt_date = None

            is_recent_live = bool(
                live_api_configured
                and not is_demo
                and dt_date is not None
                and dt_date >= today_ist
            )
            if is_recent_live:
                any_live_recent = True

            obs_count = bucket_counts.get(key, len(bucket))
            rates.append({
                "state": latest.get("state"),
                "district": latest.get("district"),
                "market": latest.get("market"),
                "commodity": latest.get("commodity"),
                "category": classify_commodity_category(latest.get("commodity")),
                "variety": latest.get("variety") or "FAQ",
                "varieties": all_varieties,
                "grade": latest.get("grade") or "FAQ",
                "grades": all_grades,
                "min_price": round(float(latest.get("min_price") or modal_p)),
                "max_price": round(float(latest.get("max_price") or modal_p)),
                "modal_price": round(modal_p),
                "previous_modal_price": round(prev_p) if prev_p is not None else None,
                "change_pct": change_pct,
                "unit": latest.get("unit") or "Quintal",
                "date": date_str or "N/A",
                "source": src,
                "is_demo_seed": is_demo,
                "price_status": "live" if is_recent_live else "recorded",
                "history_observations": obs_count,
                "prediction_eligible": obs_count >= self.MIN_REQUIRED_HISTORY,
            })

        rates.sort(key=lambda r: (r["date"] if r["date"] != "N/A" else "", r["modal_price"]), reverse=True)

        valid_priced = [r for r in rates if r["modal_price"] > 0]
        # One mandi can report many crops. Only compare like commodities.
        distinct_mandis = {
            tuple(str(row.get(k) or "").strip().casefold() for k in ("state", "district", "market"))
            for row in rates if row.get("market")
        }
        same_crop = len({str(row["commodity"]).casefold() for row in valid_priced}) == 1
        if valid_priced and same_crop:
            top = max(valid_priced, key=lambda r: r["modal_price"])
            low = min(valid_priced, key=lambda r: r["modal_price"])
            avg_price = round(sum(r["modal_price"] for r in valid_priced) / len(valid_priced))
        else:
            top = None
            low = None
            avg_price = None
        latest_date = max((r["date"] for r in valid_priced if r["date"] != "N/A"), default=None)

        safe_limit = max(1, min(int(limit or 60), 200))
        safe_page = max(1, int(page or 1))
        total_results = len(rates)
        total_pages = max(1, math.ceil(total_results / safe_limit)) if total_results > 0 else 1
        if safe_page > total_pages:
            safe_page = total_pages
        start_idx = (safe_page - 1) * safe_limit
        paginated_rates = rates[start_idx : start_idx + safe_limit]

        return {
            "rates": paginated_rates,
            "summary": {
                "markets_count": len(distinct_mandis),
                "total_results": total_results,
                "page": safe_page,
                "limit": safe_limit,
                "total_pages": total_pages,
                "highest_market": top["market"] if top else None,
                "highest_district": top["district"] if top else None,
                "highest_price": top["modal_price"] if top else None,
                "lowest_market": low["market"] if low else None,
                "lowest_price": low["modal_price"] if low else None,
                "average_modal_price": avg_price,
                "latest_date": latest_date,
                "is_demo_seed": bool(any_demo and not any_live),
                "live_api_configured": live_api_configured,
                "live_data_available": any_live_recent,
                "showing_previously_recorded": bool(total_results > 0 and not any_live_recent),
                "last_successful_sync_at": sync_status.get("last_successful_sync_at"),
            },
        }

    def prepare_time_series(self, records):
        df = pd.DataFrame(records)
        if df.empty:
            return df

        df["date"] = pd.to_datetime(df["date"])
        df.sort_values("date", inplace=True)
        df = df.drop_duplicates(subset=["date"], keep="last")
        df.set_index("date", inplace=True)

        # Restrict resampling window to recent 365 days so multi-year OGD gaps stay realistic
        latest_dt = df.index.max()
        df = df[df.index >= latest_dt - pd.Timedelta(days=365)]
        if len(df) < 15:
            return pd.DataFrame()

        df = df.resample("D").ffill()

        df["price"] = pd.to_numeric(df["modal_price"], errors="coerce")
        df["lag_1"] = df["price"].shift(1)
        df["lag_3"] = df["price"].shift(3)
        df["lag_7"] = df["price"].shift(7)
        df["rolling_avg_7"] = df["price"].rolling(window=7, min_periods=7).mean()
        df["rolling_avg_30"] = df["price"].rolling(window=30, min_periods=7).mean()

        df["day_of_week"] = df.index.dayofweek
        df["month"] = df.index.month

        df.dropna(inplace=True)
        return df

    async def generate_forecast(
        self,
        state: str,
        district: str,
        market: str,
        commodity: str,
        horizon_days: int = 7,
        db=None,
    ):
        horizon = max(1, min(int(horizon_days or 7), 30))
        active_db = self._get_db(db)
        records = await self.get_historical_data(state, district, market, commodity, db=active_db)

        # Auto-hydrate genuine historical OGD observations when fewer than 30 days are cached locally
        if len(records) < self.MIN_REQUIRED_HISTORY and _get_data_gov_api_key():
            hydrated = await self.fetch_historical_agmarknet_series(
                state=state,
                district=district,
                market=market,
                commodity=commodity,
                db=active_db,
            )
            if hydrated > 0:
                records = await self.get_historical_data(state, district, market, commodity, db=active_db)

        if len(records) < self.MIN_REQUIRED_HISTORY:
            return {
                "predictionAvailable": False,
                "errorCode": "INSUFFICIENT_HISTORY",
                "message": f"Insufficient historical data to generate a reliable forecast. Found {len(records)} days, need {self.MIN_REQUIRED_HISTORY}.",
            }

        df = self.prepare_time_series(records)
        if len(df) < 20:
            return {
                "predictionAvailable": False,
                "errorCode": "INSUFFICIENT_HISTORY",
                "message": "Not enough historical data after cleaning and removing gaps.",
            }

        # Train 1-day-ahead RandomForest model and recursively roll forward across horizon steps
        df["target_next"] = df["price"].shift(-1)
        train_df = df.dropna(subset=["target_next"])
        features = ["lag_1", "lag_3", "lag_7", "rolling_avg_7", "rolling_avg_30", "day_of_week", "month"]

        if len(train_df) < 5:
            return {
                "predictionAvailable": False,
                "errorCode": "INSUFFICIENT_HISTORY",
                "message": "Not enough sequential observations to train forecasting model.",
            }

        model = RandomForestRegressor(n_estimators=100, random_state=42)
        model.fit(train_df[features], train_df["target_next"])

        raw_vol = df["price"].rolling(window=min(30, len(df))).std().iloc[-1]
        latest_volatility = 0.0 if pd.isna(raw_vol) else float(raw_vol)

        latest_record = records[-1]
        latest_price = float(latest_record["modal_price"])
        source_label = latest_record.get("source", "Official Market Data")

        # 7-day historical change calculation from actual observations
        week_back_price = float(df["price"].iloc[-8]) if len(df) >= 8 else float(df["price"].iloc[0])
        history_change_pct = round(((latest_price - week_back_price) / week_back_price) * 100, 2) if week_back_price > 0 else 0.0

        # Build historical chart points (last 30 days)
        historical_chart_data: List[Dict[str, Any]] = []
        for index, row in df.tail(30).iterrows():
            historical_chart_data.append({
                "date": index.strftime("%b %d"),
                "actual_price": round(float(row["price"])),
                "type": "Historical",
            })

        historical_chart_data[-1]["predicted_price"] = round(latest_price)
        historical_chart_data[-1]["lower_bound"] = round(latest_price)
        historical_chart_data[-1]["upper_bound"] = round(latest_price)

        # Recursive multi-step RandomForest trajectory over `horizon` days
        rolling_series = list(df["price"].tail(35).astype(float).values)
        last_date = df.index[-1]
        final_pred = latest_price

        for step in range(1, horizon + 1):
            next_date = last_date + timedelta(days=step)
            lag_1 = rolling_series[-1]
            lag_3 = rolling_series[-3] if len(rolling_series) >= 3 else rolling_series[0]
            lag_7 = rolling_series[-7] if len(rolling_series) >= 7 else rolling_series[0]
            avg_7 = float(np.mean(rolling_series[-7:]))
            avg_30 = float(np.mean(rolling_series[-30:]))

            step_X = pd.DataFrame([{
                "lag_1": lag_1,
                "lag_3": lag_3,
                "lag_7": lag_7,
                "rolling_avg_7": avg_7,
                "rolling_avg_30": avg_30,
                "day_of_week": next_date.dayofweek,
                "month": next_date.month,
            }])
            step_pred = max(1.0, float(model.predict(step_X)[0]))
            rolling_series.append(step_pred)
            final_pred = step_pred

            band = latest_volatility * 0.45 * math.sqrt(step)
            historical_chart_data.append({
                "date": next_date.strftime("%b %d"),
                "predicted_price": round(step_pred),
                "lower_bound": max(1, round(step_pred - band)),
                "upper_bound": round(step_pred + band),
                "type": "Prediction",
            })

        final_band = latest_volatility * 0.45 * math.sqrt(horizon)

        return {
            "predictionAvailable": True,
            "crop": commodity,
            "state": latest_record.get("state", state),
            "district": latest_record.get("district", district),
            "market": latest_record.get("market", market),
            "unit": latest_record.get("unit", "Quintal"),
            "latestMarketPrice": round(latest_price),
            "latestMinPrice": round(float(latest_record.get("min_price") or latest_price)),
            "latestMaxPrice": round(float(latest_record.get("max_price") or latest_price)),
            "latestMarketPriceDate": last_date.strftime("%Y-%m-%d"),
            "historyChangePct": history_change_pct,
            "predictedPrice": round(final_pred),
            "predictionRange": {
                "low": max(1, round(final_pred - final_band)),
                "high": round(final_pred + final_band),
            },
            "horizonDays": horizon,
            "dataSource": source_label,
            "isDemoSeed": _is_demo_source(source_label),
            "liveApiConfigured": bool((getattr(settings, "DATA_GOV_API_KEY", None) or "").strip()),
            "model": "RandomForest-TS",
            "modelVersion": "2.0",
            "historicalObservations": len(records),
            "chart_data": historical_chart_data,
        }


forecasting_service = MarketForecastingService()
