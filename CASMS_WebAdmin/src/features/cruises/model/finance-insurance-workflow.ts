import { ApiError } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import {
  isValidIsoOffsetDateTime,
  isValidUuid,
  validateInsuranceDraft,
  type BaselineInsuranceIntent,
  type InsuranceConfirmInput,
  type InsuranceRiskLevel,
  type InsuranceValidationErrors,
  type InsuranceView,
} from './insurance-contract'

export type FinanceInsuranceDraft = {
  planCode: string
  expectedPlanRevision: number
  reviewedPlanKey: string
  planName: string
  planContext: string
  supplierId: string
  riskLevel: '' | InsuranceRiskLevel
  assessmentNote: string
  premiumPerPersonDayVnd: string
  sumInsuredVnd: string
  /** Local 24-hour date-time input value (YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss) in Asia/Ho_Chi_Minh (+07:00). */
  validFromLocal: string
  /** Local 24-hour date-time input value (YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss) in Asia/Ho_Chi_Minh (+07:00). */
  validToLocal: string
  policyReference: string
  coverageTerms: string
  exclusions: string
}

export function emptyFinanceInsuranceDraft(): FinanceInsuranceDraft {
  return {
    planCode: '', expectedPlanRevision: 0, reviewedPlanKey: '', planName: '', planContext: '',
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
 * CruiseInsuranceService.java (ACTIVE, VERIFIED, non-internal/simulation, capability INSURANCE).
 * Relies on Backend's scoped supplier catalogue for SupplierInternalShip exclusion.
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
      || (typeof row.supplierGroup === 'string' && row.supplierGroup !== 'INSURANCE')
      || !Array.isArray(row.capabilities) || !row.capabilities.every(cap => typeof cap === 'string')
      || capabilities.length === 0 || capabilities.some(cap => cap !== 'INSURANCE')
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

/**
 * Converts a datetime-local value (YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss[.fff])
 * into ISO-8601 with explicit Vietnam +07:00 offset, preserving seconds/fractional seconds when present.
 */
export function localDateTimeToVnOffset(localValue: string): string {
  const trimmed = localValue.trim()
  if (!trimmed) return ''
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+07:00`
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?$/.test(trimmed)) {
    return `${trimmed}+07:00`
  }
  return trimmed
}

/**
 * Converts an ISO-8601 OffsetDateTime (including Z or +07:00) into an Asia/Ho_Chi_Minh local input value
 * (YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss when seconds are non-zero) without silently truncating seconds.
 */
export function isoOffsetDateTimeToVnLocal(iso: string | null | undefined): string {
  if (!iso || !isValidIsoOffsetDateTime(iso)) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms))
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? ''
  const rawHour = get('hour')
  const hour = rawHour === '24' ? '00' : rawHour
  const sec = get('second')
  const fracMatch = iso.match(/:\d{2}(\.\d{1,9})(?:Z|[+-]\d{2}:\d{2})$/)
  const frac = fracMatch ? fracMatch[1].replace(/0+$/, '') : ''
  const base = `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`
  if (frac && frac !== '.') return `${base}:${sec}${frac}`
  if (sec && sec !== '00') return `${base}:${sec}`
  return base
}

/** Formats an ISO or local datetime string into Vietnamese date part (dd/MM/yyyy) in Asia/Ho_Chi_Minh. */
export function formatVnDatePart(isoOrLocal: string | null | undefined): string {
  if (!isoOrLocal) return ''
  const normalized = localDateTimeToVnOffset(isoOrLocal)
  const ms = Date.parse(normalized)
  if (!Number.isFinite(ms)) return ''
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date(ms))
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? ''
  return `${get('day')}/${get('month')}/${get('year')}`
}

/** Formats an ISO or local datetime string into 24-hour Vietnam time part (HH:mm or HH:mm:ss[.fff]). */
export function formatVnTimePart(isoOrLocal: string | null | undefined): string {
  if (!isoOrLocal) return ''
  const trimmed = isoOrLocal.trim()
  const vnLocal = isValidIsoOffsetDateTime(trimmed)
    ? isoOffsetDateTimeToVnLocal(trimmed)
    : trimmed
  const idx = vnLocal.indexOf('T')
  if (idx === -1) return ''
  return vnLocal.slice(idx + 1)
}

/**
 * Parses Vietnamese dd/MM/yyyy + 24-hour HH:mm[:ss[.fff]] into canonical wall-clock string
 * (YYYY-MM-DDTHH:mm[:ss[.fff]]) for Asia/Ho_Chi_Minh, validating real calendar dates.
 * Returns null if date or time is empty/invalid.
 */
export function parseVnDateTimeToLocal(dateStr: string, timeStr: string): string | null {
  const d = dateStr.trim()
  const t = timeStr.trim()
  const dm = d.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  const tm = t.match(/^(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?$/)
  if (!dm || !tm) return null
  const day = Number(dm[1])
  const month = Number(dm[2])
  const year = Number(dm[3])
  const hour = Number(tm[1])
  const minute = Number(tm[2])
  const second = tm[3] !== undefined ? Number(tm[3]) : 0
  const frac = tm[4] ?? ''
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null
  }
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null
  }
  const isoDate = `${dm[3]}-${dm[2]}-${dm[1]}`
  const isoTime = tm[3] !== undefined ? `${tm[1]}:${tm[2]}:${tm[3]}${frac}` : `${tm[1]}:${tm[2]}`
  return `${isoDate}T${isoTime}`
}

/** Formats a 24-hour Vietnam date-time string for business summaries (dd/MM/yyyy HH:mm). */
export function formatInsuranceDateTime24h(isoOrLocal: string | null | undefined): string {
  if (!isoOrLocal) return '—'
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
    hourCycle: 'h23',
  }).formatToParts(new Date(ms))
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? ''
  const rawHour = get('hour')
  const hour = rawHour === '24' ? '00' : rawHour
  return `${get('day')}/${get('month')}/${get('year')} ${hour}:${get('minute')}`
}

/** Formats a decimal VND string without floating-point precision loss. */
export function formatVndDecimalDisplay(decimalStr: string | null | undefined): string {
  if (!decimalStr) return '—'
  const trimmed = decimalStr.trim()
  if (!/^\d{1,15}(?:\.\d{1,4})?$/.test(trimmed)) return '—'
  const [intPart, fracPart] = trimmed.split('.')
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  if (!fracPart || /^0+$/.test(fracPart)) return `${grouped} ₫`
  return `${grouped},${fracPart.replace(/0+$/, '')} ₫`
}

/** Hydrates an editable FinanceInsuranceDraft from a complete persisted baseline InsuranceView. */
export function hydrateDraftFromInsuranceView(view: InsuranceView | null | undefined): FinanceInsuranceDraft | null {
  if (!view || !view.selectionId || !view.detailComplete) return null
  return {
    planCode: '', expectedPlanRevision: 0, reviewedPlanKey: '', planName: '', planContext: '',
    supplierId: view.supplierId ?? '',
    riskLevel: view.riskLevel ?? '',
    assessmentNote: view.assessmentNote ?? '',
    premiumPerPersonDayVnd: view.premiumPerPersonDayVnd ?? '',
    sumInsuredVnd: view.sumInsuredVnd ?? '',
    validFromLocal: isoOffsetDateTimeToVnLocal(view.validFrom),
    validToLocal: isoOffsetDateTimeToVnLocal(view.validTo),
    policyReference: view.policyReference ?? '',
    coverageTerms: view.coverageTerms ?? '',
    exclusions: view.exclusions ?? '',
  }
}

export function buildInsuranceConfirmInput(
  draft: FinanceInsuranceDraft,
  view: InsuranceView,
): Partial<InsuranceConfirmInput> {
  return {
    planCode: draft.planCode, expectedPlanRevision: draft.expectedPlanRevision,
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

export function buildBaselineInsuranceIntent(params: {
  actorId: string
  cruiseId: string
  view: InsuranceView
  draft: FinanceInsuranceDraft
  supplierName: string
}): BaselineInsuranceIntent {
  const input = buildInsuranceConfirmInput(params.draft, params.view) as InsuranceConfirmInput
  const ctx = params.view.context ?? null
  return {
    ...input,
    actorId: params.actorId,
    cruiseId: params.cruiseId,
    reviewedPlanKey: params.draft.reviewedPlanKey, planName: params.draft.planName,
    beforeSelectionId: params.view.selectionId,
    supplierName: params.supplierName,
    beforeWorkflow: ctx
      ? {
          staffingRequestId: ctx.staffingRequestId,
          workflowVersion: ctx.workflowVersion,
          workflowStatus: ctx.workflowStatus,
          workflowRevision: ctx.workflowRevision,
        }
      : null,
  }
}

export function contextCapabilityKey(view: InsuranceView | null | undefined): string {
  const c = view?.context
  const cap = view?.capabilities
  if (!c || !cap) return 'unavailable'
  return JSON.stringify([
    c.cruiseId,
    c.plannedScope,
    c.cruiseStatus,
    c.departureAt,
    c.returnAt,
    c.staffingRequestId,
    c.workflowVersion,
    c.workflowStatus,
    c.workflowRevision,
    c.asmHandoffStatus,
    cap.canConfirmBaseline,
    cap.baselineBlockers,
    cap.canCreateOptionalAddon,
    cap.optionalAddonBlockers,
  ])
}

export function validateFinanceInsuranceForm(
  draft: FinanceInsuranceDraft,
  view: InsuranceView | null,
  eligibleSupplierIds?: ReadonlySet<string>,
  cruiseWindow?: { departureAt: string; returnAt: string } | null,
  options?: { requireCruiseWindow?: boolean },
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
  const errors = validateInsuranceDraft(candidate, cruiseWindow, options)
  if (!view) {
    delete errors.expectedFingerprint
    delete errors.expectedRevision
  }
  if (!errors.supplierId && eligibleSupplierIds && !eligibleSupplierIds.has(draft.supplierId.trim())) {
    errors.supplierId = 'Nhà cung cấp đã chọn hiện không còn đủ điều kiện bảo hiểm hợp lệ.'
  }
  return errors
}

export type FinanceInsuranceErrorKind =
  | 'forbidden'
  | 'supplier_forbidden'
  | 'not_found'
  | 'program_not_ready'
  | 'program_stale'
  | 'coverage_invalid'
  | 'unknown_outcome'
  | 'failed'

export function classifyInsuranceError(
  error: unknown,
  context: 'insurance' | 'supplier' = 'insurance',
): {
  readonly kind: FinanceInsuranceErrorKind
  readonly message: string
} {
  if (error instanceof ApiError) {
    if (['INSURANCE_PLAN_REQUIRED','INSURANCE_PLAN_NOT_ELIGIBLE','INSURANCE_PLAN_REVISION_STALE','INSURANCE_PLAN_TERMS_CHANGED','INSURANCE_BASELINE_REQUIRED','INSURANCE_OPTIONAL_RISK_MISMATCH','INSURANCE_SUPPLIER_INELIGIBLE'].includes(error.code ?? '')) return {kind: 'program_stale', message: 'Gói bảo hiểm hoặc bối cảnh chuyến đã thay đổi. Tải lại danh mục và rà soát điều khoản trước khi xác nhận lại.'}

    if (context === 'supplier' && error.status === 403) {
      return {
        kind: 'supplier_forbidden',
        message: 'Tài khoản hiện chưa có quyền đọc danh mục nhà bảo hiểm. Vui lòng đăng nhập lại hoặc liên hệ quản trị viên.',
      }
    }
    if (
      error.code === 'INSURANCE_FINANCE_SCOPE_FORBIDDEN'
      || error.code === 'INSURANCE_READ_SCOPE_FORBIDDEN'
      || error.status === 403
    ) {
      return {
        kind: 'forbidden',
        message: 'Bạn không được phân công xử lý hoặc xem hồ sơ bảo hiểm cho chuyến này.',
      }
    }
    if (error.status === 404) {
      return {
        kind: 'not_found',
        message: 'Không tìm thấy hồ sơ chuyến khởi hành tương ứng.',
      }
    }
    if (error.code === 'INSURANCE_PROGRAM_STALE' || error.code === 'STALE_REVISION') {
      return {
        kind: 'program_stale',
        message: 'Phiên bản chương trình hoặc gói bảo hiểm đã thay đổi trên máy chủ. Dữ liệu bạn đang nhập vẫn được giữ lại — vui lòng tải lại bối cảnh mới nhất để rà soát trước khi xác nhận.',
      }
    }
    if (error.code === 'OPTIONAL_INSURANCE_NOT_ACTIVE' || error.code === 'OPTIONAL_INSURANCE_ALREADY_RETIRED') {
      return {
        kind: 'program_stale',
        message: 'Gói bảo hiểm tùy chọn này đã ngừng bán hoặc đã được thay thế bởi phiên bản mới hơn. Vui lòng tải lại danh sách.',
      }
    }
    if (error.code === 'INSURANCE_PROGRAM_NOT_READY') {
      return {
        kind: 'program_not_ready',
        message: 'Chuyến hiện chưa ở trạng thái cho phép Tài chính xác nhận bảo hiểm (cần hoàn tất bàn giao ASM và ở bước chờ Tài chính).',
      }
    }
    if (error.code === 'INSURANCE_COVERAGE_INVALID' || error.code === 'OPTIONAL_INSURANCE_INVALID' || error.status === 422) {
      return {
        kind: 'coverage_invalid',
        message: 'Nhà bảo hiểm chưa đáp ứng điều kiện hoặc thời hạn hiệu lực / thông số gói bảo hiểm chưa phù hợp với chuyến đi.',
      }
    }
    if (error.code === 'INSURANCE_RESPONSE_INVALID' && error.status === 502) {
      return {
        kind: 'unknown_outcome',
        message: 'Phản hồi lưu bảo hiểm từ máy chủ chưa đầy đủ để xác minh. Hãy đối chiếu dữ liệu từ máy chủ trước khi thực hiện thay đổi tiếp theo.',
      }
    }
  }
  if (mutationOutcomeUnknown(error)) {
    return {
      kind: 'unknown_outcome',
      message: 'Yêu cầu trước có thể vẫn đang được xử lý. Hãy đối chiếu dữ liệu từ máy chủ trước khi thực hiện thay đổi tiếp theo.',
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
  if (!view.detailComplete) {
    return { label: 'Chưa xác minh chi tiết', tone: 'warning' }
  }
  if (view.current) {
    return { label: 'Đã xác nhận', tone: 'success' }
  }
  return { label: 'Cần rà soát', tone: 'warning' }
}

const activeInsuranceMutationScopes = new Set<string>()

/** Synchronous shared mutation coordinator scoped strictly to `${actorId}:${cruiseId}`. */
export function isCruiseInsuranceMutationLocked(scopeKey: string): boolean {
  return activeInsuranceMutationScopes.has(scopeKey)
}

export function tryAcquireCruiseInsuranceMutationLock(scopeKey: string): boolean {
  if (activeInsuranceMutationScopes.has(scopeKey)) return false
  activeInsuranceMutationScopes.add(scopeKey)
  return true
}

export function releaseCruiseInsuranceMutationLock(scopeKey: string): void {
  activeInsuranceMutationScopes.delete(scopeKey)
}
