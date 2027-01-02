import { useCallback, useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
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
    const [openRes, reviewRes] = await Promise.allSettled([
      listWeatherAlerts({ status: 'OPEN', page: 0, size: 10, signal }),
      listWeatherAlerts({ status: 'REVIEW_REQUIRED', page: 0, size: 10, signal }),
    ])
    const openPage = openRes.status === 'fulfilled' ? openRes.value : null
    const reviewPage = reviewRes.status === 'fulfilled' ? reviewRes.value : null
    if (!openPage && !reviewPage) {
      throw openRes.status === 'rejected' ? openRes.reason : new Error('Không tải được cảnh báo thời tiết.')
    }
    const mergedMap = new Map<string, {
      id: string
      cruiseId: string
      cruiseCode: string
      cruiseTitle: string
      hazardLabel: string
      priority: string
      priorityLabel: string
      status: string
      statusLabel: string
      reason: string
    }>()
    const priorityRank: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, INFO: 4 }
    for (const raw of [...(openPage?.items ?? []), ...(reviewPage?.items ?? [])]) {
      if (mergedMap.has(raw.id)) continue
      mergedMap.set(raw.id, {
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
    }
    const items = [...mergedMap.values()].sort(
      (a, b) => (priorityRank[a.priority.toUpperCase()] ?? 9) - (priorityRank[b.priority.toUpperCase()] ?? 9),
    )
    return {
      openCount: openPage?.total ?? 0,
      reviewRequiredCount: reviewPage?.total ?? 0,
      criticalOrHighCount: items.filter(a => a.priority === 'CRITICAL' || a.priority === 'HIGH').length,
      items,
    }
  },
  loadFinanceActionSummary: async signal => {
    const [costsRes, payablesRes, suppliersRes] = await Promise.allSettled([
      listFinanceCosts({ verificationStatus: 'SUBMITTED', signal }),
      listSupplierPayables({ page: 0, size: 1, signal }),
      listSuppliers({ page: 0, size: 100, signal }),
    ])
    const pendingCostCount = costsRes.status === 'fulfilled' ? costsRes.value.length : null
    const payables = payablesRes.status === 'fulfilled' ? payablesRes.value : null
    let pendingContractCount: number | null = null
    let pendingRateCount: number | null = null
    let firstPendingSupplierId: string | null = null
    let firstPendingSupplierName: string | null = null
    if (suppliersRes.status === 'fulfilled') {
      pendingContractCount = 0
      pendingRateCount = 0
      for (const s of suppliersRes.value.items) {
        const pc = s.pendingContractCount ?? 0
        const pr = s.pendingRateCount ?? 0
        pendingContractCount += pc
        pendingRateCount += pr
        if (!firstPendingSupplierId && (pc > 0 || pr > 0)) {
          firstPendingSupplierId = s.id
          firstPendingSupplierName = s.name
        }
      }
    }
    return {
      pendingCostCount,
      pendingContractCount,
      pendingRateCount,
      firstPendingSupplierId,
      firstPendingSupplierName,
      overdueFinalizedVnd: payables ? payables.totalOverdueFinalizedVnd : null,
      finalizedOutstandingVnd: payables ? payables.totalFinalizedOutstandingVnd : null,
      pendingSettlementVnd: payables ? payables.totalPendingSettlementVnd : null,
    }
  },
  loadAsmSupplierSummary: async signal => {
    const page = await listSuppliers({ page: 0, size: 100, signal })
    let activeSuppliers = 0
    let draftSuppliers = 0
    let pendingContractCount = 0
    let firstAttentionSupplierId: string | null = null
    let firstAttentionSupplierName: string | null = null
    for (const s of page.items) {
      if (s.status === 'ACTIVE') activeSuppliers += 1
      if (s.status === 'DRAFT') {
        draftSuppliers += 1
        if (!firstAttentionSupplierId) {
          firstAttentionSupplierId = s.id
          firstAttentionSupplierName = s.name
        }
      }
      const pc = s.pendingContractCount ?? 0
      pendingContractCount += pc
      if (!firstAttentionSupplierId && pc > 0) {
        firstAttentionSupplierId = s.id
        firstAttentionSupplierName = s.name
      }
    }
    return {
      totalSuppliers: page.total,
      activeSuppliers,
      draftSuppliers,
      pendingContractCount,
      firstAttentionSupplierId,
      firstAttentionSupplierName,
    }
  },
  loadSupplierShoreConfirmationSummary: async signal => {
    const page = await listSupplierShoreConfirmationCruises({ page: 0, size: 30, signal })
    let pendingCount = 0
    let firstPendingCruiseCode: string | null = null
    let firstPendingCruiseTitle: string | null = null
    for (const item of page.items) {
      const canConfirm = item.allowedActions.includes('CAN_CONFIRM')
      const hasActiveConfirmation = item.existingConfirmations.some(x => x.status === 'CONFIRMED')
      if (canConfirm && !hasActiveConfirmation) {
        pendingCount += 1
        if (!firstPendingCruiseCode) {
          firstPendingCruiseCode = item.cruiseCode
          firstPendingCruiseTitle = item.cruiseTitle
        }
      }
    }
    return {
      pendingConfirmationCruiseCount: pendingCount,
      totalEligibleCruises: page.total,
      firstPendingCruiseCode,
      firstPendingCruiseTitle,
    }
  },
  loadAdminCatalogHealth: async signal => {
    const [modelsRes, cabinTypesRes] = await Promise.allSettled([
      listShipModels({ page: 0, size: 50, signal }),
      listCabinTypes({ signal }),
    ])
    const modelsPage = modelsRes.status === 'fulfilled' ? modelsRes.value : null
    const cabinTypes = cabinTypesRes.status === 'fulfilled' ? cabinTypesRes.value : null
    let approvedModels: number | null = null
    let missingAssetModels: number | null = null
    if (modelsPage) {
      approvedModels = 0
      missingAssetModels = 0
      for (const m of modelsPage.items) {
        const ver = m.version
        if (ver?.standardEligibility === 'STANDARD_APPROVED' || m.status === 'ACTIVE') approvedModels += 1
        if (ver && !ver.binaryAssetAvailable) missingAssetModels += 1
      }
    }
    return {
      totalModels: modelsPage ? modelsPage.total : null,
      approvedModels,
      missingAssetModels,
      activeCabinTypes: cabinTypes ? cabinTypes.filter(c => c.status === 'ACTIVE').length : null,
      totalCabinTypes: cabinTypes ? cabinTypes.length : null,
    }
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
