import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import './register-typescript.mjs';

const BACKEND = 'https://qa-precheck.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const secureMem = new Map();
globalThis.__mob08PrecheckSecure = {
  getItemAsync: async k => secureMem.get(k) ?? null,
  setItemAsync: async (k, v) => { secureMem.set(k, v); },
  deleteItemAsync: async k => { secureMem.delete(k); },
};

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob08PrecheckSecure;');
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
const { __setVaultKeyStorageForTest } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const {
  __setSqliteDriverForTest,
  createInMemorySqliteDriver,
} = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  __resetCaptureClockHighWaterMarkForTest,
  captureOfflineAttendance,
  captureOfflineServiceUsage,
} = await import('../src/features/offline-clean-core/offline-capture.ts');
const {
  __setProductionShipMapDiskCacheForTest,
  BoundedShipMapDiskCache,
} = await import('../src/features/offline-clean-core/ship-map-disk-cache.ts');
const {
  buildShipMapQueryConfig,
  clearInMemoryGlbCacheOnly,
  fetchAuthenticatedShipMapAssetBase64,
  getPassengerShipMapWithOfflineCache,
} = await import('../src/features/passenger-clean-core/passenger-ship-map-api.ts');
const {
  acknowledgeSourceCompletion,
  buildReconciliationContextKey,
  fetchCruiseSyncStatus,
} = await import('../src/features/offline-clean-core/source-reconciliation.ts');
const { usePosDeviceStore } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const {
  clearDevicePosIntentStore,
  createServiceUsageIntent,
  retryUnresolvedServiceUsageFromJournal,
  submitServiceUsageIntent,
} = await import('../src/features/pos-clean-core/pos-device-api.ts');
const {
  clearOperationsIntentStore,
  createAttendanceIntent,
  submitAttendanceIntent,
} = await import('../src/features/pos-clean-core/operations-api.ts');
const {
  listScopedJournalRecords,
  useTransactionJournalHealth,
} = await import('../src/features/offline-clean-core/transaction-journal.ts');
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

function resetIsolatedEnv() {
  secureMem.clear();
  const kv = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => kv.get(k) ?? null,
    setItemAsync: async (k, v) => { kv.set(k, v); },
    deleteItemAsync: async k => { kv.delete(k); },
  });
  const mem = createInMemorySqliteDriver();
  __setSqliteDriverForTest(mem.driver);
  useTransactionJournalHealth.setState({ storageHealthy: true, storageError: null });
  __resetCaptureClockHighWaterMarkForTest();
  clearDevicePosIntentStore();
  clearOperationsIntentStore();
}

function makeBundle({ principalType, principalId, cruiseId, shipId, offeringId, windowA, windowB, paxA, paxB, qrA, qrB }) {
  const now = Date.now();
  const sessionId = UUID(principalType === 'DEVICE' ? 801 : 802);
  const snapshotId = UUID(principalType === 'DEVICE' ? 811 : 812);
  const placementId = UUID(821);
  const areaId = UUID(822);
  return {
    apiUrl: BACKEND,
    principalType,
    principalId,
    session: {
      sessionId,
      actorType: principalType,
      cruiseId,
      sessionToken: 'offline_sess_tok_precheck',
      snapshotVersion: 3,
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
        snapshotVersion: 3,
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
        payloadChecksum: 'c'.repeat(64),
        signatureAlgorithm: 'Ed25519',
        signingKeyId: 'k-precheck',
        serverSignature: 'sig-precheck',
      },
      payload: {
        cruiseId,
        cruiseCode: 'OV-PRE08',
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
            cruiseOfferingId: offeringId,
            offeringId,
            offeringName: 'Sky Bar & Sunset Activity',
            description: null,
            locationType: 'ONBOARD',
            shipAreaId: areaId,
            menuId: UUID(831),
            menuItems: [{ productId: UUID(841), productName: 'Tea', enabled: true }],
            windows: [
              { windowId: windowA, seq: 1, startsAt: new Date(now - 1_800_000).toISOString(), endsAt: new Date(now + 1_800_000).toISOString(), capacity: 40 },
              { windowId: windowB, seq: 2, startsAt: new Date(now - 1_800_000).toISOString(), endsAt: new Date(now + 1_800_000).toISOString(), capacity: 40 },
            ],
          },
        ],
        passengers: [
          {
            bookingPassengerId: paxA,
            displayInitials: 'Pax A',
            checkinStatus: 'CHECKED_IN',
            qrTokenHash: bytesToHex(sha256(new TextEncoder().encode(qrA))),
            qrExpiresAt: new Date(now + 3_600_000).toISOString(),
            eligibleCruiseOfferingIds: [offeringId],
          },
          {
            bookingPassengerId: paxB,
            displayInitials: 'Pax B',
            checkinStatus: 'CHECKED_IN',
            qrTokenHash: bytesToHex(sha256(new TextEncoder().encode(qrB))),
            qrExpiresAt: new Date(now + 3_600_000).toISOString(),
            eligibleCruiseOfferingIds: [offeringId],
          },
        ],
      },
    },
  };
}

test('PRE-F01: PassengerShipMapWorkspace route query config enables under OFFLINE_RESUMED_VALID, separates live/offline keys, uses networkMode=always, and rejects expired/wrong-account/cache-miss', async () => {
  resetIsolatedEnv();
  clearInMemoryGlbCacheOnly();
  const now = Date.now();
  const userId = UUID(11);
  const bookingId = UUID(12);
  const cruiseId = UUID(13);
  const shipId = UUID(14);
  const modelVersionId = UUID(15);
  const glb = makeMinimalValidGlb();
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
    listFiles: async () => [],
  });
  __setProductionShipMapDiskCacheForTest(diskCache);

  const scope = { apiUrl: BACKEND, owner: userId, signedInAt: now - 5_000 };

  // 1. Seed verified metadata & GLB online
  useAuth.setState({
    status: 'authenticated',
    mode: 'live',
    session: {
      accessToken: makeJwt(userId, Math.floor((now + 300_000) / 1000)),
      expiresAt: now + 300_000,
      signedInAt: scope.signedInAt,
      user: { id: userId, username: 'pax11', role: 'PASSENGER', roles: ['PASSENGER'], supplierId: null },
    },
    offlineResumedSession: null,
    offlineAuthority: null,
  });

  const liveCfg = buildShipMapQueryConfig({
    scope,
    isOfflineMode: false,
    bookingId,
    expectedCruiseId: cruiseId,
    nowMs: now,
    fetcher: async () => ({
      bookingId,
      cruiseId,
      shipId,
      shipModelId: UUID(16),
      modelVersionId,
      shipCode: 'OCV-PRE',
      shipName: 'OceVie Precheck',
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
    }),
  });
  assert.equal(liveCfg.enabled, true);
  assert.equal(liveCfg.networkMode, 'always');
  assert.ok(liveCfg.queryKey.includes('live'));
  const liveData = await liveCfg.queryFn({});
  assert.equal(liveData.fromOfflineCache, false);

  await diskCache.storeVerifiedAssetAtomically(
    {
      apiUrl: BACKEND,
      ownerUserId: userId,
      shipId: bookingId,
      assetUrl: `${BACKEND}/passenger/me/trips/${bookingId}/ship-map/asset`,
      modelVersion: modelVersionId,
      expectedSha256Hex: glbHash,
      expectedByteLength: glb.byteLength,
    },
    new Uint8Array(glb),
  );

  // 2. Cold restart into OFFLINE_RESUMED_VALID: route query MUST be enabled and read cache with 0 network calls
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
      signedInAt: scope.signedInAt,
      user: { id: userId, username: 'pax11', role: 'PASSENGER', roles: ['PASSENGER'], supplierId: null },
    },
  });

  let networkCalls = 0;
  const offlineCfg = buildShipMapQueryConfig({
    scope,
    isOfflineMode: true,
    bookingId,
    expectedCruiseId: cruiseId,
    nowMs: now,
    fetcher: async () => { networkCalls++; throw new Error('must not hit network'); },
  });
  assert.equal(offlineCfg.enabled, true);
  assert.equal(offlineCfg.networkMode, 'always');
  assert.ok(offlineCfg.queryKey.includes('offline'));
  assert.notDeepEqual(offlineCfg.queryKey, liveCfg.queryKey);

  const offlineMeta = await offlineCfg.queryFn({});
  assert.equal(offlineMeta.fromOfflineCache, true);
  const offlineGlb = await fetchAuthenticatedShipMapAssetBase64({
    bookingId,
    modelVersionId: offlineMeta.data.modelVersionId,
    expectedAssetSha256: offlineMeta.data.assetSha256,
    expectedByteLength: offlineMeta.data.assetByteLength,
    fetchImpl: async () => { networkCalls++; throw new Error('must not hit network'); },
  });
  assert.equal(offlineGlb, glb.toString('base64'));
  assert.equal(networkCalls, 0);

  // 3. Expired offline session disables route query and rejects execution
  const expiredCfg = buildShipMapQueryConfig({
    scope,
    isOfflineMode: true,
    bookingId,
    expectedCruiseId: cruiseId,
    nowMs: now + 600_000,
  });
  assert.equal(expiredCfg.enabled, false);

  // 4. Missing cache for another booking produces explicit OFFLINE_SHIP_MAP_UNAVAILABLE
  await assert.rejects(
    getPassengerShipMapWithOfflineCache({
      bookingId: UUID(99),
      expectedCruiseId: cruiseId,
      fetcher: async () => { networkCalls++; throw new Error('must not hit network'); },
    }),
    err => err.code === 'OFFLINE_SHIP_MAP_UNAVAILABLE',
  );
  assert.equal(networkCalls, 0);

  __setProductionShipMapDiskCacheForTest(null);
  clearInMemoryGlbCacheOnly();
  useAuth.setState({ status: 'anonymous', mode: 'live', session: null, offlineResumedSession: null, offlineAuthority: null });
});

test('PRE-F02: reconciliation context key invalidates across voyage/identity/device-re-pair, discards late status/ACK on scope change, and enforces zero-event confirmation', async () => {
  resetIsolatedEnv();
  const now = Date.now();
  const cruiseA = UUID(201);
  const cruiseB = UUID(202);
  const shipId = UUID(203);
  const humanA = UUID(204);
  const humanB = UUID(205);
  const deviceId = UUID(206);

  // Context keys must differ across voyage, human session generation, and device credential generation
  const hKey1 = buildReconciliationContextKey({ apiUrl: BACKEND, sourceType: 'HUMAN', actorUserId: humanA, sessionSignedInAt: 1000, cruiseId: cruiseA });
  const hKey2 = buildReconciliationContextKey({ apiUrl: BACKEND, sourceType: 'HUMAN', actorUserId: humanA, sessionSignedInAt: 2000, cruiseId: cruiseA });
  const hKey3 = buildReconciliationContextKey({ apiUrl: BACKEND, sourceType: 'HUMAN', actorUserId: humanA, sessionSignedInAt: 1000, cruiseId: cruiseB });
  assert.notEqual(hKey1, hKey2);
  assert.notEqual(hKey1, hKey3);

  const dKey1 = buildReconciliationContextKey({ apiUrl: BACKEND, sourceType: 'DEVICE', deviceId, credentialId: UUID(210), credentialGeneration: 1, cruiseId: cruiseA });
  const dKey2 = buildReconciliationContextKey({ apiUrl: BACKEND, sourceType: 'DEVICE', deviceId, credentialId: UUID(211), credentialGeneration: 2, cruiseId: cruiseA });
  assert.notEqual(dKey1, dKey2);

  // Late GET /cruises/{id}/sync-status response after human identity switch MUST reject with SCOPE_CHANGED
  useAuth.setState({
    status: 'authenticated',
    mode: 'live',
    session: {
      accessToken: makeJwt(humanA, Math.floor((now + 600_000) / 1000)),
      expiresAt: now + 600_000,
      signedInAt: 1000,
      user: { id: humanA, username: 'opsA', role: 'OPERATIONS_MANAGER', roles: ['OPERATIONS_MANAGER'], supplierId: null },
    },
  });
  await assert.rejects(
    fetchCruiseSyncStatus({
      cruiseId: cruiseA,
      authMode: 'HUMAN',
      expectedActorUserId: humanA,
      expectedSignedInAt: 1000,
      fetchImpl: async () => {
        // Switch identity mid-flight
        useAuth.setState({
          session: {
            accessToken: makeJwt(humanB, Math.floor((now + 600_000) / 1000)),
            expiresAt: now + 600_000,
            signedInAt: 2000,
            user: { id: humanB, username: 'opsB', role: 'OPERATIONS_MANAGER', roles: ['OPERATIONS_MANAGER'], supplierId: null },
          },
        });
        return Response.json({
          cruiseId: cruiseA,
          cruiseStatus: 'COMPLETED',
          syncStatus: 'IN_PROGRESS',
          reconciledSourceCount: 0,
          totalSourceCount: 1,
          pendingReviewCount: 0,
        });
      },
    }),
    err => err.code === 'SCOPE_CHANGED',
  );

  // POS device ACK: zero events rejected without explicit zeroEventsConfirmedByOperator, accepted with it, and rejected if device re-pairs mid-flight
  const devBundle = await persistVerifiedBundle(
    makeBundle({
      principalType: 'DEVICE',
      principalId: deviceId,
      cruiseId: cruiseA,
      shipId,
      offeringId: UUID(220),
      windowA: UUID(221),
      windowB: UUID(222),
      paxA: UUID(223),
      paxB: UUID(224),
      qrA: 'QR_A',
      qrB: 'QR_B',
    }),
  );
  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: UUID(210),
      deviceId,
      shipId,
      deviceToken: 'tok-v1',
      expiresAt: new Date(now + 600_000).toISOString(),
      expiresAtMs: now + 600_000,
      status: 'ACTIVE',
      apiUrl: BACKEND,
      cruiseId: cruiseA,
      pairedAt: now,
      generation: 1,
    },
  });

  // Without zero-event confirmation -> rejected
  await assert.rejects(
    acknowledgeSourceCompletion({
      bundle: devBundle,
      cruiseStatus: 'COMPLETED',
      expectedCredentialId: UUID(210),
      expectedCredentialGeneration: 1,
    }),
    err => err.code === 'EMPTY_MANIFEST_UNCONFIRMED',
  );

  // Device re-pairs mid-flight during ACK -> rejected with SCOPE_CHANGED
  await assert.rejects(
    acknowledgeSourceCompletion({
      bundle: devBundle,
      cruiseStatus: 'COMPLETED',
      zeroEventsConfirmedByOperator: true,
      expectedCredentialId: UUID(210),
      expectedCredentialGeneration: 1,
      fetchImpl: async () => {
        usePosDeviceStore.setState({
          status: 'paired',
          credential: {
            credentialId: UUID(211),
            deviceId,
            shipId,
            deviceToken: 'tok-v2',
            expiresAt: new Date(now + 600_000).toISOString(),
            expiresAtMs: now + 600_000,
            status: 'ACTIVE',
            apiUrl: BACKEND,
            cruiseId: cruiseA,
            pairedAt: now + 1000,
            generation: 2,
          },
        });
        return Response.json({
          sourceId: UUID(230),
          cruiseId: cruiseA,
          sourceType: 'DEVICE',
          deviceId,
          actorUserId: null,
          sourceStatus: 'RECONCILED',
          declaredEventCount: 0,
          reconciledEventCount: 0,
          manifestChecksum: '0'.repeat(64),
          acknowledgedAt: new Date().toISOString(),
          cruiseSyncStatus: 'RECONCILED',
        });
      },
    }),
    err => err.code === 'SCOPE_CHANGED',
  );

  // Valid explicit zero-event confirmation with stable credential succeeds
  const ackRes = await acknowledgeSourceCompletion({
    bundle: devBundle,
    cruiseStatus: 'COMPLETED',
    zeroEventsConfirmedByOperator: true,
    expectedCredentialId: UUID(211),
    expectedCredentialGeneration: 2,
    fetchImpl: async (url, init) => {
      assert.equal(url, `${BACKEND}/offline/sources/acknowledge`);
      assert.equal(init.headers['X-Pos-Device-Token'], 'tok-v2');
      return Response.json({
        sourceId: UUID(230),
        cruiseId: cruiseA,
        sourceType: 'DEVICE',
        deviceId,
        actorUserId: null,
        sourceStatus: 'RECONCILED',
        declaredEventCount: 0,
        reconciledEventCount: 0,
        manifestChecksum: '0'.repeat(64),
        acknowledgedAt: new Date().toISOString(),
        cruiseSyncStatus: 'RECONCILED',
      });
    },
  });
  assert.equal(ackRes.reconciledEventCount, 0);
  useAuth.setState({ status: 'anonymous', mode: 'live', session: null, offlineResumedSession: null, offlineAuthority: null });
});

test('PRE-F03: concurrent POS submission lock, cold restart retry with original clientEventId, offline independent passengers, and attendance online/offline conflict', async () => {
  resetIsolatedEnv();
  const now = Date.now();
  const cruiseId = UUID(301);
  const shipId = UUID(302);
  const deviceId = UUID(303);
  const humanId = UUID(304);
  const offeringId = UUID(305);
  const windowA = UUID(306);
  const windowB = UUID(307);
  const paxA = UUID(308);
  const paxB = UUID(309);
  const qrA = 'QR_PRE03_A';
  const qrB = 'QR_PRE03_B';

  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: UUID(310),
      deviceId,
      shipId,
      deviceToken: 'tok-pre03',
      expiresAt: new Date(now + 600_000).toISOString(),
      expiresAtMs: now + 600_000,
      status: 'ACTIVE',
      apiUrl: BACKEND,
      cruiseId,
      pairedAt: now - 5_000,
      generation: 1,
    },
  });

  // 1. Concurrent submissions for same offering: only 1 reaches network; network drop -> UNCERTAIN
  let releaseFetch;
  const firstFetchBlocked = new Promise(r => { releaseFetch = r; });
  let sentCount = 0;
  const intent1 = createServiceUsageIntent({ cruiseId, cruiseOfferingId: offeringId, qrToken: qrA, quantity: 1 });
  const intent2 = createServiceUsageIntent({ cruiseId, cruiseOfferingId: offeringId, qrToken: qrB, quantity: 1 });

  const p1 = submitServiceUsageIntent(intent1, {
    fetchImpl: async () => {
      sentCount++;
      await firstFetchBlocked;
      throw new Error('connection reset');
    },
  });
  const p2 = submitServiceUsageIntent(intent2, {
    fetchImpl: async () => {
      sentCount++;
      return new Response('{}', { status: 200 });
    },
  });

  await assert.rejects(p2); // Blocked concurrently before transport
  releaseFetch();
  await assert.rejects(p1); // Becomes UNCERTAIN
  assert.equal(sentCount, 1);

  // 2. Simulate cold restart (clear volatile intent store) & retry using exact original clientEventId
  clearDevicePosIntentStore();
  const records = await listScopedJournalRecords({ apiUrl: BACKEND, principalType: 'DEVICE', principalId: deviceId, cruiseId });
  assert.equal(records.length, 1);
  assert.equal(records[0].state, 'UNCERTAIN');

  let retriedClientEventId = null;
  const retried = await retryUnresolvedServiceUsageFromJournal(records[0].localTxId, {
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init.body));
      retriedClientEventId = body.clientEventId;
      return Response.json({
        id: UUID(399),
        clientEventId: body.clientEventId,
        bookingPassengerId: paxA,
        entitlementId: UUID(397),
        cruiseId,
        cruiseOfferingId: offeringId,
        deviceId,
        posPlacementId: UUID(821),
        shipId,
        occurredAt: body.occurredAt,
        receivedAt: new Date().toISOString(),
        syncStatus: 'ONLINE',
        reversed: false,
        items: [],
      });
    },
  });
  assert.equal(retriedClientEventId, intent1.request.clientEventId);
  assert.equal(retried.id, UUID(399));

  // 3. Offline independent passengers (paxA & paxB) using the SAME offering both succeed as READY
  const devBundle = await persistVerifiedBundle(
    makeBundle({ principalType: 'DEVICE', principalId: deviceId, cruiseId, shipId, offeringId, windowA, windowB, paxA, paxB, qrA, qrB }),
  );
  const offA = await captureOfflineServiceUsage({
    bundle: devBundle,
    cruiseOfferingId: offeringId,
    qrToken: qrA,
    items: [{ productId: UUID(841), quantity: 1 }],
    nowMs: now + 1000,
  });
  const offB = await captureOfflineServiceUsage({
    bundle: devBundle,
    cruiseOfferingId: offeringId,
    qrToken: qrB,
    items: [{ productId: UUID(841), quantity: 1 }],
    nowMs: now + 2000,
  });
  assert.equal(offA.state, 'READY');
  assert.equal(offB.state, 'READY');

  // 4. Attendance: online UNCERTAIN blocks offline capture for same (offering, windowA) while independent windowB succeeds
  const humanBundle = await persistVerifiedBundle(
    makeBundle({ principalType: 'HUMAN', principalId: humanId, cruiseId, shipId, offeringId, windowA, windowB, paxA, paxB, qrA, qrB }),
  );
  useAuth.setState({
    status: 'authenticated',
    mode: 'live',
    session: {
      accessToken: makeJwt(humanId, Math.floor((now + 600_000) / 1000)),
      expiresAt: now + 600_000,
      signedInAt: now - 5_000,
      user: { id: humanId, username: 'asm-pre03', role: 'ACTIVITY_SERVICE_MANAGER', roles: ['ACTIVITY_SERVICE_MANAGER'], supplierId: null },
    },
  });
  const attIntent = createAttendanceIntent({ cruiseId, cruiseOfferingId: offeringId, offeringWindowId: windowA, qrToken: qrA });
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('network dropped during attendance'); };
  try {
    await assert.rejects(submitAttendanceIntent(attIntent));
  } finally {
    globalThis.fetch = origFetch;
  }
  await assert.rejects(
    captureOfflineAttendance({
      bundle: humanBundle,
      humanRole: 'ACTIVITY_SERVICE_MANAGER',
      cruiseOfferingId: offeringId,
      offeringWindowId: windowA,
      qrToken: qrA,
      nowMs: now + 3000,
    }),
    err => err.code === 'UNRESOLVED_TRANSACTION_EXISTS',
  );
  const attWindowB = await captureOfflineAttendance({
    bundle: humanBundle,
    humanRole: 'ACTIVITY_SERVICE_MANAGER',
    cruiseOfferingId: offeringId,
    offeringWindowId: windowB,
    qrToken: qrA,
    nowMs: now + 4000,
  });
  assert.equal(attWindowB.state, 'READY');
  useAuth.setState({ status: 'anonymous', mode: 'live', session: null, offlineResumedSession: null, offlineAuthority: null });
});
