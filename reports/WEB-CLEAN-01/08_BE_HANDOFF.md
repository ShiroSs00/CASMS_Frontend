# 08 — Backend Handoff (`F05 / ADM-01` Weather Runtime)

## Finding: `ADM-01` — Weather Monitoring Runtime Coverage `0/4` (`SCHEDULER_NOT_VERIFIED` / `MONITOR_DISABLED`)
- **Severity:** P1 (Operational Monitoring)
- **Ownership:** Backend / Ops Infrastructure (`ShiroSs00/CASMS_Backend@75224c7e`)
- **FE Status:** Fail-safe verified. `CASMS_WebAdmin/src/features/planning-clean-core/WeatherMonitoringPage.tsx` renders `coverageNote`, `availabilityStatus`, and `sourceWarning` transparently, never fabricates forecasts, and never auto-cancels or auto-reschedules voyages.

## Root Cause (Verified in BE Source & PR #165 Artifacts)
1. `CASMS_Backend/be01a/src/main/java/com/casms/coreiam/WeatherProviderAdapter.java` (L77–115):
   - `@Value("${casms.weather.open-meteo.enabled:false}") boolean liveEnabled` defaults to `false` (fail-closed).
   - When `liveEnabled == false`, `fetchForecast(...)` returns `availabilityStatus="UNAVAILABLE"` with `"Kết nối live Open-Meteo đang tắt (fail-closed mặc định)."`
2. `CASMS_Backend/be01a/src/main/java/com/casms/coreiam/WeatherMonitoringService.java`:
   - Scheduled refresh requires weather monitoring flags enabled in runtime `.env` (`CASMS_WEATHER_MONITORING_ENABLED` / `CASMS_WEATHER_OPEN_METEO_ENABLED`) while keeping `CASMS_WEATHER_ALERT_EMAIL_ENABLED=false` for demo.
3. `CASMS_Backend/be01a/artifacts/WEATHER-ACTIVATE-01/00_IMPLEMENTATION_AND_REGRESSION.md` (PR #165):
   - Live Audit Run `53108610368` recorded `WEATHER_RUNTIME_STATUS=MONITOR_DISABLED`.
   - PR #165 added guarded `enable-demo-weather` mode via GitHub Actions + SSM (`CASMS-ProvisionCleanCoreDemo.json`), which requires explicit owner confirmation (`confirmation=ENABLE_DEMO_WEATHER`, `maintenance_ack=true`).

## Recommended Owner / BE Next Step
1. Execute PR #165 `WEATHER-ACTIVATE-01` runbook (`CASMS_Backend/be01a/artifacts/WEATHER-ACTIVATE-01/01_AWS_ACTIVATION_RUNBOOK.md`) on the demo environment (or enable `casms.weather.open-meteo.enabled=true` on an isolated local QA instance).
2. Re-verify `POST /api/internal/weather/monitoring/run` and `GET /api/internal/weather/alerts` return real `AVAILABLE` / `OUTSIDE_HORIZON` / `STALE` records with non-null `fetchedAt` and `providerSource=OPEN_METEO_MARINE_FORECAST`.
3. Do **not** mark F05 `PASS` until real runtime evidence from a live/local BE with Open-Meteo enabled is captured.
