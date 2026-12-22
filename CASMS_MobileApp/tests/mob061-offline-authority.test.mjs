import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob061-auth.invalid/api';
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
  captureOfflineAttendance,
  captureOfflineServiceUsage,
} = await import('../src/features/offline-clean-core/offline-capture.ts');

const CRUISE_ID = '11111111-1111-4111-8111-111111111111';
const SHIP_ID = '22222222-2222-4222-8222-222222222222';
const DEVICE_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '33333333-3333-4333-8333-333333333334';
const AREA_ID = '44444444-4444-4444-8444-444444444444';
const PLACE_ID = '44444444-4444-4444-8444-444444444445';
const OFF_ID = '55555555-5555-4555-8555-555555555555';
const WIN_ID = '77777777-7777-4777-8777-777777777777';
const PAX_ID = '88888888-8888-4888-8888-888888888888';
const SNAP_ID = '99999999-9999-4999-8999-999999999999';
const SESS_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const QR_TOK = 'QR-d01-test';

function makeBundle(principalType, overrides = {}) {
  return {
    apiUrl: BACKEND,
    principalType,
    principalId: principalType === 'DEVICE' ? DEVICE_ID : USER_ID,
    session: {
      sessionId: SESS_ID,
      actorType: principalType,
      cruiseId: CRUISE_ID,
      sessionToken: 'OFF-d01',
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
      verifiedAtMs: Date.parse('2026-12-22T01:00:00Z'),
      metadata: {
        snapshotId: SNAP_ID,
        snapshotVersion: 1,
        sessionId: SESS_ID,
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
        ...overrides.meta,
      },
      payload: {
        cruiseId: CRUISE_ID,
        cruiseCode: 'HL-D01',
        shipId: SHIP_ID,
        actorType: principalType,
        deviceId: principalType === 'DEVICE' ? DEVICE_ID : null,
        actorUserId: principalType === 'HUMAN' ? USER_ID : null,
        posPlacementId: principalType === 'DEVICE' ? PLACE_ID : null,
        shipAreaId: AREA_ID,
        departureAt: '2026-12-22T01:00:00Z',
        returnAt: '2026-12-23T00:00:00Z',
        offerings: [
          {
            cruiseOfferingId: OFF_ID,
            offeringId: OFF_ID,
            offeringName: 'Lounge',
            description: null,
            locationType: 'ONBOARD',
            shipAreaId: AREA_ID,
            menuId: null,
            menuItems: [],
            windows: [{ windowId: WIN_ID, seq: 1, cruisePortId: null, startsAt: '2026-12-22T08:00:00Z', endsAt: '2026-12-22T12:00:00Z', capacity: 30 }],
          },
        ],
        passengers: [
          {
            bookingPassengerId: PAX_ID,
            displayInitials: 'N.V.A.',
            checkinStatus: 'CHECKED_IN',
            qrTokenHash: sha256Hex(QR_TOK),
            qrIssuedAt: '2026-12-22T00:00:00Z',
            qrExpiresAt: '2026-12-22T10:00:00Z',
            eligibleCruiseOfferingIds: [OFF_ID],
          },
        ],
      },
    },
  };
}

test('FIX-09 (D01): unpaired/expired device & signed-out human CANNOT capture; exact QR expiry boundary rejected; missing posPlacementId fails closed', async () => {
  const keys = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => keys.get(k) ?? null,
    setItemAsync: async (k, v) => { keys.set(k, v); },
    deleteItemAsync: async k => { keys.delete(k); },
  });
  const db = createInMemorySqliteDriver();
  __setSqliteDriverForTest(db.driver);
  __resetCaptureClockHighWaterMarkForTest();

  const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');
  const devBundle = await persistVerifiedBundle(makeBundle('DEVICE'));
  const humanBundle = await persistVerifiedBundle(makeBundle('HUMAN'));
  const nowMs = Date.parse('2026-12-22T09:00:00Z');

  // 1. D01: Unpaired POS device MUST be rejected even with a valid bundle
  usePosDeviceStore.setState({ status: 'unpaired', credential: null });
  await assert.rejects(
    () => captureOfflineServiceUsage({ bundle: devBundle, cruiseOfferingId: OFF_ID, qrToken: QR_TOK, nowMs }),
    /chưa ghép nối|hết hạn/,
  );

  // 2. Signed-out human MUST be rejected even with a valid bundle & caller-supplied humanRole
  useAuth.setState({ status: 'anonymous', session: null });
  await assert.rejects(
    () =>
      captureOfflineAttendance({
        bundle: humanBundle,
        humanRole: 'OPERATIONS_MANAGER',
        cruiseOfferingId: OFF_ID,
        offeringWindowId: WIN_ID,
        qrToken: QR_TOK,
        nowMs,
      }),
    /đăng xuất|hết hạn/,
  );

  // 3. Pair valid device -> exact QR expiry boundary (occurredAt === qrExpiresAt) MUST be rejected (exclusive)
  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      deviceId: DEVICE_ID,
      shipId: SHIP_ID,
      deviceToken: 'tok',
      expiresAt: '2026-12-30T00:00:00Z',
      expiresAtMs: Date.parse('2026-12-30T00:00:00Z'),
      status: 'ACTIVE',
      apiUrl: BACKEND,
      cruiseId: CRUISE_ID,
      pairedAt: nowMs - 1000,
      generation: 1,
    },
  });
  await assert.rejects(
    () =>
      captureOfflineServiceUsage({
        bundle: devBundle,
        cruiseOfferingId: OFF_ID,
        qrToken: QR_TOK,
        occurredAt: '2026-12-22T10:00:00Z',
        nowMs: Date.parse('2026-12-22T10:00:00Z'),
      }),
    /hết hạn/,
  );

  // 4. Missing posPlacementId fails closed
  const noPlaceBundle = await persistVerifiedBundle(makeBundle('DEVICE', { meta: { posPlacementId: null } }));
  await assert.rejects(
    () => captureOfflineServiceUsage({ bundle: noPlaceBundle, cruiseOfferingId: OFF_ID, qrToken: QR_TOK, nowMs }),
    /vị trí đặt máy/,
  );

  __setSqliteDriverForTest(null);
  __setVaultKeyStorageForTest(null);
});
