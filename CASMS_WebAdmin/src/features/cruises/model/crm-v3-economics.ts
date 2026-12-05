import type { Decimal, Forecast } from '../api/crm-v3-api'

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

export function readDecimalInput(raw: string, digits: number, fraction = 4) {
  const value = raw.trim().replace(',', '.')
  const pattern = fraction ? `^\\d{1,${digits}}(?:\\.\\d{1,${fraction}})?$` : `^[1-9]\\d{0,${digits - 1}}$`
  return new RegExp(pattern).test(value) ? value : null
}

function compareDecimal(left: Decimal | null, right: Decimal | null) {
  const a = decimalText(left), b = decimalText(right)
  if (!a || !b) return null
  const scale = Math.max(a.split('.')[1]?.length ?? 0, b.split('.')[1]?.length ?? 0)
  const scaled = (value: string) => {
    const [integer, fraction = ''] = value.split('.')
    return BigInt(integer + fraction.padEnd(scale, '0'))
  }
  const difference = scaled(a) - scaled(b)
  return difference === 0n ? 0 : difference > 0n ? 1 : -1
}

export function economicsWarnings(forecast: Forecast, capacity: number | null, budget: string | null) {
  const warnings: string[] = []
  if (forecast.status === 'INCOMPLETE') warnings.push('Dự báo còn thiếu dữ liệu. Xem lại giả định và các dòng chi phí.')
  if (forecast.status === 'NO_FINITE_BREAK_EVEN') warnings.push('Với giả định hiện tại, chuyến không có điểm hòa vốn hữu hạn.')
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
  ALL_IN: 'Chi phí trọn gói',
  DIRECT_NON_LABOR: 'Chi phí trực tiếp ngoài nhân công',
}
