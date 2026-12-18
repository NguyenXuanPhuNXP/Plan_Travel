# Ma trận kiểm thử triển khai Frontend/Backend

| Hạng mục | Loại | Ca bắt buộc |
| --- | --- | --- |
| Lập lại kế hoạch | Unit/API | Hai trường tùy chọn để trống; giữ/loại/tương tự; yêu cầu đích danh thắng nhóm; lịch không xếp được; 409 expectedUpdatedAt |
| Gợi ý thủ công | API/UI | Mốc cuối ngày, ngày trước, điểm đến; bỏ hoạt động không tọa độ; phản hồi cũ không ghi đè truy vấn mới; chống thêm trùng |
| Rank | Unit/integration | Chuẩn hóa mẫu số 0; thiếu rating; hòa theo ID; giới hạn theo điểm đến; job tay và định kỳ dùng cùng khóa |
| Bản đồ | UI | rating null, 3, 4, 4.5, 5; popup có nhãn chữ; giữ số ghim và màu ngày |
| Trợ lý | API/UI | 5 câu mẫu; ngoài phạm vi; context tiếp nối; rate limit; thời tiết thiếu địa điểm/ngày, ngoài tầm, lỗi nguồn |

Lệnh xác minh ở gốc dự án: `npm test`, `npm run lint`, `npm run build`. Không chạy hoặc sửa bất kỳ tệp nào dưới `mobile/`.
