# PlanTravel Business Review LoRA

## Purpose and boundaries

This local adapter helps an authenticated PlanTravel Admin review synthetic-pattern evidence OCR and summarize VietQR reconciliation. Its output is advisory. It cannot approve, reject, or request information on behalf of an Admin, and the application keeps the Admin as decision owner. The original evidence stays available to the Admin.

## Model

- Base: `Qwen/Qwen2.5-0.5B-Instruct`
- Method: PEFT LoRA, rank 8, alpha 16, dropout 0.05
- Adapter: this directory (`adapter_model.safetensors`, about 17.64 MB)
- Inference: local AI v2 FastAPI `/business/review`; evidence images are first processed with RapidOCR locally. OCR is pretrained and was not fine-tuned as part of this run.
- Language: Vietnamese-oriented task prompts; the base model may still produce imperfect Vietnamese.

## Training data and procedure

See [`../../datasets/BUSINESS_DATASET_CARD.md`](../../datasets/BUSINESS_DATASET_CARD.md). It contains 2,400 generated examples (1,680 train, 240 validation, 480 held-out test), across evidence OCR review and VietQR reconciliation. No applicant records, real evidence, user accounts, conversations, secrets, or web-sourced examples were used.

The final adapter continued from the clean v2 adapter for 500 steps (`business-review-v3-strict-schema`) with the production prompt and output validator aligned. Training ran on an RTX 3050 Ti Laptop 4 GB using CUDA PyTorch 2.5.1+cu124, batch size 1, gradient checkpointing, learning rate 2e-5, and seed/configuration recorded in the training script/run output. Runtime was 502.7082 seconds; reported training loss was 0.0065423685 and validation loss was 0.001393342 (240 examples). The resulting adapter is stored here; earlier adapter backups remain in sibling directories.

## Held-out synthetic evaluation

Evaluated on 200 examples (100 per task) from the untouched test split using the actual local adapter and production prompt:

| Metric | Result |
|---|---:|
| Schema validity | 100% |
| Exact extraction | 100% |
| Mismatch precision | 100% |
| Mismatch recall | 100% |
| Recommendation accuracy | 94% |
| Risk-level accuracy | 94% |
| High-risk manual-review recall | 100% |
| Inference errors | 0 |

These are results on generated synthetic patterns only. They do not demonstrate legal, OCR, fraud, or real-world business-review accuracy. OCR image quality was not evaluated by this language model metric. When local AI/OCR fails, backend behavior is manual review; high-risk recommendations are also constrained to `manual_review`.

## Safety and limitations

- Admin must inspect original evidence and independently make the final decision.
- Do not use this adapter as an autonomous decision maker or as the sole basis to accept/reject a business.
- Missing, blurred, contradictory, or unsupported evidence must be manually checked.
- The small base model can make extraction or reasoning errors and can be sensitive to prompt injection in OCR text; production code treats OCR as untrusted input and validates output schema.
- Only loopback AI service endpoints are permitted by the backend configuration.

## Reproduction and runtime

Commands and environment configuration are documented in [`../../README.md`](../../README.md). Checkpoints and metrics for the run are retained under `../runs/business-review-v3-strict-schema/`; final held-out metrics are in `../business_review_test_metrics.json`.
