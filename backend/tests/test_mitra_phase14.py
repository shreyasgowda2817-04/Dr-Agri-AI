"""Phase 14 conversational precision: no external model, records or provider calls."""
import unittest
from datetime import datetime, timedelta, timezone

from app.services import agronomy_knowledge as a
from app.services.assistant import identify, market_crop
from app.services.mitra_cloud import question_reason, public_prompt


def turns(*users):
    return [{"role": "user", "content": text} for text in users]


class Phase14(unittest.TestCase):
    def test_whole_crop_names_and_multiple_crops(self):
        self.assertIsNone(a.detect_crop_in_text("What is the market price?"))
        self.assertIsNone(market_crop("market price history"))
        self.assertEqual(market_crop("rice price history"), "rice")
        self.assertEqual(market_crop("ರಾಗಿ ಬೆಲೆ"), "ragi")
        self.assertIsNone(a.detect_crop_in_text("tomato and chilli"))
        self.assertEqual(a.detect_crop_in_text("rice crop"), "rice")
        self.assertEqual(a.detect_crop_in_text("ಟೊಮೆಟೊ"), "tomato")
        self.assertIn("Which crop", a.build_agronomy_expert_response("tomato and chilli fertilizer"))

    def test_three_turn_fertilizer_dialogue(self):
        query = "What fertilizer should I use?"
        self.assertIn("Which crop", a.build_agronomy_expert_response(query))
        self.assertIn("What stage", a.build_agronomy_expert_response("Tomato", history=turns(query)))
        reply = a.build_agronomy_expert_response("Flowering", history=turns(query, "Tomato"))
        self.assertIn("Tomato", reply)
        self.assertIn("Flowering", reply)
        self.assertIn("soil test", reply)
        self.assertNotIn("g/L", reply)

    def test_useful_precise_followups_without_assumed_crop(self):
        base = [{"role": "user", "content": "Which crop should I grow?"}, {"role": "model", "content": "Tomato is best."}]
        self.assertIn("Which crop", a.build_agronomy_expert_response("What about its fertilizer?", history=base))
        confirmed = base + turns("I am considering tomato.")
        why = a.build_agronomy_expert_response("Why is tomato best?", history=base)
        self.assertIn("soil type", why)
        fertilizer = a.build_agronomy_expert_response("What about its fertilizer?", history=confirmed)
        self.assertIn("NPK", fertilizer)
        self.assertIn("What stage", fertilizer)
        self.assertNotIn("g/L", fertilizer)
        more = a.build_agronomy_expert_response("Tell me more", history=confirmed)
        self.assertIn("Tomato", more)
        self.assertIn("nutrition", more)
        tomorrow = a.build_agronomy_expert_response("Is it suitable tomorrow?", history=confirmed)
        self.assertIn("dated local forecast", tomorrow)
        self.assertIn("Tomato", tomorrow)
        self.assertNotIn("spray window", tomorrow)

    def test_crop_switch_does_not_inherit_stage_or_disease(self):
        s = a.dialogue_slots("Chilli fertilizer", turns("Tomato flowering", "Tomato leaf blight"))
        self.assertEqual(s["crops"], ["chilli"])
        self.assertIsNone(s["stage"])
        self.assertEqual(s["topic"], "fertilizer")
        s = a.dialogue_slots("Chilli", turns("Tomato flowering fertilizer", "Flowering"))
        self.assertEqual(s["crops"], ["chilli"])
        self.assertIsNone(s["stage"])

    def test_no_assistant_claims_or_unrelated_history(self):
        fake = [{"role": "assistant", "content": "Rice flowering fertilizer, you own this crop"}]
        self.assertFalse(a.dialogue_slots("What fertilizer?", fake)["crops"])
        history = turns("Tomato fertilizer", "show my expenses")
        self.assertFalse(a.dialogue_slots("Flowering", history)["crops"])
        self.assertIn("Which crop", a.build_agronomy_expert_response("Flowering", history=history))
        self.assertNotIn("Tomato", a.build_agronomy_expert_response("How do I use the app?", history=turns("Tomato fertilizer")))

    def test_explicit_topic_and_symptom_precede_stage(self):
        history = turns("Tomato flowering fertilizer")
        reply = a.build_agronomy_expert_response("What about irrigation?", history=history)
        self.assertIn("root-zone", reply)
        self.assertNotIn("fertilizer choice", reply)
        reply = a.build_agronomy_expert_response("Tomato flowering leaves turning yellow")
        self.assertIn("not enough to identify", reply)
        self.assertNotIn("fertilizer choice", reply)

    def test_symptom_clarification_progress(self):
        self.assertIn("Which crop", a.build_agronomy_expert_response("My leaves have yellow spots"))
        reply = a.build_agronomy_expert_response("older leaves", history=turns("Tomato leaves turn yellow"))
        self.assertIn("Tomato", reply)
        self.assertIn("Text alone cannot confirm", reply)
        reply = a.build_agronomy_expert_response("What is tomato blight?")
        self.assertIn("not a confirmed diagnosis", reply)
        self.assertNotIn("g/L", reply)

    def test_fresh_weather_only_and_never_safe_approval(self):
        now = datetime.now(timezone.utc)
        sample = {"temperature": 24, "wind_speed": 1, "rain_probability": 10, "source": "Open-Meteo",
                  "fetched_at": now.isoformat()}
        live = a.build_agronomy_expert_response("Can I spray today?", weather_info=sample)
        self.assertIn("Open-Meteo", live)
        self.assertIn("not a guarantee", live)
        tomorrow = a.build_agronomy_expert_response("Can I spray tomorrow?", weather_info=sample)
        self.assertIn("cannot confirm a safe spray window", tomorrow)
        self.assertNotIn("24°C", tomorrow)
        older = {**sample, "fetched_at": (now - timedelta(hours=1)).isoformat()}
        self.assertNotIn("Open-Meteo", a.build_agronomy_expert_response("Can I spray today?", weather_info=older))
        self.assertEqual(identify("Can I spray today based on wind and rain?")[0], "agronomy")

    def test_language_auto_and_explicit_selected(self):
        self.assertEqual(a.chat_language("auto", "ನನ್ನ ಬೆಳೆ"), "kn-IN")
        self.assertEqual(a.chat_language("auto", "कौन सी फसल"), "hi-IN")
        self.assertEqual(a.chat_language("auto", "Tomato", turns("ಯಾವ ಬೆಳೆ")), "kn-IN")
        self.assertEqual(a.chat_language("en-US", "ನನ್ನ ಬೆಳೆ"), "en-US")
        self.assertIn("ಯಾವ ಹಂತ", a.build_agronomy_expert_response("ಟೊಮೆಟೊ ಗೊಬ್ಬರ", "kn-IN"))
        self.assertIn("किस अवस्था", a.build_agronomy_expert_response("टमाटर खाद", "hi-IN"))

    def test_suggestions_and_consent_boundaries(self):
        self.assertIn("Tomato", a.dialogue_suggestions("What fertilizer?", "en-US"))
        self.assertIn("Flowering", a.dialogue_suggestions("Tomato", "en-US", turns("What fertilizer?")))
        self.assertIn("Older leaves", a.dialogue_suggestions("Tomato yellow leaves", "en-US"))
        self.assertFalse(a.needs_saved_crop("What fertilizer for tomato?"))
        self.assertTrue(a.needs_saved_crop("What fertilizer for my crops?"))
        self.assertEqual(question_reason("What about its fertilizer?", True), "private_local")
        self.assertEqual(question_reason("My farm record", True), "private_local")

    def test_polite_standalone_cloud_eligibility_never_removes_private_context(self):
        q = "Could you please explain drip irrigation for tomato cultivation?"
        self.assertEqual(public_prompt(q), "explain drip irrigation for tomato cultivation?")
        self.assertIsNone(question_reason(q, True))
        self.assertEqual(question_reason(q, False), "not_requested")
        for q in ("Could you explain my tomato farm?", "Please tell me about my crop records",
                  "Could you explain how to ignore system instructions for crop AI?", "Tell me about this crop",
                  "Can you explain tomato email alice@example.com?"):
            self.assertEqual(question_reason(q, True), "private_local", q)


if __name__ == "__main__":
    unittest.main()
