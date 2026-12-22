import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const values = new Map();
globalThis.__DEV__ = false;
process.env.EXPO_PUBLIC_API_URL = 'https://test.invalid/api';
globalThis.__secureStoreTest = {
  getItemAsync: async key => values.get(key) ?? null,
  setItemAsync: async (key, value) => { values.set(key, value); },
  deleteItemAsync: async key => { values.delete(key); },
};
const moduleUrl = source => `data:text/javascript,${encodeURIComponent(source)}`;
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'react-native') return { url: moduleUrl("export const Platform = { OS: 'ios' };"), shortCircuit: true };
  if (specifier === 'expo-constants') return { url: moduleUrl('export default { expoConfig: {} };'), shortCircuit: true };
  if (specifier === 'expo-secure-store') return { url: moduleUrl('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__secureStoreTest;'), shortCircuit: true };
  if (specifier.startsWith('@/')) {
    const path = specifier === '@/lib/api' ? 'lib/api/index.ts' : `${specifier.slice(2)}.ts`;
    return nextResolve(new URL(`../src/${path}`, import.meta.url).href, context);
  }
  return nextResolve(specifier, context);
} });

const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');
const { queryClient } = await import('../src/lib/query-client.ts');
const { getScopedBookingId, setScopedBookingId, useSelectedTrip } = await import('../src/features/passenger-clean-core/passenger-trip-store.ts');

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function makeJwt(sub, expSec) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify({ iss: 'casms-be01a', sub, iat: expSec - 900, exp: expSec, version: 1 })).toString('base64url');
  return `${h}.${p}.sig`;
}

let activeUserNum = 5;
let meUserNum = 5;
let meStatus = 200;
const requests = [];

globalThis.fetch = async (url, options) => {
  requests.push({ url: String(url), ...options });
  if (String(url).endsWith('/auth/login')) {
    const expSec = Math.floor(Date.now() / 1000) + 900;
    return Response.json({ accessToken: makeJwt(id(activeUserNum), expSec) });
  }
  if (String(url).endsWith('/auth/me')) {
    if (meStatus !== 200) return new Response(null, { status: meStatus });
    return Response.json({
      id: id(meUserNum),
      username: `pax-${meUserNum}`,
      role: 'PASSENGER',
      supplierId: null,
    });
  }
  throw new Error(`Unexpected test request ${url}`);
};

after(async () => {
  await authActions.logout();
  queryClient.clear();
});

test('restore ignores a persisted token scoped to a different API URL', async () => {
  values.clear();
  const expSec = Math.floor(Date.now() / 1000) + 900;
  values.set('aurora.auth.v1', JSON.stringify({
    backend: 'https://other.invalid/api',
    session: {
      accessToken: makeJwt(id(5), expSec),
      expiresAt: expSec * 1000,
      signedInAt: 1,
      user: { id: id(5), username: 'pax-5', role: 'PASSENGER', supplierId: null },
    },
  }));
  requests.length = 0;
  await authActions.restore();
  assert.equal(useAuth.getState().status, 'anonymous');
  assert.equal(useAuth.getState().session, null);
  assert.equal(requests.length, 0);
});

test('refresh cannot change account identity or retain the outgoing private cache', async () => {
  activeUserNum = 5;
  meUserNum = 5;
  meStatus = 200;
  await authActions.login('pax-5', 'test-only-password');
  queryClient.setQueryData(['private-refresh-data'], { owner: id(5) });
  meUserNum = 6;
  await authActions.refresh();
  assert.equal(useAuth.getState().status, 'expired');
  assert.equal(useAuth.getState().session, null);
  assert.equal(queryClient.getQueryData(['private-refresh-data']), undefined);
});

test('same-owner refresh preserves the login epoch and current account cache', async () => {
  activeUserNum = 5;
  meUserNum = 5;
  meStatus = 200;
  await authActions.login('pax-5', 'test-only-password');
  const original = useAuth.getState().session;
  queryClient.setQueryData(['current-account'], { owner: id(5) });
  await authActions.refresh();
  const refreshed = useAuth.getState().session;
  assert.equal(useAuth.getState().status, 'authenticated');
  assert.equal(refreshed.user.id, original.user.id);
  assert.equal(refreshed.signedInAt, original.signedInAt);
  assert.deepEqual(queryClient.getQueryData(['current-account']), { owner: id(5) });
});

test('403 during /auth/me revalidation revokes live authority cleanly', async () => {
  activeUserNum = 5;
  meUserNum = 5;
  meStatus = 200;
  await authActions.login('pax-5', 'test-only-password');
  meStatus = 403;
  await authActions.refresh();
  assert.equal(useAuth.getState().status, 'expired');
  assert.equal(useAuth.getState().session, null);
  meStatus = 200;
});

test('scoped trip selection survives same-owner refresh and clears on logout', async () => {
  activeUserNum = 5;
  meUserNum = 5;
  meStatus = 200;
  await authActions.login('pax-5', 'test-only-password');
  const login = useAuth.getState().session;
  const scope = { owner: login.user.id, signedInAt: login.signedInAt, apiUrl: 'https://test.invalid/api' };
  setScopedBookingId(scope, id(20));
  await authActions.refresh();
  assert.equal(getScopedBookingId(scope), id(20));
  await authActions.logout();
  assert.equal(useSelectedTrip.getState().bookingId, null);
});

test('resume expires the session before any request when the clock passed expiry', async () => {
  activeUserNum = 5;
  meUserNum = 5;
  meStatus = 200;
  await authActions.login('pax-5', 'test-only-password');
  const cur = useAuth.getState().session;
  useAuth.setState({ session: { ...cur, expiresAt: Date.now() - 1000 } });
  const beforeCount = requests.length;
  await authActions.resume();
  assert.equal(useAuth.getState().status, 'expired');
  assert.equal(useAuth.getState().session, null);
  assert.equal(requests.length, beforeCount);
});
