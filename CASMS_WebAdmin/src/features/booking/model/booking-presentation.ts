import { cabinTypeLabel } from '@/shared/i18n/business-copy'

// Presentation only. Values come from the existing decoded API models.
export function bookingMoney(amount: number, currency: string) {
  const normalized = currency.trim().toUpperCase()
  const decimals = normalized === 'VND' ? 0 : 2
  const factor = 10 ** decimals
  const rounded = Math.round((amount + Number.EPSILON) * factor) / factor
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: decimals }).format(rounded)} ${normalized}`
}

export function quoteMoney(value: number | null | undefined, currency: string | null | undefined): string {
  if (value == null) return 'Chưa cung cấp'
  if (!Number.isFinite(value) || value < 0) return 'Chưa xác minh'
  const code = currency?.trim().toUpperCase() ?? ''
  if (!/^[A-Z]{3}$/.test(code)) return 'Chưa xác định tiền tệ'
  return bookingMoney(value, code)
}

const PAYMENT_PLAN_LABELS: Record<string, string> = {
  FULL: 'Thanh toán toàn bộ',
  DEPOSIT: 'Đặt cọc trước',
  STAGES: 'Thanh toán theo đợt',
}

export function quotePaymentPlanLabel(plan: string | null | undefined): string {
  const raw = plan?.trim() ?? ''
  if (!raw) return 'Chưa cung cấp'
  return PAYMENT_PLAN_LABELS[raw.toUpperCase()] ?? raw
}

export type QuoteTaxFeeSource = {
  taxesAmount: number | null
  portFeesAmount: number | null
  taxesAndFeesAmount: number | null
}

/**
 * Canonical tax and port fee breakdown rows for server-authoritative quotes.
 * - Both separate: show Thuế and Phí cảng.
 * - Aggregate only: show Thuế và phí.
 * - Partial breakdown + aggregate: show verified aggregate and known component as supporting note (never double-add or subtract).
 * - Partial breakdown without aggregate: show known component + explicit unavailable row for the missing component.
 * - All unavailable: show explicit unavailable breakdown (never invent zero).
 */
export function buildQuoteTaxFeeRows(
  quote: QuoteTaxFeeSource,
  currency: string | null | undefined,
): [string, string][] {
  const hasTax = quote.taxesAmount != null
  const hasPortFee = quote.portFeesAmount != null
  const hasAggregate = quote.taxesAndFeesAmount != null

  if (hasTax && hasPortFee) {
    return [
      ['Thuế', quoteMoney(quote.taxesAmount, currency)],
      ['Phí cảng', quoteMoney(quote.portFeesAmount, currency)],
    ]
  }
  if (!hasTax && !hasPortFee) {
    if (hasAggregate) {
      return [['Thuế và phí', quoteMoney(quote.taxesAndFeesAmount, currency)]]
    }
    return [['Thuế và phí', 'Chưa có chi tiết tách riêng']]
  }
  if (hasAggregate) {
    const knownLabel = hasTax ? 'Trong đó thuế (phần chi tiết còn lại chưa tách riêng)' : 'Trong đó phí cảng (phần chi tiết còn lại chưa tách riêng)'
    const knownValue = hasTax ? quote.taxesAmount : quote.portFeesAmount
    return [
      ['Thuế và phí', quoteMoney(quote.taxesAndFeesAmount, currency)],
      [knownLabel, quoteMoney(knownValue, currency)],
    ]
  }
  return [
    ['Thuế', hasTax ? quoteMoney(quote.taxesAmount, currency) : 'Chưa cung cấp'],
    ['Phí cảng', hasPortFee ? quoteMoney(quote.portFeesAmount, currency) : 'Chưa cung cấp'],
  ]
}

export function cabinTypeName(value: string) {
  return cabinTypeLabel(value)
}
