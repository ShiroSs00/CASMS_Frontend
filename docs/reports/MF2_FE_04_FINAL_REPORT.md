# CASMS — MF2-FE-04 Final Acceptance Report
## Ship Manager V3 Operational Acceptance & CRM Handoff

---

## 1. FE/BE HEAD

| Repository | Branch | Local HEAD | `origin/main` | Ghi chú |
|---|---|---|---|---|
| `ShiroSs00/CASMS_Frontend` | `feat/mf2-fe-01-crm-v3-dispatch` | `a15efede514d19629b588d0c1c80cff015593323` | `a15efede514d19629b588d0c1c80cff015593323` | Bảo toàn 100% MF1-FE-01, MF1-FINAL, MF2-FE-01..03; 0 file `src/` sửa thêm; bổ sung `tests/ship-v3-review.test.mjs`; chưa commit/push/merge. |
| `ShiroSs00/CASMS_Backend` | `main` (read-only) | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | 0 thay đổi. |

Các commit Ship Manager V3 trên `main` đã đối chiếu: `0c1ec44e` (Implement Ship Manager V3 operational review) và `16435054` (Merge Ship Manager V3 operational review).

---

## 2. Existing Implementation Inventory

| Module | File | Trạng thái |
|---|---|---|
| Ship Operations Workspace | `features/cruises/staffing/ShipOperationsWorkspace.tsx` | `VERIFIED_IMPLEMENTED` — tải inbox, pipeline, location inbox, phân tách V2/V3. |
| Ship Operations Detail | `features/cruises/staffing/ShipOperationsDetail.tsx` | `VERIFIED_IMPLEMENTED` — `assignedV3` chỉ xác nhận từ `inboxRequests` khớp `id`/`cruiseId`/`V3`/`PENDING_SHIP_REVIEW`; `knownV3` không cấp quyền ghi. |
| Ship V3 Review | `features/cruises/staffing/ShipV3Review.tsx` | `VERIFIED_IMPLEMENTED` — quản lý P0 Area, P0 POS, Service Placement tuần tự với `runPlan()`, `savePlacement()`, `transition()`, `reconcile()`. |
| Ship V3 Review Model | `features/cruises/staffing/ship-v3-review-model.ts` | `VERIFIED_IMPLEMENTED` — `verifyReviewScope`, `readV3Review`, `sameAreas`, `placedPos`, `placedService`, `nextPlacementOption`, `usablePlacement`, `matchesV3Transition`, `shipV3Error`. |
| Staffing API | `features/cruises/staffing/staffing-api.ts` | `VERIFIED_IMPLEMENTED` — `saveShipPlan` (ép `needs: []` cho V3), `placePos`, `placeService`, `transition`. |
| CRM Progress Consumer | `features/cruises/components/CrmV3Progress.tsx` | `VERIFIED_IMPLEMENTED` — đọc trạng thái canonical `SHIP_REVIEWED` (bước 4/5). |

---

## 3. Do Not Reimplement Verification

Toàn bộ 14 hạng mục trong **Do Not Reimplement Register** đều được bảo toàn nguyên vẹn; không tạo Ship Manager Workspace, API client hoặc placement model thứ hai.

---

## 4. Backend Contract Matrix

| Contract | Nguồn BE (`StaffingWorkflowService.java`) | Đối chiếu FE |
|---|---|---|
| `GET /cruises/staffing-requests/inbox`, `/pipeline`, `/{id}`, `/{id}/review-details` | Assigned Ship Manager scope | `ShipOperationsDetail.tsx`, `readV3Review()`, `verifyReviewScope()` — kiểm `cruiseId`, `id`, `workflowVersion==='V3'`, `revision >= before.revision`. |
| `PUT /cruises/staffing-requests/{id}/ship-plan` | `:918-964` (`activeAreaIds`, `needs=[]` cho V3, `expectedRevision`) | `staffingApi.saveShipPlan(start.request, areas.ids, [])`, xác nhận `sameAreas()` + `revision + 1` + `readV3Review()`. |
| `PUT /cruises/staffing-requests/{id}/area-pos/{areaId}` | `:1951` (`terminalId`, `expectedRevision`) | `staffingApi.placePos(start.request, area.areaId, selected)` dùng `terminalId`, xác nhận `placedPos()` + `revision + 1`. |
| `PUT /cruises/staffing-requests/{id}/service-placements/{serviceId}` | `:1945` (`areaId`, `terminalId`, `expectedRevision`) | `staffingApi.placeService(working.request, serviceId, areaId, terminalId)`, xác nhận `placedService()` + `revision + 1`. |
| `POST /cruises/staffing-requests/{id}/SHIP_CHECKED` | `:642-664` (`insurance.requireCurrentEvidence`, `validShipPlanFingerprint`, `PENDING_SHIP_REVIEW → SHIP_REVIEWED`, notify CRM) | `transition()` kiểm `canCheck`, `decisionFresh`, không còn draft chưa lưu, verify `matchesV3Transition()` cả ở response lẫn readback `staffingApi.detail()`. |
| `POST /cruises/staffing-requests/{id}/SHIP_RETURN_FINANCE` | `:665-672` (`comment` bắt buộc, `PENDING_SHIP_REVIEW → PENDING_FINANCE`, notify Finance) | `transition()` chặn `reason.trim()` rỗng, giữ nguyên phương án đã lưu, verify `matchesV3Transition()`. |

---

## 5. Area Selection Regression (P0)

- **Kết quả**: **PASS (Source & Contract Verified)** — lỗi lịch sử không phân công được khu vực đã được xử lý triệt để trong `ShipV3Review.tsx:262-290`.
- Hiển thị checkbox đúng danh sách `details.areas` thuộc tàu/mô hình hiện hành; cảnh báo `unavailableAreaCount` nếu có khu vực ngoài mô hình; chặn lưu khi `areas.revision !== details.request.revision`, khi `sameAreas(details, areas.ids)` hoặc khi có ID ngoài danh sách BE; gửi `needs: []` theo đúng ràng buộc V3 (`STAFFING_SHIP_PLAN_NEEDS_NOT_EDITABLE`); xác nhận readback 2 lần (`step()` + `readV3Review()`).

---

## 6. POS Assignment Regression (P0)

- **Kết quả**: **PASS (Source & Contract Verified)** — lỗi lịch sử không phân công được máy POS đã được xử lý triệt để trong `ShipV3Review.tsx:291-310`.
- Hiển thị từng khu vực đang mở (`activeIds.includes(area.areaId)`), liệt kê POS hiện hành (`area.terminals`) và dropdown `area.eligibleTerminals` sử dụng `terminalId` (không dùng tên hiển thị).
- Chặn `Gắn POS` khi POS chưa chọn, không nằm trong `eligibleTerminals`, hoặc đã gắn (`placedPos()`).
- Gửi `expectedRevision`, kiểm `placedPos()` + `revision + 1` và đọc lại toàn bộ `ReviewDetails`.

---

## 7. Service Placement Integrity

- `savePlacement()` (`ShipV3Review.tsx:131-159`) sử dụng `assignmentOptions` từ BE và lọc bằng `usablePlacement()` (kiểm tra `assignmentOptionHardBlockers(option).length === 0`, `availableActions.length === 1`).
- Thực hiện tuần tự từng bước có kiểm soát revision: `OPEN_AREA` → `ASSIGN_AREA_POS` → `ASSIGN_SERVICE`, gọi lại `nextPlacementOption(working, serviceId, target)` sau mỗi bước để lấy revision và trạng thái mới nhất từ BE.
- Không nhầm `serviceId` với `serviceScheduleId`, không hardcode hay mở rộng ứng viên ngoài options BE.

---

## 8. Insurance Evidence

- Khi BE trả `INSURANCE_PROGRAM_STALE`, `ShipV3Review.tsx:74,186` bật `insuranceStale = true` → khóa nút `Xác nhận phương án tàu` (`canCheck = false`), đóng modal xác nhận, hiển thị hướng dẫn nghiệp vụ (`Chương trình đã thay đổi. Trả Tài chính để xác nhận lại bảo hiểm.`) và vẫn giữ nút `Trả Tài chính` hoạt động.
- Không gọi `GET /cruise-plans/{id}/insurance` bằng token Ship Manager; không tự tính fingerprint hay xác nhận bảo hiểm thay Finance.

---

## 9. Mutation Recovery

- **Partial completion**: Nếu bước 1 (`OPEN_AREA`) thành công và bước 2/3 lỗi, `completed` ghi nhận bước đã lưu (`setMessage(completed.join(' · '))`), hiển thị lỗi thực tế ở `error`, gọi `onPlacementChanged?.()` và `review.retry()` để đọc lại dữ liệu canonical; không giả lập atomic transaction hay tự rollback.
- **Unknown outcome / timeout**: `runPlan()` và `transition()` thiết lập `recovery` checkpoint (`Đối chiếu với máy chủ` qua `reconcile()`) và khóa thao tác mới cho đến khi đối chiếu xong với BE; chống double submit bằng `lock.current` + `busy`.

---

## 10. Ship Review Completion

- `SHIP_CHECKED` chỉ khả dụng khi `canCheck` (`canWrite && ready && !insuranceStale`), `decisionFresh`, và không còn lựa chọn chưa lưu (`!areas && !placement?.optionKey && !Object.values(posDraft).some(Boolean)`).
- Không chuyển trạng thái optimistic: xác minh `matchesV3Transition` (`status === 'SHIP_REVIEWED'`, `revision === before.revision + 1`) trên cả response `POST` và readback `staffingApi.detail()`, sau đó khóa quyền ghi.

---

## 11. Finance Return Boundary

- `SHIP_RETURN_FINANCE` bắt buộc `reason.trim()` khác rỗng; thông báo rõ phương án đã lưu vẫn được giữ; xác minh readback về `PENDING_FINANCE` và khóa mutation Ship Manager.
- Không tuyên bố vòng Finance re-confirm đã nghiệm thu live do Finance Workspace đang chờ `BE-MF2-04..08`.

---

## 12. CRM Handoff Evidence

- `CrmV3Progress.tsx` đọc trạng thái canonical `SHIP_REVIEWED` (bước 4/5: `CRM hoàn thiện hồ sơ`), mở nút `Mở hồ sơ xét duyệt`.
- Không triển khai lại CRM Economics, Cabin Price Proposal, Regulation Documents hay Dossier Submission (thuộc MF2-FE-05).

---

## 13. Verified FE Defects

- **0 lỗi FE mới hoặc còn tồn đọng trong Ship Manager V3** (cả hai lỗi lịch sử Area và POS đều đã được khắc phục đúng contract trong `0c1ec44e` / `16435054`).

---

## 14. Files/Methods Changed

- **0 file `src/` thay đổi**.
- Bổ sung test contract: [ship-v3-review.test.mjs](file:///c:/Users/USER/OneDrive/Documents/GitHub/CASMS_Frontend/CASMS_WebAdmin/tests/ship-v3-review.test.mjs).
- Tạo báo cáo: `docs/reports/MF2_FE_04_FINAL_REPORT.md`.

---

## 15. Test Results

- `ship-v3-review.test.mjs`: **5/5 test groups PASS** (bao phủ `SHIP01`, `SHIP03`, `SHIP05–SHIP20`, `SHIP23–SHIP27`).
- Bộ test tích lũy toàn bộ MF1 + MF2-FE-01..04 (`ship-v3-review`, `finance-insurance-contract`, `crm-v3-dispatch`, `asm01..03`, `service-supply`, `fe02f-acceptance`, `employee-profile-contract/model`, `supplier-operations-v3`, `ship-import`): **104/104 PASS**, 0 fail (`exit 0`).
- `npm run typecheck` & `npm run build`: **PASS** (0 thay đổi `src/` sau lần build PASS 3.29s ở MF2-FE-03).
- Ghi nhận riêng baseline untracked draft `tests/program-supply.test.mjs` lỗi import cũ `programSupplyIssueTarget` (không chỉnh sửa tùy ý).

---

## 16. Live E2E

- **Status**: **`BLOCKED_ENVIRONMENT`** (+ `BLOCKED_BE` trên các bước CRM/Finance trước đó để sinh fixture V3 mới từ đầu).
- Local Backend (`127.0.0.1:8080`), WebAdmin (`127.0.0.1:5174`) và private credentials chưa chạy; chưa có screenshots runtime cho Area/POS/Service Placement live. Không dùng mock làm Live E2E.

---

## 17. Remaining Blockers

- Không có Backend blocker mới nào ở bước Ship Manager V3 (`BE-MF2-01..08` thuộc các bước CRM/Finance trước đó).
- Cần môi trường live + chuyến V3 ở `PENDING_SHIP_REVIEW` để hoàn tất Live E2E chứng thực giao diện Area/POS/Service Placement.

---

## 18. Git Safety

- Giữ nguyên toàn bộ thay đổi chưa commit của MF1 và MF2-FE-01..03 trên nhánh `feat/mf2-fe-01-crm-v3-dispatch`.
- `CASMS_Backend`: 0 thay đổi.
- Không tự động commit, push hoặc merge.

---

## 19. Acceptance Matrix

| AC | Mô tả | Kết quả |
|---|---|---|
| AC01 | Không triển khai lại Ship Manager Workspace | PASS |
| AC02 | Assigned manager scope đúng | PASS *(source/contract)* |
| AC03 | Finance pending read-only | PASS *(source/contract)* |
| AC04 | Area selection đúng contract (P0) | PASS *(source/contract)* / `BLOCKED_ENVIRONMENT` *(live)* |
| AC05 | POS assignment đúng contract (P0) | PASS *(source/contract)* / `BLOCKED_ENVIRONMENT` *(live)* |
| AC06 | Service placement đúng contract | PASS *(source/contract)* / `BLOCKED_ENVIRONMENT` *(live)* |
| AC07 | Station và supplier constraints đúng BE | PASS *(source/contract)* |
| AC08 | Revision và readback an toàn | PASS |
| AC09 | Partial mutation recovery đúng | PASS |
| AC10 | Không bypass bảo hiểm | PASS |
| AC11 | `SHIP_CHECKED` đúng V3 | PASS *(source/contract)* |
| AC12 | `SHIP_REVIEWED` canonical | PASS |
| AC13 | Return Finance có lý do | PASS |
| AC14 | CRM nhận kết quả đúng context | PASS *(source/contract)* |
| AC15 | Không ảnh hưởng V2 | PASS |
| AC16 | Bảo toàn các batch trước | PASS (`104/104`) |
| AC17 | Không sửa Backend/database/RBAC | PASS |
| AC18 | Typecheck/build PASS | PASS |
| AC19 | Có test evidence (`ship-v3-review.test.mjs`, `104/104`) | PASS |
| AC20 | Live E2E evidence hoặc blocker chính xác | PASS (`BLOCKED_ENVIRONMENT` documented) |

---

## 20. Readiness for MF2-FE-05

- **Verdict**: **`MF2-FE-04 SOURCE/CONTRACT ACCEPTED — LIVE E2E PENDING`**
- **Sẵn sàng chuyển sang MF2-FE-05 (CRM Dossier & Commercial Scope / Cabin Price Proposals / Regulation Documents Acceptance)** — Ship Manager V3 đã sẵn sàng bàn giao trạng thái `SHIP_REVIEWED` cho CRM theo đúng contract V3.
