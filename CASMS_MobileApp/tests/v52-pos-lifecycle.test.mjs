import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import './register-typescript.mjs';

const API_URL = 'http://127.0.0.1:8082/api';
process.env.EXPO_PUBLIC_API_URL = API_URL;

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

const {
  buildPosCredentialScopeKey,
  describePosQuantityError,
  evaluateFinalPosSubmitGuard,
  PosOperationGate,
  stepPosQuantity,
} = await import('../src/features/pos-clean-core/pos-operation-gate.ts');
const { motion } = await import('../src/constants/motion.ts');

const MOBILE_ROOT = path.resolve(import.meta.dirname, '..');
const DEVICE_A = '11111111-1111-4111-8111-111111111111';
const DEVICE_B = '22222222-2222-4222-8222-222222222222';
const SHIP_A = '33333333-3333-4333-8333-333333333333';
const CRUISE_A = '44444444-4444-4444-8444-444444444444';
const CRUISE_B = '55555555-5555-4555-8555-555555555555';
const OFFERING_A = '66666666-6666-4666-8666-666666666666';
const MENU_A = '77777777-7777-4777-8777-777777777777';
const PRODUCT_A = '88888888-8888-4888-8888-888888888888';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeCred(overrides = {}) {
  return {
    deviceId: DEVICE_A,
    shipId: SHIP_A,
    cruiseId: CRUISE_A,
    credentialId: 'cred-1',
    generation: 1,
    deviceToken: 'tok-redacted',
    expiresAt: '2027-06-01T00:00:00Z',
    expiresAtMs: Date.parse('2027-06-01T00:00:00Z'),
    ...overrides,
  };
}

function makeBundle(overrides = {}) {
  const captureValidUntil = overrides.captureValidUntil ?? '2027-01-02T12:00:00Z';
  return {
    apiUrl: overrides.apiUrl ?? API_URL,
    principalType: 'DEVICE',
    principalId: overrides.deviceId ?? DEVICE_A,
    session: {
      offlineSessionId: 'sess-1',
      deviceId: overrides.deviceId ?? DEVICE_A,
      shipId: overrides.shipId ?? SHIP_A,
      cruiseId: overrides.cruiseId ?? CRUISE_A,
      snapshotVersion: overrides.snapshotVersion ?? 8,
      captureValidUntil,
      uploadValidUntil: '2027-01-03T12:00:00Z',
    },
    snapshot: {
      verifiedAtMs: Date.parse('2027-01-02T09:00:00Z'),
      payload: {
        shipId: overrides.shipId ?? SHIP_A,
        cruiseId: overrides.cruiseId ?? CRUISE_A,
        cruiseCode: 'OV-QA-LIVE',
        offerings: overrides.offerings ?? [
          {
            cruiseOfferingId: OFFERING_A,
            offeringName: 'Sky Bar & Lounge',
            menuId: MENU_A,
            menuItems: [
              { productId: PRODUCT_A, displayName: 'OceVie Sunset Mojito', enabled: true },
            ],
          },
        ],
      },
    },
  };
}

test('V5.2 R06: UNPAIR waiting on deferred journal read blocks concurrent prepare/submit/offline/reverse/ack/unpair synchronously', async () => {
  const cred = makeCred();
  const scope = buildPosCredentialScopeKey(API_URL, cred);
  const gate = new PosOperationGate(scope);
  const journalGate = deferred();

  let unpairCompleted = false;
  const unpairPromise = (async () => {
    const acq = gate.acquire('UNPAIR', scope);
    assert.equal(acq.ok, true);
    try {
      await journalGate.promise;
      unpairCompleted = true;
    } finally {
      gate.release(acq.token);
    }
  })();

  // Synchronously while UNPAIR is awaiting journal read (before any React rerender):
  assert.equal(gate.getBusyFlags().unpairing, true);
  assert.equal(gate.acquire('PREPARE', scope).ok, false);
  assert.equal(gate.acquire('SUBMIT_NEW', scope).ok, false);
  assert.equal(gate.acquire('RETRY_UNCERTAIN', scope).ok, false);
  assert.equal(gate.acquire('OFFLINE_CAPTURE', scope).ok, false);
  assert.equal(gate.acquire('REVERSE', scope).ok, false);
  assert.equal(gate.acquire('ACK', scope).ok, false);
  assert.equal(gate.acquire('UNPAIR', scope).ok, false);

  journalGate.resolve();
  await unpairPromise;
  assert.equal(unpairCompleted, true);
  assert.equal(gate.getBusyFlags().anyBusy, false);
});

test('V5.2 R06: active mutation blocks UNPAIR and rapid double-taps before rerender', () => {
  const scope = buildPosCredentialScopeKey(API_URL, makeCred());
  const gate = new PosOperationGate(scope);

  const submit1 = gate.acquire('SUBMIT_NEW', scope);
  assert.equal(submit1.ok, true);
  assert.equal(gate.acquire('SUBMIT_NEW', scope).ok, false);
  assert.equal(gate.acquire('OFFLINE_CAPTURE', scope).ok, false);
  assert.equal(gate.acquire('ACK', scope).ok, false);
  assert.equal(gate.acquire('UNPAIR', scope).ok, false);
  // Read-only PREPARE is not deadlocked by a write, only by another PREPARE or UNPAIR:
  const prep1 = gate.acquire('PREPARE', scope);
  assert.equal(prep1.ok, true);
  assert.equal(gate.acquire('PREPARE', scope).ok, false);

  gate.release(submit1.token);
  assert.equal(gate.acquire('UNPAIR', scope).ok, false); // still blocked by PREPARE
  gate.release(prep1.token);
  assert.equal(gate.acquire('UNPAIR', scope).ok, true);
});

test('V5.2 R08: scope change resets busy state immediately and deferred old completion never corrupts new scope', async () => {
  const scopeA = buildPosCredentialScopeKey(API_URL, makeCred({ deviceId: DEVICE_A, generation: 1 }));
  const scopeB = buildPosCredentialScopeKey(API_URL, makeCred({ deviceId: DEVICE_B, generation: 2 }));
  const gate = new PosOperationGate(scopeA);

  const oldDeferred = deferred();
  let oldMutatedNewState = false;

  const oldPromise = (async () => {
    const acq = gate.acquire('SUBMIT_NEW', scopeA);
    assert.equal(acq.ok, true);
    try {
      await oldDeferred.promise;
      if (gate.isCurrent(acq.token, scopeB)) {
        oldMutatedNewState = true;
      }
    } finally {
      gate.release(acq.token);
    }
  })();

  assert.equal(gate.getBusyFlags().submitting, true);

  // Switch scope while oldPromise is still in-flight:
  gate.invalidateScope(scopeB);
  // New scope's own submitting spinner is immediately reset, while physical ownership (`anyBusy`)
  // remains true until oldPromise settles so authority transitions cannot race it (V5.3.1 F01/R09):
  assert.equal(gate.getBusyFlags().submitting, false);
  assert.equal(gate.getBusyFlags().anyBusy, true);
  assert.equal(gate.acquire('DIRECT_PAIR', scopeB).ok, false);

  // Now resolve the old deferred promise from scopeA:
  oldDeferred.resolve();
  await oldPromise;

  // Stale completion must NOT mutate state and releases physical ownership cleanly:
  assert.equal(oldMutatedNewState, false);
  assert.equal(gate.getBusyFlags().anyBusy, false);

  // Now scopeB can start a fresh operation cleanly:
  const newOp = gate.acquire('SUBMIT_NEW', scopeB);
  assert.equal(newOp.ok, true);
  assert.equal(gate.getBusyFlags().submitting, true);

  gate.release(newOp.token);
  assert.equal(gate.getBusyFlags().anyBusy, false);
});

test('V5.2 R07: final commit guard blocks NEW_CAPTURE at exact expiry boundary or scope/version change, allows valid before boundary', () => {
  const cred = makeCred();
  const scope = buildPosCredentialScopeKey(API_URL, cred);
  const expiryIso = '2027-01-02T12:00:00Z';
  const expiryMs = Date.parse(expiryIso);
  const bundle = makeBundle({ captureValidUntil: expiryIso, snapshotVersion: 8 });

  const frozen = {
    intent: {
      request: {
        clientEventId: 'evt-new-1',
        cruiseId: CRUISE_A,
        cruiseOfferingId: OFFERING_A,
        qrToken: 'opaque-qr-1',
        items: [{ productId: PRODUCT_A, quantity: 2 }],
      },
    },
    scopeKey: scope,
    snapshotVersion: 8,
    cruiseId: CRUISE_A,
    offeringId: OFFERING_A,
    productId: PRODUCT_A,
    quantityInput: '2',
  };

  // Valid strictly before expiry:
  const before = evaluateFinalPosSubmitGuard({
    mode: 'NEW_CAPTURE',
    frozen,
    liveCredential: cred,
    liveBundle: bundle,
    liveApiUrl: API_URL,
    nowMs: expiryMs - 1,
  });
  assert.equal(before.allowed, true);

  // Exact expiry boundary (nowMs === captureValidUntil) MUST block and invalidate intent:
  const atExpiry = evaluateFinalPosSubmitGuard({
    mode: 'NEW_CAPTURE',
    frozen,
    liveCredential: cred,
    liveBundle: bundle,
    liveApiUrl: API_URL,
    nowMs: expiryMs,
  });
  assert.equal(atExpiry.allowed, false);
  if (!atExpiry.allowed) assert.equal(atExpiry.invalidateIntent, true);

  // Snapshot version changed between freeze and commit MUST block:
  const versionChanged = evaluateFinalPosSubmitGuard({
    mode: 'NEW_CAPTURE',
    frozen,
    liveCredential: cred,
    liveBundle: makeBundle({ captureValidUntil: expiryIso, snapshotVersion: 9 }),
    liveApiUrl: API_URL,
    nowMs: expiryMs - 10_000,
  });
  assert.equal(versionChanged.allowed, false);
  if (!versionChanged.allowed) assert.equal(versionChanged.invalidateIntent, true);

  // Scope changed between freeze and commit MUST block:
  const scopeChanged = evaluateFinalPosSubmitGuard({
    mode: 'NEW_CAPTURE',
    frozen,
    liveCredential: makeCred({ cruiseId: CRUISE_B }),
    liveBundle: bundle,
    liveApiUrl: API_URL,
    nowMs: expiryMs - 10_000,
  });
  assert.equal(scopeChanged.allowed, false);
  if (!scopeChanged.allowed) assert.equal(scopeChanged.invalidateIntent, true);
});

test('V5.2 R07: RETRY_PRIOR_DURABLE allows same-scope idempotent retry even after catalog expiry, blocks cross-scope', () => {
  const cred = makeCred();
  const scope = buildPosCredentialScopeKey(API_URL, cred);
  const afterCatalogExpiryMs = Date.parse('2027-01-05T00:00:00Z'); // well after catalog expiry, before cred expiry

  const sameScopeRetry = evaluateFinalPosSubmitGuard({
    mode: 'RETRY_PRIOR_DURABLE',
    expectedScopeKey: scope,
    expectedCruiseId: CRUISE_A,
    liveCredential: cred,
    liveApiUrl: API_URL,
    nowMs: afterCatalogExpiryMs,
  });
  assert.equal(sameScopeRetry.allowed, true);

  const crossScopeRetry = evaluateFinalPosSubmitGuard({
    mode: 'RETRY_PRIOR_DURABLE',
    expectedScopeKey: scope,
    expectedCruiseId: CRUISE_A,
    liveCredential: makeCred({ cruiseId: CRUISE_B }),
    liveApiUrl: API_URL,
    nowMs: afterCatalogExpiryMs,
  });
  assert.equal(crossScopeRetry.allowed, false);
});

test('V5.2 U14: quantity stepper enforces strict 1..100 without silent clamping on raw invalid text', () => {
  assert.equal(describePosQuantityError('1'), null);
  assert.equal(describePosQuantityError('100'), null);
  assert.ok(describePosQuantityError('0'));
  assert.ok(describePosQuantityError('101'));
  assert.ok(describePosQuantityError('1.5'));
  assert.ok(describePosQuantityError(''));
  assert.ok(describePosQuantityError('abc'));

  assert.equal(stepPosQuantity('1', -1), '1');
  assert.equal(stepPosQuantity('1', 1), '2');
  assert.equal(stepPosQuantity('99', 1), '100');
  assert.equal(stepPosQuantity('100', 1), '100');
  assert.equal(stepPosQuantity('5', -1), '4');
});

test('V5.2 BUG-V51-02 & Signature Motion assets: Home title is Chuyến đi, motion bounds valid, original OceVie Lottie valid', () => {
  const homeSrc = fs.readFileSync(
    path.join(MOBILE_ROOT, 'src/features/passenger-clean-core/PassengerCleanCoreScreens.tsx'),
    'utf8',
  );
  assert.equal(homeSrc.includes('<PassengerScaffold title="Chuyến đi">'), true);
  assert.equal(homeSrc.includes('<PassengerScaffold title="Trang chủ">'), false);

  // Motion M01-M09 bounds
  assert.ok(motion.horizonReveal >= 240 && motion.horizonReveal <= 340);
  assert.ok(motion.tab >= 180 && motion.tab <= 240);
  assert.ok(motion.pressIn >= 90 && motion.pressIn <= 150);
  assert.ok(motion.sheetIn >= 220 && motion.sheetIn <= 300);
  assert.ok(motion.imageFade >= 160 && motion.imageFade <= 220);
  assert.ok(motion.confirmedLottie >= 350 && motion.confirmedLottie <= 600);

  // Original OceVie Lottie JSON structure
  const lottieRaw = fs.readFileSync(
    path.join(MOBILE_ROOT, 'src/assets/lottie/ocevie-horizon-check.json'),
    'utf8',
  );
  const parsed = JSON.parse(lottieRaw);
  assert.equal(parsed.nm, 'OceVieHorizonCheck');
  const layerNames = parsed.layers.map(l => l.nm);
  assert.deepEqual(layerNames, ['CompassHorizonRing', 'GoldHorizonWave', 'CompassCheckMark']);
});
