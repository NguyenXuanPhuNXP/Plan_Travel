# QA: điền và tối ưu lịch thủ công

Ngày kiểm tra: 2026-12-26. Repo: `C:\New folder\Plan_Travel`. Dữ liệu chuyến thật không bị thay đổi.

## Assumptions về dữ liệu

- TripDetails mở `TripEdit`; editor tạo draft cục bộ và lưu theo `PUT /itineraries/:id/plan` kèm `expectedUpdatedAt`.
- Item thủ công có `id/locationId`, `location`, `day`, `startTime/endTime` ở dạng datetime-local, `durationMinutes`, travel estimates, note và schedule conflict. Địa điểm có thể là DB location hoặc custom name.
- Giờ `startTime` đang có được xem là giờ khóa do schema chưa lưu cờ “người dùng khóa giờ”. Thời lượng đã nhập được lấy từ khoảng start/end.
- Điểm xuất phát ngày đầu dùng tọa độ start location đã lưu. Ngày sau dùng điểm cuối/nghỉ qua đêm theo `aiPlannerEngine`; nếu thiếu dữ liệu tọa độ, scheduler giữ điểm và gắn conflict thay vì tự tạo tọa độ.
- `rank-locations` nhận region, days, budget, preferences và summary các địa điểm; không nhận itinerary item, giờ hay tuyến. Route/time do `schedulePlan` và `buildRouteEstimates` tính.

## Vòng 1 — khảo sát và triển khai

- Trang/phạm vi: `TripDetails` → `TripEdit` → mục Lịch trình; wizard `TimelineEditor` không đổi.
- Thay đổi: thêm `POST /suggestions/manual-autofill` và `POST /suggestions/manual-optimize`, dùng ranker Python hiện có, scheduler hiện có và route estimate Geoapify nếu cấu hình.
- Kỳ vọng: auto-fill chỉ thêm vào ngày chọn, lọc ID/external ID/tên+tọa độ trùng toàn chuyến, điền giờ item mới/chưa có giờ, không xóa item; optimize giữ tất cả item/giờ khóa, xếp giờ cho item trống và báo xung đột.
- Kết quả code: đã triển khai draft preview, version guard, permission check, validation, loading/error/empty status, giới hạn ngày và preview xác nhận khi tối ưu đổi thứ tự điểm có giờ khóa.
- Kiểm tra: scheduler unit tests ban đầu phát hiện cảnh báo thiếu tọa độ che cảnh báo chồng giờ. Cảnh báo được ghép lại; test liên quan chạy lại pass.

## Vòng 2 — kiểm tra code

- `node --test backend/tests/manualPlannerActions.test.js`: 3/3 pass (mock/unit, không gọi ranker/Geoapify).
- `node --test backend/tests/aiPlannerEngine.test.js`: scheduler hiện có pass trong lượt chạy nhóm.
- `node --test backend/tests/planEditorFrontend.test.js`: ban đầu fixture thiếu stub import PreferencesContext và resolver tripPreferences. Cập nhật fixture; lượt chạy riêng pass.
- `npm run lint`: pass, 0 lỗi; còn 15 warning hook dependency có sẵn ở component khác.
- `npm run build`: pass; Vite báo chunk chính >500 kB như cấu hình build hiện tại.
- `GET http://localhost:5000/`: trả `Travel Planner API running...`; MySQL local cổng 3306 kết nối được.

## Vòng 3 — Chrome/local runtime

- Trang/viewport: Chrome desktop 1920×1080, viewport hẹp chưa kiểm tra.
- Đã đăng nhập tài khoản demo local và mở `/planner/map`; form địa điểm hiển thị, chọn Đà Nẵng được.
- Khi mở date picker, Chrome automation host không còn capture được accessibility/screenshot state. Không tạo hoặc lưu chuyến thử, không bấm hai thao tác mới.
- Ranker Python và Geoapify chưa được xác minh khả dụng; luồng gọi service thật, lỗi timeout, kết quả rỗng và hai ngày trong UI ghi “chưa xác minh”.
- Kết quả kỳ vọng/thực tế trên app: màn planner tải; thao tác nút mới chưa được thực thi do blocker date-picker automation. Không tuyên bố Chrome pass các thao tác planner.

## Vòng 4 — kiểm tra Chrome trên TripDetails

- Trang/viewport: Chrome desktop, `/trip/1157`, tài khoản demo local. Trip này chỉ được dùng để đọc và chạy draft; không lưu thay đổi.
- Kết quả ban đầu: xác nhận lỗi nút demo disabled của vòng trước đã được xử lý: nút autofill xuất hiện cho Ngày 1/2, nút tối ưu toàn lịch bật. Tối ưu lịch trống trả thành công nhưng tạo trạng thái draft dirty dù không có điểm nào; autofill trả 400 “Ngày cần điền không hợp lệ” ở các ngày đã thử.
- Sửa lỗi: payload ngày được dựng từ số ngày đã lưu, ngày trên item và độ dài khoảng ngày chuyến đi; tối ưu lịch hoàn toàn trống hiện thông báo cần thêm điểm thay vì tạo draft giả. Thêm test editor xác nhận request Ngày 2 gửi đủ hai ngày và không làm mất stop hiện có.
- Kiểm thử lại: test editor xác nhận request Ngày 2 có đủ 2 ngày; focused unit test và build pass. Chrome xác nhận tối ưu lịch trống báo đúng và không để nút bỏ thay đổi/draft dirty. Autofill vẫn trả “Ngày cần điền không hợp lệ” cho ngày thử trên instance đang chạy. Cổng backend 5000 đang do tiến trình khác giữ, MySQL `127.0.0.1:3306` không truy cập được; service này không thể được khởi động lại từ workspace để xác minh payload/handler khớp với source hiện tại. Autofill thực tế và scheduling qua service thật do đó vẫn chưa pass. Trip 1157 không bị lưu/thay đổi; draft được discard.
- Responsive: viewport hẹp 433 px, trang không tràn ngang (`scrollWidth` 427 px); nút tối ưu vẫn hiển thị, không có draft dirty.
- Kiểm tra cuối: `node --test backend/tests/manualPlannerActions.test.js backend/tests/planEditorFrontend.test.js` pass 4/4; `npm run lint` pass với 15 warning hook có sẵn; `npm run build` pass (cảnh báo chunk chính >500 kB). `node --test backend/tests/*.test.js` được thử; nhiều test phụ thuộc MySQL/Gemini/API local thất bại do MySQL không chạy và service/model không khả dụng, không phải kết quả pass toàn suite.
- Model: model E5 hiện có cho `/places/rank` báo `recall@3=0.9867` trên 1,650 mẫu test; script train cần CUDA và ghi đè thư mục model hiện có. Chưa train thêm hoặc chuyển endpoint manual sang model này vì thao tác hiện dùng `/ai/rank-locations` qua ranker hiện tại và backend thực tế chưa thể xác minh. Wizard AI không đổi.

## Hạn chế còn lại

- Autofill còn blocker 400 trên backend instance hiện chạy; chưa xác minh autofill hai ngày, các trường hợp xung đột/mở cửa và kết quả ranker/service thật. Loading/error/empty được kiểm một phần; chưa thực hiện được các bài lỗi service có kiểm soát trong Chrome.
- Khi draft không có ngày bắt đầu, API có thể tính giờ trong ngày nhưng UI không ghi datetime giả; UI để trống giờ và báo cần ngày để lưu estimate.
- Giới hạn scheduler hiện tại hard cap 8 hoạt động/ngày; autofill dùng cap đó dù itinerary cũ có trường maxStops lớn hơn.

## Vòng 5 — xác minh autofill và giữ đủ điểm

- Trang/viewport: Chrome desktop, `/trip/1211`, chuyến demo local 3 ngày. Thử trên draft và bỏ draft ngay sau mỗi lượt; không lưu dữ liệu chuyến.
- Kết quả: bấm autofill Ngày 2 thành công, hiện thông báo dùng xếp hạng quy tắc do model local không sẵn sàng; itinerary có hoạt động ở đúng Ngày 2 và không có khách sạn trong các điểm được thêm. Không có giờ/route đáng tin cậy vì dữ liệu điểm xuất phát thiếu tọa độ; UI gắn cảnh báo thay vì bịa giờ. Draft đã được bỏ, UI trở lại 0 điểm dừng.
- Lỗi mới quan sát: response báo 8 điểm được thêm nhưng UI lần đầu chỉ hiện 7. Controller được sửa để ghép lại candidate mới bị scheduler loại với cờ xung đột; sau sửa Chrome xác nhận số hiển thị khớp `added` ở Ngày 2 (8 điểm).
- Kiểm thử hai ngày: chạy autofill ở Ngày 2 rồi Ngày 3. UI vẫn có “Vũng Tàu” ở cả hai ngày và Ngày 3 hiển thị 9 điểm, vượt giới hạn 8. Đây là lỗi thực tế chưa được xử lý xong; đã thêm khóa trùng tên + địa chỉ/địa phương vào service và test unit, nhưng Chrome sau thay đổi vẫn tái hiện, do vậy không đánh dấu pass.
- Draft đã được bỏ sau mỗi lượt; itinerary trở về 0 điểm dừng. Không lưu dữ liệu chuyến.
- Hạn chế môi trường: `npm run backend:dev` không khởi động được vì Prisma generator bị `EPERM` khi rename query engine; thử chạy trực tiếp xác nhận cổng 5000 đang bị tiến trình khác chiếm và MySQL `127.0.0.1:3306` không truy cập được. Không thể khởi động instance sạch để chứng minh Chrome đã nạp bản sửa khóa locality mới.

## Vòng 6 — mặc định điểm xuất phát từ điểm đầu tiên

- Yêu cầu: khi không có `startLocationPoint`, dùng điểm đầu tiên có tọa độ trong lịch trình làm điểm xuất phát cho ranker và scheduler.
- Sửa: `scheduleManualDraft` truyền điểm có tọa độ đầu tiên làm `startLocation`; scheduler dùng lại điểm đó cho ngày không có điểm lưu trú/điểm kết thúc hợp lệ. `manualDayAnchor` áp dụng cùng fallback cho ranker.
- Test: thêm case lịch không có start point, Ngày 1 có điểm đầu tiên có tọa độ, Ngày 2 cần xếp. Test xác nhận điểm Ngày 2 có giờ và không còn conflict do thiếu tọa độ điểm xuất phát. 9/9 test tập trung pass.
- Chrome desktop `/trip/1211`: autofill Ngày 2 khi không có start point, thấy giờ bắt đầu và thời gian di chuyển trên các điểm có tọa độ; không còn cảnh báo thiếu điểm xuất phát ở các điểm đó. Các điểm thiếu dữ liệu vẫn có thể báo conflict. Draft được bỏ; chuyến trở về 0 điểm dừng.

## Vòng 7 — ưu tiên nhu cầu và phân khung món chính

- Thay đổi: manual rank order được giữ thành `manualPreferenceRank`; scheduler thủ công tính điểm relevance theo vị trí trong thứ hạng với trọng số cao hơn chặng đường. Wizard không bật chế độ này.
- Phân loại: `catering.restaurant`/restaurant/quán ăn là món chính, tối đa một địa điểm cho mỗi khung sáng 07:00–09:30, trưa 11:00–14:00, tối 17:00–20:30. Cafe, coffee, trà, nước, dessert, bakery, ăn vặt không bị buộc vào các slot này. Nếu hết slot, giữ điểm và báo xung đột.
- Candidate selection dự trữ tối đa hai quán món chính có rank cao nhất trước khi lấp các suất còn lại bằng thứ hạng chung, để điểm ăn không bị loại chỉ vì top đầu là điểm tham quan.
- Chế độ relevance/meal-window chỉ bật khi `scheduleManualDraft` gọi engine; `schedulePlan` của AI wizard mặc định không bật. Test xác nhận wizard không nhận slot mới.
- Test: ưu tiên relevance hơn tuyến ngắn, giữ candidate nhà hàng khi điểm tham quan xếp đầu, hai nhà hàng vào hai slot khác nhau, cafe không bị gán slot món chính. `node --test backend/tests/aiPlannerEngine.test.js backend/tests/manualPlannerActions.test.js backend/tests/manualPlannerController.test.js` pass 41/41.
- Chrome desktop `/trip/1211`: autofill vẫn chỉ hiện các điểm đã có trong dataset của trip test, không có nhà hàng sau thay đổi. Draft được bỏ, 0 điểm dừng còn lại. Chưa xác minh được candidate reservation trên instance Chrome vì backend không thể khởi động/reload trong môi trường này; port 5000 báo đã bị chiếm nhưng không hiện owner trong namespace shell, và MySQL không truy cập được. Không đánh dấu Chrome meal inclusion là pass.

## Vòng 8 — kiểm tra lại ngày 1/ngày 2 và validation nơi lưu trú

- Trang/viewport: Chrome desktop `/trip/1211`, chuyến thử 3 ngày. Sau reload dữ liệu lưu vẫn là 0 điểm dừng; thao tác điền chỉ tạo draft, không lưu chuyến.
- Ngày 1: bấm “Tự động điền địa điểm”, draft thêm 8 điểm đúng ngày và hiện fallback xếp hạng quy tắc do model local chưa sẵn sàng. Chrome cho thấy hai điểm được phân loại món chính lại có conflict “Không còn khung giờ ăn phù hợp”; một điểm có thời lượng gợi ý 2–3 ngày bị giữ trong danh sách hoạt động ngày 1. Đây là lỗi/chất lượng kết quả còn cần xác minh sau khi khắc phục request tiếp theo.
- Ngày 2: sau khi ngày 1 có các điểm trên, bấm autofill trả lỗi “Lịch trình thủ công không hợp lệ.” và giữ ngày 2 trống. Nguyên nhân: validator giới hạn duration mọi item tối đa 1440 phút; dữ liệu điểm lưu trú nhiều đêm dùng duration 2880 phút nên bị từ chối.
- Sửa: cho phép duration lưu trú tối đa 30 ngày, còn hoạt động vẫn bị giới hạn 1440 phút. Thêm test controller xác nhận lưu trú 2880 phút hợp lệ và hoạt động 2880 phút bị từ chối.
- Kiểm tra code sau sửa: `node --test backend/tests/aiPlannerEngine.test.js backend/tests/manualPlannerActions.test.js backend/tests/manualPlannerController.test.js` pass 47/47. `frontend npm run lint` pass, 0 lỗi và 15 cảnh báo hook có sẵn. `frontend npm run build` pass, chunk chính 544.39 kB và có cảnh báo chunk lớn.
- Kiểm tra lại Chrome sau khi khởi động backend mới: reload bị chuyển tới `/login`, session trước đó không còn được nhận. Vì vậy bản sửa validator chưa được xác minh thực tế bằng thao tác ngày 2, tối ưu hoặc viewport hẹp trong phiên Chrome mới; không đánh dấu Chrome pass. Draft trước đó chưa được lưu; trip 1211 khi reload trở về 0 điểm.
- Backend dùng routing fallback Haversine do Geoapify báo `ENOTFOUND api.geoapify.com`; ranker hiển thị rõ fallback quy tắc do model local chưa sẵn sàng. Thời gian/tuyến do đó là ước tính, chưa phải route service thật.

## Vòng 9 — bảo đảm đủ ba bữa và hỗ trợ ăn khuya theo nhu cầu

- Yêu cầu: mỗi ngày có lựa chọn món chính cho sáng, trưa, tối; thêm một lựa chọn ăn khuya chỉ khi nhu cầu người dùng yêu cầu.
- Sửa: manual rank query nêu rõ nhu cầu quán món chính cho ba bữa; bộ chọn giữ tối đa ba quán món chính và bỏ quán dư, chỉ giữ lựa chọn thứ tư khi preference `nightlife` hoặc nhu cầu ghi rõ “ăn khuya/late night”. Nếu dữ liệu thiếu quán phù hợp, response nêu số quán tìm được trên tổng số còn cần, không im lặng trả lịch thiếu bữa.
- Scheduler thủ công ưu tiên đặt các món chính trong slot sáng 07:00–09:30, trưa 11:00–14:00, tối 17:00–20:30; slot ăn khuya 21:30–22:30 chỉ bật theo nhu cầu. Ngày thủ công được phép kéo dài tới 23:30 khi slot ăn khuya được bật. Scheduler AI wizard không bật các tùy chọn này.
- Test sau sửa: 50/50 pass, gồm ba slot riêng biệt, lựa chọn quán thứ tư theo nightlife, bữa khuya bị conflict nếu không yêu cầu, và giữ luồng wizard mặc định.
- Chrome: còn tab PlanTravel đang đăng nhập và lịch demo sạch (0 điểm sau reload) trong một tab mới. Chưa kiểm tra backend mới nhất vì tiến trình cổng 5000 cần restart để nạp thay đổi vòng này; sẽ xác minh trên draft, không lưu chuyến.

## Vòng 10 — xác minh Chrome sau khi nạp backend mới

- Trang/viewport: Chrome desktop 1920×1080, `/trip/1211`, tài khoản demo local. Chỉ thao tác draft; không bấm lưu.
- Autofill Ngày 1: thêm 8 điểm vào đúng ngày. UI báo “Đã xếp đủ bữa sáng, trưa và tối”. Backend test xác nhận mỗi ngày cần ba slot riêng biệt; late-night chỉ được đếm khi user yêu cầu.
- Autofill Ngày 2: thêm thêm 8 điểm. Danh sách hiện 8 điểm/ngày, 16 tổng; các địa điểm không lặp giữa hai ngày trong dữ liệu thử. Thời gian hiển thị trên từng ngày tăng theo thứ tự.
- Tối ưu toàn lịch: preview giữ đủ 16 item và các giờ đã nhập. Bấm áp dụng thành công; UI hiện “Đã tối ưu lịch trình. Các giờ đã nhập và mọi địa điểm được giữ lại.” Danh sách sau áp dụng vẫn 8+8 và theo thứ tự thời gian.
- Lỗi/giới hạn dữ liệu quan sát: một số item hiển thị cảnh báo slot ăn/nghỉ vượt hoặc giờ người dùng khóa chồng lấn; item vẫn được giữ nguyên. Đây là cảnh báo dữ liệu giờ cố định không khả thi, không phải item bị mất. Một điểm có 345 phút di chuyển cho thấy dữ liệu địa lý thử không đại diện tuyến thực tế; Geoapify trả `ENOTFOUND api.geoapify.com`, nên route dùng Haversine fallback.
- Model/ranker: Chrome hiển thị fallback xếp hạng quy tắc do model local/ranker không sẵn sàng. Ba bữa vẫn được xác nhận trong response/scheduler, nhưng lựa chọn nhà hàng chưa được xác minh với model ranker thật.
- Lỗi thao tác kiểm thử: “Bỏ thay đổi” mở JavaScript confirm; CUA bridge không điều khiển được dialog và các lệnh CDP tiếp theo timeout. Vì vậy draft 16 điểm vẫn đang hiện trong tab, reload/discard và kiểm tra dữ liệu đã lưu chưa hoàn tất; không tuyên bố dữ liệu server sạch sau vòng này. Viewport hẹp cũng chưa đo được do cùng blocker CDP.
- Kiểm tra code cuối: `node --test backend/tests/aiPlannerEngine.test.js backend/tests/manualPlannerActions.test.js backend/tests/manualPlannerController.test.js` pass 53/53 (unit/mock và service fallback; không gọi ranker live). `npm run lint` pass 0 lỗi, 15 warning hook có sẵn. `npm run build` pass; chunk index 544.39 kB có warning >500 kB.
- Kết luận vòng: chức năng autofill hai ngày và tối ưu đã chạy thực tế trên Chrome desktop với backend đang chạy; chưa thể đánh dấu toàn bộ yêu cầu “không còn lỗi” vì CUA không bỏ được draft/không kiểm viewport hẹp, route API và model ranker live không khả dụng, và dữ liệu giờ khóa có cảnh báo xung đột.

## Vòng 11 — xác nhận ranker 8002 và ứng viên nhà hàng

- Đính chính từ ảnh người dùng: AI v2 đang chạy đúng `127.0.0.1:8002`; log có `POST /places/rank HTTP/1.1 200 OK`. Không phải ranker không được gọi. Trước đó có log `ECONNREFUSED` ở một lượt khác khi service chưa sẵn sàng.
- Trên Chrome đọc được `/health`: `status=ready`, `rankerReady=true`, `device=cuda`. Chrome `/trip/1211` có các điểm món chính mới: Ngày 1 Cơm Bình Dân Cô Nguyệt 08:01, Lẩu Dê 69 11:00, Bê Thui Nóng 17:32; Ngày 2 Cơm Quán Lá 09:04. Danh sách ngày 1/2 đều 8 điểm. Chrome console không có lỗi JavaScript.
- Nguyên nhân danh sách bị thiếu quán ở lượt trước: backend lấy tối đa 100 location theo rating chung trước khi gọi ranker. Ranker chỉ xếp hạng candidate được gửi, không tự truy xuất thêm POI; do đó candidate pool có thể bị thiên về tham quan và thiếu nhà hàng.
- Sửa candidate pool thủ công: thêm truy vấn DB có điều kiện cho nhóm catering/restaurant và tên món ăn, gộp/deduplicate vào candidate pool chung trước khi gửi AI; gửi đủ score cho toàn pool để tránh rơi vào fallback score của candidate bị cắt. Không đổi wizard AI. Giữ endpoint `AI_V2_URL` mặc định `127.0.0.1:8002` như service hiện tại.
- Test sau sửa: bộ unit liên quan pass 54/54; có test đảm bảo nhà hàng vẫn vào pool khi top 100 chung đầy điểm tham quan.
- Trạng thái giờ: một số card vẫn hiện cảnh báo conflict dù đã có giờ; Ngày 1 trong dữ liệu đang hiển thị 08:01, 11:00 và 17:32 cho ba quán món chính. Cần xem lại chi tiết từng cảnh báo nếu tiếp tục yêu cầu không còn bất kỳ cảnh báo lịch nào. Dữ liệu bản nháp hiện trong Chrome vẫn báo “Thay đổi chưa được lưu”; không lưu hoặc discard vì đây là trạng thái người dùng đang kiểm thử.
- Lượt xác minh cổng 8003 trong môi trường agent bị timeout; đã dừng tiến trình thử nghiệm và khôi phục toàn bộ mặc định/docs về cổng 8002. Không thay đổi cấu hình user `.env`.
