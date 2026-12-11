# ECO-R2 — Backend Implementation Report

**Repository:** `CASMS_Backend` (merged on latest `origin/main` `667abdd8`)
**Contract Manifest:** [ECO_R2_BE_CONTRACT_MANIFEST.md](file:///c:/Users/quanh/OneDrive/Máy tính/CASMS_Backend/reports/eco-r2/ECO_R2_BE_CONTRACT_MANIFEST.md)

## 1. Production Files Changed
- `src/main/resources/db/migration/V68__eco_r2_auto_forecast_modes.sql` (new additive native migration)
- `src/main/resources/db/legacy-migration/V218__eco_r2_auto_forecast_modes.sql` (new additive legacy migration)
- `src/main/java/com/casms/ship/entity/Cruise.java` (mapped `operating_budget_mode`, `operating_budget_contingency_pct`)
- `src/main/java/com/casms/ship/service/CruisePreparationService.java` (per-group `ForecastMode`, `recommendRoomMix`, `recommendPackageForecast`, `reconcileNineCategories`, `resolveOperatingBudget`, `resetForecastAssumptionGroup`, `resetOperatingBudgetToAuto`, `effectiveOperatingBudgetVnd`, `economicsSnapshotForPlan`)
- `src/main/java/com/casms/ship/controller/CruisePreparationController.java` (additive request fields + `POST /economics-assumption/{group}/reset` + `POST /operating-budget/reset`)
- `src/main/java/com/casms/ship/service/CruiseMainflowService.java` (`planBlockers()` AUTO budget gate + `planSnapshot()` `economicsSnapshotV3`)
- `src/test/resources/flyway/migration-checksums.properties` (locked `V64` & `V214` checksum `775276719`)
- `src/test/java/com/casms/ship/service/CruiseEconomicsForecastAuditTest.java` (4 ECO-R1 tests preserved + 4 ECO-R2 unit tests added)

## 2. Automatic Recommendation Rules
1. **Cabin Mix (`recommendRoomMix`)**: Deterministic minimum feasible rooms `R` satisfying real single/double capacity and `minimum_occupancy`, distributed proportionally to available cabin inventory via Hamilton largest-remainder with stable tie-breaking (`INTERIOR`, `OCEAN_VIEW`, `BALCONY`, `SUITE`), re-verified by canonical `evaluateRoomMix()`. Returns blockers when capacity is insufficient or passengers are unset; never mutates inventory or creates holds.
2. **Package Forecast (`recommendPackageForecast`)**: 0 priced bundles → conservative `0` (`NO_ELIGIBLE_PACKAGE`); 1 priced bundle → per-cabin count matching ECO-R1 (`SINGLE_CRUISE_BUNDLE_PER_CABIN`); >1 priced bundles → conservative `0` (`MULTIPLE_BUNDLES_CONSERVATIVE_ZERO`, never averages prices).
3. **Unified Cost & 9-Category Reconciliation (`reconcileNineCategories`)**: Reuses single canonical `aggregateCruiseCostsVnd()`; maps all detail groups into 9 business categories (`VESSEL`, `FUEL`, `PORT`, `WORKFORCE`, `SERVICE`, `ACTIVITY`, `INSURANCE`, `EQUIPMENT`, `OTHER`) with `sum(amountVnd) == totalCostVnd` and explicit `dataStatus` (`RECORDED`, `ZERO_RECORDED`, `NO_COST`, `INCOMPLETE`).
4. **Operating Budget (`resolveOperatingBudget`)**: `ceil(totalCostVnd * (1 + contingencyPct / 100))` with default `contingencyPct = 0` (never invents arbitrary percentages; never circularly adds budget into cost; never sets 0 or 1 VND to bypass gates). Distinguishes `COMPLETE_BASIS`, `PRELIMINARY`, and `INSUFFICIENT_DATA`.
5. **Minimum Operational Passengers**: Recommends finite financial break-even (`CEILING` BigDecimal formula) when available; never invents fake numbers when contribution ≤ 0 or data is incomplete; warns (`MIN_PASSENGERS_BELOW_BREAK_EVEN`, `BREAK_EVEN_EXCEEDS_CAPACITY`) without overwriting manual overrides.

## 3. Test Verification Results
- `MigrationChecksumLockTest`: **3/3 PASS**
- `CruiseEconomicsForecastAuditTest`: **8/8 PASS** (4 ECO-R1 + 4 ECO-R2)
- Note on `PreparationServiceAuthorizationTest`: 1 pre-existing baseline failure (`departmentalSubmissionDoesNotRequireCompletePrograms` — `Only the assigned preparation section owner can submit`), unrelated to ECO-R2 economics changes.
