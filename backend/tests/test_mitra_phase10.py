"""Isolated regression and mock-provider load tests; run without real API or DB."""
import asyncio
import copy
import os
import unittest
from datetime import datetime, timezone
from unittest.mock import patch
from pydantic import BaseModel
from fastapi import HTTPException

from app.services import mitra_runtime as m
from app.services import mitra_idempotency as idem
from app.services.assistant import identify


class Collection:
    def __init__(self):
        self.rows = {}

    async def find_one(self, query):
        for row in self.rows.values():
            if all(row.get(k) == v for k, v in query.items()):
                return copy.deepcopy(row)
        return None

    async def update_one(self, query, update, upsert=False):
        # No await between check and write: model a unique _id atomic Mongo operation.
        key = query["_id"]
        row = self.rows.get(key)
        if row is not None and "count" in query and row["count"] >= query["count"]["$lt"]:
            raise m.DuplicateKeyError("duplicate")
        if row is None:
            row = {"_id": key, **update.get("$setOnInsert", {})}
            self.rows[key] = row
        for k, v in update.get("$inc", {}).items():
            row[k] = row.get(k, 0) + v
        for k, v in update.get("$max", {}).items():
            row[k] = max(row.get(k, 0), v)
        row.update(update.get("$set", {}))

    async def insert_one(self, row):
        await asyncio.sleep(0)
        key = row["_id"]
        if key in self.rows:
            raise m.DuplicateKeyError("duplicate")
        self.rows[key] = copy.deepcopy(row)


class DB(dict):
    def __missing__(self, name):
        self[name] = Collection()
        return self[name]


class Payload(BaseModel):
    title: str


class Phase10(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.db = DB()
        self.cfg = {"enabled": True, "user_rpm": 2, "global_rpm": 5, "global_rpd": 20}

    async def test_user_rate_limit(self):
        result = await asyncio.gather(*(m.reserve(self.db, "owner", self.cfg) for _ in range(12)))
        self.assertEqual(sum(result), 2)

    async def test_global_limit(self):
        results = await asyncio.gather(*(m.reserve(self.db, str(i), self.cfg) for i in range(50)))
        self.assertEqual(sum(results), 5)

    async def test_daily_limit_across_minutes(self):
        cfg = {**self.cfg, "global_rpd": 1}
        self.assertTrue(await m.reserve(self.db, "first", cfg, datetime(2026, 12, 26, 10, 0, tzinfo=timezone.utc)))
        self.assertFalse(await m.reserve(self.db, "second", cfg, datetime(2026, 12, 26, 10, 1, tzinfo=timezone.utc)))

    def test_pacific_reset(self):
        before = m.windows(datetime(2026, 12, 26, 7, 59, tzinfo=timezone.utc))[1]
        after = m.windows(datetime(2026, 12, 26, 8, 0, tzinfo=timezone.utc))[1]
        self.assertNotEqual(before, after)

    async def test_fail_closed(self):
        self.assertFalse(await m.reserve(None, "owner", self.cfg))
        self.assertFalse(await m.reserve(self.db, "owner", {**self.cfg, "enabled": False}))
        self.assertFalse(await m.reserve(self.db, "", self.cfg))

    def test_privacy(self):
        self.assertTrue(m.cloud_question_allowed("How to grow tomato plants?", True))
        for q in ("my tomato crop", "tomato crop email person@example.com", "crop otp 123456", "ನನ್ನ ಬೆಳೆ", "मेरी फसल"):
            self.assertFalse(m.cloud_question_allowed(q, True))
        self.assertFalse(m.cloud_question_allowed("crop", False))
        self.assertFalse(m.cloud_question_allowed("crop", True, photo=True))
        self.assertFalse(m.cloud_question_allowed("crop", True, context=True))

    def test_exact_commands(self):
        for command, action in [("open dashboard", "dashboard"), ("ಪ್ರೊಫೈಲ್ ತೆರೆಯಿರಿ", "profile"), ("कैलेंडर खोलो", "calendar")]:
            self.assertEqual(identify(command)[:2], ("navigation", [action]))
        self.assertNotEqual(identify("delete all crops")[0], "navigation")

    async def test_duplicate_write(self):
        p = Payload(title="water")
        async def create():
            return await idem.create(self.db, "crop_tasks", "farmer", "one-key", p, {"user_id": "farmer", "title": "water"})
        rows = await asyncio.gather(*(create() for _ in range(30)))
        self.assertEqual(sum(new for _, new in rows), 1)
        self.assertEqual(len(self.db["crop_tasks"].rows), 1)
        with self.assertRaises(HTTPException) as exc:
            await idem.previous(self.db, "crop_tasks", "farmer", "one-key", Payload(title="other"))
        self.assertEqual(exc.exception.status_code, 409)
        self.assertIsNone(await idem.previous(self.db, "crop_tasks", "another-user", "one-key", p))

    def test_cache_expiration_and_invalidation(self):
        key = m.cache_key("en", "crop")
        m.faq_put(key, "public editorial")
        self.assertEqual(m.faq_get(key), "public editorial")
        with patch.object(m.time, "monotonic", return_value=10**12):
            self.assertIsNone(m.faq_get(key))
        m.faq_put(key, "new")
        m.invalidate_faq()
        self.assertIsNone(m.faq_get(key))

    async def test_singleflight(self):
        runtime = m.Runtime(1, 2)
        calls = []
        async def work():
            calls.append(1)
            await asyncio.sleep(.01)
            return "ok"
        ans = await asyncio.gather(*(runtime.run(("owner", "same"), work) for _ in range(30)))
        self.assertEqual(ans, ["ok"] * 30)
        self.assertEqual(len(calls), 1)

    async def test_429_stops_retry_and_opens_circuit(self):
        runtime = m.Runtime(2, 8)
        count = []
        def provider():
            count.append(1)
            raise ValueError("quota")
        params = (self.db, "owner", self.cfg)
        with self.assertRaises(m.Busy):
            await runtime.generate(*params, "a", provider, lambda e: (429, True, 120), {})
        with self.assertRaises(m.Busy):
            await runtime.generate(*params, "b", provider, lambda e: (429, True, 120), {})
        self.assertEqual(len(count), 1)
        # A separate worker reads the persisted cooldown.
        another = m.Runtime(2, 8)
        with self.assertRaises(m.Busy):
            await another.generate(*params, "c", provider, lambda e: (429, True, 120), {})
        self.assertEqual(len(count), 1)

    async def test_transient_retry_counts_attempts(self):
        runtime = m.Runtime(1, 1)
        calls = []
        def provider():
            calls.append(1)
            if len(calls) == 1:
                raise ValueError("transient")
            return ("answer", "mock")
        usage = {}
        result = await runtime.generate(self.db, "owner", self.cfg, "key", provider, lambda e: (503, True, None), usage)
        self.assertEqual(result, ("answer", "mock"))
        self.assertEqual(usage["requests"], 2)
        self.assertEqual(usage["provider_errors"], 1)

    async def test_disconnected_waiter_does_not_repeat_request(self):
        runtime = m.Runtime(1, 1)
        started = asyncio.Event()
        release = asyncio.Event()
        calls = []
        async def work():
            calls.append(1)
            started.set()
            await release.wait()
            return "ok"
        first = asyncio.create_task(runtime.run("same", work))
        await started.wait()
        first.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await first
        second = asyncio.create_task(runtime.run("same", work))
        release.set()
        self.assertEqual(await second, "ok")
        self.assertEqual(len(calls), 1)

    async def test_slow_provider_bounded_concurrency(self):
        rt = m.Runtime(2, 3)
        peak = active = 0
        async def work():
            nonlocal peak, active
            active += 1
            peak = max(peak, active)
            await asyncio.sleep(.03)
            active -= 1
            return "ok"
        result = await asyncio.gather(*(rt.run(i, work) for i in range(20)), return_exceptions=True)
        self.assertEqual(peak, 2)
        self.assertEqual(sum(x == "ok" for x in result), 5)
        self.assertEqual(sum(isinstance(x, m.Busy) for x in result), 15)

    async def test_provider_nonretryable(self):
        rt = m.Runtime(1, 1)
        calls = []
        def provider():
            calls.append(1)
            raise ValueError("invalid")
        usage = {}
        with self.assertRaises(m.Busy):
            await rt.generate(self.db, "owner", self.cfg, "key", provider, lambda e: (400, False, None), usage)
        self.assertEqual(len(calls), 1)
        self.assertEqual(usage["requests"], 1)

    async def test_settings_cannot_exceed_environment(self):
        with patch.dict(os.environ, {"MITRA_CLOUD_ENABLED": "true", "MITRA_GLOBAL_RPM": "5"}):
            await self.db["mitra_config"].update_one({"_id": "limits"}, {"$set": {"enabled": True, "global_rpm": 900}})
            self.assertEqual((await m.config(self.db))["global_rpm"], 5)
        with patch.dict(os.environ, {"MITRA_CLOUD_ENABLED": "false"}):
            self.assertFalse((await m.config(self.db))["enabled"])
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("MITRA_CLOUD_ENABLED", None)
            os.environ.pop("MITRA_GLOBAL_RPD", None)
            fake_settings = type("_Cfg", (), {"MITRA_CLOUD_ENABLED": True, "MITRA_USER_RPM": 2, "MITRA_GLOBAL_RPM": 5, "MITRA_GLOBAL_RPD": 30})()
            with patch.object(m, "_app_settings", fake_settings):
                lim = m.limits()
                self.assertTrue(lim["enabled"])
                self.assertEqual(lim["global_rpd"], 30)

    async def test_mock_load_100_500_1000(self):
        for clients in (100, 500, 1000):
            db = DB()
            rt = m.Runtime(2, 8)
            cfg = {**self.cfg, "global_rpm": 5, "global_rpd": 20}
            calls = []
            def provider():
                calls.append(1)
                return ("generic answer", "mock")
            async def run(n):
                try:
                    return await rt.generate(db, str(n), cfg, str(n), provider, lambda e: (503, False, None), {})
                except m.Busy:
                    return "local fallback path"
            responses = await asyncio.gather(*(run(n) for n in range(clients)))
            self.assertEqual(len(responses), clients)
            self.assertLessEqual(len(calls), 5)
            self.assertEqual(sum(x == "local fallback path" for x in responses), clients-len(calls))
            print(f"MOCK LOAD {clients}: {len(calls)} provider calls; {clients-len(calls)} fallback paths")


if __name__ == "__main__":
    unittest.main()
