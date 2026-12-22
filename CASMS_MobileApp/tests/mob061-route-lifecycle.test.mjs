import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob061-route.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {};');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-model') return next(new URL('../src/features/auth/session-model.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/workspace-navigation') return next(new URL('../src/features/auth/workspace-navigation.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/offline-clean-core/passenger-offline-cache') return next(new URL('../src/features/offline-clean-core/passenger-offline-cache.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/offline-clean-core/ship-map-disk-cache') return next(new URL('../src/features/offline-clean-core/ship-map-disk-cache.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { api, ApiError } = await import('../src/lib/api/index.ts');
const { useAuth } = await import('../src/features/auth/session-store.ts');
const { __setVaultKeyStorageForTest, sha256Hex } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const { fetchPassengerWithEncryptedCache } = await import('../src/features/passenger-clean-core/passenger-clean-core-hooks.ts');
const { getPassengerTripDetailWithMeta } = await import('../src/features/passenger-clean-core/passenger-clean-core-api.ts');
const {
  __setProductionShipMapDiskCacheForTest,
  BoundedShipMapDiskCache,
  createInMemoryShipMapDiskAdapter,
} = await import('../src/features/offline-clean-core/ship-map-disk-cache.ts');
const {
  clearInMemoryGlbCacheOnly,
  fetchAuthenticatedShipMapAssetBase64,
} = await import('../src/features/passenger-clean-core/passenger-ship-map-api.ts');

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '11111111-1111-4111-8111-111111111112';
const BOOKING_A = '22222222-2222-4222-8222-222222222222';
const CRUISE_A = '33333333-3333-4333-8333-333333333333';
const MODEL_VER = '44444444-4444-4444-8444-444444444444';

function makeValidGlb() {
  const jsonBytes = Buffer.from(JSON.stringify({ asset: { version: '2.0' } }), 'utf8');
  const paddedLen = Math.ceil(jsonBytes.length / 4) * 4;
  const total = 12 + 8 + paddedLen;
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, paddedLen, true);
  view.setUint32(16, 0x4e4f534a, true);
  buf.set(jsonBytes, 20);
  for (let i = 20 + jsonBytes.length; i < total; i += 1) buf[i] = 0x20;
  return buf;
}

test('FIX-06, FIX-07 & FIX-18: passenger cache serves verified offline read, GLB disk cache survives memory clear, and trip detail attaches response-specific request metadata', async () => {
  const keys = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => keys.get(k) ?? null,
    setItemAsync: async (k, v) => { keys.set(k, v); },
    deleteItemAsync: async k => { keys.delete(k); },
  });
  const db = createInMemorySqliteDriver();
  __setSqliteDriverForTest(db.driver);

  const scopeA = { apiUrl: BACKEND, owner: USER_A, signedInAt: Date.now() };
  const scopeB = { apiUrl: BACKEND, owner: USER_B, signedInAt: Date.now() };

  // 1. FIX-06: Online fetch updates encrypted cache; offline network error loads USER_A cache; USER_B cannot read USER_A cache
  const onlineHome = await fetchPassengerWithEncryptedCache(scopeA, 'home', async () => ({ currentTripConflict: false }));
  assert.equal(onlineHome.currentTripConflict, false);
  await new Promise(r => setTimeout(r, 20));

  const offlineHomeA = await fetchPassengerWithEncryptedCache(scopeA, 'home', async () => {
    throw new ApiError('offline', 0, 'NETWORK_ERROR');
  });
  assert.equal(offlineHomeA.currentTripConflict, false);

  await assert.rejects(
    () =>
      fetchPassengerWithEncryptedCache(scopeB, 'home', async () => {
        throw new ApiError('offline', 0, 'NETWORK_ERROR');
      }),
    /offline/,
  );

  // 2. FIX-07: GLB disk cache survives memory cache clear (simulated restart) without a second network fetch
  const { adapter } = createInMemoryShipMapDiskAdapter();
  __setProductionShipMapDiskCacheForTest(new BoundedShipMapDiskCache(adapter));
  clearInMemoryGlbCacheOnly();

  const glb = makeValidGlb();
  const glbHash = sha256Hex(glb);
  useAuth.setState({
    status: 'authenticated',
    session: {
      accessToken: 'jwt-pax',
      expiresAt: Date.now() + 900_000,
      signedInAt: Date.now(),
      user: { id: USER_A, username: 'pax', role: 'PASSENGER', supplierId: null },
    },
  });

  let fetchCalls = 0;
  const firstB64 = await fetchAuthenticatedShipMapAssetBase64({
    bookingId: BOOKING_A,
    modelVersionId: MODEL_VER,
    expectedAssetSha256: glbHash,
    expectedByteLength: glb.byteLength,
    fetchImpl: async () => {
      fetchCalls += 1;
      return new Response(glb, {
        status: 200,
        headers: { 'X-Asset-Sha256': glbHash, 'Content-Length': String(glb.byteLength) },
      });
    },
  });
  assert.equal(fetchCalls, 1);
  await new Promise(r => setTimeout(r, 20));

  // Clear in-memory cache (simulating app restart) -> MUST hit private disk cache with 0 network calls!
  clearInMemoryGlbCacheOnly();
  const secondB64 = await fetchAuthenticatedShipMapAssetBase64({
    bookingId: BOOKING_A,
    modelVersionId: MODEL_VER,
    expectedAssetSha256: glbHash,
    expectedByteLength: glb.byteLength,
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error('must hit disk cache');
    },
  });
  assert.equal(fetchCalls, 1);
  assert.equal(secondB64, firstB64);

  // 3. FIX-18: getPassengerTripDetailWithMeta returns response-specific requestGeneration & requestStartedAtMs
  const origRequest = api.request;
  try {
    api.request = async () => ({
      bookingId: BOOKING_A,
      cruiseId: CRUISE_A,
      cruiseTitle: 'Voyage',
      itinerary: [],
      entitlements: [],
      menus: [],
      regulations: [],
      travelCompanions: [],
      managedCompanions: [],
    });
    const r1 = await getPassengerTripDetailWithMeta(BOOKING_A);
    const r2 = await getPassengerTripDetailWithMeta(BOOKING_A);
    assert.ok(r2.requestGeneration > r1.requestGeneration);
    assert.ok(r2.requestStartedAtMs >= r1.requestStartedAtMs);
  } finally {
    api.request = origRequest;
  }

  __setProductionShipMapDiskCacheForTest(null);
  __setSqliteDriverForTest(null);
  __setVaultKeyStorageForTest(null);
});
