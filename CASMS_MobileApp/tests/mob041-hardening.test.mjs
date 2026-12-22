import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob041.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const memStorage = new Map();
globalThis.__mob041Storage = {
  getItemAsync: async (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItemAsync: async (k, v) => { memStorage.set(k, v); },
  deleteItemAsync: async (k) => { memStorage.delete(k); },
};

const fx = (src) => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') {
      return fx("export const Platform = { OS: 'android' };");
    }
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob041Storage;');
    }
    if (specifier === '@/lib/api') {
      return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    }
    if (specifier === '@/features/auth/session-store') {
      return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    }
    if (specifier === '@/features/auth/workspace-navigation') {
      return next(new URL('../src/features/auth/workspace-navigation.ts', import.meta.url).href, ctx);
    }
    return next(specifier, ctx);
  },
});

const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');
const { getApiUrl } = await import('../src/lib/api/index.ts');
const { runInVerifiedPassengerScope } = await import('../src/features/passenger-clean-core/passenger-clean-core-hooks.ts');
const {
  validateBookingDetailResponse,
  validateMyBookingsListResponse,
  validatePassengerHomeResponse,
  validatePersonalTripsListResponse,
  validateProfileResponse,
  validateTripDetailResponse,
} = await import('../src/features/passenger-clean-core/passenger-clean-core-api.ts');
const {
  acquireQrMutationLock,
  clearAllQrTokens,
  clearQrScopeUncertain,
  markQrScopeUncertain,
  purgeExpiredQrTokens,
  qrScopeKey,
  releaseQrMutationLock,
  resolveQrDisplayState,
  storeScopedQrToken,
  usePassengerQrTokenStore,
  validateQrIssueResponse,
} = await import('../src/features/passenger-clean-core/passenger-qr-api.ts');
const {
  clearVerifiedGlbCache,
  fetchAuthenticatedShipMapAssetBase64,
  resolveAreaNodeCandidate,
  sha256Hex,
  validateGlbBinary,
  validateShipMapResponse,
  verifiedGlbCacheSize,
} = await import('../src/features/passenger-clean-core/passenger-ship-map-api.ts');
const { setScopedBookingId, useSelectedTrip } = await import('../src/features/passenger-clean-core/passenger-trip-store.ts');

const BOOKING_A = '11111111-1111-4111-8111-111111111111';
const BOOKING_B = '22222222-2222-4222-8222-222222222222';
const CRUISE_A = '33333333-3333-4333-8333-333333333333';
const CRUISE_B = '34343434-3434-4343-8343-343434343434';
const PASSENGER_A = '44444444-4444-4444-8444-444444444444';
const CREDENTIAL_A = '55555555-5555-4555-8555-555555555555';
const SHIP_A = '66666666-6666-4666-8666-666666666666';
const MODEL_VER_A = '77777777-7777-4777-8777-777777777777';
const MODEL_VER_B = '78787878-7878-4787-8787-787878787878';
const USER_A = '88888888-8888-4888-8888-888888888888';
const USER_B = '99999999-9999-4999-8999-999999999999';

function makeValidGlb(jsonPayload = '{"asset":{"version":"2.0"}}') {
  const rawJson = new TextEncoder().encode(jsonPayload);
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

function makeSession(userId = USER_A, signedInAt = 1_700_000_000_000, expiresOffsetMs = 600_000) {
  return {
    accessToken: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.sig',
    expiresAt: Date.now() + expiresOffsetMs,
    signedInAt,
    apiUrl: getApiUrl(),
    user: { id: userId, username: 'pax', role: 'PASSENGER', supplierId: null },
  };
}

function baseShipMap() {
  const sha = 'a'.repeat(64);
  return {
    bookingId: BOOKING_A,
    cruiseId: CRUISE_A,
    shipId: SHIP_A,
    shipModelId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    modelVersionId: MODEL_VER_A,
    shipCode: 'OCV-01',
    shipName: 'OceVie',
    manifestSha256: sha,
    assetAvailability: 'AVAILABLE',
    assetSha256: sha,
    assetByteLength: 48,
    assetEndpointPath: `/api/passenger/me/trips/${BOOKING_A}/ship-map/asset`,
    decks: [],
    cabinMarkers: [],
    onboardServices: [],
    shoreActivities: [],
    cacheMetadata: null,
  };
}

test('FIX-R01: runInVerifiedPassengerScope rejects expired scope, logout during request, and account switch', async () => {
  const prev = useAuth.getState();
  try {
    const scopeA = { apiUrl: getApiUrl(), owner: USER_A, signedInAt: 1000 };

    // Expired before request
    useAuth.setState({ status: 'authenticated', session: makeSession(USER_A, 1000, -1000) });
    await assert.rejects(() => runInVerifiedPassengerScope(scopeA, async () => 'ok'), /không còn hợp lệ/);

    // Logout during in-flight request
    useAuth.setState({ status: 'authenticated', session: makeSession(USER_A, 1000, 600_000) });
    await assert.rejects(
      () =>
        runInVerifiedPassengerScope(scopeA, async () => {
          useAuth.setState({ status: 'signed-out', session: null });
          return 'stale-data';
        }),
      /đã thay đổi hoặc hết hạn/,
    );

    // Account switch during in-flight request
    useAuth.setState({ status: 'authenticated', session: makeSession(USER_A, 1000, 600_000) });
    await assert.rejects(
      () =>
        runInVerifiedPassengerScope(scopeA, async () => {
          useAuth.setState({ status: 'authenticated', session: makeSession(USER_B, 2000, 600_000) });
          return 'stale-data';
        }),
      /đã thay đổi hoặc hết hạn/,
    );
  } finally {
    useAuth.setState(prev);
  }
});

test('FIX-R02: strict DTO & ownership validation rejects malformed collections, wrong booker, and wrong profile owner', () => {
  // Valid empty arrays remain accepted
  assert.deepEqual(validatePersonalTripsListResponse([]), []);
  assert.deepEqual(validateMyBookingsListResponse([], USER_A), []);
  assert.equal(validatePassengerHomeResponse({ currentTripConflict: false, profile: null, currentTrip: null, nearestUpcomingTrip: null }).currentTripConflict, false);

  // Reject malformed nested elements
  assert.throws(() => validatePersonalTripsListResponse([null]), /trip-list-item/);
  assert.throws(() => validateMyBookingsListResponse([null]), /booking-detail/);
  assert.throws(() => validatePassengerHomeResponse({ currentTripConflict: 'yes' }), /home-conflict-flag/);

  // Reject participant reading another user's booker-only BookingDetail
  assert.throws(
    () =>
      validateBookingDetailResponse(
        { id: BOOKING_A, bookerUserId: USER_B, rooms: [], passengers: [] },
        BOOKING_A,
        USER_A,
      ),
    /booking-owner-mismatch/,
  );

  // Reject profile mutation response for wrong user
  assert.throws(
    () => validateProfileResponse({ userId: USER_B, username: 'b', revision: 1 }, USER_A),
    /profile-owner-mismatch/,
  );

  // Reject malformed nested qrMetadata & usageHistory events
  assert.throws(
    () =>
      validateTripDetailResponse(
        {
          bookingId: BOOKING_A,
          cruiseId: CRUISE_A,
          cruiseTitle: 'Trip',
          itinerary: [],
          entitlements: [],
          menus: [],
          regulations: [],
          travelCompanions: [],
          managedCompanions: [],
          qrMetadata: { qrIssuanceEligible: 'yes', allowedActions: [] },
        },
        BOOKING_A,
      ),
    /qrMetadata/,
  );
});

test('FIX-R03: QR state machine fixes all 3 auditor reproductions + freshness + fail-closed unknown status', () => {
  const now = Date.parse('2026-12-21T10:00:00Z');
  const exp1 = '2026-12-21T12:00:00Z';
  const exp2 = '2026-12-21T15:00:00Z';

  const activeLocal = {
    credentialId: CREDENTIAL_A,
    cruiseId: CRUISE_A,
    bookingPassengerId: PASSENGER_A,
    qrToken: 'QR-validtoken',
    expiresAt: exp1,
    status: 'ACTIVE',
    scopeKey: 'k',
    expiresAtMs: Date.parse(exp1),
    issuedAtMs: now - 5_000,
  };

  // Auditor Repro #1: server status = null, stale local token exists -> MUST be NO_CREDENTIAL
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: null, activeCredentialExpiresAt: null, allowedActions: ['ISSUE_QR'] },
      activeLocal,
      now,
      { metadataFetchedAtMs: now },
    ),
    'NO_CREDENTIAL',
  );

  // Auditor Repro #2: local expiration differs from server expiration -> MUST NOT show contradicted local token
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: exp2, allowedActions: ['ISSUE_QR', 'REVOKE_QR'] },
      activeLocal,
      now,
      { metadataFetchedAtMs: now },
    ),
    'ACTIVE_NO_RAW_TOKEN',
  );

  // Auditor Repro #3: local token status = REVOKED -> MUST NOT return ACTIVE_WITH_TOKEN
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: exp1, allowedActions: ['ISSUE_QR', 'REVOKE_QR'] },
      { ...activeLocal, status: 'REVOKED' },
      now,
      { metadataFetchedAtMs: now },
    ),
    'ACTIVE_NO_RAW_TOKEN',
  );

  // Freshly issued token pending metadata refresh (issuedAtMs > metadataFetchedAtMs) stays ACTIVE_WITH_TOKEN
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: null, activeCredentialExpiresAt: null, allowedActions: ['ISSUE_QR'] },
      { ...activeLocal, issuedAtMs: now + 100 },
      now,
      { metadataFetchedAtMs: now - 10_000 },
    ),
    'ACTIVE_WITH_TOKEN',
  );

  // Unknown server status & malformed expiresAt fail closed to UNCERTAIN
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: 'UNKNOWN_SERVER_STATUS', activeCredentialExpiresAt: exp1, allowedActions: [] },
      activeLocal,
      now,
    ),
    'UNCERTAIN',
  );
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: 'not-a-date', allowedActions: [] },
      activeLocal,
      now,
    ),
    'UNCERTAIN',
  );

  // validateQrIssueResponse rejects wrong cruiseId and non-ACTIVE status
  assert.throws(
    () =>
      validateQrIssueResponse(
        { credentialId: CREDENTIAL_A, cruiseId: CRUISE_B, bookingPassengerId: PASSENGER_A, qrToken: 'QR-abc', expiresAt: exp1, status: 'ACTIVE' },
        PASSENGER_A,
        CRUISE_A,
      ),
    /không đúng định dạng/,
  );
  assert.throws(
    () =>
      validateQrIssueResponse(
        { credentialId: CREDENTIAL_A, cruiseId: CRUISE_A, bookingPassengerId: PASSENGER_A, qrToken: 'QR-abc', expiresAt: exp1, status: 'REVOKED' },
        PASSENGER_A,
        CRUISE_A,
      ),
    /không đúng định dạng/,
  );
});

test('FIX-R04: shared mutation lock, uncertain mutation hides stale QR, and expired tokens are purged', () => {
  clearAllQrTokens();
  const qrScope = {
    apiUrl: BACKEND,
    owner: USER_A,
    signedInAt: 1000,
    bookingId: BOOKING_A,
    cruiseId: CRUISE_A,
    bookingPassengerId: PASSENGER_A,
  };
  const key = qrScopeKey(qrScope);

  // Shared lock prevents duplicate mutations across unmount/remount
  assert.equal(acquireQrMutationLock(qrScope, 'issue'), true);
  assert.equal(acquireQrMutationLock(qrScope, 'issue'), false);
  assert.equal(acquireQrMutationLock(qrScope, 'revoke'), false);
  releaseQrMutationLock(qrScope);
  assert.equal(acquireQrMutationLock(qrScope, 'revoke'), true);
  releaseQrMutationLock(qrScope);

  // Uncertain reissue removes old local token and marks scope uncertain until reconciled
  storeScopedQrToken(qrScope, {
    credentialId: CREDENTIAL_A,
    cruiseId: CRUISE_A,
    bookingPassengerId: PASSENGER_A,
    qrToken: 'QR-old',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    status: 'ACTIVE',
  });
  assert.ok(usePassengerQrTokenStore.getState().entries[key]);
  markQrScopeUncertain(qrScope, 'issue');
  assert.equal(usePassengerQrTokenStore.getState().entries[key], undefined);
  assert.equal(usePassengerQrTokenStore.getState().uncertain[key]?.action, 'issue');
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: new Date(Date.now() + 60_000).toISOString(), allowedActions: ['ISSUE_QR'] },
      null,
      Date.now(),
      { uncertain: true },
    ),
    'UNCERTAIN',
  );
  clearQrScopeUncertain(qrScope);
  assert.equal(usePassengerQrTokenStore.getState().uncertain[key], undefined);

  // Expired entries are purged from store
  const soonExp = new Date(Date.now() + 5000).toISOString();
  storeScopedQrToken(qrScope, {
    credentialId: CREDENTIAL_A,
    cruiseId: CRUISE_A,
    bookingPassengerId: PASSENGER_A,
    qrToken: 'QR-soon',
    expiresAt: soonExp,
    status: 'ACTIVE',
  });
  purgeExpiredQrTokens(Date.parse(soonExp) + 1);
  assert.equal(usePassengerQrTokenStore.getState().entries[key], undefined);
});

test('FIX-R06: validateShipMapResponse rejects nested nulls, bad geometry, unknown availability, and non-canonical asset path', () => {
  const valid = baseShipMap();
  assert.equal(validateShipMapResponse(valid, BOOKING_A, CRUISE_A).bookingId, BOOKING_A);

  assert.throws(() => validateShipMapResponse({ ...valid, decks: [null] }, BOOKING_A, CRUISE_A), /deck-item/);
  assert.throws(() => validateShipMapResponse({ ...valid, cabinMarkers: [null] }, BOOKING_A, CRUISE_A), /cabin-marker/);
  assert.throws(() => validateShipMapResponse({ ...valid, onboardServices: [null] }, BOOKING_A, CRUISE_A), /onboard-service/);
  assert.throws(() => validateShipMapResponse({ ...valid, shoreActivities: [null] }, BOOKING_A, CRUISE_A), /shore-activity/);
  assert.throws(() => validateShipMapResponse({ ...valid, assetAvailability: 'INVENTED_STATE' }, BOOKING_A, CRUISE_A), /assetAvailability/);
  assert.throws(
    () => validateShipMapResponse({ ...valid, assetEndpointPath: `/api/passenger/me/trips/${BOOKING_B}/ship-map/asset` }, BOOKING_A, CRUISE_A),
    /assetEndpointPath/,
  );
  assert.throws(
    () =>
      validateShipMapResponse(
        {
          ...valid,
          decks: [
            {
              deckCode: '5',
              ordinal: 5,
              displayName: 'Main',
              areas: [
                {
                  modelAreaId: '12121212-1212-4121-8121-121212121212',
                  physicalAreaId: null,
                  areaCode: 'a1',
                  displayName: 'Area 1',
                  areaType: 'LOUNGE',
                  deckCode: '5',
                  capacity: 50,
                  geometryJson: 'malformed-primitive-string',
                },
              ],
            },
          ],
        },
        BOOKING_A,
        CRUISE_A,
      ),
    /area-geometryJson/,
  );
});

test('FIX-R07/R08: structural GLB 2.0 validation, mandatory X-Asset-Sha256, expiry/logout/abort rejection, and bounded 1-entry cache', async () => {
  clearVerifiedGlbCache();
  const glb = makeValidGlb();
  const digest = sha256Hex(glb);

  // Valid minimal GLB 2.0 passes
  assert.equal(validateGlbBinary(glb, digest, 1024, glb.byteLength).byteLength, glb.byteLength);

  // 12-byte header-only buffer is REJECTED
  const headerOnly = new Uint8Array(12);
  new DataView(headerOnly.buffer).setUint32(0, 0x46546c67, true);
  new DataView(headerOnly.buffer).setUint32(4, 2, true);
  new DataView(headerOnly.buffer).setUint32(8, 12, true);
  assert.throws(() => validateGlbBinary(headerOnly, sha256Hex(headerOnly)), /ASSET_CORRUPT|thiếu dữ liệu/);

  // Declared total length mismatch is REJECTED
  const badLen = new Uint8Array(glb);
  new DataView(badLen.buffer).setUint32(8, glb.byteLength + 100, true);
  assert.throws(() => validateGlbBinary(badLen, sha256Hex(badLen)), /Độ dài khai báo/);

  // Actual byte length mismatching manifest expectedByteLength is REJECTED
  assert.throws(() => validateGlbBinary(glb, digest, 1024, glb.byteLength + 4), /Kích thước thực tế/);

  // Non-JSON first chunk is REJECTED
  const badChunk = new Uint8Array(glb);
  new DataView(badChunk.buffer).setUint32(16, 0x004e4942, true);
  assert.throws(() => validateGlbBinary(badChunk, sha256Hex(badChunk)), /JSON chunk/);

  const prev = useAuth.getState();
  try {
    useAuth.setState({ status: 'authenticated', session: makeSession(USER_A, 1000, 600_000) });

    // Missing mandatory X-Asset-Sha256 header is REJECTED
    await assert.rejects(
      () =>
        fetchAuthenticatedShipMapAssetBase64({
          bookingId: BOOKING_A,
          modelVersionId: MODEL_VER_A,
          expectedAssetSha256: digest,
          expectedByteLength: glb.byteLength,
          fetchImpl: async () => new Response(glb, { status: 200 }),
        }),
      /X-Asset-Sha256/,
    );
    assert.equal(verifiedGlbCacheSize(), 0);

    // Session expires during download -> REJECTED and NOT cached
    await assert.rejects(
      () =>
        fetchAuthenticatedShipMapAssetBase64({
          bookingId: BOOKING_A,
          modelVersionId: MODEL_VER_A,
          expectedAssetSha256: digest,
          expectedByteLength: glb.byteLength,
          fetchImpl: async () => {
            useAuth.setState({ status: 'authenticated', session: makeSession(USER_A, 1000, -100) });
            return new Response(glb, { status: 200, headers: { 'X-Asset-Sha256': digest } });
          },
        }),
      /thay đổi hoặc hết hạn/,
    );
    assert.equal(verifiedGlbCacheSize(), 0);

    // Aborted download -> REJECTED and NOT cached
    useAuth.setState({ status: 'authenticated', session: makeSession(USER_A, 1000, 600_000) });
    const ac = new AbortController();
    await assert.rejects(
      () =>
        fetchAuthenticatedShipMapAssetBase64({
          bookingId: BOOKING_A,
          modelVersionId: MODEL_VER_A,
          expectedAssetSha256: digest,
          expectedByteLength: glb.byteLength,
          signal: ac.signal,
          fetchImpl: async () => {
            ac.abort();
            return new Response(glb, { status: 200, headers: { 'X-Asset-Sha256': digest } });
          },
        }),
      /Đã hủy/,
    );
    assert.equal(verifiedGlbCacheSize(), 0);

    // Bounded 1-entry cache evicts previous model and wipes on logout
    await fetchAuthenticatedShipMapAssetBase64({
      bookingId: BOOKING_A,
      modelVersionId: MODEL_VER_A,
      expectedAssetSha256: digest,
      expectedByteLength: glb.byteLength,
      fetchImpl: async () => new Response(glb, { status: 200, headers: { 'X-Asset-Sha256': digest } }),
    });
    assert.equal(verifiedGlbCacheSize(), 1);
    await fetchAuthenticatedShipMapAssetBase64({
      bookingId: BOOKING_B,
      modelVersionId: MODEL_VER_B,
      expectedAssetSha256: digest,
      expectedByteLength: glb.byteLength,
      fetchImpl: async () => new Response(glb, { status: 200, headers: { 'X-Asset-Sha256': digest } }),
    });
    assert.equal(verifiedGlbCacheSize(), 1);
    await authActions.logout();
    assert.equal(verifiedGlbCacheSize(), 0);
  } finally {
    useAuth.setState(prev);
    clearVerifiedGlbCache();
  }
});

test('FIX-R10 & FIX-R11: area node resolution prefers geometryJson.nodeName & trip switch increments selectionSeq', () => {
  assert.equal(
    resolveAreaNodeCandidate({
      modelAreaId: '12121212-1212-4121-8121-121212121212',
      physicalAreaId: null,
      areaCode: 'fallback_code',
      displayName: 'Dining',
      areaType: 'RESTAURANT',
      deckCode: '5',
      capacity: 100,
      geometryJson: { nodeName: 'Mesh_Deck5_Dining' },
    }),
    'Mesh_Deck5_Dining',
  );
  assert.equal(
    resolveAreaNodeCandidate({
      modelAreaId: '12121212-1212-4121-8121-121212121212',
      physicalAreaId: null,
      areaCode: 'fallback_code',
      displayName: 'Dining',
      areaType: 'RESTAURANT',
      deckCode: '5',
      capacity: 100,
      geometryJson: null,
    }),
    'fallback_code',
  );

  const scope = { apiUrl: BACKEND, owner: USER_A, signedInAt: 1000 };
  setScopedBookingId(scope, BOOKING_A);
  const seqA1 = useSelectedTrip.getState().selectionSeq;
  setScopedBookingId(scope, BOOKING_B);
  setScopedBookingId(scope, BOOKING_A);
  const seqA2 = useSelectedTrip.getState().selectionSeq;
  assert.ok(seqA2 > seqA1, 'Returning to Trip A must advance selectionSeq so old entitlement sheet never reopens');
});
