import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob06-g0.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const secureMem = new Map();
let secureOverrides = {};
globalThis.__mob06G0Secure = {
  getItemAsync: async k =>
    secureOverrides.getItemAsync ? secureOverrides.getItemAsync(k) : (secureMem.get(k) ?? null),
  setItemAsync: async (k, v) =>
    secureOverrides.setItemAsync ? secureOverrides.setItemAsync(k, v) : (secureMem.set(k, v), undefined),
  deleteItemAsync: async k =>
    secureOverrides.deleteItemAsync ? secureOverrides.deleteItemAsync(k) : (secureMem.delete(k), undefined),
};

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob06G0Secure;');
    }
    if (specifier === 'expo-crypto') {
      return fx('import { randomBytes } from "node:crypto"; export const getRandomBytes = (n) => new Uint8Array(randomBytes(n));');
    }
    if (specifier === 'expo-sqlite') {
      return fx('export async function openDatabaseAsync() { throw new Error("native-sqlite-mock"); }');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-model') return next(new URL('../src/features/auth/session-model.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { api } = await import('../src/lib/api/index.ts');
const { useAuth } = await import('../src/features/auth/session-store.ts');
const { posDeviceActions, usePosDeviceStore } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const {
  clearDevicePosIntentStore,
  createReversalIntent,
  createServiceUsageIntent,
  submitReversalIntent,
  submitServiceUsageIntent,
  usePosIntentStore,
} = await import('../src/features/pos-clean-core/pos-device-api.ts');
const {
  checkInCruisePassenger,
  clearOperationsIntentStore,
  listCruiseManifestPassengers,
  useOperationsIntentStore,
} = await import('../src/features/pos-clean-core/operations-api.ts');
const {
  __resetVaultKeyCacheForTest,
  __setVaultKeyStorageForTest,
  generateSecureUuidV4,
} = await import('../src/features/offline-clean-core/crypto-vault.ts');
const {
  __setSqliteDriverForTest,
  createInMemorySqliteDriver,
} = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  createDurableJournalRecord,
  getJournalRecordById,
  listScopedJournalRecords,
  pruneSettledJournalHistory,
  recoverInterruptedTransactions,
  updateDurableJournalRecord,
} = await import('../src/features/offline-clean-core/transaction-journal.ts');

const SHIP_A = '11111111-1111-4111-8111-111111111111';
const DEVICE_A = '22222222-2222-4222-8222-222222222222';
const DEVICE_B = '22222222-2222-4222-8222-222222222223';
const CRED_A = '33333333-3333-4333-8333-333333333333';
const CRUISE_A = '44444444-4444-4444-8444-444444444444';
const OFFERING_A = '55555555-5555-4555-8555-555555555555';
const OFFERING_B = '55555555-5555-4555-8555-555555555556';
const USAGE_A = '77777777-7777-4777-8777-777777777777';
const PASSENGER_A = '88888888-8888-4888-8888-888888888888';
const BOOKING_A = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const futureIso = () => new Date(Date.now() + 3_600_000).toISOString();

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function pairFreshDevice() {
  secureOverrides = {};
  secureMem.clear();
  await posDeviceActions.pair({
    credentialId: CRED_A,
    deviceId: DEVICE_A,
    shipId: SHIP_A,
    deviceToken: 'pos-token-g0',
    expiresAt: futureIso(),
    status: 'ACTIVE',
    cruiseId: CRUISE_A,
  });
  clearDevicePosIntentStore();
}

test('C01 (G0.1): two concurrent offerings under same device & cruise both failing with HTTP 500 coexist without overwriting each other', async () => {
  await pairFreshDevice();
  const intentA = createServiceUsageIntent({ cruiseId: CRUISE_A, cruiseOfferingId: OFFERING_A, qrToken: 'QR-off-A' });
  const intentB = createServiceUsageIntent({ cruiseId: CRUISE_A, cruiseOfferingId: OFFERING_B, qrToken: 'QR-off-B' });

  const [resA, resB] = await Promise.allSettled([
    submitServiceUsageIntent(intentA, { fetchImpl: async () => new Response('errA', { status: 500 }) }),
    submitServiceUsageIntent(intentB, { fetchImpl: async () => new Response('errB', { status: 500 }) }),
  ]);
  assert.equal(resA.status, 'rejected');
  assert.equal(resB.status, 'rejected');

  const map = usePosIntentStore.getState().usageIntentsByEventId;
  assert.equal(map[intentA.request.clientEventId]?.state, 'uncertain');
  assert.equal(map[intentB.request.clientEventId]?.state, 'uncertain');
});

test('C02 (G0.1): uncertain reversal A blocks creating/submitting a new reversal B with different clientReversalId for same usageId', async () => {
  await pairFreshDevice();
  const revA = createReversalIntent(USAGE_A, 'Wrong scan A', 'device');
  await assert.rejects(
    () => submitReversalIntent(revA, { fetchImpl: async () => new Response('500', { status: 500 }) }),
  );
  assert.equal(usePosIntentStore.getState().reversalsByUsageId[USAGE_A.toLowerCase()]?.state, 'uncertain');

  const revB = createReversalIntent(USAGE_A, 'Wrong scan B', 'device');
  let called = false;
  await assert.rejects(
    () =>
      submitReversalIntent(revB, {
        fetchImpl: async () => {
          called = true;
          return new Response('{}', { status: 201 });
        },
      }),
    /chưa rõ kết quả/,
  );
  assert.equal(called, false);
  assert.equal(
    usePosIntentStore.getState().reversalsByUsageId[USAGE_A.toLowerCase()]?.intent.request.clientReversalId,
    revA.request.clientReversalId,
  );
});

test('C03 (G0.1): pre-mutation manifest GET returning NOT_CHECKED_IN NEVER clears uncertain check-in; fresh manifest with CHECKED_IN DOES', async () => {
  const prev = useAuth.getState();
  const origRequest = api.request;
  clearOperationsIntentStore();
  try {
    useAuth.setState({
      status: 'authenticated',
      session: {
        accessToken: 'jwt-ops',
        expiresAt: Date.now() + 900_000,
        signedInAt: Date.now(),
        user: { id: USER_A, username: 'ops', role: 'OPERATIONS_MANAGER', supplierId: null },
      },
    });

    const staleManifestGate = deferred();
    api.request = async path => {
      if (path.includes('/bookings')) {
        await staleManifestGate.promise;
        return [
          {
            id: BOOKING_A,
            bookingCode: 'BK-C03',
            cruiseId: CRUISE_A,
            rooms: [],
            passengers: [{ id: PASSENGER_A, fullName: 'Pax A', checkinStatus: 'NOT_CHECKED_IN', passengerStatus: 'ACTIVE' }],
          },
        ];
      }
      throw new Error('network drop');
    };

    // Start manifest GET BEFORE check-in
    const staleManifestPromise = listCruiseManifestPassengers(CRUISE_A);
    await new Promise(r => setTimeout(r, 10));

    // Check-in fails with network error -> recorded in uncertainCheckins
    await assert.rejects(() => checkInCruisePassenger(CRUISE_A, PASSENGER_A, 'note'));
    assert.equal(Object.keys(useOperationsIntentStore.getState().uncertainCheckins).length, 1);

    // Fresh non-idempotent check-in MUST be blocked while uncertain
    await assert.rejects(() => checkInCruisePassenger(CRUISE_A, PASSENGER_A, 'retry'), /chưa rõ kết quả/);

    // Now the STALE manifest resolves with NOT_CHECKED_IN -> MUST NOT clear uncertainty!
    staleManifestGate.resolve();
    await staleManifestPromise;
    assert.equal(Object.keys(useOperationsIntentStore.getState().uncertainCheckins).length, 1);

    // A NEWER manifest returning NOT_CHECKED_IN STILL must NOT clear uncertainty
    await new Promise(r => setTimeout(r, 10));
    api.request = async () => [
      {
        id: BOOKING_A,
        bookingCode: 'BK-C03',
        cruiseId: CRUISE_A,
        rooms: [],
        passengers: [{ id: PASSENGER_A, fullName: 'Pax A', checkinStatus: 'NOT_CHECKED_IN', passengerStatus: 'ACTIVE' }],
      },
    ];
    await listCruiseManifestPassengers(CRUISE_A);
    assert.equal(Object.keys(useOperationsIntentStore.getState().uncertainCheckins).length, 1);

    // A NEWER manifest returning authoritative CHECKED_IN clears uncertainty
    api.request = async () => [
      {
        id: BOOKING_A,
        bookingCode: 'BK-C03',
        cruiseId: CRUISE_A,
        rooms: [],
        passengers: [{ id: PASSENGER_A, fullName: 'Pax A', checkinStatus: 'CHECKED_IN', passengerStatus: 'ACTIVE' }],
      },
    ];
    await listCruiseManifestPassengers(CRUISE_A);
    assert.equal(Object.keys(useOperationsIntentStore.getState().uncertainCheckins).length, 0);
  } finally {
    api.request = origRequest;
    useAuth.setState(prev);
  }
});

test('C04 (G0.1): timed-out pair() neutralizes late SecureStore write so subsequent restore() NEVER publishes it', async () => {
  secureMem.clear();
  const delayedWrite = deferred();
  let writeCount = 0;
  secureOverrides = {
    setItemAsync: async (k, v) => {
      writeCount += 1;
      if (writeCount === 1) {
        await delayedWrite.promise;
      }
      secureMem.set(k, v);
    },
  };

  await assert.rejects(
    () =>
      posDeviceActions.pair(
        {
          credentialId: CRED_A,
          deviceId: DEVICE_A,
          shipId: SHIP_A,
          deviceToken: 'pos-token-late',
          expiresAt: futureIso(),
          status: 'ACTIVE',
          cruiseId: CRUISE_A,
        },
        25,
      ),
    /quá thời gian/,
  );

  // Delayed write now resolves
  delayedWrite.resolve();
  await new Promise(r => setTimeout(r, 30));

  // Subsequent restore MUST NOT publish the timed-out credential
  await posDeviceActions.restore();
  assert.notEqual(usePosDeviceStore.getState().status, 'paired');
  assert.equal(usePosDeviceStore.getState().credential, null);
});

test('C05 (G0.1): post-send abort during fetch classifies usage as UNCERTAIN (not rejected), while pre-send abort is unsent', async () => {
  const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import(
    '../src/features/offline-clean-core/encrypted-sqlite-store.ts'
  );
  __setSqliteDriverForTest(createInMemorySqliteDriver().driver);
  await pairFreshDevice();

  // Pre-send abort -> unsent (PRE_SEND_ABORTED, not uncertain)
  const preAc = new AbortController();
  preAc.abort();
  const intentPre = createServiceUsageIntent({ cruiseId: CRUISE_A, cruiseOfferingId: OFFERING_A, qrToken: 'QR-pre' });
  await assert.rejects(() => submitServiceUsageIntent(intentPre, { signal: preAc.signal }), /trước khi gửi/);
  assert.equal(usePosIntentStore.getState().usageIntentsByEventId[intentPre.request.clientEventId]?.state, 'rejected');

  // Post-send abort during fetch with late response -> UNCERTAIN
  clearDevicePosIntentStore();
  const postAc = new AbortController();
  const intentPost = createServiceUsageIntent({ cruiseId: CRUISE_A, cruiseOfferingId: OFFERING_A, qrToken: 'QR-post' });
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intentPost, {
        signal: postAc.signal,
        fetchImpl: async () => {
          postAc.abort();
          return new Response(JSON.stringify({ id: USAGE_A }), { status: 201 });
        },
      }),
    /hủy sau khi gửi/,
  );
  assert.equal(usePosIntentStore.getState().usageIntentsByEventId[intentPost.request.clientEventId]?.state, 'uncertain');
});

test('G0.2 & G0.3: encrypted SQLite journal survives restart, recovers SENDING->UNCERTAIN, isolates principals, rejects duplicate IDs & handles storage/key faults', async () => {
  const vaultKeys = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => vaultKeys.get(k) ?? null,
    setItemAsync: async (k, v) => {
      vaultKeys.set(k, v);
    },
    deleteItemAsync: async k => {
      vaultKeys.delete(k);
    },
  });

  const memDb1 = createInMemorySqliteDriver();
  __setSqliteDriverForTest(memDb1.driver);

  const evId1 = generateSecureUuidV4();
  const rec1 = await createDurableJournalRecord({
    clientEventId: evId1,
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_A,
    cruiseId: CRUISE_A,
    shipId: SHIP_A,
    operationKind: 'OFFLINE_SERVICE_USAGE',
    initialState: 'SENDING',
    payload: { qrToken: 'SECRET-QR-DO-NOT-STORE-PLAINTEXT', items: [] },
  });

  // Verify raw SQLite ciphertext does NOT contain plaintext QR token
  const rawSnap = memDb1.snapshot();
  const rawRow = rawSnap.txJournal.get(rec1.localTxId);
  assert.ok(rawRow && typeof rawRow.ciphertext_b64 === 'string');
  assert.equal(rawRow.ciphertext_b64.includes('SECRET-QR-DO-NOT-STORE-PLAINTEXT'), false);

  // Duplicate clientEventId rejected
  await assert.rejects(
    () =>
      createDurableJournalRecord({
        clientEventId: evId1,
        apiUrl: BACKEND,
        principalType: 'DEVICE',
        principalId: DEVICE_A,
        cruiseId: CRUISE_A,
        operationKind: 'OFFLINE_SERVICE_USAGE',
        payload: { qrToken: 'dup' },
      }),
    /trùng lặp/,
  );

  // Simulate app restart with persisted SQLite snapshot + same SecureStore key
  const memDb2 = createInMemorySqliteDriver(rawSnap);
  __setSqliteDriverForTest(memDb2.driver);
  __resetVaultKeyCacheForTest();

  const recovered = await recoverInterruptedTransactions();
  assert.equal(recovered, 1);

  const afterRestart = await getJournalRecordById(rec1.localTxId);
  assert.equal(afterRestart?.state, 'UNCERTAIN');
  assert.equal(afterRestart?.payload.qrToken, 'SECRET-QR-DO-NOT-STORE-PLAINTEXT');

  // Monotonic uncertainty: non-authoritative REJECTED cannot overwrite UNCERTAIN
  const afterNonAuth = await updateDurableJournalRecord(rec1.localTxId, () => ({
    state: 'REJECTED',
    lastError: '401 retry',
  }));
  assert.equal(afterNonAuth.state, 'UNCERTAIN');

  // Principal isolation: DEVICE_B cannot see DEVICE_A records
  const deviceBRecords = await listScopedJournalRecords({
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_B,
  });
  assert.equal(deviceBRecords.length, 0);

  // Bounded pruning NEVER deletes unresolved records
  const pruned = await pruneSettledJournalHistory({
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_A,
    maxSettled: 1,
  });
  assert.equal(pruned, 0);
  assert.ok(await getJournalRecordById(rec1.localTxId));

  // Storage full fails closed
  memDb2.setFault('storage_full');
  await assert.rejects(
    () =>
      createDurableJournalRecord({
        clientEventId: generateSecureUuidV4(),
        apiUrl: BACKEND,
        principalType: 'DEVICE',
        principalId: DEVICE_A,
        cruiseId: CRUISE_A,
        operationKind: 'OFFLINE_SERVICE_USAGE',
        payload: {},
      }),
    /đã đầy/,
  );

  // Missing encryption key fails closed (no plaintext fallback)
  memDb2.setFault('none');
  vaultKeys.clear();
  __resetVaultKeyCacheForTest();
  await assert.rejects(() => getJournalRecordById(rec1.localTxId), /Thiếu khóa mã hóa/);

  __setSqliteDriverForTest(null);
  __setVaultKeyStorageForTest(null);
});
