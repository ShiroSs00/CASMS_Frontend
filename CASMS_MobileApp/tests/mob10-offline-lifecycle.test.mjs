import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import './register-typescript.mjs';

const API_URL = 'https://fcraft.io.vn/api';
process.env.EXPO_PUBLIC_API_URL = API_URL;

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export async function getItemAsync() { return null; } export async function setItemAsync() {} export async function deleteItemAsync() {}');
    }
    if (specifier === 'expo-crypto') {
      return fx('import { randomBytes } from "node:crypto"; export const getRandomBytes = (n) => new Uint8Array(randomBytes(n));');
    }
    if (specifier === 'expo-sqlite') {
      return fx('export async function openDatabaseAsync() { throw new Error("native-sqlite-mock"); }');
    }
    return next(specifier, ctx);
  },
});

const { __resetVaultKeyCacheForTest, __setVaultKeyStorageForTest } = await import(
  '../src/features/offline-clean-core/crypto-vault.ts'
);
const { __setSqliteDriverForTest } = await import(
  '../src/features/offline-clean-core/encrypted-sqlite-store.ts'
);
const {
  clearPassengerOfflineCache,
  loadEncryptedPassengerCache,
  pruneExpiredPassengerOfflineCache,
  saveEncryptedPassengerCache,
} = await import('../src/features/offline-clean-core/passenger-offline-cache.ts');
const {
  createDurableJournalRecord,
  listReconciliationLedgerEventIds,
  listScopedJournalRecords,
  pruneSettledJournalHistory,
  updateDurableJournalRecord,
} = await import('../src/features/offline-clean-core/transaction-journal.ts');
const { landingLink, loginLink } = await import('../src/features/auth/workspace-navigation.ts');
const { isObject, isTrimmedUuid, isUuid } = await import('../src/lib/validators.ts');

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const CRUISE_ID = '33333333-3333-4333-8333-333333333333';
const BOOKING_ID = '44444444-4444-4444-8444-444444444444';

function createRealInMemorySqlite() {
  const db = new DatabaseSync(':memory:');
  const norm = params => (params ?? []).map(v => (v === undefined ? null : v));
  const driver = {
    async execAsync(sql) { db.exec(sql); },
    async runAsync(sql, params = []) {
      const info = db.prepare(sql).run(...norm(params));
      return { changes: Number(info.changes ?? 0) };
    },
    async getFirstAsync(sql, params = []) {
      return db.prepare(sql).get(...norm(params)) ?? null;
    },
    async getAllAsync(sql, params = []) {
      return db.prepare(sql).all(...norm(params));
    },
    async withTransactionAsync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        await fn();
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* ignore */ }
        throw err;
      }
    },
    async withExclusiveTransactionAsync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        await fn(driver);
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* ignore */ }
        throw err;
      }
    },
  };
  return driver;
}

function setupIsolatedSqlite() {
  const kv = new Map();
  __resetVaultKeyCacheForTest();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => kv.get(k) ?? null,
    setItemAsync: async (k, v) => { kv.set(k, v); },
    deleteItemAsync: async k => { kv.delete(k); },
  });
  const driver = createRealInMemorySqlite();
  __setSqliteDriverForTest(driver);
  return driver;
}

test('MOB-10 F04: shared validators enforce strict UUID, trimmed UUID and plain-object guards', () => {
  assert.equal(isUuid(USER_A), true);
  assert.equal(isUuid(` ${USER_A} `), false);
  assert.equal(isTrimmedUuid(` ${USER_A} `), true);
  assert.equal(isTrimmedUuid('not-a-uuid'), false);
  assert.equal(isObject({ ok: true }), true);
  assert.equal(isObject(null), false);
  assert.equal(isObject([]), false);
});

test('MOB-10 F06: pruneSettledJournalHistory never deletes unresolved states and preserves reconciliation ledger', async () => {
  setupIsolatedSqlite();
  const scope = { apiUrl: API_URL, principalType: 'HUMAN', principalId: USER_A };

  for (let i = 0; i < 12; i++) {
    const clientEventId = `55555555-5555-4555-8555-${String(i + 1).padStart(12, '0')}`;
    const rec = await createDurableJournalRecord({
      clientEventId,
      apiUrl: API_URL,
      principalType: 'HUMAN',
      principalId: USER_A,
      cruiseId: CRUISE_ID,
      operationKind: 'OFFLINE_CHECK_IN',
      payload: { idx: i },
    });
    await updateDurableJournalRecord(rec.localTxId, () => ({ state: 'CONFIRMED', serverReceived: true }));
  }

  const unresolvedStates = ['READY', 'SENDING', 'UNCERTAIN', 'NEEDS_REVIEW', 'RECONCILIATION_REQUIRED'];
  const unresolvedTxIds = [];
  for (let i = 0; i < unresolvedStates.length; i++) {
    const st = unresolvedStates[i];
    const rec = await createDurableJournalRecord({
      clientEventId: `66666666-6666-4666-8666-${String(i + 1).padStart(12, '0')}`,
      apiUrl: API_URL,
      principalType: 'HUMAN',
      principalId: USER_A,
      cruiseId: CRUISE_ID,
      operationKind: 'OFFLINE_ATTENDANCE',
      payload: { state: st },
    });
    if (st !== 'READY') {
      await updateDurableJournalRecord(rec.localTxId, () => ({ state: st }));
    }
    unresolvedTxIds.push(rec.localTxId);
  }

  const deleted = await pruneSettledJournalHistory({ ...scope, maxSettled: 10 });
  assert.equal(deleted, 2, 'Should prune exactly 2 oldest settled records beyond limit=10');

  const remaining = await listScopedJournalRecords(scope);
  for (const id of unresolvedTxIds) {
    assert.ok(remaining.some(r => r.localTxId === id), `Unresolved record ${id} must be preserved`);
  }
  const ledgerIds = await listReconciliationLedgerEventIds({
    ...scope,
    cruiseId: CRUISE_ID,
    operationKinds: new Set(['OFFLINE_CHECK_IN']),
  });
  assert.ok(ledgerIds.length >= 2, 'Pruned confirmed records must be preserved in reconciliation_ledger');
});

test('MOB-10 F06: pruneExpiredPassengerOfflineCache removes only expired rows and clearPassengerOfflineCache isolates principals', async () => {
  setupIsolatedSqlite();
  const now = Date.now();
  const scopeA = { apiUrl: API_URL, ownerUserId: USER_A };
  const scopeB = { apiUrl: API_URL, ownerUserId: USER_B };

  await saveEncryptedPassengerCache(scopeA, 'trips', [{ bookingId: BOOKING_ID, cruiseId: CRUISE_ID }], now - 1_000);
  await saveEncryptedPassengerCache(scopeB, 'trips', [{ bookingId: BOOKING_ID, cruiseId: CRUISE_ID }], now + 60_000);

  const pruned = await pruneExpiredPassengerOfflineCache(now);
  assert.equal(pruned, 1, 'Only expired passenger cache row should be pruned');

  const bLoaded = await loadEncryptedPassengerCache(scopeB, 'trips', now);
  assert.ok(bLoaded && bLoaded.isStale === false, 'Valid cache for user B must survive pruning');

  await clearPassengerOfflineCache(scopeA);
  const bAfterClearA = await loadEncryptedPassengerCache(scopeB, 'trips', now);
  assert.ok(bAfterClearA, 'Clearing user A cache must never affect user B cache');
});

test('MOB-10 F07: post-login landingLink preserves allowlisted returnTo & UUID bookingId and rejects unsafe routes', () => {
  const passenger = { role: 'PASSENGER', roles: ['PASSENGER'] };
  const ops = { role: 'OPERATIONS_MANAGER', roles: ['OPERATIONS_MANAGER'] };

  assert.deepEqual(
    landingLink(passenger, '/passenger-qr', BOOKING_ID),
    { pathname: '/passenger-qr', params: { bookingId: BOOKING_ID } },
  );
  assert.equal(landingLink(passenger, '/passenger-qr', 'not-a-uuid'), '/passenger-qr');
  assert.equal(landingLink(passenger, '/operations', BOOKING_ID), '/home');
  assert.equal(landingLink(passenger, 'https://evil.example', BOOKING_ID), '/home');
  assert.equal(landingLink(ops, '/passenger-qr', BOOKING_ID), null);

  const link = loginLink('anonymous', '/passenger-qr', BOOKING_ID);
  assert.deepEqual(link, {
    pathname: '/login',
    params: { state: 'default', returnTo: '/passenger-qr', bookingId: BOOKING_ID },
  });
});
