# 00 — WEB-CLEAN-01.2 Baseline & Scope

- **Campaign:** `CASMS WEB-CLEAN-01.2` (Post-merge residual fixes F08/F09/F10 + local QA DB unblock check + WEB-UI-02 V0 readiness handoff)
- **Date:** 2027-01-03 ICT
- **Frontend Clean Worktree:** `d:\capstone\CASMS_Frontend_V31`
- **Active Branch:** `fix/web-clean-01.2`
- **Merged Base `main` SHA:** `1c49d3539fc75839f192d797c706c8e6c59ce58d` (`Merge branch 'fix/web-clean-01' into main`)
- **Prior `fix/web-clean-01` SHA:** `7d7ddf0e95f4c7c35ade0f9af2d76f31eb9a9160` (0 diff vs `main` merge commit)
- **Dashboard Redesign Merge on `main`:** `93837a35` (`Merge branch 'feat/fe-dashboard-ux-redesign-20270102' into main`) — preserved as current baseline UI; functional F08 defects fixed in-place without reverting redesign.
- **Original Audit Baseline FE SHA:** `63d4779dc6196dbe2d38857ccb7b008c59fdcc6a`
- **Backend `main` SHA (Read-Only):** `75224c7eec3dd10d4af5170ce825474578cde056` (`ShiroSs00/CASMS_Backend`, Flyway V52, includes PR #164/#165)
- **Untouched Dirty Worktree:** `d:\capstone\CASMS_Frontend` (`fix/feqa-final-20261228-1930`, 15 Mobile files) — completely untouched.

## Scope & Hard Constraints Observed
- Modified ONLY `CASMS_WebAdmin`, `CASMS_WebBooking` (verified, no src drift needed), `reports/WEB-CLEAN-01.1/` (F10 metadata row correction), `reports/WEB-CLEAN-01.2/`, and `reports/WEB-UI-02/`.
- **Zero edits** to `CASMS_MobileApp`, Backend Java/SQL, DB schema, `vercel.json`, online/production `fcraft.io.vn`, or AWS resources.
- **Zero UI libraries or Tailwind CSS added** prior to GATE V0 completion.
- **Zero push/merge/deploy** performed without explicit owner approval.
- **Zero PostgreSQL 17 installation** or host PG16 (`postgresql-x64-16` on port `5432`) modification performed without explicit owner authorization.

## Local Environment & Dataset Status (Verified 2027-01-03)
| Prerequisite | Status | Evidence |
|---|---|---|
| HF03 QA Dataset ZIP | **VERIFIED PRESENT** | `d:\CAPSTONE\qa-fixtures\CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` — exact size `57,247,633` bytes; SHA-256 `C03F6EDC6FEE5C8E893D7D12AB236298B8928E96663923B506DC924B5456EC0C` (100% match with documented SHA-256). |
| Local Playwright Chromium Cache | **VERIFIED PRESENT** | `%LOCALAPPDATA%\ms-playwright` contains `chromium-1255`, `chromium_headless_shell-1255`, `ffmpeg-1013`, `winldd-1007`. |
| Host PostgreSQL 16 (`5432`) | **PRESENT (UNTOUCHED)** | `C:\Program Files\PostgreSQL\16` — rejected by BE `IsolatedFlywayConfiguration.java:183` which strictly requires PG major version `17`. |
| PostgreSQL 17 Engine / Docker Desktop | **BLOCKED (AWAITING OWNER AUTH)** | Neither `C:\Program Files\PostgreSQL\17` nor `C:\Program Files\Docker\Docker\Docker Desktop.exe` exists on host. Requires owner authorization to install official PG17 side-by-side on port `55432` (leaving PG16 untouched) or provide Docker/PG17. |
