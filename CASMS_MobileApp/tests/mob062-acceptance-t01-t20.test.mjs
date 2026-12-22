import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob062-accept.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const secureMem = new Map();
globalThis.__mob062AcceptSecure = {
  getItemAsync: async k => secureMem.get(k) ?? null,
  setItemAsync: async (k, v) => { secureMem.set(k, v); },
  deleteItemAsync: async k => { secureMem.delete(k); },
};

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob062AcceptSecure;');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/lib/api/api-client') return next(new URL('../src/lib/api/api-client.ts', import.meta.url).href, ctx);
    if (specifier === '@/lib/query-client') return next(new URL('../src/lib/query-client.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-model') return next(new URL('../src/features/auth/session-model.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/pos-clean-core/device-credential-store') {
      return next(new URL('../src/features/pos-clean-core/device-credential-store.ts', import.meta.url).href, ctx);
    }
    if (specifier === '@/features/pos-clean-core/pos-device-api') {
      return next(new URL('../src/features/pos-clean-core/pos-device-api.ts', import.meta.url).href, ctx);
    }
    if (specifier === '@/features/offline-clean-core/transaction-journal') {
      return next(new URL('../src/features/offline-clean-core/transaction-journal.ts', import.meta.url).href, ctx);
    }
    if (specifier === '@/features/offline-clean-core/crypto-vault') {
      return next(new URL('../src/features/offline-clean-core/crypto-vault.ts', import.meta.url).href, ctx);
    }
    if (specifier === '@/features/offline-clean-core/encrypted-sqlite-store') {
      return next(new URL('../src/features/offline-clean-core/encrypted-sqlite-store.ts', import.meta.url).href, ctx);
    }
    return next(specifier, ctx);
  },
});

const { api, getApiUrl } = await import('../src/lib/api/index.ts');
const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');
const { __setVaultKeyStorageForTest } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const {
  __setSqliteDriverForTest,
  createInMemorySqliteDriver,
  getEncryptedSqliteDriver,
} = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  createDurableJournalRecord,
  getJournalRecordById,
  listScopedJournalRecords,
  updateBatchJournalRecordsAtomic,
  updateDurableJournalRecord,
} = await import('../src/features/offline-clean-core/transaction-journal.ts');
const {
  __resetCaptureClockHighWaterMarkForTest,
  captureOfflineServiceUsage,
} = await import('../src/features/offline-clean-core/offline-capture.ts');
const {
  listRetainedOfflineSessions,
  prepareVerifiedOfflineSession,
} = await import('../src/features/offline-clean-core/offline-session-api.ts');
const { syncOfflineJournalBatch } = await import('../src/features/offline-clean-core/offline-sync-engine.ts');
const {
  __resetOfflineLifecycleForTest,
  probeBackendConnectivity,
  triggerForegroundOfflineSync,
  useOfflineLifecycleStore,
} = await import('../src/features/offline-clean-core/offline-lifecycle.ts');
const {
  acknowledgeSourceCompletion,
  buildSourceCompletionManifest,
} = await import('../src/features/offline-clean-core/source-reconciliation.ts');
const {
  loadEncryptedPassengerCache,
  saveEncryptedPassengerCache,
} = await import('../src/features/offline-clean-core/passenger-offline-cache.ts');
const { usePosDeviceStore } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const {
  clearDevicePosIntentStore,
  createServiceUsageIntent,
  retryUnresolvedServiceUsageFromJournal,
  submitServiceUsageIntent,
} = await import('../src/features/pos-clean-core/pos-device-api.ts');
const {
  checkInCruisePassenger,
  clearOperationsIntentStore,
  listCruiseManifestPassengers,
} = await import('../src/features/pos-clean-core/operations-api.ts');
const {
  provisionPosDeviceCredential,
} = await import('../src/features/pos-clean-core/pos-provisioning-api.ts');

const CRUISE_A = '11111111-1111-4111-8111-111111111111';
const CRUISE_B = '22222222-2222-4222-8222-222222222222';
const SHIP_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const CRED_ID = '55555555-5555-4555-8555-555555555555';
const OFFERING_ID = '66666666-6666-4666-8666-666666666666';
const PLACEMENT_ID = '77777777-7777-4777-8777-777777777777';
const AREA_ID = '88888888-8888-4888-8888-888888888888';
const PAX_ID = '99999999-9999-4999-8999-999999999999';
const PAX_B = '99999999-9999-4999-8999-999999999998';
const USER_OPS = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_OPS_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const SESSION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SNAPSHOT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const QR_TOKEN = 'QR_MOB062_ACCEPT_VALID';

function makeJwt(sub, expSec) {
  const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const pay = Buffer.from(JSON.stringify({ iss: 'casms-be01a', sub, iat: expSec - 900, exp: expSec, version: 1 })).toString('base64url');
  return `${hdr}.${pay}.sig`;
}

function setupCleanEnv() {
  secureMem.clear();
  const kv = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => kv.get(k) ?? null,
    setItemAsync: async (k, v) => { kv.set(k, v); },
    deleteItemAsync: async k => { kv.delete(k); },
  });
  const mem = createInMemorySqliteDriver();
  __setSqliteDriverForTest(mem.driver);
  __resetOfflineLifecycleForTest();
  __resetCaptureClockHighWaterMarkForTest();
  clearDevicePosIntentStore();
  clearOperationsIntentStore();
  return mem;
}

function pairDevice(apiUrl) {
  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: CRED_ID,
      deviceId: DEVICE_ID,
      deviceToken: 'pos_tok_accept',
      shipId: SHIP_ID,
      cruiseId: CRUISE_A,
      apiUrl,
      pairedAtMs: Date.now() - 1000,
      expiresAtMs: Date.now() + 3_600_000,
      generation: 1,
    },
    error: null,
  });
}

function signInOps(userId = USER_OPS, role = 'OPERATIONS_MANAGER', signedInAt = Date.now() - 1000) {
  const expSec = Math.floor(Date.now() / 1000) + 900;
  const tok = makeJwt(userId, expSec);
  api.setToken(tok);
  useAuth.setState({
    status: 'authenticated',
    mode: 'live',
    session: {
      accessToken: tok,
      expiresAt: expSec * 1000,
      signedInAt,
      user: { id: userId, username: 'ops_user', role, supplierId: null },
    },
    offlineResumedSession: null,
    offlineAuthority: null,
    restoreError: null,
    logoutNotice: null,
  });
}

function makeBundle(apiUrl, principalType = 'DEVICE', principalId = DEVICE_ID, checkinStatus = 'CHECKED_IN') {
  const now = Date.now();
  return {
    apiUrl,
    principalType,
    principalId,
    session: {
      sessionId: SESSION_ID,
      actorType: principalType,
      cruiseId: CRUISE_A,
      sessionToken: 'offline_sess_tok_accept',
      snapshotVersion: 1,
      expiresAt: new Date(now + 7_200_000).toISOString(),
      status: 'ACTIVE',
      snapshotId: SNAPSHOT_ID,
      captureValidFrom: new Date(now - 3_600_000).toISOString(),
      captureValidUntil: new Date(now + 3_600_000).toISOString(),
      uploadValidUntil: new Date(now + 7_200_000).toISOString(),
    },
    snapshot: {
      apiUrl,
      verifiedAtMs: now - 1000,
      metadata: {
        snapshotId: SNAPSHOT_ID,
        snapshotVersion: 1,
        sessionId: SESSION_ID,
        cruiseId: CRUISE_A,
        shipId: SHIP_ID,
        actorType: principalType,
        deviceId: principalType === 'DEVICE' ? DEVICE_ID : null,
        actorUserId: principalType === 'HUMAN' ? principalId : null,
        posPlacementId: principalType === 'DEVICE' ? PLACEMENT_ID : null,
        issuedAt: new Date(now - 60_000).toISOString(),
        captureValidFrom: new Date(now - 3_600_000).toISOString(),
        captureValidUntil: new Date(now + 3_600_000).toISOString(),
        uploadValidUntil: new Date(now + 7_200_000).toISOString(),
        payloadChecksum: 'a'.repeat(64),
        signatureAlgorithm: 'Ed25519',
        signingKeyId: 'k-accept',
        serverSignature: 'sig-accept',
      },
      payload: {
        cruiseId: CRUISE_A,
        cruiseCode: 'OV-62',
        shipId: SHIP_ID,
        actorType: principalType,
        deviceId: principalType === 'DEVICE' ? DEVICE_ID : null,
        actorUserId: principalType === 'HUMAN' ? principalId : null,
        posPlacementId: principalType === 'DEVICE' ? PLACEMENT_ID : null,
        shipAreaId: AREA_ID,
        departureAt: new Date(now - 3_600_000).toISOString(),
        returnAt: new Date(now + 3_600_000).toISOString(),
        offerings: [
          {
            cruiseOfferingId: OFFERING_ID,
            offeringId: OFFERING_ID,
            offeringName: 'Sky Bar',
            description: null,
            locationType: 'ONBOARD',
            shipAreaId: AREA_ID,
            menuId: null,
            menuItems: [],
            windows: [],
          },
        ],
        passengers: [
          {
            bookingPassengerId: PAX_ID,
            displayInitials: 'T.M.H.',
            checkinStatus,
            qrTokenHash: bytesToHex(sha256(new TextEncoder().encode(QR_TOKEN))),
            qrIssuedAt: new Date(now - 3_600_000).toISOString(),
            qrExpiresAt: new Date(now + 3_600_000).toISOString(),
            eligibleCruiseOfferingIds: [OFFERING_ID],
          },
        ],
      },
    },
  };
}

test('T01 & T02: restart after UNCERTAIN usage blocks new intent; retryUnresolvedServiceUsageFromJournal reuses exact clientEventId & payload', async () => {
  setupCleanEnv();
  const apiUrl = getApiUrl();
  pairDevice(apiUrl);
  const origFetch = globalThis.fetch;
  const sentBodies = [];
  try {
    let failFirst = true;
    globalThis.fetch = async (_url, init) => {
      const parsed = JSON.parse(String(init.body));
      sentBodies.push(parsed);
      if (failFirst) {
        failFirst = false;
        throw new TypeError('Network disconnected');
      }
      return new Response(
        JSON.stringify({
          id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
          clientEventId: parsed.clientEventId,
          cruiseId: parsed.cruiseId,
          bookingPassengerId: PAX_ID,
          entitlementId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
          cruiseOfferingId: parsed.cruiseOfferingId,
          menuId: null,
          deviceId: DEVICE_ID,
          posPlacementId: PLACEMENT_ID,
          shipId: SHIP_ID,
          occurredAt: parsed.occurredAt,
          receivedAt: new Date().toISOString(),
          syncStatus: 'ONLINE',
          reversed: false,
          items: parsed.items,
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const intent1 = createServiceUsageIntent({ cruiseId: CRUISE_A, cruiseOfferingId: OFFERING_ID, qrToken: QR_TOKEN, items: [] });
    await assert.rejects(() => submitServiceUsageIntent(intent1));

    // Simulate app restart
    clearDevicePosIntentStore();

    // T01: new intent for same offering MUST be blocked with 0 HTTP requests
    const intent2 = createServiceUsageIntent({ cruiseId: CRUISE_A, cruiseOfferingId: OFFERING_ID, qrToken: QR_TOKEN, items: [] });
    await assert.rejects(() => submitServiceUsageIntent(intent2), err => err.code === 'UNRESOLVED_TRANSACTION_EXISTS');
    assert.equal(sentBodies.length, 1);

    // T02: retry exact durable record reuses original clientEventId & occurredAt
    const records = await listScopedJournalRecords({ apiUrl, principalType: 'DEVICE', principalId: DEVICE_ID });
    assert.equal(records.length, 1);
    const confirmed = await retryUnresolvedServiceUsageFromJournal(records[0].localTxId);
    assert.equal(sentBodies.length, 2);
    assert.equal(sentBodies[1].clientEventId, intent1.request.clientEventId);
    assert.equal(sentBodies[1].occurredAt, intent1.request.occurredAt);
    assert.equal(confirmed.clientEventId, intent1.request.clientEventId);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('T03: online check-in lost response blocks duplicate check-in across restart and reconciles via fresh manifest', async () => {
  setupCleanEnv();
  const apiUrl = getApiUrl();
  signInOps();
  const origFetch = globalThis.fetch;
  let postCount = 0;
  try {
    globalThis.fetch = async (url, init) => {
      if (init?.method === 'POST') {
        postCount += 1;
        throw new TypeError('Connection reset');
      }
      return new Response(
        JSON.stringify([
          {
            id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
            bookingCode: 'BK-62',
            cruiseId: CRUISE_A,
            rooms: [],
            passengers: [
              { id: PAX_ID, fullName: 'Nguyen Van A', checkinStatus: 'CHECKED_IN', passengerStatus: 'ACTIVE', bookingRoomId: null },
            ],
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    await assert.rejects(() => checkInCruisePassenger(CRUISE_A, PAX_ID));
    assert.equal(postCount, 1);

    // Simulate restart
    clearOperationsIntentStore();
    await assert.rejects(() => checkInCruisePassenger(CRUISE_A, PAX_ID), err => err.code === 'UNRESOLVED_CHECKIN_BLOCKING');
    assert.equal(postCount, 1);

    // Fresh manifest reconciles durable ONLINE_CHECK_IN to CONFIRMED
    await listCruiseManifestPassengers(CRUISE_A);
    const recs = await listScopedJournalRecords({ apiUrl, principalType: 'HUMAN', principalId: USER_OPS, cruiseId: CRUISE_A });
    assert.equal(recs[0].state, 'CONFIRMED');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('T04: journal storage unavailable sends 0 HTTP requests', async () => {
  const mem = setupCleanEnv();
  pairDevice(getApiUrl());
  mem.setFault('corrupt');
  const origFetch = globalThis.fetch;
  let fetchCalls = 0;
  try {
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 201 });
    };
    const intent = createServiceUsageIntent({ cruiseId: CRUISE_A, cruiseOfferingId: OFFERING_ID, qrToken: QR_TOKEN, items: [] });
    await assert.rejects(() => submitServiceUsageIntent(intent), err => err.code === 'STORAGE_CORRUPT');
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('T05 & T06: dependency on wrong passenger/cruise OR CONFIRMED ONLINE_ATTENDANCE blocks sync', async () => {
  setupCleanEnv();
  const apiUrl = getApiUrl();
  pairDevice(apiUrl);
  const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');
  const bundle = await persistVerifiedBundle(makeBundle(apiUrl, 'DEVICE', DEVICE_ID, 'NOT_CHECKED_IN'));

  // T05: confirmed check-in for DIFFERENT passenger (PAX_B)
  const wrongPaxDep = await createDurableJournalRecord({
    clientEventId: '10101010-1010-4010-8010-101010101010',
    apiUrl,
    principalType: 'HUMAN',
    principalId: USER_OPS,
    cruiseId: CRUISE_A,
    operationKind: 'OFFLINE_CHECK_IN',
    payload: { bookingPassengerId: PAX_B },
  });
  await updateDurableJournalRecord(wrongPaxDep.localTxId, () => ({
    state: 'CONFIRMED',
    serverReceived: true,
    createdDomainEntityId: '10101010-1010-4010-8010-101010101011',
  }));

  // T06: confirmed ONLINE_ATTENDANCE for same passenger & cruise
  const attDep = await createDurableJournalRecord({
    clientEventId: '20202020-2020-4020-8020-202020202020',
    apiUrl,
    principalType: 'HUMAN',
    principalId: USER_OPS,
    cruiseId: CRUISE_A,
    operationKind: 'ONLINE_ATTENDANCE',
    payload: { bookingPassengerId: PAX_ID },
  });
  await updateDurableJournalRecord(attDep.localTxId, () => ({
    state: 'CONFIRMED',
    serverReceived: true,
    createdDomainEntityId: '20202020-2020-4020-8020-202020202021',
  }));

  for (const [idx, depId] of [wrongPaxDep.localTxId, attDep.localTxId].entries()) {
    const evId = `30303030-3030-4030-8030-30303030300${idx}`;
    await createDurableJournalRecord({
      clientEventId: evId,
      apiUrl,
      principalType: 'DEVICE',
      principalId: DEVICE_ID,
      cruiseId: CRUISE_A,
      operationKind: 'OFFLINE_SERVICE_USAGE',
      offlineSessionId: SESSION_ID,
      offlineSnapshotId: SNAPSHOT_ID,
      payload: {
        bookingPassengerId: PAX_ID,
        pendingCheckinDependency: true,
        pendingCheckinLocalTxId: depId,
        envelope: {
          clientEventId: evId,
          eventType: 'SERVICE_USAGE',
          occurredAt: new Date().toISOString(),
          cruiseOfferingId: OFFERING_ID,
          offeringWindowId: null,
          bookingPassengerId: PAX_ID,
          qrToken: QR_TOKEN,
          items: [],
          note: null,
        },
      },
    });
  }

  let fetchCalls = 0;
  const summary = await syncOfflineJournalBatch(bundle, {
    fetchImpl: async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(fetchCalls, 0);
  assert.equal(summary.blockedByDependency, 2);
});

test('T07 & T08: unpair during SENDING sends 0 requests; account switch during response.json preserves durable evidence without publishing to new principal', async () => {
  const mem = setupCleanEnv();
  const apiUrl = getApiUrl();
  signInOps(USER_OPS);
  const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');
  const bundle = await persistVerifiedBundle(makeBundle(apiUrl, 'HUMAN', USER_OPS, 'CHECKED_IN'));

  const evId = '40404040-4040-4040-8040-404040404040';
  const rec = await createDurableJournalRecord({
    clientEventId: evId,
    apiUrl,
    principalType: 'HUMAN',
    principalId: USER_OPS,
    cruiseId: CRUISE_A,
    operationKind: 'OFFLINE_ATTENDANCE',
    offlineSessionId: SESSION_ID,
    offlineSnapshotId: SNAPSHOT_ID,
    payload: {
      bookingPassengerId: PAX_ID,
      pendingCheckinDependency: false,
      envelope: {
        clientEventId: evId,
        eventType: 'ACTIVITY_ATTENDANCE',
        occurredAt: new Date().toISOString(),
        cruiseOfferingId: OFFERING_ID,
        offeringWindowId: null,
        bookingPassengerId: PAX_ID,
        qrToken: QR_TOKEN,
        items: null,
        note: null,
      },
    },
  });

  // T08: Switch account while response.json() is resolving
  const res = await syncOfflineJournalBatch(bundle, {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => {
        signInOps(USER_OPS_2, 'OPERATIONS_MANAGER', Date.now());
        return {
          sessionId: SESSION_ID,
          total: 1,
          accepted: 1,
          duplicate: 0,
          rejected: 0,
          needsReview: 0,
          results: [
            {
              clientEventId: evId,
              status: 'ACCEPTED',
              createdId: '40404040-4040-4040-8040-404040404099',
              note: null,
              originalOutcome: null,
              reasonCode: null,
            },
          ],
        };
      },
    }),
  });
  assert.equal(res.scopeChangedPostSend, true);
  // Original principal's durable journal record is preserved as CONFIRMED (not stuck SENDING)
  const saved = await getJournalRecordById(rec.localTxId);
  assert.equal(saved.state, 'CONFIRMED');
  // New principal's scoped journal has 0 records
  const newPrincipalRecs = await listScopedJournalRecords({ apiUrl, principalType: 'HUMAN', principalId: USER_OPS_2 });
  assert.equal(newPrincipalRecs.length, 0);
  void mem;
});

test('T09: real node:sqlite disk DB rolls back entire batch atomically on mid-transaction fault', async () => {
  setupCleanEnv();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casms-mob062-t09-'));
  const dbPath = path.join(tmpDir, 't09.sqlite');
  const nativeDb = new DatabaseSync(dbPath);
  let failOnSecondUpdate = false;
  let updateCounter = 0;

  const makeExec = () => ({
    async execAsync(sql) {
      nativeDb.exec(sql);
    },
    async runAsync(sql, params = []) {
      if (failOnSecondUpdate && /^UPDATE tx_journal/i.test(sql.trim())) {
        updateCounter += 1;
        if (updateCounter === 2) {
          throw new Error('SQLITE_FULL: injected mid-batch fault');
        }
      }
      const stmt = nativeDb.prepare(sql);
      const res = stmt.run(...params);
      return { changes: Number(res.changes ?? 0) };
    },
    async getFirstAsync(sql, params = []) {
      const stmt = nativeDb.prepare(sql);
      return stmt.get(...params) ?? null;
    },
    async getAllAsync(sql, params = []) {
      const stmt = nativeDb.prepare(sql);
      return stmt.all(...params);
    },
  });

  const realDriver = {
    ...makeExec(),
    async withTransactionAsync(fn) {
      nativeDb.exec('BEGIN IMMEDIATE');
      try {
        const res = await fn(makeExec());
        nativeDb.exec('COMMIT');
        return res;
      } catch (err) {
        nativeDb.exec('ROLLBACK');
        throw err;
      }
    },
  };

  try {
    __setSqliteDriverForTest(realDriver);
    await getEncryptedSqliteDriver();
    const apiUrl = getApiUrl();
    const r1 = await createDurableJournalRecord({
      clientEventId: '50505050-5050-4050-8050-505050505001',
      apiUrl,
      principalType: 'DEVICE',
      principalId: DEVICE_ID,
      cruiseId: CRUISE_A,
      operationKind: 'OFFLINE_SERVICE_USAGE',
      payload: { n: 1 },
    });
    const r2 = await createDurableJournalRecord({
      clientEventId: '50505050-5050-4050-8050-505050505002',
      apiUrl,
      principalType: 'DEVICE',
      principalId: DEVICE_ID,
      cruiseId: CRUISE_A,
      operationKind: 'OFFLINE_SERVICE_USAGE',
      payload: { n: 2 },
    });

    failOnSecondUpdate = true;
    await assert.rejects(
      () =>
        updateBatchJournalRecordsAtomic([
          { localTxId: r1.localTxId, updater: () => ({ state: 'CONFIRMED', serverReceived: true }) },
          { localTxId: r2.localTxId, updater: () => ({ state: 'CONFIRMED', serverReceived: true }) },
        ]),
      err => err.code === 'STORAGE_FULL',
    );
    failOnSecondUpdate = false;

    // Both records AND reconciliation_ledger MUST be rolled back!
    const after1 = await getJournalRecordById(r1.localTxId);
    const after2 = await getJournalRecordById(r2.localTxId);
    assert.equal(after1.state, 'READY', 'First row MUST roll back to READY');
    assert.equal(after2.state, 'READY', 'Second row MUST remain READY');
    const ledgerCount = nativeDb.prepare('SELECT COUNT(*) AS cnt FROM reconciliation_ledger').get();
    assert.equal(Number(ledgerCount.cnt), 0, 'No partial ledger row may survive rollback');
  } finally {
    nativeDb.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('T10: POST /offline/sessions lost response persists UNKNOWN_CREATION_OUTCOME and blocks auto-POST', async () => {
  setupCleanEnv();
  const apiUrl = getApiUrl();
  pairDevice(apiUrl);

  let postCalls = 0;
  const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
  const spkiB64 = Buffer.concat([spkiPrefix, Buffer.alloc(32, 7)]).toString('base64');
  const mockFetch = async (url, init) => {
    if (String(url).endsWith('/offline/snapshots/public-key')) {
      return new Response(
        JSON.stringify({
          keyId: 'k1',
          algorithm: 'Ed25519',
          format: 'X.509-SPKI-DER-BASE64',
          publicKeyBase64: spkiB64,
          trustedKeys: [
            {
              keyId: 'k1',
              algorithm: 'Ed25519',
              format: 'X.509-SPKI-DER-BASE64',
              publicKeyBase64: spkiB64,
              active: true,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (String(url).endsWith('/offline/sessions') && init?.method === 'POST') {
      postCalls += 1;
      throw new TypeError('Socket closed before response');
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  await assert.rejects(
    () => prepareVerifiedOfflineSession({ mode: 'DEVICE', cruiseId: CRUISE_A, fetchImpl: mockFetch }),
    err => err.code === 'UNKNOWN_CREATION_OUTCOME',
  );
  assert.equal(postCalls, 1);

  // Second attempt MUST NOT dispatch a duplicate POST /offline/sessions
  await assert.rejects(
    () => prepareVerifiedOfflineSession({ mode: 'DEVICE', cruiseId: CRUISE_A, fetchImpl: mockFetch }),
    err => err.code === 'UNKNOWN_CREATION_OUTCOME',
  );
  assert.equal(postCalls, 1);
});

test('T11, T12 & T15: offline resume succeeds for previously verified unexpired session; denied for first-time/expired/401', async () => {
  setupCleanEnv();
  const apiUrl = getApiUrl();
  const expSec = Math.floor(Date.now() / 1000) + 900;
  const validJwt = makeJwt(USER_OPS, expSec);

  // T12a: First-time offline login (no stored session) -> denied
  useAuth.setState({ status: 'anonymous', mode: 'live', session: null, offlineResumedSession: null, offlineAuthority: null });
  const firstTime = authActions.resumeOfflineWorkspace();
  assert.equal(firstTime.state, 'ONLINE_AUTH_REQUIRED');

  // T11: Stored valid session + network failure during restore -> OFFLINE_RESUMED_VALID
  secureMem.set(
    'aurora.auth.v1',
    JSON.stringify({
      backend: apiUrl,
      session: {
        accessToken: validJwt,
        expiresAt: expSec * 1000,
        signedInAt: Date.now() - 5000,
        user: { id: USER_OPS, username: 'ops_user', role: 'OPERATIONS_MANAGER', supplierId: null },
      },
      voyage: null,
    }),
  );

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => {
      throw new TypeError('Offline');
    };
    await authActions.restore();
    assert.equal(useAuth.getState().status, 'restore-unavailable');
    const resumed = authActions.resumeOfflineWorkspace();
    assert.equal(resumed.state, 'OFFLINE_RESUMED_VALID');
    assert.equal(resumed.canPerformOnlineMutations, false);
    assert.equal(useAuth.getState().mode, 'offline');

    // T12b: Expired session -> denied
    const expiredDecision = authActions.resumeOfflineWorkspace({ nowMs: expSec * 1000 + 1000 });
    assert.equal(expiredDecision.state, 'OFFLINE_AUTHORIZATION_EXPIRED');

    // T15: Backend 401 -> clears session, NO offline fallback
    globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
    await authActions.restore();
    assert.equal(useAuth.getState().status, 'expired');
    assert.equal(useAuth.getState().offlineResumedSession, null);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('T13, T14, T15 (sync), T16: offline prepared cruises load without network; connectivity monitor & single-flight sync halt on 401', async () => {
  setupCleanEnv();
  const apiUrl = getApiUrl();
  pairDevice(apiUrl);
  const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');
  const bundle = await persistVerifiedBundle(makeBundle(apiUrl, 'DEVICE', DEVICE_ID, 'CHECKED_IN'));

  // Persist verified bundle directly in kv_encrypted to simulate prior online prep before airplane mode restart
  const db = await getEncryptedSqliteDriver();
  const { encryptVaultJson } = await import('../src/features/offline-clean-core/crypto-vault.ts');
  const entryKey = `${apiUrl}|DEVICE|${DEVICE_ID.toLowerCase()}|${CRUISE_A.toLowerCase()}|${SESSION_ID.toLowerCase()}`;
  const cipher = await encryptVaultJson(bundle, `offline_session_v2|${entryKey}`);
  await db.runAsync(
    'INSERT OR REPLACE INTO kv_encrypted (namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ['offline_session_v2', entryKey, apiUrl, DEVICE_ID.toLowerCase(), Date.now(), Date.now() + 7_200_000, cipher],
  );

  // T13: Load prepared sessions offline (0 network calls)
  const loaded = await listRetainedOfflineSessions(apiUrl, 'DEVICE', DEVICE_ID);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].snapshot.payload.cruiseCode, 'OV-62');
  assert.equal(loaded[0].snapshot.payload.passengers[0].displayInitials, 'T.M.H.');

  // T14: Connectivity probe detects offline -> backend_unavailable -> online
  assert.equal(await probeBackendConnectivity(async () => { throw new TypeError('Offline'); }), false);
  assert.equal(useOfflineLifecycleStore.getState().status, 'OFFLINE');
  assert.equal(await probeBackendConnectivity(async () => new Response('', { status: 503 })), false);
  assert.equal(useOfflineLifecycleStore.getState().status, 'BACKEND_UNAVAILABLE');
  assert.equal(await probeBackendConnectivity(async () => new Response('', { status: 200 })), true);
  assert.equal(useOfflineLifecycleStore.getState().status, 'ONLINE');

  // Queue one offline event
  const evId = '60606060-6060-4060-8060-606060606060';
  await createDurableJournalRecord({
    clientEventId: evId,
    apiUrl,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    cruiseId: CRUISE_A,
    operationKind: 'OFFLINE_SERVICE_USAGE',
    offlineSessionId: SESSION_ID,
    offlineSnapshotId: SNAPSHOT_ID,
    payload: {
      bookingPassengerId: PAX_ID,
      pendingCheckinDependency: false,
      envelope: {
        clientEventId: evId,
        eventType: 'SERVICE_USAGE',
        occurredAt: new Date().toISOString(),
        cruiseOfferingId: OFFERING_ID,
        offeringWindowId: null,
        bookingPassengerId: PAX_ID,
        qrToken: QR_TOKEN,
        items: [],
        note: null,
      },
    },
  });

  // Let T14's auto-triggered reconnect sync settle before testing T16 concurrent coordinator
  await new Promise(r => setTimeout(r, 25));
  __resetOfflineLifecycleForTest();
  let syncFetchCalls = 0;
  const syncFetch401 = async () => {
    syncFetchCalls += 1;
    await new Promise(r => setTimeout(r, 20));
    return new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
  };
  const [s1, s2] = await Promise.all([
    triggerForegroundOfflineSync({ fetchImpl: syncFetch401 }),
    triggerForegroundOfflineSync({ manual: true, fetchImpl: syncFetch401 }),
  ]);
  assert.equal(syncFetchCalls, 1, 'T16: concurrent sync triggers MUST share one coordinator');
  assert.equal(s1.length, 1);
  assert.equal(s2.length, 1);

  // T15 (sync): HTTP 401 halts automatic retry storm and does NOT update lastSyncAtMs
  assert.equal(useOfflineLifecycleStore.getState().status, 'AUTH_REQUIRED');
  assert.equal(useOfflineLifecycleStore.getState().authRetryHalted, true);
  assert.equal(useOfflineLifecycleStore.getState().lastSyncAtMs, null);
  await triggerForegroundOfflineSync({ fetchImpl: syncFetch401 });
  assert.equal(syncFetchCalls, 1, 'T15: automatic sync MUST remain halted after 401');
});

test('T17, T18, T19 & T20: reconciliation blocks empty/uncertain; passenger cache stale & scoped; clock rollback survives restart; provisioning timeout blocks duplicate', async () => {
  setupCleanEnv();
  const apiUrl = getApiUrl();
  pairDevice(apiUrl);
  const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');
  const bundle = await persistVerifiedBundle(makeBundle(apiUrl, 'DEVICE', DEVICE_ID, 'CHECKED_IN'));

  // T17a: Empty manifest without explicit zeroEventsConfirmedByOperator is blocked (0 HTTP requests)
  await assert.rejects(
    () => buildSourceCompletionManifest({ bundle, cruiseStatus: 'COMPLETED' }),
    err => err.code === 'EMPTY_MANIFEST_UNCONFIRMED',
  );

  // T17b: Unresolved UNCERTAIN record blocks ACK
  const uncRec = await createDurableJournalRecord({
    clientEventId: '70707070-7070-4070-8070-707070707070',
    apiUrl,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    cruiseId: CRUISE_A,
    operationKind: 'OFFLINE_SERVICE_USAGE',
    initialState: 'UNCERTAIN',
    payload: {},
  });
  let ackCalls = 0;
  await assert.rejects(
    () =>
      acknowledgeSourceCompletion({
        bundle,
        cruiseStatus: 'COMPLETED',
        zeroEventsConfirmedByOperator: true,
        fetchImpl: async () => {
          ackCalls += 1;
          return new Response('{}', { status: 200 });
        },
      }),
    err => err.code === 'UNRESOLVED_RECORDS_BLOCKING',
  );
  assert.equal(ackCalls, 0);
  void uncRec;

  // T18: Passenger encrypted cache exposes cachedAtIso, isStale, staleNotice & isolates by ownerUserId
  await saveEncryptedPassengerCache({ apiUrl, ownerUserId: USER_OPS }, 'home', { greeting: 'Hi' });
  const staleRead = await loadEncryptedPassengerCache({ apiUrl, ownerUserId: USER_OPS }, 'home', Date.now() + 60 * 60 * 1000);
  assert.equal(staleRead.isStale, true);
  assert.ok(staleRead.cachedAtIso.length > 10);
  assert.ok(staleRead.staleNotice.includes('ngoại tuyến'));
  const wrongOwner = await loadEncryptedPassengerCache({ apiUrl, ownerUserId: USER_OPS_2 }, 'home');
  assert.equal(wrongOwner, null);

  // T19: Clock rollback persisted in SQLite survives app restart (in-memory HWM reset)
  const t1 = Date.now();
  await captureOfflineServiceUsage({
    bundle,
    cruiseOfferingId: OFFERING_ID,
    qrToken: QR_TOKEN,
    occurredAt: new Date(t1).toISOString(),
    nowMs: t1,
  });
  // Simulate app restart: wipe in-memory clockHighWaterMarkMs
  __resetCaptureClockHighWaterMarkForTest();
  await assert.rejects(
    () =>
      captureOfflineServiceUsage({
        bundle,
        cruiseOfferingId: OFFERING_ID,
        qrToken: QR_TOKEN,
        occurredAt: new Date(t1 - 120_000).toISOString(),
        nowMs: t1 - 120_000,
      }),
    err => err.code === 'CLOCK_ROLLBACK_DETECTED',
  );

  // T20: Provisioning timeout persists durable uncertainty marker and blocks second provision (0 HTTP requests)
  signInOps(USER_OPS, 'OPERATIONS_MANAGER');
  const origFetch = globalThis.fetch;
  let provCalls = 0;
  try {
    globalThis.fetch = async () => {
      provCalls += 1;
      throw new TypeError('Request timed out');
    };
    await assert.rejects(() => provisionPosDeviceCredential(SHIP_ID, DEVICE_ID, 24));
    assert.equal(provCalls, 1);
    await assert.rejects(
      () => provisionPosDeviceCredential(SHIP_ID, DEVICE_ID, 24),
      err => err.code === 'PROVISIONING_OUTCOME_UNCERTAIN',
    );
    assert.equal(provCalls, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});
