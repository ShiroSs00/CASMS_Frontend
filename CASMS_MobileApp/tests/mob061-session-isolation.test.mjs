import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob061-iso.invalid/api';
const FOREIGN_BACKEND = 'https://evil-other.invalid/api';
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

const { usePosDeviceStore } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const { __setVaultKeyStorageForTest, sha256Hex } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const { __resetCaptureClockHighWaterMarkForTest, captureOfflineServiceUsage } = await import('../src/features/offline-clean-core/offline-capture.ts');
const { syncOfflineJournalBatch } = await import('../src/features/offline-clean-core/offline-sync-engine.ts');

const CRUISE_ID = '11111111-1111-4111-8111-111111111111';
const SHIP_ID = '22222222-2222-4222-8222-222222222222';
const DEVICE_ID = '33333333-3333-4333-8333-333333333333';
const AREA_ID = '44444444-4444-4444-8444-444444444444';
const PLACE_ID = '44444444-4444-4444-8444-444444444445';
const OFF_ID = '55555555-5555-4555-8555-555555555555';
const PAX_ID = '88888888-8888-4888-8888-888888888888';
const SESS_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SESS_B = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const SNAP_A = '99999999-9999-4999-8999-999999999991';
const SNAP_B = '99999999-9999-4999-8999-999999999992';
const QR_TOK = 'QR-iso-pax';

function makeBundle(sessionId, snapshotId, apiUrl = BACKEND) {
  return {
    apiUrl,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    session: {
      sessionId,
      actorType: 'DEVICE',
      cruiseId: CRUISE_ID,
      sessionToken: `OFF-${sessionId}`,
      snapshotVersion: sessionId === SESS_A ? 1 : 2,
      expiresAt: '2026-12-30T00:00:00Z',
      status: 'ACTIVE',
      snapshotId,
      captureValidFrom: '2026-12-22T00:00:00Z',
      captureValidUntil: '2026-12-23T00:00:00Z',
      uploadValidUntil: '2026-12-30T00:00:00Z',
    },
    snapshot: {
      apiUrl,
      verifiedAtMs: Date.parse('2026-12-22T01:00:00Z'),
      metadata: {
        snapshotId,
        snapshotVersion: sessionId === SESS_A ? 1 : 2,
        sessionId,
        cruiseId: CRUISE_ID,
        shipId: SHIP_ID,
        actorType: 'DEVICE',
        deviceId: DEVICE_ID,
        actorUserId: null,
        posPlacementId: PLACE_ID,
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
        cruiseCode: 'HL-ISO',
        shipId: SHIP_ID,
        actorType: 'DEVICE',
        deviceId: DEVICE_ID,
        actorUserId: null,
        posPlacementId: PLACE_ID,
        shipAreaId: AREA_ID,
        departureAt: '2026-12-22T01:00:00Z',
        returnAt: '2026-12-23T00:00:00Z',
        offerings: [
          { cruiseOfferingId: OFF_ID, offeringId: OFF_ID, offeringName: 'Tea', description: null, locationType: 'ONBOARD', shipAreaId: AREA_ID, menuId: null, menuItems: [], windows: [] },
        ],
        passengers: [
          { bookingPassengerId: PAX_ID, displayInitials: 'N.V.A.', checkinStatus: 'CHECKED_IN', qrTokenHash: sha256Hex(QR_TOK), qrIssuedAt: '2026-12-22T00:00:00Z', qrExpiresAt: '2026-12-23T00:00:00Z', eligibleCruiseOfferingIds: [OFF_ID] },
        ],
      },
    },
  };
}

test('FIX-11 (D03) & FIX-13 (D06): Session A event CANNOT be uploaded under Session B; foreign origin & expired credential rejected with 0 network calls', async (t) => {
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
  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      deviceId: DEVICE_ID,
      shipId: SHIP_ID,
      deviceToken: 'pos-iso-secret',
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
  const bundleA = await persistVerifiedBundle(makeBundle(SESS_A, SNAP_A));
  const bundleB = await persistVerifiedBundle(makeBundle(SESS_B, SNAP_B));
  const foreignBundle = await persistVerifiedBundle(makeBundle(SESS_A, SNAP_A, FOREIGN_BACKEND));

  // Capture event under Session A
  await captureOfflineServiceUsage({ bundle: bundleA, cruiseOfferingId: OFF_ID, qrToken: QR_TOK, nowMs });

  // D03: Syncing Session B MUST NOT pick up Session A's event (sent === 0)
  let bFetchCalled = false;
  const resB = await syncOfflineJournalBatch(bundleB, {
    fetchImpl: async () => {
      bFetchCalled = true;
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(resB.sent, 0);
  assert.equal(bFetchCalled, false);

  // D06: Syncing a foreign-origin bundle MUST fail closed with 0 network calls (never leaks deviceToken!)
  let foreignCalled = false;
  await assert.rejects(
    () =>
      syncOfflineJournalBatch(foreignBundle, {
        fetchImpl: async () => {
          foreignCalled = true;
          return new Response('{}', { status: 200 });
        },
      }),
    /không khớp cấu hình/,
  );
  assert.equal(foreignCalled, false);

  // D06: Expired device credential MUST fail closed with 0 network calls
  usePosDeviceStore.setState(s => ({
    ...s,
    credential: { ...s.credential, expiresAtMs: Date.now() - 1000 },
  }));
  let expiredCalled = false;
  await assert.rejects(
    () =>
      syncOfflineJournalBatch(bundleA, {
        fetchImpl: async () => {
          expiredCalled = true;
          return new Response('{}', { status: 200 });
        },
      }),
    /hết hạn/,
  );
  assert.equal(expiredCalled, false);

  __setSqliteDriverForTest(null);
  __setVaultKeyStorageForTest(null);
});
