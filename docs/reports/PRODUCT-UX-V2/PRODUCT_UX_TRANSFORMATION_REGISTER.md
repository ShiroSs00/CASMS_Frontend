# CASMS Product UX Transformation Register

## R01 — current integration checkpoint (2026-12-10, Asia/Saigon)

**PARTIAL — active implementation and bounded fixture acceptance. Project-wide completion is not declared.** This section supersedes the older V2 checkout and regression statements below.

Integration: existing `.worktrees/mf02-admin-public-booking-20261104`, branch `codex/product-ux-v2-r01`, based on latest verified `origin/main` **2e6ff34985017c59ee88f2f79f66de1cc00bdbae**. Main is an ancestor of HEAD. Reviewed fast-forward from c24e9019 to 2e6ff349 retained all 16 upstream paths and the task-only CSS delta. The exact targeted CSS stash is retained as a recovery checkpoint; see `reconciliation-r01/main-refresh-2e6ff349.json`. No new worktree, commit, push or deployment. The dirty root remains on `feat/mf3-fe-01-v3-cabin-selection` at dc26dab7. All 34 protected pre-existing source hashes and the original twelve UX file hashes remain unchanged there.

The exact recoverable A/B/C checkpoint is `reports/product-ux-v2/reconciliation-r01/` in the root checkout: manifest, task-only patch, original/modified/main/candidate trees, source hashes and test dependencies. All twelve improvements were reconciled against current main. Manual conflict reconciliation retained newer supplier eligibility, canonical unit options, mutation uncertainty/readback and source-picker port behavior. Backend remains read-only.

### New R01 outcomes and evidence

| Area | Verified outcome | Evidence scope |
|---|---|---|
| Five regression failures | 16/16 current ship/navigation tests pass. Four obsolete expectation groups updated using current registry/router/work-policy. After the second main refresh, the workforce empty-state expectation follows the new actionable text while retaining all exclusions for unavailable teams. One real defect: `/admin/ships/new` incorrectly matched generic `:shipId`; it now reaches existing authorized legacy redirect handling. ADMIN is denied, SHIP_MANAGER redirects to canonical provision route. | `r01/after-navigation.json`, four actual AdminGuard cases; no permission expansion. |
| Planner | Compact day selector and optional full day list follow actual workspace width. At 390px editor begins y=661 instead of 972.6875; at 1024px y=516.5 instead of about 968. Selected day, overview, saved draft, failed-save retention/retry remain accessible. | Eight widths in `after-planner.json`; desktop/mobile `planner-tasks.json`: locate trip, choose canonical port, edit departure window and retain day time `08:00:30.5`. In-memory gateway only. Departure creation remains separately pending. |
| Departure creation | At 1024px the sticky source preview intercepted ship selection. Corrected named grid areas and container-width stacking restore click access; form and DOM order agree. At 390px first field moves y=1229.5→362.5. Explicit focus jumps open source review and return to form. Preview facts stack within narrow rail. | Eight widths in `after-departure.json`: select published source, enter VN date/time, preview, search `ha long`, choose ship/capacity, canonical source/revision/port/ship/instant payload; intercepted 422 retains draft. Eight additional cases in `departure-readback.json` verify successful synthetic creation, one idempotency key/request, navigation to actual CRM detail and authoritative saved ship readback; supplementary sources intentionally remain unavailable. Production creation is not accepted. Reviewer P2 narrow-fact wrapping resolved at all eight widths. |
| CRM | Missing workforce costs no longer appear to be a complete confirmed total; known/total assignment count is explicit. Zero is valid. Assignment/financial table identity columns stay readable within keyboard-scrollable table regions. | Eight widths in `after-crm.json`: partial versus zero and ineligible team exclusion. Four CRM/ASM decision workspace cases cover route-backed sections and failed reads, not successful dossier submission. |
| Supplier | Service, activity and excursion independently submit their canonical ID, omit unrelated source IDs, retain selected value under search and draft after rejected save, recover catalogue failure and distinguish empty. | 24 cases in `supplier.json`, three source kinds × eight widths. POST is intercepted and rejected; no production mutation. Stations/workforce/contracts/capability lifecycle remain pending. |
| Supplier stations | Area and POS selectors reuse CatalogPicker with search and retained selection, separate area/POS failures, retry and explicit verified-ID fallback. Existing POS enabled/SERVICE_READ filtering and historical selection retention remain. | Eight widths in `after-stations.json`: canonical areaId/terminalId/expectedRevision unchanged, intercepted PUT rejected and draft retained, independent POS failure does not disable valid area source, empty is distinct. A reproduced false success on missing/different readback is fixed: confirmation requires canonical ship/area/POS/station identity and a newer revision. Uncertain writes lock repeat PUT; explicit GET-only reconciliation restores confirmation. `station-readback.json` adds 40 cases: four outcomes × eight widths plus stale, duplicate, malformed and lost response × desktop/mobile. No physical POS move or production station write. Scoped finish review: SHIP. |
| WebBooking | Actual detail → party → fare/cabin → passengers → quote/review → fixture receipt. Missing-name focus, edit/back retention, terms required, exact single create and unknown-outcome send lock are tested. Removed duplicated step counter. Catalogue now renders safely during SSR without `matchMedia`. | Eight cases in `booking.json`, including 360px unknown create response. Historical fixture responses adapted to current VND contract without weakening product validation. No real contract acceptance or payment. |
| Booking lookup/contract | Mobile results now precede help/photo content in DOM and layout; desktop retains form/help columns and full-width result. Authoritative received/outstanding values retain decimal precision. Missing is not zero; paid Draft remains unconfirmed; wrong reference and invalid amounts fail closed. | Eight widths in `lookup.json`: guest reference/contact proof included, contract error/retry and isolated iframe verified. GET only; no contract acceptance, payment or owner impersonation. |
| ASM/OPS/Finance/Ship/HR/Admin | Seven actual entry workspaces individually checked at eight sizes for empty/error/retry, selected manual tabs and no document overflow. Existing usable layouts retained. | 56 cases in `workspaces.json`. These are entry-state checks, not staffing/approval/finance lifecycle acceptance. |
| Real viewer/BLE | Actual components show model failure → retry → no active model; arrow focus does not remount/activate; one BLE-anchor GET per case. ADMIN and SHIP_MANAGER at desktop/mobile. | Four cases in `ship-viewer.json`. Actual model asset/canvas and synchronization writes not accepted. |

### Regression classification

1. Booking navigation metadata: obsolete legacy paths; current approved paths are `/booking-agent/bookings`, `/cruises`, `/lookup` under that workspace.
2. Multi-role navigation: intentional active-workspace navigation; no flat union of unrelated workspaces. Tests now assert cross-workspace exclusion and fail-closed loading.
3. Ship status copy: obsolete terminology. Vietnamese approved copy uses “hoạt động”; original serverMessage and error codes remain asserted.
4. ShipType/physical ship split: current canonical split is preserved. The reserved legacy `/admin/ships/new` exception was a genuine route collision and is fixed.
5. Ship sidebar: obsolete `/admin/ships` expectation; Ship Manager uses `/ship-management/ships`; lack of SHIP_READ excludes it.

### Acceptance boundaries and next work

Current main registry has **159 canonical Admin routes**, not the historical 153: eight routes were added (Finance insurance inbox/detail; Operations supplier create/edit, three catalogue builder/detail routes, workforce requirements) and `/hr/staffing` plus `/hr/staffing/:cruiseId` were retired. The existing registry was reused. `routes.json` records 318 desktop/mobile admission/unavailable-source cases with no JavaScript exception or document overflow. This does not accept populated workflows. 35 route variants have no main h1 while their record is unavailable; those states remain a manual context-review item, not a fabricated PASS.

Accepted at fixture scope only: the specific tasks above. Source-reviewed: current CRM workspace navigation, economics/dossier snapshot separation, ASM task/readonly guards and supply provenance, HR canonical employee route, OPS state separation and Finance canonical readback. Source review alone does not accept successful workflow transitions.

Still pending: live persisted departure creation and assignment readback; populated ASM program/supply/package/handoff; employee assignment/work-window/qualification conflict flows where currently supported (current canonical HR has `/hr/employees`; no deleted staffing screen is recreated); actual ship canvas and area/POS/BLE lifecycle; full CRM submitted dossier, OPS approval/readiness/open-sale; insurance confirmation and ledger/reconciliation/settlement; live supplier station success/readback and workforce/contracts/capability lifecycle; authenticated booking contract acceptance, payment/pending/readback/My Bookings and populated tasks behind remaining routes. These are not silently marked accepted through shared components.

Public catalogue production GET timed out after 30 seconds on 2026-12-10; Live acceptance remains blocked by API reachability. A test-environment assigned record and actual model/device data are still needed for live validation. Isolated fixtures continue to cover independent work. Native Mobile and paused MF2/MF3 full lifecycle remain excluded.

### Exact R01 production files

- `CASMS_WebAdmin/src/features/cruises/components/CrmWorkforceWorkspace.module.css`
- `CASMS_WebAdmin/src/features/cruises/components/CrmWorkforceWorkspace.tsx`
- `CASMS_WebAdmin/src/features/cruises/components/Cruises.module.css`
- `CASMS_WebAdmin/src/features/cruises/pages/CruiseFormPage.tsx`
- `CASMS_WebAdmin/src/features/ship-deck-cabin/pages/ShipManagementPage.tsx`
- `CASMS_WebAdmin/src/features/suppliers/operations/components/SupplierOfferingsPanel.tsx`
- `CASMS_WebAdmin/src/features/suppliers/operations/components/SupplierStationsPanel.tsx`
- `CASMS_WebAdmin/src/features/trip-planning/Planning.module.css`
- `CASMS_WebAdmin/src/features/trip-planning/components/SourcePicker.tsx`
- `CASMS_WebAdmin/src/features/trip-planning/pages/TripSchedulePage.tsx`
- `CASMS_WebAdmin/src/shared/routing/workspace-registry.ts`
- `CASMS_WebAdmin/src/shared/ui/CatalogPicker.module.css`
- `CASMS_WebAdmin/src/shared/ui/CatalogPicker.tsx`
- `CASMS_WebAdmin/src/shared/ui/Tabs.module.css`
- `CASMS_WebAdmin/src/shared/ui/Tabs.tsx`
- `CASMS_WebBooking/src/features/booking/components/BookingFlowLayout.tsx`
- `CASMS_WebBooking/src/features/booking/components/BookingJourneyProgress.tsx`
- `CASMS_WebBooking/src/features/booking/components/BookingParty.module.css`
- `CASMS_WebBooking/src/features/booking/components/LiveBooking.module.css`
- `CASMS_WebBooking/src/features/booking/components/LiveCruiseCatalog.module.css`
- `CASMS_WebBooking/src/features/booking/components/LiveCruiseCatalog.tsx`
- `CASMS_WebBooking/src/features/booking/pages/RealBookingPages.tsx`
- `CASMS_WebBooking/src/shared/ui/Primitives.tsx`

R01 fixture iteration counts (not user research, unique routes or Production E2E): 190; details in `r01/checkpoint.json`.

## V2 historical snapshot — superseded checkout and validation state








Status: PARTIAL — first implementation batches verified with isolated browser fixtures; project-wide acceptance remains open.

Date: 2026-12-10 (Asia/Saigon). Backend read-only; native Mobile out of scope. No new worktree, reset, stash, merge, commit, push, deployment, or production mutation.

## Verified checkout and evidence

- Frontend HEAD: `dc26dab7c7a129e0bbd5de33e5708587eb595528`, branch `feat/mf3-fe-01-v3-cabin-selection`.
- Fetched frontend origin/main: `c24e9019c128aa4bcfdde52a59ce5cfdab9c6580`; common ancestor `a15efede514d19629b588d0c1c80cff015593323`. Checkout is divergent, with substantial pre-existing dirty booking work. Fetch did not integrate main. Accepted fixes on main are not certified as integrated into this checkout.
- Backend HEAD: `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf`; fetched origin/main `f8a46842bc59acef5be55504df3a0cea67877b9e`. No backend source edits.
- Actual registry: 153 canonical WebAdmin routes. Router source: 172 literal route declarations across both apps; these counts describe different sets and must not be added.
- Current canonical registry has 10 workspaces. Role labels below come from actual route definitions, not inferred personas. No separate Captain workspace was invented.
- Existing design-systems/ocevie contract and existing PUX reports reviewed. Required historical `docs/ux-redesign/` and named decision/framework files referenced by AGENTS are absent in this checkout. They were not fabricated.
- Impeccable context/detector unavailable: packaged engine could not create its external cache. Canonical design/token/code context read directly. Design database output was off-topic for the established enterprise world; existing OceVie authority retained.
- All generated screenshot/data evidence is local under `reports/product-ux-v2/`; API records are synthetic. The public local catalogue was also opened in Chrome, where real API availability failed. No Production E2E claim.

## Implemented task improvements

| ID | Route / role / job | Confirmed problem and root cause | Depth | Improved experience | Exact implementation | Test evidence / status |
|---|---|---|---|---|---|---|
| UXV2-01 | Shared Admin workspace sections; CRM, ASM, HR, OPS, Ship | Wrapped navigation consumes multiple rows; arrows immediately activate route-backed panels and requests. Navigation/interaction root. | L2/L3 | One scrollable section strip; clear selected surface; active section scrolls into view; arrows/Home/End move focus; Enter/Space activate. Explicit automatic mode remains supported. | `CASMS_WebAdmin/src/shared/ui/Tabs.tsx`, `Tabs.module.css` | Eight-width real-component fixture; selected tab, focus, activation and no document overflow pass. Per-consumer role regression remains PARTIAL. |
| UXV2-02 | `/admin/ships/:id`, `/ship-management/ships/:id`; Administrator / Ship Manager; inspect structure | Local structure tabs lacked shared keyboard/panel relationships; stale unauthorized sub query could leave unsupported content selected. Interaction/navigation root. | L3 | Reuses shared tabs; panel labels match; stale sub resolves to existing visible authorized section. Model viewer implementation untouched. | `CASMS_WebAdmin/src/features/ship-deck-cabin/pages/ShipManagementPage.tsx` | Real page fixtures, two roles × desktop/mobile; only GETs; stale model sub resolves to decks, Enter selects cabins. REDESIGNED — TASK ACCEPTANCE PASS (fixture scope). |
| UXV2-03 | `/cruises`; unauthenticated customer; find suitable sailing | On small screens filters and lookup consume first page before results; diacritic-free searches miss Vietnamese names; clearing filters discards sorting. Information order and interaction root. | L2/L3/L4 | Responsive filter disclosure; DOM order filters → results → lookup; desktop sidebar retained; 44px filter targets; accent-insensitive name/code/port/ship search; reset preserves sort and unrelated params. | `CASMS_WebBooking/src/features/booking/components/LiveCruiseCatalog.tsx`, `LiveCruiseCatalog.module.css` | Eight widths; find/filter/reset/history/no-match/503 retry; source-order assertion; 390px results move from y=1201.89 to y=670.5, a 531.39px reduction. `ha long`: 0→4 fixture matches. REDESIGNED — TASK ACCEPTANCE PASS (fixture scope). |
| UXV2-04 | Existing cabin-first booking stages; customer; understand current step and return | Two-row mobile stepper separates journey; disabled labels faded; current stage not explicitly summarized. Workflow communication root. | L2/L3 | Four readable steps across mobile; explicit current-step summary; strong focus; existing paths, availability, locks and canonical completion conditions retained. | `CASMS_WebBooking/src/features/booking/components/BookingJourneyProgress.tsx`, `BookingParty.module.css` | Eight-width component captures; booking navigation/draft/payment contract tests 7/7. Full active booking journey and transactions untested. IMPLEMENTED — VISUAL ACCEPTANCE PENDING (full workflow). |
| UXV2-05 | Shared Booking forms; customer; identify and fill fields | Field label used wrapper ID even when input had an existing distinct ID. Semantic binding root. | L3 | Label connects to actual input; existing IDs preserved; hint/error references retained and aria-errormessage added, matching Admin behavior. | `CASMS_WebBooking/src/shared/ui/Primitives.tsx` | Before label.control=false, after true at eight widths. Individual consumer forms remain PARTIAL. |
| UXV2-06 | Supplier detail / source offerings; OPS and existing authorized consumers; select service/activity/excursion | Plain catalogue select has no search; failed or pending catalogue falls back to manual ID without retry. Interaction/recovery root. | L3 | Existing SourcePicker extracted once as shared CatalogPicker; original planner remains adapter; supplier catalogues get search, retained selection, initial loading, empty/error/retry and explicit manual fallback. Canonical submit handler preserved. | `CASMS_WebAdmin/src/shared/ui/CatalogPicker.tsx`, `CatalogPicker.module.css`; `src/features/trip-planning/components/SourcePicker.tsx`; `src/features/suppliers/operations/components/SupplierOfferingsPanel.tsx` | Eight-width supplier fixtures; selected canonical serviceId POST to isolated stub; rejected save preserves draft; 503 recovery and empty catalogue distinct. Activity/excursion role-specific integrations remain PARTIAL. |

## Shared-pattern adoption and component contract

- Tabs: use for sibling views, not workflow steps. Default manual activation; `activation="automatic"` only for suitable immediate panels. IDs `${id}-tab-${key}` / `${id}-panel-${key}`; preserve caller history and unsaved guards. 44px minimum, disabled/hover/focus/selected states. Horizontal scroll affects strip only.
- CatalogPicker: native select plus labelled local or server search, selected historical value retained under filtering, canonical IDs only. Existing planning layout selectors preserved by SourcePicker adapter. Loading, empty, no match, failure, retry and missing saved selection stay distinct. Manual ID fallback is supplier-specific recovery, not the normal selector.
- Field: visible label binds first native control, preserving explicit ID. Hint/error IDs use the wrapper namespace; error state is programmatic. This does not certify composite custom controls automatically.
- Filter disclosure: native details/summary, initially open on desktop and collapsed on mobile, with state reset when crossing the 901px breakpoint; saved URL filters remain active while collapsed. Source and visual reading order agree on mobile.
- Booking progress: navigation to existing stages only; no financial or booking rule changes and no artificial progress percentage.

## Exact changed product files

- `CASMS_WebAdmin/src/features/ship-deck-cabin/pages/ShipManagementPage.tsx`
- `CASMS_WebAdmin/src/features/suppliers/operations/components/SupplierOfferingsPanel.tsx`
- `CASMS_WebAdmin/src/features/trip-planning/components/SourcePicker.tsx`
- `CASMS_WebAdmin/src/shared/ui/Tabs.module.css`
- `CASMS_WebAdmin/src/shared/ui/Tabs.tsx`
- `CASMS_WebBooking/src/features/booking/components/BookingJourneyProgress.tsx`
- `CASMS_WebBooking/src/features/booking/components/BookingParty.module.css`
- `CASMS_WebBooking/src/features/booking/components/LiveCruiseCatalog.module.css`
- `CASMS_WebBooking/src/features/booking/components/LiveCruiseCatalog.tsx`
- `CASMS_WebBooking/src/shared/ui/Primitives.tsx`
- `CASMS_WebAdmin/src/shared/ui/CatalogPicker.tsx`
- `CASMS_WebAdmin/src/shared/ui/CatalogPicker.module.css`

## Affected shared consumers

### Tabs (23 consumers)

- `CASMS_WebAdmin/src/domain/cruise-package/DepartureCruisePackages.tsx`
- `CASMS_WebAdmin/src/domain/cruise-package/Workspace.tsx`
- `CASMS_WebAdmin/src/features/activities/pages/ActivityDetailPage.tsx`
- `CASMS_WebAdmin/src/features/activities/pages/ActivityListPage.tsx`
- `CASMS_WebAdmin/src/features/activities/pages/ProgramOperationsPage.tsx`
- `CASMS_WebAdmin/src/features/booking/pages/FinanceBookingsPage.tsx`
- `CASMS_WebAdmin/src/features/cruises/components/AsmCruiseWorkspace.tsx`
- `CASMS_WebAdmin/src/features/cruises/components/AsmPreparationInbox.tsx`
- `CASMS_WebAdmin/src/features/cruises/components/CrmCruiseWorkspace.tsx`
- `CASMS_WebAdmin/src/features/cruises/components/CruisePrograms.tsx`
- `CASMS_WebAdmin/src/features/cruises/components/DeparturePreparation.tsx`
- `CASMS_WebAdmin/src/features/cruises/components/OpsV3ReviewSummary.tsx`
- `CASMS_WebAdmin/src/features/cruises/pages/CruisePlanQueuePage.tsx`
- `CASMS_WebAdmin/src/features/cruises/staffing/HrStaffingDetail.tsx`
- `CASMS_WebAdmin/src/features/cruises/staffing/ShipOperationsDetail.tsx`
- `CASMS_WebAdmin/src/features/cruises/staffing/StaffingInboxPage.tsx`
- `CASMS_WebAdmin/src/features/service-packages/pages/CatalogDetailPage.tsx`
- `CASMS_WebAdmin/src/features/service-packages/pages/CatalogListPage.tsx`
- `CASMS_WebAdmin/src/features/ship-deck-cabin/pages/ShipManagementPage.tsx`
- `CASMS_WebAdmin/src/features/ship-deck-cabin/ship-types/Catalog.tsx`
- `CASMS_WebAdmin/src/features/ship-model-viewer/BleSetup.tsx`
- `CASMS_WebAdmin/src/features/shore-excursions/pages/ShoreExcursionPages.tsx`
- `CASMS_WebAdmin/src/features/tour-groups/pages/TourGroupPages.tsx`

### SourcePicker (2 consumers)

- `CASMS_WebAdmin/src/features/trip-planning/components/DayPane.tsx`
- `CASMS_WebAdmin/src/features/trip-planning/components/PlanDrawers.tsx`

### Field (19 consumers)

- `CASMS_WebBooking/src/features/account-activation/BookingAccountActivationPage.tsx`
- `CASMS_WebBooking/src/features/booking/components/BookingCabinChoices.tsx`
- `CASMS_WebBooking/src/features/booking/components/BookingPartyStep.tsx`
- `CASMS_WebBooking/src/features/booking/components/BookingShipModel.tsx`
- `CASMS_WebBooking/src/features/booking/components/BookingUI.tsx`
- `CASMS_WebBooking/src/features/booking/components/CruisePackageCabinSelection.tsx`
- `CASMS_WebBooking/src/features/booking/components/CustomerCancellation.tsx`
- `CASMS_WebBooking/src/features/booking/components/LiveBookingFields.tsx`
- `CASMS_WebBooking/src/features/booking/components/OnlineCheckinPanel.tsx`
- `CASMS_WebBooking/src/features/booking/components/PassengerServiceRequestsPanel.tsx`
- `CASMS_WebBooking/src/features/booking/components/PublicCruisePackages.tsx`
- `CASMS_WebBooking/src/features/booking/components/ServiceRescheduleDialog.tsx`
- `CASMS_WebBooking/src/features/booking/pages/MyBookingsPages.tsx`
- `CASMS_WebBooking/src/features/booking/pages/RealBookingCreatePage.tsx`
- `CASMS_WebBooking/src/features/booking/pages/RealBookingPages.tsx`
- `CASMS_WebBooking/src/features/customer-auth/CustomerLoginPage.tsx`
- `CASMS_WebBooking/src/features/home/components/HomeShowcase.tsx`
- `CASMS_WebBooking/src/features/ship-model-viewer/CustomerModelScene.tsx`
- `CASMS_WebBooking/src/features/ship-model-viewer/CustomerShipExplorer.tsx`

### BookingJourneyProgress (1 consumers)

- `CASMS_WebBooking/src/features/booking/components/BookingFlowLayout.tsx`

### SupplierOfferingsPanel (1 consumers)

- `CASMS_WebAdmin/src/features/suppliers/operations/pages/SupplierOperationsDetailPage.tsx`

## Route and role coverage

Every unverified route remains PARTIAL. Shared adoption is not per-screen acceptance. Primary task names below are navigation metadata and require walkthrough confirmation. Permission/action requirements are copied from the actual registry.

| Route | Workspace / allowed roles | Task / navigation context | Permission and action requirements | Status |
|---|---|---|---|---|
| `/admin` | admin / ADMIN | Tổng quan | `[]` | PARTIAL — task walkthrough pending |
| `/admin/system` | admin / ADMIN | Tài khoản và phân quyền | `[{"mode":"ANY","permissions":["USER_READ"]}]` | PARTIAL — task walkthrough pending |
| `/admin/ship-types` | admin / ADMIN | Loại tàu | `[{"mode":"ALL","permissions":[],"roles":["ADMIN"]}]` | PARTIAL — task walkthrough pending |
| `/admin/ship-types/new` | admin / ADMIN | Tạo loại tàu | `[{"mode":"ALL","permissions":["SHIP_CREATE","SHIP_MODEL_CREATE","SHIP_MODEL_READ"],"roles":["ADMIN"]}]` | PARTIAL — task walkthrough pending |
| `/admin/ship-types/:typeId/edit` | admin / ADMIN | Chỉnh sửa loại tàu | `[{"mode":"ALL","permissions":["SHIP_CREATE","SHIP_MODEL_CREATE","SHIP_MODEL_READ"],"roles":["ADMIN"]}]` | PARTIAL — task walkthrough pending |
| `/admin/ship-types/:typeId` | admin / ADMIN | Chi tiết loại tàu | `[{"mode":"ALL","permissions":[],"roles":["ADMIN"]}]` | PARTIAL — task walkthrough pending |
| `/admin/ship-import` | admin / ADMIN | Nhập hồ sơ tàu | `[{"mode":"ALL","permissions":["SHIP_CREATE","SHIP_MODEL_CREATE","SHIP_MODEL_READ"],"roles":["ADMIN"]}]` | PARTIAL — task walkthrough pending |
| `/admin/ships` | admin / ADMIN | Danh sách tàu | `[{"mode":"ANY","permissions":["SHIP_READ"]}]` | PARTIAL — task walkthrough pending |
| `/admin/ships/:shipId/edit` | admin / ADMIN | Chỉnh sửa tàu | `[{"mode":"ANY","permissions":["SHIP_UPDATE"]},{"mode":"ANY","permissions":["SHIP_READ"]}]` / SHIP_UPDATE | PARTIAL — task walkthrough pending |
| `/admin/ships/:shipId` | admin / ADMIN | Chi tiết tàu | `[{"mode":"ANY","permissions":["SHIP_READ"]}]` | REDESIGNED — TASK ACCEPTANCE PASS (fixture navigation only) |
| `/admin/ship-models` | admin / ADMIN | Mô hình 3D và thiết bị | `[{"mode":"ALL","permissions":["SHIP_READ","SHIP_MODEL_READ"]}]` | PARTIAL — task walkthrough pending |
| `/admin/fleet-dashboard` | admin / ADMIN | Tổng quan tàu | `[{"mode":"ANY","permissions":["SHIP_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management` | ship-management / SHIP_MANAGER | Quản lý tàu | `[]` | PARTIAL — task walkthrough pending |
| `/ship-management/ships` | ship-management / SHIP_MANAGER | Danh sách tàu | `[{"mode":"ANY","permissions":["SHIP_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/ships/new` | ship-management / SHIP_MANAGER | Tạo tàu mới | `[{"mode":"ALL","permissions":["SHIP_READ"],"roles":["SHIP_MANAGER"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/ships/:id/edit` | ship-management / SHIP_MANAGER | Chỉnh sửa tàu | `[{"mode":"ANY","permissions":["SHIP_UPDATE"]},{"mode":"ANY","permissions":["SHIP_READ"]}]` / SHIP_UPDATE | PARTIAL — task walkthrough pending |
| `/ship-management/ships/:shipId/regulations` | ship-management / SHIP_MANAGER | Quy định áp dụng | `[{"mode":"ANY","permissions":["SHIP_REGULATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/ships/:id` | ship-management / SHIP_MANAGER | Chi tiết tàu | `[{"mode":"ANY","permissions":["SHIP_READ"]}]` | REDESIGNED — TASK ACCEPTANCE PASS (fixture navigation only) |
| `/ship-management/ship-types/:typeId` | ship-management / SHIP_MANAGER | Chi tiết loại tàu | `[{"mode":"ALL","permissions":[],"roles":["SHIP_MANAGER"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/decks` | ship-management / SHIP_MANAGER | Boong | `[{"mode":"ANY","permissions":["DECK_READ","CABIN_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/decks/new` | ship-management / SHIP_MANAGER | Tạo boong | `[{"mode":"ANY","permissions":["DECK_CREATE"]}]` / DECK_CREATE | PARTIAL — task walkthrough pending |
| `/ship-management/decks/:id/edit` | ship-management / SHIP_MANAGER | Chỉnh sửa boong | `[{"mode":"ANY","permissions":["DECK_UPDATE"]},{"mode":"ANY","permissions":["DECK_READ","CABIN_READ"]}]` / DECK_UPDATE | PARTIAL — task walkthrough pending |
| `/ship-management/decks/:id` | ship-management / SHIP_MANAGER | Chi tiết boong | `[{"mode":"ANY","permissions":["DECK_READ","CABIN_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/cabins` | ship-management / SHIP_MANAGER | Cabin | `[{"mode":"ANY","permissions":["CABIN_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/cabins/new` | ship-management / SHIP_MANAGER | Tạo cabin | `[{"mode":"ANY","permissions":["CABIN_CREATE"]}]` / CABIN_CREATE | PARTIAL — task walkthrough pending |
| `/ship-management/cabins/:id/edit` | ship-management / SHIP_MANAGER | Chỉnh sửa cabin | `[{"mode":"ANY","permissions":["CABIN_UPDATE"]},{"mode":"ANY","permissions":["CABIN_READ"]}]` / CABIN_UPDATE | PARTIAL — task walkthrough pending |
| `/ship-management/cabins/:id` | ship-management / SHIP_MANAGER | Chi tiết cabin | `[{"mode":"ANY","permissions":["CABIN_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/ship-models` | ship-management / SHIP_MANAGER | Thiết bị định vị | `[{"mode":"ALL","permissions":["SHIP_READ","SHIP_MODEL_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/fleet-dashboard` | ship-management / SHIP_MANAGER | Tổng quan tàu | `[{"mode":"ANY","permissions":["SHIP_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/preparation` | ship-management / SHIP_MANAGER | Xét duyệt tàu cho chuyến | `[{"mode":"ALL","permissions":["CRUISE_PREPARATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/preparation/:cruiseId` | ship-management / SHIP_MANAGER | Phương án chuyến | `[{"mode":"ALL","permissions":["CRUISE_PREPARATION_READ"]},{"mode":"ANY","permissions":["CRUISE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/service-locations` | ship-management / SHIP_MANAGER | Bố trí dịch vụ | `[{"mode":"ALL","permissions":["CRUISE_PREPARATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/ship-management/staffing-reviews` | ship-management / SHIP_MANAGER | Phương án phục vụ chuyến | `[{"mode":"ALL","permissions":["CRUISE_PREPARATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/cruise-management` | cruise-management / CRUISE_MANAGER | Quản lý lịch trình | `[]` | PARTIAL — task walkthrough pending |
| `/cruise-management/trips` | cruise-management / CRUISE_MANAGER | Khung chuyến | `[{"mode":"ALL","permissions":["TRIP_READ"]}]` | PARTIAL — task walkthrough pending |
| `/cruise-management/trips/new` | cruise-management / CRUISE_MANAGER | Tạo khung chuyến | `[{"mode":"ALL","permissions":["TRIP_READ","TRIP_CREATE"]}]` / TRIP_CREATE | PARTIAL — task walkthrough pending |
| `/cruise-management/trips/geography` | cruise-management / CRUISE_MANAGER | Phạm vi hành trình | `[{"mode":"ALL","permissions":["TRIP_READ"],"roles":["CRUISE_MANAGER"]}]` | PARTIAL — task walkthrough pending |
| `/cruise-management/trips/:tripId/info` | cruise-management / CRUISE_MANAGER | Thông tin khung chuyến | `[{"mode":"ALL","permissions":["TRIP_READ"]}]` | PARTIAL — task walkthrough pending |
| `/cruise-management/trips/:tripId/schedule` | cruise-management / CRUISE_MANAGER | Lịch trình mẫu | `[{"mode":"ALL","permissions":["TRIP_READ"]}]` | PARTIAL — task walkthrough pending |
| `/cruise-management/cruises` | cruise-management / CRUISE_MANAGER | Chuyến khởi hành | `[{"mode":"ANY","permissions":["CRUISE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/cruise-management/cruises/new` | cruise-management / CRUISE_MANAGER | Tạo chuyến khởi hành | `[{"mode":"ANY","permissions":["CRUISE_CREATE"]}]` / CRUISE_CREATE | PARTIAL — task walkthrough pending |
| `/cruise-management/cruises/:cruiseId/edit` | cruise-management / CRUISE_MANAGER | Chỉnh sửa chuyến | `[{"mode":"ANY","permissions":["CRUISE_UPDATE_DRAFT"]},{"mode":"ANY","permissions":["CRUISE_READ"]}]` / CRUISE_UPDATE_DRAFT | PARTIAL — task walkthrough pending |
| `/cruise-management/cruises/:cruiseId/regulations` | cruise-management / CRUISE_MANAGER | Quy định áp dụng | `[{"mode":"ANY","permissions":["CRUISE_REGULATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/cruise-management/cruises/:cruiseId` | cruise-management / CRUISE_MANAGER | Chi tiết chuyến | `[{"mode":"ANY","permissions":["CRUISE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/cruise-management/itinerary-history` | cruise-management / CRUISE_MANAGER | Lịch sử thay đổi | `[{"mode":"ANY","permissions":["ITINERARY_CHANGE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm` | asm / ACTIVITY_SERVICE_MANAGER | Quản lý hoạt động và dịch vụ | `[]` | PARTIAL — task walkthrough pending |
| `/asm/preparation` | asm / ACTIVITY_SERVICE_MANAGER | Chuẩn bị chuyến | `[{"mode":"ALL","permissions":["TOUR_PACKAGE_MANAGE"]}]` | PARTIAL — task walkthrough pending |
| `/asm/preparation/:cruiseId/program` | asm / ACTIVITY_SERVICE_MANAGER | Chương trình | `[{"mode":"ANY","permissions":["CRUISE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/preparation/:cruiseId/locations` | asm / ACTIVITY_SERVICE_MANAGER | Đề nghị bố trí | `[{"mode":"ANY","permissions":["CRUISE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/preparation/:cruiseId/packages` | asm / ACTIVITY_SERVICE_MANAGER | Gói và giá | `[{"mode":"ANY","permissions":["CRUISE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/preparation/:cruiseId/handoff` | asm / ACTIVITY_SERVICE_MANAGER | Bàn giao | `[{"mode":"ANY","permissions":["CRUISE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/preparation/:cruiseId` | asm / ACTIVITY_SERVICE_MANAGER | Chi tiết chuẩn bị chuyến | `[{"mode":"ANY","permissions":["CRUISE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/programs` | asm / ACTIVITY_SERVICE_MANAGER | Quản lý chương trình | `[{"mode":"ANY","permissions":["ACTIVITY_READ","EXCURSION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/programs/:cruiseId/activities/:activityId/edit` | asm / ACTIVITY_SERVICE_MANAGER | Chỉnh sửa hoạt động | `[{"mode":"ANY","permissions":["ACTIVITY_UPDATE"]},{"mode":"ANY","permissions":["ACTIVITY_READ"]}]` / ACTIVITY_UPDATE | PARTIAL — task walkthrough pending |
| `/asm/programs/:cruiseId/activities/:activityId` | asm / ACTIVITY_SERVICE_MANAGER | Hoạt động trên tàu | `[{"mode":"ANY","permissions":["ACTIVITY_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/programs/:cruiseId/excursions/:excursionId/groups/new` | asm / ACTIVITY_SERVICE_MANAGER | Tạo nhóm khách | `[{"mode":"ANY","permissions":["TOUR_GROUP_CREATE"]}]` / TOUR_GROUP_CREATE | PARTIAL — task walkthrough pending |
| `/asm/programs/:cruiseId/excursions/:excursionId/groups/:groupId/edit` | asm / ACTIVITY_SERVICE_MANAGER | Chỉnh sửa nhóm khách | `[{"mode":"ANY","permissions":["TOUR_GROUP_UPDATE"]},{"mode":"ANY","permissions":["TOUR_GROUP_READ"]}]` / TOUR_GROUP_UPDATE | PARTIAL — task walkthrough pending |
| `/asm/programs/:cruiseId/excursions/:excursionId/groups/:groupId` | asm / ACTIVITY_SERVICE_MANAGER | Nhóm khách | `[{"mode":"ANY","permissions":["TOUR_GROUP_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/programs/:cruiseId/excursions/:excursionId/groups` | asm / ACTIVITY_SERVICE_MANAGER | Nhóm khách | `[{"mode":"ANY","permissions":["TOUR_GROUP_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/programs/:cruiseId/excursions/:excursionId/edit` | asm / ACTIVITY_SERVICE_MANAGER | Chỉnh sửa tour trên bờ | `[{"mode":"ANY","permissions":["EXCURSION_UPDATE"]},{"mode":"ANY","permissions":["EXCURSION_READ"]}]` / EXCURSION_UPDATE | PARTIAL — task walkthrough pending |
| `/asm/programs/:cruiseId/excursions/:excursionId` | asm / ACTIVITY_SERVICE_MANAGER | Tour trên bờ | `[{"mode":"ANY","permissions":["EXCURSION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/programs/:cruiseId` | asm / ACTIVITY_SERVICE_MANAGER | Chương trình chuyến | `[{"mode":"ANY","permissions":["ACTIVITY_READ","EXCURSION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/services` | asm / ACTIVITY_SERVICE_MANAGER | Dịch vụ và mặt hàng | `[{"mode":"ANY","permissions":["SERVICE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/services/new` | asm / ACTIVITY_SERVICE_MANAGER | Tạo dịch vụ | `[{"mode":"ANY","permissions":["SERVICE_CREATE"]}]` / SERVICE_CREATE | PARTIAL — task walkthrough pending |
| `/asm/catalog/services/:id/edit` | asm / ACTIVITY_SERVICE_MANAGER | Chỉnh sửa dịch vụ | `[{"mode":"ANY","permissions":["SERVICE_UPDATE"]},{"mode":"ANY","permissions":["SERVICE_READ"]}]` / SERVICE_UPDATE | PARTIAL — task walkthrough pending |
| `/asm/catalog/services/:id` | asm / ACTIVITY_SERVICE_MANAGER | Chi tiết dịch vụ | `[{"mode":"ANY","permissions":["SERVICE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/products` | asm / ACTIVITY_SERVICE_MANAGER | Mặt hàng | `[{"mode":"ANY","permissions":["PRODUCT_MANAGE"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/products/new` | asm / ACTIVITY_SERVICE_MANAGER | Tạo mặt hàng | `[{"mode":"ANY","permissions":["PRODUCT_MANAGE"]}]` / PRODUCT_MANAGE | PARTIAL — task walkthrough pending |
| `/asm/catalog/products/:id/edit` | asm / ACTIVITY_SERVICE_MANAGER | Chỉnh sửa mặt hàng | `[{"mode":"ANY","permissions":["PRODUCT_MANAGE"]}]` / PRODUCT_MANAGE | PARTIAL — task walkthrough pending |
| `/asm/catalog/products/:id` | asm / ACTIVITY_SERVICE_MANAGER | Chi tiết mặt hàng | `[{"mode":"ANY","permissions":["PRODUCT_MANAGE"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/activities` | asm / ACTIVITY_SERVICE_MANAGER | Hoạt động và tour | `[{"mode":"ANY","permissions":["ACTIVITY_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/activities/new` | asm / ACTIVITY_SERVICE_MANAGER | Tạo hoạt động mẫu | `[{"mode":"ANY","permissions":["ACTIVITY_CREATE"]}]` / ACTIVITY_CREATE | PARTIAL — task walkthrough pending |
| `/asm/catalog/activities/:activityId/edit` | asm / ACTIVITY_SERVICE_MANAGER | Chỉnh sửa hoạt động | `[{"mode":"ANY","permissions":["ACTIVITY_UPDATE"]},{"mode":"ANY","permissions":["ACTIVITY_READ"]}]` / ACTIVITY_UPDATE | PARTIAL — task walkthrough pending |
| `/asm/catalog/activities/:activityId` | asm / ACTIVITY_SERVICE_MANAGER | Chi tiết hoạt động | `[{"mode":"ANY","permissions":["ACTIVITY_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/excursions` | asm / ACTIVITY_SERVICE_MANAGER | Tour trên bờ | `[{"mode":"ANY","permissions":["EXCURSION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/excursions/new` | asm / ACTIVITY_SERVICE_MANAGER | Tạo tour trên bờ | `[{"mode":"ANY","permissions":["EXCURSION_CREATE"]}]` / EXCURSION_CREATE | PARTIAL — task walkthrough pending |
| `/asm/catalog/excursions/:excursionId/edit` | asm / ACTIVITY_SERVICE_MANAGER | Chỉnh sửa tour trên bờ | `[{"mode":"ANY","permissions":["EXCURSION_UPDATE"]},{"mode":"ANY","permissions":["EXCURSION_READ"]}]` / EXCURSION_UPDATE | PARTIAL — task walkthrough pending |
| `/asm/catalog/excursions/:excursionId` | asm / ACTIVITY_SERVICE_MANAGER | Chi tiết tour trên bờ | `[{"mode":"ANY","permissions":["EXCURSION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/tour-groups` | asm / ACTIVITY_SERVICE_MANAGER | Nhóm khách | `[{"mode":"ANY","permissions":["TOUR_GROUP_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/tour-groups/new` | asm / ACTIVITY_SERVICE_MANAGER | Tạo nhóm khách | `[{"mode":"ANY","permissions":["TOUR_GROUP_CREATE"]}]` / TOUR_GROUP_CREATE | PARTIAL — task walkthrough pending |
| `/asm/catalog/tour-groups/:groupId/edit` | asm / ACTIVITY_SERVICE_MANAGER | Chỉnh sửa nhóm khách | `[{"mode":"ANY","permissions":["TOUR_GROUP_UPDATE"]},{"mode":"ANY","permissions":["TOUR_GROUP_READ"]}]` / TOUR_GROUP_UPDATE | PARTIAL — task walkthrough pending |
| `/asm/catalog/tour-groups/:groupId` | asm / ACTIVITY_SERVICE_MANAGER | Chi tiết nhóm khách | `[{"mode":"ANY","permissions":["TOUR_GROUP_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/service-packages` | asm / ACTIVITY_SERVICE_MANAGER | Gói dịch vụ bổ sung | `[{"mode":"ANY","permissions":["TOUR_PACKAGE_MANAGE","PACKAGE_COMPONENT_MANAGE"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/service-packages/new` | asm / ACTIVITY_SERVICE_MANAGER | Tạo gói dịch vụ | `[{"mode":"ANY","permissions":["TOUR_PACKAGE_MANAGE"]}]` / TOUR_PACKAGE_MANAGE | PARTIAL — task walkthrough pending |
| `/asm/catalog/service-packages/:id/edit` | asm / ACTIVITY_SERVICE_MANAGER | Chỉnh sửa gói dịch vụ | `[{"mode":"ANY","permissions":["TOUR_PACKAGE_MANAGE"]},{"mode":"ANY","permissions":["TOUR_PACKAGE_MANAGE","PACKAGE_COMPONENT_MANAGE"]}]` / TOUR_PACKAGE_MANAGE | PARTIAL — task walkthrough pending |
| `/asm/catalog/service-packages/:id` | asm / ACTIVITY_SERVICE_MANAGER | Chi tiết gói dịch vụ | `[{"mode":"ANY","permissions":["TOUR_PACKAGE_MANAGE","PACKAGE_COMPONENT_MANAGE"]}]` | PARTIAL — task walkthrough pending |
| `/asm/catalog/cruise-package-templates` | asm / ACTIVITY_SERVICE_MANAGER | Mẫu gói du thuyền | `[{"mode":"ALL","permissions":["TOUR_PACKAGE_MANAGE"]}]` | PARTIAL — task walkthrough pending |
| `/asm/suppliers` | asm / ACTIVITY_SERVICE_MANAGER | Nhà cung cấp | `[{"mode":"ANY","permissions":["SUPPLIER_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/suppliers/new` | asm / ACTIVITY_SERVICE_MANAGER | Tạo nhà cung cấp | `[{"mode":"ANY","permissions":["SUPPLIER_CREATE"]}]` / SUPPLIER_CREATE | PARTIAL — task walkthrough pending |
| `/asm/suppliers/:supplierId/edit` | asm / ACTIVITY_SERVICE_MANAGER | Chỉnh sửa nhà cung cấp | `[{"mode":"ANY","permissions":["SUPPLIER_UPDATE"]},{"mode":"ANY","permissions":["SUPPLIER_READ"]}]` / SUPPLIER_UPDATE | PARTIAL — task walkthrough pending |
| `/asm/suppliers/:supplierId` | asm / ACTIVITY_SERVICE_MANAGER | Chi tiết nhà cung cấp | `[{"mode":"ANY","permissions":["SUPPLIER_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/package-assignments` | asm / ACTIVITY_SERVICE_MANAGER | Phân bổ gói dịch vụ | `[{"mode":"ANY","permissions":["TOUR_PACKAGE_ASSIGN","BOOKING_READ"]}]` | PARTIAL — task walkthrough pending |
| `/asm/activity-registrations` | asm / ACTIVITY_SERVICE_MANAGER | Đăng ký và điểm danh | `[{"mode":"ANY","permissions":["ACTIVITY_ATTENDANCE","ACTIVITY_REGISTRATION"]}]` | PARTIAL — task walkthrough pending |
| `/hr` | hr / HR_MANAGER | Quản lý nhân sự | `[]` | PARTIAL — task walkthrough pending |
| `/hr/staffing` | hr / HR_MANAGER | Phân công nhân sự | `[{"mode":"ALL","permissions":["CRUISE_STAFF_ASSIGN"],"roles":["HR_MANAGER"]}]` | PARTIAL — task walkthrough pending |
| `/hr/staffing/:cruiseId` | hr / HR_MANAGER | Chi tiết phân công | `[{"mode":"ALL","permissions":["CRUISE_STAFF_ASSIGN"],"roles":["HR_MANAGER"]}]` | PARTIAL — task walkthrough pending |
| `/hr/employees` | hr / HR_MANAGER | Quản lý nhân viên | `[{"mode":"ANY","permissions":["USER_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations` | operations / OPERATIONS_MANAGER | Quản lý vận hành | `[]` | PARTIAL — task walkthrough pending |
| `/operations/reviews` | operations / OPERATIONS_MANAGER | Hồ sơ chuyến | `[{"mode":"ALL","permissions":["CRUISE_READ","ITINERARY_APPROVE"]}]` | PARTIAL — task walkthrough pending |
| `/operations/reviews/:cruiseId` | operations / OPERATIONS_MANAGER | Xét duyệt hồ sơ chuyến | `[{"mode":"ALL","permissions":["CRUISE_READ","ITINERARY_APPROVE"]}]` | PARTIAL — task walkthrough pending |
| `/operations/staffing-reviews` | operations / OPERATIONS_MANAGER | Duyệt nhân sự | `[{"mode":"ALL","permissions":["CRUISE_VALIDATE"],"roles":["OPERATIONS_MANAGER"]}]` | PARTIAL — task walkthrough pending |
| `/operations/cruises` | operations / OPERATIONS_MANAGER | Chuyến khởi hành | `[{"mode":"ANY","permissions":["CRUISE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/cruises/:cruiseId/regulations` | operations / OPERATIONS_MANAGER | Quy định áp dụng | `[{"mode":"ANY","permissions":["CRUISE_REGULATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/cruises/:cruiseId` | operations / OPERATIONS_MANAGER | Chi tiết chuyến | `[{"mode":"ALL","permissions":["CRUISE_READ","ITINERARY_APPROVE"]}]` | PARTIAL — task walkthrough pending |
| `/operations/issues` | operations / OPERATIONS_MANAGER | Sự cố vận hành | `[{"mode":"ANY","permissions":["OPERATIONAL_ISSUE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/issues/new` | operations / OPERATIONS_MANAGER | Ghi nhận sự cố | `[{"mode":"ANY","permissions":["OPERATIONAL_ISSUE_CREATE"]}]` / OPERATIONAL_ISSUE_CREATE | PARTIAL — task walkthrough pending |
| `/operations/issues/:issueId/edit` | operations / OPERATIONS_MANAGER | Chỉnh sửa sự cố | `[{"mode":"ANY","permissions":["OPERATIONAL_ISSUE_UPDATE"]},{"mode":"ANY","permissions":["OPERATIONAL_ISSUE_READ"]}]` / OPERATIONAL_ISSUE_UPDATE | PARTIAL — task walkthrough pending |
| `/operations/issues/:issueId` | operations / OPERATIONS_MANAGER | Chi tiết sự cố | `[{"mode":"ANY","permissions":["OPERATIONAL_ISSUE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/ports` | operations / OPERATIONS_MANAGER | Cảng ghé | `[{"mode":"ANY","permissions":["PORT_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/ports/new` | operations / OPERATIONS_MANAGER | Tạo cảng ghé | `[{"mode":"ALL","permissions":["PORT_CREATE"],"roles":["OPERATIONS_MANAGER"]}]` / PORT_CREATE | PARTIAL — task walkthrough pending |
| `/operations/ports/:portId/edit` | operations / OPERATIONS_MANAGER | Chỉnh sửa cảng ghé | `[{"mode":"ALL","permissions":["PORT_UPDATE"],"roles":["OPERATIONS_MANAGER"]},{"mode":"ANY","permissions":["PORT_READ"]}]` / PORT_UPDATE | PARTIAL — task walkthrough pending |
| `/operations/ports/:portId` | operations / OPERATIONS_MANAGER | Chi tiết cảng ghé | `[{"mode":"ANY","permissions":["PORT_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/destinations` | operations / OPERATIONS_MANAGER | Điểm đến | `[{"mode":"ANY","permissions":["DESTINATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/destinations/new` | operations / OPERATIONS_MANAGER | Tạo điểm đến | `[{"mode":"ALL","permissions":["DESTINATION_CREATE"],"roles":["OPERATIONS_MANAGER"]}]` / DESTINATION_CREATE | PARTIAL — task walkthrough pending |
| `/operations/destinations/:destinationId/edit` | operations / OPERATIONS_MANAGER | Chỉnh sửa điểm đến | `[{"mode":"ALL","permissions":["DESTINATION_UPDATE"],"roles":["OPERATIONS_MANAGER"]},{"mode":"ANY","permissions":["DESTINATION_READ"]}]` / DESTINATION_UPDATE | PARTIAL — task walkthrough pending |
| `/operations/destinations/:destinationId` | operations / OPERATIONS_MANAGER | Chi tiết điểm đến | `[{"mode":"ANY","permissions":["DESTINATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/tax-rates` | operations / OPERATIONS_MANAGER | Thuế và phí cảng | `[{"mode":"ANY","permissions":["PORT_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/port-passenger-fees` | operations / OPERATIONS_MANAGER | Phí hành khách tại cảng | `[{"mode":"ANY","permissions":["PORT_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/regulation-documents` | operations / OPERATIONS_MANAGER | Văn bản quy định | `[{"mode":"ANY","permissions":["REGULATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/regulation-documents/new` | operations / OPERATIONS_MANAGER | Tạo văn bản | `[{"mode":"ANY","permissions":["REGULATION_CREATE"]}]` | PARTIAL — task walkthrough pending |
| `/operations/regulation-documents/:documentId/edit` | operations / OPERATIONS_MANAGER | Chỉnh sửa bản nháp | `[{"mode":"ANY","permissions":["REGULATION_UPDATE"]},{"mode":"ANY","permissions":["REGULATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/regulation-documents/:documentId` | operations / OPERATIONS_MANAGER | Chi tiết văn bản | `[{"mode":"ANY","permissions":["REGULATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/regulations` | operations / OPERATIONS_MANAGER | Quy định | `[{"mode":"ANY","permissions":["REGULATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/regulations/new` | operations / OPERATIONS_MANAGER | Tạo quy định | `[{"mode":"ANY","permissions":["REGULATION_CREATE"]}]` / REGULATION_CREATE | PARTIAL — task walkthrough pending |
| `/operations/regulations/:regulationId/edit` | operations / OPERATIONS_MANAGER | Chỉnh sửa quy định | `[{"mode":"ANY","permissions":["REGULATION_UPDATE"]},{"mode":"ANY","permissions":["REGULATION_READ"]}]` / REGULATION_UPDATE | PARTIAL — task walkthrough pending |
| `/operations/regulations/:regulationId` | operations / OPERATIONS_MANAGER | Chi tiết quy định | `[{"mode":"ANY","permissions":["REGULATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/ships/:shipId/regulations` | operations / OPERATIONS_MANAGER | Quy định theo tàu | `[{"mode":"ANY","permissions":["SHIP_REGULATION_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/itinerary-history` | operations / OPERATIONS_MANAGER | Lịch sử thay đổi | `[{"mode":"ANY","permissions":["ITINERARY_CHANGE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/passenger-tracking` | operations / OPERATIONS_MANAGER | Hành khách trên tàu | `[{"mode":"ALL","permissions":["SHIP_READ","BLE_TELEMETRY_READ"]}]` | PARTIAL — task walkthrough pending |
| `/operations/suppliers` | operations / OPERATIONS_MANAGER | Nhà cung cấp | `[{"mode":"ALL","permissions":["SUPPLIER_READ"],"roles":["OPERATIONS_MANAGER"]}]` | PARTIAL — task walkthrough pending |
| `/operations/suppliers/:supplierId` | operations / OPERATIONS_MANAGER | Chi tiết nhà cung cấp | `[{"mode":"ALL","permissions":["SUPPLIER_READ"],"roles":["OPERATIONS_MANAGER"]}]` | PARTIAL — task walkthrough pending |
| `/booking-agent` | booking-agent / BOOKING_AGENT | Đặt chỗ và đón khách | `[]` | PARTIAL — task walkthrough pending |
| `/booking-agent/bookings` | booking-agent / BOOKING_AGENT | Danh sách đặt chỗ | `[{"mode":"ANY","permissions":["BOOKING_READ"]}]` | PARTIAL — task walkthrough pending |
| `/booking-agent/bookings/lookup` | booking-agent / BOOKING_AGENT | Tra cứu đặt chỗ | `[{"mode":"ANY","permissions":["BOOKING_READ"]}]` | PARTIAL — task walkthrough pending |
| `/booking-agent/bookings/cruises` | booking-agent / BOOKING_AGENT | Chuyến mở bán | `[{"mode":"ANY","permissions":["BOOKING_READ"]}]` | PARTIAL — task walkthrough pending |
| `/booking-agent/bookings/new` | booking-agent / BOOKING_AGENT | Tạo đặt chỗ | `[{"mode":"ANY","permissions":["BOOKING_CREATE"]}]` / BOOKING_CREATE | PARTIAL — task walkthrough pending |
| `/booking-agent/bookings/:bookingId` | booking-agent / BOOKING_AGENT | Chi tiết đặt chỗ | `[{"mode":"ANY","permissions":["BOOKING_READ"]}]` | PARTIAL — task walkthrough pending |
| `/booking-agent/checkin` | booking-agent / BOOKING_AGENT | Check-in | `[{"mode":"ANY","permissions":["CHECKIN_READ","CHECKIN_CREATE","CHECKIN_UPDATE"]}]` | PARTIAL — task walkthrough pending |
| `/finance` | finance / FINANCE_OFFICER | Tài chính | `[]` | PARTIAL — task walkthrough pending |
| `/finance/transactions` | finance / FINANCE_OFFICER | Tài chính | `[{"mode":"ANY","permissions":["PAYMENT_READ","PAYMENT_REPORT"]}]` | PARTIAL — task walkthrough pending |
| `/finance/bookings` | finance / FINANCE_OFFICER | Danh sách đặt chỗ | `[{"mode":"ANY","permissions":["BOOKING_READ"]}]` | PARTIAL — task walkthrough pending |
| `/finance/bookings/:bookingId` | finance / FINANCE_OFFICER | Chi tiết đặt chỗ | `[{"mode":"ANY","permissions":["BOOKING_READ"]}]` | PARTIAL — task walkthrough pending |
| `/checkin` | checkin / CHECKIN_STAFF | Check-in | `[{"mode":"ANY","permissions":["CHECKIN_READ","CHECKIN_CREATE","CHECKIN_UPDATE"]}]` | PARTIAL — task walkthrough pending |
| `/checkin/bookings` | checkin / CHECKIN_STAFF | Danh sách đặt chỗ | `[{"mode":"ANY","permissions":["BOOKING_READ"]}]` | PARTIAL — task walkthrough pending |
| `/checkin/bookings/:bookingId` | checkin / CHECKIN_STAFF | Chi tiết đặt chỗ | `[{"mode":"ANY","permissions":["BOOKING_READ"]}]` | PARTIAL — task walkthrough pending |
| `/checkin/passenger-tracking` | checkin / CHECKIN_STAFF | Hành khách trên tàu | `[{"mode":"ALL","permissions":["SHIP_READ","BLE_TELEMETRY_READ"]}]` | PARTIAL — task walkthrough pending |
| `/customer-service` | customer-service / CUSTOMER_SERVICE | Chăm sóc khách hàng | `[]` | PARTIAL — task walkthrough pending |
| `/customer-service/bookings` | customer-service / CUSTOMER_SERVICE | Danh sách đặt chỗ | `[{"mode":"ANY","permissions":["BOOKING_READ"]}]` | PARTIAL — task walkthrough pending |
| `/customer-service/bookings/:bookingId` | customer-service / CUSTOMER_SERVICE | Chi tiết đặt chỗ | `[{"mode":"ANY","permissions":["BOOKING_READ"]}]` | PARTIAL — task walkthrough pending |
| `/customer-service/service-requests` | customer-service / CUSTOMER_SERVICE | Yêu cầu dịch vụ | `[{"mode":"ANY","permissions":["SERVICE_REQUEST_READ","SERVICE_REQUEST_CREATE"]}]` | PARTIAL — task walkthrough pending |
| `/customer-service/service-requests/:id` | customer-service / CUSTOMER_SERVICE | Chi tiết yêu cầu dịch vụ | `[{"mode":"ANY","permissions":["SERVICE_REQUEST_READ","SERVICE_REQUEST_CREATE"]}]` | PARTIAL — task walkthrough pending |
| `/customer-service/issues` | customer-service / CUSTOMER_SERVICE | Sự cố vận hành | `[{"mode":"ANY","permissions":["OPERATIONAL_ISSUE_READ"]}]` | PARTIAL — task walkthrough pending |
| `/customer-service/issues/:issueId` | customer-service / CUSTOMER_SERVICE | Chi tiết sự cố | `[{"mode":"ANY","permissions":["OPERATIONAL_ISSUE_READ"]}]` | PARTIAL — task walkthrough pending |

### WebBooking router coverage

| Declared route | Actor | Status |
|---|---|---|
| `/` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `destinations` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `ships` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `deals` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `cruises` | Public / customer according to existing session boundary | REDESIGNED — TASK ACCEPTANCE PASS (fixture catalogue) |
| `cruises/:cruiseId` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `booking/lookup` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `activate-booking-account` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `booking/party` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `booking/travellers` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `booking/cabin-experience` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `booking/review` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `login` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `my-bookings` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `my-bookings/:bookingId` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |
| `my-bookings/:bookingId/*` | Public / customer according to existing session boundary | PARTIAL — journey walkthrough pending |

## Resume checkpoint — do not restart discovery

1. Preserve current changes and baseline snapshots. Do not treat this divergent checkout as integrated main. Reconcile historical accepted PRs and current dirty work with an explicit file-level integration plan before declaring campaign baseline current; no blind merge/reset/stash.
2. Continue role/task walkthroughs from the route table. Remaining: Planner daily editor/save/finalize; CRM workforce/economics/dossier; ASM program/supply/handoff; HR staffing/conflicts; OPS readiness/approval/open-sale; finance/insurance/ledger; remaining suppliers/stations/workforce; account/role/catalogue/regulation/tax/passenger/check-in; public homepage/detail and full cabin-first booking/review/contract/payment-status/my-bookings. No real payments.
3. Diagnose the five baseline regression failures before full regression acceptance. Do not change business rules to satisfy obsolete labels/routes.
4. Existing component fixtures are reusable for a bounded next batch; API responses must stay isolated and visibly synthetic. Keep one canonical register, this gallery, and final acceptance.
