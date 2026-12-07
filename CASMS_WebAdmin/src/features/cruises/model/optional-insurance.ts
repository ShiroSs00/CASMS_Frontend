import { ApiError } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import type { OptionalAddonInput, OptionalAddonView } from '../api/insurance-api'
import { compareDecimal, readDecimalInput } from './crm-v3-economics'
import { localDateTimeToVnOffset } from './finance-insurance-workflow'
import { isValidUuid } from './insurance-contract'

export type OptionalAddonDraft = {
  supplierId: string
  planCode: string
  premiumPerPersonDayVnd: string
  sumInsuredVnd: string
  /** Local 24-hour datetime input (YYYY-MM-DDTHH:mm) in Asia/Ho_Chi_Minh (+07:00). */
  validFromLocal: string
  validToLocal: string
  policyReference: string
  coverageTerms: string
  exclusions: string
}

export type OptionalAddonValidationErrors = Partial<Record<
  'supplierId' | 'planCode' | 'premiumPerPersonDayVnd' | 'sumInsuredVnd' | 'validFrom' | 'validTo' | 'policyReference' | 'coverageTerms' | 'exclusions',
  string
>>

export function emptyOptionalAddonDraft(): OptionalAddonDraft {
  return {
    supplierId: '',
    planCode: '',
    premiumPerPersonDayVnd: '',
    sumInsuredVnd: '',
    validFromLocal: '',
    validToLocal: '',
    policyReference: '',
    coverageTerms: '',
    exclusions: '',
  }
}

export function validateOptionalAddonDraft(
  draft: OptionalAddonDraft,
  eligibleSupplierIds?: ReadonlySet<string>,
): OptionalAddonValidationErrors {
  const errors: OptionalAddonValidationErrors = {}

  if (!isValidUuid(draft.supplierId)) {
    errors.supplierId = 'Chọn nhà cung cấp bảo hiểm hợp lệ.'
  } else if (eligibleSupplierIds && !eligibleSupplierIds.has(draft.supplierId)) {
    errors.supplierId = 'Nhà cung cấp đã chọn không nằm trong danh sách bảo hiểm đủ điều kiện.'
  }

  const code = draft.planCode.trim()
  if (!code) {
    errors.planCode = 'Nhập mã gói bảo hiểm bổ sung.'
  } else if (code.length > 100) {
    errors.planCode = 'Mã gói bảo hiểm tối đa 100 ký tự.'
  }

  const premium = readDecimalInput(draft.premiumPerPersonDayVnd, 15, 4)
  if (!premium || compareDecimal(premium, '0') !== 1) {
    errors.premiumPerPersonDayVnd = 'Phí bảo hiểm bổ sung mỗi khách/ngày phải lớn hơn 0 VND (tối đa 15 chữ số nguyên và 4 chữ số thập phân).'
  }

  const sumInsured = readDecimalInput(draft.sumInsuredVnd, 15, 4)
  if (!sumInsured || compareDecimal(sumInsured, '0') !== 1) {
    errors.sumInsuredVnd = 'Mức bảo hiểm phải lớn hơn 0 VND (tối đa 15 chữ số nguyên và 4 chữ số thập phân).'
  }

  const validFromIso = localDateTimeToVnOffset(draft.validFromLocal)
  const validToIso = localDateTimeToVnOffset(draft.validToLocal)
  const fromMs = validFromIso ? Date.parse(validFromIso) : Number.NaN
  const toMs = validToIso ? Date.parse(validToIso) : Number.NaN
  if (!Number.isFinite(fromMs)) {
    errors.validFrom = 'Nhập thời điểm bắt đầu hiệu lực hợp lệ.'
  }
  if (!Number.isFinite(toMs)) {
    errors.validTo = 'Nhập thời điểm kết thúc hiệu lực hợp lệ.'
  } else if (Number.isFinite(fromMs) && toMs <= fromMs) {
    errors.validTo = 'Thời điểm kết thúc hiệu lực phải sau thời điểm bắt đầu.'
  }

  const policyRef = draft.policyReference.trim()
  if (!policyRef) {
    errors.policyReference = 'Nhập số hợp đồng / chứng từ bảo hiểm.'
  } else if (policyRef.length > 2000) {
    errors.policyReference = 'Số hợp đồng bảo hiểm tối đa 2.000 ký tự.'
  }

  const terms = draft.coverageTerms.trim()
  if (!terms) {
    errors.coverageTerms = 'Nhập phạm vi và điều khoản quyền lợi bảo hiểm.'
  } else if (terms.length > 20000) {
    errors.coverageTerms = 'Điều khoản bảo hiểm tối đa 20.000 ký tự.'
  }

  if (draft.exclusions.length > 20000) {
    errors.exclusions = 'Điều khoản loại trừ tối đa 20.000 ký tự.'
  }

  return errors
}

export function buildOptionalAddonInput(draft: OptionalAddonDraft): OptionalAddonInput {
  return {
    supplierId: draft.supplierId,
    planCode: draft.planCode.trim().toUpperCase(),
    premiumPerPersonDayVnd: draft.premiumPerPersonDayVnd.trim().replace(',', '.'),
    sumInsuredVnd: draft.sumInsuredVnd.trim().replace(',', '.'),
    validFrom: localDateTimeToVnOffset(draft.validFromLocal),
    validTo: localDateTimeToVnOffset(draft.validToLocal),
    policyReference: draft.policyReference.trim(),
    coverageTerms: draft.coverageTerms.trim(),
    exclusions: draft.exclusions,
  }
}

export function optionalAddonMatchesInput(view: OptionalAddonView, input: OptionalAddonInput): boolean {
  if (view.supplierId !== input.supplierId) return false
  if (view.planCode.trim().toUpperCase() !== input.planCode.trim().toUpperCase()) return false
  if (compareDecimal(view.premiumPerPersonDayVnd, input.premiumPerPersonDayVnd) !== 0) return false
  if (compareDecimal(view.sumInsuredVnd, input.sumInsuredVnd) !== 0) return false
  if (Date.parse(view.validFrom) !== Date.parse(input.validFrom)) return false
  if (Date.parse(view.validTo) !== Date.parse(input.validTo)) return false
  if (view.policyReference.trim() !== input.policyReference.trim()) return false
  return true
}

export const optionalInsuranceErrorMessages: Readonly<Record<string, string>> = {
  OPTIONAL_INSURANCE_INVALID: 'Thông tin gói bảo hiểm bổ sung không hợp lệ (kiểm tra mã gói, phí/khách/ngày > 0, mức bảo hiểm > 0 và thời hạn hiệu lực).',
  INSURANCE_COVERAGE_INVALID: 'Nhà cung cấp bảo hiểm bổ sung chưa được xác minh hoặc thiếu năng lực INSURANCE.',
  INSURANCE_SCOPE_FORBIDDEN: 'Bạn không có quyền tạo gói bảo hiểm bổ sung cho chuyến khởi hành này.',
}

export function optionalInsuranceErrorText(cause: unknown): string {
  if (cause instanceof ApiError) {
    return optionalInsuranceErrorMessages[cause.code ?? ''] ?? businessErrorMessage(cause.code, cause.message)
  }
  return cause instanceof Error ? cause.message : 'Chưa tạo được gói bảo hiểm bổ sung.'
}
