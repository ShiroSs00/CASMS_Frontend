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

function cacheAad(scope: PassengerCacheScope, key: string): string {
  return `${NAMESPACE}|${scope.apiUrl}|${scope.ownerUserId.toLowerCase()}|${key}`;
}

function scopedKey(scope: PassengerCacheScope, logicalKey: string): string {
  return `${scope.apiUrl}|${scope.ownerUserId.toLowerCase()}|${logicalKey}`;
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
  const db = await getEncryptedSqliteDriver();
  const entryKey = scopedKey(scope, logicalKey);
  const row = await db.getFirstAsync<SqliteRow>(
    'SELECT * FROM kv_encrypted WHERE namespace = ? AND entry_key = ?',
    [NAMESPACE, entryKey],
  );
  if (!row) return null;
  if (row.api_url !== scope.apiUrl || String(row.principal_id) !== scope.ownerUserId.toLowerCase()) {
    return null;
  }
  if (typeof row.expires_at_ms === 'number' && row.expires_at_ms <= nowMs) {
    return null;
  }
  const decoded = await decryptVaultJson<{ data: T; cachedAtMs: number }>(
    String(row.ciphertext_b64),
    cacheAad(scope, entryKey),
  );
  const isStale = nowMs - decoded.cachedAtMs > STALE_THRESHOLD_MS;
  return {
    data: decoded.data,
    cachedAtMs: decoded.cachedAtMs,
    cachedAtIso: new Date(decoded.cachedAtMs).toISOString(),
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

export async function clearPassengerOfflineCache(scope: PassengerCacheScope): Promise<void> {
  const db = await getEncryptedSqliteDriver();
  await runSerializedDbTransaction(db, async tx => {
    await tx.runAsync(
      'DELETE FROM kv_encrypted WHERE namespace = ? AND api_url = ? AND principal_id = ?',
      [NAMESPACE, scope.apiUrl, scope.ownerUserId.toLowerCase()],
    );
  });
}
