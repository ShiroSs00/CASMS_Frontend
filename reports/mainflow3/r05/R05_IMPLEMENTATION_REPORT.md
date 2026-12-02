# CASMS — R05 Implementation & Acceptance Report (`CPA-01`: Cruise Plan Approval, Revision & Unknown Mutation Recovery)

- **Date**: 2026-12-02
- **Task**: R05 — Cruise Plan Approval, Revision & Unknown Mutation Recovery (`CPA-01`)
- **Backend Baseline**: `main` @ `1b1e40b96098fb0be7ce8309c8e1a82a48680fe4` (preserving local R00–R04 edits)
- **Frontend Baseline**: `main` @ `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` (preserving local R01–R04 edits)
- **Schema / Migration**: No schema migration required (0 migrations added; applied migrations untouched; existing `"CruisePlanEvent"` table already records `event_id, revision, action, actor_id, reason, occurred_at`).

---

## A. Root Cause Evidence (`CPA-01` & Related Decision-Integrity Defects)

| Finding ID | Classification | Root Cause & Verified Evidence |
| :--- | :--- | :--- |
| **`R05-FIND-01` (`CPA-01`)** | **Confirmed Defect** | `CruisePlanReview.tsx` `reconcile()` cleared `uncertain` and showed a generic `"Đã đối chiếu trạng thái từ máy chủ"` message after `GET /cruise-plans/{id}` succeeded — without verifying whether the submitted `PlanDecisionIntent` (`action`, `expectedPlanRevision + 1`, `actorId`, `reason`) actually committed, was not applied, or conflicted with another actor's decision. |
| **`R05-FIND-02`** | **Confirmed Defect** | `mainflow-api.ts` `action()` previously returned early on `request-revision` without running server readback verification, and had no structured `recentEvents` evidence from Backend to distinguish `CONFIRMED`, `CONFIRMED_WITH_SUBSEQUENT_UPDATE`, `CONFLICTING_RESULT`, `NOT_APPLIED`, and `UNRESOLVED`. |
| **`R05-FIND-03`** | **Confirmed Defect** | Pending decision intent was held only in volatile component state; reloading the page or closing the modal lost the pending intent, and the unresolved recovery notice was only rendered inside the action dialog. |
| **`R05-FIND-04` (`R05-BE-08`)** | **Confirmed Defect** | `CruiseMainflowController.submit()`, `review()`, and `ready()` called `notifications.notifyRole(...)` directly after the database transaction committed. Any notification-channel runtime error turned an already-committed transition into HTTP `500`, triggering false-failure / duplicate-retry risks. |
| **`R05-FIND-05`** | **Confirmed Defect** | `CruisePlanReview.tsx` treated `readbackUnverified` identically to verified success (triggering `onReviewed` navigation / success tone), and mapped all `409` conflicts generically instead of differentiating `READINESS_FINGERPRINT_STALE`, `PLAN_SNAPSHOT_STALE`, `INVALID_PLAN_TRANSITION`, and `STALE_REVISION`. |

---

## B. Decision Integrity & Recovery Design

1. **Additive Authoritative Decision Evidence (`CruiseMainflowService.java`)**:
   - Added `DecisionEvent(UUID eventId, long revision, String action, UUID actorId, String reason, Instant occurredAt)` record and additive `List<DecisionEvent> recentEvents` field to `CruiseMainflowService.View` (populated by querying the last 10 rows from `"CruisePlanEvent"` ordered by `revision DESC, occurred_at DESC`, excluding the `snapshot` JSON blob).
   - Zero schema changes; fully backward-compatible with all existing consumers.
2. **Post-Commit Notification Isolation (`CruiseMainflowController.java`)**:
   - Wrapped post-commit `notifications.notifyRole(...)` calls in `submit()`, `review()`, and `ready()` with `notifyBestEffort(...)` so a notification channel failure logs a warning and returns `200 OK` with the committed `View` instead of HTTP `500`.
3. **Structured Intent Evaluation & Strict Readback (`mainflow-api.ts`)**:
   - Defined `DecisionEvent`, `PlanDecisionIntent`, `RecoveryOutcome` (`CONFIRMED | CONFIRMED_WITH_SUBSEQUENT_UPDATE | CONFLICTING_RESULT | NOT_APPLIED | UNRESOLVED`), `expectedEventAction()`, and `evaluateDecisionEvidence()`.
   - `decodePlan()` strictly validates `recentEvents` when present and preserves `planEvidence(submittedSnapshot).hasPackages` validation on unified plans.
   - `action()` validates `saved.revision >= view.revision + 1`, checks immediate & readback evidence against `intent`, and removes the premature `request-revision` early return.
4. **Reload-Safe Recovery & Distinct Conflict Handling (`CruisePlanReview.tsx`)**:
   - Persists `PlanDecisionIntent` in `sessionStorage` keyed by `casms:plan-recovery:${userId}:${cruiseId}` (storing only metadata/reason, never confidential dossier evidence); resets cleanly when `[cruiseId, access.userId]` changes.
   - Replaces generic `reconcile()` with `evaluateDecisionEvidence()` rendering distinct Vietnamese notices for all 5 outcomes, plus an out-of-modal unresolved recovery notice with `"Đối chiếu lại hồ sơ"`.
   - Prevents premature `onReviewed` navigation or success tone when `readbackUnverified` is true.
   - Differentiates `409` error codes (`READINESS_FINGERPRINT_STALE`, `PLAN_SNAPSHOT_STALE`, `INVALID_PLAN_TRANSITION`, `STALE_REVISION`) with actionable Vietnamese guidance.

---

## C. Action Evidence & Concurrency Matrix

| Action | Expected `"CruisePlanEvent".action` | Target Revision | Verified By |
| :--- | :--- | :---: | :--- |
| CRM `submit` (initial) | `SUBMIT` | `expectedRevision + 1` | `actorId`, `revision`, `planStatus=SUBMITTED` |
| CRM `submit` (supplement) | `SUPPLEMENT_PREPARATION` | `expectedRevision + 1` | `actorId`, `revision`, `preparationRevisions` |
| CRM `withdraw` | `WITHDRAW` | `expectedRevision + 1` | `actorId`, `revision`, `planStatus=WITHDRAWN`, removed from OPS actionable queue |
| OPS `approve` | `APPROVE` | `expectedRevision + 1` | `actorId` (maker-checker enforced: `submittedBy != actor`), `planStatus=APPROVED` |
| OPS `reject` | `REJECT` | `expectedRevision + 1` | `actorId`, trimmed `reason` (mandatory, 422 `REASON_REQUIRED` if blank), `planStatus=REJECTED` |
| OPS `request-revision` | `REQUEST_REVISION` | `expectedRevision + 1` | `actorId`, trimmed `reason` (mandatory), optional `recallPackages`/`recallSaleTerms` (default `false`), `planStatus=REVISION_REQUESTED` |
| OPS `ready` | `SET_READY` | `expectedRevision + 1` | `actorId`, `readyStatus=READY` (does not auto open sale) |

---

## D. Changed Files

| Repository | File | Summary |
| :--- | :--- | :--- |
| `CASMS_Backend` | `src/main/java/com/casms/ship/service/CruiseMainflowService.java` | Added `DecisionEvent` record, `recentEvents(UUID cruiseId)` query against `"CruisePlanEvent"`, and additive `recentEvents` field on `View`. |
| `CASMS_Backend` | `src/main/java/com/casms/ship/controller/CruiseMainflowController.java` | Added `notifyBestEffort(...)` wrapper around post-commit `notifications.notifyRole(...)` in `submit()`, `review()`, and `ready()`. |
| `CASMS_Backend` | `src/test/java/com/casms/ship/service/CruisePlanDecisionIntegrityPostgresTest.java` | Added real PostgreSQL 16 + MockMvc integration & concurrency suite covering self-approval rejection, `WITHDRAW`/`REQUEST_REVISION` event evidence, `REASON_REQUIRED` 422, concurrent OPS `REJECT` vs `REQUEST_REVISION` race (1x 200, 1x 409 `STALE_REVISION`, 1 event), and post-commit `NotificationService` failure returning 200 OK. |
| `CASMS_Frontend` | `CASMS_WebAdmin/src/features/cruises/api/mainflow-api.ts` | Added `DecisionEvent`, `PlanDecisionIntent`, `RecoveryOutcome`, `expectedEventAction()`, `evaluateDecisionEvidence()`, strict `recentEvents` decoding, and verified readback for all actions including `request-revision`. |
| `CASMS_Frontend` | `CASMS_WebAdmin/src/features/cruises/components/CruisePlanReview.tsx` | Added `sessionStorage`-scoped recovery intent persistence, authoritative `reconcile()` outcome notices, distinct `409` conflict messages, out-of-modal unresolved recovery UI, and guarded `readbackUnverified` handling. |

---

## E. Regression & Build Evidence (PostgreSQL 16 + WebAdmin Build)

| Suite | Tests | Failures | Errors | Status |
| :--- | :---: | :---: | :---: | :---: |
| `CruisePlanDecisionIntegrityPostgresTest` (R05 PG16 + MockMvc + Concurrency) | 3 | 0 | 0 | **PASS** |
| `AsmProgramAuthorizationPostgresTest` (R04 PG16 Regression) | 4 | 0 | 0 | **PASS** |
| `StaffingHandoffConsistencyPostgresTest` (R03 PG16 Regression) | 8 | 0 | 0 | **PASS** |
| `Flow02OperationsScopeTest` (R04 Interceptor Unit Regression) | 3 | 0 | 0 | **PASS** |
| `CruiseWorkHandoffServiceTest` (Handoff Unit Regression) | 4 | 0 | 0 | **PASS** |
| `StaffingWorkflowServiceTest` (R03 Unit Regression) | 16 | 0 | 0 | **PASS** |
| `PortHttpContractTest` (R00 Regression) | 4 | 0 | 0 | **PASS** |
| `MigrationChecksumLockTest` (R00/R02 Regression) | 3 | 0 | 0 | **PASS** |
| **Total Backend** | **45** | **0** | **0** | **PASS** |
| Backend JAR Package (`mvn -DskipTests package`) | — | 0 | 0 | **PASS** |
| `CASMS_WebAdmin` (`npm run build`: `tsc -b && vite build`) | — | 0 | 0 | **PASS** |

---

## F. Live Browser & API Journey Evidence (`casms-pg-r05-e2e`)

Executed against packaged R05 Backend (`:8080`, fresh PostgreSQL 16 V1–V18) + `CASMS_WebAdmin` (`:5174`) + Playwright Chromium:

| Journey | Scenario Verified | Result | Evidence |
| :--- | :--- | :---: | :--- |
| **Journey E** | Post-commit lost-response recovery on `REQUEST_REVISION` (`R05-E2E-1`, `77777777-...-7701`): Playwright forwards `POST /request-revision` to Backend (commit succeeds at rev 2) then aborts HTTP response -> UI displays `"Chưa xác định kết quả"` without false success -> full `page.reload()` preserves `sessionStorage` intent -> clicking `"Đối chiếu lại hồ sơ"` evaluates `recentEvents` and confirms `"Đã xác nhận yêu cầu chỉnh sửa hồ sơ."`. | **PASS** | `planStatus=REVISION_REQUESTED`, `rev=2`, `eventAction=REQUEST_REVISION`; `screenshots/journey_e_uncertain_after_lost_response.png`, `screenshots/journey_e_reconciled_confirmed.png` |
| **Journey D** | Concurrent OPS A vs OPS B on `R05-E2E-2` (`77777777-...-7702`, rev 1): OPS A rejects first (`200 OK`, `"Đã xác nhận quyết định từ chối hồ sơ."`); OPS B submits `REQUEST_REVISION` on stale rev 1 -> receives controlled `409` notice (`"Chưa hoàn tất thao tác"`), server retains single authoritative decision (`REJECTED`, rev 2, `event=REJECT`). | **PASS** | `planStatus=REJECTED`, `rev=2`, `event=REJECT`; `screenshots/journey_d_ops_b_stale_conflict.png` |
| **Journey C** | CRM withdraws `R05-E2E-3` (`77777777-...-7703`) -> `200 OK`, `planStatus=WITHDRAWN`, `recentEvents[0].action=WITHDRAW` with CRM actor, and cruise is removed from OPS actionable queue (`inOpsQueue=false`). | **PASS** | `planStatus=WITHDRAWN`, `eventAction=WITHDRAW`, `inOpsQueue=false` |

---

## G. Final Acceptance Verdict

**VERDICT: PASS**

- `CPA-01` and `R05-FIND-01..05` are resolved and verified across Backend service/controller, real PostgreSQL 16 integration & concurrency tests (**45/45 PASS**), WebAdmin TypeScript/Vite build (**PASS**), and live Playwright Chromium journeys (**3/3 PASS** with screenshots).
- All R00–R04 changes are preserved; zero edits to `CASMS_MobileApp`, applied migrations, or shared/production DB (`casms-postgres:5432` untouched & healthy); temporary E2E processes and container cleaned up; no commit, push, merge, or deployment performed. Stopped after R05 as requested.
