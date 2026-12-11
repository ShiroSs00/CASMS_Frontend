# CASMS — MF1-FE-01 Final Implementation & Acceptance Report

## 1. Executive Summary

- **IMPLEMENTATION_STATUS**: `IMPLEMENTED`
- **CONTRACT_TEST_STATUS**: `PASS (24/24 — EP-01..EP-24)`
- **REGRESSION_STATUS**: `PASS_NO_NEW_REGRESSIONS` (0 new failures; pre-existing baseline failures in unrelated legacy `/admin/...` route expectations documented separately)
- **LIVE_E2E_STATUS**: `BLOCKED_ENVIRONMENT` (Local BE `:8080`, WebAdmin `:5174`, and private credential fixture unavailable)
- **MF1_READINESS**: `READY_FOR_LIVE_E2E_VERIFICATION` (MF1-FE-01 complete; MF1-FINAL requires Live E2E execution against live BE/DB)
- **GIT_STATUS**: `CLEAN_FE_ONLY_BRANCH_UNCOMMITTED` (`feat/mf1-fe-01-master-data-integrity`, BE untouched, no commit/push/merge performed)

MF1-FE-01 tích hợp đầy đủ danh mục **Employee Profile Options** (`GET /api/employees/profile-options`) vào `CASMS_WebAdmin`, loại bỏ hoàn toàn danh mục tĩnh (`departmentPositions`, `hrDepartmentList`, `departmentList`, `CUSTOM_OPTION`) khỏi luồng tạo và chỉnh sửa nhân viên, bảo vệ nguyên vẹn dữ liệu lịch sử (không trim, không đổi hoa/thường, không đổi `""` ↔ `null` khi chưa chỉnh sửa profile), đồng bộ rule phân quyền BE (`api-permissions.json`) và xử lý lỗi `422 EMPLOYEE_PROFILE_OPTION_INVALID` kèm thao tác tải lại danh mục mà không mất dữ liệu biểu mẫu.

---

## 2. FE/BE HEAD thực tế

| Repository | Branch | Local HEAD | `origin/main` | Ahead / Behind | Ghi chú |
|---|---|---|---|---|---|
| `ShiroSs00/CASMS_Frontend` | `feat/mf1-fe-01-master-data-integrity` (tách từ `main`) | `a15efede514d19629b588d0c1c80cff015593323` | `a15efede514d19629b588d0c1c80cff015593323` | `0 / 0` | Bảo toàn toàn bộ file untracked sẵn có; chỉ thay đổi FE trong phạm vi MF1-FE-01. |
| `ShiroSs00/CASMS_Backend` | `main` (read-only) | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | `0 / 0` | Không sửa bất kỳ file nào trong Backend. |

---

## 3. Backend Contract Reconciliation

Đối chiếu trực tiếp với `CASMS_Backend` tại `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf`:

- **`EmployeeAccountController.java`**:
  - `GET /employees/assignable-roles`: `@PreAuthorize("hasAnyRole('ADMIN','HR_MANAGER') and hasAuthority('USER_CREATE')")` → trả `List<Role>`.
  - `GET /employees/profile-options`: `@PreAuthorize("hasAnyRole('ADMIN','HR_MANAGER') and hasAnyAuthority('USER_READ','USER_CREATE')")` → trả `List<ProfileOption(Role role, String department, String position)>`.
  - `POST /employees`: `@PreAuthorize("hasAnyRole('ADMIN','HR_MANAGER') and hasAuthority('USER_CREATE')")`, nhận `CreateInput`, trả HTTP 201 `EmployeeView`.
  - `PUT /employees/{employeeId}`: `@PreAuthorize("hasAnyRole('ADMIN','HR_MANAGER') and hasAuthority('USER_UPDATE')")`, nhận `UpdateInput` (không gồm `role`, `userId`, `permissions`), trả `EmployeeView`.
- **`EmployeeAccountService.java`**:
  - `requireProfileOption(department, position, roles, options)`: cho phép cả hai rỗng/trống; nếu có một trường thì cả hai phải khớp một tổ hợp `(role, department, position)` hợp lệ cho danh sách `roles`, ngược lại ném `422 EMPLOYEE_PROFILE_OPTION_INVALID`.
  - `isCaptainProfile(option)`: `option.role() == Role.ONBOARD_STAFF && "Hàng hải".equals(option.department()) && "Thuyền trưởng".equals(option.position())`. Server tự tính `captain_profile_verified`.
  - `update(...)`: tính `profileChanged = !Objects.equals(before.department(), input.department()) || !Objects.equals(before.position(), input.position())`. Khi `profileChanged == false`, giữ nguyên `before.department()`, `before.position()` và `captain_profile_verified`.
- **Sai lệch so với baseline mô tả trong đề bài**: Không có sai lệch. Toàn bộ BR-MF1-01..09 khớp 100% với source BE mới nhất.

---

## 4. Business Rule Matrix

| Rule ID | Nội dung nghiệp vụ (BE Authoritative) | Trạng thái FE | Bằng chứng triển khai / kiểm thử |
|---|---|---|---|
| BR-MF1-01 | Cả `department` và `position` có thể để trống | Implemented & Verified | `isValidProfileSelection`, `validateProfilePairSelection`, EP-07 |
| BR-MF1-02 | Nếu có một trong hai thì cả hai phải tạo tổ hợp hợp lệ trong danh mục BE | Implemented & Verified | `validateProfilePairSelection`, EP-06, EP-08, EP-09 |
| BR-MF1-03 | Khi tạo nhân viên, tổ hợp phải thuộc `role` được chọn | Implemented & Verified | `createDepartments`, `createPositions`, `submitEmployee`, EP-04, EP-05 |
| BR-MF1-04 | Khi cập nhật, tổ hợp phải thuộc ít nhất một role hiện có của nhân viên | Implemented & Verified | Dùng `editingEmployee.roles`, hỗ trợ multi-role, EP-12, EP-13 |
| BR-MF1-05 | Dữ liệu lịch sử ngoài danh mục được giữ nguyên nếu người dùng chưa chỉnh profile | Implemented & Verified | `editProfileChanged=false` mặc định, `resolveEmployeeProfilePayload`, EP-14 |
| BR-MF1-06 | Khi đổi profile, giá trị mới phải thuộc danh mục hiện hành hoặc xóa cả hai | Implemented & Verified | `submitEditEmployee`, `resolveEmployeeProfilePayload(..., true)`, EP-16 |
| BR-MF1-07 | Không tự trim/đổi hoa thường/đổi `""`↔`null` với dữ liệu lịch sử chưa chỉnh sửa | Implemented & Verified | Bỏ `resolveOrgSelectState`/trim khỏi edit path, giữ nguyên exact values, EP-15 |
| BR-MF1-08 | Thuyền trưởng là chức vụ (`ONBOARD_STAFF` + `Hàng hải` + `Thuyền trưởng`), không tạo role `CAPTAIN` giả, không gửi `captain_profile_verified` | Implemented & Verified | `buildEmployeeCreateBody`, `buildEmployeeUpdateBody`, EP-22 |
| BR-MF1-09 | Xử lý `422 EMPLOYEE_PROFILE_OPTION_INVALID`: báo lỗi tại trường, giữ nguyên form, cho phép tải lại danh mục | Implemented & Verified | `business-errors.ts`, `EmployeesPage.tsx` (`saveErrorCode` / `editErrorCode` + nút `Tải lại danh mục`), EP-19, EP-20 |

---

## 5. Root Cause Analysis

Trước MF1-FE-01, `CASMS_WebAdmin` tồn tại 8 nguyên nhân gốc:
1. Không gọi `GET /employees/profile-options`; cũng chưa ánh xạ quyền endpoint này trong `api-permissions.json`.
2. `employee-model.ts` giữ danh mục tĩnh (`departmentPositions`, `hrDepartmentList`, `departmentList`) và `CUSTOM_OPTION` cho phép nhập tay giá trị tùy ý không có trong BE.
3. `EmployeesPage.tsx` không lọc bộ phận theo vai trò và không lọc chức vụ theo cặp `(vai trò, bộ phận)`.
4. `handleRoleChange` không đối chiếu/xóa lựa chọn bộ phận & chức vụ cũ khi đổi vai trò.
5. `submitEmployee` kiểm tra `assignableRoles.length > 0 && !assignableRoles.includes(role)`, vô tình cho qua nếu `assignableRoles` rỗng.
6. `openEditModal` và `submitEditEmployee` gọi `resolveOrgSelectState` + `.trim() || null`, làm biến đổi giá trị lịch sử (whitespace / `""` vs `null`) dù người dùng chỉ sửa thông tin cá nhân, khiến BE đánh dấu `profileChanged = true` và trả lỗi 422.
7. Thiếu ánh xạ `EMPLOYEE_PROFILE_OPTION_INVALID` trong `business-errors.ts` và thiếu cơ chế tải lại danh mục ngay trong biểu mẫu.
8. Chưa có trạng thái loading/empty/error/retry riêng cho danh mục profile options.

---

## 6. Files Changed

| File | Hành động | Mục đích |
|---|---|---|
| `CASMS_WebAdmin/src/shared/auth/api-permissions.json` | Modified | Bổ sung rule `GET /employees/profile-options` khớp `@PreAuthorize` của BE (`ADMIN`/`HR_MANAGER` + `USER_READ`/`USER_CREATE`). |
| `CASMS_WebAdmin/src/shared/api/business-errors.ts` | Modified | Bổ sung thông điệp tiếng Việt chuẩn cho `EMPLOYEE_PROFILE_OPTION_INVALID`. |
| `CASMS_WebAdmin/src/features/employees/employee-profile-api.ts` | Added | Consumer `getEmployeeProfileOptions`, strict decoder `decodeEmployeeProfileOptions`, permission guard `canAccessEmployeeProfileOptions`, actor-scoped query key. |
| `CASMS_WebAdmin/src/features/employees/employee-profile-model.ts` | Added | Pure business helpers (`getDepartmentsForRoles`, `getPositionsForDepartment`, `isValidProfileSelection`, `isHistoricalProfileOutsideCatalog`, `reconcileProfileOnRoleChange`, `resolveEmployeeProfilePayload`, `validateAssignableRoleSelection`, `validateProfilePairSelection`, `buildEmployeeCreateBody`, `buildEmployeeUpdateBody`, `verifyEmployeeMutationResponse`). |
| `CASMS_WebAdmin/src/features/employees/employee-model.ts` | Modified | Gỡ bỏ danh mục tĩnh `departmentPositions`, `hrDepartmentList`, `departmentList`, `CUSTOM_OPTION`, `resolveOrgSelectState` (đã xác minh không còn consumer nào khác). |
| `CASMS_WebAdmin/src/features/employees/EmployeesPage.tsx` | Modified | Tích hợp `profileOptionsQuery`, refactor luồng tạo & sửa nhân viên theo thứ tự `role → department → position`, bảo toàn hồ sơ lịch sử, xử lý lỗi/loading/empty/retry và verify response sau mutation. |
| `CASMS_WebAdmin/src/features/employees/Employees.module.css` | Modified | Thêm class layout cho khung hiển thị hồ sơ lịch sử và nút hành động trong `Notice` theo token OceVie. |
| `CASMS_WebAdmin/tests/employee-profile-contract.test.mjs` | Added | Contract tests EP-01..EP-03, EP-19..EP-24. |
| `CASMS_WebAdmin/tests/employee-profile-model.test.mjs` | Added | Model tests EP-04..EP-18. |

---

## 7. Methods Changed

- **`employee-profile-api.ts`**: `canAccessEmployeeProfileOptions`, `decodeEmployeeProfileOptions`, `employeeProfileOptionsQueryKey`, `getEmployeeProfileOptions`.
- **`employee-profile-model.ts`**: `getDepartmentsForRoles`, `getPositionsForDepartment`, `findMatchingProfileOption`, `isValidProfileSelection`, `isHistoricalProfileOutsideCatalog`, `reconcileProfileOnRoleChange`, `resolveEmployeeProfilePayload`, `validateAssignableRoleSelection`, `validateProfilePairSelection`, `buildEmployeeCreateBody`, `buildEmployeeUpdateBody`, `verifyEmployeeMutationResponse`.
- **`EmployeesPage.tsx`**: `loadProfileOptions`, `resetForm`, `revealEditError`, `handleRoleChange`, `handleCreateDepartmentChange`, `handleCreatePositionChange`, `submitEmployee`, `openEditModal`, `handleEditDepartmentChange`, `handleEditPositionChange`, `submitEditEmployee`.
- **`employee-model.ts`**: Removed `resolveOrgSelectState` and static catalog constants.

---

## 8. Before/After Behavior

| Luồng | Trước MF1-FE-01 | Sau MF1-FE-01 |
|---|---|---|
| Nguồn bộ phận / chức vụ | Danh mục tĩnh trong `employee-model.ts` + nhập tay `CUSTOM_OPTION` | Đọc trực tiếp từ `GET /employees/profile-options`, không fallback tĩnh, bỏ nhập tay |
| Thứ tự chọn khi tạo | Cho chọn bộ phận/chức vụ trước khi chọn vai trò | Bắt buộc chọn `Vai trò tài khoản` → lọc `Bộ phận` → lọc `Chức vụ` |
| Đổi vai trò khi tạo | Giữ nguyên bộ phận/chức vụ cũ dù không hợp lệ | Giữ nếu vẫn hợp lệ; xóa lựa chọn không hợp lệ, không tự chọn chức vụ đầu tiên, hiển thị thông báo `role="status"` |
| `assignableRoles` rỗng | Vẫn cho submit | Chặn submit và hiển thị lý do rõ ràng |
| Sửa hồ sơ lịch sử | `resolveOrgSelectState` trim và ép sang `CUSTOM_OPTION`, dễ gây 422 khi chỉ sửa tên/email | Hiển thị giá trị đã lưu + giải thích thân thiện; cho phép sửa thông tin cá nhân mà gửi nguyên vẹn `department`/`position` cũ |
| Lỗi `422 EMPLOYEE_PROFILE_OPTION_INVALID` | Hiện thông báo chung | Hiện lỗi đúng tại `department`/`position`, giữ nguyên dữ liệu form, có nút `Tải lại danh mục` |
| Mutation response check | Chỉ dựa vào HTTP 2xx | Đối chiếu response qua `verifyEmployeeMutationResponse` trước khi báo thành công |

---

## 9. Master Data Integrity Matrix

| Domain | BE Contract | FE Consumer | MF2 Consumer | Status | Evidence |
|---|---|---|---|---|---|
| Employee / Role / Department / Position | `GET /employees/profile-options`, `GET /employees/assignable-roles`, `POST /employees`, `PUT /employees/{id}` | `EmployeesPage.tsx`, `employee-profile-api.ts`, `employee-profile-model.ts` | HR/V2: `cruise-staff-api.ts`, `HrStaffingDetail.tsx`, `StaffingV2.tsx`, `employee-identity.ts` | `VERIFIED_IMPLEMENTED` | 24/24 unit/contract tests PASS; HR lọc `CAPTAIN` theo `allowedRoles` từ BE (`captain_profile_verified`) |
| Employee → CRM V3 Staffing Options | `GET /cruise/{cruiseId}/staff/options` (`hasAuthority('CRUISE_STAFF_ASSIGN')`) | Không gọi từ CRM | CRM/V3 manager/workforce lookup (`BE_FE_HANDOFF.md:320`) | `BE_BLOCKED` | `CruiseController.java:503` chỉ cấp quyền `CRUISE_STAFF_ASSIGN` (HR); màn hình tra cứu roster cho CRM đang triển khai phía BE |
| Employee Excel Import | `GET /employees/imports/template`, `POST /employees/imports`, `GET/POST /{batchId}/confirm`, `/result` | `EmployeeImportModal.tsx` | Tạo nhân viên hàng loạt cho MF2 | `VERIFIED_IMPLEMENTED` | Không thay đổi behavior; EP-23 PASS |
| Supplier / Contract / Offering / Station / External Workforce | `/suppliers/classifications`, `/contracts`, `/activate`, `/renew`, `/offerings`, `/stations`, `/workforce` | `features/suppliers/operations/` (`supplier-v3-api.ts`, 5 panels) | ASM `service-supply-api.ts`, Finance insurance baseline | `VERIFIED_IMPLEMENTED` | `supplier-operations-v3.test.mjs` 8/8 PASS |
| Ship / Ship Model / Cabin / Deck / Area / POS | `/ships`, `/decks`, `/cabins`, `/3d-configuration`, `/areas`, POS APIs | `features/ship-deck-cabin/` (`ship-deck-cabin-api.ts`, `ship-areas-api.ts`, `ShipAreas.tsx`, `ShipAreaPosConfig.tsx`) | CRM ship assignment, Ship Manager placement, OPS station | `VERIFIED_IMPLEMENTED` | `ship-import.test.mjs` 20/20 PASS; đọc authoritative ID & status từ BE |
| Service / Activity / Shore Excursion Catalog | `/servicepackage/services`, `/activities`, `/shore-excursions` | `features/service-packages/`, `features/activities/`, `features/shore-excursions/` | ASM `CruisePrograms.tsx`, `PackageCoverageWorkspace.tsx` | `VERIFIED_IMPLEMENTED` | Verified qua source audit |
| Tax / Port Passenger Fee / Regulation Documents / Ports | `/tax-rates`, `/port-passenger-fees`, `/regulation-documents`, `/trip-planning/catalogs/geography` | `features/passenger-charges/`, `features/regulations/`, `features/trip-planning/` | CRM `sale-terms.ts`, `crm-v3-api.ts`, OPS `OpsV3ReviewSummary.tsx` | `VERIFIED_IMPLEMENTED` | Verified qua source audit |

---

## 10. API Integration Evidence

- Endpoint: `GET /api/employees/profile-options` qua shared `apiRequest` trong `CASMS_WebAdmin/src/features/employees/employee-profile-api.ts` (không tạo HTTP client riêng, không hardcode base URL, có `AbortSignal`).
- Authorization rule đồng bộ tại `CASMS_WebAdmin/src/shared/auth/api-permissions.json`:
  - `method: "GET"`, `path: "/employees/profile-options"`, `mode: "ANY"`, `permissions: ["USER_READ", "USER_CREATE"]`, `roles: ["ADMIN", "HR_MANAGER"]`.
- Actor/session isolation: `useReadQuery` gắn scope `[access.userId, access.status, access.roles, access.permissions, key]` và `loadProfileOptions` chặn gọi API khi `!canLoadProfileOptions`.

---

## 11. UX/UI Changes

Tuân thủ `design-systems/ocevie/DESIGN.md` và `tokens.css`, tái sử dụng `Modal`, `Field`, `Notice`, `Badge`, `Button`:
- **Create Employee Drawer**: nhóm rõ 3 phần: (1) `Thông tin cá nhân`, (2) `Thông tin tài khoản`, (3) `Thông tin công việc` (`Vai trò tài khoản *` → `Bộ phận` → `Chức vụ`). Label tiếng Việt rõ ràng, không lộ raw enum. Trạng thái disabled có `hint` giải thích rõ nguyên nhân.
- **Edit Employee Drawer**: hiển thị `Mã nhân viên` và `Vai trò tài khoản hiện tại` ở `readonlyStrip`; với hồ sơ lịch sử hiển thị card `profileContextCard` kèm badge `Danh mục trước đây`, thông báo giải thích thân thiện và nút inline `Chọn lại từ danh mục hiện tại` / `Giữ nguyên giá trị lịch sử` (không dùng modal phụ).
- **Accessibility & Focus**: giữ `aria-invalid`, tự focus vào trường lỗi đầu tiên và cuộn tới `Notice` lỗi, thông báo đổi vai trò dùng `role="status"`.

---

## 12. Contract Test Results

Lệnh thực thi tại `CASMS_WebAdmin`:
```powershell
node --import ./tests/helpers/import-loader.mjs --test ./tests/employee-profile-contract.test.mjs ./tests/employee-profile-model.test.mjs
```
- **Kết quả**: **24/24 PASS** (`EP-01` đến `EP-24`), 0 fail, 0 skipped.

---

## 13. Regression Results

Kiểm tra build, typecheck, lint và regression suite tại `CASMS_WebAdmin`:
- `npm run typecheck` (`tsc -b`): **PASS (exit 0)**
- `npx eslint` trên toàn bộ file MF1-FE-01 (`--max-warnings 0`): **PASS (exit 0, 0 errors, 0 warnings)**
- `npm run lint` (`eslint . --max-warnings 0`): exit 1 do 54 lỗi baseline sẵn có nằm hoàn toàn trong các file untracked `playwright/asm-ux00-audit/run.mjs`, `playwright/asm01..03/*.mjs`, `playwright/service-location/*.mjs` (0 lỗi trong `src/` và 0 lỗi mới do MF1-FE-01).
- `npm run build` (`tsc -b && vite build`): **PASS (exit 0, 2998 modules transformed)**
- Regression test suite:
  - `supplier-operations-v3.test.mjs`: **8 pass / 0 fail**
  - `ship-import.test.mjs`: **20 pass / 0 fail**
  - `detail-refresh-boundaries.test.mjs`: **3 pass / 0 fail**
  - `admin-backend-presentation.test.mjs`: **8 pass / 0 fail**
  - Pre-existing baseline failures (không liên quan MF1-FE-01, do test cũ kỳ vọng route `/admin/...` thay vì canonical `/cruise-management/...`, `/operations/...`, `/asm/...` hoặc rule legacy):
    - `v2-workflow-sync.test.mjs`: 2 pass / 4 fail (pre-existing route prefix mismatch)
    - `ship-workflow.test.mjs`: 10 pass / 3 fail (pre-existing)
    - `pricing-authorization.test.mjs`: 9 pass / 1 fail (pre-existing)
    - `phase-a-contract.test.mjs`: 10 pass / 1 fail (pre-existing)
- **Không có bất kỳ regression mới nào do MF1-FE-01.**

---

## 14. Live E2E Results

- **Status**: `BLOCKED_ENVIRONMENT`
- **Kiểm tra môi trường thực tế**:
  - Backend local (`127.0.0.1:8080`): `TcpTestSucceeded = False` (không chạy).
  - WebAdmin local (`127.0.0.1:5174`): `TcpTestSucceeded = False` (không chạy).
  - Private demo credentials (`%LOCALAPPDATA%\CASMS\dataset-private\seed-state.local.json` và `CASMS_DEMO_CREDENTIALS_FILE`): không tồn tại (`False`).
- **Scenarios chưa thể chạy Live**: `LIVE-01`, `LIVE-02`, `LIVE-03`, `LIVE-04`, `LIVE-05`, `LIVE-06`.
- Không mock API để tuyên bố Live E2E PASS.

---

## 15. Screenshots

Không có screenshots Live E2E do môi trường BE/FE local không khả dụng (`BLOCKED_ENVIRONMENT`).

---

## 16. Backend Blockers

1. **CRM V3 Staffing Options & Workforce Roster Lookup (ngoài phạm vi triển khai MF1-FE-01)**:
   - `GET /api/cruise/{cruiseId}/staff/options` yêu cầu `@PreAuthorize("hasAuthority('CRUISE_STAFF_ASSIGN')")` (`CruiseController.java:503`), không cấp cho `CRUISE_MANAGER`.
   - `BE_FE_HANDOFF.md:320` ghi nhận màn hình/API tra cứu roster phù hợp dành riêng cho CRM và bước kiểm tra đủ crew trước dispatch vẫn đang triển khai phía BE.
   - Không có blocker BE nào cản trở việc hoàn thiện Employee Profile Integration (HR/Admin) trong MF1-FE-01.

---

## 17. Git Safety

- Chỉ có thay đổi trong `CASMS_Frontend` trên branch `feat/mf1-fe-01-master-data-integrity`.
- `git diff --check`: sạch (exit 0).
- `CASMS_Backend`: 0 thay đổi mới.
- Toàn bộ file untracked sẵn có trước nhiệm vụ được bảo toàn nguyên vẹn.
- Không chứa credentials/secrets, không tự động commit, push hay merge vào `main`.

---

## 18. Acceptance Criteria

| AC | Mô tả | Kết quả |
|---|---|---|
| AC-01 | FE gọi Employee Profile Options API thật | PASS |
| AC-02 | Role được chọn từ `assignableRoles` | PASS |
| AC-03 | Department được lọc đúng role | PASS |
| AC-04 | Position được lọc đúng role và department | PASS |
| AC-05 | Không gửi tổ hợp không hợp lệ | PASS |
| AC-06 | Cho phép profile trống cả hai trường theo contract BE | PASS |
| AC-07 | Hồ sơ lịch sử chưa chỉnh sửa được giữ nguyên chính xác | PASS |
| AC-08 | Không thay đổi role trong edit profile | PASS |
| AC-09 | Không tạo role `CAPTAIN` giả | PASS |
| AC-10 | Không dùng static catalog làm nguồn authoritative | PASS |
| AC-11 | HR và Admin không bị regression | PASS |
| AC-12 | Employee Import không bị regression | PASS |
| AC-13 | Activation lifecycle được bảo toàn | PASS |
| AC-14 | Xử lý rõ loading, empty, error và retry | PASS |
| AC-15 | Có Master Data Integrity Matrix | PASS |
| AC-16 | Có contract/unit test cho các business rule (EP-01..EP-24) | PASS |
| AC-17 | Typecheck và build PASS | PASS |
| AC-18 | Không có regression mới do batch này | PASS |
| AC-19 | Không thay đổi Backend hoặc database schema | PASS |
| AC-20 | Có evidence Live E2E hoặc báo cáo chính xác blocker | PASS (`BLOCKED_ENVIRONMENT` documented) |

---

## 19. Implementation Verdict

**`MF1-FE-01 IMPLEMENTED — LIVE E2E BLOCKED_ENVIRONMENT`**

---

## 20. Readiness for MF1-FINAL

- **MF1-FE-01** đã hoàn tất implementation, contract/model tests (24/24 PASS), typecheck, targeted lint và production build.
- Chưa tuyên bố **MF1-FINAL** hoàn thành cho đến khi chạy nghiệm thu `LIVE-01`..`LIVE-06` trên môi trường có Backend local (`:8080`), WebAdmin (`:5174`) và bộ credential test hợp lệ.
