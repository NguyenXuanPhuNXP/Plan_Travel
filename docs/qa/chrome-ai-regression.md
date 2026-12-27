# Chrome QA — AI Planner và trợ lý

## Vòng 1 — Trợ lý trên Chrome

- Trang: `http://localhost:5173/business/registration`, Chrome desktop, tài khoản hiện hành `Nguyễn Văn An`.
- Bước: kiểm tra câu hỏi “Ngày mai Đà Lạt có mưa không?” đang có lỗi; bấm thử lại rồi gửi lại câu hỏi.
- Mong đợi: trả dự báo có địa điểm/ngày và nguồn. Thực tế: lần thử lại giữ lỗi cũ; lần gửi mới trả forecast ngày `2026-12-28`, nhiệt độ, mưa và nguồn OpenWeatherMap. Console không có error/warning.
- Bước: gửi “Lập kế hoạch du lịch Vũng Tàu 1 ngày”. Thực tế: trợ lý trả lời chung về các chức năng, không chuyển sang intent tạo lịch. Lỗi tái hiện được.

## Vòng 2 — Sửa intent tạo lịch

- Nguyên nhân: model triage nhầm yêu cầu có đích đến và số ngày thành câu hỏi hướng dẫn `system_help`.
- Sửa: với câu bắt đầu bằng yêu cầu lập/tạo/lên kế hoạch kèm thời lượng rõ, backend triage chuẩn hóa thành `plan`; nếu model không trích được địa điểm thì lấy nguyên văn địa điểm trong câu. Câu hỏi “làm thế nào để lập kế hoạch” vẫn là `system_help`.
- Test vòng đầu phát hiện regex chạy trên văn bản đã bỏ dấu nhưng pattern còn dấu; chuyển pattern intent sang dạng normalized. Test kế tiếp phát hiện địa điểm normalized “vung tau” không khớp grounding với câu gốc “Vũng Tàu”; sửa để trích địa điểm nguyên văn từ câu gốc.
- Kiểm tra lại: 32 Python unittest pass. Gọi triage bằng model local thật (Qwen adapter, CUDA) trả `intent=plan`, `place=Vũng Tàu`, `durationDays=1` cho câu yêu cầu trên.

## Vòng 3 — Kiểm tra lại phạm vi

- Node focused AI Planner/optimizer/assistant suite: 59/59 pass; Python triage và parser suite: 32/32 pass; `git diff --check` pass.
- Parser JSON thiếu dấu phẩy: 3 test cô lập pass. Không gửi dữ liệu câu hỏi tới dịch vụ ngoài trong test model direct.
- Chrome chưa thể xác minh code mới trong live endpoint: service cũ đang chiếm cổng 5000 và AI v2 đang chiếm cổng 8002; không xác định được PID qua phiên shell để restart mà không ảnh hưởng process người dùng. Frontend mới được mở ở 5177 nhưng shell health request timeout.
- Planner AI/optimizer trên Chrome trả 403 vì tài khoản đang đăng nhập là Business và không có quyền dùng trang `/planner`. Không đăng xuất hoặc thay session người dùng. Do đó các ca autofill, optimize, preview/apply/cancel và điều chỉnh theo giờ thực tế chưa xác minh trên Chrome trong lượt này; chúng vẫn được kiểm tra bằng focused tests.
- Không lưu hoặc áp dụng itinerary nào. Dữ liệu itinerary hiện hữu không bị thay đổi.

## Vòng 4 — Nạp service thật và tái hiện lỗi còn sót

- Trang: trợ lý ở `http://localhost:5173/business/registration`, Chrome desktop, cùng phiên đăng nhập, không mở hoặc sửa chuyến đi.
- Bước: gửi lại “Lập kế hoạch du lịch Vũng Tàu 1 ngày”. Lần đầu service AI v2 vừa khởi động trong shell cô lập nên API health báo `unavailable`; sau khi chạy service trên host, `/api/ai-v2/health` báo `ready`.
- Kết quả thực tế sau khi service sẵn sàng: `/assistant/triage` và `/places/rank` trả 200, nhưng `/assistant/respond` trả 502 `MODEL_INVALID_JSON`; Chrome hiển thị thông báo lỗi. Đây là lỗi tái hiện được và cho thấy sửa triage trước đó chưa xử lý bước sinh câu trả lời.
- Nguyên nhân: nhánh `plan` gọi model sinh JSON rồi ghi đè câu trả lời bằng dữ liệu địa điểm đã rank. Output model không cần thiết cho nhánh này và đôi khi thiếu dấu phân tách JSON.

## Vòng 5 — Sửa fallback theo dữ liệu đã rank và kiểm tra lại

- Sửa `backend/python_service/ai_v2/app.py`: nhánh `plan` trả lời trực tiếp từ evidence địa điểm đã được rank, trích dẫn đúng stable ID; không gọi bước sinh JSON không cần thiết. Nếu không có evidence, yêu cầu người dùng bổ sung khu vực thay vì bịa danh sách.
- Sửa `backend/python_service/ai_v2/json_output.py`: nhận diện thêm dấu phân tách thiếu sau object đóng; thêm test riêng. Không bật log nội dung model.
- Test: 34/34 Python unittest cho assistant/planner và JSON output pass; `git diff --check` pass.
- Chrome: health API báo `ready` với Qwen base model trên CUDA; bấm “Thử lại” cho đúng câu trên. Thực tế: trả danh sách địa điểm từ PlanTravel, 5 nguồn được dẫn, các thẻ địa điểm và nút “Lập kế hoạch bằng AI” hiển thị; không còn banner lỗi. Log service: triage 200, rank 200, respond 200.
- Giới hạn: tab này là trang Business, nên luồng wizard `/planner`, tối ưu lịch và preview/apply vẫn chưa xác minh trực tiếp do role hiện tại nhận 403. Không thay đổi quyền hoặc session và không chỉnh sửa chuyến đi thật.

## Vòng 6 — Lọc đúng địa bàn Vũng Tàu cũ trên dữ liệu đã sáp nhập

- Trang: `http://localhost:5173/planner`, Chrome Guest desktop, draft Đà Nẵng chưa lưu; không sửa chuyến đi thật.
- Tái hiện: hỏi trợ lý “Lập kế hoạch du lịch Vũng Tàu 1 ngày”. Trước sửa, câu trả lời đưa Phan Văn Trị, Võ Thị Sáu, Hồ Đá Xanh, Đức Mẹ Long Hương và Long Phước Tunnels; các bản ghi có `city=Thành phố Hồ Chí Minh`, `region=Ba Ria - Vung Tau`, trong đó có điểm thuộc Bà Rịa/Tam Long chứ không thuộc thành phố Vũng Tàu cũ.
- Nguyên nhân: dữ liệu đã dùng TP.HCM làm `city` hiện tại và giữ `region` lịch sử. Bộ lọc trước chỉ cần một trường địa lý chứa “Vũng Tàu”, nên vùng Bà Rịa–Vũng Tàu cũ làm lọt các phường ngoài thành phố Vũng Tàu; bước chuyển bản ghi sang ranker cũng chưa giữ `district` để kiểm tra địa bàn cũ.
- Sửa: ưu tiên bản ghi có `city` khớp; với dữ liệu TP.HCM hiện tại, chỉ nhận bản ghi thuộc vùng lịch sử Bà Rịa–Vũng Tàu khi `district` khớp đơn vị của thành phố Vũng Tàu cũ theo Nghị quyết 1685/NQ-UBTVQH15; truyền `district` qua dữ liệu ranker. Vẫn hỗ trợ yêu cầu tìm cả vùng Bà Rịa–Vũng Tàu khi người dùng nêu tên vùng đầy đủ.
- Kiểm tra sau sửa: backend `/api/ai-v2/health` báo `ready` (Qwen2.5 local, CUDA, ranker ready). Chrome Guest gửi lại đúng câu hỏi qua service thật; trợ lý trả 5 nguồn gồm Nhà hàng hải sản Lâm Đường, Vườn Ốc WongNai, Hoa Sen, Như Thành và Võ Nguyên Giáp. Các địa chỉ hiển thị thuộc Vũng Tàu cũ; Võ Nguyên Giáp mang `city=TP.HCM` nhưng ở phường Phước Thắng, địa bàn thuộc Vũng Tàu cũ. Không còn kết quả ở Bà Rịa/Tam Long. Không lưu lịch.
- Test: `node --test tests/aiV2Assistant.test.js` pass 12/12; có test loại bản ghi ở Phường Bà Rịa/Tam Long và giữ bản ghi `city=TP.HCM`, `district=Phường Phước Thắng`. `git diff --check` pass.
- Giới hạn: với bản ghi lịch sử thiếu `district` hoặc thiếu `city/region` đủ tin cậy, bộ lọc không thể chứng minh thuộc Vũng Tàu cũ và sẽ không đưa bản ghi đó vào kết quả. Không dùng tọa độ hoặc địa giới suy đoán.
