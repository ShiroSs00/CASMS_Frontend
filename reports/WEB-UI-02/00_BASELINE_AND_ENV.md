# 00 — WEB-UI-02 Baseline & Environment (`GATE V0 BLOCKED — Atomic Inventory Normalized`)

- **Campaign:** `CASMS WEB-UI-02` (Master Prompt 2: UI/UX Redesign with Real Libraries + Mandatory Vision BEFORE/AFTER Review + Local Production-Like Playwright QA)
- **Date:** 2027-01-03 ICT
- **Frontend Repo / Branch:** `ShiroSs00/CASMS_Frontend`, branch `fix/web-clean-01` (`d:\capstone\CASMS_Frontend_V31`)
- **Active Baseline Checkpoint:** `WEB-CLEAN-01.1` local commit on `fix/web-clean-01` (derived from `63d4779dc6196dbe2d38857ccb7b008c59fdcc6a`; `reports/WEB-CLEAN-01.1/10_FINAL_GATE_AND_V0_HANDOFF.md`)
- **Backend Repo SHA:** `ShiroSs00/CASMS_Backend` @ `75224c7eec3dd10d4af5170ce825474578cde056` (read-only)

## Normalized V0 Coverage Scope (R04 Corrected)
- `01_SCREEN_INVENTORY.csv`: **252 atomic rows** (1 row per `screen_id × role × state × viewport`), splitting all grouped `list_and_detail` / `list_and_studio` entries, `SUPPLIER` commercial/crew/shore variants, separate `/assignments/candidates` roles, auth/404/denied/expired/redirect states, and exact `WB-HOME-01` mapping (`CleanCoreRouteWrappers.tsx#CleanCoreDiscoveryHomeRoute -> CleanCorePublicCruisesPage.tsx (isHome=true)`).
- `SCREENSHOT_MANIFEST.csv`: **252 atomic rows** matching `01_SCREEN_INVENTORY.csv` 1-to-1, all honestly marked `before_viewed=false`, `after_viewed=false`, `visual_status=BLOCKED`.

## GATE V0 Environmental Blockers
1. **PostgreSQL 17 Engine:** Host runs PG16 (`postgresql-x64-16`, untouched); `be01a/IsolatedFlywayConfiguration.java:183` enforces PG17; Docker Desktop is not installed/running on host.
2. **HF03 / V52 QA Dataset:** `CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` (or accepted V52 `.dump`) is not present in workspace.

**ZERO UI source files or UI libraries have been added or redesigned prior to GATE V0 completion.**
