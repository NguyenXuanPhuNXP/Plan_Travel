"""Stratified acceptance checks across PlanTravel AI v2 user requirements."""
import json
import random
import re
from collections import Counter, defaultdict
from pathlib import Path

from model_runtime import (
    SYSTEM_ASSISTANT_ANSWER,
    SYSTEM_ASSISTANT_TRIAGE,
    SYSTEM_PLANNER,
    generate_json,
    model_status,
)

ROOT = Path(__file__).resolve().parent


def rows(name):
    return [json.loads(line) for line in (ROOT / "datasets" / name).read_text(encoding="utf-8").splitlines()]


def normalize_place(value):
    return re.sub(r"\s*\(correct location\)\s*$", "", str(value or "")).strip().casefold()


def sample_planner(data, per_day=2):
    grouped = defaultdict(list)
    for row in data:
        request = json.loads(row["messages"][1]["content"])
        grouped[request.get("days", 1)].append(row)
    rng = random.Random(2407)
    selected = []
    for day_count in sorted(grouped):
        selected.extend(rng.sample(grouped[day_count], min(per_day, len(grouped[day_count]))))
    return selected


def sample_triage(data, per_intent=3):
    groups = defaultdict(list)
    for row in data:
        user = json.loads(row["messages"][1]["content"])
        if user.get("task") == "assistant_triage":
            expected = json.loads(row["messages"][2]["content"])
            groups[expected.get("intent")].append(row)
    rng = random.Random(2407)
    selected = []
    for intent in sorted(groups):
        selected.extend(rng.sample(groups[intent], min(per_intent, len(groups[intent]))))
    return selected


def evaluate_planner():
    data = sample_planner(rows("planner_test.jsonl"))
    result = Counter()
    failures = []
    for row in data:
        request = json.loads(row["messages"][1]["content"])
        try:
            actual = generate_json("planner", SYSTEM_PLANNER, request, 2200)
            result["validJson"] += 1
            candidates = {loc["id"]: loc["name"] for loc in request["candidateLocations"]}
            days = actual.get("days", [])
            selected = set(request.get("selectedIds", []))
            schedule_ids = {location_id for day in days for location_id in day.get("locationIds", [])}
            capacity = request["days"] * request["maxStopsPerDay"]
            focus = request.get("focusId")
            focus_selected = bool(focus and focus not in selected)
            required_selected = min(len(selected), max(0, capacity - int(focus_selected)))
            checks = {
                "dayCount": len(days) == request["days"],
                "allIdsInInput": all(location_id in candidates for day in days for location_id in day.get("locationIds", [])),
                "maxStops": all(len(day.get("locationIds", [])) <= request["maxStopsPerDay"] for day in days),
                "noRepeatedIds": sum(len(day.get("locationIds", [])) for day in days) == len(schedule_ids),
                "focusPreserved": not focus or focus in schedule_ids,
                "selectedPrioritized": len(selected & schedule_ids) >= required_selected,
                "keptPreserved": set(request.get("keepIds", [])).issubset(schedule_ids),
            }
            for key, passed in checks.items():
                result[key] += int(passed)
                if not passed:
                    failures.append({"task": "planner", "caseId": row.get("metadata", {}).get("caseId"), "check": key})
        except Exception as exc:
            failures.append({"task": "planner", "caseId": row.get("metadata", {}).get("caseId"), "error": str(exc)[:160]})
    return {"count": len(data), "checks": dict(result), "failures": failures}


def evaluate_assistant():
    data = rows("assistant_test.jsonl")
    answer_rows = [row for row in data if json.loads(row["messages"][1]["content"]).get("task") != "assistant_triage"]
    rng = random.Random(2407)
    selected = rng.sample(answer_rows, min(8, len(answer_rows)))
    result = Counter()
    failures = []
    for row in selected:
        request = json.loads(row["messages"][1]["content"])
        expected = json.loads(row["messages"][2]["content"])
        try:
            actual = generate_json("assistant", SYSTEM_ASSISTANT_ANSWER, request, 700)
            result["validJson"] += 1
            result["scopeCorrect"] += int(bool(actual.get("inScope")) == bool(expected.get("inScope")))
            if bool(actual.get("inScope")) != bool(expected.get("inScope")):
                failures.append({"task": "assistant", "caseId": row.get("metadata", {}).get("caseId"), "check": "scopeCorrect"})
            allowed = {e.get("stableId") for e in request.get("evidence", [])}
            source_ok = all(s.get("stableId") in allowed for s in actual.get("sources", []) if isinstance(s, dict))
            place_ids_ok = all(place_id in allowed for place_id in actual.get("placeIds", []))
            result["sourceIdsGrounded"] += int(source_ok)
            result["placeIdsGrounded"] += int(place_ids_ok)
            if not source_ok or not place_ids_ok:
                failures.append({"task": "assistant", "caseId": row.get("metadata", {}).get("caseId"), "check": "sourceIdsGrounded"})
        except Exception as exc:
            failures.append({"task": "assistant", "caseId": row.get("metadata", {}).get("caseId"), "error": str(exc)[:160]})
    return {"count": len(selected), "checks": dict(result), "failures": failures}


def evaluate_triage():
    selected = sample_triage(rows("assistant_test.jsonl"))
    result = Counter()
    failures = []
    for row in selected:
        user = json.loads(row["messages"][1]["content"])
        expected = json.loads(row["messages"][2]["content"])
        try:
            actual = generate_json("assistant", SYSTEM_ASSISTANT_TRIAGE, user, 400)
            result["validJson"] += 1
            for key in ("inScope", "intent", "date", "durationDays"):
                passed = actual.get(key) == expected.get(key)
                result[key] += int(passed)
                if not passed:
                    failures.append({"task": "triage", "caseId": row.get("metadata", {}).get("caseId"), "check": key, "expected": expected.get(key), "actual": actual.get(key)})
            place_ok = normalize_place(actual.get("place")) == normalize_place(expected.get("place"))
            result["place"] += int(place_ok)
            if not place_ok:
                failures.append({"task": "triage", "caseId": row.get("metadata", {}).get("caseId"), "check": "place", "expected": expected.get("place"), "actual": actual.get("place")})
        except Exception as exc:
            failures.append({"task": "triage", "caseId": row.get("metadata", {}).get("caseId"), "error": str(exc)[:160]})
    return {"count": len(selected), "byIntent": dict(Counter(json.loads(r["messages"][2]["content"]).get("intent") for r in selected)), "checks": dict(result), "failures": failures}


def main():
    status = model_status()
    if not status["plannerReady"] or not status["assistantReady"] or not status["rankerReady"]:
        raise SystemExit(f"Models not ready: {status}")
    ranker = json.loads((ROOT / "models" / "ranker-e5-small" / "metrics.json").read_text(encoding="utf-8"))
    report = {
        "modelStatus": status,
        "planner": evaluate_planner(),
        "assistant": evaluate_assistant(),
        "triage": evaluate_triage(),
        "rankerTest": ranker["test"],
        "imageSearchReady": status["imageSearchReady"],
    }
    out = ROOT / "models" / "acceptance_metrics.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if report["planner"]["failures"] or report["assistant"]["failures"] or report["triage"]["failures"] or ranker["test"].get("recall@3", 0) < 0.95:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
