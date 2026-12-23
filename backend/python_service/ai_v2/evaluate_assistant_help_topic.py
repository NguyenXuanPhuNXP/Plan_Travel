"""Evaluate the dedicated topic model on its held-out test split."""
import json
from pathlib import Path

from model_runtime import SYSTEM_ASSISTANT_HELP_TOPIC, generate_json

ROOT = Path(__file__).resolve().parent
rows = [json.loads(line) for line in (ROOT / "datasets" / "assistant_help_topic_test.jsonl").read_text(encoding="utf-8").splitlines()]
failures = []
for row in rows:
    payload = json.loads(row["messages"][1]["content"])
    expected = json.loads(row["messages"][2]["content"])["topic"]
    try:
        actual = generate_json("help_topic", SYSTEM_ASSISTANT_HELP_TOPIC, payload, 100).get("topic")
    except Exception as error:
        actual = f"ERROR:{error}"
    if actual != expected:
        failures.append({"question": payload["question"], "expected": expected, "actual": actual})
print(json.dumps({"total": len(rows), "passed": len(rows) - len(failures), "failed": len(failures), "failures": failures[:30]}, ensure_ascii=False, indent=2))
if failures:
    raise SystemExit(1)
