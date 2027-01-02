/**
 * Pure Finance Operations business logic & localization helpers.
 * Strictly aligned with BE ReportingSettlementService.java (zero React/DOM imports for direct Node testability).
 */

import { isValidIsoDateString } from '@/shared/lib/clean-core-date-input'
export {
  formatCostTypeVi,
  formatDueDateStatusVi,
  formatIsoDateVn,
  formatReadinessIssueVi,
  type SettlementDueDateStatus,
} from '@/shared/lib/clean-core-obligations'

export function todayIctIsoDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function formatFinanceDateTimeVi(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  }).formatToParts(date)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const rawHour = get('hour')
  const hour = rawHour === '24' ? '00' : rawHour
  return `${get('day')}/${get('month')}/${get('year')} ${hour}:${get('minute')}`
}

export type FinanceBadgeTone = 'success' | 'warning' | 'info' | 'neutral'

export type SettlementStatusDisplay = {
  readonly label: string
  readonly tone: FinanceBadgeTone
}

export function parseSignedIntegerVnd(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const isSignedDigits = /^-?\d+$/.test(trimmed)
  const isSignedDotGrouped = /^-?\d{1,3}(?:\.\d{3})+$/.test(trimmed)
  if (!isSignedDigits && !isSignedDotGrouped) return null
  const amt = Number(trimmed.replace(/\./g, ''))
  return Number.isSafeInteger(amt) ? amt : null
}

export function formatCostStatusVi(status: string): SettlementStatusDisplay {
  switch (status.trim().toUpperCase()) {
    case 'VERIFIED':
      return { label: 'Đã xác minh', tone: 'success' }
    case 'SUBMITTED':
      return { label: 'Chờ tài chính duyệt', tone: 'info' }
    case 'RETURNED':
      return { label: 'Đã trả lại', tone: 'warning' }
    default:
      return { label: 'Chưa nộp duyệt', tone: 'neutral' }
  }
}

export function formatCostHistoryActionVi(action: string): string {
  switch (action.trim().toUpperCase()) {
    case 'CREATED':
      return 'Khởi tạo chi phí'
    case 'UPDATED':
    case 'ACTUAL_UPDATED':
    case 'DRAFT_UPDATED':
      return 'Cập nhật số liệu thực tế'
    case 'ACTUAL_SUBMITTED':
    case 'SUBMITTED':
      return 'Gửi tài chính xác minh'
    case 'VERIFIED':
      return 'Tài chính đã xác minh'
    case 'RETURNED':
      return 'Tài chính trả lại chỉnh sửa'
    default:
      return 'Cập nhật xác minh'
  }
}

/**
 * Mirrors BE ReportingSettlementService.java:
 * - Generated settlements start at READY_FOR_REVIEW (or legacy DRAFT)
 * - Partial payment keeps status=FINALIZED with paymentProgressStatus=PARTIALLY_PAID
 * - Full payment transitions status=PAID
 */
export function formatSettlementStatusVi(
  status: string,
  paymentProgressStatus?: string | null,
  obligationStatus?: string | null,
): SettlementStatusDisplay {
  const normObligation = (obligationStatus ?? '').trim().toUpperCase()
  if (normObligation === 'ZERO_OBLIGATION') {
    return { label: 'Không phát sinh công nợ (0\u00A0₫)', tone: 'neutral' }
  }
  const normStatus = status.trim().toUpperCase()
  const normProgress = (paymentProgressStatus ?? '').trim().toUpperCase()
  switch (normStatus) {
    case 'PAID':
      return { label: 'Đã thanh toán đủ', tone: 'success' }
    case 'FINALIZED':
      if (normProgress === 'PARTIALLY_PAID') {
        return { label: 'Đã chốt · Trả một phần', tone: 'info' }
      }
      return { label: 'Đã chốt · Chờ chi trả', tone: 'info' }
    case 'PARTIALLY_PAID':
      return { label: 'Thanh toán một phần', tone: 'info' }
    case 'READY_FOR_REVIEW':
      return { label: 'Chờ rà soát & chốt', tone: 'warning' }
    case 'DRAFT':
      return { label: 'Bản nháp', tone: 'neutral' }
    default:
      return { label: 'Đang theo dõi', tone: 'neutral' }
  }
}

/** BE finalizeSettlement & addSettlementAdjustment allow DRAFT and READY_FOR_REVIEW. */
export function canEditOrFinalizeSettlement(status: string): boolean {
  const norm = status.trim().toUpperCase()
  return norm === 'DRAFT' || norm === 'READY_FOR_REVIEW'
}

/** BE recordSettlementPayment strictly requires status === FINALIZED, approved > 0, and remaining > 0. */
export function canRecordSettlementPayment(settlement: {
  readonly status: string
  readonly outstandingAmountVnd: number
  readonly canRecordPayment?: boolean
  readonly approvedAmountVnd?: number
}): boolean {
  if (typeof settlement.canRecordPayment === 'boolean') return settlement.canRecordPayment
  if (typeof settlement.approvedAmountVnd === 'number' && settlement.approvedAmountVnd <= 0) return false
  return settlement.status.trim().toUpperCase() === 'FINALIZED' && settlement.outstandingAmountVnd > 0
}

/**
 * Localizes BE-generated English settlement & cost line descriptions cleanly into Vietnamese.
 */
export function formatSettlementLineDescriptionVi(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return '—'
  const normalizeVndUnit = (text: string) =>
    text
      .replace(/(\d[\d.,]*)\s*VND\b/gi, '$1\u00A0₫')
      .replace(/\bVND\b/g, '₫')
      .replace(/\bCASE-COST-[A-Z0-9-]+\b/gi, 'Khoản chi phí vận hành')

  const crewMatch = /^Crew\s+rental:\s*(.+)$/i.exec(trimmed)
  if (crewMatch) {
    const role = crewMatch[1].trim().toUpperCase()
    if (role === 'SHIP_CREW') return 'Thuê đội thuyền viên'
    if (role === 'HOUSEKEEPING_CREW') return 'Thuê đội buồng phòng'
    return 'Thuê đội nhân sự theo chuyến'
  }
  const adjMatch = /^Adjustment:\s*(.+)$/i.exec(trimmed)
  if (adjMatch) {
    return normalizeVndUnit(`Điều chỉnh: ${adjMatch[1].trim()}`)
  }
  const derivedCrewMatch = /^Derived\s+(SHIP_CREW|HOUSEKEEPING_CREW)\s+rental(?:\s*\((\d+)\s*days?\))?/i.exec(trimmed)
  if (derivedCrewMatch) {
    const roleLabel = derivedCrewMatch[1].toUpperCase() === 'SHIP_CREW' ? 'đội thuyền viên' : 'đội buồng phòng'
    return derivedCrewMatch[2]
      ? `Thuê ${roleLabel} theo lịch (${derivedCrewMatch[2]} ngày)`
      : `Thuê ${roleLabel} theo lịch chuyến`
  }
  const fuelMatch = /^Estimated\s+fuel\s+allocation(?:\s+for\s+(.+))?$/i.exec(trimmed)
  if (fuelMatch) {
    return normalizeVndUnit(fuelMatch[1] ? `Dự toán nhiên liệu cho hải trình ${fuelMatch[1]}` : 'Dự toán nhiên liệu cho hải trình')
  }
  const portFeeMatch = /^Derived\s+(?:ship\s+)?port(?:[-\s]call)?\s+fee(?:s)?(?:\s+for\s+(.+))?$/i.exec(trimmed)
  if (portFeeMatch) {
    return normalizeVndUnit(portFeeMatch[1] ? `Phí cảng theo lịch dừng ${portFeeMatch[1]}` : 'Tổng phí cảng theo lịch trình')
  }
  if (/^estimated$/i.test(trimmed)) return 'Dự toán'
  const genericEstimatedMatch = /^Estimated\s+(.+)$/i.exec(trimmed)
  if (genericEstimatedMatch) {
    return normalizeVndUnit(`Dự toán ${genericEstimatedMatch[1].trim()}`)
  }
  return normalizeVndUnit(
    trimmed.replace(/\(\s*estimated\s*\)/gi, '(dự toán)').replace(/\bestimated\b/gi, 'dự toán'),
  )
}

export type SettlementPaymentValidationResult =
  | {
      readonly ok: true
      readonly amountVnd: number
      readonly paymentDate: string
      readonly evidenceRef: string
      readonly note: string | null
    }
  | {
      readonly ok: false
      readonly error: string
    }

/**
 * Mirrors BE ReportingSettlementService.recordSettlementPayment rules:
 * - amountVnd > 0 and <= outstandingAmountVnd
 * - paymentDate valid YYYY-MM-DD and <= todayVnIso (Vietnam calendar date)
 * - evidenceRef required (non-blank, <= 255 chars)
 */
export function validateSettlementPaymentInput(params: {
  readonly amountRaw: string
  readonly paymentDate: string
  readonly evidenceRef: string
  readonly note?: string
  readonly outstandingAmountVnd: number
  readonly todayVnIso?: string
}): SettlementPaymentValidationResult {
  const amt = parseSignedIntegerVnd(params.amountRaw)
  if (amt === null || amt <= 0) {
    return { ok: false, error: 'Vui lòng nhập số tiền thanh toán nguyên dương (₫).' }
  }
  if (amt > params.outstandingAmountVnd) {
    return {
      ok: false,
      error: `Số tiền thanh toán (${Math.round(amt).toLocaleString('vi-VN')}\u00A0₫) vượt quá số còn phải trả (${Math.round(params.outstandingAmountVnd).toLocaleString('vi-VN')}\u00A0₫).`,
    }
  }
  const dateTrimmed = params.paymentDate.trim()
  if (!dateTrimmed || !isValidIsoDateString(dateTrimmed)) {
    return { ok: false, error: 'Vui lòng nhập ngày thanh toán hợp lệ (dd/MM/yyyy).' }
  }
  const todayIso = params.todayVnIso ?? todayIctIsoDate()
  if (dateTrimmed > todayIso) {
    return { ok: false, error: 'Ngày thanh toán không được lớn hơn ngày hôm nay theo giờ Việt Nam.' }
  }
  const refTrimmed = params.evidenceRef.trim()
  if (!refTrimmed) {
    return { ok: false, error: 'Vui lòng nhập số ủy nhiệm chi hoặc mã chứng từ thanh toán.' }
  }
  if (refTrimmed.length > 255) {
    return { ok: false, error: 'Số ủy nhiệm chi / chứng từ không được vượt quá 255 ký tự.' }
  }
  const noteTrimmed = (params.note ?? '').trim()
  if (noteTrimmed.length > 500) {
    return { ok: false, error: 'Ghi chú không được vượt quá 500 ký tự.' }
  }
  return {
    ok: true,
    amountVnd: amt,
    paymentDate: dateTrimmed,
    evidenceRef: refTrimmed,
    note: noteTrimmed || null,
  }
}

export function isDefinitiveNonCreatedFinanceError(status: number | null | undefined, kind?: string): boolean {
  if (kind === 'timeout' || kind === 'network' || kind === 'abort') return false
  if (typeof status !== 'number' || status === 0 || status === 408 || status === 429 || status >= 500) return false
  return status >= 400 && status < 500
}

export type SettlementFinalizeDueDateValidationResult =
  | { readonly ok: true; readonly dueDate: string | null }
  | { readonly ok: false; readonly error: string }

/**
 * Mirrors BE PR #162 (V52 / BE-SETTLE-01) ReportingSettlementService.finalizeSettlement():
 * - approvedAmountVnd > 0: requires strict YYYY-MM-DD >= todayVnIso
 * - approvedAmountVnd === 0: omits dueDate (transitions directly to PAID / NOT_APPLICABLE)
 */
export function validateSettlementFinalizeDueDate(params: {
  readonly approvedAmountVnd: number
  readonly dueDate: string
  readonly todayVnIso?: string
}): SettlementFinalizeDueDateValidationResult {
  if (params.approvedAmountVnd <= 0) {
    return { ok: true, dueDate: null }
  }
  const trimmed = params.dueDate.trim()
  if (!trimmed) {
    return {
      ok: false,
      error: 'Vui lòng chọn ngày đến hạn thanh toán trước khi chốt phiếu quyết toán.',
    }
  }
  if (!isValidIsoDateString(trimmed)) {
    return {
      ok: false,
      error: 'Ngày đến hạn thanh toán chưa hợp lệ (định dạng dd/MM/yyyy).',
    }
  }
  const todayIso = params.todayVnIso ?? todayIctIsoDate()
  if (trimmed < todayIso) {
    return {
      ok: false,
      error: 'Ngày đến hạn thanh toán không được trước ngày hôm nay theo giờ Việt Nam.',
    }
  }
  return { ok: true, dueDate: trimmed }
}

/**
 * Keyed resource state for Finance Operations (F01 / ADM-02).
 * Prevents rendering stale KPIs or rows under a different query/filter/page/account
 * when a subsequent GET fails, and locks financial mutations while a refresh is stale.
 */
export type KeyedFinanceResource<T> = {
  readonly scopeKey: string
  readonly data: T | null
  readonly dataKey: string | null
  readonly dataSummary: string | null
  readonly loadedAtIso: string | null
  readonly settledLoadKey: string | null
  readonly error: string | null
  readonly errorLoadKey: string | null
  readonly pendingRefreshAfterMutation: boolean
  readonly lastMutationNote: string | null
}

export function createEmptyKeyedFinanceResource<T>(scopeKey = ''): KeyedFinanceResource<T> {
  return {
    scopeKey,
    data: null,
    dataKey: null,
    dataSummary: null,
    loadedAtIso: null,
    settledLoadKey: null,
    error: null,
    errorLoadKey: null,
    pendingRefreshAfterMutation: false,
    lastMutationNote: null,
  }
}

export function markKeyedFinanceSuccess<T>(
  prev: KeyedFinanceResource<T>,
  params: {
    readonly scopeKey: string
    readonly queryKey: string
    readonly loadKey: string
    readonly querySummary: string
    readonly data: T
    readonly loadedAtIso?: string
  },
): KeyedFinanceResource<T> {
  return {
    scopeKey: params.scopeKey,
    data: params.data,
    dataKey: params.queryKey,
    dataSummary: params.querySummary,
    loadedAtIso: params.loadedAtIso ?? new Date().toISOString(),
    settledLoadKey: params.loadKey,
    error: null,
    errorLoadKey: null,
    pendingRefreshAfterMutation: false,
    lastMutationNote: prev.scopeKey === params.scopeKey ? null : null,
  }
}

export function markKeyedFinanceError<T>(
  prev: KeyedFinanceResource<T>,
  params: {
    readonly scopeKey: string
    readonly queryKey: string
    readonly loadKey: string
    readonly message: string
  },
): KeyedFinanceResource<T> {
  const sameScope = prev.scopeKey === params.scopeKey
  const keepSnapshot = sameScope && prev.data !== null && prev.dataKey === params.queryKey
  return {
    scopeKey: params.scopeKey,
    data: keepSnapshot ? prev.data : null,
    dataKey: keepSnapshot ? prev.dataKey : null,
    dataSummary: keepSnapshot ? prev.dataSummary : null,
    loadedAtIso: keepSnapshot ? prev.loadedAtIso : null,
    settledLoadKey: params.loadKey,
    error: params.message,
    errorLoadKey: params.loadKey,
    pendingRefreshAfterMutation: sameScope ? prev.pendingRefreshAfterMutation : false,
    lastMutationNote: sameScope ? prev.lastMutationNote : null,
  }
}

export function markKeyedFinanceMutationPendingRefresh<T>(
  prev: KeyedFinanceResource<T>,
  note: string,
): KeyedFinanceResource<T> {
  return {
    ...prev,
    pendingRefreshAfterMutation: true,
    lastMutationNote: note,
  }
}

export type ResolvedKeyedFinanceView<T> = {
  readonly loading: boolean
  readonly data: T | null
  readonly error: string | null
  readonly isStaleSnapshot: boolean
  readonly staleSummary: string | null
  readonly staleLoadedAtIso: string | null
  readonly mutationRefreshFailed: boolean
  readonly lastMutationNote: string | null
  readonly mutationsLocked: boolean
}

export function resolveKeyedFinanceView<T>(
  resource: KeyedFinanceResource<T>,
  params: {
    readonly active: boolean
    readonly blocked?: boolean
    readonly scopeKey: string
    readonly queryKey: string
    readonly loadKey: string
  },
): ResolvedKeyedFinanceView<T> {
  const sameScope = resource.scopeKey === params.scopeKey
  const isErrorForLoad = sameScope && resource.errorLoadKey === params.loadKey && resource.error !== null
  const isSettled = sameScope && resource.settledLoadKey === params.loadKey
  const loading = params.active && !params.blocked && !isSettled
  const matchesCurrentQuery = sameScope && resource.data !== null && resource.dataKey === params.queryKey

  if (isErrorForLoad) {
    return {
      loading: false,
      data: matchesCurrentQuery ? resource.data : null,
      error: resource.error,
      isStaleSnapshot: matchesCurrentQuery,
      staleSummary: matchesCurrentQuery ? resource.dataSummary : null,
      staleLoadedAtIso: matchesCurrentQuery ? resource.loadedAtIso : null,
      mutationRefreshFailed: resource.pendingRefreshAfterMutation,
      lastMutationNote: resource.pendingRefreshAfterMutation ? resource.lastMutationNote : null,
      mutationsLocked: true,
    }
  }

  return {
    loading,
    data: matchesCurrentQuery ? resource.data : null,
    error: null,
    isStaleSnapshot: false,
    staleSummary: null,
    staleLoadedAtIso: null,
    mutationRefreshFailed: false,
    lastMutationNote: null,
    mutationsLocked: loading || !matchesCurrentQuery,
  }
}
