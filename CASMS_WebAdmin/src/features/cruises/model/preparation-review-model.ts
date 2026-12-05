import { staffingHrBeforeShip } from '../staffing/v2-workflow'
import type { PlanView } from '../api/mainflow-api'
import type { PackageCoverageView } from '../api/plan-packages'
import { displayEmployeeIdentityWithSecondary, summarizeOperationalLeadership, type EmployeeIdentityRef } from '../staffing/employee-identity'
import { resetImpactCopy, buildShipReviewSummary, findVerifiedServicePlacement } from '../staffing/ship-review'
import { staffingMissing, staffingStatusLabel, type Preparation, type ReviewDetails, type StaffingAction, type StaffingRequest } from '../staffing/staffing-api'

export type SourceLoadState = 'loading' | 'ready' | 'empty' | 'error' | 'denied' | 'stale'

export function resolveSourceState(input: {
  loading?: boolean
  refreshing?: boolean
  error?: unknown
  hasData: boolean
  isEmpty?: boolean
}): SourceLoadState {
  const err = input.error
  if (err) {
    const status = typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : undefined
    if (status === 401 || status === 403) return 'denied'
    if (input.hasData) return 'stale'
    return 'error'
  }
  if (input.loading && !input.hasData) return 'loading'
  if (input.refreshing && input.hasData) return 'stale'
  if (!input.hasData) return 'empty'
  return input.isEmpty ? 'empty' : 'ready'
}

export type CoreCruiseFacts = {
  cruiseCode: string
  cruiseName: string | null
  shipId: string | null
  shipName: string | null
  shipLoading?: boolean
  shipError?: boolean
  departureDatetime: string | null
  returnDatetime?: string | null
}

export type PreparationActionItem = {
  id: string
  itemName: string
  missingWhat: string
  ownerRole: string
  impact: string
  severity: 'blocking' | 'warning'
  targetSection?: 'overview' | 'resources' | 'program' | 'fare-packages' | 'staff' | 'preparation'
  actionLabel?: string
}

export type ShipAssignmentFact = 'ASSIGNED' | 'UNASSIGNED' | 'LOADING' | 'UNVERIFIED'

export type SourceProvenanceMap = {
  plan: SourceLoadState
  work: SourceLoadState
  staffing: SourceLoadState
  reviewDetails: SourceLoadState
  coverage: SourceLoadState
}

export type WorkTaskSummary = {
  group: string
  status: string
  revision?: number
  updatedAt?: string | null
}

export type WorkHandoffSummary = {
  shipAssigned?: boolean
  tasks?: WorkTaskSummary[]
}

export type ValidationItem = {
  code: string
  label: string
  detail?: string
}

export type StaffMemberDisplay = {
  userId: string
  role: string
  primary: string
  secondary: string | null
  missingFullName: boolean
}

export type PreparationReviewModel = {
  sources: SourceProvenanceMap
  hasUnverifiedEvidence: boolean
  actionItems: PreparationActionItem[]
  cruise: {
    cruiseCode: string
    cruiseName: string | null
    shipName: string | null
    shipAssignmentFact: ShipAssignmentFact
    departureDatetime: string | null
    planStatus: PlanView['planStatus'] | null
    planRevision: number | null
    submittedRevision: number | null
    readyStatus: PlanView['readyStatus'] | null
    staffingStatus: string | null
    staffingStatusText: string
    staffingRevision: number | null
    staffingApprovalStatus: string | null
    staffingApprovalRevision: number | null
  }
  asm: {
    status: 'COMPLETED' | 'PENDING' | 'UNKNOWN'
    plannedServiceCount: number
    activityCount: number
    coverageAvailable: boolean
    requiredPackageServices: number
    plannedPackageServices: number
    missingPackageServices: number
    invalidPackageServices: number
    missingServiceNames: string[]
    operationalWindowTotal: number
    uncoveredWindowTotal: number
  }
  ship: {
    shipName: string | null
    shipStatus: string | null
    hasModel: boolean
    shipAssigned: boolean | null
    activeAreaCount: number
    posCoveredCount: number
    placedServiceCount: number
    totalPlannedServices: number
    placementBlockerCount: number
    shipPlanReady: boolean | null
    shipPlanStale: boolean
    stageCompleted: boolean
  }
  hr: {
    status: string | null
    statusText: string
    hasOperationsManager: boolean
    hasCaptain: boolean
    operationsManagers: StaffMemberDisplay[]
    captains: StaffMemberDisplay[]
    totalRequired: number
    totalAssigned: number
    shortfallCount: number
    uncoveredWindowCount: number
    activitiesCoveredCount: number
    totalActivities: number
    stageCompleted: boolean
    staffRoster: StaffMemberDisplay[]
  }
  validation: {
    blocking: ValidationItem[]
    warnings: ValidationItem[]
    incomplete: ValidationItem[]
    returned: ValidationItem[]
    pendingApproval: ValidationItem[]
    stale: ValidationItem[]
  }
}

export type ReturnImpactDescription = {
  action: StaffingAction
  receivingRole: string
  targetStatus: string
  clearsAssignments: boolean
  impactSummary: string
}

const SHIP_COMPLETED_STATUSES = new Set([
  'SHIP_REVIEWED', 'SENT_TO_HR', 'HR_SUBMITTED', 'SHIP_CONFIRMED', 'PLANNER_CONFIRMED', 'OPS_APPROVED',
])

const HR_COMPLETED_STATUSES = new Set([
  'HR_SUBMITTED', 'SHIP_CONFIRMED', 'PLANNER_CONFIRMED', 'OPS_APPROVED',
])

function toStaffDisplay(member: EmployeeIdentityRef & { userId: string; role: string }): StaffMemberDisplay {
  const info = displayEmployeeIdentityWithSecondary(member)
  return {
    userId: member.userId,
    role: member.role,
    primary: info.primary,
    secondary: info.secondary,
    missingFullName: !info.hasProfileName,
  }
}

export function buildPreparationReviewModel(input: {
  core?: CoreCruiseFacts | null
  plan?: PlanView | null
  work?: WorkHandoffSummary | null
  staffing?: Preparation | null
  reviewDetails?: ReviewDetails | null
  coverage?: PackageCoverageView | null
  sources?: Partial<SourceProvenanceMap>
}): PreparationReviewModel {
  const core = input.core ?? null
  const plan = input.plan ?? null
  const work = input.work ?? null
  const staffing = input.staffing ?? null
  const details = input.reviewDetails ?? null
  const coverage = input.coverage ?? null
  const req: StaffingRequest | null = details?.request ?? staffing?.request ?? null

  const sources: SourceProvenanceMap = {
    plan: input.sources?.plan ?? (plan ? 'ready' : 'empty'),
    work: input.sources?.work ?? (work ? 'ready' : 'empty'),
    staffing: input.sources?.staffing ?? (staffing ? 'ready' : 'empty'),
    reviewDetails: input.sources?.reviewDetails ?? (details ? 'ready' : 'empty'),
    coverage: input.sources?.coverage ?? (coverage ? 'ready' : 'empty'),
  }
  const unverifiedStates: SourceLoadState[] = ['loading', 'error', 'denied', 'stale']
  const hasUnverifiedEvidence = unverifiedStates.includes(sources.plan)
    || unverifiedStates.includes(sources.staffing)
    || unverifiedStates.includes(sources.coverage)
    || (Boolean(req) && unverifiedStates.includes(sources.reviewDetails))

  const resolvedShipName = core?.shipName ?? plan?.shipName ?? details?.ship?.name ?? null
  const shipAssignmentFact: ShipAssignmentFact = resolvedShipName
    ? 'ASSIGNED'
    : core?.shipLoading
      ? 'LOADING'
      : core?.shipError
        ? 'UNVERIFIED'
        : core && core.shipId === null
          ? 'UNASSIGNED'
          : (sources.plan === 'loading' || sources.reviewDetails === 'loading')
            ? 'LOADING'
            : (sources.plan === 'error' || sources.plan === 'denied' || sources.reviewDetails === 'error' || sources.reviewDetails === 'denied')
              ? 'UNVERIFIED'
              : 'UNASSIGNED'

  const asmTask = work?.tasks?.find(task => task.group === 'ASM')
  const asmCompleted = asmTask?.status === 'COMPLETED'
  const asmStatus: 'COMPLETED' | 'PENDING' | 'UNKNOWN' = asmTask
    ? (asmCompleted ? 'COMPLETED' : 'PENDING')
    : (req && req.status !== 'PENDING_ASM' ? 'COMPLETED' : 'UNKNOWN')

  const v3 = req?.workflowVersion === 'V3'
  const serviceNeeds = v3 ? [] : req?.serviceNeeds ?? []
  const needs = v3 ? [] : req?.needs ?? []
  const operationalWindowTotal = serviceNeeds.reduce((sum, item) => sum + (item.operationalWindowCount ?? 0), 0)
  const uncoveredWindowTotal = serviceNeeds.reduce((sum, item) => sum + (item.uncoveredWindowCount ?? 0), 0)

  const shipSummary = details ? buildShipReviewSummary(details) : null
  const plannedServices = details?.plannedServices ?? []
  const placementBlockerCount = plannedServices.filter(svc => Boolean(svc.placementBlocker)).length
  const shipStageCompleted = Boolean(req && !req.shipPlanStale && (v3 || staffingHrBeforeShip(req) ? ['SHIP_REVIEWED', 'PLANNER_CONFIRMED', 'OPS_APPROVED'].includes(req.status) : SHIP_COMPLETED_STATUSES.has(req.status)))

  const staffList = details?.staff ?? []
  const leadership = summarizeOperationalLeadership(staffList)
  const totalRequired = req && !v3
    ? (req.workflowVersion === 'V2'
      ? serviceNeeds.reduce((s, item) => s + item.requiredCount, 0) + needs.reduce((s, n) => s + n.requiredCount, 0)
      : req.requirements.reduce((s, item) => s + item.required, 0))
    : 0
  const totalAssigned = req && !v3
    ? (req.workflowVersion === 'V2'
      ? serviceNeeds.reduce((s, item) => s + item.assignedUserIds.length, 0) + needs.reduce((s, n) => s + n.assignedUserIds.length, 0)
      : req.requirements.reduce((s, item) => s + item.assigned, 0))
    : 0
  const shortfallCount = req ? staffingMissing(req) : 0
  const activities = details?.activities ?? []
  const activitiesCoveredCount = activities.filter(act => {
    const needed = act.requiredStaffCount ?? 1
    return act.staffIds.length >= needed
  }).length
  const hrStageCompleted = Boolean(req && !v3 && (staffingHrBeforeShip(req) ? ['PENDING_SHIP_REVIEW', 'SHIP_REVIEWED', 'PLANNER_CONFIRMED', 'OPS_APPROVED'].includes(req.status) : HR_COMPLETED_STATUSES.has(req.status)))

  const blocking: ValidationItem[] = []
  const warnings: ValidationItem[] = []
  const incomplete: ValidationItem[] = []
  const returned: ValidationItem[] = []
  const pendingApproval: ValidationItem[] = []
  const stale: ValidationItem[] = []

  if (plan?.planBlockers?.length) {
    for (const code of plan.planBlockers) {
      blocking.push({ code, label: code })
    }
  }
  if (req?.shipPlanStale) {
    stale.push({
      code: 'STAFFING_SHIP_REVIEW_STALE',
      label: 'Phương án tàu đã lỗi thời so với cấu hình hiện tại',
      detail: v3 ? 'Đối chiếu lại phương án hiện hành với Quản lý tàu.' : 'Cần trả Quản lý tàu kiểm tra lại trước khi chuyển tiếp hoặc phê duyệt.',
    })
  }
  if (staffing?.requiresReplanning) {
    stale.push({
      code: 'STAFFING_REPLANNING_REQUIRED',
      label: 'Phương án nhân sự trước không còn hiệu lực',
      detail: 'Cần khởi tạo lại phương án tàu và nhân sự theo chương trình hiện tại.',
    })
  }
  if (work && work.shipAssigned === false) {
    blocking.push({
      code: 'SHIP_MANAGER_UNASSIGNED',
      label: 'Chưa phân công Quản lý tàu cho chuyến',
    })
  }
  if (coverage && coverage.summary.missingCount > 0) {
    blocking.push({
      code: 'PACKAGE_REQUIRED_SERVICES_MISSING',
      label: `Thiếu ${coverage.summary.missingCount} dịch vụ bắt buộc của gói`,
      detail: coverage.requiredItems.filter(i => i.status === 'MISSING').map(i => i.serviceName).join(', '),
    })
  }
  if (coverage && coverage.summary.invalidCount > 0) {
    blocking.push({
      code: 'PACKAGE_SERVICES_INVALID',
      label: `${coverage.summary.invalidCount} dịch vụ gói không còn hợp lệ`,
    })
  }
  if (placementBlockerCount > 0) {
    blocking.push({
      code: 'SHIP_PLACEMENT_BLOCKED',
      label: `${placementBlockerCount} dịch vụ chưa đạt điều kiện bố trí khu vực/POS`,
    })
  }
  if (details && !leadership.hasOperationsManager) {
    blocking.push({
      code: 'G05_OPERATIONS_MANAGER_REQUIRED',
      label: 'Thiếu Quản lý vận hành chuyến',
      detail: 'Vai trò Quản lý vận hành tách biệt hoàn toàn với Thuyền trưởng.',
    })
  }
  if (shortfallCount > 0) {
    blocking.push({
      code: 'G06_STAFFING_SHORTFALL',
      label: `Thiếu ${shortfallCount} lượt phân công nhân sự theo định biên`,
    })
  }
  if (uncoveredWindowTotal > 0) {
    blocking.push({
      code: 'G06_OPERATIONAL_WINDOW_UNCOVERED',
      label: `Còn ${uncoveredWindowTotal} khung giờ vận hành dịch vụ chưa đủ nhân sự`,
    })
  }
  if (activities.length > 0 && activitiesCoveredCount < activities.length) {
    blocking.push({
      code: 'STAFFING_ACTIVITY_COVERAGE_REQUIRED',
      label: `Còn ${activities.length - activitiesCoveredCount}/${activities.length} ca hoạt động/tour bờ chưa đủ nhân sự`,
    })
  }

  if (asmStatus === 'PENDING') {
    incomplete.push({ code: 'ASM_PENDING', label: 'Quản lý dịch vụ chưa hoàn tất chương trình' })
  }
  if (['ready', 'empty'].includes(sources.staffing) && (!req || ['RETURNED', 'CANCELLED'].includes(req.status))) {
    incomplete.push({ code: 'STAFFING_NOT_STARTED', label: 'Chưa có phương án tàu và nhân sự đang xử lý' })
  } else if (req && sources.staffing === 'ready') {
    if (!shipStageCompleted && !req.shipPlanStale) {
      incomplete.push({ code: 'SHIP_REVIEW_PENDING', label: 'Quản lý tàu chưa hoàn tất bố trí khu vực và máy POS' })
    }
    if (!hrStageCompleted) {
      incomplete.push({ code: 'HR_ASSIGNMENT_PENDING', label: 'Quản lý nhân sự chưa hoàn tất phân công' })
    }
    if (req.status === 'HR_SUBMITTED' && req.workflowVersion !== 'V2') {
      incomplete.push({
        code: 'SHIP_CONFIRMATION_PENDING',
        label: 'Chờ Quản lý tàu xác nhận sau phân công',
      })
    }
  }

  if (plan?.planStatus === 'REVISION_REQUESTED') {
    returned.push({
      code: 'PLAN_REVISION_REQUESTED',
      label: 'Hồ sơ kế hoạch đã được trả bổ sung',
      detail: plan.reason ?? undefined,
    })
  }
  if (req?.returnReason) {
    returned.push({
      code: 'STAFFING_RETURNED',
      label: 'Phương án nhân sự có ghi nhận trả bổ sung',
      detail: req.returnReason,
    })
  }

  if (plan?.planStatus === 'SUBMITTED') {
    pendingApproval.push({ code: 'PLAN_SUBMITTED', label: 'Hồ sơ kế hoạch đang chờ Quản lý vận hành phê duyệt' })
  }
  if (req && ['PLANNER_CONFIRMED', 'HR_APPROVED'].includes(req.status)) {
    pendingApproval.push({ code: 'STAFFING_PENDING_OPS', label: 'Phương án nhân sự đang chờ Quản lý vận hành duyệt' })
  }

  if (plan?.readyBlockers?.length) {
    warnings.push({
      code: 'READY_BLOCKERS_REMAINING',
      label: `Còn ${plan.readyBlockers.length} điều kiện sẵn sàng mở bán (kiểm tra riêng tại bước SET_READY)`,
    })
  }
  if (details && !leadership.hasCaptain) {
    warnings.push({
      code: 'CAPTAIN_NOT_LISTED',
      label: 'Chưa ghi nhận Thuyền trưởng trong danh sách nhân sự chuyến (tách biệt với Quản lý vận hành)',
    })
  }
  if (plan?.readbackUnverified) {
    warnings.push({
      code: 'READBACK_UNVERIFIED',
      label: 'Trạng thái đọc lại từ máy chủ chưa được đối chiếu hoàn tất',
    })
  }

  // Build decision-oriented action items from verified sources only (never fabricate from error/loading).
  const actionItems: PreparationActionItem[] = []
  if (coverage && sources.coverage !== 'error' && sources.coverage !== 'denied') {
    for (const item of coverage.requiredItems) {
      if (item.status === 'MISSING') {
        actionItems.push({
          id: `pkg-missing:${item.serviceId}`,
          itemName: item.serviceName,
          missingWhat: 'Dịch vụ bắt buộc của gói chưa có trong chương trình phục vụ của chuyến',
          ownerRole: 'Quản lý dịch vụ và hoạt động',
          impact: 'Chặn hoàn tất chương trình và gửi hồ sơ gói',
          severity: 'blocking',
          targetSection: 'program',
          actionLabel: 'Xem chương trình',
        })
      } else if (item.status === 'INVALID') {
        actionItems.push({
          id: `pkg-invalid:${item.serviceId}`,
          itemName: item.serviceName,
          missingWhat: 'Dịch vụ thuộc gói không còn hợp lệ hoặc lịch phục vụ chưa đạt điều kiện',
          ownerRole: 'Quản lý dịch vụ và hoạt động',
          impact: 'Ảnh hưởng tính hợp lệ của gói mở bán',
          severity: 'blocking',
          targetSection: 'program',
          actionLabel: 'Xem chương trình',
        })
      }
    }
  }
  if (details && sources.reviewDetails !== 'error' && sources.reviewDetails !== 'denied') {
    for (const svc of details.plannedServices) {
      const verified = findVerifiedServicePlacement(details, svc)
      if (!verified) {
        actionItems.push({
          id: `ship-place:${svc.serviceId}`,
          itemName: svc.name,
          missingWhat: 'Chưa phân công boong, khu vực phục vụ và máy POS thực tế',
          ownerRole: 'Quản lý tàu',
          impact: 'Chặn xác nhận phương án tàu và chuyển Nhân sự',
          severity: 'blocking',
          targetSection: 'staff',
          actionLabel: 'Xem điều phối tàu & nhân sự',
        })
      }
    }
    if (!leadership.hasOperationsManager) {
      actionItems.push({
        id: 'hr-ops-manager',
        itemName: 'Quản lý vận hành chuyến',
        missingWhat: 'Chưa phân công Quản lý vận hành (tách biệt với Thuyền trưởng)',
        ownerRole: 'Quản lý nhân sự',
        impact: 'Chặn phê duyệt phương án nhân sự',
        severity: 'blocking',
        targetSection: 'staff',
        actionLabel: 'Xem nhân sự chuyến',
      })
    }
  }
  if (work && work.shipAssigned === false && sources.work !== 'error' && sources.work !== 'denied') {
    actionItems.push({
      id: 'ship-manager-missing',
      itemName: 'Phân công Quản lý tàu',
      missingWhat: 'Chưa gắn Quản lý tàu phụ trách chuyến khởi hành này',
      ownerRole: 'Quản lý nhân sự',
      impact: 'Không thể rà soát tàu và phân công vị trí dịch vụ',
      severity: 'blocking',
      targetSection: 'staff',
      actionLabel: 'Xem nhân sự chuyến',
    })
  }
  if (shortfallCount > 0) {
    actionItems.push({
      id: 'hr-shortfall',
      itemName: 'Định biên nhân sự phục vụ',
      missingWhat: `Còn thiếu ${shortfallCount} lượt phân công nhân sự theo định biên`,
      ownerRole: 'Quản lý nhân sự',
      impact: 'Chặn hoàn tất phương án nhân sự',
      severity: 'blocking',
      targetSection: 'staff',
      actionLabel: 'Xem nhân sự chuyến',
    })
  }
  if (uncoveredWindowTotal > 0) {
    actionItems.push({
      id: 'hr-windows',
      itemName: 'Khung giờ vận hành dịch vụ',
      missingWhat: `Còn ${uncoveredWindowTotal} khung giờ vận hành chưa đủ nhân sự`,
      ownerRole: 'Quản lý nhân sự',
      impact: 'Chặn phê duyệt nhân sự',
      severity: 'blocking',
      targetSection: 'staff',
      actionLabel: 'Xem nhân sự chuyến',
    })
  }
  if (req?.shipPlanStale) {
    actionItems.push({
      id: 'ship-plan-stale',
      itemName: 'Phương án tàu lỗi thời',
      missingWhat: 'Cấu hình tàu/khu vực/POS đã thay đổi sau lần xác nhận trước',
      ownerRole: 'Quản lý tàu',
      impact: 'Cần Quản lý tàu rà soát lại trước khi trình duyệt',
      severity: 'blocking',
      targetSection: 'staff',
      actionLabel: 'Xem phương án tàu',
    })
  }

  return {
    sources,
    hasUnverifiedEvidence,
    actionItems,
    cruise: {
      cruiseCode: core?.cruiseCode ?? plan?.cruiseCode ?? req?.cruiseCode ?? '—',
      cruiseName: core?.cruiseName ?? plan?.cruiseName ?? req?.cruiseName ?? null,
      shipName: resolvedShipName,
      shipAssignmentFact,
      departureDatetime: core?.departureDatetime ?? plan?.departureDatetime ?? req?.departure ?? null,
      planStatus: plan?.planStatus ?? null,
      planRevision: plan?.revision ?? null,
      submittedRevision: plan?.submittedRevision ?? null,
      readyStatus: plan?.readyStatus ?? null,
      staffingStatus: req?.status ?? plan?.staffingApproval?.status ?? null,
      staffingStatusText: req ? staffingStatusLabel(req) : (plan?.staffingApproval?.status ?? (sources.staffing === 'ready' || sources.staffing === 'empty' ? 'Chưa khởi tạo' : 'Chưa xác minh')),
      staffingRevision: req?.revision ?? plan?.staffingApproval?.revision ?? null,
      staffingApprovalStatus: plan?.staffingApproval?.status ?? req?.status ?? null,
      staffingApprovalRevision: plan?.staffingApproval?.revision ?? req?.revision ?? null,
    },
    asm: {
      status: asmStatus,
      plannedServiceCount: plannedServices.length || staffing?.services.length || 0,
      activityCount: activities.length,
      coverageAvailable: Boolean(coverage),
      requiredPackageServices: coverage?.summary.requiredCount ?? 0,
      plannedPackageServices: coverage?.summary.plannedCount ?? 0,
      missingPackageServices: coverage?.summary.missingCount ?? 0,
      invalidPackageServices: coverage?.summary.invalidCount ?? 0,
      missingServiceNames: coverage
        ? coverage.requiredItems.filter(item => item.status === 'MISSING').map(item => item.serviceName)
        : [],
      operationalWindowTotal,
      uncoveredWindowTotal,
    },
    ship: {
      shipName: resolvedShipName,
      shipStatus: details?.ship?.status ?? null,
      hasModel: Boolean(details?.ship?.modelId),
      shipAssigned: work?.shipAssigned ?? null,
      activeAreaCount: (req?.activeAreaIds ?? []).length,
      posCoveredCount: shipSummary?.posCoveredAreas ?? 0,
      placedServiceCount: shipSummary?.placedServices ?? 0,
      totalPlannedServices: plannedServices.length,
      placementBlockerCount,
      shipPlanReady: details?.shipPlanReady ?? null,
      shipPlanStale: Boolean(req?.shipPlanStale),
      stageCompleted: shipStageCompleted,
    },
    hr: {
      status: req?.status ?? null,
      statusText: req ? staffingStatusLabel(req) : 'Chưa khởi tạo',
      hasOperationsManager: leadership.hasOperationsManager,
      hasCaptain: leadership.hasCaptain,
      operationsManagers: leadership.operationsManagers.map(toStaffDisplay),
      captains: leadership.captains.map(toStaffDisplay),
      totalRequired,
      totalAssigned,
      shortfallCount,
      uncoveredWindowCount: uncoveredWindowTotal,
      activitiesCoveredCount,
      totalActivities: activities.length,
      stageCompleted: hrStageCompleted,
      staffRoster: staffList.map(toStaffDisplay),
    },
    validation: {
      blocking,
      warnings,
      incomplete,
      returned,
      pendingApproval,
      stale,
    },
  }
}

export function describeReturnImpact(request: StaffingRequest, action: StaffingAction): ReturnImpactDescription {
  const resetCopy = resetImpactCopy(request, action)
  switch (action) {
    case 'SHIP_RETURN_ASM':
      return {
        action,
        receivingRole: 'Quản lý dịch vụ và hoạt động',
        targetStatus: 'PENDING_ASM',
        clearsAssignments: true,
        impactSummary: resetCopy || 'Yêu cầu sẽ quay về Quản lý dịch vụ và hoạt động để điều chỉnh chương trình và định biên; toàn bộ phân công nhân sự đã đồng bộ theo nhu cầu sẽ bị xóa để lập lại.',
      }
    case 'HR_RETURN_SHIP':
      return {
        action,
        receivingRole: 'Quản lý tàu',
        targetStatus: 'PENDING_SHIP_REVIEW',
        clearsAssignments: true,
        impactSummary: resetCopy || 'Yêu cầu sẽ quay về Quản lý tàu kiểm tra lại khu vực mở, máy POS và định biên; các phân công nhân sự theo nhu cầu sẽ bị xóa và cần phân bổ lại sau khi Quản lý tàu xác nhận.',
      }
    case 'CRM_RETURN_SHIP':
      return {
        action,
        receivingRole: 'Quản lý tàu',
        targetStatus: 'PENDING_SHIP_REVIEW',
        clearsAssignments: true,
        impactSummary: resetCopy || 'Yêu cầu sẽ quay về Quản lý tàu rà soát lại phương án tàu/POS; các phân công nhân sự đã đồng bộ theo nhu cầu hiện tại sẽ bị xóa để đồng bộ lại.',
      }
    case 'CRM_RETURN_HR':
      return {
        action,
        receivingRole: 'Quản lý nhân sự',
        targetStatus: 'SENT_TO_HR',
        clearsAssignments: false,
        impactSummary: 'Yêu cầu sẽ quay về Quản lý nhân sự để bổ sung hoặc điều chỉnh phân công nhân viên, sau đó gửi lại theo đúng quy trình xác nhận.',
      }
    case 'RETURNED':
      return {
        action,
        receivingRole: 'Quản lý nhân sự',
        targetStatus: 'SENT_TO_HR',
        clearsAssignments: false,
        impactSummary: 'Quản lý tàu trả phương án về Quản lý nhân sự bổ sung phân công trước khi xác nhận lại.',
      }
    case 'OPS_RETURN_CRM':
      return {
        action,
        receivingRole: 'Quản lý lịch trình',
        targetStatus: 'SHIP_CONFIRMED',
        clearsAssignments: false,
        impactSummary: 'Quản lý vận hành trả phương án nhân sự về Quản lý lịch trình rà soát lại trước khi trình phê duyệt.',
      }
    default:
      return {
        action,
        receivingRole: 'Bộ phận phụ trách bước trước',
        targetStatus: request.status,
        clearsAssignments: false,
        impactSummary: resetCopy || 'Yêu cầu sẽ được chuyển lại bước trước để bổ sung theo lý do đã ghi nhận.',
      }
  }
}
