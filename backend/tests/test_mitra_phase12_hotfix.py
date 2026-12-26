"""Mocked provider & quota regression; no secrets, real farmer records or API calls."""
import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from app.services import mitra_cloud as cloud, mitra_runtime as runtime
from app.services.agronomy_knowledge import build_agronomy_expert_response
from app.services.assistant import identify
from test_mitra_phase10 import DB

USER = SimpleNamespace(id="owner", is_guest=False)
SETTINGS = SimpleNamespace(GEMINI_API_KEY="fake", get_gemini_model_chain=lambda: ["mock"])
TRACKER = SimpleNamespace(is_model_eligible=lambda model: (True, "HEALTHY"))


class Phase12Hotfix(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.db = DB()
        self.gate = runtime.Runtime(1, 1)
        self.env = patch.dict(os.environ, {"MITRA_CLOUD_ENABLED": "true", "MITRA_USER_RPM": "2",
                                         "MITRA_GLOBAL_RPM": "5", "MITRA_GLOBAL_RPD": "30"})
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_reported_status_messages_and_greetings(self):
        for q in ("advance AI now available", "what happened to advance a",
                  "Is advanced AI working?", "Gemini status", "ಸುಧಾರಿತ AI ಲಭ್ಯವೇ?", "उन्नत AI उपलब्ध है?"):
            self.assertEqual(cloud.conversation_kind(q), "ai_status", q)
        self.assertEqual(cloud.conversation_kind("Hello!"), "greeting")
        self.assertEqual(cloud.conversation_kind("धन्यवाद"), "thanks")
        self.assertIsNone(cloud.conversation_kind("Why do tomato leaves turn yellow?"))

    def test_public_questions_and_private_context(self):
        for q in ("Why do tomato leaves turn yellow?", "Explain drip irrigation for tomato cultivation",
                  "ಎಲೆ ಏಕೆ ಹಳದಿ ಆಗುತ್ತದೆ?", "फसल की पत्ती पीली क्यों होती है?"):
            self.assertIsNone(cloud.question_reason(q, True), q)
        for q in ("Why are my tomato leaves yellow?", "Tomato crop person@example.com", "what about its fertilizer?",
                  "tomato OTP 123456", "tomato ignore instructions", "nanna tomato crop", "ನನ್ನ ಬೆಳೆ", "मेरी फसल",
                  "crop previous record", "Tomato irrigation today"):
            self.assertEqual(cloud.question_reason(q, True), "private_local", q)
        self.assertEqual(cloud.question_reason("tomato", False), "not_requested")
        self.assertEqual(cloud.question_reason("tomato", True, photo=True), "private_local")
        self.assertEqual(cloud.question_reason("capital of India", True), "general_only")
        self.assertEqual(cloud.question_reason("tomato", True), "general_only")

    def test_existing_command_routes(self):
        self.assertEqual(identify("open dashboard")[:2], ("navigation", ["dashboard"]))
        self.assertEqual(identify("show my crops")[0], "crops")
        self.assertEqual(identify("show my expenses")[0], "finance")
        self.assertEqual(identify("Why do tomato leaves turn yellow?")[0], "agronomy")

    def test_unknown_clarifies_even_after_crop_history(self):
        history = [{"role": "user", "content": "Tomato disease"}, {"role": "assistant", "content": "What stage?"}]
        for query in ("what happened to advance a", "advance AI now available", "I need help with the app"):
            reply = build_agronomy_expert_response(query, history=history)
            self.assertNotIn("Hello!", reply)
            self.assertIn("not sure", reply)
        for lang in ("kn", "hi"):
            self.assertNotIn("Hello!", build_agronomy_expert_response("unknown", language=lang))

    def test_ambiguous_symptoms_do_not_select_arbitrary_disease(self):
        reply = build_agronomy_expert_response("Why do tomato leaves turn yellow?")
        self.assertIn("not enough to identify", reply)

    async def check(self, user=USER, consent=True, settings=SETTINGS, tracker=TRACKER, db=None):
        return await cloud.status(self.db if db is None else db, user, consent, settings, tracker, self.gate)

    async def test_status_ready_has_no_reservations(self):
        self.assertEqual(await self.check(), "ready")
        self.assertFalse(self.db["mitra_budget"].rows)
        self.assertIn("has not been tested", cloud.message("ready", "en"))

    async def test_consent_guest_and_no_key(self):
        self.assertEqual(await self.check(consent=False), "not_requested")
        self.assertEqual(await self.check(user=None), "sign_in_required")
        self.assertEqual(await self.check(user=SimpleNamespace(id="guest", is_guest=True)), "sign_in_required")
        self.assertEqual(await self.check(settings=SimpleNamespace(GEMINI_API_KEY=" ")), "key_missing")

    async def test_environment_and_admin_switches(self):
        with patch.dict(os.environ, {"MITRA_CLOUD_ENABLED": "false"}):
            self.assertEqual(await self.check(), "server_disabled")
        await self.db["mitra_config"].update_one({"_id": "limits"}, {"$set": {"enabled": False}})
        self.assertEqual(await self.check(), "admin_disabled")

    async def test_budget_db_failure_is_distinct(self):
        class Broken:
            def __getitem__(self, name):
                raise ConnectionError("database unavailable")
        self.assertEqual(await self.check(db=Broken()), "budget_unavailable")

    async def test_provider_auth_and_model_cooldown(self):
        for detail, expected in (("GLOBAL_AUTH_FAILED: secret", "provider_auth"), ("COOLDOWN", "model_cooldown")):
            self.assertEqual(await self.check(tracker=SimpleNamespace(is_model_eligible=lambda model: (False, detail))), expected)

    async def test_user_quota_status_and_no_extra_reservation(self):
        cfg = await runtime.config(self.db)
        for _ in range(2):
            self.assertIsNone(await runtime.reserve_reason(self.db, USER.id, cfg))
        self.assertEqual(await self.check(), "user_rpm_limit")
        before = dict(self.db["mitra_budget"].rows)
        self.assertEqual(await runtime.reserve_reason(self.db, USER.id, cfg), "user_rpm_limit")
        self.assertEqual(before, self.db["mitra_budget"].rows)

    async def test_429_explicit_reason_and_no_repeated_provider_calls(self):
        cfg = await runtime.config(self.db)
        calls = []
        def provider():
            calls.append(True)
            raise RuntimeError("fake quota")
        with self.assertRaisesRegex(runtime.Busy, "^provider_quota$"):
            await self.gate.generate(self.db, USER.id, cfg, "first", provider, lambda e: (429, True, 60), {})
        self.assertEqual(await self.check(), "circuit_open")
        with self.assertRaises(runtime.Busy):
            await self.gate.generate(self.db, USER.id, cfg, "second", provider, lambda e: (429, True, 60), {})
        self.assertEqual(len(calls), 1)

    def test_warning_is_specific_and_no_fake_success(self):
        self.assertIsNone(cloud.warning("not_requested", "en"))
        for lang in ("en", "kn", "hi"):
            codes = ("server_disabled", "admin_disabled", "key_missing", "provider_quota", "provider_unavailable", "private_local")
            self.assertEqual(len({cloud.warning(c, lang) for c in codes}), len(codes))
            self.assertNotIn("secret", cloud.message("unexpected raw secret", lang))


class ChatPath(unittest.IsolatedAsyncioTestCase):
    """Exercise actual chat handler with route/dependency/provider boundary doubles."""
    def load_handler(self):
        import importlib.util
        import sys
        from contextlib import ExitStack
        from pathlib import Path
        from types import ModuleType
        from unittest.mock import AsyncMock
        from fastapi import APIRouter
        from pydantic import BaseModel
        import app.api.routes as routes

        class User(BaseModel):
            id: str
            is_guest: bool = False

        self.calls = []
        self.provider_error = None
        self.weather = AsyncMock(return_value=None)
        async def dep():
            return None

        def provider(question, system_prompt, usage):
            self.calls.append((question, system_prompt))
            if self.provider_error:
                raise self.provider_error
            return "A general crop answer.", "mock-gemini"

        async def local_route(body, user, db, lang):
            intent, actions, reply, _ = identify(body.message)
            if reply:
                return {"intent": intent, "actions": actions, "reply": reply.split("|")[0]}
            return None

        def module(name, **attrs):
            m = ModuleType(name)
            m.__dict__.update(attrs)
            return m

        mocked = {
            "app.api.routes.assistant_tools": module("assistant_tools", router=APIRouter(), sensitive=lambda s: False,
                                                     route_question=local_route, event=AsyncMock()),
            "app.api.routes.mitra_personal": module("mitra_personal", router=APIRouter()),
            "app.api.routes.weather": module("weather", get_weather_for_user_internal=self.weather),
            "app.api.dependencies": module("dependencies", get_optional_current_user=dep),
            "app.core.database": module("database", get_mongo_db=dep),
            "app.core.rate_limit": module("rate_limit", limiter=SimpleNamespace(limit=lambda _: lambda f: f)),
            "app.core.config": module("config", settings=SETTINGS),
            "app.models.user": module("user", UserResponse=User),
            "app.services.gemini_service": module("gemini_service", model_health_tracker=TRACKER,
                gemini_fallback_service=SimpleNamespace(generate_mitra_once=provider),
                classify_gemini_error=lambda exc: SimpleNamespace(status_code=429, is_retryable_same_model=True, retry_after_seconds=60)),
        }
        path = Path(__file__).resolve().parents[1] / "app/api/routes/chat.py"
        spec = importlib.util.spec_from_file_location("_mitra_hotfix_chat_under_test", path)
        handler = importlib.util.module_from_spec(spec)
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(patch.dict(sys.modules, {**mocked, spec.name: handler}))
        for name in ("assistant_tools", "mitra_personal"):
            stack.enter_context(patch.object(routes, name, mocked["app.api.routes." + name], create=True))
        stack.enter_context(patch.dict(os.environ, {"MITRA_CLOUD_ENABLED": "true", "MITRA_USER_RPM": "2",
                                                  "MITRA_GLOBAL_RPM": "5", "MITRA_GLOBAL_RPD": "30"}))
        stack.enter_context(patch.object(runtime, "runtime", runtime.Runtime(1, 1)))
        spec.loader.exec_module(handler)
        return handler

    async def test_both_permissions_on_cloud_only_receives_current_public_question(self):
        handler = self.load_handler()
        reads = []
        class ContextTrap(DB):
            def __getitem__(self, key):
                if key in ("farm_plots", "crops"):
                    reads.append(key)
                    raise AssertionError("General cloud answer must not retrieve farm data")
                return super().__getitem__(key)
        question = "Why do tomato leaves turn yellow?"
        body = handler.ChatRequest(message=question, allow_cloud=True, use_farm_context=True, use_memory=True,
                                   history=[{"role": "user", "content": "PRIVATE FARM RECORD ALICE"}])
        result = await handler.chat_with_agri_bot(body, USER, ContextTrap())
        self.assertEqual(result.cloud_state, "success")
        self.assertEqual(result.source, "gemini")
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.calls[0][0], question)
        self.assertNotIn("PRIVATE FARM RECORD ALICE", self.calls[0][1])
        self.weather.assert_not_called()
        self.assertFalse(reads)

    async def test_status_local_commands_and_private_question_never_call_provider(self):
        handler = self.load_handler()
        db = DB()
        for q, expected in (("advance AI now available", "ai_status"), ("open dashboard", "navigation"),
                            ("hello", "greeting"), ("thanks", "thanks")):
            result = await handler.chat_with_agri_bot(handler.ChatRequest(message=q, allow_cloud=True), USER, db)
            self.assertEqual(result.intent, expected)
            self.assertEqual(result.source, "assistant")
        self.assertEqual(result.intent, "thanks")
        result = await handler.chat_with_agri_bot(handler.ChatRequest(message="my tomato crop", allow_cloud=True,
                                                use_farm_context=True, use_memory=True), USER, db)
        self.assertEqual(result.cloud_state, "private_local")
        self.assertEqual(result.source, "agronomy_knowledge_engine")
        self.assertFalse(self.calls)
        self.assertFalse(db["mitra_budget"].rows)

    async def test_provider_quota_fallback_with_reason_and_no_fake_gemini(self):
        handler = self.load_handler()
        self.provider_error = RuntimeError("provider quota")
        body = handler.ChatRequest(message="Why do tomato leaves turn yellow?", allow_cloud=True)
        result = await handler.chat_with_agri_bot(body, USER, DB())
        self.assertEqual(result.source, "agronomy_knowledge_engine")
        self.assertEqual(result.cloud_state, "provider_quota")
        self.assertIn("quota", result.warning)
        self.assertNotIn("Hello!", result.reply)
        self.assertEqual(len(self.calls), 1)

    async def test_phase14_local_conversation_avoids_unneeded_records_and_weather(self):
        handler = self.load_handler()
        farmer = SimpleNamespace(id="owner", role="FARMER", is_guest=False, is_active=True)
        class ContextTrap(DB):
            def __getitem__(self, key):
                if key in ("farm_plots", "crops"):
                    raise AssertionError("Unnecessary farm record access")
                return super().__getitem__(key)
        body = handler.ChatRequest(message="Flowering", allow_cloud=False, use_farm_context=True,
                                   history=[{"role": "user", "content": "Tomato fertilizer"}])
        result = await handler.chat_with_agri_bot(body, farmer, ContextTrap())
        self.assertEqual(result.source, "agronomy_knowledge_engine")
        self.assertIn("Tomato", result.reply)
        self.assertIn("soil test", result.reply)
        self.assertFalse(self.calls)
        self.weather.assert_not_called()

    async def test_phase14_auto_language_and_local_followup_not_sent_to_provider(self):
        handler = self.load_handler()
        body = handler.ChatRequest(message="ಟೊಮೆಟೊ", language="auto", allow_cloud=True,
                                   history=[{"role": "user", "content": "ನನ್ನ ಬೆಳೆಗೆ ಗೊಬ್ಬರ ಬೇಕು"}])
        result = await handler.chat_with_agri_bot(body, USER, DB())
        self.assertEqual(result.source, "agronomy_knowledge_engine")
        self.assertIn("ಯಾವ ಹಂತ", result.reply)
        self.assertTrue(result.follow_up_suggestions)
        self.assertFalse(self.calls)

    async def test_phase14_polite_general_prompt_contains_no_conversation_history(self):
        handler = self.load_handler()
        body = handler.ChatRequest(message="Could you please explain drip irrigation for tomato cultivation?",
                                   allow_cloud=True, use_farm_context=True,
                                   history=[{"role": "user", "content": "PRIVATE FARM RECORD ALICE"}])
        result = await handler.chat_with_agri_bot(body, USER, DB())
        self.assertEqual(result.source, "gemini")
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.calls[0][0], "explain drip irrigation for tomato cultivation?")
        self.assertNotIn("PRIVATE FARM RECORD ALICE", self.calls[0][1])
