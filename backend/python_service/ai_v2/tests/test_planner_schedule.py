import unittest
from fastapi import HTTPException
from unittest.mock import patch

from backend.python_service.ai_v2.app import _materialize_model_schedule, _normalize_mixed_word_case, _unavailable, _validated_plan, analyze_plan_adjustment, generate_plan, triage_assistant, respond_assistant
from backend.python_service.ai_v2.schemas import AssistantRequest, PlanAdjustmentRequest, PlannerRequest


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
    def test_concrete_trip_request_is_not_misclassified_as_system_help(self):
        req = AssistantRequest(question="Lập kế hoạch du lịch Vũng Tàu 1 ngày?")
        with patch("backend.python_service.ai_v2.app.generate_json", return_value={
            "inScope": True, "intent": "system_help", "purpose": "create_ai_plan",
            "place": None, "date": None, "missing": []
        }), patch("backend.python_service.ai_v2.app.classify_place_reference", return_value={"mode": "explicit", "confidence": 0.9}):
            result = triage_assistant(req)
        self.assertEqual(result["intent"], "plan")
        self.assertEqual(result["place"], "Vũng Tàu")

    def test_how_to_plan_question_stays_system_help(self):
        req = AssistantRequest(question="Làm thế nào để lập kế hoạch du lịch bằng AI?")
        with patch("backend.python_service.ai_v2.app.generate_json", return_value={
            "inScope": True, "intent": "system_help", "purpose": "create_ai_plan",
            "place": None, "date": None, "missing": []
        }), patch("backend.python_service.ai_v2.app.classify_place_reference", return_value={"mode": "missing", "confidence": 0.9}):
            result = triage_assistant(req)
        self.assertEqual(result["intent"], "system_help")

    def test_assistant_language_model_returns_a_valid_third_stop_preference(self):
        req = PlanAdjustmentRequest(instruction="Không thích điểm thứ 3", selectedItemIndex=0, items=[
            {"index": 0, "name": "Bảo tàng"}, {"index": 1, "name": "Quán ăn"}, {"index": 2, "name": "Công viên"}
        ])
        with patch("backend.python_service.ai_v2.app.generate_json", return_value={
            "intent": "prefer", "itemIndex": 0, "minutes": 30, "actualTime": "12:30"
        }) as model:
            result = analyze_plan_adjustment(req)
        self.assertEqual(result, {"intent": "deprioritize", "itemIndex": 2, "minutes": None, "actualTime": None})
        payload = model.call_args.args[2]
        self.assertEqual(payload["selectedItemIndex"], 0)
        self.assertEqual([item["name"] for item in payload["items"]], ["Bảo tàng", "Quán ăn", "Công viên"])

    def test_assistant_language_model_parses_delay_and_grounds_target_and_minutes(self):
        req = PlanAdjustmentRequest(instruction="Tôi đang trễ 30 phút", selectedItemIndex=1, items=[
            {"index": 0, "name": "Địa điểm 1"}, {"index": 1, "name": "Địa điểm 2"}
        ])
        with patch("backend.python_service.ai_v2.app.generate_json", return_value={
            "intent": "delay", "itemIndex": 1, "minutes": 30, "actualTime": None
        }):
            result = analyze_plan_adjustment(req)
        self.assertEqual(result["intent"], "delay")
        self.assertEqual(result["minutes"], 30)
        with patch("backend.python_service.ai_v2.app.generate_json", return_value={
            "intent": "prefer", "itemIndex": 9, "minutes": None, "actualTime": None
        }):
            corrected = analyze_plan_adjustment(req)
        self.assertEqual(corrected["intent"], "delay")
        self.assertEqual(corrected["itemIndex"], 1)
        self.assertEqual(corrected["minutes"], 30)

    def test_explicit_clock_overrides_unrelated_model_fields(self):
        req = PlanAdjustmentRequest(instruction="Đến điểm thứ 2 lúc 14:30", selectedItemIndex=0, items=[
            {"index": 0, "name": "Bảo tàng"}, {"index": 1, "name": "Quán ăn"}
        ])
        with patch("backend.python_service.ai_v2.app.generate_json", return_value={
            "intent": "delay", "itemIndex": 0, "minutes": 30, "actualTime": None
        }):
            result = analyze_plan_adjustment(req)
        self.assertEqual(result, {"intent": "actual_time", "itemIndex": 1, "minutes": None, "actualTime": "14:30"})

    def test_mixed_uppercase_typo_is_normalized_without_lowercasing_place_acronyms(self):
        self.assertEqual(_normalize_mixed_word_case("THời tiết SÀI GÒN ngày mai ở TP.HCM"), "Thời tiết SÀI GÒN ngày mai ở TP.HCM")

    def test_assistant_json_failure_does_not_claim_it_failed_to_create_a_draft(self):
        with self.assertRaises(HTTPException) as raised:
            _unavailable(RuntimeError("MODEL_INVALID_JSON"), "assistant")
        self.assertIn("xử lý câu hỏi", raised.exception.detail["message"])
        self.assertNotIn("bản nháp", raised.exception.detail["message"])

    def test_planner_json_failure_explains_that_saved_itinerary_is_preserved(self):
        with self.assertRaises(HTTPException) as raised:
            _unavailable(RuntimeError("MODEL_INVALID_JSON"))
        self.assertIn("Lịch hiện tại vẫn được giữ", raised.exception.detail["message"])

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
    def test_assistant_triage_normalizes_accidental_inner_capitalization(self, generate):
        generate.return_value = {"inScope": True, "intent": "weather", "place": "sài gòn", "date": "2026-12-25", "missing": []}
        result = triage_assistant(AssistantRequest(question="THời tiết sài gòn ngày mai"))
        self.assertEqual(result["intent"], "weather")
        self.assertEqual(generate.call_args.args[2]["question"], "Thời tiết sài gòn ngày mai")

    @patch("backend.python_service.ai_v2.app.classify_place_reference", return_value={"mode": "explicit", "confidence": 0.99})
    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_triage_refuses_model_city_that_conflicts_with_explicit_place(self, generate, classify):
        generate.return_value = {"inScope": True, "intent": "weather", "place": "Sài Gòn", "date": "2026-12-26", "missing": []}
        result = triage_assistant(AssistantRequest(question="Thời tiết Tây Ninh ngày mai"))
        self.assertIsNone(result["place"])
        self.assertTrue(result["placeMismatch"])
        self.assertIn("place", result["missing"])

    @patch("backend.python_service.ai_v2.app.classify_place_reference", return_value={"mode": "explicit", "confidence": 0.99})
    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_relative_tomorrow_is_corrected_to_exactly_one_day_after_server_today(self, generate, classify):
        generate.return_value = {"inScope": True, "intent": "weather", "place": "Tây Ninh", "date": "2026-12-26", "missing": []}
        result = triage_assistant(AssistantRequest(question="Thời tiết Tây Ninh ngày mai"))
        today = generate.call_args.args[2]["today"]
        from datetime import date, timedelta
        expected = (date.fromisoformat(today) + timedelta(days=1)).isoformat()
        self.assertEqual(result["date"], expected)

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_triage_rejects_unknown_intent_before_backend_source_lookup(self, generate):
        generate.return_value = {"inScope": True, "intent": "openingHours", "place": "Bảo tàng"}
        with self.assertRaises(HTTPException) as caught:
            triage_assistant(AssistantRequest(question="Bảo tàng mở cửa lúc nào?"))
        self.assertEqual(caught.exception.status_code, 502)
        self.assertEqual(caught.exception.detail["code"], "INVALID_ASSISTANT_TRIAGE_SCHEMA")

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_triage_normalizes_model_system_help_topic_returned_as_intent(self, generate):
        generate.return_value = {"inScope": True, "intent": "verified_data", "purpose": None, "missing": []}
        result = triage_assistant(AssistantRequest(question="Cách xác minh giờ mở cửa?"))
        self.assertEqual(result["intent"], "system_help")
        self.assertEqual(result["purpose"], "verified_data")

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_weather_summary_evidence_is_used_instead_of_being_reported_missing(self, generate):
        generate.return_value = {"inScope": True, "intent": "weather", "answer": "placeholder", "sources": []}
        request = AssistantRequest(question="Ngày mai Đà Lạt có mưa không?", context={"intent": "weather"}, evidence=[{
            "stableId": "weather:loc-1:2026-12-21", "verified": True, "place": "Đà Lạt", "date": "2026-12-21",
            "observedAt": "2026-12-20T00:00:00Z", "summary": {"minTemperatureC": 14, "maxTemperatureC": 21,
                "conditions": ["mây rải rác"], "maxRainMm3h": 0, "anyRain": False}
        }])
        result = respond_assistant(request)
        self.assertIn("14–21°C", result["answer"])
        self.assertIn("mây rải rác", result["answer"])
        self.assertEqual(result["sources"][0]["stableId"], "weather:loc-1:2026-12-21")
        generate.assert_not_called()

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_weather_answer_adds_preparation_advice_only_from_verified_forecast(self, generate):
        generate.return_value = {"inScope": True, "intent": "weather", "answer": "placeholder", "sources": []}
        result = respond_assistant(AssistantRequest(question="Thời tiết Sài Gòn ngày mai thế nào?", context={"intent": "weather"}, evidence=[{
            "stableId": "weather:saigon:tomorrow", "verified": True, "place": "Sài Gòn", "date": "2026-12-25",
            "observedAt": "2026-12-24T00:00:00Z", "summary": {"minTemperatureC": 24, "maxTemperatureC": 33,
                "conditions": ["mây cụm"], "maxRainMm3h": 1.4, "anyRain": True}
        }]))
        self.assertIn("mang ô hoặc áo mưa", result["answer"])
        self.assertIn("kính mát, kem chống nắng và nước uống", result["answer"])

    def test_check_in_place_answer_adds_relevant_visit_preparation(self):
        result = respond_assistant(AssistantRequest(question="Ở Đà Lạt có chỗ nào đẹp để check-in?", context={"intent": "place"}, evidence=[
            {"stableId": "dalat-1", "name": "Hồ Xuân Hương", "address": "Đà Lạt"}
        ]))
        self.assertIn("sạc điện thoại hoặc máy ảnh", result["answer"])
        self.assertIn("giày thoải mái", result["answer"])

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

    def test_place_detail_answers_only_fields_present_in_evidence(self):
        result = respond_assistant(AssistantRequest(question="Địa điểm này đánh giá mấy sao, giá bao nhiêu và mở cửa lúc nào?", context={"intent": "place"}, evidence=[
            {"stableId": "p-1", "name": "Bảo tàng", "rating": 4.6, "reviewCount": 12, "estimatedCost": 50000,
             "openingHours": "09:00-17:00"}
        ]))
        self.assertIn("4.6 sao", result["answer"])
        self.assertIn("50.000 VND", result["answer"])
        self.assertIn("09:00-17:00", result["answer"])
        self.assertEqual(result["sources"][0]["stableId"], "p-1")

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_plan_answer_uses_ranked_evidence_without_unneeded_json_generation(self, generate):
        result = respond_assistant(AssistantRequest(question="Lập kế hoạch du lịch Vũng Tàu 1 ngày", context={"intent": "plan"}, evidence=[
            {"stableId": "vt-1", "name": "Bãi Sau"}, {"stableId": "vt-2", "name": "Hải đăng Vũng Tàu"}
        ]))
        self.assertIn("Bãi Sau; Hải đăng Vũng Tàu", result["answer"])
        self.assertEqual(result["placeIds"], ["vt-1", "vt-2"])
        self.assertEqual(result["intent"], "plan")
        generate.assert_not_called()

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_system_help_evidence_is_cited_and_used(self, generate):
        result = respond_assistant(AssistantRequest(question="Làm sao tạo lịch?", context={"intent": "system_help"}, evidence=[
            {"stableId": "plantravel:system-help", "content": "1. Mở Lập kế hoạch AI. 2. Bấm Tạo lịch trình."}
        ]))
        generate.assert_not_called()
        self.assertEqual(result["answer"], "Bạn có thể làm theo các bước này:\n1. Mở Lập kế hoạch AI. 2. Bấm Tạo lịch trình.")
        self.assertEqual(result["sources"][0]["stableId"], "plantravel:system-help")
        self.assertEqual(result["intent"], "system_help")
        self.assertIn("plantravel:system-help", {row["stableId"] for row in result["sources"]})

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_system_help_introduction_is_conversational_and_hides_markdown(self, generate):
        result = respond_assistant(AssistantRequest(question="Bạn trả lời về những gì?", context={"intent": "system_help", "purpose": "introduction"}, evidence=[
            {"stableId": "plantravel:system-help", "content": "## Giới thiệu\n\nPlanTravel giúp tìm địa điểm."}
        ]))
        generate.assert_not_called()
        self.assertIn("Mình có thể giúp bạn", result["answer"])
        self.assertNotIn("##", result["answer"])

    @patch("backend.python_service.ai_v2.app.generate_json")
    def test_account_answer_uses_only_account_evidence(self, generate):
        generate.return_value = {"inScope": True, "intent": "account", "answer": "Bạn đã đi Vũng Tàu.", "sources": [{"stableId": "account:42", "fields": ["trips"]}]}
        result = respond_assistant(AssistantRequest(question="Tôi đã đi đâu?", context={"intent": "account"}, evidence=[
            {"stableId": "account:42", "trips": [{"destination": "Vũng Tàu"}], "visited": []}
        ]))
        self.assertEqual(result["answer"], "Bạn đã đi Vũng Tàu.")
        self.assertEqual(result["sources"][0]["stableId"], "account:42")


if __name__ == "__main__":
    unittest.main()
