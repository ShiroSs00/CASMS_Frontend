import {
  staffingMissing,
  staffingNeedsReview,
  staffingStatusLabel,
  staffingUncoveredWindows,
  type ReviewDetails,
  type StaffingRequest,
} from './staffing-api'
import { summarizeOperationalLeadership } from './employee-identity'

export type HrProgressFilter = 'ALL' | 'UNASSIGNED' | 'IN_PROGRESS' | 'CHECKED_COVERED' | 'NEEDS_REVIEW'

export type HrProgressBucket = Exclude<HrProgressFilter, 'ALL'>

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
  hasWindowData: boolean
  shipPlanStale: boolean
  needsReview: boolean
  noServiceOrAreaDemand: boolean
  bucket: HrProgressBucket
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
    let hasWindowData = false
    let coveredServiceGroups = 0

    for (const item of serviceNeeds) {
      const assigned = item.assignedUserIds.length
      serviceRequired += item.requiredCount
      serviceAssigned += assigned
      const gap = Math.max(0, item.requiredCount - assigned)
      serviceGap += gap
      if (typeof item.operationalWindowCount === 'number') {
        hasWindowData = true
        totalWindowCount += item.operationalWindowCount
      }
      if (gap === 0 && (item.uncoveredWindowCount ?? 0) === 0) {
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

    const bucket: HrProgressBucket =
      shipPlanStale || needsReview
        ? 'NEEDS_REVIEW'
        : totalSlotsRequired > 0 && totalSlotsAssigned === 0
          ? 'UNASSIGNED'
          : totalSlotsGap === 0 && uncoveredWindowCount === 0 && (totalNeedGroups > 0 || noServiceOrAreaDemand)
            ? 'CHECKED_COVERED'
            : 'IN_PROGRESS'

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
      hasWindowData,
      shipPlanStale,
      needsReview,
      noServiceOrAreaDemand,
      bucket,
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
  const bucket: HrProgressBucket =
    shipPlanStale || needsReview
      ? 'NEEDS_REVIEW'
      : serviceRequired > 0 && serviceAssigned === 0
        ? 'UNASSIGNED'
        : request.requirements.length > 0 && serviceGap === 0
          ? 'CHECKED_COVERED'
          : 'IN_PROGRESS'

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
    hasWindowData: false,
    shipPlanStale,
    needsReview,
    noServiceOrAreaDemand,
    bucket,
  }
}

export type HrDetailTabKey = 'staff' | 'windows' | 'activities' | 'ship'

export type HrReadinessBlocker = {
  key: string
  label: string
  targetTab: HrDetailTabKey
}

export type HrDetailReadiness = {
  progress: HrStaffingProgress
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

export function analyzeHrDetailReadiness(details: ReviewDetails): HrDetailReadiness {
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

  const blockers: HrReadinessBlocker[] = []

  if (progress.shipPlanStale) {
    blockers.push({
      key: 'ship-plan-stale',
      label: 'Phương án tàu đã thay đổi, cần trả về Quản lý tàu cập nhật lại trước khi tiếp tục.',
      targetTab: 'ship',
    })
  }
  if (!leadership.hasOperationsManager) {
    blockers.push({
      key: 'ops-manager-required',
      label: 'Thiếu Quản lý vận hành cho chuyến khởi hành.',
      targetTab: 'staff',
    })
  }
  if (unknownServiceDemand) {
    blockers.push({
      key: 'unknown-service-demand',
      label: 'Chưa xác định đầy đủ định biên dịch vụ.',
      targetTab: 'staff',
    })
  }
  if (progress.totalSlotsGap > 0) {
    blockers.push({
      key: 'missing-staff-slots',
      label: `Còn thiếu ${progress.totalSlotsGap} lượt phân công nhân viên phục vụ.`,
      targetTab: 'staff',
    })
  }
  if (progress.uncoveredWindowCount > 0) {
    blockers.push({
      key: 'uncovered-windows',
      label: `Còn ${progress.uncoveredWindowCount} khung giờ vận hành chưa đủ nhân viên.`,
      targetTab: 'windows',
    })
  }
  if (unknownActivityDemand) {
    blockers.push({
      key: 'unknown-activity-demand',
      label: 'Chưa xác định nhu cầu nhân sự của một số ca hoạt động hoặc tour bờ.',
      targetTab: 'activities',
    })
  } else if (missingActivitiesCount > 0) {
    blockers.push({
      key: 'missing-activities',
      label: `Còn ${missingActivitiesCount} ca hoạt động / tour bờ chưa đủ người phụ trách.`,
      targetTab: 'activities',
    })
  }

  return {
    progress,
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

export const hrProgressFilterLabels: Record<HrProgressFilter, string> = {
  ALL: 'Tất cả',
  UNASSIGNED: 'Chưa phân công',
  IN_PROGRESS: 'Đang phân công',
  CHECKED_COVERED: 'Đủ theo nhu cầu đã kiểm tra',
  NEEDS_REVIEW: 'Cần rà soát',
}

/**
 * Sort upcoming cruises soonest-first; past/overdue cruises follow (most recent first);
 * unknown/invalid dates sort last.
 */
export function compareHrDeparturePriority(
  a: Pick<StaffingRequest, 'departure' | 'cruiseCode'>,
  b: Pick<StaffingRequest, 'departure' | 'cruiseCode'>,
  nowMs = Date.now(),
): number {
  const aMs = Date.parse(a.departure)
  const bMs = Date.parse(b.departure)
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
