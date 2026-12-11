import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { api, ApiError, getApiUrl } from '@/lib/api';
import { createApiClient } from '@/lib/api/api-client';
import { queryClient } from '@/lib/query-client';
import { readSession, toSession, type LoginDto, type Session } from './session-model';
import { logoutDeadline, outgoingRevocation } from './session-revocation';
import { restoredVoyageSelection, scopedSelection, useVoyageSelection } from '../passenger-actions/voyage-selection';

export type AuthStatus =
  | 'restoring'
  | 'restore-unavailable'
  | 'anonymous'
  | 'authenticated'
  | 'expired'
  | 'signed-out';

type AuthState = {
  status: AuthStatus;
  mode: 'live';
  session: Session | null;
  restoreError: string | null;
};

export const useAuth = create<AuthState>(() => ({
  status: 'restoring',
  mode: 'live',
  session: null,
  restoreError: null,
}));
const KEY = 'aurora.auth.v1';
let generation = 0;
let lastSignedInAt = 0;
type PrivateCredentialBucket = { generation: number; backend: string; tokens: string[] };
let privateRestoreCredentials: PrivateCredentialBucket | null = null;
let restoring: { runId: number; generation: number; promise: Promise<void> } | undefined;
let restoreRun = 0;
function clearRestoring(runId: number) {
  if (restoring?.runId === runId) restoring = undefined;
}
function trackPrivateCredential(gen: number, backend: string, token: string) {
  if (!token) return;
  if (!privateRestoreCredentials || privateRestoreCredentials.generation !== gen || privateRestoreCredentials.backend !== backend) {
    privateRestoreCredentials = { generation: gen, backend, tokens: [token] };
    return;
  }
  if (!privateRestoreCredentials.tokens.includes(token)) {
    privateRestoreCredentials.tokens.push(token);
  }
}
function revokeAbandonedToken(backend: string, accessToken: string) {
  void outgoingRevocation(backend, accessToken)().catch(() => {});
}
let refreshing: { generation: number; promise: Promise<void> } | undefined;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let writes: Promise<unknown> = Promise.resolve();
const sessionCleanups = new Set<() => Promise<unknown>>();
/** Cleanup starts with the outgoing token, before local auth is cleared. */
export function registerSessionCleanup(cleanup: () => Promise<unknown>) {
  sessionCleanups.add(cleanup);
  return () => { sessionCleanups.delete(cleanup); };
}
function startSessionCleanup() {
  return Promise.allSettled([...sessionCleanups].map(cleanup => {
    try { return cleanup(); } catch (error) { return Promise.reject(error); }
  }));
}
function sessionScope(session: Session) {
  return { owner: session.user.id, signedInAt: session.signedInAt, apiUrl: getApiUrl() };
}
function grantsKey(value: Session) {
  return JSON.stringify([
    [...value.user.roles].sort(),
    value.user.effectivePermissions == null ? null : [...value.user.effectivePermissions].sort(),
  ]);
}
function isDefinitiveAuthRejection(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403 || error.code === 'ACCOUNT_DISABLED');
}
function save(session: Session | null, expectedVersion?: number) {
  // SecureStore has no web implementation; browser previews keep tokens only in memory.
  if (Platform.OS === 'web') return Promise.resolve();
  writes = writes.catch(() => {}).then(() => {
    if (expectedVersion !== undefined && expectedVersion !== generation) return;
    if (!session) return SecureStore.deleteItemAsync(KEY);
    const scope = sessionScope(session);
    const selection = scopedSelection(scope, useVoyageSelection.getState().selection);
    // Stored voyage is a user preference only; it is re-verified against /itineraries/mine on restore.
    return SecureStore.setItemAsync(KEY, JSON.stringify({
      backend: scope.apiUrl,
      session,
      voyage: selection
        ? { bookingId: selection.bookingId, bookingPassengerId: selection.bookingPassengerId, cruiseId: selection.cruiseId }
        : null,
    }), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  });
  return writes;
}
function stopTimers() { clearTimeout(expiryTimer); clearTimeout(refreshTimer); }
function clear(status: 'anonymous' | 'expired' | 'signed-out') {
  const cleanup = startSessionCleanup();
  generation++; privateRestoreCredentials = null; stopTimers(); api.setToken(null); queryClient.clear();
  useAuth.setState({ status, mode: 'live', session: null, restoreError: null });
  useVoyageSelection.setState({ selection: null, handledRoutes: {}, switching: false });
  const persistence = save(null);
  void persistence.catch(() => {});
  return { cleanup, persistence };
}
function publish(session: Session) {
  const abandoned = privateRestoreCredentials;
  privateRestoreCredentials = null;
  if (abandoned) {
    for (const token of abandoned.tokens) {
      if (token && token !== session.accessToken) {
        revokeAbandonedToken(abandoned.backend, token);
      }
    }
  }
  api.setToken(session.accessToken);
  useAuth.setState({ status: 'authenticated', mode: 'live', session, restoreError: null });
  stopTimers();
  const remaining = session.expiresAt - Date.now();
  if (remaining <= 0) { clear('expired'); return; }
  expiryTimer = setTimeout(() => clear('expired'), Math.min(remaining, 2147483647));
  refreshTimer = setTimeout(() => { void authActions.refresh(); }, Math.min(Math.max(1000, remaining - Math.min(60000, remaining * .2)), 2147483647));
}
api.onUnauthorized(() => clear('expired'));
useVoyageSelection.subscribe((next, previous) => {
  const { status, session } = useAuth.getState();
  if (Platform.OS === 'web' || status !== 'authenticated' || !session || next.selection === previous.selection) return;
  const scope = sessionScope(session);
  const version = generation;
  writes = writes.catch(() => {}).then(async () => {
    if (version !== generation) return;
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw || version !== generation) return;
    const stored = JSON.parse(raw);
    if (stored.backend !== scope.apiUrl || stored.session?.user?.id !== scope.owner || stored.session?.signedInAt !== scope.signedInAt) return;
    const selection = scopedSelection(scope, useVoyageSelection.getState().selection);
    stored.voyage = selection
      ? { bookingId: selection.bookingId, bookingPassengerId: selection.bookingPassengerId, cruiseId: selection.cruiseId }
      : null;
    if (version !== generation) return;
    await SecureStore.setItemAsync(KEY, JSON.stringify(stored), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  });
  void writes.catch(() => {});
});
export const authActions = {
  restore() {
    if (restoring && restoring.generation === generation) return restoring.promise;
    const version = generation;
    const runId = ++restoreRun;
    const backend = getApiUrl();
    // Keep protected business authority unavailable throughout restoration.
    // Preserve any existing same-generation private credentials (e.g. from a prior
    // storage-write failure) so retry never orphans newly issued tokens.
    stopTimers();
    api.setToken(null);
    if (privateRestoreCredentials && (privateRestoreCredentials.generation !== version || privateRestoreCredentials.backend !== backend)) {
      const stale = privateRestoreCredentials;
      privateRestoreCredentials = null;
      for (const token of stale.tokens) {
        revokeAbandonedToken(stale.backend, token);
      }
    }
    useAuth.setState({ status: 'restoring', mode: 'live', session: null, restoreError: null });
    let settled = false;
    const promise = (async () => {
      let raw: string | null = null;
      try {
        raw = Platform.OS === 'web' ? null : await SecureStore.getItemAsync(KEY);
      } catch {
        if (version !== generation) return;
        // Recoverable SecureStore read failure: never grant stale authority, allow retry/logout.
        useAuth.setState({
          status: 'restore-unavailable',
          mode: 'live',
          session: null,
          restoreError: 'Không thể truy cập bộ nhớ bảo mật trên thiết bị. Vui lòng thử lại hoặc đăng xuất.',
        });
        return;
      }
      if (version !== generation) return;
      if (!raw) {
        clear('anonymous');
        return;
      }

      let storedSession: Session | null = null;
      let storedVoyage: unknown = null;
      try {
        const stored = JSON.parse(raw);
        if (!stored || typeof stored !== 'object' || stored.backend !== backend || !stored.session) {
          clear('anonymous');
          return;
        }
        storedSession = readSession(JSON.stringify(stored.session), true);
        storedVoyage = stored.voyage;
      } catch {
        if (version === generation) clear('anonymous');
        return;
      }

      if (version !== generation) return;
      if (!storedSession) {
        clear('anonymous');
        return;
      }
      if (storedSession.expiresAt <= Date.now()) {
        clear('expired');
        return;
      }

      // Keep unverified credential private and generation-scoped for logout revocation only.
      trackPrivateCredential(version, backend, storedSession.accessToken);

      try {
        const requestedAt = Date.now();
        // Verify stored token with the server on an isolated client before publishing authority.
        const verifyClient = createApiClient({ baseUrl: () => backend });
        verifyClient.setToken(storedSession.accessToken);
        const dto = await verifyClient.request<LoginDto>('/auth/refresh', { method: 'POST' });

        let verified: Session;
        try {
          verified = toSession(dto, requestedAt, storedSession.signedInAt);
        } catch {
          if (version === generation) clear('expired');
          return;
        }
        if (version !== generation || getApiUrl() !== backend) {
          // Concurrent logout or account switch superseded this restoration; revoke newly issued token.
          revokeAbandonedToken(backend, verified.accessToken);
          return;
        }
        if (verified.user.id !== storedSession.user.id) {
          revokeAbandonedToken(backend, verified.accessToken);
          clear('expired');
          return;
        }

        // Track newly issued token privately before persistence so logout can revoke it if SecureStore fails.
        trackPrivateCredential(version, backend, verified.accessToken);

        const grantsChanged = grantsKey(verified) !== grantsKey(storedSession);
        if (grantsChanged) {
          void startSessionCleanup();
          lastSignedInAt = Math.max(Date.now(), storedSession.signedInAt + 1, lastSignedInAt + 1);
          verified = { ...verified, signedInAt: lastSignedInAt };
          queryClient.clear();
          useVoyageSelection.setState({ selection: null, handledRoutes: {}, switching: false });
        } else {
          lastSignedInAt = Math.max(storedSession.signedInAt, lastSignedInAt);
          // Restore saved preference for the same verified account; /itineraries/mine still revalidates it.
          useVoyageSelection.setState({
            selection: restoredVoyageSelection(sessionScope(verified), storedVoyage),
            handledRoutes: {},
            switching: false,
          });
        }

        try {
          await save(verified, version);
        } catch {
          if (version !== generation || getApiUrl() !== backend) {
            revokeAbandonedToken(backend, verified.accessToken);
            return;
          }
          // Storage persistence failed after refresh: never publish authority; keep refreshed token tracked for logout.
          api.setToken(null);
          useVoyageSelection.setState({ selection: null, handledRoutes: {}, switching: false });
          useAuth.setState({
            status: 'restore-unavailable',
            mode: 'live',
            session: null,
            restoreError: 'Không thể lưu phiên đã xác minh trên thiết bị. Vui lòng thử lại hoặc đăng xuất.',
          });
          return;
        }
        if (version !== generation || getApiUrl() !== backend) {
          revokeAbandonedToken(backend, verified.accessToken);
          return;
        }
        publish(verified);
      } catch (error) {
        if (version !== generation) return;
        if (isDefinitiveAuthRejection(error)) {
          clear('expired');
          return;
        }
        // Transient network/server failure: keep private pending credential for logout revocation, deny stale authority.
        api.setToken(null);
        useVoyageSelection.setState({ selection: null, handledRoutes: {}, switching: false });
        useAuth.setState({
          status: 'restore-unavailable',
          mode: 'live',
          session: null,
          restoreError:
            error instanceof ApiError && error.message
              ? error.message
              : 'Chưa thể kết nối máy chủ để xác minh phiên đăng nhập. Vui lòng kiểm tra mạng và thử lại.',
        });
      }
    })().finally(() => {
      settled = true;
      clearRestoring(runId);
    });
    if (!settled) {
      restoring = { runId, generation: version, promise };
    }
    return promise;
  },
  async login(username: string, password: string) {
    void startSessionCleanup();
    const version = ++generation;
    const abandoned = privateRestoreCredentials;
    privateRestoreCredentials = null;
    if (abandoned) {
      for (const token of abandoned.tokens) {
        revokeAbandonedToken(abandoned.backend, token);
      }
    }
    stopTimers();
    api.setToken(null); queryClient.clear();
    useAuth.setState({ status: 'anonymous', mode: 'live', session: null, restoreError: null });
    useVoyageSelection.setState({ selection: null, handledRoutes: {}, switching: false });
    void save(null).catch(() => {});
    const requestedAt = Date.now();
    const dto = await api.request<LoginDto>('/auth/login', { method: 'POST', body: { username: username.trim(), password }, authenticated: false });
    if (version !== generation) throw new Error('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.');
    lastSignedInAt = Math.max(requestedAt, lastSignedInAt + 1);
    const session = toSession(dto, requestedAt, lastSignedInAt);
    try { await save(session, version); } catch { throw new Error('Không thể lưu phiên đăng nhập trên thiết bị. Vui lòng thử lại.'); }
    if (version !== generation) throw new Error('Phiên đăng nhập đã thay đổi.');
    queryClient.clear(); publish(session);
  },
  refresh() {
    if (refreshing?.generation === generation) return refreshing.promise;
    const version = generation;
    const session = useAuth.getState().session;
    if (!session) return Promise.resolve();
    clearTimeout(refreshTimer);
    const promise = (async () => {
      const backend = getApiUrl();
      let revalidatingGrants = false;
      let issuedToken: string | null = null;
      try {
        const requestedAt = Date.now();
        const dto = await api.request<LoginDto>('/auth/refresh', { method: 'POST' });
        const next = toSession(dto, requestedAt, session.signedInAt);
        issuedToken = next.accessToken;
        if (version !== generation || getApiUrl() !== backend) {
          revokeAbandonedToken(backend, next.accessToken);
          return;
        }
        // A refresh may update grants, but must never switch the signed-in owner.
        if (next.user.id !== session.user.id) {
          revokeAbandonedToken(backend, next.accessToken);
          clear('expired');
          return;
        }
        if (grantsKey(next) !== grantsKey(session)) {
          revalidatingGrants = true;
          // Revalidate POS and Passenger context when the server changes grants.
          void startSessionCleanup();
          lastSignedInAt = Math.max(Date.now(), lastSignedInAt + 1);
          next.signedInAt = lastSignedInAt;
          queryClient.clear();
          useVoyageSelection.setState({ selection: null, handledRoutes: {}, switching: false });
          // Withdraw old authority before awaiting native storage. Keep the
          // verified new bearer available to an explicit logout during this gate.
          stopTimers(); api.setToken(next.accessToken);
          useAuth.setState({ status: 'restoring', mode: 'live', session: next, restoreError: null });
        }
        await save(next, version);
        if (version !== generation || getApiUrl() !== backend) {
          revokeAbandonedToken(backend, next.accessToken);
          return;
        }
        issuedToken = null;
        publish(next);
      } catch (error) {
        if (issuedToken && issuedToken !== session.accessToken) {
          // Persistence failed after refresh succeeded; revoke the abandoned newly issued token.
          revokeAbandonedToken(backend, issuedToken);
        }
        if (version !== generation) return;
        if (revalidatingGrants || Date.now() >= session.expiresAt || isDefinitiveAuthRejection(error)) clear('expired');
        else refreshTimer = setTimeout(() => { void authActions.refresh(); }, 15000);
      } finally { if (refreshing?.generation === version) refreshing = undefined; }
    })();
    refreshing = { generation: version, promise };
    return promise;
  },
  resume() {
    const session = useAuth.getState().session;
    if (!session) return;
    const remaining = session.expiresAt - Date.now();
    if (remaining <= 0) clear('expired');
    else void authActions.refresh();
  },
  async logout() {
    const session = useAuth.getState().session;
    const pending = privateRestoreCredentials;
    privateRestoreCredentials = null;
    const revokers: (() => Promise<'confirmed' | 'unconfirmed'>)[] = [];
    if (session) {
      revokers.push(outgoingRevocation(getApiUrl(), session.accessToken));
    } else if (pending && pending.generation === generation) {
      // Revoke the newest token first, then any earlier stored token from the same restoration generation.
      for (const token of [...pending.tokens].reverse()) {
        revokers.push(outgoingRevocation(pending.backend, token));
      }
    }
    // POS cleanup captures the outgoing bearer before clear withdraws local authority.
    const { cleanup, persistence } = clear('signed-out');
    const storage = logoutDeadline(persistence).then(() => true, () => false);
    await logoutDeadline(cleanup).catch(() => {});
    // Close POS first; revoking the employee JWT first would deny its close request.
    let serverRevocation: 'confirmed' | 'unconfirmed' | 'not-requested' = 'not-requested';
    if (revokers.length > 0) {
      const results = await Promise.all(revokers.map(fn => fn()));
      serverRevocation = results.every(r => r === 'confirmed') ? 'confirmed' : 'unconfirmed';
    }
    return { serverRevocation, localStorageCleared: await storage };
  },
};
