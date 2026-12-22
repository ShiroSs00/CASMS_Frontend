import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob04-g0.invalid/api';
const USER_A = '11111111-1111-4111-8111-111111111111';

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
let setHook = async (k, v) => { storage.set(k, v); };
let deleteHook = async (k) => { storage.delete(k); };
let fetchHandler = async () => new Response(JSON.stringify({ status: 500 }), { status: 500 });

globalThis.__mob04G0 = {
  getItemAsync: async (k) => (storage.has(k) ? storage.get(k) : null),
  setItemAsync: async (k, v) => setHook(k, v),
  deleteItemAsync: async (k) => deleteHook(k),
};
globalThis.fetch = async (url, init) => fetchHandler(String(url), init);

const fx = (src) => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' }; export const ActivityIndicator = () => null; export const ScrollView = () => null; export const View = () => null;");
    if (specifier === 'expo-router') return fx("export const Redirect = () => null; export const usePathname = () => '/home';");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob04G0;');
    }
    if (specifier === '@/components/passenger/PassengerScaffold') return fx('export const PassengerScaffold = () => null;');
    if (specifier === '@/components/passenger/PassengerUI') return fx('export const EmptyState = () => null; export const ui = { content: {} };');
    if (specifier === '@/features/launch/SessionRestoreUnavailableView') return fx('export const SessionRestoreUnavailableView = () => null;');
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/lib/query-client') return next(new URL('../src/lib/query-client.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');
const { resolvePassengerGuardDecision } = await import('../src/features/auth/passenger-guard-decision.ts');
const { HUMAN_ROLES } = await import('../src/features/auth/session-model.ts');
const { isVerifiedPassengerScope } = await import('../src/features/passenger-clean-core/passenger-clean-core-hooks.ts');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('G0.4: REAL resolvePassengerGuardDecision enforces every status & all 9 HumanRoles', () => {
  const now = Date.now();
  const validPassenger = {
    accessToken: makeJwt(USER_A, 900),
    expiresAt: now + 900_000,
    signedInAt: now,
    user: { id: USER_A, username: 'p1', role: 'PASSENGER', supplierId: null, email: null, roles: ['PASSENGER'], effectivePermissions: null },
  };
  assert.equal(resolvePassengerGuardDecision('restoring', null, now), 'loading');
  assert.equal(resolvePassengerGuardDecision('authenticating', null, now), 'loading');
  assert.equal(resolvePassengerGuardDecision('restore-unavailable', null, now), 'restore-unavailable');
  assert.equal(resolvePassengerGuardDecision('anonymous', null, now), 'login');
  assert.equal(resolvePassengerGuardDecision('expired', null, now), 'login');
  assert.equal(resolvePassengerGuardDecision('signed-out', null, now), 'login');
  assert.equal(resolvePassengerGuardDecision('authenticated', { ...validPassenger, expiresAt: now - 1 }, now), 'login');
  assert.equal(resolvePassengerGuardDecision('authenticated', validPassenger, now), 'allow');

  for (const role of HUMAN_ROLES.filter(r => r !== 'PASSENGER')) {
    const nonPass = { ...validPassenger, user: { ...validPassenger.user, role, roles: [role] } };
    assert.equal(resolvePassengerGuardDecision('authenticated', nonPass, now), 'non-passenger', `${role} must be blocked`);
  }
});

test('G0.3: same-process restore after dual storage failure stays signed-out & retryLogoutPersistence refuses active session', async () => {
  storage.clear();
  setHook = async (k, v) => { storage.set(k, v); };
  deleteHook = async (k) => { storage.delete(k); };
  fetchHandler = async (url) =>
    url.endsWith('/auth/login')
      ? json({ accessToken: makeJwt(USER_A, 900) })
      : json({ id: USER_A, username: 'p1', role: 'PASSENGER', supplierId: null });

  await authActions.login('p1', 'pw');
  assert.equal(useAuth.getState().status, 'authenticated');
  const scope = { apiUrl: BACKEND, owner: USER_A, signedInAt: useAuth.getState().session.signedInAt };
  assert.equal(isVerifiedPassengerScope(scope), true);

  // retryLogoutPersistence must NOT nuke an active authenticated session!
  const blockedRetry = await authActions.retryLogoutPersistence();
  assert.equal(blockedRetry.localStorageCleared, false);
  assert.equal(useAuth.getState().status, 'authenticated');

  // Dual failure on logout: neither marker nor delete succeeds, yet same-process restore MUST NOT reactivate!
  setHook = async () => { throw new Error('marker failed'); };
  deleteHook = async () => { throw new Error('delete failed'); };
  const out = await authActions.logout();
  assert.equal(out.localStorageCleared, false);
  assert.equal(isVerifiedPassengerScope(scope), false);

  await authActions.restore();
  assert.equal(useAuth.getState().status, 'signed-out');
  assert.equal(useAuth.getState().session, null);
});
