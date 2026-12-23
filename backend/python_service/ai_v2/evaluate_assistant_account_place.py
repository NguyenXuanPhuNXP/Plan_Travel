"""Evaluate newly added Assistant account, system-help and place-detail cases."""
import argparse
import json
from collections import Counter
from pathlib import Path

from model_runtime import SYSTEM_ASSISTANT_TRIAGE, generate_json, norm_text

ROOT = Path(__file__).resolve().parent

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()
    rows = [json.loads(line) for line in (ROOT / "datasets" / "assistant_test.jsonl").read_text(encoding="utf-8").splitlines()]
    rows = [row for row in rows if row.get("metadata", {}).get("source") in {"assistant_account_place_v1", "assistant_account_semantics_v2"}]
    if args.limit:
        rows = rows[:args.limit]
    failures = []
    by_intent = Counter()
    correct_by_intent = Counter()
    for index, row in enumerate(rows, 1):
        user = json.loads(row["messages"][1]["content"])
        expected = json.loads(row["messages"][2]["content"])
        try:
            actual = generate_json("assistant", SYSTEM_ASSISTANT_TRIAGE, {**user, "evidence": []}, 400)
            target = expected.get("intent")
            ok = actual.get("intent") == target
            expected_place = expected.get("place")
            if ok and expected_place is not None:
                ok = norm_text(actual.get("place") or "") == norm_text(expected_place)
            by_intent[target] += 1
            correct_by_intent[target] += int(ok)
            if not ok and len(failures) < 30:
                failures.append({"caseId": row.get("metadata", {}).get("caseId"), "question": user.get("question"),
                    "expected": {"intent": target, "place": expected_place}, "actual": {"intent": actual.get("intent"), "place": actual.get("place")}})
        except Exception as exc:
            by_intent[expected.get("intent")] += 1
            if len(failures) < 30:
                failures.append({"caseId": row.get("metadata", {}).get("caseId"), "question": user.get("question"), "error": str(exc)[:160]})
        if index % 50 == 0: print(f"evaluated {index}/{len(rows)}", flush=True)
    report = {"total": len(rows), "correct": sum(correct_by_intent.values()), "accuracy": sum(correct_by_intent.values()) / max(1, len(rows)),
        "byIntent": {intent: {"correct": correct_by_intent[intent], "total": by_intent[intent]} for intent in sorted(by_intent)}, "failures": failures}
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if failures: raise SystemExit(1)

if __name__ == "__main__": main()
