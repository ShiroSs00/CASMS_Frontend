import {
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

export type HrCruiseFilter = 'ALL' | 'NEEDS_ASSIGNMENT' | 'NEEDS_REVIEW' | 'WAITING_OTHERS' | 'APPROVED'

export const hrCruiseFilterLabels: Record<HrCruiseFilter, string> = {
  ALL: 'Tất cả',
  NEEDS_ASSIGNMENT: 'Cần phân công',
  NEEDS_REVIEW: 'Cần rà soát',
  WAITING_OTHERS: 'Đang chờ bộ phận khác',
  APPROVED: 'Đã duyệt',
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
  needsShipManager: boolean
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

function isHrActionableStatus(request: StaffingRequest): boolean {
  return (
    request.status === 'SENT_TO_HR' ||
    (request.workflowVersion !== 'V2' && Boolean(request.shipReviewWorkflow) && request.status === 'SHIP_CONFIRMED')
  )
}

/**
 * Aggregate ship-manager-needed, inbox, and pipeline by cruiseId (each cruise appears once).
 * Never mutates or invents status; preserves all requestIds if multiple exist for a cruise.
 */
export function buildHrCruiseRows({
  shipManagerNeeded,
  inbox,
  pipeline,
  inboxError,
}: {
  shipManagerNeeded: readonly Pick<StaffingRequest, 'cruiseId' | 'cruiseName' | 'cruiseCode'>[]
  inbox: readonly StaffingRequest[]
  pipeline: readonly StaffingRequest[]
  inboxError: boolean
}): HrCruiseRow[] {
  const byCruise = new Map<
    string,
    {
      cruiseId: string
      cruiseName: string
      cruiseCode: string
      departure: string | null
      returning: string | null
      needsShipManager: boolean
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
        needsShipManager: false,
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

  for (const item of shipManagerNeeded) {
    const entry = ensureCruise(item.cruiseId, item.cruiseName, item.cruiseCode)
    entry.needsShipManager = true
  }

  for (const req of inbox) {
    const entry = ensureCruise(req.cruiseId, req.cruiseName, req.cruiseCode)
    if (req.departure) entry.departure = req.departure
    if (req.returning) entry.returning = req.returning
    entry.inboxById.set(req.id, req)
    entry.allById.set(req.id, req)
  }

  for (const req of pipeline) {
    const entry = ensureCruise(req.cruiseId, req.cruiseName, req.cruiseCode)
    if (!entry.departure && req.departure) entry.departure = req.departure
    if (!entry.returning && req.returning) entry.returning = req.returning
    if (!entry.allById.has(req.id)) {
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
      !inboxError &&
        !ambiguousRequests &&
        activeRequest &&
        entry.inboxById.has(activeRequest.id) &&
        isHrActionableStatus(activeRequest),
    )

    const progress = activeRequest ? analyzeHrStaffingProgress(activeRequest) : null
    const tracking = activeRequest ? describeTrackingRow(activeRequest) : null
    const hasStaleOrReview = Boolean(
      ambiguousRequests ||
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
    } else if (!activeRequest && entry.needsShipManager) {
      filterBucket = 'NEEDS_ASSIGNMENT'
      statusLabel = 'Chờ phân công Quản lý tàu'
      statusTone = 'info'
      progressPrimary = 'Chưa có Quản lý tàu'
      progressSecondary = null
      ctaLabel = 'Phân công'
      priorityRank = 0
    } else if (canEditStaffing && activeRequest && progress) {
      if (progress.shipPlanStale) {
        filterBucket = 'NEEDS_REVIEW'
        statusLabel = 'Phương án cần cập nhật'
        statusTone = 'warning'
        progressPrimary = 'Phương án tàu đã thay đổi'
        progressSecondary = 'Cần trả về Quản lý tàu'
        ctaLabel = 'Rà soát'
        priorityRank = 1
      } else {
        filterBucket = 'NEEDS_ASSIGNMENT'
        statusLabel = entry.needsShipManager ? 'Chờ phân công Quản lý tàu & nhân viên' : 'Chờ phân công'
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
        } else if (entry.needsShipManager) {
          progressSecondary = 'Thiếu Quản lý tàu'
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
        statusLabel = tracking.recordStatusLabel
        statusTone = hasStaleOrReview ? 'warning' : tracking.recordStatusTone
        progressPrimary = `Bước: ${tracking.currentStepLabel}`
        progressSecondary = tracking.primaryIssue ?? (entry.needsShipManager ? 'Thiếu Quản lý tàu' : null)
        ctaLabel = entry.needsShipManager ? 'Phân công' : hasStaleOrReview ? 'Rà soát' : 'Xem chi tiết'
        priorityRank = entry.needsShipManager ? 0 : hasStaleOrReview ? 2 : 3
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
      needsShipManager: entry.needsShipManager,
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
  hasShipManager: boolean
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
  const hasShipManager = details.staff.some(member => member.role === 'SHIP_MANAGER')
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
    hasShipManager,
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
