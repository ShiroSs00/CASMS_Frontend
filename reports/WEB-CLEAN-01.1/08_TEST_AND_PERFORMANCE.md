# 08 — Test, Build, Lint & Bundle Performance (`WEB-CLEAN-01.1`)

All 6 separate raw logs are persisted under `reports/WEB-CLEAN-01.1/logs/`.

## 1. Automated Verification Matrix

| Application | Gate | Command | Exit Code | Result | Raw Log |
|---|---|---|---:|---|---|
| **CASMS_WebAdmin** | Typecheck + Prod Build | `npm run build` (`tsc -b && vite build --mode backend-clean-core`) | `0` | **PASS** (`2.18s`, 2,440 modules) | `logs/webadmin-build.log` |
| **CASMS_WebAdmin** | ESLint (`--max-warnings 0` + `architecture/boundaries`) | `npm run lint` | `0` | **PASS** (0 errors, 0 warnings) | `logs/webadmin-lint.log` |
| **CASMS_WebAdmin** | Clean Core + Rescued P02/UI-Sync/PUX + WEB-CLEAN-01 Suites | `npm run test:clean-core` | `0` | **PASS — 224 / 224** (`2` runtime + `222` unit/contract; **+63 tests** vs WEB-CLEAN-01's 161) | `logs/webadmin-tests.log` |
| **CASMS_WebBooking** | Typecheck + Prod Build | `npm run build` (`tsc -b && vite build --mode backend-clean-core`) | `0` | **PASS** (`1.28s`, 169 modules) | `logs/webbooking-build.log` |
| **CASMS_WebBooking** | ESLint (`--max-warnings 0` + `architecture/boundaries`) | `npm run lint` | `0` | **PASS** (0 errors, 0 warnings) | `logs/webbooking-lint.log` |
| **CASMS_WebBooking** | Clean Core + Rescued UI-Sync Suites | `npm run test:clean-core` | `0` | **PASS — 73 / 73** (`2` runtime + `71` unit/contract; **+9 tests** vs WEB-CLEAN-01's 64) | `logs/webbooking-tests.log` |
| **Both Apps** | Live Local PG17 + BE E2E | Playwright against local preview (`5173`/`5174`) | — | **BLOCKED** (Docker PG17 & HF03 ZIP not on host) | `07_PLAYWRIGHT_INVENTORY_AND_E2E.csv` |

## 2. Production Bundle Size Delta (Audit Base `63d4779d` → `WEB-CLEAN-01.1`)

| App | Bundle Asset | Base `63d4779d` | `WEB-CLEAN-01.1` | Delta |
|---|---|---:|---:|---:|
| **CASMS_WebAdmin** | `dist/assets/index-*.js` (raw / gzip) | `3,057.53 kB` / `730.05 kB` | `2,887.68 kB` / `716.43 kB` | **-169.85 kB (-5.6%) / -13.62 kB (-1.9%)** |
| **CASMS_WebAdmin** | `dist/assets/index-*.css` (raw / gzip) | `179.19 kB` / `30.98 kB` | `179.19 kB` / `30.89 kB` | `0.00 kB` / `-0.09 kB` |
| **CASMS_WebBooking** | `dist/assets/index-*.js` (raw / gzip) | `731.24 kB` / `203.58 kB` | `731.24 kB` / `203.58 kB` | `0.00 kB` |
| **CASMS_WebBooking** | `dist/assets/clean-core-*.js` (raw / gzip) | `646.70 kB` / `163.45 kB` | `646.70 kB` / `163.45 kB` | `0.00 kB` |

## 3. Corrected File Surface Summary (Base `63d4779d` → `WEB-CLEAN-01.1`)
- **Total files inventoried (`02_CORRECTED_FILE_INVENTORY.csv`):** `1,440` (`0` falsely `BLOCKED`)
- **Confirmed Deleted (`03_CORRECTED_DELETE_REGISTER.csv`):** `1,080` (`909` legacy `src/` + `81` legacy `tests/` — note `pux02-time-precision` ported, 8 restored — + `90` legacy `playwright/` files)
- **Active Tests:** WebAdmin **224 tests** across 30 files; WebBooking **73 tests** across 11 files (**297 total automated tests PASS**).
