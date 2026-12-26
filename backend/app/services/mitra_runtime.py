"""Phase 10: bounded, fail-closed AI budget. No provider keys or prompts in metrics."""
import asyncio
import hashlib
import os
import random
import re
import time
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

try:
    from pymongo.errors import DuplicateKeyError
except ImportError:  # isolated tests
    class DuplicateKeyError(Exception):
        pass

try:
    from app.core.config import settings as _app_settings
except Exception:
    _app_settings = None


def _env_or_setting(name, default):
    val = os.getenv(name)
    if val is not None:
        return val
    if _app_settings is not None and hasattr(_app_settings, name):
        return getattr(_app_settings, name)
    return default


def integer(name, default, low, high):
    try:
        return max(low, min(high, int(_env_or_setting(name, default))))
    except (TypeError, ValueError):
        return default


def limits():
    # These are application ceilings, NOT Google quotas. Configure below AI Studio limits.
    raw_enabled = _env_or_setting("MITRA_CLOUD_ENABLED", "false")
    if isinstance(raw_enabled, bool):
        enabled = raw_enabled
    else:
        enabled = str(raw_enabled).strip().lower() == "true"
    return {
        "enabled": enabled,
        "user_rpm": integer("MITRA_USER_RPM", 2, 1, 60),
        "global_rpm": integer("MITRA_GLOBAL_RPM", 5, 1, 500),
        "global_rpd": integer("MITRA_GLOBAL_RPD", 30, 1, 100000),
    }


async def config(db):
    maximum = limits()
    if not maximum["enabled"]:
        return {**maximum, "disabled_reason": "server_disabled"}
    if db is None:
        return {**maximum, "enabled": False, "disabled_reason": "budget_unavailable"}
    try:
        saved = await asyncio.wait_for(db["mitra_config"].find_one({"_id": "limits"}), 2) or {}
        enabled = saved.get("enabled", True) is True
        return {
            "enabled": enabled,
            "disabled_reason": None if enabled else "admin_disabled",
            **{key: min(maximum[key], max(1, int(saved.get(key, maximum[key]))))
               for key in ("user_rpm", "global_rpm", "global_rpd")},
        }
    except Exception:
        return {**maximum, "enabled": False, "disabled_reason": "budget_unavailable"}


def windows(now=None):
    now = now or datetime.now(timezone.utc)
    minute = now.replace(second=0, microsecond=0)
    pacific = now.astimezone(ZoneInfo("America/Los_Angeles"))
    day = pacific.replace(hour=0, minute=0, second=0, microsecond=0)
    return minute, day.astimezone(timezone.utc)


def bucket_keys(uid, now=None):
    minute, day = windows(now)
    return (
        (f"user:{uid}:{minute.isoformat()}", minute + timedelta(minutes=2), "user_rpm"),
        (f"minute:{minute.isoformat()}", minute + timedelta(minutes=2), "global_rpm"),
        (f"day:{day.isoformat()}", day + timedelta(days=2), "global_rpd"),
    )


async def reserve_reason(db, uid, cfg, now=None):
    """Return a safe reason on denial; None means quota was atomically reserved."""
    if not cfg["enabled"]:
        return cfg.get("disabled_reason") or "server_disabled"
    if not uid:
        return "sign_in_required"
    try:
        for key, expiry, field in bucket_keys(uid, now):
            try:
                await asyncio.wait_for(db["mitra_budget"].update_one(
                    {"_id": key, "count": {"$lt": cfg[field]}},
                    {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": expiry}},
                    upsert=True,
                ), 2)
            except DuplicateKeyError:
                return field + "_limit"
        return None
    except Exception:
        return "budget_unavailable"


async def reserve(db, uid, cfg, now=None):
    """Atomic, cross-worker reservation. Partial reservation is conservative."""
    return await reserve_reason(db, uid, cfg, now) is None


async def snapshot(db):
    cfg = await config(db)
    _, minute, day = bucket_keys("", None)
    output = {"limits": cfg, "ceilings": limits()}
    for key, bucket in (("minute_reserved", minute), ("day_reserved", day)):
        doc = await db["mitra_budget"].find_one({"_id": bucket[0]})
        output[key] = (doc or {}).get("count", 0)
    output["provider_quota"] = None  # only AI Studio knows actual quota
    return output


# Only editorial FAQ material is cached, never personal records, live data or model answers.
_cache = OrderedDict()


def cache_key(lang, query):
    return (lang, hashlib.sha256(query.strip().casefold().encode()).hexdigest())


def faq_get(key):
    item = _cache.get(key)
    if item and item[0] > time.monotonic():
        _cache.move_to_end(key)
        return item[1]
    _cache.pop(key, None)
    return None


def faq_put(key, value):
    _cache[key] = (time.monotonic() + integer("MITRA_FAQ_TTL", 30, 1, 300), value)
    _cache.move_to_end(key)
    while len(_cache) > 256:
        _cache.popitem(last=False)


def invalidate_faq():
    _cache.clear()


# Explicit per-question opt-in + data minimization. Never send history, photos or DB context.
# This is a conservative heuristic, not a guarantee of detecting every identifier.
PRIVATE = re.compile(r"(?i)https?://|www\.|@|\d{3,}|\b(?:my|mine|our|address|email|phone|password|secret|account|name|id|otp|token|location|payment|upi|aadhaar)\b|ನನ್ನ|ನಮ್ಮ|ಹೆಸರು|ವಿಳಾಸ|ಮೊಬೈಲ್|मेरे?|मेरा|मेरी|हमारा|पता|नाम|फोन")
AGRI = re.compile(r"(?i)crop|plant|leaf|leaves|soil|seed|irrigat|fertili|pest|disease|farm|tomato|rice|wheat|maize|onion|compost|harvest|ಬೆಳೆ|ಮಣ್ಣು|ಎಲೆ|ಗೊಬ್ಬರ|ರೋಗ|ಫಸಲು|फसल|मिट्टी|पत्ती|खाद|रोग|सिंचाई")


def cloud_question_allowed(question, consent, photo=False, context=False):
    return bool(consent and not photo and not context and len(question) <= 600
                and AGRI.search(question) and not PRIVATE.search(question))


class Busy(Exception):
    pass


class Runtime:
    """Worker-level bounded admission and single-flight. Capacity is not a load promise."""
    def __init__(self, concurrency=None, queue=None):
        self.concurrent = concurrency or integer("MITRA_CONCURRENCY", 2, 1, 16)
        self.queue = queue if queue is not None else integer("MITRA_QUEUE", 8, 0, 100)
        self.active = 0
        self.semaphore = asyncio.Semaphore(self.concurrent)
        self.inflight = {}
        self.blocked_until = 0.0
        self.failures = 0

    async def run(self, key, fn):
        if key in self.inflight:
            return await asyncio.shield(self.inflight[key])
        if self.active >= self.concurrent + self.queue:
            raise Busy("queue_full")
        self.active += 1

        async def invoke():
            try:
                await asyncio.wait_for(self.semaphore.acquire(), 3)
            except (TimeoutError, asyncio.TimeoutError) as exc:
                raise Busy("queue_timeout") from exc
            try:
                return await fn()
            finally:
                self.semaphore.release()

        task = asyncio.create_task(invoke())
        self.inflight[key] = task

        def done(finished):
            self.active -= 1
            self.inflight.pop(key, None)
            if not finished.cancelled():
                finished.exception()  # consume detached exception

        task.add_done_callback(done)
        return await asyncio.shield(task)

    async def cooldown_reason(self, db):
        if time.monotonic() < self.blocked_until:
            return "circuit_open"
        try:
            circuit = await asyncio.wait_for(db["mitra_config"].find_one({"_id": "circuit"}), 2)
            if circuit and circuit.get("until", 0) > time.time():
                return "provider_cooldown"
        except Exception:
            return "budget_unavailable"
        return None

    async def status_reason(self, db, uid, cfg):
        """Read-only snapshot, not a provider health probe or a quota reservation."""
        reason = await self.cooldown_reason(db)
        if reason:
            return reason
        try:
            for key, _, field in bucket_keys(uid):
                row = await asyncio.wait_for(db["mitra_budget"].find_one({"_id": key}), 2)
                if (row or {}).get("count", 0) >= cfg[field]:
                    return field + "_limit"
        except Exception:
            return "budget_unavailable"
        if self.active >= self.concurrent + self.queue:
            return "queue_full"
        return None

    async def generate(self, db, uid, cfg, key, provider, classify, usage):
        async def work():
            # Recheck runtime state on actual admission, not only during a status check.
            if not cfg["enabled"]:
                raise Busy(cfg.get("disabled_reason") or "server_disabled")
            reason = await self.cooldown_reason(db)
            if reason:
                raise Busy(reason)
            for attempt in range(2):
                reason = await reserve_reason(db, uid, cfg)
                if reason:
                    raise Busy(reason)
                usage["requests"] = usage.get("requests", 0) + 1
                try:
                    result = await asyncio.to_thread(provider)
                    if not result or not result[0]:
                        raise ValueError("empty response")
                    self.failures = 0
                    return result
                except Exception as exc:
                    code, retryable, retry_after = classify(exc)
                    usage["provider_errors"] = usage.get("provider_errors", 0) + 1
                    self.failures += 1
                    if code == 429 or self.failures >= 3:
                        seconds = max(60, float(retry_after or 0))
                        self.blocked_until = time.monotonic() + seconds
                        try:
                            await asyncio.wait_for(db["mitra_config"].update_one(
                                {"_id": "circuit"}, {"$max": {"until": time.time() + seconds}}, upsert=True), 2)
                        except Exception:
                            pass
                        raise Busy("provider_quota" if code == 429 else "provider_cooldown") from exc
                    if code in (401, 403):
                        raise Busy("provider_auth") from exc
                    if not retryable or attempt == 1 or (retry_after and retry_after > 3):
                        raise Busy("provider_unavailable") from exc
                    await asyncio.sleep(max(retry_after or 0, 0.25 * 2**attempt) + random.uniform(0, .2))
            raise Busy("provider_unavailable")
        return await self.run(key, work)


runtime = Runtime()
