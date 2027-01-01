import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob06-g5.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {};');
    }
    if (specifier === 'expo-crypto') {
      return fx('import { randomBytes } from "node:crypto"; export const getRandomBytes = (n) => new Uint8Array(randomBytes(n));');
    }
    if (specifier === 'expo-sqlite') {
      return fx('export async function openDatabaseAsync() { throw new Error("mock"); }');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-model') return next(new URL('../src/features/auth/session-model.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { usePosDeviceStore } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const { __setVaultKeyStorageForTest, generateSecureUuidV4 } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const { createDurableJournalRecord, updateDurableJournalRecord } = await import('../src/features/offline-clean-core/transaction-journal.ts');
const {
  acknowledgeSourceCompletion,
  buildSourceCompletionManifest,
  validateManifestEventIds,
} = await import('../src/features/offline-clean-core/source-reconciliation.ts');

const CRUISE_ID = '11111111-1111-4111-8111-111111111111';
const SHIP_ID = '22222222-2222-4222-8222-222222222222';
const DEVICE_ID = '33333333-3333-4333-8333-333333333333';
const CRED_ID = '33333333-3333-4333-8333-333333333339';
const SOURCE_ID = '44444444-4444-4444-8444-444444444444';
const SESS_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SNAP_ID = '99999999-9999-4999-8999-999999999999';

function makeDeviceBundle() {
  return {
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    session: {
      sessionId: SESS_ID,
      actorType: 'DEVICE',
      cruiseId: CRUISE_ID,
      sessionToken: 'OFF-recon-token',
      snapshotVersion: 2,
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
        snapshotVersion: 2,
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
        cruiseCode: 'HL-RECON',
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

test('G5.1: source reconciliation blocks before COMPLETED, blocks NEEDS_REVIEW/omissions/duplicates, and reconciles exact online+offline manifest', async (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: new Date('2026-12-23T07:00:00Z'),
  });
  const keys = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => keys.get(k) ?? null,
    setItemAsync: async (k, v) => { keys.set(k, v); },
    deleteItemAsync: async k => { keys.delete(k); },
  });
  const db = createInMemorySqliteDriver();
  __setSqliteDriverForTest(db.driver);

  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: CRED_ID,
      deviceId: DEVICE_ID,
      shipId: SHIP_ID,
      deviceToken: 'pos-recon-secret',
      expiresAt: '2026-12-30T00:00:00Z',
      expiresAtMs: Date.parse('2026-12-30T00:00:00Z'),
      status: 'ACTIVE',
      apiUrl: BACKEND,
      cruiseId: CRUISE_ID,
      pairedAt: Date.now(),
      generation: 1,
    },
  });

  const bundle = makeDeviceBundle();
  const onlineEventId = generateSecureUuidV4();
  const offlineEventId = generateSecureUuidV4();

  // Duplicate manifest IDs rejected
  assert.throws(() => validateManifestEventIds([onlineEventId, onlineEventId]), /trùng lặp/);

  // Create 1 confirmed online usage + 1 NEEDS_REVIEW offline usage
  await createDurableJournalRecord({
    clientEventId: onlineEventId,
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    cruiseId: CRUISE_ID,
    operationKind: 'ONLINE_SERVICE_USAGE',
    initialState: 'CONFIRMED',
    payload: {},
  });
  const recOff = await createDurableJournalRecord({
    clientEventId: offlineEventId,
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    cruiseId: CRUISE_ID,
    operationKind: 'OFFLINE_SERVICE_USAGE',
    initialState: 'NEEDS_REVIEW',
    payload: {},
  });

  // 1. Blocked before COMPLETED
  await assert.rejects(
    () => buildSourceCompletionManifest({ bundle, cruiseStatus: 'IN_PROGRESS', completenessVerified: true }),
    /COMPLETED/,
  );

  // 2. Blocked when completeness is unverified (never fabricates empty manifest)
  await assert.rejects(
    () => buildSourceCompletionManifest({ bundle, cruiseStatus: 'COMPLETED', completenessVerified: false }),
    /tính đầy đủ/,
  );

  // 3. Blocked while NEEDS_REVIEW record exists
  await assert.rejects(
    () => buildSourceCompletionManifest({ bundle, cruiseStatus: 'COMPLETED', completenessVerified: true }),
    /NEEDS_REVIEW/,
  );

  // 4. After NEEDS_REVIEW is resolved to CONFIRMED, manifest includes BOTH online & offline IDs
  await updateDurableJournalRecord(recOff.localTxId, () => ({
    state: 'CONFIRMED',
    reconciliationStatus: 'RECONCILED',
  }));

  let postedBody = null;
  const ack = await acknowledgeSourceCompletion({
    bundle,
    cruiseStatus: 'COMPLETED',
    completenessVerified: true,
    fetchImpl: async (_url, init) => {
      postedBody = JSON.parse(String(init.body));
      return new Response(
        JSON.stringify({
          sourceId: SOURCE_ID,
          cruiseId: CRUISE_ID,
          sourceType: 'DEVICE',
          deviceId: DEVICE_ID,
          actorUserId: null,
          sourceStatus: 'RECONCILED',
          declaredEventCount: 2,
          reconciledEventCount: 2,
          manifestChecksum: 'f'.repeat(64),
          acknowledgedAt: '2026-12-23T06:00:00Z',
          cruiseSyncStatus: 'READY_TO_CLOSE',
        }),
        { status: 200 },
      );
    },
  });

  assert.equal(postedBody.declaredEventCount, 2);
  assert.deepEqual(postedBody.declaredEventIds, [onlineEventId, offlineEventId].sort());
  assert.equal(ack.sourceStatus, 'RECONCILED');
  assert.equal(ack.reconciledEventCount, 2);

  __setSqliteDriverForTest(null);
  __setVaultKeyStorageForTest(null);
});
