# CASMS demo baseline — 29/11/2026

Historical baseline snapshot, recorded before implementation. The progress statements below describe that starting point. Final results are in CASMS_DEMO_FINAL_ACCEPTANCE.md and CASMS_DEMO_FULL_E2E_REPORT.md.

- FE baseline: `2665c8e9b01978b3571b4a5ee676218e1d52a7fe`.
- BE baseline: `b639c3a11e99d918bed5087bf5f17018ed1a6dd5`.
- Work branch in both repositories: `codex/full-happy-path-completion`.
- Preserved existing uncommitted Playwright/configuration/package changes, Mobile files, Backend timing/CORS/configuration/test scripts and reports. Mobile remains outside this task.
- Real PostgreSQL 16.15: localhost, database `casms`, 177 tables, 3,410 rows at initial inventory. No reset or seed performed by this task.
- Backend built and started from current working tree with external email/payment disabled. Admin: 127.0.0.1:5174; Booking: 127.0.0.1:5173; Backend: 127.0.0.1:8080/api.
- Browser plugin/skill absent; regular installed Playwright is used. No added dependencies.

## Previous evidence limitations verified in source

The existing Flow 02 scenario skips mutations without opt-in; it may select an unrelated existing DRAFT cruise, only checks several role screens, and stops before sale. It does not establish this prompt's acceptance. Its role helper creates separate contexts but does not start tracing. New execution uses separate role contexts, real UI login and explicit `/auth/me` role assertions.

## Actual browser progress

New physical ships and trip frames have been created through UI. A two-day schedule was finalized through UI after entering the required disembarkation day/time/duration and marking the first day as a sea day. These are exploratory baseline runs, not full happy-path passes. Run identities and screenshots are under `CASMS_WebAdmin/artifacts/happy-path/DEMO-*`.

Screenshot review caught an overly broad URL assertion that accepted `/ships/new`. The assertion now excludes `new`, requires the exact ship heading, and records the real ID. Earlier exploratory artifacts with `shipId: new` are invalid evidence and must never be packaged as acceptance.

## Confirmed code defects under correction

1. `useReadQuery` clears successful data on refresh failure.
2. Query isolation relies on every call site remembering account keys.
3. Cruise preparation listens to focus and visibility independently and retries child queries while also invalidating them through the parent.
4. Handoff UI can render actionable capabilities from retained data unless freshness is explicitly checked.

The full preparation, approval, pricing, publication and public-sale flow remains under active execution. No DEMO READY claim is made.
