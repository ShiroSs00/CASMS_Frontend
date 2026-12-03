import { ApiError } from '@/shared/api'
import type {
  CustomerServiceRequest,
  PassengerCatalogueEntry,
  PassengerServiceCatalogue,
} from '../api/customer-extras-api'

export type ServiceRequestDraft = {
  serviceId: string
  serviceScheduleId: string
  quantity: number
  note: string
}

export type ServiceRequestDraftErrors = {
  serviceId?: string
  serviceScheduleId?: string
  quantity?: string
  note?: string
}

export const SERVICE_REQUEST_STATUS_LABELS: Record<string, { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'error' }> = {
  REQUESTED: { label: 'Đang chờ tiếp nhận', tone: 'info' },
  ACCEPTED: { label: 'Đã tiếp nhận', tone: 'info' },
  IN_PROGRESS: { label: 'Đang phục vụ', tone: 'warning' },
  COMPLETED: { label: 'Đã phục vụ', tone: 'success' },
  REJECTED: { label: 'Từ chối', tone: 'error' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
  NO_SHOW: { label: 'Khách không đến · Đã tính quyền lợi', tone: 'warning' },
}

export function canEditServiceRequest(request: Pick<CustomerServiceRequest, 'status'>): boolean {
  return request.status === 'REQUESTED'
}

export function canCancelServiceRequest(request: Pick<CustomerServiceRequest, 'status'>): boolean {
  return request.status === 'REQUESTED' || request.status === 'ACCEPTED'
}

export function buildCreatePayloadSignature(input: {
  bookingPassengerId: string
  serviceId: string
  serviceScheduleId?: string
  quantity: number
  note: string
}): string {
  return JSON.stringify([
    input.bookingPassengerId,
    input.serviceId,
    input.serviceScheduleId ?? '',
    input.quantity,
    input.note.trim(),
  ])
}

export function resolveIdempotencyKey(
  previous: { signature: string; key: string } | null,
  nextSignature: string,
  generateKey: () => string = () =>
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `sr-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`,
): { signature: string; key: string } {
  if (previous && previous.signature === nextSignature && previous.key.trim()) {
    return previous
  }
  return { signature: nextSignature, key: generateKey() }
}

export function validateServiceRequestDraft(
  entry: PassengerCatalogueEntry | undefined,
  draft: ServiceRequestDraft,
): ServiceRequestDraftErrors {
  const errors: ServiceRequestDraftErrors = {}
  if (!draft.serviceId || !entry) {
    errors.serviceId = 'Vui lòng chọn một dịch vụ hợp lệ trong danh mục của chuyến đi.'
    return errors
  }
  if (!Number.isSafeInteger(draft.quantity) || draft.quantity < 1) {
    errors.quantity = 'Số lượng phải là số nguyên lớn hơn hoặc bằng 1.'
  }
  if (draft.note.length > 500) {
    errors.note = 'Ghi chú tối đa 500 ký tự.'
  }
  if (entry.requiresSchedule) {
    if (!draft.serviceScheduleId) {
      errors.serviceScheduleId = 'Dịch vụ này yêu cầu chọn khung giờ phục vụ.'
    } else {
      const selectedSchedule = entry.schedules.find(s => s.scheduleId === draft.serviceScheduleId)
      if (!selectedSchedule) {
        errors.serviceScheduleId = 'Khung giờ đã chọn không còn trong danh mục hiện hành.'
      } else if (selectedSchedule.remainingCapacity < draft.quantity) {
        errors.quantity = `Khung giờ này chỉ còn ${selectedSchedule.remainingCapacity} chỗ trống.`
      }
    }
  } else if (draft.serviceScheduleId) {
    const selectedSchedule = entry.schedules.find(s => s.scheduleId === draft.serviceScheduleId)
    if (!selectedSchedule) {
      errors.serviceScheduleId = 'Khung giờ đã chọn không còn hợp lệ.'
    } else if (selectedSchedule.remainingCapacity < draft.quantity) {
      errors.quantity = `Khung giờ này chỉ còn ${selectedSchedule.remainingCapacity} chỗ trống.`
    }
  }
  if (!errors.quantity && entry.remainingCapacity != null && draft.quantity > entry.remainingCapacity) {
    errors.quantity = entry.remainingCapacity === 0
      ? 'Dịch vụ này hiện đã hết chỗ.'
      : `Dịch vụ này chỉ còn ${entry.remainingCapacity} suất trống.`
  }
  return errors
}

export function validateServiceRequestUpdate(quantity: number, noteText: string): { quantity?: string; note?: string } {
  const errors: { quantity?: string; note?: string } = {}
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    errors.quantity = 'Số lượng phải là số nguyên lớn hơn hoặc bằng 1.'
  }
  if (noteText.length > 500) {
    errors.note = 'Ghi chú tối đa 500 ký tự.'
  }
  return errors
}

export function applyStaleCatalogueRecovery(
  currentDraft: ServiceRequestDraft,
  refreshedCatalogue: PassengerServiceCatalogue,
): {
  nextDraft: ServiceRequestDraft
  selectionInvalidated: boolean
  scheduleInvalidated: boolean
} {
  const matchedService = refreshedCatalogue.services.find(s => s.serviceId === currentDraft.serviceId)
  const safeQuantity = Number.isSafeInteger(currentDraft.quantity) && currentDraft.quantity >= 1 ? currentDraft.quantity : 1
  const safeNote = currentDraft.note.length <= 500 ? currentDraft.note : currentDraft.note.slice(0, 500)

  if (!matchedService) {
    return {
      nextDraft: {
        serviceId: '',
        serviceScheduleId: '',
        quantity: safeQuantity,
        note: safeNote,
      },
      selectionInvalidated: true,
      scheduleInvalidated: Boolean(currentDraft.serviceScheduleId),
    }
  }

  const scheduleStillValid = !currentDraft.serviceScheduleId
    || matchedService.schedules.some(s => s.scheduleId === currentDraft.serviceScheduleId)

  return {
    nextDraft: {
      serviceId: matchedService.serviceId,
      serviceScheduleId: scheduleStillValid ? currentDraft.serviceScheduleId : '',
      quantity: safeQuantity,
      note: safeNote,
    },
    selectionInvalidated: false,
    scheduleInvalidated: !scheduleStillValid,
  }
}

export function serviceRequestErrorCopy(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) {
      return 'Bạn không có quyền xem hoặc thao tác dịch vụ cho hành khách này.'
    }
    switch (error.code) {
      case 'SERVICE_NOT_REGISTERED_FOR_CRUISE':
        return 'Dịch vụ bạn chọn hiện không còn đăng ký phục vụ cho chuyến đi này. Danh mục dịch vụ đã được tải lại — vui lòng kiểm tra và chọn lại dịch vụ hợp lệ trước khi gửi.'
      case 'SERVICE_NOT_AVAILABLE_ON_SHIP':
        return 'Dịch vụ này hiện chưa khả dụng trên tàu của chuyến đi.'
      case 'IDEMPOTENCY_CONFLICT':
        return 'Yêu cầu trước đó đã dùng cùng mã thao tác với nội dung khác. Vui lòng kiểm tra lại lựa chọn và gửi lại.'
      case 'SERVICE_BOOKING_REQUIRED':
        return 'Chỉ hành khách thuộc đặt chỗ đã xác nhận mới có thể đăng ký dịch vụ.'
      case 'SERVICE_NOT_PRE_CRUISE':
        return 'Dịch vụ này không hỗ trợ đăng ký trước chuyến đi.'
      case 'SERVICE_NOT_RETAIL_ONBOARD':
        return 'Dịch vụ này hiện không mở bán trực tiếp trên tàu cho chuyến đi này.'
      case 'SERVICE_SCHEDULE_FULL':
        return 'Giờ bạn chọn vừa hết chỗ. Chọn giờ khác rồi xác nhận lại.'
      case 'SERVICE_REQUEST_SLOT_CHANGED':
        return 'Giờ đã đặt vừa thay đổi. Kiểm tra giờ hiện tại trước khi đổi tiếp.'
      case 'SERVICE_REQUEST_RESCHEDULE_BLOCKED':
        return 'Yêu cầu đã chuyển sang bước phục vụ nên không thể đổi giờ tại đây.'
      case 'POS_CHARGE_IMMUTABLE':
        return 'Yêu cầu đã ghi nhận thanh toán. Liên hệ bộ phận dịch vụ để được hỗ trợ thay đổi.'
      case 'SERVICE_BOOKING_NOT_OPEN':
        return 'Chuyến đi hiện chưa mở nhận đăng ký dịch vụ hoặc đã kết thúc. Vui lòng quay lại khi chuyến mở đăng ký.'
      case 'FIXED_SLOT_NOT_BOOKABLE':
        return 'Khung giờ bạn chọn hiện chưa mở nhận đặt. Vui lòng chọn khung giờ khác.'
      case 'FIXED_SLOT_NOTICE_EXPIRED':
        return 'Khung giờ này đã quá thời hạn đăng ký trước. Vui lòng chọn khung giờ muộn hơn.'
      case 'ADDON_PURCHASE_REQUIRED':
      case 'PREPAID_ENTITLEMENT_REQUIRED':
        return 'Dịch vụ này chưa có trong quyền lợi gói của bạn và cần mua thêm trước khi đặt lịch.'
      case 'ENTITLEMENT_EXHAUSTED':
      case 'SERVICE_USAGE_LIMIT_EXCEEDED':
        return 'Quyền lợi cho dịch vụ này đã dùng hết hoặc đang được giữ bởi yêu cầu khác.'
      case 'SERVICE_NO_SHOW_TOO_EARLY':
        return 'Chưa thể cập nhật trạng thái khi khung giờ phục vụ chưa kết thúc.'
      case 'SERVICE_NO_SHOW_INVALID_STATE':
        return 'Trạng thái yêu cầu đã thay đổi. Vui lòng làm mới danh sách để xem trạng thái mới nhất.'
      case 'SERVICE_USAGE_TIME_REQUIRED':
        return 'Vui lòng chọn khung giờ sử dụng hợp lệ cho dịch vụ này.'
      default:
        return error.message || 'Không thể hoàn tất yêu cầu dịch vụ. Vui lòng thử lại.'
    }
  }
  return error instanceof Error ? error.message : 'Không thể hoàn tất yêu cầu dịch vụ. Vui lòng thử lại.'
}
