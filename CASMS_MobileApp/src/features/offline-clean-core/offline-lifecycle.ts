import { create } from 'zustand';

import { getApiUrl } from '@/lib/api';
import { authActions, useAuth } from '@/features/auth/session-store';
import { usePosDeviceStore } from '@/features/pos-clean-core/device-credential-store';

import { listRetainedOfflineSessions } from './offline-session-api';
import { syncOfflineJournalBatch, type SyncRunSummary } from './offline-sync-engine';
import { pruneExpiredPassengerOfflineCache } from './passenger-offline-cache';
import { pruneSettledJournalHistory, recoverInterruptedTransactions } from './transaction-journal';

export type ConnectivityStatus = 'ONLINE' | 'OFFLINE' | 'BACKEND_UNAVAILABLE' | 'AUTH_REQUIRED';

export type ConnectivityState = {
  isOnline: boolean;
  status: ConnectivityStatus;
  lastCheckedAtMs: number | null;
  lastOnlineAtMs: number | null;
  lastSyncAtMs: number | null;
  syncing: boolean;
  lastSyncError: string | null;
  startupRecovered: boolean;
  authRetryHalted: boolean;
};

export const useOfflineLifecycleStore = create<ConnectivityState>(() => ({
  isOnline: true,
  status: 'ONLINE',
  lastCheckedAtMs: null,
  lastOnlineAtMs: null,
  lastSyncAtMs: null,
  syncing: false,
  lastSyncError: null,
  startupRecovered: false,
  authRetryHalted: false,
}));

let startupInitPromise: Promise<number> | null = null;
let activeSyncCoordinatorPromise: Promise<SyncRunSummary[]> | null = null;
let consecutiveSyncFailures = 0;
let nextAllowedSyncAtMs = 0;
let connectivityTimer: ReturnType<typeof setInterval> | null = null;
const MAX_BACKOFF_MS = 60_000;
const PROBE_TIMEOUT_MS = 5_000;

export function __resetOfflineLifecycleForTest(): void {
  stopConnectivityMonitor();
  startupInitPromise = null;
  activeSyncCoordinatorPromise = null;
  consecutiveSyncFailures = 0;
  nextAllowedSyncAtMs = 0;
  useOfflineLifecycleStore.setState({
    isOnline: true,
    status: 'ONLINE',
    lastCheckedAtMs: null,
    lastOnlineAtMs: null,
    lastSyncAtMs: null,
    syncing: false,
    lastSyncError: null,
    startupRecovered: false,
    authRetryHalted: false,
  });
}

/**
 * FIX-04 + MOB062-F01: Cold-restart startup recovery executed once per app lifecycle from src/app/_layout.tsx.
 */
export async function initializeOfflineRuntime(): Promise<number> {
  if (!startupInitPromise) {
    startupInitPromise = (async () => {
      try {
        const recovered = await recoverInterruptedTransactions();
        await pruneExpiredPassengerOfflineCache().catch(() => 0);
        useOfflineLifecycleStore.setState({ startupRecovered: true });
        return recovered;
      } catch (error) {
        startupInitPromise = null;
        useOfflineLifecycleStore.setState({
          startupRecovered: false,
          lastSyncError: error instanceof Error ? error.message : 'Không thể phục hồi nhật ký giao dịch cục bộ.',
        });
        return 0;
      }
    })();
  }
  return startupInitPromise;
}

/**
 * FIX-05 + MOB062-F05 (T14, T15): Foreground connectivity probe distinguishing
 * ONLINE, OFFLINE, BACKEND_UNAVAILABLE (5xx), and AUTH_REQUIRED (401/403).
 */
export async function probeBackendConnectivity(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const apiUrl = getApiUrl();
  const now = Date.now();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS) : null;
  try {
    const res = await fetchImpl(`${apiUrl}/auth/me`, {
      method: 'HEAD',
      cache: 'no-store',
      redirect: 'error',
      signal: controller?.signal,
    });
    const prevOnline = useOfflineLifecycleStore.getState().isOnline;
    if (res.status >= 500) {
      useOfflineLifecycleStore.setState({
        isOnline: false,
        status: 'BACKEND_UNAVAILABLE',
        lastCheckedAtMs: now,
      });
      return false;
    }
    const nextStatus: ConnectivityStatus = res.status === 401 || res.status === 403 ? 'ONLINE' : 'ONLINE';
    useOfflineLifecycleStore.setState({
      isOnline: true,
      status: nextStatus,
      lastCheckedAtMs: now,
      lastOnlineAtMs: now,
    });
    if (!prevOnline && !useOfflineLifecycleStore.getState().authRetryHalted) {
      void handleConnectivityRestored(fetchImpl);
    }
    return true;
  } catch {
    useOfflineLifecycleStore.setState({
      isOnline: false,
      status: 'OFFLINE',
      lastCheckedAtMs: now,
    });
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * MOB062-F05 (T14): Foreground connectivity monitor detecting network loss and restoration
 * while the app remains open, with proper timer cleanup.
 */
export function startConnectivityMonitor(intervalMs = 15_000, fetchImpl: typeof fetch = fetch): void {
  stopConnectivityMonitor();
  connectivityTimer = setInterval(() => {
    void probeBackendConnectivity(fetchImpl);
  }, Math.max(2_000, intervalMs));
}

export function stopConnectivityMonitor(): void {
  if (connectivityTimer !== null) {
    clearInterval(connectivityTimer);
    connectivityTimer = null;
  }
}

export function setConnectivityForTest(isOnline: boolean): void {
  const prev = useOfflineLifecycleStore.getState().isOnline;
  const now = Date.now();
  useOfflineLifecycleStore.setState({
    isOnline,
    status: isOnline ? 'ONLINE' : 'OFFLINE',
    lastCheckedAtMs: now,
    ...(isOnline ? { lastOnlineAtMs: now } : {}),
  });
  if (!prev && isOnline && !useOfflineLifecycleStore.getState().authRetryHalted) {
    void handleConnectivityRestored();
  }
}

/**
 * FIX-15 + MOB062-F04 (T15, T16): True single-flight foreground synchronization coordinator.
 * - Acquires `activeSyncCoordinatorPromise` SYNCHRONOUSLY BEFORE awaiting startup recovery.
 * - NEVER updates `lastSyncAtMs` when batches fail, return UNCERTAIN, or return HTTP 401/403.
 * - Halts automatic retries on HTTP 401/403 (`AUTH_REQUIRED`) to prevent auth retry storms.
 * - Explicitly foreground-only (does NOT claim OS background sync).
 */
export function triggerForegroundOfflineSync(options?: {
  manual?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<SyncRunSummary[]> {
  if (activeSyncCoordinatorPromise) {
    return activeSyncCoordinatorPromise;
  }

  const now = Date.now();
  const stateSnap = useOfflineLifecycleStore.getState();
  if (!options?.manual && (stateSnap.authRetryHalted || now < nextAllowedSyncAtMs)) {
    return Promise.resolve([]);
  }

  // Acquire single-flight coordinator SYNCHRONOUSLY before any await!
  const runPromise = (async (): Promise<SyncRunSummary[]> => {
    useOfflineLifecycleStore.setState({
      syncing: true,
      ...(options?.manual ? { authRetryHalted: false, lastSyncError: null } : { lastSyncError: null }),
    });
    const summaries: SyncRunSummary[] = [];

    try {
      await initializeOfflineRuntime();

      if (!useOfflineLifecycleStore.getState().isOnline && !options?.manual) {
        return [];
      }

      const apiUrl = getApiUrl();
      const MAX_DRAIN_PASSES = 10;
      const deviceState = usePosDeviceStore.getState();
      if (deviceState.status === 'paired' && deviceState.credential && deviceState.credential.expiresAtMs > Date.now()) {
        let deviceAuthFailed = false;
        const deviceSessions = await listRetainedOfflineSessions(apiUrl, 'DEVICE', deviceState.credential.deviceId);
        for (const bundle of deviceSessions) {
          for (let pass = 0; pass < MAX_DRAIN_PASSES; pass++) {
            const res = await syncOfflineJournalBatch(bundle, { fetchImpl: options?.fetchImpl });
            if (res.sent > 0) summaries.push(res);
            if (res.authFailed) deviceAuthFailed = true;
            if (res.authFailed || res.sent === 0 || (res.confirmed === 0 && res.rejected === 0 && res.needsReview === 0)) {
              break;
            }
          }
          if (deviceAuthFailed) break;
        }
        if (!deviceAuthFailed) {
          await pruneSettledJournalHistory({
            apiUrl,
            principalType: 'DEVICE',
            principalId: deviceState.credential.deviceId,
          }).catch(() => 0);
        }
      }

      const authState = useAuth.getState();
      if (authState.status === 'authenticated' && authState.mode === 'live' && authState.session && authState.session.expiresAt > Date.now()) {
        let humanAuthFailed = false;
        const humanSessions = await listRetainedOfflineSessions(apiUrl, 'HUMAN', authState.session.user.id);
        for (const bundle of humanSessions) {
          for (let pass = 0; pass < MAX_DRAIN_PASSES; pass++) {
            const res = await syncOfflineJournalBatch(bundle, { fetchImpl: options?.fetchImpl });
            if (res.sent > 0) summaries.push(res);
            if (res.authFailed) humanAuthFailed = true;
            if (res.authFailed || res.sent === 0 || (res.confirmed === 0 && res.rejected === 0 && res.needsReview === 0)) {
              break;
            }
          }
          if (humanAuthFailed) break;
        }
        if (!humanAuthFailed) {
          await pruneSettledJournalHistory({
            apiUrl,
            principalType: 'HUMAN',
            principalId: authState.session.user.id,
          }).catch(() => 0);
        }
      }

      const anyAuthFailed = summaries.some(s => s.authFailed);
      const anySent = summaries.some(s => s.sent > 0);
      const allFailedOrUncertain =
        anySent && summaries.every(s => s.confirmed === 0 && s.rejected === 0 && s.needsReview === 0 && s.uncertain > 0);

      if (anyAuthFailed) {
        useOfflineLifecycleStore.setState({
          status: 'AUTH_REQUIRED',
          authRetryHalted: true,
          lastSyncError: 'Máy chủ từ chối xác thực (401/403); đã tạm dừng tự động đồng bộ. Vui lòng đăng nhập hoặc ghép nối lại.',
        });
        return summaries;
      }

      if (allFailedOrUncertain) {
        consecutiveSyncFailures += 1;
        const backoff = Math.min(2_000 * 2 ** (consecutiveSyncFailures - 1), MAX_BACKOFF_MS);
        nextAllowedSyncAtMs = Date.now() + backoff;
        useOfflineLifecycleStore.setState({
          lastSyncError: 'Đồng bộ chưa được xác nhận; các bản ghi được giữ nguyên để thử lại sau.',
        });
        return summaries;
      }

      consecutiveSyncFailures = 0;
      nextAllowedSyncAtMs = 0;
      if (anySent || options?.manual) {
        useOfflineLifecycleStore.setState({
          lastSyncAtMs: Date.now(),
          lastSyncError: null,
          authRetryHalted: false,
        });
      }
      return summaries;
    } catch (error) {
      consecutiveSyncFailures += 1;
      const backoff = Math.min(2_000 * 2 ** (consecutiveSyncFailures - 1), MAX_BACKOFF_MS);
      nextAllowedSyncAtMs = Date.now() + backoff;
      const msg = error instanceof Error ? error.message : 'Đồng bộ ngoại tuyến gặp lỗi tạm thời.';
      useOfflineLifecycleStore.setState({ lastSyncError: msg });
      return summaries;
    } finally {
      activeSyncCoordinatorPromise = null;
      useOfflineLifecycleStore.setState({ syncing: false });
    }
  })();

  activeSyncCoordinatorPromise = runPromise;
  return runPromise;
}

export async function handleConnectivityRestored(fetchImpl?: typeof fetch): Promise<void> {
  // MOB07-R04: Await auth revalidation BEFORE attempting sync so offline-resumed principals restore live JWT first.
  await authActions.resume();
  await triggerForegroundOfflineSync({ fetchImpl });
}

export async function handleAppForegroundResume(): Promise<void> {
  const online = await probeBackendConnectivity();
  if (online) {
    await authActions.resume();
    if (!useOfflineLifecycleStore.getState().authRetryHalted) {
      await triggerForegroundOfflineSync();
    }
  }
}
