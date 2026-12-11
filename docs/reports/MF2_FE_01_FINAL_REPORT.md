# CASMS — MF2-FE-01 Final Report
## CRM Manager Selection & V3 Dispatch Integration (FE-only · Delta Implementation)

---

## 1. Executive Summary

- **Verdict**: **`MF2-FE-01 PARTIAL — BE CONTRACT BLOCKERS`**
- **Scope Completed Safely (FE Delta)**:
  1. Xác minh đầy đủ contract BE V3 (`StaffingWorkflowService`, `AssignedCruiseManagers`, `CruiseStaffService`, `CruiseController`, `CruiseSupplierWorkforceController`, `RolePermissionInitializer`) và đối chiếu delta FE (`staffing-api.ts`, `CrmCoordination.tsx`, `CrmV3Preparation.tsx`, `CrmV3Progress.tsx`, `crm-v3-workflow.ts`, `AsmPreparationInbox.tsx`, `AsmCruiseHandoff.tsx`).
  2. Khắc phục lỗi contract thực tế trong `staffingApi.send()`: bổ sung `expectedScheduleRevision?: number` để chặn việc âm thầm ghi đè lựa chọn cũ bằng revision mới khi preparation đã thay đổi (`409 STAFFING_SOURCE_REVISION_STALE`).
  3. Bổ sung 4 mã lỗi V3 còn thiếu vào `staffing-api.ts` và `business-errors.ts` (`STAFFING_ASSIGNED_MANAGER_REQUIRED`, `CRUISE_MANAGER_ALREADY_ASSIGNED`, `CRUISE_STAFFING_ALREADY_DISPATCHED`, `STAFFING_WORKFLOW_VERSION_INVALID`).
  4. Bổ sung pure validation helpers (`validateV3ManagerSelection`, `evaluateV3DispatchEligibility`) trong `crm-v3-workflow.ts` và bộ contract test [crm-v3-dispatch.test.mjs](file:///c:/Users/USER/OneDrive/Documents/GitHub/CASMS_Frontend/CASMS_WebAdmin/tests/crm-v3-dispatch.test.mjs).
- **Backend Contract Blockers (Confirmed)**:
  - **`BLOCKED_BE_MANAGER_CANDIDATE_SOURCE` (BE-MF2-01)**: Không tồn tại endpoint hợp quyền cho `CRUISE_MANAGER` đọc ứng viên Finance Officer, Ship Manager và Operations Manager (`GET /cruise/{id}/staff/options` yêu cầu `CRUISE_STAFF_ASSIGN`; `RolePermissionInitializer` không cấp quyền này cho CRM).
  - **`BLOCKED_BE_ASSIGNED_MANAGERS_READBACK` (BE-MF2-02)**: `GET /cruises/{id}/staffing-requests` không trả danh sách 3 quản lý đã gán; `GET /cruise/{id}/staff` từ chối CRM (`CruiseStaffService.java:299-301`).
  - **`BLOCKED_BE_WORKFORCE_SOURCE` (BE-MF2-03)**: `CruiseSupplierWorkforceController` chỉ có `POST` và `DELETE`, chưa có `GET` offering/roster/assignments cho CRM (`BE_FE_HANDOFF.md:320`).
- Theo nguyên tắc không tạo UI chết, không vượt quyền, không hardcode hoặc cho nhập UUID tay, `CrmV3Preparation.tsx` giữ nguyên trạng thái hướng dẫn trung thực cho đến khi Backend cung cấp `BE-MF2-01..03`.

---

## 2. FE/BE HEAD

| Repository | Branch | Local HEAD | `origin/main` | Ghi chú |
|---|---|---|---|---|
| `ShiroSs00/CASMS_Frontend` | `feat/mf2-fe-01-crm-v3-dispatch` | `a15efede514d19629b588d0c1c80cff015593323` | `a15efede514d19629b588d0c1c80cff015593323` | Bảo toàn nguyên vẹn toàn bộ MF1-FE-01 + MF1-FINAL; bổ sung delta MF2-FE-01; chưa commit/push/merge. |
| `ShiroSs00/CASMS_Backend` | `main` (read-only) | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | 0 thay đổi. |

---

## 3. Existing Implementation Inventory

| File | Trạng thái hiện hữu trước MF2-FE-01 | Hành động |
|---|---|---|
| `features/cruises/staffing/staffing-api.ts` | Đã có `preparation()`, `send()` (hỗ trợ `V2`/`V3` + `managers` / `assignedManagersConfirmed`), `detail()`. Thiếu guard `expectedScheduleRevision` và 4 error code V3. | **Delta Fix** (giữ nguyên chữ ký tương thích ngược V2) |
| `features/cruises/components/CrmCoordination.tsx` | Đã có `staffing` query, `work` query, permission/requestId guard, nhánh V2/V3. | **Preserve** |
| `features/cruises/components/CrmV3Preparation.tsx` | Đã hiển thị tiến độ `CrmV3Progress` và thông báo trung thực khi thiếu nguồn ứng viên quản lý & đội thuê ngoài. | **Preserve** (do BE-MF2-01..03 đang block) |
| `features/cruises/components/CrmV3Progress.tsx` | Đã hỗ trợ canonical V3 stages (`PENDING_ASM`, `PENDING_FINANCE`, `PENDING_SHIP_REVIEW`, `SHIP_REVIEWED`, `PLANNER_CONFIRMED`, `OPS_APPROVED`). | **Preserve** |
| `features/cruises/model/crm-v3-workflow.ts` | Đã có `crmV3Stages`, `crmV3StatusLabel`. | **Delta Extend** (bổ sung `validateV3ManagerSelection`, `evaluateV3DispatchEligibility`) |
| `features/cruises/components/AsmPreparationInbox.tsx` & `AsmCruiseHandoff.tsx` | Đã đọc `/cruise-work/inbox`, `/cruise-work/{id}/program-context`, xử lý nhận việc và bàn giao. | **Preserve** |

---

## 4. Do Not Reimplement Verification

Toàn bộ 17 module trong **Do Not Reimplement Register** (CRM Cruise Workspace, Tạo khung chuyến, Phạm vi, Lịch trình, Chọn tàu, CRM Economics, Operating Budget, Cost Lines, Supply Cost Summary, Cabin Rate Proposals, Commercial Scope, Regulation Documents, CRM Dossier, ASM Workspace, Supplier Ecosystem, MF1 Employee Profile, Legacy/V2 Workflow) đều được bảo toàn 100%, không viết lại hay tạo component/API trùng lặp.

---

## 5. Manager Candidate Contract

Đối chiếu thực tế `CASMS_Backend` (`91cbb3af`):
- `GET /api/cruises/{cruiseId}/staffing-requests` (`StaffingWorkflowService.java:223-252`): chỉ trả `Preparation(scheduleRevision, request, services, hasOperatingBudget, requiresReplanning, departmentProgress)`. Không chứa manager candidates hoặc assigned manager userIds.
- `GET /api/cruise/{cruiseId}/staff/options` (`CruiseController.java:502-508`): yêu cầu `@PreAuthorize("hasAuthority('CRUISE_STAFF_ASSIGN')")`.
- `GET /api/cruise/{cruiseId}/staff` (`CruiseStaffService.java:299-301`): ném `AccessDeniedException("Cruise coordination has summary access only")` cho `Role.CRUISE_MANAGER`.
- **Kết luận**: **`BLOCKED_BE_MANAGER_CANDIDATE_SOURCE`** & **`BLOCKED_BE_ASSIGNED_MANAGERS_READBACK`**.

---

## 6. Authorization Verification

- `RolePermissionInitializer.java:78-135`: `Role.CRUISE_MANAGER` có `CRUISE_PREPARATION_READ`, `CRUISE_PREPARATION_SUBMIT`, nhưng **KHÔNG** có `CRUISE_STAFF_ASSIGN`, `CRUISE_STAFF_READ` hay `USER_READ`.
- `api-permissions.json` + `permission-policy.ts`: `hasPermissions(crmAccess, apiPermissionRequirement('/cruise/{id}/staff/options', 'GET')) === false` (đã xác minh bằng test `CRM12`).
- Không cấp thêm quyền cho CRM, không dùng token HR/ADMIN, không dùng `/employees` hoặc `/identity/users` thay thế.

---

## 7. Delta Implementation

1. **`staffing-api.ts`**:
   - Export `V3Managers` và `Dispatch`, bổ sung field tùy chọn `expectedScheduleRevision?: number`.
   - Trong `staffingApi.send()`: kiểm tra `dispatch.expectedScheduleRevision !== undefined && current.scheduleRevision !== dispatch.expectedScheduleRevision` → ném `409 STAFFING_SOURCE_REVISION_STALE` thay vì âm thầm gửi lựa chọn cũ với revision mới.
   - Bổ sung trim-safe check trùng manager IDs.
   - Bổ sung 4 mã lỗi V3 vào `errors` map cho `staffingError()`.
2. **`business-errors.ts`**:
   - Bổ sung `CRUISE_MANAGER_ALREADY_ASSIGNED` và `CRUISE_STAFFING_ALREADY_DISPATCHED`.
3. **`crm-v3-workflow.ts`**:
   - Bổ sung `validateV3ManagerSelection()` (yêu cầu đủ 3 vị trí khác nhau) và `evaluateV3DispatchEligibility()` (kiểm tra quyền, mutationPending, sourceReady, cruiseStatusValid, hasOperatingBudget, hasOpenRequest, candidateSourceAvailable/Stale, assignedManagersVerifiedByServer).

---

## 8. Files/Methods Changed

| File | Methods / Exports thay đổi |
|---|---|
| `CASMS_WebAdmin/src/features/cruises/staffing/staffing-api.ts` | `V3Managers`, `Dispatch`, `staffingApi.send()`, `errors` map (`staffingError`) |
| `CASMS_WebAdmin/src/features/cruises/model/crm-v3-workflow.ts` | `V3ManagerRole`, `V3ManagerDraft`, `validateV3ManagerSelection()`, `evaluateV3DispatchEligibility()` |
| `CASMS_WebAdmin/src/shared/api/business-errors.ts` | `CRUISE_MANAGER_ALREADY_ASSIGNED`, `CRUISE_STAFFING_ALREADY_DISPATCHED` |
| `CASMS_WebAdmin/tests/crm-v3-dispatch.test.mjs` | Added contract/unit tests covering CRM V3 dispatch rules & BE blocker assertions |

---

## 9. Dispatch Business Rules

Đã xác minh khớp 100% `StaffingWorkflowService.submit()` (`StaffingWorkflowService.java:348-412`):
- Yêu cầu `CRUISE_MANAGER` + `CRUISE_PREPARATION_SUBMIT` + là `preparation_coordinator_id` của chuyến.
- Yêu cầu `hasOperatingBudget = true`, không có open `StaffingRequest`, `scheduleRevision` khớp, không gửi `requirements` của workflow cũ.
- Khi gửi `managers`: bắt buộc đủ 3 UUID khác nhau (`financeOfficerId`, `shipManagerId`, `operationsManagerId`), BE gọi `selectV3Manager()` trong cùng transaction.
- Khi đã gán đủ 3 quản lý hợp lệ, BE cho phép bỏ `managers`, nhưng FE chỉ cho phép nhánh `assignedManagersConfirmed: true` khi có readback authoritative từ BE (`assignedManagersVerifiedByServer = true`, hiện đang blocked bởi `BE-MF2-02`).
- Trạng thái khởi tạo canonical: `PENDING_ASM` (hoặc `PENDING_FINANCE` nếu ASM đã hoàn tất chương trình).

---

## 10. ASM Handoff Evidence

- `AsmPreparationInbox.tsx` đọc `GET /cruise-work/inbox` (theo `access.userId`), hiển thị đúng trạng thái `PENDING`, `IN_PROGRESS`, `COMPLETED`, `RETURNED` và mở workspace cùng `cruiseId`.
- `CrmV3Progress.tsx` ánh xạ `PENDING_ASM` (bước 1) và `PENDING_FINANCE` (bước 2 — đánh dấu ASM đã `Hoàn thành`, không hiển thị nhầm thành chờ ASM).
- Chưa có Live E2E CRM → ASM dispatch do `BE-MF2-01` + `BLOCKED_ENVIRONMENT`.

---

## 11. External Workforce Status

- **Status**: **`BLOCKED_BE_WORKFORCE_SOURCE` (BE-MF2-03)**.
- `CruiseSupplierWorkforceController.java` chỉ có `POST /cruise-plans/{cruiseId}/supplier-workforce` và `DELETE /cruise-plans/{cruiseId}/supplier-workforce/{assignmentId}`.
- Không tạo UI giả lập hoặc chặn dispatch V3 bằng điều kiện workforce khi BE chưa chặn ở bước dispatch.

---

## 12. Backend Handoff Requirements

### BE-MF2-01 — Manager Candidate Source (BLOCKING)
- Cung cấp endpoint đọc ứng viên hợp lệ cho 3 vị trí `FINANCE_OFFICER`, `SHIP_MANAGER`, `OPERATIONS_MANAGER` dành riêng cho `CRUISE_MANAGER` phụ trách chuyến (`CRUISE_PREPARATION_SUBMIT` + coordinator scope).
- Lọc đúng role, trạng thái `ACTIVE`, kiểm trùng lịch, phân biệt người đang giữ vị trí hiện tại với ứng viên mới, trả `userId`, `fullName`, `username`, eligibility. Không mở rộng `CRUISE_STAFF_ASSIGN` hoặc `USER_READ` toàn cục cho CRM.

### BE-MF2-02 — Assigned Managers Readback (BLOCKING)
- Bổ sung thông tin 3 quản lý đang được phân công (hoặc endpoint đọc readback theo chuyến cho CRM phụ trách) để FE hiển thị trạng thái, tránh gửi trùng, phục hồi sau timeout và sử dụng nhánh `assignedManagersConfirmed` khi đã đủ 3 quản lý.

### BE-MF2-03 — External Workforce Read Sources (BLOCKING FOR WORKFORCE UI)
- Cung cấp nguồn `GET` cho CRM phụ trách đọc danh sách offering nhân sự hợp lệ, roster ứng viên đủ điều kiện (chức danh, chứng chỉ, lịch trống) và các workforce assignments hiện hành của chuyến.

---

## 13. Test Results

- `crm-v3-dispatch.test.mjs`: **6/6 test groups PASS** (bao phủ `CRM02–CRM08`, `CRM10`, `CRM12–CRM20`, `CRM22–CRM27`).
- Các scenario phụ thuộc BE candidate/readback runtime chưa có (`CRM01` live, `CRM09` candidate eligibility from BE, `CRM11` live empty candidate response, `CRM21` live timeout recovery): ghi nhận **`BLOCKED_BE`** (không mock giả định API chưa tồn tại).
- Tổng hợp suite chạy cùng MF1 (`crm-v3-dispatch`, `employee-profile-contract`, `employee-profile-model`, `supplier-operations-v3`, `ship-import`, `detail-refresh-boundaries`, `admin-backend-presentation`): **69/69 PASS**, 0 fail (`exit 0`).

---

## 14. Live E2E Evidence

- **Status**: **`BLOCKED_BE` + `BLOCKED_ENVIRONMENT`**.
  - BE chưa có nguồn ứng viên quản lý hợp quyền cho CRM (`BE-MF2-01`) để chọn 3 manager và gửi yêu cầu V3 từ UI.
  - Môi trường local (`127.0.0.1:8080`, `127.0.0.1:5174`, private credential fixture) chưa chạy.
- Không dùng mock API để tuyên bố Live E2E PASS.

---

## 15. Regression Results

- `npm run typecheck` (`tsc -b`): **PASS (exit 0)**.
- `npm run build` (`tsc -b && vite build`): **PASS (exit 0)**.
- Targeted `eslint --max-warnings 0` trên toàn bộ file MF2-FE-01 (`staffing-api.ts`, `crm-v3-workflow.ts`, `business-errors.ts`): **PASS (exit 0, 0 warnings)**.
- MF1 Employee Profile (`24/24`), Supplier V3 (`8/8`), Ship Import (`20/20`), Admin Presentation (`8/8`), Detail Refresh Boundaries (`3/3`): **PASS (63/63)**, 0 regression mới.

---

## 16. Git Safety

- Branch: `feat/mf2-fe-01-crm-v3-dispatch`.
- Toàn bộ thay đổi MF1-FE-01, MF1-FINAL và untracked files trước đó được bảo toàn nguyên vẹn.
- `git diff --check`: sạch (`exit 0`).
- `CASMS_Backend`: 0 thay đổi.
- Không chứa credentials/secrets, không tự động commit, push hay merge.

---

## 17. Remaining Risks

1. Chưa thể hoàn thiện Manager Selection UI và chạy Live E2E CRM → ASM cho đến khi Backend triển khai `BE-MF2-01` và `BE-MF2-02`.
2. External Workforce Workspace cho CRM tiếp tục chờ `BE-MF2-03`.

---

## 18. Acceptance Matrix

| AC | Mô tả | Kết quả |
|---|---|---|
| AC01 | Không triển khai lại CRM commercial workspace | PASS |
| AC02 | Tái sử dụng `staffingApi.send()` | PASS |
| AC03 | Manager candidates đến từ nguồn BE hợp quyền | `BLOCKED_BE` (`BE-MF2-01`) |
| AC04 | Ba manager được xác minh đúng nghiệp vụ | PASS *(model/API validation)* / `BLOCKED_BE` *(live selection UI)* |
| AC05 | Không có duplicate selection | PASS |
| AC06 | Dispatch dùng `workflowVersion: 'V3'` | PASS |
| AC07 | Revision và ngân sách được kiểm tra (`expectedScheduleRevision` guard) | PASS |
| AC08 | Không tạo trùng staffing request | PASS |
| AC09 | Không ghi đè manager đang được phân công | PASS *(error mapping & guard)* / `BLOCKED_BE` *(readback `BE-MF2-02`)* |
| AC10 | Có mutation readback/recovery | PASS *(response verify)* / `BLOCKED_BE` *(assigned managers readback)* |
| AC11 | CRM progress dùng trạng thái canonical | PASS |
| AC12 | ASM nhận đúng yêu cầu khi trạng thái `PENDING_ASM` | PASS *(source consumer)* / `BLOCKED_BE` *(live dispatch)* |
| AC13 | Hỗ trợ trường hợp bắt đầu tại `PENDING_FINANCE` | PASS |
| AC14 | V2 không bị regression | PASS |
| AC15 | Không thay đổi Backend hoặc database | PASS |
| AC16 | Không hardcode dữ liệu hoặc lách permission | PASS |
| AC17 | Typecheck và build PASS | PASS |
| AC18 | Có test evidence (`crm-v3-dispatch.test.mjs`, 69/69 PASS) | PASS |
| AC19 | Có Live E2E evidence hoặc blocker được phân loại chính xác | PASS (`BLOCKED_BE` + `BLOCKED_ENVIRONMENT`) |
| AC20 | Bảo toàn MF1 vừa hoàn thành | PASS |

---

## 19. Readiness for MF2-FE-02

- **Khuyến nghị cho Product Owner**:
  - **MF2-FE-01** đã hoàn tất mọi phần FE khả thi an toàn mà không vượt quyền hay tạo UI giả; phần Manager Selection UI + Live E2E CRM → ASM đang chờ Backend bàn giao **`BE-MF2-01`** và **`BE-MF2-02`**.
  - Các hạng mục **MF2-FE-02** độc lập với CRM Manager Selection (ví dụ: **Finance Insurance Workspace** sử dụng `GET /api/cruise-plans/{cruiseId}/insurance` & `PUT /api/cruise-plans/{cruiseId}/insurance/baseline` đã có sẵn trên Backend) có thể tiếp tục song song trong khi Backend bổ sung `BE-MF2-01..03`.
