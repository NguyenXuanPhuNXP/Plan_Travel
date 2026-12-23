"""Add grounded Vietnamese system-help response examples to disjoint AI splits."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from model_runtime import SYSTEM_ASSISTANT_ANSWER, SYSTEM_ASSISTANT_TRIAGE

DATA = Path(__file__).resolve().parent
SOURCE_ID = "plantravel:system-help"

TOPICS = {
    "introduction": {
        "train": ["PlanTravel là gì?", "Giới thiệu về hệ thống PlanTravel.", "Hệ thống này hỗ trợ những chức năng nào?", "PlanTravel hoạt động để giúp tôi việc gì?", "Bạn giới thiệu ngắn gọn về PlanTravel được không?"],
        "validation": ["PlanTravel có những tính năng chính nào?", "Hệ thống PlanTravel dùng làm gì?"],
        "test": ["Cho tôi biết PlanTravel hỗ trợ những việc nào.", "Giới thiệu ứng dụng này giúp tôi."],
        "answer": "PlanTravel hỗ trợ tìm địa điểm, tạo và chỉnh sửa lịch trình du lịch, đồng thời theo dõi chuyến đi. Bạn có thể lập kế hoạch bằng AI hoặc tự tạo lịch thủ công; trợ lý giúp tra cứu địa điểm và hướng dẫn sử dụng.",
        "evidence": "## Giới thiệu\n\nPlanTravel giúp tìm địa điểm, tạo lịch trình du lịch, chỉnh sửa lịch trình và theo dõi chuyến đi. Trợ lý AI hỗ trợ lập kế hoạch, tra cứu dữ liệu địa điểm và hướng dẫn cách dùng hệ thống.",
    },
    "create_ai_plan": {
        "train": ["Tôi muốn tạo kế hoạch du lịch bằng AI thì làm thế nào?", "Hướng dẫn từng bước tạo lịch trình AI và lưu kế hoạch.", "Tạo chuyến đi mới bằng AI ở đâu và bấm nút nào?", "Làm sao tạo lịch trình mới rồi lưu lại?", "Các bước lập kế hoạch AI từ đầu đến lúc lưu là gì?"],
        "validation": ["Chỉ tôi cách tạo và lưu lịch trình bằng AI.", "Tạo kế hoạch AI mới cần thao tác ra sao?"],
        "test": ["Tôi bắt đầu lập chuyến đi với AI như thế nào?", "Nói rõ cách tạo lịch rồi lưu bản kế hoạch mới."],
        "answer": "1. Mở **Lập kế hoạch (AI)**. 2. Chọn điểm đến và ngày đi, ngày kết thúc; điền các thông tin chuyến đi nếu cần. 3. Bấm **Tạo lịch trình** để tạo bản nháp. 4. Kiểm tra các ngày, địa điểm và cảnh báo dữ liệu. 5. Khi đã hài lòng, bấm **Lưu kế hoạch**.",
        "evidence": "## Tạo lịch trình bằng AI\n\n1. Mở **Lập kế hoạch (AI)**.\n2. Chọn điểm đến, ngày đi và ngày kết thúc; kiểm tra số người, phương tiện, giờ khởi hành, vị trí khởi hành, ngân sách và sở thích.\n3. Bấm **Tạo lịch trình** để tạo bản nháp. Xem các ngày, địa điểm, thời gian và cảnh báo dữ liệu còn thiếu.\n4. Có thể yêu cầu **Lập kế hoạch lại**, đánh dấu địa điểm giữ/bỏ/tìm điểm tương tự và nhập nhu cầu mới. Bản xem trước chưa ghi đè lịch đã lưu.\n5. Kiểm tra bản nháp rồi bấm **Lưu kế hoạch** để lưu.",
    },
    "revise_plan": {
        "train": ["Cách tạo lại kế hoạch bằng AI và lưu bản mới như thế nào?", "Tôi muốn lập lại lịch trình, giữ vài điểm và bỏ vài điểm thì làm sao?", "Làm thế nào yêu cầu AI thay địa điểm rồi áp dụng lịch mới?", "Tạo bản xem trước mới có ghi đè chuyến đi đang lưu không?", "Chỉ các bước lập lại kế hoạch và xác nhận lưu giúp tôi.", "Giữ vài nơi, bỏ vài nơi rồi tạo lịch mới ở đâu?"],
        "validation": ["Cách chỉnh lại lịch bằng AI mà chưa ghi đè bản đang lưu?", "Sau khi AI lập lại lịch thì áp dụng bản mới thế nào?"],
        "test": ["Tôi đánh dấu giữ và bỏ địa điểm rồi tạo lịch mới ở đâu?", "Lập lại lịch trình và lưu thay đổi cần làm theo thứ tự nào?"],
        "answer": "1. Mở kế hoạch cần chỉnh và bấm **Lập kế hoạch lại**. 2. Đánh dấu địa điểm cần giữ, bỏ hoặc tìm điểm tương tự; nhập nhu cầu mới. 3. Tạo và kiểm tra bản xem trước. Bản xem trước chưa thay đổi lịch đã lưu. 4. Chỉ sau khi xác nhận, chọn áp dụng/lưu kế hoạch mới.",
        "evidence": "## Tạo lịch trình bằng AI\n\nCó thể yêu cầu **Lập kế hoạch lại**, đánh dấu địa điểm giữ/bỏ/tìm điểm tương tự và nhập nhu cầu mới. Bản xem trước chưa ghi đè lịch đã lưu. Kiểm tra bản nháp rồi bấm **Lưu kế hoạch** để lưu.",
    },
    "manual_plan": {
        "train": ["Làm sao tự tạo lịch trình thủ công?", "Tôi muốn thêm địa điểm và sắp xếp giờ bằng tay ở đâu?", "Hướng dẫn lập kế hoạch thủ công trong PlanTravel.", "Các bước tạo chuyến đi không dùng AI là gì?", "Cách tìm địa điểm rồi thêm vào lịch thủ công?", "Tôi tự chọn điểm đến và tự xếp giờ ở đâu?"],
        "validation": ["Mở tính năng lập kế hoạch thủ công thế nào?", "Tạo lịch trình bằng tay gồm những bước nào?"],
        "test": ["Tôi tự chọn nơi đi và xếp lịch ở đâu?", "Chỉ cách lập một chuyến đi thủ công."],
        "answer": "1. Mở **Lập kế hoạch thủ công**. 2. Tìm địa điểm bằng tên hoặc mô tả. 3. Thêm địa điểm vào ngày phù hợp, sắp xếp thứ tự và thời gian. 4. Kiểm tra lịch trình rồi lưu.",
        "evidence": "## Tạo lịch thủ công\n\nMở **Lập kế hoạch thủ công**, tìm địa điểm bằng tên hoặc mô tả, thêm địa điểm vào ngày phù hợp, sắp xếp thứ tự và thời gian, rồi lưu lịch trình.",
    },
    "verified_data": {
        "train": ["AI xác minh giá và giờ mở cửa địa điểm như thế nào?", "Tại sao một số thông tin địa điểm chưa có?", "Trợ lý lấy dữ liệu giờ mở cửa và chi phí từ đâu?", "PlanTravel có tự đảm bảo thời tiết và giờ mở cửa chính xác không?", "Nếu hệ thống chưa có dữ liệu địa điểm thì sao?"],
        "validation": ["Giá và giờ mở cửa trong lịch có phải luôn chính xác không?", "Trợ lý làm gì khi không tìm thấy nguồn xác minh?"],
        "test": ["Dữ liệu chi phí, thời tiết được xác nhận ra sao?", "Nếu giờ mở cửa chưa được kiểm chứng thì trợ lý nói gì?"],
        "answer": "PlanTravel chỉ xác nhận giá, giờ mở cửa, thời tiết và thời gian di chuyển khi có nguồn dữ liệu tương ứng. Nếu chưa xác minh được, hệ thống sẽ nêu rõ là thiếu dữ liệu; bạn nên xem cảnh báo trong lịch trình.",
        "evidence": "Giờ mở cửa, giá, thời tiết và thời gian di chuyển chỉ được xác nhận khi có nguồn dữ liệu tương ứng; hãy xem cảnh báo trong lịch trình nếu hệ thống chưa xác minh. Nếu hệ thống không có nguồn xác minh, hãy nói chưa có dữ liệu thay vì tự suy đoán.",
    },
    "account_privacy": {
        "train": ["Trợ lý xem được chuyến đi cá nhân nào của tôi?", "AI có thể xem lịch sử của tài khoản người khác không?", "Tôi cần làm gì để hỏi về nơi mình đã ghé?", "Dữ liệu tài khoản được dùng trong câu trả lời ra sao?", "Trợ lý có xem được chuyến đi riêng tư của người khác không?", "AI chỉ được đọc lịch sử và chuyến đi nào của tôi?"],
        "validation": ["Muốn hỏi các chuyến đã lưu thì cần điều kiện gì?", "PlanTravel bảo vệ lịch trình cá nhân như thế nào?"],
        "test": ["AI được phép đọc lịch sử du lịch nào?", "Trợ lý có trả lời dữ liệu cá nhân khi chưa đăng nhập không?"],
        "answer": "Trợ lý chỉ được xem chuyến đi, lịch sử ghé thăm và bài viết gắn với tài khoản bạn đang đăng nhập, cùng lịch trình được công khai. Câu hỏi về dữ liệu cá nhân cần đăng nhập; trợ lý không cung cấp dữ liệu riêng của tài khoản khác.",
        "evidence": "## Dữ liệu tài khoản\n\nTrợ lý chỉ xem chuyến đi, lịch sử ghé thăm và bài viết gắn với tài khoản đã đăng nhập, cùng lịch trình được gắn nhãn công khai. Câu hỏi dữ liệu cá nhân cần đăng nhập. Không cung cấp dữ liệu riêng của tài khoản khác.",
    },
}

def main():
    for split in ("train", "validation", "test"):
        path = DATA / f"assistant_{split}.jsonl"
        rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
        generated = []
        for topic, definition in TOPICS.items():
            questions = definition[split]
            for index in range(60 if split == "train" else 12):
                question = questions[index % len(questions)]
                if index >= len(questions):
                    prefixes = ("Hướng dẫn giúp tôi: ", "Tôi muốn biết ", "Bạn có thể giải thích ", "Cho tôi hỏi ", "Nói rõ giúp tôi: ")
                    question = prefixes[(index // len(questions)) % len(prefixes)] + question[0].lower() + question[1:]
                case_id = f"assistant-system-help-v1-{split}-{topic}-answer-{index:03d}"
                evidence = {"stableId": SOURCE_ID, "source": "Hướng dẫn PlanTravel", "content": definition["evidence"]}
                answer = {"inScope": True, "intent": "system_help", "needsClarification": False,
                    "answer": definition["answer"], "sources": [{"stableId": SOURCE_ID, "fields": ["content"]}],
                    "placeIds": [], "missing": []}
                generated.append({"messages": [
                    {"role": "system", "content": SYSTEM_ASSISTANT_ANSWER},
                    {"role": "user", "content": json.dumps({"task": "assistant", "question": question,
                        "context": {"intent": "system_help"}, "limitedHistory": [], "evidence": [evidence]}, ensure_ascii=False)},
                    {"role": "assistant", "content": json.dumps(answer, ensure_ascii=False)}],
                    "metadata": {"source": "assistant_system_help_v1", "caseId": case_id, "topic": topic,
                        "syntheticPrompt": True, "verifiedFacts": True, "sourceDocument": "docs/assistant/system-help.md"}})
                triage_user = {"task": "assistant_triage", "question": question, "context": {},
                    "today": "2026-12-23", "latestMessageOverridesHistory": True, "evidence": []}
                triage_answer = {"inScope": True, "intent": "system_help", "place": None, "date": None,
                    "hour": None, "category": None, "purpose": topic, "query": question,
                    "durationDays": None, "indoorPreferred": False, "missing": []}
                generated.append({"messages": [
                    {"role": "system", "content": SYSTEM_ASSISTANT_TRIAGE},
                    {"role": "user", "content": json.dumps(triage_user, ensure_ascii=False)},
                    {"role": "assistant", "content": json.dumps(triage_answer, ensure_ascii=False)}],
                    "metadata": {"source": "assistant_system_help_v1", "caseId": case_id.replace("-answer-", "-triage-"),
                        "topic": topic, "syntheticPrompt": True, "verifiedFacts": False}})
        replacements = {row["metadata"]["caseId"]: row for row in generated}
        updated = []
        for row in rows:
            metadata = row.get("metadata", {})
            if metadata.get("source") == "assistant_system_help_v1" and metadata.get("caseId") not in replacements:
                continue
            updated.append(replacements.pop(metadata.get("caseId"), row))
        additions = list(replacements.values())
        path.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in updated + additions) + "\n", encoding="utf-8")
        print(split, "updated", len(generated) - len(additions), "added", len(additions), "total", len(updated) + len(additions))

if __name__ == "__main__":
    main()
