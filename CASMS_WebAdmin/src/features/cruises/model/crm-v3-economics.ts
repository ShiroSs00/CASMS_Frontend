import type { Decimal } from '../api/crm-v3-api'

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

export function readDecimalInput(raw: string, digits: number, fraction = 4) {
  const value = raw.trim().replace(',', '.')
  const pattern = fraction ? `^\\d{1,${digits}}(?:\\.\\d{1,${fraction}})?$` : `^[1-9]\\d{0,${digits - 1}}$`
  return new RegExp(pattern).test(value) ? value : null
}

export const supplyComponents: Record<string, string> = {
  ALL_IN: 'Chi phí trọn gói',
  DIRECT_NON_LABOR: 'Chi phí trực tiếp ngoài nhân công',
}
