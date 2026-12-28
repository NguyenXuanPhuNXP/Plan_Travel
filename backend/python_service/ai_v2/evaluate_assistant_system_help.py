"""Evaluate system-help answers on the isolated Assistant test split."""
import json
import argparse
import re
from collections import Counter
from pathlib import Path

from model_runtime import SYSTEM_ASSISTANT_ANSWER, SYSTEM_ASSISTANT_TRIAGE, generate_json

ROOT = Path(__file__).resolve().parent
REQUIRED = {
    "introduction": ("tìm địa điểm", "lịch trình", "thủ công"),
    "create_ai_plan": ("lập kế hoạch (ai)", "tạo lịch trình", "lưu kế hoạch"),
    "revise_plan": ("lập kế hoạch lại", "bản xem trước", "lưu"),
    "manual_plan": ("lập kế hoạch thủ công", "địa điểm", "lưu"),
    "verified_data": ("xác minh", "dữ liệu"),
    "account_privacy": ("đăng nhập", "tài khoản"),
}
FOREIGN_SPILLS = ("just clarify", "if everything", "location and it", "update it", "everything is okay")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--per-topic-task", type=int, default=2)
    args = parser.parse_args()
    rows = [json.loads(line) for line in (ROOT / "datasets" / "assistant_test.jsonl").read_text(encoding="utf-8").splitlines()]
    rows = [row for row in rows if row.get("metadata", {}).get("source") == "assistant_system_help_v1"]
    selected, counts = [], Counter()
    for row in rows:
        payload = json.loads(row["messages"][1]["content"])
        topic = row["metadata"].get("topic", row["metadata"]["caseId"].split("-")[-2])
        key = (topic, payload.get("task", "assistant"))
        if counts[key] < args.per_topic_task:
            selected.append(row)
            counts[key] += 1
    rows = selected
    failures = []
    triage_total = triage_passed = answer_total = answer_passed = 0
    for index, row in enumerate(rows, 1):
        payload = json.loads(row["messages"][1]["content"])
        topic = row["metadata"].get("topic", row["metadata"]["caseId"].split("-")[-2])
        try:
            is_triage = payload.get("task") == "assistant_triage"
            actual = generate_json("assistant", SYSTEM_ASSISTANT_TRIAGE if is_triage else SYSTEM_ASSISTANT_ANSWER,
                payload, 400)
            if is_triage:
                triage_total += 1
                ok = actual.get("intent") == "system_help" and actual.get("inScope") is True
                triage_passed += int(ok)
                if not ok:
                    failures.append({"question": payload.get("question"), "topic": topic, "task": "triage",
                        "intent": actual.get("intent"), "inScope": actual.get("inScope")})
                continue
            answer_total += 1
            answer = str(actual.get("answer") or "")
            normalized = answer.casefold()
            missing = [phrase for phrase in REQUIRED.get(topic, ()) if phrase not in normalized]
            mixed_language = bool(re.search(r"[\u3400-\u9fff]", answer)) or any(phrase in normalized for phrase in FOREIGN_SPILLS)
            ok = not mixed_language and not missing
            answer_passed += int(ok)
            if not ok:
                failures.append({"question": payload.get("question"), "topic": topic, "intent": actual.get("intent"),
                    "task": "answer", "mixedLanguage": mixed_language, "missingContent": missing, "answer": answer})
        except Exception as exc:
            failures.append({"question": payload.get("question"), "topic": topic, "error": str(exc)[:180]})
        if index % 12 == 0:
            print(f"evaluated {index}/{len(rows)}", flush=True)
    print(json.dumps({"total": len(rows), "passed": len(rows) - len(failures), "failed": len(failures),
        "triage": {"passed": triage_passed, "total": triage_total},
        "answers": {"passed": answer_passed, "total": answer_total},
        "failures": failures[:30]}, ensure_ascii=False, indent=2))
    if failures:
        raise SystemExit(1)

if __name__ == "__main__":
    main()
