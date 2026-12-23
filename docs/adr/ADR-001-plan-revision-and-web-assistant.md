# ADR-001: Hợp đồng lập lại kế hoạch và trợ lý web

**Status:** Accepted  
**Date:** 2026-12-05

## Context

PlanTravel đã có planner AI và route chat giữa người dùng. Đặc tả yêu cầu lập lại lịch trình có thể xem trước, áp dụng có kiểm tra phiên bản, đồng thời thêm trợ lý du lịch ở cấp ứng dụng. Mobile nằm ngoài phạm vi thay đổi của triển khai này.

## Decision

- Giữ `POST /api/suggestions/revise-plan` cho điều chỉnh cảnh báo một ngày.
- Thêm hợp đồng lập lại toàn chuyến ở lớp suggestions, trả về bản nháp chưa ghi dữ liệu. Bản nháp mang `expectedUpdatedAt`; chỉ `PUT /api/itineraries/:id/plan` mới ghi dữ liệu và phải kiểm tra giá trị này trong transaction.
- Trợ lý dùng route riêng `/api/assistant`, không tái sử dụng `/api/chat`. Context phiên chỉ giữ trong process với giới hạn ngắn; câu hỏi vẫn phải qua kiểm tra phạm vi ở backend.
- Dữ liệu cũ tiếp tục đọc được như một điểm đến; danh sách nhiều điểm đến sẽ được thêm theo khóa chuẩn hóa ở lớp DTO trước khi mở rộng schema.

## Consequences

- Web có thể hủy xem trước mà không làm thay đổi kế hoạch đã lưu.
- 409 được xử lý rõ ràng ở client và tránh ghi đè phiên khác.
- Chat bạn bè/nhóm không bị trộn với hội thoại trợ lý.
- Khi chạy nhiều backend replica, session assistant cần chuyển sang Redis; đây là việc cần xem lại trước khi scale.

