"""Evaluate assistant triage specifically on context conflicts and semantic follow-ups."""
import json
from pathlib import Path
from collections import Counter

from model_runtime import SYSTEM_ASSISTANT_TRIAGE, generate_json

ROOT = Path(__file__).resolve().parent
SOURCE = "semantic_context_override_v1"

def main():
    rows = [json.loads(line) for line in (ROOT / "datasets" / "assistant_validation.jsonl").read_text(encoding="utf-8").splitlines()
            if line.strip() and json.loads(line).get("metadata", {}).get("source") == SOURCE]
    checks = Counter()
    failures = []
    for row in rows:
        user = json.loads(row["messages"][1]["content"])
        expected = json.loads(row["messages"][2]["content"])
        try:
            actual = generate_json("assistant", SYSTEM_ASSISTANT_TRIAGE, user, 400)
            checks["validJson"] += 1
            for key in ("intent", "place", "date"):
                passed = actual.get(key) == expected.get(key)
                checks[key] += int(passed)
                if not passed:
                    failures.append({"question": user["question"], "field": key,
                                     "expected": expected.get(key), "actual": actual.get(key)})
        except Exception as error:
            failures.append({"question": user["question"], "error": str(error)[:160]})
    print(json.dumps({"count": len(rows), "checks": dict(checks), "failures": failures[:20]}, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
