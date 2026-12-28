/**
 * Pure P03 Planning Workspace Integrity helpers (B02, B03, B04, B07, B10).
 * Zero React/DOM imports for direct Node unit & contract testability.
 */

import type {
  CruiseDetail,
  CruiseReadiness,
  CruiseReviewEventView,
  FeasibilityIssue,
  TemplateMaterializePreview,
} from './planning-api'

// ============================================================
// B02 — Shared P03 Capacity Presentation & Integrity Policy
// ============================================================

export type CapacityResolution =
  | { kind: 'value'; value: number }
  | { kind: 'missing' }
  | { kind: 'invalid' }

export function resolveNonNegativeIntCapacity(raw: unknown): CapacityResolution {
  if (raw === null || raw === undefined) return { kind: 'missing' }
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0) {
    return { kind: 'invalid' }
  }
  return { kind: 'value', value: raw }
}

export function resolveCruiseEffectiveCapacity(
  cruise: Pick<CruiseDetail, 'effectiveMaxPassengers' | 'effectiveMaxPassengersRaw'>,
): CapacityResolution {
  if ('effectiveMaxPassengersRaw' in cruise) {
    return resolveNonNegativeIntCapacity(cruise.effectiveMaxPassengersRaw)
  }
  return resolveNonNegativeIntCapacity(cruise.effectiveMaxPassengers)
}

export function resolveCruiseConfiguredCapacity(
  cruise: Pick<CruiseDetail, 'maxPassengers' | 'maxPassengersRaw'>,
): CapacityResolution {
  if ('maxPassengersRaw' in cruise) {
    return resolveNonNegativeIntCapacity(cruise.maxPassengersRaw)
  }
  return resolveNonNegativeIntCapacity(cruise.maxPassengers)
}

export function formatCapacityResolution(res: CapacityResolution): string {
  if (res.kind === 'value') return `${res.value} khách`
  if (res.kind === 'invalid') return 'Dữ liệu không hợp lệ'
  return 'Chưa có dữ liệu'
}

/**
 * Formats effective capacity strictly without falling back from 0 or null to configured maxPassengers.
 */
export function formatCruiseEffectiveCapacity(
  cruise: Pick<CruiseDetail, 'effectiveMaxPassengers' | 'effectiveMaxPassengersRaw'>,
): string {
  return formatCapacityResolution(resolveCruiseEffectiveCapacity(cruise))
}

/**
 * Formats effective capacity alongside configured maxPassengers when distinct or missing.
 */
export function formatCruiseCapacitySummary(
  cruise: Pick<
    CruiseDetail,
    'effectiveMaxPassengers' | 'effectiveMaxPassengersRaw' | 'maxPassengers' | 'maxPassengersRaw'
  >,
): string {
  const eff = resolveCruiseEffectiveCapacity(cruise)
  const cfg = resolveCruiseConfiguredCapacity(cruise)
  const effText = formatCapacityResolution(eff)
  if (cfg.kind === 'value' && (eff.kind !== 'value' || eff.value !== cfg.value)) {
    return `${effText} (giới hạn đặt: ${cfg.value} khách)`
  }
  return effText
}

/**
 * Suggests initial maxPassengers ONLY when feasibleGuestUpperBound is a valid positive integer (>= 1).
 * Never falls back from 0 to shipOperatingCapacity.
 */
export function resolveSuggestedMaxPassengers(availability: {
  available: boolean
  feasibleGuestUpperBound: unknown
} | null | undefined): string | null {
  if (!availability || !availability.available) return null
  const res = resolveNonNegativeIntCapacity(availability.feasibleGuestUpperBound)
  if (res.kind !== 'value' || res.value < 1) return null
  return String(res.value)
}

/**
 * Default headcount for shore activity discovery: uses valid positive effective capacity,
 * else valid positive configured capacity, else empty string (never masks 0 as 20).
 */
export function resolveDiscoveryDefaultHeadcount(
  cruise: Pick<
    CruiseDetail,
    'effectiveMaxPassengers' | 'effectiveMaxPassengersRaw' | 'maxPassengers' | 'maxPassengersRaw'
  >,
): string {
  const eff = resolveCruiseEffectiveCapacity(cruise)
  if (eff.kind === 'value') {
    return eff.value > 0 ? String(eff.value) : ''
  }
  const cfg = resolveCruiseConfiguredCapacity(cruise)
  if (cfg.kind === 'value' && cfg.value > 0) {
    return String(cfg.value)
  }
  return ''
}

export type AvailabilityContradictionResult = {
  contradictory: boolean
  reason: string | null
  breakdownSum: number | null
}

/**
 * U301: Verifies BE capacity invariants (FleetCapacityAndMaintenanceService.java):
 * - availableCabinCapacity == sum(cabinBreakdown.availableCapacity) when breakdown is present
 * - feasibleGuestUpperBound <= min(shipOperatingCapacity, availableCabinCapacity) when available
 */
export function detectAvailabilityCapacityContradiction(availability: {
  available: boolean
  shipOperatingCapacity: unknown
  availableCabinCapacity?: unknown
  feasibleGuestUpperBound: unknown
  cabinBreakdown?: readonly { availableCapacity: unknown }[]
} | null | undefined): AvailabilityContradictionResult {
  if (!availability) return { contradictory: false, reason: null, breakdownSum: null }
  const opCap = resolveNonNegativeIntCapacity(availability.shipOperatingCapacity)
  const feasCap = resolveNonNegativeIntCapacity(availability.feasibleGuestUpperBound)
  const hasAvailCabField = 'availableCabinCapacity' in availability
  const availCab = hasAvailCabField ? resolveNonNegativeIntCapacity(availability.availableCabinCapacity) : null

  if (opCap.kind !== 'value' || feasCap.kind !== 'value' || (availCab && availCab.kind !== 'value')) {
    return {
      contradictory: true,
      reason: 'Dữ liệu sức chứa từ máy chủ chưa đầy đủ hoặc không hợp lệ. Vui lòng tải lại trước khi khởi tạo.',
      breakdownSum: null,
    }
  }

  let breakdownSum: number | null = null
  if (Array.isArray(availability.cabinBreakdown) && availability.cabinBreakdown.length > 0) {
    let sum = 0
    for (const row of availability.cabinBreakdown) {
      const c = resolveNonNegativeIntCapacity(row.availableCapacity)
      if (c.kind !== 'value') {
        return {
          contradictory: true,
          reason: 'Chi tiết sức chứa hạng phòng chứa giá trị không hợp lệ. Vui lòng tải lại.',
          breakdownSum: null,
        }
      }
      sum += c.value
    }
    breakdownSum = sum
    if (availCab && availCab.kind === 'value' && sum !== availCab.value) {
      return {
        contradictory: true,
        reason: `Dữ liệu sức chứa phòng không nhất quán (tổng chi tiết ${sum} khách ≠ tổng hợp ${availCab.value} khách). Vui lòng tải lại kiểm tra khả dụng.`,
        breakdownSum: sum,
      }
    }
  }

  if (availability.available) {
    const upperLimit = availCab && availCab.kind === 'value'
      ? Math.min(opCap.value, availCab.value)
      : opCap.value
    if (feasCap.value > upperLimit) {
      return {
        contradictory: true,
        reason: `Sức chứa khả thi (${feasCap.value} khách) vượt giới hạn khai thác/phòng khả dụng (${upperLimit} khách). Vui lòng tải lại.`,
        breakdownSum,
      }
    }
  }

  return { contradictory: false, reason: null, breakdownSum }
}

/**
 * U303: Vietnamese diacritic-insensitive, case-insensitive, whitespace-normalized search helper.
 * Preserves special identifier characters (-, _, %) and never mutates displayed values.
 */
export function normalizeVietnameseSearchText(input: string | null | undefined): string {
  if (!input || typeof input !== 'string') return ''
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[Đđ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function matchesVietnameseSearch(haystack: string | null | undefined, query: string | null | undefined): boolean {
  const normQuery = normalizeVietnameseSearchText(query)
  if (!normQuery) return true
  const normHaystack = normalizeVietnameseSearchText(haystack)
  return normHaystack.includes(normQuery)
}

// ============================================================
// B03 — Create Cruise Preview Selection Identity
// ============================================================

export type CreateCruisePreviewSelection = {
  templateId: string
  templateVersionId: string
  shipId: string
  departureIso: string | null
  scopeCountry: string
}

export function buildCreateCruisePreviewKey(sel: CreateCruisePreviewSelection): string {
  return [
    sel.templateId.trim(),
    sel.templateVersionId.trim(),
    sel.shipId.trim(),
    (sel.departureIso ?? '').trim(),
    sel.scopeCountry.trim().toUpperCase(),
  ].join('|')
}

export function isCreatePreviewCurrent(
  preview: TemplateMaterializePreview | null,
  previewSelectionKey: string,
  currentSelection: CreateCruisePreviewSelection,
): boolean {
  if (!preview || !previewSelectionKey || !currentSelection.departureIso) return false
  const currentKey = buildCreateCruisePreviewKey(currentSelection)
  if (previewSelectionKey !== currentKey) return false
  return (
    preview.templateId === currentSelection.templateId
    && preview.templateVersionId === currentSelection.templateVersionId
    && preview.shipId === currentSelection.shipId
  )
}

// ============================================================
// B04 — Single Canonical Create Cruise Eligibility Evaluator
// ============================================================

export type CreateCruiseEligibilityInput = {
  templateId: string
  templateVersionId: string
  hasValidActiveVersion: boolean
  shipId: string
  departureIso: string | null
  scopeCountry: string
  preview: TemplateMaterializePreview | null
  previewSelectionKey: string
  availabilityError: string | null
  selectedAvailability: {
    shipId: string
    available: boolean
    feasibleGuestUpperBound: number
    shipOperatingCapacity: number
    availableCabinCapacity?: number
    cabinBreakdown?: readonly { availableCapacity: number }[]
    unavailabilityReasons: readonly string[]
  } | null
  code: string
  title: string
  maxPassengersRaw: string
  saleOpenIso: string | null
  saleCloseIso: string | null
  creating: boolean
  createUncertain?: boolean
}

export type CreateCruiseEligibilityResult = {
  canSubmit: boolean
  canOpenCreateStep: boolean
  blockingReasons: readonly string[]
  warnings: readonly string[]
}

export type DateWindowValidationResult = {
  valid: boolean
  field: 'departure' | 'saleOpen' | 'saleClose' | null
  error: string | null
}

const STRICT_LOCAL_DT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/

export function parseStrictIctDateTimeLocal(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  const m = STRICT_LOCAL_DT_RE.exec(trimmed)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const hour = Number(m[4])
  const minute = Number(m[5])
  const second = m[6] ? Number(m[6]) : 0
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null
  }
  const dt = new Date(Date.UTC(year, month - 1, day))
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}+07:00`
}

export function validateCreateCruiseDateWindow(input: {
  departureIso: string | null
  saleOpenIso: string | null
  saleCloseIso: string | null
}): DateWindowValidationResult {
  if (!input.departureIso || !Number.isFinite(Date.parse(input.departureIso))) {
    return { valid: false, field: 'departure', error: 'Thời điểm khởi hành không hợp lệ.' }
  }
  if (!input.saleOpenIso || !Number.isFinite(Date.parse(input.saleOpenIso))) {
    return { valid: false, field: 'saleOpen', error: 'Vui lòng nhập thời điểm mở bán dự kiến hợp lệ.' }
  }
  if (!input.saleCloseIso || !Number.isFinite(Date.parse(input.saleCloseIso))) {
    return { valid: false, field: 'saleClose', error: 'Vui lòng nhập thời điểm đóng bán dự kiến hợp lệ.' }
  }
  const openMs = Date.parse(input.saleOpenIso)
  const closeMs = Date.parse(input.saleCloseIso)
  const depMs = Date.parse(input.departureIso)
  if (closeMs <= openMs) {
    return { valid: false, field: 'saleClose', error: 'Thời điểm đóng bán phải sau thời điểm mở bán.' }
  }
  if (closeMs > depMs) {
    return { valid: false, field: 'saleClose', error: 'Thời điểm đóng bán phải trước hoặc bằng thời điểm khởi hành.' }
  }
  return { valid: true, field: null, error: null }
}

export function evaluateCreateCruiseEligibility(
  input: CreateCruiseEligibilityInput,
): CreateCruiseEligibilityResult {
  const blockingReasons: string[] = []
  const warnings: string[] = []

  if (!input.templateId) {
    blockingReasons.push('Chưa chọn khung chuyến đang áp dụng.')
  }
  if (!input.templateVersionId || !input.hasValidActiveVersion) {
    blockingReasons.push('Chưa chọn phiên bản khung chuyến hợp lệ đang áp dụng.')
  }
  if (!input.shipId) {
    blockingReasons.push('Chưa chọn tàu dự kiến khai thác.')
  }
  if (!input.departureIso) {
    blockingReasons.push('Thời điểm khởi hành chưa hợp lệ.')
  }

  const previewCurrent = isCreatePreviewCurrent(
    input.preview,
    input.previewSelectionKey,
    {
      templateId: input.templateId,
      templateVersionId: input.templateVersionId,
      shipId: input.shipId,
      departureIso: input.departureIso,
      scopeCountry: input.scopeCountry,
    },
  )

  if (!previewCurrent || !input.preview) {
    blockingReasons.push('Cần chạy "Xem trước lịch trình" khớp với lựa chọn hiện tại trước khi khởi tạo.')
  } else {
    if (input.preview.overallStatus === 'BLOCKED') {
      blockingReasons.push('Hải trình từ khung chuyến đang có điểm chặn cấu trúc.')
    } else if (input.preview.overallStatus === 'UNKNOWN') {
      blockingReasons.push('Chưa đủ dữ liệu để xác minh tính khả thi của lịch trình dự kiến.')
    } else if (input.preview.overallStatus === 'WARNING') {
      warnings.push('Hải trình có lưu ý cần rà soát sau khi khởi tạo bản nháp.')
    }
  }

  if (input.availabilityError) {
    blockingReasons.push('Không thể kiểm tra sức chứa và khả dụng của tàu.')
  } else if (!input.selectedAvailability || input.selectedAvailability.shipId !== input.shipId) {
    blockingReasons.push('Chưa có kết quả xác minh khả dụng cho tàu đang chọn.')
  } else {
    if (!input.selectedAvailability.available) {
      blockingReasons.push('Tàu đang chọn không khả dụng trong khung ngày khởi hành.')
    }
    const contradiction = detectAvailabilityCapacityContradiction(input.selectedAvailability)
    if (contradiction.contradictory && contradiction.reason) {
      blockingReasons.push(contradiction.reason)
    }
    const feasibleCap = resolveNonNegativeIntCapacity(input.selectedAvailability.feasibleGuestUpperBound)
    if (feasibleCap.kind !== 'value' || feasibleCap.value < 1) {
      blockingReasons.push('Tàu hiện có 0 khách khả thi hoặc thiếu dữ liệu sức chứa khả dụng.')
    }
  }

  const canOpenCreateStep = previewCurrent && Boolean(input.preview)

  if (!input.code.trim()) {
    blockingReasons.push('Vui lòng nhập mã chuyến du thuyền.')
  }
  if (!input.title.trim()) {
    blockingReasons.push('Vui lòng nhập tên chuyến du thuyền.')
  }

  const trimmedMax = input.maxPassengersRaw.trim()
  const maxPax = /^\d+$/.test(trimmedMax) ? Number(trimmedMax) : Number.NaN
  if (!Number.isSafeInteger(maxPax) || maxPax < 1) {
    blockingReasons.push('Sức chứa khách tối đa phải là số nguyên dương (>= 1).')
  } else if (
    input.selectedAvailability
    && input.selectedAvailability.shipId === input.shipId
    && Number.isSafeInteger(input.selectedAvailability.feasibleGuestUpperBound)
    && input.selectedAvailability.feasibleGuestUpperBound >= 1
    && maxPax > input.selectedAvailability.feasibleGuestUpperBound
  ) {
    blockingReasons.push(
      `Sức chứa khách tối đa (${maxPax}) vượt quá trần khách khả thi của tàu (${input.selectedAvailability.feasibleGuestUpperBound} khách).`,
    )
  }

  if (!input.saleOpenIso || !input.saleCloseIso) {
    blockingReasons.push('Vui lòng nhập đầy đủ thời điểm mở bán và đóng bán dự kiến.')
  } else {
    const openMs = Date.parse(input.saleOpenIso)
    const closeMs = Date.parse(input.saleCloseIso)
    const depMs = input.preview ? Date.parse(input.preview.departureAt) : Number.NaN
    if (!Number.isFinite(openMs) || !Number.isFinite(closeMs)) {
      blockingReasons.push('Thời gian mở/đóng bán không hợp lệ.')
    } else if (closeMs <= openMs) {
      blockingReasons.push('Thời điểm đóng bán phải sau thời điểm mở bán.')
    } else if (Number.isFinite(depMs) && closeMs > depMs) {
      blockingReasons.push('Thời điểm đóng bán phải trước hoặc bằng thời điểm khởi hành.')
    }
  }

  if (input.createUncertain) {
    blockingReasons.push('Chưa xác nhận được kết quả tạo chuyến. Hãy kiểm tra danh sách chuyến trước khi tạo lại.')
  }

  return {
    canSubmit: blockingReasons.length === 0 && !input.creating && !input.createUncertain,
    canOpenCreateStep,
    blockingReasons,
    warnings,
  }
}

export type StudioReadinessPresentationStatus =
  | 'Đã đáp ứng'
  | 'Cần bổ sung'
  | 'Cần kiểm tra'
  | 'Chưa xác định'

export function mapReadinessCheckStatusVi(status: string | null | undefined): {
  label: StudioReadinessPresentationStatus
  tone: 'success' | 'danger' | 'warning' | 'neutral'
} {
  if (status === 'PASS') return { label: 'Đã đáp ứng', tone: 'success' }
  if (status === 'BLOCKED' || status === 'FAIL') return { label: 'Cần bổ sung', tone: 'danger' }
  if (status === 'WARNING') return { label: 'Cần kiểm tra', tone: 'warning' }
  return { label: 'Chưa xác định', tone: 'neutral' }
}

export type ReadinessBlockerActionMapping = {
  section: 'ship-time' | 'itinerary' | 'resources' | 'program' | 'packages' | 'pricing-economics' | 'review'
  groupLabel: string
  actionLabel: string
  canAct: boolean
  coordinationNote: string | null
}

/**
 * U313/U314: Maps readiness issue or group code to a permitted Studio section.
 * Never exposes an edit CTA to a section the current actor is not permitted to edit.
 */
export function mapReadinessIssueToAction(
  issueCodeOrGroup: string,
  actorMode: 'cm' | 'asm' | 'ops',
  cruiseStatus: string,
): ReadinessBlockerActionMapping {
  const key = (issueCodeOrGroup || '').toUpperCase()
  const isDraft = cruiseStatus === 'DRAFT'

  if (key.includes('CABIN') || key.includes('PRICE') || key.includes('PRICING') || key.includes('COST') || key.includes('ECON')) {
    const canAct = actorMode === 'cm' && isDraft
    return {
      section: 'pricing-economics',
      groupLabel: 'Giá phòng & dự toán',
      actionLabel: canAct ? 'Thiết lập giá & dự toán' : 'Xem giá & dự toán',
      canAct: actorMode === 'cm' || actorMode === 'ops',
      coordinationNote: actorMode === 'asm' ? 'Cần phối hợp với Quản lý chuyến để hoàn thiện bảng giá và chi phí.' : null,
    }
  }
  if (key.includes('ROUTE') || key.includes('ITINERARY') || key.includes('LEG') || key.includes('STOP') || key.includes('PORT')) {
    const canEdit = actorMode === 'cm' && isDraft
    return {
      section: 'itinerary',
      groupLabel: 'Hải trình',
      actionLabel: canEdit ? 'Kiểm tra hải trình' : 'Xem hải trình',
      canAct: true,
      coordinationNote: !canEdit && isDraft ? 'Cần phối hợp với Quản lý chuyến để điều chỉnh hải trình.' : null,
    }
  }
  if (key.includes('PACKAGE')) {
    const canEdit = (actorMode === 'asm' || actorMode === 'cm') && isDraft
    return {
      section: 'packages',
      groupLabel: 'Gói nghỉ dưỡng',
      actionLabel: canEdit ? 'Hoàn thiện gói dịch vụ' : 'Xem gói nghỉ dưỡng',
      canAct: true,
      coordinationNote: !canEdit && isDraft ? 'Cần phối hợp với Quản lý chuyến hoặc Quản lý hoạt động & dịch vụ để cập nhật gói.' : null,
    }
  }
  if (key.includes('PROGRAM') || key.includes('OFFERING') || key.includes('WINDOW') || key.includes('SHORE') || key.includes('ACTIVITY')) {
    const canEdit = (actorMode === 'asm' || actorMode === 'cm') && isDraft
    return {
      section: 'program',
      groupLabel: 'Chương trình dịch vụ',
      actionLabel: canEdit ? 'Bổ sung chương trình' : 'Xem chương trình',
      canAct: true,
      coordinationNote: !canEdit && isDraft ? 'Cần phối hợp với Quản lý chuyến hoặc Quản lý hoạt động & dịch vụ để bố trí chương trình.' : null,
    }
  }
  if (key.includes('CREW') || key.includes('TEAM') || key.includes('ASSIGN') || key.includes('WEATHER') || key.includes('RESOURCE')) {
    const canEdit = (actorMode === 'cm' || actorMode === 'ops') && isDraft
    return {
      section: 'resources',
      groupLabel: 'Phân công & nguồn lực',
      actionLabel: canEdit ? 'Kiểm tra nguồn lực' : 'Xem nguồn lực',
      canAct: true,
      coordinationNote: actorMode === 'asm' ? 'Cần phối hợp với Quản lý chuyến hoặc Quản lý vận hành về đội ngũ/phân công.' : null,
    }
  }
  if (key.includes('SHIP') || key.includes('TIME') || key.includes('CAPACITY') || key.includes('AVAIL')) {
    const canEdit = actorMode === 'cm' && isDraft
    return {
      section: 'ship-time',
      groupLabel: 'Tàu và thời gian',
      actionLabel: canEdit ? 'Kiểm tra tàu & thời gian' : 'Xem tàu & thời gian',
      canAct: true,
      coordinationNote: !canEdit && isDraft ? 'Cần phối hợp với Quản lý chuyến để rà soát tàu và thời gian.' : null,
    }
  }
  return {
    section: 'review',
    groupLabel: 'Rà soát kế hoạch',
    actionLabel: 'Mở rà soát kế hoạch',
    canAct: true,
    coordinationNote: null,
  }
}

// ============================================================
// U401 & U402 — Unified Fail-Closed Readiness Presentation
// ============================================================

export type UnifiedReadinessState =
  | 'loading'
  | 'unavailable'
  | 'inconsistent'
  | 'needs-attention'
  | 'ready-with-warnings'
  | 'ready'

export type UnifiedReadinessPresentation = {
  state: UnifiedReadinessState
  shortLabel: string
  blockerCount: number
  warningCount: number
  blockers: readonly FeasibilityIssue[]
  warnings: readonly FeasibilityIssue[]
  sidebarBadge: string | undefined
}

/**
 * Single canonical readiness presentation selector shared by Studio Meta Bar,
 * Contextual Sidebar, Overview, and Review Tab (U401/U402).
 * Merges readiness.issues AND readiness.blockers with entity-aware deduplication
 * so blockers are never dropped and two entities with the same code are never collapsed.
 */
export function deriveStudioReadinessPresentation(input: {
  readiness: CruiseReadiness | null
  loading?: boolean
  error?: string | null
  cruiseStatus?: string | null
}): UnifiedReadinessPresentation {
  if (input.error) {
    return {
      state: 'unavailable',
      shortLabel: 'Chưa xác định',
      blockerCount: 0,
      warningCount: 0,
      blockers: [],
      warnings: [],
      sidebarBadge: '!',
    }
  }
  if (!input.readiness) {
    return {
      state: input.loading ? 'loading' : 'unavailable',
      shortLabel: input.loading ? 'Đang kiểm tra…' : 'Chưa xác định',
      blockerCount: 0,
      warningCount: 0,
      blockers: [],
      warnings: [],
      sidebarBadge: undefined,
    }
  }

  const r = input.readiness
  const mergedBlockers: FeasibilityIssue[] = []
  const seenBlockerKeys = new Set<string>()
  const pushBlocker = (item: FeasibilityIssue) => {
    const key = `${item.code.toUpperCase()}|${item.entityId ?? ''}|${item.message.trim().toLowerCase()}`
    if (seenBlockerKeys.has(key)) return
    seenBlockerKeys.add(key)
    mergedBlockers.push(item)
  }

  for (const iss of r.issues ?? []) {
    if (iss.severity === 'BLOCKER') {
      pushBlocker(iss)
    }
  }
  for (let i = 0; i < (r.blockers ?? []).length; i += 1) {
    const b = r.blockers[i] as string | { code?: string; message?: string; entityId?: string | null }
    const msg = typeof b === 'string' ? b : (b.message ?? b.code ?? '')
    const code = typeof b === 'string' ? `BLOCKER_${i}` : (b.code ?? `BLOCKER_${i}`)
    const entityId = typeof b === 'string' ? null : (b.entityId ?? null)
    if (!msg.trim()) continue
    // Avoid duplicating exact same message already captured from issues[]
    const alreadyHasMsg = mergedBlockers.some(x => x.message.trim().toLowerCase() === msg.trim().toLowerCase() && (x.entityId ?? null) === entityId)
    if (!alreadyHasMsg) {
      pushBlocker({ code, severity: 'BLOCKER', entityId, message: msg })
    }
  }

  const warnings: FeasibilityIssue[] = (r.issues ?? []).filter(iss => iss.severity === 'WARNING')

  // Contradiction: planningReady=true while blockers still exist
  if (r.planningReady && mergedBlockers.length > 0) {
    return {
      state: 'inconsistent',
      shortLabel: `${mergedBlockers.length} điểm chặn`,
      blockerCount: mergedBlockers.length,
      warningCount: warnings.length,
      blockers: mergedBlockers,
      warnings,
      sidebarBadge: String(mergedBlockers.length),
    }
  }

  // Fail-closed: planningReady=false even if blocker list is empty
  if (!r.planningReady || mergedBlockers.length > 0) {
    const count = mergedBlockers.length
    return {
      state: 'needs-attention',
      shortLabel: count > 0 ? `${count} điểm chặn` : 'Cần kiểm tra điều kiện',
      blockerCount: count,
      warningCount: warnings.length,
      blockers: mergedBlockers,
      warnings,
      sidebarBadge: count > 0 ? String(count) : '!',
    }
  }

  if (warnings.length > 0) {
    return {
      state: 'ready-with-warnings',
      shortLabel: `Đạt điều kiện (${warnings.length} lưu ý)`,
      blockerCount: 0,
      warningCount: warnings.length,
      blockers: [],
      warnings,
      sidebarBadge: undefined,
    }
  }

  return {
    state: 'ready',
    shortLabel: 'Đạt điều kiện',
    blockerCount: 0,
    warningCount: 0,
    blockers: [],
    warnings: [],
    sidebarBadge: undefined,
  }
}

// ============================================================
// U405 & U411 — Human-Readable Itinerary Route Summary
// ============================================================

export function formatItineraryRouteSummary(
  stops: readonly { id?: string; portId: string; portCode: string }[],
  portById: ReadonlyMap<string, { name: string; code?: string }>,
): { headline: string; detail: string } {
  if (!stops || stops.length === 0) {
    return { headline: 'Chưa cấu hình hải trình', detail: '0 điểm dừng' }
  }
  const names = stops.map(s => portById.get(s.portId)?.name ?? s.portCode)
  const legCount = Math.max(0, stops.length - 1)
  const detail = `${stops.length} điểm dừng · ${legCount} chặng`
  if (names.length <= 4) {
    return { headline: names.join(' → '), detail }
  }
  return {
    headline: `${names[0]} → ${names[1]} → … (+${names.length - 3}) → ${names[names.length - 1]}`,
    detail,
  }
}

// ============================================================
// U406 — Unambiguous Vietnam 24h Date/Time Confirmation
// ============================================================

export function formatVietnamDateTimeConfirmation(localValue: string | null | undefined): string | null {
  const iso = parseStrictIctDateTimeLocal(localValue)
  if (!iso) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso)
  if (!m) return null
  return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]} (Giờ Việt Nam, 24h)`
}

// ============================================================
// R403–R404 — Authoritative Itinerary Sync Verification
// ============================================================

export type ItineraryCommitStopSnapshot = {
  readonly portId: string
  readonly arrivalAt: string
  readonly departureAt: string
}

export type ItineraryCommitSnapshot = {
  readonly cruiseId: string
  readonly actorKey: string
  readonly submittedRevision: number
  readonly stops: readonly ItineraryCommitStopSnapshot[]
}

export type ItinerarySyncVerificationOutcome =
  | 'confirmed'
  | 'not-applied'
  | 'diverged'
  | 'mismatched-cruise'

function sameTimestampMs(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  const msA = Date.parse(a)
  const msB = Date.parse(b)
  return Number.isFinite(msA) && Number.isFinite(msB) && msA === msB
}

/**
 * Verifies canonical GET /cruises/{id}/itinerary against the submitted snapshot.
 * GET 200 or revision increment alone is NEVER sufficient to confirm a write.
 */
export function verifyCommittedItineraryMatchesSnapshot(
  canonical: {
    readonly cruiseId: string
    readonly revision: number
    readonly stops: readonly { readonly portId: string; readonly arrivalAt: string; readonly departureAt: string }[]
  },
  snapshot: ItineraryCommitSnapshot,
): ItinerarySyncVerificationOutcome {
  if (canonical.cruiseId !== snapshot.cruiseId) return 'mismatched-cruise'
  const stopsMatch =
    canonical.stops.length === snapshot.stops.length
    && canonical.stops.every((s, idx) => {
      const target = snapshot.stops[idx]
      return (
        s.portId === target.portId
        && sameTimestampMs(s.arrivalAt, target.arrivalAt)
        && sameTimestampMs(s.departureAt, target.departureAt)
      )
    })
  if (stopsMatch && canonical.revision > snapshot.submittedRevision) {
    return 'confirmed'
  }
  if (canonical.revision === snapshot.submittedRevision) {
    return 'not-applied'
  }
  return 'diverged'
}

// ============================================================
// R409 — Natural Vietnamese Labels for Itinerary Affected Entities
// ============================================================

export function formatAffectedEntityTypeVi(entityType: string | null | undefined): string {
  switch ((entityType ?? '').trim().toUpperCase()) {
    case 'OFFERING_WINDOW':
      return 'Khung giờ phục vụ'
    case 'SHORE_ACTIVITY':
      return 'Hoạt động trên bờ'
    case 'SERVICE_PACKAGE':
      return 'Gói dịch vụ'
    case 'CREW_TEAM':
      return 'Đội ngũ vận hành'
    case 'WEATHER_REVIEW':
      return 'Đánh giá thời tiết'
    default:
      return 'Đối tượng liên quan'
  }
}

export function formatImpactKindVi(impactKind: string | null | undefined): string {
  switch ((impactKind ?? '').trim().toUpperCase()) {
    case 'SHIFTED':
      return 'Thay đổi thời gian'
    case 'REMOVED':
      return 'Cần gỡ bỏ'
    case 'INVALIDATED':
      return 'Cần rà soát lại'
    case 'AFFECTED':
      return 'Chịu ảnh hưởng'
    case 'REMAP_REQUIRED':
      return 'Cần gán lại điểm dừng'
    default:
      return 'Cần kiểm tra'
  }
}

// ============================================================
// B10 — Returned Plan & Decision Consistency
// ============================================================

export function isReturnedReviewDecision(decision: string | null | undefined): boolean {
  return decision === 'RETURNED' || decision === 'REJECTED'
}

export function getActiveReturnedPlanEvent(
  cruise: Pick<CruiseDetail, 'status' | 'latestReviewEvent'> | null | undefined,
): CruiseReviewEventView | null {
  if (!cruise || cruise.status !== 'DRAFT') return null
  const ev = cruise.latestReviewEvent
  if (!ev || !isReturnedReviewDecision(ev.decision)) return null
  if (!ev.reason || !ev.reason.trim()) return null
  return ev
}

// ============================================================
// B07 — Safe Internal Return Context Helpers
// ============================================================

const SENSITIVE_QUERY_KEYS = new Set(['token', 'access_token', 'password', 'secret', 'auth', 'key'])

export function returnUrlStorageKey(actorMode: 'cm' | 'asm' | 'ops'): string {
  return `casms.ui.cruisesList.returnUrl.${actorMode}`
}

export function sanitizeInternalReturnPath(
  raw: string | null | undefined,
  allowedBasePath: string,
  extraAllowedPrefixes: readonly string[] = [],
): string {
  if (!raw || typeof raw !== 'string') return allowedBasePath
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.includes('..')) {
    return allowedBasePath
  }
  try {
    const parsed = new URL(trimmed, 'http://local.invalid')
    if (parsed.origin !== 'http://local.invalid') return allowedBasePath
    const allowedExact = parsed.pathname === allowedBasePath
    const allowedPrefix = extraAllowedPrefixes.some(
      prefix => parsed.pathname === prefix || parsed.pathname.startsWith(`${prefix}/`),
    )
    if (!allowedExact && !allowedPrefix) return allowedBasePath
    const cleanParams = new URLSearchParams()
    for (const [k, v] of parsed.searchParams.entries()) {
      if (SENSITIVE_QUERY_KEYS.has(k.toLowerCase())) continue
      cleanParams.append(k, v)
    }
    const qs = cleanParams.toString()
    return qs ? `${parsed.pathname}?${qs}` : parsed.pathname
  } catch {
    return allowedBasePath
  }
}
