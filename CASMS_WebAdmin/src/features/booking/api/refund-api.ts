import { apiRequest } from '@/shared/api'
import { decimalUnits } from '../model/financial-decimal'

export type RefundStatus = 'Requested' | 'Approved' | 'Completed' | 'Failed' | 'Rejected'

export type RefundLineRecord = {
  refundLineId: string
  refundId: string
  invoiceLineId?: string | null
  baseRefundAmount: number
  taxRefundAmount: number
  reversalChargeId?: string | null
}

export type RefundRecord = {
  refundId: string
  originalPaymentId: string
  finalSettlementId?: string | null
  refundReason: string
  requestedAmount: number
  approvedAmount?: number | null
  currency: string
  requestedAt: string
  approvedByUserId?: string | null
  approvedAt?: string | null
  rejectionReason?: string | null
  rejectedByUserId?: string | null
  rejectedAt?: string | null
  adjustmentInvoiceId?: string | null
  completedAt?: string | null
  processorOrReceiptReference?: string | null
  status: RefundStatus
  idempotencyKey?: string | null
  lines: RefundLineRecord[]
}

export type RefundTotal = {
  currency: string
  status: RefundStatus
  count: number
  requestedAmount: number
  approvedAmount: number
}

const VALID_STATUSES = new Set<string>(['Requested', 'Approved', 'Completed', 'Failed', 'Rejected'])

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Phản hồi ${label} không đúng định dạng đối tượng.`)
  }
  return value as Record<string, unknown>
}

function nonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Thiếu trường bắt buộc ${field} trong phản hồi hoàn tiền.`)
  }
  return value.trim()
}

function finiteNumber(value: unknown, field: string, requirePositive = false): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
  if (!Number.isFinite(num) || (requirePositive ? num <= 0 : num < 0)) {
    throw new Error(`Giá trị tiền tệ ${field} không hợp lệ trong phản hồi hoàn tiền.`)
  }
  return num
}

function optionalPositiveNumber(value: unknown, field: string): number | null | undefined {
  if (value === undefined || value === null) return value
  return finiteNumber(value, field, true)
}

function validTimestamp(value: unknown, field: string): string {
  const text = nonEmptyString(value, field)
  if (!Number.isFinite(Date.parse(text))) {
    throw new Error(`Thời điểm ${field} không hợp lệ trong phản hồi hoàn tiền.`)
  }
  return text
}

function optionalString(value: unknown, field: string): string | null | undefined {
  if (value === undefined || value === null) return value
  if (typeof value !== 'string') throw new Error(`Trường ${field} phải là chuỗi.`)
  return value
}

function optionalTimestamp(value: unknown, field: string): string | null | undefined {
  if (value === undefined || value === null) return value
  return validTimestamp(value, field)
}

function decodeRefundLine(raw: unknown): RefundLineRecord {
  const row = asRecord(raw, 'dòng hoàn tiền')
  return {
    refundLineId: nonEmptyString(row.refundLineId, 'refundLineId'),
    refundId: nonEmptyString(row.refundId, 'refundId'),
    invoiceLineId: optionalString(row.invoiceLineId, 'invoiceLineId'),
    baseRefundAmount: finiteNumber(row.baseRefundAmount, 'baseRefundAmount', false),
    taxRefundAmount: finiteNumber(row.taxRefundAmount, 'taxRefundAmount', false),
    reversalChargeId: optionalString(row.reversalChargeId, 'reversalChargeId'),
  }
}

export function decodeRefundRecord(raw: unknown): RefundRecord {
  const row = asRecord(raw, 'hồ sơ hoàn tiền')
  const status = nonEmptyString(row.status, 'status')
  if (!VALID_STATUSES.has(status)) {
    throw new Error(`Trạng thái hoàn tiền không được hỗ trợ: ${status}`)
  }
  const linesRaw = row.lines === undefined || row.lines === null ? [] : row.lines
  if (!Array.isArray(linesRaw)) {
    throw new Error('Danh sách dòng hoàn tiền (lines) không đúng định dạng mảng.')
  }
  return {
    refundId: nonEmptyString(row.refundId, 'refundId'),
    originalPaymentId: nonEmptyString(row.originalPaymentId, 'originalPaymentId'),
    finalSettlementId: optionalString(row.finalSettlementId, 'finalSettlementId'),
    refundReason: typeof row.refundReason === 'string' ? row.refundReason : '',
    requestedAmount: finiteNumber(row.requestedAmount, 'requestedAmount', true),
    approvedAmount: optionalPositiveNumber(row.approvedAmount, 'approvedAmount'),
    currency: nonEmptyString(row.currency, 'currency'),
    requestedAt: validTimestamp(row.requestedAt, 'requestedAt'),
    approvedByUserId: optionalString(row.approvedByUserId, 'approvedByUserId'),
    approvedAt: optionalTimestamp(row.approvedAt, 'approvedAt'),
    rejectionReason: optionalString(row.rejectionReason, 'rejectionReason'),
    rejectedByUserId: optionalString(row.rejectedByUserId, 'rejectedByUserId'),
    rejectedAt: optionalTimestamp(row.rejectedAt, 'rejectedAt'),
    adjustmentInvoiceId: optionalString(row.adjustmentInvoiceId, 'adjustmentInvoiceId'),
    completedAt: optionalTimestamp(row.completedAt, 'completedAt'),
    processorOrReceiptReference: optionalString(row.processorOrReceiptReference, 'processorOrReceiptReference'),
    status: status as RefundStatus,
    idempotencyKey: optionalString(row.idempotencyKey, 'idempotencyKey'),
    lines: linesRaw.map(decodeRefundLine),
  }
}

export function decodeRefundList(raw: unknown): RefundRecord[] {
  if (!Array.isArray(raw)) {
    throw new Error('Danh sách hoàn tiền không đúng định dạng mảng.')
  }
  const seen = new Set<string>()
  return raw.map(entry => {
    const record = decodeRefundRecord(entry)
    if (seen.has(record.refundId)) {
      throw new Error('Danh sách hoàn tiền chứa mã yêu cầu bị trùng lặp.')
    }
    seen.add(record.refundId)
    return record
  })
}

export function decodeRefundTotals(raw: unknown): RefundTotal[] {
  if (!Array.isArray(raw)) {
    throw new Error('Báo cáo tổng hợp hoàn tiền không đúng định dạng mảng.')
  }
  return raw.map(entry => {
    const row = asRecord(entry, 'dòng tổng hợp hoàn tiền')
    const status = nonEmptyString(row.status, 'status')
    if (!VALID_STATUSES.has(status)) {
      throw new Error(`Trạng thái trong báo cáo hoàn tiền không hợp lệ: ${status}`)
    }
    const count = row.count
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw new Error('Số lượng yêu cầu hoàn tiền trong báo cáo không hợp lệ.')
    }
    return {
      currency: nonEmptyString(row.currency, 'currency'),
      status: status as RefundStatus,
      count,
      requestedAmount: finiteNumber(row.requestedAmount, 'requestedAmount', false),
      approvedAmount: finiteNumber(row.approvedAmount, 'approvedAmount', false),
    }
  })
}

export const refundApi = {
  async get(refundId: string, signal?: AbortSignal): Promise<RefundRecord> {
    const raw = await apiRequest<unknown>(`/refunds/${encodeURIComponent(refundId)}`, { signal })
    const decoded = decodeRefundRecord(raw)
    if (decoded.refundId !== refundId) {
      throw new Error('Phản hồi chi tiết hoàn tiền không khớp mã yêu cầu.')
    }
    return decoded
  },

  async forBooking(bookingId: string, signal?: AbortSignal): Promise<RefundRecord[]> {
    const raw = await apiRequest<unknown>(`/refunds/booking/${encodeURIComponent(bookingId)}`, { signal })
    return decodeRefundList(raw)
  },

  async report(range: { from: string; until: string }): Promise<RefundTotal[]> {
    const raw = await apiRequest<unknown>('/refunds/report', { query: range })
    return decodeRefundTotals(raw)
  },

  async exportReport(range: { from: string; until: string }): Promise<string> {
    const raw = await apiRequest<unknown>('/refunds/report/export', { method: 'POST', body: range })
    if (typeof raw !== 'string') {
      throw new Error('Phản hồi xuất CSV hoàn tiền không đúng định dạng văn bản.')
    }
    return raw
  },

  async approve(refundId: string, approvedAmount: string): Promise<RefundRecord> {
    const raw = await apiRequest<unknown>(`/refunds/${encodeURIComponent(refundId)}/approve`, {
      method: 'POST',
      body: { approvedAmount },
    })
    const decoded = decodeRefundRecord(raw)
    const expectedUnits = decimalUnits(approvedAmount)
    const actualUnits = decoded.approvedAmount != null ? decimalUnits(decoded.approvedAmount) : null
    if (decoded.refundId !== refundId || decoded.status !== 'Approved' || expectedUnits === null || actualUnits !== expectedUnits) {
      throw new Error('Phản hồi phê duyệt hoàn tiền chưa xác nhận đúng số tiền và trạng thái đã duyệt.')
    }
    return decoded
  },

  async reject(refundId: string, reason: string): Promise<RefundRecord> {
    const normalized = reason.trim()
    const raw = await apiRequest<unknown>(`/refunds/${encodeURIComponent(refundId)}/reject`, {
      method: 'POST',
      query: { reason: normalized },
    })
    const decoded = decodeRefundRecord(raw)
    if (decoded.refundId !== refundId || decoded.status !== 'Rejected' || !decoded.rejectionReason?.trim()) {
      throw new Error('Phản hồi từ chối hoàn tiền chưa xác nhận đúng trạng thái và lý do từ chối.')
    }
    return decoded
  },

  async complete(refundId: string, processorOrReceiptReference: string): Promise<RefundRecord> {
    const normalized = processorOrReceiptReference.trim()
    const raw = await apiRequest<unknown>(`/refunds/${encodeURIComponent(refundId)}/complete`, {
      method: 'POST',
      body: { processorOrReceiptReference: normalized },
    })
    const decoded = decodeRefundRecord(raw)
    if (decoded.refundId !== refundId || decoded.status !== 'Completed'
      || decoded.processorOrReceiptReference?.trim() !== normalized) {
      throw new Error('Phản hồi ghi nhận hoàn tiền chưa xác nhận đúng trạng thái hoàn tất và mã chứng từ.')
    }
    return decoded
  },
}

export type RefundAction = 'approve' | 'reject' | 'complete'

export type StoredRefundIntent = {
  action: RefundAction | 'unknown'
  approvedAmount?: string
  reasonHash?: string
  receiptRef?: string
  legacyActionOnly?: boolean
}

export const refundStatusLabels: Record<RefundStatus, string> = {
  Requested: 'Chờ duyệt hoàn tiền.',
  Approved: 'Đã duyệt số tiền hoàn — chờ ghi nhận chi tiền.',
  Completed: 'Đã ghi nhận hoàn tiền.',
  Failed: 'Cần đối soát kết quả hoàn tiền.',
  Rejected: 'Yêu cầu hoàn tiền đã bị từ chối.',
}

export function hashRefundText(value: string): string {
  const normalized = value.trim()
  let hash = 2166136261
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function readStoredRefundIntent(storageKey: string): StoredRefundIntent | null {
  try {
    const raw = sessionStorage.getItem(storageKey)
    if (!raw) return null
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw) as Partial<StoredRefundIntent>
      if (parsed.action === 'approve' || parsed.action === 'reject' || parsed.action === 'complete') {
        return {
          action: parsed.action,
          approvedAmount: typeof parsed.approvedAmount === 'string' ? parsed.approvedAmount : undefined,
          reasonHash: typeof parsed.reasonHash === 'string' ? parsed.reasonHash : undefined,
          receiptRef: typeof parsed.receiptRef === 'string' ? parsed.receiptRef : undefined,
        }
      }
      return { action: 'unknown', legacyActionOnly: true }
    }
    if (raw === 'approve' || raw === 'reject' || raw === 'complete') {
      return { action: raw, legacyActionOnly: true }
    }
    return { action: 'unknown', legacyActionOnly: true }
  } catch {
    return { action: 'unknown', legacyActionOnly: true }
  }
}

export function writeStoredRefundIntent(storageKey: string, intent: StoredRefundIntent | null): boolean {
  try {
    if (intent) sessionStorage.setItem(storageKey, JSON.stringify(intent))
    else sessionStorage.removeItem(storageKey)
    return true
  } catch {
    return false
  }
}

export type RecoveryEvaluation =
  | { kind: 'matched'; message: string }
  | { kind: 'not_applied'; message: string }
  | { kind: 'conflict'; message: string }

export function evaluateRefundRecovery(intent: StoredRefundIntent, fresh: RefundRecord): RecoveryEvaluation {
  if (intent.legacyActionOnly || intent.action === 'unknown') {
    return {
      kind: 'conflict',
      message: `Trạng thái thực tế trên hệ thống: ${refundStatusLabels[fresh.status]} (chưa đủ dữ liệu đối chiếu tự động từ phiên cũ). Vui lòng kiểm tra số tiền/chứng từ trước khi tiếp tục.`,
    }
  }
  if (intent.action === 'approve') {
    if (fresh.status === 'Requested') {
      return { kind: 'not_applied', message: 'Hệ thống chưa ghi nhận phê duyệt hoàn tiền. Bạn có thể kiểm tra lại và thao tác nếu vẫn cần.' }
    }
    const expectedUnits = intent.approvedAmount ? decimalUnits(intent.approvedAmount) : null
    const actualUnits = fresh.approvedAmount != null ? decimalUnits(fresh.approvedAmount) : null
    if (fresh.status === 'Approved' && expectedUnits !== null && actualUnits === expectedUnits) {
      return { kind: 'matched', message: `Đã xác minh trên hệ thống: đã duyệt ${fresh.approvedAmount?.toLocaleString('vi-VN')} ${fresh.currency}.` }
    }
    return {
      kind: 'conflict',
      message: `Hồ sơ trên hệ thống có kết quả khác (${refundStatusLabels[fresh.status]}${fresh.approvedAmount != null ? ` · đã duyệt ${fresh.approvedAmount.toLocaleString('vi-VN')} ${fresh.currency}` : ''}). Không tự gửi lại thao tác cũ.`,
    }
  }
  if (intent.action === 'complete') {
    if (fresh.status === 'Approved') {
      return { kind: 'not_applied', message: 'Hệ thống chưa ghi nhận chứng từ chi tiền. Kiểm tra lại trước khi thao tác tiếp.' }
    }
    if (fresh.status === 'Completed' && intent.receiptRef && fresh.processorOrReceiptReference?.trim() === intent.receiptRef.trim()) {
      return { kind: 'matched', message: `Đã xác minh trên hệ thống: đã ghi nhận hoàn tiền với chứng từ ${fresh.processorOrReceiptReference}.` }
    }
    return {
      kind: 'conflict',
      message: `Hồ sơ trên hệ thống có kết quả khác (${refundStatusLabels[fresh.status]}${fresh.processorOrReceiptReference ? ` · chứng từ ${fresh.processorOrReceiptReference}` : ''}). Không tự gửi lại thao tác cũ.`,
    }
  }
  if (fresh.status === 'Requested' || fresh.status === 'Approved') {
    return { kind: 'not_applied', message: 'Hệ thống chưa ghi nhận từ chối hoàn tiền. Kiểm tra lại trước khi thao tác tiếp.' }
  }
  if (fresh.status === 'Rejected' && intent.reasonHash && fresh.rejectionReason && hashRefundText(fresh.rejectionReason) === intent.reasonHash) {
    return { kind: 'matched', message: 'Đã xác minh trên hệ thống: yêu cầu hoàn tiền đã bị từ chối.' }
  }
  return {
    kind: 'conflict',
    message: `Hồ sơ trên hệ thống có kết quả khác (${refundStatusLabels[fresh.status]}). Không tự gửi lại thao tác cũ.`,
  }
}
