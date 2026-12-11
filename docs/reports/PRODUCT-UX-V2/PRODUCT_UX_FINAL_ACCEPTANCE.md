# CASMS Product UX Final Acceptance

**R01 status: PARTIAL — project-wide transformation is not complete. Work remains active.**

Date: 2026-12-10, Asia/Saigon. The current implementation is in the existing integration checkout `.worktrees/mf02-admin-public-booking-20261104`, branch `codex/product-ux-v2-r01`. Root booking changes are preserved byte-for-byte. No backend edits, new worktree, commit, push, deployment, real payment or production mutation.

The transformation register contains the current scope, exact files, reconciliation decisions and outstanding tasks. The loopback gallery at `http://127.0.0.1:5186/gallery.html` has verified local artifact references and rendered before/after and recovery states. The visual gallery preserves previous screenshots and adds R01 Planner/CRM before-after, supplier, booking and seven workspace groups. Evidence is synthetic and explicitly bounded.

## Current validation

| Check | Result / exact scope |
|---|---|
| Latest main ancestry | PASS. 2e6ff349 equals integration HEAD after reviewed fast-forward; c24e9019 remains an ancestor; PR #131–135 merge history, D07 and ECO-R1 retained. |
| Original checkout preservation | PASS. 34 protected source hashes and twelve UX file hashes match checkpoint. Root branch/HEAD unchanged. |
| Admin ship/navigation | 16/16 PASS. Four obsolete expectation groups and one genuine reserved-route collision reconciled; coverage strengthened. |
| Protected PUX/D07/ECO-R1 and navigation/ship | 53/53 PASS for selected existing suites; no weakened business assertions. |
| Admin role contracts | 81/81 PASS across ASM lifecycle/area/excursion, D05 ship operations, D06 booking commercial, refresh boundaries, cruise workspace, booking/agent and service-location recovery. Combined final Admin run is 134/134. |
| WebBooking contracts | 50/50 PASS across D07/D06, cabin choices, booking-redesign tests, financials and production API configuration. Expanded run found and fixed catalogue SSR matchMedia regression. |
| Production builds/typechecks | PASS in both applications. Existing >500 kB chunk warning remains. |
| Targeted product ESLint | PASS in both applications; new shared CatalogPicker and fixture TSX files included in separate Admin check. |
| Browser evidence | See register and `reports/product-ux-v2/r01/checkpoint.json`. Cases are individually bounded; no global workflow or WCAG certification claim. |

## Measured improvements

Planner at 390×844: editor moves from y=972.6875 to y=661 (311.6875px less scrolling). At 1024×768, content-width disclosure moves editor from about y=968 to 516.5. Daily draft and overview are retained; two additional tasks verify source lookup, canonical port, editable minute-based departure window and retained sub-minute day time.

Departure creation at 1024×768 had a reproduced click obstruction from sticky preview. Named grid areas and container-width stacking resolve it. At 390×844 first field moves y=1229.5→362.5 (867px less scrolling). Eight-width task verifies source selection, date/time, schedule preview, searched ship, capacity and exact canonical payload; rejected fixture save retains draft. Review found narrow preview facts unreadable at 1280; scoped fact stacking resolved the finding and all eight widths were recaptured. Scoped Impeccable finish verdict is SHIP, with global acceptance still open.

CRM partial workforce totals are labelled as partial with assignment coverage; missing versus zero is tested. Table identity/status columns retain readable widths inside the existing accessible scroll region. Supplier canonical submissions are verified independently for all three source kinds at eight viewports. Booking has an actual multi-step fixture task rather than stepper-only screenshots, including error focus, draft/back retention, quote, terms, one create and unknown-result locking.

## Remaining acceptance

The register lists unfinished populated and live workflows. Live persisted departure creation (synthetic creation/readback is now covered at eight widths), populated ASM/HR/OPS/Finance transitions, actual 3D canvas/device lifecycle, full supplier lifecycle and authenticated booking contract/payment/My Bookings remain open. Guest lookup/contract viewing and station selection now have eight-width bounded fixture acceptance; station canonical write/readback recovery has 40 bounded fixture cases. Current main has159 canonical Admin routes (historical153 +8 added −2 HR staffing retired). All159 have desktop/mobile admission/unavailable-source checks; this is not successful populated task acceptance. Backend API production catalogue reachability currently times out. No invented user-research or satisfaction claim.

## Reproduce

From integration `CASMS_WebAdmin`, with local Admin 5174 and Booking 5173:

```powershell
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/planner.mjs after
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/planner-tasks.mjs
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/crm.mjs after
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/supplier-r01.mjs
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/booking-r01.mjs after
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/workspaces.mjs
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/decision-workspaces.mjs
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/ship-viewer.mjs
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/navigation.mjs after
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/departure.mjs after
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/stations.mjs after
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/lookup.mjs
node --import ./playwright/product-ux-v2/runtime.mjs playwright/product-ux-v2/routes.mjs
```

The test-only runtime loader resolves existing Playwright tooling from the original checkout. Product dependencies and lockfiles are unchanged. No unsupported file-URL browser automation is used.
