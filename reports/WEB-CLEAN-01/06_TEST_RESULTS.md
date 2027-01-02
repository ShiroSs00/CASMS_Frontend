# 06 — Test, Typecheck, Lint & Build Results

## 1. Automated Verification Matrix

| Application | Gate | Command | Result | Details | Log File |
|---|---|---|---|---|---|
| **CASMS_WebAdmin** | Typecheck + Prod Build | `npm run build` (`tsc -b && vite build --mode backend-clean-core`) | **PASS** | 2,440 modules, `2,885.58 kB` raw / `716.05 kB` gzip (`-171.95 kB` raw vs baseline) | `logs/webadmin-tests-final.log` |
| **CASMS_WebAdmin** | Lint (zero warnings + arch boundaries) | `npm run lint` (`eslint . --max-warnings 0`) | **PASS** | 0 errors, 0 warnings, `architecture/boundaries` PASS | verified in final run |
| **CASMS_WebAdmin** | Clean Core Unit & Contract Suites | `npm run test:clean-core` | **PASS** | **161 / 161 PASS** (`2` runtime + `159` unit/contract incl. 4 new `F01–F04` tests in `clean-core-web-clean-01.test.mjs`) | `logs/webadmin-tests-final.log` |
| **CASMS_WebBooking** | Typecheck + Prod Build | `npm run build` (`tsc -b && vite build --mode backend-clean-core`) | **PASS** | 169 modules, `index 731.24 kB` / `clean-core 646.70 kB` | `logs/webbooking-final.log` |
| **CASMS_WebBooking** | Lint (zero warnings + arch boundaries) | `npm run lint` (`eslint . --max-warnings 0`) | **PASS** | 0 errors, 0 warnings | `logs/webbooking-final.log` |
| **CASMS_WebBooking** | Clean Core Unit & Contract Suites | `npm run test:clean-core` | **PASS** | **64 / 64 PASS** (`2` runtime + `62` unit/contract) | `logs/webbooking-final.log` |
| **Both Apps** | Local Live BE + PostgreSQL 17 8-Role E2E | Local preview (`5173`/`5174`) + local `be01a` | **BLOCKED** | Docker daemon not running, `psql` not installed, no owner DB dump in workspace; zero calls sent to `fcraft.io.vn` | See `05_DB_AND_API_PARITY.md` |

## 2. New Regression Coverage Added (`CASMS_WebAdmin/tests/clean-core-web-clean-01.test.mjs`)
- `F01 ADM-02`: Verifies keyed resource discards stale data on `q`/`kind`/`page` change + HTTP 503, isolates accounts on switch, and locks mutations + displays stale snapshot / post-mutation refresh-failed notice on same-query refresh failure.
- `F02 ADM-03`: Verifies strict V52 `listSupplierPayables` safe-integer decoder accepts legitimate `0` and signed adjustments/discrepancies, rejects `null`/missing/`NaN`/numeric string/float/unsafe integer, rejects partial canonical payloads, rejects malformed rows (no silent drop), and rejects missing supplier identity.
- `F03 ADM-04`: Verifies `CleanCoreRoutes.tsx` has zero `.catch(() => [])` on ship areas, ship-included offerings, and supplier menus, and `StudioResourcesTab.tsx` blocks `shipAreaUnknown` from appearing ready and surfaces `shipAreaLoadError` / `menusLoadError`.
- `F04 ADM-05`: Verifies `loadAllShipAreasCanonical` loads 305 areas across 7 pages (no 300 cap), returns `status: 'partial'` on page 2 HTTP 503 without treating list as complete, and aborts cleanly on ship switch.
