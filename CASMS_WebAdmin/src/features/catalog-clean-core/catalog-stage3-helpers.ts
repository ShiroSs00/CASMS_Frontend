/**
 * Pure Stage 3 Supplier Ecosystem, Commercial Contracts/Rates, Crew Teams, Menus & Shore Operations helpers.
 * Zero React/DOM imports so Node regression tests (AUDIT-GD3) verify exact production logic.
 */

import type {
  CatalogOffering,
  CatalogProduct,
  CommercialRate,
  CrewTeamPackage,
  CrewTeamType,
  OfferingKind,
  OfferingLocationType,
  SupplierCapability,
  SupplierContract,
  SupplierScopedOfferingRef,
  SupplierScopedStopView,
} from './catalog-api'

export const MAX_MENU_ITEMS = 500
const CATALOG_CODE_RE = /^[A-Z0-9][A-Z0-9_.-]{0,59}$/
const LEGACY_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const WALL_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

/**
 * Matches BE CatalogInput.code(): uppercase 1..60 chars matching [A-Z0-9][A-Z0-9_.-]{0,59}.
 */
export function isValidCatalogCode(input: string): boolean {
  const normalized = input.trim().toUpperCase()
  return CATALOG_CODE_RE.test(normalized)
}

/**
 * GĐ3-P0-06: Human-readable Vietnamese status label for committed cruises returned in OPERATIONAL_BLOCKER blockers[].
 */
export function formatCatalogBlockerStatusVi(status: string | null | undefined): string {
  switch ((status ?? '').trim().toUpperCase()) {
    case 'APPROVED':
      return 'Đã phê duyệt'
    case 'IN_PROGRESS':
      return 'Đang vận hành'
    case 'PENDING_APPROVAL':
      return 'Chờ phê duyệt'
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
 * GĐ3-P1-04: Complete BE CommercialCatalog planning_blocker_reason translation (contracts, rates & crew teams).
 */
export function formatCatalogPlanningBlockerVi(reason: string): string {
  switch (reason) {
    case 'SUPPLIER_NOT_ACTIVE':
      return 'Đối tác chưa ở trạng thái hoạt động'
    case 'CONTRACT_NOT_ACTIVE':
      return 'Hợp đồng chưa ở trạng thái đang hiệu lực'
    case 'CONTRACT_DATE_OUT_OF_RANGE':
      return 'Khoảng sử dụng nằm ngoài thời hạn hợp đồng'
    case 'OFFERING_NOT_ACTIVE':
      return 'Dịch vụ chưa ở trạng thái đang hoạt động'
    case 'RATE_NOT_APPROVED':
      return 'Đơn giá chưa được phê duyệt'
    case 'RATE_DATE_OUT_OF_RANGE':
      return 'Khoảng sử dụng nằm ngoài thời hạn hiệu lực đơn giá'
    case 'TEAM_NOT_APPROVED':
      return 'Đội thuê ngoài chưa được phê duyệt'
    default:
      return 'Chưa đáp ứng điều kiện áp dụng cho khoảng ngày chọn'
  }
}

/**
 * GĐ3-P0-04: Pre-flight check matching V25 guard_contract trigger & CommercialCatalog.contractTransition('submit').
 * Submission requires signed_on, non-blank document_ref, non-blank terms, and unexpired valid_to >= today.
 */
export function getContractSubmitBlockers(
  contract: Pick<SupplierContract, 'signedOn' | 'documentRef' | 'terms' | 'validTo' | 'status' | 'submittedAt'>,
  vnToday: string,
): readonly string[] {
  const issues: string[] = []
  if (contract.status !== 'DRAFT' || contract.submittedAt) {
    issues.push('Chỉ có thể gửi duyệt hợp đồng ở trạng thái Bản nháp chưa gửi.')
  }
  if (!contract.signedOn?.trim()) {
    issues.push('Chưa khai báo Ngày ký kết.')
  }
  if (!contract.documentRef?.trim()) {
    issues.push('Chưa khai báo Số hiệu văn bản / tài liệu tham chiếu.')
  }
  if (!contract.terms?.trim()) {
    issues.push('Chưa khai báo Tóm tắt điều khoản hợp đồng.')
  }
  if (contract.validTo < vnToday) {
    issues.push('Hợp đồng đã quá ngày kết thúc hiệu lực nên không thể gửi duyệt.')
  }
  return issues
}

/**
 * GĐ3-P0-04: Pre-flight check matching V25 guard_contract trigger for FINANCE_OFFICER approve.
 */
export function getContractApproveBlockers(
  contract: Pick<SupplierContract, 'status' | 'submittedAt' | 'validTo'>,
  supplierStatus: string,
  vnToday: string,
): readonly string[] {
  const issues: string[] = []
  if (contract.status !== 'DRAFT' || !contract.submittedAt) {
    issues.push('Hợp đồng cần được ASM gửi duyệt trước khi phê duyệt.')
  }
  if (supplierStatus !== 'ACTIVE') {
    issues.push('Đối tác cung ứng phải ở trạng thái Đang hoạt động trước khi phê duyệt hợp đồng.')
  }
  if (contract.validTo < vnToday) {
    issues.push('Hợp đồng đã quá ngày kết thúc hiệu lực nên không thể phê duyệt.')
  }
  return issues
}

/**
 * GĐ3-P1-05: Pre-flight check matching V25 guard_rate trigger for FINANCE_OFFICER rate approve.
 */
export function getRateApproveBlockers(params: {
  supplierStatus: string
  contract: Pick<SupplierContract, 'status' | 'validTo'>
  rate: Pick<CommercialRate, 'status' | 'effectiveTo'>
  offeringStatus?: string | null
  vnToday: string
}): readonly string[] {
  const issues: string[] = []
  if (params.rate.status !== 'PROPOSED') {
    issues.push('Chỉ có thể phê duyệt đơn giá ở trạng thái Chờ duyệt.')
  }
  if (params.supplierStatus !== 'ACTIVE') {
    issues.push('Đối tác cung ứng chưa ở trạng thái Đang hoạt động.')
  }
  if (params.contract.status !== 'ACTIVE') {
    issues.push('Hợp đồng gốc chưa ở trạng thái Đang hiệu lực.')
  }
  if (params.contract.validTo < params.vnToday) {
    issues.push('Hợp đồng gốc đã hết kỳ hiệu lực.')
  }
  if (params.rate.effectiveTo < params.vnToday) {
    issues.push('Đơn giá đề xuất đã quá ngày kết thúc hiệu lực.')
  }
  if (params.offeringStatus && params.offeringStatus !== 'ACTIVE') {
    issues.push('Dịch vụ / hoạt động tương ứng chưa được kích hoạt (cần trạng thái Đang hoạt động).')
  }
  return issues
}

/**
 * GĐ3-P0-08: Matches CommercialCatalog.requireProposable(): DRAFT or ACTIVE and validTo >= vnToday.
 */
export function isContractProposable(
  contract: Pick<SupplierContract, 'status' | 'validTo'>,
  vnToday: string,
): boolean {
  return (contract.status === 'ACTIVE' || contract.status === 'DRAFT') && contract.validTo >= vnToday
}

/**
 * GĐ3-P0-01 & GĐ3-P1-03: Computes IDs that hold the maximum version within each logical group
 * (e.g. crew teams by uppercase code; menus by offeringId).
 */
export function getLatestVersionIdsByKey<T extends { id: string }>(
  items: readonly T[],
  getKey: (item: T) => string,
  getVersion: (item: T) => number | null | undefined,
): ReadonlySet<string> {
  const maxByKey = new Map<string, number>()
  for (const item of items) {
    const key = getKey(item)
    const ver = getVersion(item) ?? 0
    const prev = maxByKey.get(key)
    if (prev === undefined || ver > prev) {
      maxByKey.set(key, ver)
    }
  }
  const latestIds = new Set<string>()
  for (const item of items) {
    const key = getKey(item)
    const ver = getVersion(item) ?? 0
    if (ver === maxByKey.get(key)) {
      latestIds.add(item.id)
    }
  }
  return latestIds
}

/**
 * GĐ3-P0-05: Detects selected menu product IDs that are currently INACTIVE or missing in catalog
 * (BE SupplierContent.items rejects any non-ACTIVE product with HTTP 409).
 */
export function findInactiveSelectedMenuProducts(
  selectedProductIds: readonly string[],
  allProducts: readonly Pick<CatalogProduct, 'id' | 'status'>[],
): readonly string[] {
  const statusById = new Map(allProducts.map(p => [p.id, p.status]))
  const inactive: string[] = []
  for (const pid of selectedProductIds) {
    if (statusById.get(pid) !== 'ACTIVE') {
      inactive.push(pid)
    }
  }
  return inactive
}

/**
 * GĐ3-P0-10: Maps (kind, locationType) to the required SupplierCapability matching V3 offering_capability().
 */
export function requiredOfferingCapability(
  kind: OfferingKind,
  locationType: OfferingLocationType,
): SupplierCapability {
  if (locationType === 'ONSHORE') return 'SHORE_ACTIVITY'
  return kind === 'SERVICE' ? 'ONBOARD_SERVICE' : 'ONBOARD_ACTIVITY'
}

export function isOfferingAllowedByCapabilities(
  kind: OfferingKind,
  locationType: OfferingLocationType,
  capabilities: readonly SupplierCapability[],
): boolean {
  if (kind === 'SERVICE' && locationType === 'ONSHORE') return false
  if (capabilities.length === 0) return true
  return capabilities.includes(requiredOfferingCapability(kind, locationType))
}

export function isTeamTypeAllowedByCapabilities(
  teamType: CrewTeamType,
  capabilities: readonly SupplierCapability[],
): boolean {
  if (capabilities.length === 0) return true
  return capabilities.includes(teamType)
}

export function pickDefaultOfferingComboForCapabilities(
  capabilities: readonly SupplierCapability[],
): { kind: OfferingKind; locationType: OfferingLocationType } {
  if (capabilities.includes('ONBOARD_SERVICE')) return { kind: 'SERVICE', locationType: 'ONBOARD' }
  if (capabilities.includes('ONBOARD_ACTIVITY')) return { kind: 'ACTIVITY', locationType: 'ONBOARD' }
  if (capabilities.includes('SHORE_ACTIVITY')) return { kind: 'ACTIVITY', locationType: 'ONSHORE' }
  return { kind: 'SERVICE', locationType: 'ONBOARD' }
}

/**
 * GĐ3-P0-03: Validates shore trip confirmation against BE ItineraryService.createShoreConfirmation invariants.
 */
export function validateShoreConfirmationInput(params: {
  stop: Pick<SupplierScopedStopView, 'shoreAccessApplicable' | 'earliestDisembarkAt' | 'allAboardDeadlineAt' | 'portId'> | null
  offeringPortId: string | null
  offeringCapacity: number | null
  startsIso: string
  endsIso: string
  confirmedCapacity: number
}): { ok: true } | { ok: false; error: string } {
  if (!params.stop) {
    return { ok: false, error: 'Vui lòng chọn điểm dừng hợp lệ trên hải trình.' }
  }
  if (!params.stop.shoreAccessApplicable || !params.stop.earliestDisembarkAt || !params.stop.allAboardDeadlineAt) {
    return { ok: false, error: 'Điểm dừng này chưa mở cửa sổ xuống bờ hoặc chưa có mốc giờ xuống/lên tàu hợp lệ.' }
  }
  if (!params.offeringPortId || params.offeringPortId !== params.stop.portId) {
    return { ok: false, error: 'Hoạt động bờ đã chọn không thuộc cảng của điểm dừng này.' }
  }
  const startMs = Date.parse(params.startsIso)
  const endMs = Date.parse(params.endsIso)
  const disembarkMs = Date.parse(params.stop.earliestDisembarkAt)
  const allAboardMs = Date.parse(params.stop.allAboardDeadlineAt)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { ok: false, error: 'Thời gian kết thúc xác nhận phải sau thời gian bắt đầu.' }
  }
  if (Number.isFinite(disembarkMs) && startMs < disembarkMs) {
    return { ok: false, error: 'Thời điểm bắt đầu xác nhận không được sớm hơn giờ xuống bờ sớm nhất của điểm dừng.' }
  }
  if (Number.isFinite(allAboardMs) && endMs > allAboardMs) {
    return { ok: false, error: 'Thời điểm kết thúc xác nhận không được vượt quá hạn lên tàu của điểm dừng.' }
  }
  if (!Number.isSafeInteger(params.confirmedCapacity) || params.confirmedCapacity < 1) {
    return { ok: false, error: 'Sức chứa xác nhận phải là số nguyên dương.' }
  }
  if (params.offeringCapacity !== null && params.confirmedCapacity > params.offeringCapacity) {
    return {
      ok: false,
      error: `Sức chứa xác nhận (${params.confirmedCapacity} khách) không được vượt quá sức chứa khai báo của hoạt động (${params.offeringCapacity} khách).`,
    }
  }
  return { ok: true }
}

export type ShoreAvailabilityDraft = {
  startWall: string
  endWall: string
  legacyNote?: string
}

/**
 * GĐ3-P0-02: Hydrates BE TimeRange(Instant start, Instant end) entries into VN wall-time strings
 * for DateTime24Field without silently dropping legacy HH:mm records.
 */
export function hydrateShoreAvailabilityDrafts(
  windows: readonly { start: string; end: string }[],
  isoToWallFn: (iso: string) => string,
): readonly ShoreAvailabilityDraft[] {
  return windows.map(w => {
    const startRaw = (w.start ?? '').trim()
    const endRaw = (w.end ?? '').trim()
    if (LEGACY_HHMM_RE.test(startRaw) || LEGACY_HHMM_RE.test(endRaw)) {
      return {
        startWall: '',
        endWall: '',
        legacyNote: `Khung giờ cũ (${startRaw || '?'}–${endRaw || '?'}) thiếu ngày; vui lòng chọn đủ ngày và giờ VN 24h.`,
      }
    }
    const startWall = WALL_DATETIME_RE.test(startRaw) ? startRaw : isoToWallFn(startRaw)
    const endWall = WALL_DATETIME_RE.test(endRaw) ? endRaw : isoToWallFn(endRaw)
    return { startWall, endWall }
  })
}

/**
 * GĐ3-P0-02: Serializes DateTime24Field wall-time drafts into BE-valid ISO-8601 Instant TimeRanges.
 */
export function serializeShoreAvailabilityDrafts(
  drafts: readonly ShoreAvailabilityDraft[],
  wallToIsoFn: (wall: string) => string,
): { ok: true; windows: readonly { start: string; end: string }[] } | { ok: false; error: string } {
  const out: { start: string; end: string }[] = []
  for (let i = 0; i < drafts.length; i += 1) {
    const row = drafts[i]
    const s = row.startWall.trim()
    const e = row.endWall.trim()
    if (!s || !e) {
      return {
        ok: false,
        error: `Khung giờ sẵn sàng #${i + 1}: vui lòng nhập đầy đủ ngày và giờ bắt đầu / kết thúc (Giờ VN 24h).`,
      }
    }
    let startIso: string
    let endIso: string
    try {
      startIso = wallToIsoFn(s)
      endIso = wallToIsoFn(e)
    } catch {
      return {
        ok: false,
        error: `Khung giờ sẵn sàng #${i + 1}: định dạng ngày giờ không hợp lệ (dd/MM/yyyy HH:mm).`,
      }
    }
    if (Date.parse(endIso) <= Date.parse(startIso)) {
      return {
        ok: false,
        error: `Khung giờ sẵn sàng #${i + 1}: thời điểm kết thúc phải sau thời điểm bắt đầu.`,
      }
    }
    out.push({ start: startIso, end: endIso })
  }
  return { ok: true, windows: out }
}

/**
 * Filters offerings eligible for new rate proposals or menus (excludes RETIRED per BE CommercialCatalog/V3).
 */
export function filterProposableOfferings(offerings: readonly CatalogOffering[]): readonly CatalogOffering[] {
  return offerings.filter(o => o.status !== 'RETIRED')
}

/**
 * GĐ3-R2-P0-01: Human-readable Vietnamese operational/planning eligibility summary for crew teams.
 */
export function formatTeamEligibilityVi(
  team: Pick<CrewTeamPackage, 'status' | 'eligible' | 'planningEligible' | 'planningBlockerReason'>,
  hasActiveWindow: boolean,
): string {
  if (team.status === 'RETIRED') return 'Ngừng áp dụng'
  if (team.status === 'PROPOSED') return 'Chờ phê duyệt'
  if (hasActiveWindow) {
    if (team.planningBlockerReason) return formatCatalogPlanningBlockerVi(team.planningBlockerReason)
    if (team.planningEligible === true) return 'Đủ điều kiện cho khoảng ngày kiểm tra'
    if (team.planningEligible === false) return 'Không đủ điều kiện cho khoảng ngày kiểm tra'
    return 'Chưa có kết quả kiểm tra'
  }
  if (team.eligible === true) return 'Đủ điều kiện hôm nay'
  if (team.eligible === false) return 'Chưa đủ điều kiện hôm nay (kiểm tra hợp đồng/đối tác)'
  return 'Chưa kiểm tra khoảng ngày'
}

/**
 * GĐ3-R2-P1-02: Computes max version per logical key across full dataset so pagination never misidentifies latest version.
 */
export function computeMaxVersionByKey<T>(
  items: readonly T[],
  getKey: (item: T) => string,
  getVersion: (item: T) => number | null | undefined,
): ReadonlyMap<string, number> {
  const maxByKey = new Map<string, number>()
  for (const item of items) {
    const key = getKey(item)
    const ver = getVersion(item) ?? 0
    const prev = maxByKey.get(key)
    if (prev === undefined || ver > prev) {
      maxByKey.set(key, ver)
    }
  }
  return maxByKey
}

/**
 * GĐ3-R2-P1-03: Verifies whether a cruise has at least one shore-accessible stop (with valid disembark/all-aboard window)
 * matching an active shore offering port of the supplier.
 */
export function hasMatchingShoreStopAndOffering(
  stops: readonly Pick<SupplierScopedStopView, 'shoreAccessApplicable' | 'earliestDisembarkAt' | 'allAboardDeadlineAt' | 'portId'>[],
  ownOfferings: readonly Pick<SupplierScopedOfferingRef, 'portId'>[],
): boolean {
  const offeringPorts = new Set(ownOfferings.map(o => o.portId).filter((id): id is string => Boolean(id)))
  if (offeringPorts.size === 0) return false
  return stops.some(
    s =>
      s.shoreAccessApplicable
      && Boolean(s.earliestDisembarkAt)
      && Boolean(s.allAboardDeadlineAt)
      && offeringPorts.has(s.portId),
  )
}

/**
 * BE PR #160 (BE-02 / V50): Direct commercial rate creation & editing requires an ACTIVE unexpired contract.
 */
export function isContractEligibleForDirectRate(
  contract: Pick<SupplierContract, 'status' | 'validTo'>,
  vnToday: string,
): boolean {
  return contract.status === 'ACTIVE' && contract.validTo >= vnToday
}

/**
 * BE PR #160 (BE-02 / V50): Direct commercial rate creation requires ACTIVE offerings matching supplier capabilities.
 */
export function filterActiveOfferingsForDirectRate(
  offerings: readonly CatalogOffering[],
  capabilities: readonly SupplierCapability[],
): readonly CatalogOffering[] {
  return offerings.filter(
    o => o.status === 'ACTIVE' && isOfferingAllowedByCapabilities(o.kind, o.locationType, capabilities),
  )
}

/**
 * BE PR #160 (BE-03): Fail-closed crew team creation gate based on server-derived profile fields.
 */
export function canSupplierCreateCrewTeam(
  profile: {
    readonly status: string
    readonly kind: string
    readonly canCreateTeam?: boolean
    readonly allowedTeamTypes?: readonly CrewTeamType[]
    readonly capabilities?: readonly SupplierCapability[]
  } | null | undefined,
): boolean {
  if (!profile) return false
  if (typeof profile.canCreateTeam === 'boolean') return profile.canCreateTeam
  if (profile.status !== 'ACTIVE' || profile.kind !== 'CREW') return false
  const allowed = profile.allowedTeamTypes
    ?? (profile.capabilities ?? []).filter((c): c is CrewTeamType => c === 'SHIP_CREW' || c === 'HOUSEKEEPING_CREW')
  return allowed.length > 0
}

/**
 * BE PR #160 (BE-03): Returns server-authorized crew team types for the supplier (empty when ineligible).
 */
export function getAllowedCrewTeamTypes(
  profile: {
    readonly status: string
    readonly kind: string
    readonly allowedTeamTypes?: readonly CrewTeamType[]
    readonly capabilities?: readonly SupplierCapability[]
  } | null | undefined,
): readonly CrewTeamType[] {
  if (!profile) return []
  if (Array.isArray(profile.allowedTeamTypes)) return profile.allowedTeamTypes
  if (profile.status !== 'ACTIVE' || profile.kind !== 'CREW') return []
  return (profile.capabilities ?? []).filter(
    (c): c is CrewTeamType => c === 'SHIP_CREW' || c === 'HOUSEKEEPING_CREW',
  )
}

/**
 * BE PR #160 (BE-04 / R04) & PR #162 (BE-SHORE-01):
 * Translates shore confirmation discovery actionBlockers & per-row revokeBlockers into clean Vietnamese copy.
 */
export function formatShoreActionBlockerVi(code: string): string {
  switch (code.trim().toUpperCase()) {
    case 'SUPPLIER_NOT_ACTIVE':
      return 'Hồ sơ đối tác chưa ở trạng thái Đang hoạt động.'
    case 'SHORE_ACTIVITY_CAPABILITY_REQUIRED':
      return 'Đơn vị chưa được cấp năng lực hoạt động trên bờ.'
    case 'NO_ELIGIBLE_SHORE_STOP':
      return 'Chưa có điểm dừng mở cửa sổ xuống bờ khớp cảng với hoạt động của đơn vị.'
    case 'NO_ELIGIBLE_SHORE_OFFERING':
      return 'Chưa có hoạt động trên bờ đang hoạt động và có đơn giá hợp lệ khớp với điểm dừng của chuyến này.'
    case 'NO_COVERING_APPROVED_RATE':
      return 'Chưa có đơn giá đang áp dụng trên hợp đồng phủ khoảng ngày điểm dừng.'
    case 'REVOKE_BLOCKED_BY_OFFERING_WINDOW':
      return 'Khung lịch trình hoạt động bờ trên chuyến đang phụ thuộc vào xác nhận này nên chưa thể thu hồi.'
    case 'CRUISE_NOT_DRAFT':
      return 'Chuyến đã rời trạng thái Bản nháp nên không thể thu hồi xác nhận.'
    case 'CONFIRMATION_NOT_CONFIRMED':
      return 'Xác nhận này không còn ở trạng thái Đã xác nhận.'
    case 'NOT_AUTHORIZED':
      return 'Tài khoản hiện tại không có quyền thu hồi xác nhận này.'
    default:
      return 'Chưa đáp ứng đủ điều kiện thao tác cho mục này.'
  }
}

/**
 * BE PR #162 (BE-SHORE-01): Resolves per-row revoke eligibility, falling back safely to cruise-level CAN_REVOKE on pre-V52 servers.
 */
export function canRevokeShoreConfirmationRow(
  confirmation: { readonly status: string; readonly canRevoke?: boolean },
  cruiseCanRevoke: boolean,
): boolean {
  if (confirmation.status !== 'CONFIRMED') return false
  if (typeof confirmation.canRevoke === 'boolean') return confirmation.canRevoke
  return cruiseCanRevoke
}

/**
 * Adds N days to a strict YYYY-MM-DD local date using pure UTC calendar math.
 */
export function addDaysLocalDate(ymd: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim())
  if (!m) return ymd
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays))
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

/**
 * BE PR #162 (V51 / BE-RATE-01): Determines whether a supplier can edit or supersede a commercial rate.
 */
export function canRateBeEditedBySupplier(
  rate: {
    readonly status: string
    readonly effectiveTo: string
    readonly supersededAt?: string | null
    readonly canEditInPlace?: boolean | null
    readonly canSupersede?: boolean | null
  },
  vnToday: string,
): boolean {
  if (rate.status !== 'APPROVED') return false
  if (rate.supersededAt) return false
  if (rate.effectiveTo < vnToday) return false
  if (typeof rate.canEditInPlace === 'boolean' || typeof rate.canSupersede === 'boolean') {
    return rate.canEditInPlace === true || rate.canSupersede === true
  }
  return true
}

export function resolveRateEditModeKind(rate: {
  readonly activationMode?: string | null
  readonly isReferenced?: boolean | null
  readonly canEditInPlace?: boolean | null
  readonly canSupersede?: boolean | null
}): 'IN_PLACE' | 'SUPERSEDE' {
  if (rate.canEditInPlace === true) return 'IN_PLACE'
  if (rate.canEditInPlace === false && rate.canSupersede === true) return 'SUPERSEDE'
  if (rate.activationMode === 'LEGACY_APPROVAL' || rate.isReferenced === true) return 'SUPERSEDE'
  return 'IN_PLACE'
}

/**
 * BE PR #160 (BE-02 / V50): Human-readable provenance label for commercial rates.
 */
export function formatRateActivationModeVi(mode: string | null | undefined): string | null {
  if (mode === 'DIRECT') return 'Áp dụng trực tiếp'
  if (mode === 'LEGACY_APPROVAL') return 'Bản phê duyệt trước đây'
  return null
}
