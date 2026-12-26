> **STATUS: ARCHIVED / SUPERSEDED (Clean Core MOB-05..MOB-10)**
>
> Tài liệu này ghi nhận thiết kế Staff POS thế hệ cũ (`/staff-pos`, header `X-POS-Session`, `/pos/sales`, `/pos/services`, `/pos/requests`) đã bị loại bỏ trong quá trình chuyển đổi sang **CASMS Clean Core**.
>
> Kiến trúc hiện hành gồm 2 không gian tách biệt:
> - **Operations (`/operations`):** xác thực Human Bearer JWT (`OPERATIONS_MANAGER`, `ACTIVITY_SERVICE_MANAGER`, `SHIP_MANAGER`), gọi `/internal/cruises/*`, `/internal/ships/*`, check-in, điểm danh và cấp/thu hồi khóa thiết bị POS.
> - **POS Device (`/pos-device`):** xác thực độc lập bằng khóa thiết bị (`X-Pos-Device-Token`), chỉ ghi nhận sử dụng dịch vụ và hoàn tác sự kiện sử dụng (không bán lẻ/thu tiền).

---

# [ARCHIVED] Staff POS Mobile (Legacy Phase A0-FE)

Điểm vào `/staff-pos` dành cho nhân viên có role phù hợp và quyền POS do Backend cấp ở phiên bản tiền Clean Core. Tài liệu được giữ nguyên trạng để phục vụ đối chiếu lịch sử kiểm toán.
