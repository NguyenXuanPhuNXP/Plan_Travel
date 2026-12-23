# PlanTravel AI v2 datasets

## Source

The generator uses 5000 exported real location rows for ranker pairs when a DB export exists. Planner and assistant prompts use a balanced sample of 64 project locations to keep each context compact. Stable IDs come from external_id or db_<numeric-id>.

## Splits and provenance

Planner has 11,800 examples: train 8,300, validation 1,750, test 1,750. Assistant has 17,250 examples and ranker has 11,000 examples. Existing location-backed records retain their split assignments. The 800 `daily_rhythm_v1` planner records use real exported location IDs, with deterministic split-specific ID assignment and no ID crossover between the new train, validation and test additions. Prompts and labels are synthetic; generated answers are not user itineraries or verified travel advice. Ranker need terms derive from location tags/category/description, while missing fields remain unknown.

## Known unknowns

Location records may not provide complete opening hours, verified route times, forecast data, or broad food/accommodation coverage. Those outputs remain null or say they need verification. Image bytes are not in the training dataset; image search requires a separate CLIP index with at least 25 distinct location IDs.
