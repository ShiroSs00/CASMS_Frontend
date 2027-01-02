/**
 * Dependency-injected ports from app/CleanCoreRoutes.tsx so dashboard-clean-core
 * stays strictly isolated from sibling feature modules (architecture/boundaries).
 */

import type { CleanCoreHumanRole, WebAdminCleanCoreRole } from '@/shared/api/clean-core-roles'

export type DashboardCruiseDetailPort = {
  id: string
  departureAt: string
  returnAt: string
  status: string
  saleControl: string
}

export type DashboardCruiseReadinessPort = {
  sellable: boolean
  transactionReady: boolean
  saleState: string
}

export type DashboardDepartureReadinessPort = {
  departureReady: boolean
  inspectionStatus: string | null
  blockers: ReadonlyArray<{ message: string }>
}

export type DashboardTimelineStopPort = {
  stopId: string
  seq: number
  portCode: string
  portName: string | null
  plannedArrivalAt: string | null
  plannedDepartureAt: string | null
  estimatedArrivalAt: string | null
  estimatedDepartureAt: string | null
  actualArrivalAt: string | null
  actualDepartureAt: string | null
  estimatedDelayMinutes: number | null
  actualDelayMinutes: number | null
}

export type DashboardAffectedActivityPort = {
  windowId: string | null
  offeringName: string
  stopId: string | null
  plannedStartsAt: string | null
  plannedEndsAt: string | null
  status?: string | null
  severity?: string | null
  impactReason: string
}

export type DashboardTimelinePort = {
  stops: readonly DashboardTimelineStopPort[]
  affectedActivities: readonly DashboardAffectedActivityPort[]
}

export type DashboardCruiseOfferingPort = {
  id: string
  supplierId: string | null
  offeringName: string
}

export type DashboardMaintenanceBlockPort = {
  id: string
  scopeType: string
  status: string
  startsAt: string
  endsAt: string
  reason: string | null
}

export type DashboardAdminUserSummaryPort = {
  id: string
  username: string
  role: CleanCoreHumanRole
  status?: 'ACTIVE' | 'PENDING' | 'DISABLED'
  activeCruiseAssignmentCount: number
  activeShipAssignmentCount: number
}

export type DashboardAdminUsersPagePort = {
  items: readonly DashboardAdminUserSummaryPort[]
  total: number
}

export type DashboardSessionPort = {
  role: WebAdminCleanCoreRole
  actorId: string
  generation: number
  supplierCapabilities?: readonly string[]
}

export type DashboardAuthorizedShipPort = {
  id: string
  code: string
  name: string
}

export type DashboardWeatherAlertPort = {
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
}

export type DashboardWeatherAlertsSummaryPort = {
  openCount: number | null
  reviewRequiredCount: number | null
  totalDistinctCount: number | null
  criticalOrHighCount: number | null
  loadedCriticalOrHighCount: number
  loadedDistinctCount: number
  isPartial: boolean
  partialReason: string | null
  items: readonly DashboardWeatherAlertPort[]
}

export type DashboardFinanceActionSummaryPort = {
  pendingCostCount: number | null
  pendingContractCount: number | null
  pendingRateCount: number | null
  firstPendingSupplierId: string | null
  firstPendingSupplierName: string | null
  overdueFinalizedVnd: number | null
  finalizedOutstandingVnd: number | null
  pendingSettlementVnd: number | null
  costsStatus: 'ready' | 'error'
  payablesStatus: 'ready' | 'error'
  suppliersStatus: 'ready' | 'partial' | 'error'
  partialReason: string | null
}

export type DashboardAsmSupplierSummaryPort = {
  totalSuppliers: number | null
  activeSuppliers: number | null
  draftSuppliers: number | null
  pendingContractCount: number | null
  loadedSuppliersCount: number
  isPartial: boolean
  partialReason: string | null
  firstAttentionSupplierId: string | null
  firstAttentionSupplierName: string | null
}

export type DashboardSupplierShoreSummaryPort = {
  pendingConfirmationCruiseCount: number | null
  loadedPendingCount: number
  totalEligibleCruises: number | null
  isPartial: boolean
  partialReason: string | null
  firstPendingCruiseCode: string | null
  firstPendingCruiseTitle: string | null
}

export type DashboardAdminCatalogHealthPort = {
  totalModels: number | null
  approvedModels: number | null
  missingAssetModels: number | null
  unknownMetadataModels: number | null
  activeCabinTypes: number | null
  totalCabinTypes: number | null
  modelsStatus: 'ready' | 'partial' | 'error'
  cabinTypesStatus: 'ready' | 'error'
  isPartial: boolean
  partialReason: string | null
}

export type DashboardShipUpcomingCruisePort = {
  id: string
  code: string
  title: string
  shipId: string
  status: string
  departureAt: string
}

export type DashboardPorts = {
  loadCruiseDetail: (cruiseId: string, signal?: AbortSignal) => Promise<DashboardCruiseDetailPort>
  loadCruiseReadiness: (cruiseId: string, signal?: AbortSignal) => Promise<DashboardCruiseReadinessPort>
  loadCruiseDepartureReadiness: (cruiseId: string, signal?: AbortSignal) => Promise<DashboardDepartureReadinessPort>
  loadOperationalTimeline: (cruiseId: string, signal?: AbortSignal) => Promise<DashboardTimelinePort>
  loadCruiseOfferings: (cruiseId: string, signal?: AbortSignal) => Promise<readonly DashboardCruiseOfferingPort[]>
  loadShipMaintenanceBlocks: (shipId: string, signal?: AbortSignal) => Promise<readonly DashboardMaintenanceBlockPort[]>
  loadAuthorizedShips?: (signal?: AbortSignal) => Promise<readonly DashboardAuthorizedShipPort[]>
  loadAdminUsers: (params: {
    status: 'PENDING' | 'DISABLED'
    role?: CleanCoreHumanRole
    page: number
    size: number
    signal?: AbortSignal
  }) => Promise<DashboardAdminUsersPagePort>
  // Pass 2 optional cross-module operational inbox signals (fail-safe independent loaders)
  loadOpsWeatherAlertsSummary?: (signal?: AbortSignal) => Promise<DashboardWeatherAlertsSummaryPort>
  loadFinanceActionSummary?: (signal?: AbortSignal) => Promise<DashboardFinanceActionSummaryPort>
  loadAsmSupplierSummary?: (signal?: AbortSignal) => Promise<DashboardAsmSupplierSummaryPort>
  loadSupplierShoreConfirmationSummary?: (signal?: AbortSignal) => Promise<DashboardSupplierShoreSummaryPort>
  loadAdminCatalogHealth?: (signal?: AbortSignal) => Promise<DashboardAdminCatalogHealthPort>
  loadShipUpcomingCruises?: (signal?: AbortSignal) => Promise<readonly DashboardShipUpcomingCruisePort[]>
}
