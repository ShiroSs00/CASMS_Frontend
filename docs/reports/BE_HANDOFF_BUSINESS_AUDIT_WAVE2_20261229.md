# BE Handoff Đợt 2 — Xử Lý Lỗi Nghiệp Vụ Tài Chính, Chính Sách V47, Hardening & Thiết Lập Tour/Chuyến (29/12/2026)

- **Baseline BE đã kiểm tra**: `origin/main` @ `848c1457` (sau PR #148 `BE-01..BE-05` & PR #149 `FleetModels` batch-load `latestActiveVersions`).
- **Xác nhận đợt 1**: Toàn bộ `BE-01..BE-05b` (PR #148) và PR #149 đã đạt yêu cầu và đồng bộ hoàn tất với Frontend (`CASMS_WebAdmin` & `CASMS_WebBooking`).
- **Mục tiêu đợt 2 (16 hạng mục: `BE-W2-01..10` + `BE-PLAN-01..06`)**: Khắc phục các lỗi logic nghiệp vụ tài chính, sai lệch cấu hình chuẩn hóa mô hình, hardening SQL/phạm vi khách hàng, và 6 lỗi nghiệp vụ phân hệ **Thiết lập tour / chuyến du thuyền** vừa phát hiện trong đợt audit ngày 29/12/2026. (Phía FE đã hoàn tất đồng bộ toàn bộ `FE-PLAN-01..06`, `FE-P2-01..02`, `FE-P3-01`.)

---

## Tổng Hợp 16 Hạng Mục Mã Nguồn / DB Backend (`BE-W2-01..10` & `BE-PLAN-01..06`)

| Mã | Ưu tiên | File BE (`be01a/src/main/java/com/casms/coreiam/` hoặc `db/core-migration/`) | Tóm tắt yêu cầu |
|---|---|---|---|
| **BE-W2-01** | **P1 — Sai hạch toán tiền mặt đối soát** | `ReportingSettlementService.java` (L38–46, L965–970, L1042–1044, L1264) | Tính đủ `received_amount_vnd` của các hồ sơ `UNDERPAID` và `OVERPAID` chưa xác nhận đơn vào `unallocatedReceiptsVnd` (hoặc tách thêm trường `pendingRefundCashVnd`) để tổng `matched + unallocated` khớp 100% sao kê ngân hàng. |
| **BE-W2-02** | **P1 — Thiếu quy trình chốt đối soát** | `ReportingSettlementApi.java`, `ReportingSettlementService.java` | Bổ sung endpoint `POST /api/internal/finance/reconciliations/{id}/resolve` (chỉ `FINANCE_OFFICER`) để đóng hồ sơ ngoại lệ `OPEN → RESOLVED` (ghi nhận `resolution_note`, `resolved_by`, `resolved_at`, trạng thái đã hoàn tiền). |
| **BE-W2-03** | **P1 — Lệch mã model chuẩn `V47`** | DB Live `casms_core.fleet_standard_catalog_policy` / migration mới | Đồng bộ `allowed_standard_model_codes` (hiện là `'BHAYA_SOUL,CAPELLA_CRUISE'`) khớp với mã model thật đang dùng trên live (`'BHAYA-SOUL-V1.1,CAPELLA-V1.1'`) trước khi duyệt `STANDARD_APPROVED` hoặc bật `strict_standard_provisioning`. |
| **BE-W2-04** | **P2 — Lọc sót buồng lái Capella khỏi sơ đồ khách** | `PassengerWorkspaceService.java` (`shipMap()`, L211–213) | Loại trừ thêm khu vực buồng lái tiếng Anh (`CAPELLA_ZONE_D04_BRIDGE_EXT` / `Wheelhouse`) khỏi `GET /api/passenger/me/trips/{bookingId}/ship-map`. |
| **BE-W2-05** | **P2 — Hardening SQL `BE-05b`** | `CommercialCatalog.java` (`rates()`, L149–151) | Đổi nhánh `planning == null` từ `store.page(...)` (`ORDER BY id`) sang `store.pageOrdered(..., "r.status", "r.id", ...)` đồng nhất với nhánh `planning != null`. |
| **BE-W2-06** | **P1 — Mâu thuẫn `allowedActions` & `passengerWorkspace`** | `BookingPaymentService.java` (L1111–1118), `ReportingSettlementService.java` (L2081–2113) | Sửa `loadBookingDetail` không trả `"CANCEL"` khi `payment_status = EXCEPTION`; đồng bộ `passengerWorkspace` chiếu `EXPIRED` theo `hold_expires_at <= readAt`, không trả `"PAY"/"CANCEL"` khi `EXCEPTION`, và kiểm tra `PassengerQrPolicy.activeVoyage(cst)` cho `qrAvailable`/`ISSUE_QR`. |
| **BE-W2-07** | **P2 — Webhook SePay chấp nhận `0 VND`** | `BookingPaymentService.java` (`handleSepayWebhook()`, L549) | Đổi `if (amountVnd < 0)` thành `if (amountVnd <= 0)` để giao dịch `0 VND` không tạo `UNDERPAID` làm khóa `payment_instruction` và quyền hủy đơn của khách. |
| **BE-W2-08** | **P2 — Lệch KPI đối tác khi `dateBasis = USAGE_OCCURRED`** | `ReportingSettlementService.java` (L742–775, L850–862, L1392–1399) | Đồng bộ `commFin`, `crewPayable`, `paidVnd`, và `settlements` theo cùng tập `cruiseIds` khi `dateBasis = USAGE_OCCURRED` để khớp với bảng `cruiseBreakdown`. |
| **BE-W2-09** | **P2 — Mở bán sau `sale_close_at` & đếm nhầm `openSale`** | `CruisePlanningService.java` (`setSaleControl()`, L2041–2050), `ReportingSettlementService.java` (`operationsDashboard()`, L1896) | Từ chối `setSaleControl(OPEN)` khi đã quá `sale_close_at` (hoặc `departure_at`); đổi bộ đếm `openSale` trên `operationsDashboard` sang đếm theo `"OPEN".equals(saleState)` thay vì `sale_control`. |
| **BE-W2-10** | **P2 — Hardening login brute-force & `REFUND_PENDING` readiness** | `AccountService.java` (`login()`, L78–94), `ReportingSettlementService.java` (`evaluateSettlementReadinessInternal()`, L250) | Bổ sung rate-limit / progressive lockout cho `POST /api/auth/login`; cập nhật điều kiện readiness L250 sang `pr.status IN ('OPEN', 'REFUND_PENDING')` đồng nhất với `financeSummary` L822. |
| **BE-PLAN-01** | **P1 — Duyệt dịch vụ `ONBOARD` mất `placement_id` gây lỗi POS 422** | `CruisePlanningService.java` (`evaluateReadiness()`, L2720–2839) | Chặn `submit`/`approve` khi `cruise_offering` loại `ONBOARD` có `placement_id IS NULL`, `offering_placement.status <> 'ACTIVE'`, `offering_placement.ship_id <> cruise.ship_id`, hoặc `ship_area.status <> 'ACTIVE'` (đặc biệt sau `replaceShip`). |
| **BE-PLAN-02** | **P1 — `commitItineraryChange()` bỏ lọt blocker vật lý & thiếu kiểm tra trùng lịch tàu** | `ItineraryService.java` (`commitItineraryChange()` L1149–1156, `evaluateItineraryCandidate()` L2346–2630) | Bổ sung truy vấn `RESOURCE_TIME_CONFLICT` vào `evaluateItineraryCandidate()`; đưa `SHIP_MAINTENANCE_CONFLICT`, `LEG_MAX_SPEED_EXCEEDED`, `ROUTE_NOT_APPLICABLE`, `TOUR_LOCATION_MISMATCH`, `ROUTE_DISTANCE_UNVERIFIED`, `SHIP_MAX_SPEED_UNVERIFIED` vào danh sách chặn của `commitItineraryChange()`. |
| **BE-PLAN-03** | **P1 — Không validate `legs[]` trên template version & bỏ quên `standard_regulation_ids`** | `ItineraryService.java` (`createTemplateVersion()` L380–395, `materializeForNewCruise()` L850–930), `CruisePlanningService.java` (L676–685) | Validate `legs[]` (`CONFIRMED`, liền kề, đúng cặp cảng) và `standardRegulationIds[]` khi tạo phiên bản khung chuyến; copy toàn bộ quy định `ACTIVE` trong `tv.standardRegulationIds()` vào `cruise_regulation` khi khởi tạo chuyến. |
| **BE-PLAN-04** | **P2 — Trigger `guard_offering_window_shore_integrity()` bỏ qua `co.placement_id`** | Migration mới cập nhật `casms_core.guard_offering_window_shore_integrity()` (từ `B40__casms_core_baseline.sql`) | Ưu tiên đọc `destination.port_id` từ `co.placement_id` khi `NOT NULL`; chỉ fallback khi `NULL` kèm điều kiện `op.status = 'ACTIVE'`, tránh chặn nhầm tour có nhiều điểm cung ứng. |
| **BE-PLAN-05** | **P2 — Tự cấp phát `offering_window.seq` & hoàn thiện readiness `SHIP_INCLUDED` / `PACKAGE_CAPACITY`** | `CruisePlanningService.java` (`addOfferingWindow()` L1363–1384, `evaluateReadiness()` L2759–2838 & L2891–2897) | Hỗ trợ tự tính `coalesce(max(seq), 0) + 1` khi `body.seq() == null`; kiểm tra `OFFERING_WINDOWS_REQUIRED` cho cả `SHIP_INCLUDED` ở chế độ `SCHEDULED_WINDOWS`; kiểm tra sức chứa dịch vụ trong gói so với `min_occupancy` thấp nhất ở nhóm `PACKAGE_CAPACITY`. |
| **BE-PLAN-06** | **P2/P3 — `computeShipReplacementPreview()` bỏ sót tốc độ tối đa tàu mới & lộ path API thô** | `CruisePlanningService.java` (`computeShipReplacementPreview()`, L3133 & L3162–3180) | Chạy lại kiểm tra khả thi chặng (`evaluateLeg` / `max_speed_knots` của tàu thay thế) trong preview thay tàu; loại bỏ chuỗi đường dẫn kỹ thuật `"via PATCH /api/cruises/..."` / `"via PUT /api/cruises/..."` khỏi `requiredActions`. |

---

## Chi Tiết Kỹ Thuật Từng Hạng Mục

### BE-W2-01: Khắc phục thất thoát tiền mặt thực nhận trên `UNDERPAID` và `OVERPAID` trong Dashboard Tài chính
- **Nguyên nhân gốc đã xác minh trong mã nguồn**:
  - Tại `BookingPaymentService.java` (Case E, L666–679), hệ thống áp dụng nguyên tắc *exact VND amount only* (không nhận chuyển thiếu/chuyển bù, không tự động xác nhận đơn chuyển thừa): khi `amountVnd != expectedVnd`, BE ghi `payment_reconciliation` (`UNDERPAID` hoặc `OVERPAID`, `refund_required = true`), đặt `booking.payment_status = 'EXCEPTION'`, **KHÔNG** xác nhận đơn và **KHÔNG** ghi vào `verified_bank_transaction` (`matchedReceiptsVnd = 0`).
  - Tuy nhiên tại `ReportingSettlementService.java` (L38–46, L1042–1044, L1264):
    ```sql
    CASE
      WHEN pr.exception_type = 'OVERPAID'
        THEN greatest(pr.received_amount_vnd - coalesce(pr.expected_amount_vnd, 0), 0)
      WHEN pr.exception_type IN ('UNMATCHED', 'LATE_AFTER_EXPIRY', 'BOOKING_CANCELLED', 'DUPLICATE_PAYMENT', 'CRUISE_CANCELLED_PAID')
        THEN pr.received_amount_vnd
      ELSE 0
    END
    ```
  - Hệ quả kế toán:
    1. Với **`UNDERPAID`** (ví dụ khách chuyển `5.350.000 ₫` trên đơn `5.450.000 ₫`): `matchedReceiptsVnd = 0`, `unallocatedReceiptsVnd = 0` (`ELSE 0`), còn `underpaidAmountVnd` chỉ ghi phần thiếu `100.000 ₫` → toàn bộ **`5.350.000 ₫`** tiền thật đang nằm trong tài khoản ngân hàng chờ hoàn **biến mất** khỏi cả 2 chỉ số dòng tiền.
    2. Với **`OVERPAID`** (ví dụ khách chuyển `5.500.000 ₫` trên đơn `5.000.000 ₫`, đơn **không** được xác nhận): `matchedReceiptsVnd = 0`, `unallocatedReceiptsVnd` chỉ cộng `500.000 ₫` (phần vượt) → **`5.000.000 ₫`** tiền gốc đang nằm trong ngân hàng cũng **biến mất**.
- **Hướng sửa đề xuất (bảo toàn đối soát sao kê)**:
  - Trong `RECON_UNALLOCATED_CONTRIBUTION_SQL` (và `getReconciliationDetail` + `listFinanceReconciliations` nhánh `unallocatedReceiptsVnd`):
    - Khi booking chưa có `verified_bank_transaction` (tức toàn bộ trường hợp Case E hiện hành), đóng góp vào `unallocatedReceiptsVnd` của cả **`UNDERPAID`** và **`OVERPAID`** là toàn bộ **`pr.received_amount_vnd`** (chỉ tính `received - expected` cho `OVERPAID` nếu tồn tại `verified_bank_transaction` đã khớp phần `expected`).
    - Giữ nguyên `overpaymentExcessVnd` (`received - expected`) và `underpaidAmountVnd` (`expected - received`) làm chỉ số theo dõi chênh lệch riêng.
- **Tiêu chí nghiệm thu**: Với mọi giao dịch ngân hàng hợp lệ (`transferType = 'in'`), tổng `matchedReceiptsVnd + unallocatedReceiptsVnd` phải bằng đúng tổng tiền thực nhận trên tài khoản ngân hàng (không bỏ sót tiền chờ hoàn của `UNDERPAID`/`OVERPAID`).

---

### BE-W2-02: Bổ sung endpoint chốt hồ sơ đối soát (`OPEN → RESOLVED`) cho `FINANCE_OFFICER`
- **Vấn đề thực tế**: Hiện `BookingApi` và `ReportingSettlementApi` chỉ có endpoint đọc (`GET /api/internal/finance/reconciliations`, `GET /api/internal/finance/reconciliations/{id}`), chưa có thao tác cập nhật trạng thái hồ sơ đối soát sau khi kế toán hoàn tiền hoặc đối chiếu xong. Do `BookingPaymentService.cancelBooking` chặn hủy đơn `payment_status = 'EXCEPTION'` (`PAYMENT_EXCEPTION_REQUIRES_RECONCILIATION`), các bản ghi ngoại lệ bị treo mãi ở trạng thái `OPEN`.
- **Contract đề xuất**:
  - `POST /api/internal/finance/reconciliations/{id}/resolve`
  - Quyền: `FINANCE_OFFICER` (có thể cho `OPERATIONS_MANAGER` chỉ đọc, không chốt tiền).
  - Request body: `{ "resolutionNote": "<bắt buộc, 1..2000 ký tự>", "refundExecuted": true|false, "refundReference": "<tùy chọn>" }`
  - Quy tắc nghiệp vụ:
    - Khóa dòng `payment_reconciliation FOR UPDATE`; chỉ cho phép chuyển khi `status = 'OPEN'` (đã `RESOLVED` trả `409 RECONCILIATION_ALREADY_RESOLVED`).
    - Nếu `refund_required = true`, yêu cầu xác nhận hoàn tiền (`refundExecuted = true` hoặc ghi chú tham chiếu giao dịch hoàn).
    - Cập nhật `status = 'RESOLVED'`, `resolution_note`, `resolved_by = actor.id()`, `resolved_at = clock.now()`.
    - Ghi audit log đầy đủ, không sửa lịch sử `payment_provider_event` (append-only).

---

### BE-W2-03: Đồng bộ `fleet_standard_catalog_policy` cho 2 model 3D thật trên Live
- **Vấn đề thực tế**: Migration `V47__fleet_standard_01_cabin_profiles_and_ship_bindings.sql` (L74–80) khởi tạo `allowed_standard_model_codes = 'BHAYA_SOUL,CAPELLA_CRUISE'`, trong khi 2 model mới import lên live mang mã `BHAYA-SOUL-V1.1` và `CAPELLA-V1.1`. Khi gọi `POST /api/ship-models/{id}/versions/{versionId}/standard-eligibility` với `STANDARD_APPROVED`, hàm `set_model_version_standard_eligibility` sẽ từ chối `409 MODEL_NOT_IN_STANDARD_CATALOG`.
- **Yêu cầu**: Cập nhật `allowed_standard_model_codes` trên DB live/migration để bao gồm đúng mã thực tế (`BHAYA_SOUL,CAPELLA_CRUISE,BHAYA-SOUL-V1.1,CAPELLA-V1.1` hoặc thống nhất 1 quy ước mã chuẩn).
- **Trạng thái FE**: `CASMS_WebAdmin/src/features/fleet-clean-core/fleet-api.ts` đã hỗ trợ đầy đủ cả 4 giá trị `STANDARD_APPROVED`, `STANDARD_DRAFT`, `LEGACY_ALLOWED`, `LEGACY_RESTRICTED`.

---

### BE-W2-04: Chặn khu vực buồng lái (`BRIDGE_EXT` / `Wheelhouse`) trong `PassengerWorkspaceService.shipMap()`
- **File**: `be01a/src/main/java/com/casms/coreiam/PassengerWorkspaceService.java` (L211–213).
- **Thay đổi bổ sung**:
  ```sql
  AND UPPER(COALESCE(sma.code, '')) NOT LIKE '%BRIDGE%'
  AND LOWER(COALESCE(sma.name, '')) NOT LIKE '%wheelhouse%'
  ```
- **Lưu ý**: WebBooking FE đã có lớp lọc phòng thủ tại `isPassengerVisibleShipArea`, nhưng cần chặn ngay tại SQL BE để đảm bảo biên giới dữ liệu hành khách.

---

### BE-W2-05: Hardening `ORDER BY r.id` trong `CommercialCatalog.rates()`
- **File**: `be01a/src/main/java/com/casms/coreiam/CommercialCatalog.java` (L149–151, nhánh `planning == null`).
- **Thay đổi**:
  ```java
  return store.pageOrdered(fields, fromSql, "r.supplier_id = ? AND r.contract_id = ?",
          "r.status", "r.id", filters, time.today(), tenant, contract);
  ```
  (Tránh phụ thuộc ngầm vào quy tắc output-column `ORDER BY id` khi `contract_offering r` join với `offering o`.)

---

### BE-W2-06: Đồng bộ hợp đồng `allowedActions` (khi `payment_status = EXCEPTION`) & `GET /api/passenger/workspace`
- **Vị trí xác minh trên `origin/main`**:
  - `BookingPaymentService.java` L1111–1118 (`loadBookingDetail`):
    ```java
    if (bStatus == BookingStatus.PENDING_PAYMENT) {
        allowedActions = pi == null ? List.of("CANCEL") : List.of("PAY", "CANCEL");
    }
    ```
    Khi booking có `booking_status = PENDING_PAYMENT` nhưng `payment_status = EXCEPTION` (hoặc `REFUND_REQUIRED`), `pi` bị set `null` ở L1090, nên nhánh trên trả **`allowedActions = ["CANCEL"]`** — nhưng `cancelBooking()` (L469–471) lại từ chối cứng bằng `409 PAYMENT_EXCEPTION_REQUIRES_RECONCILIATION`.
  - `ReportingSettlementService.java` L2081–2113 (`passengerWorkspace`):
    1. Không chiếu đơn `PENDING_PAYMENT` quá hạn `hold_expires_at <= readAt` sang `EXPIRED` (khác với `BookingPaymentService.listMyBookings` L393–394 và `loadBookingDetail` L1084–1086).
    2. Vẫn trả `actions = ["PAY", "CANCEL"]` cho mọi đơn `PENDING_PAYMENT` kể cả khi `payment_status = EXCEPTION` hoặc quá hạn hold.
    3. `qrAvail = "CONFIRMED".equals(bst) && "PAID".equals(pst)` (L2103) bỏ sót `PassengerQrPolicy.activeVoyage(cst)` → trả `qrAvailable = true` và `"ISSUE_QR"` cả khi chuyến đã `COMPLETED` hoặc `CANCELLED` (mâu thuẫn với `loadBookingDetail` L1109 và `issuePassengerQr` L165).
- **Hướng sửa**:
  - `BookingPaymentService.loadBookingDetail`: khi `bStatus == BookingStatus.PENDING_PAYMENT`, nếu `pStatus != PaymentStatus.UNPAID` thì `allowedActions = List.of()`.
  - `ReportingSettlementService.passengerWorkspace`: dùng cùng biểu thức `CASE WHEN b.booking_status = 'PENDING_PAYMENT' AND b.hold_expires_at <= ? THEN 'EXPIRED' ELSE b.booking_status END` (cả ở `WHERE` filter và projection), loại `"PAY"`/`"CANCEL"` khi `pst != UNPAID`, và kiểm tra `PassengerQrPolicy.activeVoyage(cst)` trước khi bật `qrAvail` / `"ISSUE_QR"`.
- **Tiêu chí nghiệm thu**: Unit/integration test xác nhận (1) đơn `PENDING_PAYMENT + EXCEPTION` trả `allowedActions = []` ở cả `GET /api/bookings/{id}` lẫn `GET /api/passenger/workspace`; (2) đơn quá hạn hold trước khi cron chạy trả `bookingStatus = EXPIRED`, `allowedActions = []`; (3) đơn `CONFIRMED + PAID` trên chuyến `COMPLETED` trả `qrAvailable = false`, không có `"ISSUE_QR"`.

---

### BE-W2-07: Từ chối webhook SePay có `transferAmount = 0 VND`
- **Vị trí xác minh trên `origin/main`**: `BookingPaymentService.java` L549 (`handleSepayWebhook`).
- **Vấn đề**: Hiện chỉ kiểm tra `if (amountVnd < 0) throw error(BAD_REQUEST);`. Một webhook `transferType = "in"` với `transferAmount = 0` và mã tham chiếu hợp lệ sẽ đi vào Case E (`0 != expectedVnd`), tạo đối soát `UNDERPAID` `0 VND` (`refund_required = true`), đẩy `booking.payment_status = 'EXCEPTION'`, khóa `payment_instruction` và chặn quyền hủy đơn của khách.
- **Hướng sửa**: Đổi thành `if (amountVnd <= 0) throw error(BAD_REQUEST);` (hoặc áp dụng cho mọi giao dịch `transferType = "in"` nếu cần giữ khả năng nhận bản ghi `out` khác).
- **Tiêu chí nghiệm thu**: Webhook `transferAmount = 0` trả `400 Bad Request`, không tạo `payment_provider_event`/`payment_reconciliation` và không làm thay đổi trạng thái đơn.

---

### BE-W2-08: Đồng bộ KPI tài chính đối tác với `cruiseBreakdown` khi `dateBasis = USAGE_OCCURRED`
- **Vị trí xác minh trên `origin/main`**: `ReportingSettlementService.java` L742–775, L850–862 (`computeSupplierDetailedDashboard`), L1392–1399 (`supplierFinancialStatement`).
- **Vấn đề**: Khi `dateBasis = USAGE_OCCURRED`, danh sách `cruiseRows`, `distinctEligible`, `distinctServed`, `productBreakdown` và `cruiseBreakdown` đều lọc theo thời điểm sử dụng thực tế `sue.occurred_at`/`aa.occurred_at` trong `[fromTs, toTs)`. Tuy nhiên 3 truy vấn tổng tiền đầu trang (`commFin` L742, `crewPayable` L757, `paidVnd` L767) và danh sách `settlements` (L1392) vẫn lọc cứng theo `c.departure_at`. Nếu chuyến khởi hành ngày 31/12 nhưng phát sinh sử dụng dịch vụ ngày 01/01, báo cáo tháng 1 có `cruiseBreakdown` dương tiền nhưng KPI tổng `commercialPayableVnd` / `totalPayableVnd` lại bằng `0 VND`.
- **Hướng sửa**: Khi `usageBasis == true`, tổng hợp `commFin`, `crewPayable`, `paidVnd`, và `settlements` theo chính tập `cruiseIds` (hoặc trả `0` / rỗng khi `cruiseIds.isEmpty()`), bảo đảm tổng KPI luôn khớp 100% với `sum(cruiseBreakdown)`.
- **Tiêu chí nghiệm thu**: Integration test với 1 chuyến khởi hành ngày D-1 có sử dụng dịch vụ vào ngày D, truy vấn `dateBasis=USAGE_OCCURRED&from=D&to=D` cho thấy `commercialPayableVnd == sum(cruiseBreakdown.supplierPayableVnd)`.

---

### BE-W2-09: Chặn `setSaleControl(OPEN)` sau khi `sale_close_at` đã qua & sửa bộ đếm `openSale`
- **Vị trí xác minh trên `origin/main`**: `CruisePlanningService.java` L2041–2050 (`setSaleControl`) & `ReportingSettlementService.java` L1896 (`operationsDashboard`).
- **Vấn đề**:
  - `setSaleControl(..., SaleControl.OPEN)` chỉ kiểm tra `status == APPROVED` và `evaluateReadiness(cruise).approvalReady()`, không kiểm tra `clock.now().isAfter(saleCloseAt)`. OPS có thể mở `sale_control = 'OPEN'` trên chuyến đã qua hạn đóng bán.
  - Trên `operationsDashboard` (L1896), bộ đếm `openSale` kiểm tra `if ("OPEN".equals(sc))` (theo cột `sale_control`) thay vì `"OPEN".equals(saleState)` (trạng thái bán thực tế sau khi xét `sale_open_at`/`sale_close_at` và `status == APPROVED`), khiến số chuyến đang mở bán bị cộng dư.
- **Hướng sửa**:
  - Trong `setSaleControl`: khi `control == SaleControl.OPEN`, từ chối (`409` hoặc `422`) nếu `clock.now().isAfter(instant(cruise, "sale_close_at"))` hoặc `!clock.now().isBefore(instant(cruise, "departure_at"))`.
  - Trong `operationsDashboard` (L1896): đổi sang `if ("OPEN".equals(saleState))` (chỉ đếm các chuyến thực sự đang ở trạng thái mở bán hiệu lực).

---

### BE-W2-10: Bổ sung rate-limit đăng nhập (`POST /api/auth/login`) & chặn `REFUND_PENDING` khi chốt quyết toán
- **Vị trí xác minh trên `origin/main`**:
  - `AccountService.java` L78–94 (`login`): đã có timing-safe `dummyHash` và kiểm tra 72-byte BCrypt, nhưng chưa có cơ chế giới hạn tần suất / khóa tạm khi nhập sai mật khẩu liên tiếp (khác với luồng OTP ở `PassengerIdentityService` đã có rate-limit theo đích và nguồn + khóa sau 5 lần sai). Đề xuất bổ sung rate-limit/backoff theo `(username, clientIp)` (hoặc tầng gateway/filter) trước khi mở public production, đặc biệt bảo vệ các tài khoản nội bộ (`ADMIN`, `FINANCE_OFFICER`, `OPERATIONS_MANAGER`).
  - `ReportingSettlementService.java` L250 (`evaluateSettlementReadinessInternal`): hiện chỉ kiểm tra `pr.status = 'OPEN'`. Khi triển khai `BE-W2-02` có trạng thái trung gian `REFUND_PENDING`, cần đổi thành `pr.status IN ('OPEN', 'REFUND_PENDING')` để đồng nhất với `BookingPaymentService.financeSummary` (L822) và không cho chốt quyết toán khi khoản hoàn tiền chưa hoàn tất.

---

## Phần Bổ Sung — 6 Hạng Mục Nghiệp Vụ Thiết Lập Tour & Chuyến Du Thuyền (`BE-PLAN-01` → `BE-PLAN-06`)

*(Phát hiện trong đợt audit chuyên sâu luồng Thiết lập tour/chuyến ngày 29/12/2026 trên `origin/main` @ `848c1457`. Phía FE `CASMS_WebAdmin` đã hoàn tất đồng bộ `FE-PLAN-01..06`.)*

### BE-PLAN-01: Chặn gửi duyệt & phê duyệt khi dịch vụ `ONBOARD` bị `placement_id = NULL` hoặc khu vực không hợp lệ
- **Vị trí xác minh trên `origin/main`**:
  - `CruisePlanningService.java` L813–817 (`replaceShip`): khi thay tàu, BE đặt `placement_id = NULL` cho các dịch vụ gắn tàu cũ; `addOffering` (L1182) cũng cho phép `placementId == null` với dịch vụ `ONBOARD`.
  - `CruisePlanningService.java` L2720–2839 (`evaluateReadiness`): chỉ kiểm tra `offering_window` và trạng thái hợp đồng/biểu giá, **chưa kiểm tra** `placement_id IS NULL`, `offering_placement.status = 'ACTIVE'`, `offering_placement.ship_id = cruise.ship_id`, và `ship_area.status = 'ACTIVE'` cho dịch vụ `ONBOARD` (kể cả `FULL_VOYAGE` không có window).
  - Hệ quả tại `approve()` (L1897–1912): `ship_area_id_snapshot` bị đóng băng thành `NULL` → khi chuyến chạy, `TripOperationsService.executeServiceUsage` fail-closed `422` cho toàn bộ lượt phục vụ POS của dịch vụ đó và khách trên WebBooking mất thông tin khu vực trên tàu.
- **Hướng sửa**: Trong `evaluateReadiness()` (khi `!approvedSnap`), truy vấn toàn bộ `cruise_offering` có `o.location_type = 'ONBOARD'`; nếu `co.placement_id IS NULL`, `op.status <> 'ACTIVE'`, `op.ship_id <> cruise.ship_id`, hoặc `sa.status <> 'ACTIVE'` thì thêm `BLOCKER` (`ONBOARD_PLACEMENT_REQUIRED` / `ONBOARD_PLACEMENT_INVALID`) trong nhóm `ACTIVITY_AND_SERVICE` để chặn `submit`/`approve`.
- **Tiêu chí nghiệm thu**: Sau khi gọi `replaceShip` làm mất `placement_id` của dịch vụ `ONBOARD`, `readiness.planningReady == false` với mã blocker rõ ràng; sau khi `PATCH /api/cruises/{id}/offerings/{coId}` gắn `placementId` hợp lệ thuộc tàu mới thì `planningReady` trở lại `true` và `approve()` đóng băng đủ `ship_area_id_snapshot`.

---

### BE-PLAN-02: Khóa đủ blocker vật lý trong `commitItineraryChange()` & bổ sung kiểm tra `RESOURCE_TIME_CONFLICT` trong `evaluateItineraryCandidate()`
- **Vị trí xác minh trên `origin/main`**: `ItineraryService.java` L1149–1156 (`commitItineraryChange`) và L2346–2630 (`evaluateItineraryCandidate`).
- **Vấn đề**:
  1. `commitItineraryChange()` dùng allowlist `List.of(...)` gồm 8 mã lỗi, **bỏ lọt** các `BLOCKER` vật lý/cấu trúc mà `evaluateItineraryCandidate()` đã phát hiện: `SHIP_MAINTENANCE_CONFLICT`, `LEG_MAX_SPEED_EXCEEDED`, `ROUTE_NOT_APPLICABLE`, `TOUR_LOCATION_MISMATCH`, `ROUTE_DISTANCE_UNVERIFIED`, `SHIP_MAX_SPEED_UNVERIFIED`.
  2. `evaluateItineraryCandidate()` không hề truy vấn bảng `casms_core.cruise` để kiểm tra trùng lịch tàu với các chuyến đã cam kết khác (`PENDING_APPROVAL` / `APPROVED` / `IN_PROGRESS`), dù `commitItineraryChange()` L1154 có nhắc mã `RESOURCE_TIME_CONFLICT`. Do đó khi sửa giờ điểm dừng làm kéo dài chuyến đè lên chuyến khác của cùng tàu, cả Preview lẫn Commit đều trả `FEASIBLE`.
- **Hướng sửa**:
  - Thêm truy vấn kiểm tra trùng lịch chuyến khác của cùng tàu (`RESOURCE_TIME_CONFLICT`) vào `evaluateItineraryCandidate()`.
  - Đưa `SHIP_MAINTENANCE_CONFLICT`, `LEG_MAX_SPEED_EXCEEDED`, `ROUTE_NOT_APPLICABLE`, `TOUR_LOCATION_MISMATCH`, `ROUTE_DISTANCE_UNVERIFIED`, `SHIP_MAX_SPEED_UNVERIFIED` vào tập blocker bắt buộc chặn (`422`) tại `commitItineraryChange()`.
- **Tiêu chí nghiệm thu**: (1) `POST /api/cruises/{id}/itinerary/preview` và `PUT /api/cruises/{id}/itinerary` trả `BLOCKED` / `422` khi thời gian mới trùng lịch chuyến khác hoặc trùng lịch bảo trì tàu hoặc vượt `max_speed_knots` của tàu; (2) remap khung tour sang điểm dừng khác cảng bị chặn `422 TOUR_LOCATION_MISMATCH` ngay tại tầng service.

---

### BE-PLAN-03: Validate `legs[]` / `standardRegulationIds[]` khi tạo phiên bản khung chuyến & copy quy định chuẩn khi khởi tạo chuyến
- **Vị trí xác minh trên `origin/main`**:
  - `ItineraryService.java` L380–395 (`createTemplateVersion`): lưu thẳng `body.legs()` và `body.standardRegulationIds()` mà không kiểm tra `fromStopSeq`/`toStopSeq` liền kề, `routeLegVersionId` tồn tại + `CONFIRMED` + đúng cặp `origin_port_id → destination_port_id`, và `standardRegulationIds` tồn tại + `ACTIVE`.
  - `CruisePlanningService.java` L676–685 (`createCruise`) & `ItineraryService.java` L850–930 (`materializeForNewCruise`): chỉ tự chèn các quy định `scope_kind = 'COMMON'` vào `casms_core.cruise_regulation`; toàn bộ `standard_regulation_ids` gắn trên `cruise_template_version` (ví dụ quy định đặc thù theo tuyến `ROUTE_SPECIFIC`) **không bao giờ được copy** sang `cruise_regulation`.
- **Hướng sửa**:
  - Trong `createTemplateVersion()`: validate từng phần tử `legs[]` (`toStopSeq == fromStopSeq + 1`, `routeLegVersionId` nếu có phải là `CONFIRMED` và khớp đúng cặp cảng) và validate mọi UUID trong `standardRegulationIds` đều là quy định `ACTIVE`.
  - Trong `materializeForNewCruise()`: chèn thêm các quy định `ACTIVE` trong `tv.standardRegulationIds()` vào `casms_core.cruise_regulation` (`ON CONFLICT DO NOTHING`).
- **Tiêu chí nghiệm thu**: (1) Tạo phiên bản khung chuyến với chặng sai chiều hoặc `RETIRED` trả `400`/`422`; (2) Khởi tạo chuyến từ phiên bản có gắn quy định `ROUTE_SPECIFIC` sẽ thấy đầy đủ cả quy định `COMMON` lẫn `ROUTE_SPECIFIC` trong `GET /api/cruises/{id}/regulations` và `publicCruiseDetail`.

---

### BE-PLAN-04: Sửa DB trigger `guard_offering_window_shore_integrity()` ưu tiên `cruise_offering.placement_id`
- **Vị trí xác minh trên `origin/main`**: `B40__casms_core_baseline.sql` — hàm `casms_core.guard_offering_window_shore_integrity()`.
- **Vấn đề**: Java (`ItineraryService.java` L1803–1818) đã ưu tiên `co.placement_id` theo quy tắc `R05`, nhưng DB trigger vẫn chạy `SELECT d.port_id ... FROM offering_placement op JOIN destination d ... WHERE op.offering_id = v_offering_id AND op.destination_id IS NOT NULL LIMIT 1` (không lọc `op.status = 'ACTIVE'`, không theo `co.placement_id`). Khi 1 hoạt động trên bờ có nhiều điểm cung ứng ở các cảng khác nhau (hoặc có placement cũ đã `RETIRED`), trigger có thể chọn sai dòng và chặn nhầm.
- **Hướng sửa**: Bổ sung migration `CREATE OR REPLACE FUNCTION casms_core.guard_offering_window_shore_integrity()` lấy `co.placement_id`; khi `NOT NULL` thì join trực tiếp `offering_placement op WHERE op.id = v_placement_id`, chỉ fallback khi `v_placement_id IS NULL` kèm `op.status = 'ACTIVE' ORDER BY op.id LIMIT 1`.
- **Tiêu chí nghiệm thu**: Hoạt động bờ có 2 placement ở Cảng A (hoặc Cảng A đã `RETIRED`) và Cảng B (`ACTIVE`) gắn `co.placement_id` của Cảng B tạo `offering_window` tại điểm dừng Cảng B thành công 201.

---

### BE-PLAN-05: Tự cấp phát `offering_window.seq` & hoàn thiện readiness cho `SHIP_INCLUDED` / `PACKAGE_CAPACITY`
- **Vị trí xác minh trên `origin/main`**:
  - `CruisePlanningService.java` L1363 & L1380–1384 (`addOfferingWindow`): hiện yêu cầu `body.seq()` dương và chèn thẳng vào cột có `UNIQUE (cruise_offering_id, seq)`. Đề xuất cho phép `body.seq() == null` thì tự tính `coalesce(max(seq), 0) + 1` dưới lock của chuyến (vẫn giữ tương thích ngược khi client truyền `seq` tường minh — FE đã sửa sang `max(seq) + 1`).
  - `CruisePlanningService.java` L2759, L2801–2838 (`evaluateReadiness`): bổ sung kiểm tra `OFFERING_WINDOWS_REQUIRED` cho `source_kind = 'SHIP_INCLUDED'` đang ở `coverage_mode = 'SCHEDULED_WINDOWS'` mà có 0 khung giờ.
  - `CruisePlanningService.java` L2891–2897 (`PACKAGE_CAPACITY`): ngoài `pkgs.isEmpty()`, kiểm tra thêm nếu mọi gói `ACTIVE` đều chứa ít nhất 1 dịch vụ có sức chứa khả dụng (`offering_capacity_limit` hoặc tổng `offering_window.capacity` khi `SCHEDULED_WINDOWS`) nhỏ hơn `min(cruise_cabin.min_occupancy)` thì báo `BLOCKER` (`PACKAGE_CAPACITY_INSUFFICIENT`) để không duyệt chuyến không thể đặt được.

---

### BE-PLAN-06: Kiểm tra tốc độ tối đa tàu thay thế trong `computeShipReplacementPreview()` & làm sạch `requiredActions`
- **Vị trí xác minh trên `origin/main`**: `CruisePlanningService.java` L3133, L3162–3180 (`computeShipReplacementPreview`).
- **Vấn đề**:
  1. `computeShipReplacementPreview` hiện chỉ kiểm tra `route_leg_version.ship_id` và `ship_model_version_id`, chưa chạy lại kiểm tra khả thi chặng theo `max_speed_knots` / `max_speed_source` của tàu thay thế (`ItineraryFeasibilityEngine.evaluateLeg`). Nếu thay sang tàu chậm hơn hoặc chưa xác minh tốc độ tối đa, preview báo "Có thể thay tàu" nhưng thay xong toàn bộ hải trình chuyển sang `BLOCKED`.
  2. Chuỗi `requiredActions` tại L3133 và L3179 chứa đường dẫn API thô (`"via PATCH /api/cruises/..."`, `"via PUT /api/cruises/..."`).
- **Hướng sửa**: Đánh giá lại các `cruise_leg` hiện có với thông số vận tốc của `candShip` (thêm vào `incompatibleLegs` và blocker nếu phát sinh `LEG_MAX_SPEED_EXCEEDED` / `SHIP_MAX_SPEED_UNVERIFIED` / `ROUTE_NOT_APPLICABLE`), đồng thời chuẩn hóa `requiredActions` sang mã hành động hoặc mô tả nghiệp vụ không chứa đường dẫn API thô.

---

## Hạng Mục Vận Hành & Gói 3D `FAST_V3` (Phối Hợp Ops / Asset)
1. **2 gói 3D `FAST_V3` đã làm sạch sẵn để nạp phiên bản v2 lên Live** (giảm 80% dung lượng GLB, tương thích hoàn toàn Three.js `0.186.1` với `EXT_texture_webp`):
   - `BHAYA_SOUL_V1.1_CASMS_FAST_V3_CLEAN.zip` (`2.53 MB` ZIP / `8.63 MB` GLB — đã loại bỏ tệp Capella ZIP bị đóng gói nhầm bên trong).
   - `CAPELLA_CRUISE_V1.1_CASMS_FAST_V3_FIXED.zip` (`1.36 MB` ZIP / `3.77 MB` GLB — đã sửa `deckCode` của `CAPELLA_ZONE_D05_OCEAN_SKY_SUNDECK` và `CAPELLA_ZONE_D05_MINI_GOLF` từ `D00_CLUB` sang `D05_SUNDECK`).
2. **Dữ liệu quá hạn & seed đợt kế tiếp**:
   - Đánh giá xử lý chuyến quá hạn `F2-CR-0220` (`20/12/2026`, hiện `APPROVED` có 8 booking).
   - Làm sạch văn bản seed bị khóa bởi freeze trigger (`cruise_offering.description_snapshot`, `ship.registration_number`, `ship_model.name`) trong lần tạo bộ seed mới.
