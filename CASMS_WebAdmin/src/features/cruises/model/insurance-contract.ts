export type InsuranceRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH'

export const INSURANCE_RISK_LABELS: Readonly<Record<InsuranceRiskLevel, string>> = {
  LOW: 'Thấp',
  MEDIUM: 'Trung bình',
  HIGH: 'Cao',
}

export type OptionalInsuranceAddonView = {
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

export type InsuranceView = {
  readonly programFingerprint: string
  readonly selectionId: string | null
  readonly current: boolean
  readonly revision: number
  readonly optionalAddons?: readonly OptionalInsuranceAddonView[]
}

export type InsuranceConfirmInput = {
  readonly expectedFingerprint: string
  readonly expectedRevision: number
  readonly supplierId: string
  readonly riskLevel: InsuranceRiskLevel
  readonly assessmentNote: string
  /** Canonical decimal string (up to 15 integer + 4 fraction digits) to preserve BigDecimal precision. */
  readonly premiumPerPersonDayVnd: string
  /** Canonical decimal string (up to 15 integer + 4 fraction digits, strictly > 0). */
  readonly sumInsuredVnd: string
  /** ISO-8601 OffsetDateTime string (e.g. 2026-12-20T00:00:00+07:00 or Z). */
  readonly validFrom: string
  /** ISO-8601 OffsetDateTime string (e.g. 2026-12-25T23:59:59+07:00 or Z). */
  readonly validTo: string
  readonly policyReference: string
  readonly coverageTerms: string
  readonly exclusions: string
}

export type InsuranceValidationErrors = Partial<Record<
  | 'expectedFingerprint'
  | 'expectedRevision'
  | 'supplierId'
  | 'riskLevel'
  | 'assessmentNote'
  | 'premiumPerPersonDayVnd'
  | 'sumInsuredVnd'
  | 'validFrom'
  | 'validTo'
  | 'policyReference'
  | 'coverageTerms'
  | 'exclusions',
  string
>>

const FINGERPRINT_RE = /^[a-f0-9]{64}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DECIMAL_15_4_RE = /^\d{1,15}(?:\.\d{1,4})?$/
const ISO_OFFSET_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/
const VALID_RISKS: ReadonlySet<string> = new Set(['LOW', 'MEDIUM', 'HIGH'])

export function isValidFingerprint(value: unknown): value is string {
  return typeof value === 'string' && FINGERPRINT_RE.test(value)
}

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export function isValidIsoOffsetDateTime(value: unknown): value is string {
  return typeof value === 'string' && ISO_OFFSET_DATETIME_RE.test(value) && Number.isFinite(Date.parse(value))
}

function isDecimalPositive(decimalStr: string): boolean {
  return /[1-9]/.test(decimalStr)
}

export function validateMoneyDecimal(
  value: string,
  options: { allowZero: boolean; label: string },
): string | undefined {
  const trimmed = value.trim()
  if (!trimmed) return `Vui lòng nhập ${options.label}.`
  if (trimmed.startsWith('-')) return `${options.label} không được là số âm.`
  if (!DECIMAL_15_4_RE.test(trimmed)) {
    return `${options.label} chỉ gồm tối đa 15 chữ số phần nguyên và tối đa 4 chữ số phần thập phân.`
  }
  if (!options.allowZero && !isDecimalPositive(trimmed)) {
    return `${options.label} phải lớn hơn 0.`
  }
  return undefined
}

export function validateCoveragePeriod(
  validFrom: string,
  validTo: string,
  cruiseWindow?: { departureAt: string; returnAt: string } | null,
): { validFrom?: string; validTo?: string } {
  const errors: { validFrom?: string; validTo?: string } = {}
  const fromValid = isValidIsoOffsetDateTime(validFrom)
  const toValid = isValidIsoOffsetDateTime(validTo)
  if (!fromValid) errors.validFrom = 'Thời điểm bắt đầu hiệu lực phải đúng định dạng ISO-8601 có múi giờ.'
  if (!toValid) errors.validTo = 'Thời điểm kết thúc hiệu lực phải đúng định dạng ISO-8601 có múi giờ.'
  if (!fromValid || !toValid) return errors

  const fromMs = Date.parse(validFrom)
  const toMs = Date.parse(validTo)
  if (toMs <= fromMs) {
    errors.validTo = 'Thời điểm kết thúc hiệu lực phải sau thời điểm bắt đầu.'
    return errors
  }

  if (cruiseWindow) {
    const depMs = Date.parse(cruiseWindow.departureAt)
    const retMs = Date.parse(cruiseWindow.returnAt)
    if (Number.isFinite(depMs) && fromMs > depMs) {
      errors.validFrom = 'Hiệu lực bảo hiểm phải bắt đầu trước hoặc đúng thời điểm khởi hành chuyến.'
    }
    if (Number.isFinite(retMs) && toMs < retMs) {
      errors.validTo = 'Hiệu lực bảo hiểm phải bao phủ đến ít nhất thời điểm kết thúc chuyến.'
    }
  }
  return errors
}

export function validateInsuranceDraft(
  draft: Partial<InsuranceConfirmInput>,
  cruiseWindow?: { departureAt: string; returnAt: string } | null,
): InsuranceValidationErrors {
  const errors: InsuranceValidationErrors = {}
  if (!isValidFingerprint(draft.expectedFingerprint)) {
    errors.expectedFingerprint = 'Dấu vân tay chương trình chưa hợp lệ; vui lòng tải lại dữ liệu bảo hiểm.'
  }
  if (typeof draft.expectedRevision !== 'number' || !Number.isSafeInteger(draft.expectedRevision) || draft.expectedRevision < 0) {
    errors.expectedRevision = 'Phiên bản bảo hiểm chưa hợp lệ; vui lòng tải lại.'
  }
  if (!isValidUuid(draft.supplierId)) {
    errors.supplierId = 'Vui lòng chọn nhà cung cấp bảo hiểm hợp lệ.'
  }
  if (!draft.riskLevel || !VALID_RISKS.has(draft.riskLevel)) {
    errors.riskLevel = 'Vui lòng chọn mức đánh giá rủi ro (Thấp, Trung bình hoặc Cao).'
  }
  if (typeof draft.assessmentNote !== 'string' || !draft.assessmentNote.trim()) {
    errors.assessmentNote = 'Vui lòng nhập nhận xét đánh giá rủi ro.'
  } else if (draft.assessmentNote.length > 2000) {
    errors.assessmentNote = 'Nhận xét đánh giá rủi ro tối đa 2.000 ký tự.'
  }
  const premErr = validateMoneyDecimal(draft.premiumPerPersonDayVnd ?? '', {
    allowZero: true,
    label: 'phí bảo hiểm mỗi khách/ngày',
  })
  if (premErr) errors.premiumPerPersonDayVnd = premErr

  const sumErr = validateMoneyDecimal(draft.sumInsuredVnd ?? '', {
    allowZero: false,
    label: 'số tiền bảo hiểm',
  })
  if (sumErr) errors.sumInsuredVnd = sumErr

  const periodErrors = validateCoveragePeriod(draft.validFrom ?? '', draft.validTo ?? '', cruiseWindow)
  if (periodErrors.validFrom) errors.validFrom = periodErrors.validFrom
  if (periodErrors.validTo) errors.validTo = periodErrors.validTo

  if (typeof draft.policyReference !== 'string' || !draft.policyReference.trim()) {
    errors.policyReference = 'Vui lòng nhập số hợp đồng / chứng từ bảo hiểm.'
  } else if (draft.policyReference.length > 2000) {
    errors.policyReference = 'Số chứng từ bảo hiểm tối đa 2.000 ký tự.'
  }
  if (typeof draft.coverageTerms !== 'string' || !draft.coverageTerms.trim()) {
    errors.coverageTerms = 'Vui lòng nhập quyền lợi và điều khoản bảo hiểm.'
  } else if (draft.coverageTerms.length > 20000) {
    errors.coverageTerms = 'Quyền lợi bảo hiểm tối đa 20.000 ký tự.'
  }
  if (typeof draft.exclusions !== 'string') {
    errors.exclusions = 'Điều khoản loại trừ không hợp lệ.'
  } else if (draft.exclusions.length > 20000) {
    errors.exclusions = 'Điều khoản loại trừ tối đa 20.000 ký tự.'
  }
  return errors
}

export type InsuranceReadState = {
  readonly status: 'NOT_CONFIRMED' | 'CONFIRMED_METADATA_CURRENT' | 'CONFIRMED_METADATA_STALE'
  readonly hasFullDetailReadback: false
  readonly provesShipHandoff: false
  readonly label: string
}

/**
 * GET /cruise-plans/{cruiseId}/insurance returns metadata only.
 * Never infer full detail readback or PENDING_SHIP_REVIEW transition solely from `current: true`.
 */
export function resolveInsuranceReadState(view: InsuranceView): InsuranceReadState {
  if (!view.selectionId || view.revision === 0) {
    return {
      status: 'NOT_CONFIRMED',
      hasFullDetailReadback: false,
      provesShipHandoff: false,
      label: 'Chưa có xác nhận bảo hiểm cho chuyến.',
    }
  }
  if (view.current) {
    return {
      status: 'CONFIRMED_METADATA_CURRENT',
      hasFullDetailReadback: false,
      provesShipHandoff: false,
      label: 'Đã ghi nhận mã xác nhận bảo hiểm khớp phiên bản chương trình hiện hành (chưa có dữ liệu chi tiết).',
    }
  }
  return {
    status: 'CONFIRMED_METADATA_STALE',
    hasFullDetailReadback: false,
    provesShipHandoff: false,
    label: 'Chương trình chuyến đã thay đổi sau lần xác nhận trước; cần rà soát và xác nhận lại bảo hiểm.',
  }
}

export type InsuranceEligibilityInput = {
  readonly hasFinanceRole: boolean
  readonly assignedToCruise: boolean
  readonly workflowReadyForFinance: boolean
  readonly programContextAvailable: boolean
  readonly supplierSourceAvailable: boolean
  readonly supplierEligible: boolean
  readonly fingerprintCurrent: boolean
  readonly revisionCurrent: boolean
  readonly mutationPending: boolean
  readonly draftErrors: InsuranceValidationErrors
}

export function evaluateInsuranceConfirmationEligibility(input: InsuranceEligibilityInput): {
  readonly eligible: boolean
  readonly reason?: string
} {
  if (!input.hasFinanceRole || !input.assignedToCruise) {
    return { eligible: false, reason: 'Chỉ nhân sự Tài chính được phân công cho chuyến này mới được xác nhận bảo hiểm.' }
  }
  if (input.mutationPending) {
    return { eligible: false, reason: 'Đang xử lý yêu cầu trước đó; cần đối chiếu trạng thái trước khi gửi lại.' }
  }
  if (!input.workflowReadyForFinance) {
    return { eligible: false, reason: 'Chuyến chưa ở giai đoạn chờ Tài chính xác nhận bảo hiểm.' }
  }
  if (!input.programContextAvailable) {
    return { eligible: false, reason: 'Chưa có nguồn hành trình và chương trình hợp quyền để kiểm tra hiệu lực bảo hiểm.' }
  }
  if (!input.supplierSourceAvailable) {
    return { eligible: false, reason: 'Chưa có nguồn danh sách nhà bảo hiểm đủ điều kiện từ máy chủ.' }
  }
  if (!input.supplierEligible) {
    return { eligible: false, reason: 'Nhà cung cấp đã chọn chưa đáp ứng điều kiện hoạt động, xác minh và năng lực bảo hiểm.' }
  }
  if (!input.fingerprintCurrent || !input.revisionCurrent) {
    return { eligible: false, reason: 'Chương trình hoặc phiên bản bảo hiểm đã thay đổi; vui lòng tải lại và rà soát.' }
  }
  const firstError = Object.values(input.draftErrors).find(Boolean)
  if (firstError) return { eligible: false, reason: firstError }
  return { eligible: true }
}

export type InsuranceReconciliationOutcome =
  | { readonly kind: 'confirmed_metadata_only'; readonly view: InsuranceView }
  | { readonly kind: 'unchanged'; readonly view: InsuranceView }
  | { readonly kind: 'stale_or_changed'; readonly view: InsuranceView }

/**
 * Reconcile after an unknown mutation outcome (e.g., timeout/network drop).
 * Never claims full payload verification because BE GET returns metadata only.
 */
export function reconcileInsuranceConfirmation(
  before: InsuranceView,
  after: InsuranceView,
): InsuranceReconciliationOutcome {
  if (
    after.programFingerprint === before.programFingerprint &&
    after.revision === before.revision + 1 &&
    after.selectionId !== null &&
    after.selectionId !== before.selectionId &&
    after.current
  ) {
    return { kind: 'confirmed_metadata_only', view: after }
  }
  if (
    after.programFingerprint === before.programFingerprint &&
    after.revision === before.revision &&
    after.selectionId === before.selectionId
  ) {
    return { kind: 'unchanged', view: after }
  }
  return { kind: 'stale_or_changed', view: after }
}
