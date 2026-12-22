import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { ApiError, getApiUrl } from '@/lib/api';

const DEVICE_STORAGE_KEY = 'ocevie.pos.device.v1';
const DEVICE_INVALIDATED_MARKER_KEY = 'ocevie.pos.device.invalidated.v1';
const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type PosDeviceCredential = {
  apiUrl: string;
  credentialId: string;
  deviceId: string;
  shipId: string;
  deviceToken: string;
  expiresAt: string;
  expiresAtMs: number;
  status: 'ACTIVE';
  cruiseId: string | null;
  pairedAt: number;
  generation: number;
};

export type PosDeviceStatus = 'restoring' | 'unpaired' | 'paired' | 'expired';

export type DevicePersistenceNotice = {
  level: 'info' | 'warning';
  message: string;
  retryAvailable: boolean;
};

export type PosDeviceStoreState = {
  status: PosDeviceStatus;
  credential: PosDeviceCredential | null;
  lastError: string | null;
  persistenceNotice: DevicePersistenceNotice | null;
};

export type DeviceUnpairResult = {
  localCleared: boolean;
  credentialDeleted: boolean;
  markerWritten: boolean;
  timedOut: boolean;
  serverRevocation: 'not-requested';
};

export const usePosDeviceStore = create<PosDeviceStoreState>(() => ({
  status: 'unpaired',
  credential: null,
  lastError: null,
  persistenceNotice: null,
}));

type DeviceCleanup = () => void;
const deviceCleanups = new Set<DeviceCleanup>();

export function registerPosDeviceCleanup(fn: DeviceCleanup): () => void {
  deviceCleanups.add(fn);
  return () => {
    deviceCleanups.delete(fn);
  };
}

function runDeviceCleanups() {
  for (const fn of deviceCleanups) {
    try {
      fn();
    } catch {
      // Best-effort cleanup of in-memory device caches
    }
  }
}

let storageQueue: Promise<unknown> = Promise.resolve();
/**
 * FIX-01 (B01/B02): Separate credential authority mutations (`authorityGeneration`) from
 * read-only `restore()` calls (`restoreSeq`) so `restore()` can NEVER supersede or cancel
 * a queued `unpairLocal()` or `markExpired()` invalidation write.
 */
let authorityGeneration = 0;
let restoreSeq = 0;
let storageTimeoutMs = 4_000;

/**
 * FIX-R01: Same-process fail-closed barrier for backends whose device credential was
 * unpaired or marked expired/revoked when persistent storage cleanup failed or is pending.
 */
const invalidatedDeviceBackends = new Set<string>();

export function setDeviceStorageTimeoutForTests(ms: number) {
  storageTimeoutMs = Math.max(20, ms);
}

/**
 * Native storage operations remain strictly serialized. Caller UI deadlines NEVER
 * advance this queue early, preventing out-of-order overwrites.
 */
function enqueueDeviceStorage<T>(task: () => Promise<T>): Promise<T> {
  const next = storageQueue.then(task, task);
  storageQueue = next.then(() => undefined, () => undefined);
  return next;
}

function withUiDeadline<T>(promise: Promise<T>, timeoutMs: number): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  return new Promise(resolve => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve({ timedOut: true });
      }
    }, timeoutMs);
    promise.then(
      value => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve({ timedOut: false, value });
        }
      },
      () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve({ timedOut: true });
        }
      },
    );
  });
}

function secureWriteOptions(): SecureStore.SecureStoreOptions | undefined {
  if (Platform.OS === 'ios') {
    return { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
  }
  return undefined;
}

function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_PATTERN.test(v.trim());
}

export function validateDeviceCredential(
  raw: unknown,
  expectedApiUrl: string,
  nowMs = Date.now(),
  assignedGeneration?: number,
): PosDeviceCredential {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('Dữ liệu thông tin xác thực thiết bị POS không hợp lệ.', 400, 'INVALID_DEVICE_CREDENTIAL');
  }
  const rec = raw as Record<string, unknown>;
  const apiUrl = typeof rec.apiUrl === 'string' ? rec.apiUrl.trim() : expectedApiUrl;
  if (apiUrl !== expectedApiUrl) {
    throw new ApiError('Thông tin thiết bị POS thuộc môi trường máy chủ khác.', 403, 'DEVICE_ENV_MISMATCH');
  }
  if (!isUuid(rec.credentialId) || !isUuid(rec.deviceId) || !isUuid(rec.shipId)) {
    throw new ApiError('Định danh thiết bị POS (credentialId/deviceId/shipId) không hợp lệ.', 400, 'INVALID_DEVICE_CREDENTIAL');
  }
  const token = typeof rec.deviceToken === 'string' ? rec.deviceToken.trim() : '';
  if (!token || /\s/.test(token) || token.length > 1024) {
    throw new ApiError('Mã xác thực thiết bị POS không hợp lệ.', 400, 'INVALID_DEVICE_TOKEN');
  }
  const expiresAt = typeof rec.expiresAt === 'string' ? rec.expiresAt.trim() : '';
  const expiresAtMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresAtMs)) {
    throw new ApiError('Thời hạn xác thực thiết bị POS không hợp lệ.', 400, 'INVALID_DEVICE_EXPIRY');
  }
  if (expiresAtMs <= nowMs) {
    throw new ApiError('Thông tin xác thực thiết bị POS đã hết hạn.', 401, 'DEVICE_CREDENTIAL_EXPIRED');
  }
  const status = typeof rec.status === 'string' ? rec.status.trim().toUpperCase() : '';
  if (status !== 'ACTIVE') {
    throw new ApiError('Thông tin xác thực thiết bị POS không còn ở trạng thái hoạt động.', 401, 'DEVICE_CREDENTIAL_INACTIVE');
  }
  const cruiseId = rec.cruiseId === null || rec.cruiseId === undefined || rec.cruiseId === ''
    ? null
    : isUuid(rec.cruiseId)
      ? rec.cruiseId.trim()
      : null;
  if (rec.cruiseId !== null && rec.cruiseId !== undefined && rec.cruiseId !== '' && !cruiseId) {
    throw new ApiError('Mã chuyến đi gắn với thiết bị POS không hợp lệ.', 400, 'INVALID_CRUISE_ID');
  }
  const pairedAt = typeof rec.pairedAt === 'number' && Number.isFinite(rec.pairedAt) ? rec.pairedAt : nowMs;
  const generation = typeof assignedGeneration === 'number'
    ? assignedGeneration
    : typeof rec.generation === 'number' && Number.isFinite(rec.generation)
      ? rec.generation
      : 1;
  return {
    apiUrl,
    credentialId: rec.credentialId.trim(),
    deviceId: rec.deviceId.trim(),
    shipId: rec.shipId.trim(),
    deviceToken: token,
    expiresAt,
    expiresAtMs,
    status: 'ACTIVE',
    cruiseId,
    pairedAt,
    generation,
  };
}

/**
 * Mobile-local v1 transfer payload parser (NOT a Backend API contract).
 * Rejects arbitrary API origins: if `apiUrl` is embedded, it MUST match current `getApiUrl()`.
 */
export function parseDeviceBootstrapPayload(rawText: string, expectedApiUrl = getApiUrl()): PosDeviceCredential {
  if (typeof rawText !== 'string' || rawText.length === 0 || rawText.length > 4096) {
    throw new ApiError('Dữ liệu cấu hình thiết bị POS không hợp lệ hoặc quá dài.', 400, 'INVALID_BOOTSTRAP_PAYLOAD');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new ApiError('Không thể đọc dữ liệu cấu hình thiết bị POS (JSON không hợp lệ).', 400, 'INVALID_BOOTSTRAP_PAYLOAD');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ApiError('Cấu trúc dữ liệu cấu hình thiết bị POS không hợp lệ.', 400, 'INVALID_BOOTSTRAP_PAYLOAD');
  }
  const rec = parsed as Record<string, unknown>;
  if (rec.formatVersion !== undefined && rec.formatVersion !== 1) {
    throw new ApiError('Phiên bản định dạng cấu hình thiết bị POS không được hỗ trợ.', 400, 'UNSUPPORTED_BOOTSTRAP_VERSION');
  }
  return validateDeviceCredential(
    { ...rec, apiUrl: rec.apiUrl ?? expectedApiUrl, status: rec.status ?? 'ACTIVE' },
    expectedApiUrl,
  );
}

async function persistDeviceInvalidation(
  backend: string,
  expectedAuthGen: number,
  reason: 'unpair' | 'expired',
): Promise<{ credentialDeleted: boolean; markerWritten: boolean; timedOut: boolean }> {
  const op = enqueueDeviceStorage(async () => {
    if (authorityGeneration !== expectedAuthGen) {
      return { credentialDeleted: false, markerWritten: false };
    }
    let markerWritten = false;
    let credentialDeleted = false;
    try {
      await SecureStore.setItemAsync(
        DEVICE_INVALIDATED_MARKER_KEY,
        JSON.stringify({ apiUrl: backend, reason, at: Date.now() }),
        secureWriteOptions(),
      );
      markerWritten = true;
    } catch {
      markerWritten = false;
    }
    try {
      await SecureStore.deleteItemAsync(DEVICE_STORAGE_KEY);
      credentialDeleted = true;
    } catch {
      credentialDeleted = false;
    }
    return { credentialDeleted, markerWritten };
  });

  const settled = await withUiDeadline(op, storageTimeoutMs);
  if (settled.timedOut) {
    return { credentialDeleted: false, markerWritten: false, timedOut: true };
  }
  return { ...settled.value, timedOut: false };
}

function buildPersistenceNotice(res: { credentialDeleted: boolean; markerWritten: boolean; timedOut: boolean }): DevicePersistenceNotice {
  if (!res.timedOut && res.credentialDeleted) {
    return {
      level: 'info',
      message: 'Đã hủy ghép nối thiết bị POS cục bộ. Lưu ý: thao tác này không thu hồi khóa trên máy chủ.',
      retryAvailable: false,
    };
  }
  if (!res.timedOut && res.markerWritten) {
    return {
      level: 'warning',
      message: 'Chưa xóa được khóa gốc trên bộ nhớ thiết bị, nhưng đã ghi dấu vô hiệu hóa để ngăn tự khôi phục. Bạn có thể thử xóa lại.',
      retryAvailable: true,
    };
  }
  return {
    level: 'warning',
    message: 'Đã thu hồi trạng thái POS trong phiên hiện tại, nhưng bộ nhớ bảo mật thiết bị gặp lỗi/quá thời gian nên chưa đảm bảo qua lần khởi động lại. Vui lòng thử xóa lại.',
    retryAvailable: true,
  };
}

export const posDeviceActions = {
  async restore(): Promise<void> {
    const myRestoreSeq = ++restoreSeq;
    const expectedApiUrl = getApiUrl();
    const observedAuthGen = authorityGeneration;

    usePosDeviceStore.setState(prev => (prev.status === 'paired' ? prev : { ...prev, status: 'restoring', lastError: null }));
    try {
      const readOp = enqueueDeviceStorage(async () => {
        if (invalidatedDeviceBackends.has(expectedApiUrl)) {
          return { blockedByBarrier: true as const, blockedByMarker: false as const, reason: 'unpair', storedRaw: null };
        }
        const markerRaw = await SecureStore.getItemAsync(DEVICE_INVALIDATED_MARKER_KEY);
        if (markerRaw) {
          try {
            const marker = JSON.parse(markerRaw) as { apiUrl?: string; reason?: string };
            if (!marker.apiUrl || marker.apiUrl === expectedApiUrl) {
              return { blockedByBarrier: false as const, blockedByMarker: true as const, reason: marker.reason ?? 'unpair', storedRaw: null };
            }
          } catch {
            return { blockedByBarrier: false as const, blockedByMarker: true as const, reason: 'unpair', storedRaw: null };
          }
        }
        const storedRaw = await SecureStore.getItemAsync(DEVICE_STORAGE_KEY);
        return { blockedByBarrier: false as const, blockedByMarker: false as const, reason: null, storedRaw };
      });

      const settled = await withUiDeadline(readOp, storageTimeoutMs);
      if (myRestoreSeq !== restoreSeq || authorityGeneration !== observedAuthGen || getApiUrl() !== expectedApiUrl) return;
      if (settled.timedOut) {
        usePosDeviceStore.setState({
          status: 'unpaired',
          credential: null,
          lastError: 'Bộ nhớ bảo mật thiết bị phản hồi quá thời gian. Vui lòng thử lại.',
        });
        return;
      }

      if (settled.value.blockedByBarrier || invalidatedDeviceBackends.has(expectedApiUrl)) {
        usePosDeviceStore.setState({ status: 'unpaired', credential: null });
        return;
      }

      if (settled.value.blockedByMarker) {
        usePosDeviceStore.setState({
          status: settled.value.reason === 'expired' ? 'expired' : 'unpaired',
          credential: null,
          lastError: settled.value.reason === 'expired' ? 'Khóa thiết bị POS trước đó đã hết hạn hoặc bị vô hiệu hóa.' : null,
        });
        return;
      }

      if (!settled.value.storedRaw) {
        usePosDeviceStore.setState({ status: 'unpaired', credential: null, lastError: null });
        return;
      }

      const parsed = JSON.parse(settled.value.storedRaw) as unknown;
      const validated = validateDeviceCredential(parsed, expectedApiUrl, Date.now(), observedAuthGen || 1);
      if (myRestoreSeq !== restoreSeq || authorityGeneration !== observedAuthGen || getApiUrl() !== expectedApiUrl) return;
      usePosDeviceStore.setState({ status: 'paired', credential: validated, lastError: null, persistenceNotice: null });
    } catch (error) {
      if (myRestoreSeq !== restoreSeq || authorityGeneration !== observedAuthGen) return;
      runDeviceCleanups();
      if (error instanceof ApiError && error.code === 'DEVICE_CREDENTIAL_EXPIRED') {
        usePosDeviceStore.setState({ status: 'expired', credential: null, lastError: error.message });
      } else {
        usePosDeviceStore.setState({ status: 'unpaired', credential: null, lastError: null });
      }
    }
  },

  async pair(
    input: Omit<PosDeviceCredential, 'apiUrl' | 'expiresAtMs' | 'pairedAt' | 'generation'> & { apiUrl?: string },
  ): Promise<PosDeviceCredential> {
    const gen = ++authorityGeneration;
    const expectedApiUrl = getApiUrl();
    const now = Date.now();
    const validated = validateDeviceCredential(
      { ...input, apiUrl: input.apiUrl ?? expectedApiUrl, pairedAt: now },
      expectedApiUrl,
      now,
      gen,
    );
    // Clear old authority before writing new device credential.
    runDeviceCleanups();
    usePosDeviceStore.setState({ status: 'restoring', credential: null, lastError: null, persistenceNotice: null });

    const writeOp = enqueueDeviceStorage(async () => {
      if (authorityGeneration !== gen || getApiUrl() !== expectedApiUrl) {
        throw new ApiError('Trạng thái thiết bị đã thay đổi trước khi lưu khóa.', 409, 'DEVICE_PAIR_CONFLICT');
      }
      await SecureStore.setItemAsync(DEVICE_STORAGE_KEY, JSON.stringify(validated), secureWriteOptions());
      try {
        await SecureStore.deleteItemAsync(DEVICE_INVALIDATED_MARKER_KEY);
      } catch {
        // Non-fatal if marker did not exist.
      }
      return true;
    });

    const settled = await withUiDeadline(writeOp, storageTimeoutMs);
    if (settled.timedOut) {
      // C04: A timed-out pairing write MUST NOT be silently published by a later restore().
      // Immediately advance authorityGeneration, set in-process barrier, and enqueue persistent invalidation
      // behind the delayed write so it is cleanly neutralized once native storage settles.
      const timeoutGen = ++authorityGeneration;
      invalidatedDeviceBackends.add(expectedApiUrl);
      usePosDeviceStore.setState({
        status: 'unpaired',
        credential: null,
        lastError: 'Lưu khóa thiết bị POS quá thời gian phản hồi. Vui lòng thử ghép nối lại.',
        persistenceNotice: {
          level: 'warning',
          message: 'Thao tác lưu khóa POS trước đó đã quá thời gian chờ và đã bị hủy bỏ để tránh tự động kích hoạt ngoài ý muốn.',
          retryAvailable: true,
        },
      });
      void persistDeviceInvalidation(expectedApiUrl, timeoutGen, 'unpair');
      throw new ApiError('Lưu khóa thiết bị POS quá thời gian phản hồi.', 504, 'DEVICE_STORAGE_TIMEOUT');
    }

    if (gen !== authorityGeneration || getApiUrl() !== expectedApiUrl) {
      throw new ApiError('Trạng thái thiết bị đã thay đổi trong lúc ghép nối.', 409, 'DEVICE_PAIR_CONFLICT');
    }
    invalidatedDeviceBackends.delete(expectedApiUrl);
    usePosDeviceStore.setState({ status: 'paired', credential: validated, lastError: null, persistenceNotice: null });
    return validated;
  },

  async setCruiseContext(cruiseId: string | null): Promise<void> {
    const current = usePosDeviceStore.getState();
    if (current.status !== 'paired' || !current.credential) {
      throw new ApiError('Thiết bị POS chưa được kích hoạt.', 401, 'DEVICE_UNPAIRED');
    }
    if (cruiseId !== null && !isUuid(cruiseId)) {
      throw new ApiError('Mã chuyến đi không hợp lệ.', 400, 'INVALID_CRUISE_ID');
    }
    const gen = ++authorityGeneration;
    const updated: PosDeviceCredential = {
      ...current.credential,
      cruiseId: cruiseId ? cruiseId.trim() : null,
      generation: gen,
    };
    const writeOp = enqueueDeviceStorage(async () => {
      if (authorityGeneration !== gen) return false;
      await SecureStore.setItemAsync(DEVICE_STORAGE_KEY, JSON.stringify(updated), secureWriteOptions());
      return true;
    });
    const settled = await withUiDeadline(writeOp, storageTimeoutMs);
    if (settled.timedOut) {
      throw new ApiError('Cập nhật ngữ cảnh chuyến đi cho thiết bị POS quá thời gian phản hồi.', 504, 'DEVICE_STORAGE_TIMEOUT');
    }
    if (gen !== authorityGeneration) return;
    runDeviceCleanups();
    usePosDeviceStore.setState({ status: 'paired', credential: updated, lastError: null });
  },

  /**
   * FIX-01 (B02): Marks device expired in memory AND persists invalidation using
   * `authorityGeneration` so an immediate `restore()` CANNOT cancel persistence.
   */
  markExpired(reason = 'Khóa thiết bị POS đã hết hạn. Vui lòng ghép nối lại.') {
    const backend = getApiUrl();
    const expGen = ++authorityGeneration;
    invalidatedDeviceBackends.add(backend);
    usePosDeviceStore.setState({ status: 'expired', credential: null, lastError: reason });
    void persistDeviceInvalidation(backend, expGen, 'expired').then(res => {
      const persisted = !res.timedOut && (res.credentialDeleted || res.markerWritten);
      if (persisted && authorityGeneration === expGen) {
        invalidatedDeviceBackends.delete(backend);
      }
    });
  },

  /**
   * FIX-01 (B01): Local unpair ONLY. Uses `authorityGeneration` so an immediate `restore()`
   * CANNOT cancel the queued marker write or credential deletion.
   */
  async unpairLocal(): Promise<DeviceUnpairResult> {
    const backend = getApiUrl();
    const unpairGen = ++authorityGeneration;
    invalidatedDeviceBackends.add(backend);
    runDeviceCleanups();
    usePosDeviceStore.setState({ status: 'unpaired', credential: null, lastError: null });

    const res = await persistDeviceInvalidation(backend, unpairGen, 'unpair');
    const persisted = !res.timedOut && (res.credentialDeleted || res.markerWritten);
    if (persisted && authorityGeneration === unpairGen) {
      invalidatedDeviceBackends.delete(backend);
    }
    if (authorityGeneration === unpairGen) {
      usePosDeviceStore.setState({ persistenceNotice: buildPersistenceNotice(res) });
    }
    return {
      localCleared: persisted,
      credentialDeleted: res.credentialDeleted,
      markerWritten: res.markerWritten,
      timedOut: res.timedOut,
      serverRevocation: 'not-requested',
    };
  },

  async retryUnpairPersistence(): Promise<DeviceUnpairResult> {
    const current = usePosDeviceStore.getState();
    if (current.status === 'paired' && current.credential) {
      return {
        localCleared: false,
        credentialDeleted: false,
        markerWritten: false,
        timedOut: false,
        serverRevocation: 'not-requested',
      };
    }
    const backend = getApiUrl();
    const retryGen = ++authorityGeneration;
    invalidatedDeviceBackends.add(backend);
    const res = await persistDeviceInvalidation(backend, retryGen, 'unpair');
    const persisted = !res.timedOut && (res.credentialDeleted || res.markerWritten);
    if (persisted && authorityGeneration === retryGen) {
      invalidatedDeviceBackends.delete(backend);
    }
    if (authorityGeneration === retryGen) {
      usePosDeviceStore.setState({ persistenceNotice: buildPersistenceNotice(res) });
    }
    return {
      localCleared: persisted,
      credentialDeleted: res.credentialDeleted,
      markerWritten: res.markerWritten,
      timedOut: res.timedOut,
      serverRevocation: 'not-requested',
    };
  },
};
