# CASMS — R08 Cross-Mainflow Regression & Post-Integration Business Integrity Report

- **Date**: 2026-12-02
- **Scope**: Post-INT-01 & Post-R00..R07 Cross-Mainflow Regression (MF1 Ship Management, MF2 Itinerary Management, MF3 Trip Registration / Cruise Planning / Preparation / Sales / Booking, and MF4 Operation Boundary)

---

## A. Executive Summary

- **Local Baseline**:
  - `CASMS_Backend`: branch `main`, HEAD `1b1e40b96098fb0be7ce8309c8e1a82a48680fe4` (contains all local R00–R07 remediation edits).
  - `CASMS_Frontend`: branch `main`, HEAD `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` (contains all local R01–R07 remediation edits).
- **Remote `origin/main` Delta Assessment (`git fetch origin`)**:
  - `CASMS_Frontend` `origin/main`: unchanged (`0a3007ea5facd1faf7f136ad11a37c8c7ebdc939`).
  - `CASMS_Backend` `origin/main`: advanced to `086e2a73d4cacfa197bb6ee3105f190ca6cb23e9` (`1b1e40b..086e2a7`):
    - `086e2a7`: `ci: add GitHub Actions workflow to auto-sync main to AWS CodeCommit` (`.github/workflows/sync-codecommit.yml`).
    - `5dbb2b3`: `ci: align validate_fresh_install.sql service sale guard with V13-V15 migrations`.
    - `f1adbce`: `ci: use public /api/cruise endpoint for smoke test readiness probe instead of protected /api/ports` — **overlaps with local R00 edit in `.github/workflows/operational-master-data.yml`** (reconcile during PR/rebase; both fix the same CI 403 smoke-test issue!).
    - `995b229`: `fix(prod): fix ExchangeRateSyncService SQL query, allow fcraft.io.vn CORS, and bind port 8080 to loopback`.
    - **Impact**: Zero overlap with R01–R07 domain/service/repository/FE source files.
- **Recovered R00–R07 Status**:
  - **R00** (Backend CI & Fresh PG Gate): **PASS** (`PortHttpContractTest` 4/4, `MigrationChecksumLockTest` 3/3).
  - **R01** (Durable Hold-Expiry Refund Recovery — `BK-RES-01`): **PASS** (`HoldExpiryRefundRecoveryPostgresTest` 11/11).
  - **R02** (Refund Concurrency & Duplicate Settlement Evidence — `FIN-RES-01`): **PASS** (`RefundConcurrencyPostgresTest` 10/10, `V18`/`V168` locked).
  - **R03** (Cruise Planning Role Handoff & Staffing V2 — `CPA-05`): **PASS** (`StaffingHandoffConsistencyPostgresTest` 8/8, `StaffingWorkflowServiceTest` 16/16, 12/12 Playwright E2E).
  - **R04** (ASM Authorization & Program Workspace — `CPA-03`): **PASS** (`AsmProgramAuthorizationPostgresTest` 4/4, `Flow02OperationsScopeTest` 3/3, 9/9 Playwright E2E).
  - **R05** (Cruise Plan Approval, Revision & Unknown Mutation Recovery — `CPA-01`): **PASS** (`CruisePlanDecisionIntegrityPostgresTest` 3/3, 3/3 Playwright E2E).
  - **R06** (Ship Assignment & Model Dependency Integrity — `CPA-06`, `SHIP-RES-01`): **PASS** (`ShipAssignmentIntegrityPostgresTest` 4/4, `CruiseServiceTest` 25/25, 4/4 Playwright E2E).
  - **R07** (Shore Excursion Timing & Catalog Consistency — `TRIP-RES-01`, `TRIP-RES-02`): **PASS** (`ShoreExcursionTimingConsistencyPostgresTest` 2/2, `TripScheduleVersionServiceTest` 25/25, `TemplateDisembarkationPolicyTest` 8/8, `ShoreExcursionServiceTest` 13/13).
- **Verified Defects Summary**: 0 unresolved P0/P1 defects in R00–R07/R08 scope.
- **Open Business Decisions (Preserved, Not Invented)**:
  - Aggregate physical venue capacity (when multiple onboard activities share a venue under approved shared-venue policy) remains an open policy question (`CASMS_REQUIREMENT_DECISION_LOG.md`).
  - Committed-cruise automatic ship replacement / cabin remapping remains explicitly out of scope (conservative blocking preserved).
- **Runtime Verification Limitations**:
  - R07 live browser E2E was not re-run separately in this pass after the PG16 MockMvc suite (`ShoreExcursionTimingConsistencyPostgresTest` 2/2 PASS) and `CASMS_WebAdmin` / `CASMS_WebBooking` production builds; R02–R06 live browser E2E journeys all executed and passed on real PostgreSQL 16 + Playwright Chromium.
  - `CASMS_MobileApp` was inventoried statically (read-only) and confirmed backward-compatible; no mobile build/emulator run performed.

---

## B. FE/BE API Contract Matrix (Key Post-Integration Flows)

| Endpoint | Method | Authority | FE Consumer(s) | Contract Status |
| :--- | :---: | :--- | :--- | :--- |
| `/api/trip-planning/catalogs/sources/excursions` | `GET` | `TRIP_READ` | `WebAdmin/trip-planning/api/catalogs.ts`, `PlanDrawers.tsx` | **VERIFIED** (`ApiResponse.data` array, `sourceExcursionId`, `estimatedDurationMinutes`, planned shore transfer) |
| `/api/trip-schedule-versions/{id}/content` | `PUT` | `TRIP_PLAN_WRITE` | `WebAdmin/trip-planning/api/mappers.ts` | **VERIFIED** (omits `plannedEndTime`/`endDayNumber` for derived add, `min(allAboard, departure)` + strict `end < cutoff`, `expectedRevision`) |
| `/api/cruise-plans/{id}/ship-assignment-context` | `GET` | `CRUISE_READ` | `WebAdmin/cruises/api/cruise-api.ts`, `CruiseFormPage.tsx` | **VERIFIED** (per-op `assign`/`change`/`unassign`, no false `SHIP_MODEL_BINDING`) |
| `/api/cruises/{id}/preview-ship-change` | `GET` | `CRUISE_READ`/`CRUISE_CHANGE_SHIP`/`SHIP_READ` | `WebAdmin/cruises/api/cruise-api.ts` (`decodeShipChange`) | **VERIFIED** (fixed in R06 to populate `shipAssignmentSafety`) |
| `/api/cruises/{id}/assign-ship`, `/change-assigned-ship`, `/unassign-ship`, `/apply-change` | `POST`/`PUT` | Operation-specific (`CRUISE_ASSIGN/CHANGE/UNASSIGN_SHIP`) | `WebAdmin/cruises/pages/CruiseFormPage.tsx` | **VERIFIED** (operation-specific auth, lock ordering, audit readback recovery) |
| `/api/cruise-plans/{id}/program-options`, `/activities`, `/excursions`, `/serving-windows` | `GET`/`POST`/`PUT` | `ACTIVITY_SERVICE_MANAGER` + `TOUR_PACKAGE_MANAGE` (narrow interceptor) | `WebAdmin/cruises/components/CruisePrograms.tsx` | **VERIFIED** (R04 narrow route classification without widening `VISIBLE_CRUISES`) |
| `/api/cruise-plans/{id}/submit`, `/withdraw`, `/approve`, `/reject`, `/request-revision`, `/ready` | `POST` | `CRUISE_MANAGER` / `OPERATIONS_MANAGER` (maker-checker) | `WebAdmin/cruises/api/mainflow-api.ts`, `CruisePlanReview.tsx` | **VERIFIED** (`recentEvents` evidence, `notifyBestEffort`, reload-safe recovery) |
| `/api/staffing/requests/**` | `GET`/`POST` | RG-12 role-specific gates | `WebAdmin/cruises/staffing/StaffingInboxPage.tsx`, `StaffingV2.tsx` | **VERIFIED** (R03 `pipeline()` aligned with `detail()`) |
| `/api/bookings/**`, `/api/payments/**`, `/api/refunds/**` | `GET`/`POST` | Role/owner-scoped | `WebAdmin/booking/`, `WebBooking/booking/` | **VERIFIED** (R01 durable expiry refund recovery, R02 `V18`/`V168` payout reference uniqueness, shared server-authoritative rules) |
| `/api/ships/{shipId}/models/{modelId}/archive`, `/activate` | `POST` | `ADMIN` / Ship model authority | `WebAdmin/ships/` | **VERIFIED** (R06 active-cruise `ShipModelObject` reference guard `409 SHIP_MODEL_REFERENCED_BY_ACTIVE_CRUISES`) |

---

## C. Cross-Role Transition Matrix (`CruisePlanMainflow` — RG-12 + Plan Review)

| Step | Actor (Role) | Required Permission | State Transition | Endpoint | Next Responsible Role | Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `ADMIN` | Model management | `ShipModel`: `DRAFT -> READY` (archive guarded) | `/ships/{id}/models/{mId}/activate` | `CRUISE_MANAGER` | `ShipAssignmentIntegrityPostgresTest` |
| 2 | `CRUISE_MANAGER` | `TRIP_PLAN_WRITE`, `TRIP_PLAN_VALIDATE` | `TripScheduleVersion`: `DRAFT -> PUBLISHED` | `/trip-schedule-versions/{id}/content`, `/publish` | `CRUISE_MANAGER` | `ShoreExcursionTimingConsistencyPostgresTest`, `TripScheduleVersionServiceTest` |
| 3 | `CRUISE_MANAGER` | `CRUISE_CREATE`, `CRUISE_ASSIGN/CHANGE/UNASSIGN_SHIP` | `Cruise`: `DRAFT` + ship assigned/changed/unassigned | `/cruises`, `/assign-ship`, `/apply-change`, `/unassign-ship` | `ACTIVITY_SERVICE_MANAGER` | `ShipAssignmentIntegrityPostgresTest`, R06 E2E A–G |
| 4 | `ACTIVITY_SERVICE_MANAGER` | `TOUR_PACKAGE_MANAGE` | `StaffingRequest`: `PENDING_ASM -> PENDING_SHIP_REVIEW`; `CruiseWorkHandoff`: `IN_PROGRESS -> COMPLETED` | `/cruise-plans/{id}/activities`, `/excursions`, `/staffing/requests/{id}/asm-complete` | `SHIP_MANAGER` | `AsmProgramAuthorizationPostgresTest`, R04 E2E A–F |
| 5 | `SHIP_MANAGER` (Pass 1) | `STAFFING_SHIP_REVIEW` | `PENDING_SHIP_REVIEW -> SENT_TO_HR` (or `SHIP_RETURN_ASM -> PENDING_ASM`) | `/staffing/requests/{id}/ship-review` | `HR_MANAGER` (or `ASM`) | `StaffingHandoffConsistencyPostgresTest`, R03 E2E |
| 6 | `HR_MANAGER` | `STAFFING_HR_ASSIGN` | `SENT_TO_HR -> HR_SUBMITTED` | `/staffing/requests/{id}/hr-submit` | `SHIP_MANAGER` | `StaffingHandoffConsistencyPostgresTest`, R03 E2E |
| 7 | `SHIP_MANAGER` (Pass 2) | `STAFFING_SHIP_CONFIRM` | `HR_SUBMITTED -> SHIP_CONFIRMED` | `/staffing/requests/{id}/ship-confirm` | `CRUISE_MANAGER` | `StaffingHandoffConsistencyPostgresTest`, R03 E2E |
| 8 | `CRUISE_MANAGER` | `CRUISE_PLAN_SUBMIT` | `PLANNER_CONFIRMED`; `CruisePlanReview`: `DRAFT -> SUBMITTED` (or `WITHDRAWN`) | `/cruise-plans/{id}/submit`, `/withdraw` | `OPERATIONS_MANAGER` | `CruisePlanDecisionIntegrityPostgresTest`, R05 E2E |
| 9 | `OPERATIONS_MANAGER` | `CRUISE_PLAN_REVIEW`, `CRUISE_READY_CONFIRM` | `OPS_APPROVED`; `CruisePlanReview`: `SUBMITTED -> APPROVED/REJECTED/REVISION_REQUESTED`; `readyStatus: READY` | `/cruise-plans/{id}/approve`, `/reject`, `/request-revision`, `/ready` | `OPERATIONS_MANAGER` (Open Sale separate decision) | `CruisePlanDecisionIntegrityPostgresTest`, R05 E2E |
| 10 | `BOOKING_AGENT` / `PASSENGER` / `FINANCE_OFFICER` | Booking / Refund authorities | `Booking`: `Draft -> Confirmed` / `Cancelled`; `Refund`: `Requested -> Approved -> Completed` | `/bookings/**`, `/refunds/**` | `ONBOARD_STAFF` (MF4 boundary) | `BookingServiceTest`, `HoldExpiryRefundRecoveryPostgresTest`, `RefundConcurrencyPostgresTest` |

---

## D. Cross-Mainflow Business Invariant Matrix (`R08-INV-01..12`)

| Invariant ID | Business Rule / Scope | Verification Result | Primary Evidence |
| :--- | :--- | :---: | :--- |
| **`R08-INV-01`** | Ship & cabin identity consistency across assignment/change/unassign | **VERIFIED** | `ShipAssignmentIntegrityPostgresTest` (4/4), R06 E2E A/B/G |
| **`R08-INV-02`** | Ship model & 3D area eligibility (`OTHER -> ACTIVITY_SPACE` controlled promotion, active-cruise model archive guard) | **VERIFIED** | `AsmProgramAuthorizationPostgresTest` (4/4), `ShipAssignmentIntegrityPostgresTest` (T30) |
| **`R08-INV-03`** | Itinerary version & cruise source consistency (`source_trip_id`, `source_version_id`, `expectedRevision`) | **VERIFIED** | `TripScheduleVersionServiceTest` (25/25), `ShoreExcursionTimingConsistencyPostgresTest` (2/2) |
| **`R08-INV-04`** | Schedule validity, strict `end < min(allAboard, departure)`, conditional 60m departure-window buffer, final-port disembarkation | **VERIFIED** | `ShoreExcursionTimingConsistencyPostgresTest` (2/2), `TemplateDisembarkationPolicyTest` (8/8), `ItineraryProgramPolicyTest` |
| **`R08-INV-05`** | Role permission & cruise assignment scope (operation-specific ship perms, narrow ASM interceptor, `Trip.created_by_user_id` scope) | **VERIFIED** | `ShipAssignmentIntegrityPostgresTest` (T19–T23), `AsmProgramAuthorizationPostgresTest` (4/4), `Flow02OperationsScopeTest` (3/3) |
| **`R08-INV-06`** | Cross-role work handoff integrity (RG-12 Staffing V2 + `CruiseWorkHandoff` consistency) | **VERIFIED** | `StaffingHandoffConsistencyPostgresTest` (8/8), `StaffingWorkflowServiceTest` (16/16), `CruiseWorkHandoffServiceTest` (4/4) |
| **`R08-INV-07`** | Readiness & sale eligibility (plan approval != Ready != Open Sale; stale fingerprint invalidation) | **VERIFIED** | `CruisePlanDecisionIntegrityPostgresTest` (3/3), R05 E2E C/D/E |
| **`R08-INV-08`** | Package, activity & shore excursion consistency (planned shore transfer, derived duration, snapshot preservation) | **VERIFIED** | `ShoreExcursionTimingConsistencyPostgresTest` (2/2), `ShoreExcursionServiceTest` (13/13) |
| **`R08-INV-09`** | Cabin availability & hold integrity (hold expiry release, no auto-close of cabin assignments on ship change) | **VERIFIED** | `BookingServiceTest`, `HoldExpiryRefundRecoveryPostgresTest` (11/11), `ShipAssignmentIntegrityPostgresTest` (T11) |
| **`R08-INV-10`** | Booking & financial snapshot integrity (durable expiry refund recovery, `V18`/`V168` payout reference uniqueness) | **VERIFIED** | `HoldExpiryRefundRecoveryPostgresTest` (11/11), `RefundConcurrencyPostgresTest` (10/10) |
| **`R08-INV-11`** | Duplicate mutation & concurrency protection (`expectedRevision`, `FOR UPDATE`, `sessionStorage` reload-safe recovery) | **VERIFIED** | Concurrent PG16 tests in R02, R05, R06; Playwright reload-recovery in R05 & R06 |
| **`R08-INV-12`** | MF3-to-MF4 operational data consistency (`OnboardOperationService` consumes `OnboardActivity`, `BookingPassenger`, `BookingPassengerPackage`, `TourPackageActivity`, `PosLedgerService`) | **VERIFIED** | Static contract audit of `OnboardOperationService.java` + MobileApp `passenger-api.ts`/`pos-transport.ts` (zero breaking schema/DTO removals) |

---

## E. Cross-Mainflow Conflict Register (Summary of Resolved Post-INT-01 Issues)

All 7 cross-mainflow defects (`R00` CI 403, `BK-RES-01`/R01, `FIN-RES-01`/R02, `CPA-05`/R03, `CPA-03`/R04, `CPA-01`/R05, `CPA-06`+`SHIP-RES-01`/R06, `TRIP-RES-01`+`TRIP-RES-02`/R07) have been resolved and regression-tested with zero remaining P0/P1 defects. One rebase item exists on `CASMS_Backend` `.github/workflows/operational-master-data.yml` where `origin/main` commit `f1adbce` also fixed the CI smoke-test endpoint.

---

## F. Full Lifecycle Test & Build Report

| Suite / Check | Environment | Tests | Result |
| :--- | :--- | :---: | :---: |
| `MigrationChecksumLockTest` (Fresh `V1–V18` & Legacy `V1–V168`) | Maven / JUnit 5 | 3/3 | **PASS** |
| `PortHttpContractTest` (R00) | Spring MockMvc | 4/4 | **PASS** |
| `HoldExpiryRefundRecoveryPostgresTest` (R01) | PostgreSQL 16.14 | 11/11 | **PASS** |
| `RefundConcurrencyPostgresTest` (R02) | PostgreSQL 16.14 | 10/10 | **PASS** |
| `BookingServiceTest` (MF3 Booking) | JUnit 5 | All | **PASS** |
| `StaffingHandoffConsistencyPostgresTest` + `StaffingWorkflowServiceTest` (R03) | PostgreSQL 16.14 + Unit | 24/24 | **PASS** |
| `AsmProgramAuthorizationPostgresTest` + `Flow02OperationsScopeTest` + `CruiseWorkHandoffServiceTest` (R04) | PostgreSQL 16.14 + Unit | 11/11 | **PASS** |
| `CruisePlanDecisionIntegrityPostgresTest` (R05) | PostgreSQL 16.14 + MockMvc | 3/3 | **PASS** |
| `ShipAssignmentIntegrityPostgresTest` + `CruiseServiceTest` (R06) | PostgreSQL 16.14 + Unit | 29/29 | **PASS** |
| `ShoreExcursionTimingConsistencyPostgresTest` + `TripScheduleVersionServiceTest` + `TemplateDisembarkationPolicyTest` + `ShoreExcursionServiceTest` + `ItineraryProgramPolicyTest` + `OperationalProgramUnknownInputTest` (R07) | PostgreSQL 16.14 + Unit | 52+/52+ | **PASS** |
| `CASMS_WebAdmin` (`npm run build`: `tsc -b && vite build`) | Node 24 / Vite 8.3.4 | — | **PASS** (0 errors) |
| `CASMS_WebBooking` (`npm run build`: `tsc -b && vite build`) | Node 24 / Vite 8.3.4 | — | **PASS** (0 errors) |
| `git diff --check` (BE & FE) | Git | — | **PASS** (exit 0) |
| Live Playwright Chromium E2E (R02–R06) | Isolated PG16 + JAR + Vite | 28/28 | **PASS** |

---

## G. File Change Summary (R00–R07 Cumulative Working Tree)

- **Backend Production Code**:
  - `.github/workflows/operational-master-data.yml` (R00 — note `origin/main` `f1adbce` overlap to reconcile on merge)
  - `HoldExpiryRefundRecoveryService.java`, `BookingService.java`, `BookingRepository.java`, `PaymentScheduler.java` (R01)
  - `RefundService.java`, `RefundRepository.java`, `GlobalExceptionHandler.java`, `V18__refund_completed_reference_uniqueness.sql`, `V168__refund_completed_reference_uniqueness.sql` (R02)
  - `StaffingWorkflowService.java` (R03)
  - `CruiseWorkHandoffService.java`, `CruisePlanOperationsAccess.java` (R04)
  - `CruiseMainflowService.java`, `CruiseMainflowController.java` (R05 & R06)
  - `CruiseShipAssignmentPolicy.java`, `CruiseService.java`, `ShipModelRepository.java`, `ShipModelService.java`, `ShipModelAssetService.java` (R06)
  - `TripScheduleVersionService.java`, `OperationalProgramMappingService.java` (R07)
- **Backend Tests**:
  - `PortHttpContractTest.java`, `migration-checksums.properties`, `PaymentSchedulerTest.java`, `HoldExpiryRefundRecoveryPostgresTest.java`, `RefundConcurrencyPostgresTest.java`, `StaffingHandoffConsistencyPostgresTest.java`, `Flow02OperationsScopeTest.java`, `AsmProgramAuthorizationPostgresTest.java`, `CruisePlanDecisionIntegrityPostgresTest.java`, `ShipAssignmentIntegrityPostgresTest.java`, `CruiseServiceTest.java`, `ShoreExcursionTimingConsistencyPostgresTest.java`.
- **Frontend (`CASMS_WebAdmin`)**:
  - `FinanceBookingsPage.tsx`, `RefundWorkspace.tsx` (R01–R02)
  - `staffing-api.ts`, `StaffingInboxPage.tsx`, `StaffingV2.tsx` (R03)
  - `CruisePrograms.tsx` (R04)
  - `mainflow-api.ts`, `CruisePlanReview.tsx` (R05)
  - `cruise-api.ts`, `CruiseFormPage.tsx` (R06)
  - `PlanDrawers.tsx`, `port-rules.ts` (R07)
- **MobileApp & Shared Dev DB**: Zero modifications to `CASMS_MobileApp`, zero edits to applied migrations, `casms-postgres:5432` untouched & healthy. No commit, push, merge, or deploy executed.

---

## H. Release Recommendation

**RECOMMENDATION: READY WITH DOCUMENTED LIMITATIONS**

- Zero P0/P1 defects remain across MF1–MF3 and the MF4 boundary; all automated PostgreSQL 16 integration/concurrency suites, Flyway checksum locks, and both `CASMS_WebAdmin` + `CASMS_WebBooking` production builds pass cleanly.
- Documented limitations before merge/release:
  1. Reconcile `.github/workflows/operational-master-data.yml` against `CASMS_Backend` `origin/main` commit `f1adbce` (and pull `086e2a7` cleanly onto the review branch).
  2. R07 live browser E2E and `CASMS_MobileApp` device/emulator tests were not executed in this pass (verified via PG16 MockMvc + static contract audit).
  3. Open policy items (aggregate shared-venue capacity, committed-cruise automatic ship replacement) remain explicitly documented as open business decisions.
