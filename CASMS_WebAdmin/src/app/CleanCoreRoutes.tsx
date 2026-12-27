import { useCallback, useMemo, useState } from 'react'
import { CleanCoreShell, useCleanCoreAuth, WEBADMIN_CLEAN_CORE_ROLES, type CleanCoreContextualNav } from '@/features/auth/clean-core'
import { CleanCoreDashboardPage, type DashboardPorts } from '@/features/dashboard-clean-core'
import { AdminUsersPage, listAdminUsers } from '@/features/admin-users'
import { AssignmentCandidatePicker, AssignmentCandidatesPage } from '@/features/assignments'
import { CleanCoreModelCanvas } from '@/features/ship-model-viewer/clean-core'
import {
  CabinTypesPage,
  listAllAuthorizedDestinations,
  listAllAuthorizedPorts,
  listAllAuthorizedShips,
  listShipMaintenanceBlocks,
  listShipsAvailability,
  OnboardPlacementsPage,
  PortsPage,
  ShipModelsPage,
  ShipsWorkspacePage,
  type CandidatePickerRenderer,
  type ModelViewerRenderer,
} from '@/features/fleet-clean-core'
import {
  listAllCatalogPages,
  listAllOfferings,
  listAllSuppliers,
  listCrewTeams,
  ShipActivitiesPage,
  SupplierPortalPage,
  SuppliersWorkspacePage,
  type SupplierSection,
} from '@/features/catalog-clean-core'
import {
  CreateCruisePage,
  CruisesListPage,
  CruiseStudioPage,
  getCruiseDepartureReadiness,
  getCruiseDetail,
  getCruiseReadiness,
  getOperationalTimeline,
  listCruiseOfferings,
  PortOperationsWorkspacePage,
  RouteLegsPage,
  TemplatesPage,
  type EligibleCrewTeamOption,
  type OpsManagerPickerRenderer,
  type PlanningCandidatePickerRenderer,
} from '@/features/planning-clean-core'

const renderCleanCoreViewer: ModelViewerRenderer = props => <CleanCoreModelCanvas {...props} />

const renderShipManagerCandidatePicker: CandidatePickerRenderer = ({ selectedId, onSelect }) => (
  <AssignmentCandidatePicker
    allowedRoles={['SHIP_MANAGER']}
    selectedId={selectedId}
    onSelect={candidate => onSelect({ id: candidate.id, username: candidate.username })}
  />
)

const dashboardPorts: DashboardPorts = {
  loadCruiseDetail: (cruiseId, signal) => getCruiseDetail({ cruiseId, signal }),
  loadCruiseReadiness: (cruiseId, signal) => getCruiseReadiness({ cruiseId, signal }),
  loadCruiseDepartureReadiness: (cruiseId, signal) => getCruiseDepartureReadiness({ cruiseId, signal }),
  loadOperationalTimeline: (cruiseId, signal) => getOperationalTimeline({ cruiseId, signal }),
  loadCruiseOfferings: (cruiseId, signal) => listCruiseOfferings({ cruiseId, signal }),
  loadShipMaintenanceBlocks: (shipId, signal) => listShipMaintenanceBlocks({ shipId, signal }),
  loadAdminUsers: ({ status, role, page, size, signal }) =>
    listAdminUsers({ status, role, page, size, sort: 'username,asc', signal }),
}

export function CleanCoreOverviewRoute() {
  const { status, session } = useCleanCoreAuth()
  const sessionPort = useMemo(
    () => (status === 'authenticated' && session
      ? {
          role: session.identity.role,
          actorId: session.identity.id,
          generation: session.generation,
        }
      : null),
    [session, status],
  )
  return (
    <CleanCoreShell allowedRoles={WEBADMIN_CLEAN_CORE_ROLES}>
      <CleanCoreDashboardPage session={sessionPort} ports={dashboardPorts} />
    </CleanCoreShell>
  )
}

export function CleanCoreAdminUsersRoute() {
  const { session } = useCleanCoreAuth()
  return (
    <CleanCoreShell allowedRoles={['ADMIN']}>
      <AdminUsersPage currentUserId={session?.identity.id ?? null} />
    </CleanCoreShell>
  )
}

export function CleanCoreAdminModelsRoute() {
  return (
    <CleanCoreShell allowedRoles={['ADMIN']}>
      <ShipModelsPage canImport renderViewer={renderCleanCoreViewer} />
    </CleanCoreShell>
  )
}

export function CleanCoreAdminCabinTypesRoute() {
  return (
    <CleanCoreShell allowedRoles={['ADMIN']}>
      <CabinTypesPage canCreate />
    </CleanCoreShell>
  )
}

export function CleanCoreAssignmentCandidatesRoute() {
  const { session } = useCleanCoreAuth()
  return (
    <CleanCoreShell allowedRoles={['OPERATIONS_MANAGER', 'CRUISE_MANAGER']}>
      <AssignmentCandidatesPage actorRole={session?.identity.role ?? null} />
    </CleanCoreShell>
  )
}

export function CleanCoreShipManagerFleetRoute() {
  return (
    <CleanCoreShell allowedRoles={['SHIP_MANAGER']}>
      <ShipsWorkspacePage mode="ship-manager" renderViewer={renderCleanCoreViewer} />
    </CleanCoreShell>
  )
}

export function CleanCoreOpsFleetRoute() {
  return (
    <CleanCoreShell allowedRoles={['OPERATIONS_MANAGER']}>
      <ShipsWorkspacePage
        mode="ops"
        renderViewer={renderCleanCoreViewer}
        renderShipManagerPicker={renderShipManagerCandidatePicker}
      />
    </CleanCoreShell>
  )
}

export function CleanCoreOpsCabinTypesRoute() {
  return (
    <CleanCoreShell allowedRoles={['OPERATIONS_MANAGER']}>
      <CabinTypesPage canCreate={false} />
    </CleanCoreShell>
  )
}

export function CleanCoreShipCabinTypesRoute() {
  return (
    <CleanCoreShell allowedRoles={['SHIP_MANAGER']}>
      <CabinTypesPage canCreate={false} />
    </CleanCoreShell>
  )
}

export function CleanCoreOpsPortsRoute() {
  return (
    <CleanCoreShell allowedRoles={['OPERATIONS_MANAGER']}>
      <PortsPage canManage />
    </CleanCoreShell>
  )
}

export function CleanCoreAsmPortsRoute() {
  return (
    <CleanCoreShell allowedRoles={['ACTIVITY_SERVICE_MANAGER']}>
      <PortsPage canManage={false} />
    </CleanCoreShell>
  )
}

export function CleanCoreAsmSuppliersRoute() {
  return (
    <CleanCoreShell allowedRoles={['ACTIVITY_SERVICE_MANAGER']}>
      <SuppliersWorkspacePage mode="asm" />
    </CleanCoreShell>
  )
}

export function CleanCoreAsmShipActivitiesRoute() {
  return (
    <CleanCoreShell allowedRoles={['ACTIVITY_SERVICE_MANAGER']}>
      <ShipActivitiesPage />
    </CleanCoreShell>
  )
}

export function CleanCoreAsmPlacementsRoute() {
  return (
    <CleanCoreShell allowedRoles={['ACTIVITY_SERVICE_MANAGER']}>
      <OnboardPlacementsPage canPlace />
    </CleanCoreShell>
  )
}

export function CleanCoreFinanceContractsRoute() {
  return (
    <CleanCoreShell allowedRoles={['FINANCE_OFFICER']}>
      <SuppliersWorkspacePage mode="finance" />
    </CleanCoreShell>
  )
}

export function CleanCoreSupplierSectionRoute({ section }: { section: SupplierSection }) {
  const loadPortsFn = useCallback(
    (signal: AbortSignal) => listAllAuthorizedPorts({ signal }),
    [],
  )
  const loadDestinationsFn = useCallback(
    (portId: string, signal: AbortSignal) => listAllAuthorizedDestinations({ portId, signal }),
    [],
  )
  return (
    <CleanCoreShell allowedRoles={['SUPPLIER']}>
      <SupplierPortalPage
        section={section}
        loadPorts={loadPortsFn}
        loadPortDestinations={loadDestinationsFn}
      />
    </CleanCoreShell>
  )
}

// --- P03 Cruise Planning Studio Routes ---

const renderAsmCandidatePicker: PlanningCandidatePickerRenderer = ({
  selectedId,
  onSelect,
  onSelectionInvalidated,
}) => (
  <AssignmentCandidatePicker
    allowedRoles={['ACTIVITY_SERVICE_MANAGER']}
    selectedId={selectedId}
    onSelect={candidate => onSelect({ id: candidate.id, username: candidate.username })}
    onSelectionInvalidated={onSelectionInvalidated}
  />
)

const renderOpsCruiseManagerPicker: OpsManagerPickerRenderer = ({
  targetRole,
  selectedId,
  onSelect,
  onSelectionInvalidated,
}) => (
  <AssignmentCandidatePicker
    key={targetRole}
    allowedRoles={[targetRole]}
    selectedId={selectedId}
    onSelect={candidate => onSelect({ id: candidate.id, username: candidate.username, role: candidate.role })}
    onSelectionInvalidated={onSelectionInvalidated}
  />
)

export function CleanCoreOpsRouteLegsRoute() {
  const loadPortsFn = useCallback((signal?: AbortSignal) => listAllAuthorizedPorts({ signal }), [])
  return (
    <CleanCoreShell allowedRoles={['OPERATIONS_MANAGER']}>
      <RouteLegsPage canManage loadPorts={loadPortsFn} />
    </CleanCoreShell>
  )
}

export function CleanCoreCmRouteLegsRoute() {
  const loadPortsFn = useCallback((signal?: AbortSignal) => listAllAuthorizedPorts({ signal }), [])
  return (
    <CleanCoreShell allowedRoles={['CRUISE_MANAGER']}>
      <RouteLegsPage canManage={false} loadPorts={loadPortsFn} />
    </CleanCoreShell>
  )
}

export function CleanCoreCmTemplatesRoute() {
  const loadPortsFn = useCallback((signal?: AbortSignal) => listAllAuthorizedPorts({ signal }), [])
  return (
    <CleanCoreShell allowedRoles={['CRUISE_MANAGER']}>
      <TemplatesPage loadPorts={loadPortsFn} />
    </CleanCoreShell>
  )
}

export function CleanCoreCruisesListRoute({ actorMode }: { actorMode: 'cm' | 'asm' | 'ops' }) {
  const role = actorMode === 'cm' ? 'CRUISE_MANAGER' : actorMode === 'asm' ? 'ACTIVITY_SERVICE_MANAGER' : 'OPERATIONS_MANAGER'
  return (
    <CleanCoreShell allowedRoles={[role]}>
      <CruisesListPage actorMode={actorMode} />
    </CleanCoreShell>
  )
}

export function CleanCoreCreateCruiseRoute() {
  const loadShipsFn = useCallback((signal?: AbortSignal) => listAllAuthorizedShips({ signal }), [])
  const loadAvailFn = useCallback(
    async (departureAt: string, returnAt: string, signal?: AbortSignal) =>
      listShipsAvailability({ departureAt, returnAt, signal }),
    [],
  )
  const loadPortsFn = useCallback((signal?: AbortSignal) => listAllAuthorizedPorts({ signal }), [])
  return (
    <CleanCoreShell allowedRoles={['CRUISE_MANAGER']}>
      <CreateCruisePage loadShips={loadShipsFn} loadShipsAvailability={loadAvailFn} loadPorts={loadPortsFn} />
    </CleanCoreShell>
  )
}

export function CleanCoreStaffOperationsRoute() {
  return (
    <CleanCoreShell allowedRoles={['STAFF_MANAGER']}>
      <PortOperationsWorkspacePage actorRole="STAFF_MANAGER" />
    </CleanCoreShell>
  )
}

export function CleanCoreCruiseStudioRoute({ actorMode }: { actorMode: 'cm' | 'asm' | 'ops' }) {
  const { session } = useCleanCoreAuth()
  const role = actorMode === 'cm' ? 'CRUISE_MANAGER' : actorMode === 'asm' ? 'ACTIVITY_SERVICE_MANAGER' : 'OPERATIONS_MANAGER'
  const [contextualNav, setContextualNav] = useState<CleanCoreContextualNav | null>(null)
  const loadPortsFn = useCallback((signal?: AbortSignal) => listAllAuthorizedPorts({ signal }), [])
  const loadShipsFn = useCallback((signal?: AbortSignal) => listAllAuthorizedShips({ signal }), [])
  const loadShoreCandidatesFn = useCallback(async (signal?: AbortSignal) => {
    const allSuppliers = await listAllSuppliers({ signal })
    const activeServiceSuppliers = allSuppliers.filter(s => s.status === 'ACTIVE' && s.kind === 'SERVICE_ACTIVITY')
    const out: {
      offeringId: string
      code: string
      name: string
      supplierName: string
      durationMinutes: number | null
      capacity: number | null
      status: string
    }[] = []
    const CONCURRENCY = 4
    for (let i = 0; i < activeServiceSuppliers.length; i += CONCURRENCY) {
      if (signal?.aborted) break
      const batch = activeServiceSuppliers.slice(i, i + CONCURRENCY)
      const pages = await Promise.all(
        batch.map(async s => {
          const items = await listAllOfferings({ scope: s.id, signal })
          return items
            .filter(o => o.locationType === 'ONSHORE' && o.status !== 'RETIRED')
            .map(o => ({
              offeringId: o.id,
              code: o.code,
              name: o.name,
              supplierName: s.name,
              durationMinutes: o.durationMinutes,
              capacity: o.capacity,
              status: o.status,
            }))
        }),
      )
      for (const rows of pages) out.push(...rows)
    }
    return out
  }, [])
  const loadCrewTeamsFn = useCallback(async (signal?: AbortSignal): Promise<readonly EligibleCrewTeamOption[]> => {
    const allSuppliers = await listAllSuppliers({ signal })
    const activeCrewSuppliers = allSuppliers.filter(s => s.status === 'ACTIVE' && s.kind === 'CREW')
    const out: EligibleCrewTeamOption[] = []
    const CONCURRENCY = 4
    for (let i = 0; i < activeCrewSuppliers.length; i += CONCURRENCY) {
      if (signal?.aborted) break
      const batch = activeCrewSuppliers.slice(i, i + CONCURRENCY)
      const pages = await Promise.all(
        batch.map(s =>
          listAllCatalogPages(
            (page, size, sig) => listCrewTeams({ supplierId: s.id, page, size, signal: sig }),
            { pageSize: 50, maxPages: 20, signal, codePrefix: 'CRUISE_CREW_TEAMS', entityLabel: 'đội thuê ngoài' },
          ),
        ),
      )
      for (const list of pages) {
        for (const t of list) {
          if (t.status !== 'APPROVED') continue
          out.push({
            id: t.id,
            contractId: t.contractId,
            code: t.code,
            name: t.name,
            teamType: t.teamType,
            headcount: t.headcount,
            pricePerDayVnd: t.pricePerDayVnd,
          })
        }
      }
    }
    return out
  }, [])

  return (
    <CleanCoreShell allowedRoles={[role]} contextualNav={contextualNav}>
      <CruiseStudioPage
        actorMode={actorMode}
        actorUserId={session?.identity.id ?? null}
        loadPorts={loadPortsFn}
        loadShips={actorMode === 'cm' ? loadShipsFn : undefined}
        loadShoreOfferingCandidates={actorMode === 'asm' ? loadShoreCandidatesFn : undefined}
        loadCrewTeamOptions={actorMode === 'cm' ? loadCrewTeamsFn : undefined}
        renderAsmPicker={actorMode === 'cm' ? renderAsmCandidatePicker : undefined}
        renderOpsManagerPicker={actorMode === 'ops' ? renderOpsCruiseManagerPicker : undefined}
        onContextualNavChange={setContextualNav}
      />
    </CleanCoreShell>
  )
}
