# CASMS — MF1-FINAL Acceptance Report
## Master Data Integrity & V3 Readiness Acceptance (Before MF2)

---

## 1. FE/BE HEAD

| Repository | Branch | Local HEAD | `origin/main` | Trạng thái |
|---|---|---|---|---|
| `ShiroSs00/CASMS_Frontend` | `feat/mf1-fe-01-master-data-integrity` | `a15efede514d19629b588d0c1c80cff015593323` | `a15efede514d19629b588d0c1c80cff015593323` | Giữ nguyên implementation MF1-FE-01; không phát sinh sửa code mới ngoài phạm vi; chưa commit/push/merge. |
| `ShiroSs00/CASMS_Backend` | `main` (read-only) | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | Không thay đổi bất kỳ file nào. 5 commit mới nhất gồm V3 room pricing, cabin-only sale/booking, whole-room relocation, và V3 service schedule sale prices (`91cbb3af`). |

---

## 2. MF1-FE-01 Reconciliation

Đã đối chiếu trực tiếp [MF1_FE_01_FINAL_REPORT.md](file:///c:/Users/USER/OneDrive/Documents/GitHub/CASMS_Frontend/docs/reports/MF1_FE_01_FINAL_REPORT.md) với source thực tế trong `CASMS_WebAdmin/src/features/employees/` và chạy lại toàn bộ bộ test MF1-FE-01:
- `GET /employees/profile-options` được gọi qua shared `apiRequest`, có `AbortSignal`, decoder nghiêm ngặt (`decodeEmployeeProfileOptions`), không có static fallback.
- Quyền trong `api-permissions.json` khớp 100% `@PreAuthorize("hasAnyRole('ADMIN','HR_MANAGER') and hasAnyAuthority('USER_READ','USER_CREATE')")` của `EmployeeAccountController.java:42`.
- `employee-model.ts` đã gỡ hoàn toàn danh mục tĩnh (`departmentPositions`, `hrDepartmentList`, `departmentList`, `CUSTOM_OPTION`, `resolveOrgSelectState`).
- `EmployeesPage.tsx` thực thi đúng thứ tự `Vai trò tài khoản → Bộ phận → Chức vụ`, bảo toàn chính xác dữ liệu lịch sử chưa chỉnh sửa (whitespace, hoa/thường, `""` vs `null`), không gửi `role`/`userId`/`permissions` trong `PUT`, không gửi `captain_profile_verified` hay tạo role `CAPTAIN` giả, giữ nguyên `EmployeeImportModal.tsx` và vòng đời kích hoạt.
- **Kết luận đối chiếu MF1-FE-01**: **PASS** (24/24 contract & model tests PASS, không cần refactor thêm).

---

## 3. V3 Business Rules (Đối chiếu Source of Truth ngày 04–05/12/2026)

Đối chiếu từ `BE_FE_HANDOFF.md`, `BE_ACCEPTANCE_MATRIX.md`, `BE_IMPLEMENTATION_REPORT.md`, và `API-INVENTORY.md`:
1. **Employee Profile & Captain Eligibility**: `GET /employees/profile-options` là nguồn tổ hợp `(role, department, position)` duy nhất; `CAPTAIN` trên chuyến được BE xác thực từ hồ sơ `ONBOARD_STAFF` + `Hàng hải` + `Thuyền trưởng` (`captain_profile_verified`).
2. **Supplier Ecosystem V3 (OPS-only management)**: Phân loại năng lực bên ngoài (`ONBOARD_SERVICE`, `ONBOARD_ACTIVITY`, `SHORE_TOUR`, `CREW_SUPPLY`, `HOUSEKEEPING_CREW`, `INSURANCE`; chặn `INTERNAL_SHIP`/`UNCLASSIFIED`), hợp đồng nháp → kích hoạt (`ACTIVE`) → gia hạn (`DRAFT` version+1), offering phân tách `ALL_IN` vs `DIRECT_NON_LABOR`, station dài hạn gắn `(shipId, areaId, terminalId)` với `placementReady`, và roster nhân sự thuê ngoài (`CAPTAIN`/`SHIP_CREW`/`HOUSEKEEPING`) kèm kiểm chứng chỉ.
3. **Ship / Cabin / Area / POS**: Phân tách rõ `shipId` và `shipModelId`; mô hình `READY` bắt buộc trước khi gắn dịch vụ/POS; POS có thể tạo chưa bố trí (`V35/V185`), di chuyển giữ lịch sử. Giá tham chiếu cabin theo đêm quản lý ở nền tàu, còn đề xuất giá phòng theo chuyến (`enteredRoomAmountVnd`) và `roomRatesV3` thuộc MF2.
4. **Service / Activity / Shore Catalog**: Giá bán chương trình V3 tách hoàn toàn khỏi giá vốn nhà cung ứng (`unitCost` của offering không được diễn giải thành giá bán).
5. **Tax & Port Passenger Fee Catalog**: Quản lý bởi OPS (`OPERATIONS_MANAGER` + `PORT_READ`/`PORT_UPDATE`), phân tách nguồn `PUBLISHED` (bắt buộc URL) / `CONTRACT` / `INTERNAL_POLICY` (quy ước CASMS), khoản thu khách hàng tách biệt hoàn toàn với chi phí vận hành.
6. **Regulation Documents V3**: Quản lý vòng đời `DRAFT → PUBLISHED → RETIRED`, `POST /{id}/versions`, dùng `If-Match` theo `revision`, khoảng hiệu lực `[effectiveFrom, effectiveTo)` không chồng lấn, hiển thị Markdown an toàn có escaping.

---

## 4. Master Data Acceptance Matrix (A01–A11)

| ID | Domain | Source / Contract Verification | Status | Ghi chú / Bằng chứng |
|---|---|---|---|---|
| **A01** | Ship & Ship Model | `ship-deck-cabin-api.ts`, `cruise-api.ts` (`POST /cruise/eligible-ships`). Phân biệt rõ `shipId` và `shipModelId`, chỉ chọn tàu `ACTIVE` theo BE. | `PASS` *(contract/source)* / `BLOCKED_ENVIRONMENT` *(live)* | `ship-import.test.mjs` 20/20 PASS |
| **A02** | Cabin & Cabin Type | `ship-deck-cabin-api.ts` quản lý Deck/Cabin/CabinType trong MF1; giá đề xuất phòng theo chuyến thuộc `crm-v3-api.ts` (`cabin-rate-proposals`) ở MF2. | `PASS` *(contract/source)* / `BLOCKED_ENVIRONMENT` *(live)* | Tách rạch ròi ranh giới MF1 vs MF2; không triển khai Cabin-only Booking |
| **A03** | Area & POS | `ship-areas-api.ts`, `ShipAreas.tsx`, `ShipAreaPosConfig.tsx`. Đọc `3d-configuration` và `/ships/{shipId}/areas`, kiểm tra mô hình `READY` và POS đúng tàu/khu vực; bố trí theo chuyến tách sang MF2. | `PASS` *(contract/source)* / `BLOCKED_ENVIRONMENT` *(live)* | Đúng contract BE V35/V185 |
| **A04** | Service, Activity & Shore Catalog | `service-package-api.ts`, `activity-api.ts`, `shore-excursion-api.ts`. Giá bán chương trình tách khỏi giá vốn offering (`service-supply-api.ts`). | `PASS` *(contract/source)* / `BLOCKED_ENVIRONMENT` *(live)* | Không tự suy diễn giá vốn thành giá bán |
| **A05** | Supplier Classification V3 | `supplier-v3-api.ts`, `supplier-v3.ts`, `SupplierClassificationPanel.tsx`. Đủ 6 năng lực bên ngoài (`ASSIGNABLE_EXTERNAL_CAPABILITIES`), loại trừ `INTERNAL_SHIP`/`UNCLASSIFIED`. | `PASS` *(contract/source)* / `BLOCKED_ENVIRONMENT` *(live)* | `supplier-operations-v3.test.mjs` 8/8 PASS |
| **A06** | Supplier Contract & Offering | `SupplierContractsPanel.tsx`, `SupplierOfferingsPanel.tsx`, `supplier-v3.ts`. Đủ tạo nháp, kích hoạt, gia hạn, hiệu lực, giá vốn, currency, tách riêng `ALL_IN` và `DIRECT_NON_LABOR`. | `PASS` *(contract/source)* / `BLOCKED_ENVIRONMENT` *(live)* | Không cộng lẫn `ALL_IN` và `DIRECT_NON_LABOR` |
| **A07** | Long-term Service Station | `SupplierStationsPanel.tsx`, `supplier-v3-api.ts`. Gắn đúng `(supplier, contract, offering, shipId, areaId, terminalId)`, dùng `expectedRevision` và `placementReady`. | `PASS` *(contract/source)* / `BLOCKED_ENVIRONMENT` *(live)* | `supplier-operations-v3.test.mjs` PASS |
| **A08** | External Workforce Roster | `SupplierWorkforcePanel.tsx`, `supplier-v3.ts`. Hỗ trợ `CAPTAIN`, `SHIP_CREW`, `HOUSEKEEPING`, kiểm chứng chỉ còn hạn cho `CAPTAIN`, trạng thái `PENDING`/`ACTIVE`/`INACTIVE` và `revision`. | `PASS` *(MF1 OPS)* / `BE_BLOCKED` *(CRM lookup ở MF2)* | CRM chưa có API tra cứu roster hợp quyền (`BE_FE_HANDOFF.md:320`) |
| **A09** | Employee Profile Integration | `EmployeesPage.tsx`, `employee-profile-api.ts`, `employee-profile-model.ts`, `employee-model.ts`, `api-permissions.json`, `business-errors.ts`. | `PASS` *(contract/unit)* / `BLOCKED_ENVIRONMENT` *(live)* | 24/24 tests (`EP-01..EP-24`) PASS |
| **A10** | Tax & Port Fee Catalog | `passenger-charge-api.ts`, `PassengerChargeForm.tsx`, `TaxRateCatalogPage.tsx`, `PortPassengerFeeCatalogPage.tsx`. Bảo toàn BigDecimal, phân tách `PUBLISHED`/`CONTRACT`/`INTERNAL_POLICY`, readback xác minh ID & số tiền. | `PASS` *(contract/source)* / `BLOCKED_ENVIRONMENT` *(live)* | Không tự tính công thức ngoài BE |
| **A11** | Regulation Documents V3 | `regulation-document-api.ts`, `RegulationDocumentDetailPage.tsx`, `RegulationDocumentFormPage.tsx`. Đủ tạo/sửa/xóa nháp, phát hành, ngừng áp dụng, tạo phiên bản, `If-Match` revision, render text an toàn không XSS. | `PASS` *(contract/source)* / `BLOCKED_ENVIRONMENT` *(live)* | Readback verification đầy đủ sau mọi mutation |

---

## 5. MF1 → MF2 Data Handoff Matrix (H01–H12)

| ID | Domain | BE API | FE Consumer (MF1) | MF2 Consumer | Business Condition & Authorization | Status | Evidence |
|---|---|---|---|---|---|---|---|
| **H01** | Ship → CRM chọn tàu | `POST /cruise/eligible-ships`, `POST /cruise/{id}/assign-ship` | `ship-deck-cabin-api.ts` | `cruise-api.ts` | Tàu `ACTIVE`, không trùng lịch; `CRUISE_MANAGER` + `CRUISE_CREATE` + `CRUISE_ASSIGN_SHIP` + `SHIP_READ` | `PASS` *(source)* | Phân biệt `shipId` vs `shipModelId` |
| **H02** | Cabin Type → CRM giá tham chiếu | `GET/PUT /cruise-plans/{id}/cabin-rate-proposals` | `ship-deck-cabin-api.ts` | `crm-v3-api.ts` | Tàu có cabin/hạng phòng hợp lệ và số đêm dương; `CRUISE_MANAGER` phụ trách | `PASS` *(source)* | `crmV3Api.cabinProposals` / `saveCabinProposal` |
| **H03** | Area/POS → Ship Manager bố trí | `PUT /cruises/staffing-requests/{reqId}/service-placements/{svcId}` | `ship-areas-api.ts`, `ShipAreaPosConfig.tsx` | `staffing-api.ts`, `StaffingV2.tsx` | Area thuộc mô hình `READY`, POS bật và có `SERVICE_READ`; Ship Manager được phân công | `PASS` *(source)* | Dùng `expectedRevision`, `areaId`, `terminalId` |
| **H04** | Service Catalog → ASM lập chương trình | `GET /servicepackage/services`, `PUT /cruise-plans/{id}/service-schedules/{id}/sale-price` | `service-package-api.ts` | `CruisePrograms.tsx`, `ServiceSupplyWorkspace.tsx` | Dịch vụ `ACTIVE`; giá bán VND nguyên tách khỏi giá vốn offering; ASM được giao | `PASS` *(source)* | `api-permissions.json` & `CruisePrograms.tsx` |
| **H05** | Activity/Shore Catalog → ASM lựa chọn | `GET /activities`, `GET /shore-excursions`, `GET /cruise-plans/{id}/service-supply/programs/{kind}/{programId}/options` | `activity-api.ts`, `shore-excursion-api.ts` | `CruisePrograms.tsx`, `ProgramSupplySummary.tsx` | Danh mục `ACTIVE`, tour bờ khớp điểm đến và nhà cung cấp xác minh; ASM được giao | `PASS` *(source)* | `service-supply-api.ts` |
| **H06** | Supplier Offering → ASM chọn nguồn cung | `GET/POST/DELETE /cruise-plans/{id}/service-supply/{scheduleId}` | `supplier-v3-api.ts`, `SupplierOfferingsPanel.tsx` | `service-supply-api.ts`, `crm-v3-api.ts` (`supplyCosts`) | Hợp đồng `ACTIVE` bao phủ ngày chuyến; tách `ALL_IN` / `DIRECT_NON_LABOR` và currency | `PASS` *(source)* | `supplier-operations-v3.test.mjs` 8/8 PASS |
| **H07** | Supplier Insurance → Finance xác nhận bảo hiểm | `GET /cruise-plans/{id}/insurance`, `PUT /cruise-plans/{id}/insurance/baseline` | `SupplierClassificationPanel.tsx` (`INSURANCE`) | Chưa có FE Finance Insurance Workspace (thuộc MF2) | Nhà cung cấp `ACTIVE` + `VERIFIED` + capability `INSURANCE`; `FINANCE_OFFICER` được giao | `FE_GAP` *(MF2 backlog; MF1 ready)* | MF1 đã sẵn sàng cung cấp supplier bảo hiểm; workspace Finance thuộc phạm vi MF2 |
| **H08** | Station → ASM / Ship Manager | `GET /suppliers/{id}/contracts/{cid}/offerings/{oid}/stations`, `GET /cruise-plans/{id}/service-supply/{sid}/options` | `SupplierStationsPanel.tsx` | `service-supply-api.ts` | Offering `LONG_TERM` cần `placementReady = true` trên tàu chuyến | `PASS` *(source)* | Đọc `stationId` và `selectable` từ BE |
| **H09** | External Workforce → CRM chọn đội cung ứng | `POST/DELETE /cruise-plans/{id}/supplier-workforce` | `SupplierWorkforcePanel.tsx` (OPS) | Chưa có API tra cứu roster cho CRM | Roster `ACTIVE`, chứng chỉ `CAPTAIN` còn hạn; `GET /suppliers/{id}/workforce` hiện chỉ cấp `OPERATIONS_MANAGER` | `BE_BLOCKED` *(MF2)* | `BE_FE_HANDOFF.md:320` xác nhận API tra cứu roster cho CRM đang triển khai |
| **H10** | Employee Account → Phân công quản lý chuyến | `GET /cruise/{id}/staff/options`, `POST /cruise/{id}/staff` | `EmployeesPage.tsx`, `employee-profile-api.ts` | HR/V2: `cruise-staff-api.ts`, `HrStaffingDetail.tsx`; CRM/V3: chưa có quyền gọi `staff/options` | Nhân viên `ACTIVE`, `CAPTAIN` có `captain_profile_verified`; `GET /cruise/{id}/staff/options` yêu cầu `CRUISE_STAFF_ASSIGN` (chỉ HR) | `PASS` *(HR/V2)* / `BE_BLOCKED` *(CRM V3 manager lookup)* | `CruiseController.java:503`, `CruiseStaffService.java:98-111` |
| **H11** | Tax / Port Fee → CRM / OPS commercial dossier | `GET /cruise-plans/{id}/commercial-terms/sale` | `passenger-charge-api.ts` | `sale-terms.ts`, `OpsV3ReviewSummary.tsx` | Danh mục `active = true`, đúng phạm vi và khoảng hiệu lực; CRM phụ trách / OPS được giao | `PASS` *(source)* | Tự động đọc snapshot thuế/phí, không gọi route thiết lập cũ 410 |
| **H12** | Regulation Documents → Hồ sơ chuyến | `GET/PUT /cruise-plans/{id}/regulation-documents` | `regulation-document-api.ts` | `crm-v3-api.ts`, `OpsV3ReviewSummary.tsx` | Văn bản `PUBLISHED` còn hiệu lực theo phạm vi chuyến; dùng `If-Match` | `PASS` *(source)* | `crmV3Api.regulations` / `saveRegulations` |

---

## 6. Verified FE Defects (MF1 Scope)

- **Không phát hiện thêm lỗi FE mới nào trong phạm vi MF1 (A01–A11)** sau khi MF1-FE-01 đã khắc phục toàn bộ lỗi Employee Profile Integration.
- Các khoảng trống ghi nhận tại H07 (Finance Insurance Workspace), H09 (CRM External Workforce assignment UI + BE roster discovery), và H10 (CRM V3 manager selection discovery) đều thuộc phạm vi **MF2 backlog / BE_BLOCKED**, không phải lỗi MF1.

---

## 7. Files/Methods Changed

Trong đợt nghiệm thu MF1-FINAL: **0 file source được sửa thêm** (tuân thủ nguyên tắc *VERIFY FIRST — FIX ONLY VERIFIED FE DEFECTS*).

Tài liệu nghiệm thu được tạo mới:
- `docs/reports/MF1_MF2_TEST_DATA_MANIFEST.md`
- `docs/reports/MF1_FINAL_ACCEPTANCE_REPORT.md`

Các thay đổi implementation của MF1-FE-01 được giữ nguyên vẹn trong workspace:
- `CASMS_WebAdmin/src/features/employees/employee-profile-api.ts`
- `CASMS_WebAdmin/src/features/employees/employee-profile-model.ts`
- `CASMS_WebAdmin/src/features/employees/EmployeesPage.tsx`
- `CASMS_WebAdmin/src/features/employees/employee-model.ts`
- `CASMS_WebAdmin/src/features/employees/Employees.module.css`
- `CASMS_WebAdmin/src/shared/auth/api-permissions.json`
- `CASMS_WebAdmin/src/shared/api/business-errors.ts`
- `CASMS_WebAdmin/tests/employee-profile-contract.test.mjs`
- `CASMS_WebAdmin/tests/employee-profile-model.test.mjs`

---

## 8. Backend Blockers (Chuyển sang MF2 Backlog)

1. **H09 — CRM External Workforce Roster Lookup**: `GET /api/suppliers/{id}/workforce` chỉ cấp cho `OPERATIONS_MANAGER + SUPPLIER_READ`. `BE_FE_HANDOFF.md:320` xác nhận màn hình/API tra cứu roster dành riêng cho CRM và bước kiểm tra đủ crew trước dispatch vẫn đang triển khai phía BE.
2. **H10 — CRM V3 Manager Selection Options**: `GET /api/cruise/{cruiseId}/staff/options` yêu cầu `@PreAuthorize("hasAuthority('CRUISE_STAFF_ASSIGN')")` (`CruiseController.java:503`), thuộc phạm vi HR, chưa cấp nguồn tra cứu ứng viên quản lý chuyến (Finance/Ship/OPS) hợp quyền cho `CRUISE_MANAGER`.
3. Không có Backend blocker nào cản trở việc quản trị dữ liệu nền trong phạm vi MF1.

---

## 9. Test Results

Lệnh kiểm thử tại `CASMS_WebAdmin`:
- **MF1 Combined Contract, Model & Regression Suite** (`employee-profile-contract.test.mjs`, `employee-profile-model.test.mjs`, `supplier-operations-v3.test.mjs`, `ship-import.test.mjs`, `detail-refresh-boundaries.test.mjs`, `admin-backend-presentation.test.mjs`):
  - **63/63 PASS**, 0 fail, 0 skipped (`exit 0`).
- **Build & Static Quality**:
  - `npm run typecheck` (`tsc -b`): **PASS (exit 0)**.
  - `npm run build` (`tsc -b && vite build`): **PASS (exit 0, 2998 modules transformed)**.
  - Targeted `eslint --max-warnings 0` trên toàn bộ file MF1-FE-01: **PASS (exit 0, 0 errors, 0 warnings)**.
- **Pre-existing Baseline Failures (không do MF1)**:
  - `npm run lint`: 54 lỗi baseline sẵn có trong các script untracked `playwright/asm*/*.mjs` và `playwright/service-location/*.mjs` (0 lỗi trong `src/`).
  - `v2-workflow-sync.test.mjs` (2 pass / 4 fail — kỳ vọng route cũ `/admin/...`), `ship-workflow.test.mjs` (10 pass / 3 fail), `pricing-authorization.test.mjs` (9 pass / 1 fail), `phase-a-contract.test.mjs` (10 pass / 1 fail).

---

## 10. Live E2E Evidence

- **Status**: `BLOCKED_ENVIRONMENT`
- Kiểm tra runtime thực tế:
  - Backend local `127.0.0.1:8080`: `TcpTestSucceeded = False`.
  - WebAdmin local `127.0.0.1:5174`: `TcpTestSucceeded = False`.
  - Private credential fixture (`%LOCALAPPDATA%\CASMS\dataset-private\seed-state.local.json`, `CASMS_DEMO_CREDENTIALS_FILE`): `False`.
- Các scenario Live E2E theo role (Admin, HR Manager, Ship Manager, Operations Manager, ASM/Catalog roles) chưa thể thực thi và chưa có screenshots runtime. Không dùng mock để thay thế Live E2E.

---

## 11. Test Data Manifest

Đã tạo tại [MF1_MF2_TEST_DATA_MANIFEST.md](file:///c:/Users/USER/OneDrive/Documents/GitHub/CASMS_Frontend/docs/reports/MF1_MF2_TEST_DATA_MANIFEST.md). Toàn bộ định danh runtime được đánh dấu `NOT_VERIFIED` (0 UUID giả).

---

## 12. Git Safety

- FE branch: `feat/mf1-fe-01-master-data-integrity`, bảo toàn đầy đủ thay đổi MF1-FE-01 và các file untracked sẵn có.
- `git diff --check`: sạch (`exit 0`).
- `CASMS_Backend`: 0 thay đổi.
- Không chứa credentials/secrets, không tự động commit, push hoặc merge.

---

## 13. Remaining Risks

1. **Chưa chạy Live E2E trên môi trường tích hợp**: Cần xác nhận trực tiếp toàn bộ luồng tạo/sửa/đọc lại của A01–A11 và điền đầy đủ UUID thực tế vào `MF1_MF2_TEST_DATA_MANIFEST.md` trước khi chạy E2E MF2.
2. **MF2 Handoff Dependencies (H07, H09, H10)**: Finance Insurance Workspace (FE MF2) và CRM Roster/Manager lookup (BE + FE MF2) cần được hoàn thiện trong giai đoạn MF2.
3. **Baseline test drift**: Các bộ test cũ (`v2-workflow-sync.test.mjs` kỳ vọng `/admin/...`) cần được đồng bộ ở đợt dọn test riêng ngoài phạm vi MF1.

---

## 14. MF2 Readiness Verdict

**`MF1 IMPLEMENTATION ACCEPTED — LIVE E2E PENDING`**

Toàn bộ source contract, business rules V3 (A01–A11), MF1-FE-01, typecheck, build và 63/63 bài test tự động liên quan MF1 đều **PASS**, không còn lỗi FE nào trong phạm vi MF1. Điều kiện duy nhất còn lại để đóng hoàn toàn Live Acceptance trước khi chạy E2E MF2 là khởi chạy môi trường BE/FE local kèm bộ credential test để thực thi Phase D và hoàn thiện định danh thật trong `MF1_MF2_TEST_DATA_MANIFEST.md`.
