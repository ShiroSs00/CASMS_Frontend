# Frontend implementation

Branch: codex/full-happy-path-completion. Exact changed paths are recorded in source-state.json; initial user changes to package/config files, older Flow 02, Mobile and unrelated reports are preserved separately.

Admin read architecture: useReadQuery scopes identity and permissions, rejects obsolete responses, retains last data on failed refresh and exposes refreshing/stale state. usePageActivation coalesces visible focus events and filters account/domain notifications. useCruiseDetail uses detail-presentation freshness boundaries and preserves matching display context while withdrawing write authority. Staffing, handoff, package selection, sale and service-location controls require current successful reads before writes. Revision changes refresh staffing work plans, staff lists and candidates. Handoff selection remains pinned after mutations.

Product fixes: CruiseExcursionCommercialEditor exposes explicit tour price/currency with capacity and inline validation; CruisePrograms links to the existing activity operation screen through existing ButtonLink; Vietnamese errors and offer recovery copy are shared; dossier setup action is no longer duplicated; POS activation secrets are masked by default; HR approval wording separates staffing from departure readiness. Booking CruiseDepartureExperience and CustomerModelScene map existing category codes to Vietnamese. No booking creation/payment/activation behavior was changed.

New independent playwright/happy-path suite uses separate authenticated role contexts, fresh records and read-only API assertions. It includes full flow, query fixtures, responsive role audit and sanitized evidence packaging. New detail-refresh-boundaries Node coverage is part of 117 passing Admin tests. Three full UI runs and all 13 final browser regression/audit cases passed. Full Booking Node suite has five baseline failures also reproduced at original HEAD; see REGRESSION_REPORT.

Existing primitives were extended/reused; no new dependency/library/token system or Mobile changes were made. Production changes were frozen across the accepted three UI runs.
