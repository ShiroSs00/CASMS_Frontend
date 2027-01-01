import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob04-qr.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const memStorage = new Map();
globalThis.__mob04QrStorage = {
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
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob04QrStorage;');
    }
    if (specifier === '@/design-system') {
      return fx('export {};');
    }
    if (specifier === '@/lib/api') {
      return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    }
    if (specifier === '@/features/auth/session-store') {
      return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    }
    return next(specifier, ctx);
  },
});

const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');
const {
  clearAllQrTokens,
  issuePassengerQr,
  qrScopeKey,
  resolveQrDisplayState,
  revokePassengerQr,
  storeScopedQrToken,
  usePassengerQrTokenStore,
  validateQrIssueResponse,
} = await import('../src/features/passenger-clean-core/passenger-qr-api.ts');
const {
  assetAvailabilityLabel,
  clearVerifiedGlbCache,
  fetchAuthenticatedShipMapAssetBase64,
  getPassengerShipMap,
  sha256Hex,
  validateGlbBinary,
  validateShipMapResponse,
} = await import('../src/features/passenger-clean-core/passenger-ship-map-api.ts');
const { api, getApiUrl } = await import('../src/lib/api/index.ts');

const BOOKING_A = '11111111-1111-4111-8111-111111111111';
const BOOKING_B = '22222222-2222-4222-8222-222222222222';
const CRUISE_A = '33333333-3333-4333-8333-333333333333';
const PASSENGER_A = '44444444-4444-4444-8444-444444444444';
const CREDENTIAL_A = '55555555-5555-4555-8555-555555555555';
const SHIP_A = '66666666-6666-4666-8666-666666666666';
const MODEL_VER_A = '77777777-7777-4777-8777-777777777777';
const USER_A = '88888888-8888-4888-8888-888888888888';
const USER_B = '99999999-9999-4999-8999-999999999999';

function makeValidGlbBytes() {
  const jsonText = '{"asset":{"version":"2.0"}}';
  const rawJson = new TextEncoder().encode(jsonText);
  const paddedLen = Math.ceil(rawJson.length / 4) * 4;
  const totalLen = 12 + 8 + paddedLen;
  const bytes = new Uint8Array(totalLen);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true); // version 2
  view.setUint32(8, totalLen, true);
  view.setUint32(12, paddedLen, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  bytes.set(rawJson, 20);
  for (let i = rawJson.length; i < paddedLen; i++) bytes[20 + i] = 0x20;
  return bytes;
}

function makeAuthenticatedSession(userId = USER_A, signedInAt = 1_700_000_000_000) {
  return {
    accessToken: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.sig',
    expiresAt: Date.now() + 10 * 60_000,
    signedInAt,
    apiUrl: getApiUrl(),
    user: {
      id: userId,
      username: 'passenger_a',
      role: 'PASSENGER',
      supplierId: null,
    },
  };
}

test('MOB04-F01: validateQrIssueResponse enforces exact backend DTO and expected passengerId', () => {
  const futureIso = new Date(Date.now() + 3600_000).toISOString();
  const valid = validateQrIssueResponse(
    {
      credentialId: CREDENTIAL_A,
      cruiseId: CRUISE_A,
      bookingPassengerId: PASSENGER_A,
      qrToken: 'opaque-qr-token-from-be',
      expiresAt: futureIso,
      status: 'ACTIVE',
    },
    PASSENGER_A,
  );
  assert.equal(valid.qrToken, 'opaque-qr-token-from-be');
  assert.equal(valid.bookingPassengerId, PASSENGER_A);

  assert.throws(
    () =>
      validateQrIssueResponse(
        {
          credentialId: CREDENTIAL_A,
          cruiseId: CRUISE_A,
          bookingPassengerId: BOOKING_B,
          qrToken: 'opaque-qr-token',
          expiresAt: futureIso,
          status: 'ACTIVE',
        },
        PASSENGER_A,
      ),
    /không đúng định dạng/,
  );

  assert.throws(
    () =>
      validateQrIssueResponse(
        {
          credentialId: CREDENTIAL_A,
          cruiseId: CRUISE_A,
          bookingPassengerId: PASSENGER_A,
          qrToken: '   ',
          expiresAt: futureIso,
          status: 'ACTIVE',
        },
        PASSENGER_A,
      ),
    /không đúng định dạng/,
  );

  assert.throws(
    () =>
      validateQrIssueResponse(
        {
          credentialId: CREDENTIAL_A,
          cruiseId: CRUISE_A,
          bookingPassengerId: PASSENGER_A,
          qrToken: 'tok',
          expiresAt: 'not-a-date',
          status: 'ACTIVE',
        },
        PASSENGER_A,
      ),
    /không đúng định dạng/,
  );
});

test('MOB04-F02: resolveQrDisplayState covers all 6 lifecycle states and never displays expired local token', () => {
  const now = Date.parse('2026-12-21T10:00:00Z');
  const future = '2026-12-21T12:00:00Z';
  const past = '2026-12-21T09:00:00Z';

  assert.equal(resolveQrDisplayState(null, null, now), 'NOT_ELIGIBLE');
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: false, activeCredentialStatus: null, activeCredentialExpiresAt: null, allowedActions: [] },
      null,
      now,
    ),
    'NOT_ELIGIBLE',
  );
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: null, activeCredentialExpiresAt: null, allowedActions: ['ISSUE_QR'] },
      null,
      now,
    ),
    'NO_CREDENTIAL',
  );
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: 'REVOKED', activeCredentialExpiresAt: null, allowedActions: ['ISSUE_QR'] },
      null,
      now,
    ),
    'REVOKED',
  );
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: future, allowedActions: ['ISSUE_QR', 'REVOKE_QR'] },
      null,
      now,
    ),
    'ACTIVE_NO_RAW_TOKEN',
  );
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: future, allowedActions: ['ISSUE_QR', 'REVOKE_QR'] },
      {
        credentialId: CREDENTIAL_A,
        cruiseId: CRUISE_A,
        bookingPassengerId: PASSENGER_A,
        qrToken: 'valid-token',
        expiresAt: future,
        status: 'ACTIVE',
        scopeKey: 'k',
        expiresAtMs: Date.parse(future),
        issuedAtMs: now - 1000,
      },
      now,
    ),
    'ACTIVE_WITH_TOKEN',
  );
  assert.equal(
    resolveQrDisplayState(
      { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: past, allowedActions: ['ISSUE_QR'] },
      {
        credentialId: CREDENTIAL_A,
        cruiseId: CRUISE_A,
        bookingPassengerId: PASSENGER_A,
        qrToken: 'expired-token',
        expiresAt: past,
        status: 'ACTIVE',
        scopeKey: 'k',
        expiresAtMs: Date.parse(past),
        issuedAtMs: now - 1000,
      },
      now,
    ),
    'EXPIRED',
  );
});

test('MOB04-F02: QR token store isolates by scope and wipes completely on logout', async () => {
  clearAllQrTokens();
  const scopeA = {
    apiUrl: getApiUrl(),
    owner: USER_A,
    signedInAt: 1000,
    bookingId: BOOKING_A,
    bookingPassengerId: PASSENGER_A,
  };
  const scopeB = { ...scopeA, owner: USER_B };
  const entry = {
    credentialId: CREDENTIAL_A,
    cruiseId: CRUISE_A,
    bookingPassengerId: PASSENGER_A,
    qrToken: 'secret-token-A',
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    status: 'ACTIVE',
  };

  storeScopedQrToken(scopeA, entry);
  assert.equal(usePassengerQrTokenStore.getState().entries[qrScopeKey(scopeA)]?.qrToken, 'secret-token-A');
  assert.equal(usePassengerQrTokenStore.getState().entries[qrScopeKey(scopeB)], undefined);

  await authActions.logout();
  assert.equal(usePassengerQrTokenStore.getState().entries[qrScopeKey(scopeA)], undefined);
});

test('MOB04-F01: issuePassengerQr and revokePassengerQr call exact Clean Core endpoints and reject invalid UUIDs', async () => {
  const calls = [];
  const origRequest = api.request;
  api.request = async (path, opts) => {
    calls.push({ path, method: opts?.method });
    if (path.endsWith('/qr')) {
      return {
        credentialId: CREDENTIAL_A,
        cruiseId: CRUISE_A,
        bookingPassengerId: PASSENGER_A,
        qrToken: 'issued-token-123',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        status: 'ACTIVE',
      };
    }
    return undefined;
  };
  try {
    const res = await issuePassengerQr(BOOKING_A, PASSENGER_A);
    assert.equal(res.qrToken, 'issued-token-123');
    await revokePassengerQr(BOOKING_A, PASSENGER_A);

    assert.deepEqual(calls, [
      { path: `/bookings/${BOOKING_A}/passengers/${PASSENGER_A}/qr`, method: 'POST' },
      { path: `/bookings/${BOOKING_A}/passengers/${PASSENGER_A}/qr/revoke`, method: 'POST' },
    ]);

    await assert.rejects(() => issuePassengerQr('not-a-uuid', PASSENGER_A), /không hợp lệ/);
    await assert.rejects(() => revokePassengerQr(BOOKING_A, 'bad-id'), /không hợp lệ/);
  } finally {
    api.request = origRequest;
  }
});

test('MOB04-F03: validateShipMapResponse verifies bookingId, cruiseId, assetEndpointPath and arrays', () => {
  const validSha = 'a'.repeat(64);
  const sample = {
    bookingId: BOOKING_A,
    cruiseId: CRUISE_A,
    shipId: SHIP_A,
    shipModelId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    modelVersionId: MODEL_VER_A,
    shipCode: 'OCV-01',
    shipName: 'OceVie Explorer',
    manifestSha256: validSha,
    assetAvailability: 'AVAILABLE',
    assetSha256: validSha,
    assetByteLength: 12,
    assetEndpointPath: `/api/passenger/me/trips/${BOOKING_A}/ship-map/asset`,
    decks: [
      {
        deckCode: '5',
        ordinal: 5,
        displayName: 'Main Deck',
        areas: [
          {
            modelAreaId: '12121212-1212-4121-8121-121212121212',
            physicalAreaId: null,
            areaCode: 'deck5_dining',
            displayName: 'OceVie Dining',
            areaType: 'RESTAURANT',
            deckCode: '5',
            capacity: 120,
            geometryJson: null,
          },
        ],
      },
    ],
    cabinMarkers: [
      {
        bookingPassengerId: PASSENGER_A,
        label: 'Hành khách A',
        cabinCode: '501',
        cabinTypeName: 'Balcony',
        deckCode: '5',
        managedCompanion: false,
      },
    ],
    onboardServices: [
      {
        cruiseOfferingId: '13131313-1313-4131-8131-131313131313',
        benefitCategory: 'ONBOARD_SERVICE',
        offeringName: 'Spa',
        deckCode: '5',
        physicalAreaId: null,
        modelAreaId: '12121212-1212-4121-8121-121212121212',
        locationSummary: 'Deck 5',
        hasEntitlement: true,
        entitlementSource: 'SERVICE_PACKAGE',
        scheduledWindows: [],
      },
    ],
    shoreActivities: [
      {
        cruiseOfferingId: '14141414-1414-4141-8141-141414141414',
        offeringName: 'Ha Long Kayak',
        locationSummary: 'Titop Island',
        hasEntitlement: true,
        scheduledWindows: [],
      },
    ],
    cacheMetadata: null,
  };

  const validated = validateShipMapResponse(sample, BOOKING_A, CRUISE_A);
  assert.equal(validated.shipName, 'OceVie Explorer');
  assert.equal(validated.decks.length, 1);
  assert.equal(validated.shoreActivities.length, 1);

  assert.throws(() => validateShipMapResponse(sample, BOOKING_B, CRUISE_A), /bookingId/);
  assert.throws(() => validateShipMapResponse(sample, BOOKING_A, BOOKING_B), /cruiseId/);
  assert.throws(
    () => validateShipMapResponse({ ...sample, assetEndpointPath: 'https://evil.example/a.glb' }, BOOKING_A, CRUISE_A),
    /assetEndpointPath/,
  );
  assert.throws(
    () => validateShipMapResponse({ ...sample, decks: 'not-array' }, BOOKING_A, CRUISE_A),
    /decks/,
  );

  assert.equal(assetAvailabilityLabel('AVAILABLE'), 'Mô hình 3D sẵn sàng');
  assert.match(assetAvailabilityLabel('PASSENGER_SAFE_ASSET_PENDING'), /kiểm duyệt/);
  assert.match(assetAvailabilityLabel('NO_ASSET'), /chưa có mô hình 3D/);
});

test('MOB04-F05: sha256Hex matches RFC 6234 vectors and validateGlbBinary enforces magic, version, size and hash', () => {
  assert.equal(
    sha256Hex(new Uint8Array(0)),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  );
  assert.equal(
    sha256Hex(new TextEncoder().encode('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );

  const glb = makeValidGlbBytes();
  const digest = sha256Hex(glb);
  assert.equal(validateGlbBinary(glb, digest, 1024, glb.byteLength).sha256, digest);

  assert.throws(() => validateGlbBinary(glb, '0'.repeat(64), 1024), /SHA-256/);
  assert.throws(() => validateGlbBinary(glb, digest, 20), /vượt quá giới hạn/);

  const badMagic = new Uint8Array(glb);
  badMagic[0] = 0x00;
  assert.throws(() => validateGlbBinary(badMagic, sha256Hex(badMagic)), /GLB/);

  const badVersion = new Uint8Array(glb);
  new DataView(badVersion.buffer).setUint32(4, 1, true);
  assert.throws(() => validateGlbBinary(badVersion, sha256Hex(badVersion)), /GLB/);
});

test('MOB04-F05/F08: fetchAuthenticatedShipMapAssetBase64 sends Bearer, blocks redirects, verifies hash, caches & clears on logout', async () => {
  clearVerifiedGlbCache();
  const glb = makeValidGlbBytes();
  const digest = sha256Hex(glb);
  const session = makeAuthenticatedSession(USER_A, 1_700_000_000_000);

  const prevAuthState = useAuth.getState();
  let fetchCount = 0;
  let lastInit = null;
  let lastUrl = null;

  useAuth.setState({ status: 'authenticated', session });

  const mockFetch = async (url, init) => {
    fetchCount += 1;
    lastUrl = String(url);
    lastInit = init;
    return new Response(glb, {
      status: 200,
      headers: {
        'Content-Type': 'model/gltf-binary',
        'X-Asset-Sha256': digest,
        ETag: `"${digest}"`,
      },
    });
  };

  try {
    const first = await fetchAuthenticatedShipMapAssetBase64({
      bookingId: BOOKING_A,
      modelVersionId: MODEL_VER_A,
      expectedAssetSha256: digest,
      expectedByteLength: glb.byteLength,
      fetchImpl: mockFetch,
    });
    assert.ok(typeof first === 'string' && first.length > 0);
    assert.equal(fetchCount, 1);
    assert.ok(lastUrl.endsWith(`/passenger/me/trips/${BOOKING_A}/ship-map/asset`));
    assert.equal(lastInit.redirect, 'error');
    assert.equal(lastInit.headers.Authorization, `Bearer ${session.accessToken}`);

    // Second call hits in-memory verified cache
    const second = await fetchAuthenticatedShipMapAssetBase64({
      bookingId: BOOKING_A,
      modelVersionId: MODEL_VER_A,
      expectedAssetSha256: digest,
      expectedByteLength: glb.byteLength,
      fetchImpl: mockFetch,
    });
    assert.equal(second, first);
    assert.equal(fetchCount, 1);

    // Logout clears verified GLB cache
    await authActions.logout();
    useAuth.setState({ status: 'authenticated', session });
    await fetchAuthenticatedShipMapAssetBase64({
      bookingId: BOOKING_A,
      modelVersionId: MODEL_VER_A,
      expectedAssetSha256: digest,
      expectedByteLength: glb.byteLength,
      fetchImpl: mockFetch,
    });
    assert.equal(fetchCount, 2);

    // Tampered X-Asset-Sha256 header rejected
    clearVerifiedGlbCache();
    await assert.rejects(
      () =>
        fetchAuthenticatedShipMapAssetBase64({
          bookingId: BOOKING_A,
          modelVersionId: MODEL_VER_A,
          expectedAssetSha256: digest,
          fetchImpl: async () =>
            new Response(glb, {
              status: 200,
              headers: { 'X-Asset-Sha256': 'f'.repeat(64) },
            }),
        }),
      /X-Asset-Sha256/,
    );

    // Unauthenticated session rejected before network call
    useAuth.setState({ status: 'anonymous', session: null });
    await assert.rejects(
      () =>
        fetchAuthenticatedShipMapAssetBase64({
          bookingId: BOOKING_A,
          modelVersionId: MODEL_VER_A,
          expectedAssetSha256: digest,
          fetchImpl: mockFetch,
        }),
      /hết hạn/,
    );
  } finally {
    useAuth.setState(prevAuthState);
    clearVerifiedGlbCache();
  }
});

test('MOB04-F03: getPassengerShipMap calls exact authenticated endpoint /passenger/me/trips/{bookingId}/ship-map', async () => {
  let calledPath = null;
  const origRequest = api.request;
  api.request = async path => {
    calledPath = path;
    return {
      bookingId: BOOKING_A,
      cruiseId: CRUISE_A,
      shipId: SHIP_A,
      shipModelId: null,
      modelVersionId: null,
      shipCode: 'OCV-01',
      shipName: 'OceVie',
      manifestSha256: null,
      assetAvailability: 'NO_ASSET',
      assetSha256: null,
      assetByteLength: null,
      assetEndpointPath: null,
      decks: [],
      cabinMarkers: [],
      onboardServices: [],
      shoreActivities: [],
      cacheMetadata: null,
    };
  };
  try {
    const map = await getPassengerShipMap(BOOKING_A, CRUISE_A);
    assert.equal(calledPath, `/passenger/me/trips/${BOOKING_A}/ship-map`);
    assert.equal(map.assetAvailability, 'NO_ASSET');
  } finally {
    api.request = origRequest;
  }
});

test('V3-F10/F13: resolveShipMapErrorCopy sanitizes contract/auth/offline errors and qrStatePill uses user-facing ACTIVE_NO_RAW_TOKEN copy', async () => {
  const { ApiError } = await import('../src/lib/api/index.ts');
  const { resolveShipMapErrorCopy } = await import('../src/features/passenger-clean-core/ship-map-view-model.ts');
  const { qrStatePill } = await import('../src/features/passenger-clean-core/passenger-qr-view-model.ts');

  const contractErr = new ApiError('Dữ liệu từ máy chủ không đúng định dạng (assetByteLength > 25165824).', 502, 'CONTRACT_VIOLATION');
  const contractCopy = resolveShipMapErrorCopy(contractErr);
  assert.match(contractCopy.message, /Bản đồ tàu chưa sẵn sàng/);
  assert.doesNotMatch(contractCopy.message, /assetByteLength|25165824|502|CONTRACT_VIOLATION/);

  const offlineCopy = resolveShipMapErrorCopy(new ApiError('offline', 0, 'OFFLINE_SHIP_MAP_UNAVAILABLE'), true);
  assert.equal(offlineCopy.message, 'Chưa có sơ đồ đã lưu cho chuyến này.');

  const forbiddenCopy = resolveShipMapErrorCopy(new ApiError('Forbidden /secret/path', 403, 'FORBIDDEN'));
  assert.doesNotMatch(forbiddenCopy.message, /\/secret\/path|403/);

  const unknownCopy = resolveShipMapErrorCopy(new Error('raw internal stack detail'));
  assert.doesNotMatch(unknownCopy.message, /raw internal stack detail/);

  const pill = qrStatePill('ACTIVE_NO_RAW_TOKEN');
  assert.equal(pill.label, 'Thẻ còn hiệu lực');
  assert.equal(pill.live, false);
});
