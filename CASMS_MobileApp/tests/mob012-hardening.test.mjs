import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob012.invalid/api';
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SUPPLIER_1 = '33333333-3333-4333-8333-333333333333';
const SUPPLIER_2 = '44444444-4444-4444-8444-444444444444';
const POS_JOURNAL_KEY = 'ocevie.pos.pending-terminal.term-1';
const CREW_JOURNAL_KEY = 'ocevie.crew.pending.v1';

process.env.EXPO_PUBLIC_API_URL = BACKEND;

function makeJwt(sub, offsetSeconds = 900, iss = 'casms-be01a') {
  const b64u = (obj) =>
    Buffer.from(JSON.stringify(obj), 'utf8')
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  const nowSec = Math.floor(Date.now() / 1000);
  return `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ iss, sub, iat: nowSec, exp: nowSec + offsetSeconds, version: 1 })}.sig`;
}

const storage = new Map();
let failSet = false;
let failDelete = false;
let fetchHandler = async () => new Response(JSON.stringify({ status: 500 }), { status: 500 });

globalThis.__mob012Harness = {
  getItemAsync: async (key) => (storage.has(key) ? storage.get(key) : null),
  setItemAsync: async (key, value) => {
    if (failSet) throw new Error('SecureStore write failure');
    storage.set(key, value);
  },
  deleteItemAsync: async (key) => {
    if (failDelete) throw new Error('SecureStore delete failure');
    storage.delete(key);
  },
};

globalThis.fetch = async (url, init) => {
  const urlStr = String(url);
  assert.ok(!urlStr.includes('/auth/refresh'), `Forbidden legacy call: ${urlStr}`);
  assert.ok(!urlStr.includes('/auth/logout'), `Forbidden legacy call: ${urlStr}`);
  return fetchHandler(urlStr, init);
};

const fixture = (source) => ({
  url: `data:text/javascript,${encodeURIComponent(source)}`,
  shortCircuit: true,
});

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react-native') return fixture("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fixture(
        'export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob012Harness;',
      );
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, context);
    if (specifier === '@/lib/query-client') return next(new URL('../src/lib/query-client.ts', import.meta.url).href, context);
    return next(specifier, context);
  },
});

const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');

function resetHarness() {
  storage.clear();
  storage.set(POS_JOURNAL_KEY, '{"pending":"pos"}');
  storage.set(CREW_JOURNAL_KEY, '{"pending":"crew"}');
  failSet = false;
  failDelete = false;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('FIX-R01: delete failure with persisted logout marker blocks cold restore on restart', async () => {
  resetHarness();
  const tok = makeJwt(USER_A, 900);
  fetchHandler = async (url) => {
    if (url.endsWith('/auth/login')) return json({ accessToken: tok });
    return json({ id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null });
  };
  await authActions.login('guest.a', 'secret');
  assert.equal(useAuth.getState().status, 'authenticated');

  // Delete fails, marker write succeeds.
  failDelete = true;
  const logoutResult = await authActions.logout();
  assert.equal(logoutResult.credentialDeleted, false);
  assert.equal(logoutResult.logoutMarkerWritten, true);
  assert.equal(logoutResult.localStorageCleared, true);
  assert.equal(storage.has('aurora.auth.v1'), true, 'credential still present after simulated delete failure');
  assert.equal(storage.has('aurora.auth.logout.v1'), true, 'logout marker persisted');
  assert.equal(storage.has(POS_JOURNAL_KEY), true);
  assert.equal(storage.has(CREW_JOURNAL_KEY), true);

  // Simulate cold restart: restore MUST refuse to revive the logged-out session.
  failDelete = false;
  await authActions.restore();
  assert.equal(useAuth.getState().status, 'signed-out');
  assert.equal(useAuth.getState().session, null);
});

test('FIX-R01: account B login after account A failed logout succeeds and clears marker', async () => {
  resetHarness();
  fetchHandler = async (url) => {
    if (url.endsWith('/auth/login')) return json({ accessToken: makeJwt(USER_A, 900) });
    return json({ id: USER_A, username: 'user.a', role: 'PASSENGER', supplierId: null });
  };
  await authActions.login('user.a', 'secret');
  failDelete = true;
  await authActions.logout();
  assert.equal(storage.has('aurora.auth.logout.v1'), true);

  // Now login B succeeds and clears the logout marker.
  failDelete = false;
  fetchHandler = async (url) => {
    if (url.endsWith('/auth/login')) return json({ accessToken: makeJwt(USER_B, 900) });
    return json({ id: USER_B, username: 'user.b', role: 'PASSENGER', supplierId: null });
  };
  await authActions.login('user.b', 'secret');
  assert.equal(useAuth.getState().status, 'authenticated');
  assert.equal(useAuth.getState().session?.user.id, USER_B);
  assert.equal(storage.has('aurora.auth.logout.v1'), false);
  await authActions.logout();
});

test('FIX-R02: immutable expiry boundary min(storedExpiresAt, jwtExpiresAt)', async () => {
  resetHarness();
  const tok = makeJwt(USER_A, 300); // 5 minutes
  const shorterStoredExp = Date.now() + 60_000; // 1 minute
  storage.set('aurora.auth.v1', JSON.stringify({
    backend: BACKEND,
    session: {
      accessToken: tok,
      expiresAt: shorterStoredExp,
      signedInAt: Date.now() - 10_000,
      user: { id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null, roles: ['PASSENGER'], email: null, effectivePermissions: null },
    },
    voyage: null,
  }));
  fetchHandler = async () => json({ id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null });

  await authActions.restore();
  assert.equal(useAuth.getState().status, 'authenticated');
  assert.equal(useAuth.getState().session?.expiresAt, shorterStoredExp, 'restore must NEVER extend shorter stored expiry to JWT exp');
  await authActions.logout();
});

test('FIX-R03: role change (PASSENGER -> ADMIN), supplierId change, and username update during revalidation', async () => {
  resetHarness();
  const tok = makeJwt(USER_A, 900);
  fetchHandler = async (url) => {
    if (url.endsWith('/auth/login')) return json({ accessToken: tok });
    return json({ id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null });
  };
  await authActions.login('guest.a', 'secret');
  const firstSignedInAt = useAuth.getState().session.signedInAt;

  // PASSENGER -> ADMIN rotates signedInAt and updates role.
  fetchHandler = async () => json({ id: USER_A, username: 'admin.a', role: 'ADMIN', supplierId: null });
  await authActions.refresh();
  assert.equal(useAuth.getState().status, 'authenticated');
  assert.equal(useAuth.getState().session?.user.role, 'ADMIN');
  assert.equal(useAuth.getState().session?.user.username, 'admin.a');
  assert.ok(useAuth.getState().session.signedInAt > firstSignedInAt);

  // ADMIN -> SUPPLIER (supplierId 1) -> SUPPLIER (supplierId 2) rotates signedInAt.
  fetchHandler = async () => json({ id: USER_A, username: 'sup.a', role: 'SUPPLIER', supplierId: SUPPLIER_1 });
  await authActions.refresh();
  const sup1SignedInAt = useAuth.getState().session.signedInAt;
  assert.equal(useAuth.getState().session?.user.supplierId, SUPPLIER_1);

  fetchHandler = async () => json({ id: USER_A, username: 'sup.a', role: 'SUPPLIER', supplierId: SUPPLIER_2 });
  await authActions.refresh();
  assert.equal(useAuth.getState().session?.user.supplierId, SUPPLIER_2);
  assert.ok(useAuth.getState().session.signedInAt > sup1SignedInAt);

  // Persistence failure during role change fails closed.
  failSet = true;
  fetchHandler = async () => json({ id: USER_A, username: 'sup.a', role: 'PASSENGER', supplierId: null });
  await authActions.refresh();
  assert.equal(useAuth.getState().status, 'expired');
  assert.equal(useAuth.getState().session, null);
});
