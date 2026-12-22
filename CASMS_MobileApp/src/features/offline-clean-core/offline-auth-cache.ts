import type { HumanRole, Session } from '@/features/auth/session-model';

export type AuthConnectivityState =
  | 'ONLINE_VERIFIED'
  | 'OFFLINE_RESUMED_VALID'
  | 'OFFLINE_AUTHORIZATION_EXPIRED'
  | 'ONLINE_AUTH_REQUIRED';

export type OfflineAuthDecision = {
  state: AuthConnectivityState;
  canAccessOfflineReadCache: boolean;
  canCaptureOfflineEvents: boolean;
  canPerformOnlineMutations: boolean;
  userId: string | null;
  role: HumanRole | null;
  reason: string;
};

/**
 * G1.1: Evaluates online/offline human session authority without ever fabricating JWTs,
 * extending expiration, or allowing first-time offline login.
 */
export function evaluateHumanOfflineAuthority(input: {
  isOnline: boolean;
  authStatus: string;
  session: Session | null;
  hasPreviouslyVerifiedOfflineGrant?: boolean;
  offlineGrantExpiresAtMs?: number | null;
  nowMs?: number;
}): OfflineAuthDecision {
  const now = input.nowMs ?? Date.now();

  if (!input.session) {
    return {
      state: 'ONLINE_AUTH_REQUIRED',
      canAccessOfflineReadCache: false,
      canCaptureOfflineEvents: false,
      canPerformOnlineMutations: false,
      userId: null,
      role: null,
      reason: 'Đăng nhập lần đầu yêu cầu kết nối mạng và xác thực từ máy chủ.',
    };
  }

  const jwtUnexpired = input.session.expiresAt > now;
  const offlineGrantValid = Boolean(
    input.hasPreviouslyVerifiedOfflineGrant
      && typeof input.offlineGrantExpiresAtMs === 'number'
      && input.offlineGrantExpiresAtMs > now,
  );

  if (input.isOnline && input.authStatus === 'authenticated' && jwtUnexpired) {
    return {
      state: 'ONLINE_VERIFIED',
      canAccessOfflineReadCache: true,
      canCaptureOfflineEvents: true,
      canPerformOnlineMutations: true,
      userId: input.session.user.id,
      role: input.session.user.role,
      reason: 'Đang trực tuyến và đã xác thực.',
    };
  }

  if (!input.isOnline) {
    if (jwtUnexpired || offlineGrantValid) {
      return {
        state: 'OFFLINE_RESUMED_VALID',
        canAccessOfflineReadCache: true,
        canCaptureOfflineEvents: offlineGrantValid,
        canPerformOnlineMutations: false,
        userId: input.session.user.id,
        role: input.session.user.role,
        reason: 'Đang ngoại tuyến với phiên đã xác thực trước đó.',
      };
    }
    return {
      state: 'OFFLINE_AUTHORIZATION_EXPIRED',
      canAccessOfflineReadCache: false,
      canCaptureOfflineEvents: false,
      canPerformOnlineMutations: false,
      userId: input.session.user.id,
      role: input.session.user.role,
      reason: 'Quyền ngoại tuyến đã hết hạn; cần kết nối mạng và đăng nhập lại bằng đúng tài khoản để tiếp tục hoặc đồng bộ bản ghi đang chờ.',
    };
  }

  return {
    state: 'ONLINE_AUTH_REQUIRED',
    canAccessOfflineReadCache: false,
    canCaptureOfflineEvents: false,
    canPerformOnlineMutations: false,
    userId: input.session.user.id,
    role: input.session.user.role,
    reason: 'Cần xác thực trực tuyến để tiếp tục.',
  };
}
