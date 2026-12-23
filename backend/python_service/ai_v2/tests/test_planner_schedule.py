import unittest
from fastapi import HTTPException
from unittest.mock import patch

from backend.python_service.ai_v2.app import _materialize_model_schedule, _validated_plan, generate_plan, triage_assistant, respond_assistant
from backend.python_service.ai_v2.schemas import AssistantRequest, PlannerRequest


def request(**overrides):
    values = {
        "region": "Da Lat",
        "days": 2,
        "departureTime": "08:30",
        "maxStopsPerDay": 1,
        "candidateLocations": [
            {"id": "p1", "name": "Ho Xuan Huong"},
            {"id": "p2", "name": "Lang Biang"},
        ],
    }
    values.update(overrides)
    return PlannerRequest(**values)


class PlannerScheduleTests(unittest.TestCase):
    def test_materializes_ids_to_canonical_api_plan(self):
        req = request(keepIds=["p2"])
        plan = _materialize_model_schedule(
            {"days": [{"locationIds": ["p2"]}, {"locationIds": ["p1"]}]}, req
        )
        checked = _validated_plan(plan, req)
        self.assertEqual([d["dayNumber"] for d in checked["days"]], [1, 2])
        self.assertEqual(checked["days"][0]["items"][0]["locationName"], "Lang Biang")
        self.assertEqual(checked["days"][0]["items"][0]["startTime"], "08:30")
        self.assertEqual(checked["generationMethod"], "local-model-v2")

    def test_empty_day_is_filled_from_verified_candidates(self):
        req = request(maxStopsPerDay=2)
        plan = _materialize_model_schedule({"days": [{"locationIds": ["p1", "p2"]}, {"locationIds": []}]}, req)
        self.assertTrue(all(day["items"] for day in plan["days"]))
        self.assertEqual(sum(len(day["items"]) for day in plan["days"]), 2)

    def test_rejects_unknown_or_repeated_ids(self):
        req = request()
        for schedule in (
            {"days": [{"locationIds": ["missing"]}, {"locationIds": []}]},
            {"days": [{"locationIds": ["p1"]}, {"locationIds": ["p1"]}]},
        ):
            with self.subTest(schedule=schedule), self.assertRaises(ValueError):
                _materialize_model_schedule(schedule, req)

    def test_similar_marked_stop_is_replaced_and_added_selection_is_required(self):
        req = request(similarIds=["p1"])
        with self.assertRaises(ValueError):
            _materialize_model_schedule({"days": [{"locationIds": ["p1"]}, {"locationIds": []}]}, req)
        selected_req = request(selectedIds=["p2"])
        selected_plan = _materialize_model_schedule({"days": [{"locationIds": ["p1"]}, {"locationIds": []}]}, selected_req)
        self.assertEqual([day["items"][0]["locationId"] for day in selected_plan["days"]], ["p1", "p2"])

    def test_rejects_wrong_day_count_daily_limit_and_missing_kept_id(self):
        cases = [
            ({"days": [{"locationIds": ["p1"]}]}, request()),
            ({"days": [{"locationIds": ["p1", "p2"]}, {"locationIds": []}]}, request()),
        ]
        for schedule, req in cases:
            with self.subTest(schedule=schedule), self.assertRaises(ValueError):
                _materialize_model_schedule(schedule, req)

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_generate_route_expands_model_schedule_without_changing_api_shape(self, generate):
        generate.return_value = {"days": [{"locationIds": ["p1"]}, {"locationIds": ["p2"]}]}
        plan = generate_plan(request())
        self.assertEqual(plan["generationMethod"], "local-model-v2")
        self.assertEqual(plan["days"][1]["items"][0]["locationId"], "p2")
        self.assertEqual(plan["days"][1]["items"][0]["locationName"], "Lang Biang")

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_invalid_model_schedule_returns_error_instead_of_fallback(self, generate):
        generate.return_value = {"days": [{"locationIds": ["invented"]}, {"locationIds": []}]}
        with self.assertRaises(HTTPException) as caught:
            generate_plan(request())
        self.assertEqual(caught.exception.status_code, 502)

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_assistant_triage_works_without_windows_tzdata(self, generate):
        generate.return_value = {"inScope": True, "intent": "weather", "place": "Da Lat", "date": None}
        result = triage_assistant(AssistantRequest(question="Thời tiết Đà Lạt thế nào?"))
        self.assertEqual(result["intent"], "weather")
        payload = generate.call_args.args[2]
        self.assertRegex(payload["today"], r"^\d{4}-\d{2}-\d{2}$")

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_weather_summary_evidence_is_used_instead_of_being_reported_missing(self, generate):
        generate.return_value = {"inScope": True, "intent": "weather", "answer": "placeholder", "sources": []}
        request = AssistantRequest(question="Ngày mai Đà Lạt có mưa không?", evidence=[{
            "stableId": "weather:loc-1:2026-12-21", "verified": True, "place": "Đà Lạt", "date": "2026-12-21",
            "observedAt": "2026-12-20T00:00:00Z", "summary": {"minTemperatureC": 14, "maxTemperatureC": 21,
                "conditions": ["mây rải rác"], "maxRainMm3h": 0, "anyRain": False}
        }])
        result = respond_assistant(request)
        self.assertIn("14–21°C", result["answer"])
        self.assertIn("mây rải rác", result["answer"])
        self.assertEqual(result["sources"][0]["stableId"], "weather:loc-1:2026-12-21")

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_place_answer_is_short_and_does_not_claim_unverified_popularity(self, generate):
        generate.return_value = {"inScope": True, "intent": "place", "answer": "placeholder", "sources": []}
        result = respond_assistant(AssistantRequest(question="Địa điểm nhiều người ghé ở Vũng Tàu?", evidence=[
            {"stableId": "vt-1", "name": "Bãi Sau", "region": "Vũng Tàu"},
            {"stableId": "vt-2", "name": "Hải đăng", "region": "Vũng Tàu"},
        ]))
        self.assertIn("Bãi Sau; Hải đăng", result["answer"])
        self.assertIn("chưa được xác minh", result["answer"])
        self.assertEqual(result["placeIds"], ["vt-1", "vt-2"])


if __name__ == "__main__":
    unittest.main()
