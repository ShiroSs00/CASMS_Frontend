import type { CabinProposal, Decimal, Forecast, PackagePriceOption, ShipCabinInventoryByType } from '../api/crm-v3-api'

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

export type PackageAssumptionValidation = {
  packageCountError?: string
  packageNetError?: string
  effectiveBasisHint: string
}

/**
 * Canonical package assumption validation (ECO-R1.3 Cases A–E):
 * - Case A: count === 0 (or null) → net optional; cannot enter net > 0 without count > 0 (Case E).
 * - Case B: count > 0, 1 positively priced option, net omitted → valid (BE uses single option automatically).
 * - Case C: count > 0, >1 positively priced options, net omitted → invalid (must pick option or enter net; never average).
 * - Case D: count > 0, 0 positively priced options, net omitted → invalid (must enter manual net > 0).
 */
export function evaluatePackageAssumption(params: {
  rawPkgCount: string
  rawPkgNet: string
  packageOptions: readonly PackagePriceOption[]
  expectedPassengers: number | null
}): PackageAssumptionValidation {
  const trimmedCount = params.rawPkgCount.trim()
  const trimmedNet = params.rawPkgNet.trim()
  const parsedCount = trimmedCount ? readNonNegativeIntegerInput(trimmedCount) : null
  const parsedNet = trimmedNet ? readDecimalInput(trimmedNet, 15, 4) : null
  const pricedOptions = positivePricePackageOptions(params.packageOptions)

  let packageCountError: string | undefined
  let packageNetError: string | undefined

  if (trimmedCount) {
    if (parsedCount == null) {
      packageCountError = 'Nhập số nguyên không âm (từ 0 gói).'
    } else if (params.expectedPassengers != null && parsedCount > params.expectedPassengers) {
      packageCountError = `Số lượng gói không được vượt quá ${params.expectedPassengers} khách dự kiến.`
    }
  }

  if (trimmedNet && parsedNet == null) {
    packageNetError = 'Nhập số tiền từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
  }

  const hasPositiveNet = parsedNet != null && compareDecimals(parsedNet, '0') === 1

  if (parsedCount != null && parsedCount > 0) {
    if (!hasPositiveNet) {
      if (trimmedNet) {
        packageNetError = 'Khi có số lượng gói dự kiến lớn hơn 0, doanh thu thuần mỗi gói nhập tay phải lớn hơn 0 VND.'
      } else if (pricedOptions.length === 1) {
        // Case B: single positively priced bundle — BE automatically applies its canonical netPriceVnd
      } else if (pricedOptions.length > 1) {
        // Case C: multiple positively priced bundles — never average; require explicit selection or manual input
        packageNetError = `Chuyến có ${pricedOptions.length} gói dịch vụ có đơn giá. Vui lòng chọn một gói căn cứ hoặc nhập đơn giá thuần mỗi gói lớn hơn 0 VND (không tự lấy trung bình).`
      } else {
        // Case D: zero priced bundles — require manual input
        packageNetError = 'Chuyến chưa có gói dịch vụ nào có đơn giá dương. Vui lòng nhập doanh thu thuần mỗi gói lớn hơn 0 VND.'
      }
    }
  } else if (hasPositiveNet && (parsedCount == null || parsedCount === 0)) {
    // Case E: net > 0 with count === 0 or omitted
    packageCountError = 'Cần nhập số lượng gói dự kiến lớn hơn 0 khi đã nhập đơn giá thuần mỗi gói.'
  }

  const effectiveBasisHint = pricedOptions.length === 1
    ? `Để trống để hệ thống tự áp dụng đơn giá gói duy nhất (${pricedOptions[0].packageCode}: ${formatMoney(pricedOptions[0].netPriceVnd, 'VND')}), hoặc nhập đơn giá thuần riêng.`
    : pricedOptions.length > 1
      ? `Chuyến có ${pricedOptions.length} gói có đơn giá. Chọn một gói căn cứ bên dưới hoặc nhập trực tiếp đơn giá thuần mỗi gói (hệ thống lưu giá trị VND, không lưu mã gói).`
      : 'Nhập đơn giá thuần mỗi gói lớn hơn 0 VND khi số lượng gói dự kiến lớn hơn 0.'

  return { packageCountError, packageNetError, effectiveBasisHint }
}

const PACKAGE_PRICE_BASIS_LABELS: Record<string, string> = {
  EXPLICIT_INPUT: 'Đơn giá thuần do Quản lý lịch trình nhập trực tiếp',
  EXPLICIT: 'Đơn giá thuần do Quản lý lịch trình nhập trực tiếp',
  SINGLE_ACTIVE_PACKAGE: 'Tự động lấy từ gói dịch vụ duy nhất có đơn giá trên chuyến',
  SINGLE_PACKAGE_OPTION: 'Tự động lấy từ gói dịch vụ duy nhất có đơn giá trên chuyến',
  AUTO_SINGLE_PACKAGE: 'Tự động lấy từ gói dịch vụ duy nhất có đơn giá trên chuyến',
  NONE: 'Không áp dụng doanh thu gói dịch vụ (0 gói)',
  ZERO_COUNT: 'Không áp dụng doanh thu gói dịch vụ (0 gói)',
  MULTIPLE_PACKAGES_EXPLICIT_REQUIRED: 'Có nhiều gói dịch vụ — cần chọn hoặc nhập rõ đơn giá thuần mỗi gói',
  MISSING: 'Chưa đủ căn cứ đơn giá gói dịch vụ',
}

export function formatPackagePriceBasis(basis: string | null | undefined): string {
  if (!basis || !basis.trim()) return 'Chưa xác định'
  const normalized = basis.trim().toUpperCase()
  return PACKAGE_PRICE_BASIS_LABELS[normalized] ?? basis
}

const ECONOMICS_BLOCKER_LABELS: Record<string, string> = {
  ECONOMICS_FORECAST_INVALID: 'Dự báo kinh tế chưa hợp lệ hoặc còn thiếu dữ liệu đầu vào.',
  FORECAST_ROOMS_EXCEED_AVAILABLE: 'Số phòng dự kiến vượt quá số phòng sẵn sàng cho dự báo.',
  FORECAST_ROOM_MIX_INSUFFICIENT_CAPACITY: 'Sức chứa tối đa của cơ cấu phòng dự kiến thấp hơn số khách dự kiến của chuyến.',
  FORECAST_BELOW_MINIMUM_OCCUPANCY: 'Số phòng dự kiến quá cao so với số khách dự kiến (chưa đạt công suất tối thiểu theo quy tắc máy chủ).',
  FORECAST_PACKAGE_COUNT_EXCEEDS_PASSENGERS: 'Số lượng gói dịch vụ dự kiến vượt quá số khách dự kiến của chuyến.',
  FORECAST_PACKAGE_PRICE_REQUIRED: 'Cần bổ sung doanh thu thuần mỗi gói khi số lượng gói dự kiến lớn hơn 0.',
  FORECAST_PACKAGE_PRICE_AMBIGUOUS: 'Chuyến có nhiều gói dịch vụ có đơn giá; cần nhập rõ đơn giá thuần mỗi gói thay vì để trống.',
  FORECAST_ROOM_RATE_MISSING: 'Còn loại phòng dự kiến chưa có giá đề xuất hoặc giá phòng hợp lệ.',
  FORECAST_ROOM_RATE_STALE: 'Giá phòng đề xuất đang ở trạng thái cần rà soát lại.',
  FORECAST_SUPPLY_COST_INCOMPLETE: 'Chi phí nguồn cung còn mục thiếu đơn giá nên chưa hoàn tất tổng chi phí dự báo.',
  FORECAST_ASSUMPTION_REQUIRED: 'Chưa thiết lập giả định dự báo kinh tế cho chuyến.',
  FORECAST_ROOM_MIX_REQUIRED: 'Chưa thiết lập cơ cấu phòng dự kiến cho chuyến.',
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
      return `Số phòng dự kiến loại ${suffix} vượt quá số phòng sẵn sàng cho dự báo.`
    }
    if (prefix === 'FORECAST_ROOM_RATE_MISSING') {
      return `Loại phòng ${suffix} chưa có căn cứ giá phòng cho dự báo.`
    }
    if (prefix === 'FORECAST_ROOM_RATE_STALE') {
      return `Giá đề xuất cho loại phòng ${suffix} đang cần rà soát lại.`
    }
    if (ECONOMICS_BLOCKER_LABELS[prefix]) {
      return `${ECONOMICS_BLOCKER_LABELS[prefix]} (${suffix})`
    }
  }
  return trimmed
}

export function isEconomicsBlockerCode(code: string): boolean {
  const upper = code.trim().toUpperCase()
  return upper.startsWith('FORECAST_') || upper.startsWith('ECONOMICS_')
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
  OTHER: 'Chi phí khác',
}

export function supplyCostGroupLabel(code: string): string {
  return supplyCostGroupLabels[code] ?? code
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
