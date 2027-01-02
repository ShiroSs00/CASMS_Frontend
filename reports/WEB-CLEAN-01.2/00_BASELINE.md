# 00 — WEB-CLEAN-01.2 Baseline & Local QA Environment (`UNBLOCKED & VERIFIED`)

- **Campaign:** `CASMS WEB-CLEAN-01.2` (Post-merge residual fixes F08/F09/F10 + Local PG17/HF03 QA Unblock + Live 14-Scenario Playwright E2E + GATE V0 BEFORE Capture & Vision Review)
- **Date:** 2027-01-03 ICT
- **Frontend Clean Worktree:** `d:\capstone\CASMS_Frontend_V31`
- **Active Branch:** `fix/web-clean-01.2` (pushed to `origin/fix/web-clean-01.2`; `main` NOT merged)
- **Merged Base `main` SHA:** `1c49d3539fc75839f192d797c706c8e6c59ce58d` (includes `93837a35` dashboard redesign + `7d7ddf0e` `fix/web-clean-01`)
- **Code Baseline SHA (F08/F09/F10 Verified):** `e7ea8c9f1c049f90645fbe3f4f50fcf7a05012db`
- **Original Audit Baseline FE SHA:** `63d4779dc6196dbe2d38857ccb7b008c59fdcc6a`
- **Backend `main` SHA (Read-Only):** `75224c7eec3dd10d4af5170ce825474578cde056` (`ShiroSs00/CASMS_Backend`, Flyway V52, zero source modifications)
- **Untouched Worktrees / Systems:** `d:\capstone\CASMS_Frontend` (Mobile branch), `CASMS_MobileApp`, host PostgreSQL 16 (`port 5432`), and online/production `fcraft.io.vn` — **100% UNTOUCHED**.

## Local Side-by-Side QA Stack (Owner Authorized)
| Component | Runtime Binding | Evidence |
|---|---|---|
| **PostgreSQL 17.12 (Official EDB Windows x64)** | `127.0.0.1:55432` (`d:\CAPSTONE\pg17\`) | Side-by-side binary cluster; host PG16 (`5432`) strictly untouched. Database `casms_be01a_data03_qa` with strict `casms_be01a_ddl` / `casms_be01a_runtime` separation. |
| **HF03 QA Dataset** | `d:\CAPSTONE\qa-fixtures\CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` | Exact SHA-256 `C03F6EDC6FEE5C8E893D7D12AB236298B8928E96663923B506DC924B5456EC0C`; `PACKAGE_SHA256_PASS=126`, `BHAYA_SOUL` & `CAPELLA_CRUISE` GLB verified; **196,105** rows imported atomically (`HF02_BOUNDARY_AND_SNAPSHOT_PASS`, `HF03_CATALOG_AND_SNAPSHOT_CONTENT_PASS`). |
| **Flyway Schema** | `B40 + V41..V52` (`13` migrations) | Applied `B40 + V41..V47` matching all 8 `FLYWAY_CONTRACT.csv` checksums pre-import, then migrated `V48..V52` cleanly with Hibernate `validate`. |
| **Local Backend `be01a`** | `http://127.0.0.1:8080` | `casms-be01a-0.0.1-SNAPSHOT.jar`, `coreiam.sepay.enabled=false`, `COREIAM_OTP_MODE=FAIL_CLOSED`, `coreiam.weather.external-enabled=false`. |
| **Production Previews** | WebAdmin `http://127.0.0.1:5174`, WebBooking `http://127.0.0.1:5173` | Built with `tsc -b && vite build --mode backend-clean-core`, proxying `/api` to `http://127.0.0.1:8080`. |
| **Playwright Runtime** | Chromium `chromium-1255` (`%LOCALAPPDATA%\ms-playwright`) | Isolated `d:\CAPSTONE\qa-tools\node_modules\playwright-core` (zero production bundle/dependency changes). |
