import { apiRequest } from '@/shared/api'

export type CancellationScenario = 'CUSTOMER' | 'COMPANY' | 'OPERATIONAL_DISRUPTION'
export type CancellationStatus = 'PENDING_OPS' | 'PENDING_FINANCE' | 'COMPLETED' | 'REJECTED' | 'WITHDRAWN'
export type CancellationAction = 'verify' | 'approve' | 'reject' | 'withdraw'

export const cancellationStatus: Record<CancellationStatus, string> = {
  PENDING_OPS: 'Chờ điều hành xác minh',
  PENDING_FINANCE: 'Chờ tài chính duyệt',
  COMPLETED: 'Đã hủy đặt chỗ',
  REJECTED: 'Đã từ chối hủy',
  WITHDRAWN: 'Đã rút yêu cầu',
}

export type CancellationCase = {
  caseId: string
  bookingId: string
  scenario: CancellationScenario
  status: CancellationStatus
  reason: string
  requestedAt: string
  departureAt: string
  revision: number
  issueId?: string | null
  verifiedBy?: string | null
  verifiedAt?: string | null
  decidedBy?: string | null
  decidedAt?: string | null
  decisionReason?: string | null
  refundPolicy?: string
  allowedActions: CancellationAction[]
}

const VALID_SCENARIOS = new Set<string>(['CUSTOMER', 'COMPANY', 'OPERATIONAL_DISRUPTION'])
const VALID_STATUSES = new Set<string>(['PENDING_OPS', 'PENDING_FINANCE', 'COMPLETED', 'REJECTED', 'WITHDRAWN'])
const VALID_ACTIONS = new Set<string>(['verify', 'approve', 'reject', 'withdraw'])

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw responseDataError(`Phản hồi ${label} không đúng định dạng dữ liệu.`)
  }
  return value as Record<string, unknown>
}

function nonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw responseDataError(`Thiếu trường bắt buộc ${field} trong phản hồi yêu cầu hủy.`)
  }
  return value.trim()
}

function validTimestamp(value: unknown, field: string): string {
  const text = nonEmptyString(value, field)
  if (!Number.isFinite(Date.parse(text))) {
    throw responseDataError(`Thời gian ${field} không hợp lệ trong phản hồi yêu cầu hủy.`)
  }
  return text
}

function optionalNullableString(value: unknown, field: string): string | null | undefined {
  if (value === undefined || value === null) return value
  if (typeof value !== 'string') {
    throw responseDataError(`Trường ${field} không đúng kiểu chuỗi.`)
  }
  return value
}

function optionalNullableTimestamp(value: unknown, field: string): string | null | undefined {
  if (value === undefined || value === null) return value
  return validTimestamp(value, field)
}

export function decodeCancellationCase(raw: unknown): CancellationCase {
  const row = asRecord(raw, 'yêu cầu hủy')
  const caseId = nonEmptyString(row.caseId, 'caseId')
  const bookingId = nonEmptyString(row.bookingId, 'bookingId')
  const scenario = nonEmptyString(row.scenario, 'scenario')
  if (!VALID_SCENARIOS.has(scenario)) {
    throw responseDataError(`Loại yêu cầu hủy không được hỗ trợ: ${scenario}`)
  }
  const status = nonEmptyString(row.status, 'status')
  if (!VALID_STATUSES.has(status)) {
    throw responseDataError(`Trạng thái yêu cầu hủy không được hỗ trợ: ${status}`)
  }
  if (typeof row.reason !== 'string') {
    throw new Error('Thiếu lý do yêu cầu hủy trong phản hồi.')
  }
  const requestedAt = validTimestamp(row.requestedAt, 'requestedAt')
  const departureAt = validTimestamp(row.departureAt, 'departureAt')
  if (typeof row.revision !== 'number' || !Number.isSafeInteger(row.revision) || row.revision < 0) {
    throw responseDataError('Phiên bản (revision) của yêu cầu hủy không hợp lệ.')
  }
  if (!Array.isArray(row.allowedActions)) {
    throw responseDataError('Thiếu danh sách thao tác hợp lệ (allowedActions) của yêu cầu hủy.')
  }
  const allowedActions: CancellationAction[] = []
  const seenActions = new Set<string>()
  for (const item of row.allowedActions) {
    if (typeof item !== 'string' || !VALID_ACTIONS.has(item)) {
      throw responseDataError(`Thao tác yêu cầu hủy không hợp lệ: ${String(item)}`)
    }
    if (!seenActions.has(item)) {
      seenActions.add(item)
      allowedActions.push(item as CancellationAction)
    }
  }
  return {
    caseId,
    bookingId,
    scenario: scenario as CancellationScenario,
    status: status as CancellationStatus,
    reason: row.reason,
    requestedAt,
    departureAt,
    revision: row.revision,
    issueId: optionalNullableString(row.issueId, 'issueId'),
    verifiedBy: optionalNullableString(row.verifiedBy, 'verifiedBy'),
    verifiedAt: optionalNullableTimestamp(row.verifiedAt, 'verifiedAt'),
    decidedBy: optionalNullableString(row.decidedBy, 'decidedBy'),
    decidedAt: optionalNullableTimestamp(row.decidedAt, 'decidedAt'),
    decisionReason: optionalNullableString(row.decisionReason, 'decisionReason'),
    refundPolicy: typeof row.refundPolicy === 'string' ? row.refundPolicy : undefined,
    allowedActions,
  }
}

export function decodeCancellationHistory(raw: unknown, expectedBookingId: string): CancellationCase[] {
  if (!Array.isArray(raw)) {
    throw new Error('Danh sách lịch sử yêu cầu hủy không đúng định dạng mảng.')
  }
  const seenIds = new Set<string>()
  return raw.map(entry => {
    const decoded = decodeCancellationCase(entry)
    if (decoded.bookingId !== expectedBookingId) {
      throw new Error('Phản hồi lịch sử hủy chứa bản ghi thuộc đặt chỗ khác.')
    }
    if (seenIds.has(decoded.caseId)) {
      throw new Error('Phản hồi lịch sử hủy chứa mã yêu cầu bị trùng lặp.')
    }
    seenIds.add(decoded.caseId)
    return decoded
  })
}

export const cancellationApi = {
  async history(bookingId: string, signal?: AbortSignal): Promise<CancellationCase[]> {
    const raw = await apiRequest<unknown>(`/booking/${encodeURIComponent(bookingId)}/cancellations`, { signal })
    return decodeCancellationHistory(raw, bookingId)
  },

  async detail(caseId: string, signal?: AbortSignal): Promise<CancellationCase> {
    const raw = await apiRequest<unknown>(`/cancellations/${encodeURIComponent(caseId)}`, { signal })
    const decoded = decodeCancellationCase(raw)
    if (decoded.caseId !== caseId) {
      throw new Error('Phản hồi chi tiết yêu cầu hủy không khớp mã yêu cầu.')
    }
    return decoded
  },

  async request(bookingId: string, reason: string, idempotencyKey: string): Promise<CancellationCase> {
    const normalizedReason = reason.trim()
    const raw = await apiRequest<unknown>(`/booking/${encodeURIComponent(bookingId)}/cancellations`, {
      method: 'POST',
      idempotencyKey,
      body: { scenario: 'CUSTOMER', reason: normalizedReason },
    })
    const decoded = decodeCancellationCase(raw)
    if (decoded.bookingId !== bookingId || decoded.scenario !== 'CUSTOMER') {
      throw new Error('Phản hồi tạo yêu cầu hủy không khớp đặt chỗ hoặc kịch bản đã gửi.')
    }
    return decoded
  },

  async withdraw(caseId: string, revision: number, expectedBookingId?: string): Promise<CancellationCase> {
    const raw = await apiRequest<unknown>(`/cancellations/${encodeURIComponent(caseId)}/withdraw`, {
      method: 'POST',
      body: { revision },
    })
    const decoded = decodeCancellationCase(raw)
    if (decoded.caseId !== caseId
      || (expectedBookingId && decoded.bookingId !== expectedBookingId)
      || decoded.status !== 'WITHDRAWN') {
      throw new Error('Phản hồi rút yêu cầu hủy chưa xác nhận đúng trạng thái đã rút.')
    }
    return decoded
  },
}

function responseDataError(detail: string): Error {
  console.warn('Booking response validation:', detail)
  return new Error('Thông tin yêu cầu hủy chưa đầy đủ. Tải lại để kiểm tra trước khi tiếp tục.')
}
