import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const BACKEND = 'https://qa-clean-core.invalid/api';
const OTHER_BACKEND = 'https://other-env.invalid/api';
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const POS_JOURNAL_KEY = 'ocevie.pos.pending-terminal.term-1';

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
let requestedUrls = [];
let fetchHandler = async () => new Response(JSON.stringify({ status: 500 }), { status: 500 });

globalThis.__mob011Harness = {
  getItemAsync: async (key) => storage.has(key) ? storage.get(key) : null,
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
  requestedUrls.push(urlStr);
  assert.ok(!urlStr.includes('/auth/refresh'), `Forbidden legacy call: ${urlStr}`);
  assert.ok(!urlStr.includes('/auth/logout'), `Forbidden legacy call: ${urlStr}`);
  assert.ok(!urlStr.includes('/itineraries/mine'), `Forbidden legacy call: ${urlStr}`);
  assert.ok(!urlStr.includes('/notifications/stream'), `Forbidden legacy call: ${urlStr}`);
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
        'export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob011Harness;',
      );
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, context);
    if (specifier === '@/lib/query-client') return next(new URL('../src/lib/query-client.ts', import.meta.url).href, context);
    return next(specifier, context);
  },
});

const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');
const { readApiConfiguration } = await import('../src/lib/api/index.ts');

function resetHarness() {
  storage.clear();
  storage.set(POS_JOURNAL_KEY, JSON.stringify({ pending: true }));
  failSet = false;
  failDelete = false;
  requestedUrls = [];
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('MOB011-R05: production readApiConfiguration enforces HTTPS strictly', () => {
  assert.equal(readApiConfiguration('http://fcraft.io.vn', true).url, null);
  assert.equal(readApiConfiguration('http://fcraft.io.vn', true).error?.code, 'API_CONFIGURATION');
  assert.equal(readApiConfiguration('https://fcraft.io.vn', true).url, 'https://fcraft.io.vn/api');
  assert.equal(readApiConfiguration('http://127.0.0.1:8080', false).url, 'http://127.0.0.1:8080/api');
  assert.equal(readApiConfiguration('', true).url, null);
  assert.equal(readApiConfiguration('https://user:pass@fcraft.io.vn', true).url, null);
});

test('AUTH-T15: cold restore verifies unexpired token with GET /auth/me', async () => {
  resetHarness();
  const tok = makeJwt(USER_A, 900);
  storage.set('aurora.auth.v1', JSON.stringify({
    backend: BACKEND,
    session: {
      accessToken: tok,
      expiresAt: Date.now() + 900_000,
      signedInAt: Date.now() - 10_000,
      user: { id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null, roles: ['PASSENGER'], email: null, effectivePermissions: null },
    },
    voyage: null,
  }));
  fetchHandler = async (url) => {
    assert.ok(url.endsWith('/auth/me'));
    return json({ id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null });
  };

  await authActions.restore();
  assert.equal(useAuth.getState().status, 'authenticated');
  assert.equal(useAuth.getState().session?.user.id, USER_A);
  assert.equal(requestedUrls.length, 1);
  assert.ok(requestedUrls[0].endsWith('/auth/me'));
  await authActions.logout();
});

test('AUTH-T16: cold restore rejects expired token without calling backend', async () => {
  resetHarness();
  const expired = makeJwt(USER_A, -60);
  storage.set('aurora.auth.v1', JSON.stringify({
    backend: BACKEND,
    session: {
      accessToken: expired,
      expiresAt: Date.now() + 60_000,
      signedInAt: Date.now() - 120_000,
      user: { id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null, roles: ['PASSENGER'], email: null, effectivePermissions: null },
    },
    voyage: null,
  }));

  await authActions.restore();
  assert.equal(useAuth.getState().status, 'expired');
  assert.equal(useAuth.getState().session, null);
  assert.equal(requestedUrls.length, 0);
});

test('AUTH-T17: offline cold restore fails closed to restore-unavailable', async () => {
  resetHarness();
  const tok = makeJwt(USER_A, 900);
  storage.set('aurora.auth.v1', JSON.stringify({
    backend: BACKEND,
    session: {
      accessToken: tok,
      expiresAt: Date.now() + 900_000,
      signedInAt: Date.now() - 10_000,
      user: { id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null, roles: ['PASSENGER'], email: null, effectivePermissions: null },
    },
    voyage: null,
  }));
  fetchHandler = async () => { throw new TypeError('Offline'); };

  await authActions.restore();
  assert.equal(useAuth.getState().status, 'restore-unavailable');
  assert.equal(useAuth.getState().session, null);
});

test('AUTH-T18 & AUTH-T19: foreground revalidation succeeds for active account and clears on 401 revocation', async () => {
  resetHarness();
  const tok = makeJwt(USER_A, 900);
  fetchHandler = async (url) => {
    if (url.endsWith('/auth/login')) return json({ accessToken: tok });
    return json({ id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null });
  };

  await authActions.login('guest.a', 'secret');
  assert.equal(useAuth.getState().status, 'authenticated');

  const beforeExp = useAuth.getState().session.expiresAt;
  await authActions.refresh();
  assert.equal(useAuth.getState().status, 'authenticated');
  assert.equal(useAuth.getState().session.expiresAt, beforeExp, 'revalidation must NEVER extend JWT expiry');

  // Server revokes account (authVersion bumped -> 401).
  fetchHandler = async () => json({ status: 401, error: 'Unauthorized' }, 401);
  await authActions.refresh();
  assert.equal(useAuth.getState().status, 'expired');
  assert.equal(useAuth.getState().session, null);
});

test('AUTH-T20 & AUTH-T21: token expiry while running/backgrounded clears session on resume', async () => {
  resetHarness();
  const shortTok = makeJwt(USER_A, 1);
  fetchHandler = async (url) => {
    if (url.endsWith('/auth/login')) return json({ accessToken: shortTok });
    return json({ id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null });
  };
  await authActions.login('guest.a', 'secret');
  assert.equal(useAuth.getState().status, 'authenticated');

  // Simulate elapsed past exp.
  const sess = useAuth.getState().session;
  useAuth.setState({ session: { ...sess, expiresAt: Date.now() - 100 } });
  authActions.resume();
  assert.equal(useAuth.getState().status, 'expired');
  assert.equal(useAuth.getState().session, null);
});

test('AUTH-T22: local logout preserves unresolved POS journal and returns not-requested', async () => {
  resetHarness();
  const tok = makeJwt(USER_A, 900);
  fetchHandler = async (url) => {
    if (url.endsWith('/auth/login')) return json({ accessToken: tok });
    return json({ id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null });
  };
  await authActions.login('guest.a', 'secret');
  const result = await authActions.logout();
  assert.equal(result.serverRevocation, 'not-requested');
  assert.equal(result.localStorageCleared, true);
  assert.equal(useAuth.getState().status, 'signed-out');
  assert.equal(storage.has('aurora.auth.v1'), false);
  assert.equal(storage.has(POS_JOURNAL_KEY), true, 'must never delete unresolved POS journal on logout');
});

test('AUTH-T23: logout while login is pending invalidates the pending login', async () => {
  resetHarness();
  let releaseLogin;
  fetchHandler = async (url) => {
    if (url.endsWith('/auth/login')) {
      return new Promise(resolve => { releaseLogin = () => resolve(json({ accessToken: makeJwt(USER_A, 900) })); });
    }
    return json({ id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null });
  };

  const pendingLogin = authActions.login('guest.a', 'secret');
  while (!releaseLogin) await new Promise(r => setTimeout(r, 5));
  await authActions.logout();
  releaseLogin();

  await assert.rejects(() => pendingLogin);
  assert.equal(useAuth.getState().status, 'signed-out');
  assert.equal(useAuth.getState().session, null);
});

test('AUTH-T24: concurrent login cannot overwrite newer session', async () => {
  resetHarness();
  let releaseA;
  fetchHandler = async (url, init) => {
    if (url.endsWith('/auth/login')) {
      const body = JSON.parse(init.body);
      if (body.username === 'user.a') {
        return new Promise(resolve => { releaseA = () => resolve(json({ accessToken: makeJwt(USER_A, 900) })); });
      }
      return json({ accessToken: makeJwt(USER_B, 900) });
    }
    const authHeader = init?.headers?.Authorization ?? '';
    const isB = authHeader.includes(Buffer.from(USER_B).toString('base64').slice(0, 8));
    return json({ id: isB ? USER_B : USER_A, username: isB ? 'user.b' : 'user.a', role: 'PASSENGER', supplierId: null });
  };

  const loginA = authActions.login('user.a', 'passA');
  while (!releaseA) await new Promise(r => setTimeout(r, 5));
  // Start and complete login B before A resolves.
  await authActions.login('user.b', 'passB');
  releaseA();
  await assert.rejects(() => loginA);

  assert.equal(useAuth.getState().status, 'authenticated');
  assert.equal(useAuth.getState().session?.user.id, USER_B);
  await authActions.logout();
});

test('AUTH-T26: SecureStore write failure prevents publishing authenticated state', async () => {
  resetHarness();
  failSet = true;
  fetchHandler = async (url) => {
    if (url.endsWith('/auth/login')) return json({ accessToken: makeJwt(USER_A, 900) });
    return json({ id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null });
  };

  await assert.rejects(() => authActions.login('guest.a', 'secret'), /lưu phiên/);
  assert.notEqual(useAuth.getState().status, 'authenticated');
  assert.equal(useAuth.getState().session, null);
});

test('AUTH-T27: SecureStore deletion failure protected by marker; dual failure reported honestly', async () => {
  resetHarness();
  fetchHandler = async (url) => {
    if (url.endsWith('/auth/login')) return json({ accessToken: makeJwt(USER_A, 900) });
    return json({ id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null });
  };
  await authActions.login('guest.a', 'secret');
  failDelete = true;
  const markerOnly = await authActions.logout();
  assert.equal(markerOnly.credentialDeleted, false);
  assert.equal(markerOnly.logoutMarkerWritten, true);
  assert.equal(markerOnly.localStorageCleared, true);
  assert.equal(useAuth.getState().status, 'signed-out');

  // Dual failure (both delete & marker write fail) must report localStorageCleared=false.
  failDelete = false;
  await authActions.login('guest.a', 'secret');
  failDelete = true;
  failSet = true;
  const bothFailed = await authActions.logout();
  assert.equal(bothFailed.credentialDeleted, false);
  assert.equal(bothFailed.logoutMarkerWritten, false);
  assert.equal(bothFailed.localStorageCleared, false);
  assert.equal(useAuth.getState().status, 'signed-out');
});

test('AUTH-T28: environment mismatch rejects stored session from another API URL', async () => {
  resetHarness();
  // Clear simulated dual-storage-failure barrier left in-process by AUTH-T27 before testing fresh cold restore.
  await authActions.retryLogoutPersistence();
  storage.clear();
  storage.set('aurora.auth.v1', JSON.stringify({
    backend: OTHER_BACKEND,
    session: {
      accessToken: makeJwt(USER_A, 900),
      expiresAt: Date.now() + 900_000,
      signedInAt: Date.now() - 10_000,
      user: { id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null, roles: ['PASSENGER'], email: null, effectivePermissions: null },
    },
    voyage: null,
  }));

  await authActions.restore();
  assert.equal(useAuth.getState().status, 'anonymous');
  assert.equal(useAuth.getState().session, null);
  assert.equal(requestedUrls.length, 0);
});
