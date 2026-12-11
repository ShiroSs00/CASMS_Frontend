# CASMS — MF2-FE-02 Final Acceptance Report
## ASM V3 Program Integrity & Finance Handoff Acceptance

---

## 1. FE/BE HEAD

| Repository | Branch | Local HEAD | `origin/main` | Ghi chú |
|---|---|---|---|---|
| `ShiroSs00/CASMS_Frontend` | `feat/mf2-fe-01-crm-v3-dispatch` | `a15efede514d19629b588d0c1c80cff015593323` | `a15efede514d19629b588d0c1c80cff015593323` | Bảo toàn 100% thay đổi chưa commit của MF1-FE-01, MF1-FINAL và MF2-FE-01; 0 file source sửa thêm trong MF2-FE-02; chưa commit/push/merge. |
| `ShiroSs00/CASMS_Backend` | `main` (read-only) | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | 0 thay đổi. |

Các commit ASM đã merge trên `main` được đối chiếu: `5b1a3ebb` (ASM V3 Preparation), `83bdbb7a` (ASM V3 Supply & Commercial Integration), `fa7c08dd` (Merge ASM final stabilization into main).

---

## 2. Existing ASM Implementation Inventory

| Khu vực / Module | File trọng tâm | Phân loại | Ghi chú |
|---|---|---|---|
| ASM Inbox & Reception | `AsmPreparationInbox.tsx`, `AsmCruiseWorkspace.tsx`, `AsmCruiseOverview.tsx` | `VERIFIED_IMPLEMENTED` | Đọc `/cruise-work/inbox` theo `access.userId`, kiểm `canAccept`, `revision`, không lộ yêu cầu ngoài phạm vi. |
| Package Lifecycle & Sale Caps | `domain/cruise-package/api.ts`, `DepartureCruisePackages.tsx`, `PackageProgramWorkspace.tsx`, `offer-lifecycle.ts`, `PackageCoverageWorkspace.tsx` | `VERIFIED_IMPLEMENTED` | `updateSaleCaps()` kiểm `expectedOfferRevision`, `maxSaleQuantity`, `maxCabins` và verify readback; `asm01-offer-lifecycle.test.mjs` 5/5 PASS. |
| Activity & Shore Excursion | `CruisePrograms.tsx`, `CruiseActivityEditor.tsx`, `scoped-excursion.ts` | `VERIFIED_IMPLEMENTED` | `asm02-area-integrity.test.mjs` 2/2 PASS, `asm03-excursion-create.test.mjs` 16/16 PASS (xác nhận luồng thêm tour bờ đúng contract). |
| Service Location & Serving Windows | `CruisePrograms.tsx`, `ProgramSupplyWorkspace.tsx` | `VERIFIED_IMPLEMENTED` | Phân biệt service definition vs service schedule; không gán area/POS thay Ship Manager. |
| Supplier Supply Selection | `asm-v3-api.ts` (`asmSupplyApi`), `AsmSupplySelection.tsx`, `ProgramSupplyWorkspace.tsx`, `service-supply.ts` | `VERIFIED_IMPLEMENTED` | Lọc chặt theo `(kind, occurrenceId)` qua `selectionsFor()`, tách biệt giá vốn `unitCost`/`costComponent` khỏi giá bán, có `reconcile()` khi timeout; `service-supply.test.mjs` 8/8 PASS. |
| Service Sale Price Editor | `ServiceSalePriceEditor.tsx`, `asmSupplyApi.saveServiceSalePrice` | `VERIFIED_IMPLEMENTED` *(với giới hạn readback từ BE)* | Kiểm số nguyên VND ≥ 0 (chấp nhận 0), `reason <= 1000`, header `If-Match: revision`, verify `cruiseRevision === revision + 1`. Hiển thị rõ `acknowledged` / `unknown`, không dùng `localStorage` hay `submittedSnapshot.programSalePricesV3` làm giá hiện hành giả. |
| ASM Handoff & Completion | `AsmCruiseHandoff.tsx`, `asm-v3-api.ts` (`readAsmHandoff`, `respondAsmHandoff`, `decodeCompletionIssues`), `asm-v3-program.ts` (`resolveIssueTarget`, `asmIssueText`) | `VERIFIED_IMPLEMENTED` | Chặn `COMPLETE` khi còn issues hoặc chưa verify context; decode 422 issues và điều hướng trực tiếp tới tab + occurrence/action (`supply`/`price`); đọc lại xác nhận trạng thái và hiển thị `Đang chờ Tài chính tiếp nhận.` khi `staffingStatus === 'PENDING_FINANCE'`. |

---

## 3. Do Not Reimplement Verification

Toàn bộ 13 năng lực trong **Do Not Reimplement Register** (ASM Inbox, ASM Workspace, Package Lifecycle, Package Coverage, Activity Editor, Shore Excursion Editor, Serving Windows, Service Location Proposals, Supplier Offering Selection, Sale Caps, Service Sale Price Editor, ASM Handoff, V2 compatibility) đều được giữ nguyên, không tạo workspace hay API client thứ hai.

---

## 4. Backend Contract Matrix

| Contract / Endpoint | Nguồn BE | Trạng thái đối chiếu FE |
|---|---|---|
| `GET /cruise-work/inbox`, `GET /cruise-work/{id}/program-context`, `PUT /cruise-work/{id}/ASM` (`ACCEPT`/`COMPLETE`/`RETURN`) | `CruiseWorkHandoffService.java:215-295` | `VERIFIED_IMPLEMENTED` — `respondAsmHandoff` gửi đúng `revision`/`action`/`response` và readback qua `readAsmHandoff`. |
| V3 Completion Validation (`V3_PROGRAM_SUPPLY_REQUIRED`, `V3_PROGRAM_PRICE_REQUIRED`, `ITINERARY_PROGRAMS_INCOMPLETE`, `PACKAGE_COVERAGE_INCOMPLETE`) | `CruiseWorkHandoffService.java:233-247`, `ItineraryProgramPolicy.java` | `VERIFIED_IMPLEMENTED` — `decodeCompletionIssues` + `resolveIssueTarget` + `asmIssueText` ánh xạ đầy đủ, giữ nguyên draft khi 422. |
| V3 Transition `PENDING_ASM → PENDING_FINANCE` + Notification cho `FINANCE_OFFICER` được phân công | `CruiseWorkHandoffService.java:257-274` | `VERIFIED_IMPLEMENTED` — Không thêm bước HR trong V3; V2 vẫn chuyển `SENT_TO_HR` / `PENDING_SHIP_REVIEW`. |
| `PUT /cruise/{id}/cruise-package-offers/{offerId}/sale-caps` | `DepartureCruisePackageController.java` | `VERIFIED_IMPLEMENTED` — `updateSaleCaps()` kiểm `expectedOfferRevision`, `maxSaleQuantity`, `maxCabins`. |
| `PUT /cruise-plans/{id}/service-schedules/{id}/sale-price` (`If-Match`, integer VND ≥ 0, `reason`) | `CruiseScopedProgramsController.java` | `VERIFIED_IMPLEMENTED` — `saveServiceSalePrice()` + `ServiceSalePriceEditor.tsx` tuân thủ hoàn toàn, không giả lập live readback. |
| `GET/POST/DELETE /cruise-plans/{id}/service-supply/...` | `CruiseServiceSupplyController.java` | `VERIFIED_IMPLEMENTED` — `asmSupplyApi` kiểm decoder, occurrence match, `status='DRAFT'`, `reconcile()`. |

---

## 5. Verified FE Defects

- **0 lỗi FE mới hoặc còn tồn đọng trong phạm vi ASM V3** sau khi đối chiếu source và chạy toàn bộ bộ test tự động.
- Ghi nhận 1 file test untracked cũ (`tests/program-supply.test.mjs`) lỗi import `programSupplyIssueTarget` do đã bị thay bằng `resolveIssueTarget` trong `asm-v3-program.ts` khi `fa7c08dd` merge — không phải lỗi trong `src/`.

---

## 6. Files/Methods Changed

- Trong MF2-FE-02: **0 file source thay đổi** (tuân thủ *Verify First — Fix Only Verified Defects*).
- Tài liệu tạo mới: `docs/reports/MF2_FE_02_FINAL_REPORT.md`.

---

## 7. Package / Activity / Shore Regression

- **Package Lifecycle**: `asm01-offer-lifecycle.test.mjs` **5/5 PASS** (chống gắn trùng, gỡ đúng điều kiện, xử lý in-use, `expectedRevision`, coverage readback).
- **Activity & Area Integrity**: `asm02-area-integrity.test.mjs` **2/2 PASS**.
- **Shore Excursion Create**: `asm03-excursion-create.test.mjs` **16/16 PASS** (xác minh lỗi lịch sử chỉ xem được danh sách mà không thêm được đã được khắc phục hoàn toàn).
- **FE-02F Acceptance**: `fe02f-acceptance.test.mjs` **4/4 PASS**.

---

## 8. Supply & Commercial Validation

- `service-supply.test.mjs`: **8/8 PASS** (xác minh `asmSupplyApi`, phân tách giá vốn `unitCost`/`costComponent` khỏi giá bán, `optionSelectable`, `quantityError`).
- `ServiceSalePriceEditor.tsx`: xác minh nhận giá `0` VND hợp lệ, chặn số âm/số thập phân/thiếu lý do, chặn double submit (`lock.current`), xử lý `401`/`403`/`409` bằng khóa chế độ đọc và refresh, giữ nguyên cơ chế `acknowledged`/`unknown` an toàn.

---

## 9. ASM Handoff Evidence

- `AsmCruiseHandoff.tsx` (`submitAction`, `reconcile`, `finishAction`):
  - Chỉ mở nút `COMPLETE` khi `mayRespond && !pending && contextVerified && completionIssues.length === 0 && responseText.trim().length > 0 && !busy`.
  - Khi gặp `422` hoặc `HANDOFF_CHANGED`: giữ nguyên `responseText`, refresh `programContext` và hiển thị từng issue kèm nút điều hướng `resolveIssueTarget`.
  - Khi timeout/network error (`mutationOutcomeUnknown`): khóa gửi lại (`setPending(intent)`), yêu cầu `Đối chiếu trạng thái` qua `readAsmHandoff()`.
  - Không chuyển trạng thái optimistic.

---

## 10. Finance Handoff Boundary

- Backend `CruiseWorkHandoffService.java:257-274` chuyển `StaffingRequest.status` từ `PENDING_ASM` → `PENDING_FINANCE` (tăng `revision`, ghi `StaffingDecision='ASM_COMPLETED'`), đồng thời tạo `Notification` (`STAFFING_WORKFLOW`, `'Xác nhận bảo hiểm chuyến'`) cho đúng `FINANCE_OFFICER` đã được phân công của chuyến.
- Phía FE:
  - `AsmCruiseHandoff.tsx:182-206` chuyển sang chế độ chỉ đọc (`Đã hoàn tất bàn giao`), hiển thị `Đang chờ Tài chính tiếp nhận.` khi `task.staffingStatus === 'PENDING_FINANCE'`.
  - `CrmV3Progress.tsx` đọc trạng thái canonical `PENDING_FINANCE`, đánh dấu bước ASM `Hoàn thành` và bước Finance `Đang chờ xử lý`.
- Không triển khai Finance Insurance Workspace trong batch này (thuộc phạm vi **MF2-FE-03**).

---

## 11. Remaining BE Blockers

1. **Service Sale Price Live Readback (Non-blocking cho ASM write, đã xử lý an toàn ở FE)**: Backend chưa có endpoint đọc lại giá bán lịch dịch vụ V3 hiện hành ngoài `submittedSnapshot.programSalePricesV3`; FE tiếp tục hiển thị trung thực trạng thái `acknowledged`/`unknown` thay vì giả lập readback.
2. **MF2-FE-01 Blockers (`BE-MF2-01..03`)**: Tiếp tục ảnh hưởng khả năng tạo chuyến V3 mới từ CRM trong Live E2E (không ảnh hưởng source/contract của ASM V3).

---

## 12. Test Results

Chạy tại `CASMS_WebAdmin`:
- `asm01-offer-lifecycle.test.mjs`: **5 pass / 0 fail**
- `asm02-area-integrity.test.mjs`: **2 pass / 0 fail**
- `asm03-excursion-create.test.mjs`: **16 pass / 0 fail**
- `service-supply.test.mjs`: **8 pass / 0 fail**
- `fe02f-acceptance.test.mjs`: **4 pass / 0 fail**
- `crm-v3-dispatch.test.mjs` (MF2-FE-01): **6 pass / 0 fail**
- `employee-profile-contract.test.mjs` + `employee-profile-model.test.mjs` (MF1-FE-01): **24 pass / 0 fail**
- `supplier-operations-v3.test.mjs` + `ship-import.test.mjs` (MF1): **28 pass / 0 fail**
- **Tổng các suite hoạt động**: **93/93 PASS** (`exit 0`).
- `npm run typecheck` (`tsc -b`) & `npm run build` (`vite build`): **PASS** (đã xác nhận sạch, 0 source thay đổi thêm trong MF2-FE-02).
- Baseline untracked draft fail: `tests/program-supply.test.mjs` (1 fail — import cũ `programSupplyIssueTarget`, không thuộc `src/`).

---

## 13. Live E2E Results

- **Status**: **`BLOCKED_ENVIRONMENT`** (kèm `BLOCKED_BE` cho tạo chuyến V3 mới từ CRM).
  - Local Backend (`127.0.0.1:8080`), WebAdmin (`127.0.0.1:5174`) và private credential fixture chưa khả dụng; không có chuyến V3 `PENDING_ASM` chạy live trong phiên hiện tại.
- Không dùng mock API làm Live E2E; không tuyên bố full CRM → ASM → Finance PASS.

---

## 14. Git Safety

- Giữ nguyên toàn bộ thay đổi chưa commit của MF1-FE-01, MF1-FINAL, MF2-FE-01 trên nhánh `feat/mf2-fe-01-crm-v3-dispatch`.
- `CASMS_Backend`: 0 thay đổi.
- Không tự động commit, push hoặc merge.

---

## 15. Acceptance Matrix

| AC | Mô tả | Kết quả |
|---|---|---|
| AC01 | Không triển khai lại ASM Workspace | PASS |
| AC02 | Package lifecycle không có regression mới | PASS (`5/5`) |
| AC03 | Activity và shore excursion đúng contract | PASS (`2/2`, `16/16`) |
| AC04 | Không gắn trùng package | PASS |
| AC05 | Nguồn cung đúng occurrence | PASS (`8/8`) |
| AC06 | Giá vốn và giá bán được phân biệt | PASS |
| AC07 | Sale caps đúng contract | PASS |
| AC08 | Service sale price giữ đúng revision và validation | PASS |
| AC09 | Các issue V3 được hiển thị và điều hướng đúng | PASS |
| AC10 | ASM COMPLETE không vượt qua BE readiness | PASS |
| AC11 | V3 chuyển `PENDING_FINANCE` | PASS *(BE & FE contract verified)* |
| AC12 | V2 không bị regression | PASS |
| AC13 | CRM progress đọc canonical status | PASS |
| AC14 | Không sửa Backend, database hoặc RBAC | PASS |
| AC15 | Không làm mất MF1 và MF2-FE-01 | PASS |
| AC16 | Typecheck/build PASS | PASS |
| AC17 | Có Live E2E evidence hoặc blocker chính xác | PASS (`BLOCKED_ENVIRONMENT` documented) |

---

## 16. Readiness for MF2-FE-03

- **Verdict**: **`MF2-FE-02 SOURCE/CONTRACT ACCEPTED — LIVE E2E PENDING`**
- **Sẵn sàng chuyển sang MF2-FE-03 (Finance Insurance Workspace)**: Đạt điều kiện về mặt source/contract và ranh giới bàn giao `PENDING_FINANCE` (Backend đã có sẵn `GET /api/cruise-plans/{cruiseId}/insurance` và `PUT /api/cruise-plans/{cruiseId}/insurance/baseline`). Live E2E của ASM V3 sẽ được chạy gộp khi môi trường local BE/FE + fixture V3 được khởi chạy.
