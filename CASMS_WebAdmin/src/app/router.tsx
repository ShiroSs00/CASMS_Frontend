import type { ComponentType } from 'react'
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router'
import { AccessDeniedPage, AdminGuard, EmployeeActivationPage, LoginPage, SessionBoundary } from '@/features/auth'
import { loadModelViewerPage, loadShipImportPage } from '@/features/ship-model-viewer'
import type { StaffWorkspaceId } from '@/shared/routing'
import { shipPageWithViewer } from './ship-workflow-routes'
import { AdminAccountLayout } from './layouts/AdminAccountLayout'
import { BookingSessionLayout } from './layouts/BookingSessionLayout'
import { RouteLoading } from './RouteLoading'
import { RouteErrorPage } from './RouteErrorPage'

function featurePage<T>(load: () => Promise<T>, key: keyof T) {
  return async () => ({ Component: (await load())[key] as ComponentType })
}

function workspaceRoot(workspace?: StaffWorkspaceId) {
  return async () => {
    const { WorkspaceRootRedirect } = await import('./pages/AdminOverviewPage')
    const Component: ComponentType = () => <WorkspaceRootRedirect workspace={workspace} />
    return { Component }
  }
}

function asmPrepTab() {
  return async () => {
    const { AsmPreparationDetailPage } = await import('@/features/cruises')
    return { Component: AsmPreparationDetailPage }
  }
}

function staffAreaPage(area: 'checkin' | 'finance') {
  return async () => {
    const { AdminStaffFunctionPage } = await import('./pages/AdminStaffFunctionPage')
    const Component: ComponentType = () => <AdminStaffFunctionPage area={area} />
    return { Component }
  }
}

// =========================================================================
// 1. ADMIN WORKSPACE (/admin)
// =========================================================================
const adminWorkspaceRoutes: RouteObject[] = [
  { path: '/admin', lazy: workspaceRoot('admin') },
  { path: '/admin/system', lazy: featurePage(() => import('@/features/employees'), 'EmployeesPage') },
  { path: '/admin/ship-types', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'ShipTypeCatalogPage') },
  { path: '/admin/ship-types/new', lazy: shipPageWithViewer('ShipTypeDesignPage') },
  { path: '/admin/ship-types/:typeId', lazy: shipPageWithViewer('ShipTypeDetailPage') },
  { path: '/admin/ship-types/:typeId/edit', lazy: shipPageWithViewer('ShipTypeDesignPage') },
  { path: '/admin/ship-import', lazy: featurePage(loadShipImportPage, 'ShipImportPage') },
  { path: '/admin/ships', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'ShipListPage') },
  { path: '/admin/ships/:id', lazy: shipPageWithViewer('ShipDetailPage') },
  { path: '/admin/ships/:id/edit', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'ShipFormPage') },
  { path: '/admin/ship-models', lazy: featurePage(loadModelViewerPage, 'ModelViewerPage') },
  { path: '/admin/fleet-dashboard', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'FleetDashboardPage') },
]

// =========================================================================
// 2. SHIP MANAGEMENT WORKSPACE (/ship-management)
// =========================================================================
const shipManagementRoutes: RouteObject[] = [
  { path: '/ship-management', lazy: workspaceRoot('ship-management') },
  { path: '/ship-management/ships', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'ShipListPage') },
  { path: '/ship-management/ships/new', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'ShipProvisionPage') },
  { path: '/ship-management/ships/:id', lazy: shipPageWithViewer('ShipDetailPage') },
  { path: '/ship-management/ships/:id/edit', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'ShipFormPage') },
  { path: '/ship-management/ships/:shipId/regulations', lazy: featurePage(() => import('@/features/regulations'), 'ShipRegulationsPage') },
  { path: '/ship-management/ship-types/:typeId', lazy: shipPageWithViewer('ShipTypeDetailPage') },
  { path: '/ship-management/decks', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'DeckListPage') },
  { path: '/ship-management/decks/new', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'DeckFormPage') },
  { path: '/ship-management/decks/:id', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'DeckDetailPage') },
  { path: '/ship-management/decks/:id/edit', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'DeckFormPage') },
  { path: '/ship-management/cabins', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'CabinListPage') },
  { path: '/ship-management/cabins/new', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'CabinFormPage') },
  { path: '/ship-management/cabins/:id', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'CabinDetailPage') },
  { path: '/ship-management/cabins/:id/edit', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'CabinFormPage') },
  { path: '/ship-management/ship-models', lazy: featurePage(loadModelViewerPage, 'ModelViewerPage') },
  { path: '/ship-management/fleet-dashboard', lazy: featurePage(() => import('@/features/ship-deck-cabin'), 'FleetDashboardPage') },
  { path: '/ship-management/preparation', lazy: featurePage(() => import('@/features/cruises'), 'CruiseWorkInboxPage') },
  { path: '/ship-management/preparation/:cruiseId', lazy: featurePage(() => import('./pages/AdminCruiseDetailPage'), 'AdminCruiseDetailPage') },
  { path: '/ship-management/service-locations', lazy: featurePage(() => import('@/features/cruises'), 'ServiceLocationInboxPage') },
  { path: '/ship-management/staffing-reviews', lazy: featurePage(() => import('@/features/cruises'), 'StaffingReviewInboxPage') },
]

// =========================================================================
// 3. CRUISE MANAGEMENT WORKSPACE (/cruise-management)
// =========================================================================
const cruiseManagementRoutes: RouteObject[] = [
  { path: '/cruise-management', lazy: workspaceRoot('cruise-management') },
  { path: '/cruise-management/trips/*', lazy: featurePage(() => import('@/features/trip-planning'), 'TripPlanningPage') },
  { path: '/cruise-management/cruises', lazy: featurePage(() => import('@/features/cruises'), 'CruiseListPage') },
  { path: '/cruise-management/cruises/new', lazy: featurePage(() => import('@/features/cruises'), 'CruiseFormPage') },
  { path: '/cruise-management/cruises/:cruiseId', lazy: featurePage(() => import('./pages/AdminCruiseDetailPage'), 'AdminCruiseDetailPage') },
  { path: '/cruise-management/cruises/:cruiseId/edit', lazy: featurePage(() => import('@/features/cruises'), 'CruiseFormPage') },
  { path: '/cruise-management/cruises/:cruiseId/regulations', lazy: featurePage(() => import('./pages/CrmCruiseRegulationsRoute'), 'CrmCruiseRegulationsRoute') },
  { path: '/cruise-management/itinerary-history', lazy: featurePage(() => import('@/features/itineraries'), 'ItineraryHistoryPage') },
]

// =========================================================================
// 4. ASM WORKSPACE (/asm)
// =========================================================================
const asmRoutes: RouteObject[] = [
  { path: '/asm', lazy: workspaceRoot('asm') },
  // Preparation
  { path: '/asm/preparation', lazy: featurePage(() => import('@/features/cruises'), 'CruiseWorkInboxPage') },
  { path: '/asm/preparation/:cruiseId', lazy: asmPrepTab() },
  { path: '/asm/preparation/:cruiseId/program', lazy: asmPrepTab() },
  { path: '/asm/preparation/:cruiseId/locations', lazy: asmPrepTab() },
  { path: '/asm/preparation/:cruiseId/packages', lazy: asmPrepTab() },
  { path: '/asm/preparation/:cruiseId/handoff', lazy: asmPrepTab() },
  // Programs
  { path: '/asm/programs', lazy: async () => ({ Component: (await import('./pages/ProgramOperationsRoute')).ProgramOperationsRoute }) },
  { path: '/asm/programs/:cruiseId', lazy: async () => ({ Component: (await import('./pages/ProgramOperationsRoute')).ProgramOperationsRoute }) },
  { path: '/asm/programs/:cruiseId/activities/:activityId', lazy: featurePage(() => import('@/features/activities'), 'ActivityDetailPage') },
  { path: '/asm/programs/:cruiseId/activities/:activityId/edit', lazy: featurePage(() => import('@/features/activities'), 'ActivityFormPage') },
  { path: '/asm/programs/:cruiseId/excursions/:excursionId', lazy: async () => ({ Component: (await import('./pages/ShoreExcursionDetailRoute')).ShoreExcursionDetailRoute }) },
  { path: '/asm/programs/:cruiseId/excursions/:excursionId/edit', lazy: featurePage(() => import('@/features/shore-excursions'), 'ShoreExcursionFormPage') },
  { path: '/asm/programs/:cruiseId/excursions/:excursionId/groups', lazy: featurePage(() => import('@/features/tour-groups'), 'TourGroupListPage') },
  { path: '/asm/programs/:cruiseId/excursions/:excursionId/groups/new', lazy: featurePage(() => import('@/features/tour-groups'), 'TourGroupFormPage') },
  { path: '/asm/programs/:cruiseId/excursions/:excursionId/groups/:groupId', lazy: featurePage(() => import('@/features/tour-groups'), 'TourGroupDetailPage') },
  { path: '/asm/programs/:cruiseId/excursions/:excursionId/groups/:groupId/edit', lazy: featurePage(() => import('@/features/tour-groups'), 'TourGroupFormPage') },
  // Catalog
  { path: '/asm/catalog/services', lazy: featurePage(() => import('@/features/service-packages'), 'ServiceListPage') },
  { path: '/asm/catalog/services/new', lazy: featurePage(() => import('@/features/service-packages'), 'ServiceFormPage') },
  { path: '/asm/catalog/services/:id', lazy: featurePage(() => import('@/features/service-packages'), 'ServiceDetailPage') },
  { path: '/asm/catalog/services/:id/edit', lazy: featurePage(() => import('@/features/service-packages'), 'ServiceFormPage') },
  { path: '/asm/catalog/products', lazy: featurePage(() => import('@/features/service-packages'), 'ProductListPage') },
  { path: '/asm/catalog/products/new', lazy: featurePage(() => import('@/features/service-packages'), 'ProductFormPage') },
  { path: '/asm/catalog/products/:id', lazy: featurePage(() => import('@/features/service-packages'), 'ProductDetailPage') },
  { path: '/asm/catalog/products/:id/edit', lazy: featurePage(() => import('@/features/service-packages'), 'ProductFormPage') },
  { path: '/asm/catalog/activities', lazy: featurePage(() => import('@/features/activities'), 'ActivityListPage') },
  { path: '/asm/catalog/activities/new', lazy: featurePage(() => import('@/features/activities'), 'ActivityFormPage') },
  { path: '/asm/catalog/activities/:activityId', lazy: featurePage(() => import('@/features/activities'), 'ActivityDetailPage') },
  { path: '/asm/catalog/activities/:activityId/edit', lazy: featurePage(() => import('@/features/activities'), 'ActivityFormPage') },
  { path: '/asm/catalog/excursions', lazy: featurePage(() => import('@/features/shore-excursions'), 'ShoreExcursionListPage') },
  { path: '/asm/catalog/excursions/new', lazy: featurePage(() => import('@/features/shore-excursions'), 'ShoreExcursionFormPage') },
  { path: '/asm/catalog/excursions/:excursionId', lazy: async () => ({ Component: (await import('./pages/ShoreExcursionDetailRoute')).ShoreExcursionDetailRoute }) },
  { path: '/asm/catalog/excursions/:excursionId/edit', lazy: featurePage(() => import('@/features/shore-excursions'), 'ShoreExcursionFormPage') },
  { path: '/asm/catalog/tour-groups', lazy: featurePage(() => import('./pages/LegacyTourGroupRoute'), 'LegacyTourGroupRoute') },
  { path: '/asm/catalog/tour-groups/new', lazy: featurePage(() => import('./pages/LegacyTourGroupRoute'), 'LegacyTourGroupRoute') },
  { path: '/asm/catalog/tour-groups/:groupId', lazy: featurePage(() => import('./pages/LegacyTourGroupRoute'), 'LegacyTourGroupRoute') },
  { path: '/asm/catalog/tour-groups/:groupId/edit', lazy: featurePage(() => import('./pages/LegacyTourGroupRoute'), 'LegacyTourGroupRoute') },
  { path: '/asm/catalog/service-packages', lazy: featurePage(() => import('@/features/service-packages'), 'PackageListPage') },
  { path: '/asm/catalog/service-packages/new', lazy: featurePage(() => import('@/features/service-packages'), 'PackageFormPage') },
  { path: '/asm/catalog/service-packages/:id', lazy: featurePage(() => import('@/features/service-packages'), 'PackageDetailPage') },
  { path: '/asm/catalog/service-packages/:id/edit', lazy: featurePage(() => import('@/features/service-packages'), 'PackageFormPage') },
  { path: '/asm/catalog/cruise-package-templates', lazy: featurePage(() => import('@/features/cruise-packages'), 'CruisePackageTemplatePage') },
  // Suppliers & auxiliary
  { path: '/asm/suppliers', lazy: featurePage(() => import('@/features/suppliers'), 'SupplierListPage') },
  { path: '/asm/suppliers/new', lazy: featurePage(() => import('@/features/suppliers'), 'SupplierFormPage') },
  { path: '/asm/suppliers/:supplierId', lazy: featurePage(() => import('@/features/suppliers'), 'SupplierDetailPage') },
  { path: '/asm/suppliers/:supplierId/edit', lazy: featurePage(() => import('@/features/suppliers'), 'SupplierFormPage') },
  { path: '/asm/package-assignments', lazy: featurePage(() => import('@/features/service-packages'), 'PackageAssignmentPage') },
  { path: '/asm/activity-registrations', lazy: featurePage(() => import('@/features/activities'), 'ActivityRegistrationPage') },
]

// =========================================================================
// 5. HR WORKSPACE (/hr)
// =========================================================================
const hrRoutes: RouteObject[] = [
  { path: '/hr', lazy: workspaceRoot('hr') },
  { path: '/hr/employees', lazy: featurePage(() => import('@/features/employees'), 'EmployeesPage') },
  { path: '/hr/staffing', lazy: featurePage(() => import('@/features/cruises'), 'StaffingInboxPage') },
  { path: '/hr/staffing/:cruiseId', lazy: featurePage(() => import('@/features/cruises'), 'StaffingInboxPage') },
]

// =========================================================================
// 6. OPERATIONS WORKSPACE (/operations)
// =========================================================================
const operationsRoutes: RouteObject[] = [
  { path: '/operations', lazy: workspaceRoot('operations') },
  { path: '/operations/reviews', lazy: featurePage(() => import('@/features/cruises'), 'CruisePlanQueuePage') },
  { path: '/operations/reviews/:cruiseId', lazy: featurePage(() => import('./pages/AdminCruiseDetailPage'), 'AdminCruiseDetailPage') },
  { path: '/operations/staffing-reviews', lazy: featurePage(() => import('@/features/cruises'), 'StaffingReviewInboxPage') },
  { path: '/operations/cruises', lazy: featurePage(() => import('@/features/cruises'), 'CruiseListPage') },
  { path: '/operations/cruises/:cruiseId', lazy: featurePage(() => import('./pages/AdminCruiseDetailPage'), 'AdminCruiseDetailPage') },
  { path: '/operations/cruises/:cruiseId/regulations', lazy: featurePage(() => import('@/features/regulations'), 'CruiseRegulationsPage') },
  { path: '/operations/issues', lazy: featurePage(() => import('@/features/operational-issues'), 'IssueListPage') },
  { path: '/operations/issues/new', lazy: featurePage(() => import('@/features/operational-issues'), 'IssueFormPage') },
  { path: '/operations/issues/:issueId', lazy: featurePage(() => import('@/features/operational-issues'), 'IssueDetailPage') },
  { path: '/operations/issues/:issueId/edit', lazy: featurePage(() => import('@/features/operational-issues'), 'IssueFormPage') },
  { path: '/operations/ports', lazy: featurePage(() => import('@/features/itineraries'), 'PortListPage') },
  { path: '/operations/ports/new', lazy: featurePage(() => import('@/features/itineraries'), 'PortFormPage') },
  { path: '/operations/ports/:portId', lazy: featurePage(() => import('@/features/itineraries'), 'PortDetailPage') },
  { path: '/operations/ports/:portId/edit', lazy: featurePage(() => import('@/features/itineraries'), 'PortFormPage') },
  { path: '/operations/destinations', lazy: featurePage(() => import('@/features/itineraries'), 'DestinationListPage') },
  { path: '/operations/destinations/new', lazy: featurePage(() => import('@/features/itineraries'), 'DestinationFormPage') },
  { path: '/operations/destinations/:destinationId', lazy: featurePage(() => import('@/features/itineraries'), 'DestinationDetailPage') },
  { path: '/operations/destinations/:destinationId/edit', lazy: featurePage(() => import('@/features/itineraries'), 'DestinationFormPage') },
  { path: '/operations/tax-rates', lazy: featurePage(() => import('@/features/passenger-charges'), 'TaxRateCatalogPage') },
  { path: '/operations/port-passenger-fees', lazy: featurePage(() => import('@/features/passenger-charges'), 'PortPassengerFeeCatalogPage') },
  { path: '/operations/regulation-documents', lazy: featurePage(() => import('@/features/regulations'), 'RegulationDocumentListPage') },
  { path: '/operations/regulation-documents/new', lazy: featurePage(() => import('@/features/regulations'), 'RegulationDocumentFormPage') },
  { path: '/operations/regulation-documents/:documentId/edit', lazy: featurePage(() => import('@/features/regulations'), 'RegulationDocumentFormPage') },
  { path: '/operations/regulation-documents/:documentId', lazy: featurePage(() => import('@/features/regulations'), 'RegulationDocumentDetailPage') },
  { path: '/operations/regulations', lazy: featurePage(() => import('@/features/regulations'), 'RegulationListPage') },
  { path: '/operations/regulations/new', lazy: featurePage(() => import('@/features/regulations'), 'RegulationFormPage') },
  { path: '/operations/regulations/:regulationId', lazy: featurePage(() => import('@/features/regulations'), 'RegulationDetailPage') },
  { path: '/operations/regulations/:regulationId/edit', lazy: featurePage(() => import('@/features/regulations'), 'RegulationFormPage') },
  { path: '/operations/ships/:shipId/regulations', lazy: featurePage(() => import('@/features/regulations'), 'ShipRegulationsPage') },
  { path: '/operations/itinerary-history', lazy: featurePage(() => import('@/features/itineraries'), 'ItineraryHistoryPage') },
  { path: '/operations/passenger-tracking', lazy: featurePage(() => import('./pages/PassengerManifestPage'), 'PassengerManifestPage') },
  { path: '/operations/suppliers', lazy: featurePage(() => import('@/features/suppliers'), 'SupplierOperationsPage') },
  { path: '/operations/suppliers/new', lazy: featurePage(() => import('@/features/suppliers'), 'SupplierFormPage') },
  { path: '/operations/suppliers/:supplierId/catalog/:contractId/new', lazy: featurePage(() => import('@/features/suppliers'), 'SupplierCatalogBuilderPage') },
  { path: '/operations/suppliers/:supplierId/catalog/:contractId/:menuId/edit', lazy: featurePage(() => import('@/features/suppliers'), 'SupplierCatalogBuilderPage') },
  { path: '/operations/suppliers/:supplierId/catalog/:contractId/:menuId', lazy: featurePage(() => import('@/features/suppliers'), 'SupplierCatalogDetailPage') },
  { path: '/operations/suppliers/:supplierId', lazy: featurePage(() => import('@/features/suppliers'), 'SupplierOperationsDetailPage') },
  { path: '/operations/suppliers/:supplierId/edit', lazy: featurePage(() => import('@/features/suppliers'), 'SupplierFormPage') },
  { path: '/operations/workforce-requirements', lazy: featurePage(() => import('@/features/suppliers'), 'WorkforceRequirementsPage') },
]

// =========================================================================
// 7. BOOKING AGENT WORKSPACE (/booking-agent)
// =========================================================================
const bookingAgentRoutes: RouteObject[] = [
  { path: '/booking-agent', lazy: workspaceRoot('booking-agent') },
  { path: '/booking-agent/bookings', lazy: featurePage(() => import('./pages/AdminBookingPages'), 'AdminBookingListPage') },
  { path: '/booking-agent/bookings/lookup', lazy: featurePage(() => import('./pages/AdminBookingPages'), 'AdminBookingLookupPage') },
  { path: '/booking-agent/bookings/cruises', lazy: featurePage(() => import('./pages/AdminBookingPages'), 'AdminBookingSaleCruisesPage') },
  { path: '/booking-agent/bookings/new', lazy: featurePage(() => import('./pages/AdminBookingPages'), 'AdminBookingCreatePage') },
  { path: '/booking-agent/bookings/:bookingId', lazy: featurePage(() => import('./pages/AdminBookingPages'), 'AdminBookingDetailPage') },
  { path: '/booking-agent/checkin', lazy: staffAreaPage('checkin') },
]

// =========================================================================
// =========================================================================

// =========================================================================
// 9. FINANCE WORKSPACE (/finance)
// =========================================================================
const financeRoutes: RouteObject[] = [
  { path: '/finance', lazy: workspaceRoot('finance') },
  { path: '/finance/transactions', lazy: staffAreaPage('finance') },
  { path: '/finance/bookings', lazy: featurePage(() => import('./pages/AdminBookingPages'), 'AdminBookingListPage') },
  { path: '/finance/bookings/:bookingId', lazy: featurePage(() => import('./pages/AdminBookingPages'), 'AdminBookingDetailPage') },
  { path: '/finance/insurance', lazy: featurePage(() => import('@/features/cruises'), 'FinanceInsuranceInboxPage') },
  { path: '/finance/insurance/:cruiseId', lazy: featurePage(() => import('@/features/cruises'), 'FinanceInsuranceDetailPage') },
]

// =========================================================================
// 10. LEGACY ROLES (CHECKIN_STAFF & CUSTOMER_SERVICE)
// =========================================================================
const legacyRoleRoutes: RouteObject[] = [
  { path: '/checkin', lazy: staffAreaPage('checkin') },
  { path: '/checkin/bookings', lazy: featurePage(() => import('./pages/AdminBookingPages'), 'AdminBookingListPage') },
  { path: '/checkin/bookings/:bookingId', lazy: featurePage(() => import('./pages/AdminBookingPages'), 'AdminBookingDetailPage') },
  { path: '/checkin/passenger-tracking', lazy: featurePage(() => import('./pages/PassengerManifestPage'), 'PassengerManifestPage') },
  { path: '/customer-service', lazy: workspaceRoot('customer-service') },
  { path: '/customer-service/bookings', lazy: featurePage(() => import('./pages/AdminBookingPages'), 'AdminBookingListPage') },
  { path: '/customer-service/bookings/:bookingId', lazy: featurePage(() => import('./pages/AdminBookingPages'), 'AdminBookingDetailPage') },
  { path: '/customer-service/service-requests', lazy: featurePage(() => import('@/features/service-packages'), 'ServiceRequestListPage') },
  { path: '/customer-service/service-requests/:id', lazy: featurePage(() => import('@/features/service-packages'), 'ServiceRequestDetailPage') },
  { path: '/customer-service/issues', lazy: featurePage(() => import('@/features/operational-issues'), 'IssueListPage') },
  { path: '/customer-service/issues/:issueId', lazy: featurePage(() => import('@/features/operational-issues'), 'IssueDetailPage') },
]

// =========================================================================
// 11. LEGACY /admin/* CATCH-ALL FOR AUTHORIZED REDIRECTS (GUARDED BY AdminGuard)
// AdminGuard resolves legacy /admin/* URLs to authorized canonical paths or fails closed (403).
// =========================================================================
const legacyAdminFallbackRoutes: RouteObject[] = [
  { path: '/admin/*', element: null },
]

export const router = createBrowserRouter([
  {
    ErrorBoundary: RouteErrorPage,
    HydrateFallback: RouteLoading,
    Component: BookingSessionLayout,
    children: [
      {
        Component: AdminAccountLayout,
        children: [
          {
            Component: SessionBoundary,
            children: [
              { path: '/login', Component: LoginPage },
              { path: '/activate-employee-account', Component: EmployeeActivationPage },
              { path: '/403', Component: AccessDeniedPage },
              {
                Component: AdminGuard,
                children: [
                  { path: '/', lazy: workspaceRoot() },
                  { path: '/admin/workflow', element: <Navigate to="/admin" replace /> },
                  { path: '/admin/workspaces/:workspaceId', element: <Navigate to="/admin" replace /> },
                  ...adminWorkspaceRoutes,
                  ...shipManagementRoutes,
                  ...cruiseManagementRoutes,
                  ...asmRoutes.map(route => {
                    if (!route.path?.startsWith('/asm/programs/:cruiseId/') || !route.lazy || typeof route.lazy !== 'function') return route
                    const load = route.lazy
                    return { ...route, lazy: async () => {
                      const [loaded, { AsmProgramResourceBoundary }] = await Promise.all([load(), import('./pages/AsmProgramResourceBoundary')])
                      const Page = loaded.Component as ComponentType
                      return { ...loaded, Component: () => <AsmProgramResourceBoundary><Page /></AsmProgramResourceBoundary> }
                    } }
                  }),
                  ...hrRoutes,
                  ...operationsRoutes,
                  ...bookingAgentRoutes,
                  ...financeRoutes,
                  ...legacyRoleRoutes,
                  ...legacyAdminFallbackRoutes,
                ],
              },
            ],
          },
        ],
      },
    ],
  },
])
