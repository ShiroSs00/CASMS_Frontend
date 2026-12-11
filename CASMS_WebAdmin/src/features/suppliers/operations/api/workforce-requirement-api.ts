import { ApiError, apiRequest } from '@/shared/api/client'

export type RequirementStatus = 'ACTIVE' | 'ESTIMATE' | 'DRAFT' | 'APPROVED' | 'RETIRED'

export type WorkforceRequirement = {
  requirementId: string
  requirementCode: string
  revision: number
  predecessorId?: string | null
  businessVersion?: number
  effectiveStatus?: string
  shipTypeId: string | null
  shipId: string | null
  trafficScope: string
  maxServicePassengers: number
  minCrew: number
  minHousekeeping: number
  minimumRoleCounts: Record<string, number>
  credentialRequirements: Record<string, unknown>
  evidence: string
  effectiveFrom: string
  effectiveTo: string | null
  status: RequirementStatus | string
  activatedBy?: string | null
  activatedAt?: string | null
  approvedBy: string | null
  approvedAt: string | null
  planningReady?: boolean
  operationalReady?: boolean
  dataOrigin?: string | null
  canEdit: boolean
  canApprove: boolean
  blockers: string[]
}

export const WORKFORCE_REQUIREMENT_BLOCKER_LABELS: Readonly<Record<string, string>> = {
  WORKFORCE_REQUIREMENT_DUPLICATE: 'Mã định biên đã tồn tại. Nhập mã khác cho phiên bản mới.',
  WORKFORCE_REQUIREMENT_REVISION_STALE: 'Định biên đã thay đổi. Tải lại dữ liệu trước khi lưu.',
  WORKFORCE_REQUIREMENT_IMMUTABLE: 'Phiên bản đã khóa. Tạo phiên bản định biên mới để cập nhật.',
  WORKFORCE_REQUIREMENT_RETIRED: 'Định biên đã ngừng áp dụng.',
  WORKFORCE_REQUIREMENT_SUCCESSOR_SOURCE_INVALID: 'Chỉ tạo phiên bản mới từ định biên đã xác nhận áp dụng.',
  WORKFORCE_REQUIREMENT_NUMBERS_INVALID: 'Nhập sức chứa và số nhân lực tối thiểu lớn hơn 0.',
  WORKFORCE_REQUIREMENT_TARGET_REQUIRED: 'Chưa chọn tàu hoặc loại tàu áp dụng.',
  WORKFORCE_REQUIREMENT_EVIDENCE_REQUIRED: 'Chưa bổ sung căn cứ xây dựng định biên.',
  WORKFORCE_REQUIREMENT_ROLES_REQUIRED: 'Chưa xác định đủ vị trí nhân sự tối thiểu.',
  WORKFORCE_REQUIREMENT_DATES_INVALID: 'Thời gian hiệu lực chưa hợp lệ.',
  WORKFORCE_REQUIREMENT_SHIP_NOT_FOUND: 'Tàu áp dụng không còn tồn tại trong danh mục.',
  WORKFORCE_REQUIREMENT_SHIP_TYPE_NOT_FOUND: 'Loại tàu áp dụng không còn tồn tại trong danh mục.',
  WORKFORCE_REQUIREMENT_SCOPE_OVERLAP: 'Trùng phạm vi và thời gian hiệu lực với định biên đã phê duyệt khác.',
  WORKFORCE_REQUIREMENT_ALREADY_APPROVED: 'Định biên này đã được phê duyệt trước đó.',
}

export function workforceRequirementBlockerLabel(code: string): string {
  const trimmed = code.trim()
  if (WORKFORCE_REQUIREMENT_BLOCKER_LABELS[trimmed]) return WORKFORCE_REQUIREMENT_BLOCKER_LABELS[trimmed]
  if (/^[A-Z0-9_]+$/.test(trimmed)) return 'Định biên chưa đủ điều kiện áp dụng. Tải lại chi tiết để đối chiếu.'
  return trimmed
}

export type WorkforceRequirementInput = {
  requirementCode: string
  shipTypeId?: string | null
  shipId?: string | null
  trafficScope: string
  maxServicePassengers: number
  minCrew: number
  minHousekeeping: number
  minimumRoleCounts: Record<string, number>
  credentialRequirements?: Record<string, unknown>
  evidence: string
  effectiveFrom: string
  effectiveTo?: string | null
  expectedRevision?: number | null
  intent?: 'SAVE_DRAFT' | 'SAVE_AND_APPLY'
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isNonNegInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

export function decodeRequirement(raw: unknown): WorkforceRequirement {
  if (!isRecord(raw)
    || typeof raw.requirementId !== 'string' || !raw.requirementId
    || typeof raw.status !== 'string'
    || raw.activatedBy != null && typeof raw.activatedBy !== 'string'
    || raw.activatedAt != null && typeof raw.activatedAt !== 'string'
    || typeof raw.requirementCode !== 'string'
    || !isNonNegInt(raw.revision)
    || !isNonNegInt(raw.maxServicePassengers)
    || !isNonNegInt(raw.minCrew)
    || !isNonNegInt(raw.minHousekeeping)
    || !isRecord(raw.minimumRoleCounts)
    || typeof raw.canEdit !== 'boolean'
    || typeof raw.canApprove !== 'boolean'
    || !Array.isArray(raw.blockers)
    || raw.blockers.some((item) => typeof item !== 'string')) {
    throw new ApiError('Dữ liệu định biên nhân lực từ máy chủ không hợp lệ.', 502)
  }
  return {
    ...(raw as WorkforceRequirement),
    credentialRequirements: isRecord(raw.credentialRequirements) ? raw.credentialRequirements : {},
    canEdit: raw.canEdit,
    canApprove: raw.canApprove,
    blockers: raw.blockers as string[],
  }
}

export const workforceRequirementApi = {
  async list(
    filters?: { shipId?: string; shipTypeId?: string; status?: string },
    signal?: AbortSignal,
  ): Promise<WorkforceRequirement[]> {
    const query: Record<string, string | undefined> = {}
    if (filters?.shipId) query.shipId = filters.shipId
    if (filters?.shipTypeId) query.shipTypeId = filters.shipTypeId
    if (filters?.status) query.status = filters.status
    const raw = await apiRequest<unknown>('/workforce-requirements', { query, signal })
    if (!Array.isArray(raw)) throw new ApiError('Danh sách định biên nhân lực không hợp lệ.', 502)
    return raw.map(decodeRequirement)
  },

  async detail(requirementId: string, signal?: AbortSignal): Promise<WorkforceRequirement> {
    return decodeRequirement(
      await apiRequest<unknown>(`/workforce-requirements/${encodeURIComponent(requirementId)}`, { signal }),
    )
  },

  async create(body: WorkforceRequirementInput): Promise<WorkforceRequirement> {
    return decodeRequirement(await apiRequest<unknown>('/workforce-requirements', { method: 'POST', body }))
  },

  async update(requirementId: string, body: WorkforceRequirementInput): Promise<WorkforceRequirement> {
    return decodeRequirement(
      await apiRequest<unknown>(`/workforce-requirements/${encodeURIComponent(requirementId)}`, {
        method: 'PUT',
        body,
      }),
    )
  },

  async successor(requirementId: string, body: WorkforceRequirementInput): Promise<WorkforceRequirement> {
    return decodeRequirement(await apiRequest<unknown>(`/workforce-requirements/${encodeURIComponent(requirementId)}/successors`, { method: 'POST', body }))
  },

  async approve(requirementId: string, expectedRevision?: number): Promise<WorkforceRequirement> {
    return decodeRequirement(
      await apiRequest<unknown>(`/workforce-requirements/${encodeURIComponent(requirementId)}/approve`, {
        method: 'POST',
        body: expectedRevision != null ? { expectedRevision } : {},
      }),
    )
  },

  async retire(requirementId: string): Promise<WorkforceRequirement> {
    return decodeRequirement(
      await apiRequest<unknown>(`/workforce-requirements/${encodeURIComponent(requirementId)}/retire`, {
        method: 'POST',
      }),
    )
  },
}
