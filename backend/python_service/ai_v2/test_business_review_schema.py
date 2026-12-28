import unittest
from unittest.mock import patch

from ai_v2.app import _business_schema, review_business
from ai_v2.schemas import BusinessReviewRequest


class BusinessReviewSchemaTests(unittest.TestCase):
    def setUp(self):
        self.valid = {
            "task": "evidence_ocr_review",
            "extracted": {"legalName": "Công ty giả lập", "taxCode": None, "address": None},
            "mismatches": [], "risks": [], "adminChecks": ["Kiểm tra bằng chứng gốc."],
            "approvalRecommendation": "manual_review", "riskLevel": "medium", "summary": "Gợi ý tham khảo."
        }

    def test_schema_forces_advisory_only_admin_ownership(self):
        result = _business_schema(dict(self.valid), "evidence_ocr_review")
        self.assertTrue(result["advisoryOnly"])
        self.assertEqual(result["decisionOwner"], "admin")

    def test_rejects_wrong_task_label_and_missing_summary(self):
        for change in (
            {"task": "vietqr_reconciliation_summary"},
            {"approvalRecommendation": "auto_approve"},
            {"summary": ""},
        ):
            invalid = {**self.valid, **change}
            with self.assertRaises(ValueError):
                _business_schema(invalid, "evidence_ocr_review")

    def test_rejects_non_text_extracted_field(self):
        invalid = {**self.valid, "extracted": {**self.valid["extracted"], "taxCode": 2026}}
        with self.assertRaises(ValueError):
            _business_schema(invalid, "evidence_ocr_review")

    def test_high_risk_is_always_manual_review(self):
        result = _business_schema({**self.valid, "riskLevel": "high", "approvalRecommendation": "approve"}, "evidence_ocr_review")
        self.assertEqual(result["approvalRecommendation"], "manual_review")

    def test_image_bytes_are_removed_before_text_model_inference(self):
        request = BusinessReviewRequest(
            task="evidence_ocr_review",
            submitted={"legalName": "Công ty giả lập"},
            ocrText="GIẤY TỜ GIẢ LẬP",
            images=[{"mimeType": "image/png", "data": "synthetic-base64-image"}],
        )
        with patch("ai_v2.app.generate_json", return_value=dict(self.valid)) as generate:
            review_business(request)
        payload = generate.call_args.args[2]
        self.assertNotIn("images", payload)
        self.assertEqual(payload["ocrText"], "GIẤY TỜ GIẢ LẬP")


if __name__ == "__main__":
    unittest.main()
