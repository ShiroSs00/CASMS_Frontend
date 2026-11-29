# Full real-UI happy path — three consecutive passes

| Run | Ship ID | Trip ID | Cruise ID | Departure |
|---|---|---|---|---|
| DEMO-1795954844161 | 87a990da-6bbc-4039-8a67-7baa519d1bae | 58d3f72e-c0d4-4abf-a87f-edc91b14bad0 | 92fd0656-0451-4e4f-b1aa-dc5527462ea0 | 2027-06-24 |
| DEMO-1795955313104 | 1928c4d3-3d85-445c-b4cd-f9170a913497 | bf2d3300-1462-48e4-aa8a-e016aa8e31d4 | 9a886b71-05f3-4ced-96ea-c080c2951ff0 | 2027-06-27 |
| DEMO-1795955756833 | 45dc6a53-d0d7-4889-803c-12cf81890576 | 5d50f08a-cc9b-428e-93fe-a39b5a5b2678 | 98fda0a8-ea61-4c79-a076-28effcb465d8 | 2027-06-30 |

Each accepted run creates a fresh physical ship, source trip/version, materialized itinerary, cruise, package template/version, offer and price revision. `accepted-runs.json` preserves all record IDs, including the actual activity, staffing request and price revision.

UI sequence: Admin catalog/model → Ship Manager new ship → Admin service/POS configuration → CRM trip and departure → HR handoff → ASM activity/tour/service program → Ship Manager cabins/offer/location/POS plan → HR assignments → Ship Manager confirmation after HR → CRM forwarding → Operations staffing approval → CRM commercial dossier → Operations tax/fee setup → different Operations account dossier approval → readiness → open sale → anonymous Booking discovery and detail.

Assertions verify correct role from `/auth/me`, matching ship/cruise/source-version identity, published template and offer binding, submitted 3,900,000 VND price, staffing lifecycle, independent dossier reviewer, sale state and the same newly created departure on Booking. Public checks cover departure, ship, service/tour prices, benefit labels and the offer link without creating a booking. All business mutations use visible UI; API assertions/calendar selection use GET only. No manual database edits, forced clicks, F5, retries, skips or expected failures establish these outcomes.

Nine authenticated sessions and one anonymous session per run capture video, screenshots, sanitized trace, identity, request timings and error lists. All accepted session error lists are empty. State is marked passed only after contexts close successfully.

Reporter evidence: execution 1795954693986 contains an earlier failed exploratory attempt followed by the first two accepted passes (2 passed, 1 failed). Execution 1795955755604 adds the third consecutive pass (1 passed). The earlier failure is retained in the reporter and excluded from accepted run evidence. Production code was unchanged across the three accepted runs. A later public-entry import/export correction changes no UI behavior and is verified by final static checks. Execution 1795956106744 passes 13 cases: six hook regressions plus seven role/public visual audits, zero retries/skips/flaky cases.

The price is an explicit test input matching the existing Hạ Long demo fixture, not a new product default. Demo tax/fee inputs and not-applicable reasons belong to the local fixture and are not production policy. Coverage ends at public sale/discovery; no passenger booking, payment, check-in, Mobile or POS App execution is claimed.
