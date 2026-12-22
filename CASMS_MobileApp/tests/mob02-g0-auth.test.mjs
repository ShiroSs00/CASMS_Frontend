import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob02-g0.invalid/api';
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

globalThis.__mob02G0 = {
  getItemAsync: async (key) => (storage.has(key) ? storage.get(key) : null),
  setItemAsync: async (key, value) => setHook(key, value),
  deleteItemAsync: async (key) => deleteHook(key),
};
globalThis.fetch = async (url, init) => {
  const u = String(url);
  assert.ok(!u.includes('/auth/refresh') && !u.includes('/auth/logout'));
  return fetchHandler(u, init);
};

const fixture = (src) => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react-native') return fixture("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fixture('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob02G0;');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, context);
    if (specifier === '@/lib/query-client') return next(new URL('../src/lib/query-client.ts', import.meta.url).href, context);
    return next(specifier, context);
  },
});

const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('G0.1: login save pending -> logout -> delete fail -> late completion cannot erase logout marker', async () => {
  storage.clear();
  storage.set(POS_JOURNAL, '{"pending":true}');
  let releaseSave;
  let saveCalls = 0;
  setHook = async (key, value) => {
    saveCalls++;
    if (key === 'aurora.auth.v1' && saveCalls === 1) {
      await new Promise(resolve => { releaseSave = resolve; });
    }
    storage.set(key, value);
  };
  deleteHook = async (key) => {
    if (key === 'aurora.auth.v1') throw new Error('delete failed');
    storage.delete(key);
  };
  fetchHandler = async (url) =>
    url.endsWith('/auth/login')
      ? json({ accessToken: makeJwt(USER_A, 900) })
      : json({ id: USER_A, username: 'guest.a', role: 'PASSENGER', supplierId: null });

  const pendingLogin = authActions.login('guest.a', 'pw');
  while (!releaseSave) await new Promise(r => setTimeout(r, 5));
  const logoutPromise = authActions.logout();
  releaseSave();

  await assert.rejects(() => pendingLogin);
  const logoutResult = await logoutPromise;
  assert.equal(logoutResult.credentialDeleted, false);
  assert.equal(logoutResult.logoutMarkerWritten, true);
  assert.equal(useAuth.getState().status, 'signed-out');
  assert.equal(useAuth.getState().logoutNotice?.kind, 'marker-only');
  assert.equal(storage.has('aurora.auth.logout.v1'), true, 'late login must NOT erase logout marker');
  assert.equal(storage.has(POS_JOURNAL), true, 'POS journal preserved');
});

test('G0.4: dual failure sets persistent both-failed logoutNotice across redirect', async () => {
  storage.clear();
  setHook = async (key, value) => {
    if (key === 'aurora.auth.logout.v1') throw new Error('marker write failed');
    storage.set(key, value);
  };
  deleteHook = async (key) => { storage.delete(key); };
  fetchHandler = async (url) =>
    url.endsWith('/auth/login')
      ? json({ accessToken: makeJwt(USER_B, 900) })
      : json({ id: USER_B, username: 'guest.b', role: 'PASSENGER', supplierId: null });

  await authActions.login('guest.b', 'pw');
  deleteHook = async () => { throw new Error('delete failed'); };
  const res = await authActions.logout();
  assert.equal(res.localStorageCleared, false);
  assert.equal(res.logoutMarkerWritten, false);
  assert.equal(res.credentialDeleted, false);
  assert.equal(useAuth.getState().logoutNotice?.kind, 'both-failed');
});

test('G0.3: isolated cold restart process refuses to restore session blocked by logout marker', () => {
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
    if (useAuth.getState().status !== 'signed-out' || useAuth.getState().session !== null) {
      console.error('UNEXPECTED_RESTORE', useAuth.getState());
      process.exit(2);
    }
    console.log('COLD_RESTART_BLOCKED_OK');
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script, snapshot], { cwd, encoding: 'utf8' });
  assert.match(out, /COLD_RESTART_BLOCKED_OK/);
});
