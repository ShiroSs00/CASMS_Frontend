import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { api, ApiError, getApiUrl } from '@/lib/api';
import { createApiClient } from '@/lib/api/api-client';
import { queryClient } from '@/lib/query-client';
import {
  buildVerifiedSession,
  decodeJwtPayload,
  parseAccessTokenResponse,
  parseCleanCoreIdentity,
  readSession,
  type Session,
} from './session-model';
import { logoutDeadline } from './session-revocation';
import {
  evaluateHumanOfflineAuthority,
  type OfflineAuthDecision,
} from '../offline-clean-core/offline-auth-cache';

export type AuthStatus =
  | 'restoring'
  | 'restore-unavailable'
  | 'anonymous'
  | 'authenticating'
  | 'authenticated'
  | 'expired'
  | 'signed-out';

export type LogoutResult = {
  serverRevocation: 'not-requested';
  localStorageCleared: boolean;
  logoutMarkerWritten: boolean;
  credentialDeleted: boolean;
  timedOut: boolean;
};

export type LogoutPersistenceNotice =
  | null
  | { kind: 'marker-only' | 'delete-only' | 'both-failed' | 'timeout'; message: string };

export type OfflineResumeCandidate = {
  apiUrl: string;
  userId: string;
  signedInAt: number;
  authGeneration: number;
  status: AuthStatus;
};

type AuthState = {
  status: AuthStatus;
  mode: 'live' | 'offline';
  session: Session | null;
  offlineResumedSession: Session | null;
  offlineAuthority: OfflineAuthDecision | null;
  restoreError: string | null;
  logoutNotice: LogoutPersistenceNotice;
};

export const useAuth = create<AuthState>(() => ({
  status: 'restoring',
  mode: 'live',
  session: null,
  offlineResumedSession: null,
  offlineAuthority: null,
  restoreError: null,
  logoutNotice: null,
}));

const KEY = 'aurora.auth.v1';
const LOGOUT_MARKER_KEY = 'aurora.auth.logout.v1';
let storageTimeoutMs = 5000;

/** Test-only hook to exercise deterministic deadline races without slow 5s waits. */
export function __setStorageTimeoutForTest(ms: number) {
  storageTimeoutMs = ms;
}

let generation = 0;
let lastSignedInAt = 0;
let restoring: { runId: number; generation: number; promise: Promise<void> } | undefined;
let restoreRun = 0;
let revalidating: { generation: number; promise: Promise<void> } | undefined;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Native settlement queue.
 * NEVER advances on JS timeout — each native SecureStore operation settles in exact FIFO order
 * before the next queued native operation starts, and checks generation guards before executing.
 */
let nativeQueue: Promise<unknown> = Promise.resolve();
/** Same-process fail-closed logout barrier: prevents restore() from reactivating after dual storage failure. */
const signedOutBackends = new Set<string>();
const sessionCleanups = new Set<() => Promise<unknown>>();

function clearRestoring(runId: number) {
  if (restoring?.runId === runId) restoring = undefined;
}

/** Cleanup starts before local auth is cleared. Never erases unresolved operational journals. */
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

function isDefinitiveAuthRejection(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403 || error.code === 'ACCOUNT_DISABLED');
}

function enqueueNative<T>(task: () => Promise<T>): Promise<T> {
  const next = nativeQueue.catch(() => {}).then(task);
  nativeQueue = next.catch(() => {});
  return next;
}

function save(session: Session | null, expectedVersion?: number) {
  if (Platform.OS === 'web') return Promise.resolve();
  const nativeOp = enqueueNative(async () => {
    if (expectedVersion !== undefined && expectedVersion !== generation) return;
    if (!session) {
      await SecureStore.deleteItemAsync(KEY);
      return;
    }
    const scope = sessionScope(session);
    await SecureStore.setItemAsync(KEY, JSON.stringify({
      backend: scope.apiUrl,
      session,
    }), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  });
  return logoutDeadline(nativeOp, storageTimeoutMs);
}

function persistLogoutInvalidation(backend: string, expectedVersion: number) {
  if (Platform.OS === 'web') {
    return Promise.resolve({ logoutMarkerWritten: true, credentialDeleted: true, timedOut: false });
  }
  const nativeOp = enqueueNative(async () => {
    // If a newer login already superseded this logout before native queue reached us, do not touch newer state.
    if (expectedVersion !== generation) {
      return { logoutMarkerWritten: false, credentialDeleted: false, timedOut: false };
    }
    let logoutMarkerWritten = false;
    let credentialDeleted = false;
    try {
      await SecureStore.setItemAsync(
        LOGOUT_MARKER_KEY,
        JSON.stringify({ backend, signedOutAt: Date.now() }),
        { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY },
      );
      logoutMarkerWritten = true;
    } catch {
      logoutMarkerWritten = false;
    }
    if (expectedVersion !== generation) {
      return { logoutMarkerWritten, credentialDeleted: false, timedOut: false };
    }
    try {
      await SecureStore.deleteItemAsync(KEY);
      credentialDeleted = true;
    } catch {
      credentialDeleted = false;
    }
    return { logoutMarkerWritten, credentialDeleted, timedOut: false };
  });
  return logoutDeadline(nativeOp, storageTimeoutMs).catch(() => ({
    logoutMarkerWritten: false,
    credentialDeleted: false,
    timedOut: true,
  }));
}

function clearLogoutMarker(expectedVersion: number) {
  if (Platform.OS === 'web') return Promise.resolve();
  const nativeOp = enqueueNative(async () => {
    if (expectedVersion !== generation) return;
    await SecureStore.deleteItemAsync(LOGOUT_MARKER_KEY);
  });
  return logoutDeadline(nativeOp, storageTimeoutMs);
}

async function hasLogoutMarkerFor(backend: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const rawMarker = await logoutDeadline(SecureStore.getItemAsync(LOGOUT_MARKER_KEY), storageTimeoutMs);
  if (!rawMarker) return false;
  try {
    const parsed = JSON.parse(rawMarker) as { backend?: unknown };
    return !parsed || typeof parsed !== 'object' || parsed.backend === undefined || parsed.backend === backend;
  } catch {
    return true;
  }
}

function stopTimers() {
  clearTimeout(expiryTimer);
  expiryTimer = undefined;
}

function clearMemory(status: 'anonymous' | 'expired' | 'signed-out') {
  const cleanup = startSessionCleanup();
  generation++;
  stopTimers();
  api.setToken(null);
  queryClient.clear();
  useAuth.setState({
    status,
    mode: 'live',
    session: null,
    offlineResumedSession: null,
    offlineAuthority: null,
    restoreError: null,
  });
  return cleanup;
}

function clear(status: 'anonymous' | 'expired' | 'signed-out') {
  const cleanup = clearMemory(status);
  const version = generation;
  const persistence = save(null, version);
  void persistence.catch(() => {});
  return { cleanup, persistence };
}

function publish(session: Session) {
  const remaining = session.expiresAt - Date.now();
  if (remaining <= 0) {
    clear('expired');
    return;
  }
  generation++;
  api.setToken(session.accessToken);
  useAuth.setState({
    status: 'authenticated',
    mode: 'live',
    session,
    offlineResumedSession: null,
    offlineAuthority: null,
    restoreError: null,
    logoutNotice: null,
  });
  stopTimers();
  expiryTimer = setTimeout(() => clear('expired'), Math.min(remaining, 2147483647));
}

async function verifyIdentityWithServer(backend: string, accessToken: string) {
  const verifyClient = createApiClient({ baseUrl: () => backend });
  verifyClient.setToken(accessToken);
  const rawIdentity = await verifyClient.request<unknown>('/auth/me', { method: 'GET' });
  return parseCleanCoreIdentity(rawIdentity);
}

function buildLogoutNotice(res: {
  logoutMarkerWritten: boolean;
  credentialDeleted: boolean;
  timedOut: boolean;
}): LogoutPersistenceNotice {
  if (res.timedOut) {
    return {
      kind: 'timeout',
      message: 'Đã đăng xuất trong ứng dụng, nhưng bộ nhớ bảo mật thiết bị phản hồi quá chậm. Vui lòng thử xóa lại dữ liệu phiên.',
    };
  }
  if (!res.credentialDeleted && res.logoutMarkerWritten) {
    return {
      kind: 'marker-only',
      message: 'Đã đăng xuất và chặn tự động khôi phục phiên, nhưng chưa xóa được dữ liệu phiên cũ trên thiết bị.',
    };
  }
  if (res.credentialDeleted && !res.logoutMarkerWritten) {
    return {
      kind: 'delete-only',
      message: 'Đã xóa dữ liệu phiên cũ trên thiết bị, nhưng chưa ghi được dấu đăng xuất.',
    };
  }
  if (!res.credentialDeleted && !res.logoutMarkerWritten) {
    return {
      kind: 'both-failed',
      message: 'Đã đăng xuất trong ứng dụng, nhưng chưa thể đảm bảo xóa phiên qua lần mở lại. Vui lòng thử lại.',
    };
  }
  return null;
}

api.onUnauthorized(() => clear('expired'));

export const authActions = {
  restore(options?: { backgroundRevalidate?: boolean }) {
    if (restoring && restoring.generation === generation) return restoring.promise;
    const version = generation;
    const runId = ++restoreRun;
    const backend = getApiUrl();
    const prevState = useAuth.getState();
    const preserveOfflineDuringRevalidate = Boolean(
      options?.backgroundRevalidate
      && prevState.mode === 'offline'
      && prevState.offlineResumedSession
      && prevState.offlineResumedSession.expiresAt > Date.now(),
    );
    if (!preserveOfflineDuringRevalidate) {
      stopTimers();
      api.setToken(null);
      useAuth.setState({ status: 'restoring', mode: 'live', session: null, restoreError: null });
    }
    let settled = false;
    const promise = (async () => {
      let markedLoggedOut = false;
      let raw: string | null = null;
      try {
        if (signedOutBackends.has(backend)) {
          void save(null, version).catch(() => {});
          clearMemory('signed-out');
          return;
        }
        // Serialize restore reads behind nativeQueue so restore never races ahead of pending logout writes.
        const readResult = await logoutDeadline(
          enqueueNative(async () => {
            if (version !== generation) return { markedLoggedOut: false, raw: null as string | null };
            const marker = await hasLogoutMarkerFor(backend);
            if (marker) return { markedLoggedOut: true, raw: null as string | null };
            const item = Platform.OS === 'web' ? null : await SecureStore.getItemAsync(KEY);
            return { markedLoggedOut: false, raw: item };
          }),
          storageTimeoutMs,
        );
        markedLoggedOut = readResult.markedLoggedOut;
        raw = readResult.raw;
        if (version !== generation) return;
        if (markedLoggedOut || signedOutBackends.has(backend)) {
          void save(null, version).catch(() => {});
          clearMemory('signed-out');
          return;
        }
      } catch {
        if (version !== generation) return;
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
      try {
        const stored = JSON.parse(raw);
        if (!stored || typeof stored !== 'object' || stored.backend !== backend || !stored.session) {
          clear('anonymous');
          return;
        }
        storedSession = readSession(JSON.stringify(stored.session), true);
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
        const identity = await verifyIdentityWithServer(backend, storedSession.accessToken);
        if (version !== generation || getApiUrl() !== backend) return;
        if (identity.id.toLowerCase() !== storedSession.user.id.toLowerCase()) {
          clear('expired');
          return;
        }
        const built = buildVerifiedSession(
          storedSession.accessToken,
          identity,
          Date.now(),
          storedSession.signedInAt,
        );
        const boundedExpiresAt = Math.min(storedSession.expiresAt, built.expiresAt);
        if (boundedExpiresAt <= Date.now()) {
          clear('expired');
          return;
        }
        let verified: Session = { ...built, expiresAt: boundedExpiresAt };

        const scopeChanged =
          verified.user.role !== storedSession.user.role
          || verified.user.supplierId !== storedSession.user.supplierId;
        if (scopeChanged) {
          void startSessionCleanup();
          lastSignedInAt = Math.max(Date.now(), storedSession.signedInAt + 1, lastSignedInAt + 1);
          verified = { ...verified, signedInAt: lastSignedInAt };
          queryClient.clear();
        } else {
          lastSignedInAt = Math.max(storedSession.signedInAt, lastSignedInAt);
        }

        try {
          await save(verified, version);
        } catch {
          if (version !== generation || getApiUrl() !== backend) return;
          api.setToken(null);
          useAuth.setState({
            status: 'restore-unavailable',
            mode: 'live',
            session: null,
            restoreError: 'Không thể lưu phiên đã xác minh trên thiết bị. Vui lòng thử lại hoặc đăng xuất.',
          });
          return;
        }
        if (version !== generation || getApiUrl() !== backend) return;
        if (verified.expiresAt <= Date.now()) {
          clear('expired');
          return;
        }
        publish(verified);
      } catch (error) {
        if (version !== generation) return;
        if (isDefinitiveAuthRejection(error) || !(error instanceof ApiError)) {
          clear('expired');
          return;
        }
        api.setToken(null);
        // MOB062-F05 (T11, T12, T15) + MOB09-F01: Evaluate offline authority from previously verified unexpired session
        // ONLY on network/connectivity failure (NEVER on HTTP 401/403 or missing session).
        // If user is already inside an authorized offline workspace during background reconnect revalidation,
        // preserve `mode: 'offline'` so connectivity-monitor/app-resume races never kick them out unexpectedly.
        const offlineDecision = evaluateHumanOfflineAuthority({
          isOnline: false,
          authStatus: 'restore-unavailable',
          session: storedSession,
          nowMs: Date.now(),
        });
        const keepActiveOffline =
          preserveOfflineDuringRevalidate && offlineDecision.state === 'OFFLINE_RESUMED_VALID';
        if (keepActiveOffline) {
          stopTimers();
          const remainingMs = storedSession.expiresAt - Date.now();
          if (remainingMs > 0) {
            expiryTimer = setTimeout(() => {
              const cur = useAuth.getState();
              if (cur.mode === 'offline' && cur.offlineResumedSession && cur.offlineResumedSession.expiresAt <= Date.now()) {
                clearMemory('expired');
              }
            }, Math.min(remainingMs + 50, 2_147_483_647));
          }
        }
        useAuth.setState({
          status: 'restore-unavailable',
          mode: keepActiveOffline ? 'offline' : 'live',
          session: null,
          offlineResumedSession: offlineDecision.state === 'OFFLINE_RESUMED_VALID' ? storedSession : null,
          offlineAuthority: offlineDecision,
          restoreError:
            error.message
            || 'Chưa thể kết nối máy chủ để xác minh phiên đăng nhập. Vui lòng kiểm tra mạng và thử lại.',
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
    const backend = getApiUrl();
    stopTimers();
    api.setToken(null);
    queryClient.clear();
    useAuth.setState({
      status: 'authenticating',
      mode: 'live',
      session: null,
      offlineResumedSession: null,
      offlineAuthority: null,
      restoreError: null,
      logoutNotice: null,
    });
    void save(null, version).catch(() => {});

    try {
      const requestedAt = Date.now();
      const loginResponse = await api.request<unknown>('/auth/login', {
        method: 'POST',
        body: { username: username.trim(), password },
        authenticated: false,
      });
      if (version !== generation || getApiUrl() !== backend) {
        throw new Error('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.');
      }

      const accessToken = parseAccessTokenResponse(loginResponse);
      const claims = decodeJwtPayload(accessToken);
      if (claims.exp * 1000 <= Date.now()) {
        throw new Error('Phiên đăng nhập đã hết hạn.');
      }

      const identity = await verifyIdentityWithServer(backend, accessToken);
      if (version !== generation || getApiUrl() !== backend) {
        throw new Error('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.');
      }

      lastSignedInAt = Math.max(requestedAt, lastSignedInAt + 1);
      const session = buildVerifiedSession(accessToken, identity, Date.now(), lastSignedInAt);

      try {
        await save(session, version);
        if (version !== generation || getApiUrl() !== backend) {
          throw new Error('Phiên đăng nhập đã thay đổi.');
        }
        await clearLogoutMarker(version);
      } catch {
        if (version === generation) {
          void save(null, version).catch(() => {});
          throw new Error('Không thể lưu phiên đăng nhập trên thiết bị. Vui lòng thử lại.');
        }
        throw new Error('Phiên đăng nhập đã thay đổi.');
      }
      if (version !== generation || getApiUrl() !== backend) {
        throw new Error('Phiên đăng nhập đã thay đổi.');
      }
      if (session.expiresAt <= Date.now()) {
        clear('expired');
        throw new Error('Phiên đăng nhập đã hết hạn.');
      }
      queryClient.clear();
      signedOutBackends.delete(backend);
      publish(session);
    } catch (error) {
      if (version === generation) {
        useAuth.setState({ status: 'anonymous', mode: 'live', session: null, restoreError: null });
      }
      throw error;
    }
  },

  refresh() {
    if (revalidating?.generation === generation) return revalidating.promise;
    const version = generation;
    const session = useAuth.getState().session;
    if (!session) return Promise.resolve();
    if (session.expiresAt <= Date.now()) {
      clear('expired');
      return Promise.resolve();
    }
    const promise = (async () => {
      const backend = getApiUrl();
      try {
        const identity = await verifyIdentityWithServer(backend, session.accessToken);
        if (version !== generation || getApiUrl() !== backend) return;
        if (identity.id.toLowerCase() !== session.user.id.toLowerCase()) {
          clear('expired');
          return;
        }
        const built = buildVerifiedSession(session.accessToken, identity, Date.now(), session.signedInAt);
        const boundedExpiresAt = Math.min(session.expiresAt, built.expiresAt);
        if (boundedExpiresAt <= Date.now()) {
          clear('expired');
          return;
        }
        const scopeChanged =
          identity.role !== session.user.role
          || identity.supplierId !== session.user.supplierId;
        const metadataChanged = identity.username !== session.user.username;

        if (scopeChanged || metadataChanged) {
          if (scopeChanged) {
            void startSessionCleanup();
            stopTimers();
            api.setToken(null);
            queryClient.clear();
            useAuth.setState({ status: 'restoring', mode: 'live', session: null, restoreError: null });
            lastSignedInAt = Math.max(Date.now(), session.signedInAt + 1, lastSignedInAt + 1);
          }
          const next: Session = {
            ...built,
            expiresAt: boundedExpiresAt,
            signedInAt: scopeChanged ? lastSignedInAt : session.signedInAt,
          };
          try {
            await save(next, version);
          } catch {
            if (version === generation) clear('expired');
            return;
          }
          if (version !== generation || getApiUrl() !== backend) return;
          if (next.expiresAt <= Date.now()) {
            clear('expired');
            return;
          }
          publish(next);
        }
      } catch (error) {
        if (version !== generation) return;
        if (Date.now() >= session.expiresAt || isDefinitiveAuthRejection(error) || !(error instanceof ApiError)) {
          clear('expired');
        }
      } finally {
        if (revalidating?.generation === version) revalidating = undefined;
      }
    })();
    revalidating = { generation: version, promise };
    return promise;
  },

  resume(): Promise<void> {
    const state = useAuth.getState();
    // MOB07-R04 + MOB09-F01: Reconnect revalidates offline-resumed or restore-unavailable sessions via GET /auth/me,
    // preserving an active authorized offline workspace unless expired or definitively rejected (401/403).
    if (state.mode === 'offline') {
      if (!state.offlineResumedSession || state.offlineResumedSession.expiresAt <= Date.now()) {
        clear('expired');
        return Promise.resolve();
      }
      return authActions.restore({ backgroundRevalidate: true });
    }
    if (state.status === 'restore-unavailable') {
      return authActions.restore();
    }
    const session = state.session;
    if (!session) return Promise.resolve();
    if (session.expiresAt <= Date.now()) {
      clear('expired');
      return Promise.resolve();
    }
    return authActions.refresh();
  },

  async logout(): Promise<LogoutResult> {
    const backend = getApiUrl();
    signedOutBackends.add(backend);
    const cleanup = clearMemory('signed-out');
    const logoutGen = generation;
    const persistenceResult = await persistLogoutInvalidation(backend, logoutGen);
    await logoutDeadline(cleanup, storageTimeoutMs).catch(() => {});
    const persisted = !persistenceResult.timedOut && (persistenceResult.credentialDeleted || persistenceResult.logoutMarkerWritten);
    if (persisted && generation === logoutGen) {
      // Storage now authoritatively enforces signed-out state (credential deleted or marker written).
      signedOutBackends.delete(backend);
    }

    // Guard against stale logout result overwriting a newer session's logoutNotice.
    if (generation === logoutGen) {
      useAuth.setState({ logoutNotice: buildLogoutNotice(persistenceResult) });
    }

    return {
      serverRevocation: 'not-requested',
      localStorageCleared: persisted,
      logoutMarkerWritten: persistenceResult.logoutMarkerWritten,
      credentialDeleted: persistenceResult.credentialDeleted,
      timedOut: persistenceResult.timedOut,
    };
  },

  /**
   * Retry persistent logout invalidation from the login screen without requiring an active session.
   */
  async retryLogoutPersistence(): Promise<LogoutResult> {
    const current = useAuth.getState();
    // Guard against accidental misuse while a live authenticated session is active.
    if (current.status === 'authenticated' && current.session) {
      return {
        serverRevocation: 'not-requested',
        localStorageCleared: false,
        logoutMarkerWritten: false,
        credentialDeleted: false,
        timedOut: false,
      };
    }
    const backend = getApiUrl();
    signedOutBackends.add(backend);
    const retryGen = ++generation;
    stopTimers();
    api.setToken(null);
    queryClient.clear();
    const persistenceResult = await persistLogoutInvalidation(backend, retryGen);
    const persisted = !persistenceResult.timedOut && (persistenceResult.credentialDeleted || persistenceResult.logoutMarkerWritten);
    if (persisted && generation === retryGen) {
      signedOutBackends.delete(backend);
    }
    if (generation === retryGen) {
      useAuth.setState({ status: 'signed-out', session: null, logoutNotice: buildLogoutNotice(persistenceResult) });
    }
    return {
      serverRevocation: 'not-requested',
      localStorageCleared: persisted,
      logoutMarkerWritten: persistenceResult.logoutMarkerWritten,
      credentialDeleted: persistenceResult.credentialDeleted,
      timedOut: persistenceResult.timedOut,
    };
  },

  /**
   * MOB09.2-R01: Captures the exact offline-resume candidate identity & auth generation
   * before awaiting asynchronous snapshot inspection so stale UI actions can never
   * downgrade a live-promoted session or resume a superseded/logged-out account.
   */
  captureOfflineResumeCandidate(): OfflineResumeCandidate | null {
    const state = useAuth.getState();
    if (state.status !== 'restore-unavailable' || !state.offlineResumedSession) {
      return null;
    }
    return {
      apiUrl: getApiUrl(),
      userId: state.offlineResumedSession.user.id,
      signedInAt: state.offlineResumedSession.signedInAt,
      authGeneration: generation,
      status: state.status,
    };
  },

  /**
   * MOB062-F05 + MOB07-R02 + MOB09.2-R01: Explicitly resumes a previously verified, unexpired offline workspace
   * when the device is offline after app restart.
   * - NEVER allows first-time offline login.
   * - NEVER downgrades an already verified live session into offline mode.
   * - NEVER substitutes the current live session for a stale expectedCandidate.
   * - NEVER leaves inconsistent mode/session/bearer-token state on rejected transitions.
   */
  resumeOfflineWorkspace(options?: {
    nowMs?: number;
    snapshotStatus?:
      | 'COMPLETE'
      | 'PARTIAL_TRIPS_ONLY'
      | 'PARTIAL_HOME_ONLY'
      | 'AVAILABLE'
      | 'MISSING'
      | 'EXPIRED'
      | 'CORRUPTED'
      | 'WRITE_FAILED'
      | 'STORAGE_UNAVAILABLE';
    expectedCandidate?: OfflineResumeCandidate | null;
  }): OfflineAuthDecision {
    const state = useAuth.getState();
    const backend = getApiUrl();
    const now = options?.nowMs ?? Date.now();

    // Never allow a stale offline-resume action to downgrade an already verified live session.
    if (state.status === 'authenticated' && state.mode === 'live' && state.session && state.session.expiresAt > now) {
      return evaluateHumanOfflineAuthority({
        isOnline: true,
        authStatus: 'authenticated',
        session: state.session,
        nowMs: now,
      });
    }

    if (signedOutBackends.has(backend) || state.status === 'signed-out' || state.status === 'expired' || state.status === 'anonymous') {
      return evaluateHumanOfflineAuthority({
        isOnline: false,
        authStatus: state.status,
        session: null,
        nowMs: now,
      });
    }

    if (options?.expectedCandidate !== undefined) {
      const expected = options.expectedCandidate;
      const currentOffline = state.offlineResumedSession;
      const candidateValid = Boolean(
        expected
        && currentOffline
        && state.status === 'restore-unavailable'
        && backend === expected.apiUrl
        && generation === expected.authGeneration
        && currentOffline.user.id.toLowerCase() === expected.userId.toLowerCase()
        && currentOffline.signedInAt === expected.signedInAt,
      );
      if (!candidateValid) {
        return {
          state: 'ONLINE_AUTH_REQUIRED',
          canAccessOfflineReadCache: false,
          canCaptureOfflineEvents: false,
          canPerformOnlineMutations: false,
          userId: null,
          role: null,
          reason: 'Trạng thái phiên đã thay đổi trong lúc kiểm tra dữ liệu ngoại tuyến. Vui lòng thử lại.',
        };
      }
    }

    const candidate = options?.expectedCandidate !== undefined
      ? state.offlineResumedSession
      : (state.offlineResumedSession ?? state.session);

    const decision = evaluateHumanOfflineAuthority({
      isOnline: false,
      authStatus: state.status,
      session: candidate,
      nowMs: now,
    });
    if (
      decision.state === 'OFFLINE_RESUMED_VALID'
      && candidate
      && (options?.snapshotStatus === 'CORRUPTED' || options?.snapshotStatus === 'STORAGE_UNAVAILABLE')
    ) {
      const rejected: OfflineAuthDecision = {
        state: 'ONLINE_AUTH_REQUIRED',
        canAccessOfflineReadCache: false,
        canCaptureOfflineEvents: false,
        canPerformOnlineMutations: false,
        userId: candidate.user.id,
        role: candidate.user.role,
        reason: 'Dữ liệu ngoại tuyến bị hỏng hoặc không hợp lệ. Vui lòng kết nối mạng để xác minh và đồng bộ lại.',
      };
      stopTimers();
      api.setToken(null);
      useAuth.setState({
        mode: 'live',
        offlineResumedSession: null,
        offlineAuthority: rejected,
      });
      return rejected;
    }
    if (decision.state === 'OFFLINE_RESUMED_VALID' && candidate) {
      api.setToken(null); // Strictly offline authority — zero live online mutations!
      stopTimers();
      const remainingMs = candidate.expiresAt - now;
      if (remainingMs > 0) {
        expiryTimer = setTimeout(() => {
          const cur = useAuth.getState();
          if (cur.mode === 'offline' && cur.offlineResumedSession && cur.offlineResumedSession.expiresAt <= Date.now()) {
            clearMemory('expired');
          }
        }, Math.min(remainingMs + 50, 2_147_483_647));
      }
      useAuth.setState({
        mode: 'offline',
        offlineResumedSession: candidate,
        offlineAuthority: decision,
      });
    } else {
      stopTimers();
      useAuth.setState({
        mode: 'live',
        offlineResumedSession: null,
        offlineAuthority: decision,
      });
    }
    return decision;
  },
};
