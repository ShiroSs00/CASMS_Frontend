# 09 — Skill & Reference Usage Log

Only references and tools actually read/used during `WEB-CLEAN-01`:

1. **Repository Contracts Read:**
   - `CASMS_Frontend_V31/AGENTS.md` — Scope guardrails, OceVie brand/copy rules, no new UI libraries, architecture boundaries.
   - `CASMS_Frontend_V31/design-systems/ocevie/DESIGN.md` — Verified OceVie visual/semantic rules for notice/error/retry copy in F01, F03, and F04.
   - `CASMS_Backend/be01a/src/main/java/com/casms/coreiam/ReportingSettlementDtos.java` — Authoritative V52 supplier-payables DTO contract for F02.
   - `CASMS_Backend/be01a/src/main/java/com/casms/coreiam/WeatherProviderAdapter.java`, `WeatherMonitoringService.java`, `be01a/artifacts/WEATHER-ACTIVATE-01/00_IMPLEMENTATION_AND_REGRESSION.md` — Authoritative F05 Weather runtime contract and PR #165 activation state.
2. **Engineering Verification Tools Used:**
   - TypeScript Compiler AST (`typescript` `ts.createSourceFile`) via custom Node reachability analyzer for 100% accurate import/export/dynamic-import/CSS/HTML reachability across all 1,136 `src/` files + tests.
   - Native `tsc -b`, `vite build --mode backend-clean-core`, `eslint . --max-warnings 0` (including custom `architecture/boundaries` rule), and `node --test`.
3. **Optional Agent Skills Installed/Used:** None (no external skills installed; visual redesign skills such as `impeccable` are reserved for Prompt 2).
