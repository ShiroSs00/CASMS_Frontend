import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const backend = 'https://fixture.invalid/api';
process.env.EXPO_PUBLIC_API_URL = backend;

function makeJwt(sub, expSec) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify({ iss: 'casms-be01a', sub, iat: expSec - 900, exp: expSec, version: 1 })).toString('base64url');
  return `${h}.${p}.sig`;
}

const expSec = Math.floor(Date.now() / 1000) + 900;
const jwt = makeJwt(id(1), expSec);
const storeMap = new Map([
  [
    'aurora.auth.v1',
    JSON.stringify({
      backend,
      session: {
        accessToken: jwt,
        expiresAt: expSec * 1000,
        signedInAt: 15,
        user: { id: id(1), username: 'guest', role: 'PASSENGER', supplierId: null },
      },
      voyage: { bookingId: id(2), bookingPassengerId: id(3) },
    }),
  ],
]);
let reads = 0;
globalThis.__authRestoreTest = {
  getItemAsync: async key => {
    if (key === 'aurora.auth.v1') reads++;
    return storeMap.get(key) ?? null;
  },
  setItemAsync: async (key, value) => { storeMap.set(key, value); },
  deleteItemAsync: async key => { storeMap.delete(key); },
};
const fixture = source => ({ url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true });
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'react-native') return fixture("export const Platform = { OS: 'ios' };");
  if (specifier === 'expo-secure-store') return fixture('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__authRestoreTest;');
  if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, context);
  if (specifier === '@/lib/query-client') return next(new URL('../src/lib/query-client.ts', import.meta.url).href, context);
  return next(specifier, context);
} });

test('cold restore waits for storage once and restores only same-scope Clean Core session', async () => {
  const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');
  const origFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url).endsWith('/auth/me')) {
      return new Response(
        JSON.stringify({ id: id(1), username: 'guest', role: 'PASSENGER', supplierId: null }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected fetch ${url}`);
  };
  assert.equal(useAuth.getState().status, 'restoring');
  try {
    const first = authActions.restore();
    assert.equal(first, authActions.restore());
    await first;
    assert.equal(reads, 1);
    assert.equal(useAuth.getState().status, 'authenticated');
    assert.equal(useAuth.getState().session?.user.id, id(1));
  } finally {
    globalThis.fetch = origFetch;
    await authActions.logout();
  }
});
