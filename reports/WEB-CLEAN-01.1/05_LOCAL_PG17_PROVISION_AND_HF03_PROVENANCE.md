# 05 — Local PG17 Provisioning & HF03 Provenance (`BLOCKED`)

## 1. PostgreSQL 17 Engine Check
- **Host PostgreSQL:** `postgresql-x64-16` (PostgreSQL 16) is running on `127.0.0.1:5432` — **left completely untouched** (not upgraded, not deleted, not modified).
- **Backend Constraint (`CASMS_Backend/be01a/src/main/java/com/casms/coreiam/IsolatedFlywayConfiguration.java:183`):** Hard-enforces `connection.getMetaData().getDatabaseMajorVersion() == 17` and dedicated `casms_be01a_*` DB name with `casms_be01a_ddl` / `casms_be01a_runtime` separation. **Guard preserved untouched.**
- **Docker Engine Check (outside sandbox):**
  - `docker info --format "{{.ServerVersion}}"` failed: `open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`.
  - `Test-Path "C:\Program Files\Docker\Docker\Docker Desktop.exe"` returned `False`.
  - No local PostgreSQL 17 installation exists under `C:\Program Files\PostgreSQL\` (only `16`).

## 2. HF03 Dataset / V52 Dump Provenance Check
- Searched authorized workspace paths (`d:\capstone`, `CASMS_Backend/database`, `CASMS_Backend/artifacts`, `CASMS_Backend/be01a/artifacts`) without probing personal directories outside workspace.
- **Result:** Neither `CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` (expected 57,247,633 bytes, import doc SHA-256 `c03f6edc6fee5c8e893d7d12ab236298b8928e96663923b506dc924b5456ec0c`) nor `CASMS_DATA03_V47_HF03_FINAL.dump` nor a V52 accepted dump is present in workspace.

## 3. Minimal Owner Action Required to Unblock R02 + Live E2E + V0
1. **Provide PG17 engine:** Start/install Docker Desktop (for `postgres:17-alpine` on `127.0.0.1:55432`) **or** explicitly authorize installing PostgreSQL 17 side-by-side on port `55432` alongside PG16.
2. **Place dataset in workspace:** Copy `CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` (or an accepted V52 `.dump` + SHA-256 sidecar) into `d:\capstone\qa-fixtures\` so the agent can verify checksum, run `prepare_import.py --verify-only` + `IMPORT_DATA03_V47.psql` + official Flyway `V48..V52`, start local `be01a` on loopback `:8080`, execute live 9-role Playwright E2E, and capture/review all 252 atomic V0 BEFORE screenshots.
