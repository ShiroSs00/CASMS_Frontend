import { apiRequest } from '@/shared/api'
import {
  decodeWorkforceAssignment,
  decodeWorkforceOptions,
  decodeWorkforceSummary,
  type WorkforceAssignmentResult,
  type WorkforceDuty,
  type WorkforceOptions,
  type WorkforceSummary,
} from '../model/supplier-workforce'

const basePath = (cruiseId: string) => `/cruise-plans/${encodeURIComponent(cruiseId)}/supplier-workforce`

export type SaveManagersInput = {
  financeOfficerId: string
  shipManagerId: string
  operationsManagerId: string
}

export type AddWorkforceAssignmentInput = {
  offeringId: string
  duty: WorkforceDuty
  memberIds: string[]
}

export type AddCompanyStaffInput = {
  userId: string
  roleInCruise: string
}

export const supplierWorkforceApi = {
  options: (cruiseId: string, signal?: AbortSignal): Promise<WorkforceOptions> =>
    apiRequest<unknown>(`${basePath(cruiseId)}/options`, { signal }).then(decodeWorkforceOptions),

  summary: (cruiseId: string, signal?: AbortSignal): Promise<WorkforceSummary> =>
    apiRequest<unknown>(basePath(cruiseId), { signal }).then(decodeWorkforceSummary),

  updateManagers: (cruiseId: string, body: SaveManagersInput): Promise<WorkforceSummary> =>
    apiRequest<unknown>(`${basePath(cruiseId)}/managers`, { method: 'PUT', body }).then(decodeWorkforceSummary),

  addAssignment: (cruiseId: string, body: AddWorkforceAssignmentInput): Promise<WorkforceAssignmentResult> =>
    apiRequest<unknown>(basePath(cruiseId), { method: 'POST', body }).then(decodeWorkforceAssignment),

  removeAssignment: (cruiseId: string, assignmentId: string): Promise<void> =>
    apiRequest<void>(`${basePath(cruiseId)}/${encodeURIComponent(assignmentId)}`, { method: 'DELETE' }),

  addCompanyStaff: (cruiseId: string, body: AddCompanyStaffInput): Promise<unknown> =>
    apiRequest<unknown>(`${basePath(cruiseId)}/company-staff`, { method: 'POST', body }),

  removeCompanyStaff: (cruiseId: string, userId: string): Promise<void> =>
    apiRequest<void>(`${basePath(cruiseId)}/company-staff/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
}
