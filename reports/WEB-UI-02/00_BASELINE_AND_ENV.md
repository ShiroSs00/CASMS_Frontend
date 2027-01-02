# 00 — WEB-UI-02 Baseline & Environment (`GATE V0 COMPLETE — 281/281 BEFORE PNGs Vision-Reviewed`)

- **Campaign:** `CASMS WEB-UI-02` (Master Prompt 2: UI/UX Redesign with Real Libraries + Mandatory Vision BEFORE/AFTER Review + Local Production-Like Playwright QA)
- **Date:** 2027-01-03 ICT
- **Frontend Repo / Branch:** `ShiroSs00/CASMS_Frontend`, branch `fix/web-clean-01.2` (`d:\capstone\CASMS_Frontend_V31`)
- **Merged `main` Base SHA:** `1c49d3539fc75839f192d797c706c8e6c59ce58d`
- **Active Post-Merge Baseline Code SHA:** `e7ea8c9f1c049f90645fbe3f4f50fcf7a05012db` (`302/302` unit/contract PASS + `14/14` live Playwright E2E PASS)
- **Backend Repo SHA:** `ShiroSs00/CASMS_Backend` @ `75224c7eec3dd10d4af5170ce825474578cde056` (Flyway V52, read-only)

## GATE V0 Live Environment (All Prerequisites Verified & Executed)
1. **PostgreSQL 17.12 (Official EDB Side-by-Side):** `127.0.0.1:55432`, database `casms_be01a_data03_qa`, DDL/runtime role separation (`casms_be01a_ddl` / `casms_be01a_runtime`). Host PG16 (`5432`) strictly untouched.
2. **HF03 QA Dataset:** `d:\CAPSTONE\qa-fixtures\CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` (`196,105` rows imported, Flyway `B40..V52` applied, `54/54` logins, `234/234` readiness, `0` Finance V52 parity deltas).
3. **Production Previews:** `CASMS_WebAdmin` (`http://127.0.0.1:5174`) & `CASMS_WebBooking` (`http://127.0.0.1:5173`) proxying `/api` to local `be01a` (`http://127.0.0.1:8080`).

## GATE V0 BEFORE Coverage & Direct Vision Review Status
- `01_SCREEN_INVENTORY.csv`: **281 atomic rows** — **281 / 281 `BEFORE_CAPTURED_AND_VIEWED`**.
- `SCREENSHOT_MANIFEST.csv`: **281 atomic rows** — **281 / 281 `before_viewed=true`**, every PNG stored under `screenshots/before/<atomic_id>.png` and directly opened & visually inspected by the agent with specific UI/UX observations (`visual_status=BEFORE_REVIEWED_READY_FOR_REDESIGN`).
- Visual Audit & Redesign Plan: See `02_BEFORE_VISUAL_AUDIT_AND_REDESIGN_PLAN.md`.

**ZERO UI libraries, ZERO Tailwind CSS, and ZERO UI redesign edits have been performed yet — GATE V0 is now cleanly closed and ready for Master Prompt 2 redesign.**
