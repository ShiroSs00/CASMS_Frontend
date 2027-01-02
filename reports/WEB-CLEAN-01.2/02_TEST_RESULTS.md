# 02 — Post-Merge Automated Test, Build & Lint Results (`WEB-CLEAN-01.2`)

All 6 separate raw command logs were executed cleanly on the exact `fix/web-clean-01.2` post-merge working tree (`1c49d353` + F08/F09/F10 fixes) and persisted under `reports/WEB-CLEAN-01.2/logs/`.

## 1. Automated Verification Matrix (Exact Exit Codes)

| Application | Check | Command | Exit Code | Actual Result | Raw Log |
|---|---|---|---:|---|---|
| **CASMS_WebAdmin** | Typecheck + Production Build | `npm run build` (`tsc -b && vite build --mode backend-clean-core`) | `0` | **PASS** (`3.40s`, 2,441 modules; `index-Bx2JywKw.js` `2,914.55 kB` / gzip `725.94 kB`; `index-2lEe49T8.css` `189.51 kB` / gzip `32.46 kB`) | `logs/webadmin-build.log` |
| **CASMS_WebAdmin** | ESLint (`--max-warnings 0` + `architecture/boundaries`) | `npm run lint` | `0` | **PASS** (`0` errors, `0` warnings) | `logs/webadmin-lint.log` |
| **CASMS_WebAdmin** | Clean Core + Rescued + Dashboard Redesign + F08/F09 | `npm run test:clean-core` | `0` | **PASS — 228 / 228** (`2` runtime + `226` unit/contract; `0` fail, `0` skipped; `20.66s`) | `logs/webadmin-tests.log` |
| **CASMS_WebBooking** | Typecheck + Production Build | `npm run build` (`tsc -b && vite build --mode backend-clean-core`) | `0` | **PASS** (`1.62s`, 169 modules; `index-COJD3v7g.js` `733.49 kB` / gzip `204.27 kB`; `clean-core-DVCASOSK.js` `646.70 kB` / gzip `163.45 kB`) | `logs/webbooking-build.log` |
| **CASMS_WebBooking** | ESLint (`--max-warnings 0` + `architecture/boundaries`) | `npm run lint` | `0` | **PASS** (`0` errors, `0` warnings) | `logs/webbooking-lint.log` |
| **CASMS_WebBooking** | Clean Core + Rescued + Passenger Redesign | `npm run test:clean-core` | `0` | **PASS — 74 / 74** (`2` runtime + `72` unit/contract; `0` fail, `0` skipped; `2.31s`) | `logs/webbooking-tests.log` |
| **Both Apps** | Live Local PG17 + BE `be01a` Playwright E2E | Local preview (`5173`/`5174`) vs local PG17 + V52 | — | **BLOCKED_PG17_ENGINE** (HF03 ZIP & Chromium 1255 verified present; awaiting owner PG17 side-by-side auth) | `04_PLAYWRIGHT_E2E.csv` |

## 2. Exact Test Count Progression (`WEB-CLEAN-01.1` → `WEB-CLEAN-01.2`)
- **Total automated unit/contract/runtime tests:** **302 / 302 PASS** (`228` WebAdmin + `74` WebBooking), up `+5` from `WEB-CLEAN-01.1`'s `297 / 297`:
  - `+1` WebAdmin merged redesign test (`DASH-REDESIGN-20270102`) — newly verified in live log.
  - `+1` WebBooking merged redesign test (`PAX-REDESIGN-20270102`) — newly verified in live log.
  - `+2` WebAdmin F08 pure behavior tests (`clean-core-dashboard.test.mjs`):
    - Weather >10 per status with CRITICAL beyond page 1, single-status 503 partial (never 0), duplicate/drift/overcount/abort guards, smaller server page size.
    - Finance/ASM 105 suppliers across pages, missing `pendingContractCount: null` vs `0`, 35 shore confirmation cruises, 55 ship models (`ACTIVE` != `STANDARD_APPROVED`, missing version -> `unknownMetadataModels`).
  - `+1` WebAdmin F09 pure behavior test (`clean-core-web-clean-01.test.mjs`):
    - Canonical paginator rejects overcount on page 0 and last page without `Math.max` override; `reconcileDevicePlacementAreas` clears stale `deviceAreaById` on detach (`currentPlacementId: null`) and 503 placement lookup failure.

## 3. Deployment Check Distinction
- Vercel checks on `origin/main` (`1c49d353`) confirm static deployment build status only — **NOT** unit tests, **NOT** BE/DB contract parity, and **NOT** live 9-role Playwright E2E. All 302 tests above were executed locally against the exact post-merge `fix/web-clean-01.2` working tree.
