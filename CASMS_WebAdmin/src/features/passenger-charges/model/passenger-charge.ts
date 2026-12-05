export const trafficLabels = { DOMESTIC: 'Nội địa', INTERNATIONAL: 'Quốc tế' }
export const passengerLabels = { CRUISE_PASSENGER: 'Khách du thuyền', LOCAL_TOURIST_PASSAGE: 'Khách tham quan địa phương' }
export const eventLabels = { ARRIVAL: 'Khi đến cảng', DEPARTURE: 'Khi rời cảng' }
export const sourceLabels = { PUBLISHED: 'Biểu phí công bố', CONTRACT: 'Hợp đồng', INTERNAL_POLICY: 'Chính sách nội bộ' }

export type CommonCharge = { nameVi: string; nameEn: string; effectiveFrom: string; effectiveTo: string | null; active: boolean;
  sourceRef: string; sourceUrl: string | null; applicabilityNote: string }
export type Tax = CommonCharge & { taxCode: string; countryCode: string; rate: string }
export type Fee = CommonCharge & { portId: string; feeCode: string; trafficScope: keyof typeof trafficLabels;
  passengerScope: keyof typeof passengerLabels; chargeEvent: keyof typeof eventLabels; amount: string;
  currencyCode: 'VND' | 'USD'; vatIncluded: boolean; sourceKind: keyof typeof sourceLabels }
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
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key)?.value).join('-')
}
export function effectiveLabel(data: CommonCharge) {
  const today = todayInVietnam()
  if (data.effectiveTo && today >= data.effectiveTo) return 'Hết hiệu lực'
  if (today < data.effectiveFrom) return 'Chưa đến ngày áp dụng'
  return data.active ? 'Đang áp dụng' : 'Ngừng sử dụng'
}
export function sourceHref(value: string | null) {
  if (!value || !/^https?:\/\/[^\s]+$/.test(value)) return undefined
  try { return new URL(value).href } catch { return undefined }
}
