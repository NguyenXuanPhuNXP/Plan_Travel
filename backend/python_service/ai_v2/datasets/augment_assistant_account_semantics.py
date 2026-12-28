"""Add targeted but split-safe paraphrases for personal trip intent."""
import json
from pathlib import Path

DATA = Path(__file__).resolve().parent
COUNTS = {"train": 180, "validation": 60, "test": 60}
TEMPLATES = {
    "train": ["Các điểm dừng trong chuyến {area} của mình là gì?", "Chuyến đi {area} của tôi có những nơi nào?", "Tôi đã ghé những đâu trong chuyến {area}?", "Xem lịch sử check-in {area} của tôi."],
    "validation": ["Tôi từng đến những điểm nào ở {area}?", "Chuyến {area} đã lưu trong tài khoản mình gồm gì?", "Các nơi tôi check-in ở {area} là đâu?"],
    "test": ["Những điểm tôi đã ghé trong chuyến {area} là gì?", "Cho tôi xem chuyến {area} của chính tôi.", "Lịch sử địa điểm đã đến tại {area} của mình đâu?"],
}

def main():
    places = json.loads((DATA / "source_locations.json").read_text(encoding="utf-8"))
    areas = list(dict.fromkeys(row.get("region") or row.get("city") or row.get("province") for row in places if row.get("region") or row.get("city") or row.get("province")))
    for split, count in COUNTS.items():
        path = DATA / f"assistant_{split}.jsonl"
        originals = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
        new = []
        for index in range(count):
            case = f"assistant-account-semantics-v2-{split}-{index:04d}"
            question = TEMPLATES[split][index % len(TEMPLATES[split])].format(area=areas[(index * 11 + len(split)) % len(areas)])
            user = {"task": "assistant_triage", "question": question, "context": {}, "today": "2026-12-23", "latestMessageOverridesHistory": True, "evidence": []}
            answer = {"inScope": True, "intent": "account", "place": None, "date": None, "hour": None, "category": None, "purpose": None, "query": question, "durationDays": None, "indoorPreferred": False, "missing": []}
            new.append({"messages": [{"role": "system", "content": "Phân tích câu mới nhất rồi trả JSON thuần. intent bắt buộc thuộc weather, place, plan, system_help, account, out_of_scope, clarification. Hỏi lịch/chuyến ‘của tôi/mình’, nơi tôi đã ghé/check-in => account, kể cả có thành phố. Hỏi hướng dẫn thao tác => system_help. Không bịa dữ liệu tài khoản."}, {"role": "user", "content": json.dumps(user, ensure_ascii=False)}, {"role": "assistant", "content": json.dumps(answer, ensure_ascii=False)}], "metadata": {"source": "assistant_account_semantics_v2", "caseId": case, "syntheticPrompt": True, "verifiedFacts": False, "projectLocationNames": True}})
        replacements = {row["metadata"]["caseId"]: row for row in new}
        updated = [replacements.pop(row.get("metadata", {}).get("caseId"), row) for row in originals]
        additions = list(replacements.values())
        path.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in updated + additions) + "\n", encoding="utf-8")
        print(split, "updated", len(new) - len(additions), "added", len(additions))

if __name__ == "__main__": main()
