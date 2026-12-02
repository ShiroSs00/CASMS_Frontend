# CASMS — R03 Implementation & Acceptance Report (`CPA-05`: Cruise Planning Role Handoff & Staffing V2 Consistency)

- **Date**: 2026-12-02
- **Task**: R03 — Cruise Planning Role Handoff & Staffing V2 Consistency (`CPA-05`)
- **Backend Baseline**: `main` @ `1b1e40b96098fb0be7ce8309c8e1a82a48680fe4` (preserving local R00, R01, R02 edits)
- **Frontend Baseline**: `main` @ `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` (preserving local R01, R02 edits)
- **Scope**: `CASMS_Backend` (`StaffingWorkflowService`), `CASMS_WebAdmin` (`staffing-api.ts`, `StaffingInboxPage.tsx`, `StaffingV2.tsx`), PostgreSQL 16 integration/concurrency tests, and live Chromium Playwright role journeys A–F. Zero changes to `CASMS_MobileApp`, applied migrations, or shared/production databases.

---

## A. Business Workflow Comparison (Approved RG-12 vs Spec vs AS-IS vs R03 Resolution)

| Dimension | Approved RG-12 (`AGENTS.md` + `spec.md` AC2/AC9) | Stale `spec.md` L7–15 Summary Table | Pre-R03 AS-IS Implementation | R03 Resolution |
| :--- | :--- | :--- | :--- | :--- |
| **V2 Handoff Sequence** | CRM initiates -> ASM prepares program -> **SHM (1st review)** defines areas/POS/needs & auto-sends to HR (`SHIP_CHECKED -> SENT_TO_HR`) -> **HR** assigns crew -> **SHM (2nd review)** confirms assigned crew (`SHIP_CONFIRMED`) -> **CRM** reviews (`PLANNER_CONFIRMED`) -> **OPS** approves staffing (`OPS_APPROVED`) | Listed manual `SHIP_REVIEWED -> CRM -> HR` step without SHM 2nd confirmation | Backend `StaffingWorkflowService.transitionV2()` already implemented RG-12 + AC2/AC9 (while preserving `SEND_TO_HR` for historical `SHIP_REVIEWED` rows). WebAdmin empty-state & out-of-scope copy still mentioned CRM forwarding to HR. | Preserved authoritative V2 state machine (`PENDING_ASM -> PENDING_SHIP_REVIEW -> SENT_TO_HR -> HR_SUBMITTED -> SHIP_CONFIRMED -> PLANNER_CONFIRMED -> OPS_APPROVED`), preserved historical `SHIP_REVIEWED`, and aligned WebAdmin Vietnamese copy with RG-12. |
| **List (`pipeline`) vs `detail` Read Scope (`R03-FIND-02`)** | Every role may list and open only requests within its authorized status and cruise scope | Not explicitly reconciled | `pipeline()` returned all non-cancelled statuses to HR and OPS, and `PENDING_ASM` to SHM, whereas `detail()` strictly enforced role/status gates -> clicking tracking items triggered HTTP 403 `STAFFING_READ_FORBIDDEN`. | Aligned `StaffingWorkflowService.pipeline()` SQL predicates to match `detail()` 1:1 for both `V2` and `LEGACY` without widening `detail()` permissions. |
| **Post-Commit Lost Response (`R03-FE-06`)** | Browser must reconcile authoritative server state when network drops after server commit, avoiding duplicate submissions | Not covered | `StaffingV2.mutate()` locked `stale=true` on unknown outcome without checking whether the transition had already committed. | Added scoped recovery in `StaffingV2.tsx` (`mutate()`): re-fetches `reviewDetails`, verifies target status/revision/returnReason, renders clear Vietnamese recovery confirmation, updates state, and removes obsolete action buttons. |
| **OPS_APPROVED Boundary** | Approves staffing plan only; does **not** auto-approve Cruise Plan, Ready, or Open Sale | Same | Preserved (`Cruise.status` remains `DRAFT`) | Verified in both PG16 integration test and live E2E. |

---

## B. Authoritative V2 Transition Matrix

| From Status | Action | Authorized Role | Prerequisites / Guards | Next Status |
| :--- | :--- | :--- | :--- | :--- |
| *(none / RETURNED / CANCELLED)* | `submit` (`POST /cruises/{cruiseId}/staffing-requests`) | `CRUISE_MANAGER` (coordinator) | Cruise lock (`FOR NO KEY UPDATE`), `scheduleRevision` matches, `operating_budget_vnd IS NOT NULL`, no other open request | `PENDING_ASM` (or `PENDING_SHIP_REVIEW` if ASM already completed) |
| `PENDING_ASM` | ASM `ACCEPT` -> `COMPLETE` (`PUT /cruise-work/{cruiseId}/ASM`) | `ACTIVITY_SERVICE_MANAGER` | `revision` matches, `asmIssues(cruiseId)` empty, maker != requester | `PENDING_SHIP_REVIEW` |
| `PENDING_SHIP_REVIEW` | `SHIP_CHECKED` | `SHIP_MANAGER` (active on cruise) | `expectedRevision` matches, `validShipPlanFingerprint != null`, not self-approving | `SENT_TO_HR` |
| `PENDING_SHIP_REVIEW` | `SHIP_RETURN_ASM` | `SHIP_MANAGER` (active on cruise) | Non-blank `comment`, ASM handoff reopenable | `PENDING_ASM` |
| `SHIP_REVIEWED` *(historical)* | `SEND_TO_HR` | `CRUISE_MANAGER` (coordinator) | Current ship plan fingerprint valid, `expectedRevision` matches | `SENT_TO_HR` |
| `SENT_TO_HR` | `HR_SUBMITTED` | `HR_MANAGER` | Current ship plan valid, `needsCovered(id, cruise) == true`, maker-checker | `HR_SUBMITTED` |
| `SENT_TO_HR` | `HR_RETURN_SHIP` | `HR_MANAGER` | Non-blank `comment` | `PENDING_SHIP_REVIEW` |
| `HR_SUBMITTED` | `SHIP_CONFIRMED` | `SHIP_MANAGER` (active on cruise) | Current ship plan valid, `needsCovered == true`, maker-checker | `SHIP_CONFIRMED` |
| `HR_SUBMITTED` | `RETURNED` | `SHIP_MANAGER` (active on cruise) | Non-blank `comment` | `SENT_TO_HR` |
| `SHIP_CONFIRMED` | `PLANNER_CONFIRMED` | `CRUISE_MANAGER` (coordinator) | Current ship plan valid, active `ship_confirmed_by`, `needsCovered == true` | `PLANNER_CONFIRMED` |
| `SHIP_CONFIRMED` | `CRM_RETURN_HR` | `CRUISE_MANAGER` (coordinator) | Non-blank `comment` | `SENT_TO_HR` |
| `PLANNER_CONFIRMED` | `OPS_APPROVED` | `OPERATIONS_MANAGER` | Current ship plan valid, active `ship_confirmed_by`, `needsCovered == true`, maker-checker | `OPS_APPROVED` |
| `PLANNER_CONFIRMED` | `OPS_RETURN_CRM` | `OPERATIONS_MANAGER` | Non-blank `comment` | `SHIP_CONFIRMED` (or `HR_SUBMITTED` if `ship_confirmed_by` null) |
| `SHIP_REVIEWED`, `SENT_TO_HR`, `HR_SUBMITTED`, `SHIP_CONFIRMED`, `PLANNER_CONFIRMED` *(only when `shipPlanStale`)*, `OPS_APPROVED` | `CRM_RETURN_SHIP` | `CRUISE_MANAGER` (coordinator) | Non-blank `comment`; rejected on `PLANNER_CONFIRMED` when ship plan is NOT stale | `PENDING_SHIP_REVIEW` |

---

## C. Return Impact Matrix

| Return Action | Target Status | Preserved | Cleared / Reset | Downstream Invalidation |
| :--- | :--- | :--- | :--- | :--- |
| `SHIP_RETURN_ASM` | `PENDING_ASM` | `CruiseStaff` membership, `StaffingActiveArea`, `StaffingNeed`, `StaffingDecision` audit trail, `returnReason` | `ship_review_fingerprint`, `ship_reviewed_by`, `dispatched_by`, `hr_submitted_by`, `ship_confirmed_by`, `planner_confirmed_by`, `ops_approved_by`, `StaffingNeedAssignment`, `StaffingServiceAssignment`, synced `StaffServiceAssignment`/`CruiseStaffDuty`/`PosSession` | Reopens ASM `CruiseWorkHandoff` to `PENDING` |
| `HR_RETURN_SHIP` | `PENDING_SHIP_REVIEW` | `CruiseStaff` membership, `StaffingActiveArea`, `StaffingNeed`, `StaffingDecision` audit trail, `returnReason` | Same fingerprint, approver columns, and synced need/service/POS assignments as above | Next action routed to active `SHIP_MANAGER` |
| `RETURNED` (SHM -> HR) | `SENT_TO_HR` | `ship_review_fingerprint`, `ship_reviewed_by`, `dispatched_by`, HR need/service assignments, `returnReason` | `hr_submitted_by`, `ship_confirmed_by`, `planner_confirmed_by`, `ops_approved_by` | Next action routed to `HR_MANAGER` |
| `CRM_RETURN_HR` | `SENT_TO_HR` | `ship_review_fingerprint`, `ship_reviewed_by`, `dispatched_by`, HR assignments, `returnReason` | `hr_submitted_by`, `ship_confirmed_by`, `planner_confirmed_by`, `ops_approved_by` | Next action routed to `HR_MANAGER` |
| `OPS_RETURN_CRM` | `SHIP_CONFIRMED` | `ship_review_fingerprint`, `ship_reviewed_by`, `hr_submitted_by`, `ship_confirmed_by`, HR assignments, `returnReason` | `planner_confirmed_by`, `ops_approved_by`, `staffing_approved_revision` | Next action routed to `CRUISE_MANAGER` coordinator |
| `CRM_RETURN_SHIP` (from `OPS_APPROVED`) | `PENDING_SHIP_REVIEW` | `CruiseStaff` membership, `StaffingDecision` audit trail, `returnReason` | `ship_review_fingerprint`, all approvers including `ops_approved_by` & `staffing_approved_revision`, synced need/service/POS assignments | Calls `invalidate_staffing_preparation(cruise_id)` in PostgreSQL |

---

## D. Role Access Matrix (V2 — Enforced Identically Across `inbox`, `pipeline`, `detail`, `reviewDetails`)

| Role | `inbox()` (Actionable) | `pipeline()` (Tracking) & `detail()` / `reviewDetails()` | Out-of-Scope Behavior |
| :--- | :--- | :--- | :--- |
| `CRUISE_MANAGER` (coordinator on cruise) | `SHIP_REVIEWED`, `SHIP_CONFIRMED` | All non-cancelled statuses on own coordinated cruises | Non-coordinator gets `403 STAFFING_READ_FORBIDDEN` / `STAFFING_PLANNER_SCOPE_FORBIDDEN` |
| `SHIP_MANAGER` (active on cruise) | `PENDING_SHIP_REVIEW`, `HR_SUBMITTED` | `PENDING_SHIP_REVIEW`, `SHIP_REVIEWED`, `SENT_TO_HR`, `HR_SUBMITTED`, `SHIP_CONFIRMED`, `PLANNER_CONFIRMED`, `OPS_APPROVED` | `PENDING_ASM` and unassigned cruises excluded from `pipeline()` and return `403 STAFFING_READ_FORBIDDEN` on `detail()` |
| `HR_MANAGER` | `SENT_TO_HR` (+ `cruisesWithoutShipManager` queue for `PENDING_ASM`/`PENDING_SHIP_REVIEW` without SHM) | `SENT_TO_HR`, `HR_SUBMITTED`, `SHIP_CONFIRMED`, `PLANNER_CONFIRMED`, `OPS_APPROVED` | `PENDING_ASM`, `PENDING_SHIP_REVIEW`, `SHIP_REVIEWED` excluded from `pipeline()` and return `403 STAFFING_READ_FORBIDDEN` on `detail()` |
| `OPERATIONS_MANAGER` | `PLANNER_CONFIRMED` | `PLANNER_CONFIRMED`, `OPS_APPROVED` | Earlier statuses excluded from `pipeline()` and return `403 STAFFING_READ_FORBIDDEN` on `detail()` |

---

## E. Changed Files

| Repository | File | Summary of R03 Changes |
| :--- | :--- | :--- |
| `CASMS_Backend` | `src/main/java/com/casms/staffing/StaffingWorkflowService.java` | Aligned `pipeline()` SQL role/status scoping with `detail()` for both `V2` and `LEGACY` (eliminating list-to-detail 403 mismatch without widening `detail()`). |
| `CASMS_Backend` | `src/test/java/com/casms/staffing/StaffingHandoffConsistencyPostgresTest.java` | Added real PostgreSQL 16 integration & concurrency test suite covering V2 full flow, pipeline=detail parity across all roles/statuses, concurrent CRM submit, concurrent ASM accept, missing SHM queue, all 6 return actions + `OPS_APPROVED` invalidation, stale ship plan, SHM replacement, stale revision, concurrent OPS approve/return, multi-role maker-checker, and LEGACY compatibility. |
| `CASMS_Frontend` | `CASMS_WebAdmin/src/features/cruises/staffing/staffing-api.ts` | Tightened authoritative response decoding (`cruiseId`, `status`, `workflowVersion`, `revision`) on `detail()`, `reviewDetails()`, `transition()`, and `send()`; added Vietnamese error messages for 9 staffing scope/transition/maker-checker error codes. |
| `CASMS_Frontend` | `CASMS_WebAdmin/src/features/cruises/staffing/StaffingInboxPage.tsx` | Added `ApiError` handling for 403/404 in `StaffingDetail` (safe warning notice + back button, zero stale actions), added `ship` read-only tracking guard, and aligned HR empty-state & out-of-scope copy with RG-12. |
| `CASMS_Frontend` | `CASMS_WebAdmin/src/features/cruises/staffing/StaffingV2.tsx` | Added `!readOnly` guard to `crm` and `ops`; implemented scoped post-commit lost-response recovery (`R03-FE-06`) in `mutate()` with authoritative reload verification and Vietnamese recovery notices. |

---

## F. Live Role-Based Browser Evidence (Playwright Chromium on Isolated PG16)

Executed against live `CASMS_Backend` (`:8080`, `casms-pg-r03-e2e` PostgreSQL 16 fresh V1–V18) and `CASMS_WebAdmin` (`:5174`):

| Journey | Scenario Verified | Result | Screenshot Evidence |
| :--- | :--- | :--- | :--- |
| **Journey A** | Full V2 happy path: CRM submit (`PENDING_ASM`) -> ASM complete (`PENDING_SHIP_REVIEW`) -> SHM saves plan/POS & `SHIP_CHECKED` (`SENT_TO_HR`) -> HR assigns & `HR_SUBMITTED` -> SHM2 `SHIP_CONFIRMED` -> CRM `PLANNER_CONFIRMED` -> OPS `OPS_APPROVED` (`Cruise.status` remains `DRAFT`) | **PASS** | `reports/mainflow3/r03/screenshots/journey_a_shm_ready_to_send_hr.png` |
| **Journey B** | SHM returns to ASM (`SHIP_RETURN_ASM`) with reason `"Bo sung lich Ocean Lounge"`, ASM re-completes to `PENDING_SHIP_REVIEW` | **PASS** | `reports/mainflow3/r03/screenshots/journey_b_shm_return_asm.png` |
| **Journey C** | SHM 2nd review returns to HR (`RETURNED`) with reason `"Kiem tra lai ca lam viec"`, HR sees reason in UI notice and resubmits `HR_SUBMITTED` | **PASS** | `reports/mainflow3/r03/screenshots/journey_c_hr_sees_return_reason.png` |
| **Journey D** | OPS returns to CRM (`OPS_RETURN_CRM`) with reason `"Xac nhan them nhan su truc"`, CRM sees reason on `/admin/cruises/:cruiseId` and resubmits, OPS approves `OPS_APPROVED` | **PASS** | `reports/mainflow3/r03/screenshots/journey_d_crm_sees_ops_return.png` |
| **Journey E** | Role scope & tracking parity: HR & OPS `pipeline()` exclude `PENDING_SHIP_REVIEW`; HR deep link `/admin/staffing?requestId=<id>` fails safely with Vietnamese notice and zero mutation buttons; OPS `OPS_APPROVED` view is strictly read-only (`approveVisible=false`, `returnVisible=false`) | **PASS** | `reports/mainflow3/r03/screenshots/journey_e_hr_403_deeplink.png`, `journey_e_ops_approved_readonly.png` |
| **Journey F** | Post-commit lost-response recovery (`R03-FE-06`): Playwright intercepted `POST .../OPS_APPROVED`, forwarded via `route.fetch()` so Backend committed `OPS_APPROVED`, then aborted the response (`route.abort('failed')`). UI auto-reloaded, displayed `"Máy chủ đã ghi nhận thao tác trước đó"`, updated badge to `"Đã duyệt phương án nhân sự"`, and removed the approve button (`approveBtnRemoved=true`). | **PASS** | `reports/mainflow3/r03/screenshots/journey_f_lost_response_recovery.png` |

---

## G. PostgreSQL 16 Integration, Concurrency & Regression Test Results

Command executed against isolated `postgres:16-alpine` (`casms-pg-r03-it`, `127.0.0.1:15437`) with `-DargLine=-Duser.timezone=UTC`:

```powershell
mvn -B test "-DargLine=-Duser.timezone=UTC" "-Dtest=StaffingWorkflowServiceTest,CruiseWorkHandoffServiceTest,StaffingHandoffConsistencyPostgresTest,PortHttpContractTest,MigrationChecksumLockTest,HoldExpiryRefundRecoveryPostgresTest,RefundConcurrencyPostgresTest"
```

| Test Class | Tests | Failures | Errors | Skipped | Status |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `StaffingHandoffConsistencyPostgresTest` (R03 PG16) | 8 | 0 | 0 | 0 | **PASS** |
| `StaffingWorkflowServiceTest` (R03 Unit) | 16 | 0 | 0 | 0 | **PASS** |
| `CruiseWorkHandoffServiceTest` (R03 Unit) | 4 | 0 | 0 | 0 | **PASS** |
| `PortHttpContractTest` (R00 Regression) | 4 | 0 | 0 | 0 | **PASS** |
| `MigrationChecksumLockTest` (R00/R02 Regression) | 3 | 0 | 0 | 0 | **PASS** |
| `HoldExpiryRefundRecoveryPostgresTest` (R01 PG16 Regression) | 11 | 0 | 0 | 0 | **PASS** |
| `RefundConcurrencyPostgresTest` (R02 PG16 Regression) | 10 | 0 | 0 | 0 | **PASS** |
| **Total** | **56** | **0** | **0** | **0** | **PASS** |

- **Frontend Build**: `CASMS_WebAdmin` `npm run build` (`tsc -b && vite build`) — **PASS** (0 errors).

---

## H. Final Acceptance Verdict

**VERDICT: PASS**

- `CPA-05` and `R03-FIND-01..04` are resolved and verified across Backend, Frontend, real PostgreSQL 16 concurrency tests (56/56 PASS), and live Chromium role-based E2E journeys A–F (12/12 PASS).
- R00, R01, and R02 changes are preserved and regression-verified; no applied migrations, `CASMS_MobileApp`, or production/shared dev databases were modified; no commit/push/merge was performed.
