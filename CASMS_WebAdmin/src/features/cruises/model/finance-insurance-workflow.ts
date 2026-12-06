import { ApiError } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import {
  isValidUuid,
  validateInsuranceDraft,
  type InsuranceConfirmInput,
  type InsuranceRiskLevel,
  type InsuranceValidationErrors,
  type InsuranceView,
} from './insurance-contract'

export type FinanceInsuranceDraft = {
  supplierId: string
  riskLevel: '' | InsuranceRiskLevel
  assessmentNote: string
  premiumPerPersonDayVnd: string
  sumInsuredVnd: string
  /** Local 24-hour date-time input value (YYYY-MM-DDTHH:mm) in Asia/Ho_Chi_Minh (+07:00). */
  validFromLocal: string
  /** Local 24-hour date-time input value (YYYY-MM-DDTHH:mm) in Asia/Ho_Chi_Minh (+07:00). */
  validToLocal: string
  policyReference: string
  coverageTerms: string
  exclusions: string
}

export function emptyFinanceInsuranceDraft(): FinanceInsuranceDraft {
  return {
    supplierId: '',
    riskLevel: '',
    assessmentNote: '',
    premiumPerPersonDayVnd: '',
    sumInsuredVnd: '',
    validFromLocal: '',
    validToLocal: '',
    policyReference: '',
    coverageTerms: '',
    exclusions: '',
  }
}

export type InsuranceSupplierOption = {
  readonly supplierId: string
  readonly name: string
  readonly status: string
  readonly verificationStatus: string
  readonly supplierType: string | null
  readonly capabilities: readonly string[]
}

const EXCLUDED_SUPPLIER_TYPES = new Set([
  'CASMS_SIMULATION_ONLY',
  'INTERNAL_SHIP',
  'INTERNAL_FLEET',
  'UNRESOLVED_SOURCE',
])

/**
 * Decodes and filters eligible insurance suppliers matching Backend
 * CruiseInsuranceService.java:59-66 (ACTIVE, VERIFIED, non-internal/simulation,
 * capability INSURANCE).
 */
export function decodeEligibleInsuranceSuppliers(raw: unknown): InsuranceSupplierOption[] {
  if (!Array.isArray(raw)) {
    throw new ApiError('Danh sách nhà cung cấp bảo hiểm trả về không hợp lệ.', 502, 'SUPPLIER_LIST_INVALID')
  }
  const seen = new Set<string>()
  const eligible: InsuranceSupplierOption[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row = item as Record<string, unknown>
    const supplierId = typeof row.supplierId === 'string'
      ? row.supplierId
      : typeof row.id === 'string'
        ? row.id
        : ''
    if (!isValidUuid(supplierId) || seen.has(supplierId)) continue
    const name = typeof row.supplierName === 'string' && row.supplierName.trim()
      ? row.supplierName.trim()
      : typeof row.name === 'string' && row.name.trim()
        ? row.name.trim()
        : ''
    if (!name) continue
    const status = typeof row.status === 'string' ? row.status.toUpperCase() : ''
    const verificationStatus = typeof row.verificationStatus === 'string'
      ? row.verificationStatus.toUpperCase()
      : ''
    const supplierType = typeof row.supplierType === 'string' ? row.supplierType.toUpperCase() : null
    const capabilities = Array.isArray(row.capabilities)
      ? row.capabilities.filter((cap): cap is string => typeof cap === 'string').map(cap => cap.toUpperCase())
      : []

    if (
      status !== 'ACTIVE'
      || verificationStatus !== 'VERIFIED'
      || (supplierType !== null && EXCLUDED_SUPPLIER_TYPES.has(supplierType))
      || !capabilities.includes('INSURANCE')
    ) {
      continue
    }
    seen.add(supplierId)
    eligible.push({
      supplierId,
      name,
      status,
      verificationStatus,
      supplierType,
      capabilities,
    })
  }
  return eligible.sort((a, b) => a.name.localeCompare(b.name, 'vi'))
}

/** Converts a datetime-local value (YYYY-MM-DDTHH:mm) into ISO-8601 with explicit Vietnam +07:00 offset. */
export function localDateTimeToVnOffset(localValue: string): string {
  const trimmed = localValue.trim()
  if (!trimmed) return ''
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+07:00`
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}+07:00`
  }
  return trimmed
}

/** Formats a 24-hour Vietnam date-time string for business summaries (dd/MM/yyyy HH:mm). */
export function formatInsuranceDateTime24h(isoOrLocal: string): string {
  const normalized = localDateTimeToVnOffset(isoOrLocal)
  const ms = Date.parse(normalized)
  if (!Number.isFinite(ms)) return '—'
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms))
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? ''
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`
}

/** Formats a decimal VND string without floating-point precision loss. */
export function formatVndDecimalDisplay(decimalStr: string): string {
  const trimmed = decimalStr.trim()
  if (!/^\d{1,15}(?:\.\d{1,4})?$/.test(trimmed)) return '—'
  const [intPart, fracPart] = trimmed.split('.')
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  if (!fracPart || /^0+$/.test(fracPart)) return `${grouped} ₫`
  return `${grouped},${fracPart.replace(/0+$/, '')} ₫`
}

export function buildInsuranceConfirmInput(
  draft: FinanceInsuranceDraft,
  view: InsuranceView,
): Partial<InsuranceConfirmInput> {
  return {
    expectedFingerprint: view.programFingerprint,
    expectedRevision: view.revision,
    supplierId: draft.supplierId.trim(),
    riskLevel: draft.riskLevel || undefined,
    assessmentNote: draft.assessmentNote.trim(),
    premiumPerPersonDayVnd: draft.premiumPerPersonDayVnd.trim(),
    sumInsuredVnd: draft.sumInsuredVnd.trim(),
    validFrom: localDateTimeToVnOffset(draft.validFromLocal),
    validTo: localDateTimeToVnOffset(draft.validToLocal),
    policyReference: draft.policyReference.trim(),
    coverageTerms: draft.coverageTerms.trim(),
    exclusions: draft.exclusions.trim(),
  }
}

export function validateFinanceInsuranceForm(
  draft: FinanceInsuranceDraft,
  view: InsuranceView | null,
  eligibleSupplierIds?: ReadonlySet<string>,
): InsuranceValidationErrors {
  const candidate: Partial<InsuranceConfirmInput> = view
    ? buildInsuranceConfirmInput(draft, view)
    : {
        supplierId: draft.supplierId.trim(),
        riskLevel: draft.riskLevel || undefined,
        assessmentNote: draft.assessmentNote.trim(),
        premiumPerPersonDayVnd: draft.premiumPerPersonDayVnd.trim(),
        sumInsuredVnd: draft.sumInsuredVnd.trim(),
        validFrom: localDateTimeToVnOffset(draft.validFromLocal),
        validTo: localDateTimeToVnOffset(draft.validToLocal),
        policyReference: draft.policyReference.trim(),
        coverageTerms: draft.coverageTerms.trim(),
        exclusions: draft.exclusions.trim(),
      }
  const errors = validateInsuranceDraft(candidate)
  if (!view) {
    delete errors.expectedFingerprint
    delete errors.expectedRevision
  }
  if (!errors.supplierId && eligibleSupplierIds && !eligibleSupplierIds.has(draft.supplierId.trim())) {
    errors.supplierId = 'Nhà cung cấp đã chọn chưa đáp ứng điều kiện bảo hiểm hợp lệ.'
  }
  return errors
}

export type FinanceInsuranceErrorKind =
  | 'forbidden'
  | 'not_found'
  | 'program_not_ready'
  | 'program_stale'
  | 'coverage_invalid'
  | 'unknown_outcome'
  | 'failed'

export function classifyInsuranceError(error: unknown): {
  readonly kind: FinanceInsuranceErrorKind
  readonly message: string
} {
  if (error instanceof ApiError) {
    if (error.code === 'INSURANCE_FINANCE_SCOPE_FORBIDDEN' || error.status === 403) {
      return {
        kind: 'forbidden',
        message: 'Bạn không được phân công xử lý bảo hiểm cho chuyến này.',
      }
    }
    if (error.status === 404) {
      return {
        kind: 'not_found',
        message: 'Không tìm thấy hồ sơ chuyến khởi hành tương ứng.',
      }
    }
    if (error.code === 'INSURANCE_PROGRAM_STALE') {
      return {
        kind: 'program_stale',
        message: 'Chương trình chuyến đã thay đổi. Vui lòng tải lại thông tin và kiểm tra phương án bảo hiểm trước khi xác nhận.',
      }
    }
    if (error.code === 'INSURANCE_PROGRAM_NOT_READY') {
      return {
        kind: 'program_not_ready',
        message: 'Chương trình chuyến chưa hoàn tất hoặc chưa đến bước xác nhận bảo hiểm.',
      }
    }
    if (error.code === 'INSURANCE_COVERAGE_INVALID' || error.status === 422) {
      return {
        kind: 'coverage_invalid',
        message: 'Nhà bảo hiểm hoặc thời hạn bảo hiểm chưa phù hợp với chuyến đi.',
      }
    }
  }
  if (mutationOutcomeUnknown(error)) {
    return {
      kind: 'unknown_outcome',
      message: 'Chưa xác định được kết quả xác nhận bảo hiểm do gián đoạn kết nối. Vui lòng tải lại để đối chiếu trước khi gửi lại.',
    }
  }
  return {
    kind: 'failed',
    message: 'Chưa thể hoàn tất yêu cầu lúc này. Vui lòng thử lại sau hoặc tải lại trang.',
  }
}

export function resolveFinanceInsuranceBadge(
  view: InsuranceView | null,
  blockedReasonKind?: FinanceInsuranceErrorKind | null,
): { readonly label: string; readonly tone: 'warning' | 'success' | 'neutral' } {
  if (blockedReasonKind === 'program_not_ready' || blockedReasonKind === 'forbidden') {
    return { label: 'Chưa thể xử lý', tone: 'neutral' }
  }
  if (!view || !view.selectionId || view.revision === 0) {
    return { label: 'Chờ xác nhận', tone: 'warning' }
  }
  if (view.current) {
    return { label: 'Đã xác nhận', tone: 'success' }
  }
  return { label: 'Cần xác nhận lại', tone: 'warning' }
}
