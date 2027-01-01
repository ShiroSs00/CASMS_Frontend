import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob06-g4.invalid/api';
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
const { __setVaultKeyStorageForTest, sha256Hex } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const { getJournalRecordById } = await import('../src/features/offline-clean-core/transaction-journal.ts');
const { __resetCaptureClockHighWaterMarkForTest, captureOfflineServiceUsage } = await import('../src/features/offline-clean-core/offline-capture.ts');
const { syncOfflineJournalBatch } = await import('../src/features/offline-clean-core/offline-sync-engine.ts');

const CRUISE_ID = '11111111-1111-4111-8111-111111111111';
const SHIP_ID = '22222222-2222-4222-8222-222222222222';
const DEVICE_ID = '33333333-3333-4333-8333-333333333333';
const CRED_ID = '33333333-3333-4333-8333-333333333339';
const AREA_ID = '44444444-4444-4444-8444-444444444444';
const OFF_ID = '55555555-5555-4555-8555-555555555555';
const PAX_ID = '88888888-8888-4888-8888-888888888888';
const SNAP_ID = '99999999-9999-4999-8999-999999999999';
const SESS_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CREATED_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const QR_PAX = 'QR-sync-pax';

function makeDeviceBundle() {
  return {
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    session: {
      sessionId: SESS_ID,
      actorType: 'DEVICE',
      cruiseId: CRUISE_ID,
      sessionToken: 'OFF-sync-token',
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
      verifiedAtMs: Date.parse('2026-12-22T00:05:00Z'),
      metadata: {
        snapshotId: SNAP_ID,
        snapshotVersion: 1,
        sessionId: SESS_ID,
        cruiseId: CRUISE_ID,
        shipId: SHIP_ID,
        actorType: 'DEVICE',
        deviceId: DEVICE_ID,
        actorUserId: null,
        posPlacementId: '77777777-7777-4777-8777-777777777777',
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
        cruiseCode: 'HL-SYNC',
        shipId: SHIP_ID,
        actorType: 'DEVICE',
        deviceId: DEVICE_ID,
        actorUserId: null,
        posPlacementId: '77777777-7777-4777-8777-777777777777',
        shipAreaId: AREA_ID,
        departureAt: '2026-12-22T01:00:00Z',
        returnAt: '2026-12-23T00:00:00Z',
        offerings: [
          {
            cruiseOfferingId: OFF_ID,
            offeringId: OFF_ID,
            offeringName: 'Tea Lounge',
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
            checkinStatus: 'CHECKED_IN',
            qrTokenHash: sha256Hex(QR_PAX),
            qrIssuedAt: '2026-12-22T00:00:00Z',
            qrExpiresAt: '2026-12-23T00:00:00Z',
            eligibleCruiseOfferingIds: [OFF_ID],
          },
        ],
      },
    },
  };
}

test('G4.1–G4.3: network drop -> UNCERTAIN, malformed/mismatched batch -> UNCERTAIN, DUPLICATE originalOutcome respected, immutable retry succeeds', async (t) => {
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

  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: CRED_ID,
      deviceId: DEVICE_ID,
      shipId: SHIP_ID,
      deviceToken: 'pos-sync-secret',
      expiresAt: '2026-12-30T00:00:00Z',
      expiresAtMs: Date.parse('2026-12-30T00:00:00Z'),
      status: 'ACTIVE',
      apiUrl: BACKEND,
      cruiseId: CRUISE_ID,
      pairedAt: Date.now(),
      generation: 1,
    },
  });

  const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');
  const bundle = await persistVerifiedBundle(makeDeviceBundle());
  const nowMs = Date.parse('2026-12-22T09:00:00Z');
  const rec1 = await captureOfflineServiceUsage({ bundle, cruiseOfferingId: OFF_ID, qrToken: QR_PAX, nowMs });
  const rec2 = await captureOfflineServiceUsage({ bundle, cruiseOfferingId: OFF_ID, qrToken: QR_PAX, nowMs: nowMs + 1000 });
  const rec3 = await captureOfflineServiceUsage({ bundle, cruiseOfferingId: OFF_ID, qrToken: QR_PAX, nowMs: nowMs + 2000 });

  // 1. Network drop after send -> all become UNCERTAIN (never lost)
  const dropRes = await syncOfflineJournalBatch(bundle, {
    fetchImpl: async () => {
      throw new Error('connection reset');
    },
  });
  assert.equal(dropRes.uncertain, 3);
  assert.equal((await getJournalRecordById(rec1.localTxId))?.state, 'UNCERTAIN');

  // 2. Mismatched/partial batch response -> retained UNCERTAIN
  const partialRes = await syncOfflineJournalBatch(bundle, {
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          sessionId: SESS_ID,
          total: 1,
          accepted: 1,
          duplicate: 0,
          rejected: 0,
          needsReview: 0,
          results: [{ clientEventId: rec1.clientEventId, status: 'ACCEPTED', createdId: CREATED_ID, note: null, originalOutcome: null, reasonCode: null }],
        }),
        { status: 200 },
      ),
  });
  assert.equal(partialRes.uncertain, 3);

  // 3. Reconnection retry sends EXACT SAME clientEventIds; DUPLICATE with REJECTED/NEEDS_REVIEW is NOT marked CONFIRMED!
  let sentBody = null;
  let sentHeaders = null;
  const okRes = await syncOfflineJournalBatch(bundle, {
    fetchImpl: async (_url, init) => {
      sentHeaders = init.headers;
      sentBody = JSON.parse(String(init.body));
      return new Response(
        JSON.stringify({
          sessionId: SESS_ID,
          total: 3,
          accepted: 1,
          duplicate: 2,
          rejected: 0,
          needsReview: 0,
          results: [
            { clientEventId: rec1.clientEventId, status: 'ACCEPTED', createdId: CREATED_ID, note: null, originalOutcome: null, reasonCode: null },
            { clientEventId: rec2.clientEventId, status: 'DUPLICATE', createdId: null, note: 'orig rejected', originalOutcome: 'REJECTED', reasonCode: 'NOT_ENTITLED' },
            { clientEventId: rec3.clientEventId, status: 'DUPLICATE', createdId: null, note: 'orig review', originalOutcome: 'NEEDS_REVIEW', reasonCode: 'OUTSIDE_GRACE' },
          ],
        }),
        { status: 200 },
      );
    },
  });

  assert.equal(sentHeaders['X-Pos-Device-Token'], 'pos-sync-secret');
  assert.equal(sentHeaders.Authorization, undefined);
  assert.deepEqual(
    sentBody.events.map(e => e.clientEventId),
    [rec1.clientEventId, rec2.clientEventId, rec3.clientEventId],
  );
  assert.equal(okRes.confirmed, 1);
  assert.equal(okRes.rejected, 1);
  assert.equal(okRes.needsReview, 1);

  assert.equal((await getJournalRecordById(rec1.localTxId))?.state, 'CONFIRMED');
  assert.equal((await getJournalRecordById(rec2.localTxId))?.state, 'REJECTED');
  assert.equal((await getJournalRecordById(rec3.localTxId))?.state, 'NEEDS_REVIEW');

  // 4. Subsequent sync does NOT retry definitively REJECTED or NEEDS_REVIEW or CONFIRMED events
  const idleRes = await syncOfflineJournalBatch(bundle, {
    fetchImpl: async () => {
      throw new Error('should not be called');
    },
  });
  assert.equal(idleRes.sent, 0);

  __setSqliteDriverForTest(null);
  __setVaultKeyStorageForTest(null);
});
