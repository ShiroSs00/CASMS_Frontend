import type { Assumption, CabinProposal, Decimal, Forecast, PackagePriceOption, ShipCabinInventoryByType } from '../api/crm-v3-api'

const numberFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 8 })
const decimalPattern = /^-?\d+(?:\.\d+)?$/

export function decimalText(value: Decimal | null | undefined) {
  if (value == null) return ''
  if (typeof value === 'string') return decimalPattern.test(value) ? value : ''
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return ''
  const text = value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 })
  return !Number.isInteger(value) && text.replace(/[^0-9]/g, '').replace(/^0+/, '').length > 15 ? '' : text
}

export function formatDecimal(value: Decimal | null | undefined, unit = '') {
  const text = decimalText(value)
  if (!text) return value == null ? 'Chưa có dữ liệu' : 'Chưa xác minh được số chính xác'
  const [whole, fraction] = text.split('.')
  const number = fraction ? `${numberFormat.format(BigInt(whole))},${fraction}` : numberFormat.format(BigInt(whole))
  const sign = whole === '-0' && fraction ? '-' : ''
  return unit ? `${sign}${number} ${unit}` : `${sign}${number}`
}

export function formatMoney(value: Decimal | null | undefined, currency = 'VND') {
  return formatDecimal(value, currency === 'VND' ? '₫' : currency)
}

export function formatPercent(value: Decimal | null | undefined) {
  const text = decimalText(value)
  if (!text) return value == null ? 'Chưa có dữ liệu' : 'Chưa xác minh'
  return `${formatDecimal(text)}%`
}

/**
 * Canonical BE mixed single/double room capacity formula (CruisePreparationService):
 * maxCapacityFor(plannedRooms) = plannedRooms + min(plannedRooms, availableDoubleCabins).
 */
export function maxCapacityForPlannedRooms(plannedRooms: number, availableDoubleCabins: number): number {
  if (!Number.isSafeInteger(plannedRooms) || plannedRooms <= 0) return 0
  const doubles = Number.isSafeInteger(availableDoubleCabins) && availableDoubleCabins > 0 ? availableDoubleCabins : 0
  return plannedRooms + Math.min(plannedRooms, doubles)
}

/**
 * Canonical derived average occupancy (HALF_UP to 2 decimal places):
 * expectedPassengers / totalPlannedRooms.
 */
export function deriveAvgOccupancy(expectedPassengers: number | null | undefined, totalPlannedRooms: number): string | null {
  if (
    expectedPassengers == null
    || !Number.isSafeInteger(expectedPassengers)
    || expectedPassengers <= 0
    || !Number.isSafeInteger(totalPlannedRooms)
    || totalPlannedRooms <= 0
  ) {
    return null
  }
  const scaled = Math.floor((expectedPassengers * 200 + totalPlannedRooms) / (2 * totalPlannedRooms))
  const whole = Math.floor(scaled / 100)
  const frac = String(scaled % 100).padStart(2, '0')
  return `${whole}.${frac}`
}

export type RoomMixCapacitySummary = {
  totalRooms: number
  totalRoomCap: number
  hasAllLimits: boolean
  derivedOccupancy: string | null
}

export function computeRoomMixCapacity(
  rows: readonly RoomMixRow[],
  countsByType: Readonly<Record<string, number>>,
  expectedPassengers: number | null | undefined,
): RoomMixCapacitySummary {
  let totalRooms = 0
  let totalRoomCap = 0
  let hasAllLimits = rows.length > 0
  for (const row of rows) {
    const rawCount = countsByType[row.cabinType] ?? 0
    const count = Number.isSafeInteger(rawCount) && rawCount > 0 ? rawCount : 0
    totalRooms += count
    const inv = row.inventory
    if (inv && inv.hasForecastLimits && inv.availableDoubleCabins != null) {
      totalRoomCap += maxCapacityForPlannedRooms(count, inv.availableDoubleCabins)
    } else if (inv) {
      hasAllLimits = false
      const capPerRoom = Math.max(1, Math.min(2, inv.maxCapacityPerRoom))
      totalRoomCap += count * capPerRoom
    } else {
      hasAllLimits = false
      totalRoomCap += count * 2
    }
  }
  return {
    totalRooms,
    totalRoomCap,
    hasAllLimits,
    derivedOccupancy: deriveAvgOccupancy(expectedPassengers, totalRooms),
  }
}

export function positivePricePackageOptions(options: readonly PackagePriceOption[] | null | undefined): PackagePriceOption[] {
  return (options ?? []).filter(opt => opt.netPriceVnd != null && compareDecimals(opt.netPriceVnd, '0') === 1)
}

/** Canonical supported cabin types from Backend CruisePreparationService.VALID_CABIN_TYPES. */
export const VALID_FORECAST_CABIN_TYPES = new Set(['INTERIOR', 'OCEAN_VIEW', 'BALCONY', 'SUITE'])

export type NormalizedSavedRooms = {
  /** Valid canonical keys mapped to their saved nonnegative count (first seen when duplicate). */
  normalized: Record<string, number>
  /** Canonical keys that appeared more than once after trim+uppercase normalization. */
  duplicateKeys: string[]
  /** Entries whose normalized key is blank or not in VALID_FORECAST_CABIN_TYPES. */
  unsupportedEntries: { rawKey: string; normalizedKey: string; count: number }[]
  /** Entries with invalid (negative or non-integer) saved quantity. */
  invalidEntries: { rawKey: string; normalizedKey: string; count: number }[]
}

/**
 * HF01-C: Normalize saved forecastRoomsByType keys (trim + uppercase) without silently merging
 * duplicates or silently discarding unsupported historical cabin types.
 */
export function normalizeSavedRoomsMap(raw: Record<string, number> | null | undefined): NormalizedSavedRooms {
  const normalized: Record<string, number> = {}
  const duplicateSet = new Set<string>()
  const unsupportedEntries: { rawKey: string; normalizedKey: string; count: number }[] = []
  const invalidEntries: { rawKey: string; normalizedKey: string; count: number }[] = []
  if (!raw) return { normalized, duplicateKeys: [], unsupportedEntries, invalidEntries }

  for (const [rawKey, count] of Object.entries(raw)) {
    const normKey = rawKey.trim().toUpperCase()
    if (!normKey || !VALID_FORECAST_CABIN_TYPES.has(normKey)) {
      unsupportedEntries.push({ rawKey, normalizedKey: normKey || '(trống)', count })
      continue
    }
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      invalidEntries.push({ rawKey, normalizedKey: normKey, count })
      continue
    }
    if (Object.hasOwn(normalized, normKey)) {
      duplicateSet.add(normKey)
      continue
    }
    normalized[normKey] = count
  }

  return {
    normalized,
    duplicateKeys: Array.from(duplicateSet).sort(),
    unsupportedEntries,
    invalidEntries,
  }
}

/**
 * HF01-B: Validate minimumOperationalPassengers (empty allowed; otherwise positive integer 1..2147483647; 0 rejected).
 */
export function validateMinimumOperationalPassengers(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!/^\d{1,10}$/.test(trimmed)) {
    return 'Số khách tối thiểu vận hành phải là số nguyên dương (không nhập số âm hoặc thập phân).'
  }
  const num = Number(trimmed)
  if (!Number.isSafeInteger(num) || num <= 0 || num > 2147483647) {
    return 'Số khách tối thiểu vận hành phải lớn hơn 0 và tối đa 2.147.483.647 khách.'
  }
  return null
}

export type RoomMixValidationResult = {
  fieldErrors: Record<string, string>
  summaryErrors: string[]
  countsByType: Record<string, number>
  totalRooms: number
  totalRoomCap: number
  hasAllLimits: boolean
  derivedOccupancy: string | null
  exceedsPassengers: boolean
  insufficientCapacity: boolean
  missingExpectedPassengers: boolean
}

/**
 * HF01-A/D: Shared room-mix validation used identically by CrmForecastRoomMix display and CrmForecastAssumptionForm submit.
 */
export function validateRoomMixDraft(params: {
  rows: readonly RoomMixRow[]
  values: Readonly<Record<string, string>>
  expectedPassengers: number | null | undefined
  inventoryComplete: boolean
}): RoomMixValidationResult {
  const fieldErrors: Record<string, string> = {}
  const summaryErrors: string[] = []
  const countsByType: Record<string, number> = {}

  for (const row of params.rows) {
    const key = `room:${row.cabinType}`
    const raw = (params.values[key] ?? '').trim()
    if (!raw) {
      countsByType[row.cabinType] = 0
      continue
    }
    const count = readNonNegativeIntegerInput(raw)
    if (count == null) {
      fieldErrors[key] = 'Nhập số nguyên không âm (từ 0).'
      countsByType[row.cabinType] = 0
      continue
    }
    countsByType[row.cabinType] = count
    if (count === 0) continue

    if (!VALID_FORECAST_CABIN_TYPES.has(row.cabinType)) {
      fieldErrors[key] = `Hạng phòng ${row.cabinType} không thuộc danh mục hợp lệ (INTERIOR, OCEAN_VIEW, BALCONY, SUITE).`
      continue
    }
    if (row.inventory?.hasForecastLimits && row.inventory.maxForecastRooms != null) {
      if (count > row.inventory.maxForecastRooms) {
        fieldErrors[key] = `Không vượt quá ${row.inventory.maxForecastRooms} phòng sẵn sàng cho dự báo.`
      }
    } else if (row.inventory) {
      if (count > row.inventory.physicalCount) {
        fieldErrors[key] = `Không vượt quá ${row.inventory.physicalCount} phòng vật lý.`
      }
    } else if (params.inventoryComplete) {
      // HF05-C: Complete verified inventory without this cabin type means 0 available forecast rooms.
      fieldErrors[key] = 'Tàu hiện tại không có phòng khả dụng cho loại phòng này (0 phòng sẵn sàng).'
    }
  }

  const cap = computeRoomMixCapacity(params.rows, countsByType, params.expectedPassengers)
  let missingExpectedPassengers = false
  let exceedsPassengers = false
  let insufficientCapacity = false

  if (cap.totalRooms > 0) {
    if (params.expectedPassengers == null || params.expectedPassengers <= 0) {
      missingExpectedPassengers = true
      summaryErrors.push('Cần khai báo số khách dự kiến dương trước khi lưu cơ cấu phòng dự kiến.')
    } else {
      if (cap.totalRooms > params.expectedPassengers) {
        exceedsPassengers = true
        summaryErrors.push(
          `Tổng số phòng dự kiến có khách (${cap.totalRooms} phòng) không được lớn hơn số khách dự kiến (${params.expectedPassengers} khách).`,
        )
      }
      if (cap.hasAllLimits && params.expectedPassengers > cap.totalRoomCap) {
        insufficientCapacity = true
        summaryErrors.push(
          `Sức chứa tối đa của cơ cấu phòng (${cap.totalRoomCap} khách) không đáp ứng số khách dự kiến (${params.expectedPassengers} khách).`,
        )
      }
    }
  }

  return {
    fieldErrors,
    summaryErrors,
    countsByType,
    totalRooms: cap.totalRooms,
    totalRoomCap: cap.totalRoomCap,
    hasAllLimits: cap.hasAllLimits,
    derivedOccupancy: cap.derivedOccupancy,
    exceedsPassengers,
    insufficientCapacity,
    missingExpectedPassengers,
  }
}

export type PackageAssumptionValidation = {
  packageCountError?: string
  packageNetError?: string
  effectiveBasisHint: string
  predictedEffectiveCount: number | null
  predictedEffectiveNetVnd: string | null
  autoCountDefaultApplied: boolean
  autoPriceApplied: boolean
  normalizedZeroNet: boolean
}

/**
 * HF02-A/B: Exact alignment with Backend CruisePreparationService.saveForecastAssumption (lines 665–705):
 * - Case 1: explicit count === 0 → allowed; Backend normalizes effective package net to 0 VND even if input had positive price.
 * - Case 2: count === null, valid room mix (totalPlannedRooms > 0 && expectedPax > 0 && totalPlannedRooms <= expectedPax) + positive net → allowed (BE defaults count = totalPlannedRooms).
 * - Case 3: count === null, valid room mix + exactly 1 positively priced bundle → allowed (BE defaults count = totalPlannedRooms & price = bundle net).
 * - Case 4: count > 0, net null or 0, exactly 1 positively priced bundle → allowed (BE auto-applies single bundle price).
 * - Case 5: count > 0, >1 positively priced bundles, net null or 0 → rejected (never average).
 * - Case 6: count > 0, 0 positively priced bundles, net null or 0 → rejected (manual positive price required).
 * - Case 7: count === null without auto-default conditions → allowed as incomplete draft (unless negative net).
 */
export function evaluatePackageAssumption(params: {
  rawPkgCount: string
  rawPkgNet: string
  packageOptions: readonly PackagePriceOption[]
  expectedPassengers: number | null
  totalPlannedRooms?: number
}): PackageAssumptionValidation {
  const trimmedCount = params.rawPkgCount.trim()
  const trimmedNet = params.rawPkgNet.trim()
  const parsedCount = trimmedCount ? readNonNegativeIntegerInput(trimmedCount) : null
  const parsedNet = trimmedNet ? readDecimalInput(trimmedNet, 15, 4) : null
  const pricedOptions = positivePricePackageOptions(params.packageOptions)
  const totalPlannedRooms = params.totalPlannedRooms ?? 0
  const expectedPax = params.expectedPassengers

  let packageCountError: string | undefined
  let packageNetError: string | undefined

  if (trimmedCount) {
    if (parsedCount == null) {
      packageCountError = 'Nhập số nguyên không âm (từ 0 gói).'
    } else if (expectedPax != null && expectedPax > 0 && parsedCount > expectedPax) {
      packageCountError = `Số lượng gói dự kiến (${parsedCount}) không được vượt quá ${expectedPax} khách dự kiến.`
    }
  }

  if (trimmedNet && parsedNet == null) {
    packageNetError = 'Nhập số tiền không âm (từ 0), tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
  }

  const hasPositiveNet = parsedNet != null && compareDecimals(parsedNet, '0') === 1

  let effectiveCount: number | null = parsedCount
  let autoCountDefaultApplied = false
  if (
    !trimmedCount
    && totalPlannedRooms > 0
    && expectedPax != null
    && expectedPax > 0
    && totalPlannedRooms <= expectedPax
    && (hasPositiveNet || pricedOptions.length === 1)
  ) {
    effectiveCount = totalPlannedRooms
    autoCountDefaultApplied = true
  }

  let predictedEffectiveNetVnd: string | null = parsedNet
  let autoPriceApplied = false
  let normalizedZeroNet = false

  if (effectiveCount != null) {
    if (effectiveCount === 0) {
      // Case 1: Backend normalizes net price to 0 when count is explicitly 0.
      predictedEffectiveNetVnd = '0'
      normalizedZeroNet = true
    } else if (effectiveCount > 0 && !packageNetError) {
      if (!hasPositiveNet) {
        if (pricedOptions.length === 1) {
          // Case 4 (and Case 3): BE automatically uses single positively priced bundle (supports null or 0 input).
          predictedEffectiveNetVnd = decimalText(pricedOptions[0].netPriceVnd) || null
          autoPriceApplied = true
        } else if (pricedOptions.length > 1) {
          // Case 5: Multiple priced bundles — never average.
          packageNetError = `Chuyến có ${pricedOptions.length} gói dịch vụ có đơn giá. Vui lòng chọn một gói căn cứ hoặc nhập đơn giá thuần mỗi gói lớn hơn 0 VND (không tự lấy trung bình).`
        } else {
          // Case 6: No priced bundles — require manual positive price.
          packageNetError = 'Chuyến chưa có gói dịch vụ nào có đơn giá dương. Vui lòng nhập doanh thu thuần mỗi gói lớn hơn 0 VND.'
        }
      }
    }
  }

  const effectiveBasisHint = normalizedZeroNet
    ? 'Số lượng gói = 0: hệ thống sẽ chuẩn hóa doanh thu gói dịch vụ về 0 VND.'
    : autoPriceApplied && pricedOptions.length === 1
      ? `Tự động sử dụng đơn giá của gói dịch vụ duy nhất (${pricedOptions[0].packageCode}: ${formatMoney(pricedOptions[0].netPriceVnd, 'VND')}).`
      : pricedOptions.length === 1
        ? `Để trống hoặc nhập 0 để hệ thống tự động sử dụng đơn giá của gói dịch vụ duy nhất (${pricedOptions[0].packageCode}: ${formatMoney(pricedOptions[0].netPriceVnd, 'VND')}), hoặc nhập đơn giá thuần riêng.`
        : pricedOptions.length > 1
          ? `Chuyến có ${pricedOptions.length} gói có đơn giá. Chọn một gói căn cứ bên dưới hoặc nhập trực tiếp đơn giá thuần mỗi gói (hệ thống lưu giá trị VND, không lưu mã gói).`
          : 'Nhập đơn giá thuần mỗi gói lớn hơn 0 VND khi có số lượng gói dự kiến lớn hơn 0.'

  return {
    packageCountError,
    packageNetError,
    effectiveBasisHint,
    predictedEffectiveCount: effectiveCount,
    predictedEffectiveNetVnd,
    autoCountDefaultApplied,
    autoPriceApplied,
    normalizedZeroNet,
  }
}

/** HF03-A: Exact Backend packagePriceBasis enum mapping (CruisePreparationService.java:1280–1295). */
const PACKAGE_PRICE_BASIS_LABELS: Record<string, string> = {
  CRUISE_BUNDLE: 'Căn cứ giá gói dịch vụ của chuyến',
  MANUAL_OVERRIDE: 'Đơn giá dự báo nhập thủ công',
  MULTI_BUNDLE_SELECTION_REQUIRED: 'Có nhiều gói dịch vụ, cần chọn căn cứ đơn giá',
  MISSING_PRICE: 'Chưa có căn cứ đơn giá hợp lệ',
  NONE: 'Không dự kiến doanh thu gói dịch vụ',
  // Historical compatibility aliases
  EXPLICIT_INPUT: 'Đơn giá dự báo nhập thủ công',
  SINGLE_ACTIVE_PACKAGE: 'Căn cứ giá gói dịch vụ của chuyến',
}

export function formatPackagePriceBasis(basis: string | null | undefined): string {
  if (!basis || !basis.trim()) return 'Chưa xác định'
  const normalized = basis.trim().toUpperCase()
  return PACKAGE_PRICE_BASIS_LABELS[normalized] ?? `Căn cứ chưa chuẩn hóa (${basis.trim()})`
}

/** HF03-B: Exact Backend economics blocker codes (CruisePreparationService.java & CruiseMainflowService). */
const ECONOMICS_BLOCKER_LABELS: Record<string, string> = {
  ECONOMICS_FORECAST_INVALID: 'Dự báo kinh tế của chuyến chưa hợp lệ hoặc còn thiếu dữ liệu đầu vào.',
  ECONOMICS_FIXED_COST_REQUIRED: 'Chưa thiết lập chi phí cố định (ngân sách vận hành) cho chuyến. Vui lòng nhập chi phí cố định trước khi tính dự báo kinh tế.',
  ECONOMICS_COST_BASIS_INCOMPLETE: 'Thiếu căn cứ chi phí nguồn cung để hoàn tất dự báo kinh tế. Vui lòng hoàn thiện đơn giá các mục chi phí liên quan.',
  ECONOMICS_CURRENCY_UNSUPPORTED: 'Tiền tệ của chuyến hiện chưa được hỗ trợ cho bảng dự báo kinh tế. Vui lòng kiểm tra cấu hình tiền tệ (VND).',
  ECONOMICS_SCOPE_UNSUPPORTED: 'Phạm vi tuyến của chuyến hiện chưa được hỗ trợ cho bảng dự báo kinh tế tự động.',
  FORECAST_ROOM_MIX_REQUIRED: 'Chưa thiết lập cơ cấu phòng dự kiến có khách cho chuyến.',
  FORECAST_CABIN_TYPE_INVALID: 'Cơ cấu phòng có hạng phòng không thuộc danh mục hợp lệ.',
  FORECAST_CABIN_TYPE_DUPLICATE: 'Cơ cấu phòng có hạng phòng bị trùng lặp sau khi chuẩn hóa.',
  FORECAST_ROOM_COUNT_INVALID: 'Số phòng dự kiến phải là số nguyên không âm.',
  FORECAST_ROOMS_EXCEED_AVAILABLE: 'Số phòng dự kiến vượt quá số phòng khả dụng của tàu cho dự báo.',
  FORECAST_ROOMS_EXCEED_PASSENGERS: 'Tổng số phòng dự kiến có khách không được lớn hơn số khách dự kiến của chuyến.',
  FORECAST_CAPACITY_INSUFFICIENT: 'Sức chứa thực tế của cơ cấu phòng dự kiến không đáp ứng số khách dự kiến của chuyến.',
  FORECAST_BELOW_MINIMUM_OCCUPANCY: 'Số khách dự kiến thấp hơn mức khách tối thiểu bắt buộc của cơ cấu phòng trên máy chủ.',
  FORECAST_EXPECTED_PASSENGERS_REQUIRED: 'Cần khai báo số khách dự kiến dương trước khi áp dụng cơ cấu phòng.',
  FORECAST_PACKAGE_COUNT_INVALID: 'Số lượng gói dịch vụ dự kiến không hợp lệ hoặc vượt quá số khách dự kiến.',
  FORECAST_PACKAGE_PRICE_INVALID: 'Đơn giá thuần gói dịch vụ dự kiến không hợp lệ (không được âm hoặc bằng 0 khi yêu cầu giá dương).',
  FORECAST_PACKAGE_PRICE_REQUIRED: 'Chưa có căn cứ đơn giá thuần hợp lệ cho gói dịch vụ dự kiến.',
  FORECAST_MULTI_PACKAGE_PRICE_REQUIRED: 'Chuyến có nhiều gói dịch vụ; cần chọn hoặc nhập rõ đơn giá thuần mỗi gói, không tự lấy trung bình.',
  FORECAST_MINIMUM_PASSENGERS_INVALID: 'Số khách tối thiểu vận hành phải là số nguyên dương.',
  FORECAST_AMOUNT_INVALID: 'Số tiền giả định dự báo không hợp lệ (không được âm).',
  // Historical compatibility aliases
  FORECAST_ROOM_MIX_INSUFFICIENT_CAPACITY: 'Sức chứa thực tế của cơ cấu phòng dự kiến không đáp ứng số khách dự kiến của chuyến.',
  FORECAST_PACKAGE_COUNT_EXCEEDS_PASSENGERS: 'Số lượng gói dịch vụ dự kiến vượt quá số khách dự kiến của chuyến.',
  FORECAST_PACKAGE_PRICE_AMBIGUOUS: 'Chuyến có nhiều gói dịch vụ; cần chọn hoặc nhập rõ đơn giá thuần mỗi gói, không tự lấy trung bình.',
  FORECAST_ROOM_RATE_MISSING: 'Còn loại phòng dự kiến chưa có giá đề xuất hoặc giá phòng hợp lệ.',
  FORECAST_ROOM_RATE_STALE: 'Giá phòng đề xuất đang ở trạng thái cần rà soát lại.',
  FORECAST_SUPPLY_COST_INCOMPLETE: 'Chi phí nguồn cung còn mục thiếu đơn giá nên chưa hoàn tất tổng chi phí dự báo.',
  FORECAST_ASSUMPTION_REQUIRED: 'Chưa thiết lập giả định dự báo kinh tế cho chuyến.',
  FORECAST_NO_FINITE_BREAK_EVEN: 'Mức đóng góp thuần trên mỗi khách không dương nên không có điểm hòa vốn hữu hạn.',
}

export function formatEconomicsBlocker(code: string): string {
  const trimmed = code.trim()
  if (!trimmed) return 'Cần rà soát lại giả định dự báo kinh tế.'
  if (ECONOMICS_BLOCKER_LABELS[trimmed]) return ECONOMICS_BLOCKER_LABELS[trimmed]
  const colonIdx = trimmed.indexOf(':')
  if (colonIdx > 0) {
    const prefix = trimmed.slice(0, colonIdx)
    const suffix = trimmed.slice(colonIdx + 1).trim()
    if (prefix === 'FORECAST_ROOMS_EXCEED_AVAILABLE') {
      return `Số phòng dự kiến hạng ${suffix} vượt quá số phòng khả dụng của tàu (${trimmed}).`
    }
    if (prefix === 'FORECAST_CABIN_TYPE_INVALID') {
      return `Hạng phòng "${suffix}" không hợp lệ trong cơ cấu dự báo (${trimmed}).`
    }
    if (prefix === 'FORECAST_CABIN_TYPE_DUPLICATE') {
      return `Hạng phòng ${suffix} bị trùng lặp sau khi chuẩn hóa (${trimmed}).`
    }
    if (prefix === 'FORECAST_ROOM_COUNT_INVALID') {
      return `Số phòng dự kiến hạng ${suffix} không hợp lệ (${trimmed}).`
    }
    if (prefix === 'FORECAST_ROOM_RATE_MISSING') {
      return `Loại phòng ${suffix} chưa có căn cứ giá phòng cho dự báo (${trimmed}).`
    }
    if (prefix === 'FORECAST_ROOM_RATE_STALE') {
      return `Giá đề xuất cho loại phòng ${suffix} đang cần rà soát lại (${trimmed}).`
    }
    if (ECONOMICS_BLOCKER_LABELS[prefix]) {
      return `${ECONOMICS_BLOCKER_LABELS[prefix]} (${trimmed})`
    }
  }
  return `Điều kiện kinh tế cần rà soát từ máy chủ (${trimmed}).`
}

export function isEconomicsBlockerCode(code: string): boolean {
  const upper = code.trim().toUpperCase()
  return upper.startsWith('FORECAST_') || upper.startsWith('ECONOMICS_')
}

export type AssumptionMutationPhase =
  | 'READY_TO_SAVE'
  | 'SAVING'
  | 'SAVE_REJECTED'
  | 'SAVE_OUTCOME_UNKNOWN'
  | 'SAVE_RESPONSE_ACCEPTED'
  | 'ASSUMPTION_READBACK_PENDING'
  | 'FORECAST_READBACK_PENDING'
  | 'VERIFIED'
  | 'CANONICAL_STATE_CHANGED_AFTER_SAVE'

export type AssumptionReadbackState = {
  actorId: string
  cruiseId: string
  expectedRevision: number
  phase: 'SAVE_OUTCOME_UNKNOWN' | 'ASSUMPTION_READBACK_PENDING' | 'FORECAST_READBACK_PENDING'
  acceptedAssumption: Assumption | null
  message: string
}

function normalizedRoomsSignature(rooms: Record<string, number> | null | undefined): string {
  const norm = normalizeSavedRoomsMap(rooms).normalized
  return Object.entries(norm)
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v}`)
    .join(',')
}

/**
 * HF04-D: Compare accepted canonical PUT assumption against independent GET assumption readback.
 */
export function compareCanonicalAssumptions(
  accepted: Assumption,
  readback: Assumption,
): 'MATCHED' | 'NEWER_CONCURRENT_UPDATE' | 'MISMATCHED' {
  if (readback.revision > accepted.revision) return 'NEWER_CONCURRENT_UPDATE'
  if (readback.revision < accepted.revision) return 'MISMATCHED'
  const sameRooms = normalizedRoomsSignature(accepted.forecastRoomsByType) === normalizedRoomsSignature(readback.forecastRoomsByType)
  const samePkgCount = (accepted.forecastPackageCount ?? null) === (readback.forecastPackageCount ?? null)
  const samePkgNet = (accepted.forecastPackageNetVnd == null && readback.forecastPackageNetVnd == null)
    || compareDecimals(accepted.forecastPackageNetVnd, readback.forecastPackageNetVnd) === 0
  const sameOcc = (accepted.derivedAvgOccupancy == null && readback.derivedAvgOccupancy == null)
    || compareDecimals(accepted.derivedAvgOccupancy, readback.derivedAvgOccupancy) === 0
  const sameMin = (accepted.minimumOperationalPassengers ?? null) === (readback.minimumOperationalPassengers ?? null)
  const sameAnc = (accepted.forecastAncillaryNetVnd == null && readback.forecastAncillaryNetVnd == null)
    || compareDecimals(accepted.forecastAncillaryNetVnd, readback.forecastAncillaryNetVnd) === 0
  const sameNote = (accepted.assumptionNote ?? '').trim() === (readback.assumptionNote ?? '').trim()
  return sameRooms && samePkgCount && samePkgNet && sameOcc && sameMin && sameAnc && sameNote
    ? 'MATCHED'
    : 'MISMATCHED'
}

/** Multiply decimal coefficients without converting money to binary floating point. */
export function multiplyDecimals(left: Decimal | null, right: Decimal | null): string | null {
  const a = decimalText(left), b = decimalText(right)
  if (!a || !b) return null
  const scale = (a.split('.')[1]?.length ?? 0) + (b.split('.')[1]?.length ?? 0)
  const product = BigInt(a.replace('.', '')) * BigInt(b.replace('.', ''))
  const negative = product < 0n
  const digits = (negative ? -product : product).toString().padStart(scale + 1, '0')
  const text = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits
  return `${negative ? '-' : ''}${text}`
}

export function economicsWarnings(forecast: Forecast, capacity: number | null, budget: string | null) {
  const warnings: string[] = []
  if (forecast.status === 'INCOMPLETE') warnings.push('Dự báo còn thiếu dữ liệu. Xem lại giả định và các dòng chi phí.')
  if (forecast.status === 'NO_FINITE_BREAK_EVEN') warnings.push('Với giả định hiện tại, chuyến không có điểm hòa vốn hữu hạn.')
  if (compareDecimals(forecast.passengers, forecast.minimumOperationalPassengers) === -1)
    warnings.push('Khách dự kiến thấp hơn ngưỡng vận hành tối thiểu.')
  if (compareDecimals(forecast.passengers, forecast.breakEvenPassengers) === -1)
    warnings.push('Khách dự kiến thấp hơn điểm hòa vốn.')
  if (compareDecimals(forecast.breakEvenPassengers, capacity) === 1)
    warnings.push('Ngưỡng hòa vốn vượt sức chứa đã xác minh của tàu.')
  if (compareDecimals(forecast.projectedCostVnd, budget) === 1)
    warnings.push('Chi phí dự toán vượt ngân sách vận hành.')
  return warnings
}

export function readDecimalInput(raw: string, digits: number, fraction = 4) {
  const value = raw.trim().replace(',', '.')
  const pattern = fraction ? `^\\d{1,${digits}}(?:\\.\\d{1,${fraction}})?$` : `^[1-9]\\d{0,${digits - 1}}$`
  return new RegExp(pattern).test(value) ? value : null
}

export function readNonNegativeIntegerInput(raw: string, max = 2147483647): number | null {
  const trimmed = raw.trim()
  if (!/^\d{1,10}$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= max ? parsed : null
}

export function readOccupancyInput(raw: string): string | null {
  const normalized = readDecimalInput(raw, 1, 2)
  if (!normalized) return null
  const cmpLow = compareDecimals(normalized, '0.01')
  const cmpHigh = compareDecimals(normalized, '2.00')
  if (cmpLow == null || cmpHigh == null || cmpLow < 0 || cmpHigh > 0) return null
  return normalized
}

/** Exact arbitrary-precision decimal comparison without floating-point rounding. */
export function compareDecimals(left: Decimal | null | undefined, right: Decimal | null | undefined): -1 | 0 | 1 | null {
  const a = decimalText(left)
  const b = decimalText(right)
  if (!a || !b) return null
  const parse = (text: string) => {
    const neg = text.startsWith('-')
    const unsigned = neg ? text.slice(1) : text
    const [whole, frac = ''] = unsigned.split('.')
    return { neg, whole, frac }
  }
  const pa = parse(a)
  const pb = parse(b)
  const scale = Math.max(pa.frac.length, pb.frac.length)
  const toScaled = (p: { neg: boolean; whole: string; frac: string }) => {
    const digits = BigInt(p.whole + p.frac.padEnd(scale, '0'))
    return p.neg ? -digits : digits
  }
  const va = toScaled(pa)
  const vb = toScaled(pb)
  if (va < vb) return -1
  if (va > vb) return 1
  return 0
}

export const supplyComponents: Record<string, string> = {
  ALL_IN: 'Chi phí trọn gói',
  DIRECT_NON_LABOR: 'Chi phí trực tiếp ngoài nhân công',
}

export const supplyCostGroupLabels: Record<string, string> = {
  VESSEL: 'Chi phí tàu',
  FUEL_MOVEMENT: 'Nhiên liệu và di chuyển',
  PORT_BERTH_AGENCY: 'Cảng, cầu bến và đại lý',
  SHIP_CREW: 'Đội vận hành tàu',
  HOUSEKEEPING: 'Đội buồng phòng',
  COMPANY_STAFF: 'Nhân sự nội bộ',
  SERVICE: 'Dịch vụ trên tàu',
  ACTIVITY: 'Hoạt động trên tàu',
  SHORE_TOUR: 'Tour trên bờ',
  INSURANCE: 'Bảo hiểm',
  MENU_GOODS: 'Nguyên vật liệu và thực đơn',
  EQUIPMENT: 'Thiết bị vận hành',
  OTHER: 'Chi phí khác',
}

export function supplyCostGroupLabel(code: string): string {
  return supplyCostGroupLabels[code] ?? code
}

export function forecastModeLabel(mode: string | null | undefined): string {
  if (mode === 'MANUAL') return 'Điều chỉnh thủ công'
  if (mode === 'LEGACY_UNSPECIFIED') return 'Dữ liệu cũ chưa rõ nguồn'
  return 'Tự động'
}

export function forecastModeTone(mode: string | null | undefined): 'success' | 'info' | 'neutral' {
  if (mode === 'MANUAL') return 'info'
  if (mode === 'LEGACY_UNSPECIFIED') return 'neutral'
  return 'success'
}

export function formatRoomMixBasis(basis: string | null | undefined, mode?: string | null): string {
  if (mode === 'MANUAL' || basis === 'MANUAL_OVERRIDE') {
    return 'Theo cơ cấu cabin đã điều chỉnh thủ công theo từng hạng phòng'
  }
  switch (basis) {
    case 'INVENTORY_PROPORTIONAL_MIN_ROOMS':
      return 'Theo số khách dự kiến và tồn phòng khả dụng'
    case 'MISSING_EXPECTED_PASSENGERS':
      return 'Chưa đủ dữ liệu: cần thiết lập số khách dự kiến'
    case 'NO_AVAILABLE_CABINS':
      return 'Chưa đủ dữ liệu: tàu chưa có cabin khả dụng cho dự báo'
    case 'CAPACITY_INSUFFICIENT':
      return 'Không thể đề xuất: số khách dự kiến vượt quá sức chứa cabin khả dụng'
    case 'NO_FEASIBLE_ALLOCATION':
      return 'Không tìm thấy cơ cấu cabin thỏa mãn giới hạn phòng đơn/đôi và sức chứa tối thiểu'
    default:
      return 'Theo số khách dự kiến và tồn phòng khả dụng'
  }
}

export function formatPackageForecastBasis(basis: string | null | undefined, mode?: string | null): string {
  if (mode === 'MANUAL' || basis === 'MANUAL_OVERRIDE') {
    return 'Theo giả định bán gói đã điều chỉnh thủ công'
  }
  switch (basis) {
    case 'SINGLE_CRUISE_BUNDLE_PER_CABIN':
      return 'Theo giả định bán gói của chuyến (tương ứng số phòng dự kiến)'
    case 'NO_ELIGIBLE_PACKAGE':
      return 'Chuyến chưa có gói dịch vụ đủ điều kiện định giá (mặc định 0 gói)'
    case 'MULTIPLE_BUNDLES_CONSERVATIVE_ZERO':
      return 'Chuyến có nhiều gói dịch vụ; giữ mức bảo thủ 0 gói cho đến khi chọn gói căn cứ'
    case 'AWAITING_ROOM_MIX':
      return 'Chờ hoàn thiện cơ cấu cabin để xác định số gói đề xuất'
    default:
      return 'Theo giả định bán gói của chuyến'
  }
}

export function formatMinPassengersBasis(basis: string | null | undefined, mode?: string | null): string {
  if (mode === 'MANUAL' || basis === 'MANUAL_OVERRIDE') {
    return 'Theo ngưỡng hành khách tối thiểu đã điều chỉnh thủ công'
  }
  switch (basis) {
    case 'BREAK_EVEN_FINANCIAL':
      return 'Theo điểm hòa vốn và điều kiện vận hành'
    case 'NO_FINITE_BREAK_EVEN':
      return 'Chưa xác định: phần đóng góp bù chi phí cố định không dương'
    case 'AWAITING_BREAK_EVEN':
      return 'Chưa đủ dữ liệu để tính điểm hòa vốn và ngưỡng khách tối thiểu'
    default:
      return 'Theo điểm hòa vốn và điều kiện vận hành'
  }
}

export function formatEconomicsWarning(code: string): string {
  switch (code) {
    case 'COST_EXCEEDS_OPERATING_BUDGET':
      return 'Tổng chi phí dự toán hiện vượt quá ngân sách vận hành đang sử dụng.'
    case 'BREAK_EVEN_EXCEEDS_CAPACITY':
      return 'Điểm hòa vốn vượt quá sức chứa tối đa của tàu — phương án kinh tế không khả thi.'
    case 'MIN_PASSENGERS_BELOW_BREAK_EVEN':
      return 'Ngưỡng khách tối thiểu đang thấp hơn điểm hòa vốn tài chính (rủi ro kinh tế).'
    case 'PASSENGERS_BELOW_MIN_OPERATIONAL':
      return 'Số khách dự kiến hiện thấp hơn ngưỡng khách tối thiểu vận hành.'
    case 'MANUAL_ROOM_MIX_INVALID':
      return 'Cơ cấu cabin điều chỉnh thủ công không còn phù hợp với số khách hoặc tồn phòng hiện tại.'
    case 'MANUAL_PACKAGE_FORECAST_INVALID':
      return 'Giả định gói dịch vụ điều chỉnh thủ công cần được rà soát lại.'
    default:
      return code
  }
}

export function formatCostCategoryStatus(status: string): string {
  switch (status) {
    case 'RECORDED':
      return 'Đã ghi nhận'
    case 'ZERO_RECORDED':
      return 'Ghi nhận 0 ₫'
    case 'INCOMPLETE':
      return 'Chưa đủ dữ liệu'
    case 'NO_COST':
    default:
      return 'Không phát sinh'
  }
}

export type RoomMixRow = {
  cabinType: string
  proposal: CabinProposal | null
  inventory: ShipCabinInventoryByType | null
}

export function buildRoomMixRows(
  proposals: CabinProposal[] | null,
  inventory: ShipCabinInventoryByType[] | null,
  savedRooms: Record<string, number> | null,
): RoomMixRow[] {
  const proposalByType = new Map<string, CabinProposal>()
  for (const row of proposals ?? []) {
    proposalByType.set(row.cabinType.trim().toUpperCase(), row)
  }
  const inventoryByType = new Map<string, ShipCabinInventoryByType>()
  for (const row of inventory ?? []) {
    inventoryByType.set(row.cabinType.trim().toUpperCase(), row)
  }
  const codes = new Set<string>([
    ...proposalByType.keys(),
    ...inventoryByType.keys(),
    ...Object.keys(savedRooms ?? {}).map(code => code.trim().toUpperCase()),
  ])
  return Array.from(codes)
    .sort((a, b) => a.localeCompare(b))
    .map(cabinType => ({
      cabinType,
      proposal: proposalByType.get(cabinType) ?? null,
      inventory: inventoryByType.get(cabinType) ?? null,
    }))
}
