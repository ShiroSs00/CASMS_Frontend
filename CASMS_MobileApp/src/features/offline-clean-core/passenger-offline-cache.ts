import { ApiError } from '@/lib/api';

import { decryptVaultJson, encryptVaultJson } from './crypto-vault';
import { getEncryptedSqliteDriver, runSerializedDbTransaction, type SqliteRow } from './encrypted-sqlite-store';

const NAMESPACE = 'passenger_read_cache_v1';
const STALE_THRESHOLD_MS = 30 * 60 * 1000;

export type PassengerCacheScope = {
  apiUrl: string;
  ownerUserId: string;
};

export type CachedPassengerRecord<T> = {
  data: T;
  cachedAtMs: number;
  cachedAtIso: string;
  isStale: boolean;
  staleNotice: string;
};

export type OfflinePassengerQrCacheEntry = {
  bookingId: string;
  cruiseId: string;
  bookingPassengerId: string;
  qrToken: string;
  expiresAt: string;
  expiresAtMs: number;
  status: 'ACTIVE';
};

export type OfflineSnapshotHealth =
  | 'COMPLETE'
  | 'PARTIAL_TRIPS_ONLY'
  | 'PARTIAL_HOME_ONLY'
  | 'MISSING'
  | 'EXPIRED'
  | 'CORRUPTED'
  | 'WRITE_FAILED'
  | 'STORAGE_UNAVAILABLE';

export type PassengerCacheWriteDiagnostic = {
  kind: 'WRITE_FAILED' | 'STORAGE_UNAVAILABLE';
  code: string;
  logicalKey: string;
  recordedAtMs: number;
};

const lastWriteDiagnostics = new Map<string, PassengerCacheWriteDiagnostic>();

function scopeDiagKey(scope: PassengerCacheScope): string {
  return `${scope.apiUrl}|${scope.ownerUserId.toLowerCase()}`;
}

function classifyCacheStorageError(error: unknown): { kind: 'WRITE_FAILED' | 'STORAGE_UNAVAILABLE'; code: string } {
  const code = error instanceof ApiError ? (error.code ?? 'CACHE_WRITE_ERROR') : 'CACHE_WRITE_ERROR';
  if (
    code === 'STORAGE_UNAVAILABLE'
    || code === 'STORAGE_CORRUPT'
    || code === 'STORAGE_FULL'
    || code === 'STORAGE_MIGRATION_FAILED'
    || code === 'MISSING_ENCRYPTION_KEY'
    || code === 'CSPRNG_UNAVAILABLE'
  ) {
    return { kind: 'STORAGE_UNAVAILABLE', code };
  }
  return { kind: 'WRITE_FAILED', code };
}

export function recordPassengerCacheWriteSuccess(scope: PassengerCacheScope, logicalKey: string): void {
  const key = scopeDiagKey(scope);
  const existing = lastWriteDiagnostics.get(key);
  if (existing && (existing.logicalKey === logicalKey || logicalKey === 'home' || logicalKey === 'trips')) {
    lastWriteDiagnostics.delete(key);
  }
}

export function recordPassengerCacheWriteFailure(
  scope: PassengerCacheScope,
  logicalKey: string,
  error: unknown,
): PassengerCacheWriteDiagnostic {
  const classified = classifyCacheStorageError(error);
  const diag: PassengerCacheWriteDiagnostic = {
    kind: classified.kind,
    code: classified.code,
    logicalKey,
    recordedAtMs: Date.now(),
  };
  lastWriteDiagnostics.set(scopeDiagKey(scope), diag);
  console.warn(`[offline-cache] Failed to persist ${logicalKey} (${classified.kind}:${classified.code})`);
  return diag;
}

export function getPassengerCacheWriteFailure(scope: PassengerCacheScope): PassengerCacheWriteDiagnostic | null {
  return lastWriteDiagnostics.get(scopeDiagKey(scope)) ?? null;
}

export function __clearPassengerCacheDiagnosticsForTest(): void {
  lastWriteDiagnostics.clear();
}

export type OfflineSnapshotInspection = {
  status: OfflineSnapshotHealth;
  tripsReady: boolean;
  homeReady: boolean;
  cachedAtMs: number | null;
  tripCount: number;
  reason: string;
};

type EntryReadOutcome<T> =
  | { state: 'VALID'; data: T; cachedAtMs: number }
  | { state: 'MISSING' }
  | { state: 'EXPIRED' }
  | { state: 'CORRUPTED'; reason: string }
  | { state: 'STORAGE_UNAVAILABLE'; reason: string };

function cacheAad(scope: PassengerCacheScope, key: string): string {
  return `${NAMESPACE}|${scope.apiUrl}|${scope.ownerUserId.toLowerCase()}|${key}`;
}

function scopedKey(scope: PassengerCacheScope, logicalKey: string): string {
  return `${scope.apiUrl}|${scope.ownerUserId.toLowerCase()}|${logicalKey}`;
}

function isValidCachedTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isValidTripsPayload(data: unknown): data is { bookingId: string; cruiseId: string }[] {
  if (!Array.isArray(data)) return false;
  return data.every(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const rec = item as Record<string, unknown>;
    return (
      typeof rec.bookingId === 'string' && rec.bookingId.trim().length > 0
      && typeof rec.cruiseId === 'string' && rec.cruiseId.trim().length > 0
    );
  });
}

function isValidHomePayload(data: unknown): data is Record<string, unknown> {
  return Boolean(data && typeof data === 'object' && !Array.isArray(data));
}

/**
 * Shared validated encrypted cache reader enforcing:
 * - exact api_url and principal_id match
 * - expiration check (expires_at_ms)
 * - authenticated decryption + AAD verification
 * - finite valid cachedAtMs
 * - optional payload structure validation
 */
async function readValidatedEntry<T>(
  scope: PassengerCacheScope,
  logicalKey: string,
  nowMs: number,
  validateData?: (data: unknown) => data is T,
): Promise<EntryReadOutcome<T>> {
  let db;
  try {
    db = await getEncryptedSqliteDriver();
  } catch {
    return {
      state: 'STORAGE_UNAVAILABLE',
      reason: 'Bộ nhớ lưu tạm mã hóa trên thiết bị hiện không khả dụng.',
    };
  }
  const entryKey = scopedKey(scope, logicalKey);
  let row: SqliteRow | null;
  try {
    row = await db.getFirstAsync<SqliteRow>(
      'SELECT * FROM kv_encrypted WHERE namespace = ? AND entry_key = ?',
      [NAMESPACE, entryKey],
    );
  } catch {
    return {
      state: 'STORAGE_UNAVAILABLE',
      reason: 'Không thể đọc bộ nhớ lưu tạm mã hóa trên thiết bị.',
    };
  }
  if (!row) return { state: 'MISSING' };
  if (row.api_url !== scope.apiUrl || String(row.principal_id) !== scope.ownerUserId.toLowerCase()) {
    return { state: 'CORRUPTED', reason: 'Dữ liệu lưu tạm ngoại tuyến không khớp tài khoản hoặc môi trường máy chủ.' };
  }
  if (typeof row.expires_at_ms === 'number' && row.expires_at_ms <= nowMs) {
    return { state: 'EXPIRED' };
  }
  try {
    const decoded = await decryptVaultJson<{ data: unknown; cachedAtMs: unknown }>(
      String(row.ciphertext_b64),
      cacheAad(scope, entryKey),
    );
    if (!decoded || typeof decoded !== 'object' || !isValidCachedTimestamp(decoded.cachedAtMs)) {
      return { state: 'CORRUPTED', reason: 'Dữ liệu lưu tạm ngoại tuyến có mốc thời gian không hợp lệ.' };
    }
    if (validateData && !validateData(decoded.data)) {
      return { state: 'CORRUPTED', reason: 'Cấu trúc dữ liệu lưu tạm ngoại tuyến không hợp lệ.' };
    }
    return { state: 'VALID', data: decoded.data as T, cachedAtMs: decoded.cachedAtMs };
  } catch {
    return { state: 'CORRUPTED', reason: 'Không thể giải mã dữ liệu ngoại tuyến (bản lưu tạm bị hỏng).' };
  }
}

/**
 * G1.3: Persists encrypted passenger voyage read-cache data in SQLite (NEVER plaintext AsyncStorage).
 */
export async function saveEncryptedPassengerCache<T>(
  scope: PassengerCacheScope,
  logicalKey: string,
  data: T,
  expiresAtMs: number | null = null,
): Promise<void> {
  const db = await getEncryptedSqliteDriver();
  const nowMs = Date.now();
  const entryKey = scopedKey(scope, logicalKey);
  const cipher = await encryptVaultJson({ data, cachedAtMs: nowMs }, cacheAad(scope, entryKey));
  await runSerializedDbTransaction(db, async tx => {
    await tx.runAsync(
      `INSERT OR REPLACE INTO kv_encrypted (
        namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [NAMESPACE, entryKey, scope.apiUrl, scope.ownerUserId.toLowerCase(), nowMs, expiresAtMs, cipher],
    );
  });
}

export async function loadEncryptedPassengerCache<T>(
  scope: PassengerCacheScope,
  logicalKey: string,
  nowMs = Date.now(),
): Promise<CachedPassengerRecord<T> | null> {
  const outcome = await readValidatedEntry<T>(scope, logicalKey, nowMs);
  if (outcome.state !== 'VALID') return null;
  const isStale = nowMs - outcome.cachedAtMs > STALE_THRESHOLD_MS;
  return {
    data: outcome.data,
    cachedAtMs: outcome.cachedAtMs,
    cachedAtIso: new Date(outcome.cachedAtMs).toISOString(),
    isStale,
    staleNotice: 'Dữ liệu lưu tạm ngoại tuyến — trạng thái quyền lợi và lịch trình có thể chưa phản ánh cập nhật mới nhất từ máy chủ.',
  };
}

/**
 * G1.3: Offline QR display policy — NEVER returns expired, revoked, or uncertain credentials;
 * always attaches explicit disclaimer that offline display does not guarantee server acceptance.
 */
export async function saveOfflinePassengerQrCache(
  scope: PassengerCacheScope,
  entry: OfflinePassengerQrCacheEntry,
  options: { isUncertain?: boolean; isRevoked?: boolean; nowMs?: number } = {},
): Promise<void> {
  const now = options.nowMs ?? Date.now();
  if (options.isUncertain || options.isRevoked || entry.status !== 'ACTIVE' || entry.expiresAtMs <= now) {
    throw new ApiError('Không được lưu mã QR đã hết hạn, bị thu hồi hoặc chưa xác minh để hiển thị ngoại tuyến.', 400, 'QR_NOT_CACHEABLE');
  }
  await saveEncryptedPassengerCache(scope, `qr:${entry.bookingId}:${entry.bookingPassengerId}`, entry, entry.expiresAtMs);
}

export async function loadOfflinePassengerQrCache(
  scope: PassengerCacheScope,
  bookingId: string,
  bookingPassengerId: string,
  nowMs = Date.now(),
): Promise<{ entry: OfflinePassengerQrCacheEntry; disclaimer: string } | null> {
  const cached = await loadEncryptedPassengerCache<OfflinePassengerQrCacheEntry>(
    scope,
    `qr:${bookingId}:${bookingPassengerId}`,
    nowMs,
  );
  if (!cached) return null;
  if (cached.data.status !== 'ACTIVE' || cached.data.expiresAtMs <= nowMs) {
    return null;
  }
  return {
    entry: cached.data,
    disclaimer: 'Mã QR đang hiển thị từ bộ nhớ mã hóa ngoại tuyến. Việc hiển thị ngoại tuyến không đảm bảo máy chủ vẫn chấp nhận nếu mã đã bị thu hồi từ thiết bị khác.',
  };
}

/**
 * MOB09.2-R02 & R03: Accurately distinguishes complete, partial (trips-only / home-only),
 * missing, expired, and corrupted passenger offline cache data with full metadata/AAD/timestamp/shape validation.
 */
export async function inspectPassengerOfflineSnapshot(
  scope: PassengerCacheScope,
  nowMs = Date.now(),
): Promise<OfflineSnapshotInspection> {
  const trips = await readValidatedEntry(scope, 'trips', nowMs, isValidTripsPayload);
  const home = await readValidatedEntry(scope, 'home', nowMs, isValidHomePayload);

  if (trips.state === 'STORAGE_UNAVAILABLE') {
    return {
      status: 'STORAGE_UNAVAILABLE',
      tripsReady: false,
      homeReady: false,
      cachedAtMs: null,
      tripCount: 0,
      reason: trips.reason,
    };
  }
  if (home.state === 'STORAGE_UNAVAILABLE') {
    return {
      status: 'STORAGE_UNAVAILABLE',
      tripsReady: false,
      homeReady: false,
      cachedAtMs: null,
      tripCount: 0,
      reason: home.reason,
    };
  }
  if (trips.state === 'CORRUPTED') {
    return {
      status: 'CORRUPTED',
      tripsReady: false,
      homeReady: false,
      cachedAtMs: null,
      tripCount: 0,
      reason: trips.reason,
    };
  }
  if (home.state === 'CORRUPTED') {
    return {
      status: 'CORRUPTED',
      tripsReady: false,
      homeReady: false,
      cachedAtMs: null,
      tripCount: 0,
      reason: home.reason,
    };
  }

  if (trips.state === 'VALID' && home.state === 'VALID') {
    return {
      status: 'COMPLETE',
      tripsReady: true,
      homeReady: true,
      cachedAtMs: Math.max(trips.cachedAtMs, home.cachedAtMs),
      tripCount: trips.data.length,
      reason: trips.data.length > 0
        ? `Dữ liệu ngoại tuyến đầy đủ đã sẵn sàng (${trips.data.length} chuyến đi, chế độ chỉ đọc).`
        : 'Dữ liệu ngoại tuyến hợp lệ đã sẵn sàng (chưa có chuyến đi nào được gán).',
    };
  }

  if (trips.state === 'VALID') {
    return {
      status: 'PARTIAL_TRIPS_ONLY',
      tripsReady: true,
      homeReady: false,
      cachedAtMs: trips.cachedAtMs,
      tripCount: trips.data.length,
      reason: 'Có danh sách chuyến đi ngoại tuyến (chế độ chỉ đọc một phần; thiếu dữ liệu tổng quan).',
    };
  }

  if (home.state === 'VALID') {
    return {
      status: 'PARTIAL_HOME_ONLY',
      tripsReady: false,
      homeReady: true,
      cachedAtMs: home.cachedAtMs,
      tripCount: 0,
      reason: 'Chỉ có dữ liệu tổng quan ngoại tuyến; thiếu danh sách chuyến đi nên chưa thể mở không gian chuyến đi đầy đủ.',
    };
  }

  if (trips.state === 'EXPIRED' || home.state === 'EXPIRED') {
    return {
      status: 'EXPIRED',
      tripsReady: false,
      homeReady: false,
      cachedAtMs: null,
      tripCount: 0,
      reason: 'Bản lưu tạm ngoại tuyến đã hết hạn. Vui lòng kết nối mạng để tải lại dữ liệu.',
    };
  }

  const writeFailure = getPassengerCacheWriteFailure(scope);
  if (writeFailure) {
    return {
      status: writeFailure.kind,
      tripsReady: false,
      homeReady: false,
      cachedAtMs: null,
      tripCount: 0,
      reason: writeFailure.kind === 'STORAGE_UNAVAILABLE'
        ? `Bộ nhớ lưu tạm ngoại tuyến không khả dụng (${writeFailure.code}).`
        : `Không thể ghi dữ liệu ngoại tuyến trước đó (${writeFailure.code}). Vui lòng kết nối mạng để tải lại.`,
    };
  }

  return {
    status: 'MISSING',
    tripsReady: false,
    homeReady: false,
    cachedAtMs: null,
    tripCount: 0,
    reason: 'Chưa có dữ liệu chuyến đi được lưu ngoại tuyến cho tài khoản này. Vui lòng kết nối mạng để tải dữ liệu trước.',
  };
}

export async function clearPassengerOfflineCache(scope: PassengerCacheScope): Promise<void> {
  lastWriteDiagnostics.delete(scopeDiagKey(scope));
  const db = await getEncryptedSqliteDriver();
  await runSerializedDbTransaction(db, async tx => {
    await tx.runAsync(
      'DELETE FROM kv_encrypted WHERE namespace = ? AND api_url = ? AND principal_id = ?',
      [NAMESPACE, scope.apiUrl, scope.ownerUserId.toLowerCase()],
    );
  });
}

/**
 * Removes only expired passenger read-only cache rows (`expires_at_ms <= nowMs`).
 * Never touches valid passenger cache entries, offline auth grants, or operational journals.
 */
export async function pruneExpiredPassengerOfflineCache(nowMs = Date.now()): Promise<number> {
  const db = await getEncryptedSqliteDriver();
  let deleted = 0;
  await runSerializedDbTransaction(db, async tx => {
    const res = await tx.runAsync(
      'DELETE FROM kv_encrypted WHERE namespace = ? AND expires_at_ms IS NOT NULL AND expires_at_ms <= ?',
      [NAMESPACE, nowMs],
    );
    deleted = res.changes;
  });
  return deleted;
}
