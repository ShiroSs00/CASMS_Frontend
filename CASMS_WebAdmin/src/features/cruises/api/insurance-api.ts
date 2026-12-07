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

export type OptionalInsuranceAddon = {
  selectionId: string
  cruiseId: string
  supplierId: string
  planCode: string
  premiumPerPersonDayVnd: string | number
  sumInsuredVnd: string | number
  validFrom: string
  validTo: string
  policyReference: string
  coverageTerms: string
  exclusions: string
  status: string
}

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

export async function listOptionalInsuranceAddons(
  cruiseId: string,
  signal?: AbortSignal,
): Promise<OptionalInsuranceAddon[]> {
  if (!isValidUuid(cruiseId)) {
    throw new ApiError('Mã chuyến khởi hành không hợp lệ.', 400, 'INVALID_CRUISE_ID')
  }
  const raw = await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/insurance/optional-addons`, { signal })
  if (!Array.isArray(raw)) {
    throw new ApiError('Danh sách gói bảo hiểm tùy chọn không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return raw as OptionalInsuranceAddon[]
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
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof (raw as Record<string, unknown>).selectionId !== 'string') {
    throw new ApiError('Chưa xác nhận được gói bảo hiểm tùy chọn mới.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return raw as OptionalInsuranceAddon
}
