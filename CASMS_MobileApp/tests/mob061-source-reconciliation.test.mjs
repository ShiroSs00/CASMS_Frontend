import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob061-recon.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {};');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-model') return next(new URL('../src/features/auth/session-model.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { __setVaultKeyStorageForTest, generateSecureUuidV4 } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  createDurableJournalRecord,
  pruneSettledJournalHistory,
  updateDurableJournalRecord,
} = await import('../src/features/offline-clean-core/transaction-journal.ts');
const { buildSourceCompletionManifest } = await import('../src/features/offline-clean-core/source-reconciliation.ts');

const CRUISE_ID = '11111111-1111-4111-8111-111111111111';
const SHIP_ID = '22222222-2222-4222-8222-222222222222';
const DEVICE_ID = '33333333-3333-4333-8333-333333333333';
const SESS_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SNAP_ID = '99999999-9999-4999-8999-999999999999';

function makeBundle() {
  return {
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    session: {
      sessionId: SESS_ID,
      actorType: 'DEVICE',
      cruiseId: CRUISE_ID,
      sessionToken: 'OFF-d05',
      snapshotVersion: 1,
      expiresAt: '2026-12-30T00:00:00Z',
      status: 'ACTIVE',
      snapshotId: SNAP_ID,
      captureValidFrom: '2026-12-22T00:00:00Z',
      captureValidUntil: '2026-12-23T00:00:00Z',
      uploadValidUntil: '2026-12-30T00:00:00Z',
    },
    snapshot: {
      apiUrl: BACKEND,
      verifiedAtMs: Date.now(),
      metadata: {
        snapshotId: SNAP_ID,
        snapshotVersion: 1,
        sessionId: SESS_ID,
        cruiseId: CRUISE_ID,
        shipId: SHIP_ID,
        actorType: 'DEVICE',
        deviceId: DEVICE_ID,
        actorUserId: null,
        posPlacementId: null,
        issuedAt: '2026-12-22T00:00:00Z',
        captureValidFrom: '2026-12-22T00:00:00Z',
        captureValidUntil: '2026-12-23T00:00:00Z',
        uploadValidUntil: '2026-12-30T00:00:00Z',
        payloadChecksum: 'a'.repeat(64),
        signatureAlgorithm: 'Ed25519',
        signingKeyId: 'k1',
        serverSignature: 'sig',
      },
      payload: {
        cruiseId: CRUISE_ID,
        cruiseCode: 'HL-D05',
        shipId: SHIP_ID,
        actorType: 'DEVICE',
        deviceId: DEVICE_ID,
        actorUserId: null,
        posPlacementId: null,
        shipAreaId: null,
        departureAt: null,
        returnAt: null,
        offerings: [],
        passengers: [],
      },
    },
  };
}

test('FIX-16 (D05): manifest EXCLUDES locally rejected ONLINE_SERVICE_USAGE, INCLUDES confirmed online & server-recorded offline events, and preserves IDs across pruning', async () => {
  const keys = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => keys.get(k) ?? null,
    setItemAsync: async (k, v) => { keys.set(k, v); },
    deleteItemAsync: async k => { keys.delete(k); },
  });
  const db = createInMemorySqliteDriver();
  __setSqliteDriverForTest(db.driver);

  const onlineConfirmedId = generateSecureUuidV4();
  const onlineRejectedId = generateSecureUuidV4();
  const offlineServerRejectedId = generateSecureUuidV4();

  const r1 = await createDurableJournalRecord({
    clientEventId: onlineConfirmedId,
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    cruiseId: CRUISE_ID,
    operationKind: 'ONLINE_SERVICE_USAGE',
    initialState: 'SENDING',
    payload: {},
  });
  await updateDurableJournalRecord(r1.localTxId, () => ({
    state: 'CONFIRMED',
    serverReceived: true,
    createdDomainEntityId: generateSecureUuidV4(),
  }));

  // D05: Locally rejected online event (serverReceived: false) -> MUST NOT appear in manifest!
  const r2 = await createDurableJournalRecord({
    clientEventId: onlineRejectedId,
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    cruiseId: CRUISE_ID,
    operationKind: 'ONLINE_SERVICE_USAGE',
    initialState: 'SENDING',
    payload: {},
  });
  await updateDurableJournalRecord(r2.localTxId, () => ({
    state: 'REJECTED',
    serverReceived: false,
    authoritativeRejection: true,
  }));

  // Server-recorded offline rejection in offline_event_inbox (serverReceived: true) -> MUST appear in manifest!
  const r3 = await createDurableJournalRecord({
    clientEventId: offlineServerRejectedId,
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    cruiseId: CRUISE_ID,
    operationKind: 'OFFLINE_SERVICE_USAGE',
    initialState: 'SENDING',
    payload: {},
  });
  await updateDurableJournalRecord(r3.localTxId, () => ({
    state: 'REJECTED',
    serverReceived: true,
    authoritativeRejection: true,
  }));

  // Even after pruning history, reconciliation_ledger preserves server-received IDs
  await pruneSettledJournalHistory({ apiUrl: BACKEND, principalType: 'DEVICE', principalId: DEVICE_ID, maxSettled: 1 });

  const manifest = await buildSourceCompletionManifest({
    bundle: makeBundle(),
    cruiseStatus: 'COMPLETED',
    completenessVerified: true,
  });

  assert.equal(manifest.declaredEventIds.includes(onlineRejectedId), false, 'Rejected online event MUST be excluded');
  assert.deepEqual(manifest.declaredEventIds, [onlineConfirmedId, offlineServerRejectedId].sort());
  assert.equal(manifest.declaredEventCount, 2);

  __setSqliteDriverForTest(null);
  __setVaultKeyStorageForTest(null);
});
