import { ApiError } from '@/shared/api'

export type PendingPassengerScaleIntent = {
  userId: string
  cruiseId: string
  previousCount: number | null
  proposedCount: number
  expectedRevision: number
  createdAt: string
}

export type PassengerScalePendingLoadResult =
  | { status: 'NONE' }
  | { status: 'FOUND'; intent: PendingPassengerScaleIntent }
  | { status: 'CORRUPT'; reason: string }

export type PassengerScaleStorageResult =
  | { ok: true }
  | { ok: false; reason: string }

export const passengerScalePendingKey = (userId: string, cruiseId: string) =>
  `casms:pax-scale-pending:${userId}:${cruiseId}`

function parseStoredPending(
  raw: string,
  expectedUserId: string,
  expectedCruiseId: string,
): PassengerScalePendingLoadResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {
      status: 'CORRUPT',
      reason: 'Dữ liệu chờ đối chiếu quy mô khách bị hỏng. Hệ thống khóa gửi mới cho đến khi đối chiếu xong từ máy chủ.',
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return {
      status: 'CORRUPT',
      reason: 'Dữ liệu chờ đối chiếu quy mô khách không đúng định dạng.',
    }
  }
  const value = parsed as Partial<PendingPassengerScaleIntent>
  const prevValid = value.previousCount === null || (typeof value.previousCount === 'number' && Number.isSafeInteger(value.previousCount) && value.previousCount >= 0)
  if (
    value.userId !== expectedUserId
    || value.cruiseId !== expectedCruiseId
    || !prevValid
    || typeof value.proposedCount !== 'number'
    || !Number.isSafeInteger(value.proposedCount)
    || value.proposedCount <= 0
    || typeof value.expectedRevision !== 'number'
    || !Number.isSafeInteger(value.expectedRevision)
    || value.expectedRevision < 0
    || typeof value.createdAt !== 'string'
    || !value.createdAt.trim()
  ) {
    return {
      status: 'CORRUPT',
      reason: 'Bằng chứng cập nhật quy mô khách chưa hoàn tất không khớp phiên làm việc hoặc chuyến hiện hành.',
    }
  }
  return { status: 'FOUND', intent: value as PendingPassengerScaleIntent }
}

export function loadPassengerScalePending(
  userId: string | null | undefined,
  cruiseId: string,
  storage?: Pick<Storage, 'getItem'>,
): PassengerScalePendingLoadResult {
  if (!userId || !cruiseId) return { status: 'NONE' }
  const store = storage ?? (typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined)
  if (!store) {
    return {
      status: 'CORRUPT',
      reason: 'Trình duyệt không hỗ trợ bộ nhớ cục bộ để khôi phục thao tác an toàn — hệ thống tạm khóa gửi mới.',
    }
  }
  try {
    const raw = store.getItem(passengerScalePendingKey(userId, cruiseId))
    if (raw === null) return { status: 'NONE' }
    return parseStoredPending(raw, userId, cruiseId)
  } catch {
    return {
      status: 'CORRUPT',
      reason: 'Không thể đọc trạng thái chờ đối chiếu từ bộ nhớ trình duyệt — hệ thống tạm khóa gửi mới để tránh gửi trùng.',
    }
  }
}

export function persistPassengerScalePending(
  intent: PendingPassengerScaleIntent,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): PassengerScaleStorageResult {
  const store = storage ?? (typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined)
  if (!store) {
    return { ok: false, reason: 'Bộ nhớ trình duyệt không khả dụng — không thể lưu trạng thái khôi phục trước khi gửi.' }
  }
  const key = passengerScalePendingKey(intent.userId, intent.cruiseId)
  try {
    const existingRaw = store.getItem(key)
    if (existingRaw !== null) {
      const existing = parseStoredPending(existingRaw, intent.userId, intent.cruiseId)
      if (existing.status === 'CORRUPT') {
        return { ok: false, reason: existing.reason }
      }
      if (existing.status === 'FOUND') {
        return {
          ok: false,
          reason: 'Đang có yêu cầu cập nhật quy mô khách chưa đối chiếu xong. Hãy đối chiếu từ máy chủ trước khi gửi yêu cầu mới.',
        }
      }
    }
    const serialized = JSON.stringify(intent)
    store.setItem(key, serialized)
    if (store.getItem(key) !== serialized) {
      return { ok: false, reason: 'Không xác minh được việc lưu trạng thái khôi phục trước khi gửi yêu cầu.' }
    }
    return { ok: true }
  } catch {
    return { ok: false, reason: 'Không thể ghi bộ nhớ trình duyệt — hệ thống chặn gửi yêu cầu để tránh mất khả năng đối chiếu.' }
  }
}

export function clearPassengerScalePending(
  userId: string | null | undefined,
  cruiseId: string,
  storage?: Pick<Storage, 'getItem' | 'removeItem'>,
): PassengerScaleStorageResult {
  if (!userId || !cruiseId) return { ok: true }
  const store = storage ?? (typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined)
  if (!store) {
    return { ok: false, reason: 'Không thể xóa trạng thái chờ đối chiếu vì bộ nhớ trình duyệt không khả dụng.' }
  }
  const key = passengerScalePendingKey(userId, cruiseId)
  try {
    store.removeItem(key)
    if (store.getItem(key) !== null) {
      return { ok: false, reason: 'Không xác minh được việc xóa trạng thái chờ đối chiếu trong bộ nhớ trình duyệt.' }
    }
    return { ok: true }
  } catch {
    return { ok: false, reason: 'Không thể xóa trạng thái chờ đối chiếu trong bộ nhớ trình duyệt.' }
  }
}

export type PassengerScaleReconcileOutcome =
  | 'STALE_LOWER_REVISION'
  | 'STILL_ORIGINAL'
  | 'OBSERVED_MATCHING'
  | 'CONFLICTING'
  | 'UNVERIFIED'

export function reconcilePassengerScaleRevision(
  intent: Pick<PendingPassengerScaleIntent, 'cruiseId' | 'expectedRevision' | 'proposedCount'>,
  latest: { cruiseId?: string | null; revision?: number | null; expectedPassengerCount?: number | null } | null | undefined,
): PassengerScaleReconcileOutcome {
  if (
    !latest
    || latest.cruiseId !== intent.cruiseId
    || typeof latest.revision !== 'number'
    || !Number.isSafeInteger(latest.revision)
    || latest.revision < 0
  ) {
    return 'UNVERIFIED'
  }
  if (latest.revision < intent.expectedRevision) return 'STALE_LOWER_REVISION'
  if (latest.revision === intent.expectedRevision) return 'STILL_ORIGINAL'
  if (latest.expectedPassengerCount === intent.proposedCount) return 'OBSERVED_MATCHING'
  return 'CONFLICTING'
}

export function parseExpectedPassengerInput(raw: string): { ok: true; value: number } | { ok: false; message: string } {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, message: 'Vui lòng nhập số khách dự kiến.' }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, message: 'Số khách dự kiến phải là số nguyên dương (không chứa dấu thập phân hoặc ký tự khác).' }
  }
  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return { ok: false, message: 'Số khách dự kiến phải là số nguyên dương lớn hơn 0.' }
  }
  return { ok: true, value: parsed }
}

export function passengerScaleErrorMessage(cause: unknown): string {
  if (cause instanceof ApiError) {
    const map: Record<string, string> = {
      CRUISE_SCOPE_FORBIDDEN: 'Chỉ Quản lý lịch trình phụ trách chuyến mới được điều chỉnh số khách dự kiến.',
      CRUISE_NOT_DRAFT: 'Chỉ được điều chỉnh số khách dự kiến khi chuyến khởi hành đang ở trạng thái Bản nháp (DRAFT).',
      CRUISE_PLAN_LOCKED: 'Hồ sơ chuyến đã gửi xét duyệt, đã phê duyệt hoặc đã bị từ chối nên không thể chỉnh sửa bản nháp trực tiếp.',
      CANNOT_MODIFY_COMMITTED_CRUISE_DIRECTLY: 'Chuyến khởi hành đã phát sinh đặt chỗ nên không thể chỉnh sửa số khách dự kiến trực tiếp.',
      EXPECTED_PASSENGER_COUNT_BELOW_COMMITTED: cause.message || 'Số khách dự kiến mới thấp hơn số khách đã giữ chỗ/ghi nhận trên chuyến.',
      SHIP_CAPACITY_INSUFFICIENT: cause.message || 'Số khách dự kiến vượt quá sức chứa tối đa của tàu đã gán.',
      STALE_REVISION: 'Phiên bản chuyến khởi hành đã thay đổi trên máy chủ. Đã tải lại dữ liệu mới nhất — giá trị bạn nhập vẫn được giữ để kiểm tra lại.',
      INVALID_EXPECTED_PASSENGER_COUNT: 'Số khách dự kiến phải là số nguyên dương lớn hơn 0.',
    }
    if (cause.code && map[cause.code]) return map[cause.code]
    if (cause.status === 403) return map.CRUISE_SCOPE_FORBIDDEN
    if (cause.message) return cause.message
  }
  return 'Chưa thể cập nhật số khách dự kiến. Vui lòng kiểm tra lại và thử lại.'
}
