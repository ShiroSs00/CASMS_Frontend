# WF-SIMPLIFY frontend implementation checkpoint

## Outcome

WF-S06–S08 source follows this branch's backend manifest, based on frontend 96610525. It is not approved against the newer backend main ACTIVE lifecycle. Latest frontend main 9c7cf810 changes DayPane/Planning CSS outside this campaign; no blind merge performed.

## Changes

- Existing requirement form has Lưu bản nháp and Lưu và áp dụng. Exactly one mutation carries the intent; no client save→approve chain. Canonical detail readback verifies the resulting revision/status. Lost-response mutations lock resubmission pending reconciliation.
- Search and filters for ship/type, scope and date-aware lifecycle; explicit pending/effective/expired labels. Unknown status remains unknown. Approved rows offer successor creation, retain retire and historical read, and expose linked predecessor/successor navigation. Form groups application scope, minimum demand, operating conditions and validity; server blockers map to relevant fields.
- Existing HR StaffingInboxPage restored rather than introducing a parallel workflow. Routes, permissions and sidebar expose /hr/staffing; reads use the actual backend inbox/work-plan. Internal windows show required/assigned/missing counts, dates, tasks, identities and candidate conflict/qualification status. Filters cover unassigned/partial/full, date and task kind. Mutations obey allowedActions and canonical readback. No separate HR approval button added.
- Supplier picker and current whole-plan approval flows retained. Readiness reasons map to distinct Vietnamese messages. Progress identifies internal assignment alongside dossier completion in SHIP_REVIEWED. Internal/supplier totals and ECO-R2 calculations are not merged.
- Dossier consumers use businessVersion when available and label old revision as update evidence, preserving historical readability.

## Production files

- `CASMS_WebAdmin/src/app/router.tsx`
- `CASMS_WebAdmin/src/features/cruises/api/supplier-workforce-api.ts`
- `CASMS_WebAdmin/src/features/cruises/components/CrmDossierWorkforce.tsx`
- `CASMS_WebAdmin/src/features/cruises/components/CrmWorkforceWorkspace.tsx`
- `CASMS_WebAdmin/src/features/cruises/model/crm-v3-workflow.ts`
- `CASMS_WebAdmin/src/features/cruises/model/supplier-workforce.ts`
- `CASMS_WebAdmin/src/features/cruises/model/v3-dossier-snapshot.ts`
- `CASMS_WebAdmin/src/features/cruises/staffing/StaffingInboxPage.tsx`
- `CASMS_WebAdmin/src/features/cruises/staffing/staffing-api.ts`
- `CASMS_WebAdmin/src/features/suppliers/operations/api/workforce-requirement-api.ts`
- `CASMS_WebAdmin/src/features/suppliers/operations/pages/WorkforceRequirementsPage.tsx`
- `CASMS_WebAdmin/src/shared/api/business-errors.ts`
- `CASMS_WebAdmin/src/shared/auth/api-permissions.json`
- `CASMS_WebAdmin/src/shared/lib/workforce-roles.ts`
- `CASMS_WebAdmin/src/shared/routing/workspace-registry.ts`
- `CASMS_WebAdmin/src/shared/ui/admin-shell/admin-navigation.ts`

## Verification

Typecheck and production build pass. Targeted ESLint passes. Focused new/workforce/supplier/economics tests: 21/21 pass. Full targeted suite: 29/32 pass; the same three failures reproduce against an untouched git archive of 96610525 (baseline evidence retained). They assert old source strings in crm-v3-dispatch.test.mjs and crm-v3-dossier.test.mjs; no tests deleted or disabled.

Browser fixture: 2/2 pass, actual login, single save/apply mutation with readback, HR window assignment with readback and no redundant approval. Baseline fixture screenshots also captured. Screens inspected at 1440 and 390 widths. This is isolated mocked API browser verification, NOT live end-to-end approval or database verification. Shared mobile shell needs a settled viewport/reload before capture; animation/transitional screenshots were replaced with settled captures.

Screenshot artifacts: CASMS_WebAdmin/artifacts/wf-simplify/before and after. Retained focused Playwright source/config and unit tests make the evidence reproducible. No Booking or Mobile source changes authored by this campaign; pre-existing booking changes remain uncommitted separately.

## Remaining gates

Reconcile backend origin/main ACTIVE lifecycle and new workflow changes, migrate isolated PostgreSQL, perform all 16 real-role scenarios, verify supplier/insurance/area/POS/ready/open-sale regression and only then integrate. Source build and fixture tests do not satisfy these gates.
