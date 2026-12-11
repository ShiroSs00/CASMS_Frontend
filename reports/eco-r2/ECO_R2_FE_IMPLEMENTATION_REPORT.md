# ECO-R2 — Frontend Implementation Report

**Repository:** `CASMS_Frontend` (`CASMS_WebAdmin`, from `d23136c9`)
**Backend Contract Reference:** `ECO_R2_BE_CONTRACT_MANIFEST.md`

## 1. Production Files Changed
- `CASMS_WebAdmin/src/features/cruises/api/preparation-api.ts`: Additive `ForecastMode`, extended `OperatingBudget` type, added `preparationApi.resetOperatingBudget()`.
- `CASMS_WebAdmin/src/features/cruises/api/crm-v3-api.ts`: Additive `ForecastMode`, `AssumptionResetGroup`, `BusinessCostCategory`, extended `Assumption`, `AssumptionInput`, `Forecast`, `SupplyCosts` decoders, added `crmV3Api.resetAssumptionGroup()`.
- `CASMS_WebAdmin/src/features/cruises/model/crm-v3-economics.ts`: Added Vietnamese business copy helpers (`forecastModeLabel`, `forecastModeTone`, `formatRoomMixBasis`, `formatPackageForecastBasis`, `formatMinPassengersBasis`, `formatEconomicsWarning`, `formatCostCategoryStatus`) and `EQUIPMENT` group label.
- `CASMS_WebAdmin/src/features/cruises/components/CrmV3.module.css`: Added OceVie-tokenized styles for `.econSummaryGrid`, `.forecastPlanList`, `.forecastPlanCard`, `.costCategoryList`, `.costCategoryTrack` (responsive across desktop/tablet/mobile).
- `CASMS_WebAdmin/src/features/cruises/components/CrmForecastAssumptionForm.tsx`: Added `focusGroup` support and per-group mode preservation so editing one group never resets or overwrites other groups; prefilled cleanly from effective/recommended values when switching from AUTO to MANUAL.
- `CASMS_WebAdmin/src/features/cruises/components/CrmEconomics.tsx`: Restructured into 5-part progressive-disclosure workspace (Tổng quan hiệu quả kinh tế, 4-card Phương án dự báo with independent Điều chỉnh & Khôi phục đề xuất, Cơ cấu doanh thu, 9-category Cơ cấu chi phí dự kiến + collapsible details, Điều kiện kinh tế cần rà soát). Preserved ECO-R1 canonical readback verification and actor-scoped isolation.
- `CASMS_WebAdmin/src/features/cruises/components/CrmDossierSummary.tsx`: Displays effective budget/rooms/packages/min-passengers with explicit `Tự động` / `Điều chỉnh thủ công` labels and surfaces Backend warnings.

## 2. Scope Protection
- `CASMS_WebBooking`: Zero files modified.
- `CASMS_MobileApp`: Zero files modified.
