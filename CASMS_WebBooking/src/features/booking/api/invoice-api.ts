import { apiRequest } from '@/shared/api'

export type InvoiceStatus = 'Draft' | 'Issued' | 'Superseded' | 'Voided'
export type InvoiceDocumentType = 'BookingInvoice' | 'PreliminaryFolio' | 'FinalStatement' | 'AdjustmentStatement'

export type InvoiceLineRecord = {
  invoiceLineId: string
  invoiceId: string
  sourceChargeId: string | null
  lineNo: number
  descriptionSnapshot: string
  quantitySnapshot: number
  baseAmountSnapshot: number
  taxAmountSnapshot: number
  totalAmountSnapshot: number
  bookingFareAmountSnapshot: number | null
}

export type InvoiceRecord = {
  invoiceId: string
  bookingId: string | null
  bookingReference: string | null
  onboardAccountId: string | null
  invoiceReference: string
  documentType: InvoiceDocumentType
  versionNo: number
  issuedAt: string
  sourceCutoffAt: string | null
  currency: string
  snapshotTotalAmount: number
  snapshotNetAmountDue: number
  status: InvoiceStatus
  documentReference: string | null
  lines: InvoiceLineRecord[]
}

const VALID_STATUSES = new Set<string>(['Draft', 'Issued', 'Superseded', 'Voided'])
const VALID_TYPES = new Set<string>(['BookingInvoice', 'PreliminaryFolio', 'FinalStatement', 'AdjustmentStatement'])

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Phản hồi ${label} không đúng định dạng đối tượng.`)
  }
  return value as Record<string, unknown>
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Thiếu trường bắt buộc ${field} trong dữ liệu hóa đơn.`)
  }
  return value.trim()
}

function optionalString(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new Error(`Trường ${field} trong hóa đơn phải là chuỗi.`)
  return value.trim() || null
}

function requiredTimestamp(value: unknown, field: string): string {
  const text = requiredString(value, field)
  if (!Number.isFinite(Date.parse(text))) {
    throw new Error(`Thời điểm ${field} trong hóa đơn không hợp lệ.`)
  }
  return text
}

function optionalTimestamp(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null
  return requiredTimestamp(value, field)
}

function finiteAmount(value: unknown, field: string, allowNegative: boolean): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
  if (!Number.isFinite(num) || (!allowNegative && num < 0)) {
    throw new Error(`Giá trị tiền tệ ${field} trong hóa đơn không hợp lệ.`)
  }
  return num
}

function optionalAmount(value: unknown, field: string, allowNegative: boolean): number | null {
  if (value === undefined || value === null) return null
  return finiteAmount(value, field, allowNegative)
}

function safePositiveInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Trường số nguyên ${field} trong hóa đơn không hợp lệ.`)
  }
  return value
}

export function decodeInvoiceLine(raw: unknown, expectedInvoiceId: string, allowSignedAmounts: boolean): InvoiceLineRecord {
  const row = asRecord(raw, 'dòng chi tiết hóa đơn')
  const invoiceId = requiredString(row.invoiceId, 'lines[].invoiceId')
  if (invoiceId !== expectedInvoiceId) {
    throw new Error('Dòng chi tiết không thuộc đúng chứng từ hóa đơn đang đối chiếu.')
  }
  return {
    invoiceLineId: requiredString(row.invoiceLineId, 'lines[].invoiceLineId'),
    invoiceId,
    sourceChargeId: optionalString(row.sourceChargeId, 'lines[].sourceChargeId'),
    lineNo: safePositiveInt(row.lineNo, 'lines[].lineNo'),
    descriptionSnapshot: requiredString(row.descriptionSnapshot, 'lines[].descriptionSnapshot'),
    quantitySnapshot: finiteAmount(row.quantitySnapshot, 'lines[].quantitySnapshot', false),
    baseAmountSnapshot: finiteAmount(row.baseAmountSnapshot, 'lines[].baseAmountSnapshot', allowSignedAmounts),
    taxAmountSnapshot: finiteAmount(row.taxAmountSnapshot, 'lines[].taxAmountSnapshot', allowSignedAmounts),
    totalAmountSnapshot: finiteAmount(row.totalAmountSnapshot, 'lines[].totalAmountSnapshot', allowSignedAmounts),
    bookingFareAmountSnapshot: optionalAmount(row.bookingFareAmountSnapshot, 'lines[].bookingFareAmountSnapshot', allowSignedAmounts),
  }
}

export function decodeInvoiceRecord(
  raw: unknown,
  options?: { expectedBookingId?: string; expectedInvoiceId?: string },
): InvoiceRecord {
  const row = asRecord(raw, 'hóa đơn')
  const invoiceId = requiredString(row.invoiceId, 'invoiceId')
  if (options?.expectedInvoiceId && invoiceId !== options.expectedInvoiceId) {
    throw new Error('Phản hồi chi tiết hóa đơn không khớp mã chứng từ yêu cầu.')
  }
  const bookingId = optionalString(row.bookingId, 'bookingId')
  if (options?.expectedBookingId && bookingId !== options.expectedBookingId) {
    throw new Error('Phản hồi hóa đơn không khớp đặt chỗ đang xem.')
  }
  const documentType = requiredString(row.documentType, 'documentType')
  if (!VALID_TYPES.has(documentType)) {
    throw new Error(`Loại chứng từ không được hỗ trợ: ${documentType}`)
  }
  const status = requiredString(row.status, 'status')
  if (!VALID_STATUSES.has(status)) {
    throw new Error(`Trạng thái chứng từ không được hỗ trợ: ${status}`)
  }
  const currency = requiredString(row.currency, 'currency').toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new Error(`Đơn vị tiền tệ hóa đơn không hợp lệ: ${currency}`)
  }
  const allowSignedAmounts = documentType === 'AdjustmentStatement'
  const linesRaw = row.lines === undefined || row.lines === null ? [] : row.lines
  if (!Array.isArray(linesRaw)) {
    throw new Error('Danh sách khoản mục hóa đơn (lines) không đúng định dạng mảng.')
  }
  const seenLineIds = new Set<string>()
  const lines = linesRaw.map(item => {
    const decoded = decodeInvoiceLine(item, invoiceId, allowSignedAmounts)
    if (seenLineIds.has(decoded.invoiceLineId)) {
      throw new Error('Danh sách khoản mục hóa đơn chứa mã dòng bị trùng lặp.')
    }
    seenLineIds.add(decoded.invoiceLineId)
    return decoded
  })

  return {
    invoiceId,
    bookingId,
    bookingReference: optionalString(row.bookingReference, 'bookingReference'),
    onboardAccountId: optionalString(row.onboardAccountId, 'onboardAccountId'),
    invoiceReference: requiredString(row.invoiceReference, 'invoiceReference'),
    documentType: documentType as InvoiceDocumentType,
    versionNo: safePositiveInt(row.versionNo, 'versionNo'),
    issuedAt: requiredTimestamp(row.issuedAt, 'issuedAt'),
    sourceCutoffAt: optionalTimestamp(row.sourceCutoffAt, 'sourceCutoffAt'),
    currency,
    snapshotTotalAmount: finiteAmount(row.snapshotTotalAmount, 'snapshotTotalAmount', allowSignedAmounts),
    snapshotNetAmountDue: finiteAmount(row.snapshotNetAmountDue, 'snapshotNetAmountDue', allowSignedAmounts),
    status: status as InvoiceStatus,
    documentReference: optionalString(row.documentReference, 'documentReference'),
    lines,
  }
}

export function decodeInvoiceList(raw: unknown, expectedBookingId: string): InvoiceRecord[] {
  if (!Array.isArray(raw)) {
    throw new Error('Danh sách hóa đơn không đúng định dạng mảng.')
  }
  const seenIds = new Set<string>()
  return raw.map(entry => {
    const decoded = decodeInvoiceRecord(entry, { expectedBookingId })
    if (seenIds.has(decoded.invoiceId)) {
      throw new Error('Danh sách hóa đơn chứa mã chứng từ bị trùng lặp.')
    }
    seenIds.add(decoded.invoiceId)
    return decoded
  })
}

export function canCustomerReadBookingInvoices(input: {
  status: string
  userId?: string | null
  roles: readonly string[]
  hasPaymentRead: boolean
  bookedByUserId?: string | null
}): boolean {
  return (
    input.status === 'ready'
    && Boolean(input.userId)
    && input.roles.includes('PASSENGER')
    && input.hasPaymentRead
    && Boolean(input.bookedByUserId)
    && input.userId === input.bookedByUserId
  )
}

export const customerInvoiceApi = {
  async listForBooking(bookingId: string, signal?: AbortSignal): Promise<InvoiceRecord[]> {
    const raw = await apiRequest<unknown>(`/invoices/booking/${encodeURIComponent(bookingId)}`, { signal })
    return decodeInvoiceList(raw, bookingId)
  },

  async detail(invoiceId: string, expectedBookingId: string, signal?: AbortSignal): Promise<InvoiceRecord> {
    const raw = await apiRequest<unknown>(`/invoices/${encodeURIComponent(invoiceId)}`, { signal })
    return decodeInvoiceRecord(raw, { expectedInvoiceId: invoiceId, expectedBookingId })
  },
}
