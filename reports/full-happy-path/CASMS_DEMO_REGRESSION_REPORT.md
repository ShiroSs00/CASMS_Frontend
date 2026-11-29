# Regression results

| Check | Result |
|---|---|
| Full fresh-ship to public-sale real UI | Three consecutive passes, no retries/skips |
| Final Chromium regression and role/public audit | 13 passed, zero failures/skips/flaky |
| Admin Node tests | 117 passed, zero failures/skips |
| Backend isolated PostgreSQL/unit selection | 67 tests, PASS; zero failures/errors/skips |
| Booking Node tests | 45 passed, 5 failed, zero skipped |
| Original HEAD Booking Node comparison | Identical 45 passed / 5 failed |
| Impeccable manual detector | Exit 0, [] |

Booking baseline failures concern server booking wording, four-decimal installment display, cancelled/refund display, expired-hold reason and a route-stable provider source assertion about sessionStorage. They reproduce on untouched HEAD 2665c8e9b01978b3571b4a5ee676218e1d52a7fe in an extracted baseline with the same dependency installation. Logs booking-unit-tests.log and booking-baseline-unit-tests.log preserve both outcomes. The two modified Booking files only affect pre-booking category/model presentation. No tests were skipped or expectations weakened to hide these failures. Booking/payment/draft lifecycle implementation is explicitly outside the master prompt scope.

Final lint/typecheck/build results are recorded in static-checks.json and the six corresponding logs after implementation and UI verification. Whole-product regression is not green while the five baseline Booking failures remain. Therefore final overall acceptance is PARTIAL, even though the requested real-UI preparation-to-sale happy path is verified.
