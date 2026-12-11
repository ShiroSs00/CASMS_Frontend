export type InsuranceRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH'

export const INSURANCE_RISK_LABELS: Readonly<Record<InsuranceRiskLevel, string>> = {
  LOW: 'Thấp',
  MEDIUM: 'Trung bình',
  HIGH: 'Cao',
}

export type InsuranceCruiseContext = {
  readonly cruiseId: string
  readonly cruiseCode: string
  readonly cruiseName: string
  readonly plannedScope: string | null
  readonly cruiseStatus: string
  readonly departureAt: string | null
  readonly returnAt: string | null
  readonly staffingRequestId: string | null
  readonly workflowVersion: string | null
  readonly workflowStatus: string | null
  readonly workflowRevision: number | null
  readonly asmHandoffStatus: string | null
}

export type InsuranceCapabilities = {
  readonly canConfirmBaseline: boolean
  readonly baselineBlockers: readonly string[]
  readonly canCreateOptionalAddon: boolean
  readonly optionalAddonBlockers: readonly string[]
}

export type FinanceInsuranceInboxItem = {
  readonly cruiseId: string
  readonly cruiseCode: string
  readonly cruiseName: string
  readonly plannedScope: string | null
  readonly cruiseStatus: string
  readonly departureAt: string | null
  readonly returnAt: string | null
  readonly staffingRequestId: string | null
  readonly workflowVersion: string | null
  readonly workflowStatus: string | null
  readonly workflowRevision: number | null
  readonly asmHandoffStatus: string | null
  readonly baselineSelectionId: string | null
  readonly baselineStatus: string | null
  readonly baselineCurrent: boolean
  readonly baselineRevision: number
  readonly baselineRiskLevel: InsuranceRiskLevel | null
  readonly baselinePlanCode: string | null
  readonly activeOptionalAddonCount: number
  readonly canConfirmBaseline: boolean
  readonly canCreateOptionalAddon: boolean
  readonly readOnly: boolean
  readonly blockers: readonly string[]
}

export type OptionalInsuranceAddonView = {
  readonly selectionId: string
  readonly cruiseId: string
  readonly supplierId: string
  readonly planCode: string
  readonly premiumPerPersonDayVnd: string
  readonly sumInsuredVnd: string
  readonly validFrom: string | null
  readonly validTo: string | null
  readonly policyReference: string
  readonly coverageTerms: string
  readonly exclusions: string
  readonly status: string
  readonly revision: number
  /** True only when all required persisted optional-addon fields are valid and complete. */
  readonly detailComplete: boolean
  readonly canUpdate?: boolean
  readonly canRetire?: boolean
  readonly blockers?: readonly string[]
  /** True only when backend supplied explicit capability metadata (canUpdate, canRetire, blockers). */
  readonly capabilitiesAvailable?: boolean
}

export type OptionalAddonValidationErrors = Partial<Record<
  | 'expectedPlanRevision'
  | 'planCode'
  | 'supplierId'
  | 'premiumPerPersonDayVnd'
  | 'sumInsuredVnd'
  | 'validFrom'
  | 'validTo'
  | 'policyReference'
  | 'coverageTerms'
  | 'exclusions',
  string
>>

export type OptionalAddonDraftInput = {
  readonly expectedPlanRevision: number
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

export type OptionalAddonMutationIntent =
  | {
      readonly kind: 'create'
      readonly actorId: string
      readonly cruiseId: string
      readonly beforeSelectionIds: readonly string[]
      readonly input: OptionalAddonDraftInput
      readonly supplierName: string
    }
  | {
      readonly kind: 'update'
      readonly actorId: string
      readonly cruiseId: string
      readonly targetSelectionId: string
      readonly beforeSelectionIds: readonly string[]
      readonly expectedRevision: number
      readonly input: OptionalAddonDraftInput
      readonly supplierName: string
    }
  | {
      readonly kind: 'retire'
      readonly actorId: string
      readonly cruiseId: string
      readonly targetSelectionId: string
      readonly expectedRevision: number
      readonly planCode: string
      readonly supplierName: string
    }

export type OptionalAddonReconcileOutcome = 'APPLIED' | 'STILL_ORIGINAL' | 'CONFLICT' | 'UNVERIFIED'

export type InsuranceView = {
  readonly programFingerprint: string
  readonly selectionId: string | null
  readonly current: boolean
  readonly revision: number
  readonly supplierId: string | null
  readonly supplierName: string | null
  readonly planCode: string | null
  readonly riskLevel: InsuranceRiskLevel | null
  readonly assessmentNote: string | null
  readonly premiumPerPersonDayVnd: string | null
  readonly sumInsuredVnd: string | null
  readonly validFrom: string | null
  readonly validTo: string | null
  readonly policyReference: string | null
  readonly coverageTerms: string | null
  readonly exclusions: string | null
  readonly status: string | null
  /** True only when an existing baseline selection carries complete, valid persisted detail fields. */
  readonly detailComplete: boolean
  readonly optionalAddons?: readonly OptionalInsuranceAddonView[]
  readonly context?: InsuranceCruiseContext | null
  readonly capabilities?: InsuranceCapabilities | null
}

export type InsuranceConfirmInput = {
  readonly planCode: string
  readonly expectedPlanRevision: number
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

export type BaselineWorkflowSnapshot = {
  readonly staffingRequestId: string | null
  readonly workflowVersion: string | null
  readonly workflowStatus: string | null
  readonly workflowRevision: number | null
}

export type BaselineInsuranceIntent = InsuranceConfirmInput & {
  readonly actorId: string
  readonly cruiseId: string
  readonly reviewedPlanKey: string
  readonly planName: string
  readonly beforeSelectionId: string | null
  readonly supplierName: string
  readonly beforeWorkflow?: BaselineWorkflowSnapshot | null
}

export type InsuranceValidationErrors = Partial<Record<
  | 'expectedFingerprint'
  | 'expectedRevision'
  | 'expectedPlanRevision'
  | 'planCode'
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

export function isValidRiskLevel(value: unknown): value is InsuranceRiskLevel {
  return typeof value === 'string' && VALID_RISKS.has(value)
}

export function isValidIsoOffsetDateTime(value: unknown): value is string {
  return typeof value === 'string' && ISO_OFFSET_DATETIME_RE.test(value) && Number.isFinite(Date.parse(value))
}

function isDecimalPositive(decimalStr: string): boolean {
  return /[1-9]/.test(decimalStr)
}

/**
 * Pure string canonicalizer for BigDecimal-compatible money comparisons without floating-point loss.
 * Examples: "0.0000" -> "0", "015000.5000" -> "15000.5", "100000000" -> "100000000".
 */
export function canonicalDecimalKey(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!DECIMAL_15_4_RE.test(trimmed)) return null
  const [rawInt, rawFrac = ''] = trimmed.split('.')
  const normInt = rawInt.replace(/^0+(?=\d)/, '')
  const normFrac = rawFrac.replace(/0+$/, '')
  return normFrac ? `${normInt}.${normFrac}` : normInt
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

export function resolveVerifiedCruiseWindow(
  context: Pick<InsuranceCruiseContext, 'departureAt' | 'returnAt'> | null | undefined,
): { readonly departureAt: string; readonly returnAt: string } | null {
  if (!context?.departureAt || !context?.returnAt) return null
  if (!isValidIsoOffsetDateTime(context.departureAt) || !isValidIsoOffsetDateTime(context.returnAt)) return null
  const depMs = Date.parse(context.departureAt)
  const retMs = Date.parse(context.returnAt)
  if (!Number.isFinite(depMs) || !Number.isFinite(retMs) || retMs <= depMs) return null
  return { departureAt: context.departureAt, returnAt: context.returnAt }
}

export function validateCoveragePeriod(
  validFrom: string,
  validTo: string,
  cruiseWindow?: { departureAt: string; returnAt: string } | null,
  options?: { requireCruiseWindow?: boolean },
): { validFrom?: string; validTo?: string } {
  const errors: { validFrom?: string; validTo?: string } = {}
  const fromValid = isValidIsoOffsetDateTime(validFrom)
  const toValid = isValidIsoOffsetDateTime(validTo)
  if (!fromValid) errors.validFrom = 'Vui lòng chọn ngày và giờ bắt đầu hiệu lực hợp lệ (dd/MM/yyyy HH:mm).'
  if (!toValid) errors.validTo = 'Vui lòng chọn ngày và giờ kết thúc hiệu lực hợp lệ (dd/MM/yyyy HH:mm).'
  if (!fromValid || !toValid) return errors

  const fromMs = Date.parse(validFrom)
  const toMs = Date.parse(validTo)
  if (toMs <= fromMs) {
    errors.validTo = 'Thời điểm kết thúc hiệu lực phải sau thời điểm bắt đầu.'
    return errors
  }

  const verifiedWindow = cruiseWindow ? resolveVerifiedCruiseWindow(cruiseWindow) : null
  if (options?.requireCruiseWindow && !verifiedWindow) {
    errors.validFrom = 'Chưa có thời gian khởi hành – kết thúc hợp lệ của chuyến để xác minh hiệu lực bảo hiểm.'
    return errors
  }

  if (verifiedWindow) {
    const depMs = Date.parse(verifiedWindow.departureAt)
    const retMs = Date.parse(verifiedWindow.returnAt)
    if (fromMs > depMs) {
      errors.validFrom = 'Hiệu lực bảo hiểm phải bắt đầu trước hoặc đúng thời điểm khởi hành chuyến.'
    }
    if (toMs < retMs) {
      errors.validTo = 'Hiệu lực bảo hiểm phải bao phủ đến ít nhất thời điểm kết thúc chuyến.'
    }
  }
  return errors
}

export function validateInsuranceDraft(
  draft: Partial<InsuranceConfirmInput>,
  cruiseWindow?: { departureAt: string; returnAt: string } | null,
  options?: { requireCruiseWindow?: boolean },
): InsuranceValidationErrors {
  const errors: InsuranceValidationErrors = {}
  if (!isValidPlanCode(draft.planCode)) errors.planCode = 'Chọn gói bảo hiểm từ danh mục hiện hành.'
  if (!Number.isSafeInteger(draft.expectedPlanRevision) || (draft.expectedPlanRevision ?? 0) < 1) errors.expectedPlanRevision = 'Tải lại phiên bản gói bảo hiểm.'
  if (!isValidFingerprint(draft.expectedFingerprint)) {
    errors.expectedFingerprint = 'Phương án bảo hiểm hoặc chương trình chuyến đã thay đổi. Vui lòng tải lại để đối chiếu trước khi tiếp tục.'
  }
  if (typeof draft.expectedRevision !== 'number' || !Number.isSafeInteger(draft.expectedRevision) || draft.expectedRevision < 0) {
    errors.expectedRevision = 'Phương án bảo hiểm đã được cập nhật. Vui lòng tải lại để đối chiếu trước khi tiếp tục.'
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

  const periodErrors = validateCoveragePeriod(draft.validFrom ?? '', draft.validTo ?? '', cruiseWindow, options)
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

export type InsuranceReadStatus =
  | 'NOT_CONFIRMED'
  | 'CONFIRMED_CURRENT'
  | 'CONFIRMED_STALE'
  | 'DETAIL_UNVERIFIED'

export type InsuranceReadState = {
  readonly status: InsuranceReadStatus
  readonly hasFullDetailReadback: boolean
  /** GET /cruise-plans/{cruiseId}/insurance never independently proves PENDING_SHIP_REVIEW workflow state. */
  readonly provesShipHandoff: false
  readonly label: string
}

export function resolveInsuranceReadState(view: InsuranceView): InsuranceReadState {
  if (!view.selectionId || view.revision === 0) {
    return {
      status: 'NOT_CONFIRMED',
      hasFullDetailReadback: false,
      provesShipHandoff: false,
      label: 'Chưa có phương án bảo hiểm cơ sở được xác nhận cho chuyến.',
    }
  }
  if (!view.detailComplete) {
    return {
      status: 'DETAIL_UNVERIFIED',
      hasFullDetailReadback: false,
      provesShipHandoff: false,
      label: 'Hệ thống ghi nhận mã xác nhận bảo hiểm nhưng chưa xác minh đủ thông tin chi tiết từ máy chủ.',
    }
  }
  if (view.current) {
    return {
      status: 'CONFIRMED_CURRENT',
      hasFullDetailReadback: true,
      provesShipHandoff: false,
      label: 'Phương án bảo hiểm cơ sở đã xác nhận và khớp với chương trình chuyến hiện hành.',
    }
  }
  return {
    status: 'CONFIRMED_STALE',
    hasFullDetailReadback: true,
    provesShipHandoff: false,
    label: 'Chương trình chuyến đã thay đổi sau lần xác nhận trước; cần rà soát và xác nhận lại phương án bảo hiểm.',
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

/**
 * Verifies that a canonical InsuranceView strictly matches an immutable submitted confirmation intent.
 * Supports non-sequential revision jumps (e.g. 3 -> 6 when optional insurance addons share the revision pool)
 * by requiring `view.revision > intent.expectedRevision` PLUS full persisted payload equality.
 */
export function matchesBaselineIntent(
  view: InsuranceView,
  intent: Pick<
    BaselineInsuranceIntent,
    | 'beforeSelectionId'
    | 'expectedFingerprint'
    | 'expectedRevision'
    | 'planCode'
    | 'supplierId'
    | 'riskLevel'
    | 'assessmentNote'
    | 'premiumPerPersonDayVnd'
    | 'sumInsuredVnd'
    | 'validFrom'
    | 'validTo'
    | 'policyReference'
    | 'coverageTerms'
    | 'exclusions'
  >,
): boolean {
  if (
    !view.selectionId
    || view.selectionId === intent.beforeSelectionId
    || !view.current
    || view.programFingerprint !== intent.expectedFingerprint
    || view.revision <= intent.expectedRevision
    || !view.detailComplete
    || view.status !== 'CONFIRMED'
  ) {
    return false
  }
  const viewFromMs = view.validFrom ? Date.parse(view.validFrom) : Number.NaN
  const viewToMs = view.validTo ? Date.parse(view.validTo) : Number.NaN
  const intentFromMs = Date.parse(intent.validFrom)
  const intentToMs = Date.parse(intent.validTo)
  if (!Number.isFinite(viewFromMs) || !Number.isFinite(viewToMs) || !Number.isFinite(intentFromMs) || !Number.isFinite(intentToMs)) {
    return false
  }
  return (
    view.planCode === intent.planCode
    && view.supplierId === intent.supplierId
    && view.riskLevel === intent.riskLevel
    && canonicalDecimalKey(view.premiumPerPersonDayVnd) !== null
    && canonicalDecimalKey(view.premiumPerPersonDayVnd) === canonicalDecimalKey(intent.premiumPerPersonDayVnd)
    && canonicalDecimalKey(view.sumInsuredVnd) !== null
    && canonicalDecimalKey(view.sumInsuredVnd) === canonicalDecimalKey(intent.sumInsuredVnd)
    && viewFromMs === intentFromMs
    && viewToMs === intentToMs
    && (view.policyReference ?? '').trim() === intent.policyReference.trim()
    && (view.assessmentNote ?? '').trim() === intent.assessmentNote.trim()
    && (view.coverageTerms ?? '').trim() === intent.coverageTerms.trim()
    && (view.exclusions ?? '').trim() === intent.exclusions.trim()
  )
}

export type BaselineReconcileOutcome = 'APPLIED' | 'STILL_ORIGINAL' | 'CONFLICT' | 'UNVERIFIED'

/**
 * Reconciles an immutable baseline insurance intent against fresh canonical GET readback.
 * - APPLIED: New selectionId, greater revision (jump-safe), matching fingerprint and full persisted details.
 * - STILL_ORIGINAL: Server still shows original selectionId/revision/fingerprint (caller MUST keep write lock).
 * - UNVERIFIED: Missing view or incomplete persisted details on a new selection (caller MUST keep write lock).
 * - CONFLICT: Fingerprint, selectionId, revision or payload differs from submitted intent (caller MUST keep write lock).
 */
export function reconcileBaselineInsuranceIntent(
  intent: BaselineInsuranceIntent,
  after: InsuranceView | null | undefined,
): BaselineReconcileOutcome {
  if (!after) return 'UNVERIFIED'
  if (matchesBaselineIntent(after, intent)) return 'APPLIED'
  if (
    after.programFingerprint === intent.expectedFingerprint
    && after.revision === intent.expectedRevision
    && after.selectionId === intent.beforeSelectionId
  ) {
    return 'STILL_ORIGINAL'
  }
  if (after.selectionId !== null && !after.detailComplete) {
    return 'UNVERIFIED'
  }
  return 'CONFLICT'
}

export type InsuranceReconciliationOutcome =
  | { readonly kind: 'applied'; readonly view: InsuranceView }
  | { readonly kind: 'still_original'; readonly view: InsuranceView }
  | { readonly kind: 'conflict'; readonly view: InsuranceView }
  | { readonly kind: 'unverified'; readonly view: InsuranceView | null }

export function reconcileInsuranceConfirmation(
  intent: BaselineInsuranceIntent,
  after: InsuranceView | null | undefined,
): InsuranceReconciliationOutcome {
  const outcome = reconcileBaselineInsuranceIntent(intent, after)
  if (outcome === 'APPLIED' && after) return { kind: 'applied', view: after }
  if (outcome === 'STILL_ORIGINAL' && after) return { kind: 'still_original', view: after }
  if (outcome === 'CONFLICT' && after) return { kind: 'conflict', view: after }
  return { kind: 'unverified', view: after ?? null }
}

/**
 * Validates optional insurance addon draft strictly against Backend CruiseInsuranceController.OptionalAddonRequest:
 * - premiumPerPersonDayVnd MUST be strictly > 0 (@Positive @Digits(15,4)) — differs from baseline (>= 0)
 * - sumInsuredVnd MUST be strictly > 0 (@Positive @Digits(15,4))
 * - planCode @NotBlank @Size(max=60), expectedPlanRevision @Positive
 * - policyReference @NotBlank @Size(max=2000), coverageTerms @NotBlank @Size(max=20000), exclusions @NotNull @Size(max=20000)
 * - validTo must be strictly after validFrom
 */
export function validateOptionalAddonDraft(
  draft: Partial<OptionalAddonDraftInput>,
  eligibleSupplierIds?: ReadonlySet<string> | null,
  cruiseWindow?: { departureAt: string; returnAt: string } | null,
  options?: { requireCruiseWindow?: boolean },
): OptionalAddonValidationErrors {
  const errors: OptionalAddonValidationErrors = {}
  if (!Number.isSafeInteger(draft.expectedPlanRevision) || (draft.expectedPlanRevision ?? 0) < 1) errors.expectedPlanRevision = 'Tải lại phiên bản gói bảo hiểm.'
  if (!isValidUuid(draft.supplierId)) {
    errors.supplierId = 'Vui lòng chọn nhà cung cấp bảo hiểm hợp lệ.'
  } else if (eligibleSupplierIds && !eligibleSupplierIds.has(draft.supplierId)) {
    errors.supplierId = 'Nhà cung cấp đã chọn hiện không còn đủ điều kiện bảo hiểm hợp lệ.'
  }
  const code = typeof draft.planCode === 'string' ? draft.planCode.trim() : ''
  if (!code) {
    errors.planCode = 'Vui lòng nhập mã gói bảo hiểm tùy chọn.'
  } else if (!isValidPlanCode(code)) {
    errors.planCode = 'Chọn mã gói hợp lệ từ danh mục (1–60 ký tự).'
  }
  const premErr = validateMoneyDecimal(draft.premiumPerPersonDayVnd ?? '', {
    allowZero: false,
    label: 'phí bảo hiểm mỗi khách/ngày',
  })
  if (premErr) errors.premiumPerPersonDayVnd = premErr
  const sumErr = validateMoneyDecimal(draft.sumInsuredVnd ?? '', {
    allowZero: false,
    label: 'số tiền bảo hiểm',
  })
  if (sumErr) errors.sumInsuredVnd = sumErr
  const periodErrors = validateCoveragePeriod(draft.validFrom ?? '', draft.validTo ?? '', cruiseWindow, options)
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

export type WorkflowHandoffVerification =
  | { readonly kind: 'verified'; readonly message: string }
  | { readonly kind: 'pending'; readonly reason: string; readonly message: string }

const V3_POST_FINANCE_WORKFLOW_STATUSES: ReadonlySet<string> = new Set([
  'PENDING_SHIP_REVIEW',
  'SHIP_REVIEWED',
  'PLANNER_CONFIRMED',
  'OPS_APPROVED',
])

/**
 * Independently verifies staffing workflow readback after a confirmed baseline PUT.
 * Never treats missing context, unchanged PENDING_FINANCE, wrong staffingRequestId,
 * or non-advancing workflowRevision as verified V3 handoff.
 */
export function verifyBaselineWorkflowReadback(
  intent: Pick<BaselineInsuranceIntent, 'cruiseId' | 'beforeWorkflow'>,
  after: InsuranceView | null | undefined,
): WorkflowHandoffVerification {
  const ctx = after?.context ?? null
  if (!ctx || ctx.cruiseId !== intent.cruiseId) {
    return {
      kind: 'pending',
      reason: 'MISSING_CONTEXT',
      message:
        'Bảo hiểm cơ sở đã được lưu nhưng phản hồi đọc lại thiếu ngữ cảnh quy trình hợp lệ của chuyến. Không gửi lại xác nhận — hãy đọc lại để đối chiếu bàn giao.',
    }
  }
  const before = intent.beforeWorkflow ?? null
  if (!before) {
    return {
      kind: 'pending',
      reason: 'MISSING_BEFORE_WORKFLOW',
      message:
        'Bảo hiểm cơ sở đã được lưu nhưng chưa có dữ liệu quy trình ban đầu để đối chiếu bàn giao. Hãy kiểm tra trạng thái quy trình hiện hành.',
    }
  }

  const beforeVersion = before.workflowVersion?.toUpperCase() ?? null
  const beforeStatus = before.workflowStatus?.toUpperCase() ?? null
  const afterVersion = ctx.workflowVersion?.toUpperCase() ?? null
  const afterStatus = ctx.workflowStatus?.toUpperCase() ?? null

  if (beforeVersion === 'V3' && beforeStatus === 'PENDING_FINANCE') {
    if (!before.staffingRequestId || before.workflowRevision === null) {
      return {
        kind: 'pending',
        reason: 'MISSING_BEFORE_WORKFLOW',
        message:
          'Bảo hiểm cơ sở đã được lưu nhưng hồ sơ ban đầu thiếu mã yêu cầu nhân sự hoặc phiên bản quy trình để đối chiếu bàn giao.',
      }
    }
    if (!ctx.staffingRequestId || ctx.staffingRequestId !== before.staffingRequestId) {
      return {
        kind: 'pending',
        reason: 'STAFFING_REQUEST_MISMATCH',
        message:
          'Bảo hiểm cơ sở đã được lưu nhưng mã hồ sơ quy trình đọc lại không khớp với hồ sơ ban đầu. Chưa thể xác nhận bàn giao hoàn tất.',
      }
    }
    if (afterVersion !== 'V3') {
      return {
        kind: 'pending',
        reason: 'WORKFLOW_VERSION_MISMATCH',
        message:
          'Bảo hiểm cơ sở đã được lưu nhưng phiên bản quy trình đọc lại không khớp V3. Chưa thể xác nhận bàn giao hoàn tất.',
      }
    }
    if (afterStatus === 'PENDING_FINANCE') {
      return {
        kind: 'pending',
        reason: 'WORKFLOW_UNCHANGED',
        message:
          'Bảo hiểm cơ sở đã được lưu nhưng trạng thái quy trình đọc lại vẫn đang ở bước chờ Tài chính. Chưa thể xác nhận bàn giao sang Quản lý tàu — hãy đối chiếu lại.',
      }
    }
    if (!afterStatus || !V3_POST_FINANCE_WORKFLOW_STATUSES.has(afterStatus)) {
      return {
        kind: 'pending',
        reason: 'WORKFLOW_UNEXPECTED_STATUS',
        message:
          'Bảo hiểm cơ sở đã được lưu nhưng trạng thái quy trình đọc lại chưa xác nhận bước sau bàn giao Tài chính. Hãy kiểm tra trạng thái hồ sơ hiện hành.',
      }
    }
    if (ctx.workflowRevision === null || ctx.workflowRevision <= before.workflowRevision) {
      return {
        kind: 'pending',
        reason: 'WORKFLOW_REVISION_INCONSISTENT',
        message:
          'Bảo hiểm cơ sở đã được lưu nhưng phiên bản quy trình đọc lại chưa tăng so với trước khi xác nhận. Chưa thể xác nhận bàn giao hoàn tất.',
      }
    }
    return {
      kind: 'verified',
      message:
        afterStatus === 'PENDING_SHIP_REVIEW'
          ? 'Đã xác nhận bảo hiểm cơ sở và đối chiếu bàn giao sang Quản lý tàu thành công.'
          : 'Đã xác nhận bảo hiểm cơ sở và đối chiếu trạng thái quy trình đã tiến sang bước tiếp theo trên máy chủ.',
    }
  }

  // Legitimate legacy or non-PENDING_FINANCE workflow preservation
  if (before.staffingRequestId && ctx.staffingRequestId !== before.staffingRequestId) {
    return {
      kind: 'pending',
      reason: 'STAFFING_REQUEST_MISMATCH',
      message:
        'Bảo hiểm cơ sở đã được lưu nhưng mã hồ sơ quy trình đọc lại không khớp với hồ sơ ban đầu.',
    }
  }
  if (before.workflowRevision !== null && (ctx.workflowRevision === null || ctx.workflowRevision < before.workflowRevision)) {
    return {
      kind: 'pending',
      reason: 'WORKFLOW_REVISION_INCONSISTENT',
      message:
        'Bảo hiểm cơ sở đã được lưu nhưng phiên bản quy trình đọc lại không nhất quán với dữ liệu trước đó.',
    }
  }
  return {
    kind: 'verified',
    message: 'Đã xác nhận và đối chiếu đầy đủ phương án bảo hiểm cơ sở cùng trạng thái quy trình từ máy chủ.',
  }
}

export function canEditOrRetireOptionalAddon(addon: Pick<OptionalInsuranceAddonView, 'status' | 'revision' | 'detailComplete'>): boolean {
  return addon.status === 'CONFIRMED' && addon.revision > 0 && addon.detailComplete
}

export function canUpdateOptionalAddon(
  addon: Pick<OptionalInsuranceAddonView, 'status' | 'revision' | 'detailComplete' | 'canUpdate' | 'capabilitiesAvailable'>,
): boolean {
  return canEditOrRetireOptionalAddon(addon) && addon.capabilitiesAvailable === true && addon.canUpdate === true
}

/**
 * Independent retirement eligibility: depends on valid target identity, CONFIRMED status,
 * positive revision, and canonical canRetire === true — never blocked by missing master
 * commercial details (detailComplete), SUPPLIER_READ, or canUpdate.
 */
export function canRetireOptionalAddon(
  addon: Pick<OptionalInsuranceAddonView, 'selectionId' | 'cruiseId' | 'status' | 'revision' | 'canRetire' | 'capabilitiesAvailable'>,
): boolean {
  return (
    isValidUuid(addon.selectionId)
    && isValidUuid(addon.cruiseId)
    && addon.status === 'CONFIRMED'
    && addon.revision > 0
    && addon.capabilitiesAvailable === true
    && addon.canRetire === true
  )
}

export type FinanceInboxGroup = 'pending_baseline' | 'confirmed_optional' | 'read_only'

export function classifyFinanceInboxGroup(item: FinanceInsuranceInboxItem): FinanceInboxGroup {
  if (item.readOnly) return 'read_only'
  if (!item.baselineCurrent) return 'pending_baseline'
  return 'confirmed_optional'
}

export function formatInsuranceBlockerLabel(code: string): string {
  switch (code) {
    case 'INSURANCE_PROGRAM_NOT_READY':
      return 'Chuyến chưa sẵn sàng xác nhận bảo hiểm cơ sở (cần hoàn tất bàn giao từ Quản lý dịch vụ và ở bước chờ Chuyên viên tài chính).'
    case 'INSURANCE_PROGRAM_STALE':
      return 'Chương trình hoặc phiên bản bảo hiểm đã thay đổi, cần tải lại và rà soát.'
    case 'INSURANCE_BASELINE_REQUIRED':
      return 'Cần có phương án bảo hiểm cơ sở khớp chương trình hiện hành trước khi thêm hoặc chỉnh sửa gói bổ sung.'
    case 'INSURANCE_COVERAGE_INVALID':
      return 'Thiếu hoặc chưa hợp lệ khoảng thời gian khởi hành – kết thúc chuyến để đối chiếu hiệu lực bảo hiểm.'
    case 'INSURANCE_FINANCE_SCOPE_FORBIDDEN':
      return 'Chỉ nhân sự Tài chính được phân công mới có quyền thao tác bảo hiểm cho chuyến này.'
    case 'INSURANCE_READ_SCOPE_FORBIDDEN':
      return 'Tài khoản hiện không thuộc phạm vi được phép xem hồ sơ bảo hiểm chuyến này.'
    case 'OPTIONAL_INSURANCE_NOT_ACTIVE':
      return 'Gói bảo hiểm bổ sung không còn ở trạng thái đang áp dụng.'
    case 'OPTIONAL_INSURANCE_ALREADY_RETIRED':
      return 'Gói bảo hiểm bổ sung đã ngừng bán.'
    case 'INSURANCE_PLAN_TERMS_CHANGED':
      return 'Điều khoản gói tham chiếu đã thay đổi trên danh mục.'
    case 'STALE_REVISION':
      return 'Phiên bản dữ liệu đã thay đổi trên máy chủ.'
    default:
      return 'Điều kiện xử lý chưa đáp ứng theo quy định máy chủ.'
  }
}

export function formatWorkflowStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Chưa tạo quy trình bàn giao'
  switch (status.toUpperCase()) {
    case 'PENDING_FINANCE':
      return 'Chờ Tài chính xác nhận bảo hiểm'
    case 'PENDING_SHIP_REVIEW':
      return 'Chờ Quản lý tàu rà soát'
    case 'SHIP_REVIEWED':
      return 'Quản lý tàu đã rà soát'
    case 'PLANNER_CONFIRMED':
      return 'Điều phối chuyến đã xác nhận'
    case 'OPS_APPROVED':
      return 'Vận hành đã phê duyệt'
    case 'RETURNED':
      return 'Đã trả lại điều chỉnh'
    case 'CANCELLED':
      return 'Đã hủy'
    default:
      return status
  }
}

export function formatAsmHandoffStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Chưa bàn giao Quản lý dịch vụ'
  switch (status.toUpperCase()) {
    case 'COMPLETED':
      return 'Quản lý dịch vụ đã hoàn tất bàn giao'
    case 'IN_PROGRESS':
      return 'Quản lý dịch vụ đang chuẩn bị'
    case 'PENDING':
      return 'Chờ Quản lý dịch vụ tiếp nhận'
    case 'RETURNED':
      return 'Quản lý dịch vụ đã trả lại'
    default:
      return status
  }
}

export function formatPlannedScopeLabel(scope: string | null | undefined): string {
  if (!scope) return 'Chưa xác định phạm vi'
  switch (scope.toUpperCase()) {
    case 'DOMESTIC':
      return 'Nội địa'
    case 'INTERNATIONAL':
      return 'Quốc tế'
    default:
      return scope
  }
}

export function formatCruiseStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Chưa xác định'
  switch (status.toUpperCase()) {
    case 'DRAFT':
      return 'Bản nháp'
    case 'PUBLISHED':
      return 'Đã mở bán'
    case 'IN_PROGRESS':
      return 'Đang khởi hành'
    case 'COMPLETED':
      return 'Đã hoàn thành'
    case 'CANCELLED':
      return 'Đã hủy'
    default:
      return status
  }
}

export function matchesOptionalAddonPayload(
  addon: OptionalInsuranceAddonView,
  input: OptionalAddonDraftInput,
): boolean {
  if (!addon.detailComplete || !addon.validFrom || !addon.validTo) return false
  const addonFromMs = Date.parse(addon.validFrom)
  const addonToMs = Date.parse(addon.validTo)
  const inputFromMs = Date.parse(input.validFrom)
  const inputToMs = Date.parse(input.validTo)
  if (!Number.isFinite(addonFromMs) || !Number.isFinite(addonToMs) || !Number.isFinite(inputFromMs) || !Number.isFinite(inputToMs)) {
    return false
  }
  return (
    addon.planCode.trim().toUpperCase() === input.planCode.trim().toUpperCase()
    && addon.supplierId === input.supplierId
    && canonicalDecimalKey(addon.premiumPerPersonDayVnd) !== null
    && canonicalDecimalKey(addon.premiumPerPersonDayVnd) === canonicalDecimalKey(input.premiumPerPersonDayVnd)
    && canonicalDecimalKey(addon.sumInsuredVnd) !== null
    && canonicalDecimalKey(addon.sumInsuredVnd) === canonicalDecimalKey(input.sumInsuredVnd)
    && addonFromMs === inputFromMs
    && addonToMs === inputToMs
    && addon.policyReference.trim() === input.policyReference.trim()
    && addon.coverageTerms.trim() === input.coverageTerms.trim()
    && addon.exclusions.trim() === input.exclusions.trim()
  )
}

/**
 * Reconciles an immutable optional-addon mutation intent (create / update / retire) against fresh canonical GET list.
 * Never releases lock on STILL_ORIGINAL, CONFLICT, or UNVERIFIED.
 */
export function reconcileOptionalAddonIntent(
  intent: OptionalAddonMutationIntent,
  list: readonly OptionalInsuranceAddonView[] | null | undefined,
): { readonly outcome: OptionalAddonReconcileOutcome; readonly matched?: OptionalInsuranceAddonView } {
  if (!Array.isArray(list)) return { outcome: 'UNVERIFIED' }

  if (intent.kind === 'create') {
    const beforeSet = new Set(intent.beforeSelectionIds)
    const createdExact = list.filter(
      a => !beforeSet.has(a.selectionId) && a.status === 'CONFIRMED' && matchesOptionalAddonPayload(a, intent.input),
    )
    if (createdExact.length > 1) return { outcome: 'UNVERIFIED' }
    if (createdExact.length === 1) return { outcome: 'APPLIED', matched: createdExact[0] }
    const sameCodeDifferent = list.find(
      a => !beforeSet.has(a.selectionId) && a.planCode.trim().toUpperCase() === intent.input.planCode.trim().toUpperCase(),
    )
    if (sameCodeDifferent) return { outcome: 'CONFLICT' }
    return { outcome: 'STILL_ORIGINAL' }
  }

  if (intent.kind === 'update') {
    const oldRow = list.find(a => a.selectionId === intent.targetSelectionId)
    const newRows = list.filter(
      a => !intent.beforeSelectionIds.includes(a.selectionId)
        && a.status === 'CONFIRMED'
        && a.revision > intent.expectedRevision
        && matchesOptionalAddonPayload(a, intent.input),
    )
    if (newRows.length > 1) return { outcome: 'UNVERIFIED' }
    if (oldRow?.status === 'SUPERSEDED' && oldRow.revision === intent.expectedRevision && newRows.length === 1) {
      return { outcome: 'APPLIED', matched: newRows[0] }
    }
    if (oldRow && oldRow.status === 'CONFIRMED' && oldRow.revision === intent.expectedRevision) {
      return { outcome: 'STILL_ORIGINAL' }
    }
    return { outcome: 'CONFLICT' }
  }

  // intent.kind === 'retire'
  const target = list.find(a => a.selectionId === intent.targetSelectionId)
  if (!target) return { outcome: 'UNVERIFIED' }
  if (target.status === 'SUPERSEDED' && target.revision === intent.expectedRevision) {
    return { outcome: 'APPLIED', matched: target }
  }
  if (target.status === 'CONFIRMED' && target.revision === intent.expectedRevision) {
    return { outcome: 'STILL_ORIGINAL' }
  }
  return { outcome: 'CONFLICT' }
}

export function isValidPlanCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z0-9][A-Z0-9_-]{0,59}$/.test(value)
}
