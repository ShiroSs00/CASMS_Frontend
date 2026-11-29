# UI/UX acceptance within the preparation-to-sale flow

OceVie design contract and existing AdminUI/admin-v3 and Booking primitives were retained. No new UI library, dependency, CSS token system or parallel Button/Field/Modal implementation was introduced. Admin remains operationally dense; Booking retains customer-facing discovery and ship exploration.

Implemented and verified: preserve last known detail after refresh failures while disabling stale writes; isolate role/account read state; coalesce focus/visibility refresh; refresh only matching account/domain notifications; pin inbox selection after sorting; retain request detail across revision updates; prevent duplicate commercial setup actions; expose required tour capacity/price/currency in the existing editor; show Vietnamese recovery text; mask POS activation secrets; distinguish staffing approval from departure readiness; translate customer-visible service/model category codes.

Evidence: three consecutive real-UI happy-path passes, six controlled browser query regressions, seven live role/public audits, 24 Admin viewport images and four Booking full-page images manually reviewed. The six query tests cover failure retention, actor isolation, late responses, activation coalescing, freshness and notification filtering. Labels, keyboard modal dismissal, unsaved input retention and desktop horizontal fit were verified. See VISUAL_QA_REPORT and FULL_E2E_REPORT for exact evidence IDs.

No business status, permission, fee, deadline or sale rule was invented. There is no unresolved design decision requiring approval in this change set. Full-product accessibility, mobile and post-booking flows remain outside this acceptance scope.
