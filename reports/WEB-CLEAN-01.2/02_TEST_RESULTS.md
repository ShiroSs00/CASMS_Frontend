# 02 — Complete Verification Results (`WEB-CLEAN-01.2` + Live Local QA)

## 1. Static, Build, Lint & Unit/Contract Matrix (6 Raw Logs Under `logs/`)

| Application | Check | Command | Exit Code | Actual Result | Raw Log |
|---|---|---|---:|---|---|
| **CASMS_WebAdmin** | Typecheck + Prod Build | `npm run build` (`tsc -b && vite build --mode backend-clean-core`) | `0` | **PASS** (`3.40s`, 2,441 modules; `index-Bx2JywKw.js` `2,914.55 kB` / gzip `725.94 kB`; `index-2lEe49T8.css` `189.51 kB` / gzip `32.46 kB`) | `logs/webadmin-build.log` |
| **CASMS_WebAdmin** | ESLint (`--max-warnings 0` + `architecture/boundaries`) | `npm run lint` | `0` | **PASS** (`0` errors, `0` warnings) | `logs/webadmin-lint.log` |
| **CASMS_WebAdmin** | Clean Core + Rescued + Dashboard Redesign + F08/F09 | `npm run test:clean-core` | `0` | **PASS — 228 / 228** (`2` runtime + `226` unit/contract; `0` fail, `0` skipped) | `logs/webadmin-tests.log` |
| **CASMS_WebBooking** | Typecheck + Prod Build | `npm run build` (`tsc -b && vite build --mode backend-clean-core`) | `0` | **PASS** (`1.62s`, 169 modules; `index-COJD3v7g.js` `733.49 kB` / gzip `204.27 kB`; `clean-core-DVCASOSK.js` `646.70 kB` / gzip `163.45 kB`) | `logs/webbooking-build.log` |
| **CASMS_WebBooking** | ESLint (`--max-warnings 0` + `architecture/boundaries`) | `npm run lint` | `0` | **PASS** (`0` errors, `0` warnings) | `logs/webbooking-lint.log` |
| **CASMS_WebBooking** | Clean Core + Rescued + Passenger Redesign | `npm run test:clean-core` | `0` | **PASS — 74 / 74** (`2` runtime + `72` unit/contract; `0` fail, `0` skipped) | `logs/webbooking-tests.log` |

## 2. Live Local PG17 + Flyway V52 + BE01A + Production Preview Verification Matrix

| Gate | Tool / Suite | Exit Code | Actual Result | Evidence |
|---|---|---:|---|---|
| **HF03 Package Integrity** | `prepare_import.py --verify-only` & `prepare_import.py` | `0` | **PASS** (`PACKAGE_SHA256_PASS=126`, 2 GLB SHA verified, 54 private local credentials generated outside Git) | `03_DB_AND_API_PARITY.md` |
| **HF03 Atomic SQL Import** | `psql -f IMPORT_DATA03_V47.psql` on PG17 (`55432`) | `0` | **PASS** (`196,105` rows, `234` voyages, `9` V25 roles, `HF02_BOUNDARY_AND_SNAPSHOT_PASS`, `HF03_CATALOG_AND_SNAPSHOT_CONTENT_PASS`) | `03_DB_AND_API_PARITY.md` |
| **Flyway V48–V52 Upgrade** | `casms-be01a-0.0.1-SNAPSHOT.jar` (`127.0.0.1:8080`) | `0` | **PASS** (`13/13` migrations `40..52` succeeded; Hibernate `validate` passed) | `03_DB_AND_API_PARITY.md` |
| **54-Account Runtime API Smoke** | `verify_runtime.py --base http://127.0.0.1:8080/api` | `0` | **PASS** (`54/54` logins across `9` roles, `234/234` readiness `0` failures, `16` public / `8` sellable at live clock) | `03_DB_AND_API_PARITY.md` |
| **Finance V52 SQL-vs-HTTP Parity** | `scripts/verify-hf03-v52-parity.py` | `0` | **PASS** (`26` suppliers, `1,083` grains, `0` delta across all `10` canonical VND metrics, `mismatches=[]`) | `03_DB_AND_API_PARITY.md` |
| **Live Browser Playwright E2E** | `run_playwright_e2e.mjs` vs previews `5174`/`5173` | `0` | **PASS — 14 / 14** (`0` uncaught `pageerror`, F08 live + fault injections, F09 55-device POS pagination + 503 placement, Port Ops dual-role audit, negative RBAC, A11Y/overflow) | `04_PLAYWRIGHT_E2E.csv` |
| **GATE V0 BEFORE Capture & Vision Review** | `capture_v0_before.mjs` + direct agent multimodal inspection | `0` | **PASS — 281 / 281** PNGs captured on disk and **100% directly viewed & visually analyzed** | `../WEB-UI-02/SCREENSHOT_MANIFEST.csv` |
