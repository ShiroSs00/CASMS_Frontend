# BE Handoff — Đồng Bộ Contract, Logic Nghiệp Vụ & Dữ Liệu Live (29/12/2026)

- **Nguồn gốc**: Đối chiếu 2 báo cáo kiểm thử live ngày 28/12/2026 (`WebBooking`, `WebAdmin`, `BE https://fcraft.io.vn`) trên baseline BE `origin/main` (`60e63fca`, module `be01a/src/main/java/com/casms/coreiam/`).
- **Trạng thái Frontend**: Toàn bộ chỉnh sửa đồng bộ phía FE (`CASMS_WebBooking` & `CASMS_WebAdmin`) đã hoàn tất và thiết kế **tương thích ngược (backward-compatible)** — không bị vỡ trên BE hiện tại, và sẽ tự động hiển thị đầy đủ ngay khi BE triển khai các hạng mục dưới đây.
- **Quyết định nghiệp vụ đã chốt với chủ dự án**:
  1. **Thanh toán VietQR / `UNDERPAID` (Phương án A — không nhận chuyển thiếu/chuyển bù)**: Giữ nguyên `refund_required = true` tại `BookingPaymentService.insertReconciliation(...)`. Không cần sửa BE phần này (FE đã thêm cảnh báo giữ nguyên số tiền QR tại WebBooking và làm rõ nhãn `"Cần hoàn lại khoản đã chuyển (không nhận bù)"` tại Finance).
  2. **Xác minh SĐT trên `/profile`**: Không cần thêm endpoint OTP xác minh SĐT mới tại `PassengerIdentityApi` (FE đã chuyển sang trạng thái trung tính kèm hướng dẫn rõ).

---

## Tổng Hợp 5 Thay Đổi Mã Nguồn Backend (`be01a`) Cần Thực Hiện

| # | Ưu tiên | File BE (`be01a/.../coreiam/`) | Endpoint / Hàm ảnh hưởng | Tóm tắt yêu cầu |
|---|---|---|---|---|
| **BE-01** | **P1 — Bảo mật / Biên giới khách** | `PassengerWorkspaceService.java` | `GET /api/passenger/me/trips/{bookingId}/ship-map` (`shipMap()`) | Lọc bỏ khu kỹ thuật / khu nội bộ (`TECH`, `CREW_ONLY`, `RESTRICTED`, `"không cho khách"`) khỏi danh sách `decks[].areas[]` trả cho hành khách. |
| **BE-02** | **P1 — Sai logic đếm bảo trì** | `ReportingSettlementService.java` | `GET /api/dashboards/ship-manager` (`shipManagerDashboard()`) | Thêm điều kiện `AND ends_at > ?` (`Timestamp.from(clock.now())`) khi đếm `schedMaint` để lịch bảo trì đã kết thúc không còn sinh cảnh báo `SCHEDULED_MAINTENANCE:3`. |
| **BE-03** | **P1 — Sai logic chuyến Đã hủy** | `CruisePlanningService.java` | `GET /api/cruises/{id}/readiness` (`evaluateReadiness()`) | Chuyến ở trạng thái `CANCELLED` hoặc `COMPLETED` không được trả `planningReady = true` / `approvalReady = true`. |
| **BE-04** | **P2 — Đồng bộ tìm kiếm công khai** | `CruisePlanningService.java` | `GET /api/public/cruises?q=...` (`publicCruises()`) | Mở rộng tìm kiếm từ khóa `q` theo vùng/tỉnh/alias (ví dụ gõ `"ha long"` / `"quang ninh"` khớp cảng `Tuần Châu`, `Đảo Ti Tốp`, `VNHLG`, …). |
| **BE-05** | **P2 — Bổ sung trường DTO cho Finance & Supplier** | `ReportingSettlementDtos.java`, `ReportingSettlementService.java`, `CommercialCatalog.java` | `GET /api/dashboards/finance`, `GET /api/suppliers/{id\|me}/contracts/{cid}/rates` | (a) Trả thêm `verifiedManagementCostSubtotalVnd` & `verifiedOperatingCostSubtotalVnd` khi `completeCruiseCount > 0`.<br>(b) Join `offering` để trả thêm `offering_code`, `offering_name` trong danh sách đơn giá hợp đồng. |

---

## Chi Tiết Kỹ Thuật Từng Hạng Mục (Kèm Contract & SQL/Java Gợi Ý)

### BE-01: Chặn rò rỉ khu vực kỹ thuật (`TECH`) khỏi sơ đồ tàu hành khách
- **Vấn đề thực tế trên live**: `GET /api/passenger/me/trips/{bookingId}/ship-map` đang trả `Khu kỹ thuật (không cho khách) (TECH)` trên Boong 1 xuống WebBooking.
- **File**: `be01a/src/main/java/com/casms/coreiam/PassengerWorkspaceService.java` (hàm `shipMap`, truy vấn `casms_core.ship_model_area sma`).
- **Thay đổi yêu cầu**:
  ```sql
  WHERE sma.model_version_id = ?
    AND UPPER(COALESCE(sma.area_type, '')) NOT IN ('TECH', 'TECHNICAL', 'CREW', 'CREW_ONLY', 'STAFF_ONLY', 'RESTRICTED')
    AND UPPER(COALESCE(sma.code, '')) <> 'TECH'
    AND LOWER(COALESCE(sma.name, '')) NOT LIKE '%không cho khách%'
  ```
- **Tiêu chí nghiệm thu**: API `ship-map` của `PASSENGER` không bao giờ chứa khu `area_type = TECH` hoặc khu cấm khách. (FE đã có lớp lọc phòng thủ bổ sung.)

---

### BE-02: Không đếm lịch bảo trì quá khứ (`ends_at <= now`) vào `scheduledMaintenanceCount` & `resourceBlockers`
- **Vấn đề thực tế trên live**: Role `SHIP_MANAGER` (`ship.ocv01`) thấy cảnh báo `"Có 3 lịch bảo trì đang lên lịch"` (`SCHEDULED_MAINTENANCE:3`), trong khi cả 3 lịch đều đã kết thúc trong quá khứ (`ends_at <= now`).
- **File**: `be01a/src/main/java/com/casms/coreiam/ReportingSettlementService.java` (hàm `shipManagerDashboard`).
- **Thay đổi yêu cầu**:
  ```java
  int schedMaint = countInt("""
          SELECT count(*) FROM casms_core.fleet_maintenance_block
          WHERE ship_id = ? AND status = 'SCHEDULED' AND ends_at > ?
          """, sid, Timestamp.from(clock.now()));
  ```
- **Tiêu chí nghiệm thu**: Tàu chỉ có lịch bảo trì quá khứ trả `scheduledMaintenanceCount = 0` và không chứa `SCHEDULED_MAINTENANCE:*` trong `resourceBlockers`.

---

### BE-03: Chuyến `CANCELLED` / `COMPLETED` không trả `planningReady = true` / `approvalReady = true`
- **Vấn đề thực tế trên live**: Chuyến đã hủy (`REL03F24098-CR`, `status = CANCELLED`) vẫn được `evaluateReadiness()` trả `planningReady = true, approvalReady = true`, khiến màn hình Rà soát kế hoạch hiển thị mâu thuẫn `"Đạt điều kiện gửi duyệt"`.
- **File**: `be01a/src/main/java/com/casms/coreiam/CruisePlanningService.java` (hàm `evaluateReadiness`).
- **Thay đổi yêu cầu**:
  ```java
  boolean isTerminalClosed = status == CruiseStatus.CANCELLED || status == CruiseStatus.COMPLETED;
  boolean planningReady = !isTerminalClosed && blockers.isEmpty();
  boolean approvalReady = planningReady;
  ```
- **Tiêu chí nghiệm thu**: Mọi chuyến `CANCELLED` hoặc `COMPLETED` đều trả `planningReady = false`, `approvalReady = false`, `sellable = false`, `publicDisplayEligible = false`.

---

### BE-04: Tìm kiếm công khai `GET /api/public/cruises?q=ha long` trả kết quả khớp vùng vịnh
- **Vấn đề thực tế trên live**: Gõ `"tuan chau"` trả 2 chuyến nhưng gõ `"ha long"` trả `0` chuyến vì tên cảng/điểm đến chỉ ghi `Cảng Tuần Châu` / `Đảo Ti Tốp`.
- **File**: `be01a/src/main/java/com/casms/coreiam/CruisePlanningService.java` (hàm `publicCruises` + helper `matchesRegionalPortAlias` hoặc bổ sung metadata vùng miền cho bảng `port`/`destination`).
- **Thay đổi yêu cầu**:
  - Mở rộng điều kiện `matchText` khi `normQ != null` để khớp alias vùng du lịch (hoặc cột region/metadata của `port`/`destination`):
    - `VNHLG` / `VNTCH` / `Tuần Châu` / `Ti Tốp` / `Bãi Cháy` / `Hòn Gai` / `Lan Hạ` ↔ `"ha long"`, `"vinh ha long"`, `"quang ninh"`
    - `VNCDO` / `Bến Đầm` ↔ `"con dao"`, `"ba ria"`
    - `VNNHA` / `Cầu Đá` / `Hòn Tằm` ↔ `"nha trang"`, `"khanh hoa"`
    - `VNDAD` / `Tiên Sa` ↔ `"da nang"`
    - `VNCBA` ↔ `"cat ba"`, `"hai phong"`
    - `VNPQC` / `An Thới` ↔ `"phu quoc"`, `"kien giang"`
- **Tiêu chí nghiệm thu**: `GET /api/public/cruises?q=ha+long` và `?q=Hạ+Long` trả về đủ các chuyến khởi hành từ Tuần Châu / Ti Tốp.

---

### BE-05: Bổ sung trường DTO đồng bộ cho Finance Tab 3 & Supplier Contracts

#### BE-05a: Subtotal chi phí đã xác minh trong `FinanceDashboardView`
- **Vấn đề thực tế trên live**: Khi có 20/29 chuyến đã xác minh chi phí (9 chuyến chưa xác minh), BE đã trả `completedRealizedProfitSubtotalVnd` cho lợi nhuận nhưng để `verifiedManagementCostVnd = null` và `verifiedOperatingCostVnd = null` mà không có subtotal — khiến Tab 3 `Đối tác & hợp đồng` hiển thị `"Chưa xác định"` mâu thuẫn với Tab 2.
- **Files**:
  - `be01a/src/main/java/com/casms/coreiam/ReportingSettlementDtos.java` (`FinanceDashboardView`)
  - `be01a/src/main/java/com/casms/coreiam/ReportingSettlementService.java` (`financeDashboard`)
- **Contract mới (additive, optional cho client cũ)**:
  - Thêm 2 trường vào `FinanceDashboardView`:
    - `verifiedManagementCostSubtotalVnd: Long` (`completeCruiseCount > 0 ? totalVerMgmt : null`)
    - `verifiedOperatingCostSubtotalVnd: Long` (`completeCruiseCount > 0 ? totalVerOps : null`)
- **Trạng thái FE**: `CASMS_WebAdmin/src/features/dashboard-clean-core/dashboard-api.ts` và `FinanceOverviewView.tsx` **đã hỗ trợ sẵn** 2 trường này (nếu BE có trả thì hiện `{subtotal} ₫ (20/29 chuyến đã xác minh)`, nếu chưa trả thì hiện `Chờ đủ kỳ (20/29 chuyến đã xác minh)`).

#### BE-05b: Trả kèm `offering_code` và `offering_name` trong danh sách đơn giá hợp đồng
- **Vấn đề thực tế trên live**: `GET /api/suppliers/me/contracts/{contractId}/rates` chỉ trả `offering_id`, buộc client phải tải toàn bộ danh mục offerings để map tên dịch vụ hiển thị ở cột 1 bảng đơn giá.
- **File**: `be01a/src/main/java/com/casms/coreiam/CommercialCatalog.java` (hàm `rates`, cả nhánh `planning == null` và `planning != null`).
- **Contract mới (additive)**:
  - `LEFT JOIN casms_core.offering o ON o.id = r.offering_id AND o.supplier_id = r.supplier_id` (nhánh `planning == null`; nhánh `planning != null` đã join sẵn `o`) và chọn thêm:
    `o.code AS offering_code, o.name AS offering_name`
- **Trạng thái FE**: `CASMS_WebAdmin/src/features/catalog-clean-core/catalog-api.ts`, `SupplierPortalPage.tsx`, và `SuppliersWorkspacePage.tsx` **đã đọc sẵn** `offeringCode` / `offeringName` (ưu tiên trường BE, fallback sang lookup client).

---

## Hạng Mục Vận Hành, Asset 3D & Vệ Sinh Dữ Liệu DB Live (Phối Hợp BE / Ops)

1. **Mở bán 3 chuyến live (`P0`)**:
   - `F2-CR-0233` (`OceVie Vịnh Ngọc`), `F2-CR-0234` (`OceVie Nam Hải`), `F2-CR-0235` (`OceVie Thiên Lam`) đều đã `APPROVED`, `0` blockers, đã qua `saleOpenAt` (`21/12/2026`) nhưng `sale_control = 'NOT_OPEN'`.
   - Cần `OPERATIONS_MANAGER` gọi `POST /api/cruises/{id}/sale/open` (hoặc bấm **Mở bán chuyến** trên `/ops/cruises`) để mở luồng chọn phòng, 3D Viewer & Checkout.
2. **Đóng gói lại 2 bộ ZIP 3D Model cho `ShipModelBundleImporter`**:
   - Xóa thư mục `.blend`, hợp nhất 1 file `.glb` tối ưu (`< 64 MiB`, khuyến nghị `10–25 MB`), đặt `manifest.json` tại **thư mục gốc ZIP** đúng schema `FleetDtos.Manifest`, và điền đầy đủ `canonical_interactive_zone_ids` cho `BHAYA_SOUL` (hiện đang `[]`).
3. **Vệ sinh dữ liệu QA / Seed trên DB Live**:
   - Dọn / vô hiệu hóa bản ghi test: hạng phòng `BALCONY / FPT`, `Suite-something / OCEAN_VIEW`; đối tác `Release03 Updated REL0393638` (HĐ `REL03-CTR-REL0393638`), `Thuê đồ ăn (SUP-02)`; sản phẩm/dịch vụ `QA Sunset Tea REL0393638`, `QA Lotus Tea REL0393638` (đơn vị `CUP`), `Set cơm tốt`; chuyến QA đã hủy `REL03F24098-CR`.
   - Phân công lại tài khoản demo `cruise` và `service` vào các chuyến đang hoạt động; xử lý chuyến quá hạn `F2-CR-0220` (`20/12/2026`, hiện vẫn `APPROVED`).
   - Thay văn bản seed/nội bộ lộ ra khách và vận hành: `"Gói mô phỏng nghiệp vụ; giá ước tính..."`, `"Hoạt động miễn phí do tàu tổ chức; không có payable NCC"`, `"Derived HOUSEKEEPING_CREW rental..."`, `"Estimated fuel allocation..."`, `"F1 DEMO: source locations real..."`, `"Giả định phòng lab; không phải số liệu chứng nhận"`, `"Phân công mô phỏng 1 quản lý/tàu"`.
   - Cập nhật `registration_number` (`Số đăng ký`) cho 8 tàu `OCV-01..08`.
