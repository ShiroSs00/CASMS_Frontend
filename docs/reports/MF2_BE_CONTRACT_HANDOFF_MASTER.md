# CASMS — MF2 Backend Contract Handoff Master
## Consolidated V3 Contract Blockers & Non-Blocking Limitations

**Date:** 2026-12-06  
**FE Baseline:** `a15efede514d19629b588d0c1c80cff015593323` (`feat/mf2-fe-01-crm-v3-dispatch`)  
**BE Baseline:** `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` (`main`)  
**Purpose:** Single canonical Backend handoff register consolidating `BE-MF2-01` through `BE-MF2-08` and 2 non-blocking limitations discovered across `MF2-FE-01`..`MF2-FE-06`. This document is a contract specification for the Backend team; FE must **not** work around missing contracts by widening global `USER_READ`, `SUPPLIER_READ`, `CRUISE_READ`, or `HR` permissions.

---

## 1. Consolidated Blocker Register (`BE-MF2-01`..`BE-MF2-08`)

### BE-MF2-01 — CRM Manager Candidate Source (P0)
1. **Business Requirement:** Assigned CRM Coordinator must select 3 distinct managers (`financeOfficerId`, `shipManagerId`, `operationsManagerId`) before dispatching a V3 staffing request.
2. **Existing BE Source:** `StaffingWorkflowController.java` / `CruiseStaffController.java` (`GET /cruise/{cruiseId}/staff/options` requires `CRUISE_STAFF_ASSIGN`, which `CRUISE_MANAGER` does not hold).
3. **Authorization Hiện Hành:** `CRUISE_MANAGER` has `CRUISE_PREPARATION_SUBMIT` / `CRUISE_READ` on assigned cruises, **not** `CRUISE_STAFF_ASSIGN` or global `USER_READ`.
4. **Missing Contract:** Scoped read endpoint returning eligible candidates grouped by V3 role (`FINANCE_OFFICER`, `SHIP_MANAGER`, `OPERATIONS_MANAGER`) for a specific `cruiseId` assigned to the calling CRM coordinator.
5. **Required Response Fields:** `{ financeOfficers: [{ userId, fullName, employeeCode, active }], shipManagers: [...], operationsManagers: [...] }` (active accounts only, no PII/secrets).
6. **Actor / Assigned-Cruise Scope:** `CRUISE_MANAGER` + `CRUISE_PREPARATION_SUBMIT` + assigned coordinator for `cruiseId`.
7. **Expected FE Consumer:** `CrmV3Preparation.tsx` (`staffing-api.ts` + `validateV3ManagerSelection()`).
8. **Backend AC:** Returns 200 with eligible active candidates for assigned CRM; returns 403 for unassigned CRM or other roles; excludes inactive/ineligible users.
9. **Frontend AC:** `MF2-FE-01-R1` binds dropdowns to this endpoint, enforces `validateV3ManagerSelection()`, and removes blocked-candidate notice.
10. **Dependency:** None (blocks `MF2-FE-01-R1` and full V3 E2E from draft).
11. **Priority:** **P0 — Critical Path**
12. **Reopen Condition:** BE deploys endpoint on `main` with automated security/scope tests.

---

### BE-MF2-02 — Assigned Managers Readback for CRM (P1)
1. **Business Requirement:** After V3 dispatch, CRM Coordinator must view which Finance Officer, Ship Manager, and Operations Manager were assigned to the cruise.
2. **Existing BE Source:** `StaffingWorkflowService.java` (`GET /cruises/{cruiseId}/staffing-requests` returns status/revision/departmentProgress, not resolved V3 manager identities).
3. **Authorization Hiện Hành:** `CRUISE_MANAGER` + `CRUISE_PREPARATION_READ` (assigned cruise).
4. **Missing Contract:** Include resolved `assignedManagers` summary (`financeOfficer`, `shipManager`, `operationsManager`: `{ userId, fullName }`) in `GET /cruises/{cruiseId}/staffing-requests` (or dedicated scoped readback).
5. **Required Response Fields:** `{ financeOfficer: { userId, fullName } | null, shipManager: { userId, fullName } | null, operationsManager: { userId, fullName } | null }`.
6. **Actor / Assigned-Cruise Scope:** Assigned `CRUISE_MANAGER` (and assigned `OPERATIONS_MANAGER` during review).
7. **Expected FE Consumer:** `CrmV3Preparation.tsx`, `CrmV3Progress.tsx`, `CrmDossierSummary.tsx`.
8. **Backend AC:** Returns exact assigned manager records matching `AssignedCruiseManagers`; 403 outside assigned scope.
9. **Frontend AC:** Displays verified manager names without falling back to `GET /cruise/{cruiseId}/staff` or global user lists.
10. **Dependency:** Paired with `BE-MF2-01`.
11. **Priority:** **P1 — High**
12. **Reopen Condition:** BE includes `assignedManagers` in V3 staffing readback.

---

### BE-MF2-03 — External Workforce Read Sources (P1)
1. **Business Requirement:** CRM Coordinator (when assigning external `CAPTAIN`, `SHIP_CREW`, `HOUSEKEEPING` via `POST /cruise-plans/{cruiseId}/supplier-workforce`) and OPS Reviewer (when verifying readiness) need scoped readback of eligible external roster options and current cruise workforce assignments.
2. **Existing BE Source:** `CruiseSupplierWorkforceController.java` exposes `POST` and `DELETE /cruise-plans/{cruiseId}/supplier-workforce` only; `GET /suppliers/{id}/workforce` is restricted to OPS `SUPPLIER_READ`.
3. **Authorization Hiện Hành:** CRM lacks `SUPPLIER_READ`; OPS lacks a cruise-scoped workforce summary in dossier review.
4. **Missing Contract:**
   - CRM-scoped `GET /cruise-plans/{cruiseId}/supplier-workforce/options` (eligible active offerings + valid credentialed roster members).
   - Scoped `GET /cruise-plans/{cruiseId}/supplier-workforce` (current cruise assignments) for **assigned CRM** and **assigned OPS** (distinct authorization checks per role; do not assume one role's readback automatically grants the other).
5. **Required Response Fields:** `assignmentId`, `offeringId`, `supplierName`, `duty` (`CAPTAIN`|`SHIP_CREW`|`HOUSEKEEPING`), `status`, `members: [{ memberId, memberCode, fullName, positionCode, credentialValidUntil }]`.
6. **Actor / Assigned-Cruise Scope:** Assigned `CRUISE_MANAGER` (`CRUISE_PREPARATION_SUBMIT`/`READ`) and assigned `OPERATIONS_MANAGER` (`CRUISE_READ` during review/readiness).
7. **Expected FE Consumer:** `CrmCruiseWorkspace.tsx`, `OpsV3ReviewSummary.tsx`.
8. **Backend AC:** Returns only contract-eligible members and cruise-scoped assignments; enforces 403 cross-cruise/unassigned.
9. **Frontend AC:** Enables CRM external crew selection and OPS workforce verification without widening `SUPPLIER_READ`.
10. **Dependency:** Required before live V3 readiness can pass workforce checks via UI.
11. **Priority:** **P1 — High**
12. **Reopen Condition:** BE deploys both options and assignment readback with per-role scope checks.

---

### BE-MF2-04 — Finance Assigned Insurance Inbox (P0)
1. **Business Requirement:** Finance Officer needs an inbox listing V3 cruises assigned to them in `PENDING_FINANCE` (and returned via `SHIP_RETURN_FINANCE`) so they can navigate to the insurance confirmation workspace.
2. **Existing BE Source:** `GET /cruise-work/inbox` does not emit Finance V3 insurance work items; Finance has no route to discover assigned `cruiseId`s.
3. **Authorization Hiện Hành:** `FINANCE_OFFICER` does not have global `CRUISE_READ`.
4. **Missing Contract:** Finance-scoped inbox endpoint (e.g., `GET /cruise-plans/insurance/inbox` or `FINANCE` group in `GET /cruise-work/inbox`).
5. **Required Response Fields:** `cruiseId`, `cruiseCode`, `cruiseName`, `departureDatetime`, `returnDatetime`, `staffingStatus`, `returnReason`, `insuranceCurrent`, `programFingerprint`, `revision`.
6. **Actor / Assigned-Cruise Scope:** `FINANCE_OFFICER` assigned to that cruise's V3 staffing request only.
7. **Expected FE Consumer:** Finance Insurance Inbox & Workspace (`MF2-FE-03-R1`).
8. **Backend AC:** Returns only cruises where caller is the assigned `financeOfficerId`; excludes unassigned cruises.
9. **Frontend AC:** `MF2-FE-03-R1` wires Finance navigation & inbox without adding dead routes before BE delivery.
10. **Dependency:** Blocks `MF2-FE-03-R1` and Finance E2E.
11. **Priority:** **P0 — Critical Path**
12. **Reopen Condition:** BE deploys Finance assigned inbox endpoint.

---

### BE-MF2-05 — Eligible Insurance Suppliers Source for Finance (P0)
1. **Business Requirement:** Finance Officer must select a verified, active insurance supplier (`supplierId`) when submitting `PUT /cruise-plans/{cruiseId}/insurance/baseline`.
2. **Existing BE Source:** `GET /suppliers` and `GET /suppliers/classifications` require `SUPPLIER_READ` (not granted to `FINANCE_OFFICER`).
3. **Authorization Hiện Hành:** `FINANCE_OFFICER` has no `SUPPLIER_READ`.
4. **Missing Contract:** Cruise-scoped `GET /cruise-plans/{cruiseId}/insurance/suppliers` returning active, verified suppliers with insurance capability valid for the cruise period.
5. **Required Response Fields:** `[{ supplierId, supplierName, verificationStatus, status }]`.
6. **Actor / Assigned-Cruise Scope:** Assigned `FINANCE_OFFICER` for `cruiseId`.
7. **Expected FE Consumer:** Finance Insurance Workspace (`MF2-FE-03-R1`).
8. **Backend AC:** Filters strictly to eligible insurance suppliers; 403 for unassigned Finance Officer or other roles.
9. **Frontend AC:** Populates supplier selector using verified BE IDs; never exposes free-text UUID input.
10. **Dependency:** Blocks `MF2-FE-03-R1`.
11. **Priority:** **P0 — Critical Path**
12. **Reopen Condition:** BE deploys scoped insurance suppliers endpoint.

---

### BE-MF2-06 — Insurance Detail Readback (P1 — Separate Role Scopes)
1. **Business Requirement:**
   - **Finance Officer** needs full baseline policy details after save/reload and when returned by Ship Manager (`SHIP_RETURN_FINANCE`).
   - **CRM Coordinator** and **OPS Reviewer** need read-only insurance summary/evidence during dossier reconciliation and approval review.
2. **Existing BE Source:** `GET /cruise-plans/{cruiseId}/insurance` returns metadata only (`programFingerprint`, `selectionId`, `current`, `revision`) and is restricted to assigned `FINANCE_OFFICER`.
3. **Authorization Hiện Hành:** CRM and OPS receive 403 on `GET /cruise-plans/{cruiseId}/insurance`.
4. **Missing Contract:**
   - Extend `GET /cruise-plans/{cruiseId}/insurance` (Finance) with saved policy detail (`supplierId`, `supplierName`, `riskLevel`, `assessmentNote`, `premiumPerPersonDayVnd`, `sumInsuredVnd`, `validFrom`, `validTo`, `policyReference`, `coverageTerms`, `exclusions`, `confirmedAt`, `confirmedBy`).
   - Provide **separate role-scoped read authorization** for assigned `CRUISE_MANAGER` and assigned `OPERATIONS_MANAGER` (read-only summary/evidence — do **not** assume Finance readback automatically opens CRM/OPS access).
5. **Required Response Fields:** All baseline policy fields + `current`, `programFingerprint`, `revision`, `confirmedAt`.
6. **Actor / Assigned-Cruise Scope:** Separate checks: (a) assigned `FINANCE_OFFICER`, (b) assigned `CRUISE_MANAGER`, (c) assigned `OPERATIONS_MANAGER`.
7. **Expected FE Consumer:** `insurance-api.ts` (Finance), `CrmDossierSummary.tsx` (CRM), `OpsV3ReviewSummary.tsx` (OPS).
8. **Backend AC:** Finance reads/edits full detail; CRM/OPS read-only on assigned cruises; 403 outside scope.
9. **Frontend AC:** `insurance-contract.ts` displays real policy detail instead of metadata-only placeholder; CRM/OPS show verified insurance evidence.
10. **Dependency:** Required for honest reload/edit in `MF2-FE-03-R1` and full cross-role visibility.
11. **Priority:** **P1 — High**
12. **Reopen Condition:** BE extends readback DTO and defines explicit CRM/OPS read authorization.

---

### BE-MF2-07 — Finance Program Context Read (P1)
1. **Business Requirement:** Finance Officer must review cruise dates, ship, itinerary, activities, shore excursions, and services to assess risk level (`LOW`/`MEDIUM`/`HIGH`) and verify coverage window (`validFrom`..`validTo`) before confirming insurance.
2. **Existing BE Source:** `GET /cruise-work/{cruiseId}/program-context` and `GET /cruise-plans/{cruiseId}/*` do not grant read access to `FINANCE_OFFICER`.
3. **Authorization Hiện Hành:** `FINANCE_OFFICER` cannot read cruise schedule/program context.
4. **Missing Contract:** Finance-scoped read-only program/schedule context endpoint (e.g., `GET /cruise-plans/{cruiseId}/insurance/context`).
5. **Required Response Fields:** `cruiseId`, `cruiseCode`, `cruiseName`, `shipName`, `departureDatetime`, `returnDatetime`, `plannedScope`, `expectedPassengerCount`, `programSummary` (activities, excursions, services counts/items).
6. **Actor / Assigned-Cruise Scope:** Assigned `FINANCE_OFFICER` for `cruiseId` only.
7. **Expected FE Consumer:** Finance Insurance Workspace (`MF2-FE-03-R1`).
8. **Backend AC:** Returns exact schedule bounds used to validate `validFrom`/`validTo`; 403 outside assigned scope.
9. **Frontend AC:** Feeds `validateCoveragePeriod()` with verified cruise `departureDatetime`/`returnDatetime`.
10. **Dependency:** Blocks `MF2-FE-03-R1`.
11. **Priority:** **P1 — High**
12. **Reopen Condition:** BE deploys Finance program context endpoint.

---

### BE-MF2-08 — Structured Notification Target (`cruiseId` / `actionType`) (P2)
1. **Business Requirement:** Notifications sent to Finance, Ship Manager, CRM, and OPS must allow safe deterministic navigation to the exact cruise workflow step.
2. **Existing BE Source:** `NotificationController.java` returns text-only `title`/`message` without structured `cruiseId` or `targetRoute`/`actionType`.
3. **Authorization Hiện Hành:** Authenticated user's own notifications.
4. **Missing Contract:** Add optional structured metadata (`cruiseId`, `entityType`, `entityId`, `workflowStage`) to notification DTO.
5. **Required Response Fields:** `cruiseId?: UUID`, `workflowStage?: string`.
6. **Actor / Assigned-Cruise Scope:** Notification recipient only.
7. **Expected FE Consumer:** Notification bell & deep-link router (never fabricates deep links from text regex).
8. **Backend AC:** Populates `cruiseId` on all V3 staffing/plan/insurance notifications.
9. **Frontend AC:** Routes directly to assigned workspace when `cruiseId` is present; falls back safely when absent.
10. **Dependency:** Non-blocking for API execution if `BE-MF2-04` inbox exists; improves cross-role UX.
11. **Priority:** **P2 — Medium**
12. **Reopen Condition:** BE adds structured target fields to notification response.

---

## 2. Non-Blocking Limitations (Informational — No Extra FE Readiness Gate)

| ID | Limitation | Current BE Behavior | Current FE Handling | Impact |
|---|---|---|---|---|
| **LIM-MF2-01** | Service sale price current readback | `PUT /cruise-plans/{cruiseId}/service-schedules/{id}/sale-price` saves override; OPS reads frozen `submittedSnapshot.programSalePricesV3`, while current draft readback is not surfaced on all read endpoints. | `OpsV3ProgramPrices.tsx` renders `submittedSnapshot.programSalePricesV3` when present and handles legacy snapshots cleanly. | Non-blocking for submission/approval; limits live draft comparison only. |
| **LIM-MF2-02** | Supply costs not integrated into `economics-forecast` | `GET /cruises/{cruiseId}/preparation/supply-costs` computes `ALL_IN` / `DIRECT_NON_LABOR` totals separately from `CruiseCostLine` used by `economics-forecast`. | `CrmV3SupplySummary.tsx` & `CrmEconomics.tsx` display explicit Vietnamese disclaimers and never merge currencies or add supply costs client-side. | Non-blocking; avoids misleading profit figures. |
