# CASMS — MF2-FE-06 Final Acceptance Report
## OPS Approval, Fixed Reservation Contract Reconciliation, Slot Regeneration & Open Sale (FE-only · Targeted Delta Implementation)

**Verdict:** `MF2-FE-06 DELTA IMPLEMENTED — LIVE E2E PENDING`  
**Date:** 2026-12-06  
**Scope:** OPS-01 Fixed Reservation decoder fix (P0), OPS-02 `slotCapacity`/`poolCapacity` contract reconciliation, OPS-03 Regenerate Reservation Slots, OPS-04 `CABIN_ONLY` copy fix, and OPS Approval / Readiness / Open Sale / Stop Sale / Resume Sale regression acceptance (excluding MF3 Booking).

---

## 1. FE/BE HEAD & Baseline Preflight

| Repository | Branch | Local HEAD | `origin/main` | Working Tree Safety |
|---|---|---|---|---|
| `ShiroSs00/CASMS_Frontend` | `feat/mf2-fe-01-crm-v3-dispatch` | `a15efede514d19629b588d0c1c80cff015593323` | `a15efede514d19629b588d0c1c80cff015593323` | All MF1 & MF2-FE-01..05 local changes preserved; targeted delta applied only to Fixed Reservations & `CruiseSale.tsx`. |
| `ShiroSs00/CASMS_Backend` | `main` | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | Read-only verified; 0 edits made. |

Verified OPS V3 commits in FE history:
- `a09fa8fe` — `Implement OPS V3 operational workflows`
- `a15efede` — `Merge OPS V3 operational workflows into main`

---

## 2. Existing OPS Inventory

| Module | File(s) | Status |
|---|---|---|
| Fixed Service Reservation Model & Decoder | `CASMS_WebAdmin/src/domain/service-reservations/model.ts` | **FIXED (OPS-01, OPS-02)** |
| Fixed Service Reservation API | `CASMS_WebAdmin/src/domain/service-reservations/api.ts` | **FIXED (OPS-02, OPS-03)** |
| Fixed Service Reservation UI | `CASMS_WebAdmin/src/domain/service-reservations/FixedServiceReservations.tsx` | **FIXED (OPS-02, OPS-03)** |
| Open Sale Component | `CASMS_WebAdmin/src/features/cruises/components/CruiseSale.tsx` | **FIXED (OPS-04)** |
| OPS Review, Approval, Readiness, Resume Sale | `CruisePlanReview.tsx`, `OpsV3ReviewSummary.tsx`, `OpsV3ProgramPrices.tsx`, `PlanSnapshot.tsx`, `ResumeSale.tsx`, `sale-reconciliation.ts` | `VERIFIED_IMPLEMENTED` |

---

## 3. Do Not Reimplement Verification

Preserved intact without reimplementation:
- OPS Review Queue, OPS Dossier Detail, `OpsV3ReviewSummary`, `OpsV3ProgramPrices`, `PlanSnapshot`, `CruisePlanReview`, Dossier Approval / Request Revision / Reject, Readiness, `ResumeSale`, Tax / Port Passenger Fee / Regulation Catalogs, Operational Windows creation, `SlotRosterPanel`, and V2/Legacy workflow.

---

## 4. OPS-01 Decoder Defect Evidence (P0)

- **Backend Contract (`FixedServiceSlotService.java` line 46):**
  `record SlotView(UUID id, Instant startsAt, Instant endsAt, String timeZoneId, int capacity, long reserved, long remaining, String status, boolean available, String blocker)` — **does not include `poolCapacity` or `poolAllocated`**.
- **Root Cause in FE (`model.ts` lines 33–34 before fix):**
  `row.poolCapacity !== null && (!Number.isSafeInteger(row.poolCapacity) || row.poolCapacity < 1)` and `typeof row.poolAllocated !== 'boolean'` rejected every valid BE response where those fields were `undefined`.
- **Fix Applied (`model.ts`):**
  - Made `poolCapacity?: number | null` and `poolAllocated?: boolean` optional on `FixedReservation`.
  - `decodeFixedReservations()` allows absent fields, validates them strictly only when present (`row.poolCapacity != null`, `row.poolAllocated !== undefined`), and normalizes absent values to `null` / `false`.
  - Preserved all existing strict validations (`id`, `startsAt`/`endsAt`, `timeZoneId`, `capacity`, `reserved`, `remaining`, `status`, `available`, `blocker`, duplicate key).

---

## 5. OPS-02 Capacity Contract Fix

- **API (`api.ts`):**
  - Removed `poolCapacity` from `fixedReservationsApi.setOpen()` signature and payload.
  - Sends `{ open: true, slotCapacity }` when opening and strictly `{ open: false }` (no `slotCapacity`) when closing, matching `OpenSlotInput(Boolean open, Integer slotCapacity)`.
  - Added post-mutation response verification (`updated.id === slotId`, `updated.status`, and `updated.capacity === slotCapacity` when opened with explicit capacity).
- **UI (`FixedServiceReservations.tsx`):**
  - Removed `pool` state, `fixed-pool` input, and `poolCapacity` write flow.
  - Kept `allocation` (`Số khách tối đa của lượt`) input when opening a slot.
  - Legacy `poolCapacity` (if ever returned by legacy data) is displayed read-only and clearly labeled as historical data.
- **Error Copy (`model.ts`):**
  - Updated `FIXED_SLOT_SHARED_CAPACITY` to: `"Có dịch vụ khác đang sử dụng cùng khu vực hoặc máy POS trong khoảng giờ này. Kiểm tra phương án bố trí và các lượt đang phục vụ."`
  - Added `FIXED_SLOT_ALLOCATION_REQUIRES_OPEN`: `"Chỉ cấu hình công suất khi mở lượt đặt."`

---

## 6. OPS-03 Regeneration Implementation

- **API (`api.ts`):**
  - Extended `fixedReservationsApi.generate(cruiseId, windowId, location, regenerate = false)` (backward-compatible default `false`).
  - Validates trimmed `location` is 1..250 chars.
  - Sends `{ location: trimmed, regenerate }` to `POST /cruise-plans/{cruiseId}/operational-windows/{windowId}/reservation-slots`.
  - Decodes with `preview = !regenerate` (`regenerate: true` enforces canonical non-null slot IDs).
- **UI (`FixedServiceReservations.tsx`):**
  - Added independent `"Tái tạo lượt dịch vụ"` button in the prepare toolbar (not gated on `preview.some(...)`, so it works even when `preview` returns `FIXED_SLOT_OVERLAP` after catalog changes), gated by `CRUISE_VALIDATE`, `window.status === 'ACTIVE'`, and non-terminal cruise status.
  - Added dedicated Confirmation Modal displaying service name, operational window, required `location` input, and exact BE policy warnings (future mismatched slots without `ServiceRequest` history may be replaced; past, `CANCELLED`, and historical-request slots are preserved; newly created slots remain `DRAFT` / not open).
  - Post-mutation reconciliation clears stale `preview`, closes confirmation modal, resets stale `rosterSlotId` and `date` filter if no longer in the canonical list, and refreshes canonical `rows`.

---

## 7. OPS-04 Cabin-only Copy

- **File:** `CASMS_WebAdmin/src/features/cruises/components/CruiseSale.tsx` (line 30).
- **Before:** `CABIN_ONLY: 'Chuyến mở bán các gói du thuyền đã chọn ở trên.'`
- **After:** `CABIN_ONLY: 'Chuyến mở bán phòng độc lập, không bán kèm gói du thuyền.'`

---

## 8. Files / Methods Changed

| File | Changes |
|---|---|
| `CASMS_WebAdmin/src/domain/service-reservations/model.ts` | `FixedReservation`, `decodeFixedReservations()`, `reservationMessage()` |
| `CASMS_WebAdmin/src/domain/service-reservations/api.ts` | `fixedReservationsApi.generate(..., regenerate = false)`, `fixedReservationsApi.setOpen()` |
| `CASMS_WebAdmin/src/domain/service-reservations/FixedServiceReservations.tsx` | Removed `pool` write UI, added independent Regenerate flow + confirmation modal + canonical reconciliation |
| `CASMS_WebAdmin/src/features/cruises/components/CruiseSale.tsx` | Fixed `scopeEffects.CABIN_ONLY` copy |
| `CASMS_WebAdmin/tests/fixed-reservations.test.mjs` | Updated `FIXED_SLOT_SHARED_CAPACITY` copy assertion |
| `CASMS_WebAdmin/tests/ops-v3-reservations-sale.test.mjs` | Added new OPS01–OPS35 contract & regression test suite |
| `docs/reports/MF2_FE_06_FINAL_REPORT.md` | Acceptance report |

---

## 9. Mutation Recovery

- Both `setOpen` and `generate(..., true)` run through `act()` with `lock.current` double-submit guard.
- On 5xx / network / unknown outcome, `uncertain` is set `true`, locking further mutations with zero auto-retry, and exposing `"Đối chiếu kết quả"` (`recover()`), which performs a canonical `GET` list readback before unlocking.
- No client-side DELETE/POST loop or manual rollback exists.

---

## 10. OPS Approval Regression

- `CruisePlanReview.tsx` + `OpsV3ReviewSummary.tsx` + `OpsV3ProgramPrices.tsx` verified intact:
  - Uses assigned OPS session (`OPERATIONS_MANAGER` + `ITINERARY_APPROVE`), exact `submittedRevision` and `submittedSnapshot`.
  - Executes `POST /cruise-plans/{cruiseId}/approve|reject|request-revision` with `expectedRevision` and `fingerprint`.
  - Does **not** call a separate `staffingApi.transition` for `OPS_APPROVED` (BE handles atomically).

---

## 11. Readiness Regression

- `CruiseSale.tsx` and `CruisePlanReview.tsx` preserve strict separation of `APPROVED`, `READY`, and `OPEN_FOR_SALE`.
- Readiness blockers (`ReadinessIssues.tsx`), `validUntil` expiry clock (`useReadinessClock`), and `readyNeedsRefresh` checks remain enforced server-first without FE bypass.

---

## 12. Open / Stop / Resume Sale Regression

- `executeOpenSale()` in `sale-reconciliation.ts` sends `saleScope`, `expectedRevision`, `fingerprint`, `eventIdentity`, omits fare offer IDs when `approvedCabinOnly` is true, and verifies readback via `GET /cruise/{cruiseId}` (`CONFIRMED`, `CONFIRMED_WITH_NEWER_REVISION`, `SUBSEQUENTLY_STOPPED`, `READBACK_UNVERIFIED`).
- `ResumeSale.tsx` verifies `OPERATIONS_MANAGER` + `CRUISE_RESUME_SALE`, `readyStatus === 'READY'`, `approvedUnifiedSaleScope()`, `saleReadiness()`, and readback via `publicSellability()`.

---

## 13. MF2 → MF3 Handoff Manifest (Contract Output Boundary)

Outputs verified for MF3 Booking consumption (no MF3 UI/API implemented in this batch):
- `cruiseId`, `status` (`PUBLISHED`), `saleScope` (`CABIN_ONLY` | `WHOLE_CRUISE`), `openedForSaleAt`, `saleEventIdentity`
- `approvedRoomPriceVnd` via `submittedSnapshot.roomRatesV3` / `available-cabins`
- Approved fare offers (`saleEnabled`) when `WHOLE_CRUISE`
- Approved booking windows (`bookingOpensAt`, `bookingClosesAt`) and `publicSellability` (`publicSaleState`, `sellable`, `publicDisplayEligible`)

---

## 14. Backend Blockers Reconciliation

- Preserved existing backlog `BE-MF2-01..08` and documented readback/calculation limitations unchanged.
- **0 new BE blockers added** (OPS-01 and OPS-02 were FE contract reconciliations against current BE `SlotView` / `OpenSlotInput`).

---

## 15. Test Results & Build Verification

| Check | Scope | Result |
|---|---|---|
| New OPS V3 Contract Suite | `tests/ops-v3-reservations-sale.test.mjs` | **4/4 PASS** |
| Updated Fixed Reservations Suite | `tests/fixed-reservations.test.mjs` | **12/12 PASS** |
| Cumulative Regression (15 suites: MF1 + MF2-FE-01..06) | `node --import ./tests/helpers/import-loader.mjs --test ...` | **125/125 PASS, 0 fail** |
| Typecheck | `npm run typecheck` (`tsc -b`) | **PASS (exit 0)** |
| Production Build | `npm run build` (`tsc -b && vite build`) | **PASS (exit 0, 3.15s)** |
| Targeted ESLint | `npx eslint --max-warnings 0` on all 6 modified/new files | **PASS (exit 0, 0 warnings)** |

*Pre-existing baseline failures preserved untouched:* `tests/program-supply.test.mjs` (untracked stale import) and untracked `playwright/asm*` lint errors.

---

## 16. Live E2E Status

- **Status:** `BLOCKED_ENVIRONMENT` (`BE_8080=False`, `FE_5174=False`, `SEED_LOCAL=False`, `CRED_ENV=False`).
- Backend transaction invariants (`replaceObsoleteSlots`, `ServiceRequest` history preservation, `FIXED_SLOT_OVERLAP` rollback) are verified via Backend source audit (`FixedServiceSlotService.java` lines 176–256), not claimed as FE unit test proof.

---

## 17. Git Safety

- Branch `feat/mf2-fe-01-crm-v3-dispatch` preserved with all uncommitted MF1 & MF2-FE-01..06 changes intact.
- `CASMS_Backend` untouched (`0` modifications).
- No `git reset --hard`, `git clean`, commit, push, or merge executed.

---

## 18. Acceptance Matrix (AC01–AC22)

| ID | Criterion | Result |
|---|---|---|
| AC01 | `SlotView` mới decode thành công | **PASS** |
| AC02 | Không gửi `poolCapacity` trái contract | **PASS** |
| AC03 | Không có chức năng cấu hình công suất chung giả | **PASS** |
| AC04 | Open/Close đúng payload | **PASS** |
| AC05 | Regenerate gửi đúng flag `regenerate: true` | **PASS** |
| AC06 | Regenerate không phụ thuộc preview thành công | **PASS** |
| AC07 | Có confirmation modal đầy đủ cảnh báo | **PASS** |
| AC08 | Không tự xóa lịch sử đặt chỗ | **PASS** |
| AC09 | Canonical readback đúng | **PASS** |
| AC10 | Slot IDs và roster selection được refresh | **PASS** |
| AC11 | Mutation recovery an toàn | **PASS** |
| AC12 | `CABIN_ONLY` đúng nội dung | **PASS** |
| AC13 | OPS Approval không regression | **PASS** |
| AC14 | Readiness không bị bypass | **PASS** |
| AC15 | Open Sale đúng scope | **PASS** |
| AC16 | Stop/Resume Sale không regression | **PASS** |
| AC17 | Không triển khai lại OPS Workspace | **PASS** |
| AC18 | Không triển khai MF3 | **PASS** |
| AC19 | Không sửa Backend/database/RBAC | **PASS** |
| AC20 | Bảo toàn toàn bộ batch trước | **PASS** |
| AC21 | Typecheck/build PASS | **PASS** |
| AC22 | Có test evidence và Live E2E blocker chính xác | **PASS (BLOCKED_ENVIRONMENT)** |

---

## 19. Readiness for MF2-FINAL

- **FE Delta & Contract Readiness:** **READY** for **MF2-FINAL** consolidation audit.
- **Note for MF2-FINAL:** End-to-end MF2 live execution remains gated by local BE/FE environment startup + seeded fixtures (`BLOCKED_ENVIRONMENT`) and upstream Backend contract blockers `BE-MF2-01..08` (CRM dispatch & Finance insurance).
