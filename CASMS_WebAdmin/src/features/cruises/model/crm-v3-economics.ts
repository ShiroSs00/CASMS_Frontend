import type { CabinProposal, Decimal, Forecast, ShipCabinInventoryByType } from '../api/crm-v3-api'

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
