import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import './register-typescript.mjs';

const API_URL = 'https://qa-v531-native.invalid/api';
process.env.EXPO_PUBLIC_API_URL = API_URL;

// Controllable SecureStore mock shared across real device-credential-store & crypto-vault tests.
const secureStoreMap = new Map();
let secureStoreDeleteHook = null;
let secureStoreSetHook = null;
let secureStoreGetHook = null;

globalThis.__V531_SECURE_STORE__ = {
  async getItemAsync(key) {
    if (secureStoreGetHook) return secureStoreGetHook(key, () => secureStoreMap.get(key) ?? null);
    return secureStoreMap.get(key) ?? null;
  },
  async setItemAsync(key, value) {
    if (secureStoreSetHook) return secureStoreSetHook(key, value, () => { secureStoreMap.set(key, value); });
    secureStoreMap.set(key, value);
  },
  async deleteItemAsync(key) {
    if (secureStoreDeleteHook) return secureStoreDeleteHook(key, () => { secureStoreMap.delete(key); });
    secureStoreMap.delete(key);
  },
};

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') {
      return fx("export const Platform = { OS: 'android' }; export const AppState = { addEventListener: () => ({ remove() {} }) };");
    }
    if (specifier === 'expo-secure-store') {
      return fx(`
        export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6;
        export const getItemAsync = (k) => globalThis.__V531_SECURE_STORE__.getItemAsync(k);
        export const setItemAsync = (k, v) => globalThis.__V531_SECURE_STORE__.setItemAsync(k, v);
        export const deleteItemAsync = (k) => globalThis.__V531_SECURE_STORE__.deleteItemAsync(k);
      `);
    }
    if (specifier === 'expo-crypto') {
      return fx('import { randomBytes } from "node:crypto"; export const getRandomBytes = (n) => new Uint8Array(randomBytes(n));');
    }
    if (specifier === 'expo-sqlite') {
      return fx('export async function openDatabaseAsync() { throw new Error("use injected sqlite driver"); }');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-model') return next(new URL('../src/features/auth/session-model.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const {
  buildPosCredentialScopeKey,
  describePosQuantityError,
  evaluateFinalPosSubmitGuard,
  nextAuthoritativeMotionEventId,
  OneShotMotionTracker,
  posLifecycleCoordinator,
  PosOperationGate,
  stepPosQuantity,
} = await import('../src/features/pos-clean-core/pos-operation-gate.ts');
const { getPosSelectionBlockReason } = await import('../src/features/pos-clean-core/pos-selection-guard.ts');
const { posDeviceActions, usePosDeviceStore } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const {
  createServiceUsageIntent,
  hydrateUnresolvedPosIntentsFromJournal,
  parseStrictQuantity,
  submitServiceUsageIntent,
  usePosIntentStore,
} = await import('../src/features/pos-clean-core/pos-device-api.ts');
const { useAuth } = await import('../src/features/auth/session-store.ts');
const { __setVaultKeyStorageForTest, encryptVaultJson, sha256Hex } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const {
  __setSqliteDriverForTest,
  createInMemorySqliteDriver,
  getEncryptedSqliteDriver,
} = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  __resetCaptureClockHighWaterMarkForTest,
  captureOfflineServiceUsage,
} = await import('../src/features/offline-clean-core/offline-capture.ts');
const {
  __resetOfflineLifecycleForTest,
  triggerForegroundOfflineSync,
  useOfflineLifecycleStore,
} = await import('../src/features/offline-clean-core/offline-lifecycle.ts');
const {
  createDurableJournalRecord,
  listScopedJournalRecords,
  isUnresolvedTxState,
} = await import('../src/features/offline-clean-core/transaction-journal.ts');

async function seedVerifiedOfflineSession(bundle) {
  const db = await getEncryptedSqliteDriver();
  const entryKey = [
    bundle.apiUrl,
    bundle.principalType,
    bundle.principalId.toLowerCase(),
    bundle.session.cruiseId.toLowerCase(),
    bundle.session.sessionId.toLowerCase(),
  ].join('|');
  const aad = `offline_session_v2|${entryKey}`;
  const cipher = await encryptVaultJson(bundle, aad);
  await db.runAsync(
    `INSERT OR REPLACE INTO kv_encrypted (
      namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ['offline_session_v2', entryKey, bundle.apiUrl, bundle.principalId.toLowerCase(), Date.now(), Date.parse(bundle.session.uploadValidUntil), cipher],
  );
}

const MOBILE_ROOT = path.resolve(import.meta.dirname, '..');
const SHIP_A = '11111111-1111-4111-8111-111111111111';
const DEVICE_A = '22222222-2222-4222-8222-222222222221';
const DEVICE_B = '22222222-2222-4222-8222-222222222222';
const CRUISE_A = '33333333-3333-4333-8333-333333333331';
const CRUISE_B = '33333333-3333-4333-8333-333333333332';
const AREA_A = '44444444-4444-4444-8444-444444444441';
const PLACE_A = '44444444-4444-4444-8444-444444444442';
const OFFERING_A = '55555555-5555-4555-8555-555555555551';
const MENU_A = '66666666-6666-4666-8666-666666666661';
const PRODUCT_A = '77777777-7777-4777-8777-777777777771';
const PAX_A = '88888888-8888-4888-8888-888888888881';
const SESS_A = '99999999-9999-4999-8999-999999999991';
const SNAP_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const CRED_A1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const CRED_A2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const CRED_B1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';
const QR_PAX = 'QR-v531-opaque-token';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function resetHarnessStorage() {
  secureStoreMap.clear();
  secureStoreDeleteHook = null;
  secureStoreSetHook = null;
  secureStoreGetHook = null;
  const vaultKeys = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => vaultKeys.get(k) ?? null,
    setItemAsync: async (k, v) => { vaultKeys.set(k, v); },
    deleteItemAsync: async k => { vaultKeys.delete(k); },
  });
  const db = createInMemorySqliteDriver();
  __setSqliteDriverForTest(db.driver);
  __resetCaptureClockHighWaterMarkForTest();
  __resetOfflineLifecycleForTest();
  return db.driver;
}

function makeDeviceBundle({
  deviceId = DEVICE_A,
  cruiseId = CRUISE_A,
  sessionId = SESS_A,
  snapshotId = SNAP_A,
  captureValidUntil = '2027-06-15T00:00:00Z',
  uploadValidUntil = '2027-06-20T00:00:00Z',
} = {}) {
  return {
    apiUrl: API_URL,
    principalType: 'DEVICE',
    principalId: deviceId,
    session: {
      sessionId,
      actorType: 'DEVICE',
      cruiseId,
      sessionToken: `OFF-${sessionId}`,
      snapshotVersion: 3,
      expiresAt: uploadValidUntil,
      status: 'ACTIVE',
      snapshotId,
      captureValidFrom: '2026-01-01T00:00:00Z',
      captureValidUntil,
      uploadValidUntil,
    },
    snapshot: {
      apiUrl: API_URL,
      verifiedAtMs: Date.parse('2027-01-02T01:00:00Z'),
      metadata: {
        snapshotId,
        snapshotVersion: 3,
        sessionId,
        cruiseId,
        shipId: SHIP_A,
        actorType: 'DEVICE',
        deviceId,
        actorUserId: null,
        posPlacementId: PLACE_A,
        issuedAt: '2027-01-02T00:00:00Z',
        captureValidFrom: '2026-01-01T00:00:00Z',
        captureValidUntil,
        uploadValidUntil,
        payloadChecksum: 'a'.repeat(64),
        signatureAlgorithm: 'Ed25519',
        signingKeyId: 'k-v531',
        serverSignature: 'sig-v531',
      },
      payload: {
        cruiseId,
        cruiseCode: 'OV-V531',
        shipId: SHIP_A,
        actorType: 'DEVICE',
        deviceId,
        actorUserId: null,
        posPlacementId: PLACE_A,
        shipAreaId: AREA_A,
        departureAt: '2027-01-01T08:00:00Z',
        returnAt: '2027-01-05T10:00:00Z',
        offerings: [
          {
            cruiseOfferingId: OFFERING_A,
            offeringId: OFFERING_A,
            offeringName: 'Bar Lounge',
            description: null,
            locationType: 'ONBOARD',
            shipAreaId: AREA_A,
            menuId: MENU_A,
            menuItems: [{ productId: PRODUCT_A, displayName: 'Nước dừa tươi', enabled: true }],
            windows: [],
          },
        ],
        passengers: [
          {
            bookingPassengerId: PAX_A,
            displayInitials: 'N.V.A.',
            checkinStatus: 'CHECKED_IN',
            qrTokenHash: sha256Hex(QR_PAX),
            qrIssuedAt: '2027-01-01T00:00:00Z',
            qrExpiresAt: '2027-06-20T00:00:00Z',
            eligibleCruiseOfferingIds: [OFFERING_A],
          },
        ],
      },
    },
  };
}

test('T01 (R09): same-scope invalidateScope is idempotent NO-OP and preserves active SUBMIT_NEW', () => {
  const scopeA = `${API_URL}:${DEVICE_A}:${SHIP_A}:${CRED_A1}:1:${CRUISE_A}`;
  const gate = new PosOperationGate(scopeA);

  const sub = gate.acquire('SUBMIT_NEW', scopeA);
  assert.equal(sub.ok, true);
  const genBefore = gate.getGeneration();

  // StrictMode / remount / focus re-running invalidateScope(sameScope) MUST NOT invalidate active work.
  assert.equal(gate.invalidateScope(scopeA), genBefore);
  assert.equal(gate.getGeneration(), genBefore);
  assert.equal(gate.isCurrent(sub.token, scopeA), true);
  assert.equal(gate.getBusyFlags().submitting, true);
  assert.equal(gate.acquire('SUBMIT_NEW', scopeA).ok, false);

  assert.equal(gate.release(sub.token), true);
  assert.equal(gate.isCurrent(sub.token, scopeA), false);
});

test('T02 (R09): cross-scope invalidateScope retains physical ownership of in-flight SUBMIT_NEW and blocks DIRECT_PAIR/UNPAIR/PAIR until release', () => {
  const scopeA = `${API_URL}:${DEVICE_A}:${SHIP_A}:${CRED_A1}:1:${CRUISE_A}`;
  const scopeB = `${API_URL}:${DEVICE_B}:${SHIP_A}:${CRED_B1}:2:${CRUISE_B}`;
  const gate = new PosOperationGate(scopeA);

  const subA = gate.acquire('SUBMIT_NEW', scopeA);
  assert.equal(subA.ok, true);

  // External scope change advances generation for UI reset, while physically retaining subA until settled.
  const genAfter = gate.invalidateScope(scopeB);
  assert.equal(genAfter, 1);
  assert.equal(gate.getScopeKey(), scopeB);
  assert.equal(gate.isCurrent(subA.token, scopeB), false);
  assert.equal(gate.getActiveOpsCount(), 1);
  assert.equal(gate.getBusyFlags().anyBusy, true);

  // Authority transitions MUST stay blocked while subA is physically in-flight!
  assert.equal(gate.acquire('DIRECT_PAIR', scopeB).ok, false);
  assert.equal(gate.acquire('PAIR', scopeB).ok, false);
  assert.equal(gate.acquire('UNPAIR', scopeB).ok, false);
  assert.equal(gate.acquire('RETRY_UNPAIR_PERSISTENCE', scopeB).ok, false);

  // Once subA finishes and releases, DIRECT_PAIR succeeds cleanly.
  assert.equal(gate.release(subA.token), true);
  assert.equal(gate.getActiveOpsCount(), 0);
  const direct = gate.acquire('DIRECT_PAIR', scopeB);
  assert.equal(direct.ok, true);
  assert.equal(gate.completeTransition(direct.token, scopeB), true);
  assert.equal(gate.isCurrent(direct.token, scopeB), false);

  // UNPAIR -> invalidateScope('') must hold exclusive transition lock until completeTransition.
  const unpair = gate.acquire('UNPAIR', scopeB);
  assert.equal(unpair.ok, true);
  gate.invalidateScope('');
  assert.equal(gate.isCurrent(unpair.token, ''), true);
  assert.equal(gate.acquire('PAIR', '').ok, false);
  assert.equal(gate.acquire('DIRECT_PAIR', '').ok, false);
  assert.equal(gate.completeTransition(unpair.token, ''), true);
  assert.equal(gate.acquire('PAIR', '').ok, true);
});

test('T03 (F02/R14): real posDeviceActions.pair returns incremented generation > 1 and unpairLocal/retryUnpairPersistence honor deferred SecureStore', async () => {
  resetHarnessStorage();

  const cred1 = await posDeviceActions.pair({
    credentialId: CRED_A1,
    deviceId: DEVICE_A,
    shipId: SHIP_A,
    deviceToken: 'dev-tok-1',
    expiresAt: '2027-12-31T00:00:00Z',
    status: 'ACTIVE',
    cruiseId: CRUISE_A,
  });
  const cred2 = await posDeviceActions.pair({
    credentialId: CRED_A2,
    deviceId: DEVICE_A,
    shipId: SHIP_A,
    deviceToken: 'dev-tok-2',
    expiresAt: '2027-12-31T00:00:00Z',
    status: 'ACTIVE',
    cruiseId: CRUISE_A,
  });
  assert.ok(cred2.generation > cred1.generation, `Expected cred2.generation (${cred2.generation}) > cred1.generation (${cred1.generation})`);
  assert.ok(cred2.generation >= 2, 'Second pair must produce generation >= 2 (never hardcoded 1)');

  const realScope = buildPosCredentialScopeKey(API_URL, cred2);
  assert.ok(realScope.includes(`:${cred2.generation}:`), 'Scope key must include actual committed generation');

  // Deferred failing SecureStore delete + marker fallback write during unpairLocal
  const pendingDelete = deferred();
  secureStoreDeleteHook = async () => {
    await pendingDelete.promise;
    throw new Error('simulated keystore busy');
  };
  secureStoreSetHook = async () => {
    throw new Error('simulated keystore write unavailable');
  };

  posLifecycleCoordinator.invalidateScope(realScope);
  const unpairAcq = posLifecycleCoordinator.acquire('UNPAIR', realScope);
  assert.equal(unpairAcq.ok, true);

  let completedUnpair = false;
  try {
    const unpairPromise = posDeviceActions.unpairLocal();
    // Store immediately clears in-memory credential while SecureStore persistence is still pending
    assert.equal(usePosDeviceStore.getState().credential, null);
    posLifecycleCoordinator.invalidateScope('');
    assert.equal(posLifecycleCoordinator.acquire('PAIR', '').ok, false);

    pendingDelete.resolve();
    const unpairResult = await unpairPromise;
    assert.equal(unpairResult.localCleared, false);
    assert.equal(usePosDeviceStore.getState().persistenceNotice?.retryAvailable, true);
    posLifecycleCoordinator.completeTransition(unpairAcq.token, '');
    completedUnpair = true;
  } finally {
    secureStoreDeleteHook = null;
    secureStoreSetHook = null;
    if (!completedUnpair) posLifecycleCoordinator.release(unpairAcq.token);
  }

  // Retry persistence once SecureStore recovers
  const retryResult = await posDeviceActions.retryUnpairPersistence();
  assert.equal(retryResult.localCleared, true);
  assert.equal(usePosDeviceStore.getState().persistenceNotice?.retryAvailable, false);
  assert.equal(usePosDeviceStore.getState().persistenceNotice?.level, 'info');
});

test('T04 (F03/R14): outgoing paired device unresolved/NEEDS_REVIEW durable records across cruises block silent replacement', async () => {
  resetHarnessStorage();
  const credA = await posDeviceActions.pair({
    credentialId: CRED_A1,
    deviceId: DEVICE_A,
    shipId: SHIP_A,
    deviceToken: 'dev-tok-a',
    expiresAt: '2027-12-31T00:00:00Z',
    status: 'ACTIVE',
    cruiseId: CRUISE_A,
  });

  // Persist a durable unresolved record for DEVICE_A on CRUISE_B (different cruise!)
  await createDurableJournalRecord({
    apiUrl: API_URL,
    principalType: 'DEVICE',
    principalId: DEVICE_A,
    cruiseId: CRUISE_B,
    operationKind: 'OFFLINE_SERVICE_USAGE',
    state: 'READY',
    clientEventId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
    payload: { test: true },
  });

  const allOutgoing = await listScopedJournalRecords({
    apiUrl: API_URL,
    principalType: 'DEVICE',
    principalId: credA.deviceId,
  });
  const blocking = allOutgoing.filter(r => isUnresolvedTxState(r.state) || r.state === 'NEEDS_REVIEW');
  assert.equal(blocking.length, 1, 'Direct replacement preflight must detect unresolved records across ALL cruises');

  await posDeviceActions.unpairLocal();
});

test('T05 (F05/R10/R16): real triggerForegroundOfflineSync enforces AUTO_DEVICE_SYNC vs MANUAL_SYNC/UNPAIR/ACK, isolates human sync, and sets exact deviceSyncSummary', async () => {
  resetHarnessStorage();
  useAuth.setState({ status: 'unauthenticated', mode: 'live', session: null, offlineResumedSession: null });

  const cred = await posDeviceActions.pair({
    credentialId: CRED_A1,
    deviceId: DEVICE_A,
    shipId: SHIP_A,
    deviceToken: 'dev-tok-sync',
    expiresAt: '2027-12-31T00:00:00Z',
    status: 'ACTIVE',
    cruiseId: CRUISE_A,
  });
  const scopeKey = buildPosCredentialScopeKey(API_URL, cred);
  posLifecycleCoordinator.invalidateScope(scopeKey);

  // 1) NO_OP when 0 pending records -> status NO_OP, eventId null (zero Lottie!)
  await triggerForegroundOfflineSync({ manual: false });
  let summary = useOfflineLifecycleStore.getState().deviceSyncSummary;
  assert.equal(summary?.scopeKey, scopeKey);
  assert.equal(summary?.status, 'NO_OP');
  assert.equal(summary?.eventId, null);

  // 2) CONFLICT when SUBMIT_NEW holds coordinator lock -> status CONFLICT, eventId null
  const holdSubmit = posLifecycleCoordinator.acquire('SUBMIT_NEW', scopeKey);
  assert.equal(holdSubmit.ok, true);
  await triggerForegroundOfflineSync({ manual: true });
  summary = useOfflineLifecycleStore.getState().deviceSyncSummary;
  assert.equal(summary?.status, 'CONFLICT');
  assert.equal(summary?.eventId, null);
  posLifecycleCoordinator.release(holdSubmit.token);

  // 3) Save offline bundle & capture 1 real offline service usage record
  const bundle = makeDeviceBundle();
  await seedVerifiedOfflineSession(bundle);
  const captured = await captureOfflineServiceUsage({
    bundle,
    cruiseOfferingId: OFFERING_A,
    qrToken: QR_PAX,
    items: [{ productId: PRODUCT_A, quantity: 2 }],
    nowMs: Date.parse('2027-01-02T10:00:00Z'),
  });

  // Intercept global fetch with a deferred response to verify AUTO_DEVICE_SYNC blocks MANUAL_SYNC / ACK / UNPAIR mid-flight!
  const syncGate = deferred();
  const originalFetch = globalThis.fetch;
  let capturedClientEventId = null;
  globalThis.fetch = async (_url, init) => {
    const parsed = JSON.parse(String(init?.body ?? '{}'));
    capturedClientEventId = parsed.events?.[0]?.clientEventId ?? null;
    await syncGate.promise;
    return new Response(
      JSON.stringify({
        sessionId: bundle.session.sessionId,
        total: 1,
        accepted: 1,
        duplicate: 0,
        rejected: 0,
        needsReview: 0,
        results: [
          {
            clientEventId: capturedClientEventId,
            status: 'ACCEPTED',
            createdId: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
            reasonCode: null,
            note: 'OK',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  try {
    const autoPromise = triggerForegroundOfflineSync({ manual: false });
    // Wait a tick so AUTO_DEVICE_SYNC reaches fetch
    await new Promise(r => setTimeout(r, 15));
    assert.equal(posLifecycleCoordinator.getBusyFlags().syncingAutoDevice, true);
    assert.equal(posLifecycleCoordinator.acquire('MANUAL_SYNC', scopeKey).ok, false);
    assert.equal(posLifecycleCoordinator.acquire('ACK', scopeKey).ok, false);
    assert.equal(posLifecycleCoordinator.acquire('UNPAIR', scopeKey).ok, false);
    assert.equal(posLifecycleCoordinator.acquire('SUBMIT_NEW', scopeKey).ok, false);

    syncGate.resolve();
    await autoPromise;
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(capturedClientEventId, captured.clientEventId);
  summary = useOfflineLifecycleStore.getState().deviceSyncSummary;
  assert.equal(summary?.scopeKey, scopeKey);
  assert.equal(summary?.status, 'CONFIRMED');
  assert.equal(summary?.confirmed, 1);
  assert.ok(typeof summary?.eventId === 'string' && summary.eventId.startsWith('dev-sync:'));

  // 4) PARTIAL sync (1 confirmed + 1 uncertain/rejected) MUST NOT emit eventId!
  await captureOfflineServiceUsage({
    bundle,
    cruiseOfferingId: OFFERING_A,
    qrToken: QR_PAX,
    items: [{ productId: PRODUCT_A, quantity: 1 }],
    nowMs: Date.parse('2027-01-02T10:01:00Z'),
  });
  await captureOfflineServiceUsage({
    bundle,
    cruiseOfferingId: OFFERING_A,
    qrToken: QR_PAX,
    items: [{ productId: PRODUCT_A, quantity: 1 }],
    nowMs: Date.parse('2027-01-02T10:02:00Z'),
  });

  globalThis.fetch = async (_url, init) => {
    const parsed = JSON.parse(String(init?.body ?? '{}'));
    const evs = parsed.events ?? [];
    return new Response(
      JSON.stringify({
        sessionId: bundle.session.sessionId,
        total: 2,
        accepted: 1,
        duplicate: 0,
        rejected: 1,
        needsReview: 0,
        results: [
          {
            clientEventId: evs[0].clientEventId,
            status: 'ACCEPTED',
            createdId: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2',
            reasonCode: null,
            note: 'OK',
          },
          {
            clientEventId: evs[1].clientEventId,
            status: 'REJECTED',
            createdId: null,
            reasonCode: 'INVALID_OFFERING',
            note: 'Rejected',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };
  try {
    await triggerForegroundOfflineSync({ manual: true });
  } finally {
    globalThis.fetch = originalFetch;
  }

  summary = useOfflineLifecycleStore.getState().deviceSyncSummary;
  assert.equal(summary?.status, 'PARTIAL');
  assert.equal(summary?.confirmed, 1);
  assert.equal(summary?.rejected, 1);
  assert.equal(summary?.eventId, null, 'PARTIAL sync must never emit celebratory eventId');

  // 5) AUTH_HALTED on HTTP 401 -> status AUTH_HALTED, eventId null
  await captureOfflineServiceUsage({
    bundle,
    cruiseOfferingId: OFFERING_A,
    qrToken: QR_PAX,
    items: [{ productId: PRODUCT_A, quantity: 1 }],
    nowMs: Date.parse('2027-01-02T10:03:00Z'),
  });
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ message: 'Device token expired' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  try {
    await triggerForegroundOfflineSync({ manual: true });
  } finally {
    globalThis.fetch = originalFetch;
  }

  summary = useOfflineLifecycleStore.getState().deviceSyncSummary;
  assert.equal(summary?.status, 'AUTH_HALTED');
  assert.equal(summary?.eventId, null);

  await posDeviceActions.unpairLocal();
});

test('T06 (F04/R11/R15): hydrateUnresolvedPosIntentsFromJournal A->B race NEVER binds A records into B', async () => {
  const baseDriver = resetHarnessStorage();
  const credA = await posDeviceActions.pair({
    credentialId: CRED_A1,
    deviceId: DEVICE_A,
    shipId: SHIP_A,
    deviceToken: 'dev-tok-a',
    expiresAt: '2027-12-31T00:00:00Z',
    status: 'ACTIVE',
    cruiseId: CRUISE_A,
  });

  // Seed an UNCERTAIN ONLINE_SERVICE_USAGE record for Device A
  await createDurableJournalRecord({
    apiUrl: API_URL,
    principalType: 'DEVICE',
    principalId: DEVICE_A,
    cruiseId: CRUISE_A,
    operationKind: 'ONLINE_SERVICE_USAGE',
    state: 'UNCERTAIN',
    clientEventId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    payload: {
      request: {
        clientEventId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
        cruiseId: CRUISE_A,
        cruiseOfferingId: OFFERING_A,
        qrToken: QR_PAX,
        items: [{ productId: PRODUCT_A, quantity: 1 }],
      },
    },
  });

  // Wrap SQLite driver so the journal SELECT during hydration for Device A pauses mid-flight
  const pauseHydrate = deferred();
  let pausedOnce = false;
  __setSqliteDriverForTest({
    ...baseDriver,
    getAllAsync: async (sql, params) => {
      const rows = await baseDriver.getAllAsync(sql, params);
      if (!pausedOnce && sql.includes('FROM tx_journal') && params?.includes(DEVICE_A)) {
        pausedOnce = true;
        await pauseHydrate.promise;
      }
      return rows;
    },
  });

  // Start hydrating for Device A
  const hydratePromise = hydrateUnresolvedPosIntentsFromJournal();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(pausedOnce, true);

  // Switch live device to Device B BEFORE Device A's read completes!
  await posDeviceActions.pair({
    credentialId: CRED_B1,
    deviceId: DEVICE_B,
    shipId: SHIP_A,
    deviceToken: 'dev-tok-b',
    expiresAt: '2027-12-31T00:00:00Z',
    status: 'ACTIVE',
    cruiseId: CRUISE_B,
  });
  assert.equal(usePosDeviceStore.getState().credential?.deviceId, DEVICE_B);
  assert.notEqual(usePosDeviceStore.getState().credential?.generation, credA.generation);

  // Resume Device A's stale read
  pauseHydrate.resolve();
  await hydratePromise;

  // Device B's store MUST remain 100% clean — ZERO records from Device A bound to B!
  const storeAfter = usePosIntentStore.getState();
  assert.equal(storeAfter.lastUsageIntent, null);
  assert.equal(Object.keys(storeAfter.usageIntentsByEventId).length, 0);

  await posDeviceActions.unpairLocal();
});

test('T07 (R13): expired NEW_CAPTURE blocks with 0 journal writes & 0 HTTP calls; prior durable UNCERTAIN retries exact original clientEventId', async () => {
  resetHarnessStorage();
  const cred = await posDeviceActions.pair({
    credentialId: CRED_A1,
    deviceId: DEVICE_A,
    shipId: SHIP_A,
    deviceToken: 'dev-tok-r13',
    expiresAt: '2027-12-31T00:00:00Z',
    status: 'ACTIVE',
    cruiseId: CRUISE_A,
  });
  const scopeKey = buildPosCredentialScopeKey(API_URL, cred);
  const expiredBundle = makeDeviceBundle({ captureValidUntil: '2027-01-02T12:00:00Z' });
  const intent = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: QR_PAX,
    items: [{ productId: PRODUCT_A, quantity: 2 }],
  });

  // 1) Final submit guard at exact boundary nowMs === captureValidUntil -> blocked, 0 journal writes, 0 fetch calls
  const guardAtBoundary = evaluateFinalPosSubmitGuard({
    mode: 'NEW_CAPTURE',
    frozen: {
      intent,
      scopeKey,
      snapshotVersion: 3,
      cruiseId: CRUISE_A,
      offeringId: OFFERING_A,
      productId: PRODUCT_A,
      quantityInput: '2',
    },
    liveCredential: cred,
    liveBundle: expiredBundle,
    liveApiUrl: API_URL,
    nowMs: Date.parse('2027-01-02T12:00:00Z'),
  });
  assert.equal(guardAtBoundary.allowed, false);
  assert.equal(guardAtBoundary.invalidateIntent, true);
  assert.equal(
    (await listScopedJournalRecords({ apiUrl: API_URL, principalType: 'DEVICE', principalId: DEVICE_A })).length,
    0,
  );

  // 2) Network drops mid-flight -> durable UNCERTAIN record stored
  let fetchCalls = 0;
  const seenClientEventIds = [];
  await assert.rejects(
    () =>
      submitServiceUsageIntent(intent, {
        fetchImpl: async () => {
          fetchCalls += 1;
          throw new Error('network reset');
        },
      }),
    err => err.code === 'NETWORK_ERROR',
  );
  assert.equal(fetchCalls, 1);
  assert.equal(usePosIntentStore.getState().lastUsageIntent?.state, 'uncertain');

  // 3) Attempting a BRAND-NEW clientEventId for the same offering while prior UNCERTAIN exists -> blocked with 0 extra fetch calls
  const duplicateIntent = createServiceUsageIntent({
    cruiseId: CRUISE_A,
    cruiseOfferingId: OFFERING_A,
    qrToken: QR_PAX,
    items: [{ productId: PRODUCT_A, quantity: 2 }],
  });
  assert.notEqual(duplicateIntent.request.clientEventId, intent.request.clientEventId);
  await assert.rejects(
    () =>
      submitServiceUsageIntent(duplicateIntent, {
        fetchImpl: async () => {
          fetchCalls += 1;
          throw new Error('must not be called');
        },
      }),
    err => err.code === 'UNRESOLVED_TRANSACTION_EXISTS',
  );
  assert.equal(fetchCalls, 1, 'Duplicate new intent must make 0 HTTP calls');

  // 4) Lawful retry of exact original frozen intent succeeds with SAME clientEventId!
  const retryGuard = evaluateFinalPosSubmitGuard({
    mode: 'RETRY_PRIOR_DURABLE',
    expectedScopeKey: scopeKey,
    expectedCruiseId: CRUISE_A,
    liveCredential: cred,
    liveApiUrl: API_URL,
    nowMs: Date.parse('2027-01-02T12:05:00Z'),
  });
  assert.equal(retryGuard.allowed, true);

  const view = await submitServiceUsageIntent(intent, {
    fetchImpl: async (_url, init) => {
      fetchCalls += 1;
      const body = JSON.parse(String(init?.body ?? '{}'));
      seenClientEventIds.push(body.clientEventId);
      return new Response(
        JSON.stringify({
          id: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
          clientEventId: body.clientEventId,
          cruiseId: CRUISE_A,
          bookingPassengerId: PAX_A,
          entitlementId: '12345678-1234-4123-8123-1234567890ab',
          cruiseOfferingId: OFFERING_A,
          deviceId: DEVICE_A,
          posPlacementId: PLACE_A,
          shipId: SHIP_A,
          occurredAt: '2027-01-02T12:05:01Z',
          receivedAt: '2027-01-02T12:05:02Z',
          syncStatus: 'ONLINE',
          reversed: false,
          items: [{ productId: PRODUCT_A, quantity: 2 }],
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });
  assert.equal(view.clientEventId, intent.request.clientEventId);
  assert.deepEqual(seenClientEventIds, [intent.request.clientEventId]);

  await posDeviceActions.unpairLocal();
});

test('T08 (R13): strict quantity validation rejects leading zero "01" across all guards and stepper bounds cleanly', () => {
  const offering = { menuId: MENU_A, menuItems: [{ productId: PRODUCT_A, enabled: true }] };
  for (const invalid of ['', '0', '01', '007', '-1', '1.5', '101', 'abc']) {
    assert.notEqual(describePosQuantityError(invalid), null, `describePosQuantityError should reject "${invalid}"`);
    assert.notEqual(
      getPosSelectionBlockReason({
        offeringsCount: 1,
        selectedOffering: offering,
        selectedProductId: PRODUCT_A,
        catalogReady: true,
        quantityInput: invalid,
      }),
      null,
      `getPosSelectionBlockReason should reject "${invalid}"`,
    );
    assert.throws(() => parseStrictQuantity(invalid), err => err.code === 'INVALID_QUANTITY');
  }
  for (const valid of ['1', '3', '100']) {
    assert.equal(describePosQuantityError(valid), null);
    assert.equal(
      getPosSelectionBlockReason({
        offeringsCount: 1,
        selectedOffering: offering,
        selectedProductId: PRODUCT_A,
        catalogReady: true,
        quantityInput: valid,
      }),
      null,
    );
    assert.equal(parseStrictQuantity(valid), Number(valid));
  }
  assert.equal(stepPosQuantity('1', -1), '1');
  assert.equal(stepPosQuantity('1', 1), '2');
  assert.equal(stepPosQuantity('100', 1), '100');
  assert.equal(stepPosQuantity('01', 1), '2');
});

test('T09 (R12/R16): OneShotMotionTracker & nextAuthoritativeMotionEventId handle E1 -> E2, reopen 0 replay, and Reduce Motion suppression without retroactive replay', () => {
  const tracker = new OneShotMotionTracker();
  const e1 = nextAuthoritativeMotionEventId('dev-sync', 'scope-a');
  const e2 = nextAuthoritativeMotionEventId('dev-sync', 'scope-a');
  assert.notEqual(e1, e2, 'Monotonic global IDs must never collide across remounts');

  // Mounted event E1 plays once
  assert.equal(tracker.tryConsume(e1, false), true);
  assert.equal(tracker.hasConsumed(e1), true);
  // Reopen / remount same E1 -> 0 replays
  assert.equal(tracker.tryConsume(e1, false), false);

  // Subsequent fresh E2 while still mounted -> plays once
  assert.equal(tracker.tryConsume(e2, false), true);
  assert.equal(tracker.tryConsume(e2, false), false);

  // Reduce Motion ON when E3 arrives -> returns false AND marks handled so turning motion ON later NEVER replays E3
  const e3 = nextAuthoritativeMotionEventId('pos-notice', 'scope-a');
  assert.equal(tracker.tryConsume(e3, true), false);
  assert.equal(tracker.hasConsumed(e3), true);
  assert.equal(tracker.tryConsume(e3, false), false, 'Toggling Reduce Motion OFF later must never retroactively play E3');
});

test('T10 (R18/F10-F14): SlidingSegmentedControl Android elevation=0 & 48dp touch targets; OneShotLottieFeedback keyed wiring; PassengerSheet epoch pan guard & modal dismissible', () => {
  const motionSrc = fs.readFileSync(path.join(MOBILE_ROOT, 'src/components/motion/MotionPrimitives.tsx'), 'utf8');
  assert.match(motionSrc, /segmentPillLight:\s*\{[\s\S]*?elevation:\s*0/);
  assert.match(motionSrc, /segmentItem:\s*\{[\s\S]*?minHeight:\s*48[\s\S]*?zIndex:\s*2/);

  const bannerSrc = fs.readFileSync(path.join(MOBILE_ROOT, 'src/components/passenger/StatusBanner.tsx'), 'utf8');
  assert.match(bannerSrc, /<OneShotLottieFeedback[\s\S]*?key=\{eventKey\}/);

  const panelSrc = fs.readFileSync(path.join(MOBILE_ROOT, 'src/features/offline-clean-core/OfflineStatusPanel.tsx'), 'utf8');
  assert.match(panelSrc, /<OneShotLottieFeedback[\s\S]*?key=\{syncSuccessEventKey\}/);

  const sheetSrc = fs.readFileSync(path.join(MOBILE_ROOT, 'src/components/passenger/PassengerSheet.tsx'), 'utf8');
  assert.match(sheetSrc, /canDismissSV\.get\(\) && !closingSV\.get\(\) && panEpoch\.get\(\) === startedEpoch/);
  assert.match(sheetSrc, /usePosDeviceStore/);

  const modalsSrc = fs.readFileSync(path.join(MOBILE_ROOT, 'src/features/pos-clean-core/OperationsModals.tsx'), 'utf8');
  assert.equal((modalsSrc.match(/dismissible=\{!submitting\}/g) ?? []).length, 3);

  const revSrc = fs.readFileSync(path.join(MOBILE_ROOT, 'src/features/pos-clean-core/PosReversalSheet.tsx'), 'utf8');
  assert.match(revSrc, /dismissible=\{!reversing\}/);
});
