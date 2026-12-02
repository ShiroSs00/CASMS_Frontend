import { ApiError, apiRequest } from '@/shared/api'

export const CHECKIN_STATUSES = [
  'NotStarted',
  'InProgress',
  'NeedsReview',
  'Completed',
  'BoardingReady',
] as const

export type CheckinStatus = (typeof CHECKIN_STATUSES)[number]

export type CheckinRecord = {
  cruiseCheckinId: string | null
  bookingPassengerId: string
  checkinStatus: CheckinStatus
  emergencyContactName: string | null
  emergencyContactPhone: string | null
  startedAt: string | null
  completedAt: string | null
  boardingReadyAt: string | null
  boardingBlockReason: string | null
}

export type CheckinStatusReadResult =
  | { kind: 'loaded'; record: CheckinRecord }
  | { kind: 'absent' }
  | { kind: 'forbidden'; message: string }

export type PendingCheckinMutation = {
  kind: 'start' | 'complete'
  expectedEmergencyName?: string
  expectedEmergencyPhone?: string
}

export type CheckinRecoveryResolution = {
  resolved: true
  outcome: 'committed' | 'not_committed' | 'mismatch' | 'forbidden'
  message: string
}

const VALID_STATUS_SET = new Set<string>(CHECKIN_STATUSES)

export function decodeCheckin(value: unknown, expectedPassengerId: string): CheckinRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError(
      'Chưa xác minh được kết quả cập nhật thủ tục. Vui lòng kiểm tra lại trạng thái trước khi tiếp tục.',
      502,
      'CHECKIN_RESPONSE_INVALID',
    )
  }
  const row = value as Record<string, unknown>
  if (
    typeof row.bookingPassengerId !== 'string'
    || row.bookingPassengerId !== expectedPassengerId
    || typeof row.checkinStatus !== 'string'
    || !VALID_STATUS_SET.has(row.checkinStatus)
    || ['cruiseCheckinId', 'emergencyContactName', 'emergencyContactPhone', 'boardingBlockReason'].some(
      key => row[key] != null && typeof row[key] !== 'string',
    )
    || ['startedAt', 'completedAt', 'boardingReadyAt'].some(
      key => row[key] != null && (typeof row[key] !== 'string' || !Number.isFinite(Date.parse(row[key] as string))),
    )
  ) {
    throw new ApiError(
      'Chưa xác minh được kết quả cập nhật thủ tục. Vui lòng kiểm tra lại trạng thái trước khi tiếp tục.',
      502,
      'CHECKIN_RESPONSE_INVALID',
    )
  }
  return {
    cruiseCheckinId: (row.cruiseCheckinId as string | null | undefined) ?? null,
    bookingPassengerId: expectedPassengerId,
    checkinStatus: row.checkinStatus as CheckinStatus,
    emergencyContactName: (row.emergencyContactName as string | null | undefined) ?? null,
    emergencyContactPhone: (row.emergencyContactPhone as string | null | undefined) ?? null,
    startedAt: (row.startedAt as string | null | undefined) ?? null,
    completedAt: (row.completedAt as string | null | undefined) ?? null,
    boardingReadyAt: (row.boardingReadyAt as string | null | undefined) ?? null,
    boardingBlockReason: (row.boardingBlockReason as string | null | undefined) ?? null,
  }
}

export function decodeStartCheckinResult(value: unknown, expectedPassengerId: string): CheckinRecord {
  const record = decodeCheckin(value, expectedPassengerId)
  if (record.checkinStatus !== 'InProgress' && record.checkinStatus !== 'BoardingReady') {
    throw new ApiError(
      'Chưa xác minh được kết quả cập nhật thủ tục. Vui lòng kiểm tra lại trạng thái trước khi tiếp tục.',
      502,
      'CHECKIN_RESPONSE_INVALID',
    )
  }
  return record
}

export function decodeCompleteCheckinResult(value: unknown, expectedPassengerId: string): CheckinRecord {
  const record = decodeCheckin(value, expectedPassengerId)
  if (record.checkinStatus !== 'BoardingReady') {
    throw new ApiError(
      'Chưa xác minh được kết quả cập nhật thủ tục. Vui lòng kiểm tra lại trạng thái trước khi tiếp tục.',
      502,
      'CHECKIN_RESPONSE_INVALID',
    )
  }
  return record
}

export function isDefinitiveCheckinRejection(reason: unknown): boolean {
  if (!(reason instanceof ApiError)) return false
  if (reason.code === 'CHECKIN_RESPONSE_INVALID' || reason.code === 'SESSION_CHANGED') return false
  return reason.status >= 400 && reason.status < 500 && reason.status !== 408 && reason.status !== 429
}

export function checkinFailureMessage(reason: unknown): string {
  if (reason instanceof ApiError) {
    const messages: Record<string, string> = {
      CHECKIN_CABIN_ALLOCATION_REQUIRED:
        'Bạn có thể khai báo liên hệ khẩn cấp ngay. Thủ tục chỉ được hoàn tất sau khi cabin vật lý được phân bổ hợp lệ.',
      CHECKIN_CABIN_ALLOCATION_INVALID:
        'Phân bổ cabin vật lý hiện tại không còn hợp lệ trên tàu của chuyến khởi hành. Vui lòng liên hệ bộ phận hỗ trợ trước khi hoàn tất thủ tục.',
      CHECKIN_CONTRACT_REQUIRED:
        'Hợp đồng vận chuyển chưa được chấp nhận. Vui lòng hoàn tất xác nhận hợp đồng trước khi hoàn tất check-in.',
      CHECKIN_EMERGENCY_CONTACT_REQUIRED:
        'Vui lòng khai báo đầy đủ tên và số điện thoại người liên hệ khẩn cấp trước khi hoàn tất thủ tục.',
      PRE_DEPARTURE_PAYMENT_INCOMPLETE:
        'Bạn chưa hoàn tất khoản thanh toán cần thiết trước khởi hành. Vui lòng kiểm tra thông tin thanh toán.',
      CHECKIN_PASSENGER_INELIGIBLE:
        'Hành khách không còn tham gia hoặc đặt chỗ không còn hiệu lực xác nhận để thực hiện thủ tục trực tuyến.',
      CHECKIN_WINDOW_CLOSED:
        'Hiện ngoài khung giờ làm thủ tục trực tuyến (mở từ 3 giờ trước giờ khởi hành đến trước giờ khởi hành).',
      CHECKIN_SCHEDULE_UNAVAILABLE:
        'Chưa có giờ khởi hành hợp lệ từ hệ thống để xác định điều kiện làm thủ tục trực tuyến.',
      CHECKIN_INVALID_TRANSITION:
        'Trạng thái thủ tục hiện tại không cho phép khởi tạo lại. Vui lòng kiểm tra lại trạng thái.',
      INVALID_PHONE_NUMBER:
        'Số điện thoại liên hệ khẩn cấp không hợp lệ. Vui lòng nhập theo chuẩn quốc tế E.164 (VD: +84912345678).',
    }
    if (reason.code && messages[reason.code]) return messages[reason.code]
    if (reason.status === 403) return 'Bạn không có quyền truy cập hoặc thực hiện thủ tục cho hành khách này.'
  }
  return reason instanceof Error
    ? reason.message
    : 'Chưa xác minh được kết quả cập nhật thủ tục. Vui lòng kiểm tra lại trạng thái trước khi tiếp tục.'
}

export function classifyCheckinRecovery(
  pending: PendingCheckinMutation,
  readback: CheckinStatusReadResult,
): CheckinRecoveryResolution {
  if (readback.kind === 'forbidden') {
    return { resolved: true, outcome: 'forbidden', message: readback.message }
  }
  if (pending.kind === 'complete') {
    if (readback.kind === 'loaded' && readback.record.checkinStatus === 'BoardingReady') {
      return {
        resolved: true,
        outcome: 'committed',
        message: 'Đã hoàn tất thủ tục trực tuyến. Vui lòng làm theo hướng dẫn tại cảng để thực hiện các bước lên tàu tiếp theo.',
      }
    }
    return {
      resolved: true,
      outcome: 'not_committed',
      message: 'Hệ thống chưa ghi nhận hoàn tất thủ tục. Bạn có thể kiểm tra lại điều kiện và thử lại.',
    }
  }
  if (readback.kind === 'absent') {
    return {
      resolved: true,
      outcome: 'not_committed',
      message: 'Hệ thống chưa ghi nhận khởi tạo thủ tục. Dữ liệu liên hệ khẩn cấp bạn đã nhập vẫn được giữ nguyên để thử lại.',
    }
  }
  const rec = readback.record
  if (rec.checkinStatus === 'BoardingReady') {
    return {
      resolved: true,
      outcome: 'committed',
      message: 'Đã hoàn tất thủ tục trực tuyến. Vui lòng làm theo hướng dẫn tại cảng để thực hiện các bước lên tàu tiếp theo.',
    }
  }
  const expectedName = pending.expectedEmergencyName?.trim() ?? ''
  const expectedPhone = pending.expectedEmergencyPhone?.trim() ?? ''
  const nameMatches = !expectedName || (rec.emergencyContactName?.trim() ?? '') === expectedName
  const phoneMatches = !expectedPhone || (rec.emergencyContactPhone?.trim() ?? '') === expectedPhone
  if (nameMatches && phoneMatches) {
    return {
      resolved: true,
      outcome: 'committed',
      message: 'Đã xác minh hồ sơ check-in và thông tin liên hệ khẩn cấp đã được ghi nhận trên hệ thống.',
    }
  }
  return {
    resolved: true,
    outcome: 'mismatch',
    message: 'Hồ sơ check-in trên hệ thống đang có thông tin khác với dữ liệu bạn vừa gửi. Vui lòng đối chiếu trước khi tiếp tục.',
  }
}

const checkinPath = (passengerId: string) => `/checkin/passenger/${encodeURIComponent(passengerId)}`

export const checkinApi = {
  async status(passengerId: string, signal?: AbortSignal): Promise<CheckinStatusReadResult> {
    try {
      const raw = await apiRequest<unknown>(`${checkinPath(passengerId)}/status`, { signal })
      return { kind: 'loaded', record: decodeCheckin(raw, passengerId) }
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 404 && reason.code === 'CHECKIN_RECORD_NOT_FOUND') {
        return { kind: 'absent' }
      }
      if (reason instanceof ApiError && reason.status === 403) {
        return { kind: 'forbidden', message: checkinFailureMessage(reason) }
      }
      throw reason
    }
  },
  async start(passengerId: string, name: string, phone: string, signal?: AbortSignal): Promise<CheckinRecord> {
    const raw = await apiRequest<unknown>(`${checkinPath(passengerId)}/start`, {
      method: 'POST',
      query: { emergencyContactName: name.trim(), emergencyContactPhone: phone },
      signal,
    })
    return decodeStartCheckinResult(raw, passengerId)
  },
  async complete(passengerId: string, signal?: AbortSignal): Promise<CheckinRecord> {
    const raw = await apiRequest<unknown>(`${checkinPath(passengerId)}/complete`, {
      method: 'POST',
      signal,
    })
    return decodeCompleteCheckinResult(raw, passengerId)
  },
}
