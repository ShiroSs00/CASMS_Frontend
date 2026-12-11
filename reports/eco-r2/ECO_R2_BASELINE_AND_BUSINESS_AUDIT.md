# ECO-R2-00 — Baseline & Business Audit Report

**Date:** 2026-12-11
**Scope:** `CASMS_Backend` (`d833d6d7`), `CASMS_Frontend` (`d23136c9`, `CASMS_WebAdmin` primary, `CASMS_WebBooking` regression protection; `CASMS_MobileApp` OUT OF SCOPE).

## 1. Git & Environment Safety Audit
- `CASMS_Backend`: branch `main...origin/main`, HEAD `d833d6d7`, zero tracked modifications prior to ECO-R2, latest Flyway migrations `V63` (native) / `V213` (legacy).
- `CASMS_Frontend`: branch `main...origin/main`, HEAD `d23136c9`, zero tracked modifications prior to ECO-R2, local untracked helper/report files preserved untouched.
- No new worktrees created; no `reset --hard`, `git clean`, force push, or blind stash used.

## 2. AS-IS / TO-BE Reconciliation Matrix

| Area / Artifact | Status (Before ECO-R2) | ECO-R1 Preserved | ECO-R2 Residual Delta Implemented |
|---|---|---|---|
| `CruiseEconomicsAssumption` | PARTIALLY IMPLEMENTED | Room mix JSON, package count/net, min pax, revision, note | Added `room_mix_mode`, `package_forecast_mode`, `min_passengers_mode`, `forecast_package_id` (`V64`/`V214`) with `MANUAL` backfill for existing rows |
| `Cruise.operating_budget_vnd` | PARTIALLY IMPLEMENTED | Whole-VND validation, revision, audit event | Added `operating_budget_mode`, `operating_budget_contingency_pct` (`V64`/`V214`), automatic recommendation + independent reset |
| `evaluateRoomMix()` / `loadCabinForecastLimits()` | ALREADY IMPLEMENTED | Single/double capacity, `min_occupancy`, real `AVAILABLE` cabins | Reused canonically inside new deterministic `recommendRoomMix()` |
| `loadCruiseBundleOptions()` | ALREADY IMPLEMENTED | Auto-voucher without code, code-gated voucher excluded | Reused inside `recommendPackageForecast()` (0 bundles -> 0; 1 bundle -> per-cabin; >1 bundles -> conservative 0, never average) |
| `aggregateCruiseCostsVnd()` | ALREADY IMPLEMENTED | Unified VND engine, ALL_IN dedup, `supply_assignment_id` dedup, baseline insurance, menu COGS, draft reference rates | Added `EQUIPMENT` category mapping and `reconcileNineCategories()` 9-category summary reconciling strictly to `totalCostVnd` |
| `computeEconomicsForecast()` | PARTIALLY IMPLEMENTED | BigDecimal break-even, profit, margin, blockers | Resolves AUTO vs MANUAL per group, exposes 9 categories, recommended/effective budget & min pax, and warnings |
| `CruiseMainflowService.planBlockers()` / `planSnapshot()` | PARTIALLY IMPLEMENTED | `ECONOMICS_FORECAST_INVALID`, `PREPARATION_BUDGET_REQUIRED`, V3 snapshots | Accepts valid AUTO effective budget without circular handoff; records `economicsSnapshotV3` at submit/approve |
| `CrmEconomics.tsx` / `CrmForecastAssumptionForm.tsx` / `CrmDossierSummary.tsx` | PARTIALLY IMPLEMENTED | Readback verification, actor-scoped isolation, room-mix validation | Progressive-disclosure 4-card **Phương án dự báo**, single-group **Khôi phục đề xuất**, 9-category cost bars, Vietnamese business terminology |
| `CASMS_MobileApp` | OUT OF SCOPE | Untouched | Zero files modified |
