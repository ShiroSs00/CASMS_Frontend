import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob07.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const secureMem = new Map();
globalThis.__mob07Secure = {
  getItemAsync: async k => secureMem.get(k) ?? null,
  setItemAsync: async (k, v) => { secureMem.set(k, v); },
  deleteItemAsync: async k => { secureMem.delete(k); },
};

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob07Secure;');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/lib/api/api-client') return next(new URL('../src/lib/api/api-client.ts', import.meta.url).href, ctx);
    if (specifier === '@/lib/query-client') return next(new URL('../src/lib/query-client.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-model') return next(new URL('../src/features/auth/session-model.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/workspace-navigation') return next(new URL('../src/features/auth/workspace-navigation.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/pos-clean-core/device-credential-store') {
      return next(new URL('../src/features/pos-clean-core/device-credential-store.ts', import.meta.url).href, ctx);
    }
    if (specifier === '@/features/pos-clean-core/pos-device-api') {
      return next(new URL('../src/features/pos-clean-core/pos-device-api.ts', import.meta.url).href, ctx);
    }
    if (specifier === '@/features/offline-clean-core/transaction-journal') {
      return next(new URL('../src/features/offline-clean-core/transaction-journal.ts', import.meta.url).href, ctx);
    }
    if (specifier === '@/features/offline-clean-core/passenger-offline-cache') {
      return next(new URL('../src/features/offline-clean-core/passenger-offline-cache.ts', import.meta.url).href, ctx);
    }
    return next(specifier, ctx);
  },
});

const { getApiUrl } = await import('../src/lib/api/index.ts');
const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');
const {
  resolveOperationalGuardDecision,
  resolvePassengerGuardDecision,
  resolveUnifiedAuthState,
} = await import('../src/features/auth/passenger-guard-decision.ts');
const { __setVaultKeyStorageForTest } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const {
  __setSqliteDriverForTest,
  createInMemorySqliteDriver,
} = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  listScopedJournalRecords,
} = await import('../src/features/offline-clean-core/transaction-journal.ts');
const {
  __resetCaptureClockHighWaterMarkForTest,
  captureOfflineCheckIn,
  captureOfflineServiceUsage,
} = await import('../src/features/offline-clean-core/offline-capture.ts');
const { buildOfflineOperationalViewModel } = await import('../src/features/offline-clean-core/offline-workspace-viewmodel.ts');
const {
  __resetOfflineLifecycleForTest,
  handleConnectivityRestored,
  startConnectivityMonitor,
  stopConnectivityMonitor,
} = await import('../src/features/offline-clean-core/offline-lifecycle.ts');
const { buildSourceCompletionManifest } = await import('../src/features/offline-clean-core/source-reconciliation.ts');
const {
  loadEncryptedPassengerCache,
  saveEncryptedPassengerCache,
} = await import('../src/features/offline-clean-core/passenger-offline-cache.ts');
const {
  fetchPassengerWithEncryptedCacheWithMeta,
  runInVerifiedPassengerScope,
} = await import('../src/features/passenger-clean-core/passenger-clean-core-hooks.ts');
const { validateTripDetailMatch } = await import('../src/features/passenger-clean-core/passenger-services-model.ts');
const { resolveQrDisplayState } = await import('../src/features/passenger-clean-core/passenger-qr-api.ts');
const { usePosDeviceStore } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const {
  clearDevicePosIntentStore,
  createServiceUsageIntent,
  submitServiceUsageIntent,
} = await import('../src/features/pos-clean-core/pos-device-api.ts');
const { resolveOperationalCapabilities } = await import('../src/features/pos-clean-core/operations-api.ts');
const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');

const CRUISE_ID = '11111111-1111-4111-8111-111111111111';
const SHIP_ID = '22222222-2222-4222-8222-222222222222';
const DEVICE_ID = '33333333-3333-4333-8333-333333333333';
const CRED_ID = '44444444-4444-4444-8444-444444444444';
const OFFERING_ID = '55555555-5555-4555-8555-555555555555';
const PRODUCT_ID = '55555555-5555-4555-8555-555555555559';
const PLACEMENT_ID = '66666666-6666-4666-8666-666666666666';
const AREA_ID = '77777777-7777-4777-8777-777777777777';
const PAX_ID = '88888888-8888-4888-8888-888888888888';
const USER_PAX = '99999999-9999-4999-8999-999999999991';
const USER_PAX_B = '99999999-9999-4999-8999-999999999992';
const USER_OPS = '99999999-9999-4999-8999-999999999993';
const SESSION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SNAPSHOT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const QR_TOKEN = 'QR_MOB07_VALID_TOKEN';

function makeJwt(sub, expSec) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify({ iss: 'casms-be01a', sub, iat: expSec - 900, exp: expSec, version: 1 })).toString('base64url');
  return `${h}.${p}.sig`;
}

function resetEnv() {
  secureMem.clear();
  const kv = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => kv.get(k) ?? null,
    setItemAsync: async (k, v) => { kv.set(k, v); },
    deleteItemAsync: async k => { kv.delete(k); },
  });
  const mem = createInMemorySqliteDriver();
  __setSqliteDriverForTest(mem.driver);
  __resetOfflineLifecycleForTest();
  __resetCaptureClockHighWaterMarkForTest();
  clearDevicePosIntentStore();
  return mem;
}

function makeTestBundle(apiUrl, principalType, principalId, checkinStatus = 'NOT_CHECKED_IN') {
  const now = Date.now();
  return {
    apiUrl,
    principalType,
    principalId,
    session: {
      sessionId: SESSION_ID,
      actorType: principalType,
      cruiseId: CRUISE_ID,
      sessionToken: 'offline_sess_tok_mob07',
      snapshotVersion: 2,
      expiresAt: new Date(now + 7_200_000).toISOString(),
      status: 'ACTIVE',
      snapshotId: SNAPSHOT_ID,
      captureValidFrom: new Date(now - 3_600_000).toISOString(),
      captureValidUntil: new Date(now + 3_600_000).toISOString(),
      uploadValidUntil: new Date(now + 7_200_000).toISOString(),
    },
    snapshot: {
      apiUrl,
      verifiedAtMs: now - 1000,
      metadata: {
        snapshotId: SNAPSHOT_ID,
        snapshotVersion: 2,
        sessionId: SESSION_ID,
        cruiseId: CRUISE_ID,
        shipId: SHIP_ID,
        actorType: principalType,
        deviceId: principalType === 'DEVICE' ? DEVICE_ID : null,
        actorUserId: principalType === 'HUMAN' ? principalId : null,
        posPlacementId: principalType === 'DEVICE' ? PLACEMENT_ID : null,
        issuedAt: new Date(now - 60_000).toISOString(),
        captureValidFrom: new Date(now - 3_600_000).toISOString(),
        captureValidUntil: new Date(now + 3_600_000).toISOString(),
        uploadValidUntil: new Date(now + 7_200_000).toISOString(),
        payloadChecksum: 'b'.repeat(64),
        signatureAlgorithm: 'Ed25519',
        signingKeyId: 'k-mob07',
        serverSignature: 'sig-mob07',
      },
      payload: {
        cruiseId: CRUISE_ID,
        cruiseCode: 'OV-07',
        shipId: SHIP_ID,
        actorType: principalType,
        deviceId: principalType === 'DEVICE' ? DEVICE_ID : null,
        actorUserId: principalType === 'HUMAN' ? principalId : null,
        posPlacementId: principalType === 'DEVICE' ? PLACEMENT_ID : null,
        shipAreaId: AREA_ID,
        departureAt: new Date(now - 3_600_000).toISOString(),
        returnAt: new Date(now + 3_600_000).toISOString(),
        offerings: [
          {
            cruiseOfferingId: OFFERING_ID,
            offeringId: OFFERING_ID,
            offeringName: 'Signature Sunset Lounge',
            description: null,
            locationType: 'ONBOARD',
            shipAreaId: AREA_ID,
            menuId: '55555555-5555-4555-8555-555555555558',
            menuItems: [{ productId: PRODUCT_ID, productName: 'OceVie Mocktail', enabled: true }],
            windows: [],
          },
        ],
        passengers: [
          {
            bookingPassengerId: PAX_ID,
            displayInitials: 'L.M.K.',
            checkinStatus,
            qrTokenHash: bytesToHex(sha256(new TextEncoder().encode(QR_TOKEN))),
            qrIssuedAt: new Date(now - 3_600_000).toISOString(),
            qrExpiresAt: new Date(now + 3_600_000).toISOString(),
            eligibleCruiseOfferingIds: [OFFERING_ID],
          },
        ],
      },
    },
  };
}

test('UI01 & UI02 (R02, R05): offline resume passes real passenger & operational guards, serves encrypted cache with stale metadata, and blocks online mutations', async () => {
  resetEnv();
  const apiUrl = getApiUrl();
  const expSec = Math.floor(Date.now() / 1000) + 900;
  const jwt = makeJwt(USER_PAX, expSec);
  const signedInAt = Date.now() - 5000;

  // Save passenger cache while previously online
  await saveEncryptedPassengerCache({ apiUrl, ownerUserId: USER_PAX }, 'home', { cruiseCode: 'OV-07' });

  // Simulate cold restart offline with stored valid passenger session
  secureMem.set(
    'aurora.auth.v1',
    JSON.stringify({
      backend: apiUrl,
      session: {
        accessToken: jwt,
        expiresAt: expSec * 1000,
        signedInAt,
        user: { id: USER_PAX, username: 'pax_07', role: 'PASSENGER', supplierId: null },
      },
      voyage: null,
    }),
  );

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new TypeError('Offline'); };
    await authActions.restore();
    assert.equal(useAuth.getState().status, 'restore-unavailable');

    const decision = authActions.resumeOfflineWorkspace();
    assert.equal(decision.state, 'OFFLINE_RESUMED_VALID');

    const authState = useAuth.getState();
    assert.equal(resolveUnifiedAuthState(authState), 'OFFLINE_RESUMED_VALID');
    assert.notEqual(authState.status, 'authenticated', 'MUST NOT fake live authenticated status');

    // UI01: Real passenger guard allows offline read workspace!
    const paxGuard = resolvePassengerGuardDecision(authState.status, authState.session, Date.now(), {
      mode: authState.mode,
      offlineResumedSession: authState.offlineResumedSession,
      offlineAuthority: authState.offlineAuthority,
    });
    assert.equal(paxGuard, 'allow-offline');

    // UI02: Offline read succeeds with explicit cache metadata; online mutation is DENIED!
    const scope = { apiUrl, owner: USER_PAX, signedInAt };
    const cachedHome = await runInVerifiedPassengerScope(
      scope,
      s => fetchPassengerWithEncryptedCacheWithMeta(s, 'home', async () => { throw new Error('Should not hit network'); }, { preferCacheOnly: true }),
      { allowOfflineRead: true },
    );
    assert.equal(cachedHome.fromOfflineCache, true);
    assert.ok(typeof cachedHome.cachedAtMs === 'number' && cachedHome.cachedAtMs > 0);
    assert.ok(cachedHome.staleNotice?.includes('ngoại tuyến'));

    await assert.rejects(
      () => runInVerifiedPassengerScope(scope, async () => 'mutated'),
      err => err.code === 'SCOPE_INVALID',
    );
  } finally {
    globalThis.fetch = origFetch;
    await authActions.logout();
  }
});

test('UI03 & UI04 (R02, R03): human offline check-in & POS named offering/menu operate strictly from verified snapshot with journal overlay', async () => {
  resetEnv();
  const apiUrl = getApiUrl();
  const expSec = Math.floor(Date.now() / 1000) + 900;
  const opsJwt = makeJwt(USER_OPS, expSec);

  // Resume OPS manager in OFFLINE_RESUMED_VALID
  secureMem.set(
    'aurora.auth.v1',
    JSON.stringify({
      backend: apiUrl,
      session: {
        accessToken: opsJwt,
        expiresAt: expSec * 1000,
        signedInAt: Date.now() - 2000,
        user: { id: USER_OPS, username: 'ops_07', role: 'OPERATIONS_MANAGER', supplierId: null },
      },
      voyage: null,
    }),
  );
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new TypeError('Offline'); };
    await authActions.restore();
    authActions.resumeOfflineWorkspace();

    const opsGuard = resolveOperationalGuardDecision(
      useAuth.getState(),
      role => resolveOperationalCapabilities(role).canAccessWorkspace,
    );
    assert.equal(opsGuard, 'allow-offline');

    const humanBundle = await persistVerifiedBundle(makeTestBundle(apiUrl, 'HUMAN', USER_OPS, 'NOT_CHECKED_IN'));
    const beforeVm = buildOfflineOperationalViewModel(humanBundle, []);
    assert.equal(beforeVm.passengers[0].displayInitials, 'L.M.K.');
    assert.equal(beforeVm.passengers[0].effectiveCheckinState, 'NOT_CHECKED_IN');

    // Capture offline check-in under OFFLINE_RESUMED_VALID (no live token required!)
    const checkinRec = await captureOfflineCheckIn({
      bundle: humanBundle,
      bookingPassengerId: PAX_ID,
    });
    const afterVm = buildOfflineOperationalViewModel(humanBundle, [checkinRec]);
    assert.equal(afterVm.passengers[0].effectiveCheckinState, 'SAVED_ON_DEVICE');
    assert.equal(afterVm.passengers[0].pendingCheckinLocalTxId, checkinRec.localTxId);

    // UI04: POS device uses named offering & menu item from verified snapshot
    usePosDeviceStore.setState({
      status: 'paired',
      credential: {
        credentialId: CRED_ID,
        deviceId: DEVICE_ID,
        deviceToken: 'pos_tok_07',
        shipId: SHIP_ID,
        cruiseId: CRUISE_ID,
        apiUrl,
        pairedAtMs: Date.now() - 1000,
        expiresAtMs: Date.now() + 3_600_000,
        generation: 1,
      },
      error: null,
    });
    const devBundle = await persistVerifiedBundle(makeTestBundle(apiUrl, 'DEVICE', DEVICE_ID, 'CHECKED_IN'));
    const devVm = buildOfflineOperationalViewModel(devBundle, []);
    assert.equal(devVm.offerings[0].offeringName, 'Signature Sunset Lounge');
    assert.equal(devVm.offerings[0].menuItems[0].productName, 'OceVie Mocktail');

    const usageRec = await captureOfflineServiceUsage({
      bundle: devBundle,
      cruiseOfferingId: devVm.offerings[0].cruiseOfferingId,
      qrToken: QR_TOKEN,
      items: [{ productId: devVm.offerings[0].menuItems[0].productId, quantity: 1 }],
    });
    assert.equal(usageRec.state, 'READY');
  } finally {
    globalThis.fetch = origFetch;
    await authActions.logout();
  }
});

test('UI05 (R04): reconnect revalidates offline-resumed identity via GET /auth/me BEFORE syncing queued human events', async () => {
  resetEnv();
  const apiUrl = getApiUrl();
  const expSec = Math.floor(Date.now() / 1000) + 900;
  const opsJwt = makeJwt(USER_OPS, expSec);
  secureMem.set(
    'aurora.auth.v1',
    JSON.stringify({
      backend: apiUrl,
      session: {
        accessToken: opsJwt,
        expiresAt: expSec * 1000,
        signedInAt: Date.now() - 2000,
        user: { id: USER_OPS, username: 'ops_07', role: 'OPERATIONS_MANAGER', supplierId: null },
      },
      voyage: null,
    }),
  );

  const callOrder = [];
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new TypeError('Offline'); };
    await authActions.restore();
    authActions.resumeOfflineWorkspace();

    const humanBundle = await persistVerifiedBundle(makeTestBundle(apiUrl, 'HUMAN', USER_OPS, 'NOT_CHECKED_IN'));
    await captureOfflineCheckIn({ bundle: humanBundle, bookingPassengerId: PAX_ID });

    // Network restored: GET /auth/me succeeds FIRST, THEN sync-batch dispatches!
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/auth/me')) {
        callOrder.push('auth/me');
        return new Response(
          JSON.stringify({ id: USER_OPS, username: 'ops_07', role: 'OPERATIONS_MANAGER', supplierId: null }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected global fetch: ${url}`);
    };

    await handleConnectivityRestored(async (url, init) => {
      callOrder.push('sync-batch');
      const body = JSON.parse(String(init.body));
      return new Response(
        JSON.stringify({
          sessionId: SESSION_ID,
          total: body.events.length,
          accepted: body.events.length,
          duplicate: 0,
          rejected: 0,
          needsReview: 0,
          results: body.events.map(ev => ({
            clientEventId: ev.clientEventId,
            status: 'ACCEPTED',
            createdId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc9',
            note: null,
            originalOutcome: null,
            reasonCode: null,
          })),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    assert.deepEqual(callOrder, ['auth/me', 'sync-batch']);
    assert.equal(useAuth.getState().status, 'authenticated');
    assert.equal(useAuth.getState().mode, 'live');
  } finally {
    globalThis.fetch = origFetch;
    await authActions.logout();
  }
});

test('UI06, UI07, UI08, UI09, UI10, UI11 & UI12: isolation, forged/modified snapshot rejection, uncertain guard, reconciliation, QR states, and timer cleanup', async () => {
  resetEnv();
  const apiUrl = getApiUrl();

  // UI06: Cross-account cache isolation & cross-trip detail isolation
  await saveEncryptedPassengerCache({ apiUrl, ownerUserId: USER_PAX }, 'home', { owner: 'A' });
  assert.equal(await loadEncryptedPassengerCache({ apiUrl, ownerUserId: USER_PAX_B }, 'home'), null);
  assert.equal(validateTripDetailMatch({ bookingId: CRUISE_ID }, SHIP_ID), null);

  // Pair POS device
  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: CRED_ID,
      deviceId: DEVICE_ID,
      deviceToken: 'pos_tok_07_sec',
      shipId: SHIP_ID,
      cruiseId: CRUISE_ID,
      apiUrl,
      pairedAtMs: Date.now() - 1000,
      expiresAtMs: Date.now() + 3_600_000,
      generation: 1,
    },
    error: null,
  });

  // UI07 (R01): Forged bundle with EMPTY repository MUST fail with 0 journal records!
  const unpersistedBundle = makeTestBundle(apiUrl, 'DEVICE', DEVICE_ID, 'CHECKED_IN');
  await assert.rejects(
    () => captureOfflineServiceUsage({ bundle: unpersistedBundle, cruiseOfferingId: OFFERING_ID, qrToken: QR_TOKEN }),
    err => err.code === 'UNTRUSTED_OFFLINE_BUNDLE',
  );
  assert.equal((await listScopedJournalRecords({ apiUrl, principalType: 'DEVICE', principalId: DEVICE_ID })).length, 0);

  // UI08 (R01): Modified payload with unchanged metadata/checksum MUST fail with PAYLOAD_INTEGRITY_MISMATCH!
  const canonicalBundle = await persistVerifiedBundle(makeTestBundle(apiUrl, 'DEVICE', DEVICE_ID, 'NOT_CHECKED_IN'));
  const tamperedBundle = structuredClone(canonicalBundle);
  tamperedBundle.snapshot.payload.passengers[0].checkinStatus = 'CHECKED_IN'; // Forge check-in!
  await assert.rejects(
    () => captureOfflineServiceUsage({ bundle: tamperedBundle, cruiseOfferingId: OFFERING_ID, qrToken: QR_TOKEN }),
    err => err.code === 'PAYLOAD_INTEGRITY_MISMATCH',
  );
  assert.equal((await listScopedJournalRecords({ apiUrl, principalType: 'DEVICE', principalId: DEVICE_ID })).length, 0);

  // UI09: Online UNCERTAIN usage blocks duplicate online intent and does NOT auto-create offline event
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new TypeError('Network dropped'); };
    const i1 = createServiceUsageIntent({ cruiseId: CRUISE_ID, cruiseOfferingId: OFFERING_ID, qrToken: QR_TOKEN, items: [] });
    await assert.rejects(() => submitServiceUsageIntent(i1));
    const i2 = createServiceUsageIntent({ cruiseId: CRUISE_ID, cruiseOfferingId: OFFERING_ID, qrToken: QR_TOKEN, items: [] });
    await assert.rejects(() => submitServiceUsageIntent(i2), err => err.code === 'UNRESOLVED_TRANSACTION_EXISTS');
    const recs = await listScopedJournalRecords({ apiUrl, principalType: 'DEVICE', principalId: DEVICE_ID });
    assert.equal(recs.filter(r => r.operationKind === 'OFFLINE_SERVICE_USAGE').length, 0);
  } finally {
    globalThis.fetch = origFetch;
  }

  // UI10 (R05): Reconciliation blocks ACK when unresolved UNCERTAIN record exists
  await assert.rejects(
    () => buildSourceCompletionManifest({ bundle: canonicalBundle, cruiseStatus: 'COMPLETED' }),
    err => err.code === 'UNRESOLVED_RECORDS_BLOCKING',
  );

  // UI11: QR expiry / revoked / uncertain states fail closed
  const revokedState = resolveQrDisplayState(
    { qrIssuanceEligible: true, activeCredentialStatus: 'REVOKED', activeCredentialExpiresAt: null, allowedActions: ['ISSUE_QR'] },
    null,
    Date.now(),
  );
  assert.equal(revokedState, 'REVOKED');
  const uncertainState = resolveQrDisplayState(
    { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: new Date(Date.now() + 60_000).toISOString(), allowedActions: [] },
    null,
    Date.now(),
    { uncertain: true },
  );
  assert.equal(uncertainState, 'UNCERTAIN');

  // UI12: Connectivity monitor starts and cleans up cleanly without throwing or leaking timers
  startConnectivityMonitor(60_000, async () => new Response('', { status: 200 }));
  stopConnectivityMonitor();
});
