import type { Assumption, CabinProposal, Decimal, Forecast, SaveEconomicsAssumption } from '../api/crm-v3-api'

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

export function addDecimals(left: Decimal | null, right: Decimal | null): string | null {
  const a = decimalText(left), b = decimalText(right)
  if (!a || !b) return null
  const scale = Math.max(a.split('.')[1]?.length ?? 0, b.split('.')[1]?.length ?? 0)
  const scaled = (value: string) => {
    const negative = value.startsWith('-')
    const clean = negative ? value.slice(1) : value
    const [integer, fraction = ''] = clean.split('.')
    const big = BigInt(integer + fraction.padEnd(scale, '0'))
    return negative ? -big : big
  }
  const sum = scaled(a) + scaled(b)
  const negative = sum < 0n
  const digits = (negative ? -sum : sum).toString().padStart(scale + 1, '0')
  const text = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}`.replace(/\.?0+$/, '') || '0' : digits
  return `${negative ? '-' : ''}${text}`
}

export function readDecimalInput(raw: string, digits: number, fraction = 4) {
  const value = raw.trim().replace(',', '.')
  const pattern = fraction ? `^\\d{1,${digits}}(?:\\.\\d{1,${fraction}})?$` : `^[1-9]\\d{0,${digits - 1}}$`
  return new RegExp(pattern).test(value) ? value : null
}

export function readNonNegativeIntegerInput(raw: string): number | null | 'INVALID' {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!/^\d{1,9}$/.test(trimmed)) return 'INVALID'
  const num = Number(trimmed)
  return Number.isSafeInteger(num) && num >= 0 ? num : 'INVALID'
}

export function compareDecimal(left: Decimal | null, right: Decimal | null) {
  const a = decimalText(left), b = decimalText(right)
  if (!a || !b) return null
  const scale = Math.max(a.split('.')[1]?.length ?? 0, b.split('.')[1]?.length ?? 0)
  const scaled = (value: string) => {
    const negative = value.startsWith('-')
    const clean = negative ? value.slice(1) : value
    const [integer, fraction = ''] = clean.split('.')
    const big = BigInt(integer + fraction.padEnd(scale, '0'))
    return negative ? -big : big
  }
  const difference = scaled(a) - scaled(b)
  return difference === 0n ? 0 : difference > 0n ? 1 : -1
}

export function readOccupancyInput(raw: string): string | null | 'INVALID' {
  const trimmed = raw.trim().replace(',', '.')
  if (!trimmed) return null
  if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(trimmed)) return 'INVALID'
  const low = compareDecimal(trimmed, '0.01')
  const high = compareDecimal(trimmed, '2.00')
  if (low == null || high == null || low < 0 || high > 0) return 'INVALID'
  return trimmed
}

export type ShipCabinInventory = {
  roomInventoryByType: Record<string, number>
  maxPhysicalCapacityByType: Record<string, number>
  totalCabins: number
}

export function summarizeShipCabinInventory(
  cabins: readonly { type: string; capacity: number }[] | null | undefined,
): ShipCabinInventory | null {
  if (cabins == null) return null
  const roomInventoryByType: Record<string, number> = {}
  const maxPhysicalCapacityByType: Record<string, number> = {}
  for (const cabin of cabins) {
    const type = cabin.type?.trim().toUpperCase()
    if (!type) continue
    roomInventoryByType[type] = (roomInventoryByType[type] ?? 0) + 1
    if (Number.isSafeInteger(cabin.capacity) && cabin.capacity > 0) {
      maxPhysicalCapacityByType[type] = Math.max(maxPhysicalCapacityByType[type] ?? 0, cabin.capacity)
    }
  }
  return { roomInventoryByType, maxPhysicalCapacityByType, totalCabins: cabins.length }
}

export function canonicalCabinTypes(
  proposals: readonly CabinProposal[] | null | undefined,
  existingRooms: Record<string, number> | null | undefined,
  roomInventoryByType?: Record<string, number> | null,
): string[] {
  const keys = new Set<string>()
  for (const row of proposals ?? []) {
    if (row.cabinType?.trim()) keys.add(row.cabinType.trim().toUpperCase())
  }
  for (const key of Object.keys(roomInventoryByType ?? {})) {
    if (key.trim()) keys.add(key.trim().toUpperCase())
  }
  for (const key of Object.keys(existingRooms ?? {})) {
    if (key.trim()) keys.add(key.trim().toUpperCase())
  }
  return [...keys]
}

export function roomFieldKey(cabinType: string): string {
  return `room:${cabinType.trim().toUpperCase()}`
}

export function assumptionToFormValues(
  assumption: Assumption,
  cabinTypes: readonly string[],
): Record<string, string> {
  const base: Record<string, string> = {
    minimum: decimalText(assumption.minimumOperationalPassengers),
    fare: decimalText(assumption.forecastNetFareVnd),
    ancillary: decimalText(assumption.forecastAncillaryNetVnd),
    packageCount: assumption.forecastPackageCount == null ? '' : String(assumption.forecastPackageCount),
    packageNet: decimalText(assumption.forecastPackageNetVnd),
    avgOccupancy: decimalText(assumption.forecastAvgOccupancy),
    note: assumption.assumptionNote ?? '',
  }
  for (const type of cabinTypes) {
    const count = assumption.forecastRoomsByType?.[type]
    base[roomFieldKey(type)] = count == null ? '' : String(count)
  }
  return base
}

export function validateAssumptionDraft(params: {
  values: Record<string, string>
  cabinTypes: readonly string[]
  useRoomMix: boolean
  expectedPassengers: number | null
  roomInventoryByType?: Record<string, number> | null
}): Record<string, string> {
  const { values, cabinTypes, useRoomMix, expectedPassengers, roomInventoryByType } = params
  const errors: Record<string, string> = {}

  const minimum = (values.minimum ?? '').trim()
  if (minimum && (readDecimalInput(minimum, 10, 0) == null || Number(minimum) > 2147483647)) {
    errors.minimum = 'Nhập số nguyên dương tối đa 2.147.483.647.'
  }

  if (!useRoomMix) {
    const fare = (values.fare ?? '').trim()
    if (fare && readDecimalInput(fare, 15) == null) {
      errors.fare = 'Nhập từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
    }
  }

  const ancillary = (values.ancillary ?? '').trim()
  if (ancillary && readDecimalInput(ancillary, 15) == null) {
    errors.ancillary = 'Nhập từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
  }

  const pkgCountParsed = readNonNegativeIntegerInput(values.packageCount ?? '')
  if (pkgCountParsed === 'INVALID') {
    errors.packageCount = 'Nhập số nguyên không âm.'
  } else if (pkgCountParsed != null && expectedPassengers != null && pkgCountParsed > expectedPassengers) {
    errors.packageCount = `Số gói dự kiến (${pkgCountParsed}) không được vượt số khách dự kiến (${expectedPassengers}).`
  }

  const pkgNetRaw = (values.packageNet ?? '').trim()
  const pkgNetParsed = pkgNetRaw ? readDecimalInput(pkgNetRaw, 15) : null
  if (pkgNetRaw && pkgNetParsed == null) {
    errors.packageNet = 'Nhập từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
  } else if (typeof pkgCountParsed === 'number' && pkgCountParsed > 0 && (!pkgNetParsed || compareDecimal(pkgNetParsed, '0') !== 1)) {
    errors.packageNet = 'Nhập doanh thu thuần lớn hơn 0 cho mỗi gói khi số gói dự kiến lớn hơn 0.'
  }

  const occParsed = readOccupancyInput(values.avgOccupancy ?? '')
  if (occParsed === 'INVALID') {
    errors.avgOccupancy = 'Nhập số thập phân trong khoảng 0,01 đến 2,00.'
  }

  if (useRoomMix) {
    for (const type of cabinTypes) {
      const key = roomFieldKey(type)
      const parsed = readNonNegativeIntegerInput(values[key] ?? '')
      if (parsed === 'INVALID') {
        errors[key] = 'Nhập số phòng nguyên không âm.'
      } else if (parsed != null && roomInventoryByType && parsed > (roomInventoryByType[type] ?? 0)) {
        errors[key] = `Không được vượt số phòng hiện có (${roomInventoryByType[type] ?? 0} phòng).`
      }
    }
  }

  if (!(values.note ?? '').trim()) {
    errors.note = 'Nhập căn cứ dự báo.'
  } else if ((values.note ?? '').trim().length > 2000) {
    errors.note = 'Căn cứ dự báo tối đa 2.000 ký tự.'
  }

  return errors
}

export function buildSaveAssumptionPayload(params: {
  values: Record<string, string>
  expectedRevision: number
  previous: Assumption
  cabinTypes: readonly string[]
  useRoomMix: boolean
}): SaveEconomicsAssumption {
  const { values, expectedRevision, previous, cabinTypes, useRoomMix } = params
  const hasField = (name: string) => Object.prototype.hasOwnProperty.call(values, name)
  const minimumRaw = hasField('minimum') ? (values.minimum ?? '').trim() : null
  const pkgCountParsed = hasField('packageCount') ? readNonNegativeIntegerInput(values.packageCount ?? '') : undefined
  const pkgNetParsed = hasField('packageNet')
    ? ((values.packageNet ?? '').trim() ? readDecimalInput(values.packageNet ?? '', 15) : null)
    : undefined
  const occParsed = hasField('avgOccupancy') ? readOccupancyInput(values.avgOccupancy ?? '') : undefined
  const ancillaryParsed = hasField('ancillary')
    ? ((values.ancillary ?? '').trim() ? readDecimalInput(values.ancillary ?? '', 15) : null)
    : undefined

  let forecastRoomsByType: Record<string, number> | null = previous.forecastRoomsByType
    ? { ...previous.forecastRoomsByType }
    : null
  if (useRoomMix) {
    const map: Record<string, number> = {}
    for (const [prevType, prevCount] of Object.entries(previous.forecastRoomsByType ?? {})) {
      const normalized = prevType.trim().toUpperCase()
      if (!hasField(roomFieldKey(normalized))) {
        map[normalized] = prevCount
      }
    }
    for (const type of cabinTypes) {
      const fieldKey = roomFieldKey(type)
      if (!hasField(fieldKey)) {
        const prevCount = previous.forecastRoomsByType?.[type]
        if (prevCount != null) map[type] = prevCount
        continue
      }
      const parsed = readNonNegativeIntegerInput(values[fieldKey] ?? '')
      if (typeof parsed === 'number') map[type] = parsed
    }
    forecastRoomsByType = Object.keys(map).length > 0 ? map : null
  }

  return {
    expectedRevision,
    minimumOperationalPassengers: minimumRaw === null
      ? previous.minimumOperationalPassengers
      : (minimumRaw ? Number(minimumRaw) : null),
    forecastNetFareVnd: useRoomMix
      ? (decimalText(previous.forecastNetFareVnd) || null)
      : hasField('fare')
        ? ((values.fare ?? '').trim() ? readDecimalInput(values.fare ?? '', 15) : null)
        : (decimalText(previous.forecastNetFareVnd) || null),
    forecastAncillaryNetVnd: ancillaryParsed === undefined
      ? (decimalText(previous.forecastAncillaryNetVnd) || null)
      : ancillaryParsed,
    assumptionNote: hasField('note') ? (values.note ?? '').trim() : (previous.assumptionNote ?? ''),
    forecastRoomsByType,
    forecastPackageCount: pkgCountParsed === undefined
      ? previous.forecastPackageCount
      : (typeof pkgCountParsed === 'number' ? pkgCountParsed : null),
    forecastPackageNetVnd: pkgNetParsed === undefined
      ? (decimalText(previous.forecastPackageNetVnd) || null)
      : pkgNetParsed,
    forecastAvgOccupancy: occParsed === undefined
      ? (decimalText(previous.forecastAvgOccupancy) || null)
      : (occParsed && occParsed !== 'INVALID' ? occParsed : null),
  }
}

export type RoomMixEstimate = {
  totalRooms: number
  missingPriceTypes: string[]
  stalePriceTypes: string[]
  proposalsFresh: boolean
  estimatedRoomRevenueVnd: string | null
  capacityVerified: boolean
  maxForecastCapacity: number | null
  capacityInsufficient: boolean
}

export function evaluateRoomMixEstimate(params: {
  roomsByType: Record<string, number> | null | undefined
  proposals: readonly CabinProposal[] | null | undefined
  proposalsFresh?: boolean
  expectedPassengers: number | null
  maxPhysicalCapacityByType?: Record<string, number> | null
}): RoomMixEstimate {
  const { roomsByType, proposals, proposalsFresh = true, expectedPassengers, maxPhysicalCapacityByType } = params
  const entries = Object.entries(roomsByType ?? {}).filter(([, count]) => count > 0)
  const proposalByType = new Map((proposals ?? []).map(row => [row.cabinType.trim().toUpperCase(), row]))

  let totalRooms = 0
  const missingPriceTypes: string[] = []
  const stalePriceTypes: string[] = []
  let revenueAcc: string | null = entries.length > 0 && proposalsFresh ? '0' : null
  let capacityVerified = entries.length > 0 && Boolean(maxPhysicalCapacityByType)
  let maxForecastCapacity = 0

  for (const [rawType, count] of entries) {
    const type = rawType.trim().toUpperCase()
    totalRooms += count
    const prop = proposalByType.get(type)
    const rate = prop?.enteredRoomAmountVnd ?? prop?.proposedRoomAmountVnd ?? null
    if (!proposalsFresh) {
      revenueAcc = null
    } else if (prop?.stale) {
      stalePriceTypes.push(type)
      revenueAcc = null
    } else if (rate == null || compareDecimal(rate, '0') !== 1) {
      missingPriceTypes.push(type)
      revenueAcc = null
    } else if (revenueAcc != null) {
      const lineTotal = multiplyDecimals(rate, count)
      revenueAcc = lineTotal != null ? addDecimals(revenueAcc, lineTotal) : null
    }

    if (capacityVerified && maxPhysicalCapacityByType && maxPhysicalCapacityByType[type] != null) {
      // Backend V3 formula: min(2, max physical capacity of cabin type)
      const capPerRoom = Math.max(1, Math.min(2, maxPhysicalCapacityByType[type]))
      maxForecastCapacity += count * capPerRoom
    } else {
      capacityVerified = false
    }
  }

  const capacityInsufficient = Boolean(
    capacityVerified && expectedPassengers != null && expectedPassengers > 0 && expectedPassengers > maxForecastCapacity,
  )

  return {
    totalRooms,
    missingPriceTypes,
    stalePriceTypes,
    proposalsFresh,
    estimatedRoomRevenueVnd: revenueAcc,
    capacityVerified,
    maxForecastCapacity: capacityVerified ? maxForecastCapacity : null,
    capacityInsufficient,
  }
}

export function economicsWarnings(forecast: Forecast, capacity: number | null, budget: string | null) {
  const warnings: string[] = []
  if (forecast.status === 'INCOMPLETE') warnings.push('Dự báo còn thiếu dữ liệu. Xem lại cơ cấu phòng, giá phòng, gói dịch vụ và các dòng chi phí.')
  if (forecast.status === 'NO_FINITE_BREAK_EVEN') warnings.push('Không xác định được điểm hòa vốn hữu hạn với giả định hiện tại.')
  if (compareDecimal(forecast.passengers, forecast.minimumOperationalPassengers) === -1)
    warnings.push('Khách dự kiến thấp hơn ngưỡng vận hành tối thiểu.')
  if (compareDecimal(forecast.passengers, forecast.breakEvenPassengers) === -1)
    warnings.push('Khách dự kiến thấp hơn điểm hòa vốn.')
  if (compareDecimal(forecast.breakEvenPassengers, capacity) === 1)
    warnings.push('Ngưỡng hòa vốn vượt sức chứa đã xác minh của tàu.')
  if (compareDecimal(forecast.projectedCostVnd, budget) === 1)
    warnings.push('Chi phí dự toán vượt ngân sách vận hành.')
  return warnings
}

export const supplyComponents: Record<string, string> = {
  ALL_IN: 'Chi phí trọn gói đã bao gồm nhân công',
  DIRECT_NON_LABOR: 'Chi phí trực tiếp ngoài nhân công',
}
