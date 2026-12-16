# Repository UI/UX instructions

## Scope
- This repository contains Web Admin, Web Booking, and Mobile App.
- The default scope for web UI/UX work is `CASMS_WebAdmin` and `CASMS_WebBooking` only.
- Do not change `CASMS_MobileApp` unless the user explicitly asks.
- Keep Web Admin and Web Booking as distinct experiences. They share a design language, not one identical layout.

## Required design references
Before changing a web interface, read:
1. `design-systems/ocevie/DESIGN.md`
2. `design-systems/ocevie/tokens.css`
3. The existing components and styles used by the target screen.

Use the installed UI/UX skills when relevant. Use OpenDesign's frontend-design guidance for interface design and refinement when available. Use animation-specific guidance only when the task actually requires motion work.

## Component and styling rules
- Reuse and improve existing component surfaces before creating new primitives:
  - Web Admin: `CASMS_WebAdmin/src/shared/ui/AdminUI.tsx`, `Controls.module.css`, and `src/shared/ui/admin-shell/`.
  - Web Booking: `CASMS_WebBooking/src/shared/ui/Primitives.tsx` and `src/app/layouts/`.
- Both web apps currently contain matching token, overlay, experience, and primitive CSS assets. Keep corresponding shared rules synchronized when a shared rule changes.
- Do not create a third Button/Field/Modal system.
- Do not introduce a new UI library or add dependencies without explicit approval.
- Carbon is the design and behavior reference by default, not permission to replace the current UI implementation wholesale.
- If the user later approves `@carbon/react`, use a supported package version compatible with the repository's React version. Never use deprecated `carbon-components-react`.
- Avoid global CSS overrides that unintentionally affect the other application or the Three.js ship viewer.

## Product and business guardrails
- Approved decisions define expected business intent. Existing API contracts, route behavior, permissions, domain states, validation, and business copy are evidence of actual implementation, which may drift. Backend remains the enforcement boundary; never bypass it or silently turn drift into a new product rule.
- A visual redesign must not change business rules, status meaning, role permissions, booking behavior, pricing, or approval/sale lifecycle.
- Do not invent statuses, defaults, prices, deadlines, fees, or operational rules.
- Preserve established Vietnamese terminology and labels. Do not expose internal implementation codes as customer-facing copy.
- **Product Identity & Technical Abstraction (P01–P07):** CASMS is the system name and **OceVie** is the official product brand/Design System. Never expose architecture or implementation terms (`Clean Core`, `BE01A`, `V25`, `RBAC-R1/R2`, `Legacy Mode`, `CC-FE-*`, `P01..P07`, `API`, `DTO`, `Endpoint`, raw enums, HTTP status codes, stack traces, or `OPS`/`ASM`/`CM`/`CRM` abbreviations as primary labels) in standard user-facing UI, copy, or accessibility labels. Keep technical identifiers (`clean-core-*`, enums, API paths, DTOs, `backend-clean-core` mode) strictly inside code and developer diagnostics.
- If a UI improvement requires a business decision or changes workflow semantics, stop and request clarification instead of guessing.

## Implementation workflow
1. Identify the exact screen, user role, primary task, and current component path.
2. Inspect existing component reuse and CSS before proposing a replacement.
3. Apply the shared design contract and the correct app-specific experience rules.
4. Make the smallest sufficient, coherent change set for the approved task. A redesign batch may change layout, hierarchy, grouping, interaction and component composition; it is not restricted to a cosmetic patch. Avoid unrelated refactors.
5. Keep Web Admin operationally dense and Web Booking customer-oriented.
6. Report exact files/components changed, design decisions needing approval, and known limitations.

## Visual acceptance criteria
- One clearly dominant primary action in each action group.
- Buttons, fields, selects, and search controls follow shared size and state rules.
- Labels remain visible; helper text and validation appear beside the relevant field.
- Tables are scannable; numbers and times align consistently; status is never communicated by color alone.
- Tabs have a consistent selected state and keyboard behavior within each app.
- Dialogs have a clear header, body, and action footer; unsaved changes are protected.
- Loading, empty, error, disabled, hover, focus, and success states are intentional.
- Text does not overlap, truncate unexpectedly, or become unreadable at supported widths.
- Keyboard focus is visible; reduced-motion preferences are respected.
- No decorative card, badge, icon, gradient, or animation is added without a clear information or task purpose.

## Mandatory OceVie standard for every web UI task

OceVie is the required UI/UX standard for every change in Web Admin and Web Booking, including new screens, forms, overlays, tables, lists, navigation, booking flows, redesigns, bug fixes, and component additions. Use the canonical contract, actual components and rendered product together. A historical HTML Component Lab reference is optional only if located and current; a missing lab is not a gate or a reason to recreate it.

Follow this order for every UI change:

1. Read `design-systems/ocevie/DESIGN.md` and `design-systems/ocevie/tokens.css`.
2. Inspect the target screen and applicable shared UI, including the app's primitive and overlay entry points.
3. Identify suitable components to reuse.
4. Identify missing variants and extend the existing component where appropriate. Keep one implementation of each primitive per app.
5. Implement with those components and the mapped OceVie tokens. When a semantic value is missing, add it to the canonical token file and update the app mapping. Avoid isolated colors, font families, radii, spacing, control heights, and shadows.
6. Verify accessibility, keyboard behavior, and responsive layout.
7. Review the result against related screens at supported widths. Preserve the distinct Admin and Booking layouts.
8. Report deviations and unresolved business or brand decisions. Within an explicitly approved redesign batch, refine existing component patterns and update their documentation with consumer/regression evidence; do not ask again for routine layout or interaction choices already delegated. New business rules, broader access, brand/library changes and out-of-scope work still require explicit authority.

Both app stylesheets import the canonical token stylesheet. Build each app with the repository's `design-systems/ocevie/` directory present.

## Current campaign authority and risk-based gates

- Current scope and approved owner decisions take priority over approved business requirements, applicable engineering/design contracts, implementation/runtime evidence, and historical audits/proposals, in that order. Read the canonical Decision Log, Guidelines BA-01–15, Framework §20 and Design Lessons in this repo; do not duplicate their inventories.
- The campaign baseline is `docs/ux-redesign/PHASE_00.md`, `UX_MAPPING.md`, `ROUTE_COVERAGE.md` and FULL UI/UX AUDIT EVIDENCE 29/11/2026, UX-01–72. Preserve original acceptance. Scope is three demo flows through open sale and public discovery; Admin POS setup remains included. Mobile/POS apps and payment/checkout/check-in/refund redesign are outside scope.
- Phase 00B explicitly permits diagnosed test/tooling repairs and legitimate API fixture creation on isolated test databases, not product source changes. Later product work requires the approved batch scope. Historical AUDIT_ONLY prompts do not revoke current authorization; historical CRM-first plans do not choose the next batch.
- Before a change, identify actor, assigned object scope, JTBD, route/task/state, decision and outcome; inspect actual handler/API/server authorization/DTO/data constraints and relevant consumers. Reproduce current behavior and distinguish Confirmed / Improvement / Verified fixed / Not applicable / Missing evidence. Preserve reported PASS behavior and avoid re-fixing historical findings without current evidence.
- Foundation, technical readiness, batch readiness and final campaign acceptance are separate. Do not require runtime audit of all72 IDs before an independent verified batch. A blocker stops only dependent work; serious scope/permission/data/business failures remain blocking. Keep unknown/loading/error distinct from empty/zero, save/submit/dispatch/approve distinct, and preserve RG-12 handoff.
- In an authorized batch use keep/remove/merge/move/reorder/simplify around task decisions. Reuse or refine existing primitives; no mandatory new wizard, card, badge, modal, Figma/prototype, dependency or parallel design system. Shared changes require affected-consumer regression. Record computed-style selector, component, variant and interaction state, not an unidentified button.
- Use evidence proportional to risk: targeted visual checks for a bounded presentation change; task/state/contract checks for interaction redesign; full transition/authorization/negative evidence for workflow/money. Build success is not E2E, WCAG, user understanding or final acceptance. Update the existing campaign docs; no competing reports/backlog. Preserve unrelated work; no commit/push/deploy without authorization.
