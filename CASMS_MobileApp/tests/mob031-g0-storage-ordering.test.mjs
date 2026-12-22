import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob031-g0.invalid/api';
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const POS_JOURNAL = 'ocevie.pos.pending-terminal.pos-01';

process.env.EXPO_PUBLIC_API_URL = BACKEND;

function makeJwt(sub, offsetSeconds = 900) {
  const b64u = (obj) =>
    Buffer.from(JSON.stringify(obj), 'utf8')
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  const nowSec = Math.floor(Date.now() / 1000);
  return `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ iss: 'casms-be01a', sub, iat: nowSec, exp: nowSec + offsetSeconds, version: 1 })}.sig`;
}

const storage = new Map();
let setHook = async (key, value) => { storage.set(key, value); };
let deleteHook = async (key) => { storage.delete(key); };
let fetchHandler = async () => new Response(JSON.stringify({ status: 500 }), { status: 500 });

globalThis.__mob031G0 = {
  getItemAsync: async (key) => (storage.has(key) ? storage.get(key) : null),
  setItemAsync: async (key, value) => setHook(key, value),
  deleteItemAsync: async (key) => deleteHook(key),
};
globalThis.fetch = async (url, init) => {
  const u = String(url);
  assert.ok(!u.includes('/auth/refresh') && !u.includes('/auth/logout'));
  return fetchHandler(u, init);
};

const fx = (src) => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob031G0;');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/lib/query-client') return next(new URL('../src/lib/query-client.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { authActions, useAuth, __setStorageTimeoutForTest } = await import('../src/features/auth/session-store.ts');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function reset() {
  __setStorageTimeoutForTest(60);
  storage.clear();
  storage.set(POS_JOURNAL, '{"pending":true}');
  setHook = async (k, v) => { storage.set(k, v); };
  deleteHook = async (k) => { storage.delete(k); };
}

test('AUTH-R01-T01: late native set after timeout does NOT allow out-of-order overwrite', async () => {
  reset();
  let releaseHungSet;
  const order = [];
  setHook = async (key, value) => {
    order.push(`set:${key}`);
    if (key === 'aurora.auth.v1' && !releaseHungSet) {
      await new Promise(resolve => { releaseHungSet = resolve; });
    }
    storage.set(key, value);
  };
  deleteHook = async (key) => {
    order.push(`del:${key}`);
    storage.delete(key);
  };
  fetchHandler = async (url) =>
    url.endsWith('/auth/login')
      ? json({ accessToken: makeJwt(USER_A, 900) })
      : json({ id: USER_A, username: 'user.a', role: 'PASSENGER', supplierId: null });

  // Login times out on hung setItemAsync -> fails closed.
  await assert.rejects(() => authActions.login('user.a', 'pw'), /lưu phiên/);
  assert.equal(useAuth.getState().status, 'anonymous');

  // Release hung native set; subsequent queued cleanup runs AFTER it in strict FIFO order.
  releaseHungSet();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(order[0], 'del:aurora.auth.v1');
  assert.equal(order[1], 'set:aurora.auth.v1');
  assert.equal(order[2], 'del:aurora.auth.v1');
  assert.equal(storage.has('aurora.auth.v1'), false, 'cleanup delete settled AFTER late set');
  assert.equal(storage.has(POS_JOURNAL), true);
});

test('AUTH-R01-T02 & T05: late native delete after timeout & marker clearing timeout stay fail-closed', async () => {
  reset();
  let releaseHungDelete;
  deleteHook = async (key) => {
    if (key === 'aurora.auth.logout.v1' && !releaseHungDelete) {
      await new Promise(resolve => { releaseHungDelete = resolve; });
    }
    storage.delete(key);
  };
  fetchHandler = async (url) =>
    url.endsWith('/auth/login')
      ? json({ accessToken: makeJwt(USER_A, 900) })
      : json({ id: USER_A, username: 'user.a', role: 'PASSENGER', supplierId: null });

  await assert.rejects(() => authActions.login('user.a', 'pw'), /lưu phiên/);
  assert.equal(useAuth.getState().status, 'anonymous');
  releaseHungDelete();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(storage.has('aurora.auth.v1'), false);
});

test('AUTH-R01-T03 & T04: login A pending save then logout / login B cannot overwrite newer state', async () => {
  reset();
  let releaseSaveA;
  setHook = async (key, value) => {
    if (key === 'aurora.auth.v1' && !releaseSaveA) {
      await new Promise(resolve => { releaseSaveA = resolve; });
    }
    storage.set(key, value);
  };
  fetchHandler = async (url, init) => {
    if (url.endsWith('/auth/login')) {
      const body = JSON.parse(init.body);
      return json({ accessToken: makeJwt(body.username === 'user.b' ? USER_B : USER_A, 900) });
    }
    const auth = init?.headers?.Authorization ?? '';
    const isB = auth.includes(Buffer.from(USER_B).toString('base64').slice(0, 8));
    return json({ id: isB ? USER_B : USER_A, username: isB ? 'user.b' : 'user.a', role: 'PASSENGER', supplierId: null });
  };

  __setStorageTimeoutForTest(500);
  const loginA = authActions.login('user.a', 'pw');
  while (!releaseSaveA) await new Promise(r => setTimeout(r, 5));
  const loginB = authActions.login('user.b', 'pw');
  releaseSaveA();
  await assert.rejects(() => loginA);
  await loginB;
  assert.equal(useAuth.getState().status, 'authenticated');
  assert.equal(useAuth.getState().session?.user.id, USER_B);
  await authActions.logout();
});

test('AUTH-R01-T06: marker-only logout blocks actual fresh-process cold restore', () => {
  const snapshot = JSON.stringify({
    'aurora.auth.v1': JSON.stringify({
      backend: BACKEND,
      session: {
        accessToken: makeJwt(USER_A, 900),
        expiresAt: Date.now() + 900_000,
        signedInAt: Date.now() - 5000,
        user: { id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null, roles: ['PASSENGER'], email: null, effectivePermissions: null },
      },
      voyage: null,
    }),
    'aurora.auth.logout.v1': JSON.stringify({ backend: BACKEND, signedOutAt: Date.now() }),
  });
  const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const script = `
    import { registerHooks } from 'node:module';
    import './tests/register-typescript.mjs';
    process.env.EXPO_PUBLIC_API_URL = ${JSON.stringify(BACKEND)};
    const map = new Map(Object.entries(JSON.parse(process.argv[1])));
    globalThis.__snap = {
      getItemAsync: async k => map.has(k) ? map.get(k) : null,
      setItemAsync: async (k, v) => { map.set(k, v); },
      deleteItemAsync: async k => { map.delete(k); },
    };
    const fx = s => ({ url: 'data:text/javascript,' + encodeURIComponent(s), shortCircuit: true });
    registerHooks({ resolve(spec, ctx, next) {
      if (spec === 'react-native') return fx("export const Platform = { OS: 'android' };");
      if (spec === 'expo-secure-store') return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__snap;');
      if (spec === '@/lib/api') return next(new URL('./src/lib/api/index.ts', import.meta.url).href, ctx);
      if (spec === '@/lib/query-client') return next(new URL('./src/lib/query-client.ts', import.meta.url).href, ctx);
      return next(spec, ctx);
    }});
    const { authActions, useAuth } = await import('./src/features/auth/session-store.ts');
    await authActions.restore();
    if (useAuth.getState().status !== 'signed-out' || useAuth.getState().session !== null) process.exit(2);
    console.log('FRESH_PROCESS_BLOCKED_OK');
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script, snapshot], { cwd, encoding: 'utf8' });
  assert.match(out, /FRESH_PROCESS_BLOCKED_OK/);
});

test('AUTH-R01-T07 & T08: dual failure then retryLogoutPersistence without active session clears notice', async () => {
  reset();
  __setStorageTimeoutForTest(500);
  fetchHandler = async (url) =>
    url.endsWith('/auth/login')
      ? json({ accessToken: makeJwt(USER_A, 900) })
      : json({ id: USER_A, username: 'user.a', role: 'PASSENGER', supplierId: null });
  await authActions.login('user.a', 'pw');

  setHook = async () => { throw new Error('disk full'); };
  deleteHook = async () => { throw new Error('keystore locked'); };
  const failed = await authActions.logout();
  assert.equal(failed.localStorageCleared, false);
  assert.equal(useAuth.getState().logoutNotice?.kind, 'both-failed');
  assert.equal(useAuth.getState().session, null);

  // Storage recovers; retry without active session succeeds and clears logoutNotice!
  setHook = async (k, v) => { storage.set(k, v); };
  deleteHook = async (k) => { storage.delete(k); };
  const retried = await authActions.retryLogoutPersistence();
  assert.equal(retried.localStorageCleared, true);
  assert.equal(retried.credentialDeleted, true);
  assert.equal(retried.logoutMarkerWritten, true);
  assert.equal(useAuth.getState().logoutNotice, null);
  assert.equal(storage.has(POS_JOURNAL), true);
});

test('AUTH-R01-T09: stale logout result while new session active cannot overwrite logoutNotice', async () => {
  reset();
  __setStorageTimeoutForTest(500);
  let releaseLogoutMarker;
  fetchHandler = async (url, init) => {
    if (url.endsWith('/auth/login')) {
      const body = JSON.parse(init.body);
      return json({ accessToken: makeJwt(body.username === 'user.b' ? USER_B : USER_A, 900) });
    }
    const auth = init?.headers?.Authorization ?? '';
    const isB = auth.includes(Buffer.from(USER_B).toString('base64').slice(0, 8));
    return json({ id: isB ? USER_B : USER_A, username: isB ? 'user.b' : 'user.a', role: 'PASSENGER', supplierId: null });
  };

  await authActions.login('user.a', 'pw');
  setHook = async (key, value) => {
    if (key === 'aurora.auth.logout.v1' && !releaseLogoutMarker) {
      await new Promise(resolve => { releaseLogoutMarker = resolve; });
      throw new Error('marker write failed');
    }
    storage.set(key, value);
  };
  deleteHook = async (key) => {
    if (key === 'aurora.auth.v1') throw new Error('del fail');
    storage.delete(key);
  };

  const slowLogout = authActions.logout();
  while (!releaseLogoutMarker) await new Promise(r => setTimeout(r, 5));
  // User B logs in while User A's logout is still hung.
  deleteHook = async (k) => { storage.delete(k); };
  const loginB = authActions.login('user.b', 'pw');
  releaseLogoutMarker();
  await Promise.all([slowLogout, loginB]);

  assert.equal(useAuth.getState().status, 'authenticated');
  assert.equal(useAuth.getState().session?.user.id, USER_B);
  assert.equal(useAuth.getState().logoutNotice, null, 'stale logout must NOT set logoutNotice on active session B');
  await authActions.logout();
});
