# 04 — File Fix & Residual Coverage Register (`WEB-CLEAN-01.1`)

## 1. R01 — Rescued & Ported Active Clean Core Regression Tests (9 files, 71 tests restored/ported)

All 89 originally deleted test/fixture files from `WEB-CLEAN-01` were re-audited via AST/import verification against active `src/` files (`01_DELETED_TEST_COVERAGE_MAPPING.csv`):

| File | Action | Tests Preserved | Details |
|---|---|---:|---|
| `CASMS_WebAdmin/tests/clean-core-p02-be-integration.test.mjs` | **RESTORED & WIRED** | 6 | Restored verbatim from `63d4779d`; wired into `package.json` `test:clean-core`. PASS 6/6. |
| `CASMS_WebAdmin/tests/clean-core-p02-r2.test.mjs` | **RESTORED & WIRED** | 6 | Restored verbatim from `63d4779d`; wired into `test:clean-core`. PASS 6/6. |
| `CASMS_WebAdmin/tests/clean-core-p02-r3.test.mjs` | **RESTORED & WIRED** | 2 | Restored verbatim from `63d4779d`; wired into `test:clean-core`. PASS 2/2. |
| `CASMS_WebAdmin/tests/clean-core-p02-ux01.test.mjs` | **RESTORED & WIRED** | 15 | Restored verbatim from `63d4779d`; wired into `test:clean-core`. PASS 15/15. |
| `CASMS_WebAdmin/tests/clean-core-ui-sync-20261229.test.mjs` | **RESTORED & WIRED** | 21 | Restored verbatim from `63d4779d`; wired into `test:clean-core`. PASS 21/21. |
| `CASMS_WebAdmin/tests/pux03-date-draft-integrity.test.mjs` | **RESTORED & WIRED** *(bonus catch)* | 4 | Discovered during full 89-file audit: 100% active imports (`VietnameseDateField`, `DateTime24Field`, `journey-time`). Restored & wired. PASS 4/4. |
| `CASMS_WebAdmin/tests/pux04-keyboard-accessibility.test.mjs` | **RESTORED & WIRED** | 3 | Restored verbatim from `63d4779d`; wired into `test:clean-core`. PASS 3/3. |
| `CASMS_WebAdmin/tests/pux02-time-precision.test.mjs` | **PORTED ACTIVE & WIRED** | 5 | Ported 5/6 active tests covering `journey-time.ts`, `Time24Field.tsx`, `DateTime24Field.tsx`; omitted only retired legacy `DayPane`/`CruiseDateTimeFields` assertions without restoring any legacy `src/`. PASS 5/5. |
| `CASMS_WebBooking/tests/clean-core-ui-sync-20261229.test.mjs` | **RESTORED & UPDATED** | 9 | Restored from `63d4779d`; updated 1 stale regex in `FE-BOOK-05` to match current `CleanCorePersonalTripPage.tsx` `if (trip?.cruiseTitle) { document.title = ... }` guard (behavioral assertion preserved). Wired into WebBooking `test:clean-core`. PASS 9/9. |

The remaining **80** deleted test/fixture files were confirmed 100% legacy (targeting retired pre-Clean-Core modules).

## 2. R01.4 — F04 (`ADM-05`) Residual Hardening (`refreshDevicesOnly` + Duplicate/Total Drift + Smaller Server Page Size)
- **`CASMS_WebAdmin/src/features/fleet-clean-core/fleet-stage2-helpers.ts`**:
  - Generalized `loadAllFleetCollectionCanonical<T>` and exported both `loadAllShipAreasCanonical` and `loadAllShipDevicesCanonical`.
  - Added fail-closed detection for **duplicate IDs across pages**, **total drift between pages**, **empty first page when `total > 0`**, and **server-enforced smaller page sizes** (keeps advancing pages until `merged.length >= expectedTotal`).
- **`CASMS_WebAdmin/src/features/fleet-clean-core/ShipsWorkspacePage.tsx`**:
  - Hardened `refreshDevicesOnly(shipId)`: replaced single-page `size: 20` and silent `catch {}` with `loadAllShipDevicesCanonical`, dedicated `refreshDevicesAbortRef` (aborts on ship switch), `Promise.allSettled` for `getDevicePlacement` (counts failed placement syncs instead of silent drop), and explicit `devicesPartialError` warning banner + "Tải lại thiết bị" Retry button.
- **`CASMS_WebAdmin/tests/clean-core-web-clean-01.test.mjs`**:
  - Expanded F04 tests to cover server smaller page size, duplicate ID fail-closed, total drift fail-closed, `loadAllShipDevicesCanonical` (`>20` devices, page 2 HTTP 503 partial), and `ShipsWorkspacePage.tsx` `refreshDevicesAbortRef` / `devicesPartialError` wiring.

## 3. R03 — 90 Legacy Playwright Files Cleaned (`07_PLAYWRIGHT_INVENTORY_AND_E2E.csv`)
- Audited all 90 files (`88` WebAdmin + `2` WebBooking): **0** referenced any Clean Core route, **14** imported deleted legacy `src/` files, **6** targeted retired legacy routes, and `@playwright/test` is not installed in either app's `package.json`.
- Removed all 90 proven-legacy Playwright files via `git rm`, eliminating all 90 `BLOCKED` entries from the file inventory.

## 4. R04 — Normalized Atomic Prompt 2 V0 Screen Inventory (`reports/WEB-UI-02/`)
- Fixed incorrect `WB-HOME-01` component mapping to verified `CASMS_WebBooking/src/app/CleanCoreRouteWrappers.tsx#CleanCoreDiscoveryHomeRoute -> CleanCorePublicCruisesPage.tsx (isHome=true)`.
- Split all grouped `list_and_detail` / `list_and_studio` entries into separate real routes and expanded `01_SCREEN_INVENTORY.csv` + `SCREENSHOT_MANIFEST.csv` to **252 atomic rows** (1 row per `screen_id × role × state × viewport`).
