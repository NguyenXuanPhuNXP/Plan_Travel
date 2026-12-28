# Kiểm thử điều chỉnh lịch theo giờ thực tế

## Môi trường và dữ liệu QA

- Repo: `C:\New folder\Plan_Travel`; frontend Vite `http://localhost:5175`, backend Express `http://localhost:5000`, AI v2 local `http://127.0.0.1:8002`.
- AI v2 health trả `ready`; planner/ranker local báo sẵn sàng. Lịch mẫu được tạo trong Chrome bằng AI v2 thật, với điểm đến Đà Nẵng, 2 ngày, 12 điểm và tọa độ khởi hành test tại Đà Nẵng.
- Dùng tài khoản demo và draft QA. Không bấm “Lưu kế hoạch”; sau lượt kiểm tra, reload trang và tạo lại draft để xác minh code mới, nên không có itinerary nghiệp vụ nào được lưu.
- API tuyến Geoapify không truy cập được trong môi trường test tự động. Scheduler hiện có dùng Haversine fallback khi phù hợp; UI hiển thị thời gian ước tính hoặc cảnh báo thiếu tuyến/giờ mở cửa. Không xem các số này là tuyến đã xác minh.

## Vòng 1 — Kiểm tra khởi động và hành vi ban đầu

- Trang/viewport: Planner wizard, Chrome desktop, `localhost:5175`.
- Bước: khởi động frontend, backend, AI v2; mở draft tạo lịch AI.
- Mong đợi: Chrome truy cập được app và local model, tạo draft test.
- Thực tế: tiến trình chạy trong sandbox không truy cập được từ Chrome; frontend QA đụng cổng 5175 và AI health timeout.
- Xử lý: dừng đúng PID do lượt QA tạo, khởi động frontend và AI v2 ở host; health AI và backend trả `ready`, frontend trả HTTP 200.
- Kiểm tra lại: tạo được draft hai ngày bằng local AI thật. Không lưu lịch.

## Vòng 2 — Mốc giờ cụ thể bị đổi thứ tự

- Trang/viewport: Planner wizard, desktop.
- Bước: chọn điểm thứ hai ngày 1, nhập giờ thực tế `12:00`, xem preview.
- Mong đợi: điểm đã chọn làm mốc 12:00, các điểm sau mới được tính lại.
- Thực tế: scheduler cũ đưa điểm neo ra cuối và để giờ điểm đó trống.
- Nguyên nhân: toàn bộ phần chưa diễn ra, bao gồm điểm neo, được đưa vào bộ xếp thứ tự tối ưu.
- Sửa: giữ điểm neo ở vị trí đã chọn với thời gian thực tế và thời lượng hiện có; chỉ đưa các điểm phía sau vào scheduler. Điểm neo được dùng làm vị trí xuất phát cho tuyến tiếp theo.
- Kiểm tra tự động: regression test cố định điểm neo và kiểm tra input plan không bị mutate.
- Kiểm tra lại trên Chrome: điểm thứ hai hiển thị `12:00–13:00`, điểm tiếp theo từ `13:27`; ngày trước/điểm trước mốc giữ nguyên.

## Vòng 3 — Số điểm trong tóm tắt preview

- Trang/viewport: cùng draft Chrome desktop.
- Bước: preview ngày 1 từ điểm thứ hai lúc `12:00`.
- Mong đợi: số điểm trong dòng tóm tắt bằng số hoạt động trong timeline preview.
- Thực tế: timeline đủ nhưng dòng tóm tắt đếm thiếu điểm neo.
- Sửa: tính cả điểm neo trong số điểm tính lại; thêm assertion cho số lượng.
- Kiểm tra lại trên Chrome: tóm tắt hiển thị “Tính lại lịch từ 12:00 cho 3 điểm chưa diễn ra”, khớp với điểm neo và hai điểm sau.

## Vòng 4 — Hủy, áp dụng, địa điểm không thể đến và ngày khác

- Trang/viewport: Planner wizard, Chrome desktop.
- Hủy preview: preview thay đổi lịch nhưng chưa sửa input; “Giữ lịch hiện tại” đóng preview và giữ nguyên giờ/item.
- Áp dụng: “Áp dụng lịch này” cập nhật draft; item trước mốc và ngày khác không đổi. Không lưu draft.
- Điểm không thể đến: preview liệt kê điểm dưới “Có thể bỏ qua” cùng ghi chú; item chỉ bị bỏ khỏi phương án. Hủy preview giữ item trong lịch hiện tại.
- Ngày 2: nhập giờ `09:00`; preview giữ đủ 8 item, hiển thị các điểm chưa xếp được/xung đột thay vì âm thầm xóa. Hủy giữ toàn bộ giờ ngày 1 nguyên vẹn.
- Sửa UI sau vòng này: đổi ngày/điểm/tình huống/giá trị sẽ xóa preview cũ và thông báo cũ; các trường bị khóa trong lúc request đang chạy; thông báo của thao tác được tách khỏi thông báo tạo kế hoạch.
- Kiểm tra lại: thao tác xóa preview cũ, nút hủy, thông báo “Lịch hiện tại được giữ nguyên” và trạng thái preview theo input mới đều hoạt động.

## Vòng 5 — Viewport và kiểm tra lại sau sửa

- Desktop: Chrome trên trang Planner AI; nút điều chỉnh hiện cạnh “Tối ưu lịch trình”, panel có trường ngày/điểm/tình huống, preview timeline, thay đổi, dữ liệu thiếu và hai nút rõ nghĩa.
- Narrow viewport: đặt viewport QA 390×844. Browser runtime báo CSS viewport 487px; document scroll width 482px, form một cột và không có overflow ngang. Đã reset viewport về mặc định sau kiểm tra.
- Console: không có lỗi từ request điều chỉnh. Có hai log 401 khi tải notifications và một `FedCM` Google token error từ đăng nhập; các log này ngoài luồng điều chỉnh lịch và chưa xử lý trong task này.
- Lượt Chrome cuối chạy lại trên draft sạch sau khi build code mới; xác nhận preview/apply/cancel và ngày 2, không lưu itinerary.

## Kiểm tra tự động

- `node --test tests/aiPlannerOptimize.test.js tests/aiPlannerEngine.test.js tests/aiV2Planner.test.js`: 44/44 pass sau khi sửa expectation của test fixture (fixture có 1 điểm sau mốc nên tổng là 2).
- `npm run lint`: pass, 0 errors; 15 cảnh báo hook dependency đã có trong repo.
- `npm run build`: pass; Vite giữ cảnh báo bundle hiện có lớn hơn 500 kB.
- Unit tests dùng route estimates fallback/mocks trong môi trường không truy cập Geoapify. Chrome gọi backend và AI v2 local thật; phần tuyến thiếu dùng fallback hiện có, không phải route provider thật.
- `npm test` toàn repo: chưa chạy được vì bước `prisma generate` bị Windows `EPERM` khi rename query-engine DLL đang được backend hoạt động giữ.
- Thử chạy trực tiếp `node --test tests/*.test.js` để bỏ Prisma generate: suite rộng vẫn không pass trong môi trường này; nhiều integration test báo không kết nối được MySQL tại `127.0.0.1:3306`, một số luồng cần Gemini/service ngoài cũng thất bại. Các test scheduler/UI tập trung nêu trên vẫn pass.

## Vòng 6 — Nhập tình huống bằng câu tự do qua model assistant

- Phạm vi bổ sung: người dùng mô tả “trễ 30 phút”, “thích điểm thứ 3”, “không thích điểm thứ 3” hoặc nhập giờ đến; vẫn giữ bản xem trước và nút áp dụng/hủy.
- Dịch vụ: AI v2 local trên `127.0.0.1:8002`, assistant adapter `Qwen/Qwen2.5-0.5B-Instruct` + LoRA. Parser chỉ nhận câu mô tả, chỉ số/tên điểm cùng giờ/thời lượng trong ngày đang chọn; không gửi tọa độ, địa chỉ hay dữ liệu hồ sơ.
- Vòng đầu trên Chrome: bấm preview trả “Tình huống điều chỉnh không hợp lệ”. Nguyên nhân là backend Express đang chạy tiến trình cũ trong khi AI v2 đã được cập nhật. Khởi động lại đúng backend PID 21988 (QA) để nạp service mới; kiểm tra lại route bằng OPTIONS trả 204 và gọi parser local thành công.
- Model thử trực tiếp ban đầu cho thấy adapter đôi lúc nhầm phủ định và sao chép giờ/điểm không có trong câu. Đã thêm lớp grounding: chỉ dùng ordinal/giờ/phút có trong lời người dùng, mặc định về điểm người dùng chọn; câu “không thích” luôn giảm ưu tiên, không xóa điểm. Assistant model vẫn phân loại ngữ nghĩa và intent; backend kiểm tra các trường nhạy lỗi trước scheduler.
- Kiểm tra parser local sau sửa: `Tôi đang trễ 30 phút` → `{delay, itemIndex:0, minutes:30}`; `Tôi không thích điểm thứ 3` → `{deprioritize, itemIndex:2}`; `Tôi thích điểm thứ 3` → `{prefer, itemIndex:2}`; `Đến điểm thứ 2 lúc 14:30` → `{actual_time, itemIndex:1, actualTime:14:30}`.
- Chrome, desktop, draft mới 2 ngày ở Đà Nẵng, không lưu: preview câu “không thích điểm thứ 3” nêu đúng quán ăn thứ ba và giữ điểm trong lịch; câu “thích điểm thứ 3” cho preview ưu tiên điểm đó; câu “đang trễ 30 phút” dời mốc ngày 2 từ 08:04 sang 08:34. Loading disable form trong khi phân tích. Nút “Giữ lịch hiện tại” đóng preview và draft vẫn giữ giờ ban đầu; không bấm lưu kế hoạch.
- Chrome ghi nhận: lịch mẫu AI có sẵn dữ liệu không đồng đều, hai điểm ăn trưa cùng ngày, thiếu giờ/khung nghỉ, cảnh báo route xa và có cảnh báo vượt giới hạn ngày; preview giữ và gắn cảnh báo thay vì xóa. Geoapify không truy cập được, các chặng tương ứng được đánh dấu ước tính. Đây là vấn đề dữ liệu/lập lịch mẫu ngoài parser câu tự do; vẫn nhìn thấy trong draft QA.
- Kiểm tra tự động sau sửa: Node focused suite 45/45 pass; Python AI v2 schedule suite 27/27 pass (mock `generate_json` cho kiểm tra schema/grounding, gọi model thật riêng ở trên); lint 0 lỗi, 15 cảnh báo dependency hook sẵn có; build pass, vẫn có cảnh báo bundle >500 kB.
- Kết quả vòng cuối: sau restart backend và kiểm tra lại từng tình huống trên model + Chrome, không còn lỗi tái hiện được trong parser/preview thuộc phạm vi này. Hạn chế tuyến ước tính và cảnh báo của dữ liệu mẫu được giữ hiển thị.

## Kết quả và giới hạn

Không còn lỗi tái hiện được trong các thao tác điều chỉnh đã kiểm tra: sớm/trễ, giờ cụ thể, điểm không thể đến, preview/apply/cancel, ngày thứ hai, trạng thái dữ liệu thiếu và viewport hẹp. Các tuyến fallback cùng giờ mở cửa thiếu vẫn cần người dùng xác minh. Lỗi 401 notifications và FedCM xuất hiện ngoài tính năng này và vẫn còn trong console.

## Vòng 7 — Nút áp dụng khi tối ưu không đổi lịch

- Trang/viewport: `http://localhost:5173/planner`, Chrome desktop; draft QA mới tạo, hai ngày, không lưu.
- Tái hiện: tối ưu draft đã áp dụng một lần nữa trong lúc còn các cảnh báo lịch.
- Mong đợi: phản hồi hợp lệ có plan luôn hiển thị bản xem trước và hành động rõ ràng; nếu không có thay đổi thì nói lịch giữ nguyên.
- Thực tế trước sửa: nhánh `!result.changed` chỉ đưa xung đột vào feedback và thoát, khiến không có preview hoặc nút áp dụng.
- Nguyên nhân/sửa: `PlannerWizard.jsx` chỉ tạo preview ở nhánh changed. Giờ mọi response có `plan` đều tạo preview; trường hợp unchanged hiển thị lý do, xung đột còn lại và nút “Áp dụng lịch trình”.
- Kiểm tra lại Chrome sau khi restart Vite: response unchanged hiển thị “Lịch hiện tại vẫn được giữ nguyên…”, 5 xung đột trong preview, nút “Áp dụng lịch trình” và nút hủy. Draft vẫn chưa lưu.
- Tái kiểm tra: lint không lỗi (15 cảnh báo hook dependency trong repo), build pass, focused backend planner tests 45/45 pass, `git diff --check` pass. Build có cảnh báo chunk lớn hơn 500 kB.

## Vòng 8 — Không dồn điểm trễ sang ngày sau; lược bỏ điểm cuối không khả thi

- Phạm vi: thao tác tối ưu itinerary AI. Điểm quá giờ vẫn thuộc ngày đã chọn; optimizer thử đổi thứ tự trong ngày. Với ngày cuối, điểm không thể xếp do giờ/giới hạn hoạt động được đưa vào phần đề xuất lược bỏ của preview. Chỉ khi người dùng bấm áp dụng mới cập nhật draft; item bị lược bỏ được nêu tên và lý do. Giờ đã khóa không bị tự lược bỏ.
- Test đầu: một assertion giả định điểm trễ ở vị trí đầu tiên; thứ tự hợp lệ có thể đặt nơi lưu trú trước. Sửa fixture để tìm theo ID. Test tiếp phát hiện fixture “ngày 2” chưa có giờ muộn nên chưa tạo xung đột; thêm `notBeforeTime: 21:00`. Sau đó 47/47 test planner pass.
- Chrome desktop, `localhost:5173/planner`: bấm “Tối ưu lịch trình” trên draft đang mở; backend trả preview, nhưng response hiển thị nội dung cũ (không có đề xuất lược bỏ). Đã bấm hủy; itinerary trên Chrome không thay đổi. Đây là backend đang chạy trước bản sửa, không tính là xác minh code mới.
- Blocker Chrome: frontend mới khởi động ở `localhost:5177` nhưng Chrome trả `ERR_CONNECTION_TIMED_OUT`; backend local báo cổng 5000 đang bị chiếm và MySQL `127.0.0.1:3306` không kết nối được. Chưa xác minh preview lược bỏ với backend mới trên Chrome.
- Kiểm tra mã sau vòng sửa: focused Node tests 47/47 pass; lint 0 errors, 15 cảnh báo hook dependency; build pass với cảnh báo bundle lớn hơn 500 kB; `git diff --check` pass.

## Vòng 9 — Tối ưu xử lý và báo lại cảnh báo

- Bổ sung kết quả warning summary cho optimizer: số cảnh báo đầu vào, cảnh báo cũ không còn xuất hiện sau khi xếp lại và cảnh báo còn lại; trả danh sách warning mới tính từ scheduler.
- Preview hiển thị “Cảnh báo sau khi tối ưu” để người dùng biết đổi thứ tự/giờ đã xử lý được gì và vấn đề nào còn cần quyết định. Các điểm ở ngày cuối không khả thi do quá giờ, hết khung ăn, hoặc vượt giới hạn được đưa vào phương án lược bỏ; thiếu tọa độ/giờ mở cửa/tuyến không bị giải quyết bằng dữ liệu bịa.
- Regression test xác nhận cảnh báo cũ được tính lại và danh sách còn lại khớp warning trong plan. Focused Node suite 48/48 pass.
- Chrome với code mới: chưa xác minh. Kết quả Chrome của vòng 8 dùng backend cũ; frontend mới ở 5177 không truy cập được từ Chrome và backend mới không thể chiếm cổng 5000. Không áp dụng preview, itinerary Chrome giữ nguyên.

## Vòng 10 — Xử lý cảnh báo thay vì chỉ bỏ cảnh báo

- Yêu cầu làm rõ: optimizer phải điều chỉnh chính địa điểm gây cảnh báo (giờ/thứ tự trước; chỉ đề xuất lược khỏi ngày cuối nếu không thể xếp), không được che cảnh báo bằng cách lọc warning.
- Chrome desktop, `localhost:5173/planner`, lịch Đà Lạt 3 ngày đang mở: bấm “Tối ưu lịch trình” tạo preview. Ngày 3 đề xuất lược điểm ăn trưa quá giờ; ngày 1 vẫn giữ “Bahn Trang Nuong 112 Da Lat” không có giờ và còn cảnh báo đã lỡ khung ăn. Preview cũng còn cảnh báo tuyến dài ở “Vườn hoa đào10 lời”. Không áp dụng preview.
- Nguyên nhân ngày 1: optimizer xóa giờ cũ nhưng giữ `notBeforeTime/latestStartTime` cũ của khung ăn, nên scheduler vẫn xem khung cũ là ràng buộc và không cấp lại khung trưa. Sửa: với điểm chưa khóa giờ đang có cảnh báo đã lỡ khung ăn/nghỉ, xóa riêng ràng buộc khung cũ để scheduler tính lại; vẫn giữ các ràng buộc giờ khác và giờ người dùng khóa.
- Regression test được mở rộng để có giờ/khung cũ lúc 20:00–21:00; lần đầu test phát hiện lược bỏ ngày cuối không còn hoạt động khi xóa mọi ràng buộc, nên giới hạn sửa vào cảnh báo lỡ khung ăn/nghỉ. Kiểm tra lại: focused Node planner suite 49/49 pass.
- `npm run lint`: 0 lỗi, 15 cảnh báo hook dependency sẵn có. `npm run build`: pass, cảnh báo chunk lớn hơn 500 kB. Kiểm tra route estimates trong test dùng Haversine fallback do Geoapify không truy cập được.
- Chrome chưa xác minh được bản sửa: trang đang chạy ở `localhost:5173` cho preview không có warning summary của source hiện tại; backend không khởi động được vì báo `EADDRINUSE` trên 5000, trong khi truy vấn listener không trả PID, và MySQL `127.0.0.1:3306` không truy cập được. Vì vậy hành vi xếp lại bữa ăn sau sửa được test tự động xác minh, nhưng chưa được xác minh bằng Chrome/service mới. Lịch hiện tại không bị áp dụng hoặc lưu.
