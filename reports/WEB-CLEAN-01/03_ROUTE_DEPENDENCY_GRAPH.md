# 03 — Route & Dependency Reachability Graph

Reachability was computed using the TypeScript Compiler AST (`ts.createSourceFile`) across all `.ts`, `.tsx`, `.js`, `.mjs`, `.css`, and `.html` files starting from `index.html` and `src/main.tsx`.

## 1. CASMS_WebAdmin Active Production Graph
Entry chain: `index.html` → `src/main.tsx` → `src/app/App.tsx` → `src/app/providers.tsx` (`CleanCoreAuthProvider` + `createCleanCoreAdminRouter`) → `src/app/clean-core-router.tsx` → `src/app/CleanCoreRoutes.tsx`.

| Path | Role(s) Allowed | Type | Target Component |
|---|---|---|---|
| `/` | Authenticated / Guest | Redirect | `CleanCoreRootRedirect` |
| `/login` | Guest | Active | `CleanCoreLoginPage` |
| `/activate` | Guest | Active | `CleanCoreActivatePage` |
| `/overview` | All 8 WebAdmin roles | Active | `CleanCoreOverviewRoute` |
| `/admin`, `/admin/users`, `/admin/models`, `/admin/cabin-types` | `ADMIN` | Redirect + Active | `AdminUsersPage`, `ShipModelsPage`, `CabinTypesPage` |
| `/ops`, `/ops/fleet(/:shipId)`, `/ops/cabin-types`, `/ops/ports`, `/ops/route-legs`, `/ops/templates(/:templateId)`, `/ops/governance`, `/ops/weather`, `/ops/port-operations`, `/ops/cruises(/:cruiseId)` | `OPERATIONS_MANAGER` | Redirect + Active | `ShipsWorkspacePage`, `CabinTypesPage`, `PortsPage`, `RouteLegsPage`, `TemplatesPage`, `OpsGovernancePage`, `WeatherMonitoringPage`, `PortOperationsPage`, `CruisesListPage`, `CruiseStudioPage` |
| `/cruise-manager`, `/cm/cruises`, `/cm/cruises/new`, `/cm/cruises/:cruiseId`, `/cm/templates(/:templateId)`, `/cm/route-legs` | `CRUISE_MANAGER` | Redirect + Active | `CruisesListPage`, `CreateCruisePage`, `CruiseStudioPage`, `TemplatesPage`, `RouteLegsPage` |
| `/ship`, `/ship/fleet(/:shipId)`, `/ship/cabin-types` | `SHIP_MANAGER` | Redirect + Active | `ShipsWorkspacePage`, `CabinTypesPage` |
| `/asm`, `/asm/cruises(/:cruiseId)`, `/asm/suppliers(/:supplierId)`, `/asm/ship-activities`, `/asm/placements`, `/asm/ports` | `ACTIVITY_SERVICE_MANAGER` | Redirect + Active | `CruisesListPage`, `CruiseStudioPage`, `SuppliersWorkspacePage`, `ShipActivitiesPage`, `OnboardPlacementsPage`, `PortsPage` |
| `/finance`, `/finance/contracts(/:supplierId)`, `/finance/operations` | `FINANCE_OFFICER` | Redirect + Active | `SuppliersWorkspacePage` (finance contracts mode), `FinanceOperationsPage` |
| `/supplier`, `/supplier/workspace`, `/supplier/offerings`, `/supplier/products`, `/supplier/menus`, `/supplier/contracts`, `/supplier/teams`, `/supplier/shore-confirmations` | `SUPPLIER` (role-adaptive submenu) | Redirect + Active | `SupplierPortalPage` |
| `/assignments/candidates` | Scoped staff roles | Active | `AssignmentCandidatesPage` |
| `/staff` | `STAFF_MANAGER` | Active | `StaffOperationsPage` |
| `*` | Any | Fallback | `CleanCoreNotAvailablePage` |

### Decoupled & Deleted Legacy Islands (WebAdmin)
- **BLE & legacy API bridge:** `ModelCanvasCore.tsx` and `scene.ts` previously imported `type Point, SceneMarker` from `ble.ts`, which pulled in `shared/api/index.ts`, `client.ts`, `useReadQuery.ts`, `business-errors.ts`, `create-body.ts`, and `ship-model-errors.ts`. Moving `Point` and `SceneMarker` into `scene.ts` severed this bridge cleanly, allowing deletion of `ble.ts`, `BleSetup.tsx`, `PassengerTrackingPage.tsx`, `ModelViewerPage.tsx`, `ship-model-viewer/import/*`, and legacy `shared/api/*`.
- **Legacy AdminShell / PermissionLink / Routing / Auth bridge:** `AdminUI.tsx` previously exported unused `AdminFrame` and `ButtonLink` (importing `AdminShell` and `PermissionLink`), which pulled in `shared/routing/*` (`legacy-resolver.ts`, `routes.ts`, `workspace-registry.ts`) and `shared/auth/*` (`api-permissions.json`, `permission-policy.ts`, `session-access.ts`, `work-policy.ts`). Removing those unused re-exports severed the entire legacy routing/auth island cleanly while keeping `AdminShellFrame.tsx`, `AdminShell.module.css`, and `AdminAccountActions.module.css` intact.
- **Retired Legacy Feature Folders (Deleted):** `app/router.tsx`, `app/pages/*` (incl. `LegacyTourGroupRoute.tsx`), `app/layouts/*`, `app/BookingShipModel.tsx`, `app/ship-workflow-routes.ts`, `domain/*`, `features/activities/`, `features/booking/`, `features/cruise-packages/`, `features/cruises/`, `features/employees/`, `features/itineraries/`, `features/notifications/`, `features/operational-issues/`, `features/passenger-charges/`, `features/regulations/`, `features/service-packages/`, `features/ship-deck-cabin/`, `features/shore-excursions/`, `features/suppliers/`, `features/tour-groups/`, `features/trip-planning/`, legacy `features/auth/*` (non-clean-core).

## 2. CASMS_WebBooking Active Production Graph
Entry chain: `index.html` → `src/main.tsx` → `src/app/App.tsx` → `src/app/providers.tsx` (`CleanCoreCustomerAuthProvider` + `CleanCoreBookingSessionProvider` + `createCleanCoreBookingRouter`) → `src/app/clean-core-router.tsx` → `src/app/CleanCoreRouteWrappers.tsx`.

| Path | Role(s) Allowed | Type | Target Component |
|---|---|---|---|
| `/` | Guest / `PASSENGER` | Active | `CleanCoreDiscoveryHomeRoute` |
| `/cruises`, `/cruises/:cruiseId`, `/cruises/:cruiseId/checkout` | Guest / `PASSENGER` | Active | `CleanCorePublicCruisesPage`, `CleanCoreCruiseDetailPage`, `CleanCoreCheckoutPage` |
| `/my-bookings`, `/my-bookings/:bookingId` | `PASSENGER` | Active | `CleanCoreMyBookingsPage`, `CleanCoreBookingDetailPage` |
| `/my-trips`, `/my-trips/:bookingId` | `PASSENGER` | Active | `CleanCoreMyTripsPage`, `CleanCorePersonalTripPage` |
| `/check-in`, `/lookup`, `/me` | Any | Compatibility Redirect | `/my-trips`, `/my-bookings`, `/my-trips` |
| `/profile` | `PASSENGER` | Active | `CleanCoreCustomerProfilePage` |
| `/login`, `/register`, `/activate`, `/activate-booking-account`, `/forgot-password`, `/reset-password` | Guest | Active | `CleanCoreCustomer*Page` |
| `/activate-passenger` | Guest | Compatibility Redirect | `/activate` (preserves search/hash) |
| `*` | Any | Fallback | `CleanCoreCustomerNotAvailablePage` |

### Deleted Legacy Islands (WebBooking)
- Deleted `src/app/router.tsx`, `AccountActivationRoute.tsx`, `CustomerRecoveryRedirect.tsx`, `CustomerShipPages.tsx`, `activation-entry.ts`, legacy `layouts/PublicLayout*`, `PublicFooter*`, `BookingSessionLayout.tsx`, legacy `features/booking/*` (86 files), `features/home/*` (13 files), `features/account-activation/*`, legacy `features/customer-auth/*` (6 files), legacy `features/ship-model-viewer/*` (7 files; kept `CleanCoreShipMapCanvas.tsx` + `scene.ts` + `model.ts` + `Viewer.module.css`), legacy `shared/api/*` (7 files), `shared/auth/*`, `domain/*`, `features/notifications/*`.
