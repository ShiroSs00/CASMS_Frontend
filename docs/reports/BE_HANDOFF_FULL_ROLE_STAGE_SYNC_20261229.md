# BE Handoff — Đồng Bộ Toàn Diện 9 Vai Trò & Giai Đoạn 0–5 (Sau PR #150)

- **Ngày lập**: 29/12/2026
- **Baseline đối chiếu Backend**: `CASMS_Backend` nhánh `origin/main` commit **`0affed6a`** (đã bao gồm **PR #150 — Wave 2 `BE-W2-01..10` & `BE-PLAN-01..06`**, Flyway `V48`).
- **Trạng thái phía Frontend (`CASMS_Frontend`)**: Toàn bộ hạng mục `[FE]` và phần FE của `[FE+BE Sync]` đã được triển khai đồng bộ trên cả `CASMS_WebAdmin` và `CASMS_WebBooking`, sẵn sàng hoạt động ngay khi BE hoàn tất các hạng mục dưới đây.
- **Mục tiêu tài liệu**: Chỉ liệt kê **18 hạng mục `[BE]` còn tồn đọng** sau PR #150 (`5 P0`, `12 P1`, `1 P2 gộp 7 mục`), đã loại trừ hoàn toàn các đầu việc PR #150 đã xử lý để tránh làm trùng.

---

## 0. Các Hạng Mục Đã Được PR #150 (`0affed6a`) Xử Lý (KHÔNG Cần Làm Lại)

Đội FE đã kiểm tra trực tiếp mã nguồn `be01a` @ `0affed6a` và xác nhận các điểm sau đã hoàn tất ở BE và đã được đồng bộ phía FE:

| Mã audit cũ | Mã PR #150 | Trạng thái | Ghi chú đồng bộ FE |
|---|---|---|---|
| **S4-10** | `BE-W2-02` | Đã đóng | FE đã nối `POST /api/internal/finance/reconciliations/{id}/resolve` trong ngăn kéo chi tiết đối soát của `FinanceOverviewView.tsx` + mở `FinanceOperationsPage.tsx`. |
| **S5-06** | `BE-W2-06` | Đã đóng | FE đã đồng bộ `allowedActions = []` khi `paymentStatus == EXCEPTION`, xử lý `EXPIRED` & `PassengerQrPolicy`. |
| **S3-04** | `BE-PLAN-03` | Đã đóng | `ItineraryService.createTemplateVersion` & `materializeForNewCruise` đã validate và copy `standardRegulationIds`. |
| **S3-05** | `BE-PLAN-02` | Đã đóng | `commitItineraryChange` đã chặn đủ 6 blocker vật lý (gồm `TOUR_LOCATION_MISMATCH`) + `RESOURCE_TIME_CONFLICT`. |
| **S5-12 (một phần)** | `BE-W2-04` | Đã đóng một phần | `PassengerWorkspaceService.shipMap` đã chặn `%BRIDGE%` và `%wheelhouse%` (phần `TECH%` & `modelCabinCode` giữ ở `BE-R3-18`). |
| — | `BE-W2-01, 03, 05, 07, 08, 09, 10` & `BE-PLAN-01, 04, 05, 06` | Đã đóng | FE đã đồng bộ thông báo lỗi `429` đăng nhập (`BE-W2-10`), `SALE_WINDOW_CLOSED` (`BE-W2-09`), `ONBOARD_PLACEMENT_INVALID`/`REQUIRED` (`BE-PLAN-01`), `PACKAGE_CAPACITY_INSUFFICIENT` (`BE-PLAN-05`), `REDUCE_MAX_PASSENGERS`/`UPDATE_ITINERARY_LEGS` (`BE-PLAN-06`). |

---

## 1. Nhóm P0 — Bắt Buộc Xử Lý Ngay (5 Hạng Mục)

> Các lỗi gây crash HTTP 500, rò rỉ phiên ngoại tuyến sau đổi vai trò, khóa chết (deadlock) vòng đời tài khoản/bàn giao nhân sự hoặc ghi đè mất cấu hình POS.

### `BE-R3-01` (Audit `S4-01`) — Crash SQL 500 tại `GET /api/ops/weather-bulletins`
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/WeatherMonitoringService.java:L570-595` (`listOfficialBulletins`).
- **Nguyên nhân**: Truy vấn đếm cảnh báo liên kết dùng sai tên cột `bulletin_id` (`SELECT bulletin_id, count(*)::int AS cnt FROM casms_core.weather_alert WHERE bulletin_id IS NOT NULL GROUP BY bulletin_id`), trong khi schema Flyway `V39` và các câu truy vấn khác trong chính file này (`L612`, `L1100`, `L1147`) định nghĩa tên cột là **`weather_bulletin_id`**.
- **Yêu cầu sửa**:
  - Đổi `bulletin_id` → `weather_bulletin_id` tại `L586`, `L588`, `L589` và `uuid(cRow, "weather_bulletin_id")` tại `L591`.
- **Nghiệm thu**: `GET /api/ops/weather-bulletins` (với `status` rỗng, `ACTIVE`, `RETRACTED`) trả `200 OK` kèm đúng `affectedAlertCount`, không ném `BadSqlGrammarException`.

---

### `BE-R3-02` (Audit `S0-01`) — `AccountService.changeRole` không thu hồi `offline_session`
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/AccountService.java:L327-366` (`changeRole`).
- **Nguyên nhân**: Khi đổi vai trò (ví dụ hạ từ `STAFF_MANAGER`/`OPERATIONS_MANAGER` sang vai trò khác), `changeRole` có tăng `auth_version` để vô hiệu JWT trực tuyến, nhưng **không** thu hồi `casms_core.offline_session` (khác với `changePassword:L177`, `reset:L238`, `disableUser:L402`). Nhân sự bị đổi vai trò vẫn có thể đồng bộ batch ngoại tuyến bằng phiên POS còn hạn.
- **Yêu cầu sửa**:
  - Trong cùng transaction của `changeRole`, sau khi cập nhật `app_user`, thực thi:
    ```sql
    UPDATE casms_core.offline_session
    SET status = 'REVOKED'
    WHERE actor_user_id = ? AND status = 'ACTIVE'
    ```
- **Nghiệm thu**: Đổi vai trò tài khoản đang có `offline_session` `ACTIVE` → toàn bộ phiên đó chuyển sang `REVOKED`; request đồng bộ dùng phiên cũ bị từ chối `401`/`403`.

---

### `BE-R3-03` (Audit `S0-02`) — Deadlock vĩnh viễn khi vô hiệu hóa tài khoản đang `PENDING`
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/AccountService.java:L369-435` (`disableUser`, `enableUser`) & `reset` (`L210-250`).
- **Nguyên nhân**: `disableUser` xóa toàn bộ `user_invite` và đặt `status = 'DISABLED'`. Vì tài khoản `PENDING` chưa từng đặt mật khẩu (`password_hash IS NULL`), về sau:
  - `enableUser` chặn bằng `409 CREDENTIAL_REQUIRED` (`L431`).
  - `reset` (cấp lại mã kích hoạt) chỉ chấp nhận tài khoản `ACTIVE`/`PENDING`, từ chối tài khoản `DISABLED` bằng `404`.
  - Kết quả: tài khoản không bao giờ kích hoạt lại được và cũng giữ vĩnh viễn `username`/`email`.
- **Yêu cầu sửa** (chọn 1 trong 2 phương án sạch, ưu tiên Phương án A):
  - **Phương án A (Khuyến nghị)**: Cho phép `POST /api/admin/users/{id}/reset` (cấp lại mã kích hoạt) hoạt động trên tài khoản `DISABLED` nội bộ/đối tác (nếu `supplier` đang `ACTIVE` đối với `SUPPLIER`), chuyển trạng thái tài khoản từ `DISABLED` → `PENDING`, tăng `auth_version` và phát hành `user_invite` mới.
  - **Phương án B**: Cho phép `enableUser` khi `password_hash IS NULL` chuyển về `PENDING` và phát hành `user_invite` mới (trả về mã mời một lần hoặc buộc Admin bấm "Cấp lại mã kích hoạt").
- **Nghiệm thu**: Tạo user mới (`PENDING`) → `disableUser` → khôi phục thành công qua `reset` (hoặc `enableUser`) → kích hoạt đặt mật khẩu đăng nhập bình thường.

---

### `BE-R3-04` (Audit `S0-03`) — Deadlock bàn giao `CRUISE_MANAGER` / `ACTIVITY_SERVICE_MANAGER` ngoài trạng thái `DRAFT`
- **Vị trí**:
  - `be01a/src/main/java/com/casms/coreiam/AccountService.java:L454-490` (`collectOperationalBlockers`)
  - `be01a/src/main/java/com/casms/coreiam/CruisePlanningService.java:L1023-1056` (`assignManager`)
- **Nguyên nhân**: `collectOperationalBlockers` chặn `disableUser`/`changeRole` đối với mọi phân công chuyến có `status NOT IN ('COMPLETED', 'CANCELLED')`. Tuy nhiên `assignManager` gọi `lockEditableCruise(cruiseId)` (chỉ cho phép `DRAFT`) đối với `CRUISE_MANAGER` và `ACTIVITY_SERVICE_MANAGER`. Khi nhân sự nghỉ việc hoặc tài khoản bị lộ trong lúc chuyến đang `PENDING_APPROVAL`, `APPROVED` hoặc `IN_PROGRESS`, không ai có thể bàn giao để gỡ blocker và vô hiệu hóa tài khoản.
- **Yêu cầu sửa**:
  - Trong `CruisePlanningService.assignManager`:
    - Cho phép `OPERATIONS_MANAGER` bàn giao `CRUISE_MANAGER` (và bàn giao khẩn `ACTIVITY_SERVICE_MANAGER` khi chuyến đã qua `DRAFT`, hoặc cho cả `CRUISE_MANAGER` đang phụ trách chuyến bàn giao `ACTIVITY_SERVICE_MANAGER`) trên mọi chuyến có `status NOT IN ('COMPLETED', 'CANCELLED')` bằng cách khóa `lockCruiseAndShip(cruiseId)` thay vì `lockEditableCruise(cruiseId)`.
    - Giữ nguyên toàn bộ kiểm tra tách biệt nhiệm vụ (`!manages_ship`, `role == type`, `status == 'ACTIVE'`), không làm thay đổi snapshot lịch trình/giá/phê duyệt của chuyến, và ghi `audit_log` đầy đủ cho thao tác bàn giao.
- **Nghiệm thu**: Với chuyến ở `PENDING_APPROVAL`, `APPROVED`, `IN_PROGRESS`, OPS bàn giao được `CRUISE_MANAGER`/`ACTIVITY_SERVICE_MANAGER` sang nhân sự thay thế → sau đó Admin vô hiệu hóa/đổi vai trò nhân sự cũ thành công (hết blocker).

---

### `BE-R3-05` (Audit `S2-06`) — Thiếu API đọc phạm vi dịch vụ POS (`offering-scope`) & không chặn thiết bị `RETIRED`
- **Vị trí**:
  - `be01a/src/main/java/com/casms/coreiam/TripOperationsService.java:L619-662` (`setDeviceOfferingScope`)
  - `be01a/src/main/java/com/casms/coreiam/TripOperationsApi.java` & `FleetDtos.java` (`Device`)
- **Nguyên nhân**:
  1. BE mới có `PUT /api/ships/{shipId}/pos-devices/{deviceId}/offering-scope` (replace-all), **chưa có `GET`** và `FleetDtos.Device` chưa trả danh sách `offeringIds` đang gán. Khi người dùng mở modal cấu hình trên `ShipsWorkspacePage`, FE không thể nạp danh sách đã chọn trước đó nên nếu chỉ tích thêm 1 dịch vụ sẽ vô tình xóa sạch các dịch vụ cũ.
  2. `setDeviceOfferingScope` (`L625`) chỉ kiểm tra thiết bị tồn tại trên tàu (`SELECT id FROM casms_core.pos_device WHERE id = ? AND ship_id = ?`), **không** kiểm tra `status = 'ACTIVE'` (khác với `provisionDeviceCredential:L226`), cho phép gán phạm vi cho thiết bị đã `RETIRED`/`INACTIVE`.
- **Yêu cầu sửa**:
  1. Bổ sung `GET /api/ships/{shipId}/pos-devices/{deviceId}/offering-scope` trả `PosDeviceOfferingScopeView { deviceId, shipId, offeringIds }` (cho các vai trò `OPERATIONS_MANAGER`, `ACTIVITY_SERVICE_MANAGER`, `SHIP_MANAGER` với đúng scope tàu), **và/hoặc** trả thêm trường `offeringIds: List<UUID>` trong `FleetDtos.Device`.
  2. Trong `setDeviceOfferingScope`, kiểm tra `if (!"ACTIVE".equals(string(device, "status"))) throw error(CONFLICT);` (hoặc mã lỗi `POS_DEVICE_NOT_ACTIVE`).
- **Nghiệm thu**: `GET` trả đúng danh sách `offeringIds` sau khi `PUT`; gọi `PUT` trên thiết bị `RETIRED`/`INACTIVE` trả `409`.

---

## 2. Nhóm P1 — Đồng Bộ Hợp Đồng, Tồn Kho, RBAC & Số Liệu (12 Hạng Mục)

### `BE-R3-06` (Audit `S0-08`) — CORS chưa expose header `Date`
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/CoreSecurity.java:L64`.
- **Hiện trạng**: `cfg.setExposedHeaders(List.of("X-Cruise-Revision", "ETag", "Content-Disposition", "X-Asset-Sha256"));`
- **Yêu cầu sửa**: Bổ sung `"Date"` vào danh sách `ExposedHeaders` để `CASMS_WebAdmin` và `CASMS_WebBooking` đọc được `response.headers.get('date')` khi triển khai khác origin (Vercel → EC2 API), giữ đồng bộ đếm ngược giữ chỗ thanh toán, OTP và tự động đăng xuất JWT khi đồng hồ thiết bị khách bị lệch.
- **Nghiệm thu**: Preflight/response cross-origin chứa `Access-Control-Expose-Headers` có `Date`.

---

### `BE-R3-07` (Audit `S0-04`) — Thiếu API đọc danh sách quyền năng lực đội tàu (`fleet_capability`)
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/AccountService.java:L757-810`, `FleetApi.java:L402-415`, `CoreApi.java` (`/auth/me`), `RbacAdminApi.java` (`/admin/users`).
- **Nguyên nhân**: BE đã có `POST /api/fleet-capabilities/{userId}` và `DELETE /api/fleet-capabilities/{userId}/{capability}` cho `SHIP_MANAGER_REASSIGN` và `SHIP_DECOMMISSION`, nhưng không có API đọc nào trả các capability đang được cấp. FE không thể hiển thị trạng thái đã cấp/chưa cấp cho Admin, và không thể ẩn nút bàn giao/thanh lý tàu trên `ShipsWorkspacePage` khi OPS chưa được cấp quyền (dẫn tới bấm bị 403).
- **Yêu cầu sửa**:
  - Trả thêm `fleetCapabilities: List<String>` trong DTO `/api/auth/me` và trong từng dòng `AdminUserView` của `GET /api/admin/users` (và tùy chọn thêm `GET /api/fleet-capabilities/{userId}` cho `ADMIN`).
- **Nghiệm thu**: Sau khi `POST`/`DELETE` capability, `/api/auth/me` và `/api/admin/users` phản ánh ngay danh sách `fleetCapabilities`.

---

### `BE-R3-08` (Audit `S0-07`, `S1-01`, `S1-02`, `S5-11`) — 4 lỗi điều kiện SQL trên Dashboard & Trang chủ Hành khách
1. **Admin Dashboard `activeCruiseAssignments`** (`ReportingSettlementService.java:L2165`):
   - Hiện tại: `SELECT count(*) FROM casms_core.cruise_manager WHERE active = true` (đếm cả chuyến đã `COMPLETED`/`CANCELLED`, lệch với `AccountService.listUsers`).
   - Sửa: `JOIN casms_core.cruise c ON c.id = cm.cruise_id WHERE cm.active = true AND c.status NOT IN ('COMPLETED', 'CANCELLED')`.
2. **Ship Manager Dashboard `pInsp`** (`ReportingSettlementService.java:L2089`):
   - Hiện tại: `SELECT count(*) FROM casms_core.ship_inspection WHERE ship_id = ? AND status <> 'READY'` (đếm cả chuyến `CANCELLED`/`COMPLETED` → cảnh báo giả `PENDING_INSPECTIONS`).
   - Sửa: `JOIN casms_core.cruise c ON c.id = si.cruise_id WHERE si.ship_id = ? AND si.status <> 'READY' AND c.status NOT IN ('CANCELLED', 'COMPLETED')`.
3. **Finance Dashboard `matchedReceipts` (`PAYMENT_RECEIVED`) & kỳ rỗng `dataCompleteness`** (`ReportingSettlementService.java:L1230, L1322-1333`):
   - Hiện tại: (a) nhánh `PAYMENT_RECEIVED` không lọc `c.status IN ('APPROVED','IN_PROGRESS','COMPLETED')`, khiến giao dịch của chuyến `CANCELLED` vẫn cộng vào `matchedReceipts`; (b) `allCompletedAndVerified = !cruises.isEmpty()` làm kỳ không có chuyến nào bị đánh dấu `INCOMPLETE`.
   - Sửa: Bổ sung `AND c.status IN ('APPROVED','IN_PROGRESS','COMPLETED')` khi `normalizedStatus == null` (đồng nhất với tập chuyến hợp lệ của Finance Dashboard); và trả `dataCompleteness = "COMPLETE"` (hoặc `"EMPTY"`) khi `cruises.isEmpty()` thay vì `"INCOMPLETE"`.
4. **Passenger Home (`PassengerWorkspaceService.java:L75-96` & `PassengerIdentityService.java:L1057-1065`)**:
   - (a) `L75`: chuyến `IN_PROGRESS` mà tài khoản chỉ là người đặt hộ trẻ em (`isBooker && !isParticipant && !managedCompanions.isEmpty()`) đang bị rơi khỏi `currentTrip`/`upcomingTripCount` — cần giữ lại trong danh sách chuyến hiện tại/sắp tới của người giám hộ.
   - (b) `PassengerIdentityService.java:L1057-1065`: thêm `AND pe.status = 'ACTIVE'` khi tính `activeEntitlementCount` (đồng bộ với `ent_cnt` ở `L1076`).
   - (c) `PassengerWorkspaceService.java:L89-95`: `pendingClaims` cần loại trừ chuyến `CANCELLED` (`JOIN casms_core.booking b ... JOIN casms_core.cruise c ... AND c.status <> 'CANCELLED' AND b.booking_status = 'CONFIRMED'`).

---

### `BE-R3-09` (Audit `S2-01`) — Xung đột quyền `ADMIN` trên luồng chuyển đổi mô hình tàu (Model Cutover)
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/FleetShips.java:L44-46, L545-555` và `FleetAccess.java:L25`.
- **Nguyên nhân**: `dryRunModelCutover` (`L546`) và `applyModelCutover` (`L554`) cho phép `OPERATIONS_MANAGER, ADMIN`, nhưng `FleetShips.list` (`L45`) và `FleetAccess.authorizeShip` (`L25`) không có `ADMIN` (trả `403`). Do đó `ADMIN` không thể liệt kê tàu hoặc xem `model-bindings` để thực hiện cutover.
- **Yêu cầu sửa**:
  - Thống nhất chính sách RBAC:
    - Hoặc giữ cutover thuần cho `OPERATIONS_MANAGER` (bỏ `ADMIN` khỏi `dryRunModelCutover`/`applyModelCutover` cho nhất quán với toàn bộ nghiệp vụ đội tàu),
    - Hoặc cấp quyền đọc `list`/`get`/`listModelBindings` cho `ADMIN` nếu muốn `ADMIN` có thể chạy cutover trực tiếp.
  - Cập nhật lại `BE03_API_INVENTORY.md` và thông báo FE nếu mở cho `ADMIN` (hiện FE đã gắn UI cutover cho `OPERATIONS_MANAGER` trên `ShipsWorkspacePage.tsx`).

---

### `BE-R3-10` (Audit `S2-02`) — Vô hiệu hóa hạng phòng (`cabin_type`) không kiểm tra tham chiếu đang sử dụng
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/CruisePlanningService.java:L113-130` (`updateCabinType`).
- **Nguyên nhân**: Khi `ADMIN` đổi `status = 'INACTIVE'`, BE không kiểm tra xem `cabin_type` có đang được tham chiếu bởi `ship_model_cabin_profile` (trên phiên bản mô hình đang hoạt động), `ship_cabin` (`ACTIVE`), hay `cruise_cabin` của chuyến chưa kết thúc hay không.
- **Yêu cầu sửa**: Trước khi chuyển `ACTIVE` → `INACTIVE`, kiểm tra các tham chiếu đang hiệu lực trên `ship_model_cabin_profile`, `ship_cabin`, `cruise_cabin` (chuyến `NOT IN ('COMPLETED','CANCELLED')`). Nếu có, trả `409 CABIN_TYPE_IN_USE`.

---

### `BE-R3-11` (Audit `S2-07`) — Bảo trì khu vực (`AREA`) bỏ sót dịch vụ `FULL_VOYAGE` & lỗi thời gian/đồng hồ
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/FleetCapacityAndMaintenanceService.java:L57-145, L302-335`.
- **Nguyên nhân**:
  1. `findAffectedCommittedCruises` nhánh `AREA` (`L323-335`) chỉ join qua `offering_window`, bỏ sót hoàn toàn các `cruise_offering` gắn trực tiếp vào `offering_placement.ship_area_id` không có `offering_window` (chế độ `FULL_VOYAGE`).
  2. `createMaintenanceBlock` (`L65-69`) không chặn `endsAt <= clock.now()` (cho phép tạo lịch bảo trì hoàn toàn ở quá khứ).
  3. `cancelMaintenanceBlock` (`L132`) dùng `Instant.now()` thay vì `BookingClock` (`clock.now()`), gây sai lệch với các test/môi trường clock-shifted.
- **Yêu cầu sửa**:
  1. Trong nhánh `AREA`, bổ sung `UNION` kiểm tra `cruise_offering co JOIN offering_placement op ON op.id = co.placement_id JOIN cruise c ON c.id = co.cruise_id` khi không có `offering_window` và `[c.departure_at, c.return_at)` giao `[startsAt, endsAt)`.
  2. Inject `BookingClock` vào `FleetCapacityAndMaintenanceService`; chặn `!endsAt.isAfter(clock.now())` bằng `400` khi tạo mới và thay `Instant.now()` ở `L132` bằng `clock.now()`.

---

### `BE-R3-12` (Audit `S2-10`) — `retireOnboardPlacement` thiếu khóa chuyến, thiếu kiểm tra `PENDING_APPROVAL` và không dọn `pos_device_offering_scope`
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/FleetLocations.java:L283-308` (`retireOnboardPlacement`).
- **Yêu cầu sửa**:
  - Đồng bộ chặt với `updateOnboardPlacement` (`L218-270`): khóa các chuyến liên quan (`FOR UPDATE`), chặn `409` nếu placement đang được tham chiếu trên chuyến ở trạng thái `PENDING_APPROVAL`, `APPROVED`, hoặc `IN_PROGRESS`, và sau khi retire thành công thì xóa các dòng `pos_device_offering_scope` mồ côi nếu không còn placement `ACTIVE` nào khác của dịch vụ đó trên cùng khu vực/tàu.

---

### `BE-R3-13` (Audit `S3-11`) — 3 điểm thiếu nhất quán RBAC & Khóa lạc quan ở giai đoạn Lập kế hoạch
1. **`CruisePlanningService.assignManager` (`L1038`)**: Khi `assignmentType == 'STAFF_MANAGER'`, hiện bỏ qua kiểm tra `If-Match` / `expectedRevision` của chuyến — cần đồng bộ kiểm tra revision nếu client truyền header `If-Match`.
2. **`ItineraryService.refreshWeatherReferences` (`L2090`) & `createWeatherReview` (`L2146`)**: Bổ sung chặn `409` nếu chuyến đã ở trạng thái `COMPLETED` hoặc `CANCELLED`.
3. **`ItineraryService.retireRouteLeg` (`L346-360`)**: Bổ sung kiểm tra chặng đã `RETIRED` (trả `409` thay vì cập nhật lại) và chặn ngừng áp dụng khi chặng đang gắn trên chuyến ở trạng thái `PENDING_APPROVAL` (tương tự `APPROVED`/`IN_PROGRESS`).

---

### `BE-R3-14` (Audit `S5-02` & `S5-03`) — Giải phóng tồn phòng giữ chỗ hết hạn tức thì & đồng bộ `SOLD_OUT`
- **Vị trí**:
  - `be01a/src/main/java/com/casms/coreiam/BookingPaymentService.java:L975-1015` (`isCabinAvailable`, `verifyRemainingPassengerAndOfferingCapacity`)
  - `be01a/src/main/java/com/casms/coreiam/CruisePlanningService.java:L2221-2260, L2370-2445, L2550-2575, L3095-3130`
- **Nguyên nhân**:
  1. (`S5-02`): Các truy vấn kiểm tra phòng trống và sức chứa còn lại đếm `allocation_status IN ('HELD','CONFIRMED')` và `booking_status IN ('PENDING_PAYMENT','CONFIRMED')` mà không loại trừ giữ chỗ đã quá hạn (`b.booking_status = 'PENDING_PAYMENT' AND b.hold_expires_at <= clock.now()`). Do đó sau khi đơn hết hạn giữ chỗ, phòng vẫn bị khóa tới 60 giây chờ scheduler.
  2. (`S5-03`): Khi `remainingPaxCap > 0` nhưng nhỏ hơn `minAvailCabinOcc` (ví dụ chuyến còn 1 suất sức chứa nhưng phòng trống nhỏ nhất có `min_occupancy = 2`), `CruisePlanningService` vẫn giữ `effectiveSaleState = OPEN`, `sellable = true` nhưng `transactionReady = false`, khiến khách thấy nhãn *"Chỉ xem giá · Chưa nhận đặt chỗ"* thay vì *"Hết chỗ"*.
- **Yêu cầu sửa**:
  1. Join `casms_core.booking b` và bổ sung điều kiện `AND NOT (b.booking_status = 'PENDING_PAYMENT' AND b.hold_expires_at <= ?)` (với `clock.now()`) vào mọi truy vấn kiểm tra phòng trống, `remainingPassengerCapacity` và `offering_capacity_limit` ở cả `BookingPaymentService` lẫn `CruisePlanningService`. (Nếu gặp giữ chỗ quá hạn trong lúc tạo đơn mới trên cùng phòng, có thể chủ động expire giữ chỗ cũ trong cùng transaction khóa chuyến/phòng.)
  2. Đồng bộ logic `effectiveSaleState` và `sellable` ở danh mục công khai (`listPublicCruises`, `getPublicCruiseDetail`, `listPublicAvailableCabins`): coi là `SOLD_OUT` (`sellable = false`) khi `availCabins == 0 || remainingPax == 0 || minAvailCabinOcc == null || remainingPax < minAvailCabinOcc`.

---

### `BE-R3-15` (Audit `S5-07`) — Thu hẹp quyền cấp/xoay vòng/thu hồi QR của Người đặt hộ với Hành khách người lớn độc lập
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/TripOperationsService.java:L134-215` (`issuePassengerQr`, `revokePassengerQr`).
- **Nguyên nhân**: Hiện tại khi `actor.role() == PASSENGER`, điều kiện `if (!actor.id().equals(uuid(booking, "booker_user_id")) && !isActiveLinkedPassenger(actor.id(), passengerId))` cho phép người đặt hộ cấp/xoay vòng/thu hồi QR của **mọi hành khách người lớn độc lập** trong đơn (làm vô hiệu mã QR mà hành khách đó đang cầm). Điều này trái với quy tắc quyền riêng tư trên `PassengerWorkspaceService.java` (chỉ quản lý bản thân và `MANAGED_COMPANION`).
- **Yêu cầu sửa**:
  - Khi `actor.role() == PASSENGER`, chỉ cho phép nếu **một trong hai** điều kiện đúng:
    1. `isActiveLinkedPassenger(actor.id(), passengerId)` (chính hành khách đã liên kết `ACTIVE`), HOẶC
    2. Hành khách đích có liên kết `link_kind = 'MANAGED_COMPANION' AND managed_by_booker_id = actor.id() AND link_status = 'ACTIVE'` (trẻ em/người đi cùng do người đặt hộ quản lý).
  - Các hành khách người lớn khác trên cùng đơn → trả `403 FORBIDDEN`.
- **Nghiệm thu**: Người đặt hộ cấp/thu hồi được QR cho chính mình và `MANAGED_COMPANION`; gọi trên người lớn độc lập cùng đơn trả `403`.

---

### `BE-R3-16` (Audit `S5-10`) — Hardening luồng Nhận quyền chuyến đi (`BOOKING_CLAIM`)
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/PassengerIdentityService.java:L440-530` (`requestBookingClaim`, `verifyBookingClaim`).
- **Yêu cầu sửa**:
  1. Áp dụng `otpResendCooldownSeconds` (`L78`, mặc định 60s) cho mục đích `BOOKING_CLAIM`, trả `429 OTP_RESEND_COOLDOWN` khi yêu cầu gửi lại quá sớm (tránh spam SMS/email).
  2. Trong `requestBookingClaim`, nếu hành khách đích đã có liên kết `link_status = 'ACTIVE'` với chính `actor.id()`, từ chối bằng `409 ALREADY_LINKED` thay vì phát OTP thừa.
  3. Trong `verifyBookingClaim`, sau khi khóa dòng `booking_passenger_account_link` (`FOR UPDATE`), kiểm tra lại trạng thái `IDENTITY_CONFLICT` và đối chiếu lại `date_of_birth` (phòng trường hợp hồ sơ hoặc liên kết thay đổi giữa bước request và verify).

---

### `BE-R3-17` (Audit `S4-02`) — Bổ sung `returnReason` vào `CruiseDtos.CruiseCostView`
- **Vị trí**: `be01a/src/main/java/com/casms/coreiam/CruiseDtos.java:L95` (`CruiseCostView`) & điểm mapping trong `CruisePlanningService.java` / `ReportingSettlementService.java`.
- **Nguyên nhân**: Khi Tài chính bấm "Trả lại để bổ sung" (`POST /api/internal/finance/costs/{costId}/return`), lý do trả lại (`return_reason`) được lưu ở `cruise_cost` và chỉ trả trong `CruiseCostVerificationView` (API riêng của Tài chính). OPS xem chi phí trong Studio (`GET /api/cruises/{id}/costs`) không nhận được `returnReason` để biết cần chỉnh sửa gì trước khi nộp duyệt lại.
- **Yêu cầu sửa**: Bổ sung `String returnReason` (có thể kèm `Instant returnedAt`) vào `CruiseDtos.CruiseCostView`. (FE `planning-api.ts` và `StudioCommercialTab.tsx` đã sẵn sàng nhận và hiển thị ngay khi BE trả trường này.)

---

## 3. Nhóm P2 — Nâng Cao Đồng Bộ & Hoàn Thiện Trải Nghiệm (1 Hạng Mục Gộp 7 Điểm)

### `BE-R3-18` — Tổng hợp 7 điểm đồng bộ P2 theo từng vai trò

| # | Mã cũ | Vai trò | Vị trí (`be01a/.../coreiam/`) | Yêu cầu sửa gọn |
|---|---|---|---|---|
| 1 | `S1-03` | `SUPPLIER` | `ReportingSettlementService.java:L599-602` | Bộ đếm `expiringContracts` bổ sung cận dưới `AND valid_to >= ?` (`today`) để không gộp hợp đồng đã quá hạn vào nhóm "sắp hết hạn 30 ngày". |
| 2 | `S1-04` | `CRUISE_MANAGER` | `ReportingSettlementService.java:L1612-1688` (`cruiseManagerDashboard`) | Đồng bộ `openSaleCount` đếm theo `"OPEN".equals(saleState)` (giống `BE-W2-09` trên `operationsDashboard`) và phản ánh đủ các nhóm chặn readiness vào `blockerCount`. |
| 3 | `S2-04` | `OPS` / `SHIP_MANAGER` | `FleetShips.java:L284-322` (`history`) | `LEFT JOIN casms_core.app_user u ON u.id = a.manager_user_id` để trả thêm `managerUsername` trong `FleetDtos.Assignment` (hiện FE phải rơi về chuỗi dự phòng `"Chưa có tên đăng nhập"`). |
| 4 | `S2-05` | `ADMIN` / `OPS` | `FleetModels.java:L172-185` (`versions`) | Đổi sắp xếp từ `manifest_sha256` / `id` sang `version DESC` để trang đầu luôn hiển thị phiên bản mô hình mới nhất. |
| 5 | `S3-07` | `SUPPLIER` | `ItineraryService.java:L512-540` (`listSupplierScopedCruises`) | Xem xét mở rộng (hoặc cờ tùy chọn) để NCC có hợp đồng tour bờ `ACTIVE` tại cảng đích nhìn thấy chuyến `DRAFT` ghé cảng đó và chủ động xác nhận trước khi ASM gắn dịch vụ. |
| 6 | `S5-08` | `PASSENGER` | `PassengerIdentityService.java:L301-315` | Khi một SĐT mới được đặt ở ≥ 2 chuyến trước lúc kích hoạt OTP, bước kích hoạt tài khoản tự động liên kết/nâng cấp toàn bộ bản ghi `PENDING_VERIFICATION` khớp SĐT + danh tính thay vì để chuyến thứ 2 kẹt ở `PENDING_VERIFICATION`. |
| 7 | `S5-12` | `PASSENGER` | `PassengerWorkspaceService.java:L211-260, L450-465, L505-520` | (a) `loadPersonalEntitlements` (`L515`): suy diễn `USED`/`EXPIRED`/`REVOKED` từ lịch sử sử dụng POS & `valid_to` thay vì gán cứng `"HAS_ENTITLEMENT"`; (b) `loadTripItinerary` (`L457-459`): tính trễ cả theo giờ khởi hành; (c) `shipMap` (`L211-260`): đổi `<> 'TECH'` thành `NOT LIKE 'TECH%'` và bổ sung `modelCabinCode` vào `ShipMapCabinMarker` khi mã phòng vận hành khác mã mesh 3D. |

---

## 4. Ghi Chú Hợp Đồng & Checklist Khi Đội BE Bàn Giao Lại

- Khi hoàn tất bất kỳ nhóm nào (`P0` trước, rồi `P1`/`P2`), vui lòng ghi rõ commit/PR, Flyway version (nếu có migration `V49+`), và kết quả CI PostgreSQL regression.
- Đối với `BE-R3-05` (`GET .../offering-scope` hoặc `FleetDtos.Device.offeringIds`), `BE-R3-07` (`fleetCapabilities` trên `/auth/me` & `/admin/users`), và `BE-R3-17` (`CruiseCostView.returnReason`), đội FE chỉ cần gắn thêm đọc trường/endpoint trong 1 lượt đồng bộ nhỏ mà không làm vỡ tương thích ngược.
