import { ApiError, apiRequest } from '@/shared/api'
import type {
  AssignmentDetail,
  CompanyStaffOption,
  CompanyStaffSelectionInput,
  IndividualSelectionInput,
  ManagersSelectionInput,
  MemberOption,
  OfferingOption,
  PersonOption,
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

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isNullableNonNegativeInt(value: unknown): value is number | null {
  return value === null || isNonNegativeInt(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isNonEmptyString)
}

function isRoleCounts(value: unknown): value is Record<string, number> {
  if (!isRecord(value)) return false
  return Object.entries(value).every(([k, v]) => k.trim().length > 0 && isNonNegativeInt(v))
}

function decodePersonOptions(raw: unknown, label: string): PersonOption[] {
  if (!Array.isArray(raw)) {
    throw new ApiError(`Danh sách ${label} từ máy chủ không đúng định dạng.`, 502)
  }
  return raw.map(item => {
    if (!isRecord(item) || !isNonEmptyString(item.userId) || typeof item.fullName !== 'string') {
      throw new ApiError(`Thông tin ứng viên ${label} không hợp lệ.`, 502)
    }
    return { userId: item.userId, fullName: item.fullName }
  })
}

function decodeCompanyStaffOptions(raw: unknown): CompanyStaffOption[] {
  if (!Array.isArray(raw)) {
    throw new ApiError('Danh sách nhân sự nội bộ khả dụng không đúng định dạng.', 502)
  }
  return raw.map(item => {
    if (!isRecord(item) || !isNonEmptyString(item.userId) || typeof item.fullName !== 'string' || !Array.isArray(item.allowedRoles) || !item.allowedRoles.every(isNonEmptyString)) {
      throw new ApiError('Dữ liệu nhân sự nội bộ khả dụng không hợp lệ.', 502)
    }
    return { userId: item.userId, fullName: item.fullName, allowedRoles: item.allowedRoles }
  })
}

function decodeMembers(raw: unknown): MemberOption[] {
  if (!Array.isArray(raw)) {
    throw new ApiError('Danh sách thành viên đội nhân lực không đúng định dạng.', 502)
  }
  return raw.map(item => {
    if (!isRecord(item) || !isNonEmptyString(item.memberId) || typeof item.fullName !== 'string' || typeof item.selectable !== 'boolean' || !isStringArray(item.blockers)) {
      throw new ApiError('Dữ liệu thành viên đội nhân lực không hợp lệ.', 502)
    }
    return {
      memberId: item.memberId,
      memberCode: isNullableString(item.memberCode ?? null) ? (item.memberCode as string | null ?? null) : null,
      fullName: item.fullName,
      positionCode: isNullableString(item.positionCode ?? null) ? (item.positionCode as string | null ?? null) : null,
      credentialType: isNullableString(item.credentialType ?? null) ? (item.credentialType as string | null ?? null) : null,
      credentialValidUntil: isNullableString(item.credentialValidUntil ?? null) ? (item.credentialValidUntil as string | null ?? null) : null,
      selectable: item.selectable,
      blockers: item.blockers,
    }
  })
}

export function decodeTeam(raw: unknown): TeamOption {
  if (!isRecord(raw)
    || !isNonEmptyString(raw.teamId)
    || !isNonEmptyString(raw.teamCode)
    || !isNonEmptyString(raw.teamName)
    || !isNonEmptyString(raw.teamType)
    || !isNonNegativeInt(raw.revision)
    || !isNonEmptyString(raw.supplierId)
    || typeof raw.supplierName !== 'string'
    || !isNonNegativeInt(raw.plannedHeadcount)
    || !isNonNegativeInt(raw.actualRosterCount)
    || !isRoleCounts(raw.roleCounts)
    || !isNonNegativeInt(raw.minPassengers)
    || !isNonNegativeInt(raw.maxPassengers)
    || !isNullableNonNegativeInt(raw.maxCabins ?? null)
    || !isNonNegativeInt(raw.minTripDays)
    || !isNonNegativeInt(raw.maxTripDays)
    || !isNonNegativeInt(raw.billableDays)
    || !isNonNegativeInt(raw.billableQuantity)
    || typeof raw.selectable !== 'boolean'
    || !isStringArray(raw.blockers)) {
    throw new ApiError('Dữ liệu đội nhân lực từ máy chủ không đầy đủ hoặc không hợp lệ.', 502)
  }
  const operationalReady = typeof raw.operationalReady === 'boolean' ? raw.operationalReady : false
  const planningReady = typeof raw.planningReady === 'boolean' ? raw.planningReady : false
  const dataOrigin = isNonEmptyString(raw.dataOrigin) ? raw.dataOrigin.trim() : 'UNVERIFIED'
  const planningBlockers = isStringArray(raw.planningBlockers) ? raw.planningBlockers : []
  const operationalBlockers = isStringArray(raw.operationalBlockers) ? raw.operationalBlockers : raw.blockers
  return {
    ...(raw as TeamOption),
    members: decodeMembers(raw.members),
    roleCounts: raw.roleCounts,
    blockers: raw.blockers,
    planningReady,
    operationalReady,
    dataOrigin,
    planningBlockers,
    operationalBlockers,
  }
}

function decodeAssignmentItem(raw: unknown): AssignmentDetail {
  if (!isRecord(raw)
    || !isNonEmptyString(raw.assignmentId)
    || !isNonEmptyString(raw.status)
    || !Array.isArray(raw.memberIds)
    || !raw.memberIds.every(isNonEmptyString)) {
    throw new ApiError('Dữ liệu phân công nhân lực từ máy chủ không hợp lệ.', 502)
  }
  return {
    ...(raw as AssignmentDetail),
    memberIds: raw.memberIds,
  }
}

export function decodeRequirement(raw: unknown): ResolvedRequirement | null {
  if (raw === null || raw === undefined) return null
  if (!isRecord(raw)
    || !isNonEmptyString(raw.requirementId)
    || !isNonEmptyString(raw.requirementCode)
    || !isNonNegativeInt(raw.revision)
    || !isNonNegativeInt(raw.maxServicePassengers)
    || !isNonNegativeInt(raw.minCrew)
    || !isNonNegativeInt(raw.minHousekeeping)
    || !isRoleCounts(raw.minimumRoleCounts)
    || !isRecord(raw.credentialRequirements)) {
    throw new ApiError('Dữ liệu định biên nhân lực từ máy chủ không đúng định dạng.', 502)
  }
  return {
    requirementId: raw.requirementId,
    requirementCode: raw.requirementCode,
    businessVersion: isNonNegativeInt(raw.businessVersion) && raw.businessVersion > 0 ? raw.businessVersion : null,
    predecessorId: isNonEmptyString(raw.predecessorId) ? raw.predecessorId : null,
    revision: raw.revision,
    shipId: typeof raw.shipId === 'string' ? raw.shipId : null,
    shipTypeId: typeof raw.shipTypeId === 'string' ? raw.shipTypeId : null,
    trafficScope: typeof raw.trafficScope === 'string' ? raw.trafficScope : null,
    maxServicePassengers: raw.maxServicePassengers,
    minCrew: raw.minCrew,
    minHousekeeping: raw.minHousekeeping,
    minimumRoleCounts: raw.minimumRoleCounts,
    credentialRequirements: raw.credentialRequirements,
    evidence: typeof raw.evidence === 'string' ? raw.evidence : null,
    planningReady: typeof raw.planningReady === 'boolean' ? raw.planningReady : false,
    operationalReady: typeof raw.operationalReady === 'boolean' ? raw.operationalReady : false,
    dataOrigin: isNonEmptyString(raw.dataOrigin) ? raw.dataOrigin.trim() : 'UNVERIFIED',
  }
}

export function decodeOptions(raw: unknown): WorkforceOptions {
  if (!isRecord(raw)
    || !isRecord(raw.managers)
    || !Array.isArray(raw.offerings)
    || !Array.isArray(raw.teams)
    || !isStringArray(raw.requirementBlockers)) {
    throw new ApiError('Chưa đọc được danh sách tùy chọn nhân lực thuê ngoài và người phụ trách.', 502)
  }
  return {
    managers: {
      finance: decodePersonOptions(raw.managers.finance, 'Tài chính'),
      ship: decodePersonOptions(raw.managers.ship, 'Quản lý tàu'),
      operations: decodePersonOptions(raw.managers.operations, 'Quản lý vận hành'),
    },
    companyStaff: decodeCompanyStaffOptions(raw.companyStaff),
    offerings: raw.offerings.map(item => {
      if (!isRecord(item) || !isNonEmptyString(item.offeringId) || !isNonEmptyString(item.supplierId)) {
        throw new ApiError('Dữ liệu gói nhân lực cá nhân không hợp lệ.', 502)
      }
      return {
        ...(item as OfferingOption),
        members: decodeMembers(item.members),
      }
    }),
    teams: raw.teams.map(decodeTeam),
    requirement: decodeRequirement(raw.requirement),
    requirementBlockers: raw.requirementBlockers,
  }
}

export function decodeSummary(raw: unknown): WorkforceSummary {
  if (!isRecord(raw)
    || !Array.isArray(raw.assignments)
    || !isRecord(raw.managers)
    || !Array.isArray(raw.companyStaff)
    || !isStringArray(raw.blockers)) {
    throw new ApiError('Chưa xác minh được tổng hợp nhân lực và điều kiện sẵn sàng của chuyến.', 502)
  }
  if (!isNullableString(raw.managers.financeOfficerId ?? null)
    || !isNullableString(raw.managers.shipManagerId ?? null)
    || !isNullableString(raw.managers.operationsManagerId ?? null)) {
    throw new ApiError('Dữ liệu người phụ trách chuyến không hợp lệ.', 502)
  }
  const companyStaff = raw.companyStaff.map(item => {
    if (!isRecord(item) || !isNonEmptyString(item.userId) || !isNonEmptyString(item.roleInCruise)) {
      throw new ApiError('Dữ liệu nhân sự nội bộ đã gán không hợp lệ.', 502)
    }
    return { userId: item.userId, roleInCruise: item.roleInCruise }
  })
  const canEditManagers = typeof raw.canEditManagers === 'boolean' ? raw.canEditManagers : null
  const managerEditBlockers = Array.isArray(raw.managerEditBlockers)
    ? raw.managerEditBlockers.filter(isNonEmptyString)
    : []
  return {
    assignments: raw.assignments.map(decodeAssignmentItem),
    managers: {
      financeOfficerId: (raw.managers.financeOfficerId as string | null) ?? null,
      shipManagerId: (raw.managers.shipManagerId as string | null) ?? null,
      operationsManagerId: (raw.managers.operationsManagerId as string | null) ?? null,
    },
    companyStaff,
    blockers: raw.blockers,
    readinessStage: raw.readinessStage === 'PREPARATION' || raw.readinessStage === 'OPERATIONAL' ? raw.readinessStage : null,
    requirement: decodeRequirement(raw.requirement),
    canEditManagers,
    managerEditBlockers,
  }
}

function decodeAssignment(raw: unknown): WorkforceAssignmentResult {
  if (!isRecord(raw)
    || !isNonEmptyString(raw.assignmentId)
    || !Array.isArray(raw.memberIds)
    || !raw.memberIds.every(isNonEmptyString)
    || (raw.offeringId != null && !isNonEmptyString(raw.offeringId))
    || (raw.duty != null && !isNonEmptyString(raw.duty))
    || (raw.teamId != null && !isNonEmptyString(raw.teamId))
    || (raw.teamRevision != null && !isNonNegativeInt(raw.teamRevision))) {
    throw new ApiError('Chưa xác nhận được phân công đội nhân lực vừa lưu.', 502)
  }
  return {
    ...(raw as WorkforceAssignmentResult),
    memberIds: raw.memberIds,
  }
}

export type WorkforceOptionsParams = {
  signal?: AbortSignal
  includePlanning?: boolean
}

export const supplierWorkforceApi = {
  options: (
    cruiseId: string,
    signalOrParams?: AbortSignal | WorkforceOptionsParams,
    extraParams?: { includePlanning?: boolean },
  ) => {
    const isSignal = signalOrParams != null && typeof (signalOrParams as AbortSignal).aborted === 'boolean'
    const signal = isSignal
      ? (signalOrParams as AbortSignal)
      : (signalOrParams as WorkforceOptionsParams | undefined)?.signal
    const includePlanning = isSignal
      ? Boolean(extraParams?.includePlanning)
      : Boolean((signalOrParams as WorkforceOptionsParams | undefined)?.includePlanning)
    return apiRequest<unknown>(`${basePath(cruiseId)}/options`, {
      signal,
      ...(includePlanning ? { query: { includePlanning: true } } : {}),
    }).then(decodeOptions)
  },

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
        ...(input.allowPlanningEstimate === true ? { allowPlanningEstimate: true } : {}),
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
    }).then(decodeSummary),

  removeCompanyStaff: (cruiseId: string, userId: string) =>
    apiRequest<void>(`${basePath(cruiseId)}/company-staff/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
}
