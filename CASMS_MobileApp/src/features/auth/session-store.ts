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
let restoring: { runId: number; promise: Promise<void> } | undefined;
let restoreRun = 0;
function clearRestoring(runId: number) {
  if (restoring?.runId === runId) restoring = undefined;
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
  generation++; stopTimers(); api.setToken(null); queryClient.clear();
  useAuth.setState({ status, mode: 'live', session: null, restoreError: null });
  useVoyageSelection.setState({ selection: null, handledRoutes: {}, switching: false });
  const persistence = save(null);
  void persistence.catch(() => {});
  return { cleanup, persistence };
}
function publish(session: Session) {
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
    if (restoring) return restoring.promise;
    const version = generation;
    const runId = ++restoreRun;
    const backend = getApiUrl();
    // Keep protected business authority unavailable throughout restoration.
    stopTimers();
    api.setToken(null);
    useAuth.setState({ status: 'restoring', mode: 'live', session: null, restoreError: null });
    const promise = (async () => {
      let storedSession: Session | null = null;
      let storedVoyage: unknown = null;
      try {
        const raw = Platform.OS === 'web' ? null : await SecureStore.getItemAsync(KEY);
        if (version !== generation) return;
        const stored = raw ? JSON.parse(raw) : null;
        if (stored && typeof stored === 'object' && stored.backend === backend && stored.session) {
          storedSession = readSession(JSON.stringify(stored.session), true);
          storedVoyage = stored.voyage;
        }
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

      try {
        const requestedAt = Date.now();
        // Verify stored token with the server on an isolated client before publishing authority.
        const verifyClient = createApiClient({ baseUrl: () => backend });
        verifyClient.setToken(storedSession.accessToken);
        const dto = await verifyClient.request<LoginDto>('/auth/refresh', { method: 'POST' });
        if (version !== generation || getApiUrl() !== backend) return;

        let verified: Session;
        try {
          verified = toSession(dto, requestedAt, storedSession.signedInAt);
        } catch {
          clear('expired');
          return;
        }
        if (verified.user.id !== storedSession.user.id) {
          clear('expired');
          return;
        }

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

        await save(verified, version);
        if (version !== generation || getApiUrl() !== backend) return;
        publish(verified);
      } catch (error) {
        if (version !== generation) return;
        if (isDefinitiveAuthRejection(error)) {
          clear('expired');
          return;
        }
        // Transient network/server failure: keep recoverable stored credentials, deny stale authority.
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
      } finally {
        clearRestoring(runId);
      }
    })();
    restoring = { runId, promise };
    return promise;
  },
  async login(username: string, password: string) {
    void startSessionCleanup();
    const version = ++generation;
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
      let revalidatingGrants = false;
      try {
        const requestedAt = Date.now();
        const dto = await api.request<LoginDto>('/auth/refresh', { method: 'POST' });
        if (version !== generation) return;
        const next = toSession(dto, requestedAt, session.signedInAt);
        // A refresh may update grants, but must never switch the signed-in owner.
        if (next.user.id !== session.user.id) { clear('expired'); return; }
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
        if (version === generation) publish(next);
      } catch (error) {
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
    const revoke = session ? outgoingRevocation(getApiUrl(), session.accessToken) : null;
    // POS cleanup captures the outgoing bearer before clear withdraws local authority.
    const { cleanup, persistence } = clear('signed-out');
    const storage = logoutDeadline(persistence).then(() => true, () => false);
    await logoutDeadline(cleanup).catch(() => {});
    // Close POS first; revoking the employee JWT first would deny its close request.
    const serverRevocation = revoke ? await revoke() : 'not-requested' as const;
    return { serverRevocation, localStorageCleared: await storage };
  },
};
