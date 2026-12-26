# Kiểm thử Mobile qua Backend QA (Clean Core)

Chạy `npm test` để thực thi toàn bộ unit & security regression test độc lập. Suite HTTP trong `tests/integration/` (`real-backend.test.mjs`, `staff-backend.test.mjs`) sử dụng trực tiếp các Clean Core API adapter hiện hành ở chế độ **chỉ đọc (read-only)**, không tạo dữ liệu đột biến lên môi trường production.

## Cấu hình

1. Sao chép `.env.qa.example` thành `.env.qa.local` (được Git ignore, tuyệt đối không commit).
2. Đặt `CASMS_MOBILE_QA_API_URL` và `CASMS_MOBILE_QA_CONFIRMED_URL` trùng khớp cùng URL API QA được phê duyệt (ví dụ `https://fcraft.io.vn/api`). Harness không đọc `EXPO_PUBLIC_API_URL`.
3. Cung cấp tài khoản QA hợp lệ cho `PASSENGER` và `STAFF` (`OPERATIONS_MANAGER`, `SHIP_MANAGER` hoặc `ACTIVITY_SERVICE_MANAGER`).

## Chạy và đọc kết quả

Chạy `npm run test:qa` (gọi `scripts/run-qa-tests.mjs` với `--import ./tests/register-typescript.mjs`).

- `BLOCKED_BY_ENVIRONMENT`: thiếu xác nhận URL, thiếu credential QA hoặc không kết nối được endpoint `/auth/me`.
- `BLOCKED_BY_BACKEND`: đăng nhập thất bại hoặc quyền đọc không khớp hợp đồng.
- `BLOCKED_BY_DATABASE`: sai fixture hoặc sai vai trò kỳ vọng.

> **Lưu ý lịch sử:** Các tệp SQL/PS1/Python trong `tests/integration/` (`bootstrap-qa.sql`, `seed-*.sql`, `qa_database.py`, `initialize-database.ps1`, `start-backend.ps1`) là tài liệu seed lịch sử tiền Clean Core; **không** thực thi các script này trên database hiện hành.
