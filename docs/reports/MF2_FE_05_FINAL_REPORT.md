# CASMS — MF2-FE-05 Final Acceptance Report
## CRM Dossier & Commercial Reconciliation (FE-only · Regression First · Cross-role Data Integrity)

**Verdict:** `MF2-FE-05 SOURCE/CONTRACT ACCEPTED — LIVE E2E PENDING`  
**Date:** 2026-12-06  
**Scope:** CRM reception of `SHIP_REVIEWED` V3 preparation, economics & supply costs, cabin rate proposals, commercial scope (`CABIN_ONLY` / `WHOLE_CRUISE`), regulation documents, dossier submission (`POST /cruise-plans/{cruiseId}/submit`), snapshot integrity, and OPS dossier reception boundary (excluding OPS approval / open sale).

---

## 1. FE/BE HEAD & Baseline Preflight

| Repository | Branch | Local HEAD | `origin/main` | Working Tree Safety |
|---|---|---|---|---|
| `ShiroSs00/CASMS_Frontend` | `feat/mf2-fe-01-crm-v3-dispatch` | `a15efede514d19629b588d0c1c80cff015593323` | `a15efede514d19629b588d0c1c80cff015593323` | All MF1 & MF2-FE-01..04 local changes preserved; 0 `src/` files modified in MF2-FE-05. |
| `ShiroSs00/CASMS_Backend` | `main` | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` | Read-only verified; 0 edits made. |

Verified CRM Commercial Workflow commits present in FE history:
- `263f3b38` — `feat(web-admin): complete CRM commercial workflow and dossier`
- `41ac9ddb` — `Merge CRM final commercial workflow into main`

---

## 2. Existing CRM Implementation Inventory

| Area | File(s) | Audit Status |
|---|---|---|
| CRM V3 API & Decoders | `CASMS_WebAdmin/src/features/cruises/api/crm-v3-api.ts` | `VERIFIED_IMPLEMENTED` |
| Mainflow Submit / Withdraw / Recovery API | `CASMS_WebAdmin/src/features/cruises/api/mainflow-api.ts` | `VERIFIED_IMPLEMENTED` |
| Economics & Decimal Math Model | `CASMS_WebAdmin/src/features/cruises/model/crm-v3-economics.ts` | `VERIFIED_IMPLEMENTED` |
| Commercial Scope Model | `CASMS_WebAdmin/src/features/cruises/model/crm-commercial-scope.ts` | `VERIFIED_IMPLEMENTED` |
| Snapshot Evidence Model | `CASMS_WebAdmin/src/features/cruises/model/plan-evidence.ts` | `VERIFIED_IMPLEMENTED` |
| CRM Workspace & Coordination | `CrmCruiseWorkspace.tsx`, `CrmCoordination.tsx`, `CrmV3Preparation.tsx`, `CrmV3Progress.tsx` | `VERIFIED_IMPLEMENTED` |
| Economics & Supply Summary UI | `CrmEconomics.tsx`, `CrmV3SupplySummary.tsx` | `VERIFIED_IMPLEMENTED` |
| Cabin Rate Proposals UI | `CrmCabinRateProposals.tsx` | `VERIFIED_IMPLEMENTED` |
| Commercial Scope & Regulations UI | `CrmCommercialScope.tsx`, `CrmRegulationDocuments.tsx` | `VERIFIED_IMPLEMENTED` |
| Dossier Summary, Review & Snapshot UI | `CrmDossierSummary.tsx`, `CruisePlanReview.tsx`, `PlanSnapshot.tsx` | `VERIFIED_IMPLEMENTED` |
| OPS Handoff Reception UI | `OpsV3ReviewSummary.tsx`, `OpsV3ProgramPrices.tsx` | `VERIFIED_IMPLEMENTED` |

---

## 3. Do Not Reimplement Verification

- **Preserved intact:** CRM Cruise Workspace, Operating Budget, Cost Lines, Economics Assumption, Economics Forecast, Supply Cost Summary, Cabin Rate Proposals, Commercial Scope, Regulation Documents, CRM Coordination, CRM V3 Progress, Dossier Summary, Cruise Plan Submission, Plan Snapshot, Mutation Recovery, and V2/Legacy compatibility.
- **No duplicate workspace, API client, or financial calculation model created.**
- **0 `src/` files edited** because all audited CRM dossier & commercial consumers match Backend contract `91cbb3af`.

---

## 4. Backend Contract Matrix

| Domain | Endpoint(s) | BE Authority / Controller | FE Consumer | Match |
|---|---|---|---|---|
| Operating Cost Lines | `GET/PUT /cruises/{cruiseId}/preparation/cost-lines` | `CruisePreparationController` (`CRUISE_MANAGER` + `CRUISE_PREPARATION_SUBMIT`) | `crmV3Api.costLines` / `saveCost`, `CrmEconomics` | Exact |
| Economics Assumption | `GET/PUT /cruises/{cruiseId}/preparation/economics-assumption` | `CruisePreparationController` (`expectedRevision` +1) | `crmV3Api.assumption` / `saveAssumption`, `CrmEconomics` | Exact |
| Economics Forecast | `GET /cruises/{cruiseId}/preparation/economics-forecast` | `CruisePreparationService.economicsForecast` (`COMPLETE` / `INCOMPLETE` / `NO_FINITE_BREAK_EVEN`) | `crmV3Api.forecast`, `CrmEconomics`, `CrmDossierSummary` | Exact |
| Supply Costs | `GET /cruises/{cruiseId}/preparation/supply-costs` | `CruisePreparationService.supplyCosts` (`NO_SELECTIONS` / `INCOMPLETE` / `AVAILABLE`) | `crmV3Api.supplyCosts`, `CrmV3SupplySummary` | Exact |
| Cabin Rate Proposals | `GET/PUT /cruise-plans/{cruiseId}/cabin-rate-proposals[/{cabinType}]` | `CabinRateProposalController` (`@cruiseWorkHandoffService.coordinator`) | `crmV3Api.cabinProposals` / `saveCabinProposal`, `CrmCabinRateProposals` | Exact |
| Regulation Documents | `GET/PUT /cruise-plans/{cruiseId}/regulation-documents` | `CruiseRegulationDocumentController` (`If-Match` revision header) | `crmV3Api.regulations` / `saveRegulations`, `CrmRegulationDocuments` | Exact |
| Dossier Submission / Withdraw | `POST /cruise-plans/{cruiseId}/{submit\|withdraw}` | `CruiseMainflowController` -> `CruiseMainflowService.transition` + atomic `staffing.confirmForPlanSubmission` | `mainflowApi.action`, `CruisePlanReview` | Exact |
| OPS Queue & Detail Read | `GET /cruise-plans`, `GET /cruise-plans/{cruiseId}` | `CruiseMainflowController` (`OPERATIONS_MANAGER` + `CRUISE_READ`) | `mainflowApi.queue` / `get`, `OpsV3ReviewSummary`, `OpsV3ProgramPrices` | Exact |

---

## 5. Cross-role Results Reconciliation

- `CrmCoordination.tsx` routes V3 cruises to `CrmV3Preparation` / `CrmV3Progress` and isolates V2 requests cleanly.
- `CrmV3Progress.tsx` displays `shipPlanStale` warnings and marks Ship stage as `Cần rà soát lại` rather than falsely completed.
- CRM components **never call `/cruise-plans/{cruiseId}/insurance`** (verified by source contract test; respects `BE-MF2-06` and RBAC).
- MF2-FE-01 `expectedScheduleRevision` guard and MF2-FE-03 Finance insurance contract files remain completely preserved.

---

## 6. Supply Costs & Economics

- `crm-v3-economics.ts` performs decimal operations via `BigInt` (`multiplyDecimals`, `compareDecimal`) with zero binary floating-point drift on VND amounts.
- `CrmEconomics.tsx` separates `minimumOperationalPassengers` from `breakEvenPassengers`, surfaces `INCOMPLETE` and `NO_FINITE_BREAK_EVEN` states explicitly, and uses `CrmRevisionEditor` for `expectedRevision` conflict recovery.
- `CrmV3SupplySummary.tsx` displays `NO_SELECTIONS`, `INCOMPLETE` (with explicit partial-data disclaimer and `missingPriceCount`), and `AVAILABLE` without merging currencies, without double-counting `ALL_IN` vs `DIRECT_NON_LABOR`, and explicitly notes that supply costs are **not** folded into `economics-forecast`.

---

## 7. Cabin Rate Proposals

- `CrmCabinRateProposals.tsx` clearly distinguishes `Tham chiếu / đêm` (`nightlyAmountVnd`), `Tham chiếu / chuyến` (`proposedRoomAmountVnd`), and `Đề xuất / chuyến` (`enteredRoomAmountVnd`), never converting room rates to per-passenger prices.
- Enforces integer VND (`readDecimalInput(values.amount, 19, 0)`), requires `reason` when `enteredRoomAmountVnd !== proposedRoomAmountVnd`, tracks `expectedRevision` + `latestBasis` (`[nights, nightlyAmountVnd, proposedRoomAmountVnd, stale]`), preserves draft on error, and never auto-overwrites stale proposals.

---

## 8. Commercial Scope

- `crm-commercial-scope.ts` (`commercialSubmission`) implements BE rules faithfully:
  - `CABIN_ONLY`: requires V3 + VND (`CABIN_ONLY_V3_VND_REQUIRED`), requires `fareCount === 0` (`CABIN_ONLY_FARE_SELECTION_NOT_ALLOWED`), and removes default `FARE_PLAN_SELECTION_REQUIRED` blocker without deleting operational program packages.
  - `WHOLE_CRUISE`: preserves `FARE_PLAN_SELECTION_REQUIRED` and fare eligibility checks.
  - V2/Legacy: `supportsCommercialScope()` returns `false`, preserving legacy workflow untouched.

---

## 9. Regulation Documents

- `CrmRegulationDocuments.tsx` reads `privateRevision`, `privateContent`, and OPS-published `documents` (with version, scope, `effectiveFrom`, `effectiveTo`).
- Saves private content with `If-Match: revision` via `crmV3Api.saveRegulations`, validates max 100,000 chars and strips/blocks unsafe HTML/control/markdown-link characters, and handles 409/412 conflicts via `CrmRevisionEditor` readback without overwriting newer revisions.

---

## 10. Dossier Submission

- `CruisePlanReview.tsx` + `mainflowApi.action()` sends `POST /cruise-plans/{cruiseId}/submit` with `expectedRevision`, `fingerprint`, `preparationEvidence`, `preparationRevisions`, and `saleScope` (on initial V3 submission only).
- **Atomic staffing confirmation**: `CruisePlanReview.tsx` never calls a separate `staffingApi.transition` for `PLANNER_CONFIRMED`; BE executes `staffing.confirmForPlanSubmission()` atomically inside `CruiseMainflowService.transition()`.
- Supports initial submission, supplement submission (`SUBMITTED`/`APPROVED` -> `SUPPLEMENT_PREPARATION`), and `WITHDRAW`.
- On unknown mutation outcome / timeout, persists `PlanDecisionIntent` to `sessionStorage`, locks double submit (`uncertain=true`), and reconciles via `evaluateDecisionEvidence()` + `submissionScopeEvidence()` (`CONFIRMED`, `CONFIRMED_WITH_SUBSEQUENT_UPDATE`, `CONFLICTING_RESULT`, `NOT_APPLIED`, `UNRESOLVED`).

---

## 11. Snapshot Integrity

- `plan-evidence.ts` and `PlanSnapshot.tsx` support V3 snapshot fields: `plannedSaleScope`, `roomPriceProposals`, `roomRatesV3`, `programSalePricesV3`, `privateRegulation`, `regulationDocumentVersions`, `saleTermsCatalog`.
- `validRoomRate()` rejects stale rows, non-positive amounts, or `PROPOSAL` rows differing from reference without a `reason`.
- Legacy/WHOLE_CRUISE snapshots without `roomRatesV3` or `plannedSaleScope` remain valid and render cleanly without fabricating V3 fields.

---

## 12. OPS Handoff Evidence

- Verified OPS read-only consumers:
  - `OpsV3ReviewSummary.tsx` reads `submittedSnapshot`, `submittedRevision`, `staffingApproval` (`PLANNER_CONFIRMED`), `PlanSnapshot`, `FrozenPlanPackages`, `FrozenChargeCatalog`, and `SubmittedDocuments` (fetches exact referenced version via `GET /regulation-documents/{id}` when `OPERATIONS_MANAGER` + `REGULATION_READ`).
  - `OpsV3ProgramPrices.tsx` renders `submittedSnapshot.programSalePricesV3` cleanly and handles legacy snapshots lacking the array.
- No OPS approve / reject / request-revision / ready / open-sale changes were made (out of scope for MF2-FE-05).

---

## 13. Verified FE Defects

- **0 verified FE defects** in `CASMS_WebAdmin/src/` within MF2-FE-05 scope.

---

## 14. Files/Methods Changed

- **Production `src/` files changed:** `0` (verified compliant against BE `91cbb3af`; all prior MF1 & MF2-FE-01..04 changes preserved).
- **Test files added:**
  - `CASMS_WebAdmin/tests/crm-v3-dossier.test.mjs` (5 cohesive test groups covering DOS01–DOS32).
- **Reports added:**
  - `docs/reports/MF2_FE_05_FINAL_REPORT.md`.

---

## 15. Backend Blockers Reconciliation

No new BE blockers discovered in MF2-FE-05. Existing backlog remains accurately classified:

| Blocker / Limitation | Classification | Impact on MF2-FE-05 |
|---|---|---|
| `BE-MF2-01` / `BE-MF2-02` | Dispatch / assigned manager readback | Upstream (MF2-FE-01); does not block dossier submission once `SHIP_REVIEWED` exists. |
| `BE-MF2-03` | External workforce read sources | Prevents CRM/OPS from reading detailed workforce roster assignments; BE readiness gate still enforced server-side. |
| `BE-MF2-06` | Insurance detail readback | Prevents CRM/OPS from reading full insurance policy fields; FE honestly states detail is unavailable and never calls `/insurance` as CRM/OPS. |
| Supply costs not folded into `economics-forecast` | Calculation boundary (non-blocking) | `CrmV3SupplySummary` and `CrmEconomics` explicitly state supply costs are tracked separately and not added to forecast. |
| Service sale price current readback | Readback limitation (non-blocking) | `OpsV3ProgramPrices` renders `submittedSnapshot.programSalePricesV3` when present. |

---

## 16. Test Results & Build Verification

| Check | Command / Scope | Result |
|---|---|---|
| New MF2-FE-05 Suite | `tests/crm-v3-dossier.test.mjs` | **5/5 PASS** |
| Cumulative Regression (13 suites: MF1 + MF2-FE-01..05) | `node --import ./tests/helpers/import-loader.mjs --test ...` | **109/109 PASS, 0 fail** |
| Typecheck | `npm run typecheck` (`tsc -b`) | **PASS (exit 0)** |
| Production Build | `npm run build` (`tsc -b && vite build`) | **PASS (exit 0, 4.13s)** |
| Targeted ESLint | `npx eslint --max-warnings 0` on 14 audited CRM/OPS `src/` files + `tests/crm-v3-dossier.test.mjs` | **PASS (exit 0, 0 warnings)** |

*Pre-existing baseline note (unchanged):* Untracked `CASMS_WebAdmin/tests/program-supply.test.mjs` still has a pre-existing broken import (`programSupplyIssueTarget`), and untracked `playwright/asm*` scripts have pre-existing lint errors outside `src/`. Neither was modified or deleted.

---

## 17. Live E2E Status

- **Status:** `BLOCKED_ENVIRONMENT`
- **Probe Result:** `BE_8080=False`, `FE_5174=False`, `SEED_LOCAL=False`, `CRED_ENV=False`.
- No local Backend (`127.0.0.1:8080`), WebAdmin (`127.0.0.1:5174`), or demo credential manifest is available in this workspace environment. No mocked Live E2E claims were made.

---

## 18. Git Safety

- Branch `feat/mf2-fe-01-crm-v3-dispatch` preserved with all uncommitted MF1 and MF2-FE-01..04 changes intact.
- `CASMS_Backend` untouched (`0` modifications).
- No `git reset --hard`, `git clean`, commit, push, or merge executed.

---

## 19. Acceptance Matrix (AC01–AC20)

| ID | Criterion | Result | Evidence |
|---|---|---|---|
| AC01 | Không triển khai lại CRM Workspace | **PASS** | 0 `src/` edits; existing workspace preserved |
| AC02 | CRM nhận đúng kết quả `SHIP_REVIEWED` | **PASS** | `CrmCoordination`, `CrmV3Preparation`, `CrmV3Progress` |
| AC03 | Chi phí và economics đúng contract | **PASS** | `crm-v3-api.ts`, `CrmEconomics.tsx`, `crm-v3-dossier.test.mjs` |
| AC04 | Không cộng trùng chi phí hoặc currency | **PASS** | `CrmV3SupplySummary.tsx` + source contract test |
| AC05 | Cabin proposal đúng đơn vị và revision | **PASS** | `CrmCabinRateProposals.tsx` + `CabinRateProposalController.java` |
| AC06 | `CABIN_ONLY` đúng nghiệp vụ | **PASS** | `crm-commercial-scope.ts`, `plan-evidence.ts`, `crm-v3-dossier.test.mjs` |
| AC07 | Fare scope (`WHOLE_CRUISE`) đúng nghiệp vụ | **PASS** | `crm-commercial-scope.ts`, `CrmDossierSummary.tsx`, tests |
| AC08 | Quy định đúng phiên bản (`If-Match`) | **PASS** | `CrmRegulationDocuments.tsx`, `crmV3Api.saveRegulations` |
| AC09 | Dossier readiness không bị bypass | **PASS** | `CruisePlanReview.tsx` (`submissionBlocked`, `dossierValid`) |
| AC10 | Submission revision/fingerprint đúng | **PASS** | `mainflowApi.action` sends `expectedRevision` & `fingerprint` |
| AC11 | Không tạo staffing transition trùng | **PASS** | Verified atomic BE `confirmForPlanSubmission`; no FE staffing transition call |
| AC12 | Mutation recovery an toàn | **PASS** | `evaluateDecisionEvidence` + `sessionStorage` intent + `reconcile()` |
| AC13 | Snapshot đúng dữ liệu Backend | **PASS** | `PlanSnapshot.tsx`, `plan-evidence.ts`, `OpsV3ProgramPrices.tsx` |
| AC14 | Snapshot cũ không bị regression | **PASS** | Legacy snapshot without `roomRatesV3` verified PASS in tests |
| AC15 | OPS nhận đúng hồ sơ | **PASS** | `OpsV3ReviewSummary.tsx` & `mainflowApi.queue/get` verified |
| AC16 | Không triển khai OPS approval | **PASS** | 0 changes to OPS approval / open sale flows |
| AC17 | Bảo toàn MF1 và MF2-FE-01..04 | **PASS** | 109/109 cumulative regression PASS |
| AC18 | Không sửa Backend/database/RBAC | **PASS** | `CASMS_Backend` clean against `91cbb3af` |
| AC19 | Typecheck/build PASS | **PASS** | `tsc -b`, `vite build`, targeted `eslint` all exit 0 |
| AC20 | Live E2E evidence hoặc blocker chính xác | **PASS (BLOCKED_ENVIRONMENT)** | Local BE/FE/credentials absent; documented honestly |

---

## 20. Readiness for MF2-FE-06

- **Source & Contract Readiness:** **READY** for **MF2-FE-06** (OPS Approval, Readiness Confirmation & Open Sale Acceptance).
- **Live E2E Gate:** Requires running local Backend (`127.0.0.1:8080`), WebAdmin (`127.0.0.1:5174`), and seeded V3 `SHIP_REVIEWED` fixtures with demo credentials to execute the end-to-end CRM -> OPS walkthrough.
