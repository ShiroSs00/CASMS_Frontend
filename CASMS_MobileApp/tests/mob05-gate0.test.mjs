import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob05-g0.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const memStorage = new Map();
globalThis.__mob05G0Storage = {
  getItemAsync: async (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItemAsync: async (k, v) => { memStorage.set(k, v); },
  deleteItemAsync: async (k) => { memStorage.delete(k); },
};

const fx = (src) => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob05G0Storage;');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/workspace-navigation') return next(new URL('../src/features/auth/workspace-navigation.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { useAuth } = await import('../src/features/auth/session-store.ts');
const { getApiUrl } = await import('../src/lib/api/index.ts');
const {
  acquireQrMutationLock,
  clearAllQrTokens,
  clearQrScopeUncertain,
  markQrScopeUncertain,
  resolveQrDisplayState,
  resolveQrPermissions,
} = await import('../src/features/passenger-clean-core/passenger-qr-api.ts');
const {
  clearVerifiedGlbCache,
  fetchAuthenticatedShipMapAssetBase64,
  sha256Hex,
  verifiedGlbCacheSize,
} = await import('../src/features/passenger-clean-core/passenger-ship-map-api.ts');

const BOOKING_A = '11111111-1111-4111-8111-111111111111';
const CRUISE_A = '33333333-3333-4333-8333-333333333333';
const PASSENGER_A = '44444444-4444-4444-8444-444444444444';
const CREDENTIAL_A = '55555555-5555-4555-8555-555555555555';
const MODEL_VER_A = '77777777-7777-4777-8777-777777777777';
const USER_A = '88888888-8888-4888-8888-888888888888';

function makeValidGlb() {
  const rawJson = new TextEncoder().encode('{"asset":{"version":"2.0"}}');
  const paddedLen = Math.ceil(rawJson.length / 4) * 4;
  const totalLen = 12 + 8 + paddedLen;
  const bytes = new Uint8Array(totalLen);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLen, true);
  view.setUint32(12, paddedLen, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(rawJson, 20);
  for (let i = rawJson.length; i < paddedLen; i++) bytes[20 + i] = 0x20;
  return bytes;
}

test('MOB05-G0.1: REAL resolveQrPermissions supports ISSUE_QR, ROTATE_QR, REVOKE_QR and rejects REISSUE_QR / missing actions', () => {
  // Exact Backend ROTATE_QR action enables canIssue
  assert.deepEqual(
    resolveQrPermissions({
      isSelf: true,
      scopeValid: true,
      uncertain: false,
      qrMetadata: { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: '2026-12-22T00:00:00Z', allowedActions: ['ROTATE_QR', 'REVOKE_QR'] },
      isBooker: false,
      cruiseStatus: 'IN_PROGRESS',
    }),
    { canIssue: true, canRevoke: true },
  );

  // Legacy REISSUE_QR is NOT a valid Backend action
  assert.deepEqual(
    resolveQrPermissions({
      isSelf: true,
      scopeValid: true,
      uncertain: false,
      qrMetadata: { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: '2026-12-22T00:00:00Z', allowedActions: ['REISSUE_QR'] },
      isBooker: false,
      cruiseStatus: 'IN_PROGRESS',
    }),
    { canIssue: false, canRevoke: false },
  );

  // Uncertain scope disables both issue and revoke
  assert.deepEqual(
    resolveQrPermissions({
      isSelf: true,
      scopeValid: true,
      uncertain: true,
      qrMetadata: { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: '2026-12-22T00:00:00Z', allowedActions: ['ISSUE_QR', 'ROTATE_QR', 'REVOKE_QR'] },
      isBooker: true,
      cruiseStatus: 'IN_PROGRESS',
    }),
    { canIssue: false, canRevoke: false },
  );
});

test('MOB05-G0.2: ACTIVE metadata with null expiration fails closed to UNCERTAIN & acquireQrMutationLock rejects uncertain scope', () => {
  clearAllQrTokens();
  const now = Date.parse('2026-12-21T10:00:00Z');
  const localToken = {
    credentialId: CREDENTIAL_A,
    cruiseId: CRUISE_A,
    bookingPassengerId: PASSENGER_A,
    qrToken: 'QR-tok',
    expiresAt: '2026-12-21T12:00:00Z',
    status: 'ACTIVE',
    scopeKey: 'k',
    expiresAtMs: Date.parse('2026-12-21T12:00:00Z'),
    issuedAtMs: now - 5_000,
  };

  // Auditor repro: ACTIVE metadata with missing server expiration MUST fail closed to UNCERTAIN
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: null, allowedActions: ['ROTATE_QR'] },
      localToken,
      now,
      { metadataFetchedAtMs: now },
    ),
    'UNCERTAIN',
  );

  // Auditor repro: acquireQrMutationLock MUST reject uncertain scope until reconciled
  const qrScope = { apiUrl: BACKEND, owner: USER_A, signedInAt: 1000, bookingId: BOOKING_A, cruiseId: CRUISE_A, bookingPassengerId: PASSENGER_A };
  markQrScopeUncertain(qrScope, 'issue', now);
  assert.equal(acquireQrMutationLock(qrScope, 'issue'), false);
  assert.equal(acquireQrMutationLock(qrScope, 'revoke'), false);
  clearQrScopeUncertain(qrScope);
  assert.equal(acquireQrMutationLock(qrScope, 'issue'), true);
  clearAllQrTokens();
});

test('MOB05-G0.4: GLB cache hit rejects already-aborted signal & evicts cached bytes when expectedByteLength differs', async () => {
  clearVerifiedGlbCache();
  const glb = makeValidGlb();
  const digest = sha256Hex(glb);
  const prev = useAuth.getState();

  try {
    useAuth.setState({
      status: 'authenticated',
      session: {
        accessToken: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.sig',
        expiresAt: Date.now() + 600_000,
        signedInAt: 1000,
        apiUrl: getApiUrl(),
        user: { id: USER_A, username: 'pax', role: 'PASSENGER', supplierId: null },
      },
    });

    // Populate cache
    await fetchAuthenticatedShipMapAssetBase64({
      bookingId: BOOKING_A,
      modelVersionId: MODEL_VER_A,
      expectedAssetSha256: digest,
      expectedByteLength: glb.byteLength,
      fetchImpl: async () => new Response(glb, { status: 200, headers: { 'X-Asset-Sha256': digest } }),
    });
    assert.equal(verifiedGlbCacheSize(), 1);

    // Already-aborted signal MUST NOT return cached bytes
    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(
      () =>
        fetchAuthenticatedShipMapAssetBase64({
          bookingId: BOOKING_A,
          modelVersionId: MODEL_VER_A,
          expectedAssetSha256: digest,
          expectedByteLength: glb.byteLength,
          signal: aborted.signal,
        }),
      /Đã hủy/,
    );

    // Mismatched expectedByteLength MUST evict invalid cache entry and fail on mismatch
    await assert.rejects(
      () =>
        fetchAuthenticatedShipMapAssetBase64({
          bookingId: BOOKING_A,
          modelVersionId: MODEL_VER_A,
          expectedAssetSha256: digest,
          expectedByteLength: glb.byteLength + 16,
          fetchImpl: async () => new Response(glb, { status: 200, headers: { 'X-Asset-Sha256': digest } }),
        }),
      /Kích thước thực tế/,
    );
    assert.equal(verifiedGlbCacheSize(), 0);
  } finally {
    useAuth.setState(prev);
    clearVerifiedGlbCache();
  }
});
