import { ApiError, apiRequest } from '@/shared/api/client'

export type TeamStatus = 'ESTIMATE' | 'DRAFT' | 'ACTIVE' | 'RETIRED'
export type TeamPricingUnit = 'TEAM_TRIP' | 'TEAM_DAY' | 'PERSON_TRIP' | 'PERSON_DAY'

export type WorkforceTeamMember = {
  memberId: string
  memberCode: string
  fullName: string
  positionCode: string
  credentialReference: string | null
  credentialValidUntil: string | null
  status: string
}

export type WorkforceTeam = {
  teamId: string
  supplierId: string
  supplierName: string
  teamCode: string
  teamName: string
  teamType: string
  offeringId: string | null
  shipTypeId: string | null
  shipId: string | null
  trafficScope: string
  minPassengers: number
  maxPassengers: number
  maxCabins: number | null
  minTripDays: number
  maxTripDays: number
  plannedHeadcount: number
  actualRosterCount: number
  roleCounts: Record<string, number>
  pricingUnit: TeamPricingUnit | string
  referenceUnitCostVnd: number | string
  offeringUnitCostVnd: number | string | null
  costComponent: string | null
  status: TeamStatus | string
  evidence: string
  sourceUrl: string | null
  revision: number
  members: WorkforceTeamMember[]
}

export type WorkforceTeamInput = {
  teamCode?: string | null
  teamName: string
  teamType: string
  offeringId?: string | null
  shipTypeId?: string | null
  shipId?: string | null
  trafficScope: string
  minPassengers: number
  maxPassengers: number
  maxCabins?: number | null
  minTripDays: number
  maxTripDays: number
  plannedHeadcount: number
  roleCounts: Record<string, number>
  pricingUnit: TeamPricingUnit
  referenceUnitCostVnd: string | number
  costComponent?: string | null
  evidence: string
  sourceUrl?: string | null
  expectedRevision?: number | null
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isNonNegInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

function decodeTeam(raw: unknown): WorkforceTeam {
  if (!isRecord(raw)
    || typeof raw.teamId !== 'string' || !raw.teamId
    || typeof raw.teamName !== 'string'
    || typeof raw.teamType !== 'string'
    || !isNonNegInt(raw.revision)
    || !isNonNegInt(raw.plannedHeadcount)
    || !isNonNegInt(raw.actualRosterCount)
    || !isRecord(raw.roleCounts)
    || !Array.isArray(raw.members)) {
    throw new ApiError('Dữ liệu đội nhân lực từ máy chủ không hợp lệ.', 502)
  }
  return raw as WorkforceTeam
}

const teamPath = (supplierId: string) =>
  `/suppliers/${encodeURIComponent(supplierId)}/workforce-teams`

export const workforceTeamApi = {
  async list(supplierId: string, signal?: AbortSignal): Promise<WorkforceTeam[]> {
    const raw = await apiRequest<unknown>(teamPath(supplierId), { signal })
    if (!Array.isArray(raw)) throw new ApiError('Danh sách đội nhân lực không hợp lệ.', 502)
    return raw.map(decodeTeam)
  },

  async get(supplierId: string, teamId: string, signal?: AbortSignal): Promise<WorkforceTeam> {
    return decodeTeam(await apiRequest<unknown>(`${teamPath(supplierId)}/${encodeURIComponent(teamId)}`, { signal }))
  },

  async create(supplierId: string, body: WorkforceTeamInput): Promise<WorkforceTeam> {
    return decodeTeam(await apiRequest<unknown>(teamPath(supplierId), { method: 'POST', body }))
  },

  async update(supplierId: string, teamId: string, body: WorkforceTeamInput): Promise<WorkforceTeam> {
    return decodeTeam(await apiRequest<unknown>(`${teamPath(supplierId)}/${encodeURIComponent(teamId)}`, { method: 'PUT', body }))
  },

  async replaceMembers(supplierId: string, teamId: string, memberIds: string[], expectedRevision: number): Promise<WorkforceTeam> {
    return decodeTeam(await apiRequest<unknown>(`${teamPath(supplierId)}/${encodeURIComponent(teamId)}/members`, {
      method: 'PUT',
      body: { memberIds, expectedRevision },
    }))
  },

  async activate(supplierId: string, teamId: string, expectedRevision?: number): Promise<WorkforceTeam> {
    return decodeTeam(await apiRequest<unknown>(`${teamPath(supplierId)}/${encodeURIComponent(teamId)}/activate`, {
      method: 'POST',
      body: expectedRevision != null ? { expectedRevision } : {},
    }))
  },

  async retire(supplierId: string, teamId: string): Promise<WorkforceTeam> {
    return decodeTeam(await apiRequest<unknown>(`${teamPath(supplierId)}/${encodeURIComponent(teamId)}/retire`, {
      method: 'POST',
    }))
  },
}
