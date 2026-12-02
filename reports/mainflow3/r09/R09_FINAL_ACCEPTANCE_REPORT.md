# CASMS — R09 Final Integration Acceptance, Release Readiness & MF4 Handover Gate Report

- **Date**: 2026-12-02
- **Project**: CASMS — Cruise Activity and Service Management System (`FA26SE084 – SEP490`)
- **Scope**: Final Integration Acceptance across MF1 (Ship Management), MF2 (Itinerary Management), MF3 (Trip Registration, Cruise Planning, Preparation, Readiness, Sale Opening, Booking, Refund), and MF4 (Trip Operation Input Boundary)

---

## A. Executive Summary

- **FE Release Candidate Baseline**: `CASMS_Frontend` branch `main` @ `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` + uncommitted verified R01–R07 working-tree fixes.
- **BE Release Candidate Baseline**: `CASMS_Backend` branch `main` @ `1b1e40b96098fb0be7ce8309c8e1a82a48680fe4` + uncommitted verified R00–R07 working-tree fixes.
- **Latest Remote `origin/main`**:
  - FE `origin/main`: `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` (in sync).
  - BE `origin/main`: `086e2a73d4cacfa197bb6ee3105f190ca6cb23e9` (ahead of `1b1e40b` by 4 CI/prod commits: `995b229`, `f1adbce`, `5dbb2b3`, `086e2a7`; only `.github/workflows/operational-master-data.yml` overlaps with local R00 and requires clean reconciliation during PR/rebase).
- **R00–R08 Recovery Status**: All R00–R08 tasks recovered, verified, and preserved with zero regressions.
- **Overall Release Decision**: **`CONDITIONAL GO`**
  - All critical business integrity, security, concurrency, Flyway migration, and WebAdmin/WebBooking build gates pass with real PostgreSQL 16 + Playwright Chromium evidence (0 unresolved P0/P1 defects).
  - Conditions before final merge to `main`: (1) Reconcile `.github/workflows/operational-master-data.yml` with BE `origin/main` `f1adbce` and rebase cleanly onto `086e2a7`; (2) Run `CASMS_MobileApp` typecheck/build in an environment with MobileApp `node_modules` installed.
- **MF4 Development Readiness Decision**: **`GO FOR INDEPENDENT MF4 DEVELOPMENT`** (all MF3→MF4 input contracts verified; MF4 must continue to consume persisted `Cruise`, `OnboardActivity`, `ShoreExcursion`, `BookingPassenger`, `BookingPassengerPackage`, `TourPackageActivity`, and `PosLedgerService` without mutating historical MF3 snapshots).

---

## B. Requirement Traceability Matrix (MF1–MF3 & MF4 Boundary)

| Req / Rule | Mainflow | Actor & Perm | FE Consumer | BE Endpoint / Service | DB / Constraint | Verification Evidence | Status |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- | :---: |
| UX-04 / UX-06 (`ShipModel` isolation, `OTHER -> ACTIVITY_SPACE` promotion, active-cruise archive guard) | MF1 | `ADMIN`, `SHIP_MANAGER`, `ASM` | `WebAdmin/ships/`, `CruisePrograms.tsx` | `ShipAreaUsageController`, `ShipAreaService`, `ShipModelService`, `ShipModelAssetService`, `PosService` | `ShipModel`, `ShipModelObject`, `PosTerminalArea`, `SHIP_AREA_USAGE_PROMOTED` audit | `AsmProgramAuthorizationPostgresTest` (4/4), `ShipAssignmentIntegrityPostgresTest` (T30), R04 E2E | **VERIFIED** |
| `TRIP-RES-01` / `TRIP-RES-02` (Shore excursion timing, derived duration, planned shore transfer, final-port disembarkation) | MF2 | `CRUISE_MANAGER` (`TRIP_PLAN_WRITE`, `TRIP_READ`) | `PlanDrawers.tsx`, `port-rules.ts`, `catalogs.ts`, `mappers.ts` | `TripCatalogController`, `TripScheduleVersionService`, `TemplateDisembarkationPolicy`, `TemplateScheduleTimingPolicy`, `OperationalProgramMappingService` | `Trip`, `TripScheduleVersion`, `TripPlanStop`, `TripPlanEntry`, `ShoreExcursion` | `ShoreExcursionTimingConsistencyPostgresTest` (2/2), `TripScheduleVersionServiceTest` (25/25), `TemplateDisembarkationPolicyTest` (8/8), `ShoreExcursionServiceTest` (13/13) | **VERIFIED** |
| `CPA-06` / `SHIP-RES-01` (Ship assignment policy, operation-specific auth, dynamic `StaffingShipModel` vs persisted bindings) | MF1→MF3 | `CRUISE_MANAGER` (`CRUISE_ASSIGN/CHANGE/UNASSIGN_SHIP`) | `CruiseFormPage.tsx`, `cruise-api.ts` | `CruiseController`, `CruiseService`, `CruiseShipAssignmentPolicy`, `CruiseMainflowService` | `Cruise`, `Ship`, `StaffingShipModel` (view), `OnboardActivity.area_object_id`, `StaffingActiveArea`, `StaffingNeed`, `CruiseAuditEvent` | `ShipAssignmentIntegrityPostgresTest` (4/4), `CruiseServiceTest` (25/25), R06 E2E (4/4) | **VERIFIED** |
| `CPA-03` (ASM authorization & narrow program interceptor) | MF3 | `ACTIVITY_SERVICE_MANAGER` + `TOUR_PACKAGE_MANAGE` | `CruisePrograms.tsx` | `CruisePlanOperationsAccess`, `CruiseWorkHandoffService`, `CruiseScopedProgramsController` | `CruiseWorkHandoff`, `StaffingRequest` | `AsmProgramAuthorizationPostgresTest` (4/4), `Flow02OperationsScopeTest` (3/3), R04 E2E (9/9) | **VERIFIED** |
| RG-12 / `CPA-05` (Staffing V2 role handoff consistency) | MF3 | `CRM → ASM → SHM(1) → HR → SHM(2) → CRM → OPS` | `StaffingInboxPage.tsx`, `StaffingV2.tsx`, `staffing-api.ts` | `StaffingWorkflowService` (`pipeline()` & `detail()`), `CruiseWorkHandoffController` | `StaffingRequest`, `StaffingNeed`, `CruiseStaff` | `StaffingHandoffConsistencyPostgresTest` (8/8), `StaffingWorkflowServiceTest` (16/16), R03 E2E (12/12) | **VERIFIED** |
| `CPA-01` (Plan approval, maker-checker, revision & lost-response recovery) | MF3 | `CRUISE_MANAGER`, `OPERATIONS_MANAGER` | `CruisePlanReview.tsx`, `mainflow-api.ts` | `CruiseMainflowController` (`notifyBestEffort`), `CruiseMainflowService` (`recentEvents`) | `CruisePlanReview`, `CruisePlanEvent` | `CruisePlanDecisionIntegrityPostgresTest` (3/3), R05 E2E (3/3) | **VERIFIED** |
| `BK-RES-01` / `FIN-RES-01` (Booking hold expiry durable refund recovery & payout reference uniqueness) | MF3 | `BOOKING_AGENT`, `PASSENGER`, `FINANCE_OFFICER` | `WebAdmin/booking/` (`FinanceBookingsPage.tsx`, `RefundWorkspace.tsx`), `WebBooking/booking/` | `BookingService`, `HoldExpiryRefundRecoveryService`, `RefundService`, `PaymentScheduler` | `Booking`, `CabinAssignment`, `BookingFareSnapshot`, `Refund` (`V18`/`V168` unique index) | `HoldExpiryRefundRecoveryPostgresTest` (11/11), `RefundConcurrencyPostgresTest` (10/10), `BookingServiceTest` | **VERIFIED** |

---

## C. Cross-Role Acceptance Matrix (`CruisePlanMainflow`)

| Role | Workspace / Queue | Verified Actions | Server Enforcement | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| `ADMIN` | Ship Models | Model activate/archive guarded by active-cruise references | `409 SHIP_MODEL_REFERENCED_BY_ACTIVE_CRUISES` | `ShipAssignmentIntegrityPostgresTest`, R06 E2E C/F |
| `CRUISE_MANAGER` | Trip Schedule, Cruise Create/Edit, Plan Dossier | Add catalog shore excursion, assign/change/unassign ship, dispatch staffing, submit/withdraw plan | `Trip.created_by_user_id`, operation-specific ship auth, `expectedRevision` | R03, R05, R06, R07 PG16 + E2E |
| `ACTIVITY_SERVICE_MANAGER` | Preparation Requests, Program Workspace | Configure activities/excursions/serving-windows on eligible DRAFT cruise, complete ASM handoff | Narrow interceptor `mayConfigurePrograms`, exclusive `IN_PROGRESS` ownership, read-only after `COMPLETED` | R04 PG16 + E2E (9/9) |
| `SHIP_MANAGER` | Staffing Inbox | Pass 1 review (`SENT_TO_HR` / `SHIP_RETURN_ASM`), Pass 2 confirm (`SHIP_CONFIRMED`) | RG-12 state guards, `ship_review_fingerprint` | R03 PG16 + E2E (12/12) |
| `HR_MANAGER` | Staffing Inbox | Assign staff & submit (`HR_SUBMITTED`) | `STAFFING_HR_ASSIGN`, `pipeline()`/`detail()` parity | R03 PG16 + E2E |
| `OPERATIONS_MANAGER` | Cruise Plan Review Queue | Approve/Reject/Request-Revision, Confirm Ready (separate from Open Sale) | Maker-checker (`submittedBy != actor`), `STALE_REVISION` 409, `recentEvents` recovery | R05 PG16 + E2E (3/3) |
| `FINANCE_OFFICER` | Finance Bookings & Refund Workspace | Approve/Complete refund, reconcile expired-hold refunds | Durable recovery, `V18`/`V168` unique completed payout reference | R01–R02 PG16 + E2E |

---

## D. Unified Fresh PG16 Acceptance & Live Browser E2E Evidence

### 1. Unified Fresh PostgreSQL 16.14 Acceptance Run (`casms-pg-r09-accept`, `<< Empty Schema >>`)
Command: `mvn test "-DargLine=-Duser.timezone=UTC" "-Dtest=MigrationChecksumLockTest,PortHttpContractTest,HoldExpiryRefundRecoveryPostgresTest,RefundConcurrencyPostgresTest,StaffingHandoffConsistencyPostgresTest,AsmProgramAuthorizationPostgresTest,CruisePlanDecisionIntegrityPostgresTest,ShipAssignmentIntegrityPostgresTest,ShoreExcursionTimingConsistencyPostgresTest"`
- **Result**: **49/49 PASS** (0 failures, 0 errors, 0 skipped, 4m42s).
- **Verified**: Clean Flyway migration from empty schema, checksum lock across fresh `V1..V18` and legacy `V1..V168`, concurrent refund settlement, durable expired-hold refund recovery, RG-12 cross-role handoff, ASM narrow authorization, OPS concurrent plan decisions + notification failure resilience, ship assignment without false `SHIP_MODEL_BINDING` + concurrent `applyChange`, and shore excursion timing/derivation/snapshot integrity.

### 2. Live Browser E2E Evidence (Playwright Chromium on Isolated PG16)
- **R02 Finance Refund Concurrency**: Live E2E A–D **PASS** (`reports/mainflow3/r02/`).
- **R03 Staffing V2 Cross-Role Handoff**: 12/12 Chromium Journeys A–F **PASS** (`reports/mainflow3/r03/`).
- **R04 ASM Program Authorization**: 9/9 Chromium Journeys A–F **PASS** (`reports/mainflow3/r04/`).
- **R05 Plan Approval & Lost-Response Recovery**: 3/3 Chromium Journeys C/D/E **PASS** (`reports/mainflow3/r05/`).
- **R06 Ship Assignment & Partial-Save/Lost-Response Recovery**: 4/4 Chromium Journeys A/B/C-F/G **PASS** (`reports/mainflow3/r06/`).
- **R07 Shore Excursion**: Verified via PG16 MockMvc (`ShoreExcursionTimingConsistencyPostgresTest` 2/2 PASS) + unit suites (52+ PASS) + WebAdmin build PASS; dedicated R07 browser script staged locally (`r07_browser_e2e.mjs`) but not re-executed separately in this pass (documented limitation).

---

## E. Final Conflict Register

| Defect ID | Priority | Root Cause | Resolution | Verification |
| :--- | :---: | :--- | :--- | :--- |
| `R00-CI-403` | P1 | Smoke test probed protected `/api/ports` | Switched to public `/api/ports/active` + `PortHttpContractTest` (note: BE `origin/main` `f1adbce` used `/api/cruise` — reconcile on PR) | **PASS** (4/4) |
| `BK-RES-01` (R01) | P0 | `afterCommit()` expiry refund failure lost refund handoff permanently | `HoldExpiryRefundRecoveryService` durable DB-backed recovery | **PASS** (11/11 PG16) |
| `FIN-RES-01` (R02) | P0 | Concurrent refund completions could record duplicate payout evidence | Row locking + `V18`/`V168` unique completed reference index + `RefundWorkspace` | **PASS** (10/10 PG16 + E2E) |
| `CPA-05` (R03) | P1 | `StaffingWorkflowService.pipeline()` diverged from `detail()` | Aligned `pipeline()` with `detail()` + FE recovery | **PASS** (24/24 + 12/12 E2E) |
| `CPA-03` (R04) | P1 | `CruisePlanOperationsAccess` blocked eligible pre-handoff ASM with 403; `mayConfigurePrograms` missed `COMPLETED`/lifecycle guards | Narrow route classification + atomic SQL predicate + `CruisePrograms.tsx` | **PASS** (11/11 + 9/9 E2E) |
| `CPA-01` (R05) | P1 | Generic `reconcile()` cleared uncertain state without event proof; post-commit notification error returned HTTP 500 | `recentEvents` on `View`, `notifyBestEffort`, `sessionStorage` recovery + `evaluateDecisionEvidence()` | **PASS** (3/3 PG16 + 3/3 E2E) |
| `CPA-06` / `SHIP-RES-01` (R06) | P1 | Dynamic `StaffingShipModel` view falsely triggered `SHIP_MODEL_BINDING`; `previewShipChangeImpact()` returned `shipAssignmentSafety=null`; archive lacked active-cruise guard | Persisted `ShipModelObject` binding count, operation-specific auth, `previewShipChangeImpact` safety populated, model archive guard, `CruiseFormPage` recovery | **PASS** (29/29 + 4/4 E2E) |
| `TRIP-RES-01` / `TRIP-RES-02` (R07) | P1 | Template save/validate & materialization allowed `end == allAboard` and ignored `tenderTransferMinutes`, contradicting `ItineraryProgramPolicy`; FE missed derived-end error remapping | Aligned `min(allAboard, departure)` + strict `end < cutoff` + `tenderTransferMinutes`; mapped `plannedEndTime` errors to `#entry-start` in `catalogShoreAdd` | **PASS** (50+/50+) |

---

## F. MF3 → MF4 Handover Contract Matrix

| MF4 Input Domain | Producer (MF1–MF3) | Downstream Consumer (MF4) | Availability & Integrity | Status |
| :--- | :--- | :--- | :--- | :---: |
| Cruise instance & lifecycle | `CruiseService`, `CruiseMainflowService` | `OnboardOperationService`, `PosLedgerService`, MobileApp | Persisted `Cruise` + `status` + `revision` | **READY** |
| Ship, deck, cabin & 3D areas | `ShipService`, `ShipAreaService`, `ShipModelService` | `OnboardOperationService`, MobileApp 3D/POS | Protected against active-cruise model archive & unsafe ship change | **READY** |
| Operational activities & shore excursions | `OperationalProgramMappingService`, `ItineraryProgramService` | `OnboardOperationService` (`OnboardActivityRepository`, `RegistrationRepository`) | Materialized times aligned with `ItineraryProgramPolicy` | **READY** |
| Passenger, booking & cabin assignments | `BookingService`, `BookingCabinAllocationService` | `OnboardOperationService` (`BookingPassengerRepository`) | Protected from ship-change mutation & hold-expiry leaks | **READY** |
| Package entitlements & fare snapshots | `BookingService`, `ServicepackageController` | `OnboardOperationService` (`BookingPassengerPackageRepository`, `TourPackageActivityRepository`) | Historical snapshots immutable across catalog updates | **READY** |
| POS & onboard transactions | `PosService`, `PosLedgerService` | `OnboardOperationService` (`OnboardTransactionRepository`) | `PosTerminalArea` eligibility preserved | **READY** |

---

## G. Final Release Gate Matrix (`G01–G12`)

| Gate | Criteria | Evidence | Verdict |
| :--- | :--- | :--- | :---: |
| **G01** | Repository baseline & traceability | Exact SHAs recorded; `origin/main` delta (`1b1e40b..086e2a7`) identified; `git diff --check` exit 0 | **PASS** (rebase `.github/workflows/operational-master-data.yml` on PR) |
| **G02** | MF1 ship & resource integrity | `ShipAssignmentIntegrityPostgresTest` (4/4), `AsmProgramAuthorizationPostgresTest` (4/4), R04/R06 E2E | **PASS** |
| **G03** | MF2 itinerary & source version integrity | `ShoreExcursionTimingConsistencyPostgresTest` (2/2), `TripScheduleVersionServiceTest` (25/25), `TemplateDisembarkationPolicyTest` (8/8) | **PASS** |
| **G04** | MF3 cross-role workflow integrity | R03/R04/R05/R06 PG16 + 28/28 Playwright Chromium E2E journeys | **PASS** |
| **G05** | Cruise readiness & sale eligibility | `CruisePlanDecisionIntegrityPostgresTest` (3/3), R05 E2E, `ready != open sale` preserved | **PASS** |
| **G06** | Booking & financial integrity | `BookingServiceTest`, `HoldExpiryRefundRecoveryPostgresTest` (11/11), `RefundConcurrencyPostgresTest` (10/10) | **PASS** |
| **G07** | Server-side authorization & scope | Operation-specific ship auth, narrow ASM interceptor, maker-checker, `Trip.created_by_user_id` scope | **PASS** |
| **G08** | Inventory & concurrency integrity | Real PG16 concurrent thread tests in R02, R05, R06; zero overselling/duplicate evidence | **PASS** |
| **G09** | Database migration & persisted data integrity | Fresh `V1..V18` + Legacy `V1..V168` `MigrationChecksumLockTest` (3/3) + fresh PG16 startup (`casms-pg-r09-accept`) | **PASS** |
| **G10** | WebAdmin, WebBooking & MobileApp compatibility | `CASMS_WebAdmin` build PASS (0 errors), `CASMS_WebBooking` build PASS (0 errors), MobileApp static contract audit PASS (`node_modules` not installed locally for MobileApp `tsc`) | **PARTIAL (Non-blocking)** |
| **G11** | MF3-to-MF4 handover readiness | All 6 MF4 input domains verified in Section F (`OnboardOperationService` & repositories) | **PASS** |
| **G12** | Build & regression evidence | 49/49 unified fresh PG16 acceptance PASS + 100+ unit tests PASS + WebAdmin/WebBooking builds PASS | **PASS** |

---

## H. File Change Summary

- **BE Production**: `.github/workflows/operational-master-data.yml`, `BookingRepository.java`, `BookingService.java`, `HoldExpiryRefundRecoveryService.java`, `PaymentScheduler.java`, `RefundRepository.java`, `RefundService.java`, `GlobalExceptionHandler.java`, `StaffingWorkflowService.java`, `CruiseWorkHandoffService.java`, `CruisePlanOperationsAccess.java`, `CruiseMainflowService.java`, `CruiseMainflowController.java`, `CruiseShipAssignmentPolicy.java`, `CruiseService.java`, `ShipModelRepository.java`, `ShipModelService.java`, `ShipModelAssetService.java`, `TripScheduleVersionService.java`, `OperationalProgramMappingService.java`.
- **BE Database Migrations (Forward-Only)**: `V18__refund_completed_reference_uniqueness.sql`, `V168__refund_completed_reference_uniqueness.sql`, `src/test/resources/flyway/migration-checksums.properties`.
- **BE Tests**: `PortHttpContractTest.java`, `PaymentSchedulerTest.java`, `HoldExpiryRefundRecoveryPostgresTest.java`, `RefundConcurrencyPostgresTest.java`, `StaffingHandoffConsistencyPostgresTest.java`, `Flow02OperationsScopeTest.java`, `AsmProgramAuthorizationPostgresTest.java`, `CruisePlanDecisionIntegrityPostgresTest.java`, `ShipAssignmentIntegrityPostgresTest.java`, `CruiseServiceTest.java`, `ShoreExcursionTimingConsistencyPostgresTest.java`.
- **FE Production (`CASMS_WebAdmin`)**: `FinanceBookingsPage.tsx`, `RefundWorkspace.tsx`, `staffing-api.ts`, `StaffingInboxPage.tsx`, `StaffingV2.tsx`, `CruisePrograms.tsx`, `mainflow-api.ts`, `CruisePlanReview.tsx`, `cruise-api.ts`, `CruiseFormPage.tsx`, `PlanDrawers.tsx`, `port-rules.ts`.
- **QA Reports**: `reports/mainflow3/r01/` through `reports/mainflow3/r09/` (kept separate from production code).

---

## I. Git Integration Recommendation (For Human Review — Not Auto-Executed)

1. Create review branches from current local working tree:
   - BE: `integration/r09-mf1-mf3-acceptance` → rebase onto `origin/main` (`086e2a7`), resolving `.github/workflows/operational-master-data.yml` cleanly (keep `f1adbce`'s `/api/cruise` or `/api/ports/active` — both are public and return `200`).
   - FE: `integration/r09-mf1-mf3-acceptance` (already aligned with `origin/main` `0a3007e`).
2. Exclude untracked temporary QA/scratch artifacts (`reports/mainflow3/r01..r09/` if kept on a separate QA branch per INT-01 convention) from production PRs.
3. Deploy order: **Backend first** (applies forward-only `V18`/`V168` Flyway migration and exposes additive `recentEvents` / `shipAssignmentSafety` fields) → **WebAdmin & WebBooking second**.

---

## J. Remaining Backlog

- **Release-blocking defects**: None (0 P0/P1).
- **Non-blocking / Pre-merge hygiene**:
  1. Reconcile `.github/workflows/operational-master-data.yml` with BE `origin/main` `f1adbce`.
  2. Run `CASMS_MobileApp` `tsc`/build in CI or an environment with MobileApp dependencies installed.
  3. Optionally execute `r07_browser_e2e.mjs` in CI for live Chromium screenshots of R07.
- **Open Business Decisions (Preserved)**:
  1. Aggregate physical venue capacity when multiple onboard activities share a venue (`CASMS_REQUIREMENT_DECISION_LOG.md`).
  2. Automatic ship replacement / cabin remapping policy for committed cruises with existing bookings.
