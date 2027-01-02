# 00 — CASMS WEB-CLEAN-01.1 Baseline

- **Campaign:** `CASMS WEB-CLEAN-01.1` (Independent Audit Residual Closure + Local PG17 QA Unblock Attempt + V0 Handoff Normalization)
- **Date:** 2027-01-03 ICT
- **Frontend Repo:** `ShiroSs00/CASMS_Frontend` (worktree `d:\capstone\CASMS_Frontend_V31`, branch `fix/web-clean-01`)
  - **Audit Base SHA (`main`):** `63d4779dc6196dbe2d38857ccb7b008c59fdcc6a`
  - **Prior Local Checkpoint SHA (`WEB-CLEAN-01`, local-only):** `b463a0b734e99714b5e090a60fcc174434007566` *(not pushed to GitHub by design per no-push rule)*
  - **Untouched Worktrees:** User's dirty Mobile branch `fix/feqa-final-20261228-1930` in `d:\capstone\CASMS_Frontend` preserved completely untouched.
- **Backend Repo:** `ShiroSs00/CASMS_Backend` @ `75224c7eec3dd10d4af5170ce825474578cde056` (read-only; Flyway `V52`; 0 files edited)
- **Scope Guardrails:** Zero edits to `CASMS_MobileApp`, Backend Java/SQL, `vercel.json`, or UI libraries. Zero online/production API mutations.

## Host Environment & Tooling Provenance
- **Node.js / npm:** `v24.18.0` / `11.16.0`
- **Java / Maven:** OpenJDK Temurin `21.0.12.1` LTS / Apache Maven `3.9.16`
- **Playwright / Chromium:** `ms-playwright\chromium-1255` installed
- **PostgreSQL on host:** Windows service `postgresql-x64-16` (PG 16) listening on `127.0.0.1:5432` — **not touched**; `be01a/IsolatedFlywayConfiguration.java:183` strictly enforces `PG 17`.
- **Docker Engine:** CLI `29.10.1` present, **Docker Desktop not installed** (`C:\Program Files\Docker\Docker\Docker Desktop.exe` = `False`) and daemon pipe `//./pipe/dockerDesktopLinuxEngine` unavailable.
- **HF03 Dataset / V52 Dump:** Neither `CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` nor `CASMS_DATA03_V47_HF03_FINAL.dump` (nor a V52 dump) is present in `d:\capstone`.
