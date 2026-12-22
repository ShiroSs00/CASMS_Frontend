import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob051.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const memStorage = new Map();
let failSet = false;
let failDelete = false;
globalThis.__mob051Storage = {
  getItemAsync: async (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItemAsync: async (k, v) => {
    if (failSet) throw new Error('storage-set-failed');
    memStorage.set(k, v);
  },
  deleteItemAsync: async (k) => {
    if (failDelete) throw new Error('storage-delete-failed');
    memStorage.delete(k);
  },
};

const fx = (src) => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob051Storage;');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { useAuth } = await import('../src/features/auth/session-store.ts');
const { api, getApiUrl } = await import('../src/lib/api/index.ts');
const {
  posDeviceActions,
  usePosDeviceStore,
} = await import('../src/features/pos-clean-core/device-credential-store.ts');
const {
  clearDevicePosIntentStore,
  createReversalIntent,
  createServiceUsageIntent,
  parseStrictQuantity,
  submitReversalIntent,
  submitServiceUsageIntent,
  usePosIntentStore,
  validateServiceUsageView,
} = await import('../src/features/pos-clean-core/pos-device-api.ts');
const {
  buildLocalBootstrapTransferJson,
  provisionPosDeviceCredential,
} = await import('../src/features/pos-clean-core/pos-provisioning-api.ts');
const {
  resolveOperationalCapabilities,
  validateCheckinView,
  validateManifestBookingsResponse,
} = await import('../src/features/pos-clean-core/operations-api.ts');

const SHIP_A = '11111111-1111-4111-8111-111111111111';
const DEVICE_A = '22222222-2222-4222-8222-222222222222';
const DEVICE_B = '23232323-2323-4232-8232-232323232323';
const CRED_A = '33333333-3333-4333-8333-333333333333';
const CRED_B = '34343434-3434-4343-8343-343434343434';
const CRUISE_A = '44444444-4444-4444-8444-444444444444';
const OFFERING_A = '55555555-5555-4555-8555-555555555555';
const PRODUCT_A = '66666666-6666-4666-8666-666666666666';
const PRODUCT_B = '67676767-6767-4676-8676-676767676767';
const PASSENGER_A = '77777777-7777-4777-8777-777777777777';
const BOOKING_A = '88888888-8888-4888-8888-888888888888';
const USER_A = '99999999-9999-4999-8999-999999999999';
const USER_B = '98989898-9898-4989-8989-989898989898';
const USAGE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ENTITLEMENT_A = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PLACEMENT_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const EVENT_A = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

async function pairDevice(deviceId = DEVICE_A, credId = CRED_A, expiresOffsetMs = 3600_000) {
  failSet = false;
  failDelete = false;
  return posDeviceActions.pair({
    credentialId: credId,
    deviceId,
    shipId: SHIP_A,
    deviceToken: `tok-${deviceId.slice(0, 4)}`,
    expiresAt: new Date(Date.now() + expiresOffsetMs).toISOString(),
    status: 'ACTIVE',
    cruiseId: CRUISE_A,
  });
}

test('A01 & A02 (FIX-R01): failed unpair deletion and markExpired BOTH block restore() fail-closed', async () => {
  memStorage.clear();
  await pairDevice(DEVICE_A, CRED_A);

  // A01: delete fails + marker write succeeds -> restore stays unpaired
  failDelete = true;
  const unpairRes = await posDeviceActions.unpairLocal();
  assert.equal(unpairRes.credentialDeleted, false);
  assert.equal(unpairRes.markerWritten, true);
  await posDeviceActions.restore();
  assert.equal(usePosDeviceStore.getState().status, 'unpaired');

  // Dual failure (both delete and marker fail) -> same-process barrier blocks restore
  await pairDevice(DEVICE_A, CRED_A);
  failDelete = true;
  failSet = true;
  const dualFail = await posDeviceActions.unpairLocal();
  assert.equal(dualFail.localCleared, false);
  await posDeviceActions.restore();
  assert.equal(usePosDeviceStore.getState().status, 'unpaired');

  // Retry unpair persistence succeeds once storage recovers
  failDelete = false;
  failSet = false;
  const retried = await posDeviceActions.retryUnpairPersistence();
  assert.equal(retried.localCleared, true);

  // A02: markExpired -> restore NEVER returns PAIRED
  await pairDevice(DEVICE_A, CRED_A);
  posDeviceActions.markExpired('expired');
  await posDeviceActions.restore();
  assert.notEqual(usePosDeviceStore.getState().status, 'paired');
});

test('A03, A04 & A05 (FIX-R02): expiry during request, unpair during fetch, and unpair during response.text() all reject & never write stale store', async () => {
  memStorage.clear();
  await pairDevice(DEVICE_A, CRED_A);
  clearDevicePosIntentStore();

  // A03: expires during request
  const intentA03 = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: 'QR-valid-1',
    items: [{ productId: PRODUCT_A, quantity: 1 }],
  });
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intentA03, {
        fetchImpl: async () => {
          const cur = usePosDeviceStore.getState().credential;
          usePosDeviceStore.setState({ credential: { ...cur, expiresAtMs: Date.now() - 100 } });
          return new Response(JSON.stringify({ id: USAGE_A }), { status: 201 });
        },
      }),
    /thay đổi hoặc hết hạn/,
  );

  // A04: unpair during fetch -> old failure/intent MUST NOT be written back into store
  await pairDevice(DEVICE_A, CRED_A);
  const intentA04 = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: 'QR-valid-2',
    items: [],
  });
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intentA04, {
        fetchImpl: async () => {
          await posDeviceActions.unpairLocal();
          return new Response(JSON.stringify({ id: USAGE_A }), { status: 201 });
        },
      }),
    /thay đổi/,
  );
  assert.equal(usePosIntentStore.getState().lastUsageIntent, null);

  // A05: unpair during response.text() -> confirmation rejected
  await pairDevice(DEVICE_A, CRED_A);
  const intentA05 = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: 'QR-valid-3',
    items: [],
  });
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intentA05, {
        fetchImpl: async () => ({
          ok: true,
          status: 201,
          text: async () => {
            await posDeviceActions.unpairLocal();
            return JSON.stringify({ id: USAGE_A });
          },
        }),
      }),
    /đọc phản hồi/,
  );
  assert.equal(usePosIntentStore.getState().confirmedUsages.length, 0);
});

test('A06 (FIX-R05): reversal created for device A is REJECTED when device B is paired (zero network call)', async () => {
  memStorage.clear();
  await pairDevice(DEVICE_A, CRED_A);
  const revForA = createReversalIntent(USAGE_A, 'Wrong scan', 'device');
  await pairDevice(DEVICE_B, CRED_B);

  let called = false;
  await assert.rejects(
    () =>
      submitReversalIntent(revForA, {
        fetchImpl: async () => {
          called = true;
          return new Response('{}', { status: 201 });
        },
      }),
    /Tài khoản hoặc thiết bị đã thay đổi/,
  );
  assert.equal(called, false);
});

test('A07 & A13 (FIX-R03/R04): HTTP 500 classified as UNCERTAIN (not rejected); HTTP 401 does NOT auto-expire device', async () => {
  memStorage.clear();
  await pairDevice(DEVICE_A, CRED_A);
  const intent = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: 'QR-valid-500',
    items: [],
  });

  // A07: HTTP 500 -> uncertain
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intent, {
        fetchImpl: async () => new Response(JSON.stringify({ message: 'internal error' }), { status: 500 }),
      }),
    /internal error/,
  );
  assert.equal(usePosIntentStore.getState().lastUsageIntent?.state, 'uncertain');

  // A13: HTTP 401 -> device stays paired (NOT expired)
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intent, {
        fetchImpl: async () => new Response(JSON.stringify({ message: 'unauthorized' }), { status: 401 }),
      }),
    /401/,
  );
  assert.equal(usePosDeviceStore.getState().status, 'paired');
});

test('A08, A09, A10 & A11 (FIX-R06): strict response items, QR/timestamp/quantity, manifest statuses, and check-in actor/status', async () => {
  memStorage.clear();
  await pairDevice(DEVICE_A, CRED_A);

  // A08: wrong productId or negative quantity in response rejected
  const baseResp = {
    id: USAGE_A,
    clientEventId: EVENT_A,
    cruiseId: CRUISE_A,
    bookingPassengerId: PASSENGER_A,
    entitlementId: ENTITLEMENT_A,
    cruiseOfferingId: OFFERING_A,
    menuId: null,
    deviceId: DEVICE_A,
    posPlacementId: PLACEMENT_A,
    shipId: SHIP_A,
    occurredAt: '2026-12-21T10:00:00Z',
    receivedAt: '2026-12-21T10:00:01Z',
    syncStatus: 'ONLINE',
    reversed: false,
    items: [{ productId: PRODUCT_B, quantity: 1 }],
  };
  assert.throws(
    () => validateServiceUsageView(baseResp, { items: [{ productId: PRODUCT_A, quantity: 1 }] }),
    /không khớp/,
  );
  assert.throws(
    () => validateServiceUsageView({ ...baseResp, items: [{ productId: PRODUCT_A, quantity: -2 }] }),
    /không hợp lệ/,
  );

  // A09: unrelated URL QR, malformed occurredAt, and invalid/decimal quantity rejected
  assert.throws(
    () => createServiceUsageIntent({ cruiseId: CRUISE_A, cruiseOfferingId: OFFERING_A, qrToken: 'https://evil.example/qr' }),
    /Mã QR/,
  );
  assert.throws(
    () => createServiceUsageIntent({ cruiseId: CRUISE_A, cruiseOfferingId: OFFERING_A, qrToken: 'QR-ok-1', occurredAt: 'not-a-timestamp' }),
    /ISO-8601/,
  );
  assert.throws(() => parseStrictQuantity('1.5'), /số nguyên/);
  assert.throws(() => parseStrictQuantity('abc'), /số nguyên/);
  assert.equal(parseStrictQuantity('3'), 3);

  // A10: missing manifest checkinStatus / passengerStatus fails closed (never defaults to CONFIRMED/NOT_CHECKED_IN)
  assert.throws(
    () =>
      validateManifestBookingsResponse(
        [{ id: BOOKING_A, bookingCode: 'BK-1', cruiseId: CRUISE_A, passengers: [{ id: PASSENGER_A, fullName: 'A' }] }],
        CRUISE_A,
      ),
    /thiếu trạng thái/,
  );

  // A11: check-in response with wrong actor or NOT_CHECKED_IN rejected
  assert.throws(
    () =>
      validateCheckinView(
        {
          eventId: EVENT_A,
          cruiseId: CRUISE_A,
          bookingId: BOOKING_A,
          bookingPassengerId: PASSENGER_A,
          checkinStatus: 'NOT_CHECKED_IN',
          occurredAt: '2026-12-21T10:00:00Z',
          actorUserId: USER_A,
        },
        CRUISE_A,
        PASSENGER_A,
        USER_A,
      ),
    /CHECKED_IN/,
  );
  assert.throws(
    () =>
      validateCheckinView(
        {
          eventId: EVENT_A,
          cruiseId: CRUISE_A,
          bookingId: BOOKING_A,
          bookingPassengerId: PASSENGER_A,
          checkinStatus: 'CHECKED_IN',
          occurredAt: '2026-12-21T10:00:00Z',
          actorUserId: USER_B,
        },
        CRUISE_A,
        PASSENGER_A,
        USER_A,
      ),
    /sai người thực hiện/,
  );
});

test('A12 (FIX-R07) & FIX-R09: provisioning rejects response after logout, builds v1 transfer payload, and excludes STAFF_MANAGER', async () => {
  // FIX-R09: STAFF_MANAGER excluded from active mobile operational scope
  assert.equal(resolveOperationalCapabilities('STAFF_MANAGER').canAccessWorkspace, false);

  const prev = useAuth.getState();
  const origRequest = api.request;
  try {
    useAuth.setState({
      status: 'authenticated',
      session: {
        accessToken: 'tok',
        expiresAt: Date.now() + 600_000,
        signedInAt: 1000,
        apiUrl: getApiUrl(),
        user: { id: USER_A, username: 'mgr', role: 'OPERATIONS_MANAGER', supplierId: null },
      },
    });

    // A12: manager logs out while provision request is in-flight -> secret MUST NOT be returned
    api.request = async () => {
      useAuth.setState({ status: 'signed-out', session: null });
      return {
        credentialId: CRED_A,
        deviceId: DEVICE_A,
        shipId: SHIP_A,
        deviceToken: 'secret-pos-token',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        status: 'ACTIVE',
      };
    };
    await assert.rejects(() => provisionPosDeviceCredential(SHIP_A, DEVICE_A, 24), /đã thay đổi hoặc đăng xuất/);

    // buildLocalBootstrapTransferJson embeds exact apiUrl and formatVersion: 1
    const payload = JSON.parse(
      buildLocalBootstrapTransferJson(
        {
          credentialId: CRED_A,
          deviceId: DEVICE_A,
          shipId: SHIP_A,
          deviceToken: 'secret-pos-token',
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          status: 'ACTIVE',
        },
        CRUISE_A,
      ),
    );
    assert.equal(payload.formatVersion, 1);
    assert.equal(payload.apiUrl, getApiUrl());
    assert.equal(payload.cruiseId, CRUISE_A);
  } finally {
    api.request = origRequest;
    useAuth.setState(prev);
  }
});
