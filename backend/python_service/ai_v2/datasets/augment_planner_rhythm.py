"""Add held-out planner examples that require a full day and real meal/rest places."""
import json
import hashlib
import random
import re
import unicodedata
from collections import defaultdict
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent))

SYSTEM_RHYTHM = ("Bạn là planner PlanTravel. Chỉ chọn ID trong candidateLocations, không lặp ID và trả JSON {days:[{locationIds:[string]}]}. "
                "Giữ đúng số ngày, không vượt maxStopsPerDay. Mỗi ngày hãy dùng đủ tối đa 6 điểm phù hợp nếu có dữ liệu: 3 điểm tham quan, 2 quán ăn khác nhau cho trưa/tối và 1 công viên/nơi thư giãn. "
                "Không tạo địa điểm, tên hoặc ID; ưu tiên điểm cùng khu vực và giữ đúng ID dữ liệu.")
SOURCE = "daily_rhythm_v1"
SEED = 8112026

def norm(value):
    return "".join(char for char in unicodedata.normalize("NFD", str(value or "").lower())
                   if unicodedata.category(char) != "Mn")

def text(row):
    return norm(" ".join(map(str, [row.get("name"), row.get("category"), row.get("subcategory"), *(row.get("tags") or [])])))

def classify(row):
    value = text(row)
    if re.search(r"catering|restaurant|food|quan an|nha hang|am thuc", value):
        return "meal"
    if re.search(r"hotel|hostel|resort|homestay|accommodation|khach san|nha nghi|luu tru", value):
        return "stay"
    if re.search(r"park|garden|spa|wellness|leisure|cong vien|vuon|nghi duong", value):
        return "rest"
    return "attraction"

def compact(row):
    return {key: row.get(key) for key in ("id", "name", "region", "category", "subcategory", "latitude", "longitude")}

def build_rows(split, count):
    rng = random.Random(SEED + {"train": 0, "validation": 1, "test": 2}[split])
    locations = json.loads((ROOT / "locations_db.json").read_text(encoding="utf-8"))
    split_by_id = {row["id"]: row.get("planAssistantSplit") for row in
                   json.loads((ROOT / "source_locations.json").read_text(encoding="utf-8"))}
    groups = defaultdict(list)
    for row in locations:
        assigned = split_by_id.get(row.get("id"))
        bucket = int(hashlib.sha256(str(row.get("id")).encode("utf-8")).hexdigest()[:2], 16) % 10
        hashed_split = "train" if bucket < 7 else "validation" if bucket == 7 else "test"
        if (assigned is not None and assigned != split) or (assigned is None and hashed_split != split):
            continue
        groups[row.get("city") or row.get("region") or "Việt Nam"].append(row)
    eligible = []
    for region, rows in groups.items():
        meals = [row for row in rows if classify(row) == "meal"]
        rests = [row for row in rows if classify(row) == "rest"]
        attractions = [row for row in rows if classify(row) == "attraction"]
        if len(meals) >= 2 and rests and len(attractions) >= 3:
            eligible.append((region, meals, rests, attractions))
    if not eligible:
        raise RuntimeError("No real location groups have enough meal, rest, and attraction candidates")

    prompts = [
        "Lập lịch trình tham quan trọn một ngày ở {region}, có ăn trưa, ăn tối và nghỉ giữa ngày.",
        "Tạo lịch đi chơi một ngày tại {region}, đừng bỏ qua quán ăn và một khoảng nghỉ buổi chiều.",
        "Sắp xếp một ngày ở {region}: tham quan, ăn trưa, nghỉ ngơi và ăn tối; dùng đủ các điểm phù hợp.",
        "Cho mình lịch một ngày ở {region}, có ba điểm đi chơi, quán ăn trưa, chỗ nghỉ và bữa tối.",
    ]
    result = []
    for case_id in range(count):
        region, meals, rests, attractions = eligible[case_id % len(eligible)]
        chosen_meals = rng.sample(meals, 2)
        chosen_rest = rng.choice(rests)
        chosen_attractions = rng.sample(attractions, 3)
        candidate_rows = chosen_meals + [chosen_rest] + chosen_attractions
        rng.shuffle(candidate_rows)
        target = [chosen_attractions[0]["id"], chosen_meals[0]["id"], chosen_rest["id"],
                  chosen_attractions[1]["id"], chosen_meals[1]["id"], chosen_attractions[2]["id"]]
        user = {"task": "plan", "region": region, "days": 1, "maxStopsPerDay": 8,
                "instruction": rng.choice(prompts).format(region=region),
                "candidateLocations": [compact(row) for row in candidate_rows]}
        answer = {"days": [{"locationIds": target}]}
        result.append({"messages": [{"role": "system", "content": SYSTEM_RHYTHM},
            {"role": "user", "content": json.dumps(user, ensure_ascii=False, separators=(",", ":"))},
            {"role": "assistant", "content": json.dumps(answer, ensure_ascii=False, separators=(",", ":"))}],
            "metadata": {"source": SOURCE, "split": split, "caseId": case_id,
                         "stableIds": target, "syntheticPrompt": True, "verifiedFacts": False}})
    return result

def main():
    for split, filename, count in (("train", "planner_train.jsonl", 600),
                                   ("validation", "planner_validation.jsonl", 100),
                                   ("test", "planner_test.jsonl", 100)):
        path = ROOT / filename
        existing = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
        existing = [row for row in existing if row.get("metadata", {}).get("source") != SOURCE]
        added = build_rows(split, count)
        path.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in existing + added) + "\n", encoding="utf-8")
        print(f"{filename}: {len(existing)} existing + {len(added)} rhythm examples = {len(existing) + len(added)}")

if __name__ == "__main__":
    main()
