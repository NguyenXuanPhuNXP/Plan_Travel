"""Add account and factual place-detail intent examples to isolated AI splits.

New examples use real location names from source_locations.json. Account values
are intentionally not included: these cases teach intent only, never user facts.
"""
import json
import random
from pathlib import Path

DATA = Path(__file__).resolve().parent
SPLIT_COUNTS = {"train": {"account": 400, "place_detail": 400, "system_help": 200}, "validation": {"account": 80, "place_detail": 80, "system_help": 40}, "test": {"account": 80, "place_detail": 80, "system_help": 40}}
ACCOUNT_TEMPLATES = {
    "train": [
        "Chuyến đi {area} của tôi có những địa điểm nào?", "Chuyến đi {area} của tôi có những nơi nào?", "Tôi đã ghé những đâu trong chuyến {area}?",
        "Xem lịch sử các chuyến đi {area} trong tài khoản của tôi.", "Trong chuyến {area}, tôi đã check-in ở đâu?",
        "Kế hoạch {area} tôi đã lưu gồm các điểm nào?", "Những nơi tôi từng tham quan ở {area} là gì?",
        "Tôi có chuyến đi nào đã lưu tại {area} không?", "Liệt kê các chỗ tôi đã ghé ở {area}.",
        "Chuyến {area} trước của mình đã đi qua địa điểm nào?", "Cho tôi xem những chuyến đi của tài khoản tôi ở {area}.",
    ],
    "validation": ["Các điểm dừng trong chuyến {area} của mình là gì?", "Tài khoản tôi ghi nhận đã đi đâu tại {area}?", "Tôi đã từng tham quan điểm nào ở {area}?", "Mở danh sách chuyến {area} mà tôi đã lưu."],
    "test": ["Chuyến du lịch {area} của tôi gồm các nơi nào?", "Lịch sử check-in của tôi tại {area} có địa điểm gì?", "Tôi đã lưu hành trình {area} nào?", "Những nơi mình đã đến ở {area} là đâu?"],
}
SYSTEM_TEMPLATES = {
    "train": ["Cách tạo lại kế hoạch bằng AI và lưu bản mới như thế nào?", "Tôi thực hiện lập lại lịch trình ở đâu?", "PlanTravel hoạt động ra sao khi tạo kế hoạch AI?", "Hướng dẫn cách lưu bản nháp sau khi tạo lịch.", "Giới thiệu các chức năng chính của PlanTravel.", "Làm sao mở lập kế hoạch thủ công?", "Tạo lịch bằng AI cần điền thông tin nào?", "Tôi xem và chỉnh ngày trong lịch trình thế nào?", "Làm thế nào để tìm địa điểm bằng mô tả?", "Bản xem trước kế hoạch lại khác gì lịch đã lưu?"],
    "validation": ["Chỉ tôi cách tạo kế hoạch AI.", "Làm sao cập nhật một bản nháp lịch trình?", "PlanTravel dùng để làm gì?", "Cách mở tính năng lập kế hoạch thủ công?"],
    "test": ["Hướng dẫn thao tác lập lại chuyến đi bằng AI.", "Lịch mới được lưu vào hệ thống như thế nào?", "Hệ thống PlanTravel có những tính năng nào?", "Tôi bắt đầu một lịch trình thủ công ở đâu?"],
}
DETAIL_TEMPLATES = {
    "train": [
        ("Những điểm trên 4 sao ở {area} là gì?", "rating"), ("Tìm chỗ được đánh giá hơn 4 sao tại {area}.", "rating"),
        ("Địa điểm {name} được chấm mấy sao?", "rating"), ("Giá tham khảo của {name} là bao nhiêu?", "price"),
        ("{name} có mức phí thế nào?", "price"), ("{name} mở cửa lúc mấy giờ?", "opening_hours"),
        ("Cho tôi biết giờ hoạt động của {name}.", "opening_hours"), ("Có điểm nào từ 4,5 sao trở lên ở {area}?", "rating"),
        ("Tìm địa điểm {name}, xem giá và giờ mở cửa.", "price_opening_hours"), ("Chi phí vào {name} là bao nhiêu?", "price"),
    ],
    "validation": [("Tìm địa điểm hơn 4 sao trong {area}.", "rating"), ("{name} có giá và giờ mở cửa ra sao?", "price_opening_hours"), ("Giờ mở cửa của {name} thế nào?", "opening_hours"), ("Mức đánh giá {name} hiện là bao nhiêu sao?", "rating")],
    "test": [("Ở {area}, nơi nào được chấm trên 4 sao?", "rating"), ("{name} tốn khoảng bao nhiêu?", "price"), ("Khi nào {name} mở cửa?", "opening_hours"), ("Địa điểm {name} có đánh giá bao nhiêu?", "rating")],
}

def main():
    places = json.loads((DATA / "source_locations.json").read_text(encoding="utf-8"))
    real_names = list(dict.fromkeys(row["name"] for row in places if row.get("name")))
    areas = list(dict.fromkeys((row.get("region") or row.get("city") or row.get("province")) for row in places if row.get("region") or row.get("city") or row.get("province")))
    if not real_names or not areas:
        raise RuntimeError("Verified project location dataset is missing")
    for split, kind_counts in SPLIT_COUNTS.items():
        path = DATA / f"assistant_{split}.jsonl"
        original_rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
        system = "Phân tích câu mới nhất rồi trả JSON thuần {inScope,intent,place,date,hour,category,purpose,query,durationDays,indoorPreferred,missing}. intent bắt buộc thuộc weather, place, plan, system_help, account, out_of_scope, clarification. Không dùng price/openingHours làm intent; đó là purpose của place. Hỏi lịch/chuyến ‘của tôi/mình’, nơi tôi đã ghé/check-in => account, kể cả có thành phố. Hỏi cách thao tác hoặc giới thiệu PlanTravel => system_help. Hỏi rating, giá, giờ mở cửa địa điểm => intent place và purpose lần lượt rating/price/opening_hours. Chỉ hỏi mưa/nắng/nhiệt độ/dự báo khí tượng => weather. Không tự truy xuất, không bịa dữ liệu tài khoản hoặc dữ kiện địa điểm."
        new = []
        for kind, target_count in kind_counts.items():
            templates = ACCOUNT_TEMPLATES[split] if kind == "account" else DETAIL_TEMPLATES[split] if kind == "place_detail" else SYSTEM_TEMPLATES[split]
            for index in range(target_count):
                template = templates[index % len(templates)]
                area = areas[(index * 7 + (0 if split == "train" else 11 if split == "validation" else 23)) % len(areas)]
                name = real_names[(index * 13 + (0 if split == "train" else 71 if split == "validation" else 149)) % len(real_names)]
                question = template.format(area=area, name=name[0].upper() + name[1:]) if isinstance(template, str) else template[0].format(area=area, name=name[0].upper() + name[1:])
                purpose = None if kind in ("account", "system_help") else template[1]
                case_id = f"assistant-account-place-v1-{split}-{kind}-{index:04d}"
                user = {"task": "assistant_triage", "question": question, "context": {}, "today": "2026-12-23", "latestMessageOverridesHistory": True, "evidence": []}
                intent = {"account": "account", "system_help": "system_help", "place_detail": "place"}[kind]
                template_text = template if isinstance(template, str) else template[0]
                place_value = None if kind in ("account", "system_help") else (area if "{area}" in template_text else name)
                answer = {"inScope": True, "intent": intent, "place": place_value,
                    "date": None, "hour": None, "category": None, "purpose": purpose, "query": question, "durationDays": None, "indoorPreferred": False, "missing": []}
                row = {"messages": [{"role": "system", "content": system}, {"role": "user", "content": json.dumps(user, ensure_ascii=False)}, {"role": "assistant", "content": json.dumps(answer, ensure_ascii=False)}],
                    "metadata": {"source": "assistant_account_place_v1", "caseId": case_id, "syntheticPrompt": True, "verifiedFacts": False, "projectLocationNames": True}}
                new.append(row)
        replacements = {row["metadata"]["caseId"]: row for row in new}
        updated_rows = [replacements.pop(row.get("metadata", {}).get("caseId"), row) for row in original_rows]
        additions = list(replacements.values())
        path.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in updated_rows + additions) + "\n", encoding="utf-8")
        print(split, "updated", len(new) - len(additions), "added", len(additions), "total", len(updated_rows) + len(additions))

if __name__ == "__main__":
    main()
