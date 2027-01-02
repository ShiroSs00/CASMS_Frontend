# 09 — Weather (`F05 / ADM-01`) & Backend Handoff (Corrected Post-PR #164/165 Evidence)

## Correction to Prior `WEB-CLEAN-01` Handoff
The initial `WEB-CLEAN-01` handoff attributed `ADM-01` solely to `WeatherProviderAdapter`'s default `casms.weather.open-meteo.enabled=false` (`MONITOR_DISABLED`). Re-auditing the latest BE artifacts (`CASMS_Backend/be01a/artifacts/WEATHER-RUNTIME-FINAL-01.1/{00_FINAL_RESIDUAL_REVIEW.md,02_SSM_UPDATE_AND_ONLINE_VERIFICATION.md}` and `WEATHER-ACTIVATE-01/00_IMPLEMENTATION_AND_REGRESSION.md`) confirms a more nuanced runtime state:

1. **Class Default vs Post-Enable Live Audit:**
   - Prior to PR #165, live audit `53108610368` reported `WEATHER_RUNTIME_STATUS=MONITOR_DISABLED`.
   - Independent audit run `53131417159` (01/01) reported **`SCHEDULER_NOT_VERIFIED`, stop coverage `0/4` even when provider probe returned HTTP 200** — proving that **class default `flag=false` alone is NOT sufficient explanation**.
2. **Exact BE/Ops Factors Identified in `WEATHER-RUNTIME-FINAL-01.1`:**
   - **Freshness & `cruise_schedule_revision` join (`00_FINAL_RESIDUAL_REVIEW.md` R01):** Coverage requires `weather_reference` rows with `source_origin = 'SYSTEM_JOB'`, `triggered_by_actor_id IS NULL`, matching `(cruise_id, cruise_port_id, cruise_schedule_revision = c.revision)`, within dynamic freshness window (`ceil(interval/1000) + max(900, ceil(interval/3000))`), overlapping active 7-day operational `eligible_stops`.
   - **Container vs Host Probe (`R02`):** `HOST_ONLY` HTTP 200 fails closed to `RUNTIME_NOT_VERIFIED` if `casms-backend` container itself lacks verified egress or `curl` probe, or if Open-Meteo JSON returns `VALID_EMPTY_VALUES` / `INVALID_PAYLOAD`.
   - **Stop Coordinates & Unverified Live State (`02_SSM_UPDATE_AND_ONLINE_VERIFICATION.md` §4):** Live `ports_missing_coords`, `eligible_cruises_7d`, `latest_auto_run_at`, and `casms-backend` container runtime env remain `RUNTIME_NOT_VERIFIED` until AWS Owner promotes `CASMS-FleetReadOnlyAudit` DefaultVersion (`SHA-256 a0301f11...`) and dispatches read-only `mode=audit`.
3. **FE Status & Guardrail:**
   - `CASMS_WebAdmin/src/features/planning-clean-core/WeatherMonitoringPage.tsx` and `weather-monitoring-api.ts` remain strictly fail-safe (display actual `availabilityStatus`, `coverageNote`, `sourceWarning`, `fetchedAt`; never fabricate forecasts or auto-cancel/reschedule).
   - **No AWS / SSM / online reset or enable actions were executed here.**
   - Separate from FE functional gate; once local PG17 + BE QA is unblocked, local QA will verify honest UI rendering of `AVAILABLE` / `UNAVAILABLE` / `OUTSIDE_HORIZON` / `STALE` without fake data.
