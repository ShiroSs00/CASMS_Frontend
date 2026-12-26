import { create } from 'zustand';

import { ApiError } from '@/lib/api';

import { decryptVaultJson, encryptVaultJson, generateSecureUuidV4 } from './crypto-vault';
import {
  getEncryptedSqliteDriver,
  runSerializedDbTransaction,
  type SqliteRow,
  type SqliteTxExecutor,
} from './encrypted-sqlite-store';

/**
 * MOBILE LOCAL transaction states (not Backend enum values).
 */
export type LocalTxState =
  | 'DRAFT'
  | 'READY'
  | 'SENDING'
  | 'UNCERTAIN'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'NEEDS_REVIEW'
  | 'RECONCILIATION_REQUIRED';

export type TxPrincipalType = 'DEVICE' | 'HUMAN';

export type TxOperationKind =
  | 'ONLINE_SERVICE_USAGE'
  | 'ONLINE_USAGE_REVERSAL'
  | 'ONLINE_CHECK_IN'
  | 'ONLINE_ATTENDANCE'
  | 'OFFLINE_SERVICE_USAGE'
  | 'OFFLINE_ATTENDANCE'
  | 'OFFLINE_CHECK_IN';

export type TxAttemptRecord = {
  attemptedAt: string;
  outcome: 'SENT' | 'CONFIRMED' | 'UNCERTAIN' | 'REJECTED' | 'NEEDS_REVIEW' | 'DUPLICATE';
  httpStatus?: number;
  reasonCode?: string | null;
  note?: string | null;
};

export type JournalRecord = {
  localTxId: string;
  clientEventId: string | null;
  apiUrl: string;
  principalType: TxPrincipalType;
  principalId: string;
  cruiseId: string;
  shipId: string | null;
  operationKind: TxOperationKind;
  state: LocalTxState;
  reconciliationStatus: 'NONE' | 'PENDING' | 'RECONCILED' | 'REVIEW_REQUIRED';
  capturedAt: string;
  createdAtMs: number;
  updatedAtMs: number;
  payload: Record<string, unknown>;
  attempts: TxAttemptRecord[];
  createdDomainEntityId: string | null;
  offlineSessionId: string | null;
  offlineSnapshotId: string | null;
  /** FIX-16 (D05): True ONLY when authoritative Backend response confirmed the server recorded this event. */
  serverReceived?: boolean;
  reasonCode: string | null;
  lastError: string | null;
};

const UNRESOLVED_STATES = new Set<LocalTxState>([
  'DRAFT',
  'READY',
  'SENDING',
  'UNCERTAIN',
  'NEEDS_REVIEW',
  'RECONCILIATION_REQUIRED',
]);

export function isUnresolvedTxState(state: LocalTxState): boolean {
  return UNRESOLVED_STATES.has(state);
}

const CLOCK_HWM_NS = 'clock_hwm_v1';

/**
 * MOB062-F02: Persists monotonic clock high-water mark encrypted in SQLite so app restart
 * NEVER resets clock rollback detection for offline capture.
 */
export async function readClockHighWaterMarkMs(apiUrl: string): Promise<number> {
  try {
    const db = await getEncryptedSqliteDriver();
    const row = await db.getFirstAsync<SqliteRow>(
      'SELECT * FROM kv_encrypted WHERE namespace = ? AND entry_key = ?',
      [CLOCK_HWM_NS, apiUrl],
    );
    if (!row) return 0;
    const decoded = await decryptVaultJson<{ highWaterMarkMs: number }>(
      String(row.ciphertext_b64),
      `${CLOCK_HWM_NS}|${apiUrl}`,
    );
    return typeof decoded.highWaterMarkMs === 'number' && Number.isFinite(decoded.highWaterMarkMs)
      ? decoded.highWaterMarkMs
      : 0;
  } catch (error) {
    throw classifyStorageError(error);
  }
}

export async function advanceClockHighWaterMarkMs(apiUrl: string, candidateMs: number): Promise<number> {
  try {
    const db = await getEncryptedSqliteDriver();
    return await runSerializedDbTransaction(db, async tx => {
      const row = await tx.getFirstAsync<SqliteRow>(
        'SELECT * FROM kv_encrypted WHERE namespace = ? AND entry_key = ?',
        [CLOCK_HWM_NS, apiUrl],
      );
      let current = 0;
      if (row) {
        const decoded = await decryptVaultJson<{ highWaterMarkMs: number }>(
          String(row.ciphertext_b64),
          `${CLOCK_HWM_NS}|${apiUrl}`,
        );
        if (typeof decoded.highWaterMarkMs === 'number' && Number.isFinite(decoded.highWaterMarkMs)) {
          current = decoded.highWaterMarkMs;
        }
      }
      const next = Math.max(current, candidateMs);
      if (next > current) {
        const cipher = await encryptVaultJson({ highWaterMarkMs: next }, `${CLOCK_HWM_NS}|${apiUrl}`);
        await tx.runAsync(
          `INSERT OR REPLACE INTO kv_encrypted (
            namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [CLOCK_HWM_NS, apiUrl, apiUrl, 'clock_hwm', Date.now(), null, cipher],
        );
      }
      return next;
    });
  } catch (error) {
    throw classifyStorageError(error);
  }
}

const SETTLED_HISTORY_LIMIT = 200;

export type JournalPatch = {
  state: LocalTxState;
  reconciliationStatus?: JournalRecord['reconciliationStatus'];
  appendAttempt?: TxAttemptRecord;
  createdDomainEntityId?: string | null;
  serverReceived?: boolean;
  reasonCode?: string | null;
  lastError?: string | null;
  authoritativeRejection?: boolean;
};

type JournalUiSummaryState = {
  storageHealthy: boolean;
  storageError: string | null;
  lastRecoveryAtMs: number | null;
  recoveredSendingCount: number;
};

export const useTransactionJournalHealth = create<JournalUiSummaryState>(() => ({
  storageHealthy: true,
  storageError: null,
  lastRecoveryAtMs: null,
  recoveredSendingCount: 0,
}));

/**
 * FIX-02: Authenticate ALL immutable transaction metadata (including clientEventId, cruiseId, operationKind)
 * in the AES-256-GCM AAD so altered SQLite metadata columns fail decryption.
 */
function aadForRecord(meta: {
  localTxId: string;
  clientEventId: string | null;
  apiUrl: string;
  principalType: TxPrincipalType;
  principalId: string;
  cruiseId: string;
  operationKind: TxOperationKind;
}): string {
  return [
    'tx_journal:v2',
    meta.localTxId,
    meta.clientEventId ?? 'null',
    meta.apiUrl,
    meta.principalType,
    meta.principalId,
    meta.cruiseId,
    meta.operationKind,
  ].join('|');
}

function classifyStorageError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const msg = error instanceof Error ? error.message : String(error);
  if (/UNIQUE constraint/i.test(msg)) {
    return new ApiError('Mã giao dịch cục bộ bị trùng lặp.', 409, 'DUPLICATE_TX_ID');
  }
  if (/FULL/i.test(msg)) {
    useTransactionJournalHealth.setState({ storageHealthy: false, storageError: 'Bộ nhớ thiết bị đã đầy.' });
    return new ApiError('Bộ nhớ thiết bị đã đầy; tạm khóa ghi nhận giao dịch.', 500, 'STORAGE_FULL');
  }
  if (/CORRUPT|malformed/i.test(msg)) {
    useTransactionJournalHealth.setState({ storageHealthy: false, storageError: 'Cơ sở dữ liệu cục bộ bị hỏng.' });
    return new ApiError('Cơ sở dữ liệu cục bộ bị hỏng; tạm khóa ghi nhận giao dịch.', 500, 'STORAGE_CORRUPT');
  }
  if (/BUSY|timeout/i.test(msg)) {
    return new ApiError('Thao tác lưu giao dịch cục bộ quá thời gian chờ.', 500, 'STORAGE_TIMEOUT');
  }
  return new ApiError('Không thể lưu giao dịch vào kho mã hóa cục bộ.', 500, 'STORAGE_UNAVAILABLE');
}

async function decodeRow(row: SqliteRow): Promise<JournalRecord> {
  const localTxId = String(row.local_tx_id);
  const clientEventId = row.client_event_id ? String(row.client_event_id) : null;
  const apiUrl = String(row.api_url);
  const principalType = String(row.principal_type) as TxPrincipalType;
  const principalId = String(row.principal_id);
  const cruiseId = String(row.cruise_id);
  const operationKind = String(row.operation_kind) as TxOperationKind;
  const cipher = String(row.ciphertext_b64);
  const aad = aadForRecord({ localTxId, clientEventId, apiUrl, principalType, principalId, cruiseId, operationKind });
  const secret = await decryptVaultJson<{
    shipId: string | null;
    capturedAt: string;
    payload: Record<string, unknown>;
    attempts: TxAttemptRecord[];
    createdDomainEntityId: string | null;
    offlineSessionId: string | null;
    offlineSnapshotId: string | null;
    serverReceived?: boolean;
    state?: LocalTxState;
    reconciliationStatus?: JournalRecord['reconciliationStatus'];
    reasonCode: string | null;
    lastError: string | null;
  }>(cipher, aad);

  const colState = String(row.state) as LocalTxState;
  const colReconcile = String(row.reconciliation_status) as JournalRecord['reconciliationStatus'];
  if (secret.state && secret.state !== colState) {
    throw new ApiError('Phát hiện sai lệch toàn vẹn trạng thái nhật ký giao dịch cục bộ.', 500, 'STORAGE_CORRUPT');
  }
  if (secret.reconciliationStatus && secret.reconciliationStatus !== colReconcile) {
    throw new ApiError('Phát hiện sai lệch toàn vẹn trạng thái đối soát cục bộ.', 500, 'STORAGE_CORRUPT');
  }

  return {
    localTxId,
    clientEventId,
    apiUrl,
    principalType,
    principalId,
    cruiseId,
    shipId: secret.shipId,
    operationKind,
    state: colState,
    reconciliationStatus: colReconcile,
    capturedAt: secret.capturedAt,
    createdAtMs: Number(row.created_at_ms),
    updatedAtMs: Number(row.updated_at_ms),
    payload: secret.payload,
    attempts: secret.attempts,
    createdDomainEntityId: secret.createdDomainEntityId,
    offlineSessionId: secret.offlineSessionId,
    offlineSnapshotId: secret.offlineSnapshotId,
    serverReceived: Boolean(secret.serverReceived),
    reasonCode: secret.reasonCode,
    lastError: secret.lastError,
  };
}

export type LogicalConflictSpec =
  | { kind: 'SERVICE_USAGE'; cruiseOfferingId: string }
  | { kind: 'ATTENDANCE'; cruiseOfferingId: string; offeringWindowId: string }
  | { kind: 'CHECK_IN'; bookingPassengerId: string };

const IN_FLIGHT_OR_UNCERTAIN_STATES: ReadonlySet<LocalTxState> = new Set([
  'SENDING',
  'UNCERTAIN',
  'NEEDS_REVIEW',
  'RECONCILIATION_REQUIRED',
]);

function matchesLogicalConflict(
  existing: JournalRecord,
  spec: LogicalConflictSpec,
  incomingClientEventId: string | null,
  incomingOperationKind: TxOperationKind,
): boolean {
  if (!UNRESOLVED_STATES.has(existing.state)) return false;
  if (
    incomingClientEventId
    && existing.clientEventId
    && existing.clientEventId.toLowerCase() === incomingClientEventId.toLowerCase()
  ) {
    return false;
  }
  const incomingIsOffline = incomingOperationKind.startsWith('OFFLINE_');
  const existingIsOffline = existing.operationKind.startsWith('OFFLINE_');

  if (spec.kind === 'SERVICE_USAGE') {
    if (existing.operationKind !== 'ONLINE_SERVICE_USAGE' && existing.operationKind !== 'OFFLINE_SERVICE_USAGE') {
      return false;
    }
    // Multiple queued OFFLINE READY usages for the same offering may coexist;
    // block whenever any matching transaction is in-flight/uncertain OR when ONLINE conflicts with queued OFFLINE.
    if (incomingIsOffline && existingIsOffline && !IN_FLIGHT_OR_UNCERTAIN_STATES.has(existing.state)) {
      return false;
    }
    const req = existing.payload?.request as { cruiseOfferingId?: string } | undefined;
    const env = existing.payload?.envelope as { cruiseOfferingId?: string } | undefined;
    const targetOffering = typeof req?.cruiseOfferingId === 'string'
      ? req.cruiseOfferingId
      : typeof env?.cruiseOfferingId === 'string'
        ? env.cruiseOfferingId
        : typeof existing.payload?.cruiseOfferingId === 'string'
          ? existing.payload.cruiseOfferingId
          : '';
    return targetOffering.toLowerCase() === spec.cruiseOfferingId.toLowerCase();
  }
  if (spec.kind === 'ATTENDANCE') {
    if (existing.operationKind !== 'ONLINE_ATTENDANCE' && existing.operationKind !== 'OFFLINE_ATTENDANCE') {
      return false;
    }
    if (incomingIsOffline && existingIsOffline && !IN_FLIGHT_OR_UNCERTAIN_STATES.has(existing.state)) {
      return false;
    }
    const req = existing.payload?.request as { cruiseOfferingId?: string; offeringWindowId?: string } | undefined;
    const env = existing.payload?.envelope as { cruiseOfferingId?: string; offeringWindowId?: string } | undefined;
    const offId = typeof req?.cruiseOfferingId === 'string'
      ? req.cruiseOfferingId
      : typeof env?.cruiseOfferingId === 'string'
        ? env.cruiseOfferingId
        : typeof existing.payload?.cruiseOfferingId === 'string'
          ? existing.payload.cruiseOfferingId
          : '';
    const winId = typeof req?.offeringWindowId === 'string'
      ? req.offeringWindowId
      : typeof env?.offeringWindowId === 'string'
        ? env.offeringWindowId
        : typeof existing.payload?.offeringWindowId === 'string'
          ? existing.payload.offeringWindowId
          : '';
    return (
      offId.toLowerCase() === spec.cruiseOfferingId.toLowerCase()
      && winId.toLowerCase() === spec.offeringWindowId.toLowerCase()
    );
  }
  if (existing.operationKind !== 'ONLINE_CHECK_IN' && existing.operationKind !== 'OFFLINE_CHECK_IN') {
    return false;
  }
  const paxId = typeof existing.payload?.bookingPassengerId === 'string'
    ? existing.payload.bookingPassengerId
    : ((existing.payload?.envelope as { bookingPassengerId?: string } | undefined)?.bookingPassengerId ?? '');
  return paxId.toLowerCase() === spec.bookingPassengerId.toLowerCase();
}

/**
 * Persists a new encrypted transaction record BEFORE any mutating network call is dispatched.
 * CLEAN-05 (G01): Optionally checks a shared online/offline logical conflict guard ATOMICALLY
 * inside the same serialized SQLite transaction before INSERT.
 */
export async function createDurableJournalRecord(input: {
  localTxId?: string;
  clientEventId: string | null;
  apiUrl: string;
  principalType: TxPrincipalType;
  principalId: string;
  cruiseId: string;
  shipId?: string | null;
  operationKind: TxOperationKind;
  initialState?: LocalTxState;
  capturedAt?: string;
  payload: Record<string, unknown>;
  offlineSessionId?: string | null;
  offlineSnapshotId?: string | null;
  conflictGuard?: LogicalConflictSpec;
}): Promise<JournalRecord> {
  const localTxId = input.localTxId ?? generateSecureUuidV4();
  const nowMs = Date.now();
  const record: JournalRecord = {
    localTxId,
    clientEventId: input.clientEventId,
    apiUrl: input.apiUrl,
    principalType: input.principalType,
    principalId: input.principalId,
    cruiseId: input.cruiseId,
    shipId: input.shipId ?? null,
    operationKind: input.operationKind,
    state: input.initialState ?? 'READY',
    reconciliationStatus: 'NONE',
    capturedAt: input.capturedAt ?? new Date(nowMs).toISOString(),
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    payload: input.payload,
    attempts: [],
    createdDomainEntityId: null,
    offlineSessionId: input.offlineSessionId ?? null,
    offlineSnapshotId: input.offlineSnapshotId ?? null,
    serverReceived: input.initialState === 'CONFIRMED',
    reasonCode: null,
    lastError: null,
  };

  try {
    const db = await getEncryptedSqliteDriver();
    const aad = aadForRecord(record);
    const cipher = await encryptVaultJson(
      {
        shipId: record.shipId,
        capturedAt: record.capturedAt,
        payload: record.payload,
        attempts: record.attempts,
        createdDomainEntityId: record.createdDomainEntityId,
        offlineSessionId: record.offlineSessionId,
        offlineSnapshotId: record.offlineSnapshotId,
        serverReceived: record.serverReceived,
        state: record.state,
        reconciliationStatus: record.reconciliationStatus,
        reasonCode: record.reasonCode,
        lastError: record.lastError,
      },
      aad,
    );
    await runSerializedDbTransaction(db, async tx => {
      // CLEAN-05 (G01): Atomic shared online/offline duplicate guard inside the same SQLite transaction!
      if (input.conflictGuard) {
        const scopedRows = await tx.getAllAsync<SqliteRow>(
          'SELECT * FROM tx_journal WHERE api_url = ? AND principal_type = ? AND principal_id = ?',
          [record.apiUrl, record.principalType, record.principalId],
        );
        for (const row of scopedRows) {
          if (String(row.cruise_id).toLowerCase() !== record.cruiseId.toLowerCase()) continue;
          const existing = await decodeRow(row);
          if (matchesLogicalConflict(existing, input.conflictGuard, record.clientEventId, record.operationKind)) {
            if (input.conflictGuard.kind === 'CHECK_IN') {
              throw new ApiError(
                'Đang có giao dịch check-in (trực tuyến hoặc ngoại tuyến) chưa hoàn tất cho hành khách này. Vui lòng đối soát trước khi tạo mới.',
                409,
                'UNRESOLVED_CHECKIN_BLOCKING',
              );
            }
            throw new ApiError(
              'Đang có giao dịch cùng mục tiêu chưa rõ kết quả (trực tuyến hoặc ngoại tuyến). Vui lòng gửi lại đúng mã giao dịch cũ hoặc đồng bộ trước khi tạo mới.',
              409,
              'UNRESOLVED_TRANSACTION_EXISTS',
            );
          }
        }
      }
      await tx.runAsync(
        `INSERT INTO tx_journal (
          local_tx_id, client_event_id, api_url, principal_type, principal_id, cruise_id,
          operation_kind, state, reconciliation_status, created_at_ms, updated_at_ms, ciphertext_b64
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.localTxId,
          record.clientEventId,
          record.apiUrl,
          record.principalType,
          record.principalId,
          record.cruiseId,
          record.operationKind,
          record.state,
          record.reconciliationStatus,
          record.createdAtMs,
          record.updatedAtMs,
          cipher,
        ],
      );
    });
    useTransactionJournalHealth.setState({ storageHealthy: true, storageError: null });
    return record;
  } catch (error) {
    throw classifyStorageError(error);
  }
}

async function applySingleUpdateInTx(
  tx: SqliteTxExecutor,
  localTxId: string,
  updater: (current: JournalRecord) => JournalPatch,
): Promise<JournalRecord> {
  const row = await tx.getFirstAsync<SqliteRow>('SELECT * FROM tx_journal WHERE local_tx_id = ?', [localTxId]);
  if (!row) {
    throw new ApiError('Không tìm thấy bản ghi giao dịch trong nhật ký cục bộ.', 404, 'TX_NOT_FOUND');
  }
  const current = await decodeRow(row);
  const patch = updater(current);

  let nextState = patch.state;
  // FIX-02: CONFIRMED is terminal — stale callbacks NEVER downgrade a confirmed record.
  if (current.state === 'CONFIRMED' && nextState !== 'CONFIRMED') {
    nextState = 'CONFIRMED';
  }
  // Monotonic uncertainty guard: never erase an earlier UNCERTAIN/RECONCILIATION_REQUIRED outcome with a non-authoritative REJECTED.
  if (
    (current.state === 'UNCERTAIN' || current.state === 'RECONCILIATION_REQUIRED')
    && nextState === 'REJECTED'
    && !patch.authoritativeRejection
  ) {
    nextState = current.state;
  }

  const nextServerReceived =
    nextState === 'CONFIRMED'
      ? true
      : Boolean(patch.serverReceived !== undefined ? patch.serverReceived : current.serverReceived);

  const next: JournalRecord = {
    ...current,
    state: nextState,
    reconciliationStatus: patch.reconciliationStatus ?? current.reconciliationStatus,
    updatedAtMs: Date.now(),
    attempts: patch.appendAttempt ? [...current.attempts, patch.appendAttempt] : current.attempts,
    createdDomainEntityId:
      patch.createdDomainEntityId !== undefined ? patch.createdDomainEntityId : current.createdDomainEntityId,
    serverReceived: nextServerReceived,
    reasonCode: patch.reasonCode !== undefined ? patch.reasonCode : current.reasonCode,
    lastError: patch.lastError !== undefined ? patch.lastError : current.lastError,
  };

  const aad = aadForRecord(next);
  const cipher = await encryptVaultJson(
    {
      shipId: next.shipId,
      capturedAt: next.capturedAt,
      payload: next.payload,
      attempts: next.attempts,
      createdDomainEntityId: next.createdDomainEntityId,
      offlineSessionId: next.offlineSessionId,
      offlineSnapshotId: next.offlineSnapshotId,
      serverReceived: next.serverReceived,
      state: next.state,
      reconciliationStatus: next.reconciliationStatus,
      reasonCode: next.reasonCode,
      lastError: next.lastError,
    },
    aad,
  );
  await tx.runAsync(
    'UPDATE tx_journal SET state = ?, reconciliation_status = ?, updated_at_ms = ?, ciphertext_b64 = ? WHERE local_tx_id = ?',
    [next.state, next.reconciliationStatus, next.updatedAtMs, cipher, next.localTxId],
  );
  if (next.clientEventId && next.serverReceived) {
    await tx.runAsync(
      `INSERT OR REPLACE INTO reconciliation_ledger (
        event_id, api_url, principal_type, principal_id, cruise_id, operation_kind, server_received, recorded_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      [
        next.clientEventId,
        next.apiUrl,
        next.principalType,
        next.principalId,
        next.cruiseId,
        next.operationKind,
        next.updatedAtMs,
      ],
    );
  }
  return next;
}

/**
 * Atomically updates an existing journal record while enforcing monotonic uncertainty:
 * an UNCERTAIN / RECONCILIATION_REQUIRED record can NEVER be downgraded to REJECTED by a non-authoritative transport error.
 */
export async function updateDurableJournalRecord(
  localTxId: string,
  updater: (current: JournalRecord) => JournalPatch,
): Promise<JournalRecord> {
  try {
    const db = await getEncryptedSqliteDriver();
    return await runSerializedDbTransaction(db, tx => applySingleUpdateInTx(tx, localTxId, updater));
  } catch (error) {
    throw classifyStorageError(error);
  }
}

/**
 * MOB062-F02: Atomically commits a batch of journal updates and reconciliation_ledger inserts
 * inside ONE exclusive SQLite transaction. Any mid-batch failure rolls back the entire batch.
 */
export async function updateBatchJournalRecordsAtomic(
  updates: { localTxId: string; updater: (current: JournalRecord) => JournalPatch }[],
): Promise<JournalRecord[]> {
  if (updates.length === 0) return [];
  try {
    const db = await getEncryptedSqliteDriver();
    return await runSerializedDbTransaction(db, async tx => {
      const results: JournalRecord[] = [];
      for (const item of updates) {
        results.push(await applySingleUpdateInTx(tx, item.localTxId, item.updater));
      }
      return results;
    });
  } catch (error) {
    throw classifyStorageError(error);
  }
}

export async function listUnresolvedJournalRecords(scope: {
  apiUrl: string;
  principalType: TxPrincipalType;
  principalId: string;
  cruiseId?: string;
}): Promise<JournalRecord[]> {
  const all = await listScopedJournalRecords(scope);
  return all.filter(r => UNRESOLVED_STATES.has(r.state));
}

/**
 * Cold-restart recovery: transitions any interrupted SENDING records to UNCERTAIN
 * so an app crash mid-flight never loses or silently duplicates an event.
 */
export async function recoverInterruptedTransactions(): Promise<number> {
  try {
    const db = await getEncryptedSqliteDriver();
    const sendingRows = await db.getAllAsync<SqliteRow>('SELECT * FROM tx_journal WHERE state = ?', ['SENDING']);
    let recovered = 0;
    for (const row of sendingRows) {
      const rec = await decodeRow(row);
      await updateDurableJournalRecord(rec.localTxId, cur => ({
        state: 'UNCERTAIN',
        reconciliationStatus: cur.operationKind === 'ONLINE_CHECK_IN' ? 'PENDING' : cur.reconciliationStatus,
        appendAttempt: {
          attemptedAt: new Date().toISOString(),
          outcome: 'UNCERTAIN',
          reasonCode: 'APP_RESTART_RECOVERY',
          note: 'Ứng dụng khởi động lại khi giao dịch đang gửi; chuyển sang trạng thái chưa xác nhận.',
        },
        lastError: 'Ứng dụng đã dừng khi giao dịch đang gửi; cần đối chiếu hoặc gửi lại đúng mã giao dịch.',
      }));
      recovered += 1;
    }
    useTransactionJournalHealth.setState({
      storageHealthy: true,
      storageError: null,
      lastRecoveryAtMs: Date.now(),
      recoveredSendingCount: recovered,
    });
    return recovered;
  } catch (error) {
    throw classifyStorageError(error);
  }
}

/**
 * Lists journal records strictly scoped to (apiUrl, principalType, principalId) and optional cruiseId.
 * Guarantees zero cross-principal or cross-environment data leakage.
 */
export async function listScopedJournalRecords(scope: {
  apiUrl: string;
  principalType: TxPrincipalType;
  principalId: string;
  cruiseId?: string;
}): Promise<JournalRecord[]> {
  try {
    const db = await getEncryptedSqliteDriver();
    const rows = await db.getAllAsync<SqliteRow>(
      'SELECT * FROM tx_journal WHERE api_url = ? AND principal_type = ? AND principal_id = ?',
      [scope.apiUrl, scope.principalType, scope.principalId],
    );
    const decoded: JournalRecord[] = [];
    for (const row of rows) {
      const rec = await decodeRow(row);
      if (scope.cruiseId && rec.cruiseId.toLowerCase() !== scope.cruiseId.toLowerCase()) {
        continue;
      }
      decoded.push(rec);
    }
    return decoded;
  } catch (error) {
    throw classifyStorageError(error);
  }
}

export async function getJournalRecordById(localTxId: string): Promise<JournalRecord | null> {
  try {
    const db = await getEncryptedSqliteDriver();
    const row = await db.getFirstAsync<SqliteRow>('SELECT * FROM tx_journal WHERE local_tx_id = ?', [localTxId]);
    if (!row) return null;
    return await decodeRow(row);
  } catch (error) {
    throw classifyStorageError(error);
  }
}

export async function listReconciliationLedgerEventIds(scope: {
  apiUrl: string;
  principalType: TxPrincipalType;
  principalId: string;
  cruiseId: string;
  operationKinds: Set<string>;
}): Promise<string[]> {
  try {
    const db = await getEncryptedSqliteDriver();
    const rows = await db.getAllAsync<SqliteRow>(
      'SELECT * FROM reconciliation_ledger WHERE api_url = ? AND principal_type = ? AND principal_id = ? AND cruise_id = ?',
      [scope.apiUrl, scope.principalType, scope.principalId, scope.cruiseId],
    );
    return rows
      .filter(r => Number(r.server_received) === 1 && scope.operationKinds.has(String(r.operation_kind)))
      .map(r => String(r.event_id));
  } catch (error) {
    throw classifyStorageError(error);
  }
}

export async function findJournalRecordByClientEventId(
  clientEventId: string,
  operationKind: TxOperationKind,
  scope: { apiUrl: string; principalType: TxPrincipalType; principalId: string },
): Promise<JournalRecord | null> {
  const all = await listScopedJournalRecords(scope);
  return (
    all.find(
      r =>
        r.operationKind === operationKind
        && r.clientEventId !== null
        && r.clientEventId.toLowerCase() === clientEventId.toLowerCase(),
    ) ?? null
  );
}

const OFFLINE_SESSION_KV_NS = 'offline_session_v2';

function isCheckinOperationKind(kind: TxOperationKind): boolean {
  return kind === 'OFFLINE_CHECK_IN' || kind === 'ONLINE_CHECK_IN';
}

async function collectProtectedCheckinCruisesInTx(
  tx: SqliteTxExecutor,
  apiUrl: string,
  nowMs: number,
): Promise<{ activeSessionCruiseIds: Set<string>; protectAllCheckins: boolean }> {
  const activeSessionCruiseIds = new Set<string>();
  let protectAllCheckins = false;
  const rows = await tx.getAllAsync<SqliteRow>(
    'SELECT entry_key, expires_at_ms, ciphertext_b64 FROM kv_encrypted WHERE namespace = ? AND api_url = ?',
    [OFFLINE_SESSION_KV_NS, apiUrl],
  );
  for (const row of rows) {
    const expiresAtMs = row.expires_at_ms === null || row.expires_at_ms === undefined
      ? null
      : Number(row.expires_at_ms);
    if (expiresAtMs !== null && Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) {
      continue;
    }
    try {
      const entryKey = String(row.entry_key);
      const bundle = await decryptVaultJson<{
        session?: { cruiseId?: unknown; uploadValidUntil?: unknown };
        snapshot?: { metadata?: { cruiseId?: unknown; captureValidUntil?: unknown } };
      }>(String(row.ciphertext_b64), `${OFFLINE_SESSION_KV_NS}|${entryKey}`);
      const captureUntil = typeof bundle?.snapshot?.metadata?.captureValidUntil === 'string'
        ? Date.parse(bundle.snapshot.metadata.captureValidUntil)
        : Number.NaN;
      const uploadUntil = typeof bundle?.session?.uploadValidUntil === 'string'
        ? Date.parse(bundle.session.uploadValidUntil)
        : Number.NaN;
      const stillValid =
        (!Number.isFinite(captureUntil) && !Number.isFinite(uploadUntil))
        || (Number.isFinite(captureUntil) && captureUntil > nowMs)
        || (Number.isFinite(uploadUntil) && uploadUntil > nowMs);
      if (!stillValid) continue;
      const cruiseId =
        typeof bundle?.session?.cruiseId === 'string'
          ? bundle.session.cruiseId.trim().toLowerCase()
          : typeof bundle?.snapshot?.metadata?.cruiseId === 'string'
            ? bundle.snapshot.metadata.cruiseId.trim().toLowerCase()
            : '';
      if (cruiseId) {
        activeSessionCruiseIds.add(cruiseId);
      } else {
        // Fail closed: retained session lacks cruiseId metadata.
        protectAllCheckins = true;
      }
    } catch {
      // Fail closed: cannot verify which cruise a retained session covers.
      protectAllCheckins = true;
    }
  }
  return { activeSessionCruiseIds, protectAllCheckins };
}

/**
 * Bounded audit history maintenance (MOB-10.1 R01 hardened):
 * - Evaluates state, cross-principal (HUMAN + DEVICE) dependencies, and retained offline sessions
 *   atomically INSIDE a serialized SQLite transaction.
 * - NEVER deletes any unresolved record or reconciliation_ledger rows.
 * - NEVER deletes any check-in record still referenced by an unresolved record (any principal/session)
 *   or belonging to a cruise with an active/retained offline session snapshot.
 */
export async function pruneSettledJournalHistory(scope: {
  apiUrl: string;
  principalType: TxPrincipalType;
  principalId: string;
  maxSettled?: number;
  nowMs?: number;
}): Promise<number> {
  const limit = Math.max(10, scope.maxSettled ?? SETTLED_HISTORY_LIMIT);
  const nowMs = scope.nowMs ?? Date.now();
  const db = await getEncryptedSqliteDriver();
  let deleted = 0;

  await runSerializedDbTransaction(db, async tx => {
    // Re-read ALL journal rows for this apiUrl inside the serialized transaction so
    // cross-principal (HUMAN <-> DEVICE), cross-session dependencies, and concurrent state
    // transitions are evaluated atomically before any DELETE.
    const allRows = await tx.getAllAsync<SqliteRow>(
      'SELECT * FROM tx_journal WHERE api_url = ?',
      [scope.apiUrl],
    );
    const allRecords: JournalRecord[] = [];
    for (const row of allRows) {
      allRecords.push(await decodeRow(row));
    }

    const referencedLocalTxIds = new Set<string>();
    const cruisesWithUnindexedPendingCheckinDep = new Set<string>();
    for (const rec of allRecords) {
      if (!UNRESOLVED_STATES.has(rec.state)) continue;
      const depTxId = typeof rec.payload.pendingCheckinLocalTxId === 'string'
        ? rec.payload.pendingCheckinLocalTxId.trim()
        : '';
      if (depTxId) {
        referencedLocalTxIds.add(depTxId.toLowerCase());
      } else if (rec.payload.pendingCheckinDependency === true) {
        cruisesWithUnindexedPendingCheckinDep.add(rec.cruiseId.toLowerCase());
      }
    }

    const { activeSessionCruiseIds, protectAllCheckins } = await collectProtectedCheckinCruisesInTx(
      tx,
      scope.apiUrl,
      nowMs,
    );

    const scopedSettled = allRecords
      .filter(
        r =>
          r.principalType === scope.principalType
          && r.principalId.toLowerCase() === scope.principalId.toLowerCase()
          && !UNRESOLVED_STATES.has(r.state),
      )
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);

    if (scopedSettled.length <= limit) return;
    const candidates = scopedSettled.slice(limit);

    for (const rec of candidates) {
      if (UNRESOLVED_STATES.has(rec.state)) continue;
      if (referencedLocalTxIds.has(rec.localTxId.toLowerCase())) continue;
      if (isCheckinOperationKind(rec.operationKind)) {
        if (
          protectAllCheckins
          || activeSessionCruiseIds.has(rec.cruiseId.toLowerCase())
          || cruisesWithUnindexedPendingCheckinDep.has(rec.cruiseId.toLowerCase())
        ) {
          continue;
        }
      }

      if (rec.clientEventId && rec.serverReceived) {
        await tx.runAsync(
          `INSERT OR REPLACE INTO reconciliation_ledger (
            event_id, api_url, principal_type, principal_id, cruise_id, operation_kind, server_received, recorded_at_ms
          ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
          [
            rec.clientEventId,
            rec.apiUrl,
            rec.principalType,
            rec.principalId,
            rec.cruiseId,
            rec.operationKind,
            rec.updatedAtMs,
          ],
        );
      }
      const res = await tx.runAsync(
        `DELETE FROM tx_journal WHERE local_tx_id = ? AND state IN ('CONFIRMED', 'REJECTED')`,
        [rec.localTxId],
      );
      deleted += res.changes;
    }
  });

  return deleted;
}
