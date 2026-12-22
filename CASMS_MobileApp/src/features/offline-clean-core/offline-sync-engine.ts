import { ApiError, getApiUrl } from '@/lib/api';
import { useAuth } from '@/features/auth/session-store';
import { usePosDeviceStore } from '@/features/pos-clean-core/device-credential-store';

import type { OfflineEventEnvelope } from './offline-capture';
import {
  canCreateHumanOfflineSession,
  resolveCanonicalVerifiedBundle,
  type PersistedOfflineSessionBundle,
} from './offline-session-api';
import {
  getJournalRecordById,
  listScopedJournalRecords,
  updateBatchJournalRecordsAtomic,
  updateDurableJournalRecord,
  type JournalPatch,
  type JournalRecord,
} from './transaction-journal';

const MAX_BATCH_SIZE = 200;
const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_PATTERN.test(v.trim());
}

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/** Exact match: TripOpsDtos.OfflineEventResult */
export type OfflineEventResult = {
  clientEventId: string;
  status: 'ACCEPTED' | 'DUPLICATE' | 'REJECTED' | 'NEEDS_REVIEW';
  createdId: string | null;
  note: string | null;
  originalOutcome: string | null;
  reasonCode: string | null;
};

/** Exact match: TripOpsDtos.OfflineSyncBatchResponse */
export type OfflineSyncBatchResponse = {
  sessionId: string;
  total: number;
  accepted: number;
  duplicate: number;
  rejected: number;
  needsReview: number;
  results: OfflineEventResult[];
};

const activeSyncWorkers = new Set<string>();

function syncWorkerKey(bundle: PersistedOfflineSessionBundle): string {
  return `${bundle.apiUrl}|${bundle.principalType}|${bundle.principalId.toLowerCase()}|${bundle.session.cruiseId.toLowerCase()}|${bundle.session.sessionId.toLowerCase()}`;
}

export function validateSyncBatchResponse(
  raw: unknown,
  expectedSessionId: string,
  expectedEventIds: string[],
): OfflineSyncBatchResponse {
  if (
    !isObject(raw)
    || !isUuid(raw.sessionId)
    || raw.sessionId.toLowerCase() !== expectedSessionId.toLowerCase()
    || typeof raw.total !== 'number'
    || typeof raw.accepted !== 'number'
    || typeof raw.duplicate !== 'number'
    || typeof raw.rejected !== 'number'
    || typeof raw.needsReview !== 'number'
    || !Array.isArray(raw.results)
  ) {
    throw new ApiError('Phản hồi đồng bộ theo lô không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  }
  if (raw.total !== expectedEventIds.length || raw.results.length !== expectedEventIds.length) {
    throw new ApiError('Số lượng kết quả đồng bộ không khớp số sự kiện đã gửi.', 502, 'BATCH_COUNT_MISMATCH');
  }

  const expectedSet = new Set(expectedEventIds.map(id => id.toLowerCase()));
  const seen = new Set<string>();
  const results: OfflineEventResult[] = [];
  let cAcc = 0;
  let cDup = 0;
  let cRej = 0;
  let cRev = 0;

  for (const item of raw.results) {
    if (
      !isObject(item)
      || !isUuid(item.clientEventId)
      || typeof item.status !== 'string'
    ) {
      throw new ApiError('Bản ghi kết quả trong lô đồng bộ không hợp lệ.', 502, 'CONTRACT_VIOLATION');
    }
    const idLower = item.clientEventId.toLowerCase();
    if (!expectedSet.has(idLower) || seen.has(idLower)) {
      throw new ApiError('Phản hồi đồng bộ chứa mã sự kiện lạ hoặc bị trùng lặp.', 502, 'BATCH_ID_MISMATCH');
    }
    seen.add(idLower);

    const status = item.status.trim().toUpperCase();
    if (status === 'ACCEPTED') cAcc += 1;
    else if (status === 'DUPLICATE') cDup += 1;
    else if (status === 'REJECTED') cRej += 1;
    else if (status === 'NEEDS_REVIEW') cRev += 1;
    else throw new ApiError(`Trạng thái kết quả đồng bộ không hợp lệ: ${status}.`, 502, 'CONTRACT_VIOLATION');

    results.push({
      clientEventId: item.clientEventId,
      status,
      createdId: isUuid(item.createdId) ? item.createdId : null,
      note: typeof item.note === 'string' ? item.note : null,
      originalOutcome: typeof item.originalOutcome === 'string' ? item.originalOutcome.trim().toUpperCase() : null,
      reasonCode: typeof item.reasonCode === 'string' ? item.reasonCode : null,
    });
  }

  if (cAcc !== raw.accepted || cDup !== raw.duplicate || cRej !== raw.rejected || cRev !== raw.needsReview) {
    throw new ApiError('Bộ đếm tổng hợp trong phản hồi đồng bộ không khớp danh sách kết quả.', 502, 'BATCH_COUNTER_MISMATCH');
  }

  return {
    sessionId: raw.sessionId,
    total: raw.total,
    accepted: raw.accepted,
    duplicate: raw.duplicate,
    rejected: raw.rejected,
    needsReview: raw.needsReview,
    results,
  };
}

type SyncExecutionContext = {
  apiUrl: string;
  principalType: 'DEVICE' | 'HUMAN';
  principalId: string;
  generation: number;
  shipId: string | null;
  role: string | null;
  headers: Record<string, string>;
};

/**
 * FIX-13 (D06) + MOB062-F04 (E03): Captures an immutable execution context and validates
 * origin, live principal, role, generation, and expiration BEFORE every async boundary and BEFORE fetch.
 */
function captureSyncExecutionContext(bundle: PersistedOfflineSessionBundle, nowMs = Date.now()): SyncExecutionContext {
  const configuredApiUrl = getApiUrl();
  if (bundle.apiUrl !== configuredApiUrl) {
    throw new ApiError('Nguồn máy chủ của phiên ngoại tuyến không khớp cấu hình hiện tại.', 403, 'ORIGIN_MISMATCH');
  }
  if (bundle.principalType === 'DEVICE') {
    const devState = usePosDeviceStore.getState();
    const cred = devState.credential;
    if (
      devState.status !== 'paired'
      || !cred
      || cred.expiresAtMs <= nowMs
      || cred.apiUrl !== configuredApiUrl
      || cred.deviceId.toLowerCase() !== bundle.principalId.toLowerCase()
      || cred.shipId.toLowerCase() !== bundle.snapshot.metadata.shipId.toLowerCase()
    ) {
      throw new ApiError('Khóa thiết bị POS đã hết hạn, sai môi trường hoặc không khớp phiên ngoại tuyến.', 401, 'PRINCIPAL_MISMATCH');
    }
    return {
      apiUrl: configuredApiUrl,
      principalType: 'DEVICE',
      principalId: cred.deviceId,
      generation: cred.generation,
      shipId: cred.shipId,
      role: null,
      headers: {
        'X-Pos-Device-Token': cred.deviceToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    };
  }
  const auth = useAuth.getState();
  if (
    auth.status !== 'authenticated'
    || !auth.session
    || auth.session.expiresAt <= nowMs
    || auth.session.user.id.toLowerCase() !== bundle.principalId.toLowerCase()
    || !canCreateHumanOfflineSession(auth.session.user.role)
  ) {
    throw new ApiError('Phiên đăng nhập vận hành đã hết hạn, không đủ quyền hoặc không khớp chủ sở hữu nhật ký.', 401, 'PRINCIPAL_MISMATCH');
  }
  return {
    apiUrl: configuredApiUrl,
    principalType: 'HUMAN',
    principalId: auth.session.user.id,
    generation: auth.session.signedInAt,
    shipId: null,
    role: auth.session.user.role,
    headers: {
      Authorization: `Bearer ${auth.session.accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  };
}

function isSyncContextStillLive(ctx: SyncExecutionContext, nowMs = Date.now()): boolean {
  if (getApiUrl() !== ctx.apiUrl) return false;
  if (ctx.principalType === 'DEVICE') {
    const devState = usePosDeviceStore.getState();
    const cred = devState.credential;
    return Boolean(
      devState.status === 'paired'
        && cred
        && cred.expiresAtMs > nowMs
        && cred.apiUrl === ctx.apiUrl
        && cred.deviceId.toLowerCase() === ctx.principalId.toLowerCase()
        && cred.generation === ctx.generation
        && (!ctx.shipId || cred.shipId.toLowerCase() === ctx.shipId.toLowerCase()),
    );
  }
  const auth = useAuth.getState();
  return Boolean(
    auth.status === 'authenticated'
      && auth.session
      && auth.session.expiresAt > nowMs
      && auth.session.user.id.toLowerCase() === ctx.principalId.toLowerCase()
      && auth.session.signedInAt === ctx.generation
      && auth.session.user.role === ctx.role
      && canCreateHumanOfflineSession(auth.session.user.role),
  );
}

export type SyncRunSummary = {
  sent: number;
  confirmed: number;
  rejected: number;
  needsReview: number;
  uncertain: number;
  blockedByDependency: number;
  authFailed?: boolean;
  httpStatus?: number;
  scopeChangedPostSend?: boolean;
};

/**
 * G4.1–G4.3 + FIX-11 (D03) + FIX-12 (D03) + FIX-13 (D06) + FIX-14 (D04):
 * - Filters strictly by exact `offlineSessionId` and `offlineSnapshotId` (no cross-session leakage!).
 * - Blocks dependent events whose prerequisite check-in is not yet CONFIRMED.
 * - Requires valid UUID `createdId` for ACCEPTED and DUPLICATE(ACCEPTED) (otherwise stays UNCERTAIN!).
 * - Verifies live principal, origin, and expiry BEFORE and AFTER async storage & transport.
 */
export async function syncOfflineJournalBatch(
  bundle: PersistedOfflineSessionBundle,
  options?: { fetchImpl?: typeof fetch; signal?: AbortSignal },
): Promise<SyncRunSummary> {
  const key = syncWorkerKey(bundle);
  if (activeSyncWorkers.has(key)) {
    throw new ApiError('Tiến trình đồng bộ cho phiên này đang chạy.', 409, 'SYNC_IN_PROGRESS');
  }
  activeSyncWorkers.add(key);

  try {
    // MOB07-R01: Resolve canonical persisted session bundle so sync always uses the trusted sessionToken & snapshot.
    const canonicalBundle = await resolveCanonicalVerifiedBundle(bundle);
    const execCtx = captureSyncExecutionContext(canonicalBundle);
    const allRecords = await listScopedJournalRecords({
      apiUrl: canonicalBundle.apiUrl,
      principalType: canonicalBundle.principalType,
      principalId: canonicalBundle.principalId,
      cruiseId: canonicalBundle.session.cruiseId,
    });
    if (!isSyncContextStillLive(execCtx)) {
      throw new ApiError('Ngữ cảnh xác thực đã thay đổi trong khi đọc nhật ký.', 401, 'PRINCIPAL_MISMATCH');
    }

    // FIX-11 (D03): Strictly partition by exact offlineSessionId AND offlineSnapshotId.
    const sessionMatches = allRecords.filter(
      r =>
        (r.operationKind === 'OFFLINE_SERVICE_USAGE'
          || r.operationKind === 'OFFLINE_ATTENDANCE'
          || r.operationKind === 'OFFLINE_CHECK_IN')
        && (r.state === 'READY' || r.state === 'UNCERTAIN')
        && r.clientEventId !== null
        && (r.offlineSessionId ?? '').toLowerCase() === canonicalBundle.session.sessionId.toLowerCase()
        && (r.offlineSnapshotId ?? '').toLowerCase() === canonicalBundle.snapshot.metadata.snapshotId.toLowerCase(),
    );

    // FIX-12 (D03) + MOB062-F03 (E02): Strict check-in dependency gate — verify opKind, origin, cruise, passenger, and server CONFIRMED!
    const eligible: JournalRecord[] = [];
    let blockedByDependency = 0;
    for (const r of sessionMatches) {
      if (r.payload.pendingCheckinDependency === true) {
        const depTxId = typeof r.payload.pendingCheckinLocalTxId === 'string' ? r.payload.pendingCheckinLocalTxId : null;
        const expectedPaxId =
          typeof r.payload.bookingPassengerId === 'string'
            ? r.payload.bookingPassengerId
            : (r.payload.envelope as OfflineEventEnvelope | undefined)?.bookingPassengerId ?? null;
        if (!depTxId || !expectedPaxId) {
          blockedByDependency += 1;
          continue;
        }
        const depRec = await getJournalRecordById(depTxId);
        const depPaxId =
          typeof depRec?.payload?.bookingPassengerId === 'string'
            ? depRec.payload.bookingPassengerId
            : (depRec?.payload?.envelope as OfflineEventEnvelope | undefined)?.bookingPassengerId ?? null;
        const validCheckinDep = Boolean(
          depRec
            && (depRec.operationKind === 'OFFLINE_CHECK_IN' || depRec.operationKind === 'ONLINE_CHECK_IN')
            && depRec.apiUrl === bundle.apiUrl
            && depRec.cruiseId.toLowerCase() === bundle.session.cruiseId.toLowerCase()
            && depRec.state === 'CONFIRMED'
            && depRec.serverReceived === true
            && depPaxId
            && depPaxId.toLowerCase() === expectedPaxId.toLowerCase(),
        );
        if (!validCheckinDep) {
          blockedByDependency += 1;
          continue;
        }
      }
      eligible.push(r);
    }

    const batch = eligible
      .sort((a, b) => {
        if (a.operationKind === 'OFFLINE_CHECK_IN' && b.operationKind !== 'OFFLINE_CHECK_IN') return -1;
        if (b.operationKind === 'OFFLINE_CHECK_IN' && a.operationKind !== 'OFFLINE_CHECK_IN') return 1;
        return a.createdAtMs - b.createdAtMs;
      })
      .slice(0, MAX_BATCH_SIZE);

    if (batch.length === 0) {
      return { sent: 0, confirmed: 0, rejected: 0, needsReview: 0, uncertain: 0, blockedByDependency };
    }

    if (!isSyncContextStillLive(execCtx)) {
      throw new ApiError('Ngữ cảnh xác thực đã thay đổi trước khi ghi trạng thái đang gửi.', 401, 'PRINCIPAL_MISMATCH');
    }

    // Atomically transition all batch records to SENDING inside one exclusive SQLite transaction.
    const priorStates = new Map(batch.map(r => [r.localTxId, r.state]));
    await updateBatchJournalRecordsAtomic(
      batch.map(rec => ({
        localTxId: rec.localTxId,
        updater: () => ({
          state: 'SENDING',
          appendAttempt: { attemptedAt: new Date().toISOString(), outcome: 'SENT' },
        }),
      })),
    );

    // MOB062-F04 (E03 / T07): Revalidate immutable execution context IMMEDIATELY BEFORE fetch,
    // AFTER durable SENDING write completes. If device was unpaired or human signed out during await,
    // revert SENDING -> prior state and abort with ZERO HTTP requests!
    if (!isSyncContextStillLive(execCtx)) {
      await updateBatchJournalRecordsAtomic(
        batch.map(rec => ({
          localTxId: rec.localTxId,
          updater: () => ({
            state: priorStates.get(rec.localTxId) === 'UNCERTAIN' ? 'UNCERTAIN' : 'READY',
          }),
        })),
      ).catch(() => {});
      throw new ApiError('Ngữ cảnh thiết bị/tài khoản đã thay đổi ngay trước khi gửi mạng; đã hủy đồng bộ an toàn.', 401, 'DEVICE_SCOPE_CHANGED');
    }

    const envelopes: OfflineEventEnvelope[] = batch.map(r => r.payload.envelope as OfflineEventEnvelope);
    const expectedIds = batch.map(r => r.clientEventId!);
    const fetchFn = options?.fetchImpl ?? fetch;

    let response: Response;
    try {
      response = await fetchFn(`${canonicalBundle.apiUrl}/offline/sync-batch`, {
        method: 'POST',
        headers: execCtx.headers,
        body: JSON.stringify({
          sessionToken: canonicalBundle.session.sessionToken,
          events: envelopes,
        }),
        cache: 'no-store',
        redirect: 'error',
        signal: options?.signal,
      });
    } catch (error) {
      await markBatchUncertain(batch, error instanceof Error ? error.message : 'Lỗi kết nối khi đồng bộ');
      return {
        sent: batch.length,
        confirmed: 0,
        rejected: 0,
        needsReview: 0,
        uncertain: batch.length,
        blockedByDependency,
        scopeChangedPostSend: !isSyncContextStillLive(execCtx),
      };
    }

    if (!response.ok) {
      const isAuthErr = response.status === 401 || response.status === 403;
      const msg = isAuthErr
        ? `Máy chủ từ chối xác thực khi đồng bộ (HTTP ${response.status}).`
        : `Máy chủ trả về HTTP ${response.status} khi đồng bộ theo lô.`;
      await markBatchUncertain(batch, msg, response.status);
      return {
        sent: batch.length,
        confirmed: 0,
        rejected: 0,
        needsReview: 0,
        uncertain: batch.length,
        blockedByDependency,
        authFailed: isAuthErr,
        httpStatus: response.status,
        scopeChangedPostSend: !isSyncContextStillLive(execCtx),
      };
    }

    let validated: OfflineSyncBatchResponse;
    try {
      const parsed = (await response.json()) as unknown;
      validated = validateSyncBatchResponse(parsed, canonicalBundle.session.sessionId, expectedIds);
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Phản hồi đồng bộ không hợp lệ.';
      await markBatchUncertain(batch, msg, response.status);
      return {
        sent: batch.length,
        confirmed: 0,
        rejected: 0,
        needsReview: 0,
        uncertain: batch.length,
        blockedByDependency,
        scopeChangedPostSend: !isSyncContextStillLive(execCtx),
      };
    }

    const byClientEventId = new Map<string, JournalRecord>();
    for (const r of batch) {
      byClientEventId.set(r.clientEventId!.toLowerCase(), r);
    }

    let confirmed = 0;
    let rejected = 0;
    let needsReview = 0;
    let uncertain = 0;

    // MOB062-F02 (T09): Build ALL batch journal updates and commit them in ONE atomic SQLite transaction!
    const atomicUpdates: { localTxId: string; updater: (cur: JournalRecord) => JournalPatch }[] = [];

    for (const item of validated.results) {
      const rec = byClientEventId.get(item.clientEventId.toLowerCase())!;
      if (item.status === 'ACCEPTED') {
        if (!item.createdId) {
          uncertain += 1;
          atomicUpdates.push({
            localTxId: rec.localTxId,
            updater: () => ({
              state: 'UNCERTAIN',
              reasonCode: item.reasonCode ?? 'MISSING_CREATED_ID',
              lastError: 'Phản hồi ACCEPTED thiếu createdId hợp lệ; giữ trạng thái chưa xác nhận.',
              appendAttempt: {
                attemptedAt: new Date().toISOString(),
                outcome: 'UNCERTAIN',
                httpStatus: response.status,
                reasonCode: 'MISSING_CREATED_ID',
                note: item.note,
              },
            }),
          });
        } else {
          confirmed += 1;
          atomicUpdates.push({
            localTxId: rec.localTxId,
            updater: () => ({
              state: 'CONFIRMED',
              reconciliationStatus: 'RECONCILED',
              createdDomainEntityId: item.createdId,
              serverReceived: true,
              reasonCode: item.reasonCode,
              lastError: null,
              appendAttempt: {
                attemptedAt: new Date().toISOString(),
                outcome: 'CONFIRMED',
                httpStatus: response.status,
                reasonCode: item.reasonCode,
                note: item.note,
              },
            }),
          });
        }
      } else if (item.status === 'DUPLICATE') {
        if (item.originalOutcome === 'ACCEPTED') {
          if (!item.createdId) {
            uncertain += 1;
            atomicUpdates.push({
              localTxId: rec.localTxId,
              updater: () => ({
                state: 'UNCERTAIN',
                reasonCode: item.reasonCode ?? 'MISSING_CREATED_ID',
                lastError: 'Phản hồi DUPLICATE(ACCEPTED) thiếu createdId hợp lệ; giữ trạng thái chưa xác nhận.',
                appendAttempt: {
                  attemptedAt: new Date().toISOString(),
                  outcome: 'UNCERTAIN',
                  httpStatus: response.status,
                  reasonCode: 'MISSING_CREATED_ID',
                  note: item.note,
                },
              }),
            });
          } else {
            confirmed += 1;
            atomicUpdates.push({
              localTxId: rec.localTxId,
              updater: () => ({
                state: 'CONFIRMED',
                reconciliationStatus: 'RECONCILED',
                createdDomainEntityId: item.createdId,
                serverReceived: true,
                reasonCode: item.reasonCode,
                lastError: null,
                appendAttempt: {
                  attemptedAt: new Date().toISOString(),
                  outcome: 'DUPLICATE',
                  httpStatus: response.status,
                  reasonCode: item.reasonCode,
                  note: item.note,
                },
              }),
            });
          }
        } else if (item.originalOutcome === 'REJECTED') {
          rejected += 1;
          atomicUpdates.push({
            localTxId: rec.localTxId,
            updater: () => ({
              state: 'REJECTED',
              reconciliationStatus: 'RECONCILED',
              serverReceived: Boolean(item.reasonCode),
              reasonCode: item.reasonCode,
              lastError: item.note ?? 'Sự kiện trùng lặp đã bị từ chối ở lần gửi trước.',
              authoritativeRejection: true,
              appendAttempt: {
                attemptedAt: new Date().toISOString(),
                outcome: 'DUPLICATE',
                httpStatus: response.status,
                reasonCode: item.reasonCode,
                note: item.note,
              },
            }),
          });
        } else if (item.originalOutcome === 'NEEDS_REVIEW') {
          needsReview += 1;
          atomicUpdates.push({
            localTxId: rec.localTxId,
            updater: () => ({
              state: 'NEEDS_REVIEW',
              reconciliationStatus: 'REVIEW_REQUIRED',
              serverReceived: true,
              reasonCode: item.reasonCode,
              lastError: item.note ?? 'Sự kiện trùng lặp đang chờ đối soát trên máy chủ.',
              appendAttempt: {
                attemptedAt: new Date().toISOString(),
                outcome: 'DUPLICATE',
                httpStatus: response.status,
                reasonCode: item.reasonCode,
                note: item.note,
              },
            }),
          });
        } else {
          uncertain += 1;
          atomicUpdates.push({
            localTxId: rec.localTxId,
            updater: () => ({
              state: 'UNCERTAIN',
              reasonCode: item.reasonCode,
              lastError: 'Phản hồi DUPLICATE thiếu originalOutcome hợp lệ; giữ trạng thái chưa xác nhận.',
              appendAttempt: {
                attemptedAt: new Date().toISOString(),
                outcome: 'UNCERTAIN',
                httpStatus: response.status,
                reasonCode: item.reasonCode,
                note: item.note,
              },
            }),
          });
        }
      } else if (item.status === 'REJECTED') {
        rejected += 1;
        atomicUpdates.push({
          localTxId: rec.localTxId,
          updater: () => ({
            state: 'REJECTED',
            reconciliationStatus: 'RECONCILED',
            // MOB07-R05: Never assume `reasonCode` alone proves server inbox persistence on REJECTED.
            serverReceived: false,
            reasonCode: item.reasonCode,
            lastError: item.note ?? 'Sự kiện bị máy chủ từ chối.',
            authoritativeRejection: true,
            appendAttempt: {
              attemptedAt: new Date().toISOString(),
              outcome: 'REJECTED',
              httpStatus: response.status,
              reasonCode: item.reasonCode,
              note: item.note,
            },
          }),
        });
      } else {
        needsReview += 1;
        atomicUpdates.push({
          localTxId: rec.localTxId,
          updater: () => ({
            state: 'NEEDS_REVIEW',
            reconciliationStatus: 'REVIEW_REQUIRED',
            serverReceived: true,
            reasonCode: item.reasonCode,
            lastError: item.note ?? 'Sự kiện cần đối soát thủ công trên máy chủ.',
            appendAttempt: {
              attemptedAt: new Date().toISOString(),
              outcome: 'NEEDS_REVIEW',
              httpStatus: response.status,
              reasonCode: item.reasonCode,
              note: item.note,
            },
          }),
        });
      }
    }

    await updateBatchJournalRecordsAtomic(atomicUpdates);

    return {
      sent: batch.length,
      confirmed,
      rejected,
      needsReview,
      uncertain,
      blockedByDependency,
      scopeChangedPostSend: !isSyncContextStillLive(execCtx),
    };
  } finally {
    activeSyncWorkers.delete(key);
  }
}

async function markBatchUncertain(records: JournalRecord[], message: string, httpStatus?: number): Promise<void> {
  await updateBatchJournalRecordsAtomic(
    records.map(rec => ({
      localTxId: rec.localTxId,
      updater: () => ({
        state: 'UNCERTAIN',
        lastError: message,
        appendAttempt: {
          attemptedAt: new Date().toISOString(),
          outcome: 'UNCERTAIN',
          httpStatus,
          note: message,
        },
      }),
    })),
  ).catch(async () => {
    for (const rec of records) {
      await updateDurableJournalRecord(rec.localTxId, () => ({
        state: 'UNCERTAIN',
        lastError: message,
        appendAttempt: {
          attemptedAt: new Date().toISOString(),
          outcome: 'UNCERTAIN',
          httpStatus,
          note: message,
        },
      })).catch(() => {});
    }
  });
}
