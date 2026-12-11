# CASMS — MF2-FE-03 Backend Contract Handoff
## Required Backend Contracts for Finance Insurance Workspace (ASM → Finance → Ship Manager)

- **Ngày lập**: `2026-12-06`
- **BE Source of Truth đối chiếu**: `ShiroSs00/CASMS_Backend` `main` (`91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf`)
- **FE Branch**: `feat/mf2-fe-01-crm-v3-dispatch`

Backend hiện đã cung cấp `GET /api/cruise-plans/{cruiseId}/insurance` và `PUT /api/cruise-plans/{cruiseId}/insurance/baseline` (`CruiseInsuranceController.java`). Tuy nhiên, 5 contract đọc thiết yếu dưới đây chưa tồn tại hoặc chưa mở quyền hợp lệ cho `FINANCE_OFFICER`, chặn việc dựng Finance Insurance Workspace hoạt động thực tế mà không vượt quyền hay tạo UI giả.

---

### BE-MF2-04 — Finance Assigned Insurance Inbox (`BLOCKED_BE_FINANCE_INBOX`)

- **Hiện trạng BE**:
  - `StaffingWorkflowService.inbox()` / `pipeline()` không hỗ trợ `Role.FINANCE_OFFICER`.
  - `CruiseWorkHandoffService.inbox()` chỉ hỗ trợ `ASM` và `SHIP`.
  - `CruiseController.list()` từ chối `FINANCE_OFFICER` (`CruisePlanOperationsAccess.financeOnly(auth)`).
- **Yêu cầu contract**:
  - Endpoint đọc danh sách công việc bảo hiểm được giao riêng cho `FINANCE_OFFICER` đang đăng nhập (kiểm tra `AssignedCruiseManagers.exists(..., 'FINANCE_OFFICER')`).
  - Trả: `cruiseId`, `cruiseCode`, `cruiseName`, `requestId`, `workflowVersion`, `status` (`PENDING_FINANCE`, `PENDING_SHIP_REVIEW`, ...), `departureDatetime`, `returnDatetime`, `insuranceRevision`, `insuranceCurrent`, `returnReason` (khi Ship trả bằng `SHIP_RETURN_FINANCE`).

---

### BE-MF2-05 — Eligible Insurance Suppliers (`BLOCKED_BE_INSURANCE_SUPPLIER_SOURCE`)

- **Hiện trạng BE**:
  - `SupplierController` yêu cầu `SUPPLIER_READ`; `RolePermissionInitializer.java:490-502` không cấp `SUPPLIER_READ` cho `FINANCE_OFFICER`.
- **Yêu cầu contract**:
  - Endpoint đọc danh sách nhà cung cấp bảo hiểm đủ điều kiện dành riêng cho `FINANCE_OFFICER` được phân công (không mở `SUPPLIER_READ` toàn cục).
  - Áp đúng điều kiện của `CruiseInsuranceService.confirm()`: `status = 'ACTIVE'`, `verification_status = 'VERIFIED'`, có capability `'INSURANCE'`, không thuộc `CASMS_SIMULATION_ONLY`/`INTERNAL_SHIP`/`INTERNAL_FLEET`/`UNRESOLVED_SOURCE` và không thuộc `SupplierInternalShip`.
  - Trả tối thiểu: `supplierId`, `supplierName`, `status`, `verificationStatus`.

---

### BE-MF2-06 — Insurance Detail Readback (`BLOCKED_BE_INSURANCE_DETAIL_READBACK`)

- **Hiện trạng BE**:
  - `GET /api/cruise-plans/{cruiseId}/insurance` chỉ trả `View(programFingerprint, selectionId, current, revision)`.
- **Yêu cầu contract**:
  - Bổ sung chi tiết bản ghi `CruiseInsuranceSelection` hiện hành (`supplierId`, `supplierName`, `riskLevel`, `assessmentNote`, `premiumPerPersonDayVnd`, `sumInsuredVnd`, `validFrom`, `validTo`, `policyReference`, `coverageTerms`, `exclusions`, `confirmedAt`, `actorName`) để FE hỗ trợ xem lại hồ sơ đã xác nhận, đối chiếu sau timeout và xử lý hồ sơ bị Ship trả (`SHIP_RETURN_FINANCE`).

---

### BE-MF2-07 — Finance Program Context (`BLOCKED_BE_FINANCE_PROGRAM_CONTEXT`)

- **Hiện trạng BE**:
  - `CruiseController.detail()` chặn `FINANCE_OFFICER`; `FINANCE_OFFICER` không có `CRUISE_READ`, `ITINERARY_READ`, `ACTIVITY_READ`, `EXCURSION_READ`, `CRUISE_PREPARATION_READ`.
- **Yêu cầu contract**:
  - Endpoint đọc tóm tắt chuyến và chương trình cho `FINANCE_OFFICER` được phân công: `cruiseId`, `cruiseCode`, `cruiseName`, `departureDatetime`, `returnDatetime`, `plannedScope`, danh sách điểm dừng (`CruiseStop`), hoạt động trên tàu (`OnboardActivity`), tour trên bờ (`ShoreExcursion`), nguồn cung đã chọn (`CruiseSupplyAssignment`), và `staffingStatus`/`returnReason`.
  - Phục vụ đánh giá rủi ro thực tế và xác minh `validFrom <= departureDatetime` / `validTo >= returnDatetime`.

---

### BE-MF2-08 — Structured Notification Target (`BLOCKED_BE_NOTIFICATION_TARGET`)

- **Hiện trạng BE**:
  - `NotificationResponse.java:6-13` chỉ có `(notificationId, bookingPassengerId, notificationType, title, content, createdAt, readAt)` — không có `cruiseId` hay `requestId`.
- **Yêu cầu contract**:
  - Bổ sung trường định danh đích có cấu trúc (ví dụ `cruiseId`, `requestId` hoặc `targetType`/`targetId`) vào `NotificationResponse` cho các thông báo `STAFFING_WORKFLOW` để FE điều hướng trực tiếp mà không parse chuỗi `title`/`content`.
