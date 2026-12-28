# Local AI for Admin Business review

## Scope and architecture

Only the Admin Business application review and VietQR reconciliation summary are migrated. `analyzeApplication` sends at most three evidence images to the loopback AI v2 service. OCR runs locally with RapidOCR; the trained Qwen adapter receives OCR text plus submitted fields. VietQR is still fetched by the backend, and deterministic field comparisons remain authoritative; the same local adapter summarizes those comparisons. No applicant files or tax lookup payloads are sent to an external model. The adapter returns recommendations only; Admin actions remain separate API calls.

## Output contract

`task`, `extracted.legalName`, `extracted.taxCode`, `extracted.address`, `mismatches[]`, `risks[]`, `adminChecks[]`, `approvalRecommendation` (`approve|needs_info|reject|manual_review`), `riskLevel` (`low|medium|high`), `summary`, `advisoryOnly=true`, `decisionOwner=admin`.

## Data and training

Training data is generated synthetically by `backend/python_service/ai_v2/datasets/generate_business_review_dataset.py`. It contains no real business records, tax IDs, applicant images, account data or conversation history. Split assignment is by synthetic scenario family. `validate_business_dataset.py` checks schema, labels, email/phone/tax-like patterns, row duplicates and family leakage before training. The local base is `Qwen/Qwen2.5-0.5B-Instruct`, fine-tuned as an isolated LoRA adapter; model artifacts are tagged and the existing adapters are not overwritten.

## Evaluation gates

Report JSON/schema validity, exact field extraction, mismatch precision/recall, high-risk manual-review recall, timeout/unavailable fallback, OCR failure fallback, and confirmation that no model response changes application status. Synthetic metrics are not evidence of performance on real-world documents. Real-document evaluation requires an explicitly authorized, privacy-reviewed dataset and is outside this synthetic run.

## Risks and limits

RapidOCR is a local pretrained OCR component, not fine-tuned here. OCR and the Qwen adapter may fail on real document layouts, low-quality images or unfamiliar scripts. Such cases must remain `manual_review`. VietQR availability is independent of the local model. Admin remains responsible for all decisions.
