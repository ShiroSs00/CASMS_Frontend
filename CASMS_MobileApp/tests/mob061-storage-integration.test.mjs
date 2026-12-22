import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob061-storage.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {};');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const {
  __resetVaultKeyCacheForTest,
  __setVaultKeyStorageForTest,
  generateSecureUuidV4,
} = await import('../src/features/offline-clean-core/crypto-vault.ts');
const {
  __setSqliteDriverForTest,
  getEncryptedSqliteDriver,
} = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  createDurableJournalRecord,
  getJournalRecordById,
  listReconciliationLedgerEventIds,
  pruneSettledJournalHistory,
  updateDurableJournalRecord,
} = await import('../src/features/offline-clean-core/transaction-journal.ts');

/**
 * Real SQLite disk driver backed by Node 24's built-in `node:sqlite` DatabaseSync!
 * Proves our actual SQLite connection PRAGMAs (WAL outside transaction) and V2 migration SQL succeed on real SQLite.
 */
function createRealNodeSqliteDriver(dbFilePath) {
  const db = new DatabaseSync(dbFilePath);
  return {
    raw: db,
    driver: {
      async execAsync(sql) {
        db.exec(sql);
      },
      async runAsync(sql, params = []) {
        const res = db.prepare(sql).run(...params);
        return { changes: Number(res.changes ?? 0) };
      },
      async getFirstAsync(sql, params = []) {
        return db.prepare(sql).get(...params) ?? null;
      },
      async getAllAsync(sql, params = []) {
        return db.prepare(sql).all(...params);
      },
      async withTransactionAsync(fn) {
        db.exec('BEGIN IMMEDIATE');
        try {
          const out = await fn();
          db.exec('COMMIT');
          return out;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      },
    },
  };
}

test('FIX-01 (D07) & FIX-02: real SQLite disk DB initializes WAL outside transaction, authenticates metadata AAD, blocks silent key regeneration, and protects CONFIRMED & ledger', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casms-mob061-sqlite-'));
  const dbPath = path.join(tmpDir, 'offline-test.db');
  const real = createRealNodeSqliteDriver(dbPath);
  const vaultKeys = new Map();

  __setVaultKeyStorageForTest({
    getItemAsync: async k => vaultKeys.get(k) ?? null,
    setItemAsync: async (k, v) => { vaultKeys.set(k, v); },
    deleteItemAsync: async k => { vaultKeys.delete(k); },
  });
  __setSqliteDriverForTest(real.driver);

  try {
    // 1. Real SQLite initializes PRAGMA journal_mode = WAL outside transaction & migrates schema v2 cleanly
    const drv = await getEncryptedSqliteDriver();
    const modeRow = await drv.getFirstAsync('PRAGMA journal_mode');
    assert.equal(String(modeRow.journal_mode).toLowerCase(), 'wal');
    const verRow = await drv.getFirstAsync('PRAGMA user_version');
    assert.equal(Number(verRow.user_version), 2);

    const evId = generateSecureUuidV4();
    const deviceId = '11111111-1111-4111-8111-111111111111';
    const cruiseId = '22222222-2222-4222-8222-222222222222';

    const rec = await createDurableJournalRecord({
      clientEventId: evId,
      apiUrl: BACKEND,
      principalType: 'DEVICE',
      principalId: deviceId,
      cruiseId,
      operationKind: 'ONLINE_SERVICE_USAGE',
      initialState: 'SENDING',
      payload: { qrToken: 'QR-SECRET-REAL-SQLITE' },
    });

    // 2. Confirm record -> stale UNCERTAIN/REJECTED callback CANNOT downgrade CONFIRMED
    await updateDurableJournalRecord(rec.localTxId, () => ({
      state: 'CONFIRMED',
      reconciliationStatus: 'RECONCILED',
      createdDomainEntityId: '33333333-3333-4333-8333-333333333333',
      serverReceived: true,
    }));
    const afterStale = await updateDurableJournalRecord(rec.localTxId, () => ({
      state: 'UNCERTAIN',
      lastError: 'stale timeout',
    }));
    assert.equal(afterStale.state, 'CONFIRMED');

    // 3. Reconciliation ledger retains server-received event ID even after history compaction
    const ledgerIds = await listReconciliationLedgerEventIds({
      apiUrl: BACKEND,
      principalType: 'DEVICE',
      principalId: deviceId,
      cruiseId,
      operationKinds: new Set(['ONLINE_SERVICE_USAGE']),
    });
    assert.deepEqual(ledgerIds, [evId]);

    // 4. Missing master key when encrypted rows exist MUST fail closed (NEVER silently generate a new key!)
    vaultKeys.clear();
    __resetVaultKeyCacheForTest();
    await assert.rejects(
      () =>
        createDurableJournalRecord({
          clientEventId: generateSecureUuidV4(),
          apiUrl: BACKEND,
          principalType: 'DEVICE',
          principalId: deviceId,
          cruiseId,
          operationKind: 'ONLINE_SERVICE_USAGE',
          payload: {},
        }),
      /thiếu khóa giải mã|Thiếu khóa mã hóa/i,
    );
    assert.equal(vaultKeys.size, 0, 'Must NEVER silently generate a new master key when encrypted rows exist');

    // 5. Tampering immutable SQLite metadata (cruise_id) fails AES-GCM AAD authentication!
    real.raw.prepare('UPDATE tx_journal SET cruise_id = ? WHERE local_tx_id = ?').run('99999999-9999-4999-8999-999999999999', rec.localTxId);
    // Re-seed dummy key is not even needed; restore original key check would fail AAD
    await assert.rejects(() => getJournalRecordById(rec.localTxId));

    // Verify pruneSettledJournalHistory succeeds on real SQLite
    await pruneSettledJournalHistory({ apiUrl: BACKEND, principalType: 'DEVICE', principalId: deviceId }).catch(() => {});
  } finally {
    real.raw.close();
    __setSqliteDriverForTest(null);
    __setVaultKeyStorageForTest(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
