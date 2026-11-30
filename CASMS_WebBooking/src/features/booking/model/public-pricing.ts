import { bookingMoney } from './booking-presentation'

export function experiencePrice(price: number | null, currency: string) {
  if (price == null || !Number.isFinite(price) || price < 0 || !/^[A-Z]{3}$/.test(currency)) return 'Chưa công bố giá'
  return bookingMoney(price, currency)
}

// Preserve the decimal string supplied by the published package snapshot.
// This is presentation only: no conversion, quote calculation or eligibility rule.
export function publicPrice(amount: string | number | null | undefined, currency: string) {
  if (amount == null || !/^[A-Z]{3}$/.test(currency)) return 'Chưa công bố giá'
  if (typeof amount === 'number' && (!Number.isFinite(amount) || amount < 0)) return 'Chưa công bố giá'
  const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(String(amount))
  if (!match) return 'Chưa công bố giá'
  const whole = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(BigInt(match[1]))
  const fraction = (match[2] ?? '').replace(/0+$/, '')
  return `${whole}${fraction ? ',' + fraction : ''} ${currency}`
}

export function comparableLowest(offers: { selection: { amount: string }; currencyCode: string }[]) {
  // Different currencies cannot share a lowest-price claim without an approved conversion.
  if (new Set(offers.map(offer => offer.currencyCode)).size !== 1) return undefined
  return offers.reduce<bigint | undefined>((lowest, offer) => {
    const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(offer.selection.amount)
    if (!match) return lowest
    const units = BigInt(match[1] + (match[2] ?? '').padEnd(4, '0'))
    return lowest === undefined || units < lowest ? units : lowest
  }, undefined)
}

export function priceUnits(amount: string) {
  const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(amount)
  return match ? BigInt(match[1] + (match[2] ?? '').padEnd(4, '0')) : undefined
}
