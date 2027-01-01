import { api, ApiError, getApiUrl } from '@/lib/api';
import { isObject, isTrimmedUuid as isUuid } from '@/lib/validators';
import { useAuth } from '@/features/auth/session-store';
import type { HumanRole } from '@/features/auth/session-model';
import { decryptVaultJson, encryptVaultJson } from '@/features/offline-clean-core/crypto-vault';
import {
  getEncryptedSqliteDriver,
  runSerializedDbTransaction,
  type SqliteRow,
} from '@/features/offline-clean-core/encrypted-sqlite-store';
import { acquirePosMutationLock, isUncertainMutationError, releasePosMutationLock } from './pos-device-api';

const PROVISIONING_GUARD_NS = 'pos_cred_uncertainty_v1';

export type ProvisioningUncertaintyMarker = {
  operation: 'PROVISION' | 'REVOKE';
  state: 'UNCERTAIN';
  shipId: string;
  deviceId: string;
  actorUserId: string;
  startedAtMs: number;
  reason: string;
};

function provisioningMarkerKey(apiUrl: string, shipId: string, deviceId: string): string {
  return `${apiUrl}|${shipId.toLowerCase()}|${deviceId.toLowerCase()}`;
}

export async function getProvisioningUncertaintyMarker(
  shipId: string,
  deviceId: string,
): Promise<ProvisioningUncertaintyMarker | null> {
  const apiUrl = getApiUrl();
  const key = provisioningMarkerKey(apiUrl, shipId, deviceId);
  const db = await getEncryptedSqliteDriver();
  const row = await db.getFirstAsync<SqliteRow>(
    'SELECT * FROM kv_encrypted WHERE namespace = ? AND entry_key = ?',
    [PROVISIONING_GUARD_NS, key],
  );
  if (!row) return null;
  return await decryptVaultJson<ProvisioningUncertaintyMarker>(
    String(row.ciphertext_b64),
    `${PROVISIONING_GUARD_NS}|${key}`,
  ).catch(() => null);
}

async function saveProvisioningUncertaintyMarker(
  apiUrl: string,
  marker: ProvisioningUncertaintyMarker,
): Promise<void> {
  const key = provisioningMarkerKey(apiUrl, marker.shipId, marker.deviceId);
  const db = await getEncryptedSqliteDriver();
  const cipher = await encryptVaultJson(marker, `${PROVISIONING_GUARD_NS}|${key}`);
  await runSerializedDbTransaction(db, async tx => {
    await tx.runAsync(
      `INSERT OR REPLACE INTO kv_encrypted (
        namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [PROVISIONING_GUARD_NS, key, apiUrl, marker.actorUserId, Date.now(), null, cipher],
    );
  });
}

export async function clearProvisioningUncertaintyMarker(shipId: string, deviceId: string): Promise<void> {
  const apiUrl = getApiUrl();
  const key = provisioningMarkerKey(apiUrl, shipId, deviceId);
  const db = await getEncryptedSqliteDriver();
  await runSerializedDbTransaction(db, async tx => {
    await tx.runAsync('DELETE FROM kv_encrypted WHERE namespace = ? AND entry_key = ?', [PROVISIONING_GUARD_NS, key]);
  });
}

/** Exact match: TripOpsDtos.DeviceCredentialResponse */
export type DeviceCredentialResponse = {
  credentialId: string;
  deviceId: string;
  shipId: string;
  deviceToken: string;
  expiresAt: string;
  status: string;
};

export type OperationalShipSummary = {
  id: string;
  code: string;
  name: string;
};

export type OperationalPosDeviceSummary = {
  id: string;
  shipId: string;
  code: string;
  name: string;
  deviceModel: string | null;
  serialNumber: string | null;
  status: string;
};

/**
 * Backend TripOperationsService.provisionDeviceCredential authorizes:
 * - OPERATIONS_MANAGER
 * - assigned SHIP_MANAGER (server enforces ship assignment)
 */
export function canProvisionPosDevice(role: HumanRole | null | undefined): boolean {
  return role === 'OPERATIONS_MANAGER' || role === 'SHIP_MANAGER';
}

type ProvisioningActorScope = {
  apiUrl: string;
  actorUserId: string;
  signedInAt: number;
  role: HumanRole;
};

function requireProvisioningScope(): ProvisioningActorScope {
  const auth = useAuth.getState();
  if (auth.status !== 'authenticated' || !auth.session || auth.session.expiresAt <= Date.now()) {
    throw new ApiError('Vui lòng đăng nhập tài khoản quản lý hợp lệ để cấp khóa thiết bị.', 401, 'UNAUTHORIZED');
  }
  if (!canProvisionPosDevice(auth.session.user.role)) {
    throw new ApiError('Vai trò hiện tại không có quyền cấp hoặc thu hồi khóa thiết bị POS.', 403, 'FORBIDDEN');
  }
  return {
    apiUrl: getApiUrl(),
    actorUserId: auth.session.user.id,
    signedInAt: auth.session.signedInAt,
    role: auth.session.user.role,
  };
}

function assertSameProvisioningScope(origin: ProvisioningActorScope) {
  const live = useAuth.getState();
  if (
    live.status !== 'authenticated'
    || !live.session
    || live.session.expiresAt <= Date.now()
    || live.session.user.id !== origin.actorUserId
    || live.session.signedInAt !== origin.signedInAt
    || live.session.user.role !== origin.role
    || getApiUrl() !== origin.apiUrl
  ) {
    throw new ApiError('Phiên đăng nhập quản lý đã thay đổi hoặc đăng xuất; hủy xuất khóa bí mật.', 401, 'SCOPE_CHANGED');
  }
}

export function validateDeviceCredentialResponse(
  raw: unknown,
  expectedShipId: string,
  expectedDeviceId: string,
  nowMs = Date.now(),
): DeviceCredentialResponse {
  if (
    !isObject(raw)
    || !isUuid(raw.credentialId)
    || !isUuid(raw.deviceId)
    || raw.deviceId.toLowerCase() !== expectedDeviceId.toLowerCase()
    || !isUuid(raw.shipId)
    || raw.shipId.toLowerCase() !== expectedShipId.toLowerCase()
    || typeof raw.deviceToken !== 'string' || !raw.deviceToken.trim() || /\s/.test(raw.deviceToken)
    || typeof raw.expiresAt !== 'string' || !Number.isFinite(Date.parse(raw.expiresAt))
    || Date.parse(raw.expiresAt) <= nowMs
    || typeof raw.status !== 'string' || raw.status.trim().toUpperCase() !== 'ACTIVE'
  ) {
    throw new ApiError('Phản hồi cấp khóa thiết bị POS không đúng định dạng hoặc đã hết hạn.', 502, 'CONTRACT_VIOLATION');
  }
  return {
    credentialId: raw.credentialId,
    deviceId: raw.deviceId,
    shipId: raw.shipId,
    deviceToken: raw.deviceToken,
    expiresAt: raw.expiresAt,
    status: raw.status,
  };
}

/**
 * Mobile-local v1 transfer payload builder for explicit supervisor handoff (never persisted unencrypted).
 */
export function buildLocalBootstrapTransferJson(cred: DeviceCredentialResponse, cruiseId?: string | null): string {
  return JSON.stringify({
    formatVersion: 1,
    apiUrl: getApiUrl(),
    credentialId: cred.credentialId,
    deviceId: cred.deviceId,
    shipId: cred.shipId,
    deviceToken: cred.deviceToken,
    expiresAt: cred.expiresAt,
    status: cred.status,
    ...(cruiseId && isUuid(cruiseId) ? { cruiseId: cruiseId.trim() } : {}),
  });
}

/** FIX-R08: Authorized ship list read (GET /api/ships) for named selection. */
export async function listOperationalShips(signal?: AbortSignal): Promise<OperationalShipSummary[]> {
  const origin = requireProvisioningScope();
  const raw = await api.request<unknown>('/ships', { method: 'GET', signal });
  assertSameProvisioningScope(origin);
  const items = isObject(raw) && Array.isArray(raw.items) ? raw.items : Array.isArray(raw) ? raw : null;
  if (!items) throw new ApiError('Danh sách tàu không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  const out: OperationalShipSummary[] = [];
  for (const row of items) {
    if (!isObject(row) || !isUuid(row.id) || typeof row.name !== 'string') continue;
    out.push({ id: row.id, code: typeof row.code === 'string' ? row.code : '', name: row.name });
  }
  return out;
}

/** FIX-R08 + V4-00 (P0-2): Authorized POS devices list read (GET /api/ships/{id}/pos-devices) for named selection. */
export async function listShipPosDevices(shipId: string, signal?: AbortSignal): Promise<OperationalPosDeviceSummary[]> {
  const origin = requireProvisioningScope();
  if (!isUuid(shipId)) throw new ApiError('Mã tàu không hợp lệ.', 400, 'INVALID_ID');
  const expectedShipId = shipId.trim();
  const raw = await api.request<unknown>(`/ships/${expectedShipId}/pos-devices`, { method: 'GET', signal });
  assertSameProvisioningScope(origin);
  const items = isObject(raw) && Array.isArray(raw.items) ? raw.items : Array.isArray(raw) ? raw : null;
  if (!items) throw new ApiError('Danh sách thiết bị POS không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  const out: OperationalPosDeviceSummary[] = [];
  let sawMalformedRow = false;
  for (const row of items) {
    if (!isObject(row) || !isUuid(row.id)) {
      sawMalformedRow = true;
      continue;
    }
    if (typeof row.shipId === 'string' && row.shipId.trim().toLowerCase() !== expectedShipId.toLowerCase()) {
      sawMalformedRow = true;
      continue;
    }
    const rawName = typeof row.name === 'string' ? row.name.trim() : '';
    const rawCode = typeof row.code === 'string' ? row.code.trim() : '';
    const rawModel = typeof row.deviceModel === 'string' ? row.deviceModel.trim() : '';
    const rawSerial = typeof row.serialNumber === 'string' ? row.serialNumber.trim() : '';
    const displayName = rawName || rawCode || rawModel;
    if (!displayName) {
      sawMalformedRow = true;
      continue;
    }
    out.push({
      id: row.id.trim(),
      shipId: typeof row.shipId === 'string' && isUuid(row.shipId) ? row.shipId.trim() : expectedShipId,
      code: rawCode || displayName,
      name: displayName,
      deviceModel: rawModel || null,
      serialNumber: rawSerial || null,
      status: typeof row.status === 'string' && row.status.trim() ? row.status.trim().toUpperCase() : 'UNKNOWN',
    });
  }
  if (items.length > 0 && out.length === 0 && sawMalformedRow) {
    throw new ApiError('Danh sách thiết bị POS trả về không đúng định dạng hợp lệ.', 502, 'CONTRACT_VIOLATION');
  }
  return out;
}

const ELIGIBLE_PROVISIONING_CRUISE_STATUSES = new Set([
  'IN_PROGRESS',
  'READY',
  'OPEN_FOR_SALE',
  'APPROVED',
]);

/**
 * V5.1 R02: Filter authorized operational cruises to those belonging to the selected ship
 * and in an eligible active/upcoming operational status (never inferred from title/date).
 */
export function filterEligibleProvisioningCruises<
  T extends { id: string; shipId: string | null | undefined; status: string },
>(cruises: readonly T[], shipId: string | null | undefined): T[] {
  const cleanShipId = shipId?.trim().toLowerCase() ?? '';
  if (!cleanShipId) return [];
  return cruises.filter(
    c =>
      (c.shipId ?? '').trim().toLowerCase() === cleanShipId
      && ELIGIBLE_PROVISIONING_CRUISE_STATUSES.has(c.status.trim().toUpperCase()),
  );
}

/**
 * FIX-06: Strict integer parser for POS credential TTL (1..720 hours).
 * Rejects decimals ("24.5"), trailing characters ("24abc"), scientific notation, and out-of-range values.
 */
export function parseStrictTtlHours(raw: string): number {
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    throw new ApiError('Thời hạn khóa thiết bị POS phải là số nguyên dương từ 1 đến 720 giờ.', 400, 'INVALID_TTL');
  }
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 1 || n > 720) {
    throw new ApiError('Thời hạn khóa thiết bị POS phải từ 1 đến 720 giờ.', 400, 'INVALID_TTL');
  }
  return n;
}

function deviceCredentialOpLockKey(apiUrl: string, shipId: string, deviceId: string): string {
  return `device-cred-op:${apiUrl}:${shipId.toLowerCase()}:${deviceId.toLowerCase()}`;
}

/**
 * FIX-R07 (A12) + FIX-06 (B07): Enforces immutable human actor scope BEFORE and AFTER provisioning
 * and shares a single mutual-exclusion lock per (apiUrl, shipId, deviceId) with revokePosDeviceCredential.
 */
export async function provisionPosDeviceCredential(
  shipId: string,
  deviceId: string,
  ttlHours = 24,
): Promise<DeviceCredentialResponse> {
  const origin = requireProvisioningScope();
  if (!isUuid(shipId) || !isUuid(deviceId)) {
    throw new ApiError('Mã tàu hoặc mã thiết bị POS không hợp lệ.', 400, 'INVALID_ID');
  }
  if (!Number.isInteger(ttlHours) || ttlHours < 1 || ttlHours > 720) {
    throw new ApiError('Thời hạn khóa thiết bị POS phải từ 1 đến 720 giờ.', 400, 'INVALID_TTL');
  }
  const sId = shipId.trim();
  const dId = deviceId.trim();
  const lockKey = deviceCredentialOpLockKey(origin.apiUrl, sId, dId);
  if (!acquirePosMutationLock(lockKey)) {
    throw new ApiError('Đang có thao tác cấp hoặc thu hồi khóa cho thiết bị này.', 409, 'MUTATION_IN_FLIGHT');
  }
  try {
    // MOB062-F01 (T20): Durable uncertainty guard — NEVER re-issue while prior outcome is unverified.
    // Raw deviceToken is NEVER persisted in this marker.
    const existingMarker = await getProvisioningUncertaintyMarker(sId, dId);
    if (existingMarker) {
      throw new ApiError(
        'Thao tác cấp/thu hồi khóa trước đó cho thiết bị này chưa rõ kết quả. Vui lòng kiểm tra trạng thái thiết bị trên máy chủ và xác nhận trước khi thực hiện lại.',
        409,
        'PROVISIONING_OUTCOME_UNCERTAIN',
      );
    }
    await saveProvisioningUncertaintyMarker(origin.apiUrl, {
      operation: 'PROVISION',
      state: 'UNCERTAIN',
      shipId: sId,
      deviceId: dId,
      actorUserId: origin.actorUserId,
      startedAtMs: Date.now(),
      reason: 'Đang gửi yêu cầu cấp khóa thiết bị POS.',
    });
    const raw = await api.request<unknown>(`/ships/${sId}/pos-devices/${dId}/credentials`, {
      method: 'POST',
      body: { ttlHours },
    });
    assertSameProvisioningScope(origin);
    const validated = validateDeviceCredentialResponse(raw, sId, dId);
    await clearProvisioningUncertaintyMarker(sId, dId);
    return validated;
  } catch (error) {
    if (error instanceof ApiError && error.code === 'PROVISIONING_OUTCOME_UNCERTAIN') {
      throw error;
    }
    if (!isUncertainMutationError(error)) {
      await clearProvisioningUncertaintyMarker(sId, dId).catch(() => {});
    } else {
      await saveProvisioningUncertaintyMarker(origin.apiUrl, {
        operation: 'PROVISION',
        state: 'UNCERTAIN',
        shipId: sId,
        deviceId: dId,
        actorUserId: origin.actorUserId,
        startedAtMs: Date.now(),
        reason: error instanceof ApiError ? error.message : 'Yêu cầu cấp khóa bị gián đoạn; kết quả trên máy chủ chưa rõ.',
      }).catch(() => {});
    }
    throw error;
  } finally {
    releasePosMutationLock(lockKey);
  }
}

export async function revokePosDeviceCredential(shipId: string, deviceId: string): Promise<void> {
  const origin = requireProvisioningScope();
  if (!isUuid(shipId) || !isUuid(deviceId)) {
    throw new ApiError('Mã tàu hoặc mã thiết bị POS không hợp lệ.', 400, 'INVALID_ID');
  }
  const sId = shipId.trim();
  const dId = deviceId.trim();
  const lockKey = deviceCredentialOpLockKey(origin.apiUrl, sId, dId);
  if (!acquirePosMutationLock(lockKey)) {
    throw new ApiError('Đang có thao tác cấp hoặc thu hồi khóa cho thiết bị này.', 409, 'MUTATION_IN_FLIGHT');
  }
  try {
    const existingMarker = await getProvisioningUncertaintyMarker(sId, dId);
    if (existingMarker) {
      throw new ApiError(
        'Thao tác cấp/thu hồi khóa trước đó cho thiết bị này chưa rõ kết quả. Vui lòng kiểm tra trạng thái thiết bị trên máy chủ và xác nhận trước khi thực hiện lại.',
        409,
        'PROVISIONING_OUTCOME_UNCERTAIN',
      );
    }
    await saveProvisioningUncertaintyMarker(origin.apiUrl, {
      operation: 'REVOKE',
      state: 'UNCERTAIN',
      shipId: sId,
      deviceId: dId,
      actorUserId: origin.actorUserId,
      startedAtMs: Date.now(),
      reason: 'Đang gửi yêu cầu thu hồi khóa thiết bị POS.',
    });
    await api.request<void>(`/ships/${sId}/pos-devices/${dId}/credentials/revoke`, {
      method: 'POST',
    });
    assertSameProvisioningScope(origin);
    await clearProvisioningUncertaintyMarker(sId, dId);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'PROVISIONING_OUTCOME_UNCERTAIN') {
      throw error;
    }
    if (!isUncertainMutationError(error)) {
      await clearProvisioningUncertaintyMarker(sId, dId).catch(() => {});
    } else {
      await saveProvisioningUncertaintyMarker(origin.apiUrl, {
        operation: 'REVOKE',
        state: 'UNCERTAIN',
        shipId: sId,
        deviceId: dId,
        actorUserId: origin.actorUserId,
        startedAtMs: Date.now(),
        reason: error instanceof ApiError ? error.message : 'Yêu cầu thu hồi khóa bị gián đoạn; kết quả trên máy chủ chưa rõ.',
      }).catch(() => {});
    }
    throw error;
  } finally {
    releasePosMutationLock(lockKey);
  }
}
