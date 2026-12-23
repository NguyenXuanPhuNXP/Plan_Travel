import unittest
from unittest.mock import patch

from backend.python_service.ai_v2.app import triage_assistant
from backend.python_service.ai_v2.place_reference_model import classify_place_reference
from backend.python_service.ai_v2.schemas import AssistantRequest


class PlaceReferenceModelTests(unittest.TestCase):
    def test_ambiguous_fragment_does_not_inherit_stale_city(self):
        result = classify_place_reference("Thời tiết tại ninh 3 ngày tới thế nào?", "Vũng Tàu")
        self.assertEqual(result["mode"], "ambiguous")
        self.assertGreater(result["confidence"], 0.65)

    def test_full_city_name_is_explicit(self):
        result = classify_place_reference("ngày mai đà lạt mưa không?", "Vũng Tàu")
        self.assertEqual(result["mode"], "explicit")

    def test_clear_follow_up_can_use_context(self):
        result = classify_place_reference("Thời tiết chỗ ấy ra sao?", "Vũng Tàu")
        self.assertEqual(result["mode"], "follow_up")

    def test_missing_place_without_context_stays_missing(self):
        result = classify_place_reference("Có mưa ngày mai không?", None)
        self.assertEqual(result["mode"], "missing")

    def test_full_compound_location_is_not_marked_ambiguous(self):
        result = classify_place_reference("thời tiết ninh bình 3 ngày tới?", "Vũng Tàu")
        self.assertEqual(result["mode"], "explicit")

    def test_tay_ninh_is_explicit_even_with_stale_saigon_context(self):
        result = classify_place_reference("Thời tiết Tây Ninh ngày mai", "Sài Gòn")
        self.assertEqual(result["mode"], "explicit")

    def test_ninh_fragment_stays_ambiguous_in_tomorrow_weather_wording(self):
        result = classify_place_reference("Thời tiết tại ninh ngày mai", "Sài Gòn")
        self.assertEqual(result["mode"], "ambiguous")

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_triage_clarifies_instead_of_reusing_old_city(self, generate):
        generate.return_value = {"inScope": True, "intent": "weather", "place": "Vũng Tàu",
                                 "date": "2026-12-24", "missing": []}
        request = AssistantRequest(question="Thời tiết tại ninh 3 ngày tới thế nào?",
                                   context={"place": "Vũng Tàu", "date": "2026-12-23", "history": []})
        result = triage_assistant(request)
        self.assertIsNone(result["place"])
        self.assertIn("place", result["missing"])
        self.assertEqual(result["placeReferenceMode"], "ambiguous")


if __name__ == "__main__":
    unittest.main()
