import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob06-g3.invalid/api';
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

const { useAuth } = await import('../src/features/auth/session-store.ts');
const { usePosDeviceStore } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const { __setVaultKeyStorageForTest, sha256Hex } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  __resetCaptureClockHighWaterMarkForTest,
  captureOfflineAttendance,
  captureOfflineCheckIn,
  captureOfflineServiceUsage,
} = await import('../src/features/offline-clean-core/offline-capture.ts');

const CRUISE_ID = '11111111-1111-4111-8111-111111111111';
const SHIP_ID = '22222222-2222-4222-8222-222222222222';
const DEVICE_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '33333333-3333-4333-8333-333333333334';
const AREA_ID = '44444444-4444-4444-8444-444444444444';
const OFF_ID = '55555555-5555-4555-8555-555555555555';
const PROD_VALID = '66666666-6666-4666-8666-666666666666';
const PROD_WRONG = '66666666-6666-4666-8666-666666666667';
const WIN_ID = '77777777-7777-4777-8777-777777777777';
const PAX_CHECKED_IN = '88888888-8888-4888-8888-888888888888';
const PAX_NOT_CHECKED_IN = '88888888-8888-4888-8888-888888888889';
const SNAP_ID = '99999999-9999-4999-8999-999999999999';
const SESS_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PLACEMENT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CRED_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const QR_PAX_1 = 'QR-valid-pax-1';
const QR_PAX_2 = 'QR-valid-pax-2';

function makeBundle(principalType) {
  return {
    apiUrl: BACKEND,
    principalType,
    principalId: principalType === 'DEVICE' ? DEVICE_ID : USER_ID,
    session: {
      sessionId: SESS_ID,
      actorType: principalType,
      cruiseId: CRUISE_ID,
      sessionToken: 'OFF-secret',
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
        actorType: principalType,
        deviceId: principalType === 'DEVICE' ? DEVICE_ID : null,
        actorUserId: principalType === 'HUMAN' ? USER_ID : null,
        posPlacementId: principalType === 'DEVICE' ? PLACEMENT_ID : null,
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
        cruiseCode: 'HL-01',
        shipId: SHIP_ID,
        actorType: principalType,
        deviceId: principalType === 'DEVICE' ? DEVICE_ID : null,
        actorUserId: principalType === 'HUMAN' ? USER_ID : null,
        posPlacementId: principalType === 'DEVICE' ? PLACEMENT_ID : null,
        shipAreaId: AREA_ID,
        departureAt: '2026-12-22T01:00:00Z',
        returnAt: '2026-12-23T00:00:00Z',
        offerings: [
          {
            cruiseOfferingId: OFF_ID,
            offeringId: OFF_ID,
            offeringName: 'Sunset Dining',
            description: null,
            locationType: 'ONBOARD',
            shipAreaId: AREA_ID,
            menuId: null,
            menuItems: [{ productId: PROD_VALID, displayName: 'Pho', portionDescription: null, enabled: true }],
            windows: [{ windowId: WIN_ID, seq: 1, cruisePortId: null, startsAt: '2026-12-22T08:00:00Z', endsAt: '2026-12-22T12:00:00Z', capacity: 50 }],
          },
        ],
        passengers: [
          {
            bookingPassengerId: PAX_CHECKED_IN,
            displayInitials: 'N.V.A.',
            checkinStatus: 'CHECKED_IN',
            qrTokenHash: sha256Hex(QR_PAX_1),
            qrIssuedAt: '2026-12-22T00:00:00Z',
            qrExpiresAt: '2026-12-23T00:00:00Z',
            eligibleCruiseOfferingIds: [OFF_ID],
          },
          {
            bookingPassengerId: PAX_NOT_CHECKED_IN,
            displayInitials: 'T.T.B.',
            checkinStatus: 'NOT_CHECKED_IN',
            qrTokenHash: sha256Hex(QR_PAX_2),
            qrIssuedAt: '2026-12-22T00:00:00Z',
            qrExpiresAt: '2026-12-23T00:00:00Z',
            eligibleCruiseOfferingIds: [OFF_ID],
          },
        ],
      },
    },
  };
}

test('G3.1–G3.5: offline service usage, attendance, check-in dependency, menu/QR/window/role/expiry enforcement', async () => {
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

  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: CRED_ID,
      deviceId: DEVICE_ID,
      shipId: SHIP_ID,
      deviceToken: 'pos-capture-token',
      expiresAt: '2026-12-30T00:00:00Z',
      expiresAtMs: Date.parse('2026-12-30T00:00:00Z'),
      status: 'ACTIVE',
      apiUrl: BACKEND,
      cruiseId: CRUISE_ID,
      pairedAt: nowMs - 10_000,
      generation: 1,
    },
  });

  // Valid offline service usage commits encrypted with original QR token in envelope
  const recUsage = await captureOfflineServiceUsage({
    bundle: devBundle,
    cruiseOfferingId: OFF_ID,
    qrToken: QR_PAX_1,
    items: [{ productId: PROD_VALID, quantity: 2 }],
    nowMs,
  });
  assert.equal(recUsage.state, 'READY');
  assert.equal(recUsage.payload.envelope.qrToken, QR_PAX_1);

  // Wrong menu product rejected
  await assert.rejects(
    () => captureOfflineServiceUsage({ bundle: devBundle, cruiseOfferingId: OFF_ID, qrToken: QR_PAX_1, items: [{ productId: PROD_WRONG, quantity: 1 }], nowMs }),
    /thực đơn/,
  );

  // Invalid QR hash rejected
  await assert.rejects(
    () => captureOfflineServiceUsage({ bundle: devBundle, cruiseOfferingId: OFF_ID, qrToken: 'QR-unknown-999', nowMs }),
    /không khớp/,
  );

  // Offline check-in dependency: unchecked-in pax rejected without concrete pending check-in record, allowed with verified pendingCheckinLocalTxId
  await assert.rejects(
    () => captureOfflineServiceUsage({ bundle: devBundle, cruiseOfferingId: OFF_ID, qrToken: QR_PAX_2, nowMs }),
    /chưa check-in/,
  );
  // Offline check-in: ASM denied; OPS allowed and marked pending (not authoritative CHECKED_IN)
  useAuth.setState({
    status: 'authenticated',
    session: {
      accessToken: 'jwt-asm-chk',
      expiresAt: Date.parse('2026-12-30T00:00:00Z'),
      signedInAt: nowMs - 10_000,
      user: { id: USER_ID, username: 'asm', role: 'ACTIVITY_SERVICE_MANAGER', supplierId: null },
    },
  });
  await assert.rejects(
    () => captureOfflineCheckIn({ bundle: humanBundle, humanRole: 'ACTIVITY_SERVICE_MANAGER', bookingPassengerId: PAX_NOT_CHECKED_IN, nowMs }),
    /không có quyền/,
  );
  useAuth.setState({
    status: 'authenticated',
    session: {
      accessToken: 'jwt-ops',
      expiresAt: Date.parse('2026-12-30T00:00:00Z'),
      signedInAt: nowMs - 10_000,
      user: { id: USER_ID, username: 'ops', role: 'OPERATIONS_MANAGER', supplierId: null },
    },
  });
  const recCheckin = await captureOfflineCheckIn({
    bundle: humanBundle,
    humanRole: 'OPERATIONS_MANAGER',
    bookingPassengerId: PAX_NOT_CHECKED_IN,
    nowMs,
  });
  assert.equal(recCheckin.payload.authoritativeCheckedIn, false);
  const recDep = await captureOfflineServiceUsage({
    bundle: devBundle,
    cruiseOfferingId: OFF_ID,
    qrToken: QR_PAX_2,
    pendingCheckinLocalTxId: recCheckin.localTxId,
    nowMs,
  });
  assert.equal(recDep.payload.pendingCheckinDependency, true);

  // Offline attendance permission isolation (SHIP_MANAGER & PASSENGER denied; ASM allowed)
  useAuth.setState({
    status: 'authenticated',
    session: {
      accessToken: 'jwt-ship',
      expiresAt: Date.parse('2026-12-30T00:00:00Z'),
      signedInAt: nowMs - 10_000,
      user: { id: USER_ID, username: 'ship_mgr', role: 'SHIP_MANAGER', supplierId: null },
    },
  });
  await assert.rejects(
    () =>
      captureOfflineAttendance({
        bundle: humanBundle,
        humanRole: 'SHIP_MANAGER',
        cruiseOfferingId: OFF_ID,
        offeringWindowId: WIN_ID,
        qrToken: QR_PAX_1,
        nowMs,
      }),
    /không có quyền/,
  );
  useAuth.setState({
    status: 'authenticated',
    session: {
      accessToken: 'jwt-asm',
      expiresAt: Date.parse('2026-12-30T00:00:00Z'),
      signedInAt: nowMs - 10_000,
      user: { id: USER_ID, username: 'asm', role: 'ACTIVITY_SERVICE_MANAGER', supplierId: null },
    },
  });
  const recAtt = await captureOfflineAttendance({
    bundle: humanBundle,
    humanRole: 'ACTIVITY_SERVICE_MANAGER',
    cruiseOfferingId: OFF_ID,
    offeringWindowId: WIN_ID,
    qrToken: QR_PAX_1,
    nowMs,
  });
  assert.equal(recAtt.state, 'READY');

  // Capture expiry blocks new capture
  await assert.rejects(
    () =>
      captureOfflineServiceUsage({
        bundle: devBundle,
        cruiseOfferingId: OFF_ID,
        qrToken: QR_PAX_1,
        nowMs: Date.parse('2026-12-24T00:00:00Z'),
      }),
    /hết hạn/,
  );

  __setSqliteDriverForTest(null);
  __setVaultKeyStorageForTest(null);
});
