# PlanTravel AI v2 evaluation

## Planner

- The planner LoRA was trained on 7,700 planner examples. A regression in model output could leave later itinerary days empty; AI v2 now balances verified candidate IDs across all requested days when enough eligible locations exist.
- The JavaScript AI v2 draft path now runs the selected model locations through the existing route scheduler and route estimate builder. The response includes origin travel, between-stop travel, visit duration, start/end times and scheduling warnings.
- Regression test verifies two nonempty days, first leg from the departure location, visit duration, and travel between days. Planner acceptance remains 10/10 on the small stratified acceptance set; details are in `models/acceptance_metrics.json`.

## Assistant and place-reference model

- Assistant data contains 17,250 examples: 13,700 train, 1,900 validation and 1,650 test. Dataset validator confirms split isolation and valid JSON.
- The Qwen2.5-0.5B assistant adapter received additional fine-tuning; the latest focused run used 1,000 steps with train loss 0.00391 and validation loss 0.01375. Direct generation still copied the old context city for the ambiguous question “Thời tiết tại ninh 3 ngày tới thế nào?”, so the generative model alone is not considered sufficient for this decision.
- Added a dedicated trained place-reference classifier with four modes: `explicit`, `ambiguous`, `follow_up`, and `missing`. It uses 20,000 synthetic Vietnamese examples split into 14,000 train, 3,000 validation and 3,000 test records.
- Classifier accuracy: validation 99.83%; test 99.90%. Test accuracy by mode: explicit 99.73%, ambiguous 99.87%, follow-up 100%, missing 100%. The app combines this model with assistant triage; an ambiguous current-message place is cleared and returned for clarification before database or weather lookup.
- End-to-end local triage regression confirms the old Vũng Tàu value is cleared for the reported “Ninh” query. Manual probes also distinguish full names such as Đà Lạt, Ninh Bình and Bình Thuận from ambiguous fragments and clear follow-up references.

## Other models and limits

- Ranker test Recall@3 is 0.9867 over 1,650 synthetic test pairs.
- Image search remains unavailable. No eligible image index with enough distinct project locations exists; no image-search capability is claimed.
- Generated examples are synthetic templates based on project location data and are not human-reviewed travel requests or factual answers. The high classifier score measures synthetic split performance; broader evaluation still needs held-out real user messages. The system does not infer unverified prices, opening hours, weather, coordinates or travel times.
