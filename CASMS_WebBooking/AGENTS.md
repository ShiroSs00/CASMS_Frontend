
## OceVie UI requirements

Follow the mandatory OceVie checklist in ../AGENTS.md for every UI change in CASMS_WebBooking. Before editing, read ../design-systems/ocevie/DESIGN.md and ../design-systems/ocevie/tokens.css, then inspect src/shared/ui/Primitives.tsx and src/app/layouts/, the applicable shared components, and src/shared/ui/Overlay.tsx.

Reuse suitable shared components and extend their variants as needed. Keep a single implementation of each primitive and intentional app token mappings. An approved batch may refine layout, hierarchy, interactions and component composition while retaining OceVie brand and truthful public content. Do not copy Admin layout. Verify public boundaries, itinerary, package/version/pricing/eligibility, keyboard and responsive behavior. Follow approved intent rather than assuming implementation is correct; do not ask again for delegated in-scope choices. Current UX-01–72 campaign covers public discovery only; payment, checkout and my-bookings redesign require separate scope. Phase 00B allows diagnosed test/tooling corrections, not product changes. Historical AUDIT_ONLY/CRM-first text or a missing Component Lab cannot override the current task.
