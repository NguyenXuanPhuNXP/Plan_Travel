import unittest

from backend.python_service.ai_v2.json_output import decode_generated_json


class GeneratedJsonTests(unittest.TestCase):
    def test_repairs_missing_comma_between_fields(self):
        generated = '{"inScope":true,"intent":"weather" "place":"Đà Lạt","date":"2026-12-28"}'
        self.assertEqual(decode_generated_json(generated), {
            "inScope": True, "intent": "weather", "place": "Đà Lạt", "date": "2026-12-28"
        })
        self.assertEqual(decode_generated_json('{"intent":"weather""place":"Đà Lạt"}'), {
            "intent": "weather", "place": "Đà Lạt"
        })

    def test_repairs_missing_comma_after_null_or_number(self):
        self.assertEqual(decode_generated_json('{"place":null "date":"2026-12-28"}'), {
            "place": None, "date": "2026-12-28"
        })
        self.assertEqual(decode_generated_json('{"durationDays":1 "indoorPreferred":false}'), {
            "durationDays": 1, "indoorPreferred": False
        })

    def test_repairs_missing_comma_after_nested_object(self):
        self.assertEqual(decode_generated_json(
            '{"meta":{"stableId":"place:1"} "placeIds":["place:1"]}'
        ), {"meta": {"stableId": "place:1"}, "placeIds": ["place:1"]})

    def test_does_not_invent_fields_for_unrecoverable_output(self):
        with self.assertRaises(ValueError):
            decode_generated_json('{"inScope":true,"intent":"weather","place":"Đà Lạt"')


if __name__ == "__main__":
    unittest.main()
