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
}

export type DashboardAuthorizedShipPort = {
  id: string
  code: string
  name: string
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
}
