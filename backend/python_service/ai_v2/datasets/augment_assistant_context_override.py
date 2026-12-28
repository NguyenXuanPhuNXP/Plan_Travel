"""Add explicit context-conflict and follow-up examples for assistant triage."""
import json
import sys
from datetime import date, timedelta
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from model_runtime import SYSTEM_ASSISTANT_TRIAGE

ROOT = Path(__file__).resolve().parent
SOURCE = "semantic_context_override_v1"
SYSTEM = SYSTEM_ASSISTANT_TRIAGE
PLACES = ["Vũng Tàu", "Đà Lạt", "Đà Nẵng", "Hà Nội", "Nha Trang", "Huế", "Hội An", "Phú Quốc", "Sa Pa", "Tây Ninh"]
WEATHER = [
    "Ngày mai ở {place} có mưa không?", "Thời tiết {place} ngày mai thế nào?",
    "Mai tại {place} trời có nắng không?", "Cho mình xem dự báo ngày mai ở {place}.",
    "Nhiệt độ {place} vào ngày mai ra sao?", "Ngày mai đi {place} có cần mang áo mưa không?",
]
PLACE = [
    "Địa điểm nào nhiều người ghé ở {place}?", "Ở {place} có điểm tham quan nổi tiếng nào?",
    "Gợi ý các địa điểm được ghé thăm nhiều tại {place}.", "Đi {place} thì nên tham quan đâu?",
    "Tìm điểm du lịch nổi bật ở {place}.", "Những chỗ check-in phổ biến tại {place} là gì?",
]
FOLLOWUP = ["Ở đó ngày mai có mưa không?", "Thời tiết chỗ ấy ngày mai thế nào?", "Ngày mai tại đó có nắng không?",
            "Cho mình biết dự báo ngày mai ở nơi vừa nói."]
AMBIGUOUS_FRAGMENTS = ["Ninh", "Bình", "Phú", "Long", "Hòa", "Đồng", "An", "Yên", "Mỹ", "Tân",
                       "Bảo", "Châu", "Vạn", "Thuận", "Cẩm", "Quảng", "Thanh", "Xuân", "Đức", "Thành"]
AMBIGUOUS_QUESTIONS = ["Thời tiết tại {fragment} 3 ngày tới thế nào?",
                       "Dự báo ở {fragment} trong ba ngày tới ra sao?",
                       "Cho mình hỏi {fragment} mấy ngày tới có mưa không?",
                       "Thời tiết khu vực {fragment} 3 ngày tới giúp mình."]

def record(question, today, context, intent, place, target_date, missing=None):
    output = {"inScope": True, "intent": intent, "place": place, "date": target_date,
              "hour": None, "category": None, "purpose": None, "durationDays": None, "missing": missing or []}
    user = {"task": "assistant_triage", "question": question, "context": context, "today": today,
            "latestMessageOverridesHistory": True, "evidence": []}
    return {"messages": [{"role": "system", "content": SYSTEM},
                         {"role": "user", "content": json.dumps(user, ensure_ascii=False)},
                         {"role": "assistant", "content": json.dumps(output, ensure_ascii=False)}],
            "metadata": {"source": SOURCE, "verifiedFacts": False}}

def make(split):
    rows = []
    count = 120 if split == "train" else 5
    today0 = date(2026, 1, 1)
    for index in range(count * len(PLACES)):
        place = PLACES[index % len(PLACES)]
        stale_place = PLACES[(index + 1) % len(PLACES)]
        today = today0 + timedelta(days=index % 300)
        stale_date = "2023-06-04"
        context = {"place": stale_place, "date": stale_date,
                   "history": [{"role": "assistant", "text": f"Ta đang nói về {stale_place}."}]}
        weather_pattern = WEATHER[(index // len(PLACES)) % len(WEATHER)]
        place_pattern = PLACE[(index // len(PLACES)) % len(PLACE)]
        rows.append(record(weather_pattern.format(place=place), today.isoformat(), context,
                           "weather", place, (today + timedelta(days=1)).isoformat()))
        rows.append(record(place_pattern.format(place=place), today.isoformat(), context,
                           "place", place, None))

    for index in range(count * len(PLACES)):
        place = PLACES[index % len(PLACES)]
        today = today0 + timedelta(days=(index * 7) % 300)
        context = {"place": place, "date": "2023-06-04",
                   "history": [{"role": "user", "text": f"Mình sắp đi {place}."}]}
        rows.append(record(FOLLOWUP[index % len(FOLLOWUP)], today.isoformat(), context,
                           "weather", place, (today + timedelta(days=1)).isoformat()))
    for index in range(count * len(AMBIGUOUS_FRAGMENTS)):
        fragment = AMBIGUOUS_FRAGMENTS[index % len(AMBIGUOUS_FRAGMENTS)]
        today = today0 + timedelta(days=(index * 11) % 300)
        context = {"place": "Vũng Tàu", "date": "2026-12-23",
                   "history": [{"role": "assistant", "text": "Đang xem thông tin chuyến đi Vũng Tàu."}]}
        question = AMBIGUOUS_QUESTIONS[(index // len(AMBIGUOUS_FRAGMENTS)) % len(AMBIGUOUS_QUESTIONS)].format(fragment=fragment)
        rows.append(record(question, today.isoformat(), context, "weather", None,
                           (today + timedelta(days=3)).isoformat(), missing=["place"]))
    return rows

def main():
    for split, filename in (("train", "assistant_train.jsonl"), ("validation", "assistant_validation.jsonl")):
        path = ROOT / filename
        existing = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
        existing = [row for row in existing if row.get("metadata", {}).get("source") != SOURCE]
        added = make(split)
        path.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in existing + added) + "\n", encoding="utf-8")
        print(f"{filename}: {len(existing)} existing + {len(added)} override examples = {len(existing)+len(added)}")

if __name__ == "__main__":
    main()
