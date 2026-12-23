"""Evaluate raw planner adapter coverage on held-out daily-rhythm cases."""
import json
import argparse
import re
from collections import Counter
from pathlib import Path

from model_runtime import SYSTEM_PLANNER, generate_json

ROOT = Path(__file__).resolve().parent
SOURCE = "daily_rhythm_v1"

def kind(row):
    text = " ".join(str(value or "") for value in (row.get("name"), row.get("category"), row.get("subcategory"), *(row.get("tags") or []))).lower()
    if re.search(r"catering|restaurant|food|quán ăn|nhà hàng", text): return "meal"
    if re.search(r"park|garden|spa|wellness|leisure|công viên|vườn|nghỉ dưỡng", text): return "rest"
    if re.search(r"hotel|hostel|resort|homestay|accommodation|khách sạn|nhà nghỉ", text): return "stay"
    return "attraction"

def evaluate(limit=0):
    path = ROOT / "datasets" / "planner_test.jsonl"
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()
            if json.loads(line).get("metadata", {}).get("source") == SOURCE]
    if limit > 0: rows = rows[:limit]
    stats = Counter()
    failures = []
    for row in rows:
        request = json.loads(row["messages"][1]["content"])
        try:
            output = generate_json("planner", SYSTEM_PLANNER, request, 700)
            days = output.get("days", [])
            ids = [location_id for day in days if isinstance(day, dict) for location_id in day.get("locationIds", [])]
            by_id = {str(item["id"]): kind(item) for item in request["candidateLocations"]}
            valid = len(days) == request["days"] and len(ids) <= request["maxStopsPerDay"] and all(item in by_id for item in ids) and len(ids) == len(set(ids))
            roles = Counter(by_id.get(item) for item in ids)
            stats["validSchemaAndIds"] += int(valid)
            stats["sufficientDensity"] += int(len(ids) >= 5)
            stats["twoMeals"] += int(roles["meal"] >= 2)
            stats["restStop"] += int(roles["rest"] >= 1)
            stats["threeAttractions"] += int(roles["attraction"] >= 3)
            if not (valid and len(ids) >= 5 and roles["meal"] >= 2 and roles["rest"] >= 1 and roles["attraction"] >= 3):
                failures.append({"caseId": row.get("metadata", {}).get("caseId"), "count": len(ids), "roles": dict(roles)})
        except Exception as exc:
            failures.append({"caseId": row.get("metadata", {}).get("caseId"), "error": str(exc)[:160]})
    return {"count": len(rows), "checks": dict(stats), "failures": failures}

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0, help="Optional number of held-out examples; zero evaluates all.")
    args = parser.parse_args()
    print(json.dumps(evaluate(args.limit), ensure_ascii=False, indent=2))
