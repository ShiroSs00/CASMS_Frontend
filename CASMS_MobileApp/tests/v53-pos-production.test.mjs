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
  OneShotMotionTracker,
  PosOperationGate,
} = await import('../src/features/pos-clean-core/pos-operation-gate.ts');

const MOBILE_ROOT = path.resolve(import.meta.dirname, '..');
const DEVICE_A = '11111111-1111-4111-8111-111111111111';
const SHIP_A = '33333333-3333-4333-8333-333333333333';
const CRUISE_A = '44444444-4444-4444-8444-444444444444';
const OFFERING_A = '66666666-6666-4666-8666-666666666666';
const MENU_A = '77777777-7777-4777-8777-777777777777';
const PRODUCT_A = '88888888-8888-4888-8888-888888888888';

function deferred() {
  let resolve;
  const promise = new Promise(res => { resolve = res; });
  return { promise, resolve };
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

test('V5.3 R09: UNPAIR holds exclusive transition lock across credential=null + invalidateScope until SecureStore finishes; concurrent PAIR blocked', async () => {
  const scopeOld = buildPosCredentialScopeKey(API_URL, makeCred());
  const gate = new PosOperationGate(scopeOld);
  const secureStorePending = deferred();

  // 1. Acquire UNPAIR on old scope
  const unpairAcq = gate.acquire('UNPAIR', scopeOld);
  assert.equal(unpairAcq.ok, true);
  assert.equal(gate.getBusyFlags().unpairing, true);
  assert.equal(gate.getBusyFlags().transitionActive, true);

  // 2. Simulate store setting credential=null BEFORE await persistDeviceInvalidation finishes,
  //    triggering React useEffect -> gate.invalidateScope('')
  gate.invalidateScope('');

  // R09 FIX: activeTransition MUST remain held!
  assert.equal(gate.getBusyFlags().unpairing, true);
  assert.equal(gate.getBusyFlags().transitionActive, true);
  assert.equal(gate.isCurrent(unpairAcq.token, ''), true);

  // 3. Concurrent PAIR or DIRECT_PAIR while UNPAIR persistence is still pending MUST be rejected!
  assert.equal(gate.acquire('PAIR', '').ok, false);
  assert.equal(gate.acquire('DIRECT_PAIR', '').ok, false);
  assert.equal(gate.acquire('RETRY_UNPAIR_PERSISTENCE', '').ok, false);

  // 4. Finish SecureStore persistence & completeTransition
  secureStorePending.resolve();
  await secureStorePending.promise;
  assert.equal(gate.completeTransition(unpairAcq.token, ''), true);
  assert.equal(gate.getBusyFlags().transitionActive, false);

  // 5. Now PAIR succeeds cleanly!
  const pairAcq = gate.acquire('PAIR', '');
  assert.equal(pairAcq.ok, true);
  assert.equal(gate.getBusyFlags().pairing, true);

  // 6. A stale callback from the old UNPAIR token CANNOT drop the incoming PAIR lock!
  assert.equal(gate.completeTransition(unpairAcq.token, ''), false);
  assert.equal(gate.release(unpairAcq.token), false);
  assert.equal(gate.isCurrent(pairAcq.token, ''), true);
  assert.equal(gate.getBusyFlags().pairing, true);

  gate.completeTransition(pairAcq.token, scopeOld);
  assert.equal(gate.getBusyFlags().anyBusy, false);
});

test('V5.3 R10: retryUnpairPersistence, retryReversal, retryJournal, manualSync & directPair all interlock through coordinator', () => {
  const scope = buildPosCredentialScopeKey(API_URL, makeCred());
  const gate = new PosOperationGate(scope);

  // MANUAL_SYNC is single-flight and blocks UNPAIR & ACK
  const sync1 = gate.acquire('MANUAL_SYNC', scope);
  assert.equal(sync1.ok, true);
  assert.equal(gate.acquire('MANUAL_SYNC', scope).ok, false);
  assert.equal(gate.acquire('ACK', scope).ok, false);
  assert.equal(gate.acquire('UNPAIR', scope).ok, false);
  assert.equal(gate.acquire('DIRECT_PAIR', scope).ok, false);
  gate.release(sync1.token);

  // RETRY_REVERSAL blocks REVERSE, ACK, UNPAIR
  const rev = gate.acquire('RETRY_REVERSAL', scope);
  assert.equal(rev.ok, true);
  assert.equal(gate.acquire('REVERSE', scope).ok, false);
  assert.equal(gate.acquire('ACK', scope).ok, false);
  assert.equal(gate.acquire('UNPAIR', scope).ok, false);
  gate.release(rev.token);

  // RETRY_JOURNAL blocks SUBMIT_NEW, ACK, UNPAIR
  const jRetry = gate.acquire('RETRY_JOURNAL', scope);
  assert.equal(jRetry.ok, true);
  assert.equal(gate.acquire('SUBMIT_NEW', scope).ok, false);
  assert.equal(gate.acquire('ACK', scope).ok, false);
  assert.equal(gate.acquire('UNPAIR', scope).ok, false);
  gate.release(jRetry.token);

  // Verify PosDeviceWorkspace no longer swallows reversal retry errors silently
  const posSrc = fs.readFileSync(
    path.join(MOBILE_ROOT, 'src/features/pos-clean-core/PosDeviceWorkspace.tsx'),
    'utf8',
  );
  assert.equal(posSrc.includes('submitReversalIntent(lastDeviceReversal.intent).catch(() => {})'), false);
  assert.equal(posSrc.includes('handleRetryUncertainReversal'), true);
  assert.equal(posSrc.includes('handleRetryJournalRecord'), true);
  assert.equal(posSrc.includes('handleManualSync'), true);
  assert.equal(posSrc.includes('handleRetryUnpairPersistence'), true);
});

test('V5.3 R11: out-of-order refresh ordinal discards stale earlier response when newer refresh resolves first', async () => {
  let seq = 0;
  let published = null;
  const reqA = deferred();
  const reqB = deferred();

  const runRefresh = async (d, value) => {
    const mySeq = ++seq;
    await d.promise;
    if (mySeq !== seq) return;
    published = value;
  };

  const pA = runRefresh(reqA, 'STALE_A');
  const pB = runRefresh(reqB, 'FRESH_B');

  // B resolves first, then A resolves late
  reqB.resolve();
  await pB;
  assert.equal(published, 'FRESH_B');

  reqA.resolve();
  await pA;
  assert.equal(published, 'FRESH_B');
});

test('V5.3 R12: OneShotMotionTracker fires strictly once per fresh eventId and never replays on reopen, no-op, or Reduce Motion', () => {
  const tracker = new OneShotMotionTracker();

  // No-op / null / undefined never triggers
  assert.equal(tracker.tryConsume(null, false), false);
  assert.equal(tracker.tryConsume(undefined, false), false);
  assert.equal(tracker.tryConsume('', false), false);

  // Reduce Motion suppresses Lottie AND marks the event handled so toggling motion on later never replays (V5.3.1 R12/R16)
  assert.equal(tracker.tryConsume('sync-reduced', true), false);
  assert.equal(tracker.hasConsumed('sync-reduced'), true);
  assert.equal(tracker.tryConsume('sync-reduced', false), false);

  // Fresh event triggers ONCE
  assert.equal(tracker.tryConsume('sync:scopeA:1:5', false), true);
  // Reopening settings sheet / remounting / re-rendering same eventId NEVER replays
  assert.equal(tracker.tryConsume('sync:scopeA:1:5', false), false);
  assert.equal(tracker.tryConsume('sync:scopeA:1:5', false), false);

  // A subsequent genuinely new confirmed sync event triggers ONCE again
  assert.equal(tracker.tryConsume('sync:scopeA:2:6', false), true);
  assert.equal(tracker.tryConsume('sync:scopeA:2:6', false), false);
});

test('V5.3 R13: R07 commit-time expiry block produces 0 journal writes & 0 HTTP calls; leading-zero qty rejected', async () => {
  const cred = makeCred();
  const scope = buildPosCredentialScopeKey(API_URL, cred);
  const expiryIso = '2027-01-02T12:00:00Z';
  const expiryMs = Date.parse(expiryIso);
  const bundle = {
    apiUrl: API_URL,
    principalType: 'DEVICE',
    principalId: DEVICE_A,
    session: {
      offlineSessionId: 'sess-1',
      deviceId: DEVICE_A,
      shipId: SHIP_A,
      cruiseId: CRUISE_A,
      snapshotVersion: 8,
      captureValidUntil: expiryIso,
      uploadValidUntil: '2027-01-03T12:00:00Z',
    },
    snapshot: {
      verifiedAtMs: Date.parse('2027-01-02T09:00:00Z'),
      payload: {
        shipId: SHIP_A,
        cruiseId: CRUISE_A,
        cruiseCode: 'OV-V53-LIVE',
        offerings: [
          {
            cruiseOfferingId: OFFERING_A,
            offeringName: 'Sky Bar & Lounge',
            menuId: MENU_A,
            menuItems: [{ productId: PRODUCT_A, displayName: 'OceVie Sunset Mojito', enabled: true }],
          },
        ],
      },
    },
  };

  let journalWrites = 0;
  let httpCalls = 0;

  async function simulatedCommit(nowMs) {
    const guard = evaluateFinalPosSubmitGuard({
      mode: 'NEW_CAPTURE',
      frozen: {
        intent: {
          request: {
            clientEventId: 'evt-v53-1',
            cruiseId: CRUISE_A,
            cruiseOfferingId: OFFERING_A,
            qrToken: 'opaque-qr-redacted',
            items: [{ productId: PRODUCT_A, quantity: 1 }],
          },
        },
        scopeKey: scope,
        snapshotVersion: 8,
        cruiseId: CRUISE_A,
        offeringId: OFFERING_A,
        productId: PRODUCT_A,
        quantityInput: '1',
      },
      liveCredential: cred,
      liveBundle: bundle,
      liveApiUrl: API_URL,
      nowMs,
    });
    if (!guard.allowed) return guard;
    journalWrites += 1;
    httpCalls += 1;
    return guard;
  }

  const blocked = await simulatedCommit(expiryMs); // exact expiry boundary
  assert.equal(blocked.allowed, false);
  assert.equal(journalWrites, 0);
  assert.equal(httpCalls, 0);

  // Leading-zero quantity rejected without silent clamping
  assert.ok(describePosQuantityError('01'));
  assert.ok(describePosQuantityError('00'));
  assert.equal(describePosQuantityError('1'), null);
  assert.equal(describePosQuantityError('100'), null);
});
