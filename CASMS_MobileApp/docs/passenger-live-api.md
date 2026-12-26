# Tích hợp API Passenger Mobile (Clean Core)

OceVie Mobile phục vụ hành khách sau khi đặt chỗ trên Web Booking. API base đến từ `EXPO_PUBLIC_API_URL`. Xem [README](../README.md) và [hướng dẫn QA](real-api-qa.md).

| Nhóm | Endpoint Clean Core hiện hành |
|---|---|
| Phiên & định danh | `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me` (JWT `sub` khớp `Identity.id`, `role === 'PASSENGER'`). |
| Trang chủ & chuyến đi | `GET /passenger/me/home`, `GET /passenger/me/trips`, `GET /passenger/me/trips/{bookingId}`. |
| Đặt chỗ & hồ sơ | `GET /passenger/me/bookings`, `GET /passenger/me/bookings/{bookingId}`, `GET /passenger/me/profile`, `PUT /passenger/me/profile`, `POST /auth/change-password`. |
| Thẻ hành khách QR | Cấp/thu hồi QR theo phạm vi `(bookingId, bookingPassengerId)` thông qua adapter `passenger-qr-api.ts`; xác minh trạng thái từ `GET /passenger/me/trips/{bookingId}`. |
| Bản đồ tàu 3D | `GET /passenger/me/trips/{bookingId}/ship-map` (metadata tầng/khu vực/cabin/dịch vụ) và `GET /passenger/me/trips/{bookingId}/ship-map/asset` (GLB có kiểm SHA-256 & kích thước). |

## Nguyên tắc bảo mật & ngoại tuyến

- Mọi phiên, lựa chọn chuyến đi và cache mã hóa SQLite được cô lập theo `(apiUrl, userId, signedInAt)`.
- Chế độ ngoại tuyến là **chỉ đọc** cho hành khách; đăng nhập lần đầu luôn yêu cầu internet và không bao giờ gia hạn giả hạn JWT.
- Hết hạn hoặc logout dọn phiên live và cache nhạy cảm; dữ liệu journal vận hành chưa đồng bộ (nếu có) không bao giờ bị mất.
