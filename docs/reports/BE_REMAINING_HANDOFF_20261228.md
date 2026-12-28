# Backend Follow-Up Handoff — Các Hạng Mục Còn Sót Sau PR #146 (`be01a` @ `origin/main` `bd1d79d9`)

**Ngày lập:** 2026-12-28  
**Baseline đối chiếu:** `CASMS_Backend` nhánh `origin/main` commit `bd1d79d9` (PR #146: `2a48aa38` + `8e1b7841`).  
**Tài liệu gốc:** [BE_AUDIT_HANDOFF_20261228.md](./BE_AUDIT_HANDOFF_20261228.md)  
**Tóm tắt nhanh:** PR #146 đã xử lý trọn vẹn **7/7 P0** (`BE-01`, `BE-02`, `BE-06`, `BE-07`, `BE-08`, `BE-14`, `BE-25`) và **10 P1 trọng yếu** (`BE-03`, `BE-04`, `BE-05`, `BE-10`, `BE-11`, `BE-12`, `BE-17`, `BE-23`, `BE-26`, `BE-27`). Tài liệu này chỉ liệt kê **đúng các phần còn sót / chưa sửa** để đội BE xử lý dứt điểm trong đợt tiếp theo (tất cả số dòng đã đối chiếu trực tiếp trên `bd1d79d9`).

---

## Nhóm 1 — Ưu tiên CAO NHẤT (Ảnh hưởng trực tiếp người dùng & sai lệch số liệu)

### 1. `BE-29` (P1 — Chưa sửa) · Bế tắc luồng xác minh OTP liên kết chuyến `PENDING_VERIFICATION`
- **Vị trí trên `bd1d79d9`:**
  - `be01a/src/main/java/com/casms/coreiam/PassengerIdentityDtos.java:54-56`
  - `be01a/src/main/java/com/casms/coreiam/PassengerIdentityService.java:396-468, 928-947`
- **Vấn đề thực tế:**
  1. `GET /api/passenger/me/home` trả `pendingClaimCount > 0` (đếm các liên kết `PENDING_VERIFICATION`), nhưng `GET /api/passenger/me/trips` (`L947`) lọc cứng `l.link_status = 'ACTIVE'` nên không trả các chuyến đang chờ xác minh kèm `myBookingPassengerId`.
  2. `POST /api/passenger/me/claims/request` (`L396`) cho phép bỏ trống `bookingPassengerId` (BE tự tra theo `bookingCode` + SĐT tài khoản), nhưng `ClaimRequestResponse(UUID challengeId, String destinationMasked, Instant expiresAt)` (`L461`) **không trả lại `bookingPassengerId`**.
  3. Trong khi đó `POST /api/passenger/me/claims/verify` (`L468`) bắt buộc `ClaimVerifyRequest.bookingPassengerId != null` → hành khách không có cách nào lấy được `bookingPassengerId` để gọi `/claims/verify`.
- **Hướng sửa khuyến nghị (tương thích sẵn 100% với FE đã triển khai):**
  1. Thêm trường `UUID bookingPassengerId` vào `ClaimRequestResponse` (trả lại `bookingPassengerId` đã khớp ở `/claims/request`) — FE WebBooking (`clean-core-passenger-api.ts`) **đã sẵn sàng giải mã trường này**.
  2. *(Khuyến nghị thêm)* Cho phép `GET /api/passenger/me/trips` trả cả liên kết `PENDING_VERIFICATION` kèm `linkStatus = 'PENDING_VERIFICATION'` và `myBookingPassengerId` (vẫn chặn mở chi tiết/QR cho tới khi `ACTIVE`), hoặc bổ sung `GET /api/passenger/me/claims/pending`. FE WebBooking (`CleanCoreMyTripsPage.tsx`) đã có sẵn nút `"Xác minh liên kết OTP"` cho các chuyến mang `linkStatus = 'PENDING_VERIFICATION'`.
- **Tiêu chí nghiệm thu:** Test tích hợp đăng ký hành khách có liên kết `PENDING_VERIFICATION` → gọi `/claims/request` chỉ với `bookingCode` → nhận `bookingPassengerId` → gọi `/claims/verify` thành công (200) → chuyến chuyển `ACTIVE` và xuất hiện đầy đủ trong `/passenger/me/trips`.

### 2. `BE-16` (P1 — Sửa một phần, đang lệch KPI cùng màn hình) · Supplier Analytics chỉ mới đổi 1/4 truy vấn cho `dateBasis=USAGE_OCCURRED`
- **Vị trí trên `bd1d79d9`:** `be01a/src/main/java/com/casms/coreiam/ReportingSettlementService.java:630-671`
- **Vấn đề thực tế:**
  - `L630-638`: `distinctServed` đã dùng `usageDateCol = "USAGE_OCCURRED".equals(basis) ? "sue.occurred_at" : "c.departure_at"`.
  - **Nhưng ngay bên dưới:**
    - `validUsageEvents` (`L641-649`) vẫn lọc cứng `c.departure_at`.
    - `totalProductQty` (`L651-660`) vẫn lọc cứng `c.departure_at`.
    - `distinctAttended` (`L662-670`) (và các breakdown điểm danh phía dưới nếu lọc theo kỳ) vẫn lọc cứng `c.departure_at` thay vì `aa.occurred_at`.
- **Tác động:** Khi nhà cung cấp chọn lọc theo ngày sử dụng (`USAGE_OCCURRED`), `distinctServed` và `validUsageEvents` / `totalProductQty` dùng hai mốc ngày khác nhau → có thể ra `distinctServed > validUsageEvents` hoặc `avgProductQtyPerGuest` (`totalProductQty / distinctServed`) sai toán học.
- **Hướng sửa:** Dùng thống nhất `usageDateCol` (`sue.occurred_at` khi `USAGE_OCCURRED`) cho `validUsageEvents`, `totalProductQty` (và mọi breakdown theo `service_usage_event`), và `attendanceDateCol` (`aa.occurred_at` khi `USAGE_OCCURRED`) cho `distinctAttended` / `onboardAtt` / `onshoreAtt`.
- **Tiêu chí nghiệm thu:** Test tích hợp với chuyến khởi hành tháng trước nhưng phát sinh lượt dùng dịch vụ & điểm danh trong tháng hiện tại → gọi `dateBasis=USAGE_OCCURRED` với khung tháng hiện tại phải trả đồng bộ `distinctServed`, `validUsageEvents`, `totalProductQty`, `distinctAttended` đều > 0 và nhất quán.

---

## Nhóm 2 — Quy tắc nghiệp vụ & Toàn vẹn dữ liệu (P1 còn sót)

### 3. `BE-20` (P1 — phần còn sót) · Kiểm tra `addOffering` & `patchCruiseDraft` trong `CruisePlanningService`
- **Vị trí trên `bd1d79d9`:** `be01a/src/main/java/com/casms/coreiam/CruisePlanningService.java:723, 1149`
- **Phần còn sót:**
  1. `addOffering()` (`L1149`): chưa kiểm tra `placementId` cho `SHIP_INCLUDED`, chưa kiểm tra `placement.status = 'ACTIVE'` & khớp `location_type` cho `COMMERCIAL`, và chưa kiểm tra quyền sở hữu/trạng thái `ACTIVE` của `menuId` ngay lúc thêm mới (mới kiểm tra ở `updateOffering`).
  2. `patchCruiseDraft()` (`L723`): cho phép đổi `scopeCountry` mà không kiểm tra các điểm dừng (`cruise_port`) đã tồn tại trên bản nháp có còn phù hợp phạm vi nội địa/quốc tế hay không.
- **Hướng sửa:** Ràng buộc đầy đủ `placementId`/`status='ACTIVE'`/`menuId` trong `addOffering` tương tự `updateOffering`; chặn đổi `scopeCountry` nếu mâu thuẫn với các điểm dừng hiện có (trả `409`).

### 4. `BE-21` (P1 — phần còn sót) · Thiếu kiểm tra `status = 'ACTIVE'` ở 3 điểm còn lại
- **Vị trí trên `bd1d79d9`:**
  - `FleetLocations.java:400-418` (`placeOnboard`): kiểm tra `offer.status != 'RETIRED'` nhưng chưa kiểm tra `supplier.status = 'ACTIVE'` khi `offer.source_type = 'SUPPLIER'`.
  - `TripOperationsService.java:625-635` (`setDeviceOfferingScope`): `offering_placement` thiếu `AND status = 'ACTIVE'` (L633) và `offering` thiếu kiểm tra `status = 'ACTIVE'`.
  - `ItineraryService.java` (`eligibleActivitiesForStop`): kiểm tra lại điều kiện `op.status = 'ACTIVE'` cho hoạt động trên tàu/bờ nếu có join `offering_placement`.
- **Hướng sửa:** Bổ sung `status = 'ACTIVE'` tại cả 3 điểm trên; trả `409` nếu tài nguyên hoặc đối tác đã ngừng hoạt động.

### 5. `BE-22` (P1 — phần còn sót) · Biên Hải trình & Vận hành cảng
- **Vị trí trên `bd1d79d9`:**
  - `ItineraryService.java:60` (`patchPort`): chưa kiểm tra `revision` và chưa chặn chuyển `RETIRED` cảng đang thuộc chuyến hoạt động (`PENDING_APPROVAL`/`APPROVED`/`IN_PROGRESS`).
  - `ItineraryService.java:1115+` (`commitItineraryChange`): chưa chặn trường hợp `cruise.sale_close_at > newDepartureAt` sau khi dời giờ khởi hành sớm hơn.
  - `VoyagePortOperationsService.java:72` (`createTimingIncident`): chưa kiểm tra payload fingerprint khi retry cùng `clientRequestId` (nếu payload khác phải trả `409 IDEMPOTENCY_CONFLICT` thay vì trả lại bản cũ).
  - `VoyagePortOperationsService.java:252` (`recordActualStopEvent`): chưa kiểm tra tính đơn điệu thời gian giữa điểm dừng `seq` và `seq + 1`, và chưa kiểm tra `ACTUAL_DISEMBARK < ACTUAL_RETURN_TO_SHIP`.

### 6. `BE-18` (P1 — phần còn sót) · Thiếu trường `standardEligibility` trong `ModelVersion` DTO
- **Vị trí trên `bd1d79d9`:** `be01a/src/main/java/com/casms/coreiam/FleetModels.java:58-62` (`VERSION_FIELDS`)
- **Phần còn sót:** `VERSION_FIELDS` chỉ SELECT `id, model_id, version, manifest_sha256, manifest, binary_asset_available`, chưa trả cột `standard_eligibility` (khiến màn hình quản lý mô hình phải suy đoán thay vì đọc trực tiếp từ API).
- **Hướng sửa:** Thêm `standard_eligibility` vào `VERSION_FIELDS` và map sang field `standardEligibility` trên `ModelVersion` DTO.

### 7. `BE-19` (P1 — phần còn sót) · `cancelMaintenanceBlock` thiếu kiểm soát `revision` & mốc quá khứ
- **Vị trí trên `bd1d79d9`:** `be01a/src/main/java/com/casms/coreiam/FleetCapacityAndMaintenanceService.java:120`
- **Phần còn sót:** Cho phép hủy lịch bảo trì đã kết thúc trong quá khứ và chưa hỗ trợ kiểm tra `revision` chống thao tác đồng thời.

### 8. `BE-15` (P1 — phần còn sót) · Minh bạch bộ lọc Finance Dashboard (`ignoredFilters`)
- **Vị trí trên `bd1d79d9`:** `be01a/src/main/java/com/casms/coreiam/ReportingSettlementService.java:935-946, 1075-1190`
- **Phần còn sót:** Các khối `commissionBySupplier`, `settlementStatusCounts`, `reconciliationCounts` bỏ qua một số bộ lọc (`shipId`, `status`, khoảng ngày) nhưng chưa thống nhất lọc hoặc ghi rõ trong `ReportMetadata.ignoredFilters` cho từng khối.

### 9. `BE-26` (Tinh chỉnh nhỏ) · Không cache kết quả lỗi tạm thời của Open-Meteo
- **Vị trí trên `bd1d79d9`:** `be01a/src/main/java/com/casms/coreiam/WeatherProviderAdapter.java:119-158`
- **Vấn đề:** Khi Open-Meteo timeout/HTTP 5xx nhất thời (`marineBody == null && forecastBody == null`), dòng `rawLocationCache.put(locKey, cached)` vẫn cache trạng thái lỗi trong suốt 10 phút (`RAW_CACHE_TTL_SECONDS = 600L`), khiến các lần bấm "Tải lại thời tiết" tiếp theo bị kẹt lỗi.
- **Hướng sửa:** Chỉ lưu vào `rawLocationCache` khi ít nhất một trong `marineBody != null || forecastBody != null` (hoặc dùng TTL lỗi ngắn 15–30s).

### 10. `BE-14` (Tinh chỉnh nhỏ) · `updateActualCost` kiểm tra `revision` tùy chọn
- **Vị trí trên `bd1d79d9`:** `be01a/src/main/java/com/casms/coreiam/TripOperationsService.java:380-411`
- **Vấn đề:** Đã khóa `cruise` + `cruise_cost` và tăng `revision = revision + 1`, nhưng chưa kiểm tra `expectedRevision` từ request (nếu client gửi kèm) để chống ghi đè đồng thời giữa hai phiên OPS.

---

## Nhóm 3 — Chất lượng truy vấn, Nhất quán & Hiệu năng (P2 / Kiến trúc)

### 11. `BE-13` (P2 — còn 2/7 truy vấn `LIKE`) · Escape ký tự `%`, `_`, `\`
- **Vị trí trên `bd1d79d9`:**
  - `ReportingSettlementService.java:1300-1304` (`supplierPayables`)
  - `ItineraryService.java` (`listSupplierScopedCruises` — đoạn tìm kiếm `q`)
- **Hướng sửa:** Áp dụng escape `\`/`%`/`_` + `ESCAPE '\'` giống 5 truy vấn đã sửa ở PR #146.

### 12. `BE-24` (P2 — còn 2 nhánh nhỏ) · `reviewAlert` & ngừng tài nguyên NCC
- **Vị trí trên `bd1d79d9`:**
  - `WeatherMonitoringService.java:754-785` (`reviewAlert`): chưa chặn review khi `alert_status` đang là `RETRACTED`, `SUPERSEDED`, hoặc `EXPIRED` (trả `409`).
  - `CommercialCatalog.java` / `SupplierContent`: các thao tác `terminate`/`retire` hiện chỉ chặn chuyến `APPROVED`/`IN_PROGRESS`, nên bổ sung chặn khi có chuyến `PENDING_APPROVAL` đang tham chiếu.

### 13. `BE-28` (P2 — Hiệu năng N+1) · Gộp truy vấn danh sách lớn
- **Vị trí trên `bd1d79d9`:**
  - `CruisePlanningService.java:436` (`listCruises` gọi `detail(id)` từng chuyến)
  - `CruisePlanningService.java:2092` (`publicCruises`)
  - `FleetModels.java:421` (`toCabinProfile` truy vấn lặp theo từng dòng)
  - `ReportingSettlementService.java:1311-1355` (`supplierPayables` lặp nhiều `countLong`/`countInt` cho từng NCC)

### 14. `BE-09` (Kiến trúc DB) · Điểm nghẽn `identity_write_lock (id=1)`
- **Vị trí:** `B40__casms_core_baseline.sql:2500-2508, 8533-8680`
- **Khuyến nghị:** Ở đợt migration tiếp theo, cân nhắc tách khóa theo domain thay vì dồn >20 bảng vào chung 1 dòng `identity_write_lock(id=1)` để loại trừ rủi ro nghẽn đồng thời và AB-BA deadlock với `cruise` ở tải cao.

---

## Hợp đồng FE ↔ BE cần giữ nguyên
- FE (`CASMS_WebAdmin` & `CASMS_WebBooking`) **đã đồng bộ sẵn** với toàn bộ mã lỗi & hành vi mới của PR #146 (`PAYMENT_EXCEPTION_REQUIRES_RECONCILIATION`, `INVALID_PORT_COUNTRY`, `STANDARD_APPROVED_PROFILE_IMMUTABLE`, `correlationId`, `actualStartAt`, `RETIRED` shore terms read-only) và **đã sẵn sàng giải mã `ClaimRequestResponse.bookingPassengerId`** cho `BE-29` ngay khi BE bổ sung mà không gây breaking change.
