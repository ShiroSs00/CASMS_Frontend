import { ApiError, getApiUrl } from '@/lib/api';
import { useAuth } from '@/features/auth/session-store';
import { usePosDeviceStore } from '@/features/pos-clean-core/device-credential-store';

import type { PersistedOfflineSessionBundle } from './offline-session-api';
import {
  listReconciliationLedgerEventIds,
  listScopedJournalRecords,
  useTransactionJournalHealth,
} from './transaction-journal';

const MAX_MANIFEST_EVENT_IDS = 5000;
const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_PATTERN.test(v.trim());
}

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/** Exact match: OfflineSyncDtos.SourceCompletionRequest */
export type SourceCompletionRequest = {
  sessionToken: string;
  declaredEventCount: number;
  declaredEventIds: string[];
};

/** Exact match: OfflineSyncDtos.SourceCompletionView */
export type SourceCompletionView = {
  sourceId: string;
  cruiseId: string;
  sourceType: string;
  deviceId: string | null;
  actorUserId: string | null;
  sourceStatus: string;
  declaredEventCount: number;
  reconciledEventCount: number;
  manifestChecksum: string;
  acknowledgedAt: string;
  cruiseSyncStatus: string;
};

export function validateManifestEventIds(eventIds: string[]): string[] {
  if (eventIds.length > MAX_MANIFEST_EVENT_IDS) {
    throw new ApiError(`Bảng kê vượt quá giới hạn ${MAX_MANIFEST_EVENT_IDS} sự kiện.`, 400, 'MANIFEST_TOO_LARGE');
  }
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const rawId of eventIds) {
    if (!isUuid(rawId)) {
      throw new ApiError('Bảng kê chứa mã sự kiện không phải UUID hợp lệ.', 400, 'INVALID_MANIFEST_ID');
    }
    const lower = rawId.trim().toLowerCase();
    if (seen.has(lower)) {
      throw new ApiError('Bảng kê đối soát chứa mã sự kiện trùng lặp.', 400, 'DUPLICATE_MANIFEST_IDS');
    }
    seen.add(lower);
    normalized.push(rawId.trim());
  }
  return normalized.sort();
}

/** Exact match: OfflineSyncDtos.CruiseSyncStatusView (GET /api/cruises/{id}/sync-status) */
export type CruiseSyncStatusView = {
  cruiseId: string;
  cruiseStatus: string;
  syncStatus: string;
  reconciledSourceCount: number;
  totalSourceCount: number;
  pendingReviewCount: number;
};

/**
 * PRE-F02: Immutable reconciliation context key binding API origin, principal identity + generation,
 * source type, and exact cruiseId so switching voyages, changing human sessions, or re-pairing a POS
 * device immediately invalidates server sync status and zero-event confirmation state.
 */
export function buildReconciliationContextKey(
  params:
    | {
        apiUrl: string;
        sourceType: 'HUMAN';
        actorUserId: string;
        sessionSignedInAt: number;
        cruiseId: string;
      }
    | {
        apiUrl: string;
        sourceType: 'DEVICE';
        deviceId: string;
        credentialId: string;
        credentialGeneration: number;
        cruiseId: string;
      },
): string {
  if (params.sourceType === 'HUMAN') {
    return [
      params.apiUrl,
      'HUMAN',
      params.actorUserId.toLowerCase(),
      String(params.sessionSignedInAt),
      params.cruiseId.toLowerCase(),
    ].join('|');
  }
  return [
    params.apiUrl,
    'DEVICE',
    params.deviceId.toLowerCase(),
    params.credentialId.toLowerCase(),
    String(params.credentialGeneration),
    params.cruiseId.toLowerCase(),
  ].join('|');
}

/**
 * MOB062-F06 + PRE-F02: Queries authoritative server sync status (GET /api/cruises/{id}/sync-status).
 * Backend `OfflineSyncApi.java:56` requires `@AuthenticationPrincipal CorePrincipal actor` (Human Bearer ONLY;
 * `X-Pos-Device-Token` is NOT accepted on this endpoint).
 */
export async function fetchCruiseSyncStatus(input: {
  cruiseId: string;
  authMode: 'HUMAN';
  expectedActorUserId?: string;
  expectedSignedInAt?: number;
  fetchImpl?: typeof fetch;
}): Promise<CruiseSyncStatusView> {
  if (!isUuid(input.cruiseId)) {
    throw new ApiError('Mã chuyến đi không hợp lệ.', 400, 'INVALID_CRUISE_ID');
  }
  const apiUrl = getApiUrl();
  const auth = useAuth.getState();
  if (
    auth.status !== 'authenticated'
    || auth.mode === 'offline'
    || !auth.session
    || auth.session.expiresAt <= Date.now()
    || (input.expectedActorUserId && auth.session.user.id.toLowerCase() !== input.expectedActorUserId.toLowerCase())
    || (typeof input.expectedSignedInAt === 'number' && auth.session.signedInAt !== input.expectedSignedInAt)
  ) {
    throw new ApiError('Phiên đăng nhập vận hành không hợp lệ hoặc đã hết hạn.', 401, 'PRINCIPAL_MISMATCH');
  }
  const originUserId = auth.session.user.id.toLowerCase();
  const originSignedInAt = auth.session.signedInAt;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${auth.session.accessToken}`,
    Accept: 'application/json',
  };
  const fetchFn = input.fetchImpl ?? fetch;
  const res = await fetchFn(`${apiUrl}/cruises/${input.cruiseId.trim()}/sync-status`, {
    method: 'GET',
    headers,
    cache: 'no-store',
    redirect: 'error',
  });
  if (!res.ok) {
    throw new ApiError(`Không thể kiểm tra trạng thái đồng bộ chuyến đi (${res.status}).`, res.status, `HTTP_${res.status}`);
  }
  const raw = (await res.json()) as unknown;
  // PRE-F02: Re-verify live human session + origin after async response to discard stale results.
  const liveAfter = useAuth.getState();
  if (
    getApiUrl() !== apiUrl
    || liveAfter.status !== 'authenticated'
    || liveAfter.mode === 'offline'
    || !liveAfter.session
    || liveAfter.session.expiresAt <= Date.now()
    || liveAfter.session.user.id.toLowerCase() !== originUserId
    || liveAfter.session.signedInAt !== originSignedInAt
  ) {
    throw new ApiError('Phiên đăng nhập đã thay đổi trong lúc kiểm tra trạng thái đồng bộ.', 401, 'SCOPE_CHANGED');
  }
  if (
    !isObject(raw)
    || !isUuid(raw.cruiseId) || raw.cruiseId.toLowerCase() !== input.cruiseId.trim().toLowerCase()
    || typeof raw.cruiseStatus !== 'string'
    || typeof raw.syncStatus !== 'string'
  ) {
    throw new ApiError('Phản hồi trạng thái đồng bộ chuyến đi không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  }
  return {
    cruiseId: raw.cruiseId,
    cruiseStatus: raw.cruiseStatus,
    syncStatus: raw.syncStatus,
    reconciledSourceCount: typeof raw.reconciledSourceCount === 'number' ? raw.reconciledSourceCount : 0,
    totalSourceCount: typeof raw.totalSourceCount === 'number' ? raw.totalSourceCount : 0,
    pendingReviewCount: typeof raw.pendingReviewCount === 'number' ? raw.pendingReviewCount : 0,
  };
}

/**
 * G5.1 + FIX-16 (D05) + MOB062-F06 (T17): Builds exact bidirectional source manifest across online + offline sessions.
 * - Includes ONLY event IDs with authoritative server-received evidence (`serverReceived === true` or confirmed in ledger).
 * - EXCLUDES locally rejected online mutations, unsent, abandoned, or arbitrary caller-supplied IDs without provenance!
 * - Blocks empty manifest unless explicitly confirmed by operator (`zeroEventsConfirmedByOperator`) when storage is healthy.
 * - Preserves server-received IDs across multiple sessions and history compaction via `reconciliation_ledger`.
 */
export async function buildSourceCompletionManifest(input: {
  bundle: PersistedOfflineSessionBundle;
  cruiseStatus: string;
  /** @deprecated Caller boolean is no longer trusted as sole proof; completeness is derived from durable storage health & server evidence. */
  completenessVerified?: boolean;
  zeroEventsConfirmedByOperator?: boolean;
}): Promise<SourceCompletionRequest> {
  if (input.cruiseStatus.trim().toUpperCase() !== 'COMPLETED') {
    throw new ApiError('Chỉ được xác nhận hoàn tất nguồn dữ liệu khi chuyến đi đã ở trạng thái COMPLETED.', 409, 'VOYAGE_NOT_COMPLETED');
  }
  if (input.completenessVerified === false) {
    throw new ApiError(
      'Không thể xác minh tính đầy đủ của toàn bộ sự kiện trực tuyến và ngoại tuyến từ nguồn này; chặn gửi bảng kê để tránh sai lệch đối soát.',
      409,
      'MANIFEST_COMPLETENESS_UNVERIFIED',
    );
  }
  const health = useTransactionJournalHealth.getState();
  if (!health.storageHealthy) {
    throw new ApiError(
      'Kho lưu trữ nhật ký cục bộ đang gặp sự cố; không thể chứng minh tính đầy đủ của bảng kê đối soát.',
      409,
      'MANIFEST_COMPLETENESS_UNVERIFIED',
    );
  }

  const records = await listScopedJournalRecords({
    apiUrl: input.bundle.apiUrl,
    principalType: input.bundle.principalType,
    principalId: input.bundle.principalId,
    cruiseId: input.bundle.session.cruiseId,
  });

  // Block if ANY pending, uncertain, or NEEDS_REVIEW record remains unresolved for this source & cruise
  const unresolved = records.filter(
    r =>
      r.state === 'READY'
      || r.state === 'SENDING'
      || r.state === 'UNCERTAIN'
      || r.state === 'NEEDS_REVIEW'
      || r.state === 'RECONCILIATION_REQUIRED',
  );
  if (unresolved.length > 0) {
    throw new ApiError(
      `Còn ${unresolved.length} sự kiện chưa đồng bộ hoặc đang chờ đối soát (NEEDS_REVIEW); không thể xác nhận hoàn tất nguồn.`,
      409,
      'UNRESOLVED_RECORDS_BLOCKING',
    );
  }

  const relevantKinds = input.bundle.principalType === 'DEVICE'
    ? new Set(['OFFLINE_SERVICE_USAGE', 'ONLINE_SERVICE_USAGE'])
    : new Set(['OFFLINE_ATTENDANCE', 'OFFLINE_CHECK_IN', 'ONLINE_ATTENDANCE']);

  const collectedSet = new Set<string>();
  const collectedIds: string[] = [];

  // FIX-16 (D05): Include ONLY records with authoritative server-received evidence!
  // - ONLINE_* events: only when CONFIRMED (serverReceived === true). A locally REJECTED online event is EXCLUDED!
  // - OFFLINE_* events: when CONFIRMED or server-recorded REJECTED in offline_event_inbox (serverReceived === true).
  for (const r of records) {
    if (!relevantKinds.has(r.operationKind) || !r.clientEventId) continue;
    const isOnlineOp = r.operationKind === 'ONLINE_SERVICE_USAGE' || r.operationKind === 'ONLINE_ATTENDANCE';
    const hasServerEvidence = isOnlineOp
      ? r.state === 'CONFIRMED' && Boolean(r.serverReceived)
      : Boolean(r.serverReceived);
    if (hasServerEvidence) {
      const lower = r.clientEventId.toLowerCase();
      if (!collectedSet.has(lower)) {
        collectedSet.add(lower);
        collectedIds.push(r.clientEventId);
      }
    }
  }

  // Merge retained server-received IDs from reconciliation_ledger (survives history compaction)
  const ledgerIds = await listReconciliationLedgerEventIds({
    apiUrl: input.bundle.apiUrl,
    principalType: input.bundle.principalType,
    principalId: input.bundle.principalId,
    cruiseId: input.bundle.session.cruiseId,
    operationKinds: relevantKinds,
  });
  for (const lid of ledgerIds) {
    const lower = lid.toLowerCase();
    if (!collectedSet.has(lower)) {
      collectedSet.add(lower);
      collectedIds.push(lid);
    }
  }

  // MOB062-F06 (T17): Never silently submit an empty manifest without explicit confirmation that this source recorded 0 events.
  if (collectedIds.length === 0 && !input.zeroEventsConfirmedByOperator) {
    throw new ApiError(
      'Không có bằng chứng sự kiện nào đã gửi lên máy chủ cho nguồn này; cần xác nhận rõ nguồn không phát sinh sự kiện trước khi gửi bảng kê rỗng.',
      409,
      'EMPTY_MANIFEST_UNCONFIRMED',
    );
  }

  const sortedIds = validateManifestEventIds(collectedIds);
  return {
    sessionToken: input.bundle.session.sessionToken,
    declaredEventCount: sortedIds.length,
    declaredEventIds: sortedIds,
  };
}

export function validateSourceCompletionView(
  raw: unknown,
  expected: {
    cruiseId: string;
    sourceType: 'DEVICE' | 'HUMAN';
    principalId: string;
    expectedCount: number;
  },
): SourceCompletionView {
  if (
    !isObject(raw)
    || !isUuid(raw.sourceId)
    || !isUuid(raw.cruiseId) || raw.cruiseId.toLowerCase() !== expected.cruiseId.toLowerCase()
    || typeof raw.sourceType !== 'string' || raw.sourceType.trim().toUpperCase() !== expected.sourceType
    || typeof raw.sourceStatus !== 'string' || raw.sourceStatus.trim().toUpperCase() !== 'RECONCILED'
    || raw.declaredEventCount !== expected.expectedCount
    || raw.reconciledEventCount !== expected.expectedCount
    || typeof raw.manifestChecksum !== 'string' || !raw.manifestChecksum.trim()
    || typeof raw.acknowledgedAt !== 'string' || !Number.isFinite(Date.parse(raw.acknowledgedAt))
    || typeof raw.cruiseSyncStatus !== 'string'
  ) {
    throw new ApiError('Phản hồi xác nhận hoàn tất nguồn dữ liệu không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  }
  const respDeviceId = isUuid(raw.deviceId) ? raw.deviceId : null;
  const respActorId = isUuid(raw.actorUserId) ? raw.actorUserId : null;
  if (expected.sourceType === 'DEVICE' && (respDeviceId ?? '').toLowerCase() !== expected.principalId.toLowerCase()) {
    throw new ApiError('Phản hồi xác nhận nguồn không khớp thiết bị POS.', 502, 'CONTRACT_VIOLATION');
  }
  if (expected.sourceType === 'HUMAN' && (respActorId ?? '').toLowerCase() !== expected.principalId.toLowerCase()) {
    throw new ApiError('Phản hồi xác nhận nguồn không khớp tài khoản vận hành.', 502, 'CONTRACT_VIOLATION');
  }
  return {
    sourceId: raw.sourceId,
    cruiseId: raw.cruiseId,
    sourceType: raw.sourceType,
    deviceId: respDeviceId,
    actorUserId: respActorId,
    sourceStatus: raw.sourceStatus,
    declaredEventCount: raw.declaredEventCount,
    reconciledEventCount: raw.reconciledEventCount,
    manifestChecksum: raw.manifestChecksum,
    acknowledgedAt: raw.acknowledgedAt,
    cruiseSyncStatus: raw.cruiseSyncStatus,
  };
}

export async function acknowledgeSourceCompletion(input: {
  bundle: PersistedOfflineSessionBundle;
  cruiseStatus: string;
  completenessVerified?: boolean;
  zeroEventsConfirmedByOperator?: boolean;
  expectedCredentialId?: string;
  expectedCredentialGeneration?: number;
  expectedSessionSignedInAt?: number;
  fetchImpl?: typeof fetch;
}): Promise<SourceCompletionView> {
  // FIX-13 (D06) + PRE-F02: Enforce origin & live unexpired principal (+ generation) before and after ACK.
  const configuredApiUrl = getApiUrl();
  if (input.bundle.apiUrl !== configuredApiUrl) {
    throw new ApiError('Nguồn máy chủ của bảng kê không khớp cấu hình hiện tại.', 403, 'ORIGIN_MISMATCH');
  }
  const manifest = await buildSourceCompletionManifest(input);
  let headers: Record<string, string>;
  let originDeviceCredId: string | null = null;
  let originDeviceGen: number | null = null;
  let originHumanSignedInAt: number | null = null;
  if (input.bundle.principalType === 'DEVICE') {
    const devState = usePosDeviceStore.getState();
    const cred = devState.credential;
    if (
      devState.status !== 'paired'
      || !cred
      || cred.expiresAtMs <= Date.now()
      || cred.apiUrl !== configuredApiUrl
      || cred.deviceId.toLowerCase() !== input.bundle.principalId.toLowerCase()
      || (input.expectedCredentialId && cred.credentialId.toLowerCase() !== input.expectedCredentialId.toLowerCase())
      || (typeof input.expectedCredentialGeneration === 'number' && cred.generation !== input.expectedCredentialGeneration)
    ) {
      throw new ApiError('Thiết bị POS hiện tại hết hạn hoặc không khớp nguồn cần đối soát.', 401, 'PRINCIPAL_MISMATCH');
    }
    originDeviceCredId = cred.credentialId;
    originDeviceGen = cred.generation;
    headers = {
      'X-Pos-Device-Token': cred.deviceToken,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  } else {
    const auth = useAuth.getState();
    if (
      auth.status !== 'authenticated'
      || auth.mode === 'offline'
      || !auth.session
      || auth.session.expiresAt <= Date.now()
      || auth.session.user.id.toLowerCase() !== input.bundle.principalId.toLowerCase()
      || (typeof input.expectedSessionSignedInAt === 'number' && auth.session.signedInAt !== input.expectedSessionSignedInAt)
    ) {
      throw new ApiError('Phiên đăng nhập vận hành không hợp lệ hoặc đã thay đổi.', 401, 'PRINCIPAL_MISMATCH');
    }
    originHumanSignedInAt = auth.session.signedInAt;
    headers = {
      Authorization: `Bearer ${auth.session.accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  const fetchFn = input.fetchImpl ?? fetch;
  const res = await fetchFn(`${input.bundle.apiUrl}/offline/sources/acknowledge`, {
    method: 'POST',
    headers,
    body: JSON.stringify(manifest),
    cache: 'no-store',
    redirect: 'error',
  });
  if (!res.ok) {
    throw new ApiError(`Máy chủ từ chối xác nhận hoàn tất nguồn dữ liệu (${res.status}).`, res.status, `HTTP_${res.status}`);
  }
  const view = validateSourceCompletionView(await res.json(), {
    cruiseId: input.bundle.session.cruiseId,
    sourceType: input.bundle.principalType,
    principalId: input.bundle.principalId,
    expectedCount: manifest.declaredEventCount,
  });
  // PRE-F02: Verify scope/generation did not change while ACK was in flight before returning result to UI.
  if (getApiUrl() !== configuredApiUrl) {
    throw new ApiError('Môi trường máy chủ đã thay đổi trong lúc xác nhận nguồn.', 401, 'SCOPE_CHANGED');
  }
  if (input.bundle.principalType === 'DEVICE') {
    const liveDev = usePosDeviceStore.getState();
    if (
      liveDev.status !== 'paired'
      || !liveDev.credential
      || liveDev.credential.deviceId.toLowerCase() !== input.bundle.principalId.toLowerCase()
      || liveDev.credential.credentialId !== originDeviceCredId
      || liveDev.credential.generation !== originDeviceGen
    ) {
      throw new ApiError('Khóa thiết bị POS đã thay đổi trong lúc xác nhận nguồn.', 401, 'SCOPE_CHANGED');
    }
  } else {
    const liveAuth = useAuth.getState();
    if (
      liveAuth.status !== 'authenticated'
      || liveAuth.mode === 'offline'
      || !liveAuth.session
      || liveAuth.session.user.id.toLowerCase() !== input.bundle.principalId.toLowerCase()
      || liveAuth.session.signedInAt !== originHumanSignedInAt
    ) {
      throw new ApiError('Phiên đăng nhập vận hành đã thay đổi trong lúc xác nhận nguồn.', 401, 'SCOPE_CHANGED');
    }
  }
  return view;
}
