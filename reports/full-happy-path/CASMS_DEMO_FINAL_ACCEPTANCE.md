# Final acceptance — PARTIAL

The real-UI path from creating a fresh ship to public discovery/open sale completed three consecutive times. Final six-role/public responsive audit and query regressions passed. There are no unexpected 401/403/500, console/network errors, manual database writes or F5 workarounds in accepted sessions. Exact records and reporter history are in FULL_E2E_REPORT and accepted-runs.json. Videos, screenshots, sanitized traces, role identities and request timings are packaged by package-evidence.py; evidence-package.json supplies ZIP size/hash and archive verification.

| Definition-of-done group | Evidence/result |
|---|---|
| New ship, same-ship trip/version/cruise and itinerary | PASS, three unique run records |
| ASM program, ship preparation, HR assignments and role handoffs | PASS through UI |
| Independent approval, price, publication/open sale | PASS through UI |
| Same new departure on anonymous Booking | PASS, price/benefit/identity asserted |
| No blocking happy-path browser/network/navigation errors or forced refresh | PASS, empty session error lists |
| No manual business-data patch or workflow bypass | PASS |
| Three consecutive complete runs, no E2E skips/retries | PASS |
| Screenshots/video/sanitized trace and Vietnamese tested runbook | Supplied; ZIP integrity recorded separately |
| Backend regression selection | 67 tests, PASS; zero failures/errors/skips |
| Admin regression | 117 Node + 13 browser tests passed |
| Whole FE regression | NOT GREEN: five unchanged Booking baseline failures |
| Final lint/typecheck/build | See static-checks.json and logs |

The master prompt requires FE and BE regression to pass before declaring DEMO READY. Because the whole Booking regression suite still has five confirmed baseline failures, this delivery remains PARTIAL and does not claim global production readiness. Their booking/payment/draft scope is explicitly excluded from implementation by the master prompt. They were investigated against the baseline and documented, with no new failure introduced by this task demonstrated.

Mobile, passenger booking creation, payment, check-in, post-booking operations, POS App and live deployment were not implemented or certified. Existing user changes remain in both working trees. Source-state.json records branch/commit identities and selected task files; it must be read together with the pre-existing-change limitation. No push or merge is performed for this master prompt.
