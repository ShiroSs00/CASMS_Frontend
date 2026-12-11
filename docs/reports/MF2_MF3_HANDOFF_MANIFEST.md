# CASMS — MF2 → MF3 Handoff Manifest
## Commercial Open-Sale Output Boundary for MF3 Booking & Payment

**Date:** 2026-12-06  
**Runtime Data Status:** `DATA_PENDING — MF2 LIVE CLOSURE REQUIRED`  
**FE Baseline:** `a15efede514d19629b588d0c1c80cff015593323` (`feat/mf2-fe-01-crm-v3-dispatch`)  
**BE Baseline:** `91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf` (`main`)  

> [!IMPORTANT]
> No live V3 cruise has been opened for sale in this environment (`BLOCKED_ENVIRONMENT`: local BE `:8080`, FE `:5174`, and demo credentials are not active, and `BE-MF2-01..07` block live CRM dispatch and Finance insurance confirmation). **No fabricated `cruiseId`, UUID, or fake `OPEN_FOR_SALE` state is recorded here.**

---

## 1. Contract Output Boundary (Source-Verified for MF3-FE-01)

When MF2 live closure completes on a V3 cruise, the following verified Backend/Frontend contracts form the exact input boundary for **MF3-FE-01** (Public Discovery, Cabin Price Preview, Quote & Booking):

| Output Domain | Backend Endpoint(s) | Verified Contract Fields | Notes for MF3-FE-01 |
|---|---|---|---|
| Cruise Identity & Sale State | `GET /cruise/{cruiseId}` | `cruiseId`, `revision`, `status` (`PUBLISHED`), `saleScope` (`CABIN_ONLY` \| `WHOLE_CRUISE`), `openedForSaleAt`, `saleEventIdentity`, `stoppedAt` | Must verify `status === 'PUBLISHED'` and `stoppedAt === null`. |
| Public Sellability | `GET /public/cruises/{cruiseId}/sellability` (via `departureApi.publicSellability`) | `cruiseId`, `publicSaleState`, `sellable`, `publicDisplayEligible`, `saleScope`, `cabinTypes[].approvedRoomPriceVnd` | Distinguishes `OPEN_FOR_SALE`, `NOT_YET_OPEN`, `STOPPED`, `SOLD_OUT`. |
| Ship, Ship Model & Cabins | `GET /booking/available-cabins`, `GET /booking/3d-available-cabins` | `cabinId`, `cabinType`, `maxOccupancy`, `approvedRoomPriceVnd` | Rooms of the same `cabinType` share `approvedRoomPriceVnd` (whole-room, whole-cruise VND). |
| Approved Snapshot (`roomRatesV3`) | `GET /cruise-plans/{cruiseId}` (`submittedSnapshot.roomRatesV3`) | `cabin_type`, `nights`, `nightly_reference_vnd`, `room_amount_vnd`, `rate_source` (`REFERENCE`\|`PROPOSAL`), `stale: false` | Frozen upon approval; MF3 must never read draft CRM proposals. |
| Approved Fare Offers | `GET /cruise/{cruiseId}/cruise-package-offers` | `offer.id`, `offer.saleEnabled`, `currentApprovedPriceRevisionId`, `prices[]` | Empty/disabled when `saleScope === 'CABIN_ONLY'`; active when `WHOLE_CRUISE`. |
| Booking Windows | `submittedSnapshot` / `PlanView.windows` | `bookingOpensAt`, `bookingClosesAt`, `guidanceOpensAt`, `guidanceClosesAt` | Evaluated in `Asia/Ho_Chi_Minh` (`SHIP_TIME_ZONE`). |
| Fixed Service Schedules | `GET /servicepackage/services/{id}/schedules` | `id`, `startsAt`, `endsAt`, `timeZoneId`, `capacity`, `reserved`, `remaining`, `status` (`OPEN`), `available` | Generated/regenerated and opened by OPS via MF2-FE-06. |
| Regulation Documents | `GET /cruise-plans/{cruiseId}/regulation-documents` & `submittedSnapshot.regulationDocumentVersions` | `privateRevision`, `privateContent`, `regulationDocumentVersions[]` | Guest acceptance flow in Booking is not yet implemented in BE (do not fabricate in MF3 until BE contract exists). |

---

## 2. Runtime Fixture Manifest (To Be Populated in `MF2-FINAL-R1`)

| Field | Value |
|---|---|
| `cruiseId` (V3 `CABIN_ONLY`) | `DATA_PENDING — MF2 LIVE CLOSURE REQUIRED` |
| `cruiseId` (V3 `WHOLE_CRUISE`) | `DATA_PENDING — MF2 LIVE CLOSURE REQUIRED` |
| `shipId` / `shipModelId` | `DATA_PENDING — MF2 LIVE CLOSURE REQUIRED` |
| `approvedRevision` | `DATA_PENDING — MF2 LIVE CLOSURE REQUIRED` |
| `openedForSaleAt` | `DATA_PENDING — MF2 LIVE CLOSURE REQUIRED` |
| `publicSaleState` | `DATA_PENDING — MF2 LIVE CLOSURE REQUIRED` |

---

## 3. Conditions Before Starting MF3-FE-01 Live Integration

1. **Contract-only / FE delta work for MF3-FE-01** (`POST /api/booking/cabin-price-preview`, `POST /api/booking/quotes` with `cabinOnly: true`, `POST /api/booking` with `cabinOnly: true`) can proceed against BE `91cbb3af` contracts where already implemented on Backend.
2. **Full MF2 → MF3 Live E2E** requires:
   - Local BE + FE + demo credentials active.
   - `BE-MF2-01..07` delivered and `MF2-FE-01-R1`, `MF2-FE-03-R1`, `MF2-FINAL-R1` completed (or pre-seeded approved V3 fixtures for segmented MF3 testing).
