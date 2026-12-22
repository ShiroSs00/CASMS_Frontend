import type { Session } from './session-model';
import type { AuthStatus } from './session-store';
import type { OfflineAuthDecision } from '../offline-clean-core/offline-auth-cache';
import { isPassengerWorkspace } from './workspace-navigation';

export type UnifiedAuthLifecycleState =
  | 'LIVE_VERIFIED'
  | 'OFFLINE_RESUMED_VALID'
  | 'EXPIRED'
  | 'AUTH_REQUIRED'
  | 'RESTORING';

export type PassengerGuardDecision =
  | 'loading'
  | 'restore-unavailable'
  | 'login'
  | 'non-passenger'
  | 'allow'
  | 'allow-offline';

export type OperationalGuardDecision =
  | 'loading'
  | 'restore-unavailable'
  | 'login'
  | 'forbidden'
  | 'allow-live'
  | 'allow-offline';

export type AuthGuardSnapshot = {
  status: AuthStatus;
  mode?: 'live' | 'offline';
  session: Session | null;
  offlineResumedSession?: Session | null;
  offlineAuthority?: OfflineAuthDecision | null;
};

/**
 * MOB07-R02: Unified auth state machine separating live verified authority from
 * offline resumed authority without faking `status === 'authenticated'`.
 */
export function resolveUnifiedAuthState(
  state: AuthGuardSnapshot,
  nowMs = Date.now(),
): UnifiedAuthLifecycleState {
  if (state.status === 'restoring' || state.status === 'authenticating') {
    return 'RESTORING';
  }
  if (state.status === 'authenticated' && state.mode !== 'offline' && state.session) {
    return state.session.expiresAt > nowMs ? 'LIVE_VERIFIED' : 'EXPIRED';
  }
  if (
    state.mode === 'offline'
    && state.offlineAuthority?.state === 'OFFLINE_RESUMED_VALID'
    && state.offlineResumedSession
  ) {
    return state.offlineResumedSession.expiresAt > nowMs ? 'OFFLINE_RESUMED_VALID' : 'EXPIRED';
  }
  if (state.status === 'expired') {
    return 'EXPIRED';
  }
  return 'AUTH_REQUIRED';
}

export function resolvePassengerGuardDecision(
  status: AuthStatus,
  session: Session | null,
  nowMs = Date.now(),
  offline?: {
    mode?: 'live' | 'offline';
    offlineResumedSession?: Session | null;
    offlineAuthority?: OfflineAuthDecision | null;
  },
): PassengerGuardDecision {
  if (status === 'restoring' || status === 'authenticating') return 'loading';
  if (
    offline?.mode === 'offline'
    && offline.offlineAuthority?.state === 'OFFLINE_RESUMED_VALID'
    && offline.offlineResumedSession
  ) {
    if (offline.offlineResumedSession.expiresAt <= nowMs) return 'login';
    if (!isPassengerWorkspace(offline.offlineResumedSession.user)) return 'non-passenger';
    return 'allow-offline';
  }
  if (status === 'restore-unavailable') return 'restore-unavailable';
  if (status !== 'authenticated' || !session || session.expiresAt <= nowMs) return 'login';
  if (!isPassengerWorkspace(session.user)) return 'non-passenger';
  return 'allow';
}

export function resolveOperationalGuardDecision(
  state: AuthGuardSnapshot,
  canAccessOpsRole: (role: Session['user']['role']) => boolean,
  nowMs = Date.now(),
): OperationalGuardDecision {
  const unified = resolveUnifiedAuthState(state, nowMs);
  if (unified === 'RESTORING') return 'loading';
  if (unified === 'LIVE_VERIFIED' && state.session) {
    return canAccessOpsRole(state.session.user.role) ? 'allow-live' : 'forbidden';
  }
  if (unified === 'OFFLINE_RESUMED_VALID' && state.offlineResumedSession) {
    return canAccessOpsRole(state.offlineResumedSession.user.role) ? 'allow-offline' : 'forbidden';
  }
  if (state.status === 'restore-unavailable') return 'restore-unavailable';
  return 'login';
}
