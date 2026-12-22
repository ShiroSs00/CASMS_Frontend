import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob07clean.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const secureMem = new Map();
globalThis.__mob07CleanSecure = {
  getItemAsync: async k => secureMem.get(k) ?? null,
  setItemAsync: async (k, v) => { secureMem.set(k, v); },
  deleteItemAsync: async k => { secureMem.delete(k); },
};

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob07CleanSecure;');
    }
    if (specifier === 'expo-file-system') {
      return fx("export const documentDirectory = null; export const EncodingType = { Base64: 'base64' };");
    }
    if (specifier.startsWith('@/')) {
      const target = specifier === '@/lib/api' ? 'lib/api/index.ts' : `${specifier.slice(2)}.ts`;
      return next(new URL(`../src/${target}`, import.meta.url).href, ctx);
    }
    return next(specifier, ctx);
  },
});

const { useAuth } = await import('../src/features/auth/session-store.ts');
const { resolvePassengerGuardDecision } = await import('../src/features/auth/passenger-guard-decision.ts');
const { __setVaultKeyStorageForTest } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const {
  __setSqliteDriverForTest,
  createInMemorySqliteDriver,
} = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  __resetCaptureClockHighWaterMarkForTest,
  captureOfflineCheckIn,
  captureOfflineServiceUsage,
} = await import('../src/features/offline-clean-core/offline-capture.ts');
const {
  __setProductionShipMapDiskCacheForTest,
  BoundedShipMapDiskCache,
} = await import('../src/features/offline-clean-core/ship-map-disk-cache.ts');
const {
  clearInMemoryGlbCacheOnly,
  fetchAuthenticatedShipMapAssetBase64,
  getPassengerShipMapWithOfflineCache,
} = await import('../src/features/passenger-clean-core/passenger-ship-map-api.ts');
const { acknowledgeSourceCompletion } = await import('../src/features/offline-clean-core/source-reconciliation.ts');
const { usePosDeviceStore } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const {
  clearDevicePosIntentStore,
  createServiceUsageIntent,
  submitServiceUsageIntent,
} = await import('../src/features/pos-clean-core/pos-device-api.ts');
const {
  checkInCruisePassenger,
  clearOperationsIntentStore,
} = await import('../src/features/pos-clean-core/operations-api.ts');
const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');

const UUID = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function makeJwt(sub, expSec) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify({ iss: 'casms-be01a', sub, iat: expSec - 900, exp: expSec, version: 1 })).toString('base64url');
  return `${h}.${p}.sig`;
}

function makeMinimalValidGlb() {
  const jsonText = JSON.stringify({ asset: { version: '2.0' } });
  const jsonPadded = jsonText.padEnd(Math.ceil(jsonText.length / 4) * 4, ' ');
  const jsonBytes = Buffer.from(jsonPadded, 'utf8');
  const totalLen = 12 + 8 + jsonBytes.length;
  const buf = Buffer.alloc(totalLen);
  buf.writeUInt32LE(0x46546c67, 0);
  buf.writeUInt32LE(2, 4);
  buf.writeUInt32LE(totalLen, 8);
  buf.writeUInt32LE(jsonBytes.length, 12);
  buf.writeUInt32LE(0x4e4f534a, 16);
  jsonBytes.copy(buf, 20);
  return buf;
}

function resetIsolatedStorage() {
  secureMem.clear();
  const kv = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => kv.get(k) ?? null,
    setItemAsync: async (k, v) => { kv.set(k, v); },
    deleteItemAsync: async k => { kv.delete(k); },
  });
  const mem = createInMemorySqliteDriver();
  __setSqliteDriverForTest(mem.driver);
  __resetCaptureClockHighWaterMarkForTest();
  clearDevicePosIntentStore();
  clearOperationsIntentStore();
}

function makeOfflineBundle({ principalType, principalId, cruiseId, shipId, offeringA, offeringB, paxA, paxB, qrToken }) {
  const now = Date.now();
  const sessionId = UUID(principalType === 'DEVICE' ? 501 : 502);
  const snapshotId = UUID(principalType === 'DEVICE' ? 511 : 512);
  const placementId = UUID(601);
  const areaId = UUID(602);
  return {
    apiUrl: BACKEND,
    principalType,
    principalId,
    session: {
      sessionId,
      actorType: principalType,
      cruiseId,
      sessionToken: 'offline_sess_tok_g01',
      snapshotVersion: 2,
      expiresAt: new Date(now + 7_200_000).toISOString(),
      status: 'ACTIVE',
      snapshotId,
      captureValidFrom: new Date(now - 3_600_000).toISOString(),
      captureValidUntil: new Date(now + 3_600_000).toISOString(),
      uploadValidUntil: new Date(now + 7_200_000).toISOString(),
    },
    snapshot: {
      apiUrl: BACKEND,
      verifiedAtMs: now - 1000,
      metadata: {
        snapshotId,
        snapshotVersion: 2,
        sessionId,
        cruiseId,
        shipId,
        actorType: principalType,
        deviceId: principalType === 'DEVICE' ? principalId : null,
        actorUserId: principalType === 'HUMAN' ? principalId : null,
        posPlacementId: principalType === 'DEVICE' ? placementId : null,
        issuedAt: new Date(now - 60_000).toISOString(),
        captureValidFrom: new Date(now - 3_600_000).toISOString(),
        captureValidUntil: new Date(now + 3_600_000).toISOString(),
        uploadValidUntil: new Date(now + 7_200_000).toISOString(),
        payloadChecksum: 'b'.repeat(64),
        signatureAlgorithm: 'Ed25519',
        signingKeyId: 'k-g01',
        serverSignature: 'sig-g01',
      },
      payload: {
        cruiseId,
        cruiseCode: 'OV-G01',
        shipId,
        actorType: principalType,
        deviceId: principalType === 'DEVICE' ? principalId : null,
        actorUserId: principalType === 'HUMAN' ? principalId : null,
        posPlacementId: principalType === 'DEVICE' ? placementId : null,
        shipAreaId: areaId,
        departureAt: new Date(now - 3_600_000).toISOString(),
        returnAt: new Date(now + 3_600_000).toISOString(),
        offerings: [
          {
            cruiseOfferingId: offeringA,
            offeringId: offeringA,
            offeringName: 'Offering A',
            description: null,
            locationType: 'ONBOARD',
            shipAreaId: areaId,
            menuId: UUID(711),
            menuItems: [{ productId: UUID(701), productName: 'Drink A', enabled: true }],
            windows: [],
          },
          {
            cruiseOfferingId: offeringB,
            offeringId: offeringB,
            offeringName: 'Offering B',
            description: null,
            locationType: 'ONBOARD',
            shipAreaId: areaId,
            menuId: UUID(712),
            menuItems: [{ productId: UUID(702), productName: 'Drink B', enabled: true }],
            windows: [],
          },
        ],
        passengers: [
          {
            bookingPassengerId: paxA,
            displayInitials: 'Nguyen A',
            checkinStatus: principalType === 'DEVICE' ? 'CHECKED_IN' : 'NOT_CHECKED_IN',
            qrTokenHash: bytesToHex(sha256(new TextEncoder().encode(qrToken))),
            qrExpiresAt: new Date(now + 3_600_000).toISOString(),
            eligibleCruiseOfferingIds: [offeringA, offeringB],
          },
          {
            bookingPassengerId: paxB,
            displayInitials: 'Tran B',
            checkinStatus: 'NOT_CHECKED_IN',
            qrTokenHash: null,
            qrExpiresAt: null,
            eligibleCruiseOfferingIds: [],
          },
        ],
      },
    },
  };
}

test('G01 (production paths): online UNCERTAIN blocks offline capture AND offline READY blocks online submission using real DEVICE & HUMAN principals', async () => {
  resetIsolatedStorage();
  const now = Date.now();
  const cruiseId = UUID(10);
  const shipId = UUID(11);
  const deviceId = UUID(20);
  const humanId = UUID(21);
  const offeringA = UUID(30);
  const offeringB = UUID(31);
  const paxA = UUID(50);
  const paxB = UUID(51);
  const qrToken = 'QR_G01_REAL_TOKEN';

  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: UUID(22),
      deviceId,
      shipId,
      deviceToken: 'pos-token-g01',
      expiresAt: new Date(now + 3600_000).toISOString(),
      expiresAtMs: now + 3600_000,
      status: 'ACTIVE',
      apiUrl: BACKEND,
      cruiseId,
      pairedAt: now - 10_000,
      generation: 1,
    },
  });

  const devBundle = await persistVerifiedBundle(
    makeOfflineBundle({ principalType: 'DEVICE', principalId: deviceId, cruiseId, shipId, offeringA, offeringB, paxA, paxB, qrToken }),
  );
  const humanBundle = await persistVerifiedBundle(
    makeOfflineBundle({ principalType: 'HUMAN', principalId: humanId, cruiseId, shipId, offeringA, offeringB, paxA, paxB, qrToken }),
  );

  // 1. Online POS service usage network drop -> UNCERTAIN -> offline capture for SAME offeringA MUST block
  const intentA = createServiceUsageIntent({
    cruiseId,
    cruiseOfferingId: offeringA,
    qrToken,
    quantity: 1,
    items: [{ productId: UUID(701), quantity: 1 }],
  });
  await assert.rejects(
    submitServiceUsageIntent(intentA, {
      fetchImpl: async () => { throw new Error('network dropped after send'); },
    }),
  );
  await assert.rejects(
    captureOfflineServiceUsage({
      bundle: devBundle,
      cruiseOfferingId: offeringA,
      qrToken,
      items: [{ productId: UUID(701), quantity: 1 }],
      nowMs: now + 1000,
    }),
    err => err.code === 'UNRESOLVED_TRANSACTION_EXISTS',
  );

  // 2. Offline capture for DIFFERENT offeringB succeeds (READY), then online submission for offeringB MUST block with 0 HTTP calls
  const offlineRecB = await captureOfflineServiceUsage({
    bundle: devBundle,
    cruiseOfferingId: offeringB,
    qrToken,
    items: [{ productId: UUID(702), quantity: 1 }],
    nowMs: now + 2000,
  });
  assert.equal(offlineRecB.state, 'READY');

  let onlineCallsForB = 0;
  const intentB = createServiceUsageIntent({
    cruiseId,
    cruiseOfferingId: offeringB,
    qrToken,
    quantity: 1,
    items: [{ productId: UUID(702), quantity: 1 }],
  });
  await assert.rejects(
    submitServiceUsageIntent(intentB, {
      fetchImpl: async () => {
        onlineCallsForB++;
        return new Response('{}', { status: 200 });
      },
    }),
    err => err.code === 'UNRESOLVED_TRANSACTION_EXISTS',
  );
  assert.equal(onlineCallsForB, 0);

  // 3. Online HUMAN check-in network drop -> UNCERTAIN -> offline check-in for SAME paxA blocks, DIFFERENT paxB succeeds
  useAuth.setState({
    status: 'authenticated',
    mode: 'live',
    session: {
      accessToken: makeJwt(humanId, Math.floor((now + 900_000) / 1000)),
      expiresAt: now + 900_000,
      signedInAt: now - 5_000,
      user: { id: humanId, username: 'ops-g01', role: 'OPERATIONS_MANAGER', roles: ['OPERATIONS_MANAGER'], supplierId: null },
    },
  });
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('network dropped during check-in'); };
  try {
    await assert.rejects(checkInCruisePassenger(cruiseId, paxA));
  } finally {
    globalThis.fetch = origFetch;
  }
  await assert.rejects(
    captureOfflineCheckIn({
      bundle: humanBundle,
      humanRole: 'OPERATIONS_MANAGER',
      bookingPassengerId: paxA,
      nowMs: now + 3000,
    }),
    err => err.code === 'UNRESOLVED_CHECKIN_BLOCKING',
  );
  const offlineCheckinB = await captureOfflineCheckIn({
    bundle: humanBundle,
    humanRole: 'OPERATIONS_MANAGER',
    bookingPassengerId: paxB,
    nowMs: now + 4000,
  });
  assert.equal(offlineCheckinB.state, 'READY');
  useAuth.setState({ status: 'anonymous', mode: 'live', session: null, offlineResumedSession: null, offlineAuthority: null });
});

test('G02: passenger tab layout uses resolvePassengerGuardDecision so OFFLINE_RESUMED_VALID enters tabs cleanly and expired offline fails closed', () => {
  const layoutSource = readFileSync(new URL('../src/app/(passenger)/_layout.tsx', import.meta.url), 'utf8');
  assert.match(layoutSource, /resolvePassengerGuardDecision/);
  assert.match(layoutSource, /decision === 'restore-unavailable'/);

  const now = Date.now();
  const validOfflineSession = {
    accessToken: makeJwt(UUID(1), Math.floor((now + 300_000) / 1000)),
    expiresAt: now + 300_000,
    signedInAt: now - 10_000,
    user: { id: UUID(1), username: 'pax', role: 'PASSENGER', roles: ['PASSENGER'], supplierId: null },
  };
  const validOfflineAuthority = {
    state: 'OFFLINE_RESUMED_VALID',
    apiUrl: BACKEND,
    userId: UUID(1),
    role: 'PASSENGER',
    expiresAtMs: now + 300_000,
    reason: null,
  };
  assert.equal(
    resolvePassengerGuardDecision('restore-unavailable', null, now, {
      mode: 'offline',
      offlineResumedSession: validOfflineSession,
      offlineAuthority: validOfflineAuthority,
    }),
    'allow-offline',
  );
  assert.equal(
    resolvePassengerGuardDecision('restore-unavailable', null, now, {
      mode: 'live',
      offlineResumedSession: validOfflineSession,
      offlineAuthority: null,
    }),
    'restore-unavailable',
  );
  assert.equal(
    resolvePassengerGuardDecision('restore-unavailable', null, now + 600_000, {
      mode: 'offline',
      offlineResumedSession: validOfflineSession,
      offlineAuthority: validOfflineAuthority,
    }),
    'login',
  );
});

test('G03 & G04: OperationsWorkspace removes 8-passenger cap and exposes full offline check-in & direct offline attendance actions', () => {
  const src = readFileSync(new URL('../src/features/pos-clean-core/OperationsWorkspace.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\.slice\(\s*0\s*,\s*8\s*\)/);
  assert.match(src, /filteredOfflinePassengers/);
  assert.match(src, /Check-in ngoại tuyến/);
  assert.match(src, /handleOfflineAttendanceDirect/);
  assert.match(src, /Lưu điểm danh ngoại tuyến/);
});

test('G05 (end-to-end): Ship Explorer persists verified metadata & GLB online, loads both offline with 0 network calls, and rejects wrong account/trip/miss', async () => {
  resetIsolatedStorage();
  clearInMemoryGlbCacheOnly();
  const now = Date.now();
  const userId = UUID(70);
  const otherUserId = UUID(79);
  const bookingId = UUID(71);
  const cruiseId = UUID(72);
  const shipId = UUID(74);
  const modelVersionId = UUID(73);
  const glb = makeMinimalValidGlb();
  const glbB64 = glb.toString('base64');
  const glbHash = bytesToHex(sha256(glb));

  const memFs = new Map();
  const diskCache = new BoundedShipMapDiskCache({
    readBytes: async p => memFs.get(p) ?? null,
    writeBytes: async (p, bytes) => { memFs.set(p, new Uint8Array(bytes)); },
    moveAtomically: async (from, to) => {
      const data = memFs.get(from);
      if (data) { memFs.set(to, data); memFs.delete(from); }
    },
    deleteFile: async p => { memFs.delete(p); },
    listFiles: async prefix =>
      [...memFs.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => ({ path: k, size: v.byteLength, modifiedAtMs: Date.now() })),
  });
  __setProductionShipMapDiskCacheForTest(diskCache);

  const shipMapFixture = {
    bookingId,
    cruiseId,
    shipId,
    shipModelId: UUID(75),
    modelVersionId,
    shipCode: 'OCV-01',
    shipName: 'OceVie Horizon',
    manifestSha256: glbHash,
    assetAvailability: 'AVAILABLE',
    assetSha256: glbHash,
    assetByteLength: glb.byteLength,
    assetEndpointPath: `/api/passenger/me/trips/${bookingId}/ship-map/asset`,
    decks: [],
    cabinMarkers: [],
    onboardServices: [],
    shoreActivities: [],
    cacheMetadata: null,
  };

  // Step 1: Online fetch persists verified ShipMapView metadata + GLB to encrypted/private caches
  useAuth.setState({
    status: 'authenticated',
    mode: 'live',
    session: {
      accessToken: makeJwt(userId, Math.floor((now + 300_000) / 1000)),
      expiresAt: now + 300_000,
      signedInAt: now - 5_000,
      user: { id: userId, username: 'pax70', role: 'PASSENGER', roles: ['PASSENGER'], supplierId: null },
    },
    offlineResumedSession: null,
    offlineAuthority: null,
  });

  const liveRes = await getPassengerShipMapWithOfflineCache({
    bookingId,
    expectedCruiseId: cruiseId,
    fetcher: async () => shipMapFixture,
  });
  assert.equal(liveRes.fromOfflineCache, false);
  assert.equal(liveRes.data.shipCode, 'OCV-01');

  const assetUrl = `${BACKEND}/passenger/me/trips/${bookingId}/ship-map/asset`;
  await diskCache.storeVerifiedAssetAtomically(
    {
      apiUrl: BACKEND,
      ownerUserId: userId,
      shipId: bookingId,
      assetUrl,
      modelVersion: modelVersionId,
      expectedSha256Hex: glbHash,
      expectedByteLength: glb.byteLength,
    },
    new Uint8Array(glb),
  );

  // Step 2: Simulate cold restart into OFFLINE_RESUMED_VALID (clear memory cache, zero network allowed)
  clearInMemoryGlbCacheOnly();
  useAuth.setState({
    status: 'restore-unavailable',
    mode: 'offline',
    session: null,
    offlineAuthority: {
      state: 'OFFLINE_RESUMED_VALID',
      apiUrl: BACKEND,
      userId,
      role: 'PASSENGER',
      expiresAtMs: now + 300_000,
      reason: null,
    },
    offlineResumedSession: {
      accessToken: makeJwt(userId, Math.floor((now + 300_000) / 1000)),
      expiresAt: now + 300_000,
      signedInAt: now - 5_000,
      user: { id: userId, username: 'pax70', role: 'PASSENGER', roles: ['PASSENGER'], supplierId: null },
    },
  });

  let fetchCalls = 0;
  const forbiddenFetch = async () => {
    fetchCalls++;
    throw new Error('Network must not be called offline');
  };

  try {
    const offlineMeta = await getPassengerShipMapWithOfflineCache({
      bookingId,
      expectedCruiseId: cruiseId,
      fetcher: forbiddenFetch,
    });
    assert.equal(offlineMeta.fromOfflineCache, true);
    assert.equal(offlineMeta.data.modelVersionId, modelVersionId);

    const hitB64 = await fetchAuthenticatedShipMapAssetBase64({
      bookingId,
      modelVersionId: offlineMeta.data.modelVersionId,
      expectedAssetSha256: offlineMeta.data.assetSha256,
      expectedByteLength: offlineMeta.data.assetByteLength,
      fetchImpl: forbiddenFetch,
    });
    assert.equal(hitB64, glbB64);
    assert.equal(fetchCalls, 0);

    // Step 3: Wrong trip misses cache and fails closed with OFFLINE_SHIP_MAP_UNAVAILABLE
    await assert.rejects(
      getPassengerShipMapWithOfflineCache({
        bookingId: UUID(98),
        expectedCruiseId: cruiseId,
        fetcher: forbiddenFetch,
      }),
      err => err.code === 'OFFLINE_SHIP_MAP_UNAVAILABLE',
    );

    // Step 4: Different account cannot read userId's cached ship-map metadata or GLB
    useAuth.setState({
      offlineAuthority: {
        state: 'OFFLINE_RESUMED_VALID',
        apiUrl: BACKEND,
        userId: otherUserId,
        role: 'PASSENGER',
        expiresAtMs: now + 300_000,
        reason: null,
      },
      offlineResumedSession: {
        accessToken: makeJwt(otherUserId, Math.floor((now + 300_000) / 1000)),
        expiresAt: now + 300_000,
        signedInAt: now - 5_000,
        user: { id: otherUserId, username: 'pax79', role: 'PASSENGER', roles: ['PASSENGER'], supplierId: null },
      },
    });
    await assert.rejects(
      getPassengerShipMapWithOfflineCache({ bookingId, expectedCruiseId: cruiseId, fetcher: forbiddenFetch }),
      err => err.code === 'OFFLINE_SHIP_MAP_UNAVAILABLE',
    );
    clearInMemoryGlbCacheOnly();
    await assert.rejects(
      fetchAuthenticatedShipMapAssetBase64({
        bookingId,
        modelVersionId,
        expectedAssetSha256: glbHash,
        expectedByteLength: glb.byteLength,
        fetchImpl: forbiddenFetch,
      }),
      err => err.code === 'OFFLINE_SHIP_MODEL_UNAVAILABLE',
    );
    assert.equal(fetchCalls, 0);
  } finally {
    __setProductionShipMapDiskCacheForTest(null);
    clearInMemoryGlbCacheOnly();
    useAuth.setState({ status: 'anonymous', mode: 'live', session: null, offlineResumedSession: null, offlineAuthority: null });
  }
});

test('G06: shared OfflineCacheBanner is integrated across Home, Trip Picker, Itinerary, Services/Activities, Packages, and Ship Explorer', () => {
  const screens = [
    '../src/features/passenger-clean-core/PassengerCleanCoreScreens.tsx',
    '../src/features/passenger-clean-core/PassengerServicesWorkspace.tsx',
    '../src/features/passenger-clean-core/PassengerShipMapWorkspace.tsx',
  ];
  for (const rel of screens) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.match(src, /from '\.\/OfflineCacheBanner'/, `${rel} must import shared OfflineCacheBanner`);
    assert.match(src, /<OfflineCacheBanner/, `${rel} must render OfflineCacheBanner`);
  }
});

test('G07: OperationsWorkspace and PosDeviceWorkspace bind reconciliation to scope+generation, discard late responses, support zero-event confirmation, and reject non-COMPLETED ACK', async () => {
  resetIsolatedStorage();
  const opsSrc = readFileSync(new URL('../src/features/pos-clean-core/OperationsWorkspace.tsx', import.meta.url), 'utf8');
  assert.match(opsSrc, /fetchCruiseSyncStatus/);
  assert.match(opsSrc, /buildReconciliationContextKey/);
  assert.match(opsSrc, /acknowledgeSourceCompletion/);
  assert.match(opsSrc, /syncStatusReqGenRef/);
  assert.match(opsSrc, /ackReqGenRef/);
  assert.match(opsSrc, /zeroEventsConfirmedByOperator/);

  const posSrc = readFileSync(new URL('../src/features/pos-clean-core/PosDeviceWorkspace.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(posSrc, /fetchCruiseSyncStatus/, 'POS device must not call Human-Bearer-only GET /cruises/{id}/sync-status');
  assert.match(posSrc, /buildReconciliationContextKey/);
  assert.match(posSrc, /acknowledgeSourceCompletion/);
  assert.match(posSrc, /ackReqGenRef/);
  assert.match(posSrc, /zeroEventsConfirmedByOperator/);

  await assert.rejects(
    acknowledgeSourceCompletion({
      bundle: makeOfflineBundle({
        principalType: 'HUMAN',
        principalId: UUID(80),
        cruiseId: UUID(81),
        shipId: UUID(82),
        offeringA: UUID(83),
        offeringB: UUID(84),
        paxA: UUID(85),
        paxB: UUID(86),
        qrToken: 'QR',
      }),
      cruiseStatus: 'IN_PROGRESS',
    }),
    err => err.code === 'VOYAGE_NOT_COMPLETED',
  );
});

test('CLEAN-F01/F02 invariant: production source contains zero retired ticket-creation CTAs, X-POS-Session, or NFC imports', () => {
  const root = fileURLToPath(new URL('../src/', import.meta.url));
  const forbidden = /BOOKING_CREATE|\/booking\/quotes|\/booking\/recovery|PassengerNewBookingScreen|react-native-nfc-manager|['"]X-POS-Session['"]|Đặt chuyến mới|Tạo đặt chỗ nháp/;
  function scan(folder) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) scan(file);
      else if (/\.tsx?$/.test(file)) {
        assert.doesNotMatch(readFileSync(file, 'utf8'), forbidden, path.relative(root, file));
      }
    }
  }
  scan(root);
});
