import { ApiError } from '@/lib/api/api-client';

export type LoginStatus = 'default' | 'loading' | 'error' | 'offline' | 'expired';
export type LoginCredentials = { username: string; password: string };

// Match LoginRequest's codePointCount and StandardCharsets.UTF_8 byte limit.
export function utf8ByteLength(value: string) {
  let bytes = 0;
  for (const char of value) {
    const point = char.codePointAt(0)!;
    bytes += point <= 0x7f || (point >= 0xd800 && point <= 0xdfff) ? 1
      : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
  }
  return bytes;
}

export function validateLogin({ username, password }: LoginCredentials) {
  return {
    username: !username.trim() ? 'Vui lòng nhập tên đăng nhập.'
      : [...username.trim()].length > 100 ? 'Tên đăng nhập quá dài.' : undefined,
    password: !password.trim() ? 'Vui lòng nhập mật khẩu.'
      : utf8ByteLength(password) > 72 ? 'Mật khẩu vượt quá độ dài cho phép.' : undefined,
  };
}

export function mapLoginError(error: unknown): { status: 'error' | 'offline' | 'expired'; message: string } {
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return { status: 'offline', message: 'Chưa thể kết nối. Vui lòng kiểm tra mạng và thử lại.' };
    }
    if (error.code === 'ACCOUNT_DISABLED' || error.status === 403) {
      return { status: 'error', message: 'Tài khoản không được phép truy cập ứng dụng.' };
    }
    if (error.code === 'INVALID_CREDENTIALS' || error.status === 401) {
      return { status: 'error', message: 'Tên đăng nhập hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại.' };
    }
    if (error.status === 429) {
      return { status: 'error', message: 'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng đợi một lát rồi thử lại.' };
    }
    if (error.status >= 500) {
      return { status: 'error', message: 'Hệ thống tạm thời chưa khả dụng. Vui lòng thử lại sau.' };
    }
    return { status: 'error', message: 'Không thể đăng nhập lúc này. Vui lòng thử lại.' };
  }
  if (error instanceof Error) {
    if (error.message.includes('lưu phiên')) {
      return { status: 'error', message: 'Không thể lưu phiên đăng nhập trên thiết bị. Vui lòng thử lại.' };
    }
    if (error.message.includes('hết hạn')) {
      return { status: 'expired', message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' };
    }
  }
  return { status: 'error', message: 'Không thể đăng nhập lúc này. Vui lòng thử lại.' };
}

export function loginStatusFromParam(value: string | string[] | undefined): LoginStatus {
  const state = Array.isArray(value) ? value[0] : value;
  return state === 'expired' ? 'expired' : 'default';
}
