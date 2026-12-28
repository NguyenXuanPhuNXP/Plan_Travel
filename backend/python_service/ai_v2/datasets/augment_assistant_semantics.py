"""Add held-out, synthetic assistant triage examples for Vietnamese weather semantics."""
import json
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SYSTEM = ("Phân tích câu hỏi mới nhất trước khi tra cứu. Trả JSON thuần {inScope, intent, place, date, hour, category, purpose, durationDays, missing}. "
         "intent thuộc weather, place, plan, system_help, out_of_scope, clarification. Chỉ trong phạm vi du lịch và cách dùng PlanTravel. "
         "Nhận diện ngữ nghĩa tiếng Việt tự nhiên, biến thể không dấu, lỗi gõ nhẹ và câu hỏi nối tiếp. Câu hỏi về mưa, nắng, nhiệt độ hoặc dự báo ở một nơi là weather và nằm trong phạm vi du lịch. "
         "Giải quyết ngày tương đối dựa trên trường today trong input. Câu mới rõ ràng được ưu tiên hơn context. Thiếu địa điểm/ngày cần thiết thì nêu missing; không tự tra cứu, bịa hoặc điền giả.")
PLACES = ["Đà Lạt", "Đà Nẵng", "Hà Nội", "Hội An", "Phú Quốc", "Nha Trang", "Huế", "Sa Pa"]
TRAIN = [
    "Ngày mai ở {place} có mưa không?", "Cho mình xem dự báo thời tiết {place} ngày mai.",
    "Mai {place} trời có nắng không vậy", "ngay mai {place} co mua ko",
    "Ngày mai thời tiết tại {place} thế nào?", "Liệu mai đi chơi ở {place} có gặp mưa không?",
    "Nhiệt độ ngày mai ở {place} khoảng bao nhiêu?", "Cho hỏi dự báo mưa tại {place} vào ngày mai.",
]
VALIDATION = [
    "Thời tiết ngày mai tại {place} ra sao?", "Mai đến {place} thì có cần mang áo mưa không?",
    "Ở {place} ngày mai trời mưa hay ráo?", "Bạn kiểm tra giúp mình nhiệt độ {place} ngày mai nhé.",
]
OUT_SCOPE = ["Giải phương trình bậc hai giúp tôi.", "Viết email xin nghỉ phép.", "Ai thắng trận bóng tối qua?", "Cách sửa lỗi máy in là gì?"]
OUT_SCOPE_MORE = [
    "Tóm tắt giúp tôi tin tức công nghệ hôm nay.", "Hãy viết một bài thơ về mùa xuân.",
    "Công thức tính diện tích hình tròn là gì?", "Dịch câu này sang tiếng Anh giúp tôi.",
    "Tôi nên mua cổ phiếu nào?", "Lập thực đơn giảm cân cho tôi.",
    "Cho tôi biết kết quả trận bóng đá tối qua.", "Viết đoạn mã Python để sắp xếp danh sách.",
    "Ai là tổng thống hiện tại của nước X?", "Giải thích định luật Newton thứ hai.",
    "Tạo giúp tôi một lời chúc sinh nhật.", "Làm sao để sửa chiếc máy giặt bị rò nước?",
    "Soạn hợp đồng thuê nhà ngắn gọn.", "Hướng dẫn tôi học đàn guitar.",
    "Cho tôi lời khuyên đầu tư tài chính.", "Tạo ảnh một chú mèo đang ngủ.",
    "Viết CV xin việc ngành kế toán.", "Tại sao bầu trời có màu xanh?",
    "Tư vấn chọn điện thoại dưới mười triệu đồng.", "Tìm giúp tôi công thức làm bánh mì.",
    "Tôi bị đau đầu, nên uống thuốc gì?", "Cho tôi biết tỷ giá ngoại tệ hôm nay.",
    "Hãy sửa ngữ pháp đoạn văn tiếng Anh này.", "Gợi ý tên cho cửa hàng quần áo.",
]
WEATHER_MISSING = [
    "Ngày mai thời tiết thế nào?", "Mai có mưa không?", "Dự báo ngày mai ra sao vậy?",
    "Nhiệt độ ngày mai khoảng bao nhiêu?", "Trời mai có nắng không?", "Thoi tiet ngay mai sao?",
    "Ngày mai mưa nhiều không?", "Cho mình hỏi ngày mai trời thế nào?",
]

def sample(question, today, place=None, result_date=None, in_scope=True, intent="weather", missing=None):
    output = {"inScope": in_scope, "intent": intent, "place": place, "date": result_date,
              "hour": None, "category": None, "purpose": None, "missing": missing or []}
    user = {"task": "assistant_triage", "question": question, "context": {}, "today": today,
            "limitedHistory": [], "latestMessageOverridesHistory": True, "evidence": []}
    return {"messages": [{"role": "system", "content": SYSTEM},
                          {"role": "user", "content": json.dumps(user, ensure_ascii=False)},
                          {"role": "assistant", "content": json.dumps(output, ensure_ascii=False)}],
            "metadata": {"source": "synthetic_weather_semantics_v1", "verifiedFacts": False}}

def make(split):
    records = []
    today = date(2026, 12, 20)
    patterns = TRAIN if split == "train" else VALIDATION
    for p_idx, place in enumerate(PLACES):
        for i, pattern in enumerate(patterns):
            base = today + timedelta(days=(p_idx + i) % 11)
            target = base + timedelta(days=1)
            records.append(sample(pattern.format(place=place), base.isoformat(), place, target.isoformat()))
    extras = OUT_SCOPE_MORE[:16] if split == "train" else OUT_SCOPE_MORE[16:]
    base_out_scope = OUT_SCOPE if split == "train" else list(reversed(OUT_SCOPE))
    for i, question in enumerate(base_out_scope + extras):
        records.append(sample(question, (today + timedelta(days=i)).isoformat(), in_scope=False,
                              intent="out_of_scope"))
    for i, question in enumerate(WEATHER_MISSING if split == "train" else list(reversed(WEATHER_MISSING))):
        base = today + timedelta(days=i)
        records.append(sample(question, base.isoformat(), result_date=(base + timedelta(days=1)).isoformat(),
                              intent="weather", missing=["place"]))
    return records

def main():
    for split, filename in (("train", "assistant_train.jsonl"), ("validation", "assistant_validation.jsonl")):
        path = ROOT / filename
        existing = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
        existing = [row for row in existing if row.get("metadata", {}).get("source") != "synthetic_weather_semantics_v1"]
        added = make(split)
        path.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in existing + added) + "\n", encoding="utf-8")
        print(f"{filename}: {len(existing)} existing + {len(added)} semantic triage examples = {len(existing)+len(added)}")

if __name__ == "__main__": main()
