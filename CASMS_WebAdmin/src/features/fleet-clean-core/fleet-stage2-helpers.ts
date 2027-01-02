/**
 * Pure Stage 2 Fleet, POS Scope, Onboard Placement & Port integrity helpers.
 * Zero React/DOM imports so Node regression tests (AUDIT-GD2) verify exact production logic.
 */

import type { FleetArea, FleetDailyAvailabilityWindow, FleetDevice, FleetOfferingLocation } from './fleet-api'

export type PosScopeReconciliation<T extends { offeringId: string }> = {
  uniquePlacements: readonly T[]
  validSelectedIds: readonly string[]
  removedStaleCount: number
}

/**
 * GĐ2-P0-02: Deduplicates eligible placements by offeringId and drops stale offeringIds
 * belonging to previous areas (which BE TripOperationsService rejects with HTTP 422).
 */
export function reconcilePosScopeSelection<T extends Pick<FleetOfferingLocation, 'offeringId'>>(
  eligiblePlacements: readonly T[],
  currentScopeOfferingIds: readonly string[],
): PosScopeReconciliation<T> {
  const seenOfferings = new Set<string>()
  const uniquePlacements: T[] = []
  for (const placement of eligiblePlacements) {
    if (!placement.offeringId || seenOfferings.has(placement.offeringId)) continue
    seenOfferings.add(placement.offeringId)
    uniquePlacements.push(placement)
  }

  const seenSelected = new Set<string>()
  const validSelectedIds: string[] = []
  let removedStaleCount = 0
  for (const id of currentScopeOfferingIds) {
    if (!id || seenSelected.has(id)) continue
    seenSelected.add(id)
    if (seenOfferings.has(id)) {
      validSelectedIds.push(id)
    } else {
      removedStaleCount += 1
    }
  }

  return { uniquePlacements, validSelectedIds, removedStaleCount }
}

/**
 * GĐ2-P0-03: Computes visible areas & pagination consistently across all pages when a deck filter is active.
 */
export function filterShipAreasForDisplay(params: {
  allUnfilteredAreas: readonly FleetArea[]
  pageItems: readonly FleetArea[]
  pageTotal: number
  page: number
  pageSize: number
  deckFilter: string
  query: string
}): {
  items: readonly FleetArea[]
  total: number
  totalPages: number
  currentPage: number
  isClientDeckFiltered: boolean
} {
  const safePageSize = Math.max(1, params.pageSize)
  const trimmedDeck = params.deckFilter.trim()
  if (!trimmedDeck) {
    const total = Math.max(0, params.pageTotal)
    const totalPages = Math.max(1, Math.ceil(total / safePageSize))
    return {
      items: params.pageItems,
      total,
      totalPages,
      currentPage: Math.min(Math.max(0, params.page), totalPages - 1),
      isClientDeckFiltered: false,
    }
  }

  const trimmedQuery = params.query.trim().toLowerCase()
  const source = params.allUnfilteredAreas.length > 0 ? params.allUnfilteredAreas : params.pageItems
  const matched = source.filter(area => {
    if (area.deckCode !== trimmedDeck) return false
    if (!trimmedQuery) return true
    return (
      area.name.toLowerCase().includes(trimmedQuery)
      || area.code.toLowerCase().includes(trimmedQuery)
    )
  })
  const total = matched.length
  const totalPages = Math.max(1, Math.ceil(total / safePageSize))
  const currentPage = Math.min(Math.max(0, params.page), totalPages - 1)
  const start = currentPage * safePageSize
  return {
    items: matched.slice(start, start + safePageSize),
    total,
    totalPages,
    currentPage,
    isClientDeckFiltered: true,
  }
}

const REGISTRATION_COUNTRY_LABELS: Readonly<Record<string, string>> = {
  VN: 'Việt Nam',
  SG: 'Singapore',
  MY: 'Malaysia',
  TH: 'Thái Lan',
  ID: 'Indonesia',
  PH: 'Philippines',
  KH: 'Campuchia',
  JP: 'Nhật Bản',
  KR: 'Hàn Quốc',
  CN: 'Trung Quốc',
  HK: 'Hồng Kông',
  TW: 'Đài Loan',
  AU: 'Úc',
  US: 'Hoa Kỳ',
  GB: 'Vương quốc Anh',
  FR: 'Pháp',
  IT: 'Ý',
  DE: 'Đức',
  NO: 'Na Uy',
  PA: 'Panama',
  BS: 'Bahamas',
  MT: 'Malta',
  MH: 'Quần đảo Marshall',
  LR: 'Liberia',
  BM: 'Bermuda',
}

export function formatRegistrationCountryLabel(code: string | null | undefined): string {
  if (!code || !code.trim()) return 'Chưa xác định'
  const upper = code.trim().toUpperCase()
  return REGISTRATION_COUNTRY_LABELS[upper] ?? upper
}

const STRICT_24H_HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/

function parseClockMinutes(hhmm: string): number | null {
  const m = STRICT_24H_HHMM.exec(hhmm.trim())
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

export type PlacementWindowsValidationResult =
  | { valid: true; windows: readonly FleetDailyAvailabilityWindow[] }
  | { valid: false; error: string }

/**
 * GĐ2-P0-06: Validates one or more daily availability windows (24h HH:mm, start < end, non-overlapping)
 * matching BE PlacementAvailabilityValidator.java.
 */
export function validatePlacementAvailabilityWindows(
  mode: 'UNCONFIGURED' | 'FULL_VOYAGE' | 'FIXED_DAILY_WINDOWS',
  drafts: readonly FleetDailyAvailabilityWindow[],
): PlacementWindowsValidationResult {
  if (mode !== 'FIXED_DAILY_WINDOWS') {
    return { valid: true, windows: [] }
  }
  if (drafts.length === 0) {
    return { valid: false, error: 'Cần cấu hình tối thiểu 1 khung giờ hoạt động hàng ngày.' }
  }
  const parsed: { startMin: number; endMin: number; startTime: string; endTime: string; index: number }[] = []
  for (let i = 0; i < drafts.length; i += 1) {
    const startRaw = (drafts[i]?.startTime ?? '').trim()
    const endRaw = (drafts[i]?.endTime ?? '').trim()
    const startMin = parseClockMinutes(startRaw)
    const endMin = parseClockMinutes(endRaw)
    if (startMin === null || endMin === null) {
      return {
        valid: false,
        error: `Khung giờ #${i + 1} chưa đúng định dạng 24h HH:mm (00:00–23:59).`,
      }
    }
    if (endMin <= startMin) {
      return {
        valid: false,
        error: `Khung giờ #${i + 1}: giờ đóng cửa (${endRaw}) phải sau giờ mở cửa (${startRaw}).`,
      }
    }
    parsed.push({ startMin, endMin, startTime: startRaw, endTime: endRaw, index: i + 1 })
  }

  const sorted = [...parsed].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1]
    const curr = sorted[i]
    if (curr.startMin < prev.endMin) {
      return {
        valid: false,
        error: `Khung giờ ${prev.startTime}–${prev.endTime} và ${curr.startTime}–${curr.endTime} đang bị chồng lấn.`,
      }
    }
  }

  return {
    valid: true,
    windows: sorted.map(w => ({ startTime: w.startTime, endTime: w.endTime })),
  }
}

export type PortCoordinateValidationResult =
  | { valid: true; latitude: number | null; longitude: number | null }
  | { valid: false; latError?: string; lngError?: string; summary: string }

/**
 * GĐ2-P0-08: Enforces BE ItineraryService.validateCoordinates invariants:
 * both empty OR both finite within [-90..90] / [-180..180], and never (0, 0).
 */
export function validatePortCoordinates(latRaw: string, lngRaw: string): PortCoordinateValidationResult {
  const latStr = latRaw.trim()
  const lngStr = lngRaw.trim()
  if (!latStr && !lngStr) {
    return { valid: true, latitude: null, longitude: null }
  }
  if (!latStr && lngStr) {
    return {
      valid: false,
      latError: 'Vui lòng nhập đầy đủ cả Vĩ độ khi đã khai báo Kinh độ.',
      summary: 'Cần nhập đầy đủ cả Vĩ độ và Kinh độ, hoặc để trống cả hai.',
    }
  }
  if (latStr && !lngStr) {
    return {
      valid: false,
      lngError: 'Vui lòng nhập đầy đủ cả Kinh độ khi đã khai báo Vĩ độ.',
      summary: 'Cần nhập đầy đủ cả Vĩ độ và Kinh độ, hoặc để trống cả hai.',
    }
  }
  const latNum = Number(latStr)
  const lngNum = Number(lngStr)
  const latError = !Number.isFinite(latNum) || latNum < -90 || latNum > 90
    ? 'Vĩ độ phải nằm trong khoảng -90 đến 90.'
    : undefined
  const lngError = !Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180
    ? 'Kinh độ phải nằm trong khoảng -180 đến 180.'
    : undefined
  if (latError || lngError) {
    return {
      valid: false,
      latError,
      lngError,
      summary: 'Tọa độ vĩ độ (-90..90) hoặc kinh độ (-180..180) chưa hợp lệ.',
    }
  }
  if (latNum === 0 && lngNum === 0) {
    return {
      valid: false,
      latError: 'Tọa độ (0, 0) không hợp lệ cho cảng hoặc điểm neo đậu.',
      lngError: 'Tọa độ (0, 0) không hợp lệ cho cảng hoặc điểm neo đậu.',
      summary: 'Tọa độ (0, 0) không hợp lệ. Hãy nhập tọa độ thực tế hoặc để trống cả hai ô.',
    }
  }
  return { valid: true, latitude: latNum, longitude: lngNum }
}

/**
 * GĐ2-R2-P0-01: Human-readable Vietnamese status label for committed cruises returned in maintenance blockers.
 */
export function formatMaintenanceBlockerStatusVi(status: string | null | undefined): string {
  switch ((status ?? '').trim().toUpperCase()) {
    case 'PENDING_APPROVAL':
      return 'Chờ phê duyệt'
    case 'APPROVED':
      return 'Đã phê duyệt'
    case 'IN_PROGRESS':
      return 'Đang vận hành'
    case 'DRAFT':
      return 'Bản nháp'
    case 'COMPLETED':
      return 'Đã hoàn thành'
    case 'CANCELLED':
      return 'Đã hủy'
    default:
      return 'Đang cam kết'
  }
}

/**
 * GĐ2-R2-P1-01: Prevents raw enum or blank blocker detail strings in model cutover dry-run notices.
 */
export function sanitizeCutoverBlockerDetail(detail: string | null | undefined): string {
  const trimmed = (detail ?? '').trim()
  if (!trimmed || /^[A-Z0-9_]+$/.test(trimmed)) {
    return 'Phát hiện xung đột vận hành hoặc cấu trúc cần xử lý trước khi chuyển đổi phiên bản mô hình.'
  }
  return trimmed
}

/**
 * GĐ2-R2-P1-03: Concise Vietnamese availability schedule summary for OnboardPlacements table/cards/detail.
 */
export function formatPlacementAvailabilitySummaryVi(placement: {
  availabilityMode?: string | null
  availabilityWindows?: readonly FleetDailyAvailabilityWindow[] | null
}): { label: string; configured: boolean } {
  if (placement.availabilityMode === 'FULL_VOYAGE') {
    return { label: 'Xuyên suốt chuyến', configured: true }
  }
  if (placement.availabilityMode === 'FIXED_DAILY_WINDOWS') {
    const wins = placement.availabilityWindows ?? []
    if (wins.length > 0) {
      return {
        label: wins.map(w => `${w.startTime}–${w.endTime}`).join(', '),
        configured: true,
      }
    }
    return { label: 'Khung giờ cố định (chưa có khung)', configured: false }
  }
  return { label: 'Chưa cấu hình khung giờ', configured: false }
}

/**
 * F04 / ADM-05 (WEB-CLEAN-01.1 hardened): Generic canonical paginated fleet collection loader.
 * - Loops across ALL pages until total is reached (no silent 300-area or 20-device cap).
 * - Respects server-enforced smaller page sizes.
 * - Fails closed as `partial` on page 2+ errors, duplicate IDs, total drift between pages,
 *   empty premature pages, or safety cap overflow.
 * - Rethrows AbortError cleanly so ship switches cancel in-flight refreshes without race corruption.
 */
export type CanonicalFleetCollectionResult<T> =
  | {
      readonly status: 'complete'
      readonly firstPageItems: readonly T[]
      readonly allItems: readonly T[]
      readonly total: number
    }
  | {
      readonly status: 'partial'
      readonly firstPageItems: readonly T[]
      readonly loadedItems: readonly T[]
      readonly total: number
      readonly failedPage: number
      readonly reason: string
    }

export type ShipAreasCanonicalLoadResult = CanonicalFleetCollectionResult<FleetArea>
export type ShipDevicesCanonicalLoadResult = CanonicalFleetCollectionResult<FleetDevice>

async function loadAllFleetCollectionCanonical<T extends { readonly id: string }>(params: {
  readonly shipId: string
  readonly entityLabel: string
  readonly firstPage?: { readonly items: readonly T[]; readonly total: number }
  readonly pageSize?: number
  readonly maxPages?: number
  readonly signal?: AbortSignal
  readonly fetchPage: (args: {
    shipId: string
    page: number
    size: number
    signal?: AbortSignal
  }) => Promise<{ readonly items: readonly T[]; readonly total: number }>
}): Promise<CanonicalFleetCollectionResult<T>> {
  const pageSize = Math.max(1, params.pageSize ?? 50)
  const maxPages = Math.max(1, params.maxPages ?? 100)

  const checkAborted = () => {
    if (params.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError')
    }
  }
  const isAbortErr = (err: unknown): boolean => {
    if (params.signal?.aborted) return true
    if (err instanceof DOMException && err.name === 'AbortError') return true
    if (typeof err === 'object' && err !== null && 'kind' in err && (err as { kind?: unknown }).kind === 'abort') return true
    return false
  }

  checkAborted()
  const page0 = params.firstPage ?? await params.fetchPage({
    shipId: params.shipId,
    page: 0,
    size: pageSize,
    signal: params.signal,
  })
  checkAborted()

  const firstPageItems = page0.items
  const expectedTotal = page0.total
  if (!Number.isSafeInteger(expectedTotal) || expectedTotal < 0) {
    return {
      status: 'partial',
      firstPageItems,
      loadedItems: [],
      total: 0,
      failedPage: 0,
      reason: `Tổng số ${params.entityLabel} không hợp lệ từ máy chủ.`,
    }
  }
  const merged: T[] = []
  const seenIds = new Set<string>()
  for (const item of firstPageItems) {
    if (seenIds.has(item.id)) {
      return {
        status: 'partial',
        firstPageItems,
        loadedItems: merged,
        total: expectedTotal,
        failedPage: 0,
        reason: `Phát hiện bản ghi trùng mã (${item.id}) trong trang 1 danh sách ${params.entityLabel}.`,
      }
    }
    seenIds.add(item.id)
    merged.push(item)
  }

  if (merged.length > expectedTotal) {
    return {
      status: 'partial',
      firstPageItems,
      loadedItems: merged,
      total: expectedTotal,
      failedPage: 0,
      reason: `Số bản ghi ${params.entityLabel} trang 1 (${merged.length}) vượt quá tổng số báo cáo (${expectedTotal}).`,
    }
  }

  if (expectedTotal > 0 && firstPageItems.length === 0) {
    return {
      status: 'partial',
      firstPageItems,
      loadedItems: merged,
      total: expectedTotal,
      failedPage: 0,
      reason: `Trang 1 danh sách ${params.entityLabel} trả về rỗng dù tổng số là ${expectedTotal}.`,
    }
  }

  if (merged.length === expectedTotal) {
    return { status: 'complete', firstPageItems, allItems: merged, total: expectedTotal }
  }

  let page = 1
  while (merged.length < expectedTotal) {
    checkAborted()
    if (page >= maxPages) {
      return {
        status: 'partial',
        firstPageItems,
        loadedItems: merged,
        total: expectedTotal,
        failedPage: page,
        reason: `Danh sách ${params.entityLabel} vượt giới hạn an toàn ${maxPages} trang (${merged.length}/${expectedTotal}). Vui lòng dùng bộ lọc tìm kiếm hoặc tải lại.`,
      }
    }
    let nextRes: { readonly items: readonly T[]; readonly total: number }
    try {
      nextRes = await params.fetchPage({
        shipId: params.shipId,
        page,
        size: pageSize,
        signal: params.signal,
      })
    } catch (err) {
      if (isAbortErr(err)) throw err
      const msg = err instanceof Error && err.message ? err.message : `Không thể tải trang ${page + 1} danh sách ${params.entityLabel}.`
      return {
        status: 'partial',
        firstPageItems,
        loadedItems: merged,
        total: expectedTotal,
        failedPage: page,
        reason: `Tải danh sách ${params.entityLabel} bị gián đoạn ở trang ${page + 1} (${merged.length}/${expectedTotal}): ${msg}`,
      }
    }
    checkAborted()
    if (nextRes.total !== expectedTotal) {
      return {
        status: 'partial',
        firstPageItems,
        loadedItems: merged,
        total: expectedTotal,
        failedPage: page,
        reason: `Tổng số ${params.entityLabel} thay đổi giữa các trang (trang 1: ${expectedTotal}, trang ${page + 1}: ${nextRes.total}). Vui lòng tải lại để đồng bộ.`,
      }
    }
    if (nextRes.items.length === 0) {
      return {
        status: 'partial',
        firstPageItems,
        loadedItems: merged,
        total: expectedTotal,
        failedPage: page,
        reason: `Danh sách ${params.entityLabel} trả về thiếu dữ liệu ở trang ${page + 1} (${merged.length}/${expectedTotal}).`,
      }
    }
    for (const item of nextRes.items) {
      if (seenIds.has(item.id)) {
        return {
          status: 'partial',
          firstPageItems,
          loadedItems: merged,
          total: expectedTotal,
          failedPage: page,
          reason: `Phát hiện bản ghi trùng mã (${item.id}) khi tải ${params.entityLabel} tại trang ${page + 1} (${merged.length}/${expectedTotal}).`,
        }
      }
      seenIds.add(item.id)
      merged.push(item)
    }
    if (merged.length > expectedTotal) {
      return {
        status: 'partial',
        firstPageItems,
        loadedItems: merged,
        total: expectedTotal,
        failedPage: page,
        reason: `Số bản ghi ${params.entityLabel} tích lũy (${merged.length}) vượt quá tổng số báo cáo (${expectedTotal}).`,
      }
    }
    page += 1
  }

  return { status: 'complete', firstPageItems, allItems: merged, total: expectedTotal }
}

/**
 * F09 / WEB-CLEAN-01.2: Reconciles visible POS device placement area mappings without retaining
 * stale area IDs when a device is detached, moved, or fails placement verification (e.g. HTTP 503).
 */
export function reconcileDevicePlacementAreas(params: {
  readonly prevAreaById: Readonly<Record<string, string>>
  readonly visibleDevices: ReadonlyArray<Pick<FleetDevice, 'id' | 'currentPlacementId'>>
  readonly fetchedByDeviceId: ReadonlyMap<string, { readonly ok: true; readonly shipAreaId: string } | { readonly ok: false }>
}): {
  readonly nextAreaById: Record<string, string>
  readonly failedCount: number
} {
  const nextAreaById: Record<string, string> = { ...params.prevAreaById }
  let failedCount = 0

  for (const dev of params.visibleDevices) {
    if (!dev.currentPlacementId) {
      delete nextAreaById[dev.id]
      continue
    }
    const fetched = params.fetchedByDeviceId.get(dev.id)
    if (fetched?.ok) {
      nextAreaById[dev.id] = fetched.shipAreaId
    } else {
      delete nextAreaById[dev.id]
      if (fetched && !fetched.ok) failedCount += 1
    }
  }

  return { nextAreaById, failedCount }
}

export function loadAllShipAreasCanonical(params: {
  readonly shipId: string
  readonly firstPage?: { readonly items: readonly FleetArea[]; readonly total: number }
  readonly pageSize?: number
  readonly maxPages?: number
  readonly signal?: AbortSignal
  readonly fetchPage: (args: {
    shipId: string
    page: number
    size: number
    signal?: AbortSignal
  }) => Promise<{ readonly items: readonly FleetArea[]; readonly total: number }>
}): Promise<ShipAreasCanonicalLoadResult> {
  return loadAllFleetCollectionCanonical({ ...params, entityLabel: 'khu vực trên tàu' })
}

export function loadAllShipDevicesCanonical(params: {
  readonly shipId: string
  readonly firstPage?: { readonly items: readonly FleetDevice[]; readonly total: number }
  readonly pageSize?: number
  readonly maxPages?: number
  readonly signal?: AbortSignal
  readonly fetchPage: (args: {
    shipId: string
    page: number
    size: number
    signal?: AbortSignal
  }) => Promise<{ readonly items: readonly FleetDevice[]; readonly total: number }>
}): Promise<ShipDevicesCanonicalLoadResult> {
  return loadAllFleetCollectionCanonical({ ...params, pageSize: params.pageSize ?? 50, entityLabel: 'thiết bị POS trên tàu' })
}
