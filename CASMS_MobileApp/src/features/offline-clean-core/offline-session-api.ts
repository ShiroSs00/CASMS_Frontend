import { ApiError, getApiUrl } from '@/lib/api';
import { isObject, isTrimmedUuid as isUuid } from '@/lib/validators';
import { useAuth } from '@/features/auth/session-store';
import type { HumanRole } from '@/features/auth/session-model';
import {
  captureLiveDeviceScope,
  isLiveDeviceScope,
  isUncertainMutationError,
  type DeviceScopeSnapshot,
} from '@/features/pos-clean-core/pos-device-api';
import { usePosDeviceStore } from '@/features/pos-clean-core/device-credential-store';

import { decryptVaultJson, encryptVaultJson } from './crypto-vault';
import { getEncryptedSqliteDriver, runSerializedDbTransaction, type SqliteRow } from './encrypted-sqlite-store';
import {
  validatePublicKeyView,
  verifyRawOperationalSnapshotResponse,
  type SnapshotPublicKeyView,
  type VerifiedOperationalSnapshot,
} from './offline-snapshot-verifier';

const SESSION_NS = 'offline_session_v2';
const PENDING_SESSION_NS = 'offline_pending_session_v1';
const PREP_MARKER_NS = 'offline_prep_marker_v1';
const KEYRING_NS = 'offline_keyring_v1';

export type OfflinePrepUncertaintyMarker = {
  state: 'UNKNOWN_CREATION_OUTCOME';
  apiUrl: string;
  mode: 'DEVICE' | 'HUMAN';
  principalId: string;
  cruiseId: string;
  startedAtMs: number;
  reason: string;
};

/**
 * MOB062-F03 + MOB07-R01: Strict trusted offline snapshot repository resolver.
 * - Rejects capture/sync if NO trusted persisted bundle exists in encrypted SQLite (zero empty-repo bypass!).
 * - Rejects any caller-modified payload even if metadata/checksum fields appear unchanged.
 * - Strictly binds apiUrl, principalType, principalId, sessionId, snapshotId, cruiseId, shipId, placement, and area.
 * - Returns the canonical persisted bundle from encrypted SQLite so callers can never smuggle forged payloads.
 */
export async function resolveCanonicalVerifiedBundle(
  bundle: PersistedOfflineSessionBundle,
): Promise<PersistedOfflineSessionBundle> {
  if (
    !bundle
    || !bundle.session
    || !bundle.snapshot
    || !bundle.snapshot.metadata
    || !bundle.snapshot.payload
    || !bundle.snapshot.metadata.serverSignature
    || !bundle.snapshot.metadata.payloadChecksum
    || bundle.snapshot.metadata.signatureAlgorithm !== 'Ed25519'
    || typeof bundle.snapshot.verifiedAtMs !== 'number'
    || bundle.snapshot.verifiedAtMs <= 0
    || bundle.snapshot.apiUrl !== bundle.apiUrl
    || bundle.snapshot.metadata.sessionId.toLowerCase() !== bundle.session.sessionId.toLowerCase()
    || bundle.snapshot.metadata.snapshotId.toLowerCase() !== bundle.session.snapshotId.toLowerCase()
    || bundle.snapshot.metadata.cruiseId.toLowerCase() !== bundle.session.cruiseId.toLowerCase()
    || bundle.snapshot.payload.cruiseId.toLowerCase() !== bundle.session.cruiseId.toLowerCase()
    || bundle.snapshot.payload.shipId.toLowerCase() !== bundle.snapshot.metadata.shipId.toLowerCase()
    || bundle.snapshot.metadata.actorType !== bundle.principalType
    || bundle.snapshot.payload.actorType !== bundle.principalType
  ) {
    throw new ApiError('Gói dữ liệu ngoại tuyến không hợp lệ hoặc chưa qua xác minh chữ ký.', 403, 'UNTRUSTED_OFFLINE_BUNDLE');
  }

  const retained = await listRetainedOfflineSessions(
    bundle.apiUrl,
    bundle.principalType,
    bundle.principalId,
    bundle.session.cruiseId,
  );
  // MOB07-R01: Empty repository MUST fail closed — never allow unpersisted caller objects!
  if (retained.length === 0) {
    throw new ApiError(
      'Không tìm thấy gói snapshot ngoại tuyến đã xác minh trong kho lưu trữ bảo mật.',
      403,
      'UNTRUSTED_OFFLINE_BUNDLE',
    );
  }

  const canonical = retained.find(
    b =>
      b.apiUrl === bundle.apiUrl
      && b.principalType === bundle.principalType
      && b.principalId.toLowerCase() === bundle.principalId.toLowerCase()
      && b.session.sessionId.toLowerCase() === bundle.session.sessionId.toLowerCase()
      && b.session.snapshotId.toLowerCase() === bundle.session.snapshotId.toLowerCase()
      && b.snapshot.metadata.snapshotId.toLowerCase() === bundle.snapshot.metadata.snapshotId.toLowerCase()
      && b.snapshot.metadata.payloadChecksum === bundle.snapshot.metadata.payloadChecksum
      && b.snapshot.metadata.serverSignature === bundle.snapshot.metadata.serverSignature
      && b.snapshot.metadata.shipId.toLowerCase() === bundle.snapshot.metadata.shipId.toLowerCase()
      && (b.snapshot.metadata.posPlacementId ?? null) === (bundle.snapshot.metadata.posPlacementId ?? null)
      && (b.snapshot.payload.shipAreaId ?? null) === (bundle.snapshot.payload.shipAreaId ?? null),
  );
  if (!canonical) {
    throw new ApiError(
      'Gói dữ liệu ngoại tuyến không khớp với phiên đã xác minh và lưu trữ an toàn.',
      403,
      'UNTRUSTED_OFFLINE_BUNDLE',
    );
  }

  // MOB07-R01: Detect any caller mutation of payload fields even when metadata/checksum were left intact!
  if (JSON.stringify(bundle.snapshot.payload) !== JSON.stringify(canonical.snapshot.payload)) {
    throw new ApiError(
      'Phát hiện nội dung snapshot bị thay đổi so với bản đã xác minh chữ ký.',
      403,
      'PAYLOAD_INTEGRITY_MISMATCH',
    );
  }

  return canonical;
}

/** @deprecated Alias kept for compatibility — delegates strictly to resolveCanonicalVerifiedBundle. */
export async function verifyBundleFromTrustedRepository(bundle: PersistedOfflineSessionBundle): Promise<void> {
  await resolveCanonicalVerifiedBundle(bundle);
}

const activePreparationLocks = new Set<string>();

/** Exact match: TripOpsDtos.OfflineSessionView */
export type OfflineSessionView = {
  sessionId: string;
  actorType: 'DEVICE' | 'HUMAN';
  cruiseId: string;
  sessionToken: string;
  snapshotVersion: number;
  expiresAt: string;
  status: string;
  snapshotId: string;
  captureValidFrom: string;
  captureValidUntil: string;
  uploadValidUntil: string;
};

export type PersistedOfflineSessionBundle = {
  apiUrl: string;
  principalType: 'DEVICE' | 'HUMAN';
  principalId: string;
  session: OfflineSessionView;
  snapshot: VerifiedOperationalSnapshot;
};

/**
 * G2.1: Approved Mobile human offline-session roles (explicitly excludes STAFF_MANAGER).
 */
export function canCreateHumanOfflineSession(role: HumanRole | null | undefined): boolean {
  return role === 'OPERATIONS_MANAGER' || role === 'ACTIVITY_SERVICE_MANAGER';
}

export function validateOfflineSessionResponse(
  raw: unknown,
  expectedCruiseId: string,
  expectedActorType: 'DEVICE' | 'HUMAN',
): OfflineSessionView {
  if (
    !isObject(raw)
    || !isUuid(raw.sessionId)
    || raw.actorType !== expectedActorType
    || !isUuid(raw.cruiseId) || raw.cruiseId.toLowerCase() !== expectedCruiseId.toLowerCase()
    || typeof raw.sessionToken !== 'string' || !raw.sessionToken.trim() || /\s/.test(raw.sessionToken)
    || typeof raw.snapshotVersion !== 'number' || !Number.isInteger(raw.snapshotVersion) || raw.snapshotVersion < 1
    || typeof raw.expiresAt !== 'string' || !Number.isFinite(Date.parse(raw.expiresAt))
    || typeof raw.status !== 'string' || raw.status.trim().toUpperCase() !== 'ACTIVE'
    || !isUuid(raw.snapshotId)
    || typeof raw.captureValidFrom !== 'string' || !Number.isFinite(Date.parse(raw.captureValidFrom))
    || typeof raw.captureValidUntil !== 'string' || !Number.isFinite(Date.parse(raw.captureValidUntil))
    || typeof raw.uploadValidUntil !== 'string' || !Number.isFinite(Date.parse(raw.uploadValidUntil))
  ) {
    throw new ApiError('Phản hồi khởi tạo phiên ngoại tuyến không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  }
  return {
    sessionId: raw.sessionId,
    actorType: expectedActorType,
    cruiseId: raw.cruiseId,
    sessionToken: raw.sessionToken.trim(),
    snapshotVersion: raw.snapshotVersion,
    expiresAt: raw.expiresAt,
    status: raw.status,
    snapshotId: raw.snapshotId,
    captureValidFrom: raw.captureValidFrom,
    captureValidUntil: raw.captureValidUntil,
    uploadValidUntil: raw.uploadValidUntil,
  };
}

type CapturedAuthContext =
  | {
      mode: 'DEVICE';
      apiUrl: string;
      principalId: string;
      shipId: string;
      deviceScope: DeviceScopeSnapshot;
      headers: Record<string, string>;
    }
  | {
      mode: 'HUMAN';
      apiUrl: string;
      principalId: string;
      signedInAt: number;
      role: HumanRole;
      headers: Record<string, string>;
    };

function captureImmutableAuthContext(mode: 'DEVICE' | 'HUMAN'): CapturedAuthContext {
  if (mode === 'DEVICE') {
    const scope = captureLiveDeviceScope();
    const cred = usePosDeviceStore.getState().credential!;
    return {
      mode: 'DEVICE',
      apiUrl: scope.apiUrl,
      principalId: scope.deviceId,
      shipId: scope.shipId,
      deviceScope: scope,
      headers: {
        'X-Pos-Device-Token': cred.deviceToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    };
  }
  const auth = useAuth.getState();
  if (auth.status !== 'authenticated' || !auth.session || auth.session.expiresAt <= Date.now()) {
    throw new ApiError('Phiên đăng nhập vận hành đã hết hạn hoặc không hợp lệ.', 401, 'UNAUTHORIZED');
  }
  if (!canCreateHumanOfflineSession(auth.session.user.role)) {
    throw new ApiError('Vai trò hiện tại không được phép tạo phiên ngoại tuyến.', 403, 'FORBIDDEN');
  }
  return {
    mode: 'HUMAN',
    apiUrl: getApiUrl(),
    principalId: auth.session.user.id,
    signedInAt: auth.session.signedInAt,
    role: auth.session.user.role,
    headers: {
      Authorization: `Bearer ${auth.session.accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  };
}

function assertImmutableAuthStillLive(ctx: CapturedAuthContext): void {
  if (getApiUrl() !== ctx.apiUrl) {
    throw new ApiError('Môi trường máy chủ đã thay đổi trong lúc chuẩn bị ngoại tuyến.', 401, 'ORIGIN_CHANGED');
  }
  if (ctx.mode === 'DEVICE') {
    if (!isLiveDeviceScope(ctx.deviceScope)) {
      throw new ApiError('Ngữ cảnh thiết bị POS đã thay đổi hoặc hết hạn trong lúc chuẩn bị ngoại tuyến.', 401, 'DEVICE_SCOPE_CHANGED');
    }
    return;
  }
  const live = useAuth.getState();
  if (
    live.status !== 'authenticated'
    || !live.session
    || live.session.expiresAt <= Date.now()
    || live.session.user.id !== ctx.principalId
    || live.session.signedInAt !== ctx.signedInAt
    || live.session.user.role !== ctx.role
  ) {
    throw new ApiError('Phiên đăng nhập vận hành đã thay đổi hoặc hết hạn trong lúc chuẩn bị ngoại tuyến.', 401, 'SCOPE_CHANGED');
  }
}

/**
 * G2.2 + FIX-13: Fetches and caches the trusted Ed25519 snapshot keyring from the configured Backend.
 */
export async function fetchAndCacheSnapshotKeyring(
  mode: 'DEVICE' | 'HUMAN',
  fetchImpl: typeof fetch = fetch,
): Promise<SnapshotPublicKeyView> {
  const ctx = captureImmutableAuthContext(mode);
  const res = await fetchImpl(`${ctx.apiUrl}/offline/snapshots/public-key`, {
    method: 'GET',
    headers: ctx.headers,
    cache: 'no-store',
    redirect: 'error',
  });
  assertImmutableAuthStillLive(ctx);
  if (!res.ok) {
    throw new ApiError(`Không thể tải khóa công khai xác minh snapshot (${res.status}).`, res.status, `HTTP_${res.status}`);
  }
  const raw = (await res.json()) as unknown;
  assertImmutableAuthStillLive(ctx);
  const validated = validatePublicKeyView(raw);

  const db = await getEncryptedSqliteDriver();
  const cipher = await encryptVaultJson(validated, `${KEYRING_NS}|${ctx.apiUrl}`);
  await runSerializedDbTransaction(db, async tx => {
    await tx.runAsync(
      `INSERT OR REPLACE INTO kv_encrypted (
        namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [KEYRING_NS, ctx.apiUrl, ctx.apiUrl, 'keyring', Date.now(), null, cipher],
    );
  });
  return validated;
}

function pendingSessionKey(apiUrl: string, mode: 'DEVICE' | 'HUMAN', principalId: string, cruiseId: string): string {
  return `${apiUrl}|${mode}|${principalId.toLowerCase()}|${cruiseId.toLowerCase()}`;
}

function retainedSessionKey(
  apiUrl: string,
  mode: 'DEVICE' | 'HUMAN',
  principalId: string,
  cruiseId: string,
  sessionId: string,
): string {
  return `${apiUrl}|${mode}|${principalId.toLowerCase()}|${cruiseId.toLowerCase()}|${sessionId.toLowerCase()}`;
}

/**
 * G2.1–G2.4 + FIX-08 + FIX-13:
 * - Single operation lock per (apiUrl, mode, principalId, cruiseId).
 * - Persists OfflineSessionView immediately after POST /offline/sessions so a failed snapshot GET
 *   resumes using the existing sessionToken rather than creating a duplicate session.
 * - Retains old verified session bundles by sessionId so renewal NEVER orphans pending records.
 */
export async function prepareVerifiedOfflineSession(input: {
  mode: 'DEVICE' | 'HUMAN';
  cruiseId: string;
  ttlHours?: number;
  fetchImpl?: typeof fetch;
}): Promise<PersistedOfflineSessionBundle> {
  if (!isUuid(input.cruiseId)) {
    throw new ApiError('Mã chuyến đi không hợp lệ.', 400, 'INVALID_CRUISE_ID');
  }
  if (input.ttlHours !== undefined && (!Number.isInteger(input.ttlHours) || input.ttlHours < 1 || input.ttlHours > 720)) {
    throw new ApiError('Thời hạn phiên ngoại tuyến không hợp lệ.', 400, 'INVALID_TTL');
  }
  const fetchFn = input.fetchImpl ?? fetch;
  const ctx = captureImmutableAuthContext(input.mode);
  const cId = input.cruiseId.trim();
  const lockKey = pendingSessionKey(ctx.apiUrl, input.mode, ctx.principalId, cId);

  if (activePreparationLocks.has(lockKey)) {
    throw new ApiError('Đang chuẩn bị phiên ngoại tuyến cho chuyến đi này.', 409, 'PREPARATION_IN_FLIGHT');
  }
  activePreparationLocks.add(lockKey);

  try {
    const retained = await listRetainedOfflineSessions(ctx.apiUrl, input.mode, ctx.principalId, cId);
    const minAllowedVersion = retained.length > 0
      ? Math.max(...retained.map(b => b.session.snapshotVersion))
      : undefined;

    const keyring = await fetchAndCacheSnapshotKeyring(input.mode, fetchFn);
    assertImmutableAuthStillLive(ctx);

    const db = await getEncryptedSqliteDriver();
    // FIX-08: Resume previously created session metadata if its snapshot GET failed earlier.
    let session: OfflineSessionView | null = null;
    const pendingRow = await db.getFirstAsync<SqliteRow>(
      'SELECT * FROM kv_encrypted WHERE namespace = ? AND entry_key = ?',
      [PENDING_SESSION_NS, lockKey],
    );
    if (pendingRow) {
      const resumed = await decryptVaultJson<OfflineSessionView>(
        String(pendingRow.ciphertext_b64),
        `${PENDING_SESSION_NS}|${lockKey}`,
      ).catch(() => null);
      if (resumed && Date.parse(resumed.uploadValidUntil) > Date.now()) {
        session = resumed;
      }
    }

    if (!session) {
      // MOB062-F03 (T10): Check durable preparation marker — do NOT automatically POST a duplicate session
      // when the previous POST /offline/sessions outcome was lost/timed out.
      const existingMarkerRow = await db.getFirstAsync<SqliteRow>(
        'SELECT * FROM kv_encrypted WHERE namespace = ? AND entry_key = ?',
        [PREP_MARKER_NS, lockKey],
      );
      if (existingMarkerRow) {
        const marker = await decryptVaultJson<OfflinePrepUncertaintyMarker>(
          String(existingMarkerRow.ciphertext_b64),
          `${PREP_MARKER_NS}|${lockKey}`,
        ).catch(() => null);
        if (marker && marker.state === 'UNKNOWN_CREATION_OUTCOME') {
          throw new ApiError(
            'Yêu cầu khởi tạo phiên ngoại tuyến trước đó bị gián đoạn (UNKNOWN_CREATION_OUTCOME). Hợp đồng máy chủ hiện tại không cho khôi phục token đã mất; vui lòng xác nhận thủ công trước khi khởi tạo phiên mới.',
            409,
            'UNKNOWN_CREATION_OUTCOME',
          );
        }
      }

      const prepMarker: OfflinePrepUncertaintyMarker = {
        state: 'UNKNOWN_CREATION_OUTCOME',
        apiUrl: ctx.apiUrl,
        mode: input.mode,
        principalId: ctx.principalId,
        cruiseId: cId,
        startedAtMs: Date.now(),
        reason: 'Đang gửi POST /offline/sessions; chưa nhận phản hồi token phiên.',
      };
      const markerCipher = await encryptVaultJson(prepMarker, `${PREP_MARKER_NS}|${lockKey}`);
      await runSerializedDbTransaction(db, async tx => {
        await tx.runAsync(
          `INSERT OR REPLACE INTO kv_encrypted (
            namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [PREP_MARKER_NS, lockKey, ctx.apiUrl, ctx.principalId.toLowerCase(), Date.now(), null, markerCipher],
        );
      });

      let sessRes: Response;
      try {
        sessRes = await fetchFn(`${ctx.apiUrl}/offline/sessions`, {
          method: 'POST',
          headers: ctx.headers,
          body: JSON.stringify(input.ttlHours !== undefined ? { cruiseId: cId, ttlHours: input.ttlHours } : { cruiseId: cId }),
          cache: 'no-store',
          redirect: 'error',
        });
      } catch (netErr) {
        // Keep UNKNOWN_CREATION_OUTCOME marker persisted so retry will not silently create a duplicate session.
        throw new ApiError(
          `Mất kết nối khi tạo phiên ngoại tuyến (UNKNOWN_CREATION_OUTCOME): ${netErr instanceof Error ? netErr.message : String(netErr)}`,
          0,
          'UNKNOWN_CREATION_OUTCOME',
        );
      }
      assertImmutableAuthStillLive(ctx);
      if (!sessRes.ok) {
        if (sessRes.status >= 400 && sessRes.status < 500) {
          // Definitive 4xx rejection: safe to clear prep marker.
          await runSerializedDbTransaction(db, async tx => {
            await tx.runAsync('DELETE FROM kv_encrypted WHERE namespace = ? AND entry_key = ?', [PREP_MARKER_NS, lockKey]);
          }).catch(() => {});
        }
        throw new ApiError(`Không thể khởi tạo phiên ngoại tuyến (${sessRes.status}).`, sessRes.status, `HTTP_${sessRes.status}`);
      }
      try {
        session = validateOfflineSessionResponse(await sessRes.json(), cId, input.mode);
      } catch (parseErr) {
        if (!isUncertainMutationError(parseErr)) {
          await runSerializedDbTransaction(db, async tx => {
            await tx.runAsync('DELETE FROM kv_encrypted WHERE namespace = ? AND entry_key = ?', [PREP_MARKER_NS, lockKey]);
          }).catch(() => {});
        }
        throw parseErr;
      }
      assertImmutableAuthStillLive(ctx);

      // Persist pending session metadata securely and clear prep marker atomically BEFORE snapshot GET.
      const pendingCipher = await encryptVaultJson(session, `${PENDING_SESSION_NS}|${lockKey}`);
      await runSerializedDbTransaction(db, async tx => {
        await tx.runAsync(
          `INSERT OR REPLACE INTO kv_encrypted (
            namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [PENDING_SESSION_NS, lockKey, ctx.apiUrl, ctx.principalId.toLowerCase(), Date.now(), Date.parse(session!.uploadValidUntil), pendingCipher],
        );
        await tx.runAsync('DELETE FROM kv_encrypted WHERE namespace = ? AND entry_key = ?', [PREP_MARKER_NS, lockKey]);
      });
    }

    // GET /api/offline/snapshots/current with HEADER-ONLY X-Offline-Session-Token
    const snapRes = await fetchFn(`${ctx.apiUrl}/offline/snapshots/current`, {
      method: 'GET',
      headers: {
        ...ctx.headers,
        'X-Offline-Session-Token': session.sessionToken,
      },
      cache: 'no-store',
      redirect: 'error',
    });
    assertImmutableAuthStillLive(ctx);
    if (!snapRes.ok) {
      if (snapRes.status >= 400 && snapRes.status < 500) {
        // Clear stale/rejected pending session metadata so subsequent retry creates a fresh signed session.
        await runSerializedDbTransaction(db, async tx => {
          await tx.runAsync('DELETE FROM kv_encrypted WHERE namespace = ? AND entry_key = ?', [PENDING_SESSION_NS, lockKey]);
        }).catch(() => {});
      }
      throw new ApiError(`Không thể tải snapshot vận hành (${snapRes.status}).`, snapRes.status, `HTTP_${snapRes.status}`);
    }
    const rawSnapshotText = await snapRes.text();
    assertImmutableAuthStillLive(ctx);

    const verifiedSnapshot = verifyRawOperationalSnapshotResponse(rawSnapshotText, keyring, {
      apiUrl: ctx.apiUrl,
      sessionId: session.sessionId,
      snapshotId: session.snapshotId,
      snapshotVersion: session.snapshotVersion,
      cruiseId: cId,
      actorType: input.mode,
      deviceId: ctx.mode === 'DEVICE' ? ctx.principalId : null,
      actorUserId: ctx.mode === 'HUMAN' ? ctx.principalId : null,
      shipId: ctx.mode === 'DEVICE' ? ctx.shipId : null,
      captureValidFrom: session.captureValidFrom,
      captureValidUntil: session.captureValidUntil,
      uploadValidUntil: session.uploadValidUntil,
      minAllowedSnapshotVersion: minAllowedVersion,
    });

    const bundle: PersistedOfflineSessionBundle = {
      apiUrl: ctx.apiUrl,
      principalType: input.mode,
      principalId: ctx.principalId,
      session,
      snapshot: verifiedSnapshot,
    };

    const entryKey = retainedSessionKey(ctx.apiUrl, input.mode, ctx.principalId, cId, session.sessionId);
    const aad = `${SESSION_NS}|${entryKey}`;
    const cipher = await encryptVaultJson(bundle, aad);
    await runSerializedDbTransaction(db, async tx => {
      await tx.runAsync(
        `INSERT OR REPLACE INTO kv_encrypted (
          namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [SESSION_NS, entryKey, ctx.apiUrl, ctx.principalId.toLowerCase(), Date.now(), Date.parse(session!.uploadValidUntil), cipher],
      );
      await tx.runAsync('DELETE FROM kv_encrypted WHERE namespace = ? AND entry_key = ?', [PENDING_SESSION_NS, lockKey]);
    });

    return bundle;
  } finally {
    activePreparationLocks.delete(lockKey);
  }
}

/**
 * FIX-08 & FIX-11: Lists ALL retained verified offline session bundles for a principal
 * (preserving older sessions alongside renewed ones so pending events are never orphaned).
 */
export async function listRetainedOfflineSessions(
  apiUrl: string,
  principalType: 'DEVICE' | 'HUMAN',
  principalId: string,
  cruiseId?: string,
): Promise<PersistedOfflineSessionBundle[]> {
  const db = await getEncryptedSqliteDriver();
  const rows = await db.getAllAsync<SqliteRow>(
    'SELECT * FROM kv_encrypted WHERE namespace = ? AND api_url = ? AND principal_id = ?',
    [SESSION_NS, apiUrl, principalId.toLowerCase()],
  );
  const bundles: PersistedOfflineSessionBundle[] = [];
  for (const row of rows) {
    const key = String(row.entry_key);
    if (!key.startsWith(`${apiUrl}|${principalType}|${principalId.toLowerCase()}|`)) continue;
    const bundle = await decryptVaultJson<PersistedOfflineSessionBundle>(
      String(row.ciphertext_b64),
      `${SESSION_NS}|${key}`,
    );
    if (cruiseId && bundle.session.cruiseId.toLowerCase() !== cruiseId.toLowerCase()) continue;
    bundles.push(bundle);
  }
  return bundles.sort((a, b) => b.session.snapshotVersion - a.session.snapshotVersion);
}

export async function loadPersistedOfflineSession(
  apiUrl: string,
  principalType: 'DEVICE' | 'HUMAN',
  principalId: string,
  cruiseId: string,
): Promise<PersistedOfflineSessionBundle | null> {
  const all = await listRetainedOfflineSessions(apiUrl, principalType, principalId, cruiseId);
  return all[0] ?? null;
}
