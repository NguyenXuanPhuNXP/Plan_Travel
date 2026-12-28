# AGENTS.md — Plan_Travel

## Cấu trúc dự án

- `frontend/` chứa giao diện web React và Vite.
- `backend/` chứa API Express, Prisma và kiểm thử. Xem schema và migration trong `backend/prisma/` khi thay đổi dữ liệu MySQL.
- `backend/python_service/` chứa dịch vụ AI và thời tiết. Kiểm tra cách backend gọi dịch vụ này khi thay đổi luồng chatbot.
- `mobile/` chứa ứng dụng di động. Xem README của thư mục này khi thay đổi API dùng chung hoặc tính năng di động.

## Lệnh phát triển

Chạy các lệnh sau từ thư mục gốc theo phạm vi thay đổi.

| Lệnh | Mục đích |
| --- | --- |
| `npm run install:all` | Cài dependencies của frontend và backend theo lockfile |
| `npm run dev` | Chạy frontend |
| `npm run backend:dev` | Chạy backend ở chế độ phát triển |
| `npm test` | Chạy kiểm thử backend |
| `npm run lint` | Kiểm tra mã frontend |
| `npm run build` | Build frontend |

## Quy ước khi sửa mã

- Theo luồng từ giao diện đến API và dịch vụ liên quan trước khi thay đổi hành vi. Tái sử dụng thành phần, API và logic hiện có khi phù hợp.
- Giữ tương thích với dữ liệu đã lưu và các ứng dụng đang gọi API. Khi cần đổi cấu trúc dữ liệu, dùng migration của Prisma.
- Giữ khóa API và thông tin kết nối trong cấu hình môi trường. Tránh đưa giá trị bí mật vào mã nguồn, log và dữ liệu kiểm thử.
- Chạy các kiểm tra liên quan. Khi bàn giao, nêu kết quả và chỉ rõ luồng nào dùng API thật, luồng nào dùng mock và luồng nào chưa xác minh được.

## Quy tắc cho AI Assistant

- Hỗ trợ các chủ đề du lịch, tham quan, ăn uống, check-in, thời tiết và lịch trình. Từ chối ngắn gọn các yêu cầu ngoài phạm vi.
- Áp dụng điều kiện công khai tại backend trước khi truy xuất dữ liệu cho mô hình. Chỉ gửi các trường cần thiết. Giữ lịch trình riêng, bản nháp và dữ liệu cá nhân ngoài ngữ cảnh của mô hình, kể cả khi người dùng cung cấp ID hoặc đường dẫn.
- Tra cứu thời tiết qua API theo địa điểm và thời gian được hỏi. Khi thiếu cả địa điểm lẫn ngữ cảnh, chỉ dùng vị trí thiết bị nếu đã được cấp quyền. Nêu rõ khi API lỗi hoặc ngày được hỏi nằm ngoài phạm vi dự báo.
- Dùng dữ liệu địa điểm và kế hoạch công khai trong Bản tin để gợi ý. Xếp kế hoạch theo mức độ phù hợp, rồi theo đánh giá và tín hiệu phổ biến có sẵn. Gắn liên kết đến bản ghi khi có và nêu rõ phần dữ liệu còn thiếu.
- Khi thiếu thông tin có thể làm thay đổi kết quả, hỏi một câu ngắn về thông tin quan trọng nhất. Khi dự báo có mưa vào thời gian hoạt động ngoài trời, gợi ý phương án trong nhà cùng khu vực nếu có dữ liệu phù hợp.
- Khi người dùng chọn thêm một địa điểm vào chuyến đi, cho họ chọn ngày và xác nhận qua giao diện. Backend phải kiểm tra quyền chỉnh sửa trước khi lưu và xử lý yêu cầu gửi lặp.
