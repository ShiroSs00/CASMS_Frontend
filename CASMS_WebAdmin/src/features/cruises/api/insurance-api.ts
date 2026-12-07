import { ApiError, apiRequest } from '@/shared/api'
import {
  isValidFingerprint,
  isValidUuid,
  validateInsuranceDraft,
  type InsuranceConfirmInput,
  type InsuranceView,
} from '../model/insurance-contract'

import {
  decodeEligibleInsuranceSuppliers,
  type InsuranceSupplierOption,
} from '../model/finance-insurance-workflow'

const basePath = (cruiseId: string) => `/cruise-plans/${encodeURIComponent(cruiseId)}/insurance`

export type OptionalAddonInput = {
  readonly supplierId: string
  readonly planCode: string
  readonly premiumPerPersonDayVnd: string
  readonly sumInsuredVnd: string
  readonly validFrom: string
  readonly validTo: string
  readonly policyReference: string
  readonly coverageTerms: string
  readonly exclusions: string
}

export type OptionalAddonView = {
  readonly selectionId: string
  readonly cruiseId: string
  readonly supplierId: string
  readonly planCode: string
  readonly premiumPerPersonDayVnd: string | number
  readonly sumInsuredVnd: string | number
  readonly validFrom: string
  readonly validTo: string
  readonly policyReference: string
  readonly coverageTerms: string
  readonly exclusions: string
  readonly status: string
}

const isPositiveDecimalValue = (value: unknown): value is string | number => {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return /^\d{1,15}(?:\.\d{1,4})?$/.test(trimmed) && Number(trimmed) > 0
  }
  return false
}

export function decodeOptionalAddonView(value: unknown, expectedCruiseId?: string): OptionalAddonView {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('Dữ liệu gói bảo hiểm bổ sung từ máy chủ không hợp lệ.', 502, 'OPTIONAL_INSURANCE_RESPONSE_INVALID')
  }
  const row = value as Record<string, unknown>
  const validFromMs = typeof row.validFrom === 'string' ? Date.parse(row.validFrom) : Number.NaN
  const validToMs = typeof row.validTo === 'string' ? Date.parse(row.validTo) : Number.NaN
  if (
    !isValidUuid(row.selectionId)
    || !isValidUuid(row.cruiseId)
    || (expectedCruiseId && row.cruiseId !== expectedCruiseId)
    || !isValidUuid(row.supplierId)
    || typeof row.planCode !== 'string' || !row.planCode.trim()
    || !isPositiveDecimalValue(row.premiumPerPersonDayVnd)
    || !isPositiveDecimalValue(row.sumInsuredVnd)
    || !Number.isFinite(validFromMs) || !Number.isFinite(validToMs) || validToMs <= validFromMs
    || typeof row.policyReference !== 'string' || !row.policyReference.trim()
    || typeof row.coverageTerms !== 'string' || !row.coverageTerms.trim()
    || typeof row.exclusions !== 'string'
    || typeof row.status !== 'string' || !row.status.trim()
  ) {
    throw new ApiError('Dữ liệu gói bảo hiểm bổ sung từ máy chủ không hợp lệ hoặc không khớp chuyến.', 502, 'OPTIONAL_INSURANCE_RESPONSE_INVALID')
  }
  return {
    selectionId: row.selectionId,
    cruiseId: row.cruiseId,
    supplierId: row.supplierId,
    planCode: row.planCode,
    premiumPerPersonDayVnd: row.premiumPerPersonDayVnd,
    sumInsuredVnd: row.sumInsuredVnd,
    validFrom: row.validFrom as string,
    validTo: row.validTo as string,
    policyReference: row.policyReference,
    coverageTerms: row.coverageTerms,
    exclusions: row.exclusions,
    status: row.status,
  }
}

export function decodeOptionalAddonList(value: unknown, expectedCruiseId?: string): OptionalAddonView[] {
  if (!Array.isArray(value)) {
    throw new ApiError('Danh sách gói bảo hiểm bổ sung từ máy chủ không đúng định dạng.', 502, 'OPTIONAL_INSURANCE_RESPONSE_INVALID')
  }
  return value.map(item => decodeOptionalAddonView(item, expectedCruiseId))
}

export async function listOptionalInsuranceAddons(
  cruiseId: string,
  signal?: AbortSignal,
): Promise<OptionalAddonView[]> {
  if (!isValidUuid(cruiseId)) {
    throw new ApiError('Mã chuyến khởi hành không hợp lệ.', 400, 'INVALID_CRUISE_ID')
  }
  const raw = await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/insurance/optional-addons`, { signal })
  return decodeOptionalAddonList(raw, cruiseId)
}

/**
 * Single POST /cruise-plans/{cruiseId}/insurance/optional-addons mutation.
 * Never retries automatically, never replaces baseline insurance, and never triggers staffing transition.
 */
export async function createOptionalInsuranceAddon(
  cruiseId: string,
  input: OptionalAddonInput,
): Promise<OptionalAddonView> {
  if (!isValidUuid(cruiseId)) {
    throw new ApiError('Mã chuyến khởi hành không hợp lệ.', 400, 'INVALID_CRUISE_ID')
  }
  const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/optional-addons`, {
    method: 'POST',
    body: {
      supplierId: input.supplierId,
      planCode: input.planCode.trim().toUpperCase(),
      premiumPerPersonDayVnd: input.premiumPerPersonDayVnd.trim(),
      sumInsuredVnd: input.sumInsuredVnd.trim(),
      validFrom: input.validFrom,
      validTo: input.validTo,
      policyReference: input.policyReference.trim(),
      coverageTerms: input.coverageTerms.trim(),
      exclusions: input.exclusions,
    },
  })
  const view = decodeOptionalAddonView(raw, cruiseId)
  if (
    view.supplierId !== input.supplierId
    || view.planCode.trim().toUpperCase() !== input.planCode.trim().toUpperCase()
    || view.policyReference.trim() !== input.policyReference.trim()
  ) {
    throw new ApiError(
      'Phản hồi tạo gói bảo hiểm bổ sung không khớp với thông tin đã gửi.',
      502,
      'OPTIONAL_INSURANCE_RESPONSE_INVALID',
    )
  }
  return view
}

/**
 * Fetches eligible insurance suppliers via GET /suppliers/classifications?capability=INSURANCE.
 * Caller MUST verify SUPPLIER_READ permission before invoking; never call with an unauthorized role.
 */
export async function getEligibleInsuranceSuppliers(
  signal?: AbortSignal,
): Promise<InsuranceSupplierOption[]> {
  const raw = await apiRequest<unknown>('/suppliers/classifications?capability=INSURANCE', { signal })
  return decodeEligibleInsuranceSuppliers(raw)
}

export function decodeInsuranceView(value: unknown): InsuranceView {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('Dữ liệu trạng thái bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  const row = value as Record<string, unknown>
  if (!isValidFingerprint(row.programFingerprint)) {
    throw new ApiError('Dấu vân tay chương trình bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  if (row.selectionId !== null && !isValidUuid(row.selectionId)) {
    throw new ApiError('Mã lựa chọn bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  if (typeof row.current !== 'boolean') {
    throw new ApiError('Trạng thái hiệu lực bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  if (typeof row.revision !== 'number' || !Number.isSafeInteger(row.revision) || row.revision < 0) {
    throw new ApiError('Phiên bản bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return {
    programFingerprint: row.programFingerprint,
    selectionId: row.selectionId,
    current: row.current,
    revision: row.revision,
  }
}

export async function getInsurance(
  cruiseId: string,
  signal?: AbortSignal,
): Promise<InsuranceView> {
  if (!isValidUuid(cruiseId)) {
    throw new ApiError('Mã chuyến khởi hành không hợp lệ.', 400, 'INVALID_CRUISE_ID')
  }
  const raw = await apiRequest<unknown>(basePath(cruiseId), { signal })
  return decodeInsuranceView(raw)
}

/**
 * Single PUT /cruise-plans/{cruiseId}/insurance/baseline mutation.
 * Never retries automatically, never mutates expectedFingerprint/expectedRevision,
 * and never triggers a separate staffing transition (BE promotes PENDING_FINANCE -> PENDING_SHIP_REVIEW atomically).
 */
export async function confirmBaselineInsurance(
  cruiseId: string,
  input: InsuranceConfirmInput,
): Promise<InsuranceView> {
  if (!isValidUuid(cruiseId)) {
    throw new ApiError('Mã chuyến khởi hành không hợp lệ.', 400, 'INVALID_CRUISE_ID')
  }
  const errors = validateInsuranceDraft(input)
  const firstError = Object.values(errors).find(Boolean)
  if (firstError) {
    throw new ApiError(firstError, 422, 'INSURANCE_COVERAGE_INVALID')
  }
  const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/baseline`, {
    method: 'PUT',
    body: {
      expectedFingerprint: input.expectedFingerprint,
      expectedRevision: input.expectedRevision,
      supplierId: input.supplierId,
      riskLevel: input.riskLevel,
      assessmentNote: input.assessmentNote,
      premiumPerPersonDayVnd: input.premiumPerPersonDayVnd.trim(),
      sumInsuredVnd: input.sumInsuredVnd.trim(),
      validFrom: input.validFrom,
      validTo: input.validTo,
      policyReference: input.policyReference,
      coverageTerms: input.coverageTerms,
      exclusions: input.exclusions,
    },
  })
  const view = decodeInsuranceView(raw)
  if (
    !view.selectionId ||
    !view.current ||
    view.programFingerprint !== input.expectedFingerprint ||
    view.revision <= input.expectedRevision
  ) {
    throw new ApiError(
      'Chưa xác nhận được bản ghi bảo hiểm mới từ phản hồi máy chủ.',
      502,
      'INSURANCE_RESPONSE_INVALID',
    )
  }
  return view
}
