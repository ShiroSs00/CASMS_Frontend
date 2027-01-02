# 01 — Findings & File Fixes (F08, F09, F10)

## F08 (P1) — Dashboard Cross-Module Summary Loaders & Views (Truncated Pagination, Silent `?? 0`, Stale Actor State)

### Root Cause
Post-merge commit `93837a35` introduced 8 role dashboards with 5 cross-module summary loaders in `CASMS_WebAdmin/src/app/CleanCoreRoutes.tsx` that:
1. Fetched only page 0 (`size=10`, `30`, `50`, or `100`) while presenting first-page counts as global totals (`criticalOrHighCount`, `pendingContractCount`, `pendingRateCount`, `activeSuppliers`, `draftSuppliers`, `pendingCruises`, `approvedModels`, `modelsMissingAssets`).
2. Silently coerced failed/partial requests or missing fields to `0` (`?? 0`) and swallowed errors in `.catch(() => {})`, allowing views to render green `success` states (e.g. `"Chưa ghi nhận cảnh báo tồn"`, `"Đã sạch"`) when API calls failed.
3. Coerced `ACTIVE` ship models to `STANDARD_APPROVED` instead of strictly checking `standardEligibility === 'STANDARD_APPROVED'`.
4. Left auxiliary dashboard snapshots unkeyed by `actorId` (and in `ShipManagerOverviewView` / `StaffManagerOverviewView`, returned previous actor's `dashSnap.data` during actor switches).

### Exact Fixes Applied
| File | Lines / Symbols | What Changed |
|---|---|---|
| `CASMS_WebAdmin/src/features/dashboard-clean-core/dashboard-summary-logic.ts` *(NEW)* | `collectBoundedDashboardPages`, `aggregateOpsWeatherAlertsSummary`, `aggregateFinanceActionSummary`, `aggregateAsmSupplierSummary`, `aggregateSupplierShoreSummary`, `aggregateAdminCatalogHealth` | Pure, zero-React/DOM bounded pagination & aggregation module. Respects server-enforced smaller page sizes; fails closed as `partial` on duplicate IDs, total drift across pages, overcount (`merged.length > expectedTotal`), premature empty page, page fetch error, or `maxPages` cap; preserves `AbortError`; computes canonical distinct-ID weather counts/priority sort across all loaded pages; preserves `null` for missing/failed sub-metrics; strictly checks `standardEligibility === 'STANDARD_APPROVED'` and tracks `unknownMetadataModels`. |
| `CASMS_WebAdmin/src/features/dashboard-clean-core/dashboard-ports.ts` | `DashboardSourceState`, `DashboardWeatherAlertsSummaryPort`, `DashboardFinanceActionSummaryPort`, `DashboardAsmSupplierSummaryPort`, `DashboardSupplierShoreSummaryPort`, `DashboardAdminCatalogHealthPort` | Replaced coercive non-nullable numbers with explicit `state: 'ready' | 'partial' | 'error'`, nullable metric fields (`number | null`), per-section errors, and `warning` messages. |
| `CASMS_WebAdmin/src/features/dashboard-clean-core/index.ts` | Re-exports | Exposed `dashboard-summary-logic` through the feature public entrypoint to satisfy `architecture/boundaries`. |
| `CASMS_WebAdmin/src/app/CleanCoreRoutes.tsx` | L110–L235 (`loadOpsWeatherAlertsSummary`, `loadFinanceActionSummary`, `loadAsmSupplierSummary`, `loadSupplierShoreConfirmationSummary`, `loadAdminCatalogHealth`) | Wired all 5 loaders to `collectBoundedDashboardPages` + pure aggregators; removed page-0 truncation, removed `?? 0` error swallowing, preserved canonical V52 Finance payable buckets (`totalOverdueFinalizedVnd`, `totalFinalizedOutstandingVnd`, `totalPendingSettlementVnd`) without client recomputation. |
| `CASMS_WebAdmin/src/features/dashboard-clean-core/OperationsOverviewView.tsx` | Auxiliary weather snapshot + urgent strip + KPI + panel | Keyed `weatherSnap` by `${actorId}|${reloadTick}`; displays loading/partial/error warning notices with retry; never displays `success` (`"Chưa ghi nhận cảnh báo tồn"`) when weather summary failed or is partial; guards `weatherOpenTotal !== null`. |
| `CASMS_WebAdmin/src/features/dashboard-clean-core/FinanceOverviewView.tsx` | Auxiliary finance action snapshot + urgent strip + KPI tiles | Keyed `actionSnap` by `${actorId}|${reloadTick}`; distinguishes known `0` vs `null` (unavailable) per sub-metric (costs, V52 overdue/outstanding/pending payables, supplier contracts/rates); displays warning/retry when partial or failed. |
| `CASMS_WebAdmin/src/features/dashboard-clean-core/ActivityServiceOverviewView.tsx` | Status counts + `supplierSnap` + auto-tab guard | Keyed both status counts and `supplierSnap` by `${actorId}|${reloadTick}`; preserves `null` on failed status count fetches so failed `IN_PROGRESS` count never falsely triggers auto-switching away from the operating tab; renders warning/retry on partial/error. |
| `CASMS_WebAdmin/src/features/dashboard-clean-core/SupplierOverviewView.tsx` | `shoreSnap` + shore confirmation card | Keyed `shoreSnap` by `${actorId}|${reloadTick}`; surfaces explicit loading/partial/error state with retry instead of hiding shore queue failures as `0`. |
| `CASMS_WebAdmin/src/features/dashboard-clean-core/AdminOverviewView.tsx` | `catalogSnap` + catalog health card | Keyed `catalogSnap` by `${actorId}|${reloadTick}`; displays exact `approvedModels` (`STANDARD_APPROVED` only), `unknownMetadataModels`, `modelsMissingAssets`, and explicit partial/error warnings instead of coercing unknown to `0`. |
| `CASMS_WebAdmin/src/features/dashboard-clean-core/ShipManagerOverviewView.tsx` | L60–L124 (`sameActorDash`, `upcomingSnap`) | Hardened against cross-actor stale leak on actor switch; keyed `upcomingSnap` by `reqKey` and cleared on failure instead of retaining prior actor cruises. |
| `CASMS_WebAdmin/src/features/dashboard-clean-core/StaffManagerOverviewView.tsx` | L80–L86 (`sameActorDash`) | Hardened against cross-actor stale leak by gating `data` on `dashSnap.reqKey.startsWith(\`${actorId}|\`)`. |
| `CASMS_WebAdmin/tests/clean-core-dashboard.test.mjs` | F08 pure behavior tests | Added two end-to-end pure behavior test suites verifying >10 weather alerts with CRITICAL on page 2, single-status 503 partial, duplicate/total-drift/overcount/abort guards, server smaller page size, 105 suppliers across pages, missing `pendingContractCount: null` vs `0`, 35 shore cruises, and 55 ship models (`ACTIVE` != `STANDARD_APPROVED`, missing asset metadata). |

---

## F09 (P1/P2) — Fleet POS Pagination Mismatch, Stale Placement Cache & Canonical Overcount Guard

### Root Cause
1. In `CASMS_WebAdmin/src/features/fleet-clean-core/ShipsWorkspacePage.tsx`, initial load and custom page/search used `size: 20` (`devicesPageSize = 20`), while `refreshDevicesOnly` fetched `pageSize: 50` and assigned `devices: canonical.firstPageItems` — causing page 0 to show 50 devices while page 1 queried `page=1, size=20` (repeating devices 20–49 across pages for a 55-device ship).
2. `getDevicePlacement` used `Promise.allSettled` and merged `{ ...prev.deviceAreaById, ...map }`, leaving stale area IDs cached when a device was detached (`currentPlacementId === null`), moved and failed readback (503), or reloaded.
3. In `CASMS_WebAdmin/src/features/fleet-clean-core/fleet-stage2-helpers.ts`, `loadAllFleetCollectionCanonical` mutated `expectedTotal = Math.max(expectedTotal, merged.length)` when a server returned more rows than `total` instead of failing closed as `partial`.

### Exact Fixes Applied
| File | Lines / Symbols | What Changed |
|---|---|---|
| `CASMS_WebAdmin/src/features/fleet-clean-core/fleet-stage2-helpers.ts` | `loadAllFleetCollectionCanonical`, `reconcileDevicePlacementAreas` | Removed `Math.max` overcount override: page 0 or any later page with `merged.length > expectedTotal` now fails closed with `complete: false` and explicit `partialError`. Added pure `reconcileDevicePlacementAreas` helper that clears stale `deviceAreaById` entries when a device is detached (`!currentPlacementId`) or placement fetch fails (`ok: false`), updates verified entries, and returns `failedCount`. |
| `CASMS_WebAdmin/src/features/fleet-clean-core/ShipsWorkspacePage.tsx` | `DEVICES_TABLE_PAGE_SIZE = 20`, `DEVICE_PLACEMENT_FETCH_CONCURRENCY = 6`, `fetchVisibleDevicePlacementsBounded`, `refreshDevicesOnly`, initial/custom page effects | Enforced single `DEVICES_TABLE_PAGE_SIZE = 20` across initial load, custom page/search, and `refreshDevicesOnly` (always paging `size: 20` for visible page so 55 devices paginate cleanly `20 / 20 / 15` with zero duplicates after register/move/status mutation). Replaced unbounded `Promise.allSettled` + `{ ...prev.deviceAreaById, ...map }` with `fetchVisibleDevicePlacementsBounded` (concurrency 6, visible page rows only) + `reconcileDevicePlacementAreas` and explicit `devicesPartialError` warning banner. Preserved `const devicesPageSize = 20` contract guard. |
| `CASMS_WebAdmin/tests/clean-core-web-clean-01.test.mjs` | `F09 WEB-CLEAN-01.2` test | Added pure unit/behavior assertions for overcount rejection on page 0 and last page, and `reconcileDevicePlacementAreas` invalidation on detached device, moved device, and 503 placement failure. |

---

## F10 — Metadata Correction, Post-Merge Verification & Normalized V0 Inventory

### Exact Fixes Applied
| File | What Changed |
|---|---|
| `reports/WEB-CLEAN-01.1/03_CORRECTED_DELETE_REGISTER.csv` | Removed erroneous row `CASMS_WebAdmin/tests/pux02-time-precision.test.mjs` (file is actively ported and wired in `test:clean-core`). Register now contains exact **1,079** deleted paths matching Git truth (`909` src + `80` tests/fixtures + `90` legacy Playwright files). |
| `reports/WEB-CLEAN-01.1/02_CORRECTED_FILE_INVENTORY.csv` | Updated `CASMS_WebAdmin/tests/pux02-time-precision.test.mjs` disposition from `DELETE` to `REFACTOR`. |
| `reports/WEB-UI-02/01_SCREEN_INVENTORY.csv` & `SCREENSHOT_MANIFEST.csv` | Normalized from 252 to **281 atomic rows**: added missing WebAdmin compat redirects (`/admin`, `/ops`, `/cruise-manager`, `/ship`, `/asm`, `/finance`, `/supplier`, `/supplier/workspace`), split WebBooking compat redirects (`/activate-passenger`, `/check-in`, `/lookup`, `/me`) into 4 individual functional rows, and aligned merged `93837a35` role dashboard & passenger `/my-trips` states. All 281 rows remain honestly `before_viewed=false`, `after_viewed=false`, `visual_status=BLOCKED` until PG17 live capture runs. |
| `reports/WEB-CLEAN-01.2/logs/*.log` | Re-executed build, lint, and full `test:clean-core` for both WebAdmin and WebBooking on exact post-merge `fix/web-clean-01.2` tree (including `DASH-REDESIGN-20270102`, `PAX-REDESIGN-20270102`, F08, and F09 tests). |
