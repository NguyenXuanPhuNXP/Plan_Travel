## Verified retest — 2026-12-23: fallback root cause and Chrome

This section supersedes the earlier environment-blocked results below. MySQL, the AI server and routing are accessible when commands run outside the restricted shell sandbox. Earlier statements that MySQL was offline were not conclusive.

### Reproduction and repairs

- Real `POST /planner/generate` returned a model day containing **36 IDs against maxStopsPerDay=8**. `_materialize_model_schedule` raised `INVALID_COMPACT_PLAN_STOPS count=36 limit=8`. Both planner routes swallowed exceptions and returned `local-rules-fallback`.
- Added constrained JSON decoding: literal schema/day count/stop caps/unique input IDs are enforced while the model chooses IDs; required IDs are reserved, dropped/similar originals excluded. Short internal aliases map back to exact canonical dataset IDs. Candidate categories and coordinates restrict meal/rest/attraction choices and favor compact days. This is an inference change, not a new training run.
- Removed `_fallback_plan` and its exception handlers. Invalid generation now returns an explicit error, with a server traceback; it no longer masquerades as a successful itinerary.
- Serialized adapter selection and generation with a reentrant lock, preventing concurrent assistant requests from switching adapters during planning. Set evaluation mode explicitly.
- Scheduler now penalizes unnecessary waiting and considers pending meal/rest deadlines before selecting the next attraction. Fixed minute-duration parsing (`90 phút` previously became 90 hours).
- Corrected the day-two departure description when no actual accommodation was selected. The UI explicitly identifies the previous endpoint as an assumption.

### Actual services (no model/database mocks)

Vũng Tàu, two days, 08:00 departure, car, test coordinates 10.77/106.69:

- Create: 10.8 seconds, `local-model-v2`, six timed stops per day, lunch/rest/dinner present.
- Revise: 7.3 seconds, `local-model-v2`, six timed stops per day; returned different IDs and a diff.
- Real database IDs are retained. Routing includes actual responses and explicitly labeled estimates when an uncached/failed leg has no route response.

### Chrome UI test (connected user Chrome, not headless or mocked)

Opened a new PlanTravel tab with the existing signed-in session. Entered Vũng Tàu, 24–25 December 2026, 08:00, car, and an explicit map pin at the test coordinates. Created the itinerary, opened revision, generated an unmarked revision, and applied it to the local draft. Did **not** click Save plan or alter a saved itinerary.

| Flow | Day | Attractions according to dataset | Lunch | Rest | Dinner |
| --- | --- | --- | --- | --- | --- |
| Create | 1 | 3 | 13:01–14:01 | 14:06–15:06 | 17:30–18:30 |
| Create | 2 | 3, plus a hotel stop | 12:57–13:57 | 14:36–15:36 | 18:19–19:19 |
| Revise/apply | 1 | 3 | 11:30–12:30 | 14:34–15:34 | 17:42–18:42 |
| Revise/apply | 2 | 3 | 12:35–13:35 | 14:00–15:00 | 17:32–18:32 |

All displayed stops had arrival/departure times. The create itinerary had 13 stops; the revision had 12, with UI diff **keep 0 / add 12 / remove 13**. The draft changed only after clicking Apply. First-origin travel was displayed (115 minutes in create, 77 minutes in revision). Neither day was empty. The updated no-accommodation explanation was verified after Vite hot reload.

### Automated verification

- Node scheduler/revision tests: **39/39 pass** (includes mocks; not substitutes for the real checks above).
- Python planner/assistant materialization tests: **10/10 pass**.
- Python decoder/error-path tests: **5/5 pass**. Forced model failures must propagate; tests intentionally log their exceptions.
- Frontend production build: pass; existing >500 KB bundle warning remains.

### Remaining limitations found during testing

- Dataset quality is not fully verified: examples such as `yaourt`, `mốc trung gian`, and a hotel categorized as tourism appeared as attractions. Schema/category compliance does **not** establish that these are worthwhile tourist attractions. Do not relabel or invent factual descriptions without source verification. This requires dataset quality review beyond the fallback repair.
- No overnight accommodation was confirmed for night one; day-two departure is explicitly provisional. Daytime café rest is present but is not a hotel reservation.
- Opening hours and most visit durations remain unverified; displayed slots are proposals. No claim is made that venues are open at these times. Real-world suitability of all source records remains unverified.
- No retraining or model-weight replacement was performed in this repair. The installed local models are used with corrected inference and scheduling.

---

# AI v2 integration QA

## Scope

Integration and verification of the locally trained planner, assistant, and text place-ranking components in PlanTravel. Image search is intentionally reported unavailable until a compatible image model and eligible system image corpus exist.

## Results

| Check | Result | Notes |
| --- | --- | --- |
| Dataset validator | Pass | Current expanded set: 11,000 planner + 11,000 assistant + 11,000 ranker examples; ID and split checks pass. |
| Python compile | Pass | `backend/python_service/ai_v2` compiled successfully. |
| Local model smoke | Pass | Planner, assistant, and E5 ranker loaded; query ranking and canonical-ID fallback returned expected structured results. CUDA was available. |
| Image search readiness | Not ready | No compatible image embedding model/index with sufficient real system images. Endpoint must report unavailable rather than synthesize matches. |
| Frontend lint | Pass with warnings | 0 errors, 14 existing React hook dependency warnings. Added `node:process` import to resolve the Vite config error found on first run. |
| Frontend production build | Pass with warning | Build completed; Vite reports a bundle chunk larger than 500 KB. |
| Chrome landing page | Pass | `http://127.0.0.1:5173` loaded PlanTravel. |
| Chrome AI health endpoint | Blocked | `http://127.0.0.1:8002/health` timed out in the browser environment although the Python process reported a listener. Host-native terminal/browser control requires Desktop capture permission, which is awaiting user approval. |
| Backend server startup | Partial | `node src/server.js` started on port 5000. `npm run dev` could not regenerate Prisma because Windows returned EPERM while replacing a generated client file. |
| Backend full test suite | Blocked/failing | MySQL at `127.0.0.1:3306` was unavailable; legacy tests also expect existing Gemini/network configuration. Prisma pretest regeneration hit EPERM while generated files were in use. |

## Regression QA: 2026-12-22

### Reproduced issues

| Issue | Root cause | Status |
| --- | --- | --- |
| “Lập kế hoạch lại” continued to show the old short schedule | The UI called `/suggestions/revise-trip`, which reaches the legacy `createRevisionDraft` service. It bypassed the AI v2 revision and daily-rhythm work. | Fixed: the UI now calls `/ai-v2/planner/revise`. |
| Lunch could be scheduled after dinner, leaving a null start time | The scheduler did not treat OSM `catering` as a meal category and did not prioritize a time-window stop as its latest start approached. | Fixed: `catering` is recognized and upcoming meal/rest windows receive an urgency score. Regression test reproduces the two-meal case. |
| Sparse revisions gave no visible reason when no rest stop existed in the location data | Missing meal/rest information was returned only as plan metadata. | Fixed: each day now carries a visible warning when eligible places are absent. |
| “Ở Đà Lạt có chỗ nào đẹp để check-in?” could ask for the city again | The local triage prompt lacked a direct example for this natural Vietnamese phrasing. | Prompt clarified and an assistant bridge test added. Actual local model inference remains unverified in this environment. |

### Retest results

| Check | Result | Notes |
| --- | --- | --- |
| Planner, revision and assistant bridge tests | Pass | 43/43 passed, including an end-to-end mocked revision of a two-stop day into meal, rest and attraction slots. |
| Frontend production build | Pass with warning | Build completed. Vite reports a bundle chunk larger than 500 KB. |
| Python source syntax | Pass | `model_runtime.py` and `app.py` parse successfully. |
| Full backend test suite | Blocked/failing | MySQL is unavailable at `127.0.0.1:3306`, and several unrelated legacy assistant/E2E tests require live services/configuration. `npm test` also cannot regenerate Prisma while its generated file is locked. |
| AI service HTTP smoke | Blocked | Starting the service on its configured port 8002 failed with Windows error 10048 (address already in use); HTTP health checks timed out. Direct CUDA model calls and local Python route tests succeeded, but the running HTTP service could not be validated from this shell. |
| Browser workflow | Not run | Backend database and AI service are unavailable, so a real authenticated itinerary flow cannot be exercised. |
| Local model retraining | Pass | Planner LoRA was continued for 120 optimizer steps on the RTX 3050 Ti (4 GB), using the new 600-example train split (about 0.2 epoch) and 100 validation examples. Validation loss: 0.001206. The updated adapter was saved at `backend/python_service/ai_v2/models/planner-qwen2.5-0.5b-lora`. |
| Local assistant triage inference | Pass | On CUDA with the installed adapter, “Ở Đà Lạt có chỗ nào đẹp để check-in?” returned `intent=place`, `place=Đà Lạt`, with no missing fields. The current prompt examples were used; assistant weights were not changed. |
| Planner held-out smoke | Partial | 5 held-out rhythm cases: valid schema/IDs 5/5, at least five stops 5/5, two meal places 5/5, three attractions 5/5, rest place 4/5. The backend completion test fills the missing rest slot from the verified candidate pool and emits a warning if none exists. |

### Remaining QA blockers

- Start MySQL before running the full authenticated Chrome workflow.
- Start MySQL and repeat the authenticated AI assistant and regenerated itinerary flows in Chrome. Current checks cover local CUDA inference, the backend assistant bridge, and mocked end-to-end revision; the real HTTP/database workflow could not run while MySQL was offline.
| Targeted frontend AI tests | Failing baseline | 4/12 passed. Remaining assertions expect UI wording/controls absent from `PlannerWizard.jsx` and `ChatWidget.jsx`, both already modified in the target working tree before this AI v2 integration. |

## Follow-up fixes and limitations

- Added the AI v2 route mount and frontend calls for planning, revision, assistant, and text place search.
- Revision service now unwraps the draft from the API response so the wizard receives the plan object.
- Added manual image upload UI with type and size checks; it depends on image search readiness and therefore reports service unavailability when no eligible index exists.
- Full end-to-end authenticated planning, assistant, and database-backed flows remain unverified until MySQL is available and browser access to the local AI service is confirmed.

## Image issue follow-up

- Planner failure came from the UI sending `maxStopsPerDay: "auto"`; backend validation treated it as `NaN`. The validator now converts `auto` to the default limit of 8. A direct regression smoke passed for a two-day Đà Lạt plan input.
- No deterministic weather keyword fallback was added. The assistant triage model remains the sole intent parser. The triage prompt now explains Vietnamese weather intent and resolves relative dates from a `today` field supplied by the local service.
- A preliminary small-data assistant run passed model-only semantic smoke for the image weather question, a weather question without a place, and an unrelated email request. Its adapter has since been superseded by the requested full-dataset training run.
- Model-only smoke on the preliminary adapter passed 3/3 cases: “Ngày mai Đà Lạt có mưa không?” resolved to weather/Đà Lạt/next day; a weather question without a place left place unset; an unrelated email request was classified out of scope.
- The full app was not re-tested in Chrome after this update because local ports 5000, 5173, and 8002 were not listening during final inspection. Native desktop capture permission is still needed to start services through the visible terminal and continue the requested interactive Chrome pass. The model-only checks above do not verify external weather credentials or the live OpenWeather response.

## Expanded training set requested by the user

- Exported 5,000 location rows from the project database with stable IDs. Planner and assistant use a balanced 64-location sample to keep generation contexts bounded; ranker uses all 5,000 records.
- Generated 11,000 examples for each task (7,700 train, 1,650 validation, 1,650 test). Ranker IDs are split by deterministic hash so a place and its candidates cannot cross splits. Synthetic prompts and labels are marked as such and do not claim missing place facts are verified.
- Ranker training and runtime scores include user needs/preferences, semantic fit, available rank/rating, and an optional budget fit when a location has an estimated cost. Unknown cost does not add a budget penalty. Three scoring unit cases pass.
- Tokenization preflight confirmed planner and assistant train examples retain assistant target tokens. Planner uses up to 2,048 tokens because some valid revision examples exceed 1,024.
- Full training is in progress on the RTX 3050 Ti with 7,700 steps each for planner and assistant, followed by the 7,700-row ranker split. The planner run was active at the last status check; final adapter metrics and model evaluation are pending.

## Assistant system, account, and place detail follow-up

- Added editable PlanTravel guidance in `docs/assistant/system-help.md`. The backend loads it only after local triage chooses `system_help`, then sends the document as evidence for grounded instructions.
- Added `account` intent support. The backend only runs account queries after triage and binds visit history and authored posts to the authenticated `req.user.id`; itinerary evidence is limited to the same owner or explicitly public visibility/profile visibility. Unauthenticated account questions prompt sign-in without querying account tables.
- Place evidence now includes the non-hidden review average/count, available estimated cost, and source opening-hours field. Requests asking for a minimum rating filter out records without a qualifying known rating. The answer renderer names missing fields rather than fabricating them.
- Targeted verification: Node Assistant bridge tests 9/9; Python AI route tests 13/13; Node/Python syntax checks and `git diff --check` pass. One malformed-plan test logs the expected validation error while passing.
- Chrome smoke was attempted on the existing PlanTravel tab. The prompt remained at “Đang tìm thông tin du lịch…” because the backend, AI service, and MySQL ports had no listeners at inspection time; no live model/API behavior is claimed for these changes yet.
