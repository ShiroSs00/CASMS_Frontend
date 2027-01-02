# 05 — File, Inventory & Bundle Delta (`WEB-CLEAN-01.2`)

## 1. Exact Git & Legacy Cleanup Verification (`63d4779d` → `1c49d353` → `fix/web-clean-01.2`)

| Metric | Value | Verification Source |
|---|---:|---|
| Actual Legacy Paths Deleted on `main` (`1c49d353`) | **1,079** | `909` legacy `src/` + `80` legacy `tests/`/`fixtures/` + `90` legacy `playwright/` (`88` Admin + `2` Booking). |
| Metadata Correction (F10) | **1,080 → 1,079** | Removed `CASMS_WebAdmin/tests/pux02-time-precision.test.mjs` from `reports/WEB-CLEAN-01.1/03_CORRECTED_DELETE_REGISTER.csv` and set disposition to `REFACTOR` in `02_CORRECTED_FILE_INVENTORY.csv` (file is actively ported and wired in `test:clean-core`). |
| Active `CASMS_WebAdmin/src` files | **157** | `912` (base `63d4779d`) → `156` (`1c49d353`) → `157` (`+1` new pure helper `src/features/dashboard-clean-core/dashboard-summary-logic.ts`). |
| Active `CASMS_WebBooking/src` files | **71** | `224` (base `63d4779d`) → `71` (`1c49d353` & `fix/web-clean-01.2`). |
| `CASMS_MobileApp` files changed | **0** | Untouched (`d:\capstone\CASMS_Frontend` separate Mobile worktree untouched). |
| `CASMS_Backend` files changed | **0** | Read-only @ `75224c7e` (Flyway V52). |
| UI Libraries / Tailwind CSS added | **0** | Strictly withheld until GATE V0 visual capture completes. |

## 2. Files Added / Modified in `WEB-CLEAN-01.2` (`fix/web-clean-01.2`)

### Application Code & Tests (`CASMS_WebAdmin`)
- **Added:** `CASMS_WebAdmin/src/features/dashboard-clean-core/dashboard-summary-logic.ts`
- **Modified (F08):**
  - `CASMS_WebAdmin/src/app/CleanCoreRoutes.tsx`
  - `CASMS_WebAdmin/src/features/dashboard-clean-core/dashboard-ports.ts`
  - `CASMS_WebAdmin/src/features/dashboard-clean-core/index.ts`
  - `CASMS_WebAdmin/src/features/dashboard-clean-core/OperationsOverviewView.tsx`
  - `CASMS_WebAdmin/src/features/dashboard-clean-core/FinanceOverviewView.tsx`
  - `CASMS_WebAdmin/src/features/dashboard-clean-core/ActivityServiceOverviewView.tsx`
  - `CASMS_WebAdmin/src/features/dashboard-clean-core/SupplierOverviewView.tsx`
  - `CASMS_WebAdmin/src/features/dashboard-clean-core/AdminOverviewView.tsx`
  - `CASMS_WebAdmin/src/features/dashboard-clean-core/ShipManagerOverviewView.tsx`
  - `CASMS_WebAdmin/src/features/dashboard-clean-core/StaffManagerOverviewView.tsx`
  - `CASMS_WebAdmin/tests/clean-core-dashboard.test.mjs`
- **Modified (F09):**
  - `CASMS_WebAdmin/src/features/fleet-clean-core/fleet-stage2-helpers.ts`
  - `CASMS_WebAdmin/src/features/fleet-clean-core/ShipsWorkspacePage.tsx`
  - `CASMS_WebAdmin/tests/clean-core-web-clean-01.test.mjs`

### Reports & V0 Inventory (F10)
- **Corrected Metadata:** `reports/WEB-CLEAN-01.1/02_CORRECTED_FILE_INVENTORY.csv`, `reports/WEB-CLEAN-01.1/03_CORRECTED_DELETE_REGISTER.csv`
- **Normalized V0 Inventory (281 atomic rows):** `reports/WEB-UI-02/00_BASELINE_AND_ENV.md`, `reports/WEB-UI-02/01_SCREEN_INVENTORY.csv`, `reports/WEB-UI-02/SCREENSHOT_MANIFEST.csv`
- **New `WEB-CLEAN-01.2` Evidence Pack:** `reports/WEB-CLEAN-01.2/00_BASELINE.md`, `01_FINDINGS_AND_FILE_FIXES.md`, `02_TEST_RESULTS.md`, `03_DB_AND_API_PARITY.md`, `04_PLAYWRIGHT_E2E.csv`, `05_FILE_AND_INVENTORY_DELTA.md`, `06_FINAL_GATE_AND_UI_HANDOFF.md`, plus 6 raw logs in `reports/WEB-CLEAN-01.2/logs/`.

## 3. Production Bundle Size Delta (`63d4779d` → `WEB-CLEAN-01.1` → `WEB-CLEAN-01.2` post-merge `93837a35`)

| App | Bundle Asset | Audit Base `63d4779d` | `WEB-CLEAN-01.1` (pre-redesign merge) | `WEB-CLEAN-01.2` (post-merge `93837a35` + F08/F09) |
|---|---|---:|---:|---:|
| **CASMS_WebAdmin** | `dist/assets/index-*.js` (raw / gzip) | `3,057.53 kB` / `730.05 kB` | `2,887.68 kB` / `716.43 kB` | `2,914.55 kB` / `725.94 kB` (`-142.98 kB` vs base) |
| **CASMS_WebAdmin** | `dist/assets/index-*.css` (raw / gzip) | `179.19 kB` / `30.98 kB` | `179.19 kB` / `30.89 kB` | `189.51 kB` / `32.46 kB` (reflects merged `93837a35` dashboards) |
| **CASMS_WebBooking** | `dist/assets/index-*.js` (raw / gzip) | `731.24 kB` / `203.58 kB` | `731.24 kB` / `203.58 kB` | `733.49 kB` / `204.27 kB` (reflects merged `93837a35` MyTrips) |
| **CASMS_WebBooking** | `dist/assets/clean-core-*.js` (raw / gzip) | `646.70 kB` / `163.45 kB` | `646.70 kB` / `163.45 kB` | `646.70 kB` / `163.45 kB` |
| **CASMS_WebBooking** | `dist/assets/index-*.css` (raw / gzip) | — | — | `96.63 kB` / `18.03 kB` |
| **CASMS_WebBooking** | `dist/assets/clean-core-*.css` (raw / gzip) | — | — | `21.82 kB` / `4.43 kB` |
