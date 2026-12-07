import { ApiError } from '@/shared/api'
import type { CruisePackageOffer } from '@/domain/cruise-package'
import type { StaffingAction, StaffingRequest } from './staffing-api'

/**
 * Actions forbidden on V2 staffing requests in BE 4278f9bf.
 * Direct calls return 409 STAFFING_REVIEW_IN_CRUISE_PLAN because
 * CRM submission and OPS approval/revision happen atomically on the Cruise Plan dossier.
 */
export const FORBIDDEN_V2_STAFFING_ACTIONS: ReadonlySet<StaffingAction> = new Set<StaffingAction>([
  'PLANNER_CONFIRMED',
  'OPS_APPROVED',
  'OPS_RETURN_CRM',
  'SHIP_CONFIRMED',
  'RETURNED',
  'SEND_TO_HR',
])

export type V3StaffingAction =
  | 'SHIP_CHECKED'
  | 'SHIP_RETURN_FINANCE'
  | 'SHIP_RETURN_ASM'
  | 'CRM_RETURN_SHIP'

export type V3StaffingActorRole = 'SHIP_MANAGER' | 'CRUISE_MANAGER'

export type V3TransitionRule = {
  role: V3StaffingActorRole
  from: readonly string[]
  to: 'SHIP_REVIEWED' | 'PENDING_FINANCE' | 'PENDING_ASM' | 'PENDING_SHIP_REVIEW'
  requiresComment: boolean
}

export const V3_TRANSITION_RULES: Readonly<Record<V3StaffingAction, V3TransitionRule>> = {
  SHIP_CHECKED: {
    role: 'SHIP_MANAGER',
    from: ['PENDING_SHIP_REVIEW'],
    to: 'SHIP_REVIEWED',
    requiresComment: false,
  },
  SHIP_RETURN_FINANCE: {
    role: 'SHIP_MANAGER',
    from: ['PENDING_SHIP_REVIEW'],
    to: 'PENDING_FINANCE',
    requiresComment: true,
  },
  SHIP_RETURN_ASM: {
    role: 'SHIP_MANAGER',
    from: ['PENDING_SHIP_REVIEW'],
    to: 'PENDING_ASM',
    requiresComment: true,
  },
  CRM_RETURN_SHIP: {
    role: 'CRUISE_MANAGER',
    from: ['SHIP_REVIEWED', 'PLANNER_CONFIRMED'],
    to: 'PENDING_SHIP_REVIEW',
    requiresComment: true,
  },
}

export const V3_ALLOWED_STAFFING_ACTIONS: ReadonlySet<StaffingAction> = new Set<StaffingAction>([
  'SHIP_CHECKED',
  'SHIP_RETURN_FINANCE',
  'SHIP_RETURN_ASM',
  'CRM_RETURN_SHIP',
])

export function isV2Workflow(request: Pick<StaffingRequest, 'workflowVersion'> | null | undefined): boolean {
  return request?.workflowVersion === 'V2'
}

export function isV3Workflow(request: Pick<StaffingRequest, 'workflowVersion'> | null | undefined): boolean {
  return request?.workflowVersion === 'V3'
}

export function isAllowedV3StaffingAction(action: StaffingAction): action is V3StaffingAction {
  return V3_ALLOWED_STAFFING_ACTIONS.has(action)
}

export function v3TransitionDestination(action: V3StaffingAction): V3TransitionRule['to'] {
  return V3_TRANSITION_RULES[action].to
}

export function requiresV3TransitionComment(action: V3StaffingAction): boolean {
  return V3_TRANSITION_RULES[action].requiresComment
}

export function canPerformV3StaffingTransition(
  request: Pick<StaffingRequest, 'workflowVersion' | 'status'> | null | undefined,
  action: StaffingAction,
  role?: V3StaffingActorRole,
): boolean {
  if (!request || request.workflowVersion !== 'V3' || !isAllowedV3StaffingAction(action)) return false
  const rule = V3_TRANSITION_RULES[action]
  if (role && rule.role !== role) return false
  return rule.from.includes(request.status)
}

export function isForbiddenV2StaffingAction(
  request: Pick<StaffingRequest, 'workflowVersion'> | null | undefined,
  action: StaffingAction,
): boolean {
  if (request?.workflowVersion === 'V3') return !V3_ALLOWED_STAFFING_ACTIONS.has(action)
  if (action === 'SHIP_RETURN_FINANCE') return true
  return isV2Workflow(request) && FORBIDDEN_V2_STAFFING_ACTIONS.has(action)
}

/**
 * In V2, Operations Manager reviews and approves staffing atomically inside the Cruise Plan dossier
 * (/admin/cruise-plan-reviews), never via standalone staffing approval actions.
 */
export function isOpsActionableStaffingRequest(
  request: Pick<StaffingRequest, 'workflowVersion' | 'status'>,
): boolean {
  if (isV2Workflow(request) || request.workflowVersion === 'V3') return false
  return request.status === 'PLANNER_CONFIRMED' || request.status === 'HR_APPROVED'
}

export function isV2HistoricalStatus(status: string | null | undefined): boolean {
  return status === 'SHIP_REVIEWED' || status === 'SHIP_CONFIRMED'
}

export function getV2StaffingStatusLabel(
  request: Pick<StaffingRequest, 'workflowVersion' | 'status'>,
): string | null {
  if (!isV2Workflow(request)) return null
  switch (request.status) {
    case 'HR_SUBMITTED':
      return 'Chờ Quản lý lịch trình rà soát hồ sơ'
    case 'PLANNER_CONFIRMED':
      return 'Đã gửi hồ sơ chuyến · Chờ Quản lý vận hành duyệt'
    case 'SHIP_REVIEWED':
      if (staffingHrBeforeShip(request)) return 'Chờ Quản lý lịch trình rà soát hồ sơ'
      return 'Phương án tàu (trạng thái cũ) · Cần rà soát lại'
    case 'SHIP_CONFIRMED':
      return 'Đã xác nhận phương án tàu (trạng thái cũ) · Chờ hồ sơ chuyến'
    default:
      return null
  }
}

export type V2DossierLink = {
  to: string
  label: string
  description: string
}

export function getV2DossierLink(
  request: Pick<StaffingRequest, 'workflowVersion' | 'status' | 'cruiseId'>,
  role: 'CRM' | 'OPS' | 'SHIP',
): V2DossierLink | null {
  if (!isV2Workflow(request)) return null
  if (role === 'CRM' && (staffingHrBeforeShip(request) ? request.status === 'SHIP_REVIEWED' : request.status === 'HR_SUBMITTED' || request.status === 'SHIP_CONFIRMED')) {
    return {
      to: `/cruise-management/cruises/${encodeURIComponent(request.cruiseId)}?section=preparation`,
      label: 'Mở hồ sơ chuyến',
      description: 'Quản lý lịch trình rà soát tổng thể và bấm Gửi duyệt trong Hồ sơ chuyến để đồng bộ xác nhận nhân sự và trình Quản lý vận hành.',
    }
  }
  if (role === 'OPS' && request.status === 'PLANNER_CONFIRMED') {
    return {
      to: '/operations/reviews?mode=tour-dossiers&filter=pending',
      label: 'Mở danh sách duyệt hồ sơ chuyến',
      description: 'Phê duyệt hoặc yêu cầu chỉnh sửa phương án nhân sự luồng V2 được thực hiện đồng bộ trực tiếp trong Hồ sơ chuyến khởi hành.',
    }
  }
  return null
}

export function isVoyageServiceConflictError(cause: unknown): boolean {
  return cause instanceof ApiError && cause.code === 'STAFF_VOYAGE_SERVICE_CONFLICT'
}

export type UnboundBenefitIssue = {
  benefitId: string | null
  packageName: string | null
  message: string
  /** Resolved offerId only when unambiguously matched to a single offer; null if ambiguous or not found. */
  offerId: string | null
  ambiguous: boolean
}

export type UnboundBenefitGroup = {
  key: string
  packageName: string
  offerId: string | null
  ambiguous: boolean
  items: UnboundBenefitIssue[]
}

function extractPackageNameFromMessage(message: string): string | null {
  const marker = 'cho gói:'
  const idx = message.lastIndexOf(marker)
  if (idx === -1) return null
  const name = message.slice(idx + marker.length).trim()
  return name || null
}

function resolveOfferForBenefit(
  benefitId: string | null,
  packageName: string | null,
  offers: readonly CruisePackageOffer[] | null | undefined,
): { offerId: string | null; ambiguous: boolean } {
  if (!offers || offers.length === 0) return { offerId: null, ambiguous: false }
  if (benefitId) {
    const matches = offers.filter(item => item.template.benefits.some(b => b.id === benefitId))
    if (matches.length === 1) return { offerId: matches[0].offer.id, ambiguous: false }
    if (matches.length > 1) return { offerId: null, ambiguous: true }
  }
  if (packageName) {
    const normalized = packageName.trim().toLowerCase()
    const matches = offers.filter(item => item.template.version.name.trim().toLowerCase() === normalized)
    if (matches.length === 1) return { offerId: matches[0].offer.id, ambiguous: false }
    if (matches.length > 1) return { offerId: null, ambiguous: true }
  }
  return { offerId: null, ambiguous: false }
}

/**
 * Parses PACKAGE_BENEFIT_UNBOUND errors whether returned as a top-level ApiError
 * or nested inside ITINERARY_PROGRAMS_INCOMPLETE's `details.issues` array (BE 4278f9bf).
 */
export function parsePackageBenefitUnboundErrors(
  error: unknown,
  offers?: readonly CruisePackageOffer[] | null,
): { unboundGroups: UnboundBenefitGroup[]; otherIssues: string[] } {
  if (!(error instanceof ApiError)) {
    return { unboundGroups: [], otherIssues: [] }
  }

  const rawUnbound: UnboundBenefitIssue[] = []
  const otherIssues: string[] = []

  if (error.code === 'PACKAGE_BENEFIT_UNBOUND') {
    const details = error.details && typeof error.details === 'object' ? (error.details as Record<string, unknown>) : {}
    const benefitId = typeof details.benefitId === 'string'
      ? details.benefitId
      : typeof details.itemId === 'string'
        ? details.itemId
        : null
    const packageName = typeof details.packageName === 'string'
      ? details.packageName
      : extractPackageNameFromMessage(error.message)
    const resolved = resolveOfferForBenefit(benefitId, packageName, offers)
    rawUnbound.push({
      benefitId,
      packageName,
      message: error.message,
      offerId: resolved.offerId,
      ambiguous: resolved.ambiguous,
    })
  } else if (error.code === 'ITINERARY_PROGRAMS_INCOMPLETE') {
    const details = error.details && typeof error.details === 'object' ? (error.details as Record<string, unknown>) : null
    const issues = details && Array.isArray(details.issues) ? details.issues : []
    for (const entry of issues) {
      if (!entry || typeof entry !== 'object') continue
      const row = entry as Record<string, unknown>
      const code = typeof row.code === 'string' ? row.code : ''
      const message = typeof row.message === 'string' ? row.message : ''
      if (code === 'PACKAGE_BENEFIT_UNBOUND') {
        const benefitId = typeof row.itemId === 'string'
          ? row.itemId
          : typeof row.benefitId === 'string'
            ? row.benefitId
            : null
        const packageName = typeof row.packageName === 'string'
          ? row.packageName
          : extractPackageNameFromMessage(message)
        const resolved = resolveOfferForBenefit(benefitId, packageName, offers)
        rawUnbound.push({
          benefitId,
          packageName,
          message: message || 'Cần liên kết quyền lợi với chương trình chuyến.',
          offerId: resolved.offerId,
          ambiguous: resolved.ambiguous,
        })
      } else if (message) {
        if (!otherIssues.includes(message)) otherIssues.push(message)
      }
    }
  }

  const grouped = new Map<string, UnboundBenefitGroup>()
  for (const item of rawUnbound) {
    const label = item.packageName ?? 'Gói du thuyền của chuyến'
    const key = item.offerId ? `offer:${item.offerId}` : `pkg:${label.toLowerCase()}`
    const existing = grouped.get(key)
    if (existing) {
      if (!existing.items.some(i => (item.benefitId && i.benefitId === item.benefitId) || i.message === item.message)) {
        existing.items.push(item)
      }
      if (item.ambiguous) {
        existing.ambiguous = true
        existing.offerId = null
      }
    } else {
      grouped.set(key, {
        key,
        packageName: label,
        offerId: item.offerId,
        ambiguous: item.ambiguous,
        items: [item],
      })
    }
  }

  return {
    unboundGroups: [...grouped.values()],
    otherIssues,
  }
}

export function buildAsmPackageLink(cruiseId: string, offerId?: string | null): string {
  const base = `/asm/preparation/${encodeURIComponent(cruiseId)}/packages`
  return offerId ? `${base}&offerId=${encodeURIComponent(offerId)}` : base
}

export function staffingHrBeforeShip(request: Pick<StaffingRequest, 'workflowVersion'>): boolean {
  return request.workflowVersion === 'V2' && 'hrBeforeShip' in request && request.hrBeforeShip === true
}
export function staffingWorkflowTeams(request: Pick<StaffingRequest, 'workflowVersion'>): readonly string[] {
  if (request.workflowVersion === 'V3') return ['Quản lý hoạt động và dịch vụ', 'Tài chính', 'Quản lý tàu', 'Quản lý lịch trình', 'Quản lý vận hành']
  const hr = 'Quản lý nhân sự', ship = 'Quản lý tàu'
  return ['Quản lý hoạt động và dịch vụ', ...(staffingHrBeforeShip(request) ? [hr, ship] : [ship, hr]), 'Quản lý lịch trình', 'Quản lý vận hành']
}
