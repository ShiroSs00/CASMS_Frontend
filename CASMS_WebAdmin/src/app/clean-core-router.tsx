import { createBrowserRouter, Navigate } from 'react-router'
import {
  CleanCoreActivatePage,
  CleanCoreLoginPage,
  CleanCoreNotAvailablePage,
  CleanCoreRootRedirect,
} from '@/features/auth/clean-core'
import {
  CleanCoreAdminCabinTypesRoute,
  CleanCoreAdminModelsRoute,
  CleanCoreAdminUsersRoute,
  CleanCoreAsmPlacementsRoute,
  CleanCoreAsmPortsRoute,
  CleanCoreAsmShipActivitiesRoute,
  CleanCoreAsmSuppliersRoute,
  CleanCoreAssignmentCandidatesRoute,
  CleanCoreCmRouteLegsRoute,
  CleanCoreCmTemplatesRoute,
  CleanCoreCreateCruiseRoute,
  CleanCoreCruisesListRoute,
  CleanCoreCruiseStudioRoute,
  CleanCoreFinanceContractsRoute,
  CleanCoreFinanceOperationsRoute,
  CleanCoreOpsCabinTypesRoute,
  CleanCoreOpsFleetRoute,
  CleanCoreOpsGovernanceRoute,
  CleanCoreOpsPortOperationsRoute,
  CleanCoreOpsPortsRoute,
  CleanCoreOpsRouteLegsRoute,
  CleanCoreOpsTemplatesRoute,
  CleanCoreOpsWeatherRoute,
  CleanCoreOverviewRoute,
  CleanCoreShipCabinTypesRoute,
  CleanCoreShipManagerFleetRoute,
  CleanCoreStaffOperationsRoute,
  CleanCoreSupplierSectionRoute,
} from './CleanCoreRoutes'
import { RouteErrorPage } from './RouteErrorPage'
import { RouteLoading } from './RouteLoading'

/**
 * Isolated Clean Core router for WebAdmin (P01 + P02 Refined).
 * Mounts ONLY verified auth, P01 IAM/Admin/Candidates, and P02 Fleet/Supplier/Catalog routes
 * with dedicated list/detail routes and hierarchical Supplier submenus.
 */
export function createCleanCoreAdminRouter() {
  return createBrowserRouter([
    {
      ErrorBoundary: RouteErrorPage,
      HydrateFallback: RouteLoading,
      children: [
        { path: '/', Component: CleanCoreRootRedirect },
        { path: '/login', Component: CleanCoreLoginPage },
        { path: '/activate', Component: CleanCoreActivatePage },
        { path: '/overview', Component: CleanCoreOverviewRoute },
        // ADMIN
        { path: '/admin', element: <Navigate to="/admin/users" replace /> },
        { path: '/admin/users', Component: CleanCoreAdminUsersRoute },
        { path: '/admin/models', Component: CleanCoreAdminModelsRoute },
        { path: '/admin/cabin-types', Component: CleanCoreAdminCabinTypesRoute },
        // OPERATIONS_MANAGER
        { path: '/ops', element: <Navigate to="/ops/fleet" replace /> },
        { path: '/ops/fleet', Component: CleanCoreOpsFleetRoute },
        { path: '/ops/fleet/:shipId', Component: CleanCoreOpsFleetRoute },
        { path: '/ops/cabin-types', Component: CleanCoreOpsCabinTypesRoute },
        { path: '/ops/ports', Component: CleanCoreOpsPortsRoute },
        { path: '/ops/route-legs', Component: CleanCoreOpsRouteLegsRoute },
        { path: '/ops/templates', Component: CleanCoreOpsTemplatesRoute },
        { path: '/ops/templates/:templateId', Component: CleanCoreOpsTemplatesRoute },
        { path: '/ops/governance', Component: CleanCoreOpsGovernanceRoute },
        { path: '/ops/weather', Component: CleanCoreOpsWeatherRoute },
        { path: '/ops/port-operations', Component: CleanCoreOpsPortOperationsRoute },
        { path: '/ops/cruises', element: <CleanCoreCruisesListRoute actorMode="ops" /> },
        { path: '/ops/cruises/:cruiseId', element: <CleanCoreCruiseStudioRoute actorMode="ops" /> },
        // CRUISE_MANAGER (P03 Cruise Planning Studio)
        { path: '/cruise-manager', element: <Navigate to="/cm/cruises" replace /> },
        { path: '/cm/cruises', element: <CleanCoreCruisesListRoute actorMode="cm" /> },
        { path: '/cm/cruises/new', Component: CleanCoreCreateCruiseRoute },
        { path: '/cm/cruises/:cruiseId', element: <CleanCoreCruiseStudioRoute actorMode="cm" /> },
        { path: '/cm/templates', Component: CleanCoreCmTemplatesRoute },
        { path: '/cm/templates/:templateId', Component: CleanCoreCmTemplatesRoute },
        { path: '/cm/route-legs', Component: CleanCoreCmRouteLegsRoute },
        // SHIP_MANAGER
        { path: '/ship', element: <Navigate to="/ship/fleet" replace /> },
        { path: '/ship/fleet', Component: CleanCoreShipManagerFleetRoute },
        { path: '/ship/fleet/:shipId', Component: CleanCoreShipManagerFleetRoute },
        { path: '/ship/cabin-types', Component: CleanCoreShipCabinTypesRoute },
        // ACTIVITY_SERVICE_MANAGER
        { path: '/asm', element: <Navigate to="/asm/suppliers" replace /> },
        { path: '/asm/cruises', element: <CleanCoreCruisesListRoute actorMode="asm" /> },
        { path: '/asm/cruises/:cruiseId', element: <CleanCoreCruiseStudioRoute actorMode="asm" /> },
        { path: '/asm/suppliers', Component: CleanCoreAsmSuppliersRoute },
        { path: '/asm/suppliers/:supplierId', Component: CleanCoreAsmSuppliersRoute },
        { path: '/asm/ship-activities', Component: CleanCoreAsmShipActivitiesRoute },
        { path: '/asm/placements', Component: CleanCoreAsmPlacementsRoute },
        { path: '/asm/ports', Component: CleanCoreAsmPortsRoute },
        // FINANCE_OFFICER
        { path: '/finance', element: <Navigate to="/finance/contracts" replace /> },
        { path: '/finance/contracts', Component: CleanCoreFinanceContractsRoute },
        { path: '/finance/contracts/:supplierId', Component: CleanCoreFinanceContractsRoute },
        { path: '/finance/operations', Component: CleanCoreFinanceOperationsRoute },
        // SUPPLIER (hierarchical submenu routes + role-adaptive /overview redirect so CREW suppliers are not sent to /offerings)
        { path: '/supplier', element: <Navigate to="/overview" replace /> },
        { path: '/supplier/workspace', element: <Navigate to="/overview" replace /> },
        { path: '/supplier/offerings', element: <CleanCoreSupplierSectionRoute section="offerings" /> },
        { path: '/supplier/products', element: <CleanCoreSupplierSectionRoute section="products" /> },
        { path: '/supplier/menus', element: <CleanCoreSupplierSectionRoute section="menus" /> },
        { path: '/supplier/contracts', element: <CleanCoreSupplierSectionRoute section="contracts" /> },
        { path: '/supplier/teams', element: <CleanCoreSupplierSectionRoute section="teams" /> },
        { path: '/supplier/shore-confirmations', element: <CleanCoreSupplierSectionRoute section="shore-confirmations" /> },
        // SHARED SCOPED ROUTES
        { path: '/assignments/candidates', Component: CleanCoreAssignmentCandidatesRoute },
        // P05 / FE-08 STAFF_MANAGER Port Operations
        { path: '/staff', Component: CleanCoreStaffOperationsRoute },
        { path: '*', Component: CleanCoreNotAvailablePage },
      ],
    },
  ])
}
