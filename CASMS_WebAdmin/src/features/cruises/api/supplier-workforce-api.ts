import { ApiError, apiRequest } from '@/shared/api'
import type {
  AssignmentDetail,
  CompanyStaffSelectionInput,
  IndividualSelectionInput,
  ManagersSelectionInput,
  ResolvedRequirement,
  TeamOption,
  TeamSelectionInput,
  WorkforceAssignmentResult,
  WorkforceOptions,
  WorkforceSummary,
} from '../model/supplier-workforce'

const basePath = (cruiseId: string) =>
  `/cruise-plans/${encodeURIComponent(cruiseId)}/supplier-workforce`

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function decodeRequirement(raw: unknown): ResolvedRequirement | null {
  if (raw == null) return null
  if (!isRecord(raw) || typeof raw.requirementId !== 'string' || typeof raw.requirementCode !== 'string') {
    throw new ApiError('Dữ liệu định biên nhân lực từ máy chủ không đúng định dạng.', 502)
  }
  return {
    requirementId: raw.requirementId,
    requirementCode: raw.requirementCode,
    revision: Number(raw.revision ?? 0),
    shipId: typeof raw.shipId === 'string' ? raw.shipId : null,
    shipTypeId: typeof raw.shipTypeId === 'string' ? raw.shipTypeId : null,
    trafficScope: typeof raw.trafficScope === 'string' ? raw.trafficScope : null,
    maxServicePassengers: Number(raw.maxServicePassengers ?? 0),
    minCrew: Number(raw.minCrew ?? 0),
    minHousekeeping: Number(raw.minHousekeeping ?? 0),
    minimumRoleCounts: isRecord(raw.minimumRoleCounts) ? (raw.minimumRoleCounts as Record<string, number>) : {},
    credentialRequirements: isRecord(raw.credentialRequirements) ? raw.credentialRequirements : {},
    evidence: typeof raw.evidence === 'string' ? raw.evidence : null,
  }
}

function decodeOptions(raw: unknown): WorkforceOptions {
  if (!isRecord(raw) || !isRecord(raw.managers)
    || !Array.isArray(raw.managers.finance)
    || !Array.isArray(raw.managers.ship)
    || !Array.isArray(raw.managers.operations)
    || !Array.isArray(raw.companyStaff)
    || !Array.isArray(raw.offerings)
    || !Array.isArray(raw.teams)) {
    throw new ApiError('Chưa đọc được danh sách tùy chọn nhân lực thuê ngoài và người phụ trách.', 502)
  }
  return {
    managers: {
      finance: raw.managers.finance as WorkforceOptions['managers']['finance'],
      ship: raw.managers.ship as WorkforceOptions['managers']['ship'],
      operations: raw.managers.operations as WorkforceOptions['managers']['operations'],
    },
    companyStaff: raw.companyStaff as WorkforceOptions['companyStaff'],
    offerings: raw.offerings as WorkforceOptions['offerings'],
    teams: (raw.teams as TeamOption[]).map(team => ({
      ...team,
      roleCounts: isRecord(team.roleCounts) ? team.roleCounts : {},
      members: Array.isArray(team.members) ? team.members : [],
      blockers: Array.isArray(team.blockers) ? team.blockers : [],
    })),
    requirement: decodeRequirement(raw.requirement),
    requirementBlockers: Array.isArray(raw.requirementBlockers)
      ? raw.requirementBlockers.filter((item): item is string => typeof item === 'string')
      : [],
  }
}

function decodeSummary(raw: unknown): WorkforceSummary {
  if (!isRecord(raw)
    || !Array.isArray(raw.assignments)
    || !isRecord(raw.managers)
    || !Array.isArray(raw.companyStaff)
    || !Array.isArray(raw.blockers)) {
    throw new ApiError('Chưa xác minh được tổng hợp nhân lực và điều kiện sẵn sàng của chuyến.', 502)
  }
  return {
    assignments: (raw.assignments as AssignmentDetail[]).map(item => ({
      ...item,
      memberIds: Array.isArray(item.memberIds) ? item.memberIds : [],
    })),
    managers: {
      financeOfficerId: typeof raw.managers.financeOfficerId === 'string' ? raw.managers.financeOfficerId : null,
      shipManagerId: typeof raw.managers.shipManagerId === 'string' ? raw.managers.shipManagerId : null,
      operationsManagerId: typeof raw.managers.operationsManagerId === 'string' ? raw.managers.operationsManagerId : null,
    },
    companyStaff: raw.companyStaff as WorkforceSummary['companyStaff'],
    blockers: raw.blockers.filter((item): item is string => typeof item === 'string'),
    requirement: decodeRequirement(raw.requirement),
  }
}

function decodeAssignment(raw: unknown): WorkforceAssignmentResult {
  if (!isRecord(raw) || typeof raw.assignmentId !== 'string' || !raw.assignmentId) {
    throw new ApiError('Chưa xác nhận được phân công đội nhân lực vừa lưu.', 502)
  }
  return {
    ...(raw as WorkforceAssignmentResult),
    memberIds: Array.isArray(raw.memberIds) ? raw.memberIds : [],
  }
}

export const supplierWorkforceApi = {
  options: (cruiseId: string, signal?: AbortSignal) =>
    apiRequest<unknown>(`${basePath(cruiseId)}/options`, { signal }).then(decodeOptions),

  summary: (cruiseId: string, signal?: AbortSignal) =>
    apiRequest<unknown>(basePath(cruiseId), { signal }).then(decodeSummary),

  updateManagers: (cruiseId: string, input: ManagersSelectionInput) =>
    apiRequest<unknown>(`${basePath(cruiseId)}/managers`, {
      method: 'PUT',
      body: {
        financeOfficerId: input.financeOfficerId,
        shipManagerId: input.shipManagerId,
        operationsManagerId: input.operationsManagerId,
      },
    }).then(decodeSummary),

  selectTeam: (cruiseId: string, input: TeamSelectionInput) =>
    apiRequest<unknown>(basePath(cruiseId), {
      method: 'POST',
      body: {
        teamId: input.teamId,
        expectedTeamRevision: input.expectedTeamRevision,
      },
    }).then(decodeAssignment),

  selectIndividual: (cruiseId: string, input: IndividualSelectionInput) =>
    apiRequest<unknown>(basePath(cruiseId), {
      method: 'POST',
      body: {
        offeringId: input.offeringId,
        duty: input.duty,
        memberIds: input.memberIds,
      },
    }).then(decodeAssignment),

  cancelAssignment: (cruiseId: string, assignmentId: string) =>
    apiRequest<void>(`${basePath(cruiseId)}/${encodeURIComponent(assignmentId)}`, {
      method: 'DELETE',
    }),

  selectCompanyStaff: (cruiseId: string, input: CompanyStaffSelectionInput) =>
    apiRequest<unknown>(`${basePath(cruiseId)}/company-staff`, {
      method: 'POST',
      body: {
        userId: input.userId,
        roleInCruise: input.roleInCruise,
      },
    }),

  removeCompanyStaff: (cruiseId: string, userId: string) =>
    apiRequest<void>(`${basePath(cruiseId)}/company-staff/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
}
