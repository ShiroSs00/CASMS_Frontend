import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob062-repro.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const secureMem = new Map();
globalThis.__mob062ReproSecure = {
  getItemAsync: async k => secureMem.get(k) ?? null,
  setItemAsync: async (k, v) => { secureMem.set(k, v); },
  deleteItemAsync: async k => { secureMem.delete(k); },
};

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob062ReproSecure;');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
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
    return next(specifier, ctx);
  },
});

const { getApiUrl } = await import('../src/lib/api/index.ts');
const { __setVaultKeyStorageForTest } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const {
  __setSqliteDriverForTest,
  createInMemorySqliteDriver,
} = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  createDurableJournalRecord,
  updateDurableJournalRecord,
} = await import('../src/features/offline-clean-core/transaction-journal.ts');
const { syncOfflineJournalBatch } = await import('../src/features/offline-clean-core/offline-sync-engine.ts');
const {
  usePosDeviceStore,
} = await import('../src/features/pos-clean-core/device-credential-store.ts');
const {
  clearDevicePosIntentStore,
  createServiceUsageIntent,
  submitServiceUsageIntent,
} = await import('../src/features/pos-clean-core/pos-device-api.ts');
const { __resetOfflineLifecycleForTest } = await import('../src/features/offline-clean-core/offline-lifecycle.ts');
const { verifyRawOperationalSnapshotResponse } = await import('../src/features/offline-clean-core/offline-snapshot-verifier.ts');

const CRUISE_A = '11111111-1111-4111-8111-111111111111';
const CRUISE_B = '22222222-2222-4222-8222-222222222222';
const SHIP_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const CRED_ID = '55555555-5555-4555-8555-555555555555';
const OFFERING_ID = '66666666-6666-4666-8666-666666666666';
const PLACEMENT_ID = '77777777-7777-4777-8777-777777777777';
const AREA_ID = '88888888-8888-4888-8888-888888888888';
const PAX_ID = '99999999-9999-4999-8999-999999999999';
const SESSION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SNAPSHOT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const QR_TOKEN = 'QR_E01_E03_TOKEN_VALID';

function setupVaultAndDb() {
  const kv = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => kv.get(k) ?? null,
    setItemAsync: async (k, v) => { kv.set(k, v); },
    deleteItemAsync: async k => { kv.delete(k); },
  });
  const mem = createInMemorySqliteDriver();
  __setSqliteDriverForTest(mem.driver);
  __resetOfflineLifecycleForTest();
  return mem;
}

function pairTestDevice(apiUrl) {
  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: CRED_ID,
      deviceId: DEVICE_ID,
      deviceToken: 'pos_dev_token_e01_e03',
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

function makeSignedBundle(apiUrl) {
  const now = Date.now();
  return {
    apiUrl,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    session: {
      sessionId: SESSION_ID,
      actorType: 'DEVICE',
      cruiseId: CRUISE_A,
      sessionToken: 'offline_sess_tok_e02_e03',
      snapshotVersion: 1,
      expiresAt: new Date(now + 7_200_000).toISOString(),
      status: 'ACTIVE',
      snapshotId: SNAPSHOT_ID,
      captureValidFrom: new Date(now - 60_000).toISOString(),
      captureValidUntil: new Date(now + 3_600_000).toISOString(),
      uploadValidUntil: new Date(now + 7_200_000).toISOString(),
    },
    snapshot: {
      apiUrl,
      verifiedAtMs: now - 5_000,
      metadata: {
        snapshotId: SNAPSHOT_ID,
        snapshotVersion: 1,
        sessionId: SESSION_ID,
        cruiseId: CRUISE_A,
        shipId: SHIP_ID,
        actorType: 'DEVICE',
        deviceId: DEVICE_ID,
        actorUserId: null,
        posPlacementId: PLACEMENT_ID,
        issuedAt: new Date(now - 60_000).toISOString(),
        captureValidFrom: new Date(now - 60_000).toISOString(),
        captureValidUntil: new Date(now + 3_600_000).toISOString(),
        uploadValidUntil: new Date(now + 7_200_000).toISOString(),
        payloadChecksum: 'a'.repeat(64),
        signatureAlgorithm: 'Ed25519',
        signingKeyId: 'key-e-test',
        serverSignature: 'sig',
      },
      payload: {
        cruiseId: CRUISE_A,
        cruiseCode: 'HL-E02',
        shipId: SHIP_ID,
        actorType: 'DEVICE',
        deviceId: DEVICE_ID,
        actorUserId: null,
        posPlacementId: PLACEMENT_ID,
        shipAreaId: AREA_ID,
        departureAt: new Date(now - 60_000).toISOString(),
        returnAt: new Date(now + 3_600_000).toISOString(),
        offerings: [
          {
            cruiseOfferingId: OFFERING_ID,
            offeringId: OFFERING_ID,
            offeringName: 'Ocean Lounge',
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
            displayInitials: 'N.V.A.',
            checkinStatus: 'NOT_CHECKED_IN',
            qrTokenHash: bytesToHex(sha256(new TextEncoder().encode(QR_TOKEN))),
            qrIssuedAt: new Date(now - 60_000).toISOString(),
            qrExpiresAt: new Date(now + 3_600_000).toISOString(),
            eligibleCruiseOfferingIds: [OFFERING_ID],
          },
        ],
      },
    },
  };
}

test('E01: restart after UNCERTAIN online service usage MUST block new intent for same offering (0 HTTP requests)', async () => {
  setupVaultAndDb();
  const apiUrl = getApiUrl();
  pairTestDevice(apiUrl);

  const origFetch = globalThis.fetch;
  let fetchCount = 0;
  try {
    globalThis.fetch = async () => {
      fetchCount += 1;
      throw new TypeError('Network request failed');
    };

    const intent1 = createServiceUsageIntent({
      cruiseId: CRUISE_A,
      cruiseOfferingId: OFFERING_ID,
      qrToken: QR_TOKEN,
      items: [],
    });
    await assert.rejects(() => submitServiceUsageIntent(intent1));
    assert.equal(fetchCount, 1);

    // Simulate app restart: wipe volatile Zustand workspace store, keeping durable SQLite journal intact!
    clearDevicePosIntentStore();

    const intent2 = createServiceUsageIntent({
      cruiseId: CRUISE_A,
      cruiseOfferingId: OFFERING_ID,
      qrToken: QR_TOKEN,
      items: [],
    });
    await assert.rejects(
      () => submitServiceUsageIntent(intent2),
      err => err && (err.code === 'UNRESOLVED_TRANSACTION_EXISTS' || err.code === 'UNCERTAIN_TRANSACTION_BLOCKING'),
      'Expected durable journal guard to block duplicate intent after restart',
    );
    assert.equal(fetchCount, 1, 'E01: MUST send 0 HTTP requests for second intent when durable journal has UNCERTAIN record');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('E02: CONFIRMED ONLINE_ATTENDANCE on different cruise MUST NOT satisfy pendingCheckinLocalTxId dependency gate', async () => {
  setupVaultAndDb();
  const apiUrl = getApiUrl();
  pairTestDevice(apiUrl);
  const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');
  const bundle = await persistVerifiedBundle(makeSignedBundle(apiUrl));

  // Create a CONFIRMED ONLINE_ATTENDANCE on CRUISE_B (wrong op kind, wrong cruise!)
  const fakeDep = await createDurableJournalRecord({
    clientEventId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    apiUrl,
    principalType: 'HUMAN',
    principalId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    cruiseId: CRUISE_B,
    operationKind: 'ONLINE_ATTENDANCE',
    payload: { bookingPassengerId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' },
  });
  await updateDurableJournalRecord(fakeDep.localTxId, () => ({
    state: 'CONFIRMED',
    reconciliationStatus: 'RECONCILED',
    serverReceived: true,
    createdDomainEntityId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  }));

  // Create an OFFLINE_SERVICE_USAGE depending on fakeDep.localTxId
  const usageEventId = '12121212-1212-4121-8121-121212121212';
  await createDurableJournalRecord({
    clientEventId: usageEventId,
    apiUrl,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    cruiseId: CRUISE_A,
    operationKind: 'OFFLINE_SERVICE_USAGE',
    offlineSessionId: SESSION_ID,
    offlineSnapshotId: SNAPSHOT_ID,
    payload: {
      pendingCheckinDependency: true,
      pendingCheckinLocalTxId: fakeDep.localTxId,
      bookingPassengerId: PAX_ID,
      envelope: {
        clientEventId: usageEventId,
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

  let fetchCalls = 0;
  const summary = await syncOfflineJournalBatch(bundle, {
    fetchImpl: async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({}), { status: 200 });
    },
  });
  assert.equal(fetchCalls, 0, 'E02: dependent usage MUST NOT be uploaded when dependency is ONLINE_ATTENDANCE on another cruise');
  assert.equal(summary.blockedByDependency, 1);
});

test('E03: device unpair during durable SENDING write MUST abort before fetch (0 HTTP requests)', async () => {
  const mem = setupVaultAndDb();
  const apiUrl = getApiUrl();
  pairTestDevice(apiUrl);
  const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');
  const bundle = await persistVerifiedBundle(makeSignedBundle(apiUrl));

  const usageEventId = '34343434-3434-4343-8343-343434343434';
  await createDurableJournalRecord({
    clientEventId: usageEventId,
    apiUrl,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    cruiseId: CRUISE_A,
    operationKind: 'OFFLINE_SERVICE_USAGE',
    offlineSessionId: SESSION_ID,
    offlineSnapshotId: SNAPSHOT_ID,
    payload: {
      pendingCheckinDependency: false,
      bookingPassengerId: PAX_ID,
      envelope: {
        clientEventId: usageEventId,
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

  // Intercept SQLite runAsync: when state transitions to SENDING, unpair the device!
  const baseRun = mem.driver.runAsync.bind(mem.driver);
  mem.driver.runAsync = async (sql, params) => {
    const res = await baseRun(sql, params);
    if (typeof sql === 'string' && /^UPDATE tx_journal/i.test(sql.trim()) && params?.[0] === 'SENDING') {
      usePosDeviceStore.setState({ status: 'unpaired', credential: null });
    }
    return res;
  };

  let fetchCalls = 0;
  await assert.rejects(
    () =>
      syncOfflineJournalBatch(bundle, {
        fetchImpl: async () => {
          fetchCalls += 1;
          return new Response(JSON.stringify({}), { status: 200 });
        },
      }),
    err => err && (err.code === 'PRINCIPAL_MISMATCH' || err.code === 'DEVICE_SCOPE_CHANGED'),
  );
  assert.equal(fetchCalls, 0, 'E03: MUST send 0 HTTP requests if device is unpaired during SENDING write');
});
