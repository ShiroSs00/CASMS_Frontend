# Backend Audit Handoff — Clean Core (`be01a` @ `origin/main` `ed35ca65`)

**Ngày lập:** 2026-12-28  
**Phạm vi kiểm toán:** `CASMS_Backend` nhánh `origin/main` (commit `ed35ca65`, module `be01a/`, Flyway `B40` + `V1..V47`).  
**Mục tiêu:** Bàn giao đầy đủ các lỗi ẩn dưới Backend (không lộ rõ ở FE nhưng gây crash 500, deadlock, hỏng toàn vẹn dữ liệu/tài chính, rò rỉ tài nguyên, hoặc lệch hợp đồng) để đội Backend xử lý dứt điểm.  
**Lưu ý trạng thái repo cục bộ:** Nhánh `main` cục bộ (`77950733`) đang chậm hơn `origin/main` (`ed35ca65`) 200 commit — cần đồng bộ lên `origin/main` trước khi áp dụng các bản vá dưới đây.

---

## Phần A — Lỗi P0 (Nghiêm trọng: Crash 500, Toàn vẹn tài chính, Deadlock, CPU-DoS)

### BE-01 · SQL Table Name Crash (HTTP 500) trong `CruisePlanningService.updateOffering`
- **Vị trí:** `be01a/src/main/java/com/casms/coreiam/CruisePlanningService.java:1205`
- **Hiện trạng:**
  ```java
  if (nextMenu != null) {
      var menu = store.one("SELECT supplier_id, offering_id, status FROM casms_core.menu WHERE id = ?", nextMenu);
  ```
- **Nguyên nhân:** Schema `casms_core` không có bảng hay view `menu`; bảng thực tế là `casms_core.supplier_menu` (`B40__casms_core_baseline.sql:4589`, `CatalogStore.java:16`).
- **Tác động:** Mọi lệnh cập nhật dịch vụ thương mại trên chuyến (`PATCH /api/cruises/{id}/offerings/{offeringId}`) có gắn `menuId` đều nổ HTTP 500 `BadSqlGrammarException`.
- **Hướng sửa:** Đổi truy vấn sang `casms_core.supplier_menu` và bổ sung test tích hợp `PATCH /api/cruises/{id}/offerings/{offeringId}` với `menuId` hợp lệ & sai chủ sở hữu/trạng thái.

### BE-02 · NullPointerException (HTTP 500) trong `AccountService.grantFleetCapability` & thiếu kiểm tra tồn tại trong `revokeFleetCapability`
- **Vị trí:** `be01a/src/main/java/com/casms/coreiam/AccountService.java:704-705, 727`
- **Hiện trạng:**
  - `L704-705`: `var target = directory.byId(targetUserId); if (!"ACTIVE".equals(target.status()) ...)` — không kiểm tra `target == null` → NPE 500 nếu UUID không tồn tại.
  - `L727`: `directory.byId(targetUserId);` bỏ qua kết quả trả về → trả HTTP 200 cho UUID không tồn tại.
- **Hướng sửa:** Kiểm tra `if (target == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);` ở cả `grantFleetCapability` và `revokeFleetCapability`.

### BE-06 · Rò rỉ Session-Level Advisory Lock trên HikariCP trong `WeatherMonitoringService`
- **Vị trí:** `be01a/src/main/java/com/casms/coreiam/WeatherMonitoringService.java:265-274, 439-441`
- **Hiện trạng:** `runMonitoringSweepInternal` không có `@Transactional`. Gọi `store.jdbc.queryForObject("SELECT pg_try_advisory_lock(...)")` ở đầu hàm (lấy Connection A từ HikariCP pool) và `pg_advisory_unlock(...)` trong `finally` (lấy Connection B khác từ pool).
- **Tác động:** `pg_advisory_unlock` trên Connection B trả `false`; khóa bị kẹt vĩnh viễn trên Connection A cho tới khi Hikari đóng connection, khiến các lượt quét thời tiết định kỳ/thủ công sau bị bỏ qua hàng loạt.
- **Hướng sửa:** Mượn **một Connection cố định** qua `DataSourceUtils` / `JdbcTemplate.execute((ConnectionCallback<...>) conn -> ...)` dành riêng cho việc giữ `pg_try_advisory_lock` và gọi `pg_advisory_unlock` trên đúng connection đó trong `finally` (không giữ transaction dài trong lúc fetch HTTP Open-Meteo).

### BE-07 · Lệch khóa Advisory Lock giữa Lập lịch chuyến, Bảo trì & Cutover V47
- **Vị trí:**
  - `CruisePlanningService.java:612` (`createCruise` — không khóa tàu), `L778`, `L3137` và `ItineraryService.java:1104`: khóa `"cruise-ship:" + shipId`.
  - `FleetCapacityAndMaintenanceService.java:86`, `FleetShips.java:564`, và trigger `B40:2166` (`guard_ship_committed_dependencies`): khóa `"casms-cruise-ship-schedule:" + shipId`.
- **Tác động:** `approveCruise()`, `replaceShip()`, `commitItineraryChange()` không tuần tự hóa với `createMaintenanceBlock()`, `applyModelCutover()` và giảm `operating_capacity` tàu → race condition tạo chuyến chồng lịch bảo trì hoặc vượt sức chứa.
- **Hướng sửa:** Thống nhất một hằng số khóa duy nhất `"casms-cruise-ship-schedule:" + shipId` ở toàn bộ các điểm trên (và cân nhắc khóa ở `createCruise` khi kiểm tra trùng lịch).

### BE-08 · Đảo ngược thứ tự khóa (AB-BA Deadlock) giữa Quyết toán & Sync/Generate
- **Vị trí:** `be01a/src/main/java/com/casms/coreiam/ReportingSettlementService.java:508-510, 577-579`
- **Hiện trạng:** `finalizeSettlement()` và `addSettlementAdjustment()` khóa `supplier_settlement FOR UPDATE` **trước**, sau đó mới khóa `cruise FOR UPDATE`. Trong khi `generateCruiseSettlements()` và `OfflineSyncService.reopenCruiseSync()` khóa `cruise FOR UPDATE` **trước**.
- **Tác động:** Nguy cơ `40P01 deadlock_detected` khi Finance chốt/điều chỉnh quyết toán song song với tái sinh quyết toán hoặc mở lại đồng bộ chuyến.
- **Hướng sửa:** Đọc `cruise_id` không khóa trước → khóa `cruise FOR UPDATE` trước → sau đó mới khóa `supplier_settlement FOR UPDATE` (nhất quán 100% thứ tự `cruise` → `supplier_settlement`).

### BE-14 · Cửa hậu toàn vẹn tài chính trong `TripOperationsService.updateActualCost`
- **Vị trí:** `be01a/src/main/java/com/casms/coreiam/TripOperationsService.java:379-395` (`PUT /api/cruises/{id}/costs/{costId}/actual`)
- **Hiện trạng:** Cập nhật thẳng `UPDATE casms_core.cruise_cost SET actual_vnd = ? WHERE id = ?` mà **không**:
  1. Kiểm tra trạng thái chuyến (cho phép sửa trên cả `DRAFT`/`PENDING_APPROVAL`/`CANCELLED`).
  2. Chặn sửa chi phí đã được Finance `VERIFIED` (hoặc chuyến đã đóng sync / đã chốt quyết toán).
  3. Kiểm tra/tăng `revision` chống ghi đè đồng thời.
  4. Ghi lịch sử kiểm toán `cruise_cost_history` và kiểm tra `evidenceRef`.
- **Hướng sửa:** Thống nhất quy trình cập nhật chi phí thực tế với `ReportingSettlementService` (khóa `cruise` + `cruise_cost`, chỉ cho phép khi chuyến `IN_PROGRESS`/`COMPLETED`, từ chối 409 nếu `verification_status = 'VERIFIED'`, chuyển sang `SUBMITTED` hoặc ghi `cruise_cost_history` đầy đủ; kiểm tra tương thích với `PostgresTripOperationsTest.java:183`).

### BE-25 · Nguy cơ treo CPU (CPU-DoS) trong `CruiseEconomicsEngine.solveBreakEven()`
- **Vị trí:** `be01a/src/main/java/com/casms/coreiam/CruiseEconomicsEngine.java:305-320`
- **Hiện trạng:** Gọi lại toàn bộ quy hoạch động knapsack `evaluateOccupancyPoint(...)` bên trong vòng lặp `for (int n = 1; n <= maxAllowed; n++)` cho cả 2 chế độ (`optimistic = true/false`).
- **Tác động:** Độ phức tạp $O(\text{maxAllowed}^2 \times \text{types} \times \text{rooms})$ — với tàu sức chứa lớn (vài trăm khách/phòng), một request `POST /api/cruises/{id}/economics` có thể thực hiện hàng tỷ phép toán `BigDecimal` và làm nghẽn thread HTTP.
- **Hướng sửa:** Tính bảng DP **một lần duy nhất** cho phạm vi `0..maxAllowed` (1 lần cho `optimistic=false`, 1 lần cho `optimistic=true`), sau đó quét tuyến tính `n = 1..maxAllowed` tìm `n` đầu tiên có `dp[n] + commission(n) - totalCost >= targetProfit` rồi truy ngược phương án phân bổ phòng từ mảng `choice`/`prevP`. Độ phức tạp giảm còn $O(\text{maxAllowed} \times \text{types} \times \text{rooms})$ với kết quả toán học giống hệt 100%.

---

## Phần B — Lỗi P1 (Cao: Bảo mật, Phiên, Tài chính, Báo cáo, CORS & Nghiệp vụ âm thầm)

### BE-03 · `actualStart` của hành khách vĩnh viễn `null`
- **Vị trí:** `PassengerWorkspaceService.java:103` vs `TripOperationsService.java:74`
- **Lỗi:** Truy vấn `queryLifecycleTimestamp(ctx.cruiseId(), "STARTED")` trong khi `startCruise` ghi `to_status = 'IN_PROGRESS'`.
- **Sửa:** Đổi `"STARTED"` → `"IN_PROGRESS"`.

### BE-04 · `CoreApiErrors` nuốt ngữ cảnh lỗi, thiếu log và thiếu catch-all
- **Vị trí:** `CoreApi.java:90-188`
- **Lỗi:** Bỏ `ResponseStatusException.getReason()`, nuốt mọi `DataIntegrityViolationException`/`CannotAcquireLockException` chưa map thành bare `409` không có `code` và không log server, bỏ chi tiết field trên `400`, và không có `@ExceptionHandler(Exception.class)` catch-all.
- **Sửa:** Log lỗi server với correlation ID cho 500/unmapped DB errors; bổ sung handler `Exception.class` trả 500 chuẩn JSON sạch (không lộ stack trace); trả mã `code` rõ ràng cho các vi phạm ràng buộc nghiệp vụ phổ biến.

### BE-05 · Tạo cảng (`createPort`) trả sai mã lỗi đăng kiểm tàu
- **Vị trí:** `FleetLocations.java:64`
- **Lỗi:** Dùng chung `FleetAccess.country()` ném `code="INVALID_REGISTRATION_COUNTRY", field="registrationCountry"` khi tạo cảng.
- **Sửa:** Tách helper country code theo ngữ cảnh (`INVALID_PORT_COUNTRY`, `field="countryCode"`).

### BE-09 · Điểm nghẽn `identity_write_lock (id=1)` & rủi ro AB-BA deadlock với `cruise`
- **Vị trí:** `B40__casms_core_baseline.sql:2500-2508, 8533-8680`
- **Lỗi:** Hơn 20 bảng dùng chung một khóa dòng đơn `identity_write_lock(id=1)` qua statement trigger; luồng `approveCruise` khóa `cruise` trước rồi mới chạm `cruise_offering` (xin `identity_write_lock`), ngược chiều với các luồng sửa `ship`/`offering_placement`/`maintenance`.
- **Sửa:** Rà soát phạm vi `serialize_identity_writes()` (tách khóa theo domain hoặc đảm bảo thứ tự khóa nhất quán giữa `cruise` và `identity_write_lock`).

### BE-10 · Race condition tại Webhook SePay & `createRegulation`
- **Vị trí:** `BookingPaymentService.java:495-502`, `CruisePlanningService.java:319`
- **Lỗi:** `handleSepayWebhook` chỉ khóa `provider_event_id` mà chưa khóa `bank_reference_code`; `createRegulation` tính `max(version)+1` không có advisory lock theo `code`.
- **Sửa:** Khóa thêm theo `bank_reference_code` trong SePay webhook và khóa advisory lock theo `regulation:code` khi tạo phiên bản quy định.

### BE-11 · Thu hồi phiên chưa triệt để khi Reset / Đổi mật khẩu / Vô hiệu hóa
- **Vị trí:** `AccountService.java:95-110, 140-179`
- **Lỗi:**
  1. `reset()` trên tài khoản đang `ACTIVE` không bump `auth_version` (trigger `bump_account_version` chỉ chạy khi đổi `role`/`status`/`password_hash`) → JWT cũ của tài khoản bị xâm phạm vẫn hoạt động cho tới khi kích hoạt lại.
  2. `changePassword()` không từ chối `newPassword.equals(currentPassword)` và không thu hồi `offline_session`.
  3. `disable()` / `reset()` không thu hồi `offline_session` đang `ACTIVE`.
- **Sửa:** Trong `reset()` trên `ACTIVE`, tăng `auth_version = auth_version + 1` (hoặc đặt lại trạng thái theo chính sách IAM) và thu hồi mọi `offline_session` đang `ACTIVE` của user trong `reset()`, `disable()`, và `changePassword()`. Từ chối `newPassword.equals(currentPassword)` với 400/422.

### BE-12 · CORS & `BearerFilter` thiếu cấu hình cho Dev WebAdmin / WebBooking / POS
- **Vị trí:** `CoreSecurity.java:40-61, 142`
- **Lỗi:**
  1. `DEFAULT_DEV_ALLOWED_ORIGINS` thiếu `http://localhost:5174` và `http://127.0.0.1:5174` (cổng dev của `CASMS_WebAdmin`).
  2. `setExposedHeaders` thiếu `X-Asset-Sha256` (WebBooking đọc header này khi tải 3D GLB).
  3. `BearerFilter` bỏ qua check `Authorization` cho `/api/pos/service-usage` nhưng chưa xử lý nhất quán cho `/api/pos/service-usage/*/reverse` và `/api/offline/*` khi thiết bị POS xác thực bằng `X-Pos-Device-Token`.

### BE-15 · Finance Dashboard lọc sai cột (`updated_at`) & bỏ qua bộ lọc không nhất quán
- **Vị trí:** `ReportingSettlementService.java:977-981, 1079-1185`
- **Lỗi:**
  1. `dateBasis=ACTUAL_COMPLETION` lọc trên `c.updated_at` thay vì `c.actual_return_at`.
  2. `byCabin`, `bySup`, `matchedReceipts`, `overpaymentExcess`, `underpaidAmount`, `unallocatedReceipts`, `reconCounts`, `settleCounts` bỏ qua lộn xộn `shipId`, `statusFilter`, `dateBasis`, và khoảng ngày (`settleCounts` lấy toàn cục mọi thời điểm).
- **Sửa:** Lọc `ACTUAL_COMPLETION` theo `c.actual_return_at`; áp dụng hoặc công bố minh bạch trong `ReportMetadata.ignoredFilters` cho mọi khối số liệu bị bỏ lọc (đặc biệt `commissionBySupplier` và `settlementStatusCounts`).

### BE-16 · Supplier Analytics bỏ qua `dateBasis=USAGE_OCCURRED`
- **Vị trí:** `ReportingSettlementService.java:617`
- **Lỗi:** Validate và ghi `dateBasis="USAGE_OCCURRED"` vào `ReportMetadata` nhưng SQL bên dưới luôn lọc cứng trên `c.departure_at`.
- **Sửa:** Thực thi lọc theo ngày sử dụng thực tế khi `basis = "USAGE_OCCURRED"` (hoặc từ chối/không công bố `USAGE_OCCURRED` nếu chưa hỗ trợ).

### BE-17 · Triệt tiêu cảnh báo `OPERATION_COST_MISSING` trong `CruisePlanningService.economics`
- **Vị trí:** `CruisePlanningService.java:1960`
- **Lỗi:** Truyền `BigDecimal.ZERO` thay vì `null` khi chuyến có 0 dòng chi phí nhóm `OPERATION`.
- **Sửa:** Truyền `null` khi không có dòng chi phí `OPERATION` nào để `CruiseEconomicsEngine` phát cảnh báo `OPERATION_COST_MISSING` chính xác.

### BE-18 · V47 `FleetModels`: Phá vỡ bất biến `STANDARD_APPROVED` & thiếu trường DTO
- **Vị trí:** `FleetModels.java:214-341`
- **Lỗi:** `upsertCabinProfiles()` cho phép hạ profile từ `APPROVED` xuống `PENDING_APPROVAL`/`RETIRED` trong khi phiên bản mô hình vẫn là `STANDARD_APPROVED`. `VERSION_FIELDS` không trả cột `standard_eligibility` trong `ModelVersion` DTO.
- **Sửa:** Chặn hạ trạng thái profile (hoặc tự động giáng cấp/từ chối khi version đang `STANDARD_APPROVED`) và bổ sung `standardEligibility` vào `ModelVersion` DTO.

### BE-19 · Bảo trì tàu (`FleetCapacityAndMaintenanceService`) bỏ sót kiểm tra phiên bản mô hình & chuyến `PENDING_APPROVAL`
- **Vị trí:** `FleetCapacityAndMaintenanceService.java:80-82, 284-310`
- **Lỗi:** (1) Không kiểm tra `model_version_id` hiện hành của phòng/khu vực (cho phép tạo bảo trì trên phòng lịch sử sau cutover V47). (2) `findAffectedCommittedCruises` bỏ qua chuyến `PENDING_APPROVAL` ở phạm vi `CABIN`/`AREA`. (3) `cancelMaintenanceBlock` thiếu kiểm tra `revision` và cho phép hủy bảo trì đã qua trong quá khứ.

### BE-20 · 4 lỗ hổng trong `CruisePlanningService`
- **Vị trí:** `CruisePlanningService.java:733, 855, 1132-1168, 1640`
- **Lỗi:**
  1. `addOffering()` không kiểm tra `placementId` cho `SHIP_INCLUDED`, không kiểm tra `placement.status = 'ACTIVE'` / `location_type` cho `COMMERCIAL`, và không kiểm tra chủ sở hữu/trạng thái `menuId`.
  2. `upsertInspectionItem()` cho phép sửa phiếu kiểm tra T-3 cả khi chuyến đang `IN_PROGRESS`/`COMPLETED`.
  3. `reconcileCabins()` không dọn `cruise_cabin_price` mồ côi và không đối chiếu `max_passengers`.
  4. `patchCruiseDraft()` cho phép đổi `scopeCountry` mà không kiểm tra các điểm dừng hiện có.

### BE-21 · Bỏ sót điều kiện `status = 'ACTIVE'` ở Fleet / POS / Eligible Activities
- **Vị trí:** `FleetLocations.java:380`, `FleetDevices.java:178`, `TripOperationsService.java:494-506`, `ItineraryService.java:1364`
- **Lỗi:** `placeOnboard()` cho phép bố trí dịch vụ của NCC `INACTIVE`; `FleetDevices.move()` & `setDeviceOfferingScope()` thiếu kiểm tra `ACTIVE`; `eligibleActivitiesForStop()` thiếu `op.status = 'ACTIVE'`.

### BE-22 · Thiếu kiểm soát biên Hải trình & Vận hành cảng
- **Vị trí:** `ItineraryService.java:68, 1126, 1328`, `VoyagePortOperationsService.java:79, 272`
- **Lỗi:** (1) `commitItineraryChange` không chặn `sale_close_at > newDepartureAt`. (2) `upsertShoreTerms` cho phép sửa trên dịch vụ `RETIRED`, ngày đảo ngược, và `confirmedCapacity <= 0`. (3) `patchPort` thiếu `revision` và cho phép `RETIRED` cảng đang có chuyến hoạt động. (4) `createTimingIncident` không kiểm tra payload fingerprint khi retry trùng `clientRequestId`. (5) `recordActualStopEvent` không kiểm tra thứ tự với điểm dừng `seq + 1` và thứ tự `ACTUAL_DISEMBARK` < `ACTUAL_RETURN_TO_SHIP`.

### BE-23 · `cancelBooking` cho phép hủy đơn đang `payment_status = 'EXCEPTION'`
- **Vị trí:** `BookingPaymentService.java:446`
- **Lỗi:** Đơn `PENDING_PAYMENT` nhưng đã có giao dịch ngân hàng ngoại lệ (`EXCEPTION` — chuyển thiếu/thừa) vẫn bị khách hủy trực tiếp mà không qua xử lý đối soát/hoàn tiền.

### BE-26 · Open-Meteo 429 Rate-Limit Bomb trong `WeatherMonitoringService`
- **Vị trí:** `WeatherMonitoringService.java:329`
- **Lỗi:** `fetchCache` dùng key `lat,lon@slot` (từng giờ) thay vì cache toàn bộ chuỗi 7 ngày theo `(lat, lon)`, gây nhân lên gấp 48–168 lần số request HTTP tới Open-Meteo trong một lượt quét.

### BE-27 · Rò rỉ `HttpClient` & bỏ qua `coreiam.otp.ttl-minutes` trong `PassengerNotificationTransport`
- **Vị trí:** `PassengerNotificationTransport.java:260-263`
- **Lỗi:** Tạo mới `HttpClient.newBuilder().build()` trên mỗi lần gửi OTP và không đóng (rò rỉ thread/selector); gán cứng `ttlSeconds = 600` bỏ qua cấu hình `coreiam.otp.ttl-minutes`.

---

## Phần C — Lỗi P2 (Trung bình: Chất lượng truy vấn, Bảo trì & Nhất quán API)

### BE-13 · 7 truy vấn `LIKE` không escape ký tự wildcard `%` và `_`
- **Vị trí:** `AccountService.java:789` (`lookupSuppliersForAdmin`), `CruisePlanningService.java:355` (`listTemplates`), `ItineraryService.java:647` (`listSupplierScopedCruises`), `ReportingSettlementService.java:798, 1225` (`listBankTransactions`, `supplierPayables`), `BookingPaymentService.java:413` (`listMyBookings`), `PassengerIdentityService.java:970` (`listMyPersonalTrips`).
- **Sửa:** Áp dụng escape `\` / `%` / `_` kèm `ESCAPE '\'` tương tự `AccountService.listUsers:203-206`.

### BE-24 · Lỗi nhỏ về Weather, Revision Advice & Ngừng tài nguyên NCC
- **Vị trí:** `WeatherMonitoringService.java:552, 697`, `CruiseRevisionResponseAdvice.java:38-45`, `CommercialCatalog.java`
- **Lỗi:**
  1. `listOfficialBulletins()` gán cứng `impactedCruiseAlertCount = 0`.
  2. `reviewAlert()` cho phép review cả cảnh báo đã `RETRACTED`/`SUPERSEDED`/`EXPIRED`.
  3. `CruiseRevisionResponseAdvice` thiếu 2 hậu tố POST read-only (`/operational-estimates/preview`, `/weather-reschedule-preview`) nên vẫn gắn header `X-Cruise-Revision`/`ETag`.
  4. Các lệnh `terminate`/`retire` ở `CommercialCatalog`/`SupplierContent` chỉ chặn chuyến `APPROVED`/`IN_PROGRESS`, bỏ qua chuyến `PENDING_APPROVAL` đang chờ duyệt.
  5. `SupplierCatalog.edit()` và `transition()` trả `profile(supplier)` không kèm `capabilities` (trong khi `GET /suppliers/{id}` có trả `capabilities`), gây lệch DTO với FE.

### BE-28 · Bom truy vấn N+1
- **Vị trí:** `CruisePlanningService.java:437` (`listCruises` gọi `detail(id)` lặp từng chuyến), `L2822` (`publicCruises`), `FleetModels.java:290` (`toCabinProfile`).
- **Sửa:** Chuyển sang batch query / JOIN tổng hợp thay vì lặp từng ID.

---

## Phần D — Ghi chú đồng bộ Hợp đồng FE ↔ BE (FE đang tự sửa tương ứng trong Wave 0)
Để tránh xung đột ngược khi hai bên sửa song song, các hợp đồng sau đây **BE giữ nguyên** và **FE sẽ điều chỉnh theo đúng BE hiện tại**:
1. `PUT /api/cruises/{id}/teams`: nhận single `CruiseTeamInput`, trả `CruiseTeamView` + header `X-Cruise-Revision`.
2. `POST /api/cruises/{id}/operational-estimates{/preview}`: `targetStopId`, `publicSafeReason`, `baseRevision` theo `stop.currentEstimate.estimateRevision`, trả `projectedStops`, `projectedActivityImpacts`, `downstreamConflicts`, `feasible`, `notice`.
3. `POST /api/cruises/{id}/stops/{stopId}/actual-events`: `actualAt`, `operationalNote`, `eventType` ∈ `ACTUAL_ARRIVAL | ACTUAL_DISEMBARK | ACTUAL_RETURN_TO_SHIP | ACTUAL_DEPARTURE`; lịch sử lấy từ `GET /api/cruises/{id}/actual-itinerary`.
4. `TimingIncidentCategory`: `WEATHER | TECHNICAL_DELAY | PORT_RESTRICTION | OPERATIONAL | OTHER`.
5. `GET /api/cruises/{id}/departure-readiness`: trả `ready`, `inspectionReady`, `blockers: List<String>`.
6. `supplier_contract.status`: bao gồm `EXPIRED`; `supplier_menu.status`: `ACTIVE` (không có `PUBLISHED`); `weather_review.review_status`: `REVIEWED`; `booking_passenger_account_link.link_status`: `ACTIVE`; `StopOperationalTimelineView.timingStatus`: `ON_SCHEDULE | DELAYED_ESTIMATE | ACTUAL_RECORDED | ACTUAL_DELAYED`; `benefitCategory`: `ONBOARD_SERVICE | ONBOARD_ACTIVITY | SHORE_ACTIVITY | SHIP_INCLUDED`.
7. `POST /api/auth/activate`: chặn 403 mọi `PASSENGER` (hành khách kích hoạt qua `/api/auth/activate-passenger`).
8. **Bổ sung quan trọng cho BE (P1 — BE-29 · Bế tắc xác minh liên kết chuyến `PENDING_VERIFICATION`):**
   - **Vị trí:** `PassengerIdentityService.java` (`listMyPersonalTrips:950`, `requestBookingClaim:461`, `verifyBookingClaim:470`) & `PassengerIdentityDtos.java:54-56`.
   - **Lỗi:** `GET /api/passenger/me/home` đếm `pendingClaimCount` (các liên kết `PENDING_VERIFICATION`), nhưng:
     1. `GET /api/passenger/me/trips` lọc cứng `l.link_status = 'ACTIVE'` nên KHÔNG trả các chuyến `PENDING_VERIFICATION` kèm `myBookingPassengerId`.
     2. `POST /api/passenger/me/claims/request` cho phép bỏ trống `bookingPassengerId` (tự tìm theo `bookingCode` + SĐT), nhưng `ClaimRequestResponse(challengeId, destinationMasked, expiresAt)` KHÔNG trả lại `bookingPassengerId` đã tìm thấy — trong khi `POST /api/passenger/me/claims/verify` lại bắt buộc `bookingPassengerId != null` (`L470`).
   - **Hệ quả:** Hành khách có chuyến chờ xác minh (`pendingClaimCount > 0`) không thể lấy `bookingPassengerId` từ bất kỳ API hành khách nào để hoàn tất `/claims/verify`.
   - **Sửa đề xuất cho BE:** (a) Bổ sung `bookingPassengerId` vào `ClaimRequestResponse` (và/hoặc cho phép `verifyBookingClaim` nhận `challengeId`), VÀ/HOẶC (b) bổ sung `GET /api/passenger/me/claims/pending` hoặc bao gồm liên kết `PENDING_VERIFICATION` trong `GET /api/passenger/me/trips` (kèm `linkStatus = 'PENDING_VERIFICATION'` và `myBookingPassengerId`, không mở quyền truy cập chi tiết/QR cho tới khi `ACTIVE`). FE Wave 0 đã chuẩn bị sẵn giải mã `bookingPassengerId` tùy chọn trên `ClaimRequestResponse` và nút `"Xác minh liên kết OTP"` cho mọi chuyến có `linkStatus = 'PENDING_VERIFICATION'`.

---

## Phần E — Đối chiếu nghiệm thu BE PR #146 (`ed35ca65..bd1d79d9`, 2026-12-28)

Đã kiểm tra toàn bộ diff `git diff ed35ca65..bd1d79d9` (`2a48aa38` + `8e1b7841` trên `origin/main`) và đồng bộ FE tương ứng.

### 1. Bảng trạng thái 29 hạng mục (`BE-01..BE-29`)
| Nhóm | Hạng mục | Trạng thái trên `bd1d79d9` | Ghi chú kiểm tra & phần còn tồn đọng (nếu có) |
|---|---|---|---|
| **P0** | `BE-01`, `BE-02`, `BE-06`, `BE-07`, `BE-08`, `BE-14`, `BE-25` | **Đã sửa ✅** | Đủ cả 7/7 P0. `CruiseEconomicsEngine.solveBreakEven` đã chạy DP 1 lượt có kiểm tra `offeringCap` qua `maxAllowed` (nhanh & chính xác). Lưu ý nhỏ: `BE-14` chưa bắt buộc kiểm tra `req.revision()` đầu vào. |
| **P1** | `BE-03`, `BE-04`, `BE-05`, `BE-10`, `BE-11`, `BE-12`, `BE-17`, `BE-23`, `BE-26`, `BE-27` | **Đã sửa ✅** | Đủ 10 P1 trọng yếu (`BE-11`: `AccountService.disable()` tại L342 đã có sẵn lệnh thu hồi `offline_session`, kết hợp `changePassword` + `reset(ACTIVE)` và giữ hợp đồng IAM-05 A21 cho JWT online). Lưu ý nhỏ ở `BE-26`: `rawLocationCache` hiện lưu cả phản hồi lỗi tạm thời (`null`) trong 10 phút — nên chỉ cache khi có dữ liệu hợp lệ. |
| **P1** | `BE-15` | **Sửa một phần ⚠️** | Đã sửa `ACTUAL_COMPLETION` dùng `COALESCE(c.actual_return_at, c.updated_at)`. Chưa bổ sung `ReportMetadata.ignoredFilters` / chưa đồng bộ bộ lọc cho `settleCounts` và `commissionBySupplier`. |
| **P1** | `BE-16` | **Sửa một phần ⚠️** | **Cần sửa nốt sớm:** Trong `ReportingSettlementService` (`L629-670`), chỉ mới đổi `distinctServed` sang `sue.occurred_at` khi `dateBasis=USAGE_OCCURRED`; 3 truy vấn ngay bên dưới (`validUsageEvents`, `totalProductQty`, `distinctAttended`) vẫn đang lọc cứng trên `c.departure_at`, gây lệch số liệu giữa các KPI trong cùng 1 màn hình Supplier Analytics. |
| **P1** | `BE-18` | **Sửa một phần ⚠️** | Đã chặn hạ trạng thái profile `APPROVED` khi `STANDARD_APPROVED` (`409 STANDARD_APPROVED_PROFILE_IMMUTABLE`). Chưa trả cột `standardEligibility` trong `ModelVersion` DTO. |
| **P1** | `BE-19` | **Sửa một phần ⚠️** | Đã kiểm tra `model_version_id` hiện hành cho bảo trì `CABIN`/`AREA` và đưa `PENDING_APPROVAL` vào `findAffectedCommittedCruises`. Chưa kiểm tra `revision`/chặn hủy bảo trì quá khứ ở `cancelMaintenanceBlock`. |
| **P1** | `BE-20` | **Sửa một phần ⚠️** | Đã dọn `cruise_cabin_price` mồ côi trong `reconcileCabins` và chặn sửa `upsertInspectionItem` khi chuyến `IN_PROGRESS`/`COMPLETED`/`CANCELLED`. Còn thiếu: kiểm tra `placement`/`menu` trong `addOffering` và kiểm tra điểm dừng khi đổi `scopeCountry` trong `patchCruiseDraft`. |
| **P1** | `BE-21` | **Sửa một phần ⚠️** | Đã thêm `op.status = 'ACTIVE'` trong `FleetDevices.move`. Còn thiếu: kiểm tra NCC `ACTIVE` trong `FleetLocations.placeOnboard`, `ACTIVE` trong `setDeviceOfferingScope`, và `op.status = 'ACTIVE'` trong `eligibleActivitiesForStop`. |
| **P1** | `BE-22` | **Sửa một phần ⚠️** | Đã chặn `upsertShoreTerms` trên dịch vụ `RETIRED`, ngày đảo ngược và `confirmedCapacity <= 0`. Còn thiếu: kiểm tra `sale_close_at > newDepartureAt`, `revision` ở `patchPort`, fingerprint retry ở `createTimingIncident`, và kiểm tra thứ tự `seq+1` / `ACTUAL_DISEMBARK < ACTUAL_RETURN_TO_SHIP`. |
| **P1** | **`BE-29`** | **Chưa sửa ❌** | **Tác động trực tiếp luồng hành khách:** `ClaimRequestResponse` vẫn chỉ trả `(challengeId, destinationMasked, expiresAt)` thiếu `bookingPassengerId`, và `GET /api/passenger/me/trips` vẫn chỉ lọc `ACTIVE`. Hành khách có `pendingClaimCount > 0` vẫn bị bế tắc khi tự xác minh OTP liên kết chuyến. |
| **P1/P2** | `BE-09`, `BE-28` | **Chưa sửa ❌** | `BE-09` (`identity_write_lock` trigger) và `BE-28` (N+1 trong `listCruises`/`publicCruises`/`toCabinProfile`) chưa có trong PR #146. |
| **P2** | `BE-13` | **Sửa một phần ⚠️** | Đã escape LIKE cho 5/7 truy vấn (`lookupSuppliersForAdmin`, `listTemplates`, `listMyBookings`, `listMyPersonalTrips`, `listBankTransactions`). Còn 2 truy vấn: `ItineraryService.listSupplierScopedCruises` và `ReportingSettlementService.supplierPayables`. |
| **P2** | `BE-24` | **Sửa một phần ⚠️** | Đã sửa `CruiseRevisionResponseAdvice` (+2 preview), `SupplierCatalog.edit/transition` trả đủ `capabilities`, và `listOfficialBulletins` trả `impactedCruiseAlertCount` thực. Còn thiếu: chặn `reviewAlert` trên cảnh báo `RETRACTED`/`SUPERSEDED`/`EXPIRED` và chặn `terminate`/`retire` NCC khi có chuyến `PENDING_APPROVAL`. |

### 2. Bổ sung phía FE đã hoàn tất để đồng bộ với PR #146
- **WebBooking:** Map mã `409 PAYMENT_EXCEPTION_REQUIRES_RECONCILIATION` (`BE-23`), khóa nút tự hủy trên `evaluateCancelActionGuard` khi đơn có `paymentStatus` là `EXCEPTION`/`REFUND_REQUIRED`, hiển thị `actualStartAt` & `actualCompletionAt` thực tế ở trang chi tiết chuyến hành khách (`BE-03`), chặn đổi mật khẩu trùng mật khẩu cũ ngay tại client `changeCleanCorePassword` (`BE-11`), và giải mã `correlationId` nội bộ khi gặp HTTP 500 (`BE-04`).
- **WebAdmin:** Map mã `INVALID_PORT_COUNTRY` (`BE-05`), `STANDARD_APPROVED_PROFILE_IMMUTABLE` (`BE-18`), cập nhật thông báo trùng bảo trì bao gồm chuyến `PENDING_APPROVAL` (`BE-19`), khóa chế độ chỉnh sửa điều kiện bờ thành chỉ-xem đối với dịch vụ `RETIRED` (`BE-22`), cập nhật nhãn `ACTUAL_COMPLETION` theo ngày kết thúc thực tế (`BE-15`), và giải mã `correlationId` nội bộ trên HTTP 500 (`BE-04`).
