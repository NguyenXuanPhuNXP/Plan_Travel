# QA: Tối ưu lịch trình AI

Ngày kiểm tra: 2026-12-26

## Phạm vi và giả định

- Luồng được kiểm tra là AI Planner tại `/ai-planner`, không phải wizard lập lịch thủ công.
- Itinerary trong wizard là bản nháp phía client; endpoint tối ưu chỉ tính phương án và không ghi vào chuyến đi đã lưu. Vì vậy endpoint yêu cầu đăng nhập/role user nhưng không cần truy vấn quyền sở hữu `itineraryId`.
- Mỗi stop giữ nguyên nội dung/ghi chú. `userTimeLocked: true` được gắn khi người dùng sửa giờ trong `TimelineEditor`; các lịch cũ chưa có marker này được xem là giờ do scheduler tạo.
- Scheduler dùng `schedulePlan()` hiện có. Geoapify route estimate được dùng nếu có; khi thiếu tuyến/tọa độ, thời gian được gắn là ước tính hoặc warning, không tự tạo tọa độ/giờ mở cửa.

## Vòng 1 — triển khai và kiểm tra ban đầu

| Trang / viewport | Bước thử | Mong đợi | Thực tế | Nguyên nhân / thay đổi |
| --- | --- | --- | --- | --- |
| AI Planner, Chrome desktop | Gửi draft nhiều ngày qua optimizer service test | Xếp lại thứ tự/giờ, giữ toàn bộ stop và giờ khóa | Các ca giữ stop, giới hạn ngày, giờ khóa và thiếu tọa độ chạy qua | Thêm `POST /api/ai-v2/planner/optimize`, tái dùng `schedulePlan()` và `buildRouteEstimates()`; thêm test `aiPlannerOptimize.test.js`. |
| AI Planner preview | Tạo phương án có thay đổi thứ tự | Preview phải nói rõ item nào đổi vị trí | Lúc đầu diff chỉ hiện ngày/giờ nên đổi thứ tự đơn thuần khó nhận ra | Thêm `fromPosition`/`toPosition` vào diff và hiển thị trong preview của `PlannerWizard.jsx`. |
| AI Planner button | Bấm nhanh hai lần | Chỉ gửi một request | State disabled có thể chưa render giữa hai click | Thêm `optimizationRequestRef` làm khóa đồng bộ; spinner dùng class `animate-spin` sẵn có. |
| Backend suite | `npm test -- --test-name-pattern="optimizer"` | Chạy test optimizer | Bị chặn trước test bởi Prisma generate: Windows `EPERM` khi đổi tên `query_engine-windows.dll.node` đang được tiến trình khác giữ | Chạy trực tiếp `node --test` để kiểm tra logic; không sửa/bỏ test. |
| AI Planner, Chrome desktop, `localhost:5173` | Mở `/ai-planner` với URL draft test | Vào wizard để kiểm tra UI | Ứng dụng chuyển tới `/login`; không có session đăng nhập | Không dùng credential hay vượt auth. Chưa xác minh thao tác UI vì thiếu session. |

## Vòng 2 — kiểm tra lại sau sửa

| Trang / viewport | Bước thử | Mong đợi | Thực tế | Kết quả |
| --- | --- | --- | --- | --- |
| Backend unit tests | `node --test tests/aiPlannerOptimize.test.js tests/aiPlannerEngine.test.js tests/aiV2Planner.test.js` | Kiểm tra schedule và optimizer | 37/37 pass, gồm reorder từ điểm xuất phát, tự điền giờ, giữ giờ user khóa, đánh dấu giờ khóa bị chồng lấn, giữ điểm vượt giới hạn, validation và thiếu tọa độ | Pass. Test dùng plan fixture; không gọi model/ranker. Route estimate thật không khả dụng trong môi trường test, engine dùng Haversine estimate. |
| Frontend | `npm run lint` | Không có lint error mới | 0 error, 15 warning hook tồn tại trong repo (trong đó PlannerWizard có warning cũ ở `handleNextToStep2`) | Pass với warning đã ghi. |
| Frontend | `npm run build` | Build production thành công | Build thành công; Vite cảnh báo chunk lớn hơn 500 kB | Pass; cảnh báo bundle không liên quan thay đổi này. |
| Chrome desktop, Vite bản sửa `localhost:5174` | Tải lại `/ai-planner` sau khi chạy Vite ngoài sandbox | Mở wizard | App tải đúng bản sửa và chuyển về `/login` do không có session | Chưa xác minh nút, preview, confirm/cancel, trạng thái lỗi/rỗng hoặc console của wizard. Không sửa dữ liệu chuyến đi. |
| Chrome viewport hẹp | Mở wizard và kiểm tra layout | Nút/preview dùng được trên màn hình hẹp | Chưa tới được wizard do thiếu session | Chưa xác minh. |

## Kiểm tra toàn bộ backend

- `node --test tests/*.test.js` đã chạy nhưng suite không pass trong môi trường hiện tại. Nhiều test cần MySQL tại `127.0.0.1:3306` và Gemini/API ngoài; MySQL không kết nối được, một số mock/model-dependent test cũng thất bại. Đây là blocker môi trường của suite, không dùng kết quả này để đánh dấu toàn bộ backend pass.
- `npm test` không qua bước `prisma generate` vì lỗi file lock `EPERM` nêu ở Vòng 1.

## Kết luận

Logic optimizer và build/lint liên quan đã qua kiểm tra tự động. Chưa thể đánh dấu kiểm thử Chrome end-to-end là pass: Chrome không có session user; MySQL `127.0.0.1:3306` không kết nối được; tiến trình backend tôi thử khởi chạy không chiếm được `5000` vì cổng đã có tiến trình khác. Tôi không dừng tiến trình đó. Vì vậy chưa tạo/mở draft test để bấm nút. Không có chuyến đi thật nào được thay đổi. Cần session test cùng backend/API và MySQL dev khả dụng để xác minh tương tác wizard trên Chrome.

## Vòng 3 — lỗi người dùng báo từ `/planner`

| Trang / viewport | Bước thử | Mong đợi | Thực tế | Nguyên nhân / thay đổi / kiểm tra lại |
| --- | --- | --- | --- | --- |
| `/planner`, Chrome desktop | Tải lại tab đang báo `Maximum update depth exceeded` | Wizard mở ổn định, không lặp state update | Sau reload, wizard hiện đầy đủ; error boundary biến mất | `TimelineEditor` reset editor khi `selectedLocations` đổi, trong khi callback đồng bộ plan cũng đổi state cha. Tách effect đồng bộ plan chỉ theo `plan`; effect khởi tạo basic plan chỉ chạy khi chưa có plan/editor. Tải lại lần nữa vẫn mở wizard. Không tạo hoặc lưu itinerary. |
| `/planner`, Chrome desktop | Đọc gateway health | Xác nhận backend cổng 5000 và local AI service | `GET /api/ai-v2/health` trả `ready`, model planner/ranker `true`, base model `Qwen/Qwen2.5-0.5B-Instruct`, device `cuda` | Backend hiện kết nối được local AI v2. |
| `TimelineEditor`, code path | Theo luồng “Thêm từ danh sách gợi ý” sau khi generate plan | Còn ứng viên ngoài các điểm đã được gán; thêm đúng một điểm, không đè điểm hiện có | `generatePlan` trước đây thay toàn bộ suggestion pool bằng chính các stop đã có trong plan nên nút thường hết ứng viên | Giữ lại pool gợi ý trước generate và hợp nhất stop mới theo ID; đưa pool vào `TimelineEditor`; nút chọn ứng viên chưa được gán trên toàn itinerary, thêm vào ngày đang bấm với giờ trống để optimizer xếp lịch; gọi callback thêm location. Đã build/lint, chưa bấm trên itinerary vì Chrome chỉ có draft/trang hiện tại và không tạo dữ liệu test. |
| API `POST /api/ai-v2/planner/optimize` | Kiểm tra route trong source và test đăng ký route | Route phải mount dưới `/api/ai-v2`, cần auth user | Source đăng ký `POST /planner/optimize`; test route middleware pass | Route tồn tại trong source hiện tại. Request POST live chưa xác minh được: shell request tới `localhost:5000` timeout; không thể kết luận tiến trình đang chạy đã reload source này. Backend dev tôi chạy báo `EADDRINUSE`; đã dừng tiến trình nodemon do tôi khởi chạy, không dừng tiến trình lạ. Cần restart đúng backend process rồi thử lại request thực tế. |
| Chrome narrow viewport | Set viewport override 390×844 rồi đọc trang | Xác nhận wizard và controls không tràn | Override không đổi diện tích screenshot/AX như kỳ vọng; thấy vẫn là layout desktop | Chưa xác minh responsive hẹp. Đã reset viewport về mặc định. |

### Kết quả sau sửa ở vòng 3

- `frontend npm run lint`: 0 error, 15 warning hook sẵn có trong repo.
- `frontend npm run build`: pass; Vite còn cảnh báo chunk lớn hơn 500 kB.
- `node --test tests/aiPlannerOptimize.test.js tests/aiPlannerEngine.test.js tests/aiV2Planner.test.js`: 38/38 pass. Có test kiểm tra route auth registration; các kiểm tra route estimate dùng Haversine fallback do Geoapify không truy cập được.
- Chrome xác minh trang `/planner` desktop render sau reload và local AI health endpoint ready. Chưa kiểm tra click “Thêm từ danh sách gợi ý”, click optimizer, preview/confirm/cancel hoặc API POST bằng session test; không thay đổi chuyến đi thật.

## Vòng 4 — Chrome thực tế trên draft QA cô lập

Draft dùng tab riêng `/planner?destination=Da%20Nang&totalDays=2&startDate=2027-01-05&endDate=2027-01-06`; không bấm “Lưu kế hoạch”. Mở đầu vòng này, bấm “Tạo lịch trình” gặp Prisma `users.password_version` chưa có trong DB. Kiểm tra migration cho thấy project DB còn 4 migration cuối. Đã chạy `prisma migrate deploy` trong host: áp dụng các migration `20261223120000_profile_achievements`, `20261224120000_profile_rank_xp`, `20261225100000_explore_trending`, `20261226120000_password_recovery`; migration chỉ cập nhật schema, không cập nhật itinerary rows. Restart backend trong sandbox không nối được MySQL và Chrome trả 502; đã dừng tiến trình sandbox do tôi tạo rồi chạy backend dev ở host, sau đó Chrome tạo plan thành công.

| Trang / bước | Mong đợi | Thực tế / lỗi tái hiện | Sửa và kiểm tra lại |
| --- | --- | --- | --- |
| AI Planner, draft QA 2 ngày | Tạo lịch xong có pool gợi ý ngoài các điểm đang ở lịch | Lần đầu, nút “Thêm từ danh sách gợi ý” báo không còn điểm mới vì pool chỉ chứa stops đã có | Gọi `getSuggestions` song song với generation, hợp nhất ranked suggestions và stops. Chrome sinh plan lại; nút thêm ngày 1 thêm “Công viên Hồ Nghinh” và hiện giờ trống. |
| Thêm từ gợi ý, Chrome desktop | Một click thêm một điểm duy nhất | Lần đầu sau khi có candidate, một click tạo hai bản sao cùng tên; updater mutate mảng lồng nhau khiến React Strict Mode chạy updater hai lần | Cập nhật day/items immutable và thêm pending identity guard chống click lặp. Reload/generate lại: click một lần tăng đúng 1 điểm; click tiếp chọn địa điểm khác “Bambus-Hain mit Teich”. Click ngày 2 đang đủ 8 hoạt động bị chặn với thông báo giới hạn. |
| Tối ưu lịch trình, Chrome desktop | POST optimizer chạy, có preview; không mất stop; áp dụng hoặc hủy được | Sau restart backend host, nút chạy, preview hiện 11 thay đổi, 7 chặng có route và các chặng còn lại là ước tính; hiển thị xung đột/các điểm vượt giới hạn để người dùng xem | Áp dụng trong draft QA giữ các điểm và đánh dấu xung đột. Chạy optimizer lần nữa rồi bấm “Hủy, giữ lịch hiện tại”; preview biến mất và bản hiện tại còn nguyên. Không lưu draft. Đây là POST thật, không mock. |
| Chrome console sau generate/add/optimize | Không có lỗi runtime hoặc key trùng mới | Console ban đầu có React duplicate key warnings (`2-23427`, `2-23793`, v.v.) khi nhiều warning của một stop dùng cùng key | Thêm index vào React key của cảnh báo trong `TimelineEditor`; chạy lại optimizer và hủy preview. Sau bản sửa, dev log không phát sinh key warning mới; các entry còn đọc được đều có timestamp trước lần sửa. |
| Chrome data warnings | Xung đột dữ liệu phải được nêu rõ, không bị xem như crash | Test dùng GPS hiện tại làm điểm xuất phát và Đà Nẵng làm đích nên cảnh báo chặng 584 phút; ngày 2 có 12 hoạt động sau khi scheduler giữ các stop vượt giới hạn và đánh dấu xung đột | Giữ nguyên các warning vì đây là dữ liệu test/giới hạn thực được phát hiện, không giả vờ lịch khả thi. Preview giữ điểm để user quyết định. Đây không phải lỗi render/API. |

### Kết quả kiểm tra lại vòng 4

- Chrome desktop: tạo plan qua backend thật; `getSuggestions` lấy pool để nút thêm chạy; add một điểm mỗi lần; daily limit được chặn; optimizer POST trả preview; apply và cancel hoạt động; không lưu itinerary QA.
- Backend chạy ở host trên cổng 5000, kết nối MySQL sau khi áp dụng migration; local AI v2 health trước đó báo `ready` và planner/ranker ready.
- `frontend npm run lint`: 0 errors, 15 warnings hook trong repo.
- `frontend npm run build`: pass; còn cảnh báo chunk trên 500 kB.
- Planner tests: 38/38 pass, fixture/mock cho scheduling; Chrome optimizer dùng backend/service thật. Route estimates trong unit tests dùng Haversine fallback khi Geoapify không truy cập được; Chrome preview báo rõ có route data cho 7 chặng và estimate cho chặng còn lại.
- Chưa kiểm tra responsive 390×844: Chrome viewport override không áp dụng được trong phiên hiện tại. Cảnh báo tuyến dài và giới hạn điểm còn thấy trong draft QA là kết quả điều kiện test; các điểm vẫn được giữ và ghi rõ xung đột.
