import { ApiError } from '@/shared/api'

export const trafficLabels = { DOMESTIC: 'Nội địa', INTERNATIONAL: 'Quốc tế' }
export const passengerLabels = { CRUISE_PASSENGER: 'Khách du thuyền', LOCAL_TOURIST_PASSAGE: 'Khách tham quan địa phương' }
export const eventLabels = { ARRIVAL: 'Khi đến cảng', DEPARTURE: 'Khi rời cảng' }
export const sourceLabels = {
  PUBLISHED: 'Nguồn công bố',
  CONTRACT: 'Theo hợp đồng',
  INTERNAL_POLICY: 'Quy ước nội bộ CASMS',
} as const

export const KNOWN_TAX_CODE_SUGGESTIONS = [
  { code: 'VAT_CRUISE_FARE_EXCLUSIVE', label: 'VAT vé du thuyền nội địa (giá chưa gồm VAT)' },
  { code: 'VAT_CRUISE_INTL_FARE_EXCLUSIVE', label: 'VAT vé du thuyền quốc tế (giá chưa gồm VAT)' },
  { code: 'VAT_STANDARD', label: 'VAT mức chuẩn (áp dụng cho phí quy ước nội bộ)' },
] as const

export type ChargeBusinessStatus = 'ACTIVE' | 'UPCOMING' | 'EXPIRED' | 'DISABLED'

export const chargeStatusLabels: Record<ChargeBusinessStatus, string> = {
  ACTIVE: 'Đang áp dụng',
  UPCOMING: 'Sắp có hiệu lực',
  EXPIRED: 'Hết hiệu lực',
  DISABLED: 'Ngừng sử dụng',
}

export const chargeStatusTones: Record<ChargeBusinessStatus, 'success' | 'info' | 'warning' | 'neutral'> = {
  ACTIVE: 'success',
  UPCOMING: 'info',
  EXPIRED: 'warning',
  DISABLED: 'neutral',
}

export type CommonCharge = {
  nameVi: string
  nameEn: string
  effectiveFrom: string
  effectiveTo: string | null
  active: boolean
  sourceRef: string
  sourceUrl: string | null
  applicabilityNote: string
}
export type Tax = CommonCharge & { taxCode: string; countryCode: string; rate: string }
export type Fee = CommonCharge & {
  portId: string
  feeCode: string
  trafficScope: keyof typeof trafficLabels
  passengerScope: keyof typeof passengerLabels
  chargeEvent: keyof typeof eventLabels
  amount: string
  currencyCode: 'VND' | 'USD'
  vatIncluded: boolean
  sourceKind: keyof typeof sourceLabels
}
export type Charge = Tax | Fee
export type ChargeKind = 'tax' | 'fee'
export type ChargeRecord = { id: string; data: Charge; updatedAt: string }
export const isTax = (row: Charge): row is Tax => 'taxCode' in row

export function canonicalDecimal(value: string) {
  const [whole, fraction = ''] = value.split('.')
  const tail = fraction.replace(/0+$/, '')
  return (whole.replace(/^0+(?=\d)/, '') || '0') + (tail ? '.' + tail : '')
}

export function shiftDecimal(value: string, shift: number) {
  const [whole, fraction = ''] = value.split('.')
  const digits = whole + fraction
  const point = whole.length + shift
  if (point < 0) return canonicalDecimal('0.' + '0'.repeat(-point) + digits)
  if (point >= digits.length) return canonicalDecimal(digits + '0'.repeat(point - digits.length))
  return canonicalDecimal(digits.slice(0, point) + '.' + digits.slice(point))
}

export function exactAmount(value: string) {
  const [whole, fraction] = value.split('.')
  return BigInt(whole || '0').toLocaleString('vi-VN') + (fraction ? ',' + fraction : '')
}

export function todayInVietnam() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key)?.value).join('-')
}

export function isoToVietnameseDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!match) return ''
  return `${match[3]}/${match[2]}/${match[1]}`
}

export function parseVietnameseDateToIso(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return ''
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed)
  if (!match) return null
  const day = Number(match[1])
  const month = Number(match[2])
  const year = Number(match[3])
  if (month < 1 || month > 12 || year < 1900 || year > 9999) return null
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (day < 1 || day > daysInMonth) return null
  return `${match[3]}-${match[2]}-${match[1]}`
}

/**
 * Canonical business status model (Asia/Ho_Chi_Minh business date, exclusive effectiveTo):
 * 1. active === false -> DISABLED (Ngừng sử dụng) — takes precedence over future/past dates
 * 2. today < effectiveFrom -> UPCOMING (Sắp có hiệu lực)
 * 3. effectiveTo && today >= effectiveTo -> EXPIRED (Hết hiệu lực)
 * 4. otherwise -> ACTIVE (Đang áp dụng)
 */
export function resolveChargeStatus(
  data: Pick<CommonCharge, 'active' | 'effectiveFrom' | 'effectiveTo'>,
  today: string = todayInVietnam(),
): ChargeBusinessStatus {
  if (!data.active) return 'DISABLED'
  if (today < data.effectiveFrom) return 'UPCOMING'
  if (data.effectiveTo && today >= data.effectiveTo) return 'EXPIRED'
  return 'ACTIVE'
}

export function effectiveLabel(
  data: Pick<CommonCharge, 'active' | 'effectiveFrom' | 'effectiveTo'>,
  today: string = todayInVietnam(),
) {
  return chargeStatusLabels[resolveChargeStatus(data, today)]
}

export function filterChargeRows(
  rows: readonly ChargeRecord[],
  options: {
    statusFilter?: ChargeBusinessStatus | 'ALL'
    taxSearch?: string
    today?: string
  },
): ChargeRecord[] {
  const statusFilter = options.statusFilter ?? 'ALL'
  const query = (options.taxSearch ?? '').trim().toLowerCase()
  const today = options.today ?? todayInVietnam()

  return rows.filter(record => {
    if (statusFilter !== 'ALL' && resolveChargeStatus(record.data, today) !== statusFilter) {
      return false
    }
    if (query && isTax(record.data)) {
      const haystack = [
        record.data.nameVi,
        record.data.nameEn,
        record.data.taxCode,
        record.data.countryCode,
        record.data.sourceRef,
        record.data.applicabilityNote,
      ].join(' ').toLowerCase()
      return haystack.includes(query)
    }
    return true
  })
}

export function sourceHref(value: string | null) {
  if (!value || !/^https?:\/\/[^\s]+$/.test(value)) return undefined
  try {
    return new URL(value).href
  } catch {
    return undefined
  }
}

export function requiresSourceUrl(kind: ChargeKind, sourceKind?: keyof typeof sourceLabels) {
  return kind === 'tax' || sourceKind === 'PUBLISHED'
}

const CHARGE_ERROR_COPY: Record<string, string> = {
  CHARGE_NEW_EFFECTIVE_VERSION_REQUIRED: 'Không thể sửa trực tiếp mức thu hoặc thông tin chính sách đã lưu. Hãy dùng “Tạo mức mới” với ngày bắt đầu hiệu lực mới.',
  CHARGE_EFFECTIVE_PERIOD_OVERLAP: 'Khoảng thời gian hiệu lực bị chồng lấn với một phiên bản khác trong cùng phạm vi. Bản nháp của bạn vẫn được giữ — hãy tải lại danh mục và kiểm tra khoảng ngày hiệu lực.',
  PORT_FEE_PUBLISHED_SOURCE_REQUIRED: 'Biểu phí thuộc Nguồn công bố bắt buộc phải nhập URL nguồn tham chiếu hợp lệ (HTTP/HTTPS).',
  VND_WHOLE_AMOUNT_REQUIRED: 'Số tiền bằng VND phải là số đồng nguyên (không có phần thập phân).',
  CHARGE_EFFECTIVE_PERIOD_INVALID: 'Ngày hết hiệu lực phải sau ngày bắt đầu hiệu lực.',
  CHARGE_CATALOG_RECORD_NOT_FOUND: 'Không tìm thấy bản ghi danh mục hoặc cảng tương ứng. Hãy tải lại danh mục.',
}

export function chargeErrorMessage(error: unknown) {
  if (error instanceof ApiError && error.code && CHARGE_ERROR_COPY[error.code]) {
    return CHARGE_ERROR_COPY[error.code]
  }
  return error instanceof Error ? error.message : 'Chưa lưu được bản ghi.'
}
