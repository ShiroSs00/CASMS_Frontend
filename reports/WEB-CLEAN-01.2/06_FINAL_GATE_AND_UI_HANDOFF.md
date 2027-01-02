# 06 — Final Gate Verdict & WEB-UI-02 Handoff (`WEB-CLEAN-01.2`)

## 1. Gate Status Summary

| Gate / Workstream | Status | Exact Evidence |
|---|---|---|
| **F08 (P1) Dashboard Summary Loaders & Views** | **PASS (Static + Pure Behavior Tests)** | All 5 summary loaders in `CleanCoreRoutes.tsx` converted to bounded pagination (`collectBoundedDashboardPages`) + pure aggregators (`dashboard-summary-logic.ts`); all 7 affected role overview views hardened against `?? 0`, silent failure, and cross-actor stale leaks; `228/228` WebAdmin tests PASS. |
| **F09 (P1/P2) Fleet POS Pagination & Stale Placement** | **PASS (Static + Pure Behavior Tests)** | Single `DEVICES_TABLE_PAGE_SIZE = 20` (`const devicesPageSize = 20`) enforced across initial, custom page/search, and `refreshDevicesOnly`; bounded concurrency (`6`) visible placement lookup + `reconcileDevicePlacementAreas` invalidation; canonical overcount rejection (`merged.length > expectedTotal`). |
| **F10 Metadata, Post-Merge Re-Verification & V0 Inventory** | **PASS** | `03_CORRECTED_DELETE_REGISTER.csv` exact `1,079` rows (`pux02-time-precision.test.mjs` corrected to `REFACTOR`); 6 fresh logs (`build=0`, `lint=0`, **302/302 PASS**); `reports/WEB-UI-02/` normalized to **281 atomic rows** with exact post-merge SHA stamped on commit. |
| **HF03 QA Dataset Provenance (`R02` Prerequisite 1)** | **VERIFIED PRESENT** | `d:\CAPSTONE\qa-fixtures\CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` (`57,247,633` bytes, SHA-256 `C03F6EDC6FEE5C8E893D7D12AB236298B8928E96663923B506DC924B5456EC0C` exact match; 196,105 expected rows, 2 GLB archives, `AGENT_IMPORT_ONLY.md` verified). |
| **Local Playwright Chromium Cache** | **VERIFIED PRESENT** | `%LOCALAPPDATA%\ms-playwright\chromium-1255` present on host. |
| **Local PG17 Restore + Live BE `be01a` + 9-Role Playwright E2E** | **BLOCKED_PG17_ENGINE** | Host runs PG16 (`5432`, strictly untouched) and has no PG17 or Docker Desktop. BE `IsolatedFlywayConfiguration.java:183` hard-enforces PG17. |
| **Master Prompt 2 (`WEB-UI-02`) — GATE V0 BEFORE Visual Capture** | **BLOCKED_PG17_ENGINE** | `0 / 281` PNGs captured/viewed (`before_viewed=false`). **ZERO** UI libraries installed, **ZERO** Tailwind CSS added, **ZERO** UI redesign started before GATE V0 completes. |

## 2. Pre-Existing Design Hook Notice (Triaged — Left Standing Until Post-V0)
- `CASMS_WebAdmin/src/features/dashboard-clean-core/Dashboard.module.css` (lines 100, 515, 1544, 2000, 2811, etc.) and `CASMS_WebAdmin/src/features/fleet-clean-core/FleetWorkspace.module.css` (line 29) have pre-existing `[side-tab]` border styles from `93837a35` / prior commits (`[attribution unknown]`).
- Neither CSS file was modified in `WEB-CLEAN-01.2`. Per hard prompt constraints ("Giữ UI mới hiện hành", no UI redesign prior to GATE V0), these pre-existing styles are intentionally left untouched and queued for Master Prompt 2 (`WEB-UI-02`) after GATE V0 BEFORE screenshots are captured and visually inspected.

## 3. Single Minimal Owner Action Required to Unblock Everything
Only **one** host prerequisite remains before executing local HF03 restore → Flyway V48..V52 → local `be01a` → real 9-role Playwright E2E → GATE V0 BEFORE screenshot capture & vision review → Master Prompt 2 (`WEB-UI-02`):

- **Option A (Recommended):** Owner authorizes installing official **PostgreSQL 17 side-by-side on port `55432`** (strictly leaving existing PostgreSQL 16 on port `5432` completely untouched).
- **Option B:** Owner starts/provides a working **Docker Desktop** or external local **PostgreSQL 17** instance reachable on loopback (`127.0.0.1`).

Once authorized, execution proceeds immediately without any further legacy cleanup or extra prompts:
1. Provision disposable `casms_be01a_data03_qa` on PG17 (`casms_be01a_ddl` + `casms_be01a_runtime`, loopback only, local secrets outside Git).
2. Import verified `CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` (`196,105` rows) → run real Flyway `V48..V52` → boot local `be01a` (`SePay=false`, notifications `FAIL_CLOSED`, external weather isolated).
3. Run live 9-role + guest Playwright E2E (including F08 fault injections & F09 55-device POS pagination) on clean-core local preview (`5173`/`5174`).
4. Capture & directly inspect every GATE V0 BEFORE PNG (`281` atomic rows, confirmed at runtime) before beginning Master Prompt 2 (`WEB-UI-02`).
