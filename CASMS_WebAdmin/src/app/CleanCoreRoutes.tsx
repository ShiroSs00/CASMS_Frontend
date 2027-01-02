import { useCallback, useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { CleanCoreShell, useCleanCoreAuth, WEBADMIN_CLEAN_CORE_ROLES, type CleanCoreContextualNav } from '@/features/auth/clean-core'
import {
  aggregateAdminCatalogHealth,
  aggregateAsmSupplierSummary,
  aggregateFinanceActionSummary,
  aggregateOpsWeatherAlertsSummary,
  aggregateSupplierShoreSummary,
  CleanCoreDashboardPage,
  collectBoundedDashboardPages,
  type DashboardPorts,
} from '@/features/dashboard-clean-core'
import { AdminUsersPage, listAdminUsers } from '@/features/admin-users'
import { AssignmentCandidatePicker, AssignmentCandidatesPage } from '@/features/assignments'
import { CleanCoreModelCanvas } from '@/features/ship-model-viewer/clean-core'
import {
  CabinTypesPage,
  listAllAuthorizedDestinations,
  listAllAuthorizedPorts,
  listAllAuthorizedShips,
  listAllShipAreas,
  listCabinTypes,
  listShipMaintenanceBlocks,
  listShipModels,
  listShipOfferingPlacements,
  listShipsAvailability,
  OnboardPlacementsPage,
  PortsPage,
  ShipModelsPage,
  ShipsWorkspacePage,
  type CandidatePickerRenderer,
  type ModelViewerRenderer,
  type ShipInspectionPort,
} from '@/features/fleet-clean-core'
import {
  listAllCatalogPages,
  listAllOfferings,
  listAllSupplierContracts,
  listAllSuppliers,
  listContractRates,
  listCrewTeams,
  listMenus,
  listSupplierShoreConfirmationCruises,
  listSuppliers,
  ShipActivitiesPage,
  SupplierPortalPage,
  SuppliersWorkspacePage,
  type SupplierSection,
} from '@/features/catalog-clean-core'
import {
  FinanceOperationsPage,
  listFinanceCosts,
  listSupplierPayables,
} from '@/features/finance-clean-core'
import {
  CreateCruisePage,
  CruisesListPage,
  CruiseStudioPage,
  formatWeatherAlertStatusVi,
  formatWeatherHazardTypeVi,
  formatWeatherPriorityVi,
  getCruiseDepartureReadiness,
  getCruiseDetail,
  getCruiseReadiness,
  getCruiseShipInspection,
  getOperationalTimeline,
  listCruiseOfferings,
  listCruises,
  listWeatherAlerts,
  OpsGovernancePage,
  PortOperationsWorkspacePage,
  RouteLegsPage,
  sanitizeWeatherTextVi,
  TemplatesPage,
  upsertCruiseInspectionItem,
  WeatherMonitoringPage,
  type EligibleCrewTeamOption,
  type OnboardOfferingCandidateOption,
  type OnboardOfferingMenuOption,
  type OnboardOfferingRateOption,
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
  loadAuthorizedShips: async signal => {
    const ships = await listAllAuthorizedShips({ signal })
    return ships.map(s => ({ id: s.id, code: s.code, name: s.name }))
  },
  loadAdminUsers: ({ status, role, page, size, signal }) =>
    listAdminUsers({ status, role, page, size, sort: 'username,asc', signal }),
  loadOpsWeatherAlertsSummary: async signal => {
    const mapAlert = (raw: Awaited<ReturnType<typeof listWeatherAlerts>>['items'][number]) => ({
      id: raw.id,
      cruiseId: raw.cruiseId,
      cruiseCode: raw.cruiseCode,
      cruiseTitle: raw.cruiseTitle,
      hazardLabel: formatWeatherHazardTypeVi(raw.hazardType),
      priority: raw.reviewPriority,
      priorityLabel: formatWeatherPriorityVi(raw.reviewPriority),
      status: raw.alertStatus,
      statusLabel: formatWeatherAlertStatusVi(raw.alertStatus),
      reason: sanitizeWeatherTextVi(raw.reason),
    })
    const [openSettled, reviewSettled] = await Promise.allSettled([
      collectBoundedDashboardPages({
        entityLabel: 'cảnh báo thời tiết OPEN',
        getId: a => a.id,
        pageSize: 50,
        maxPages: 20,
        signal,
        fetchPage: async ({ page, size, signal: sig }: { page: number; size: number; signal?: AbortSignal }) => {
          const res = await listWeatherAlerts({ status: 'OPEN', page, size, signal: sig })
          return { items: res.items.map(mapAlert), total: res.total }
        },
      }),
      collectBoundedDashboardPages({
        entityLabel: 'cảnh báo thời tiết REVIEW_REQUIRED',
        getId: a => a.id,
        pageSize: 50,
        maxPages: 20,
        signal,
        fetchPage: async ({ page, size, signal: sig }: { page: number; size: number; signal?: AbortSignal }) => {
          const res = await listWeatherAlerts({ status: 'REVIEW_REQUIRED', page, size, signal: sig })
          return { items: res.items.map(mapAlert), total: res.total }
        },
      }),
    ])
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    if (openSettled.status === 'rejected' && reviewSettled.status === 'rejected') {
      throw openSettled.reason
    }
    return aggregateOpsWeatherAlertsSummary({
      open: openSettled.status === 'fulfilled'
        ? { ok: true, result: openSettled.value }
        : { ok: false, error: openSettled.reason instanceof Error ? openSettled.reason.message : 'Không tải được nhóm OPEN.' },
      review: reviewSettled.status === 'fulfilled'
        ? { ok: true, result: reviewSettled.value }
        : { ok: false, error: reviewSettled.reason instanceof Error ? reviewSettled.reason.message : 'Không tải được nhóm REVIEW_REQUIRED.' },
      previewLimit: 10,
    })
  },
  loadFinanceActionSummary: async signal => {
    const [costsRes, payablesRes, suppliersRes] = await Promise.allSettled([
      listFinanceCosts({ verificationStatus: 'SUBMITTED', signal }),
      listSupplierPayables({ page: 0, size: 1, signal }),
      collectBoundedDashboardPages({
        entityLabel: 'đối tác cung ứng',
        getId: s => s.id,
        pageSize: 100,
        maxPages: 20,
        signal,
        fetchPage: ({ page, size, signal: sig }: { page: number; size: number; signal?: AbortSignal }) =>
          listSuppliers({ page, size, signal: sig }),
      }),
    ])
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    return aggregateFinanceActionSummary({
      costs: costsRes.status === 'fulfilled'
        ? { ok: true, count: costsRes.value.length }
        : { ok: false, error: costsRes.reason instanceof Error ? costsRes.reason.message : 'Không tải được chi phí chờ duyệt.' },
      payables: payablesRes.status === 'fulfilled'
        ? {
            ok: true,
            totalOverdueFinalizedVnd: payablesRes.value.totalOverdueFinalizedVnd,
            totalFinalizedOutstandingVnd: payablesRes.value.totalFinalizedOutstandingVnd,
            totalPendingSettlementVnd: payablesRes.value.totalPendingSettlementVnd,
          }
        : { ok: false, error: payablesRes.reason instanceof Error ? payablesRes.reason.message : 'Không tải được công nợ đối tác.' },
      suppliers: suppliersRes.status === 'fulfilled'
        ? { ok: true, result: suppliersRes.value }
        : { ok: false, error: suppliersRes.reason instanceof Error ? suppliersRes.reason.message : 'Không tải được danh sách đối tác.' },
    })
  },
  loadAsmSupplierSummary: async signal => {
    const res = await collectBoundedDashboardPages({
      entityLabel: 'đối tác cung ứng',
      getId: s => s.id,
      pageSize: 100,
      maxPages: 20,
      signal,
      fetchPage: ({ page, size, signal: sig }: { page: number; size: number; signal?: AbortSignal }) =>
        listSuppliers({ page, size, signal: sig }),
    })
    return aggregateAsmSupplierSummary(res)
  },
  loadSupplierShoreConfirmationSummary: async signal => {
    const res = await collectBoundedDashboardPages({
      entityLabel: 'chuyến cần xác nhận tour bờ',
      getId: item => item.cruiseId,
      pageSize: 50,
      maxPages: 20,
      signal,
      fetchPage: ({ page, size, signal: sig }: { page: number; size: number; signal?: AbortSignal }) =>
        listSupplierShoreConfirmationCruises({ page, size, signal: sig }),
    })
    return aggregateSupplierShoreSummary(res)
  },
  loadAdminCatalogHealth: async signal => {
    const [modelsRes, cabinTypesRes] = await Promise.allSettled([
      collectBoundedDashboardPages({
        entityLabel: 'mẫu tàu',
        getId: m => m.id,
        pageSize: 50,
        maxPages: 20,
        signal,
        fetchPage: ({ page, size, signal: sig }: { page: number; size: number; signal?: AbortSignal }) =>
          listShipModels({ page, size, signal: sig }),
      }),
      listCabinTypes({ signal }),
    ])
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    return aggregateAdminCatalogHealth({
      models: modelsRes.status === 'fulfilled'
        ? { ok: true, result: modelsRes.value }
        : { ok: false, error: modelsRes.reason instanceof Error ? modelsRes.reason.message : 'Không tải được danh sách mẫu tàu.' },
      cabinTypes: cabinTypesRes.status === 'fulfilled'
        ? { ok: true, items: cabinTypesRes.value }
        : { ok: false, error: cabinTypesRes.reason instanceof Error ? cabinTypesRes.reason.message : 'Không tải được danh sách hạng phòng.' },
    })
  },
  loadShipUpcomingCruises: async signal => {
    const all = await listCruises({ signal })
    return all
      .filter(c => c.status === 'APPROVED' || c.status === 'IN_PROGRESS' || c.status === 'PENDING_APPROVAL')
      .map(c => ({
        id: c.id,
        code: c.code,
        title: c.title,
        shipId: c.shipId,
        status: c.status,
        departureAt: c.departureAt,
      }))
  },
}

export function CleanCoreOverviewRoute() {
  const { status, session } = useCleanCoreAuth()
  const sessionPort = useMemo(
    () => (status === 'authenticated' && session
      ? {
          role: session.identity.role,
          actorId: session.identity.id,
          generation: session.generation,
          supplierCapabilities: session.identity.supplierCapabilities,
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

const shipInspectionPort: ShipInspectionPort = {
  listCruisesForShip: async (shipId, signal) => {
    const all = await listCruises({ signal })
    return all
      .filter(c => c.shipId === shipId)
      .map(c => ({
        id: c.id,
        code: c.code,
        title: c.title,
        shipId: c.shipId,
        status: c.status,
        departureAt: c.departureAt,
      }))
  },
  getInspection: (cruiseId, signal) => getCruiseShipInspection({ cruiseId, signal }),
  upsertItem: params => upsertCruiseInspectionItem(params),
}

export function CleanCoreShipManagerFleetRoute() {
  return (
    <CleanCoreShell allowedRoles={['SHIP_MANAGER']}>
      <ShipsWorkspacePage
        mode="ship-manager"
        renderViewer={renderCleanCoreViewer}
        inspectionPort={shipInspectionPort}
      />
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
        inspectionPort={shipInspectionPort}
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

export function CleanCoreFinanceOperationsRoute() {
  const { session } = useCleanCoreAuth()
  const accountScopeKey = session ? `${session.identity.id}|${session.identity.role}` : 'anon'
  return (
    <CleanCoreShell allowedRoles={['FINANCE_OFFICER']}>
      <FinanceOperationsPage accountScopeKey={accountScopeKey} />
    </CleanCoreShell>
  )
}

export function CleanCoreSupplierSectionRoute({ section }: { section: SupplierSection }) {
  const { session } = useCleanCoreAuth()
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
        ownSupplierId={session?.identity.supplierId ?? null}
        loadPorts={loadPortsFn}
        loadPortDestinations={loadDestinationsFn}
      />
    </CleanCoreShell>
  )
}

// --- P03 Cruise Planning Studio Routes ---

const renderAsmCandidatePicker: PlanningCandidatePickerRenderer = ({
  selectedId,
  currentAssignedUserId,
  onSelect,
  onSelectionInvalidated,
}) => (
  <AssignmentCandidatePicker
    allowedRoles={['ACTIVITY_SERVICE_MANAGER']}
    selectedId={selectedId}
    currentAssignedUserId={currentAssignedUserId}
    onSelect={candidate => onSelect({ id: candidate.id, username: candidate.username })}
    onSelectionInvalidated={onSelectionInvalidated}
  />
)

const renderOpsCruiseManagerPicker: OpsManagerPickerRenderer = ({
  targetRole,
  selectedId,
  currentAssignedUserId,
  onSelect,
  onSelectionInvalidated,
}) => (
  <AssignmentCandidatePicker
    key={targetRole}
    allowedRoles={[targetRole]}
    selectedId={selectedId}
    currentAssignedUserId={currentAssignedUserId}
    onSelect={candidate => onSelect({ id: candidate.id, username: candidate.username, role: candidate.role })}
    onSelectionInvalidated={onSelectionInvalidated}
  />
)

export function CleanCoreOpsRouteLegsRoute() {
  const loadPortsFn = useCallback((signal?: AbortSignal) => listAllAuthorizedPorts({ signal }), [])
  const loadShipsFn = useCallback((signal?: AbortSignal) => listAllAuthorizedShips({ signal }), [])
  return (
    <CleanCoreShell allowedRoles={['OPERATIONS_MANAGER']}>
      <RouteLegsPage canManage loadPorts={loadPortsFn} loadShips={loadShipsFn} />
    </CleanCoreShell>
  )
}

export function CleanCoreOpsTemplatesRoute() {
  const loadPortsFn = useCallback((signal?: AbortSignal) => listAllAuthorizedPorts({ signal }), [])
  return (
    <CleanCoreShell allowedRoles={['OPERATIONS_MANAGER']}>
      <TemplatesPage actorMode="ops" loadPorts={loadPortsFn} />
    </CleanCoreShell>
  )
}

export function CleanCoreOpsGovernanceRoute() {
  return (
    <CleanCoreShell allowedRoles={['OPERATIONS_MANAGER']}>
      <OpsGovernancePage />
    </CleanCoreShell>
  )
}

export function CleanCoreOpsWeatherRoute() {
  const loadPortsFn = useCallback((signal?: AbortSignal) => listAllAuthorizedPorts({ signal }), [])
  return (
    <CleanCoreShell allowedRoles={['OPERATIONS_MANAGER']}>
      <WeatherMonitoringPage loadPorts={loadPortsFn} />
    </CleanCoreShell>
  )
}

export function CleanCoreOpsPortOperationsRoute() {
  return (
    <CleanCoreShell allowedRoles={['OPERATIONS_MANAGER']}>
      <PortOperationsWorkspacePage actorRole="OPERATIONS_MANAGER" />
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
      <TemplatesPage actorMode="cm" loadPorts={loadPortsFn} />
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
  const { cruiseId } = useParams()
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
            .filter(o => o.locationType === 'ONSHORE' && o.status === 'ACTIVE')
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
  const loadOnboardCandidatesFn = useCallback(
    async (
      params: { shipId: string; departureAt: string; returnAt: string },
      signal?: AbortSignal,
    ): Promise<readonly OnboardOfferingCandidateOption[]> => {
      const [placementsPage, areasSettled, allSuppliers, shipIncludedSettled] = await Promise.all([
        listAllCatalogPages(
          (page, size, sig) => listShipOfferingPlacements({ shipId: params.shipId, status: 'ACTIVE', page, size, signal: sig }),
          { pageSize: 50, maxPages: 20, signal, codePrefix: 'CRUISE_ONBOARD_PLACEMENTS', entityLabel: 'vị trí dịch vụ trên tàu' },
        ),
        listAllShipAreas({ shipId: params.shipId, signal }).then(
          value => ({ ok: true as const, value }),
          reason => ({ ok: false as const, reason }),
        ),
        listAllSuppliers({ signal }),
        listAllOfferings({ scope: 'ship-included', signal }).then(
          value => ({ ok: true as const, value }),
          reason => ({ ok: false as const, reason }),
        ),
      ])

      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }
      if (!areasSettled.ok && areasSettled.reason instanceof CleanCoreApiError && areasSettled.reason.kind === 'abort') {
        throw areasSettled.reason
      }
      if (!shipIncludedSettled.ok && shipIncludedSettled.reason instanceof CleanCoreApiError && shipIncludedSettled.reason.kind === 'abort') {
        throw shipIncludedSettled.reason
      }

      const activePlacements = placementsPage.filter(p => p.status !== 'RETIRED' && p.shipId === params.shipId)
      if (activePlacements.length === 0) return []

      const hasShipIncludedPlacement = activePlacements.some(p => p.offeringSourceType === 'SHIP_INCLUDED')
      if (!shipIncludedSettled.ok && hasShipIncludedPlacement) {
        throw shipIncludedSettled.reason
      }

      const areasRes = areasSettled.ok ? areasSettled.value : []
      const areaLoadError = areasSettled.ok
        ? null
        : areasSettled.reason instanceof Error
          ? areasSettled.reason.message
          : 'Không thể tải danh sách khu vực trên tàu.'
      const shipIncludedOfferings = shipIncludedSettled.ok ? shipIncludedSettled.value : []

      const areaById = new Map(areasRes.map(a => [a.id, a]))
      const shipIncludedById = new Map(shipIncludedOfferings.map(o => [o.id, o]))
      const activeServiceSuppliers = allSuppliers.filter(s => s.status === 'ACTIVE' && s.kind === 'SERVICE_ACTIVITY')

      const supplierOfferingIds = new Set(
        activePlacements.filter(p => p.offeringSourceType !== 'SHIP_INCLUDED').map(p => p.offeringId),
      )

      const offeringOwnerById = new Map<string, { supplierId: string; supplierName: string; code: string; name: string }>()
      const relevantSupplierIds = new Set<string>()
      const CONCURRENCY = 4
      if (supplierOfferingIds.size > 0) {
        for (let i = 0; i < activeServiceSuppliers.length; i += CONCURRENCY) {
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
          const batch = activeServiceSuppliers.slice(i, i + CONCURRENCY)
          const batchResults = await Promise.all(
            batch.map(async s => {
              const items = await listAllOfferings({ scope: s.id, signal })
              return { supplier: s, items }
            }),
          )
          for (const { supplier, items } of batchResults) {
            for (const o of items) {
              if (supplierOfferingIds.has(o.id) && o.status === 'ACTIVE') {
                offeringOwnerById.set(o.id, {
                  supplierId: supplier.id,
                  supplierName: supplier.name,
                  code: o.code,
                  name: o.name,
                })
                relevantSupplierIds.add(supplier.id)
              }
            }
          }
        }
      }

      const ratesByOfferingId = new Map<string, OnboardOfferingRateOption[]>()
      const menusByOfferingId = new Map<string, OnboardOfferingMenuOption[]>()
      const menusErrorBySupplierId = new Map<string, string>()
      const supplierIdsList = Array.from(relevantSupplierIds)
      for (let i = 0; i < supplierIdsList.length; i += CONCURRENCY) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
        const batch = supplierIdsList.slice(i, i + CONCURRENCY)
        await Promise.all(
          batch.map(async supplierId => {
            const [contracts, menusSettled] = await Promise.all([
              listAllSupplierContracts({ supplierId, signal }),
              listAllCatalogPages(
                (page, size, sig) => listMenus({ scope: supplierId, page, size, signal: sig }),
                { pageSize: 50, maxPages: 10, signal, codePrefix: 'CRUISE_ONBOARD_MENUS', entityLabel: 'thực đơn đối tác' },
              ).then(
                value => ({ ok: true as const, value }),
                reason => ({ ok: false as const, reason }),
              ),
            ])
            if (!menusSettled.ok) {
              if (menusSettled.reason instanceof CleanCoreApiError && menusSettled.reason.kind === 'abort') {
                throw menusSettled.reason
              }
              menusErrorBySupplierId.set(
                supplierId,
                menusSettled.reason instanceof Error
                  ? menusSettled.reason.message
                  : 'Không thể tải danh sách thực đơn đối tác.',
              )
            } else {
              for (const m of menusSettled.value) {
                if (m.status !== 'ACTIVE' || !supplierOfferingIds.has(m.offeringId)) continue
                const list = menusByOfferingId.get(m.offeringId) ?? []
                list.push({
                  menuId: m.id,
                  name: m.name,
                  status: m.status,
                  effectiveFrom: m.effectiveFrom,
                  effectiveTo: m.effectiveTo,
                })
                menusByOfferingId.set(m.offeringId, list)
              }
            }
            const activeContracts = contracts.filter(c => c.status === 'ACTIVE')
            for (const contract of activeContracts) {
              const rates = await listAllCatalogPages(
                (page, size, sig) => listContractRates({ supplierId, contractId: contract.id, page, size, signal: sig }),
                { pageSize: 50, maxPages: 10, signal, codePrefix: 'CRUISE_ONBOARD_RATES', entityLabel: 'biểu giá dịch vụ' },
              )
              for (const r of rates) {
                if (r.status !== 'APPROVED' || !supplierOfferingIds.has(r.offeringId)) continue
                const list = ratesByOfferingId.get(r.offeringId) ?? []
                list.push({
                  rateId: r.id,
                  contractId: contract.id,
                  contractCode: contract.code,
                  priceVnd: r.priceVnd,
                  commissionRate: r.commissionRate,
                  effectiveFrom: r.effectiveFrom,
                  effectiveTo: r.effectiveTo,
                  contractValidFrom: contract.validFrom,
                  contractValidTo: contract.validTo,
                })
                ratesByOfferingId.set(r.offeringId, list)
              }
            }
          }),
        )
      }

      const out: OnboardOfferingCandidateOption[] = []
      for (const p of activePlacements) {
        const isShipIncluded = p.offeringSourceType === 'SHIP_INCLUDED' || shipIncludedById.has(p.offeringId)
        const shipIncluded = shipIncludedById.get(p.offeringId)
        const owner = offeringOwnerById.get(p.offeringId)
        // Skip commercial placements whose offering is no longer ACTIVE or supplier is inactive
        if (!isShipIncluded && !owner) continue
        if (isShipIncluded && shipIncluded && shipIncluded.status !== 'ACTIVE') continue
        const area = p.shipAreaId ? areaById.get(p.shipAreaId) : null
        const areaUnknown = Boolean(p.shipAreaId && (!areasSettled.ok || !area))
        out.push({
          placementId: p.id,
          offeringId: p.offeringId,
          offeringCode: p.offeringCode ?? owner?.code ?? shipIncluded?.code ?? 'DV',
          offeringName: p.offeringName ?? owner?.name ?? shipIncluded?.name ?? 'Dịch vụ trên tàu',
          sourceKind: isShipIncluded ? 'SHIP_INCLUDED' : 'COMMERCIAL',
          shipId: params.shipId,
          shipAreaId: p.shipAreaId,
          shipAreaName: area?.name ?? null,
          shipAreaStatus: area?.status ?? null,
          shipAreaUnknown: areaUnknown,
          shipAreaLoadError: areaUnknown
            ? (areaLoadError ?? 'Không tìm thấy khu vực tàu tương ứng với vị trí dịch vụ này.')
            : null,
          deckCode: area?.deckCode ?? null,
          supplierId: isShipIncluded ? null : (owner?.supplierId ?? null),
          supplierName: isShipIncluded ? null : (owner?.supplierName ?? null),
          operatingConditions: p.operatingConditions,
          operationallyEligible: areaUnknown ? false : p.operationallyEligible,
          rates: isShipIncluded ? [] : (ratesByOfferingId.get(p.offeringId) ?? []),
          menus: isShipIncluded ? [] : (menusByOfferingId.get(p.offeringId) ?? []),
          menusLoadError: isShipIncluded || !owner ? null : (menusErrorBySupplierId.get(owner.supplierId) ?? null),
        })
      }
      return out
    },
    [],
  )
  const loadCrewTeamsFn = useCallback(
    async (
      params: { departureAt: string; returnAt: string },
      signal?: AbortSignal,
    ): Promise<readonly EligibleCrewTeamOption[]> => {
      const toVnYmd = (iso: string, subtractMs = false): string | undefined => {
        const ms = Date.parse(iso)
        if (!Number.isFinite(ms)) return undefined
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Ho_Chi_Minh',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(subtractMs ? ms - 1 : ms))
      }
      const useFrom = toVnYmd(params.departureAt)
      const useTo = toVnYmd(params.returnAt, true)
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
              (page, size, sig) => listCrewTeams({ supplierId: s.id, useFrom, useTo, page, size, signal: sig }),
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
              eligible: t.eligible,
              planningEligible: t.planningEligible,
              planningBlockerReason: t.planningBlockerReason,
            })
          }
        }
      }
      return out
    },
    [],
  )

  return (
    <CleanCoreShell allowedRoles={[role]} contextualNav={contextualNav}>
      <CruiseStudioPage
        key={cruiseId ?? ''}
        actorMode={actorMode}
        actorUserId={session?.identity.id ?? null}
        loadPorts={loadPortsFn}
        loadShips={loadShipsFn}
        loadShoreOfferingCandidates={actorMode === 'asm' || actorMode === 'cm' ? loadShoreCandidatesFn : undefined}
        loadOnboardOfferingCandidates={actorMode === 'asm' || actorMode === 'cm' ? loadOnboardCandidatesFn : undefined}
        loadCrewTeamOptions={actorMode === 'cm' ? loadCrewTeamsFn : undefined}
        renderAsmPicker={actorMode === 'cm' ? renderAsmCandidatePicker : undefined}
        renderOpsManagerPicker={actorMode === 'ops' ? renderOpsCruiseManagerPicker : undefined}
        onContextualNavChange={setContextualNav}
      />
    </CleanCoreShell>
  )
}
