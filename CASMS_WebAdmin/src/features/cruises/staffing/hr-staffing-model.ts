import { ApiError } from '@/shared/api'
import {
  staffingError,
  staffingMissing,
  staffingNeedsReview,
  staffingStatusLabel,
  staffingUncoveredWindows,
  type ReviewDetails,
  type StaffingRequest,
  type WorkPlan,
} from './staffing-api'
import { summarizeOperationalLeadership } from './employee-identity'

export type ReadinessState = 'MET' | 'UNMET' | 'NOT_APPLICABLE' | 'UNKNOWN'

export type HrSyncState =
  | { kind: 'ready' }
  | { kind: 'initial_loading' }
  | { kind: 'background_refreshing' }
  | { kind: 'refresh_failed'; message: string; retryable: boolean }
  | { kind: 'permission_denied'; message: string }
  | { kind: 'not_found'; message: string }
  | { kind: 'revision_conflict'; message: string }
  | { kind: 'mutation_pending' }

export function resolveHrSyncState({
  busy,
  stale,
  revisionBehind,
  requestRefreshing,
  requestError,
  detailsLoading,
  detailsRefreshing,
  detailsError,
}: {
  busy: boolean
  stale: boolean
  revisionBehind: boolean
  requestRefreshing: boolean
  requestError: unknown
  detailsLoading: boolean
  detailsRefreshing: boolean
  detailsError: unknown
}): HrSyncState {
  if (busy) return { kind: 'mutation_pending' }
  const activeError = requestError ?? detailsError
  if (activeError instanceof ApiError && activeError.status === 403) {
    return { kind: 'permission_denied', message: staffingError(activeError) }
  }
  if (activeError instanceof ApiError && activeError.status === 404) {
    return { kind: 'not_found', message: staffingError(activeError) }
  }
  if (stale || revisionBehind) {
    return {
      kind: 'revision_conflict',
      message: 'Dữ liệu phương án đã thay đổi, cần tải lại phiên bản mới.',
    }
  }
  if (activeError) {
    return {
      kind: 'refresh_failed',
      message: staffingError(activeError),
      retryable: true,
    }
  }
  if (detailsLoading) {
    return { kind: 'initial_loading' }
  }
  if (requestRefreshing || detailsRefreshing) {
    return { kind: 'background_refreshing' }
  }
  return { kind: 'ready' }
}

export type ReturnActionGuard = {
  disabled: boolean
  reason?: string
  retryable?: boolean
}

export function resolveReturnActionGuard({
  canReturnWorkflow,
  readOnly,
  syncState,
}: {
  canReturnWorkflow: boolean
  readOnly: boolean
  syncState: HrSyncState
}): ReturnActionGuard {
  if (readOnly || !canReturnWorkflow) {
    return {
      disabled: true,
      reason: 'Phương án không còn ở bước cho phép trả về.',
    }
  }
  switch (syncState.kind) {
    case 'mutation_pending':
      return { disabled: true, reason: 'Đang thực hiện thao tác trước đó.' }
    case 'permission_denied':
    case 'not_found':
      return { disabled: true, reason: syncState.message }
    case 'revision_conflict':
      return { disabled: true, reason: syncState.message, retryable: true }
    case 'refresh_failed':
      return {
        disabled: true,
        reason: 'Không thể cập nhật dữ liệu phương án hiện hành.',
        retryable: syncState.retryable,
      }
    case 'initial_loading':
      return { disabled: true, reason: 'Đang tải dữ liệu phương án hiện hành.' }
    case 'background_refreshing':
      return { disabled: true, reason: 'Đang cập nhật dữ liệu phương án.' }
    case 'ready':
      return { disabled: false }
  }
}

export type HrCruiseFilter = 'ALL' | 'NEEDS_ASSIGNMENT' | 'NEEDS_REVIEW' | 'WAITING_OTHERS' | 'APPROVED'

export const hrCruiseFilterLabels: Record<HrCruiseFilter, string> = {
  ALL: 'Tất cả',
  NEEDS_ASSIGNMENT: 'Cần phân công',
  NEEDS_REVIEW: 'Cần rà soát',
  WAITING_OTHERS: 'Đang theo dõi',
  APPROVED: 'Đã hoàn tất',
}

export type HrStaffingProgress = {
  serviceCount: number
  areaCount: number
  totalNeedGroups: number
  coveredNeedGroups: number
  serviceRequired: number
  serviceAssigned: number
  serviceGap: number
  areaRequired: number
  areaAssigned: number
  areaGap: number
  totalSlotsRequired: number
  totalSlotsAssigned: number
  totalSlotsGap: number
  totalWindowCount: number
  uncoveredWindowCount: number
  windowReadiness: ReadinessState
  serviceAndAreaReadiness: ReadinessState
  shipPlanStale: boolean
  needsReview: boolean
  noServiceOrAreaDemand: boolean
}

export function analyzeHrStaffingProgress(request: StaffingRequest): HrStaffingProgress {
  const shipPlanStale = Boolean(request.shipPlanStale)
  const needsReview = staffingNeedsReview(request)

  if (request.workflowVersion === 'V2') {
    const serviceNeeds = request.serviceNeeds ?? []
    const areaNeeds = request.needs ?? []

    let serviceRequired = 0
    let serviceAssigned = 0
    let serviceGap = 0
    let totalWindowCount = 0
    let anyWindowCountPresent = false
    let anyWindowCountMissing = false
    let anyUncoveredMissing = false
    let coveredServiceGroups = 0

    for (const item of serviceNeeds) {
      const assigned = item.assignedUserIds.length
      serviceRequired += item.requiredCount
      serviceAssigned += assigned
      const gap = Math.max(0, item.requiredCount - assigned)
      serviceGap += gap

      if (typeof item.operationalWindowCount === 'number') {
        anyWindowCountPresent = true
        totalWindowCount += item.operationalWindowCount
        if (item.operationalWindowCount > 0 && typeof item.uncoveredWindowCount !== 'number') {
          anyUncoveredMissing = true
        }
      } else {
        anyWindowCountMissing = true
      }

      const windowsOk =
        typeof item.operationalWindowCount === 'number' && item.operationalWindowCount === 0
          ? true
          : typeof item.uncoveredWindowCount === 'number'
            ? item.uncoveredWindowCount === 0
            : false

      if (gap === 0 && windowsOk) {
        coveredServiceGroups += 1
      }
    }

    let areaRequired = 0
    let areaAssigned = 0
    let areaGap = 0
    let coveredAreaGroups = 0

    for (const need of areaNeeds) {
      const assigned = need.assignedUserIds.length
      areaRequired += need.requiredCount
      areaAssigned += assigned
      const gap = Math.max(0, need.requiredCount - assigned)
      areaGap += gap
      if (gap === 0) coveredAreaGroups += 1
    }

    const uncoveredWindowCount = staffingUncoveredWindows(request)
    const totalSlotsRequired = serviceRequired + areaRequired
    const totalSlotsAssigned = serviceAssigned + areaAssigned
    const totalSlotsGap = serviceGap + areaGap
    const totalNeedGroups = serviceNeeds.length + areaNeeds.length
    const coveredNeedGroups = coveredServiceGroups + coveredAreaGroups
    const noServiceOrAreaDemand = totalNeedGroups === 0 && totalSlotsRequired === 0

    const serviceAndAreaReadiness: ReadinessState = noServiceOrAreaDemand
      ? 'NOT_APPLICABLE'
      : totalSlotsGap > 0
        ? 'UNMET'
        : 'MET'

    const windowReadiness: ReadinessState =
      serviceNeeds.length === 0
        ? 'NOT_APPLICABLE'
        : uncoveredWindowCount > 0
          ? 'UNMET'
          : anyUncoveredMissing || (anyWindowCountMissing && !anyWindowCountPresent)
            ? 'UNKNOWN'
            : totalWindowCount === 0
              ? 'NOT_APPLICABLE'
              : 'MET'

    return {
      serviceCount: serviceNeeds.length,
      areaCount: areaNeeds.length,
      totalNeedGroups,
      coveredNeedGroups,
      serviceRequired,
      serviceAssigned,
      serviceGap,
      areaRequired,
      areaAssigned,
      areaGap,
      totalSlotsRequired,
      totalSlotsAssigned,
      totalSlotsGap,
      totalWindowCount,
      uncoveredWindowCount,
      windowReadiness,
      serviceAndAreaReadiness,
      shipPlanStale,
      needsReview,
      noServiceOrAreaDemand,
    }
  }

  // LEGACY workflow
  let serviceRequired = 0
  let serviceAssigned = 0
  let coveredServiceGroups = 0
  for (const req of request.requirements) {
    serviceRequired += req.required
    serviceAssigned += req.assigned
    if (req.assigned >= req.required) coveredServiceGroups += 1
  }
  const serviceGap = staffingMissing(request)
  const noServiceOrAreaDemand = request.requirements.length === 0 && serviceRequired === 0

  return {
    serviceCount: request.requirements.length,
    areaCount: 0,
    totalNeedGroups: request.requirements.length,
    coveredNeedGroups: coveredServiceGroups,
    serviceRequired,
    serviceAssigned,
    serviceGap,
    areaRequired: 0,
    areaAssigned: 0,
    areaGap: 0,
    totalSlotsRequired: serviceRequired,
    totalSlotsAssigned: serviceAssigned,
    totalSlotsGap: serviceGap,
    totalWindowCount: 0,
    uncoveredWindowCount: 0,
    windowReadiness: 'NOT_APPLICABLE',
    serviceAndAreaReadiness: noServiceOrAreaDemand ? 'NOT_APPLICABLE' : serviceGap > 0 ? 'UNMET' : 'MET',
    shipPlanStale,
    needsReview,
    noServiceOrAreaDemand,
  }
}

export type HrCruiseRow = {
  cruiseId: string
  cruiseName: string
  cruiseCode: string
  departure: string | null
  returning: string | null
  requests: StaffingRequest[]
  activeRequest: StaffingRequest | null
  ambiguousRequests: boolean
  canEditStaffing: boolean
  isReadOnly: boolean
  filterBucket: Exclude<HrCruiseFilter, 'ALL'>
  statusLabel: string
  statusTone: 'neutral' | 'success' | 'warning' | 'info' | 'error'
  progressPrimary: string
  progressSecondary: string | null
  ctaLabel: 'Phân công' | 'Rà soát' | 'Xem chi tiết'
  priorityRank: number
}

export function isHrWorkflow(request: StaffingRequest): boolean {
  return request.workflowVersion === 'LEGACY' || request.workflowVersion === 'V2'
}

export function isHrActionableStatus(request: StaffingRequest): boolean {
  return (
    isHrWorkflow(request) && (request.status === 'SENT_TO_HR' ||
    (request.workflowVersion === 'LEGACY' && Boolean(request.shipReviewWorkflow) && request.status === 'SHIP_CONFIRMED'))
  )
}

/**
 * Aggregate inbox and pipeline by cruiseId (each cruise appears once).
 * Never mutates or invents status; preserves all requestIds if multiple exist for a cruise.
 */
export function buildHrCruiseRows({
  inbox,
  pipeline,
  inboxFresh,
}: {
  inbox: readonly StaffingRequest[]
  pipeline: readonly StaffingRequest[]
  inboxFresh: boolean
}): HrCruiseRow[] {
  const byCruise = new Map<
    string,
    {
      cruiseId: string
      cruiseName: string
      cruiseCode: string
      departure: string | null
      returning: string | null
      inboxById: Map<string, StaffingRequest>
      allById: Map<string, StaffingRequest>
    }
  >()

  const ensureCruise = (cruiseId: string, cruiseName: string, cruiseCode: string) => {
    let entry = byCruise.get(cruiseId)
    if (!entry) {
      entry = {
        cruiseId,
        cruiseName,
        cruiseCode,
        departure: null,
        returning: null,
        inboxById: new Map(),
        allById: new Map(),
      }
      byCruise.set(cruiseId, entry)
    } else {
      if (!entry.cruiseName && cruiseName) entry.cruiseName = cruiseName
      if (!entry.cruiseCode && cruiseCode) entry.cruiseCode = cruiseCode
    }
    return entry
  }

  const firstById = new Map<string, StaffingRequest>()
  const conflicted = new Set<string>()
  const disputedRevision = new Set<string>()
  for (const request of [...inbox, ...pipeline]) {
    const first = firstById.get(request.id)
    if (!first) firstById.set(request.id, request)
    else if (first.cruiseId !== request.cruiseId || first.workflowVersion !== request.workflowVersion) conflicted.add(request.id)
    else if (first.revision !== request.revision || first.status !== request.status) disputedRevision.add(request.id)
  }

  for (const req of inbox) {
    if (!isHrWorkflow(req) || conflicted.has(req.id)) continue
    const entry = ensureCruise(req.cruiseId, req.cruiseName, req.cruiseCode)
    if (req.departure) entry.departure = req.departure
    if (req.returning) entry.returning = req.returning
    entry.inboxById.set(req.id, req)
    entry.allById.set(req.id, req)
  }

  for (const req of pipeline) {
    if (!isHrWorkflow(req) || conflicted.has(req.id)) continue
    const entry = ensureCruise(req.cruiseId, req.cruiseName, req.cruiseCode)
    if (!entry.departure && req.departure) entry.departure = req.departure
    if (!entry.returning && req.returning) entry.returning = req.returning
    if (req.revision > (entry.allById.get(req.id)?.revision ?? -1)) {
      entry.allById.set(req.id, req)
    }
  }

  const rows: HrCruiseRow[] = []

  for (const entry of byCruise.values()) {
    const allRequests = [...entry.allById.values()]
    const inboxActionable = [...entry.inboxById.values()].filter(isHrActionableStatus)
    const nonTerminal = allRequests.filter(r => r.status !== 'CANCELLED' && r.status !== 'RETURNED')

    let activeRequest: StaffingRequest | null = null
    let ambiguousRequests = false

    if (inboxActionable.length === 1) {
      activeRequest = inboxActionable[0]
    } else if (inboxActionable.length > 1) {
      ambiguousRequests = true
    } else if (allRequests.length === 1) {
      activeRequest = allRequests[0]
    } else if (nonTerminal.length === 1) {
      activeRequest = nonTerminal[0]
    } else if (allRequests.length > 1) {
      ambiguousRequests = true
    }

    const canEditStaffing = Boolean(
      inboxFresh &&
        !ambiguousRequests &&
        activeRequest &&
        entry.inboxById.has(activeRequest.id) && !disputedRevision.has(activeRequest.id) &&
        isHrActionableStatus(activeRequest),
    )

    const progress = activeRequest ? analyzeHrStaffingProgress(activeRequest) : null
    const tracking = activeRequest ? describeTrackingRow(activeRequest) : null
    const hasStaleOrReview = Boolean(
      ambiguousRequests ||
        (activeRequest && disputedRevision.has(activeRequest.id)) ||
        progress?.shipPlanStale ||
        progress?.needsReview ||
        tracking?.needsReview,
    )

    let filterBucket: HrCruiseRow['filterBucket']
    let statusLabel: string
    let statusTone: HrCruiseRow['statusTone']
    let progressPrimary: string
    let progressSecondary: string | null = null
    let ctaLabel: HrCruiseRow['ctaLabel']
    let priorityRank: number

    if (ambiguousRequests) {
      filterBucket = 'NEEDS_REVIEW'
      statusLabel = 'Chưa xác định phương án'
      statusTone = 'warning'
      progressPrimary = `${allRequests.length} phương án liên quan`
      progressSecondary = 'Cần kiểm tra để chọn đúng phương án'
      ctaLabel = 'Rà soát'
      priorityRank = 1
    } else if (canEditStaffing && activeRequest && progress) {
      if (progress.shipPlanStale) {
        filterBucket = 'NEEDS_REVIEW'
        statusLabel = 'Cần cập nhật phương án'
        statusTone = 'warning'
        progressPrimary = 'Phương án tàu đã thay đổi'
        progressSecondary = 'Cần trả về Quản lý tàu'
        ctaLabel = 'Rà soát'
        priorityRank = 1
      } else {
        filterBucket = 'NEEDS_ASSIGNMENT'
        statusLabel = 'Chờ phân công'
        statusTone = 'info'
        if (progress.noServiceOrAreaDemand) {
          progressPrimary = 'Không có nhu cầu dịch vụ/khu vực'
        } else {
          progressPrimary = `${progress.totalSlotsAssigned}/${progress.totalSlotsRequired} lượt phân công`
        }
        if (progress.windowReadiness === 'UNMET') {
          progressSecondary = `Thiếu ${progress.uncoveredWindowCount} khung giờ`
        } else if (progress.windowReadiness === 'UNKNOWN') {
          progressSecondary = 'Khung giờ: Chưa xác định'
        }
        ctaLabel = 'Phân công'
        priorityRank = 0
      }
    } else if (activeRequest && tracking) {
      if (activeRequest.status === 'OPS_APPROVED') {
        filterBucket = hasStaleOrReview ? 'NEEDS_REVIEW' : 'APPROVED'
        statusLabel = 'Đã duyệt'
        statusTone = hasStaleOrReview ? 'warning' : 'success'
        progressPrimary = hasStaleOrReview ? 'Cần rà soát' : 'Đáp ứng theo dữ liệu hiện có'
        progressSecondary = tracking.primaryIssue
        ctaLabel = hasStaleOrReview ? 'Rà soát' : 'Xem chi tiết'
        priorityRank = hasStaleOrReview ? 2 : 4
      } else {
        filterBucket = hasStaleOrReview ? 'NEEDS_REVIEW' : 'WAITING_OTHERS'
        if (progress?.shipPlanStale) {
          statusLabel = 'Cần cập nhật phương án'
        } else if (activeRequest.status === 'HR_SUBMITTED' || activeRequest.status === 'SHIP_CONFIRMED') {
          statusLabel = 'Đang chờ rà soát'
        } else if (activeRequest.status === 'PLANNER_CONFIRMED' || activeRequest.status === 'HR_APPROVED') {
          statusLabel = 'Đang chờ phê duyệt'
        } else {
          statusLabel = tracking.recordStatusLabel
        }
        statusTone = hasStaleOrReview ? 'warning' : tracking.recordStatusTone
        progressPrimary = `Bước: ${tracking.currentStepLabel}`
        progressSecondary = tracking.primaryIssue
        ctaLabel = hasStaleOrReview ? 'Rà soát' : 'Xem chi tiết'
        priorityRank = hasStaleOrReview ? 2 : 3
      }
    } else {
      filterBucket = 'WAITING_OTHERS'
      statusLabel = 'Đang theo dõi'
      statusTone = 'neutral'
      progressPrimary = 'Chưa có phương án'
      ctaLabel = 'Xem chi tiết'
      priorityRank = 4
    }

    rows.push({
      cruiseId: entry.cruiseId,
      cruiseName: entry.cruiseName,
      cruiseCode: entry.cruiseCode,
      departure: entry.departure,
      returning: entry.returning,
      requests: allRequests,
      activeRequest,
      ambiguousRequests,
      canEditStaffing,
      isReadOnly: !canEditStaffing,
      filterBucket,
      statusLabel,
      statusTone,
      progressPrimary,
      progressSecondary,
      ctaLabel,
      priorityRank,
    })
  }

  return rows.sort((a, b) => compareHrCruisePriority(a, b))
}

export function compareHrCruisePriority(
  a: Pick<HrCruiseRow, 'priorityRank' | 'departure' | 'cruiseCode'>,
  b: Pick<HrCruiseRow, 'priorityRank' | 'departure' | 'cruiseCode'>,
  nowMs = Date.now(),
): number {
  if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank
  const aMs = a.departure ? Date.parse(a.departure) : Number.NaN
  const bMs = b.departure ? Date.parse(b.departure) : Number.NaN
  const aValid = Number.isFinite(aMs)
  const bValid = Number.isFinite(bMs)
  if (!aValid && !bValid) return a.cruiseCode.localeCompare(b.cruiseCode, 'vi', { numeric: true })
  if (!aValid) return 1
  if (!bValid) return -1
  const aUpcoming = aMs >= nowMs
  const bUpcoming = bMs >= nowMs
  if (aUpcoming && !bUpcoming) return -1
  if (!aUpcoming && bUpcoming) return 1
  if (aUpcoming && bUpcoming) {
    if (aMs !== bMs) return aMs - bMs
  } else if (aMs !== bMs) {
    return bMs - aMs
  }
  return a.cruiseCode.localeCompare(b.cruiseCode, 'vi', { numeric: true })
}

export type HrDetailTabKey = 'overview' | 'assign' | 'schedule'

export type HrReadinessBlocker = {
  key: string
  label: string
  targetTab: HrDetailTabKey
}

export type HrDetailReadiness = {
  progress: HrStaffingProgress
  managementReadiness: ReadinessState
  servingReadiness: ReadinessState
  windowReadiness: ReadinessState
  activityReadiness: ReadinessState
  totalWindowsCount: number
  coveredWindowsCount: number
  uncoveredWindowsCount: number
  hasOperationsManager: boolean
  hasCaptain: boolean
  unknownServiceDemand: boolean
  activityCount: number
  coveredActivitiesCount: number
  missingActivitiesCount: number
  unknownActivityDemand: boolean
  uniqueAssignedServiceAndAreaUsers: number
  blockers: HrReadinessBlocker[]
  canSubmitToPlanner: boolean
}

function knownDemand(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value > 0
}

export function analyzeHrDetailReadiness(
  details: ReviewDetails,
  workPlanState?: { data: WorkPlan | null | undefined; loading: boolean; error: unknown },
): HrDetailReadiness {
  const request = details.request
  const progress = analyzeHrStaffingProgress(request)
  const leadership = summarizeOperationalLeadership(details.staff)
  const serviceNeeds = request.serviceNeeds ?? []
  const needs = request.needs ?? []

  const unknownServiceDemand =
    serviceNeeds.length === 0 &&
    details.plannedServices.some(item => !knownDemand(item.requiredStaffCount))

  const activityCount = details.activities.length
  const unknownActivityDemand = details.activities.some(item => !knownDemand(item.requiredStaffCount))
  const coveredActivitiesCount = details.activities.filter(
    item => knownDemand(item.requiredStaffCount) && item.staffIds.length >= item.requiredStaffCount,
  ).length
  const missingActivitiesCount = Math.max(0, activityCount - coveredActivitiesCount)

  const uniqueUsers = new Set<string>()
  for (const s of serviceNeeds) {
    for (const uid of s.assignedUserIds) uniqueUsers.add(uid)
  }
  for (const n of needs) {
    for (const uid of n.assignedUserIds) uniqueUsers.add(uid)
  }

  const managementReadiness: ReadinessState = leadership.hasOperationsManager ? 'MET' : 'UNMET'
  const servingReadiness: ReadinessState = unknownServiceDemand
    ? 'UNKNOWN'
    : progress.serviceAndAreaReadiness

  // Unified single source of truth for operational service windows
  let windowReadiness: ReadinessState = progress.windowReadiness
  let totalWindowsCount = progress.totalWindowCount
  let uncoveredWindowsCount = progress.uncoveredWindowCount

  if (workPlanState) {
    if (workPlanState.loading || workPlanState.error) {
      if (serviceNeeds.length > 0 && windowReadiness !== 'UNMET') {
        windowReadiness = 'UNKNOWN'
      }
    } else if (workPlanState.data) {
      const svcWindows = workPlanState.data.windows.filter(w => w.kind === 'SERVICE')
      totalWindowsCount = svcWindows.length
      if (svcWindows.length === 0) {
        uncoveredWindowsCount = 0
        windowReadiness = serviceNeeds.length === 0 ? 'NOT_APPLICABLE' : progress.windowReadiness === 'UNMET' ? 'UNMET' : 'NOT_APPLICABLE'
      } else {
        uncoveredWindowsCount = svcWindows.filter(w => (w.userIds?.length ?? 0) < (w.requiredStaffCount ?? 1)).length
        windowReadiness = uncoveredWindowsCount > 0 ? 'UNMET' : 'MET'
      }
    }
  }
  const coveredWindowsCount = Math.max(0, totalWindowsCount - uncoveredWindowsCount)

  const activityReadiness: ReadinessState =
    activityCount === 0
      ? 'NOT_APPLICABLE'
      : unknownActivityDemand
        ? 'UNKNOWN'
        : missingActivitiesCount > 0
          ? 'UNMET'
          : 'MET'

  const blockers: HrReadinessBlocker[] = []

  if (progress.shipPlanStale) {
    blockers.push({
      key: 'ship-plan-stale',
      label: 'Phương án tàu đã thay đổi, cần Quản lý tàu cập nhật lại.',
      targetTab: 'overview',
    })
  }
  if (!leadership.hasOperationsManager) {
    blockers.push({
      key: 'ops-manager-required',
      label: 'Thiếu Quản lý vận hành cho chuyến khởi hành.',
      targetTab: 'assign',
    })
  }
  if (servingReadiness === 'UNKNOWN') {
    blockers.push({
      key: 'unknown-service-demand',
      label: 'Chưa xác định đầy đủ định biên dịch vụ.',
      targetTab: 'assign',
    })
  } else if (progress.totalSlotsGap > 0) {
    blockers.push({
      key: 'missing-staff-slots',
      label: `Còn thiếu ${progress.totalSlotsGap} lượt phân công nhân viên phục vụ.`,
      targetTab: 'assign',
    })
  }
  if (windowReadiness === 'UNKNOWN') {
    blockers.push({
      key: 'unknown-windows',
      label: 'Chưa xác định tình trạng khung giờ vận hành.',
      targetTab: 'schedule',
    })
  } else if (windowReadiness === 'UNMET') {
    blockers.push({
      key: 'uncovered-windows',
      label:
        totalWindowsCount > 0
          ? `Khung giờ dịch vụ: ${coveredWindowsCount}/${totalWindowsCount} đáp ứng.`
          : `Còn ${uncoveredWindowsCount} khung giờ vận hành chưa đủ nhân viên.`,
      targetTab: 'schedule',
    })
  }
  if (activityReadiness === 'UNKNOWN') {
    blockers.push({
      key: 'unknown-activity-demand',
      label: 'Chưa xác định nhu cầu của một số ca hoạt động hoặc tour bờ.',
      targetTab: 'schedule',
    })
  } else if (activityReadiness === 'UNMET') {
    blockers.push({
      key: 'missing-activities',
      label: `Hoạt động và tour bờ: ${coveredActivitiesCount}/${activityCount} ca đáp ứng.`,
      targetTab: 'schedule',
    })
  }

  return {
    progress,
    managementReadiness,
    servingReadiness,
    windowReadiness,
    activityReadiness,
    totalWindowsCount,
    coveredWindowsCount,
    uncoveredWindowsCount,
    hasOperationsManager: leadership.hasOperationsManager,
    hasCaptain: leadership.hasCaptain,
    unknownServiceDemand,
    activityCount,
    coveredActivitiesCount,
    missingActivitiesCount,
    unknownActivityDemand,
    uniqueAssignedServiceAndAreaUsers: uniqueUsers.size,
    blockers,
    canSubmitToPlanner: blockers.length === 0,
  }
}

export type TrackingRowAnalysis = {
  recordStatusLabel: string
  recordStatusTone: 'neutral' | 'success' | 'warning' | 'info' | 'error'
  needsReview: boolean
  issues: string[]
  primaryIssue: string | null
  extraIssueCount: number
  currentStepLabel: string
}

export function describeTrackingRow(request: StaffingRequest): TrackingRowAnalysis {
  const progress = analyzeHrStaffingProgress(request)
  const issues: string[] = []
  if (progress.shipPlanStale) issues.push('Phương án tàu đã thay đổi')
  if (progress.totalSlotsGap > 0) issues.push(`Thiếu phân công (${progress.totalSlotsGap} lượt)`)
  if (progress.uncoveredWindowCount > 0) issues.push(`Thiếu nhân sự theo khung giờ (${progress.uncoveredWindowCount})`)

  const needsReview = progress.needsReview || issues.length > 0

  let recordStatusLabel: string
  let recordStatusTone: TrackingRowAnalysis['recordStatusTone']

  switch (request.status) {
    case 'HR_SUBMITTED':
      recordStatusLabel = 'Đã gửi phương án'
      recordStatusTone = 'info'
      break
    case 'SHIP_CONFIRMED':
      recordStatusLabel = 'Chờ rà soát'
      recordStatusTone = 'info'
      break
    case 'PLANNER_CONFIRMED':
    case 'HR_APPROVED':
      recordStatusLabel = 'Chờ phê duyệt'
      recordStatusTone = 'info'
      break
    case 'OPS_APPROVED':
      recordStatusLabel = 'Đã duyệt'
      recordStatusTone = needsReview ? 'warning' : 'success'
      break
    case 'RETURNED':
      recordStatusLabel = 'Yêu cầu bổ sung'
      recordStatusTone = 'warning'
      break
    case 'PENDING_ASM':
    case 'PENDING_SHIP_REVIEW':
    case 'SHIP_REVIEWED':
      recordStatusLabel = 'Đang chuẩn bị'
      recordStatusTone = 'neutral'
      break
    default:
      recordStatusLabel = staffingStatusLabel(request)
      recordStatusTone = 'neutral'
  }

  let currentStepLabel: string
  switch (request.status) {
    case 'PENDING_ASM':
      currentStepLabel = 'Quản lý dịch vụ'
      break
    case 'PENDING_SHIP_REVIEW':
      currentStepLabel = 'Quản lý tàu'
      break
    case 'SHIP_REVIEWED':
      currentStepLabel = 'Quản lý lịch trình'
      break
    case 'SENT_TO_HR':
      currentStepLabel = 'Quản lý nhân sự'
      break
    case 'HR_SUBMITTED':
      currentStepLabel = request.workflowVersion === 'V2' ? 'Quản lý lịch trình' : 'Quản lý tàu'
      break
    case 'SHIP_CONFIRMED':
      currentStepLabel =
        request.workflowVersion !== 'V2' && request.shipReviewWorkflow ? 'Quản lý nhân sự' : 'Quản lý lịch trình'
      break
    case 'PLANNER_CONFIRMED':
    case 'HR_APPROVED':
      currentStepLabel = 'Quản lý vận hành'
      break
    case 'OPS_APPROVED':
      currentStepLabel = needsReview ? 'Cần rà soát lại' : 'Đã hoàn tất'
      break
    case 'RETURNED':
      currentStepLabel = 'Chờ bổ sung'
      break
    default:
      currentStepLabel = 'Chưa xác định'
  }

  return {
    recordStatusLabel,
    recordStatusTone,
    needsReview,
    issues,
    primaryIssue: issues[0] ?? null,
    extraIssueCount: Math.max(0, issues.length - 1),
    currentStepLabel,
  }
}

const vnDateTimeFmt = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Ho_Chi_Minh',
  hourCycle: 'h23',
})

const vnDateFmt = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Asia/Ho_Chi_Minh',
})

const vnTimeFmt = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Ho_Chi_Minh',
  hourCycle: 'h23',
})

export function formatHrDateTime(value: string | null | undefined): string {
  if (!value) return ''
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return ''
  return vnDateTimeFmt.format(new Date(parsed))
}

export function formatHrDate(value: string | null | undefined): string {
  if (!value) return ''
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return ''
  return vnDateFmt.format(new Date(parsed))
}

export function formatHrTime24(value: string | null | undefined): string {
  if (!value) return ''
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return ''
  return vnTimeFmt.format(new Date(parsed))
}

export type HrActivityAssignmentRow = {
  key: string
  kind: 'ONBOARD' | 'SHORE'
  name: string
  dateKey: string | null
  timeLabel: string
  fullDateTimeLabel: string
  startsAtMs: number
  requiredCount: number | null
  assignedIds: string[]
  staffNames: Map<string, string>
  resourceId?: string
  definitionId?: string
  coverageState: 'MET' | 'UNMET' | 'UNKNOWN'
}

/**
 * Shared derived model for ONBOARD activities and SHORE excursions.
 * Preserves each distinct occurrence (by windowId/resourceId) — never merges two shifts with the same name.
 */
export function buildHrActivityRows(
  details: ReviewDetails,
  workPlan: WorkPlan | null | undefined,
): HrActivityAssignmentRow[] {
  const rows: HrActivityAssignmentRow[] = []
  const coveredResourceIds = new Set<string>()
  const coveredDefinitionIds = new Set<string>()

  for (const win of workPlan?.windows ?? []) {
    if (win.kind !== 'ONBOARD' && win.kind !== 'SHORE') continue
    const dStart = formatHrDate(win.startsAt)
    const dEnd = formatHrDate(win.endsAt)
    const tStart = formatHrTime24(win.startsAt)
    const tEnd = formatHrTime24(win.endsAt)
    const crossesMidnight = Boolean(dStart && dEnd && dStart !== dEnd)
    const timeLabel =
      dStart && tStart && tEnd
        ? crossesMidnight
          ? `${dStart} ${tStart}–${dEnd} ${tEnd}`
          : `${tStart}–${tEnd}`
        : 'Chưa xác định'
    const fullDateTimeLabel =
      dStart && tStart && tEnd
        ? crossesMidnight
          ? `${dStart} ${tStart}–${dEnd} ${tEnd}`
          : `${tStart}–${tEnd} · ${dStart}`
        : 'Chưa xác định thời gian'

    const staffNames = new Map<string, string>()
    for (const s of win.staff ?? []) {
      if (s.fullName?.trim()) staffNames.set(s.userId, s.fullName.trim())
    }

    if (win.resourceId) coveredResourceIds.add(win.resourceId)
    if (win.definitionId) coveredDefinitionIds.add(win.definitionId)

    const assignedIds = win.userIds ?? []
    const requiredCount =
      typeof win.requiredStaffCount === 'number' && Number.isInteger(win.requiredStaffCount) && win.requiredStaffCount > 0
        ? win.requiredStaffCount
        : null
    const coverageState: HrActivityAssignmentRow['coverageState'] =
      requiredCount === null ? 'UNKNOWN' : assignedIds.length >= requiredCount ? 'MET' : 'UNMET'

    rows.push({
      key: `occ:${win.windowId}`,
      kind: win.kind,
      name: win.name,
      dateKey: dStart || null,
      timeLabel,
      fullDateTimeLabel,
      startsAtMs: Date.parse(win.startsAt) || Number.MAX_SAFE_INTEGER,
      requiredCount,
      assignedIds,
      staffNames,
      resourceId: win.resourceId,
      definitionId: win.definitionId,
      coverageState,
    })
  }

  for (const act of details.activities) {
    if (coveredResourceIds.has(act.activityId) || coveredDefinitionIds.has(act.activityId)) continue
    const kind: 'ONBOARD' | 'SHORE' = act.kind === 'SHORE' ? 'SHORE' : 'ONBOARD'
    const requiredCount =
      typeof act.requiredStaffCount === 'number' && Number.isInteger(act.requiredStaffCount) && act.requiredStaffCount > 0
        ? act.requiredStaffCount
        : null
    const coverageState: HrActivityAssignmentRow['coverageState'] =
      requiredCount === null ? 'UNKNOWN' : act.staffIds.length >= requiredCount ? 'MET' : 'UNMET'

    rows.push({
      key: `act:${act.activityId}`,
      kind,
      name: act.name,
      dateKey: null,
      timeLabel: 'Chưa xác định',
      fullDateTimeLabel: 'Chưa xác định thời gian',
      startsAtMs: Number.MAX_SAFE_INTEGER,
      requiredCount,
      assignedIds: act.staffIds,
      staffNames: new Map(),
      coverageState,
    })
  }

  return rows.sort((a, b) => a.startsAtMs - b.startsAtMs || a.name.localeCompare(b.name, 'vi'))
}
