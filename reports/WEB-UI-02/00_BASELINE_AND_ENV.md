# 00 — WEB-UI-02 Baseline & Environment (`GATE V0 BLOCKED — Post-Merge F08/F09/F10 Ready, PG17 Auth Pending`)

- **Campaign:** `CASMS WEB-UI-02` (Master Prompt 2: UI/UX Redesign with Real Libraries + Mandatory Vision BEFORE/AFTER Review + Local Production-Like Playwright QA)
- **Date:** 2027-01-03 ICT
- **Frontend Repo / Branch:** `ShiroSs00/CASMS_Frontend`, branch `fix/web-clean-01.2` (`d:\capstone\CASMS_Frontend_V31`)
- **Merged `main` Base SHA:** `1c49d3539fc75839f192d797c706c8e6c59ce58d` (includes `93837a35` dashboard redesign + `7d7ddf0e` `fix/web-clean-01`)
- **Active Post-Merge Baseline Code SHA:** `e7ea8c9f1c049f90645fbe3f4f50fcf7a05012db` (branch `fix/web-clean-01.2`, F08/F09/F10 verified green `302/302`)
- **Backend Repo SHA:** `ShiroSs00/CASMS_Backend` @ `75224c7eec3dd10d4af5170ce825474578cde056` (Flyway V52, read-only)

## Normalized V0 Coverage Scope (F10 Updated Post-Merge `93837a35`)
- `01_SCREEN_INVENTORY.csv`: **281 atomic rows** (1 row per `screen_id × role × state × viewport`), including:
  - All 8 merged post-redesign `CASMS_WebAdmin` role dashboards (`ADMIN`, `OPERATIONS_MANAGER`, `FINANCE_OFFICER`, `ACTIVITY_SERVICE_MANAGER`, `CRUISE_MANAGER`, `SHIP_MANAGER`, `STAFF_MANAGER`, `SUPPLIER` commercial/crew/shore) plus F08 partial/warning/error states.
  - All `CASMS_WebAdmin` compatibility redirects (`/`, `/admin`, `/ops`, `/cruise-manager`, `/ship`, `/asm`, `/finance`, `/supplier`, `/supplier/workspace`).
  - All `CASMS_WebBooking` compatibility redirects split into 4 individual rows (`/activate-passenger`, `/check-in`, `/lookup`, `/me`) plus merged post-redesign `/my-trips` states.
- `SCREENSHOT_MANIFEST.csv`: **281 atomic rows** matching `01_SCREEN_INVENTORY.csv` 1-to-1, all honestly marked `before_viewed=false`, `after_viewed=false`, `visual_status=BLOCKED`.
- *Note:* Final runtime denominator (`281`) will be re-confirmed against live rendered routes/tabs/modals during GATE V0 execution once PG17 is unblocked.

## GATE V0 Environmental Prerequisites Status
1. **HF03 QA Dataset — RESOLVED & VERIFIED:** `d:\CAPSTONE\qa-fixtures\CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` (`57,247,633` bytes, SHA-256 `C03F6EDC6FEE5C8E893D7D12AB236298B8928E96663923B506DC924B5456EC0C` — exact match).
2. **Playwright Chromium Runtime — RESOLVED & VERIFIED:** `%LOCALAPPDATA%\ms-playwright\chromium-1255` already present on host.
3. **PostgreSQL 17 Engine — SOLE REMAINING BLOCKER:** Host runs PG16 (`postgresql-x64-16` on port `5432`, strictly untouched); `be01a/IsolatedFlywayConfiguration.java:183` hard-enforces PG17; Docker Desktop is absent. Awaiting explicit owner authorization to install official PostgreSQL 17 side-by-side on port `55432` (or provide Docker/PG17).

**ZERO UI libraries, ZERO Tailwind CSS, and ZERO UI redesign edits have been started prior to GATE V0 completion.**
