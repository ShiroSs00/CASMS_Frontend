import { ApiError, apiRequest } from '@/shared/api'
import {
  isValidFingerprint,
  isValidUuid,
  validateInsuranceDraft,
  type InsuranceConfirmInput,
  type InsuranceView,
  type OptionalInsuranceAddonView,
} from '../model/insurance-contract'

import {
  decodeEligibleInsuranceSuppliers,
  type InsuranceSupplierOption,
} from '../model/finance-insurance-workflow'

const basePath = (cruiseId: string) => `/cruise-plans/${encodeURIComponent(cruiseId)}/insurance`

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

function decodeOptionalAddon(raw: unknown): OptionalInsuranceAddonView {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('Dữ liệu gói bảo hiểm tùy chọn trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  const r = raw as Record<string, unknown>
  if (
    !isValidUuid(r.selectionId)
    || !isValidUuid(r.cruiseId)
    || !isValidUuid(r.supplierId)
    || typeof r.planCode !== 'string'
    || !r.planCode.trim()
    || typeof r.status !== 'string'
    || (typeof r.premiumPerPersonDayVnd !== 'number' && typeof r.premiumPerPersonDayVnd !== 'string')
    || (typeof r.sumInsuredVnd !== 'number' && typeof r.sumInsuredVnd !== 'string')
  ) {
    throw new ApiError('Dữ liệu gói bảo hiểm tùy chọn trả về thiếu định danh hoặc giá trị hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return {
    selectionId: r.selectionId,
    cruiseId: r.cruiseId,
    supplierId: r.supplierId,
    planCode: r.planCode,
    premiumPerPersonDayVnd: r.premiumPerPersonDayVnd,
    sumInsuredVnd: r.sumInsuredVnd,
    validFrom: typeof r.validFrom === 'string' ? r.validFrom : '',
    validTo: typeof r.validTo === 'string' ? r.validTo : '',
    policyReference: typeof r.policyReference === 'string' ? r.policyReference : '',
    coverageTerms: typeof r.coverageTerms === 'string' ? r.coverageTerms : '',
    exclusions: typeof r.exclusions === 'string' ? r.exclusions : '',
    status: r.status,
  }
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
  const optionalAddons = Array.isArray(row.optionalAddons)
    ? row.optionalAddons.map(decodeOptionalAddon)
    : undefined
  return {
    programFingerprint: row.programFingerprint,
    selectionId: row.selectionId,
    current: row.current,
    revision: row.revision,
    ...(optionalAddons ? { optionalAddons } : {}),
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

export type OptionalInsuranceAddon = OptionalInsuranceAddonView

export type OptionalInsuranceAddonInput = {
  supplierId: string
  planCode: string
  premiumPerPersonDayVnd: string
  sumInsuredVnd: string
  validFrom: string
  validTo: string
  policyReference: string
  coverageTerms: string
  exclusions: string
}

export async function createOptionalInsuranceAddon(
  cruiseId: string,
  input: OptionalInsuranceAddonInput,
): Promise<OptionalInsuranceAddon> {
  if (!isValidUuid(cruiseId)) {
    throw new ApiError('Mã chuyến khởi hành không hợp lệ.', 400, 'INVALID_CRUISE_ID')
  }
  const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/optional-addons`, {
    method: 'POST',
    body: {
      supplierId: input.supplierId,
      planCode: input.planCode.trim(),
      premiumPerPersonDayVnd: input.premiumPerPersonDayVnd.trim(),
      sumInsuredVnd: input.sumInsuredVnd.trim(),
      validFrom: input.validFrom,
      validTo: input.validTo,
      policyReference: input.policyReference.trim(),
      coverageTerms: input.coverageTerms.trim(),
      exclusions: input.exclusions,
    },
  })
  return decodeOptionalAddon(raw)
}
