# CASMS demo issue tracker

| ID | Priority | Evidence | State |
|---|---|---|---|
| DEMO-001 | P1 | Query catch replaces data with null on failed refresh | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-002 | P1 | Query key not uniformly account/permission scoped | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-003 | P2 | Focus + visibility listeners and child + parent invalidation | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-004 | P1 | Retained handoff capabilities must not authorize writes while refreshing/error | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-005 | P1 QA | Old Flow 02 substitutes an existing draft cruise and never reaches sale | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-006 | P1 QA | `/ships/new` matched broad detail URL assertion | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-007 | P1 | Work inbox re-sorts accepted tasks and silently switches the initially displayed cruise | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-008 | P0 | Materialized shore excursion has null price/currency; completion requires explicit values but commercial editor exposed capacity only | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-009 | P2 | Program completion exposes raw English `PROGRAM_DETAILS_REQUIRED` message | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-010 | P2 | Cold-start OpenAPI readiness probe aborts after 2s; observed Springdoc initialization takes over 10s | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-011 | P1 evidence | POS creation displays an opaque activation secret directly in recorded UI | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-012 | P1 | HR service assignment automatically adds cruise staff, but revision-independent candidate/list queries continue showing the staff as absent | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-013 | P1 | HR transition returned `HR_SUBMITTED` successfully, while the already-open Ship Manager inbox still showed `SENT_TO_HR` | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-014 | P1 QA | A development hook edit during an active recorded run caused React Fast Refresh hook-order errors | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-015 | P1 | Completing tax/fee setup had no event to update the CRM's already-open dossier | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-016 | P2 | Closing an SSE tab logs an async response failure; the generic exception handler attempts a JSON error and stateless async dispatch loses JWT authentication | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-017 | P2 QA | Full-page captures made from a scrolled page place fixed navigation midway through evidence; dossier capture could precede dependent reads | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-018 | P2, outside scope | Booking full Node suite fails five cases identically on original HEAD; logs retained | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-018 | P2, outside scope | Booking full Node suite fails five cases identically on original HEAD; logs retained | Verified in final three UI runs and relevant regressions; see FULL_E2E_REPORT |
| DEMO-018 | P2, outside scope | Booking full Node suite fails five cases identically on original HEAD; logs retained | Known baseline issue; unresolved, no new regression demonstrated |

Exploratory failures and invalid captures are excluded from accepted run evidence, not erased from reporter history. Issue verification refers to the specific scope described in each evidence row, not whole-product certification.
