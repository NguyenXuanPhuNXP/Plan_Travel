# PlanTravel AI v2 datasets

## Source

The generator uses 5000 exported real location rows for ranker pairs when a DB export exists. Planner and assistant prompts use a balanced sample of 64 project locations to keep each context compact. Stable IDs come from external_id or db_<numeric-id>.

## Splits and provenance

Planner has 11,800 examples: train 8,300, validation 1,750, test 1,750. Assistant has 19,958 examples: train 15,600, validation 2,304, test 2,054. Ranker has 11,000 examples. Existing location-backed records retain their split assignments. The 800 `daily_rhythm_v1` planner records use real exported location IDs, with deterministic split-specific ID assignment and no ID crossover between the new train, validation and test additions. Prompts and labels are synthetic; generated answers are not user itineraries or verified travel advice. Ranker need terms derive from location tags/category/description, while missing fields remain unknown.

## Known unknowns

Location records may not provide complete opening hours, verified route times, forecast data, or broad food/accommodation coverage. Those outputs remain null or say they need verification. Image bytes are not in the training dataset; image search requires a separate CLIP index with at least 25 distinct location IDs.
# Assistant account and place detail extension

`augment_assistant_account_place.py` adds 1,000 train, 200 validation, and 200 test examples for authenticated-account questions, system-help questions, and location rating, price, and opening-hours intent. `augment_assistant_account_semantics.py` adds 180 train, 60 validation, and 60 test paraphrases emphasizing first-person visit/trip intent. Place names and regions come from `source_locations.json`. Account examples teach intent only and contain no real user records. These are synthetic prompts with `verifiedFacts: false`; no generated answer is presented as a factual venue or user record. The Assistant can train on these extensions with `train_lora.py assistant --resume-adapter --focus-account-place`; use `--focus-account-semantics` for the first-person visit paraphrases only.

`augment_assistant_system_help.py` adds 360 answer and 360 matching triage examples to train, with 72 answer and 72 matching triage examples in both validation and test. Topics include system introduction, AI/manual plan creation, plan revision, verified-data limits, and account privacy. Examples teach the triage model to select `system_help` and the answer model to give clear Vietnamese steps and cite the guide. Evaluate answers with `evaluate_assistant_system_help.py`; fine-tune this slice with `train_lora.py assistant --resume-adapter --focus-system-help`.

`prepare_assistant_help_topic.py` derives a separate 360/72/72 train/validation/test dataset from those labeled system-help triage prompts. It trains the isolated `help_topic` adapter without changing the general Assistant adapter. The held-out classifier evaluation is `evaluate_assistant_help_topic.py`.
