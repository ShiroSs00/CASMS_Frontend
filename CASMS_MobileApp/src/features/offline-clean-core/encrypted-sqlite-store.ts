import { ApiError } from '@/lib/api';

import { registerExistingEncryptedRowsCheck } from './crypto-vault';

const DB_NAME = 'casms_clean_core_offline_v1.db';
export const SCHEMA_VERSION = 2;

/**
 * FIX-01 (D07): Connection-level PRAGMAs MUST run OUTSIDE any SQLite transaction
 * ("cannot change into wal mode from within a transaction").
 */
export const SQLITE_CONNECTION_PRAGMAS = [
  'PRAGMA journal_mode = WAL;',
  'PRAGMA synchronous = FULL;',
  'PRAGMA foreign_keys = ON;',
  'PRAGMA busy_timeout = 5000;',
] as const;

export const SQLITE_MIGRATION_V2_SQL = `
  CREATE TABLE IF NOT EXISTS tx_journal (
    local_tx_id TEXT PRIMARY KEY NOT NULL,
    client_event_id TEXT,
    api_url TEXT NOT NULL,
    principal_type TEXT NOT NULL,
    principal_id TEXT NOT NULL,
    cruise_id TEXT NOT NULL,
    operation_kind TEXT NOT NULL,
    state TEXT NOT NULL,
    reconciliation_status TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    ciphertext_b64 TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_journal_client_op
    ON tx_journal (client_event_id, operation_kind)
    WHERE client_event_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_tx_journal_scope
    ON tx_journal (api_url, principal_type, principal_id, cruise_id);
  CREATE TABLE IF NOT EXISTS kv_encrypted (
    namespace TEXT NOT NULL,
    entry_key TEXT NOT NULL,
    api_url TEXT NOT NULL,
    principal_id TEXT NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    expires_at_ms INTEGER,
    ciphertext_b64 TEXT NOT NULL,
    PRIMARY KEY (namespace, entry_key)
  );
  CREATE TABLE IF NOT EXISTS reconciliation_ledger (
    event_id TEXT NOT NULL,
    api_url TEXT NOT NULL,
    principal_type TEXT NOT NULL,
    principal_id TEXT NOT NULL,
    cruise_id TEXT NOT NULL,
    operation_kind TEXT NOT NULL,
    server_received INTEGER NOT NULL DEFAULT 0,
    recorded_at_ms INTEGER NOT NULL,
    PRIMARY KEY (event_id, api_url, principal_type, principal_id, cruise_id)
  );
  PRAGMA user_version = ${SCHEMA_VERSION};
`;

export type SqliteRow = Record<string, unknown>;

export type SqliteTxExecutor = {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  getFirstAsync<T extends SqliteRow>(sql: string, params?: unknown[]): Promise<T | null>;
  getAllAsync<T extends SqliteRow>(sql: string, params?: unknown[]): Promise<T[]>;
};

export type SqliteDriver = SqliteTxExecutor & {
  withTransactionAsync<T>(fn: (tx: SqliteTxExecutor) => Promise<T>): Promise<T>;
};

let customDriver: SqliteDriver | null = null;
let nativeDbPromise: Promise<SqliteDriver> | null = null;
let initializedDriver: SqliteDriver | null = null;
let initPromise: Promise<SqliteDriver> | null = null;
let txQueue: Promise<unknown> = Promise.resolve();

/**
 * FIX-01 + MOB062-F02: Serialized exclusive transaction coordinator passing a
 * transaction-scoped executor (`tx`) to the callback so every query executes on the active transaction handle.
 */
export function runSerializedDbTransaction<T>(
  driver: SqliteDriver,
  fn: (tx: SqliteTxExecutor) => Promise<T>,
): Promise<T> {
  const run = txQueue.then(() => driver.withTransactionAsync(tx => fn(tx ?? driver)));
  txQueue = run.catch(() => {});
  return run;
}

export function __setSqliteDriverForTest(driver: SqliteDriver | null): void {
  customDriver = driver;
  nativeDbPromise = null;
  initializedDriver = null;
  initPromise = null;
  txQueue = Promise.resolve();
}

/**
 * In-memory SQLite-compatible transactional driver for fast unit tests
 * (real SQLite file validation is additionally executed via node:sqlite in mob061-storage-integration.test.mjs).
 */
export function createInMemorySqliteDriver(initialSnapshot?: {
  txJournal?: Map<string, SqliteRow>;
  kvEncrypted?: Map<string, SqliteRow>;
  ledger?: Map<string, SqliteRow>;
  userVersion?: number;
}): {
  driver: SqliteDriver;
  snapshot: () => {
    txJournal: Map<string, SqliteRow>;
    kvEncrypted: Map<string, SqliteRow>;
    ledger: Map<string, SqliteRow>;
    userVersion: number;
  };
  setFault: (fault: 'none' | 'storage_full' | 'corrupt' | 'timeout') => void;
} {
  let txJournal = new Map<string, SqliteRow>(initialSnapshot?.txJournal ?? []);
  let kvEncrypted = new Map<string, SqliteRow>(initialSnapshot?.kvEncrypted ?? []);
  let ledger = new Map<string, SqliteRow>(initialSnapshot?.ledger ?? []);
  let userVersion = initialSnapshot?.userVersion ?? 0;
  let activeFault: 'none' | 'storage_full' | 'corrupt' | 'timeout' = 'none';
  let inTransaction = false;

  function checkFault(isWrite: boolean) {
    if (activeFault === 'corrupt') {
      throw new Error('SQLITE_CORRUPT: database disk image is malformed');
    }
    if (activeFault === 'timeout') {
      throw new Error('SQLITE_BUSY: native storage operation timed out');
    }
    if (isWrite && activeFault === 'storage_full') {
      throw new Error('SQLITE_FULL: database or disk is full');
    }
  }

  const driver: SqliteDriver = {
    async execAsync(sql: string) {
      checkFault(true);
      if (inTransaction && /PRAGMA\s+journal_mode\s*=/i.test(sql)) {
        throw new Error('cannot change into wal mode from within a transaction');
      }
      const match = /PRAGMA\s+user_version\s*=\s*(\d+)/i.exec(sql);
      if (match) {
        userVersion = Number(match[1]);
      }
    },
    async runAsync(sql: string, params: unknown[] = []) {
      checkFault(true);
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (/^INSERT INTO tx_journal/i.test(normalized)) {
        const [
          local_tx_id,
          client_event_id,
          api_url,
          principal_type,
          principal_id,
          cruise_id,
          operation_kind,
          state,
          reconciliation_status,
          created_at_ms,
          updated_at_ms,
          ciphertext_b64,
        ] = params;
        const idKey = String(local_tx_id);
        if (txJournal.has(idKey)) {
          throw new Error('UNIQUE constraint failed: tx_journal.local_tx_id');
        }
        if (client_event_id !== null && client_event_id !== undefined) {
          for (const row of txJournal.values()) {
            if (row.client_event_id === client_event_id && row.operation_kind === operation_kind) {
              throw new Error('UNIQUE constraint failed: tx_journal.client_event_id');
            }
          }
        }
        txJournal.set(idKey, {
          local_tx_id,
          client_event_id,
          api_url,
          principal_type,
          principal_id,
          cruise_id,
          operation_kind,
          state,
          reconciliation_status,
          created_at_ms,
          updated_at_ms,
          ciphertext_b64,
        });
        return { changes: 1 };
      }
      if (/^UPDATE tx_journal SET state = \?, reconciliation_status = \?, updated_at_ms = \?, ciphertext_b64 = \? WHERE local_tx_id = \?/i.test(normalized)) {
        const [state, reconciliation_status, updated_at_ms, ciphertext_b64, local_tx_id] = params;
        const row = txJournal.get(String(local_tx_id));
        if (!row) return { changes: 0 };
        txJournal.set(String(local_tx_id), {
          ...row,
          state,
          reconciliation_status,
          updated_at_ms,
          ciphertext_b64,
        });
        return { changes: 1 };
      }
      if (/^DELETE FROM tx_journal WHERE local_tx_id = \?/i.test(normalized)) {
        const existed = txJournal.delete(String(params[0]));
        return { changes: existed ? 1 : 0 };
      }
      if (/^INSERT OR REPLACE INTO kv_encrypted/i.test(normalized)) {
        const [namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64] = params;
        const k = `${String(namespace)}|${String(entry_key)}`;
        kvEncrypted.set(k, {
          namespace,
          entry_key,
          api_url,
          principal_id,
          updated_at_ms,
          expires_at_ms,
          ciphertext_b64,
        });
        return { changes: 1 };
      }
      if (/^DELETE FROM kv_encrypted WHERE namespace = \? AND entry_key = \?/i.test(normalized)) {
        const k = `${String(params[0])}|${String(params[1])}`;
        const existed = kvEncrypted.delete(k);
        return { changes: existed ? 1 : 0 };
      }
      if (/^DELETE FROM kv_encrypted WHERE namespace = \? AND api_url = \? AND principal_id = \?/i.test(normalized)) {
        let count = 0;
        for (const [k, row] of kvEncrypted.entries()) {
          if (row.namespace === params[0] && row.api_url === params[1] && row.principal_id === params[2]) {
            kvEncrypted.delete(k);
            count += 1;
          }
        }
        return { changes: count };
      }
      if (/^INSERT OR REPLACE INTO reconciliation_ledger/i.test(normalized)) {
        const [event_id, api_url, principal_type, principal_id, cruise_id, operation_kind, server_received, recorded_at_ms] = params;
        const k = `${String(event_id)}|${String(api_url)}|${String(principal_type)}|${String(principal_id)}|${String(cruise_id)}`;
        ledger.set(k, {
          event_id,
          api_url,
          principal_type,
          principal_id,
          cruise_id,
          operation_kind,
          server_received,
          recorded_at_ms,
        });
        return { changes: 1 };
      }
      return { changes: 0 };
    },
    async getFirstAsync<T extends SqliteRow>(sql: string, params: unknown[] = []): Promise<T | null> {
      checkFault(false);
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (/^PRAGMA user_version/i.test(normalized)) {
        return { user_version: userVersion } as unknown as T;
      }
      if (/^SELECT COUNT\(\*\) AS cnt FROM tx_journal/i.test(normalized)) {
        return { cnt: txJournal.size } as unknown as T;
      }
      if (/^SELECT COUNT\(\*\) AS cnt FROM kv_encrypted/i.test(normalized)) {
        return { cnt: kvEncrypted.size } as unknown as T;
      }
      if (/^SELECT \* FROM tx_journal WHERE local_tx_id = \?/i.test(normalized)) {
        return (txJournal.get(String(params[0])) as T | undefined) ?? null;
      }
      if (/^SELECT \* FROM kv_encrypted WHERE namespace = \? AND entry_key = \?/i.test(normalized)) {
        const k = `${String(params[0])}|${String(params[1])}`;
        return (kvEncrypted.get(k) as T | undefined) ?? null;
      }
      return null;
    },
    async getAllAsync<T extends SqliteRow>(sql: string, params: unknown[] = []): Promise<T[]> {
      checkFault(false);
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (/^SELECT \* FROM tx_journal WHERE state = \?/i.test(normalized)) {
        return [...txJournal.values()].filter(r => r.state === params[0]) as T[];
      }
      if (/^SELECT \* FROM tx_journal WHERE api_url = \? AND principal_type = \? AND principal_id = \?/i.test(normalized)) {
        return [...txJournal.values()]
          .filter(r => r.api_url === params[0] && r.principal_type === params[1] && r.principal_id === params[2])
          .sort((a, b) => Number(a.created_at_ms) - Number(b.created_at_ms)) as T[];
      }
      if (/^SELECT \* FROM tx_journal/i.test(normalized)) {
        return [...txJournal.values()].sort((a, b) => Number(a.created_at_ms) - Number(b.created_at_ms)) as T[];
      }
      if (/^SELECT \* FROM kv_encrypted WHERE namespace = \? AND api_url = \? AND principal_id = \?/i.test(normalized)) {
        return [...kvEncrypted.values()].filter(
          r => r.namespace === params[0] && r.api_url === params[1] && r.principal_id === params[2],
        ) as T[];
      }
      if (/^SELECT \* FROM reconciliation_ledger WHERE api_url = \? AND principal_type = \? AND principal_id = \? AND cruise_id = \?/i.test(normalized)) {
        return [...ledger.values()].filter(
          r =>
            r.api_url === params[0]
            && r.principal_type === params[1]
            && r.principal_id === params[2]
            && r.cruise_id === params[3],
        ) as T[];
      }
      return [];
    },
    async withTransactionAsync<T>(fn: (tx: SqliteTxExecutor) => Promise<T>): Promise<T> {
      const snapTx = new Map(txJournal);
      const snapKv = new Map(kvEncrypted);
      const snapLedger = new Map(ledger);
      const snapVer = userVersion;
      inTransaction = true;
      try {
        return await fn(driver);
      } catch (error) {
        txJournal = snapTx;
        kvEncrypted = snapKv;
        ledger = snapLedger;
        userVersion = snapVer;
        throw error;
      } finally {
        inTransaction = false;
      }
    },
  };

  return {
    driver,
    snapshot: () => ({
      txJournal: new Map(txJournal),
      kvEncrypted: new Map(kvEncrypted),
      ledger: new Map(ledger),
      userVersion,
    }),
    setFault: f => {
      activeFault = f;
    },
  };
}

async function openNativeSqliteDriver(): Promise<SqliteDriver> {
  // In Node unit-test runtime without native Expo SQLite bridge, fall back to in-memory transactional driver
  // unless an explicit custom driver (e.g., real node:sqlite or fault-injected driver) is registered.
  const isNodeRuntime =
    typeof process !== 'undefined' && typeof process.versions === 'object' && Boolean(process.versions?.node);
  if (isNodeRuntime) {
    return createInMemorySqliteDriver().driver;
  }
  // V4-00 (P0-1): Use synchronous require('expo-sqlite') instead of dynamic import()
  // so Metro bundles expo-sqlite directly into the main bundle (avoiding async chunk
  // resolution failures on Windows worktree junctions while remaining skipped in Node tests).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const SQLite = require('expo-sqlite') as typeof import('expo-sqlite');
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  return {
    execAsync: sql => db.execAsync(sql),
    runAsync: async (sql, params = []) => {
      const res = await db.runAsync(sql, ...(params as unknown as Parameters<typeof db.runAsync>[1][]));
      return { changes: res.changes };
    },
    getFirstAsync: async <T extends SqliteRow>(sql: string, params: unknown[] = []) =>
      (await db.getFirstAsync<T>(sql, ...(params as unknown as Parameters<typeof db.getFirstAsync>[1][]))) ?? null,
    getAllAsync: async <T extends SqliteRow>(sql: string, params: unknown[] = []) =>
      await db.getAllAsync<T>(sql, ...(params as unknown as Parameters<typeof db.getAllAsync>[1][])),
    withTransactionAsync: async <T>(fn: (tx: SqliteTxExecutor) => Promise<T>) => {
      let result!: T;
      await db.withExclusiveTransactionAsync(async txn => {
        const txExecutor: SqliteTxExecutor = {
          execAsync: sql => txn.execAsync(sql),
          runAsync: async (sql, params = []) => {
            const res = await txn.runAsync(sql, ...(params as unknown as Parameters<typeof txn.runAsync>[1][]));
            return { changes: res.changes };
          },
          getFirstAsync: async <R extends SqliteRow>(sql: string, params: unknown[] = []) =>
            (await txn.getFirstAsync<R>(sql, ...(params as unknown as Parameters<typeof txn.getFirstAsync>[1][]))) ?? null,
          getAllAsync: async <R extends SqliteRow>(sql: string, params: unknown[] = []) =>
            await txn.getAllAsync<R>(sql, ...(params as unknown as Parameters<typeof txn.getAllAsync>[1][])),
        };
        result = await fn(txExecutor);
      });
      return result;
    },
  };
}

export type SqliteInitDiagnostic = {
  stage: string;
  errorName: string;
  sanitizedMessage: string;
  atMs: number;
};

let lastSqliteInitDiagnostic: SqliteInitDiagnostic | null = null;

export function getLastSqliteInitDiagnostic(): SqliteInitDiagnostic | null {
  return lastSqliteInitDiagnostic;
}

function sanitizeDiagnosticMessage(raw: string): string {
  return raw.replace(/[A-Za-z0-9+/=_-]{32,}/g, '[REDACTED]').slice(0, 200);
}

export async function getEncryptedSqliteDriver(): Promise<SqliteDriver> {
  if (initializedDriver) return initializedDriver;
  if (!initPromise) {
    initPromise = (async () => {
      let stage = 'open_driver';
      try {
        const driver = customDriver ?? (await (nativeDbPromise ??= openNativeSqliteDriver()));
        // FIX-01 (D07): Execute connection-level PRAGMAs OUTSIDE any transaction!
        for (const pragma of SQLITE_CONNECTION_PRAGMAS) {
          stage = `pragma:${pragma.split(' ')[1] ?? 'unknown'}`;
          await driver.execAsync(pragma);
        }
        stage = 'migration_tx';
        await runSerializedDbTransaction(driver, async tx => {
          stage = 'read_user_version';
          const verRow = await tx.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
          const currentVer = typeof verRow?.user_version === 'number' ? verRow.user_version : 0;
          if (currentVer > SCHEMA_VERSION) {
            throw new ApiError(
              `Phiên bản cơ sở dữ liệu cục bộ (${currentVer}) mới hơn phiên bản ứng dụng (${SCHEMA_VERSION}).`,
              500,
              'STORAGE_MIGRATION_FAILED',
            );
          }
          if (currentVer < SCHEMA_VERSION) {
            stage = 'exec_migration_v2';
            await tx.execAsync(SQLITE_MIGRATION_V2_SQL);
          }
        });
        lastSqliteInitDiagnostic = null;
        initializedDriver = driver;
        return driver;
      } catch (error) {
        initPromise = null;
        nativeDbPromise = null;
        const errName = error instanceof Error ? error.name : 'UnknownError';
        const rawMsg = error instanceof Error ? error.message : String(error);
        const sanitized = sanitizeDiagnosticMessage(rawMsg);
        lastSqliteInitDiagnostic = { stage, errorName: errName, sanitizedMessage: sanitized, atMs: Date.now() };
        if (typeof console !== 'undefined' && typeof console.warn === 'function') {
          console.warn(`[SQLiteInit] stage=${stage} ${errName}: ${sanitized}`);
        }
        if (error instanceof ApiError) throw error;
        if (/CORRUPT|malformed/i.test(rawMsg)) {
          throw new ApiError('Cơ sở dữ liệu cục bộ bị hỏng; tạm khóa ghi nhận giao dịch.', 500, 'STORAGE_CORRUPT');
        }
        if (/FULL/i.test(rawMsg)) {
          throw new ApiError('Bộ nhớ thiết bị đã đầy; không thể lưu giao dịch an toàn.', 500, 'STORAGE_FULL');
        }
        throw new ApiError('Không thể khởi tạo cơ sở dữ liệu cục bộ an toàn.', 500, 'STORAGE_UNAVAILABLE');
      }
    })();
  }
  return initPromise;
}

// FIX-02: Register encrypted-rows check so crypto-vault NEVER silently creates a new master key when encrypted rows already exist.
registerExistingEncryptedRowsCheck(async () => {
  try {
    const db = await getEncryptedSqliteDriver();
    const txCnt = await db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM tx_journal');
    if (typeof txCnt?.cnt === 'number' && txCnt.cnt > 0) return true;
    const kvCnt = await db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM kv_encrypted');
    return typeof kvCnt?.cnt === 'number' && kvCnt.cnt > 0;
  } catch {
    return false;
  }
});
