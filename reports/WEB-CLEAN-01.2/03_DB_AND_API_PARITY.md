# 03 — Database & API Parity Verification (`WEB-CLEAN-01.2`)

## 1. Backend Contract Parity (Static Verification vs `75224c7e`, Flyway V52)
- **Backend Repo (Read-Only):** `d:\capstone\CASMS_Backend` @ `75224c7eec3dd10d4af5170ce825474578cde056`
- **V52 Supplier Payables:** `CASMS_WebAdmin` strictly decodes `totalOverdueFinalizedVnd`, `totalFinalizedOutstandingVnd`, and `totalPendingSettlementVnd` from BE canonical payloads without client-side monetary recomputation (`FinanceOverviewView.tsx`, `CleanCoreRoutes.tsx#loadFinanceActionSummary`, `finance-api.ts`).
- **Weather Alerts / Reviews:** `loadOpsWeatherAlertsSummary` queries real BE paginated endpoint `GET /api/ops/weather/alerts` (`OPEN` and `REVIEW_REQUIRED`) with bounded pagination (`pageSize=50`, `maxPages=20`), distinct-ID deduplication, and explicit partial/error surfacing. External live weather provider availability (F05) remains tracked separately from DB/finance/RBAC parity.
- **Suppliers / Shore Confirmations / Ship Models:** `loadFinanceActionSummary`, `loadAsmSupplierSummary`, `loadSupplierShoreConfirmationSummary`, and `loadAdminCatalogHealth` paginate real BE endpoints (`listSuppliers`, `listSupplierShoreConfirmationCruises`, `listShipModels`) instead of assuming page 0 completeness, and strictly evaluate `standardEligibility === 'STANDARD_APPROVED'`.
- **Fleet POS Devices & Placements:** `ShipsWorkspacePage.tsx` uses consistent `size=20` pagination matching BE `GET /api/fleet/ships/{shipId}/devices` and bounded placement lookup (`concurrency=6`) against `GET /api/fleet/ships/{shipId}/device-placements/{placementId}`.

## 2. HF03 QA Dataset Provenance (VERIFIED PRESENT)
- **File:** `d:\CAPSTONE\qa-fixtures\CASMS_DATA03_V47_NATIVE_SQL_HF03.zip`
- **Exact Size:** `57,247,633` bytes
- **Computed SHA-256:** `C03F6EDC6FEE5C8E893D7D12AB236298B8928E96663923B506DC924B5456EC0C`
- **Expected SHA-256:** `c03f6edc6fee5c8e893d7d12ab236298b8928e96663923b506dc924b5456ec0c` (**EXACT MATCH**)
- **Inspected Release Contract (`RELEASE_CONTRACT.json` & `HF03_VERIFICATION.json`):**
  - Revision: `HF03` (baseline `a0853a2f11a6b82d37d25e0d972638b83435e05a`, anchor `2026-12-27T00:00:00+07:00`)
  - Expected rows: `196,105` across `107` tables (`95` populated, `12` empty)
  - Expected public cruises at anchor: `16` (`8` sellable), `26` active destinations (`CD-BC`, `CD-HC` retired)
  - Real GLB archives included & hash-verified: `BHAYA_SOUL_CASMS_IMPORT_CANDIDATE.zip`, `CAPELLA_CRUISE_CASMS_IMPORT_CANDIDATE.zip`
  - Flyway contract included: `B40` through `V47` (`FLYWAY_CONTRACT.csv`), ready for real Flyway `V48..V52` upgrade on PG17.
  - Import scripts present: `AGENT_IMPORT_ONLY.md`, `IMPORT_DATA03_V47.psql`, `sql/F1..F4_NATIVE.sql`, `sql/VERIFY_DATA03.sql`, `prepare_import.py`, `verify_runtime.py`.

## 3. Local PG17 Runtime Restore & Live BE Parity Status — `BLOCKED_PG17_ENGINE`
| Check | Status | Reason / Evidence |
|---|---|---|
| Host PG16 (`postgresql-x64-16`, port `5432`) | **UNTOUCHED** | `be01a/src/main/java/com/casms/coreiam/IsolatedFlywayConfiguration.java:183` enforces `getDatabaseMajorVersion() == 17` and `casms_be01a_*` DB name with `casms_be01a_ddl` / `casms_be01a_runtime` role separation. Guard must NEVER be weakened; host PG16 must NEVER be modified/upgraded. |
| Host PG17 (`C:\Program Files\PostgreSQL\17`) | **ABSENT** | Not installed on host. |
| Docker Desktop | **ABSENT** | `C:\Program Files\Docker\Docker\Docker Desktop.exe` = `False`. |
| HF03 Import + Flyway V48..V52 | **PENDING PG17 AUTH** | Blocked solely on owner authorization to install official PostgreSQL 17 side-by-side on port `55432` (or provide Docker/PG17). |
| Local `be01a` Loopback Startup & Live API Parity | **PENDING PG17 AUTH** | Cannot boot `be01a` against real PG17 + V52 until PG17 is installed/available. |
| Online / Production (`fcraft.io.vn`) | **NOT TOUCHED** | Zero requests, zero logins, zero mutations to online/production systems. |
