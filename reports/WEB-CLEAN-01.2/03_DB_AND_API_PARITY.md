# 03 — Local PG17 Database Restore, Flyway V52 & Live API Parity (`PASS`)

## 1. Side-by-Side PostgreSQL 17.12 Provisioning (Host PG16 Untouched)
- **Official Binary Distribution:** EnterpriseDB PostgreSQL `17.12-1` Windows x64 (`d:\CAPSTONE\pg17\pgsql\bin\postgres.exe`)
- **Binding:** `listen_addresses = '127.0.0.1'`, `port = 55432` (loopback only)
- **Host PG16 (`port 5432`):** Strictly untouched; zero service, registry, port, or database modifications.
- **Database & Least-Privilege Roles:** `casms_be01a_data03_qa` owned by `casms_be01a_ddl`, runtime queries executed by `casms_be01a_runtime` (`NOSUPERUSER NOCREATEDB NOCREATEROLE`, no `CREATE` on `public`/`casms_core`), passing `IsolatedFlywayConfiguration.java` without any backend modification.

## 2. HF03 Native SQL Import & Flyway B40–V52 Verification
- **Source Package:** `d:\CAPSTONE\qa-fixtures\CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` (`57,247,633` bytes, SHA-256 `C03F6EDC6FEE5C8E893D7D12AB236298B8928E96663923B506DC924B5456EC0C`)
- **Manifest Verification (`prepare_import.py`):** `PACKAGE_SHA256_PASS=126`, `BHAYA_SOUL_ASSET_SHA_PASS`, `CAPELLA_CRUISE_ASSET_SHA_PASS`, `LOCAL_CREDENTIALS_CREATED=54` (stored privately outside Git).
- **Pre-Import Flyway `B40 + V41..V47`:** Applied via `casms-be01a-0.0.1-SNAPSHOT.jar --spring.flyway.target=47` — all 8 checksums matched `FLYWAY_CONTRACT.csv` bit-for-bit (`40:-79344254`, `41:220170717`, `42:1569692058`, `43:1025518274`, `44:1129286435`, `45:623199981`, `46:37121133`, `47:-1027431378`).
- **Atomic Native Import (`IMPORT_DATA03_V47.psql`):**
  - `expected_total_rows`: **196,105**
  - `compared_voyages`: **234** (`COMPLETED=204`, `APPROVED=16`, `DRAFT=4`, `PENDING_APPROVAL=4`, `CANCELLED=4`, `IN_PROGRESS=2`)
  - `roles`: **9** canonical V25 `HumanRole`s (`ADMIN=1`, `OPERATIONS_MANAGER=2`, `CRUISE_MANAGER=3`, `ACTIVITY_SERVICE_MANAGER=3`, `SHIP_MANAGER=8`, `STAFF_MANAGER=8`, `FINANCE_OFFICER=2`, `SUPPLIER=26`, `PASSENGER=3,127`)
  - Verifiers: **`HF02_BOUNDARY_AND_SNAPSHOT_PASS`**, **`HF03_CATALOG_AND_SNAPSHOT_CONTENT_PASS`**, `HF03_IMPORT_EXIT=0`.
- **Post-Import Flyway `V48..V52`:** Applied cleanly via real `be01a` boot (`13/13` migrations `40..52`, `success=t`, Hibernate `ddl-auto=validate` PASS).

## 3. Live Runtime Smoke & Finance V52 SQL-vs-HTTP Parity
- **`verify_runtime.py --base http://127.0.0.1:8080/api` (`EXIT=0`):**
  - `LOGIN_API_PASS 54 roles 9`
  - `READINESS_HTTP_PASS=234/234; itinerary/inspection/approved readiness failures= 0`
  - `PUBLIC_CATALOG_JSON_PASS 16 sellable 8` (at `2027-01-03 ICT`, `transactionReady=false` with `SePay=false`)
  - `DATA03_RUNTIME_SMOKE_PASS`
- **`scripts/verify-hf03-v52-parity.py --base-url http://127.0.0.1:8080` (`EXIT=0`):**
  - `suppliersCount=26`, `grainsCount=1,083`, `mismatches=[]`, `status="PASS"`
  - Exact `0` delta across all 10 financial ledger totals:
    - `paidVnd`: `9,047,621,000`
    - `approvedSettlementVnd`: `9,772,904,500`
    - `outstandingFinalizedVnd`: `725,283,500`
    - `plannedCommittedVnd`: `568,549,000`
    - `inProgressVnd`: `132,680,500`
    - `pendingSettlementVnd`: `1,133,082,500`
    - `unsettledAndCommittedVnd`: `1,834,312,000`
    - `totalOpenObligationVnd`: `2,559,595,500`
    - `overdueFinalizedVnd`: `0`
    - `unknownDueDateOutstandingVnd`: `725,283,500`

## 4. `PORT_OPERATIONS_OFFICER` Role Coverage Audit
- **Verified against BOTH `CASMS_Backend` (`HumanRole.java`, `casms_core.app_user` HF03) and `CASMS_WebAdmin` (`src/shared/api/clean-core-roles.ts`, `src/app/clean-core-router.tsx`):**
  - There is **NO** `PORT_OPERATIONS_OFFICER` enum in V25 `HumanRole` and **NO** `/port-ops` route.
  - Port Operations is canonically split across two V25 roles, BOTH live-tested in E2E and visually reviewed in GATE V0:
    1. **`STAFF_MANAGER` (`/staff`)**: Active execution of Port Operations (actual arrivals/departures, timing incidents, estimated updates, offline review modal) — verified in `E2E-07` & `STAFF-OPS`.
    2. **`OPERATIONS_MANAGER` (`/ops/port-operations`)**: Read-only Port Operations monitoring per BE PR #163 — verified in `E2E-08` & `OPS-PORTOPS`.
  - Navigating to legacy/non-existent `/port-ops` fails closed to `Not Available` (`E2E-08`).

## 5. External Provider Boundaries (Honest Isolation)
- Local `be01a` ran with `coreiam.sepay.enabled=false`, `COREIAM_OTP_MODE=FAIL_CLOSED`, and `coreiam.weather.external-enabled=false`. Live SePay webhook, real SMS/SMTP OTP, and external weather provider (F05) remain cleanly isolated outside local QA scope. Online `fcraft.io.vn` was never touched.
