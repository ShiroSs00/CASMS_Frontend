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

  const trimmedCode = input.code.trim()
  if (!trimmedCode) {
    blockingReasons.push('Vui lòng nhập mã chuyến du thuyền.')
  } else if (!isValidPlanningCode(trimmedCode)) {
    blockingReasons.push('Mã chuyến chỉ gồm chữ hoa, số, dấu gạch ngang (-), gạch dưới (_) hoặc chấm (.), dài tối đa 60 ký tự.')
  }
  const trimmedTitle = input.title.trim()
  if (!trimmedTitle) {
    blockingReasons.push('Vui lòng nhập tên chuyến du thuyền.')
  } else if (trimmedTitle.length > 200) {
    blockingReasons.push('Tên chuyến du thuyền không được vượt quá 200 ký tự.')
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
  if (status === 'BLOCKED' || status === 'BLOCKER' || status === 'FAIL') return { label: 'Cần bổ sung', tone: 'danger' }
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
  | 'closed'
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
  const issueCodeMsgCounts = new Map<string, number>()
  const issueMsgCounts = new Map<string, number>()
  const pushBlocker = (item: FeasibilityIssue) => {
    const key = `${item.code.toUpperCase()}|${item.entityId ?? ''}|${item.message.trim().toLowerCase()}`
    if (seenBlockerKeys.has(key)) return
    seenBlockerKeys.add(key)
    mergedBlockers.push(item)
  }

  for (const iss of r.issues ?? []) {
    if (iss.severity === 'BLOCKER') {
      const before = mergedBlockers.length
      pushBlocker(iss)
      if (mergedBlockers.length > before) {
        const normMsg = iss.message.trim().toLowerCase()
        const cmKey = `${iss.code.toUpperCase()}|${normMsg}`
        issueCodeMsgCounts.set(cmKey, (issueCodeMsgCounts.get(cmKey) ?? 0) + 1)
        issueMsgCounts.set(normMsg, (issueMsgCounts.get(normMsg) ?? 0) + 1)
      }
    }
  }
  for (let i = 0; i < (r.blockers ?? []).length; i += 1) {
    const b = r.blockers[i] as string | { code?: string; message?: string; entityId?: string | null }
    const msg = typeof b === 'string' ? b : (b.message ?? b.code ?? '')
    const code = typeof b === 'string' ? `BLOCKER_${i}` : (b.code ?? `BLOCKER_${i}`)
    const entityId = typeof b === 'string' ? null : (b.entityId ?? null)
    if (!msg.trim()) continue
    const normMsg = msg.trim().toLowerCase()
    const cmKey = `${code.toUpperCase()}|${normMsg}`
    // GĐ4-R2-P0-09: BE CruisePlanningService emits mismatched entityId between issues[] (null / offeringId)
    // and blockers[] (cruiseId / windowId) for the same blocker — consume 1-to-1 by (code, message) or message.
    const cmCount = issueCodeMsgCounts.get(cmKey) ?? 0
    if (cmCount > 0) {
      issueCodeMsgCounts.set(cmKey, cmCount - 1)
      const mCount = issueMsgCounts.get(normMsg) ?? 0
      if (mCount > 0) issueMsgCounts.set(normMsg, mCount - 1)
      continue
    }
    if (typeof b === 'string') {
      const mCount = issueMsgCounts.get(normMsg) ?? 0
      if (mCount > 0) {
        issueMsgCounts.set(normMsg, mCount - 1)
        continue
      }
    }
    pushBlocker({ code, severity: 'BLOCKER', entityId, message: msg })
  }

  const warnings: FeasibilityIssue[] = (r.issues ?? []).filter(iss => iss.severity === 'WARNING')

  // Terminal closed cruises (BE-03: CANCELLED / COMPLETED return planningReady=false, approvalReady=false, blockers=[])
  if (input.cruiseStatus === 'CANCELLED' || input.cruiseStatus === 'COMPLETED') {
    return {
      state: 'closed',
      shortLabel: input.cruiseStatus === 'CANCELLED' ? 'Đã hủy' : 'Hoàn thành',
      blockerCount: 0,
      warningCount: warnings.length,
      blockers: [],
      warnings,
      sidebarBadge: undefined,
    }
  }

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
  readonly earliestDisembarkAt?: string | null
  readonly allAboardDeadlineAt?: string | null
  readonly shipPortFeeVnd?: number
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

function sameNullableTimestampMs(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a && !b) return true
  return sameTimestampMs(a, b)
}

/**
 * Verifies canonical GET /cruises/{id}/itinerary against the submitted snapshot.
 * GET 200 or revision increment alone is NEVER sufficient to confirm a write.
 */
export function verifyCommittedItineraryMatchesSnapshot(
  canonical: {
    readonly cruiseId: string
    readonly revision: number
    readonly stops: readonly {
      readonly portId: string
      readonly arrivalAt: string
      readonly departureAt: string
      readonly earliestDisembarkAt?: string | null
      readonly allAboardDeadlineAt?: string | null
      readonly shipPortFeeVnd?: number
    }[]
  },
  snapshot: ItineraryCommitSnapshot,
): ItinerarySyncVerificationOutcome {
  if (canonical.cruiseId !== snapshot.cruiseId) return 'mismatched-cruise'
  const stopsMatch =
    canonical.stops.length === snapshot.stops.length
    && canonical.stops.every((s, idx) => {
      const target = snapshot.stops[idx]
      const shoreMatches =
        (target.earliestDisembarkAt === undefined || sameNullableTimestampMs(s.earliestDisembarkAt, target.earliestDisembarkAt))
        && (target.allAboardDeadlineAt === undefined || sameNullableTimestampMs(s.allAboardDeadlineAt, target.allAboardDeadlineAt))
        && (target.shipPortFeeVnd === undefined || (s.shipPortFeeVnd ?? 0) === target.shipPortFeeVnd)
      return (
        s.portId === target.portId
        && sameTimestampMs(s.arrivalAt, target.arrivalAt)
        && sameTimestampMs(s.departureAt, target.departureAt)
        && shoreMatches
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
    case 'CRUISE':
      return 'Hồ sơ chuyến'
    case 'CRUISE_TEAM':
    case 'CREW_TEAM':
      return 'Đội ngũ vận hành'
    case 'CRUISE_OFFERING':
      return 'Dịch vụ / hoạt động trên chuyến'
    case 'SHORE_ACTIVITY':
      return 'Hoạt động trên bờ'
    case 'SERVICE_PACKAGE':
      return 'Gói dịch vụ'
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
    case 'REMOVED_BY_REQUEST':
      return 'Sẽ gỡ bỏ theo yêu cầu'
    case 'ORPHANED':
    case 'REMAP_REQUIRED':
      return 'Cần gán lại điểm dừng hoặc gỡ bỏ'
    case 'STOP_NOT_ELIGIBLE':
      return 'Điểm dừng không còn hỗ trợ lên bờ'
    case 'LOCATION_MISMATCH':
      return 'Lệch địa điểm cảng dừng'
    case 'CONFLICT':
      return 'Xung đột thời gian'
    case 'CONTRACT_OUT_OF_RANGE':
      return 'Ngoài hiệu lực hợp đồng'
    case 'RATE_OUT_OF_RANGE':
      return 'Ngoài hiệu lực đơn giá'
    case 'INVALIDATED':
      return 'Cần rà soát lại'
    case 'AFFECTED':
      return 'Chịu ảnh hưởng'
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

// ============================================================
// FE-PLAN-01..06 — Tour & Cruise Setup Integrity Helpers
// ============================================================

/**
 * FE-PLAN-02: Compute next unique offering_window.seq without colliding after deletions.
 */
export function computeNextOfferingWindowSeq(
  windows: readonly { cruiseOfferingId: string; seq: number }[],
  cruiseOfferingId: string,
): number {
  let maxSeq = 0
  for (const w of windows) {
    if (w.cruiseOfferingId === cruiseOfferingId && Number.isSafeInteger(w.seq) && w.seq > maxSeq) {
      maxSeq = w.seq
    }
  }
  return maxSeq + 1
}

/**
 * FE-PLAN-03: Suggest tour window capacity strictly from confirmed/requested positive integers
 * without fabricating hardcoded 20/24 defaults.
 */
export function resolveInitialTourWindowCapacity(
  confirmedCapacity: number | null | undefined,
  requestedHeadcountRaw: string | number | null | undefined,
): string {
  const validConfirmed =
    typeof confirmedCapacity === 'number' && Number.isSafeInteger(confirmedCapacity) && confirmedCapacity >= 1
      ? confirmedCapacity
      : null
  const parsedReq =
    typeof requestedHeadcountRaw === 'number'
      ? (Number.isSafeInteger(requestedHeadcountRaw) && requestedHeadcountRaw >= 1 ? requestedHeadcountRaw : null)
      : typeof requestedHeadcountRaw === 'string' && /^\d+$/.test(requestedHeadcountRaw.trim())
        ? (() => {
            const n = Number(requestedHeadcountRaw.trim())
            return Number.isSafeInteger(n) && n >= 1 ? n : null
          })()
        : null

  if (validConfirmed !== null && parsedReq !== null) {
    return String(Math.min(validConfirmed, parsedReq))
  }
  if (validConfirmed !== null) return String(validConfirmed)
  if (parsedReq !== null) return String(parsedReq)
  return ''
}

/**
 * FE-PLAN-03: Pick default cruisePortId when opening the "Thêm khung giờ" modal.
 * Onboard / ship-included offerings MUST default to '' (unattached to a port stop) so they
 * never accidentally inherit Stop #1 (where arrival == departure causes 400).
 */
export function resolveDefaultWindowStopId(params: {
  offering: { id: string; offeringId: string; sourceKind: string }
  stops: readonly { id: string; shoreAccessApplicable?: boolean }[]
  existingWindows: readonly { cruiseOfferingId: string; cruisePortId: string | null }[]
  shoreOfferingIds: ReadonlySet<string>
  onboardOfferingIds?: ReadonlySet<string>
}): string {
  if (params.offering.sourceKind === 'SHIP_INCLUDED') return ''
  if (params.onboardOfferingIds?.has(params.offering.offeringId)) return ''
  const existingForOffering = params.existingWindows.filter(w => w.cruiseOfferingId === params.offering.id)
  const existingStopId = existingForOffering.find(w => w.cruisePortId && params.stops.some(s => s.id === w.cruisePortId))?.cruisePortId
  if (existingStopId) return existingStopId
  if (params.shoreOfferingIds.has(params.offering.offeringId)) {
    return params.stops.find(s => s.shoreAccessApplicable)?.id ?? params.stops[0]?.id ?? ''
  }
  return ''
}

/**
 * FE-PLAN-04 & FE-PLAN-05: Filter confirmed directional route legs matching exact (origin -> destination).
 */
export function findMatchingConfirmedRouteLegs<
  T extends { id: string; status: string; originPortId: string; destinationPortId: string },
>(
  routeLegs: readonly T[],
  originPortId: string,
  destinationPortId: string,
): readonly T[] {
  if (!originPortId || !destinationPortId) return []
  return routeLegs.filter(
    rl =>
      rl.status === 'CONFIRMED'
      && rl.originPortId === originPortId
      && rl.destinationPortId === destinationPortId,
  )
}

/**
 * FE-PLAN-04: Generate valid default stop offsets for a new template version, keeping 1-day templates on Day 1.
 */
export function resolveDefaultTemplateVersionStops(
  ports: readonly { id: string }[],
  durationDays: number,
): readonly {
  portId: string
  arrivalOffsetMinutes: number
  departureOffsetMinutes: number
  shipPortFeeVnd: number
}[] {
  const p1 = ports[0]?.id ?? ''
  const p2 = ports[1]?.id ?? p1
  const safeDays = Number.isSafeInteger(durationDays) && durationDays >= 1 ? Math.min(30, durationDays) : 1
  if (safeDays === 1) {
    return [
      { portId: p1, arrivalOffsetMinutes: 0, departureOffsetMinutes: 0, shipPortFeeVnd: 2_000_000 },
      { portId: p2, arrivalOffsetMinutes: 180, departureOffsetMinutes: 420, shipPortFeeVnd: 2_500_000 },
      { portId: p1, arrivalOffsetMinutes: 600, departureOffsetMinutes: 600, shipPortFeeVnd: 2_000_000 },
    ]
  }
  const endOffset = (safeDays - 1) * 1440
  return [
    { portId: p1, arrivalOffsetMinutes: 0, departureOffsetMinutes: 0, shipPortFeeVnd: 2_000_000 },
    { portId: p2, arrivalOffsetMinutes: 240, departureOffsetMinutes: 720, shipPortFeeVnd: 2_500_000 },
    { portId: p1, arrivalOffsetMinutes: endOffset, departureOffsetMinutes: endOffset, shipPortFeeVnd: 2_000_000 },
  ]
}

export type TemplateVersionStopDraftInput = {
  portId: string
  arrivalOffsetMinutes: number | null
  departureOffsetMinutes: number | null
  disembarkPrepRaw: string
  allAboardBufferRaw: string
  shipPortFeeRaw: string
}

export type TemplateVersionValidationResult =
  | {
      valid: true
      durationDays: number
      durationNights: number
      stops: readonly {
        seq: number
        portId: string
        arrivalOffsetMinutes: number
        departureOffsetMinutes: number
        disembarkPrepMinutes: number | null
        allAboardBufferMinutes: number | null
        shipPortFeeVnd: number
      }[]
    }
  | {
      valid: false
      error: string
    }

function parseOptionalNonNegInt(raw: string): { ok: boolean; value: number | null } {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, value: null }
  if (!/^\d+$/.test(trimmed)) return { ok: false, value: null }
  const n = Number(trimmed)
  if (!Number.isSafeInteger(n) || n < 0) return { ok: false, value: null }
  return { ok: true, value: n }
}

/**
 * FE-PLAN-04: Canonical client-side validation for creating a template version.
 */
export function validateTemplateVersionDraft(params: {
  durationDaysRaw: string
  durationNightsRaw: string
  stops: readonly TemplateVersionStopDraftInput[]
  legRouteIds: readonly string[]
  routeLegs: readonly { id: string; status: string; originPortId: string; destinationPortId: string }[]
}): TemplateVersionValidationResult {
  const daysRaw = params.durationDaysRaw.trim()
  const days = /^\d+$/.test(daysRaw) ? Number(daysRaw) : Number.NaN
  if (!Number.isSafeInteger(days) || days < 1 || days > 30) {
    return { valid: false, error: 'Số ngày phải là số nguyên từ 1 đến 30.' }
  }
  const nightsRaw = params.durationNightsRaw.trim()
  const nights = /^\d+$/.test(nightsRaw) ? Number(nightsRaw) : Number.NaN
  if (!Number.isSafeInteger(nights) || nights < 0 || nights > days) {
    return { valid: false, error: `Số đêm phải là số nguyên từ 0 đến ${days}.` }
  }
  if (params.stops.length < 2) {
    return { valid: false, error: 'Phiên bản khung chuyến cần tối thiểu 2 điểm dừng.' }
  }

  const parsedStops: {
    seq: number
    portId: string
    arrivalOffsetMinutes: number
    departureOffsetMinutes: number
    disembarkPrepMinutes: number | null
    allAboardBufferMinutes: number | null
    shipPortFeeVnd: number
  }[] = []

  let prevDepOffset = -1
  for (let idx = 0; idx < params.stops.length; idx += 1) {
    const row = params.stops[idx]
    const numLabel = `#${idx + 1}`
    if (!row.portId) {
      return { valid: false, error: `Điểm dừng ${numLabel} chưa chọn cảng dừng.` }
    }
    if (row.arrivalOffsetMinutes === null || row.departureOffsetMinutes === null) {
      return { valid: false, error: `Điểm dừng ${numLabel} có giờ không đúng định dạng 24h HH:mm (00:00–23:59).` }
    }
    if (row.departureOffsetMinutes < row.arrivalOffsetMinutes) {
      return { valid: false, error: `Điểm dừng ${numLabel} có mốc rời trước mốc đến.` }
    }
    if (prevDepOffset >= 0 && row.arrivalOffsetMinutes <= prevDepOffset) {
      return {
        valid: false,
        error: `Điểm dừng ${numLabel} phải có mốc đến sau mốc rời của điểm dừng #${idx}.`,
      }
    }
    const disembark = parseOptionalNonNegInt(row.disembarkPrepRaw)
    if (!disembark.ok) {
      return { valid: false, error: `Điểm dừng ${numLabel}: thời gian chuẩn bị xuống bờ phải là số nguyên không âm.` }
    }
    const allAboard = parseOptionalNonNegInt(row.allAboardBufferRaw)
    if (!allAboard.ok) {
      return { valid: false, error: `Điểm dừng ${numLabel}: thời gian đệm trở lại tàu phải là số nguyên không âm.` }
    }
    const stayMin = row.departureOffsetMinutes - row.arrivalOffsetMinutes
    if ((disembark.value ?? 0) + (allAboard.value ?? 0) > stayMin) {
      return {
        valid: false,
        error: `Điểm dừng ${numLabel}: tổng thời gian chuẩn bị xuống bờ và đệm trở lại tàu vượt thời gian lưu cảng (${stayMin} phút).`,
      }
    }
    const fee = parseOptionalNonNegInt(row.shipPortFeeRaw)
    if (!fee.ok) {
      return { valid: false, error: `Điểm dừng ${numLabel}: phí cảng dự kiến phải là số nguyên không âm (VND).` }
    }
    parsedStops.push({
      seq: idx + 1,
      portId: row.portId,
      arrivalOffsetMinutes: row.arrivalOffsetMinutes,
      departureOffsetMinutes: row.departureOffsetMinutes,
      disembarkPrepMinutes: disembark.value,
      allAboardBufferMinutes: allAboard.value,
      shipPortFeeVnd: fee.value ?? 0,
    })
    prevDepOffset = row.departureOffsetMinutes
  }

  for (let idx = 0; idx < parsedStops.length - 1; idx += 1) {
    const legId = params.legRouteIds[idx]
    if (!legId) continue
    const leg = params.routeLegs.find(rl => rl.id === legId)
    const fromStop = parsedStops[idx]
    const toStop = parsedStops[idx + 1]
    if (
      !leg
      || leg.status !== 'CONFIRMED'
      || leg.originPortId !== fromStop.portId
      || leg.destinationPortId !== toStop.portId
    ) {
      return {
        valid: false,
        error: `Chặng nối #${idx + 1} → #${idx + 2} không khớp cặp cảng hoặc chưa ở trạng thái đã xác nhận.`,
      }
    }
  }

  return { valid: true, durationDays: days, durationNights: nights, stops: parsedStops }
}

/**
 * FE-PLAN-05: Compute inserted stop departure time strictly from earliest arrival + requestedStayMinutes,
 * clamped to candidateLatestDepartureAt only when keeping downstream schedule. Never inflates stay to consume all slack.
 */
export function computeInsertedStopDepartureIso(option: {
  mode: string
  candidateEarliestArrivalAt: string | null
  candidateLatestDepartureAt: string | null
  requestedStayMinutes: number
}): string | null {
  if (!option.candidateEarliestArrivalAt) return null
  const arrMs = Date.parse(option.candidateEarliestArrivalAt)
  if (!Number.isFinite(arrMs)) return null
  const stayMs = Math.max(0, option.requestedStayMinutes) * 60_000
  let depMs = arrMs + stayMs
  if (option.mode === 'KEEP_DOWNSTREAM_SCHEDULE' && option.candidateLatestDepartureAt) {
    const latestMs = Date.parse(option.candidateLatestDepartureAt)
    if (Number.isFinite(latestMs) && latestMs >= arrMs) {
      depMs = Math.min(depMs, latestMs)
    }
  }
  return new Date(depMs).toISOString()
}

/**
 * FE-PLAN-06: Resolve readable offering name for shore confirmations even before the offering is added to cruise program.
 */
export function resolveShoreConfirmationOfferingName(
  offeringId: string,
  offerings: readonly { offeringId: string; offeringName: string }[],
  shoreCandidates: readonly { offeringId: string; name: string }[],
  discoveryActivities?: readonly { offeringId: string; offeringName: string }[],
): string {
  const fromProgram = offerings.find(o => o.offeringId === offeringId)?.offeringName
  if (fromProgram?.trim()) return fromProgram
  const fromCatalog = shoreCandidates.find(c => c.offeringId === offeringId)?.name
  if (fromCatalog?.trim()) return fromCatalog
  const fromDiscovery = discoveryActivities?.find(a => a.offeringId === offeringId)?.offeringName
  if (fromDiscovery?.trim()) return fromDiscovery
  return 'Hoạt động trên bờ'
}

/**
 * FE-PLAN-01: Evaluate whether an approved commercial rate + active contract cover the cruise dates
 * for FULL_VOYAGE vs SCHEDULED_WINDOWS.
 */
export function evaluateOnboardRateCoverageForCruise(params: {
  effectiveFrom: string
  effectiveTo: string
  contractValidFrom: string
  contractValidTo: string
  cruiseDepartureDateVn: string
  cruiseReturnDateVn: string
  coverageMode: 'FULL_VOYAGE' | 'SCHEDULED_WINDOWS'
}): { compatible: boolean; coversFullVoyage: boolean; reason: string | null } {
  const { effectiveFrom, effectiveTo, contractValidFrom, contractValidTo, cruiseDepartureDateVn, cruiseReturnDateVn, coverageMode } = params
  const coversFullVoyage =
    contractValidFrom <= cruiseDepartureDateVn
    && contractValidTo >= cruiseReturnDateVn
    && effectiveFrom <= cruiseDepartureDateVn
    && effectiveTo >= cruiseReturnDateVn

  if (coverageMode === 'FULL_VOYAGE') {
    if (coversFullVoyage) return { compatible: true, coversFullVoyage: true, reason: null }
    return {
      compatible: false,
      coversFullVoyage: false,
      reason: 'Biểu giá hoặc hợp đồng không bao phủ trọn ngày khởi hành → trở về; hãy chọn biểu giá khác hoặc chuyển sang chế độ Theo khung phục vụ.',
    }
  }
  const overlapsVoyage =
    contractValidFrom <= cruiseReturnDateVn
    && contractValidTo >= cruiseDepartureDateVn
    && effectiveFrom <= cruiseReturnDateVn
    && effectiveTo >= cruiseDepartureDateVn
  if (overlapsVoyage) {
    return { compatible: true, coversFullVoyage, reason: null }
  }
  return {
    compatible: false,
    coversFullVoyage: false,
    reason: 'Biểu giá hoặc hợp đồng không giao với khoảng thời gian khai thác của chuyến.',
  }
}

const PLANNING_CODE_RE = /^[A-Z0-9][A-Z0-9_.-]{0,59}$/

/**
 * GĐ4-P0-05 / GĐ4-P0-10: Matches BE CruisePlanningService / CatalogInput code() validation
 * (trimmed, uppercased, 1..60 chars starting with A-Z/0-9).
 */
export function isValidPlanningCode(code: string): boolean {
  const normalized = code.trim().toUpperCase()
  return PLANNING_CODE_RE.test(normalized)
}

/**
 * GĐ4-P0-09: Consistent semantic badge tone for CruiseStatus across list, Studio header & review tab.
 */
export function cruiseStatusTone(status: string): 'neutral' | 'info' | 'success' | 'warning' | 'error' {
  switch (status) {
    case 'PENDING_APPROVAL':
      return 'warning'
    case 'APPROVED':
      return 'info'
    case 'IN_PROGRESS':
    case 'COMPLETED':
      return 'success'
    case 'CANCELLED':
      return 'error'
    default:
      return 'neutral'
  }
}

/**
 * GĐ4-P0-06 / GĐ4-P0-10: Shared Vietnamese translation for BE-derived cruise cost descriptions.
 */
export function formatCruiseCostDescriptionVi(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return '—'
  const crewMatch = /^Derived\s+(SHIP_CREW|HOUSEKEEPING_CREW)\s+rental(?:\s*\((\d+)\s*days?\))?/i.exec(trimmed)
  if (crewMatch) {
    const roleLabel = crewMatch[1].toUpperCase() === 'SHIP_CREW' ? 'đội thuyền viên' : 'đội buồng phòng'
    return crewMatch[2] ? `Thuê ${roleLabel} theo lịch (${crewMatch[2]} ngày)` : `Thuê ${roleLabel} theo lịch chuyến`
  }
  const fuelMatch = /^Estimated\s+fuel\s+allocation(?:\s+for\s+(.+))?$/i.exec(trimmed)
  if (fuelMatch) {
    return fuelMatch[1] ? `Dự toán nhiên liệu cho hải trình ${fuelMatch[1]}` : 'Dự toán nhiên liệu cho hải trình'
  }
  const portFeeMatch = /^Derived\s+(?:ship\s+)?port(?:[-\s]call)?\s+fee(?:s)?(?:\s+for\s+(.+))?$/i.exec(trimmed)
  if (portFeeMatch) {
    return portFeeMatch[1] ? `Phí cảng theo lịch dừng ${portFeeMatch[1]}` : 'Tổng phí cảng theo lịch trình'
  }
  return trimmed
}

/**
 * GĐ4-P0-01: Mirrors BE ReportingSettlementService.submitActualCost() — evidenceRef is strictly
 * required (1..255 chars) when submitting to Finance, while optional during draft updates.
 */
export function validateActualCostSubmitInput(params: {
  mode: 'draft' | 'submit'
  amountRaw: string
  evidenceRef: string
  note: string
}):
  | { ok: true; amountVnd: number; evidenceRef: string | null; note: string | null }
  | { ok: false; field: 'amount' | 'evidenceRef' | 'note'; error: string } {
  const trimmedAmt = params.amountRaw.trim()
  if (!/^\d+$/.test(trimmedAmt)) {
    return {
      ok: false,
      field: 'amount',
      error: 'Chi phí thực tế phải là số nguyên không âm (VND), không chứa dấu phân cách.',
    }
  }
  const amountVnd = Number(trimmedAmt)
  if (!Number.isSafeInteger(amountVnd) || amountVnd < 0) {
    return { ok: false, field: 'amount', error: 'Giá trị chi phí thực tế không hợp lệ.' }
  }
  const trimmedEvidence = params.evidenceRef.trim()
  const trimmedNote = params.note.trim()
  if (params.mode === 'submit') {
    if (!trimmedEvidence) {
      return {
        ok: false,
        field: 'evidenceRef',
        error: 'Vui lòng nhập mã chứng từ / hóa đơn tham chiếu trước khi nộp Bộ phận tài chính.',
      }
    }
    if (trimmedEvidence.length > 255) {
      return {
        ok: false,
        field: 'evidenceRef',
        error: 'Mã chứng từ / hóa đơn tham chiếu không được vượt quá 255 ký tự.',
      }
    }
    if (trimmedNote.length > 500) {
      return {
        ok: false,
        field: 'note',
        error: 'Ghi chú giải trình không được vượt quá 500 ký tự.',
      }
    }
    return { ok: true, amountVnd, evidenceRef: trimmedEvidence, note: trimmedNote || null }
  }
  return { ok: true, amountVnd, evidenceRef: null, note: null }
}

/**
 * GĐ4-P0-02: Mirrors BE CruisePlanningService.assignManager():
 * - ACTIVITY_SERVICE_MANAGER (by CM) and CRUISE_MANAGER (by OPS) use lockEditableCruise (DRAFT only).
 * - STAFF_MANAGER (by OPS) uses lockCruiseAndShip (allowed on DRAFT, PENDING_APPROVAL, APPROVED, IN_PROGRESS).
 */
export function canAssignCruiseRoleForStatus(
  actorMode: 'cm' | 'asm' | 'ops',
  assignmentType: 'ACTIVITY_SERVICE_MANAGER' | 'CRUISE_MANAGER' | 'STAFF_MANAGER',
  cruiseStatus: string,
): boolean {
  if (assignmentType === 'ACTIVITY_SERVICE_MANAGER') {
    return actorMode === 'cm' && cruiseStatus === 'DRAFT'
  }
  if (assignmentType === 'CRUISE_MANAGER') {
    return actorMode === 'ops' && cruiseStatus === 'DRAFT'
  }
  return (
    actorMode === 'ops'
    && (cruiseStatus === 'DRAFT'
      || cruiseStatus === 'PENDING_APPROVAL'
      || cruiseStatus === 'APPROVED'
      || cruiseStatus === 'IN_PROGRESS')
  )
}

/**
 * GĐ4-P0-03: Translates BE CommercialCatalog planning_blocker_reason codes for crew team options.
 */
export function formatCrewTeamPlanningBlockerVi(reason: string | null | undefined): string {
  switch ((reason ?? '').trim().toUpperCase()) {
    case 'SUPPLIER_NOT_ACTIVE':
      return 'Đối tác chưa ở trạng thái hoạt động'
    case 'CONTRACT_NOT_ACTIVE':
      return 'Hợp đồng chưa ở trạng thái đang hiệu lực'
    case 'CONTRACT_DATE_OUT_OF_RANGE':
      return 'Hợp đồng không bao phủ khung ngày chuyến'
    case 'TEAM_NOT_APPROVED':
      return 'Đội thuê ngoài chưa được phê duyệt'
    case 'RATE_NOT_APPROVED':
      return 'Đơn giá chưa được phê duyệt'
    case 'RATE_DATE_OUT_OF_RANGE':
      return 'Đơn giá nằm ngoài khung ngày chuyến'
    case 'OFFERING_NOT_ACTIVE':
      return 'Dịch vụ chưa ở trạng thái hoạt động'
    default:
      return 'Chưa đủ điều kiện áp dụng cho khung ngày chuyến'
  }
}

/**
 * GĐ4-R2-P1-05: Translates raw BE AffectedEntitySummary.detail strings (DTO fields, enums, English jargon)
 * into clean Vietnamese for the Itinerary Impact Preview table.
 */
export function formatAffectedEntityDetailVi(detail: string | null | undefined): string {
  const trimmed = (detail ?? '').trim()
  if (!trimmed) return 'Cần rà soát lại ảnh hưởng sau khi thay đổi hải trình.'
  const upper = trimmed.toUpperCase()
  if (upper === 'SHIP_CREW') return 'Đội thuyền viên vận hành cần kiểm tra lại thời hạn hợp đồng theo lịch mới.'
  if (upper === 'HOUSEKEEPING_CREW') return 'Đội buồng phòng & phục vụ cần kiểm tra lại thời hạn hợp đồng theo lịch mới.'
  if (/saleCloseAt/i.test(trimmed)) {
    return 'Thời điểm đóng bán hiện nằm sau giờ khởi hành mới. Cần điều chỉnh thời điểm đóng bán hoặc giờ khởi hành.'
  }
  let sanitized = trimmed
    .replace(/\bSHIP_CREW\b/g, 'đội thuyền viên')
    .replace(/\bHOUSEKEEPING_CREW\b/g, 'đội buồng phòng')
    .replace(/\bremap\/gỡ\b/gi, 'gán lại điểm dừng hoặc gỡ bỏ')
    .replace(/\bremap\b/gi, 'gán lại điểm dừng')
    .replace(/\bsaleCloseAt\b/gi, 'thời điểm đóng bán')
  if (/^[A-Z0-9_]+(?::[A-Z0-9_-]+)?$/.test(sanitized)) {
    sanitized = 'Cần kiểm tra lại hạng mục chịu ảnh hưởng sau khi thay đổi hải trình.'
  }
  return sanitized
}

export type TemplateStopTimingEvaluation = {
  readonly arrivalOffset: number | null
  readonly departureOffset: number | null
  readonly stayMinutes: number | null
  readonly arrivalError?: string
  readonly departureError?: string
  readonly hasError: boolean
}

/**
 * AUD-04: Normalizes flexible 24h clock input into canonical HH:mm ("8:30" -> "08:30", "9:5" -> "09:05",
 * "0830" -> "08:30", "830" -> "08:30", "8" -> "08:00"). Returns null if malformed or out of 00:00..23:59.
 */
export function normalizeFlexibleClockHm(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return null
  const colonMatch = /^(\d{1,2}):(\d{1,2})$/.exec(trimmed)
  if (colonMatch) {
    const h = Number(colonMatch[1])
    const m = Number(colonMatch[2])
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    }
    return null
  }
  const digitsMatch = /^(\d{1,4})$/.exec(trimmed)
  if (digitsMatch) {
    const digits = digitsMatch[1]
    let h: number
    let m: number
    if (digits.length <= 2) {
      h = Number(digits)
      m = 0
    } else if (digits.length === 3) {
      h = Number(digits.slice(0, 1))
      m = Number(digits.slice(1))
    } else {
      h = Number(digits.slice(0, 2))
      m = Number(digits.slice(2))
    }
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    }
  }
  return null
}

/**
 * AUD-04: Parses flexible (day >= 1, 24h clock) into total minutes offset from voyage start.
 * Returns null (never silently falls back to 00:00) when the time string is invalid.
 */
export function parseFlexibleClockToOffset(day: number, hhmm: string): number | null {
  const normalized = normalizeFlexibleClockHm(hhmm)
  if (!normalized) return null
  const [hStr, mStr] = normalized.split(':')
  const safeDay = Number.isFinite(day) && day >= 1 ? Math.trunc(day) : 1
  return (safeDay - 1) * 1440 + Number(hStr) * 60 + Number(mStr)
}

/**
 * AUD-03: Evaluates inline timing rules for all draft stops in a template version:
 * - arrivalTime / departureTime valid 24h clock
 * - departureOffset >= arrivalOffset for each stop
 * - arrivalOffset(i) > departureOffset(i-1) across consecutive stops
 */
export function evaluateTemplateStopTimingsInline(
  rows: readonly {
    arrivalDay: number
    arrivalTime: string
    departureDay: number
    departureTime: string
  }[],
): readonly TemplateStopTimingEvaluation[] {
  const results: TemplateStopTimingEvaluation[] = []
  let prevDepOffset: number | null = null
  for (let idx = 0; idx < rows.length; idx += 1) {
    const row = rows[idx]
    const arrivalOffset = parseFlexibleClockToOffset(row.arrivalDay, row.arrivalTime)
    const departureOffset = parseFlexibleClockToOffset(row.departureDay, row.departureTime)
    let arrivalError: string | undefined
    let departureError: string | undefined

    if (arrivalOffset === null) {
      arrivalError = 'Nhập giờ đến hợp lệ dạng 24h HH:mm (VD: 08:30).'
    } else if (prevDepOffset !== null && arrivalOffset <= prevDepOffset) {
      arrivalError = `Mốc đến phải sau mốc rời của điểm dừng #${idx}.`
    }

    if (departureOffset === null) {
      departureError = 'Nhập giờ rời hợp lệ dạng 24h HH:mm (VD: 12:00).'
    } else if (arrivalOffset !== null && departureOffset < arrivalOffset) {
      departureError = 'Mốc rời phải lớn hơn hoặc bằng mốc đến của điểm dừng này.'
    }

    const stayMinutes =
      arrivalOffset !== null && departureOffset !== null
        ? departureOffset - arrivalOffset
        : null

    results.push({
      arrivalOffset,
      departureOffset,
      stayMinutes,
      arrivalError,
      departureError,
      hasError: Boolean(arrivalError || departureError),
    })
    prevDepOffset = departureOffset
  }
  return results
}

/**
 * GĐ4-R2-P1-06: Exact BigInt HALF_UP commission calculation matching BE CruiseEconomicsEngine
 * (BigDecimal.multiply().setScale(0, RoundingMode.HALF_UP)), eliminating IEEE-754 1 VND drift.
 */
export function computeHalfUpCommissionVnd(
  priceVnd: number,
  commissionRate: number,
): { commissionVnd: number; supplierPayableVnd: number } {
  const safePrice = Number.isFinite(priceVnd) && priceVnd > 0 ? Math.round(priceVnd) : 0
  const safeRate = Number.isFinite(commissionRate) && commissionRate > 0 ? Math.min(1, commissionRate) : 0
  const scaledRate = BigInt(Math.round(safeRate * 1_000_000))
  const commissionVnd = Number((BigInt(safePrice) * scaledRate + 500_000n) / 1_000_000n)
  return {
    commissionVnd,
    supplierPayableVnd: Math.max(0, safePrice - commissionVnd),
  }
}
