import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob05.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const memStorage = new Map();
globalThis.__mob05Storage = {
  getItemAsync: async (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItemAsync: async (k, v) => { memStorage.set(k, v); },
  deleteItemAsync: async (k) => { memStorage.delete(k); },
};

const fx = (src) => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob05Storage;');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');
const { api, getApiUrl } = await import('../src/lib/api/index.ts');
const {
  parseDeviceBootstrapPayload,
  posDeviceActions,
  usePosDeviceStore,
} = await import('../src/features/pos-clean-core/device-credential-store.ts');
const {
  clearDevicePosIntentStore,
  createReversalIntent,
  createServiceUsageIntent,
  deviceRequest,
  submitReversalIntent,
  submitServiceUsageIntent,
  usePosIntentStore,
} = await import('../src/features/pos-clean-core/pos-device-api.ts');
const {
  canProvisionPosDevice,
  provisionPosDeviceCredential,
  revokePosDeviceCredential,
} = await import('../src/features/pos-clean-core/pos-provisioning-api.ts');
const {
  checkInCruisePassenger,
  createAttendanceIntent,
  resolveOperationalCapabilities,
  submitAttendanceIntent,
  useOperationsIntentStore,
} = await import('../src/features/pos-clean-core/operations-api.ts');

const SHIP_A = '11111111-1111-4111-8111-111111111111';
const DEVICE_A = '22222222-2222-4222-8222-222222222222';
const CRED_A = '33333333-3333-4333-8333-333333333333';
const CRUISE_A = '44444444-4444-4444-8444-444444444444';
const OFFERING_A = '55555555-5555-4555-8555-555555555555';
const WINDOW_A = '56565656-5656-4565-8565-565656565656';
const PRODUCT_A = '66666666-6666-4666-8666-666666666666';
const PASSENGER_A = '77777777-7777-4777-8777-777777777777';
const BOOKING_A = '88888888-8888-4888-8888-888888888888';
const USER_OPS = '99999999-9999-4999-8999-999999999999';
const USAGE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ENTITLEMENT_A = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PLACEMENT_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const REVERSAL_A = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const EVENT_A = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const PORT_A = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

function makeHumanSession(role) {
  return {
    accessToken: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJvcHMifQ.sig',
    expiresAt: Date.now() + 600_000,
    signedInAt: 1_700_000_000_000,
    apiUrl: getApiUrl(),
    user: { id: USER_OPS, username: 'ops_user', role, supplierId: null },
  };
}

async function pairSampleDevice() {
  memStorage.clear();
  return posDeviceActions.pair({
    credentialId: CRED_A,
    deviceId: DEVICE_A,
    shipId: SHIP_A,
    deviceToken: 'pos-secret-token-xyz',
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    status: 'ACTIVE',
    cruiseId: CRUISE_A,
  });
}

test('MOB05-F01/F02/F03: Device credential bootstrap rejects wrong origin/expired; SecureStore restore & local unpair isolate from human JWT', async () => {
  memStorage.clear();
  const future = new Date(Date.now() + 3600_000).toISOString();
  const past = new Date(Date.now() - 10_000).toISOString();

  // Reject arbitrary API origin
  assert.throws(
    () =>
      parseDeviceBootstrapPayload(
        JSON.stringify({
          formatVersion: 1,
          apiUrl: 'https://evil.example/api',
          credentialId: CRED_A,
          deviceId: DEVICE_A,
          shipId: SHIP_A,
          deviceToken: 'tok',
          expiresAt: future,
        }),
      ),
    /môi trường máy chủ khác/,
  );

  // Reject expired credential
  assert.throws(
    () =>
      parseDeviceBootstrapPayload(
        JSON.stringify({
          formatVersion: 1,
          credentialId: CRED_A,
          deviceId: DEVICE_A,
          shipId: SHIP_A,
          deviceToken: 'tok',
          expiresAt: past,
        }),
      ),
    /đã hết hạn/,
  );

  // Pair, persist, restore, and unpair locally without claiming server revocation
  const paired = await pairSampleDevice();
  assert.equal(usePosDeviceStore.getState().status, 'paired');
  assert.equal(paired.deviceId, DEVICE_A);

  usePosDeviceStore.setState({ status: 'unpaired', credential: null, lastError: null });
  await posDeviceActions.restore();
  assert.equal(usePosDeviceStore.getState().status, 'paired');
  assert.equal(usePosDeviceStore.getState().credential?.deviceId, DEVICE_A);

  const unpairRes = await posDeviceActions.unpairLocal();
  assert.equal(unpairRes.localCleared, true);
  assert.equal(unpairRes.serverRevocation, 'not-requested');
  assert.equal(usePosDeviceStore.getState().status, 'unpaired');
});

test('MOB05-F04/F06: deviceRequest sends ONLY X-Pos-Device-Token (NO Authorization) & service usage preserves exact clientEventId on uncertain retry', async () => {
  await pairSampleDevice();
  clearDevicePosIntentStore();

  // Validation rejects duplicate productId and out-of-range quantity
  assert.throws(
    () =>
      createServiceUsageIntent({
        cruiseId: CRUISE_A,
        cruiseOfferingId: OFFERING_A,
        qrToken: 'QR-pax-1',
        items: [
          { productId: PRODUCT_A, quantity: 1 },
          { productId: PRODUCT_A, quantity: 2 },
        ],
      }),
    /trùng lặp/,
  );
  assert.throws(
    () =>
      createServiceUsageIntent({
        cruiseId: CRUISE_A,
        cruiseOfferingId: OFFERING_A,
        qrToken: 'QR-pax-1',
        items: [{ productId: PRODUCT_A, quantity: 101 }],
      }),
    /1 đến 100/,
  );

  const intent = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: 'QR-pax-1',
    items: [{ productId: PRODUCT_A, quantity: 2 }],
  });

  // First attempt fails with network error -> marked uncertain
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intent, {
        fetchImpl: async () => {
          throw new Error('offline');
        },
      }),
    /Không thể kết nối/,
  );
  assert.equal(usePosIntentStore.getState().lastUsageIntent?.state, 'uncertain');

  // Retry sends EXACT SAME clientEventId & occurredAt, with ONLY X-Pos-Device-Token and NO Authorization header
  let capturedHeaders = null;
  let capturedBody = null;
  const view = await submitServiceUsageIntent(intent, {
    fetchImpl: async (_url, init) => {
      capturedHeaders = init.headers;
      capturedBody = JSON.parse(String(init.body));
      return new Response(
        JSON.stringify({
          id: USAGE_A,
          clientEventId: intent.request.clientEventId,
          cruiseId: CRUISE_A,
          bookingPassengerId: PASSENGER_A,
          entitlementId: ENTITLEMENT_A,
          cruiseOfferingId: OFFERING_A,
          menuId: null,
          deviceId: DEVICE_A,
          posPlacementId: PLACEMENT_A,
          shipId: SHIP_A,
          occurredAt: intent.request.occurredAt,
          receivedAt: new Date().toISOString(),
          syncStatus: 'ONLINE',
          reversed: false,
          items: [{ productId: PRODUCT_A, quantity: 2 }],
        }),
        { status: 201 },
      );
    },
  });

  assert.equal(capturedHeaders['X-Pos-Device-Token'], 'pos-secret-token-xyz');
  assert.equal(capturedHeaders.Authorization, undefined);
  assert.equal(capturedHeaders['X-POS-Session'], undefined);
  assert.equal(capturedBody.clientEventId, intent.request.clientEventId);
  assert.equal(capturedBody.occurredAt, intent.request.occurredAt);
  assert.equal(view.id, USAGE_A);

  // FIX-R03 (A13): Ambiguous 401 on /pos/service-usage does NOT auto-expire device
  await assert.rejects(
    () =>
      deviceRequest('/pos/service-usage', {
        method: 'POST',
        body: {},
        fetchImpl: async () => new Response(JSON.stringify({ message: 'unauthorized' }), { status: 401 }),
      }),
    /401/,
  );
  assert.equal(usePosDeviceStore.getState().status, 'paired');
});

test('MOB05-F07: Usage reversal requires reason, freezes clientReversalId, and supports idempotent retry', async () => {
  await pairSampleDevice();
  assert.throws(() => createReversalIntent(USAGE_A, '   ', 'device'), /lý do/);
  const revIntent = createReversalIntent(USAGE_A, 'Quét nhầm dịch vụ', 'device');

  await assert.rejects(
    () =>
      submitReversalIntent(revIntent, {
        fetchImpl: async () => {
          throw new Error('timeout');
        },
      }),
    /Không thể kết nối/,
  );
  assert.equal(usePosIntentStore.getState().lastDeviceReversal?.state, 'uncertain');

  const view = await submitReversalIntent(revIntent, {
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          reversalId: REVERSAL_A,
          usageEventId: USAGE_A,
          clientReversalId: revIntent.request.clientReversalId,
          reason: 'Quét nhầm dịch vụ',
          reversedAt: new Date().toISOString(),
        }),
        { status: 201 },
      ),
  });
  assert.equal(view.reversalId, REVERSAL_A);
  assert.equal(view.clientReversalId, revIntent.request.clientReversalId);
  await posDeviceActions.unpairLocal();
});

test('MOB05-F02: Provisioning enforces OPERATIONS_MANAGER / SHIP_MANAGER role and TTL 1..720', async () => {
  assert.equal(canProvisionPosDevice('OPERATIONS_MANAGER'), true);
  assert.equal(canProvisionPosDevice('SHIP_MANAGER'), true);
  assert.equal(canProvisionPosDevice('PASSENGER'), false);
  assert.equal(canProvisionPosDevice('ACTIVITY_SERVICE_MANAGER'), false);

  const prev = useAuth.getState();
  const origRequest = api.request;
  try {
    useAuth.setState({ status: 'authenticated', session: makeHumanSession('PASSENGER') });
    await assert.rejects(() => provisionPosDeviceCredential(SHIP_A, DEVICE_A, 24), /không có quyền/);

    useAuth.setState({ status: 'authenticated', session: makeHumanSession('SHIP_MANAGER') });
    await assert.rejects(() => provisionPosDeviceCredential(SHIP_A, DEVICE_A, 0), /1 đến 720/);
    await assert.rejects(() => provisionPosDeviceCredential(SHIP_A, DEVICE_A, 721), /1 đến 720/);

    const calls = [];
    api.request = async (path, opts) => {
      calls.push({ path, method: opts?.method, body: opts?.body });
      if (path.endsWith('/credentials')) {
        return {
          credentialId: CRED_A,
          deviceId: DEVICE_A,
          shipId: SHIP_A,
          deviceToken: 'new-pos-token',
          expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
          status: 'ACTIVE',
        };
      }
      return undefined;
    };

    const res = await provisionPosDeviceCredential(SHIP_A, DEVICE_A, 48);
    assert.equal(res.credentialId, CRED_A);
    await revokePosDeviceCredential(SHIP_A, DEVICE_A);
    assert.equal(calls[0].path, `/ships/${SHIP_A}/pos-devices/${DEVICE_A}/credentials`);
    assert.equal(calls[1].path, `/ships/${SHIP_A}/pos-devices/${DEVICE_A}/credentials/revoke`);
  } finally {
    api.request = origRequest;
    useAuth.setState(prev);
  }
});

test('MOB05-F08/F09/F10: Operations role matrix, manifest check-in, and unified ONBOARD/ONSHORE attendance', async () => {
  assert.deepEqual(resolveOperationalCapabilities('OPERATIONS_MANAGER'), {
    canAccessWorkspace: true,
    canCheckIn: true,
    canRecordAttendance: true,
    canProvisionDevice: true,
  });
  assert.deepEqual(resolveOperationalCapabilities('SHIP_MANAGER'), {
    canAccessWorkspace: true,
    canCheckIn: false,
    canRecordAttendance: false,
    canProvisionDevice: true,
  });
  assert.deepEqual(resolveOperationalCapabilities('ACTIVITY_SERVICE_MANAGER'), {
    canAccessWorkspace: true,
    canCheckIn: false,
    canRecordAttendance: true,
    canProvisionDevice: false,
  });
  assert.deepEqual(resolveOperationalCapabilities('PASSENGER'), {
    canAccessWorkspace: false,
    canCheckIn: false,
    canRecordAttendance: false,
    canProvisionDevice: false,
  });

  const prev = useAuth.getState();
  const origRequest = api.request;
  try {
    // SHIP_MANAGER cannot check-in or record attendance
    useAuth.setState({ status: 'authenticated', session: makeHumanSession('SHIP_MANAGER') });
    await assert.rejects(() => checkInCruisePassenger(CRUISE_A, PASSENGER_A), /không có quyền/);
    assert.throws(
      () => createAttendanceIntent({ cruiseId: CRUISE_A, cruiseOfferingId: OFFERING_A, offeringWindowId: WINDOW_A, qrToken: 'QR-1' }),
      /không có quyền/,
    );

    // OPERATIONS_MANAGER can check-in and record both ONBOARD & ONSHORE attendance
    useAuth.setState({ status: 'authenticated', session: makeHumanSession('OPERATIONS_MANAGER') });
    api.request = async (path, opts) => {
      if (path.endsWith('/check-in')) {
        return {
          eventId: EVENT_A,
          cruiseId: CRUISE_A,
          bookingId: BOOKING_A,
          bookingPassengerId: PASSENGER_A,
          checkinStatus: 'CHECKED_IN',
          occurredAt: new Date().toISOString(),
          actorUserId: USER_OPS,
        };
      }
      if (path.endsWith('/attendance')) {
        return {
          id: EVENT_A,
          clientEventId: opts.body.clientEventId,
          cruiseId: CRUISE_A,
          bookingPassengerId: PASSENGER_A,
          entitlementId: ENTITLEMENT_A,
          cruiseOfferingId: OFFERING_A,
          offeringWindowId: WINDOW_A,
          locationContext: 'ONSHORE',
          cruisePortId: PORT_A,
          attendanceStatus: 'ATTENDED',
          occurredAt: opts.body.occurredAt,
          receivedAt: new Date().toISOString(),
        };
      }
      throw new Error(`unexpected ${path}`);
    };

    const checkin = await checkInCruisePassenger(CRUISE_A, PASSENGER_A, 'Gate A');
    assert.equal(checkin.checkinStatus, 'CHECKED_IN');

    const attIntent = createAttendanceIntent({
      cruiseId: CRUISE_A,
      cruiseOfferingId: OFFERING_A,
      offeringWindowId: WINDOW_A,
      qrToken: 'QR-pax-1',
    });
    const att = await submitAttendanceIntent(attIntent);
    assert.equal(att.locationContext, 'ONSHORE');
    assert.equal(att.cruisePortId, PORT_A);
    assert.equal(att.attendanceStatus, 'ATTENDED');

    // Logout clears operations intent store
    await authActions.logout();
    assert.equal(useOperationsIntentStore.getState().confirmedAttendances.length, 0);
    assert.equal(useOperationsIntentStore.getState().confirmedCheckins.length, 0);
  } finally {
    api.request = origRequest;
    useAuth.setState(prev);
  }
});
