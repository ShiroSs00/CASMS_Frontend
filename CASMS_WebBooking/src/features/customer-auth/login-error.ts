import { ApiError } from '@/shared/api'

/** Login may be retried; financial mutation recovery copy remains in the transport. */
export function customerLoginError(reason: unknown): string {
  if (reason instanceof ApiError && reason.status === 0 && reason.code !== 'SESSION_CHANGED') {
    return 'Chưa kết nối được hệ thống. Vui lòng thử lại.'
  }
  return reason instanceof Error ? reason.message : 'Đăng nhập chưa thành công. Vui lòng thử lại.'
}
