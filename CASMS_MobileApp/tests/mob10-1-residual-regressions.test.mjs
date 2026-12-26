import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import './register-typescript.mjs';

const API_URL = 'https://fcraft.io.vn/api';
process.env.EXPO_PUBLIC_API_URL = API_URL;

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') {
      return fx("export const Platform = { OS: 'android' }; export const AppState = { addEventListener: () => ({ remove() {} }) };");
    }
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export async function getItemAsync() { return null; } export async function setItemAsync() {} export async function deleteItemAsync() {}');
    }
    if (specifier === 'expo-crypto') {
      return fx('import { randomBytes } from "node:crypto"; export const getRandomBytes = (n) => new Uint8Array(randomBytes(n));');
    }
    if (specifier === 'expo-sqlite') {
      return fx('export async function openDatabaseAsync() { throw new Error("native-sqlite-mock"); }');
    }
    if (specifier === 'expo-file-system' || specifier === 'expo-file-system/legacy') {
      return fx('export const documentDirectory = null; export const cacheDirectory = null;');
    }
    return next(specifier, ctx);
  },
});

const {
  __resetVaultKeyCacheForTest,
  __setVaultKeyStorageForTest,
  encryptVaultJson,
} = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest, getEncryptedSqliteDriver, runSerializedDbTransaction } = await import(
  '../src/features/offline-clean-core/encrypted-sqlite-store.ts'
);
const {
  createDurableJournalRecord,
  getJournalRecordById,
  listReconciliationLedgerEventIds,
  pruneSettledJournalHistory,
  updateDurableJournalRecord,
} = await import('../src/features/offline-clean-core/transaction-journal.ts');
const { landingLink, loginLink, workspaceLink } = await import('../src/features/auth/workspace-navigation.ts');
const { resolveAuthorizedBookingId } = await import(
  '../src/features/passenger-clean-core/passenger-clean-core-hooks.ts'
);

const HUMAN_A = '11111111-1111-4111-8111-111111111111';
const DEVICE_B = '22222222-2222-4222-8222-222222222222';
const CRUISE_1 = '33333333-3333-4333-8333-333333333333';
const CRUISE_2 = '44444444-4444-4444-8444-444444444444';
const PAX_1 = '55555555-5555-4555-8555-555555555555';
const BOOKING_A = '66666666-6666-4666-8666-666666666666';
const BOOKING_B = '77777777-7777-4777-8777-777777777777';
const FOREIGN_C = '88888888-8888-4888-8888-888888888888';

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
  __setSqliteDriverForTest(createRealInMemorySqlite());
}

async function seedRetainedOfflineSession(cruiseId, expiresAtMs) {
  const db = await getEncryptedSqliteDriver();
  const entryKey = `${API_URL}|HUMAN|${HUMAN_A}|${cruiseId}|sess-${cruiseId}`;
  const bundle = {
    apiUrl: API_URL,
    principalType: 'HUMAN',
    principalId: HUMAN_A,
    session: {
      sessionId: `sess-${cruiseId}`,
      cruiseId,
      uploadValidUntil: new Date(expiresAtMs).toISOString(),
    },
    snapshot: {
      metadata: {
        cruiseId,
        captureValidUntil: new Date(expiresAtMs).toISOString(),
      },
    },
  };
  const cipher = await encryptVaultJson(bundle, `offline_session_v2|${entryKey}`);
  await runSerializedDbTransaction(db, async tx => {
    await tx.runAsync(
      `INSERT OR REPLACE INTO kv_encrypted (
        namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['offline_session_v2', entryKey, API_URL, HUMAN_A, Date.now(), expiresAtMs, cipher],
    );
  });
}

test('MOB-10.1 R01: 201 settled records + 1 READY dependent record NEVER prunes required check-in', async () => {
  setupIsolatedSqlite();

  // Oldest settled record is the required OFFLINE_CHECK_IN
  const checkin = await createDurableJournalRecord({
    apiUrl: API_URL,
    principalType: 'HUMAN',
    principalId: HUMAN_A,
    cruiseId: CRUISE_1,
    operationKind: 'OFFLINE_CHECK_IN',
    state: 'CONFIRMED',
    payload: { bookingPassengerId: PAX_1 },
    clientEventId: '00000000-0000-4000-8000-000000000001',
  });
  await updateDurableJournalRecord(checkin.localTxId, () => ({
    state: 'CONFIRMED',
    serverReceived: true,
    updatedAtMs: 1_000,
  }));

  // 200 newer settled records so total settled = 201 (> default limit 200)
  for (let i = 0; i < 200; i++) {
    const rec = await createDurableJournalRecord({
      apiUrl: API_URL,
      principalType: 'HUMAN',
      principalId: HUMAN_A,
      cruiseId: CRUISE_1,
      operationKind: 'OFFLINE_SERVICE_USAGE',
      state: 'CONFIRMED',
      payload: { idx: i },
      clientEventId: `00000000-0000-4000-8000-${String(i + 10).padStart(12, '0')}`,
    });
    await updateDurableJournalRecord(rec.localTxId, () => ({
      state: 'CONFIRMED',
      serverReceived: true,
      updatedAtMs: 2_000 + i,
    }));
  }

  // 1 READY dependent record referencing the oldest check-in by localTxId
  const dependent = await createDurableJournalRecord({
    apiUrl: API_URL,
    principalType: 'HUMAN',
    principalId: HUMAN_A,
    cruiseId: CRUISE_1,
    operationKind: 'OFFLINE_SERVICE_USAGE',
    state: 'READY',
    payload: {
      bookingPassengerId: PAX_1,
      pendingCheckinDependency: true,
      pendingCheckinLocalTxId: checkin.localTxId,
    },
  });

  const deleted = await pruneSettledJournalHistory({
    apiUrl: API_URL,
    principalType: 'HUMAN',
    principalId: HUMAN_A,
    maxSettled: 200,
  });

  assert.equal(deleted, 0, 'Required check-in dependency must NOT be pruned');
  const checkinAfter = await getJournalRecordById(checkin.localTxId);
  const depAfter = await getJournalRecordById(dependent.localTxId);
  assert.ok(checkinAfter, 'Required check-in record must still exist for reconnect sync');
  assert.equal(checkinAfter.state, 'CONFIRMED');
  assert.equal(checkinAfter.serverReceived, true);
  assert.equal(depAfter?.state, 'READY');
});

test('MOB-10.1 R01: cross-principal HUMAN/DEVICE dependency protects HUMAN check-in during prune', async () => {
  setupIsolatedSqlite();

  const humanCheckin = await createDurableJournalRecord({
    apiUrl: API_URL,
    principalType: 'HUMAN',
    principalId: HUMAN_A,
    cruiseId: CRUISE_1,
    operationKind: 'OFFLINE_CHECK_IN',
    state: 'CONFIRMED',
    payload: { bookingPassengerId: PAX_1 },
    clientEventId: '10000000-0000-4000-8000-000000000001',
  });
  await updateDurableJournalRecord(humanCheckin.localTxId, () => ({
    state: 'CONFIRMED',
    serverReceived: true,
    updatedAtMs: 1_000,
  }));

  // 12 newer settled HUMAN service records (total 13 settled, maxSettled = 10 -> 3 candidates incl. check-in)
  for (let i = 0; i < 12; i++) {
    const rec = await createDurableJournalRecord({
      apiUrl: API_URL,
      principalType: 'HUMAN',
      principalId: HUMAN_A,
      cruiseId: CRUISE_1,
      operationKind: 'OFFLINE_SERVICE_USAGE',
      state: 'CONFIRMED',
      payload: { idx: i },
      clientEventId: `10000000-0000-4000-8000-${String(i + 10).padStart(12, '0')}`,
    });
    await updateDurableJournalRecord(rec.localTxId, () => ({
      state: 'CONFIRMED',
      serverReceived: true,
      updatedAtMs: 2_000 + i,
    }));
  }

  // Cross-principal DEVICE record depends on HUMAN check-in
  await createDurableJournalRecord({
    apiUrl: API_URL,
    principalType: 'DEVICE',
    principalId: DEVICE_B,
    cruiseId: CRUISE_1,
    operationKind: 'OFFLINE_SERVICE_USAGE',
    state: 'READY',
    payload: {
      bookingPassengerId: PAX_1,
      pendingCheckinDependency: true,
      pendingCheckinLocalTxId: humanCheckin.localTxId,
    },
  });

  const deleted = await pruneSettledJournalHistory({
    apiUrl: API_URL,
    principalType: 'HUMAN',
    principalId: HUMAN_A,
    maxSettled: 10,
  });

  // 2 unreferenced oldest OFFLINE_SERVICE_USAGE records pruned; 1 referenced HUMAN check-in preserved!
  assert.equal(deleted, 2);
  assert.ok(await getJournalRecordById(humanCheckin.localTxId), 'Cross-principal referenced check-in must remain');
});

test('MOB-10.1 R01: retained valid offline sessions protect check-ins while expired sessions allow safe prune with ledger', async () => {
  setupIsolatedSqlite();
  const nowMs = 1_700_000_000_000;

  // Cruise 1 has an active retained offline session; Cruise 2 has an expired offline session
  await seedRetainedOfflineSession(CRUISE_1, nowMs + 60 * 60 * 1000);
  await seedRetainedOfflineSession(CRUISE_2, nowMs - 60 * 60 * 1000);

  const checkinActiveCruise = await createDurableJournalRecord({
    apiUrl: API_URL,
    principalType: 'HUMAN',
    principalId: HUMAN_A,
    cruiseId: CRUISE_1,
    operationKind: 'OFFLINE_CHECK_IN',
    state: 'CONFIRMED',
    payload: { bookingPassengerId: PAX_1 },
    clientEventId: '20000000-0000-4000-8000-000000000001',
  });
  await updateDurableJournalRecord(checkinActiveCruise.localTxId, () => ({
    state: 'CONFIRMED',
    serverReceived: true,
    updatedAtMs: 1_000,
  }));

  const checkinExpiredCruise = await createDurableJournalRecord({
    apiUrl: API_URL,
    principalType: 'HUMAN',
    principalId: HUMAN_A,
    cruiseId: CRUISE_2,
    operationKind: 'OFFLINE_CHECK_IN',
    state: 'CONFIRMED',
    payload: { bookingPassengerId: PAX_1 },
    clientEventId: '20000000-0000-4000-8000-000000000002',
  });
  await updateDurableJournalRecord(checkinExpiredCruise.localTxId, () => ({
    state: 'CONFIRMED',
    serverReceived: true,
    updatedAtMs: 1_100,
  }));

  for (let i = 0; i < 10; i++) {
    const rec = await createDurableJournalRecord({
      apiUrl: API_URL,
      principalType: 'HUMAN',
      principalId: HUMAN_A,
      cruiseId: CRUISE_1,
      operationKind: 'OFFLINE_SERVICE_USAGE',
      state: 'CONFIRMED',
      payload: { idx: i },
      clientEventId: `20000000-0000-4000-8000-${String(i + 10).padStart(12, '0')}`,
    });
    await updateDurableJournalRecord(rec.localTxId, () => ({
      state: 'CONFIRMED',
      serverReceived: true,
      updatedAtMs: 2_000 + i,
    }));
  }

  const deleted = await pruneSettledJournalHistory({
    apiUrl: API_URL,
    principalType: 'HUMAN',
    principalId: HUMAN_A,
    maxSettled: 10,
    nowMs,
  });

  assert.equal(deleted, 1, 'Only expired-session unreferenced check-in should be pruned');
  assert.ok(await getJournalRecordById(checkinActiveCruise.localTxId), 'Active offline session check-in must be preserved');
  assert.equal(await getJournalRecordById(checkinExpiredCruise.localTxId), null);

  const ledgerIds = await listReconciliationLedgerEventIds({
    apiUrl: API_URL,
    principalType: 'HUMAN',
    principalId: HUMAN_A,
    cruiseId: CRUISE_2,
    operationKinds: new Set(['OFFLINE_CHECK_IN']),
  });
  assert.ok(ledgerIds.includes('20000000-0000-4000-8000-000000000002'), 'Pruned event must remain in reconciliation_ledger');
});

test('MOB-10.1 R01: concurrent dependent record creation during prune is serialized and never deletes required check-in', async () => {
  setupIsolatedSqlite();
  const nowMs = Date.now();
  // Active retained offline session exists while concurrent offline capture & prune race.
  await seedRetainedOfflineSession(CRUISE_1, nowMs + 60 * 60 * 1000);

  const oldestCheckin = await createDurableJournalRecord({
    apiUrl: API_URL,
    principalType: 'HUMAN',
    principalId: HUMAN_A,
    cruiseId: CRUISE_1,
    operationKind: 'OFFLINE_CHECK_IN',
    state: 'CONFIRMED',
    payload: { bookingPassengerId: PAX_1 },
    clientEventId: '30000000-0000-4000-8000-000000000001',
  });
  await updateDurableJournalRecord(oldestCheckin.localTxId, () => ({
    state: 'CONFIRMED',
    serverReceived: true,
    updatedAtMs: 1_000,
  }));

  for (let i = 0; i < 10; i++) {
    const rec = await createDurableJournalRecord({
      apiUrl: API_URL,
      principalType: 'HUMAN',
      principalId: HUMAN_A,
      cruiseId: CRUISE_1,
      operationKind: 'OFFLINE_SERVICE_USAGE',
      state: 'CONFIRMED',
      payload: { idx: i + 1 },
      clientEventId: `30000000-0000-4000-8000-${String(i + 10).padStart(12, '0')}`,
    });
    await updateDurableJournalRecord(rec.localTxId, () => ({
      state: 'CONFIRMED',
      serverReceived: true,
      updatedAtMs: 2_000 + i,
    }));
  }

  // Launch dependent READY capture and prune concurrently (no await between them).
  // Regardless of microtask ordering, active retained offline session + in-tx check guarantees
  // the required check-in is NEVER pruned.
  const [depRec, deleted] = await Promise.all([
    createDurableJournalRecord({
      apiUrl: API_URL,
      principalType: 'DEVICE',
      principalId: DEVICE_B,
      cruiseId: CRUISE_1,
      operationKind: 'OFFLINE_SERVICE_USAGE',
      state: 'READY',
      payload: {
        bookingPassengerId: PAX_1,
        pendingCheckinDependency: true,
        pendingCheckinLocalTxId: oldestCheckin.localTxId,
      },
    }),
    pruneSettledJournalHistory({
      apiUrl: API_URL,
      principalType: 'HUMAN',
      principalId: HUMAN_A,
      maxSettled: 10,
      nowMs,
    }),
  ]);

  assert.equal(deleted, 0, 'Concurrently referenced check-in must NOT be pruned');
  assert.ok(await getJournalRecordById(oldestCheckin.localTxId), 'Check-in must remain in tx_journal');
  assert.equal((await getJournalRecordById(depRec.localTxId))?.state, 'READY');
});

test('MOB-10.1 R02 & R03: integration suites use real Clean Core exports, real negative auth endpoints, and single verified login', () => {
  const passengerSuite = readFileSync(new URL('./integration/real-backend.test.mjs', import.meta.url), 'utf8');
  const staffSuite = readFileSync(new URL('./integration/staff-backend.test.mjs', import.meta.url), 'utf8');

  // R02: No nonexistent exports or nonexistent endpoints
  for (const bad of [
    'fetchMyBookings',
    'fetchPassengerHome',
    'fetchPassengerProfile',
    'fetchPassengerTrips',
    'fetchTripDetail',
    'fetchShipMapMetadata',
    "'/internal/cruises'",
    "'/internal/ships'",
  ]) {
    assert.equal(passengerSuite.includes(bad), false, `real-backend.test.mjs must not reference ${bad}`);
  }
  for (const realExport of [
    'listMyBookings',
    'getPassengerHome',
    'getPassengerProfile',
    'listPassengerTrips',
    'getPassengerTripDetail',
    'getPassengerShipMap',
    '/internal/cruises/${firstDetail.cruiseId}/bookings',
    '/ships/${firstDetail.shipId}/pos-devices',
  ]) {
    assert.ok(passengerSuite.includes(realExport), `real-backend.test.mjs must use ${realExport}`);
  }

  // R03: Single verified login via loginQaVerifiedSession + explicit SKIPPED/BLOCKED handling
  assert.ok(passengerSuite.includes('loginQaVerifiedSession'));
  assert.ok(passengerSuite.includes('BLOCKED_BY_DATABASE'));
  assert.ok(staffSuite.includes('loginQaVerifiedSession'));
  assert.ok(staffSuite.includes('SKIPPED_BY_ROLE'));
  assert.ok(staffSuite.includes('BLOCKED_BY_DATABASE'));
  assert.equal(staffSuite.includes("'/auth/login'"), false, 'staff-backend.test.mjs must not perform a duplicate /auth/login');
});

test('MOB-10.1 R04: deep-link navigation verifies booking ownership across multi-trip, foreign UUID, expired session, account switch, offline & operations', () => {
  const scopeA = { apiUrl: API_URL, owner: HUMAN_A, signedInAt: 1000 };
  const tripsA = [{ bookingId: BOOKING_A }, { bookingId: BOOKING_B }];

  // 1. Multi-trip A/B: stored selection is A, deep-link requests B -> resolves B without mutating stored selection
  assert.equal(
    resolveAuthorizedBookingId({
      enabled: true,
      scope: scopeA,
      tripsSuccess: true,
      trips: tripsA,
      storedScope: scopeA,
      storedBookingId: BOOKING_A,
      requestedBookingId: BOOKING_B,
    }),
    BOOKING_B,
  );

  // 2. Foreign bookingId (not in current principal's trips) is rejected -> falls back to stored Trip A
  assert.equal(
    resolveAuthorizedBookingId({
      enabled: true,
      scope: scopeA,
      tripsSuccess: true,
      trips: tripsA,
      storedScope: scopeA,
      storedBookingId: BOOKING_A,
      requestedBookingId: FOREIGN_C,
    }),
    BOOKING_A,
  );

  // 3. Invalid UUID is ignored -> falls back to stored Trip A
  assert.equal(
    resolveAuthorizedBookingId({
      enabled: true,
      scope: scopeA,
      tripsSuccess: true,
      trips: tripsA,
      storedScope: scopeA,
      storedBookingId: BOOKING_A,
      requestedBookingId: 'not-a-valid-uuid',
    }),
    BOOKING_A,
  );

  // 4. Account switch: storedScope belongs to prior account -> ignored; foreign bookingId also rejected
  const scopeB = { apiUrl: API_URL, owner: DEVICE_B, signedInAt: 2000 };
  assert.equal(
    resolveAuthorizedBookingId({
      enabled: true,
      scope: scopeB,
      tripsSuccess: true,
      trips: [{ bookingId: FOREIGN_C }],
      storedScope: scopeA,
      storedBookingId: BOOKING_A,
      requestedBookingId: BOOKING_B,
    }),
    FOREIGN_C,
  );

  // 5. Offline restore before trips load -> fails closed (returns null, never trusts unverified deep-link)
  assert.equal(
    resolveAuthorizedBookingId({
      enabled: true,
      scope: scopeA,
      tripsSuccess: false,
      trips: undefined,
      storedScope: scopeA,
      storedBookingId: BOOKING_A,
      requestedBookingId: BOOKING_B,
    }),
    null,
  );

  // 6. Expired & signed-out sessions do NOT leak prior returnTo/bookingId into /login params
  assert.deepEqual(loginLink('expired', '/passenger-qr', BOOKING_A), {
    pathname: '/login',
    params: { state: 'expired' },
  });
  assert.deepEqual(loginLink('signed-out', '/passenger-qr', BOOKING_A), {
    pathname: '/login',
    params: { state: 'default' },
  });
  assert.deepEqual(loginLink('anonymous', '/passenger-qr', BOOKING_B), {
    pathname: '/login',
    params: { state: 'default', returnTo: '/passenger-qr', bookingId: BOOKING_B },
  });

  // 7. Dynamic /passenger-bookings/[bookingId] deep-link supported for valid UUID, rejected for invalid UUID
  const passenger = { role: 'PASSENGER', roles: ['PASSENGER'] };
  const ops = { role: 'OPERATIONS_MANAGER', roles: ['OPERATIONS_MANAGER'] };
  assert.deepEqual(workspaceLink(`/passenger-bookings/${BOOKING_B}`), {
    pathname: '/passenger-bookings/[bookingId]',
    params: { bookingId: BOOKING_B },
  });
  assert.equal(workspaceLink('/passenger-bookings/not-a-uuid'), undefined);
  assert.deepEqual(landingLink(passenger, `/passenger-bookings/${BOOKING_B}`), {
    pathname: '/passenger-bookings/[bookingId]',
    params: { bookingId: BOOKING_B },
  });
  assert.equal(landingLink(passenger, '/operations', BOOKING_B), '/home');
  assert.equal(landingLink(ops, '/passenger-qr', BOOKING_B), null);
});
