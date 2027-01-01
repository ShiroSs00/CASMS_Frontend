import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob061-sync.invalid/api';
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

const { useAuth } = await import('../src/features/auth/session-store.ts');
const { usePosDeviceStore } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const { __setVaultKeyStorageForTest, sha256Hex } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  __resetCaptureClockHighWaterMarkForTest,
  captureOfflineCheckIn,
  captureOfflineServiceUsage,
} = await import('../src/features/offline-clean-core/offline-capture.ts');
const { getJournalRecordById, updateDurableJournalRecord } = await import('../src/features/offline-clean-core/transaction-journal.ts');
const { syncOfflineJournalBatch } = await import('../src/features/offline-clean-core/offline-sync-engine.ts');

const CRUISE_ID = '11111111-1111-4111-8111-111111111111';
const SHIP_ID = '22222222-2222-4222-8222-222222222222';
const DEVICE_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '33333333-3333-4333-8333-333333333334';
const AREA_ID = '44444444-4444-4444-8444-444444444444';
const PLACE_ID = '44444444-4444-4444-8444-444444444445';
const OFF_ID = '55555555-5555-4555-8555-555555555555';
const PAX_ID = '88888888-8888-4888-8888-888888888888';
const SESS_DEV = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SESS_HUM = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const SNAP_DEV = '99999999-9999-4999-8999-999999999991';
const SNAP_HUM = '99999999-9999-4999-8999-999999999992';
const QR_TOK = 'QR-dep-pax';

function makeBundle(principalType, sessionId, snapshotId) {
  return {
    apiUrl: BACKEND,
    principalType,
    principalId: principalType === 'DEVICE' ? DEVICE_ID : USER_ID,
    session: {
      sessionId,
      actorType: principalType,
      cruiseId: CRUISE_ID,
      sessionToken: `OFF-${sessionId}`,
      snapshotVersion: 1,
      expiresAt: '2026-12-30T00:00:00Z',
      status: 'ACTIVE',
      snapshotId,
      captureValidFrom: '2026-12-22T00:00:00Z',
      captureValidUntil: '2026-12-23T00:00:00Z',
      uploadValidUntil: '2026-12-30T00:00:00Z',
    },
    snapshot: {
      apiUrl: BACKEND,
      verifiedAtMs: Date.parse('2026-12-22T01:00:00Z'),
      metadata: {
        snapshotId,
        snapshotVersion: 1,
        sessionId,
        cruiseId: CRUISE_ID,
        shipId: SHIP_ID,
        actorType: principalType,
        deviceId: principalType === 'DEVICE' ? DEVICE_ID : null,
        actorUserId: principalType === 'HUMAN' ? USER_ID : null,
        posPlacementId: principalType === 'DEVICE' ? PLACE_ID : null,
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
        cruiseCode: 'HL-DEP',
        shipId: SHIP_ID,
        actorType: principalType,
        deviceId: principalType === 'DEVICE' ? DEVICE_ID : null,
        actorUserId: principalType === 'HUMAN' ? USER_ID : null,
        posPlacementId: principalType === 'DEVICE' ? PLACE_ID : null,
        shipAreaId: AREA_ID,
        departureAt: '2026-12-22T01:00:00Z',
        returnAt: '2026-12-23T00:00:00Z',
        offerings: [
          { cruiseOfferingId: OFF_ID, offeringId: OFF_ID, offeringName: 'Spa', description: null, locationType: 'ONBOARD', shipAreaId: AREA_ID, menuId: null, menuItems: [], windows: [] },
        ],
        passengers: [
          { bookingPassengerId: PAX_ID, displayInitials: 'N.V.A.', checkinStatus: 'NOT_CHECKED_IN', qrTokenHash: sha256Hex(QR_TOK), qrIssuedAt: '2026-12-22T00:00:00Z', qrExpiresAt: '2026-12-23T00:00:00Z', eligibleCruiseOfferingIds: [OFF_ID] },
        ],
      },
    },
  };
}

test('FIX-12 (D03) & FIX-14 (D04): dependent usage blocked until check-in is CONFIRMED; ACCEPTED with createdId=null remains UNCERTAIN', async (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: new Date('2026-12-22T09:00:05Z'),
  });
  const keys = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => keys.get(k) ?? null,
    setItemAsync: async (k, v) => { keys.set(k, v); },
    deleteItemAsync: async k => { keys.delete(k); },
  });
  const db = createInMemorySqliteDriver();
  __setSqliteDriverForTest(db.driver);
  __resetCaptureClockHighWaterMarkForTest();

  const nowMs = Date.parse('2026-12-22T09:00:00Z');
  useAuth.setState({
    status: 'authenticated',
    session: {
      accessToken: 'jwt-ops',
      expiresAt: Date.parse('2026-12-30T00:00:00Z'),
      signedInAt: nowMs - 1000,
      user: { id: USER_ID, username: 'ops', role: 'OPERATIONS_MANAGER', supplierId: null },
    },
  });
  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      deviceId: DEVICE_ID,
      shipId: SHIP_ID,
      deviceToken: 'pos-dep-secret',
      expiresAt: '2026-12-30T00:00:00Z',
      expiresAtMs: Date.parse('2026-12-30T00:00:00Z'),
      status: 'ACTIVE',
      apiUrl: BACKEND,
      cruiseId: CRUISE_ID,
      pairedAt: nowMs - 1000,
      generation: 1,
    },
  });

  const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');
  const humBundle = await persistVerifiedBundle(makeBundle('HUMAN', SESS_HUM, SNAP_HUM));
  const devBundle = await persistVerifiedBundle(makeBundle('DEVICE', SESS_DEV, SNAP_DEV));

  // 1. Capture offline check-in (still READY, not yet confirmed)
  const checkinRec = await captureOfflineCheckIn({
    bundle: humBundle,
    humanRole: 'OPERATIONS_MANAGER',
    bookingPassengerId: PAX_ID,
    nowMs,
  });

  // Duplicate offline check-in for same passenger MUST be blocked (FIX-10)
  await assert.rejects(
    () => captureOfflineCheckIn({ bundle: humBundle, humanRole: 'OPERATIONS_MANAGER', bookingPassengerId: PAX_ID, nowMs: nowMs + 1000 }),
    /Đã tồn tại bản ghi check-in/,
  );

  // 2. Capture dependent service usage referencing checkinRec.localTxId
  const usageRec = await captureOfflineServiceUsage({
    bundle: devBundle,
    cruiseOfferingId: OFF_ID,
    qrToken: QR_TOK,
    pendingCheckinLocalTxId: checkinRec.localTxId,
    nowMs: nowMs + 2000,
  });

  // 3. D03 (FIX-12): Syncing device BEFORE check-in is CONFIRMED MUST block dependent usage (sent=0, blockedByDependency=1)
  const blockedRes = await syncOfflineJournalBatch(devBundle, {
    fetchImpl: async () => {
      throw new Error('must not call network while dependency unresolved');
    },
  });
  assert.equal(blockedRes.sent, 0);
  assert.equal(blockedRes.blockedByDependency, 1);

  // 4. Confirm prerequisite check-in -> now dependent usage can upload!
  await updateDurableJournalRecord(checkinRec.localTxId, () => ({
    state: 'CONFIRMED',
    reconciliationStatus: 'RECONCILED',
    createdDomainEntityId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    serverReceived: true,
  }));

  // 5. D04 (FIX-14): Server returns ACCEPTED with createdId: null -> MUST stay UNCERTAIN (NOT CONFIRMED!)
  const missingIdRes = await syncOfflineJournalBatch(devBundle, {
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          sessionId: SESS_DEV,
          total: 1,
          accepted: 1,
          duplicate: 0,
          rejected: 0,
          needsReview: 0,
          results: [
            {
              clientEventId: usageRec.clientEventId,
              status: 'ACCEPTED',
              createdId: null,
              note: null,
              originalOutcome: null,
              reasonCode: null,
            },
          ],
        }),
        { status: 200 },
      ),
  });
  assert.equal(missingIdRes.confirmed, 0);
  assert.equal(missingIdRes.uncertain, 1);
  assert.equal((await getJournalRecordById(usageRec.localTxId))?.state, 'UNCERTAIN');

  __setSqliteDriverForTest(null);
  __setVaultKeyStorageForTest(null);
});
