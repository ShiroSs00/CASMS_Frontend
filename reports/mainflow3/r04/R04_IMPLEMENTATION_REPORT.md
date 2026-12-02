# CASMS — R04 Implementation & Acceptance Report (`CPA-03`: ASM Authorization & Program Workspace Consistency)

- **Date**: 2026-12-02
- **Task**: R04 — ASM Authorization & Program Workspace Consistency (`CPA-03`)
- **Backend Baseline**: `main` @ `1b1e40b96098fb0be7ce8309c8e1a82a48680fe4` (preserving local R00–R03 edits)
- **Frontend Baseline**: `main` @ `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` (preserving local R01–R03 edits)
- **Schema / Migration**: No schema migration required (0 migrations added; applied migrations untouched).

---

## A. Root Cause Classification

| Finding ID | Classification | Root Cause & Verified Evidence |
| :--- | :--- | :--- |
| **`R04-FIND-01`** | **Confirmed Defect** | `CruiseWorkHandoffService.mayConfigurePrograms()` allowed eligible ASM (`ACTIVITY_SERVICE_MANAGER + TOUR_PACKAGE_MANAGE`) to configure programs on editable `DRAFT` cruises pre-handoff (RG-10 / ASM-UX-06), so `GET /cruise-work/{cruiseId}/program-context` returned `200 OK` (`mayConfigure: true`). However, `CruisePlanOperationsAccess.preHandle()` intercepted `/cruise-plans/{cruiseId}/**` using generic `VISIBLE_CRUISES`, which only allowed ASM if `CruiseWorkHandoff.assignee_id = user` OR `DepartureFarePackage.created_by = user` -> `GET /cruise-plans/{cruiseId}/program-options`, `/activities`, `/excursions`, `/serving-windows` returned **HTTP 403** before reaching `CruiseScopedProgramsController`. |
| **`R04-FIND-02`** | **Confirmed Defect** | `CruiseWorkHandoffService.mayConfigurePrograms()` returned `true` immediately when `asmAssigned(id, actor, true)` (`IN_PROGRESS`) BEFORE checking `Cruise.status = 'DRAFT'` and `CruisePlanReview.status IN ('DRAFT','WITHDRAWN','REVISION_REQUESTED')`. A stale `IN_PROGRESS` handoff on a `PUBLISHED` / frozen cruise could report `mayConfigure: true` and bypass the cruise-lifecycle check. |
| **`R04-FIND-03`** | **Confirmed Defect** | The editable `DRAFT` fallback in `mayConfigurePrograms()` only excluded `h.status IN ('IN_PROGRESS','REQUESTED','ASSIGNED')` for `assignee_id <> ?`. Once an ASM handoff became `COMPLETED` (and `StaffingRequest` moved to `PENDING_SHIP_REVIEW..OPS_APPROVED`), the fallback evaluated to `true`, allowing ANY ASM to mutate programs without going through `reopenAsm()` or R03 `SHIP_RETURN_ASM`. |
| **`R04-FIND-04`** | **Confirmed Defect** | `CruisePrograms.tsx` checked `programWork` without re-verifying ASM role+permission, did not reset local editing modals/selections when switching `cruiseId` or `access.userId`, and left stale modals/uncertain states without an explicit server-reconciliation recovery control. |

---

## B. Authorization Design (Canonical Predicates & Narrow Interceptor Scoping)

1. **Canonical Program Write Predicate (`CruiseWorkHandoffService.mayConfigurePrograms`)** — single atomic SQL query:
   - Requires `ACTIVITY_SERVICE_MANAGER` + `TOUR_PACKAGE_MANAGE`.
   - Always requires `Cruise.status = 'DRAFT'` AND `coalesce(CruisePlanReview.status, 'DRAFT') IN ('DRAFT', 'WITHDRAWN', 'REVISION_REQUESTED')`.
   - Always blocks when any `StaffingRequest` (`asm_program_workflow = true`) is past `PENDING_ASM` (`PENDING_SHIP_REVIEW`, `SHIP_REVIEWED`, `SENT_TO_HR`, `HR_SUBMITTED`, `SHIP_CONFIRMED`, `PLANNER_CONFIRMED`, `OPS_APPROVED`).
   - Permits either:
     - Assigned active owner (`CruiseWorkHandoff` `work_group='ASM'`, `assignee_id = actor`, `status='IN_PROGRESS'`), OR
     - Pre-handoff / unassigned `PENDING` / `RETURNED` editable `DRAFT` cruise (RG-10 / ASM-UX-06) with NO `COMPLETED` ASM handoff and NO conflicting active handoff (`IN_PROGRESS`, `REQUESTED`, `ASSIGNED`) held by another ASM.
2. **Canonical Program Read Predicate (`CruiseWorkHandoffService.mayReadPrograms`)**:
   - `coordinator(id, actor) || (asm(actor) && (asmAssigned(id, actor, false) || mayConfigurePrograms(id, actor)))`.
   - Assigned ASM retains read-only access after `COMPLETED` handoff (`mayReadPrograms = true`, `mayConfigurePrograms = false`).
3. **Explicit Narrow Route Classification in `CruisePlanOperationsAccess.preHandle()`** (without expanding `VISIBLE_CRUISES`):
   - **Approved Program Read Routes (`GET`)**: `/program-options`, `/activities`, `/excursions`, `/excursions/{id}`, `/serving-windows`, `/packages`, `/packages/{id}/components` -> delegates to `handoffs.mayReadPrograms(cruiseId, actor)`.
   - **Approved Program Write Routes**: `GET/PUT /activities/{id}/time-repair`, `POST /activities`, `POST /activities/from-catalog`, `PUT/DELETE /activities/{id}`, `PUT /activities/{id}/area`, `PUT /activities/{id}/responsible-user`, `POST /excursions`, `PUT/DELETE /excursions/{id}`, `PATCH /excursions/{id}/commercial`, `POST /serving-windows`, `PUT/DELETE /serving-windows/{id}`, `PUT /serving-windows/{id}/responsible-user`, `POST /packages`, `PUT /packages/{id}`, `POST /packages/{id}/{kind:services|activities|excursions}` -> delegates to `handoffs.mayConfigurePrograms(cruiseId, actor)` (explicitly denying with `AccessDeniedException` otherwise).
   - **Strictly Excluded (Non-Program Routes Preserved)**: `PUT /pricing-policy` (CRM coordinator only), `POST /submit|withdraw|approve|reject|request-revision|ready`, `GET /cruise-plans/{cruiseId}`, commercial sale terms, ship assignment, staff administration, Finance/Onboard restrictions, and multi-role OPS review gates (`RECEIVED_PLANS`).

---

## C. API Contract & Role Permission Matrix (Verified on Real PG16 + MockMvc)

| Actor | Role / Perm | Cruise / Plan / Handoff State | Endpoint | Method | Expected | Actual |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: |
| ASM A | `ACTIVITY_SERVICE_MANAGER` + `TOUR_PACKAGE_MANAGE` | `DRAFT` / `DRAFT` / No handoff | `/cruise-work/{id}/program-context` | `GET` | `200` (`mayConfigure: true`) | `200` (`mayConfigure: true`) |
| ASM A | `ACTIVITY_SERVICE_MANAGER` + `TOUR_PACKAGE_MANAGE` | `DRAFT` / `DRAFT` / No handoff | `/cruise-plans/{id}/program-options`, `/activities`, `/excursions`, `/serving-windows` | `GET` | `200` | `200` |
| ASM A | `ACTIVITY_SERVICE_MANAGER` + `TOUR_PACKAGE_MANAGE` | `DRAFT` / `DRAFT` / No handoff or `PENDING` | `/cruise-plans/{id}/activities` | `POST` | `200` (rev+1) | `200` (rev+1) |
| ASM B | `ACTIVITY_SERVICE_MANAGER` + `TOUR_PACKAGE_MANAGE` | `DRAFT` / `DRAFT` / `IN_PROGRESS` (owner: ASM A) | `/cruise-work/{id}/program-context`, `/cruise-plans/{id}/activities` | `GET` / `POST` | `403` | `403` |
| ASM A | `ACTIVITY_SERVICE_MANAGER` + `TOUR_PACKAGE_MANAGE` | `DRAFT` / `DRAFT` / `COMPLETED` (owner: ASM A) | `/cruise-plans/{id}/program-options` vs `/activities` | `GET` / `POST` | `200` / `403` | `200` / `403` |
| ASM A | `ACTIVITY_SERVICE_MANAGER` + `TOUR_PACKAGE_MANAGE` | `PUBLISHED` / `DRAFT` / Stale `IN_PROGRESS` | `/cruise-work/{id}/program-context` & `/activities` | `GET` / `POST` | `mayConfigure: false` & `403` | `mayConfigure: false` & `403` |
| CRM (coordinator) | `CRUISE_MANAGER` | `DRAFT` / `DRAFT` | `/cruise-plans/{id}/program-options` vs `/activities` | `GET` / `POST` | `200` / `403` | `200` / `403` |
| CRM (other) | `CRUISE_MANAGER` | `DRAFT` / `DRAFT` | `/cruise-plans/{id}/program-options` | `GET` | `403` | `403` |
| OPS | `OPERATIONS_MANAGER` | `DRAFT` (unsubmitted) | `/cruise-plans/{id}/program-options` | `GET` | `403` | `403` |
| ASM A | `ACTIVITY_SERVICE_MANAGER` | `DRAFT` / `DRAFT` | `/pricing-policy`, `/submit`, `/approve`, `/ready` | `PUT` / `POST` | `403` | `403` |
| Multi (`OPS + ASM`) | Both roles | `DRAFT` (unsubmitted) | `/program-options` vs `/ready` | `GET` / `POST` | `200` / `403` | `200` / `403` |
| SHM / HR / Finance / Agent / Passenger | Non-ASM roles | `DRAFT` / `DRAFT` | `/cruise-plans/{id}/program-options` | `GET` | `403` | `403` |

---

## D. Changed Files

| Repository | File | Summary |
| :--- | :--- | :--- |
| `CASMS_Backend` | `src/main/java/com/casms/ship/service/CruiseWorkHandoffService.java` | Consolidated `mayConfigurePrograms()` into a single atomic SQL predicate enforcing `Cruise.status='DRAFT'`, editable `CruisePlanReview`, no post-`PENDING_ASM` `StaffingRequest`, no `COMPLETED` handoff bypass, and exclusive `IN_PROGRESS` ownership while preserving RG-10 / ASM-UX-06. |
| `CASMS_Backend` | `src/main/java/com/casms/ship/service/CruisePlanOperationsAccess.java` | Injected `CruiseWorkHandoffService` and added explicit narrow route classification (`isApprovedProgramReadRoute` / `isApprovedProgramWriteRoute`) delegating to `mayReadPrograms` / `mayConfigurePrograms` without widening `VISIBLE_CRUISES`. |
| `CASMS_Backend` | `src/test/java/com/casms/ship/service/Flow02OperationsScopeTest.java` | Updated constructor call with mocked `CruiseWorkHandoffService`. |
| `CASMS_Backend` | `src/test/java/com/casms/ship/service/AsmProgramAuthorizationPostgresTest.java` | Added real PostgreSQL 16 + MockMvc HTTP interceptor, role matrix, controlled `OTHER -> ACTIVITY_SPACE` promotion + audit, cross-cruise isolation, and `If-Match` concurrency test suite. |
| `CASMS_Frontend` | `CASMS_WebAdmin/src/features/cruises/components/CruisePrograms.tsx` | Required `ACTIVITY_SERVICE_MANAGER + TOUR_PACKAGE_MANAGE` for `editable`, reset all local editing state on `[cruiseId, access.userId]` change, distinguished 403/frozen/held-work Vietnamese notices, closed stale modals on `403`/`PLAN_FROZEN`/`STALE_REVISION`, and added explicit `"Kiểm tra lại dữ liệu từ máy chủ"` recovery action for unknown mutation outcomes. |

---

## E. Test Evidence (PostgreSQL 16 + Frontend Build)

| Suite | Tests | Failures | Errors | Status |
| :--- | :---: | :---: | :---: | :---: |
| `AsmProgramAuthorizationPostgresTest` (R04 PG16 + MockMvc) | 4 | 0 | 0 | **PASS** |
| `Flow02OperationsScopeTest` (Interceptor Unit) | 3 | 0 | 0 | **PASS** |
| `CruiseWorkHandoffServiceTest` (Handoff Unit) | 4 | 0 | 0 | **PASS** |
| `StaffingHandoffConsistencyPostgresTest` (R03 PG16 Regression) | 8 | 0 | 0 | **PASS** |
| `StaffingWorkflowServiceTest` (R03 Unit Regression) | 16 | 0 | 0 | **PASS** |
| `PortHttpContractTest` (R00 Regression) | 4 | 0 | 0 | **PASS** |
| `MigrationChecksumLockTest` (R00/R02 Regression) | 3 | 0 | 0 | **PASS** |
| **Total Backend** | **42** | **0** | **0** | **PASS** |
| `CASMS_WebAdmin` (`npm run build`: `tsc -b && vite build`) | — | 0 | 0 | **PASS** |

---

## F. Live Role-Based Browser & API Evidence (`casms-pg-r04-e2e`)

Executed against live Backend (`:8080`, PostgreSQL 16 fresh V1–V18) + `CASMS_WebAdmin` (`:5174`) + Playwright Chromium:

| Journey | Scenario Verified | Result | Evidence |
| :--- | :--- | :---: | :--- |
| **Journey A** | Pre-handoff DRAFT cruise (`R04-E2E-01`, `66666666-...-6601`): ASM A loads `program-context` (`mayConfigure=true`), `program-options`, `activities`, `excursions`, `serving-windows` — all `200 OK`. | **PASS** | `mayConfigure=true`, `rev=3`, `areas=2` |
| **Journey B** | CRM dispatches Staffing/ASM handoff -> ASM A accepts in browser (`/admin/preparation-requests`, `"Tiếp nhận yêu cầu"`) -> `IN_PROGRESS` (`rev=2`). ASM B gets `403` on both `program-context` and `POST /activities`. ASM A completes -> SHM receives `PENDING_SHIP_REVIEW`, ASM A becomes read-only (`mayConfigure=false`). | **PASS** | `reports/mainflow3/r04/screenshots/journey_b_asm_a_accepted_workspace.png` |
| **Journey C** | SHM executes R03 `SHIP_RETURN_ASM` -> `StaffingRequest` returns to `PENDING_ASM` (no duplicate request), ASM A resumes `mayConfigure=true`. | **PASS** | `reports/mainflow3/r04/screenshots/journey_c_asm_reopened.png` |
| **Journey D** | ASM A schedules activity on `OTHER` area (`55555555-...-5505`) -> atomic promotion to `ACTIVITY_SPACE` + `SHIP_AREA_USAGE_PROMOTED` audit recorded; `SERVICE` area (`55555555-...-5507`) rejected with `422 ACTIVITY_AREA_REQUIRED`. | **PASS** | `activityId=77388635-...`, `status=422` |
| **Journey E** | CRM opens `/admin/cruises/66666666-...-6601` in browser; OPS denied (`403`) on unsubmitted DRAFT; ASM denied (`403`) on `PUT /pricing-policy` and `POST /ready`. | **PASS** | `reports/mainflow3/r04/screenshots/journey_e_crm_cruise_view.png` |
| **Journey F** | Stale `If-Match` revision on `R04-E2E-02` rejected cleanly with `409 STALE_REVISION` and zero partial writes. | **PASS** | `status=409`, `code=STALE_REVISION` |

---

## G. Final Acceptance Verdict

**VERDICT: PASS**

- `CPA-03` and `R04-FIND-01..04` are resolved and verified across Backend service, HTTP interceptor, PostgreSQL 16 integration/concurrency tests (42/42 PASS), WebAdmin build (PASS), and live Playwright Chromium journeys A–F (9/9 PASS).
- All R00–R03 changes are preserved; zero changes to `CASMS_MobileApp`, applied migrations, or shared/production DB; no commit/push/merge performed. Stopped after R04 as requested.
