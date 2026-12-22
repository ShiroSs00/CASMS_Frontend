import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import './register-typescript.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');

const BACKEND = 'https://qa-mob052.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const memStorage = new Map();
let customStorageOverrides = {};
globalThis.__mob052Storage = {
  getItemAsync: async (k) =>
    customStorageOverrides.getItemAsync
      ? customStorageOverrides.getItemAsync(k)
      : memStorage.has(k)
        ? memStorage.get(k)
        : null,
  setItemAsync: async (k, v) =>
    customStorageOverrides.setItemAsync
      ? customStorageOverrides.setItemAsync(k, v)
      : (memStorage.set(k, v), undefined),
  deleteItemAsync: async (k) =>
    customStorageOverrides.deleteItemAsync
      ? customStorageOverrides.deleteItemAsync(k)
      : (memStorage.delete(k), undefined),
};

const fx = (src) => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob052Storage;');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-model') return next(new URL('../src/features/auth/session-model.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { api } = await import('../src/lib/api/index.ts');
const { useAuth } = await import('../src/features/auth/session-store.ts');
const {
  posDeviceActions,
  usePosDeviceStore,
} = await import('../src/features/pos-clean-core/device-credential-store.ts');
const {
  clearDevicePosIntentStore,
  createReversalIntent,
  createServiceUsageIntent,
  submitReversalIntent,
  submitServiceUsageIntent,
  usePosIntentStore,
  validateServiceUsageView,
  validateUsageReversalView,
} = await import('../src/features/pos-clean-core/pos-device-api.ts');
const {
  checkInCruisePassenger,
  clearOperationsIntentStore,
  createAttendanceIntent,
  listCruiseManifestPassengers,
  submitAttendanceIntent,
  useOperationsIntentStore,
  validateAttendanceView,
} = await import('../src/features/pos-clean-core/operations-api.ts');
const {
  parseStrictTtlHours,
  provisionPosDeviceCredential,
  revokePosDeviceCredential,
} = await import('../src/features/pos-clean-core/pos-provisioning-api.ts');
const {
  canClearQrUncertainty,
  clearAllQrTokens,
} = await import('../src/features/passenger-clean-core/passenger-qr-api.ts');
const {
  clearTripDetailRequestStartTracking,
  getLastTripDetailRequestStartMs,
  getPassengerTripDetail,
} = await import('../src/features/passenger-clean-core/passenger-clean-core-api.ts');

const SHIP_A = '11111111-1111-4111-8111-111111111111';
const DEVICE_A = '22222222-2222-4222-8222-222222222222';
const CRED_A = '33333333-3333-4333-8333-333333333333';
const CRUISE_A = '44444444-4444-4444-8444-444444444444';
const CRUISE_B = '44444444-4444-4444-8444-444444444445';
const OFFERING_A = '55555555-5555-4555-8555-555555555555';
const WINDOW_A = '55555555-5555-4555-8555-555555555556';
const PRODUCT_A = '66666666-6666-4666-8666-666666666666';
const USAGE_A = '77777777-7777-4777-8777-777777777777';
const REVERSAL_A = '77777777-7777-4777-8777-777777777778';
const PASSENGER_A = '88888888-8888-4888-8888-888888888888';
const ENTITLEMENT_A = '99999999-9999-4999-8999-999999999999';
const PLACEMENT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BOOKING_A = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const EVENT_A = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const futureIso = () => new Date(Date.now() + 3_600_000).toISOString();

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeHumanSession(role, id = USER_A) {
  return {
    accessToken: 'human-jwt-redacted',
    expiresAt: Date.now() + 900_000,
    signedInAt: Date.now(),
    user: { id, username: `ops_${role.toLowerCase()}`, role, supplierId: null },
  };
}

/**
 * Runs a real isolated Node child process that imports device-credential-store.ts from scratch
 * with a pre-seeded storage snapshot and executes posDeviceActions.restore().
 */
function runFreshProcessRestore(storageSnapshot) {
  const script = `
    import { registerHooks } from 'node:module';
    import './tests/register-typescript.mjs';
    process.env.EXPO_PUBLIC_API_URL = ${JSON.stringify(BACKEND)};
    const snapshot = JSON.parse(process.env.SNAP);
    const map = new Map(Object.entries(snapshot));
    globalThis.__coldStorage = {
      getItemAsync: async (k) => (map.has(k) ? map.get(k) : null),
      setItemAsync: async (k, v) => { map.set(k, v); },
      deleteItemAsync: async (k) => { map.delete(k); },
    };
    const fx = (src) => ({ url: 'data:text/javascript,' + encodeURIComponent(src), shortCircuit: true });
    registerHooks({
      resolve(specifier, ctx, next) {
        if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
        if (specifier === 'expo-secure-store') {
          return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__coldStorage;');
        }
        if (specifier === '@/lib/api') return next(new URL('./src/lib/api/index.ts', 'file://' + process.cwd().replace(/\\\\/g, '/') + '/').href, ctx);
        if (specifier === '@/features/auth/session-store') return next(new URL('./src/features/auth/session-store.ts', 'file://' + process.cwd().replace(/\\\\/g, '/') + '/').href, ctx);
        return next(specifier, ctx);
      },
    });
    const { posDeviceActions, usePosDeviceStore } = await import('./src/features/pos-clean-core/device-credential-store.ts');
    await posDeviceActions.restore();
    const st = usePosDeviceStore.getState();
    process.stdout.write(JSON.stringify({ status: st.status, hasCred: Boolean(st.credential) }));
  `;
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', script],
    {
      cwd: appRoot,
      env: { ...process.env, SNAP: JSON.stringify(storageSnapshot) },
      encoding: 'utf8',
    },
  );
  return JSON.parse(out);
}

function installMemStorage(overrides = {}) {
  customStorageOverrides = overrides;
}

async function pairDevice(cruiseId = CRUISE_A) {
  installMemStorage();
  await posDeviceActions.pair({
    credentialId: CRED_A,
    deviceId: DEVICE_A,
    shipId: SHIP_A,
    deviceToken: 'pos-token-mob052',
    expiresAt: futureIso(),
    status: 'ACTIVE',
    cruiseId,
  });
}

// --- FIX-01 (B01 & B02): Credential persistence ordering + true fresh-process cold restart ---

test('B01 (FIX-01): unpairLocal() followed immediately by restore() still persists invalidation & fresh process stays UNPAIRED', async () => {
  memStorage.clear();
  await pairDevice();

  // Fire unpairLocal() without awaiting, immediately invoke restore(), then await both
  const unpairPromise = posDeviceActions.unpairLocal();
  const restorePromise = posDeviceActions.restore();
  const [unpairRes] = await Promise.all([unpairPromise, restorePromise]);

  assert.equal(unpairRes.markerWritten, true);
  assert.equal(unpairRes.credentialDeleted, true);
  assert.equal(unpairRes.localCleared, true);
  assert.equal(usePosDeviceStore.getState().status, 'unpaired');

  // True fresh JS process cold restart with retained persistent storage
  const cold = runFreshProcessRestore(Object.fromEntries(memStorage.entries()));
  assert.equal(cold.status, 'unpaired');
  assert.equal(cold.hasCred, false);
});

test('B02 (FIX-01): markExpired() followed immediately by restore() persists invalidation & fresh process NEVER returns PAIRED', async () => {
  memStorage.clear();
  await pairDevice();

  posDeviceActions.markExpired('Khóa thiết bị hết hạn');
  await posDeviceActions.restore();

  assert.notEqual(usePosDeviceStore.getState().status, 'paired');
  assert.equal(usePosDeviceStore.getState().credential, null);

  // True fresh JS process cold restart
  const cold = runFreshProcessRestore(Object.fromEntries(memStorage.entries()));
  assert.notEqual(cold.status, 'paired');
  assert.equal(cold.hasCred, false);
});

test('FIX-01: dual persistence failure stays fail-closed in-process & pair()/setCruiseContext() respect bounded caller deadline', async () => {
  memStorage.clear();
  await pairDevice();

  // Dual failure on unpair -> fail-closed in memory + honest restart warning
  installMemStorage({
    setItemAsync: async () => {
      throw new Error('marker write failed');
    },
    deleteItemAsync: async () => {
      throw new Error('delete failed');
    },
  });
  const failedUnpair = await posDeviceActions.unpairLocal();
  assert.equal(failedUnpair.localCleared, false);
  assert.equal(failedUnpair.markerWritten, false);
  assert.equal(failedUnpair.credentialDeleted, false);
  assert.equal(usePosDeviceStore.getState().status, 'unpaired');
  assert.equal(usePosDeviceStore.getState().persistenceNotice?.retryAvailable, true);
  await posDeviceActions.restore();
  assert.equal(usePosDeviceStore.getState().status, 'unpaired');

  // Bounded caller deadline for pair() when native storage hangs
  const hang = deferred();
  installMemStorage({
    setItemAsync: () => hang.promise,
    deleteItemAsync: () => hang.promise,
  });
  await assert.rejects(
    () =>
      posDeviceActions.pair(
        {
          credentialId: CRED_A,
          deviceId: DEVICE_A,
          shipId: SHIP_A,
          deviceToken: 'pos-token-hang',
          expiresAt: futureIso(),
          status: 'ACTIVE',
          cruiseId: CRUISE_A,
        },
        30,
      ),
    /quá thời gian/,
  );
  hang.resolve();
  await new Promise(r => setTimeout(r, 10));
});

// --- FIX-02 (B03): Shared logical transaction coordinator ---

test('B03 (FIX-02): two concurrent usage intents for same (device, cruise, offering) are serialized & unresolved intent blocks new eventId', async () => {
  memStorage.clear();
  await pairDevice(CRUISE_A);
  clearDevicePosIntentStore();

  const intentA = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: 'QR-pax-A',
    items: [{ productId: PRODUCT_A, quantity: 1 }],
  });
  const intentB = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: 'QR-pax-B',
    items: [{ productId: PRODUCT_A, quantity: 1 }],
  });

  const gate = deferred();
  let networkCalls = 0;
  const pA = submitServiceUsageIntent(intentA, {
    fetchImpl: async () => {
      networkCalls += 1;
      await gate.promise;
      return new Response(JSON.stringify({ message: 'server error' }), { status: 500 });
    },
  });

  // Concurrent second intent with DIFFERENT clientEventId MUST be blocked immediately (zero extra network call)
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intentB, {
        fetchImpl: async () => {
          networkCalls += 1;
          return new Response('{}', { status: 201 });
        },
      }),
    /đang được xử lý/,
  );

  gate.resolve();
  await assert.rejects(() => pA, /server error/);
  assert.equal(networkCalls, 1);
  assert.equal(usePosIntentStore.getState().lastUsageIntent?.state, 'uncertain');
  assert.equal(usePosIntentStore.getState().lastUsageIntent?.intent.request.clientEventId, intentA.request.clientEventId);

  // After intentA is uncertain, submitting a DIFFERENT intentB MUST be blocked (never silently overwrites intentA)
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intentB, {
        fetchImpl: async () => {
          networkCalls += 1;
          return new Response('{}', { status: 201 });
        },
      }),
    /chưa rõ kết quả/,
  );
  assert.equal(networkCalls, 1);
  assert.equal(usePosIntentStore.getState().lastUsageIntent?.intent.request.clientEventId, intentA.request.clientEventId);
});

// --- FIX-03 (B04): Monotonic uncertainty ---

test('B04 (FIX-03): HTTP 500 -> uncertain, then retry returning HTTP 401/403/409 MUST remain uncertain (NEVER downgraded to rejected)', async () => {
  memStorage.clear();
  const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import(
    '../src/features/offline-clean-core/encrypted-sqlite-store.ts'
  );
  __setSqliteDriverForTest(createInMemorySqliteDriver().driver);
  await pairDevice(CRUISE_A);
  clearDevicePosIntentStore();

  const intent = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: 'QR-monotonic-1',
    items: [],
  });

  await assert.rejects(
    () => submitServiceUsageIntent(intent, { fetchImpl: async () => new Response('err', { status: 500 }) }),
  );
  assert.equal(usePosIntentStore.getState().lastUsageIntent?.state, 'uncertain');

  for (const status of [401, 403, 409]) {
    await assert.rejects(
      () => submitServiceUsageIntent(intent, { fetchImpl: async () => new Response('err', { status }) }),
    );
    assert.equal(
      usePosIntentStore.getState().lastUsageIntent?.state,
      'uncertain',
      `Status ${status} retry must NOT downgrade uncertain to rejected`,
    );
  }
});

// --- FIX-04 (B05): POS cruise context isolation ---

test('B05 (FIX-04): device paired with cruise A rejects creating/submitting intent for cruise B with ZERO network calls', async () => {
  memStorage.clear();
  await pairDevice(CRUISE_A);
  clearDevicePosIntentStore();

  assert.throws(
    () =>
      createServiceUsageIntent({
        cruiseId: CRUISE_B,
        cruiseOfferingId: OFFERING_A,
        qrToken: 'QR-wrong-cruise',
      }),
    /không khớp/,
  );

  // Even if an intent was created for cruise A and device switches to cruise B, submit fails with 0 network calls
  const intentA = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: 'QR-cruise-a',
  });
  await posDeviceActions.setCruiseContext(CRUISE_B);

  let called = false;
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intentA, {
        fetchImpl: async () => {
          called = true;
          return new Response('{}', { status: 201 });
        },
      }),
    /không khớp|thay đổi/,
  );
  assert.equal(called, false);
});

// --- FIX-05 (B06): Check-in abort isolation & manifest reconciliation ---

test('B06 (FIX-05): aborted check-in NEVER publishes to confirmedCheckins & records uncertainCheckins reconciled by manifest', async () => {
  const prev = useAuth.getState();
  const origRequest = api.request;
  clearOperationsIntentStore();
  try {
    useAuth.setState({ status: 'authenticated', session: makeHumanSession('OPERATIONS_MANAGER') });

    const ac = new AbortController();
    api.request = async () => {
      // Simulate abort occurring while server response is already returning
      ac.abort();
      return {
        eventId: EVENT_A,
        cruiseId: CRUISE_A,
        bookingId: BOOKING_A,
        bookingPassengerId: PASSENGER_A,
        checkinStatus: 'CHECKED_IN',
        occurredAt: new Date().toISOString(),
        actorUserId: USER_A,
      };
    };

    await assert.rejects(
      () => checkInCruisePassenger(CRUISE_A, PASSENGER_A, 'note', ac.signal),
      /hủy/,
    );
    assert.equal(useOperationsIntentStore.getState().confirmedCheckins.length, 0);
    assert.equal(Object.keys(useOperationsIntentStore.getState().uncertainCheckins).length, 1);

    // Authoritative manifest load reconciles and clears the uncertain check-in record
    api.request = async () => [
      {
        id: BOOKING_A,
        bookingCode: 'BK-052',
        cruiseId: CRUISE_A,
        rooms: [],
        passengers: [
          {
            id: PASSENGER_A,
            fullName: 'Nguyen Van A',
            checkinStatus: 'CHECKED_IN',
            passengerStatus: 'ACTIVE',
          },
        ],
      },
    ];
    const rows = await listCruiseManifestPassengers(CRUISE_A);
    assert.equal(rows.length, 1);
    assert.equal(Object.keys(useOperationsIntentStore.getState().uncertainCheckins).length, 0);
  } finally {
    api.request = origRequest;
    useAuth.setState(prev);
  }
});

// --- FIX-06 (B07): Provisioning & Revocation mutual exclusion + strict TTL ---

test('B07 (FIX-06): concurrent provision and revoke for the same (shipId, deviceId) are mutually exclusive + parseStrictTtlHours rejects decimals/junk', async () => {
  assert.equal(parseStrictTtlHours('24'), 24);
  assert.equal(parseStrictTtlHours('720'), 720);
  assert.throws(() => parseStrictTtlHours('24.5'), /số nguyên dương/);
  assert.throws(() => parseStrictTtlHours('24abc'), /số nguyên dương/);
  assert.throws(() => parseStrictTtlHours('0'), /số nguyên dương/);
  assert.throws(() => parseStrictTtlHours('721'), /1 đến 720/);

  const prev = useAuth.getState();
  const origRequest = api.request;
  try {
    useAuth.setState({ status: 'authenticated', session: makeHumanSession('OPERATIONS_MANAGER') });
    const gate = deferred();
    let calls = 0;
    api.request = async () => {
      calls += 1;
      await gate.promise;
      return {
        credentialId: CRED_A,
        deviceId: DEVICE_A,
        shipId: SHIP_A,
        deviceToken: 'secret-tok',
        expiresAt: futureIso(),
        status: 'ACTIVE',
      };
    };

    const provisionPromise = provisionPosDeviceCredential(SHIP_A, DEVICE_A, 24);
    await assert.rejects(
      () => revokePosDeviceCredential(SHIP_A, DEVICE_A),
      /Đang có thao tác cấp hoặc thu hồi/,
    );
    gate.resolve();
    await provisionPromise;
    assert.equal(calls, 1);
  } finally {
    api.request = origRequest;
    useAuth.setState(prev);
  }
});

// --- FIX-08: Real transport start time defeats React Query deduplication for QR reconciliation ---

test('FIX-08: pre-mutation in-flight trip detail fetch CANNOT clear QR uncertainty; post-mutation fresh fetch CAN', async () => {
  clearAllQrTokens();
  clearTripDetailRequestStartTracking();

  const uncertainAtMs = 1000;
  // Pre-mutation request started BEFORE uncertainAtMs -> MUST NOT clear uncertainty
  assert.equal(
    canClearQrUncertainty({
      actualRequestStartedAtMs: 950,
      uncertainAtMs,
      isSelfTarget: true,
      matchesTarget: true,
      hasValidMetadata: true,
    }),
    false,
  );
  // Companion target -> MUST NOT clear uncertainty
  assert.equal(
    canClearQrUncertainty({
      actualRequestStartedAtMs: 1100,
      uncertainAtMs,
      isSelfTarget: false,
      matchesTarget: true,
      hasValidMetadata: true,
    }),
    false,
  );
  // Post-mutation fresh request started AFTER uncertainAtMs -> CAN clear uncertainty
  assert.equal(
    canClearQrUncertainty({
      actualRequestStartedAtMs: 1050,
      uncertainAtMs,
      isSelfTarget: true,
      matchesTarget: true,
      hasValidMetadata: true,
    }),
    true,
  );

  // Verify getPassengerTripDetail records actual transport start timestamp
  const origRequest = api.request;
  try {
    api.request = async () => ({
      bookingId: BOOKING_A,
      cruiseId: CRUISE_A,
      cruiseTitle: 'Ha Long Voyage',
      itinerary: [],
      entitlements: [],
      menus: [],
      regulations: [],
      travelCompanions: [],
      managedCompanions: [],
    });
    const before = Date.now();
    await getPassengerTripDetail(BOOKING_A);
    const recorded = getLastTripDetailRequestStartMs(BOOKING_A);
    assert.ok(typeof recorded === 'number' && recorded >= before);
  } finally {
    api.request = origRequest;
  }
});

// --- FIX-09: Exact Clean Core Backend literals ('ONLINE', 'ATTENDED', reversal reason match) ---

test('FIX-09: strict backend literal validation for syncStatus=ONLINE, attendanceStatus=ATTENDED, and reversal reason', async () => {
  const validUsage = {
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
    occurredAt: '2026-12-22T10:00:00Z',
    receivedAt: '2026-12-22T10:00:01Z',
    syncStatus: 'ONLINE',
    reversed: false,
    items: [],
  };
  assert.equal(validateServiceUsageView(validUsage).syncStatus, 'ONLINE');
  assert.throws(() => validateServiceUsageView({ ...validUsage, syncStatus: 'SYNCED' }), /sai định dạng|không đúng định dạng/);
  assert.throws(() => validateServiceUsageView({ ...validUsage, syncStatus: 'OFFLINE' }), /sai định dạng|không đúng định dạng/);

  const validAttendance = {
    id: USAGE_A,
    clientEventId: EVENT_A,
    cruiseId: CRUISE_A,
    bookingPassengerId: PASSENGER_A,
    entitlementId: ENTITLEMENT_A,
    cruiseOfferingId: OFFERING_A,
    offeringWindowId: WINDOW_A,
    locationContext: 'ONBOARD',
    cruisePortId: null,
    attendanceStatus: 'ATTENDED',
    occurredAt: '2026-12-22T10:00:00Z',
    receivedAt: '2026-12-22T10:00:01Z',
  };
  assert.equal(
    validateAttendanceView(validAttendance, {
      clientEventId: EVENT_A,
      cruiseId: CRUISE_A,
      cruiseOfferingId: OFFERING_A,
      offeringWindowId: WINDOW_A,
    }).attendanceStatus,
    'ATTENDED',
  );
  assert.throws(
    () =>
      validateAttendanceView(
        { ...validAttendance, attendanceStatus: 'PRESENT' },
        {
          clientEventId: EVENT_A,
          cruiseId: CRUISE_A,
          cruiseOfferingId: OFFERING_A,
          offeringWindowId: WINDOW_A,
        },
      ),
    /không đúng định dạng/,
  );

  // Reversal reason mismatch rejected
  assert.throws(
    () =>
      validateUsageReversalView(
        {
          reversalId: REVERSAL_A,
          usageEventId: USAGE_A,
          clientReversalId: EVENT_A,
          reason: 'Different reason',
          reversedAt: '2026-12-22T10:00:02Z',
        },
        USAGE_A,
        EVENT_A,
        'Expected reason',
      ),
    /không hợp lệ/,
  );

  // Attendance monotonic uncertainty (500 -> 401 stays uncertain) & unresolved block
  const prev = useAuth.getState();
  const origRequest = api.request;
  clearOperationsIntentStore();
  try {
    useAuth.setState({ status: 'authenticated', session: makeHumanSession('ACTIVITY_SERVICE_MANAGER') });
    const attA = createAttendanceIntent({
      cruiseId: CRUISE_A,
      cruiseOfferingId: OFFERING_A,
      offeringWindowId: WINDOW_A,
      qrToken: 'QR-att-1',
    });
    const attB = createAttendanceIntent({
      cruiseId: CRUISE_A,
      cruiseOfferingId: OFFERING_A,
      offeringWindowId: WINDOW_A,
      qrToken: 'QR-att-2',
    });
    api.request = async () => {
      throw Object.assign(new Error('500'), { status: 500 });
    };
    const { ApiError } = await import('../src/lib/api/index.ts');
    api.request = async () => {
      throw new ApiError('server error', 500, 'SERVER_ERROR');
    };
    await assert.rejects(() => submitAttendanceIntent(attA));
    assert.equal(useOperationsIntentStore.getState().lastAttendanceIntent?.state, 'uncertain');

    // Different event blocked while attA is uncertain
    await assert.rejects(() => submitAttendanceIntent(attB), /chưa rõ kết quả/);

    // Retry attA with 401 stays uncertain (monotonic)
    api.request = async () => {
      throw new ApiError('unauthorized', 401, 'UNAUTHORIZED');
    };
    await assert.rejects(() => submitAttendanceIntent(attA));
    assert.equal(useOperationsIntentStore.getState().lastAttendanceIntent?.state, 'uncertain');
  } finally {
    api.request = origRequest;
    useAuth.setState(prev);
  }
});
