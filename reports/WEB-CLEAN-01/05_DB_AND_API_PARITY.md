# 05 — DB & API Parity Report

## 1. Static BE V52 Contract Parity (Verified Directly Against `CASMS_Backend@75224c7e`)
- **Supplier Payables (`ReportingSettlementDtos.java` L256–280):**
  - `SupplierPayablesPage`: verified exact 6 base fields (`totalAccruedPayableVnd`, `totalPaidVnd`, `totalOutstandingVnd`, `totalSuppliers`, `page`, `size`) + 9 canonical V52 fields (`totalFinalizedApprovedVnd`, `totalFinalizedOutstandingVnd`, `totalPendingSettlementVnd`, `totalPlannedCommittedVnd`, `totalInProgressVnd`, `totalOpenObligationVnd`, `totalDiscrepancyVnd`, `totalOverdueFinalizedVnd`, `totalUnknownDueDateOutstandingVnd`).
  - `SupplierPayableSummaryRow`: verified exact 3 identity fields (`supplierId`, `supplierName`, `supplierKind`) + 6 base fields + 8 canonical V52 fields (`plannedCommittedVnd`, `inProgressVnd`, `pendingSettlementVnd`, `outstandingFinalizedVnd`, `totalOpenObligationVnd`, `adjustmentVnd`, `overdueFinalizedVnd`, `unknownDueDateOutstandingVnd`).
  - `finance-ops-api.ts` now decodes all amounts strictly as safe integers (matching Java `long`) with zero silent fallback to `0` and zero competing FE balance calculation.
- **Weather Monitoring (`WeatherProviderAdapter.java` L77–120, `WeatherMonitoringService.java`):**
  - Confirmed `AVAILABLE` / `STALE` / `UNAVAILABLE` / `OUTSIDE_HORIZON` contract and fail-closed default `casms.weather.open-meteo.enabled=false`.
- **Vite Proxy Safety (`vite.config.ts` in both apps):**
  - Confirmed `backend-clean-core` mode enforces `VITE_API_BASE_URL="/api"` and explicit loopback `CASMS_CLEAN_CORE_API_TARGET` (rejects remote hosts such as `fcraft.io.vn` in local dev/preview).

## 2. Live Local PostgreSQL 17 + Backend QA Runtime Status: **BLOCKED**
Per Section 4 guardrails (never fabricate live DB data, never mutate `fcraft.io.vn` production):
- `psql` is not installed on the local host and no PostgreSQL service is listening on `5432`/`5433`.
- Docker daemon is not running (`open //./pipe/docker_engine: The system cannot find the file specified`).
- No local backend process is listening on `8080`/`8081`.
- No owner-provided `.sql`/`.dump` QA database snapshot was found in `d:\capstone`.
- **Action required from owner to unblock live E2E:** Start Docker Desktop / local PostgreSQL 17, provide the sanitized QA DB dump (Flyway V52), and run local BE (`be01a`) on a loopback port so 8-role + passenger + guest browser E2E against local preview (`5173`/`5174`) can be executed.
