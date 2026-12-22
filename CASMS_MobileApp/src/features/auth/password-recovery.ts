import { api, ApiError } from '@/lib/api';

export type ForgotPasswordRequest = {
  phone: string;
};

export type GenericRecoveryResponse = {
  accepted: boolean;
  message: string;
};

export type ResetPasswordRequest = {
  phone: string;
  code: string;
  newPassword: string;
};

export const GENERIC_RECOVERY_MESSAGE =
  'Nếu số điện thoại đã được liên kết với tài khoản OceVie, yêu cầu đặt lại mật khẩu đã được tiếp nhận. Việc gửi mã xác nhận phụ thuộc vào kênh thông báo đang cấu hình trên hệ thống.';

export function validatePhone(phone: string): string | undefined {
  const trimmed = phone.trim();
  if (!trimmed) return 'Vui lòng nhập số điện thoại.';
  if (trimmed.length > 40) return 'Số điện thoại quá dài.';
  return undefined;
}

export function validateResetPassword(code: string, newPassword: string, confirmPassword: string) {
  return {
    code: !code.trim()
      ? 'Vui lòng nhập mã xác nhận.'
      : code.trim().length > 16
        ? 'Mã xác nhận không hợp lệ.'
        : undefined,
    newPassword: !newPassword.trim()
      ? 'Vui lòng nhập mật khẩu mới.'
      : newPassword.length > 72
        ? 'Mật khẩu mới vượt quá độ dài cho phép.'
        : undefined,
    confirmPassword: newPassword !== confirmPassword
      ? 'Mật khẩu xác nhận không khớp.'
      : undefined,
  };
}

export function mapRecoveryError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return 'Chưa thể kết nối máy chủ. Vui lòng kiểm tra mạng và thử lại.';
    if (error.status === 429) return 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi một lát rồi thử lại.';
    if (error.status === 400 || error.status === 422) {
      return 'Thông tin chưa hợp lệ hoặc mã xác nhận đã hết hạn. Vui lòng kiểm tra lại.';
    }
    if (error.status >= 500) return 'Hệ thống tạm thời chưa khả dụng. Vui lòng thử lại sau.';
  }
  return 'Không thể xử lý yêu cầu lúc này. Vui lòng thử lại.';
}

export function parseRecoveryResponse(dto: unknown): GenericRecoveryResponse {
  if (!dto || typeof dto !== 'object' || Array.isArray(dto)) {
    throw new Error('Phản hồi yêu cầu khôi phục không hợp lệ.');
  }
  const record = dto as Record<string, unknown>;
  if (typeof record.accepted !== 'boolean') {
    throw new Error('Phản hồi yêu cầu khôi phục không hợp lệ.');
  }
  return {
    accepted: record.accepted,
    message: typeof record.message === 'string' && record.message.trim()
      ? record.message
      : GENERIC_RECOVERY_MESSAGE,
  };
}

export async function requestPasswordRecovery(phone: string): Promise<GenericRecoveryResponse> {
  const dto = await api.request<unknown>('/auth/forgot-password', {
    method: 'POST',
    body: { phone: phone.trim() } satisfies ForgotPasswordRequest,
    authenticated: false,
  });
  return parseRecoveryResponse(dto);
}

export async function resetPassengerPassword(request: ResetPasswordRequest): Promise<void> {
  await api.request<void>('/auth/reset-password', {
    method: 'POST',
    body: {
      phone: request.phone.trim(),
      code: request.code.trim(),
      newPassword: request.newPassword,
    } satisfies ResetPasswordRequest,
    authenticated: false,
  });
}
