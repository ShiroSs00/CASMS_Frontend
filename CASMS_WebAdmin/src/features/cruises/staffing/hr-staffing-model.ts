import { staffingMissing, staffingNeedsReview, staffingStatusLabel, staffingUncoveredWindows, type StaffingRequest } from './staffing-api'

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

    const bucket: HrProgressBucket =
      shipPlanStale || needsReview
        ? 'NEEDS_REVIEW'
        : totalSlotsRequired > 0 && totalSlotsAssigned === 0
          ? 'UNASSIGNED'
          : totalNeedGroups > 0 && totalSlotsGap === 0 && uncoveredWindowCount === 0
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
    bucket,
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
export function compareHrDeparturePriority(a: Pick<StaffingRequest, 'departure' | 'cruiseCode'>, b: Pick<StaffingRequest, 'departure' | 'cruiseCode'>, nowMs = Date.now()): number {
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
  } else {
    if (aMs !== bMs) return bMs - aMs
  }
  return a.cruiseCode.localeCompare(b.cruiseCode, 'vi', { numeric: true })
}

export type TrackingRowAnalysis = {
  recordStatusLabel: string
  recordStatusTone: 'neutral' | 'success' | 'warning' | 'info' | 'error'
  needsReview: boolean
  issues: string[]
  currentOwner: string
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

  let currentOwner: string
  switch (request.status) {
    case 'PENDING_ASM':
      currentOwner = 'Quản lý dịch vụ'
      break
    case 'PENDING_SHIP_REVIEW':
      currentOwner = 'Quản lý tàu'
      break
    case 'SHIP_REVIEWED':
      currentOwner = 'Quản lý lịch trình'
      break
    case 'SENT_TO_HR':
      currentOwner = 'Quản lý nhân sự'
      break
    case 'HR_SUBMITTED':
      currentOwner = request.workflowVersion === 'V2' ? 'Quản lý lịch trình' : 'Quản lý tàu'
      break
    case 'SHIP_CONFIRMED':
      currentOwner = request.workflowVersion !== 'V2' && request.shipReviewWorkflow ? 'Quản lý nhân sự' : 'Quản lý lịch trình'
      break
    case 'PLANNER_CONFIRMED':
    case 'HR_APPROVED':
      currentOwner = 'Quản lý vận hành'
      break
    case 'OPS_APPROVED':
      currentOwner = 'Quản lý vận hành'
      break
    case 'RETURNED':
      currentOwner = 'Bộ phận liên quan'
      break
    default:
      currentOwner = 'Chưa xác định'
  }

  return {
    recordStatusLabel,
    recordStatusTone,
    needsReview,
    issues,
    currentOwner,
  }
}

const vnClock = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
  hourCycle: 'h23',
})

export function formatHrDateTime(value: string | null | undefined): string {
  if (!value) return ''
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return ''
  return vnClock.format(new Date(parsed))
}
