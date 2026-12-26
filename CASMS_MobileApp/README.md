# OceVie Cruises Mobile (CASMS Clean Core)

Ứng dụng di động OceVie Cruises hỗ trợ đầy đủ **3 không gian làm việc (workspaces)** trên cùng một mã nguồn Expo / React Native (Expo SDK 58):

1. **Passenger (`/home`, `/itinerary`, `/services`, `/account`, `/passenger-qr`, `/ship-explorer`, `/select-voyage`, `/passenger-bookings`):** Hành khách xem chuyến đi, lịch trình, dịch vụ/quyền lợi, thẻ QR hành khách, bản đồ tàu 3D và hồ sơ (hỗ trợ Light/Dark Mode & chế độ đọc ngoại tuyến đã xác minh).
2. **Operations (`/operations`):** Nhân sự vận hành (`OPERATIONS_MANAGER`, `ACTIVITY_SERVICE_MANAGER`, `SHIP_MANAGER`) thực hiện check-in hành khách, điểm danh hoạt động, cấp/thu hồi khóa thiết bị POS và đối soát nguồn dữ liệu ngoại tuyến theo đúng phân quyền từng vai trò.
3. **POS Device (`/pos-device`):** Chế độ thiết bị POS xác thực độc lập bằng khóa thiết bị (`X-Pos-Device-Token`), tách biệt hoàn toàn với phiên đăng nhập người dùng, ghi nhận sử dụng dịch vụ (trực tuyến & ngoại tuyến mã hóa SQLite) và hoàn tác sự kiện sử dụng (không thực hiện thu tiền/bán lẻ). Mở ẩn từ màn hình Đăng nhập bằng cử chỉ nhân viên trên logo OceVie (nhấn giữ 1.5s hoặc chạm 5 lần).

Đăng ký tài khoản, đặt chỗ và thanh toán vé diễn ra trên Web Booking; quản trị hệ thống diễn ra trên Web Admin.

## Chạy & phát triển trên Windows

Yêu cầu Node.js 22.18+ và npm. Cài dependencies bằng `npm ci`, sao chép `.env.example` thành `.env.local` và đặt `EXPO_PUBLIC_API_URL` theo môi trường HTTPS được cấp (ví dụ `https://fcraft.io.vn/api`).

- `npm run typecheck` — kiểm tra TypeScript (`tsc --noEmit`)
- `npm run lint` — kiểm tra ESLint (`expo lint`)
- `npm test` — chạy toàn bộ unit & security regression tests
- `npm run test:qa` — chạy suite integration chỉ đọc qua API QA đã xác nhận (xem [docs/real-api-qa.md](docs/real-api-qa.md))
- `npx expo-doctor` — kiểm tra tương thích Expo SDK 58
- `node scripts/build-qa-android.mjs --check` — kiểm tra cấu hình build Android QA trên Windows

## Tài liệu

- [Clean Core Passenger API](docs/passenger-live-api.md)
- [QA qua API thật (Read-Only)](docs/real-api-qa.md)
- [Archived Legacy Staff POS Notes](docs/onboard-staff-pos.md)
