import { useCallback, useState } from 'react'
import { CleanCoreShell, useCleanCoreAuth, type CleanCoreContextualNav } from '@/features/auth/clean-core'
import { AdminUsersPage } from '@/features/admin-users'
import { AssignmentCandidatePicker, AssignmentCandidatesPage } from '@/features/assignments'
import { CleanCoreModelCanvas } from '@/features/ship-model-viewer/clean-core'
import {
  CabinTypesPage,
  listAllAuthorizedPorts,
  listPortDestinations,
  listPorts,
  listShips,
  listShipsAvailability,
  OnboardPlacementsPage,
  PortsPage,
  ShipModelsPage,
  ShipsWorkspacePage,
  type CandidatePickerRenderer,
  type ModelViewerRenderer,
  type PlaceableOfferingOption,
} from '@/features/fleet-clean-core'
import {
  listCrewTeams,
  listOfferings,
  listSuppliers,
  ShipActivitiesPage,
  SupplierPortalPage,
  SuppliersWorkspacePage,
  type SupplierSection,
} from '@/features/catalog-clean-core'
import {
  CreateCruisePage,
  CruisesListPage,
  CruiseStudioPage,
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
  const loadOnboardOfferings = useCallback(async (signal: AbortSignal): Promise<readonly PlaceableOfferingOption[]> => {
    const [shipIncluded, supPage] = await Promise.all([
      listOfferings({ scope: 'ship-included', signal }).catch(() => ({ items: [] })),
      listSuppliers({ page: 0, size: 20, signal }).catch(() => ({ items: [] })),
    ])
    const supplierOfferings = await Promise.all(
      supPage.items
        .filter(s => s.status === 'ACTIVE' && s.kind === 'SERVICE_ACTIVITY')
        .map(s => listOfferings({ scope: s.id, signal }).catch(() => ({ items: [] }))),
    )
    const merged = [
      ...shipIncluded.items,
      ...supplierOfferings.flatMap(p => p.items),
    ]
    return merged.map(o => ({
      id: o.id,
      code: o.code,
      name: o.name,
      kind: o.kind,
      locationType: o.locationType,
      status: o.status,
    }))
  }, [])

  return (
    <CleanCoreShell allowedRoles={['ACTIVITY_SERVICE_MANAGER']}>
      <OnboardPlacementsPage canPlace loadOnboardOfferings={loadOnboardOfferings} />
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
    async (signal: AbortSignal) => {
      const res = await listPorts({ page: 0, size: 50, signal })
      return res.items
    },
    [],
  )
  const loadDestinationsFn = useCallback(
    async (portId: string, signal: AbortSignal) => {
      const res = await listPortDestinations({ portId, page: 0, size: 50, signal })
      return res.items
    },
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
  const loadShipsFn = useCallback(async (signal?: AbortSignal) => (await listShips({ page: 0, size: 50, signal })).items, [])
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
  const loadShipsFn = useCallback(async (signal?: AbortSignal) => (await listShips({ page: 0, size: 50, signal })).items, [])
  const loadShoreCandidatesFn = useCallback(async (signal?: AbortSignal) => {
    const supPage = await listSuppliers({ page: 0, size: 50, signal }).catch(() => ({ items: [] }))
    const offPages = await Promise.all(
      supPage.items
        .filter(s => s.status === 'ACTIVE')
        .map(async s => {
          const page = await listOfferings({ scope: s.id, signal }).catch(() => ({ items: [] }))
          return page.items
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
    return offPages.flat()
  }, [])
  const loadCrewTeamsFn = useCallback(async (signal?: AbortSignal): Promise<readonly EligibleCrewTeamOption[]> => {
    const supPage = await listSuppliers({ page: 0, size: 50, signal }).catch(() => ({ items: [] }))
    const teamPages = await Promise.all(
      supPage.items
        .filter(s => s.status === 'ACTIVE')
        .map(s => listCrewTeams({ supplierId: s.id, signal }).catch(() => ({ items: [] }))),
    )
    return teamPages
      .flatMap(p => p.items)
      .filter(t => t.status === 'APPROVED')
      .map(t => ({
        id: t.id,
        contractId: t.contractId,
        code: t.code,
        name: t.name,
        teamType: t.teamType,
        headcount: t.headcount,
        pricePerDayVnd: t.pricePerDayVnd,
      }))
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
