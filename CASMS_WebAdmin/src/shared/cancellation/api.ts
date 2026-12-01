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

export type CancellationPage = {
  content: CancellationCase[]
  totalElements: number
  totalPages: number
}

const VALID_SCENARIOS = new Set<string>(['CUSTOMER', 'COMPANY', 'OPERATIONAL_DISRUPTION'])
const VALID_STATUSES = new Set<string>(['PENDING_OPS', 'PENDING_FINANCE', 'COMPLETED', 'REJECTED', 'WITHDRAWN'])
const VALID_ACTIONS = new Set<string>(['verify', 'approve', 'reject', 'withdraw'])

const EXPECTED_TRANSITION_STATUS: Record<CancellationAction, CancellationStatus> = {
  verify: 'PENDING_FINANCE',
  approve: 'COMPLETED',
  reject: 'REJECTED',
  withdraw: 'WITHDRAWN',
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Phản hồi ${label} không đúng định dạng dữ liệu.`)
  }
  return value as Record<string, unknown>
}

function nonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Thiếu trường bắt buộc ${field} trong phản hồi yêu cầu hủy.`)
  }
  return value.trim()
}

function validTimestamp(value: unknown, field: string): string {
  const text = nonEmptyString(value, field)
  if (!Number.isFinite(Date.parse(text))) {
    throw new Error(`Thời gian ${field} không hợp lệ trong phản hồi yêu cầu hủy.`)
  }
  return text
}

function optionalNullableString(value: unknown, field: string): string | null | undefined {
  if (value === undefined || value === null) return value
  if (typeof value !== 'string') {
    throw new Error(`Trường ${field} không đúng kiểu chuỗi.`)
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
    throw new Error(`Kịch bản hủy không được hỗ trợ: ${scenario}`)
  }
  const status = nonEmptyString(row.status, 'status')
  if (!VALID_STATUSES.has(status)) {
    throw new Error(`Trạng thái yêu cầu hủy không được hỗ trợ: ${status}`)
  }
  if (typeof row.reason !== 'string') {
    throw new Error('Thiếu lý do yêu cầu hủy trong phản hồi.')
  }
  const requestedAt = validTimestamp(row.requestedAt, 'requestedAt')
  const departureAt = validTimestamp(row.departureAt, 'departureAt')
  if (typeof row.revision !== 'number' || !Number.isSafeInteger(row.revision) || row.revision < 0) {
    throw new Error('Phiên bản (revision) của yêu cầu hủy không hợp lệ.')
  }
  if (!Array.isArray(row.allowedActions)) {
    throw new Error('Thiếu danh sách thao tác hợp lệ (allowedActions) của yêu cầu hủy.')
  }
  const allowedActions: CancellationAction[] = []
  const seenActions = new Set<string>()
  for (const item of row.allowedActions) {
    if (typeof item !== 'string' || !VALID_ACTIONS.has(item)) {
      throw new Error(`Thao tác yêu cầu hủy không hợp lệ: ${String(item)}`)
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
    throw new Error('Lịch sử yêu cầu hủy không đúng định dạng mảng.')
  }
  const seenIds = new Set<string>()
  return raw.map(entry => {
    const decoded = decodeCancellationCase(entry)
    if (decoded.bookingId !== expectedBookingId) {
      throw new Error('Lịch sử yêu cầu hủy chứa bản ghi thuộc đặt chỗ khác.')
    }
    if (seenIds.has(decoded.caseId)) {
      throw new Error('Lịch sử yêu cầu hủy chứa mã yêu cầu bị trùng lặp.')
    }
    seenIds.add(decoded.caseId)
    return decoded
  })
}

export function decodeCancellationPage(raw: unknown): CancellationPage {
  const page = asRecord(raw, 'danh sách hàng chờ yêu cầu hủy')
  if (!Array.isArray(page.content)) {
    throw new Error('Danh sách hàng chờ yêu cầu hủy thiếu trường content.')
  }
  const totalElements = page.totalElements
  const totalPages = page.totalPages
  if (typeof totalElements !== 'number' || !Number.isSafeInteger(totalElements) || totalElements < 0) {
    throw new Error('Tổng số yêu cầu hủy (totalElements) không hợp lệ.')
  }
  if (typeof totalPages !== 'number' || !Number.isSafeInteger(totalPages) || totalPages < 0) {
    throw new Error('Tổng số trang (totalPages) của hàng chờ yêu cầu hủy không hợp lệ.')
  }
  const seenIds = new Set<string>()
  const content = page.content.map(entry => {
    const decoded = decodeCancellationCase(entry)
    if (seenIds.has(decoded.caseId)) {
      throw new Error('Hàng chờ yêu cầu hủy chứa mã yêu cầu bị trùng lặp.')
    }
    seenIds.add(decoded.caseId)
    return decoded
  })
  return { content, totalElements, totalPages }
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

  async queue(page: number, issueId?: string, signal?: AbortSignal): Promise<CancellationPage> {
    const params = new URLSearchParams({ page: String(page), size: '10' })
    if (issueId) params.set('issueId', issueId)
    const raw = await apiRequest<unknown>(`/cancellations?${params}`, { signal })
    return decodeCancellationPage(raw)
  },

  async request(
    bookingId: string,
    body: { scenario: CancellationScenario; reason: string; issueId?: string },
    idempotencyKey: string,
  ): Promise<CancellationCase> {
    const normalizedReason = body.reason.trim()
    const normalizedIssueId = body.issueId?.trim() || undefined
    const raw = await apiRequest<unknown>(`/booking/${encodeURIComponent(bookingId)}/cancellations`, {
      method: 'POST',
      idempotencyKey,
      body: {
        scenario: body.scenario,
        reason: normalizedReason,
        ...(normalizedIssueId ? { issueId: normalizedIssueId } : {}),
      },
    })
    const decoded = decodeCancellationCase(raw)
    if (decoded.bookingId !== bookingId || decoded.scenario !== body.scenario) {
      throw new Error('Phản hồi tạo yêu cầu hủy không khớp đặt chỗ hoặc kịch bản đã gửi.')
    }
    if (normalizedIssueId && decoded.issueId && decoded.issueId !== normalizedIssueId) {
      throw new Error('Phản hồi tạo yêu cầu hủy không khớp mã sự cố vận hành đã liên kết.')
    }
    return decoded
  },

  async transition(
    caseId: string,
    action: CancellationAction,
    revision: number,
    reason?: string,
    expectedBookingId?: string,
  ): Promise<CancellationCase> {
    const raw = await apiRequest<unknown>(`/cancellations/${encodeURIComponent(caseId)}/${action}`, {
      method: 'POST',
      body: { revision, reason: reason?.trim() || undefined },
    })
    const decoded = decodeCancellationCase(raw)
    if (decoded.caseId !== caseId || (expectedBookingId && decoded.bookingId !== expectedBookingId)) {
      throw new Error('Phản hồi xử lý yêu cầu hủy không khớp mã yêu cầu hoặc đặt chỗ.')
    }
    if (decoded.status !== EXPECTED_TRANSITION_STATUS[action]) {
      throw new Error('Phản hồi xử lý yêu cầu hủy chưa xác nhận đúng trạng thái kết quả.')
    }
    return decoded
  },
}
