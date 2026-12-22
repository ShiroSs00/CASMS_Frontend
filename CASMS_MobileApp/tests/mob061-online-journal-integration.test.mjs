import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob061-online.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const secureMem = new Map();
globalThis.__mob061OnlineSecure = {
  getItemAsync: async k => secureMem.get(k) ?? null,
  setItemAsync: async (k, v) => { secureMem.set(k, v); },
  deleteItemAsync: async k => { secureMem.delete(k); },
};

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob061OnlineSecure;');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-model') return next(new URL('../src/features/auth/session-model.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { posDeviceActions } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const {
  clearDevicePosIntentStore,
  createServiceUsageIntent,
  submitServiceUsageIntent,
} = await import('../src/features/pos-clean-core/pos-device-api.ts');
const { __setVaultKeyStorageForTest } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  createDurableJournalRecord,
  findJournalRecordByClientEventId,
  getJournalRecordById,
} = await import('../src/features/offline-clean-core/transaction-journal.ts');
const {
  __resetOfflineLifecycleForTest,
  initializeOfflineRuntime,
} = await import('../src/features/offline-clean-core/offline-lifecycle.ts');

const SHIP_A = '11111111-1111-4111-8111-111111111111';
const DEVICE_A = '22222222-2222-4222-8222-222222222222';
const CRED_A = '33333333-3333-4333-8333-333333333333';
const CRUISE_A = '44444444-4444-4444-8444-444444444444';
const OFFERING_A = '55555555-5555-4555-8555-555555555555';
const USAGE_A = '77777777-7777-4777-8777-777777777777';
const PAX_A = '88888888-8888-4888-8888-888888888888';
const ENT_A = '99999999-9999-4999-8999-999999999999';
const PLACE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

test('FIX-03 (D02) & FIX-04: real submitServiceUsageIntent commits journal row BEFORE fetch; storage failure sends 0 requests; startup recovery transitions SENDING->UNCERTAIN', async () => {
  const keys = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => keys.get(k) ?? null,
    setItemAsync: async (k, v) => { keys.set(k, v); },
    deleteItemAsync: async k => { keys.delete(k); },
  });
  const memDb = createInMemorySqliteDriver();
  __setSqliteDriverForTest(memDb.driver);
  __resetOfflineLifecycleForTest();

  await posDeviceActions.pair({
    credentialId: CRED_A,
    deviceId: DEVICE_A,
    shipId: SHIP_A,
    deviceToken: 'pos-online-journal-token',
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    status: 'ACTIVE',
    cruiseId: CRUISE_A,
  });
  clearDevicePosIntentStore();

  const intent = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: 'QR-online-journal-1',
    items: [],
  });

  // 1. Inside mocked fetch, assert durable ONLINE_SERVICE_USAGE row ALREADY exists in SENDING state!
  let journalRowDuringFetch = null;
  await submitServiceUsageIntent(intent, {
    fetchImpl: async () => {
      journalRowDuringFetch = await findJournalRecordByClientEventId(
        intent.request.clientEventId,
        'ONLINE_SERVICE_USAGE',
        { apiUrl: BACKEND, principalType: 'DEVICE', principalId: DEVICE_A },
      );
      return new Response(
        JSON.stringify({
          id: USAGE_A,
          clientEventId: intent.request.clientEventId,
          cruiseId: CRUISE_A,
          bookingPassengerId: PAX_A,
          entitlementId: ENT_A,
          cruiseOfferingId: OFFERING_A,
          menuId: null,
          deviceId: DEVICE_A,
          posPlacementId: PLACE_A,
          shipId: SHIP_A,
          occurredAt: intent.request.occurredAt,
          receivedAt: new Date().toISOString(),
          syncStatus: 'ONLINE',
          reversed: false,
          items: [],
        }),
        { status: 201 },
      );
    },
  });

  assert.ok(journalRowDuringFetch, 'Durable journal row MUST exist BEFORE fetch executes');
  assert.equal(journalRowDuringFetch.state, 'SENDING');

  const afterConfirm = await findJournalRecordByClientEventId(
    intent.request.clientEventId,
    'ONLINE_SERVICE_USAGE',
    { apiUrl: BACKEND, principalType: 'DEVICE', principalId: DEVICE_A },
  );
  assert.equal(afterConfirm?.state, 'CONFIRMED');
  assert.equal(afterConfirm?.serverReceived, true);

  // 2. If durable journal persistence fails (STORAGE_FULL), ZERO network requests are sent!
  memDb.setFault('storage_full');
  let fetchCalledOnFull = false;
  const intentFull = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: 'QR-online-full',
  });
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intentFull, {
        fetchImpl: async () => {
          fetchCalledOnFull = true;
          return new Response('{}', { status: 201 });
        },
      }),
    /đã đầy/,
  );
  assert.equal(fetchCalledOnFull, false);

  // 3. Startup recovery via initializeOfflineRuntime() recovers interrupted SENDING -> UNCERTAIN
  memDb.setFault('none');
  const interrupted = await createDurableJournalRecord({
    clientEventId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_A,
    cruiseId: CRUISE_A,
    operationKind: 'ONLINE_SERVICE_USAGE',
    initialState: 'SENDING',
    payload: {},
  });
  const recoveredCount = await initializeOfflineRuntime();
  assert.equal(recoveredCount, 1);
  assert.equal((await getJournalRecordById(interrupted.localTxId))?.state, 'UNCERTAIN');

  __setSqliteDriverForTest(null);
  __setVaultKeyStorageForTest(null);
});
