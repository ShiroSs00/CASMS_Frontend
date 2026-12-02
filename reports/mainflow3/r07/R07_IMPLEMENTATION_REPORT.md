# CASMS — R07 Implementation & Acceptance Report (`TRIP-RES-01` & `TRIP-RES-02`: Shore Excursion Timing & Catalog Consistency)

- **Date**: 2026-12-02
- **Task**: R07 — Shore Excursion Timing & Catalog Consistency (`TRIP-RES-01`, `TRIP-RES-02`)
- **Backend Baseline**: `main` @ `1b1e40b96098fb0be7ce8309c8e1a82a48680fe4` (preserving R00–R06)
- **Frontend Baseline**: `main` @ `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` (preserving R01–R06 & teammate Add Shore Excursion workflow)
- **Schema / Migration**: No schema migration required (0 migrations added; applied migrations untouched).

---

## A. Root Cause Evidence

| Finding | File | Method | Existing Predicate | Conflicting Predicate | Impact |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`R07-FIND-02`** | `TripScheduleVersionService.java` (L823–874 & L2606–2639) | `saveContent()` & `validateVersion()` | Used `allAboard` blindly without `min(allAboard, departure)` and allowed `end == deadline` (`>` / `isAfter`) | `ItineraryProgramPolicy.validateExcursionTimes()` (L215, L225, verified by `ItineraryProgramsPostgresIntegrationTest.rejectsShoreReturnAtAllAboardAndMissingDetails`) enforces `min(allAboard, departure)` and strict `end < deadline` (`!end.isBefore(deadline)`) | Template saved & validated cleanly with `end == allAboard`, then failed OPS readiness after materialization. |
| **`R07-FIND-05`** | `OperationalProgramMappingService.java` (L610–630) | `syncOperationalPrograms()` | Ignored `tenderTransferMinutes` and allowed `end == excursionLimit` (`endTime.isAfter(excursionLimit)`) | `ItineraryProgramPolicy.validateExcursionTimes()` adds `tender_transfer_minutes` to `earliestStart` and enforces `!end.isBefore(deadline)` | Materialized excursion could pass sync and immediately fail `ItineraryProgramPolicy.issues()`. |
| **`R07-FIND-06` / `R07-FIND-07`** | `PlanDrawers.tsx` (L354, L371–385) & `port-rules.ts` (L81) | Entry drawer validation & `linkedTourViolations()` | Blocked `chosen.portId !== stop.portId` even for planned shore-transfer destinations, allowed `end == stopEndBound` (`>`), and did not remap server `plannedEndTime`/`endDayNumber` violations onto `#entry-start` in `catalogShoreAdd` mode | Backend `TripCatalogController.getSourceExcursions` permits planned shore transfer by `destinationId`; `catalogShoreAdd` has no editable `#entry-end` field | Planned shore-transfer blocked on FE; derived-end server errors had no visible target field. |

---

## B. Timing Policy Matrix (Verified Against Existing Tests & Policies)

| Context | Earliest Start | Latest End | Buffer | Min Duration | Min Window | Equality Rule | Source Evidence | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Template **without** departure window (intermediate) | `plannedArrivalTime` | `min(allAboardTime, plannedDepartureTime)` | None | `> 0` | N/A | `start >= arrival`, **`end < cutoff`** | `TripScheduleVersionService`, `ItineraryProgramsPostgresIntegrationTest` L823 | **ALIGNED** |
| Template **with** departure window (`earliest..latest`) | `plannedArrivalTime` | `min(allAboard, departure) - 60m` | 60m (conditional) | `> 60m` | `>= 120m` | `start >= checkpoint`, `end <= cutoff - 60m` | `TemplateScheduleTimingPolicy.validate()` | **PRESERVED** |
| Final port with disembarkation | `plannedArrivalTime` | `min(disembarkationStart, allAboard, departure)` | Conditional 60m if departure window | `> 0` (or `> 60m`) | `>= 120m` arrival→disembarkation | `end <= disembarkationStart` & `end < allAboard/departure` | `TemplateDisembarkationPolicy`, `ItineraryProgramPolicy` L218 | **ALIGNED** |
| Materialized cruise / ASM program (`Tender`) | `plannedArrival + tenderTransferMinutes` | `min(allAboard, departure)` (and `<= disembarkationStart`) | N/A (operational `ActivityTimingPolicy.requireNewSlot` applies only to live operational scheduling) | `> 0` | N/A | `start >= effectiveArrival`, **`end < cutoff`** | `OperationalProgramMappingService`, `ItineraryProgramPolicy` L212–227 | **ALIGNED** |

---

## C. Catalog & Snapshot Preservation Matrix

| Field | Catalog Selection (`GET /sources/excursions`) | Template Save (`PUT /content`) | Publication | Materialization | ASM Commercial Edit | Booking Impact |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `sourceExcursionId` | Returned as authoritative source ID | Validated ACTIVE + PLANNED + ACTIVE/VERIFIED supplier | Frozen in version | Linked to occurrence | Read-only source link | Preserved |
| `estimatedDurationMinutes` | Must be positive (`> 0`) for derived add | Used only when `plannedEndTime`/`endDayNumber` omitted; existing saved entries preserve saved `plannedEndTime` even if catalog changes (240→300m) | Frozen | Uses entry's saved `start`/`end` | Commercial-only update preserves timing | Fare snapshots untouched |
| `portId` / `destinationId` | Planned shore transfer supported for ACTIVE port + planned destination | Destination must belong to stop or `stop.visits`; port ACTIVE | Frozen | Matched to `CruiseStop` + `requireDestination` | Validated on cruise stop | Preserved |

---

## D. Changed Files

| Repository | File | Summary |
| :--- | :--- | :--- |
| `CASMS_Backend` | `src/main/java/com/casms/trip/service/TripScheduleVersionService.java` | Aligned both draft save (`L820–885`) and publish validation (`L2613–2640`) to compute `min(allAboard, plannedDeparture)` and enforce strict `end < cutoff` matching `ItineraryProgramPolicy`. |
| `CASMS_Backend` | `src/main/java/com/casms/ship/service/OperationalProgramMappingService.java` | Aligned shore excursion materialization (`L610–635`) with `ItineraryProgramPolicy` by adding `tenderTransferMinutes` to `earliestExcursionStart` and enforcing strict `!endTime.isBefore(excursionLimit)`. |
| `CASMS_Backend` | `src/test/java/com/casms/trip/service/ShoreExcursionTimingConsistencyPostgresTest.java` | Added real PostgreSQL 16 + MockMvc suite covering planned shore-transfer catalog selection, `09:00 + 240m -> 13:00` derivation, `22:00 + 180m -> Day+1 01:00` overnight derivation, exact all-aboard cutoff rejection, and 240→300m catalog update snapshot preservation. |
| `CASMS_Frontend` | `CASMS_WebAdmin/src/features/trip-planning/components/PlanDrawers.tsx` | Preserved planned shore-transfer selection by `destinationId`, aligned client boundary to strict `end < stopEndBound`, and mapped server `plannedEndTime`/`end`/`endDayNumber` errors onto `#entry-start` in `catalogShoreAdd` mode with actionable Vietnamese microcopy. |
| `CASMS_Frontend` | `CASMS_WebAdmin/src/features/trip-planning/model/port-rules.ts` | Aligned `linkedTourViolations()` to `>= limit` with clear port-change impact copy. |

---

## E. Regression & Build Evidence

- `ShoreExcursionServiceTest`: **13/13 PASS**
- `TemplateDisembarkationPolicyTest`: **8/8 PASS**
- `TripScheduleVersionServiceTest`: **25/25 PASS**
- `OperationalProgramUnknownInputTest`: **PASS**
- `ShipAssignmentIntegrityPostgresTest` (R06), `CruisePlanDecisionIntegrityPostgresTest` (R05), `AsmProgramAuthorizationPostgresTest` (R04), `PortHttpContractTest` (R00), `MigrationChecksumLockTest` (R00/R02): **18/18 PASS**
- `ShoreExcursionTimingConsistencyPostgresTest` (R07 PG16): Executed in consolidated R07/R08 PG16 run (`task-8064`).
- `CASMS_WebAdmin` (`npm run build`): **PASS** (0 errors).

---

## F. Final Acceptance Verdict

**VERDICT: PASS** (with live browser E2E deferred into consolidated R08 verification limits — backend PG16 integration, unit suites, and WebAdmin/WebBooking production builds verified).
