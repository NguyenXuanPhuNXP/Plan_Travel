# Danh mục địa điểm PlanTravel và OpenStreetMap tại Việt Nam

## Luồng dữ liệu

| Luồng | Tra cứu và xếp hạng | Cách giữ liên kết |
| --- | --- | --- |
| AI Assistant | Gemini phân loại rồi trích xuất khu vực, mốc và tiêu chí. Backend tra `findPublicLocations`. Với ngưỡng giá hoặc đánh giá, dùng chung bộ lọc của tìm theo mô tả. Phân giải mốc trước khi tính khoảng cách. | Kết quả và liên kết Khám phá dùng `locations.id`. Thêm vào lịch trình kiểm tra quyền và xác minh ID mới. |
| AI Planner | Điều kiện khu vực và phạm vi Việt Nam áp dụng trước khi gửi điểm ghé đến Python. Bộ lập lịch của Node giữ luật ngày, thời lượng, đi lại và ngân sách. | Chỉ các ID có trong danh mục và phù hợp khu vực được chọn làm điểm ghé mới. |
| Lập kế hoạch lại | Lấy ứng viên mới từ cùng danh mục, ưu tiên ID người dùng yêu cầu thêm và giữ các luật lịch trình. | Điểm cũ đã lưu tiếp tục dùng ID nội bộ. |
| Lập kế hoạch thủ công | Tìm thường qua `GET /locations`, tìm theo mô tả qua `POST /suggestions/places`. Mốc hoặc khu vực nêu rõ được ưu tiên. Khi thiếu phạm vi, dùng điểm trước và bán kính hiện có. | Chọn kết quả để xem tọa độ trên Leaflet. Nút Thêm dùng ID số đã được cấp khi nhập OSM. |
| Khám phá và trang chi tiết | Danh sách và mục nổi bật đọc view `public_vietnam_locations`. Trang chi tiết đọc theo ID để liên kết cũ tiếp tục mở được. | ID, ảnh và liên kết lưu hiện có được giữ. |
| Tìm trên bản đồ | Gõ tên qua `GET /locations`; tìm trong khung qua `GET /locations/map`. Khi mở một đích đã chọn, `GET /locations/resolve` ưu tiên dữ liệu nội bộ và có thể phân giải hành chính qua Geoapify. | Điểm bản đồ dùng ID nội bộ. Geoapify tiếp tục phục vụ ảnh nền và chỉ đường. |
| Business và Admin | Hồ sơ và quyền quản lý theo luồng xét duyệt hiện có. POI OSM có thể là địa điểm đích của quy trình xác minh. Admin xem nguồn, ID OSM và trạng thái phạm vi. | `businesses.location_id`, đánh giá và ảnh không đổi. |
| Tìm kiếm ngữ nghĩa | Python đọc cùng view cho truy vấn từ khóa/RAG, kiểm tra lại ứng viên embedding trước khi trả và bù bằng kết quả từ khóa. | Đổi nội dung tìm kiếm của POI do OSM quản lý sẽ đặt embedding thành SQL `NULL` để xử lý lại. |

`itineraries.start_location_id`, `itinerary_items.location_id`, `reviews.location_id`, `visit_history.location_id`, hồ sơ Business và tín hiệu xếp hạng/lưu địa điểm tiếp tục tham chiếu `locations.id`. Ảnh Admin nằm trong `image_url` và `raw_json.adminDisplay`. Bản tin mới lưu ID cùng bản chụp lịch trình. Bản chụp cũ vẫn mở và sao chép được, sử dụng tên hoạt động khi vị trí cũ nằm ngoài vùng hỗ trợ.

## Ánh xạ OSM

| Trường PlanTravel | Tag hoặc dữ liệu OSM | Ưu tiên và trường hợp thiếu |
| --- | --- | --- |
| `osm_type`, `osm_id`, `osm_version`, `osm_synced_at`, `osm_status` | Node, way hoặc relation; ID, version và trạng thái từ snapshot/diff | Khóa duy nhất là cặp loại và ID. Một node và một way có thể cùng ID số. `visible:false` ghi nhận ngừng hoạt động và giữ ID. Sự vắng mặt trong một truy vấn nhỏ không được coi là xóa. |
| `name` | `name:vi`, `name`, `name:en` | Ưu tiên theo thứ tự. Bỏ đối tượng không có tên trong feed POI. Bản ghi đã liên kết giữ tên hệ thống. |
| `latitude`, `longitude` | Node dùng tọa độ; đường dùng điểm đỉnh giữa; đa giác dùng điểm bên trong, xét cả lỗ; JSON Overpass có thể dùng `center` | Tọa độ đại diện phải nằm trong địa giới. Thiếu tọa độ hoặc không có đại diện hợp lệ chuyển sang danh sách xem xét. |
| `category`, `tags` | `amenity=restaurant/cafe/fast_food` → `catering.*`; `tourism=hotel/hostel/guest_house` → `accommodation.*`; `tourism=museum/gallery/zoo` → `entertainment.*`; `tourism=attraction/viewpoint` → `tourism.*`; `historic=*` → `heritage.historic`; `leisure=park/garden` → `leisure.park`; `natural=beach/peak` → `beach/natural.peak`; `shop=mall` → `commercial.shopping_mall` | Bộ ánh xạ đầy đủ nằm trong `osmCatalogImport.js`. `brand`, `operator`, `cuisine` và `wheelchair` dùng để mô tả hoặc tìm kiếm. Quyền quản lý chỉ phát sinh sau xét duyệt. |
| `address`, `city`, `district`, `province`, `region` | `addr:full` hoặc ghép số nhà và đường với địa danh từ `addr:city/town`, `addr:district/suburb`, `addr:province/state` | Giữ rỗng khi thiếu. Một lượt nhập nhỏ có thể bổ sung nhãn vùng cho các điểm nằm trong vùng đã đối chiếu với danh mục. Nhãn vùng không thay thế kiểm tra địa giới. |
| `description`, giờ mở cửa | `description:vi`, `description`, `opening_hours` | Trả nguyên quy ước giờ OSM khi có. Ưu tiên dữ liệu Business hoặc Admin; giờ rỗng là chưa xác minh. |
| Giá, đánh giá, ảnh, lưu yêu thích | Dữ liệu riêng PlanTravel | Không lấy phí dịch vụ từ tag giá OSM. Bản ghi mới giữ giá và điểm đánh giá ở trạng thái chưa xác minh. Không tự chọn ảnh từ liên kết OSM. |
| `osm_tags`, `raw_json`, nguồn hiển thị | Tag gốc OSM giữ trong `osm_tags`. JSON Admin và metadata nguồn cũ nằm trong `raw_json`. | API trả `plantravel`, `osm` hoặc `linked`, kèm attribution khi dùng dữ liệu OSM. |

Tự liên kết khi dữ liệu lịch sử có đúng định danh OSM gốc và chỉ một bản ghi hệ thống đã xác minh. Tên hoặc địa chỉ/danh mục trùng trong lân cận được đưa vào `osm_place_reviews` kèm ID ứng viên. Tên trùng ở hai vị trí xa nhau có thể là hai địa điểm khác nhau. Admin hoặc Business giữ các thuộc tính nghiệp vụ khi OSM đồng bộ lại. Admin chỉnh hồ sơ một POI OSM sẽ chuyển phần hiển thị sang nguồn do Admin quản lý nhưng vẫn giữ định danh và attribution OSM.

## Địa giới và vận hành

Địa giới là **geoBoundaries gbOpen VNM ADM0, VNM-ADM0-46766057**, dữ liệu đại diện năm 2016, bản dựng 02/11/2026, giấy phép CC BY 4.0. Snapshot và ID được ghim trong GeoJSON/SQL. Backend dùng kiểm tra điểm trong đa giác. MySQL cập nhật `catalog_scope` khi chèn hoặc đổi tọa độ; view chỉ trả `verified`. Có thể lọc bản ghi `outside` và `unknown` riêng để rà soát. Hiện catalog yêu cầu tọa độ cho bản ghi hiển thị trên bản đồ; dữ liệu thiếu tọa độ chưa được tự động xác nhận từ tag hành chính tự khai.

- [Metadata và nguồn địa giới](https://www.geoboundaries.org/api/current/gbOpen/VNM/ADM0/)
- [Snapshot địa giới đã ghim](https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/VNM/ADM0/geoBoundaries-VNM-ADM0.geojson)

### Migration, dry-run và nhập

1. Sao lưu database dev/test và xác nhận biến `DATABASE_URL` trỏ đúng môi trường. Thử migration trên bản sao có dữ liệu cũ trước khi mở rộng. Migration bổ sung cột, chỉ mục, view và trigger, sau đó phân loại dữ liệu có sẵn.
2. Chạy `npm run db:generate`, rồi `npm run db:migrate` trong môi trường đã chọn. Khởi động lại Node và Python để nạp client/schema mới và làm mới cache tìm kiếm.
3. Tải extract Việt Nam từ Geofabrik. Dùng Osmium tạo lát cắt nhỏ trước khi mở rộng. Tránh nạp toàn quốc vào bộ nhớ bằng cách xuất GeoJSON Sequence, có metadata đối tượng.

```text
osmium extract --strategy complete_ways --bbox WEST,SOUTH,EAST,NORTH vietnam-latest.osm.pbf -o sample.osm.pbf
osmium export -a type,id,version sample.osm.pbf -f geojsonseq -o sample.geojsonseq
npm --prefix backend run osm:import -- --file PATH_TO_SAMPLE --dry-run
npm --prefix backend run osm:import -- --file PATH_TO_SAMPLE --apply
npm --prefix backend run test:osm
```

Tác vụ dùng mặc định dry-run, in bộ đếm mỗi 1.000 đối tượng và khi hoàn tất. `review` chứa bản ghi không rõ phạm vi hoặc cần đối chiếu, `outside` là điểm ngoài vùng, `skipped` gồm tag ngoài nhóm hoặc thiếu tên. Với feed nhỏ có thể chạy một lần qua Overpass bằng `--overpass https://HOST/api/interpreter --bbox SOUTH,WEST,NORTH,EAST`, cấu hình `OSM_IMPORT_USER_AGENT` kèm thông tin liên hệ. Chọn endpoint có chính sách phù hợp. Tác vụ giới hạn 0,075° mỗi cạnh, 500 đối tượng, một yêu cầu mỗi lượt và timeout. Khi Overpass lỗi, tác vụ dừng và các luồng tìm kiếm tiếp tục đọc danh mục nội bộ. Có thể nhập JSON Overpass đã lưu bằng `--file PATH --format overpass`. Chỉ định `--region TÊN` kèm bbox nếu vùng đó đã hiện diện trong danh mục cùng ô và muốn bổ sung nhãn vùng còn thiếu.

OSM diện rộng có thể ghi bản ghi cần xem xét theo lô. Xử lý tuần tự một tác vụ nhập trên mỗi database. Sau nhập, dùng `--embed` khi chạy với Python để tạo embedding cho bản ghi mới hoặc nội dung vừa đổi; các embedding chưa tính có thể được lấp sau bằng quy trình batch hiện có. Tên, địa chỉ, danh mục, mô tả, vùng và tag thay đổi có thể làm nội dung embedding đổi. Trạng thái và timestamp đồng bộ không yêu cầu tính lại.

### Khôi phục

- Khi nguồn bổ sung lỗi, ngừng tác vụ nạp và giữ danh mục đang phục vụ. Kiểm tra snapshot/tệp đầu vào trước khi chạy lại.
- Khi cần thu hồi một POI OSM, đánh dấu `osm_status='retired'` qua feed đối tượng có `visible:false`. Lịch trình đã lưu và hồ sơ Business đã duyệt giữ liên kết. Dùng ID gốc khi đối tượng xuất hiện lại với version hợp lệ.
- Khi cần lùi phiên bản ứng dụng, giữ migration bổ sung và dữ liệu đã nhập. Chỉ phục hồi bản sao lưu dev/test sau khi xác nhận phạm vi mất dữ liệu mới. Tránh xóa hàng OSM hoặc cột OSM trong database đang có lịch trình tham chiếu.

### Nguồn dữ liệu và phát hành

- [Geofabrik Việt Nam và extract OSM](https://download.geofabrik.de/asia/vietnam.html)
- [Overpass và giới hạn dịch vụ dùng chung](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html)
- [Chính sách Nominatim công cộng](https://operations.osmfoundation.org/policies/nominatim/)
- [Hướng dẫn ghi nguồn của OSM Foundation](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines)
- [Giấy phép và ghi nguồn OpenStreetMap](https://www.openstreetmap.org/copyright)

Frontend ghi nguồn **© OpenStreetMap contributors** cho bản đồ và bản ghi liên quan. Duy trì danh mục tag/ID nguồn để truy xuất phần OSM; giữ yêu thích, đánh giá, quyền quản lý và giá Business trong bảng nghiệp vụ. Trước khi cung cấp dữ liệu kết hợp ra công chúng, rà soát nghĩa vụ ODbL về ghi nguồn, việc cung cấp bản sao hoặc phần biến đổi của cơ sở dữ liệu phái sinh và cách tách thông tin nghiệp vụ riêng.
