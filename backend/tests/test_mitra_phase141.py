"""Regression for farmer-reported Ragi follow-up and shared local crop identities."""
import unittest

from app.services import agronomy_knowledge as a
from app.services.crop_catalog import CROP_MULTILINGUAL_ALIASES
from app.services.assistant import market_crop


def turns(*texts):
    return [{"role": "user", "content": text} for text in texts]


class Phase141(unittest.TestCase):
    def test_all_ragi_names(self):
        for alias in CROP_MULTILINGUAL_ALIASES["ragi"] + ("मंडुआ", "नाचनी", "రాగి", "கேழ்வரகு", "ರಾಗಿಗೆ"):
            with self.subTest(alias=alias):
                self.assertEqual(a.detect_crop_in_text(alias), "ragi")
                self.assertEqual(market_crop(alias), "ragi")
        self.assertEqual(a.detect_crop_in_text("ರಾಗಿಗೆ ಗೊಬ್ಬರ"), "ragi")

    def test_reported_dialogue_and_local_grain_stage(self):
        previous = turns("What fertilizer should I use?")
        self.assertIn("Which crop", a.build_agronomy_expert_response(previous[0]["content"]))
        reply = a.build_agronomy_expert_response("Ragi", history=previous)
        self.assertIn("Ragi", reply)
        self.assertIn("What stage", reply)
        self.assertIn("Grain filling", reply)
        self.assertNotIn("Fruiting", reply)
        suggestions = a.dialogue_suggestions("Ragi", "en-US", previous)
        self.assertIn("Grain filling", suggestions)
        for stage in suggestions:
            with self.subTest(stage=stage):
                answer = a.build_agronomy_expert_response(stage, history=previous + turns("Ragi"))
                self.assertIn("Ragi", answer)
                self.assertIn("soil test", answer)
                self.assertIn("verified crop-specific fertilizer schedule", answer)
                self.assertNotIn("g/L", answer)
                self.assertNotIn("kg/acre", answer)

    def test_local_language_and_stage_roundtrip(self):
        for crop, language, topic, stage, expectation in (
            ("ರಾಗಿ", "kn-IN", "ಗೊಬ್ಬರ ಬೇಕು", "ಕಾಳು ತುಂಬುವ ಹಂತ", "ಮಣ್ಣು ಪರೀಕ್ಷೆ"),
            ("रागी", "hi-IN", "खाद बताएं", "दाना भरने की अवस्था", "मिट्टी जांच"),
        ):
            with self.subTest(language=language):
                history = turns(topic)
                self.assertIn(stage, a.dialogue_suggestions(crop, language, history))
                self.assertIn(stage, a.build_agronomy_expert_response(crop, language, history=history))
                self.assertIn(expectation, a.build_agronomy_expert_response(stage, language, history=history + turns(crop)))

    def test_common_karnataka_crops_and_catalog_only_guidance(self):
        for alias, key in (("banana", "banana"), ("ಅಡಿಕೆ", "arecanut"), ("groundnut", "groundnut"),
                           ("ತೊಗರಿ", "tur"), ("bajra", "bajra"), ("ನವಣೆ", "foxtail"), ("ಬದನೆಕಾಯಿ", "brinjal"),
                           ("green gram", "green gram"), ("ಮೆಕ್ಕೆಜೋಳ", "maize")):
            with self.subTest(alias=alias):
                self.assertEqual(a.detect_crop_in_text(alias), key)
                reply = a.build_agronomy_expert_response(alias, history=turns("What fertilizer?"))
                self.assertIn("What stage", reply)
                self.assertNotIn("I’m not sure", reply)

    def test_no_false_match_duplicate_or_unsafe_context(self):
        for phrase in ("What is the market price?", "gram", "jaggery", "copra", "ragini", "ragi123", "aragira"):
            self.assertIsNone(a.detect_crop_in_text(phrase), phrase)
        self.assertEqual(a.detect_crops_in_text("Ragi finger millet ರಾಗಿ"), ["ragi"])
        self.assertEqual(a.detect_crops_in_text("Tomato and Ragi"), ["tomato", "ragi"])
        self.assertIsNone(market_crop("Ragi and rice price"))
        self.assertEqual(market_crop("ragi price history"), "ragi")
        self.assertIsNone(a.detect_crop_in_text("ಜೋಳ"))  # maize/sorghum ambiguous regional name
        self.assertEqual(a.dialogue_slots("Ragi", turns("Tomato flowering fertilizer"))["stage"], None)
        self.assertIn("not enough to identify", a.build_agronomy_expert_response("ragi leaves yellow"))
        self.assertNotIn("Ragi", a.build_agronomy_expert_response("What fertilizer?", history=[{"role": "assistant", "content": "Ragi"}]))

    def test_standalone_crop_has_relevant_choices(self):
        self.assertIn("Ragi", a.build_agronomy_expert_response("Ragi"))
        suggestions = a.dialogue_suggestions("Ragi", "en-US")
        self.assertTrue(all("Ragi" in item for item in suggestions))
        self.assertTrue(any("fertilizer" in item for item in suggestions))
        self.assertIn("Ragi", a.dialogue_suggestions("What fertilizer?", "en-US"))


if __name__ == "__main__":
    unittest.main()
