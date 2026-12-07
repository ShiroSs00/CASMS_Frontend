import { ApiError, apiRequest } from '@/shared/api/client'

export type RequirementStatus = 'ESTIMATE' | 'DRAFT' | 'APPROVED' | 'RETIRED'

export type WorkforceRequirement = {
  requirementId: string
  requirementCode: string
  revision: number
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
  approvedBy: string | null
  approvedAt: string | null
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
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isNonNegInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

function decodeRequirement(raw: unknown): WorkforceRequirement {
  if (!isRecord(raw)
    || typeof raw.requirementId !== 'string' || !raw.requirementId
    || typeof raw.requirementCode !== 'string'
    || !isNonNegInt(raw.revision)
    || !isNonNegInt(raw.maxServicePassengers)
    || !isNonNegInt(raw.minCrew)
    || !isNonNegInt(raw.minHousekeeping)
    || !isRecord(raw.minimumRoleCounts)) {
    throw new ApiError('Dữ liệu định biên nhân lực từ máy chủ không hợp lệ.', 502)
  }
  return {
    ...(raw as WorkforceRequirement),
    credentialRequirements: isRecord(raw.credentialRequirements) ? raw.credentialRequirements : {},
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
