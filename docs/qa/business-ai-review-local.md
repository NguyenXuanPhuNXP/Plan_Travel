# QA log: Admin Business local AI review

## Scope and setup

- Scope: replace Gemini only in Admin Business evidence review and VietQR reconciliation summary.
- Model: Qwen2.5-0.5B-Instruct plus the Business LoRA adapter. RapidOCR runs locally before evidence OCR text reaches the model.
- Data: fully generated synthetic corpus; no real applicant records, personal data, secrets, or conversations in training/evaluation.
- Chrome session: `http://localhost:5173/admin/business` as Admin. Existing listed applications appeared to contain business data, so none were selected or analyzed.
- AI v2 health verified in Chrome: `status=ready`, `businessReady=true`, device CUDA.

## Fix and evaluation iterations

| Iteration | Finding | Change | Verification |
|---|---|---|---|
| 1 | Admin UI read mismatch/admin checks from the wrong nested property, hiding part of the returned explanation. | Read validated top-level fields and render advisory state clearly. | Frontend build passed. |
| 2 | Local provider outage was surfaced as successful AI output; missing evidence could fail the whole request instead of preserving manual review. | Added loopback-only provider, schema checks, bounded timeout, explicit failed/manual-review fallback; analysis does not change application decision. | Focused backend tests passed, including unavailable service and missing evidence. |
| 3 | Early synthetic labels contained malformed mixed-language output. | Regenerated clean synthetic examples and hardened dataset validation/alignment checks. | Dataset validator and training alignment checker passed. |
| 4 | First evaluation harness used a prompt different from production, making metrics invalid. | Evaluation imports the exact shared production prompt and applies the same output validator. | Re-ran held-out test using actual adapter. |
| 5 | Clean model still left room in recommendation/risk classification. | Continued LoRA training for 500 steps in isolated `business-review-v3-strict-schema` run. | Held-out synthetic results: schema/extraction/mismatch precision/recall 100%; recommendation and risk accuracy 94%; high-risk manual-review recall 100%; 0 inference errors. |
| 6 | Chrome local model endpoint had to be confirmed independently from shell networking. | Used Chrome Swagger UI with synthetic-only payloads; no Admin business record was touched. | See direct Chrome results below. |
| 7 | First integrated Admin run returned HTTP 503 because the backend forwarded base64 image bytes to the text-only model after OCR. | Strip raw `images` from the model payload after local OCR and add a regression test. Restarted AI v2 and the current Express backend. | Synthetic image request now completes; Chrome Admin analysis returned `done` instead of the 503 fallback. |
| 8 | The generated synthetic evidence text triggered a high-risk recommendation despite no detected field mismatch. | Kept the conservative `manual_review` result and surfaced checks for original evidence and independent sources. No automatic decision was taken. | Chrome confirmed the record remains `Chờ duyệt`; this conservative result is a known quality limitation to monitor. |
| 9 | Admin detail view displayed extracted AI output as raw JSON and exposed terse model wording. | Replaced the JSON dump with labeled extracted fields, advisory language, human-readable recommendation/risk labels, and separate mismatch, risk, and Admin-check lists. Replaced the raw VietQR model summary with status-specific plain-language guidance. | Frontend production build and lint passed; lint has 0 errors and 15 hook warnings. |
| 10 | MST lookup button could stop showing its busy state while `saveDraft()` was still running; lookup failure could leave only a generic status with no explanation. | Added a dedicated in-progress state, disabled repeat clicks, clarified source/time and field labels, and rendered explicit unavailable/no-details messages. Failed lookup refreshes the saved application state. | Chrome showed the existing unavailable-source notice without making a new request. No real MST was re-submitted. |

## Direct Chrome results (real model, synthetic inputs)

1. `GET /health`: HTTP response visible in Chrome; all model readiness flags true including `businessReady=true`; CUDA device.
2. Evidence OCR review with synthetic company fields and matching OCR text: HTTP 200; extraction matched synthetic legal name, tax code, address; no mismatch/risk; `advisoryOnly=true`, `decisionOwner=admin`.
3. Evidence OCR review with a synthetic tax-code mismatch: HTTP 200; extracted `SYNTHETIC-TAX-9999`; `mismatches=[taxCode]`; risk high; recommendation `manual_review`; `advisoryOnly=true`, `decisionOwner=admin`.
4. VietQR summary request with generic sample maps: HTTP 200 and safe `needs_info` response. This payload did not exercise the backend's full VietQR reconciliation bridge/UI rendering.
5. Admin detail screen: opened synthetic application #95 (`Cơ sở kiểm thử tổng hợp`) in the authenticated Chrome session. Before the fix the UI displayed `Request failed with status code 503` and retained `Chờ duyệt`. After the fix, clicking “Phân tích lại hồ sơ bằng AI” produced status `done`, displayed extracted fields and `manual_review` with high risk. Application status remained `Chờ duyệt`; no approve, request-info, or reject action was clicked. Synthetic records #95 and #91 and their test evidence file were removed after verification.
6. Business registration screen: inspected the saved draft read-only. Its source was marked unavailable and lacked detail rows, so the new Vietnamese explanation was visible. Did not click “Kiểm tra MST & đối chiếu” because that would transmit the account's tax ID to VietQR; therefore the active loading transition and a fresh successful comparison were verified by code/build, not by a real Chrome request.

## Automated verification

- Focused backend provider and DB-backed flow tests: `node --test tests/businessAiService.test.js tests/businessFlow.test.js` — 3 passed, 0 failed (includes safe fallback and synthetic business flow).
- Python Business schema tests — 5 passed, including image-byte stripping before text-model inference.
- Dataset validator — passed: 1,680/240/480 train/validation/test, no PII scan findings, no schema errors, no split-family leakage.
- Training alignment checker — passed for all splits (target token lengths within 110–163).
- Frontend production build — passed on the final rerun with project write access. Vite reports one bundle-size warning: the main JS chunk is about 544 KB minified.
- Frontend production build after UI updates — passed. Vite reports one bundle-size warning: the main JS chunk is about 544 KB minified.
- Lint after UI updates — exit 0, 0 errors and 15 hook dependency warnings.
- Full backend suite — earlier run reported 181 passed, 43 failed, 3 skipped of 227. Failures include unrelated tests; full-suite green status is not claimed.
- `npm test` pretest could not complete Prisma generation because a DLL was locked by a running backend process.

## Remaining limits

- The Chrome integration run verified one synthetic record. The current extraction is cautious, and a high-risk/manual-review result can occur even when no mismatch is detected; Admin must inspect source evidence and verify independently.
- Chrome did not submit the user's saved MST for a new lookup. The active loading state and successful real VietQR result path were not exercised against that account's data.
- Evaluation is synthetic and small; it does not establish real-world legal-review correctness or image OCR accuracy.
- OCR engine is pretrained and not fine-tuned by this project run.
- Admin remains responsible for inspecting original evidence and making every decision.
