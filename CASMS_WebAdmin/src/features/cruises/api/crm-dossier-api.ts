import { decodeInsuranceView } from './insurance-api'
import { ApiError, apiRequest } from '@/shared/api'
import type { Decimal } from './crm-v3-api'

export type InsuranceAddon = {
  selectionId: string
  cruiseId: string
  supplierId: string
  planCode: string
  premiumPerPersonDayVnd: Decimal
  sumInsuredVnd: Decimal
  validFrom: string
  validTo: string
  policyReference: string
  coverageTerms: string
  exclusions: string
  status: string
  revision: number
}

export type InsuranceEvidence = {
  detailComplete: boolean
  programFingerprint: string
  selectionId: string | null
  current: boolean
  revision: number
  supplierId: string | null
  supplierName: string | null
  planCode: string | null
  riskLevel: string | null
  assessmentNote: string | null
  premiumPerPersonDayVnd: Decimal | null
  sumInsuredVnd: Decimal | null
  validFrom: string | null
  validTo: string | null
  policyReference: string | null
  coverageTerms: string | null
  exclusions: string | null
  status: string | null
  optionalAddons: InsuranceAddon[]
}

export type ServiceLocationActualPlacement = {
  deckId: string | null
  deckName: string | null
  areaId: string | null
  areaName: string | null
  terminalId: string | null
  terminalName: string | null
  valid: boolean
}

export type ServiceLocationItem = {
  serviceId: string
  serviceName: string
  deckName: string | null
  status: string
  note: string | null
  reviewNote: string | null
  revision: number
  actualPlacement: ServiceLocationActualPlacement | null
  proposedDeckId: string | null
}

export type ServiceLocationEvidence = {
  canPropose: boolean
  canReview: boolean
  requests: ServiceLocationItem[]
  shipAssigned: boolean
  shipId: string | null
  deckBlocker: string | null
  assignmentRequestId: string | null
  assignmentBlocker: string | null
}

export type SelectedMenuItemEvidence = {
  selectionId: string
  supplyAssignmentId: string
  scheduleId: string
  serviceId: string
  supplierId: string
  supplierName: string | null
  offeringId: string
  menuId: string
  menuCode: string | null
  menuVersionSnapshot: number
  menuItemId: string
  productId: string
  productCode: string | null
  itemCode: string | null
  displayName: string | null
  portionDescription: string | null
  unitCode: string | null
  unitCostSnapshotVnd: Decimal | null
  proposedSaleAmountVnd: Decimal | null
  proposedSaleReason: string | null
  plannedQuantity: number | null
  stockLimit: number | null
  taxCode: string | null
  taxIncluded: boolean
  revision: number
  status: string
  areaId: string | null
  terminalId: string | null
}

export type CruiseStaffMember = {
  userId: string
  username?: string | null
  fullName?: string | null
  roleInCruise?: string | null
  role?: string | null
  status?: string | null
}

export type StaffingResourceHealth = {
  requestId?: string
  healthy?: boolean
  status?: string
  issues?: Array<{ code?: string; message?: string; severity?: string }>
  blockers?: string[]
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

export const crmDossierApi = {
  async insurance(cruiseId: string, signal?: AbortSignal): Promise<InsuranceEvidence> {
    const raw = await apiRequest<InsuranceEvidence>(
      `/cruise-plans/${encodeURIComponent(cruiseId)}/insurance`,
      { signal },
    )
    if (!isRecord(raw) || typeof raw.current !== 'boolean' || typeof raw.revision !== 'number') {
      throw new ApiError('Chưa xác minh được dữ liệu bảo hiểm của chuyến.', 502)
    }
    const decoded = decodeInsuranceView(raw)
    return { ...raw, detailComplete: decoded.detailComplete, planCode: decoded.planCode, optionalAddons: Array.isArray(raw.optionalAddons) ? raw.optionalAddons : [] }
  },

  async serviceLocations(cruiseId: string, signal?: AbortSignal): Promise<ServiceLocationEvidence> {
    const raw = await apiRequest<ServiceLocationEvidence>(
      `/cruise/${encodeURIComponent(cruiseId)}/service-locations`,
      { signal },
    )
    if (!isRecord(raw) || !Array.isArray(raw.requests)) {
      throw new ApiError('Chưa xác minh được dữ liệu vị trí phục vụ và POS.', 502)
    }
    return raw
  },

  async menus(cruiseId: string, signal?: AbortSignal): Promise<SelectedMenuItemEvidence[]> {
    const raw = await apiRequest<SelectedMenuItemEvidence[]>(
      `/cruise-plans/${encodeURIComponent(cruiseId)}/service-supply/menus`,
      { signal },
    )
    if (!Array.isArray(raw)) {
      throw new ApiError('Chưa xác minh được danh sách thực đơn và giá bán V3.', 502)
    }
    return raw
  },

  async staff(cruiseId: string, signal?: AbortSignal): Promise<CruiseStaffMember[]> {
    const raw = await apiRequest<CruiseStaffMember[]>(
      `/cruise/${encodeURIComponent(cruiseId)}/staff`,
      { signal },
    )
    if (!Array.isArray(raw)) {
      throw new ApiError('Chưa xác minh được danh sách nhân sự của chuyến.', 502)
    }
    return raw
  },

  async resourceHealth(requestId: string, signal?: AbortSignal): Promise<StaffingResourceHealth> {
    const raw = await apiRequest<StaffingResourceHealth>(
      `/cruises/staffing-requests/${encodeURIComponent(requestId)}/resource-health`,
      { signal },
    )
    if (!isRecord(raw)) {
      throw new ApiError('Chưa xác minh được tình trạng nguồn lực của yêu cầu chuẩn bị.', 502)
    }
    return raw
  },
}
