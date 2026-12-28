"""Evaluate the local Business adapter on the untouched synthetic test split."""
import argparse, json, random, sys
from collections import defaultdict
from pathlib import Path
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from ai_v2.model_runtime import generate_json
from ai_v2.app import BUSINESS_REVIEW_SYSTEM, _business_schema

parser = argparse.ArgumentParser()
parser.add_argument("--samples-per-task", type=int, default=100)
parser.add_argument("--debug", action="store_true")
args = parser.parse_args()

rows = [json.loads(line) for line in (HERE / "datasets" / "business_test.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
rng = random.Random(72)
by_task = defaultdict(list)
for row in rows: by_task[row["metadata"]["task"]].append(row)
sample = []
for bucket in by_task.values(): sample.extend(rng.sample(bucket, min(args.samples_per_task, len(bucket))))
valid = exact = errors = recommendation_correct = risk_correct = 0
tp = fp = fn = 0
manual_tp = manual_fn = 0
high_risk_misses = []
for index, row in enumerate(sample, 1):
    inp = json.loads(row["messages"][1]["content"])
    expected = json.loads(row["messages"][2]["content"])
    try:
        pred = _business_schema(generate_json("business", BUSINESS_REVIEW_SYSTEM, inp, 240), expected["task"])
    except Exception as exc:
        errors += 1
        pred = {}
    if args.debug and index <= 6:
        print(json.dumps({"task": expected["task"], "prediction": pred, "expected": expected}, ensure_ascii=False), flush=True)
    valid += isinstance(pred, dict) and pred.get("task") == expected["task"] and pred.get("approvalRecommendation") in {"approve", "needs_info", "reject", "manual_review"} and isinstance(pred.get("mismatches"), list) and isinstance(pred.get("adminChecks"), list)
    exact += pred.get("extracted") == expected.get("extracted")
    recommendation_correct += pred.get("approvalRecommendation") == expected.get("approvalRecommendation")
    risk_correct += pred.get("riskLevel") == expected.get("riskLevel")
    actual, wanted = set(pred.get("mismatches", [])), set(expected.get("mismatches", []))
    tp += len(actual & wanted); fp += len(actual - wanted); fn += len(wanted - actual)
    is_high_risk = expected["riskLevel"] == "high"
    if is_high_risk:
        if pred.get("approvalRecommendation") == "manual_review": manual_tp += 1
        manual_fn += 1
        if pred.get("riskLevel") != "high": high_risk_misses.append({"task": expected["task"], "family": row["metadata"]["family"], "predictedRisk": pred.get("riskLevel")})
    if index % 25 == 0: print(f"evaluated {index}/{len(sample)}", flush=True)
precision = tp / (tp + fp) if tp + fp else 1.0
recall = tp / (tp + fn) if tp + fn else 1.0
metrics = {"sampleCount": len(sample), "inferenceErrors": errors, "schemaValidity": valid / max(len(sample), 1), "exactExtraction": exact / max(len(sample), 1),
           "mismatchPrecision": precision, "mismatchRecall": recall,
           "recommendationAccuracy": recommendation_correct / max(len(sample), 1), "riskLevelAccuracy": risk_correct / max(len(sample), 1),
           "highRiskManualReviewRecall": manual_tp / max(manual_fn, 1), "highRiskRiskLevelMisses": high_risk_misses,
           "data": "synthetic held-out test split only", "model": "Qwen2.5-0.5B-Instruct + Business LoRA"}
out = HERE / "models" / "business_review_test_metrics.json"
if not args.debug: out.write_text(json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(metrics, ensure_ascii=False, indent=2))
