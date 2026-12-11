# CASMS — MF2-FE-03 Final Report
## Finance Insurance Workspace & Ship Handoff Integration (FE-only · Backend Contract Driven)

---

## 1. FE/BE HEAD

| Repository | Branch | Local HEAD | `origin/main` | Ghi chú |
|---|---|---|---|---|
| `ShiroSs00/CASMS_Frontend` | `feat/mf2-fe-01-crm-v3-dispatch` | `a15efede514d19629b588d0c1c80cff015593323` | `a15efede514d19629b588d0c1c80cff015593323` | Bảo toàn 100% MF1-FE-01, MF1-FINAL, MF2-FE-01, MF2-FE-02; bổ sung contract-backed Insurance API, model, permission mapping, error codes và tests; chưa commit/push/merge. |
| `ShiroSs00/CASMS_Backend` | `main` (read-only) | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | 0 thay đổi. |

---

## 2. Existing Finance Inventory

- **Finance routes hiện có**: `/finance`, `/finance/transactions`, `/finance/bookings`, `/finance/bookings/:bookingId` — được bảo toàn nguyên vẹn.
- **Notifications**: `notification-resolver.ts` trả `null` cho `FINANCE_OFFICER` khi nhận `STAFFING_WORKFLOW` (không parse `title`/`content` hay dùng `notificationId` làm `cruiseId`).
- **Ship Manager Handoff**: `ShipV3Review.tsx` + `ship-v3-review-model.ts` đã triển khai `SHIP_CHECKED` và `SHIP_RETURN_FINANCE` (kèm xử lý `INSURANCE_PROGRAM_STALE`).
- **Chưa thêm route `/finance/insurance` hoặc menu mới** do 5 contract đọc BE (`BE-MF2-04..08`) chưa tồn tại — tuân thủ nguyên tắc không thêm menu dẫn đến trang không có chức năng thực tế.

---

## 3. Insurance Contract Matrix

| Contract | Endpoint / Nguồn BE | Trạng thái FE | Ghi chú |
|---|---|---|---|
| Read Insurance Metadata | `GET /api/cruise-plans/{cruiseId}/insurance` (`CruiseInsuranceController.java:33`) | `IMPLEMENTED` (`insurance-api.ts`) | Chỉ decode đúng 4 field `(programFingerprint, selectionId, current, revision)`, không thêm field giả. |
| Confirm Baseline Insurance | `PUT /api/cruise-plans/{cruiseId}/insurance/baseline` (`CruiseInsuranceController.java:39`) | `IMPLEMENTED` (`insurance-api.ts`) | Validate chặt toàn bộ `ConfirmInput`, giữ decimal string 15.4 không mất chính xác, 1 mutation duy nhất, không gọi staffing transition thứ hai. |
| Finance Inbox | Không có trên BE | `BLOCKED_BE` (`BE-MF2-04`) | `StaffingWorkflowService.inbox()` & `CruiseWorkHandoffService.inbox()` không hỗ trợ `FINANCE_OFFICER`. |
| Eligible Insurance Suppliers | Không có trên BE cho Finance | `BLOCKED_BE` (`BE-MF2-05`) | `FINANCE_OFFICER` không có `SUPPLIER_READ`. |
| Insurance Detail Readback | Không có trên BE | `BLOCKED_BE` (`BE-MF2-06`) | `GET /insurance` chỉ trả metadata. |
| Finance Program Context | Không có trên BE cho Finance | `BLOCKED_BE` (`BE-MF2-07`) | `CruiseController.detail()` chặn `financeOnly(auth)`. |
| Notification Structured Target | Không có trên BE | `BLOCKED_BE` (`BE-MF2-08`) | `NotificationResponse` thiếu `cruiseId`/`requestId`. |

---

## 4. Authorization Audit

- `CruiseInsuranceController.java:20`: `@PreAuthorize("hasRole('FINANCE_OFFICER')")`.
- `CruiseInsuranceService.java:117-124`: kiểm tra `AssignedCruiseManagers.exists(cruise, actor, 'FINANCE_OFFICER')`, trả `403 INSURANCE_FINANCE_SCOPE_FORBIDDEN` nếu ngoài phân công.
- `api-permissions.json`: đã đồng bộ 2 rule `GET /cruise-plans/{cruiseId}/insurance` và `PUT /cruise-plans/{cruiseId}/insurance/baseline` (`roles: ["FINANCE_OFFICER"]`, `permissions: []`, `mode: "ALL"`).
- Không cấp thêm `SUPPLIER_READ` hay `CRUISE_READ` cho Finance; không dùng `PAYMENT_READ` để suy ra quyền bảo hiểm; không dùng token role khác.

---

## 5. Delta Implementation

1. **`CASMS_WebAdmin/src/features/cruises/api/insurance-api.ts`**:
   - `decodeInsuranceView(value)`: kiểm 64 ký tự hex thường cho `programFingerprint`, `selectionId` là `null` hoặc UUID, `current` boolean, `revision` số nguyên không âm.
   - `getInsurance(cruiseId, signal)`: dùng shared `apiRequest`, encode path, hỗ trợ `AbortSignal`.
   - `confirmBaselineInsurance(cruiseId, input)`: chạy preflight validation, gửi 1 request `PUT /cruise-plans/{cruiseId}/insurance/baseline` (không auto-retry, không tự sửa `expectedFingerprint`/`expectedRevision`, không gọi thêm staffing transition), xác nhận response trả về có `selectionId`, `current === true`, `programFingerprint === input.expectedFingerprint` và `revision > input.expectedRevision`.
2. **`CASMS_WebAdmin/src/features/cruises/model/insurance-contract.ts`**:
   - `INSURANCE_RISK_LABELS` (`LOW` → `Thấp`, `MEDIUM` → `Trung bình`, `HIGH` → `Cao`).
   - `validateInsuranceDraft()`, `validateMoneyDecimal()` (decimal string tới 15 nguyên + 4 thập phân, `premium >= 0`, `sumInsured > 0`), `validateCoveragePeriod()` (ISO-8601 có offset, `validTo > validFrom`, bao phủ `[departureAt, returnAt]`).
   - `resolveInsuranceReadState()`: tường minh `hasFullDetailReadback: false` và `provesShipHandoff: false`.
   - `evaluateInsuranceConfirmationEligibility()`: kiểm đủ role/scope, workflow state, program context, supplier source & eligibility, stale fingerprint/revision, double submit, draft errors.
   - `reconcileInsuranceConfirmation(before, after)`: phân biệt `confirmed_metadata_only`, `unchanged`, `stale_or_changed` sau lỗi timeout/mất kết nối.
3. **`CASMS_WebAdmin/src/shared/auth/api-permissions.json`** & **`CASMS_WebAdmin/src/shared/api/business-errors.ts`**:
   - Bổ sung 2 rule `CruiseInsuranceController` và 2 mã lỗi `INSURANCE_COVERAGE_INVALID`, `INSURANCE_FINANCE_SCOPE_FORBIDDEN`.

---

## 6. Files/Methods Changed

| File | Thay đổi |
|---|---|
| `CASMS_WebAdmin/src/features/cruises/api/insurance-api.ts` *(Added)* | `decodeInsuranceView`, `getInsurance`, `confirmBaselineInsurance` |
| `CASMS_WebAdmin/src/features/cruises/model/insurance-contract.ts` *(Added)* | `INSURANCE_RISK_LABELS`, `validateMoneyDecimal`, `validateCoveragePeriod`, `validateInsuranceDraft`, `resolveInsuranceReadState`, `evaluateInsuranceConfirmationEligibility`, `reconcileInsuranceConfirmation` |
| `CASMS_WebAdmin/src/shared/auth/api-permissions.json` *(Modified)* | Added `GET /cruise-plans/{cruiseId}/insurance`, `PUT /cruise-plans/{cruiseId}/insurance/baseline` |
| `CASMS_WebAdmin/src/shared/api/business-errors.ts` *(Modified)* | Added `INSURANCE_COVERAGE_INVALID`, `INSURANCE_FINANCE_SCOPE_FORBIDDEN` |
| `CASMS_WebAdmin/tests/finance-insurance-contract.test.mjs` *(Added)* | Contract & model tests covering `FIN01–FIN29` |
| `docs/reports/MF2_FE_03_BE_HANDOFF.md` *(Added)* | Backend handoff specification `BE-MF2-04..08` |
| `docs/reports/MF2_FE_03_FINAL_REPORT.md` *(Added)* | Final acceptance report |

---

## 7. UX/UI

Không dựng `FinanceInsuranceWorkspace.tsx` hoặc menu `/finance/insurance` trong đợt này vì thiếu `BE-MF2-04` (inbox), `BE-MF2-05` (nhà bảo hiểm) và `BE-MF2-07` (hành trình/chương trình). Nhãn tiếng Việt (`INSURANCE_RISK_LABELS`), thông báo lỗi nghiệp vụ (`business-errors.ts`), và trạng thái readback trung thực (`resolveInsuranceReadState`) đã sẵn sàng để gắn UI ngay khi Backend hoàn thiện `BE-MF2-04..08`.

---

## 8. Mutation Integrity

- Bảo toàn độ chính xác decimal 15.4 bằng chuỗi số chuẩn (`string`) thay vì float JS.
- Không tự động retry `PUT /insurance/baseline`; khi timeout (`mutationOutcomeUnknown`), dùng `reconcileInsuranceConfirmation()` so sánh metadata trước/sau và không tuyên bố đã xác minh đầy đủ nội dung chi tiết.
- Không gọi staffing transition thứ hai (`CruiseInsuranceService.confirm()` tự chuyển `PENDING_FINANCE → PENDING_SHIP_REVIEW` trong cùng transaction).

---

## 9. Ship Handoff Evidence

- Backend `CruiseInsuranceService.java:88-102` nguyên tử hóa việc chuyển `PENDING_FINANCE → PENDING_SHIP_REVIEW`, ghi `FINANCE_INSURANCE_CONFIRMED` và tạo `Notification` cho `SHIP_MANAGER` được phân công.
- FE `ShipV3Review.tsx` đã sẵn sàng nhận hồ sơ `PENDING_SHIP_REVIEW`, thực hiện `SHIP_CHECKED` hoặc `SHIP_RETURN_FINANCE` (trả lại `PENDING_FINANCE`).
- Chưa có bằng chứng Live E2E do `BE-MF2-04..08` + `BLOCKED_ENVIRONMENT`.

---

## 10. Backend Blockers

1. `BE-MF2-04` — `BLOCKED_BE_FINANCE_INBOX`
2. `BE-MF2-05` — `BLOCKED_BE_INSURANCE_SUPPLIER_SOURCE`
3. `BE-MF2-06` — `BLOCKED_BE_INSURANCE_DETAIL_READBACK`
4. `BE-MF2-07` — `BLOCKED_BE_FINANCE_PROGRAM_CONTEXT`
5. `BE-MF2-08` — `BLOCKED_BE_NOTIFICATION_TARGET`

---

## 11. BE Handoff Document

Đã lập đầy đủ tại [MF2_FE_03_BE_HANDOFF.md](file:///c:/Users/USER/OneDrive/Documents/GitHub/CASMS_Frontend/docs/reports/MF2_FE_03_BE_HANDOFF.md).

---

## 12. Test Results

- `finance-insurance-contract.test.mjs`: **6/6 test groups PASS** (bao phủ `FIN01–FIN29`).
- Tổng hợp regression cùng MF1 + MF2-FE-01 + MF2-FE-02 (`93` test trước + `6` test mới = **99/99 PASS**, 0 fail).
- `tests/program-supply.test.mjs` (untracked baseline draft): ghi nhận riêng lỗi import cũ `programSupplyIssueTarget`, không chỉnh sửa tùy ý.

---

## 13. Live E2E

- **Status**: **`BLOCKED_BE` + `BLOCKED_ENVIRONMENT`**.
- Thiếu `BE-MF2-04..08` để Finance mở hồ sơ và chọn nhà cung cấp bảo hiểm từ UI, đồng thời môi trường local BE `:8080`, WebAdmin `:5174` và private credentials chưa chạy.

---

## 14. Regression

- `npm run typecheck` (`tsc -b`): **PASS (exit 0)**.
- `npm run build` (`tsc -b && vite build`): **PASS (exit 0)**.
- Targeted `eslint --max-warnings 0` trên toàn bộ file MF2-FE-03: **PASS (exit 0, 0 warnings)**.
- Finance Booking/Payment, Notification routing, CRM V3 Dispatch, ASM V3 Handoff, MF1 Employee Profile / Supplier / Ship: **0 regression mới**.

---

## 15. Git Safety

- Branch `feat/mf2-fe-01-crm-v3-dispatch` bảo toàn nguyên vẹn toàn bộ MF1-FE-01, MF1-FINAL, MF2-FE-01, MF2-FE-02 và MF2-FE-03.
- `CASMS_Backend`: 0 thay đổi.
- Không chứa credentials/secrets, không tự động commit, push hoặc merge.

---

## 16. Acceptance Matrix

| AC | Mô tả | Kết quả |
|---|---|---|
| AC01 | Không triển khai lại Finance Booking/Payment | PASS |
| AC02 | Insurance API consumer đúng contract | PASS |
| AC03 | Decode response authoritative | PASS |
| AC04 | Finance actor scope đúng | PASS |
| AC05 | Supplier source hợp quyền | `BLOCKED_BE` (`BE-MF2-05`) |
| AC06 | Program context authoritative | `BLOCKED_BE` (`BE-MF2-07`) |
| AC07 | Risk validation đúng | PASS |
| AC08 | Money validation đúng (BigDecimal 15.4, 0 premium valid, sum > 0) | PASS |
| AC09 | Date validity đúng (ISO-8601 offset + cruise window) | PASS |
| AC10 | Fingerprint/revision guard | PASS |
| AC11 | Không tự động retry mutation | PASS |
| AC12 | Không tạo handoff thứ hai | PASS |
| AC13 | Không suy ra full readback từ metadata | PASS |
| AC14 | Finance chuyển đúng Ship Manager khi runtime xác minh được | `BLOCKED_BE` + `BLOCKED_ENVIRONMENT` |
| AC15 | Xử lý returned insurance đúng contract | `BLOCKED_BE` (`BE-MF2-04`, `BE-MF2-06`) |
| AC16 | Notification target không giả định identifier | PASS (`BE-MF2-08` documented) |
| AC17 | Không sửa Backend hoặc RBAC | PASS |
| AC18 | Không ảnh hưởng các batch trước | PASS |
| AC19 | Typecheck/build PASS | PASS |
| AC20 | Có Live E2E evidence hoặc blocker chính xác | PASS (`BLOCKED_BE` + `BLOCKED_ENVIRONMENT`) |

---

## 17. Readiness for MF2-FE-04

- **Verdict**: **`MF2-FE-03 PARTIAL — BE CONTRACT BLOCKERS`**
- API client, pure validation model, permission mapping, error mapping và contract test cho Finance Insurance đã hoàn tất sẵn sàng. Việc dựng UI workspace Finance sẽ hoàn thiện ngay sau khi Backend bàn giao `BE-MF2-04..08`.
- **Sẵn sàng chuyển sang MF2-FE-04 (Ship Manager V3 Review & OPS Approval Acceptance)** vì `ShipV3Review.tsx` và luồng OPS V3 đã có sẵn trên `main` (`16435054`, `a15efede`).
