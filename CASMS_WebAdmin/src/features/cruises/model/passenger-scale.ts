import { ApiError } from '@/shared/api'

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
