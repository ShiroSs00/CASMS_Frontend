# 06 — DB & API Parity (`Static Contract Verified / Live Local Runtime BLOCKED`)

## 1. Static BE V52 Contract Parity (Verified Against `CASMS_Backend@75224c7e`)
- **Finance Supplier Payables (`ReportingSettlementDtos.java` L256–280 ↔ `finance-ops-api.ts`):** All 6 base fields + 9 page canonical fields + 8 row canonical fields decoded strictly as safe integers; partial canonical payloads, malformed rows, strings, `null`/`NaN`/unsafe ints rejected fail-closed.
- **Fleet Areas & Devices Pagination (`ShipsWorkspacePage.tsx` + `fleet-stage2-helpers.ts`):** Both `refreshAreasOnly` and `refreshDevicesOnly` enforce canonical multi-page loading with duplicate-ID detection, total-drift detection, server smaller-page-size compatibility, abort-on-ship-switch, and explicit partial banners.
- **Cruise Studio Onboard Candidates (`CleanCoreRoutes.tsx` + `StudioResourcesTab.tsx`):** Zero `.catch(() => [])` swallowing on areas, ship-included offerings, or supplier menus; unknown area blocks readiness.
- **Vite Local Proxy Contract (`vite.config.ts` in both apps):** Confirmed `CASMS_CLEAN_CORE_API_TARGET=http://127.0.0.1:<port>` + `VITE_API_BASE_URL=/api`; remote hosts rejected in dev/preview; `vercel.json` untouched.

## 2. Live Local DB & API Runtime Parity Status: **BLOCKED**
- Cannot execute live Flyway `V48..V52` upgrade, 9-role login parity, or supplier statement/ledger DB-to-UI parity until owner provides local PostgreSQL 17 engine + `CASMS_DATA03_V47_NATIVE_SQL_HF03.zip` (or accepted V52 dump). See `05_LOCAL_PG17_PROVISION_AND_HF03_PROVENANCE.md`.
- **Zero claims of runtime verification are made without live local DB execution.**
