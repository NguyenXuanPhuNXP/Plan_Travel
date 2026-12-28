# Business AI synthetic dataset card

- Source: generated only by `generate_business_review_dataset.py`; no web, user, applicant, image, account, tax, address, or conversation records are ingested.
- Tasks: local evidence OCR text review and VietQR field reconciliation summary.
- Samples: train=1680, validation=240, test=480; 8 synthetic scenario classes.
- Split: deterministic by synthetic family ID; a family never crosses splits.
- Labels: synthetic examples, not legal/registration facts and not suitable for validating real-world accuracy.
- Exclusions: real tax IDs, personal names/contacts, real addresses, real applicant files and secrets.
- Limitations: OCR quality must be separately evaluated on authorized synthetic images; model recommendations are advisory and Admin retains the decision.
