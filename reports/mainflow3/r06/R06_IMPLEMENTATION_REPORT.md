# CASMS — R06 Implementation & Acceptance Report (`CPA-06` & `SHIP-RES-01`: Ship Assignment & Model Dependency Integrity)

- **Date**: 2026-12-02
- **Task**: R06 — Ship Assignment & Model Dependency Integrity (`CPA-06`, `SHIP-RES-01`)
- **Backend Baseline**: `main` @ `1b1e40b96098fb0be7ce8309c8e1a82a48680fe4` (preserving local R00–R05 edits)
- **Frontend Baseline**: `main` @ `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` (preserving local R01–R05 edits)
- **Schema / Migration**: No schema migration required (0 migrations added; `"StaffingShipModel"` view preserved; applied migrations untouched).

---

## A. Root Cause Evidence

| Finding ID | Classification | Verified Root Cause & Schema/Runtime Evidence |
| :--- | :--- | :--- |
| **`R06-FIND-01` (`CPA-06`)** | **Confirmed Defect** | Verified via `pg_get_viewdef('public."StaffingShipModel"'::regclass)` and `V1__initial_schema.sql` (L8589–8598): `"StaffingShipModel"` is a derived `JOIN LATERAL` lookup view returning the newest `READY` `ShipModel` for `c.ship_id`. `CruiseShipAssignmentPolicy.assess()` previously counted `SELECT count(*) FROM "StaffingShipModel" WHERE cruise_id=?` as a blocking `SHIP_MODEL_BINDING` dependency — falsely blocking safe DRAFT ship change/unassign whenever a ship had a `READY` model even with zero persisted downstream references. Simultaneously, `ACTIVITY_SHIP_LOCATION` only checked `deck_id IS NOT NULL OR cabin_id IS NOT NULL` and missed `OnboardActivity.area_object_id IS NOT NULL`. |
| **`R06-FIND-02`** | **Confirmed Defect** | `CruiseShipAssignmentPolicy.canMutate()` / `requireActor()` checked only `CRUISE_MANAGER + CRUISE_ASSIGN_SHIP` for all operations (`ASSIGN`, `CHANGE`, `UNASSIGN`), contradicting `CruiseController` (`CRUISE_ASSIGN_SHIP`, `CRUISE_CHANGE_SHIP`, `CRUISE_UNASSIGN_SHIP`) and causing `CruiseMainflowService.assignmentContext()` to report inaccurate per-operation capabilities when a CRM has only a subset of those permissions. |
| **`R06-FIND-03`** | **Confirmed Defect** | `CruiseService.previewShipChangeImpact()` never called `shipAssignmentPolicy.assess(...)` and always returned `shipAssignmentSafety = null`, causing `CASMS_WebAdmin`'s strict `decodeShipChange()` to reject every candidate ship as `UNKNOWN` and disable `<select id="edit-departure-ship">`. In addition, `CruiseService.assignShip()` / `changeAssignedShip()` / `unassignShip()` / `applyChange()` did not enforce operation-specific `requireActor(actorId, op)` before same-ship/same-state early returns, `unassignShip()` lacked a same-state no-op guard against duplicate audit events, and `applyChange()` still contained legacy dead/unsafe loops closing `CabinAssignment` and clearing `OnboardActivity` deck/cabin. |
| **`R06-FIND-04` (`SHIP-RES-01`)** | **Confirmed Defect** | `ShipModelService.archive()` and `ShipModelAssetService.activate()` unconditionally archived a `READY` `ShipModel` without checking whether active/planned cruises (`Cruise.status NOT IN ('COMPLETED','CANCELLED')`) held persisted references (`OnboardActivity.area_object_id`, `StaffingActiveArea.area_id`, `StaffingNeed.area_id`) to `ShipModelObject`s of that model. (Meanwhile, `StaffingWorkflowService` already hashes `ship_model_id` into `ship_review_fingerprint` so dynamic model drift invalidates stale ship reviews.) |
| **`R06-FIND-05`** | **Confirmed Defect** | `CruiseFormPage.tsx` had no `sessionStorage`-scoped lost-response recovery or audit-verified reconciliation for ship assignment mutations, and its partial-save catch block called `setDetailAttempt(v => v + 1)` which immediately refetched `getDetail` and wiped the user's preserved ship selection and field error notice. |

---

## B. Dependency Classification Matrix (`CruiseShipAssignmentPolicy.assess()`)

| Category | Actual Data Source | Cruise-Specific | Historical Impact | Blocking Rule | Invalidation Rule | Decision Status |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| `CONFIRMED_BOOKINGS` | `"Booking"` (`Confirmed`) | Yes | High | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved |
| `PASSENGER_COMMITMENTS` | `"BookingPassenger"` + `"Booking"` | Yes | High | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved |
| `DRAFT_HOLDS` | `"Booking"` (`Draft`) | Yes | Active hold | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved |
| `BOOKING_HISTORY` | `"Booking"` (`Cancelled`) | Yes | Historical | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved (conservative) |
| `CABIN_ASSIGNMENTS` | `"CabinAssignment"` | Yes | Active/Historical | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved |
| `ACTIVITY_SHIP_LOCATION` | `"OnboardActivity"` (`deck_id`, `cabin_id`, **`area_object_id`**) | Yes | Ship-bound | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | **Refined** (added `area_object_id`) |
| `ACTIVITY_LOCATION_UNRESOLVED` | `"OnboardActivity"` (free-text location, no FK) | Yes | Clarification | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Refined (`area_object_id IS NULL`) |
| `SERVICE_CONFIGURATION` | `"ServiceSchedule"` | Yes | Clarification | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved |
| `PACKAGE_CONFIGURATION` / `CRUISE_PACKAGE_ADDON_OFFERS` / `FARE_PACKAGE_*` | `"TourPackage"`, `"CruisePackageAddonOffer"`, `"DepartureFarePackage*"` | Yes | Commercial | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved |
| `PURCHASED_FARE_SNAPSHOTS` | `"BookingFareSnapshot"` | Yes | Historical | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved |
| `CABIN_PRICING_CONFIGURATION` | `"CruisePricingPolicy"` | Yes | Ship-bound | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved |
| `STAFFING_WORKFLOW` | `"StaffingRequest"` (`status NOT IN ('CANCELLED','RETURNED')`) | Yes | Active workflow | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved |
| `SERVICE_LOCATIONS` | `"CruiseServiceLocationRequest"` (`PENDING`/`CONFIRMED`) | Yes | Ship-bound | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved |
| `SHIP_MODEL_BINDING` | **Persisted** `"OnboardActivity".area_object_id` + `"StaffingActiveArea"` + `"StaffingNeed"` (active requests) | Yes | Model-bound | Blocks only when persisted `count > 0` | Dynamic `"StaffingShipModel"` view alone does **not** block | **Fixed (`CPA-06`)** |
| `CRUISE_PLAN_APPROVAL` / `PREPARATION_SUBMISSION` | `"CruisePlanReview"` / `"CruisePreparationSection"` (`SUBMITTED`) | Yes | Frozen/Pending | Blocks `CHANGE`/`UNASSIGN` | N/A (blocked) | Preserved |
| `PREPARATION_SIGNOFF` / `READINESS_FINGERPRINT` | `"CruisePreparationSection"` (`CONFIRMED`) / `ready_at` | Yes | Invalidation | Non-blocking (informational) | Invalidated on permitted change/unassign | Preserved |

---

## C. Operation-Specific Authorization Matrix (Verified on PG16)

| Operation | Role | Required Permission | Scope | `assignmentContext` Result | Direct Mutation Result | `apply-change` Result |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `ASSIGN` | `CRUISE_MANAGER` | `CRUISE_ASSIGN_SHIP` | Assigned/Draft cruise | `assign.allowed = true` (unassigned) | `200 OK` | `200 OK` (`shipOp=ASSIGN`) |
| `CHANGE` | `CRUISE_MANAGER` | `CRUISE_CHANGE_SHIP` | Assigned/Draft cruise | `change.allowed = true` (assigned) | `200 OK` (no deps) | `200 OK` (`shipOp=CHANGE`) |
| `UNASSIGN` | `CRUISE_MANAGER` | `CRUISE_UNASSIGN_SHIP` | Assigned/Draft cruise | `unassign.allowed = true` (assigned) | `200 OK` (no deps) | N/A |
| `CHANGE` / `UNASSIGN` | `CRUISE_MANAGER` | Only `CRUISE_ASSIGN_SHIP` | Assigned cruise | `change.allowed=false`, `unassign.allowed=false` | `403 ACCESS_DENIED` | `403 ACCESS_DENIED` |
| Any | `OPERATIONS_MANAGER` (even with authority) | Non-CRM role | Any | `canMutate = false` | `403 ACCESS_DENIED` | `403 ACCESS_DENIED` |

---

## D. Changed Files

| Repository | File | Summary |
| :--- | :--- | :--- |
| `CASMS_Backend` | `src/main/java/com/casms/ship/service/CruiseShipAssignmentPolicy.java` | Added operation-specific `canMutate(op)` / `requireActor(actor, op)` (`CRUISE_ASSIGN_SHIP`, `CRUISE_CHANGE_SHIP`, `CRUISE_UNASSIGN_SHIP`); added `area_object_id` to `ACTIVITY_SHIP_LOCATION`; replaced dynamic `StaffingShipModel` view count in `SHIP_MODEL_BINDING` with actual persisted `ShipModelObject` references (`OnboardActivity.area_object_id`, `StaffingActiveArea`, `StaffingNeed`). |
| `CASMS_Backend` | `src/main/java/com/casms/ship/service/CruiseMainflowService.java` | Updated `assignmentContext()` to evaluate operation-specific `canMutate("ASSIGN"|"CHANGE"|"UNASSIGN")` per action capability. |
| `CASMS_Backend` | `src/main/java/com/casms/ship/service/CruiseService.java` | Enforced operation-specific `requireActor(actorId, op)` before early returns in `assignShip()`, `changeAssignedShip()`, `unassignShip()`, and `applyChange()`; added same-state no-op guard on `unassignShip()`; populated `shipAssignmentSafety` + merged blockers in `previewShipChangeImpact()`; removed legacy unsafe cabin-closing / activity-detaching loops in `applyChange()`. |
| `CASMS_Backend` | `src/main/java/com/casms/ship/repository/ShipModelRepository.java` | Added `countActiveCruiseReferences(UUID shipModelId)` native query checking non-terminal cruises' persisted references to a model's `ShipModelObject`s. |
| `CASMS_Backend` | `src/main/java/com/casms/ship/service/ShipModelService.java` | Guarded `archive()` against archiving a `READY` model actively referenced by non-terminal cruises (`409 SHIP_MODEL_REFERENCED_BY_ACTIVE_CRUISES`). |
| `CASMS_Backend` | `src/main/java/com/casms/ship/service/ShipModelAssetService.java` | Guarded `activate()` against auto-archiving a previous `READY` model actively referenced by non-terminal cruises (`409 SHIP_MODEL_REFERENCED_BY_ACTIVE_CRUISES`). |
| `CASMS_Backend` | `src/test/java/com/casms/ship/service/ShipAssignmentIntegrityPostgresTest.java` | Added real PostgreSQL 16 + MockMvc integration, authorization, dependency, model-archive guard, and concurrent `applyChange` test suite (4/4 PASS). |
| `CASMS_Backend` | `src/test/java/com/casms/ship/service/CruiseServiceTest.java` | Updated strict Mockito stubbing for operation-specific `requireActor(unauthorizedActor, "CHANGE")` (25/25 PASS). |
| `CASMS_Frontend` | `CASMS_WebAdmin/src/features/cruises/api/cruise-api.ts` | Added `auditEvents(id)` readback endpoint helper for verifying ship assignment audit evidence on recovery. |
| `CASMS_Frontend` | `CASMS_WebAdmin/src/features/cruises/pages/CruiseFormPage.tsx` | Added `sessionStorage`-scoped `ShipAssignmentIntent` recovery surviving page reload (`casms:ship-assignment-recovery:${userId}:${cruiseId}`), `reconcileShipAssignment()` verifying server context + audit events (`SHIP_ASSIGNMENT`/`SHIP_CHANGE`/`CRUISE_APPLY_CHANGE`/`SHIP_UNASSIGNMENT`), and fixed partial-save handling to preserve target ship selection and error feedback without clobbering state. |

---

## E. Transaction & Concurrency Matrix

| Operation | Lock Order | Revision Validation | Protected Dependency | Concurrent Operation | Verified Result |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `applyChange()` (ship change) | `Cruise` (`FOR UPDATE`) -> `Ship` (`FOR UPDATE`) | `expectedRevision == cruise.revision` (`409 STALE_REVISION`) | Re-evaluated under lock via `previewChangeImpact` + `requireSafeDownstream` | Two concurrent CRM `applyChange` on same revision (`R06-T34`) | **1x `200 OK`, 1x `409 STALE_REVISION`**, single authoritative ship & audit |
| `assignShip()` / `changeAssignedShip()` / `unassignShip()` | `Cruise` (`FOR UPDATE`) -> target `Ship` (`FOR UPDATE`) | Authoritative lock + schedule overlap recheck | `requireSafeDownstream` under lock | Unauthorized or blocked replay | Consistent `403` / `409`, zero partial writes |

---

## F. Live Browser & API Journey Evidence (`casms-pg-r06-e2e`)

Executed against packaged R06 Backend (`:8080`, fresh PostgreSQL 16 V1–V18) + `CASMS_WebAdmin` (`:5174`) + Playwright Chromium:

| Journey | Scenario Verified | Result | Evidence |
| :--- | :--- | :---: | :--- |
| **Journey A** | Safe DRAFT ship replacement (`R06-E2E-1`, `88888888-...-8801`): Ship A (`88888888-...-0020`, READY Model A) -> Ship B (`88888888-...-0030`) via `/admin/cruises/{id}/edit` UI. `changeSafety.canProceed=true`, `SHIP_MODEL_BINDING count=0, blocking=false`. | **PASS** | `afterShipId=88888888-...-0030`, `rev=4`; `screenshots/journey_a_ship_changed_to_b.png` |
| **Journey B** | Safe DRAFT unassignment (`R06-E2E-2`, `88888888-...-8802`): Ship A -> `UNASSIGNED` via UI form; global `ShipModel` intact. | **PASS** | `shipId=null`, `status=UNASSIGNED`, `rev=4`; `screenshots/journey_b_ship_unassigned.png` |
| **Journey C & F** | Real persisted `OnboardActivity.area_object_id` (`R06-E2E-3`, `88888888-...-8803`): blocks both direct `PUT /change-assigned-ship` (`409`) and `POST /apply-change` (`409`) with `ACTIVITY_SHIP_LOCATION,SHIP_MODEL_BINDING`; Admin `POST /ships/{A}/models/{ModelA}/archive` blocked with `409 SHIP_MODEL_REFERENCED_BY_ACTIVE_CRUISES`. | **PASS** | `direct=409`, `apply=409`, `archive=409`, original ship & activity unchanged |
| **Journey G** | Partial save & lost-response recovery (`R06-E2E-4`, `88888888-...-8804`): Part 1 (`PATCH /draft` commits updated name while `apply-change` returns `409`) shows `"Thông tin chuyến khởi hành đã được lưu, nhưng thay đổi tàu chưa thành công"` and preserves Ship B selection; Part 2 (`apply-change` commits Ship B then response aborted) shows `"Chưa xác nhận được thay đổi"` -> `page.reload()` preserves `sessionStorage` intent -> clicking `"Đối chiếu kết quả phân công tàu"` confirms `"Đã xác nhận thay đổi phân công tàu"` via `CRUISE_APPLY_CHANGE` audit. | **PASS** | `shipId=88888888-...-0030`, `rev=7`; `screenshots/journey_g_partial_save.png`, `screenshots/journey_g_lost_response_reconciled.png` |

---

## G. Regression & Build Results

| Suite | Tests | Failures | Errors | Status |
| :--- | :---: | :---: | :---: | :---: |
| `ShipAssignmentIntegrityPostgresTest` (R06 PG16 + MockMvc + Concurrency) | 4 | 0 | 0 | **PASS** |
| `CruiseServiceTest` (Unit Regression) | 25 | 0 | 0 | **PASS** |
| `CruisePlanDecisionIntegrityPostgresTest` (R05 PG16 Regression) | 3 | 0 | 0 | **PASS** |
| `AsmProgramAuthorizationPostgresTest` (R04 PG16 Regression) | 4 | 0 | 0 | **PASS** |
| `StaffingHandoffConsistencyPostgresTest` (R03 PG16 Regression) | 8 | 0 | 0 | **PASS** |
| `Flow02OperationsScopeTest` (R04 Interceptor Regression) | 3 | 0 | 0 | **PASS** |
| `CruiseWorkHandoffServiceTest` (Handoff Unit Regression) | 4 | 0 | 0 | **PASS** |
| `StaffingWorkflowServiceTest` (R03 Unit Regression) | 16 | 0 | 0 | **PASS** |
| `PortHttpContractTest` (R00 Regression) | 4 | 0 | 0 | **PASS** |
| `MigrationChecksumLockTest` (R00/R02 Regression) | 3 | 0 | 0 | **PASS** |
| **Total Backend** | **74** | **0** | **0** | **PASS** |
| Backend JAR Package (`mvn -DskipTests package`) | — | 0 | 0 | **PASS** |
| `CASMS_WebAdmin` (`npm run build`: `tsc -b && vite build`) | — | 0 | 0 | **PASS** |

---

## H. Final Acceptance Verdict

**VERDICT: PASS**

- `CPA-06` (false `SHIP_MODEL_BINDING` blocker from dynamic `"StaffingShipModel"` view) and `SHIP-RES-01` (persisted `area_object_id` protection + active-cruise `ShipModel` archive/auto-archive guard) are resolved and verified across Backend unit/PG16/concurrency tests (**74/74 PASS**), WebAdmin TypeScript/Vite build (**PASS**), and live Playwright Chromium journeys (**4/4 PASS** with screenshots).
- All R00–R05 changes are preserved; zero edits to `CASMS_MobileApp`, applied migrations, or shared/production DB (`casms-postgres:5432` untouched & healthy); temporary E2E processes and containers cleaned up; no commit, push, merge, or deployment performed. Stopped after R06 as requested.
