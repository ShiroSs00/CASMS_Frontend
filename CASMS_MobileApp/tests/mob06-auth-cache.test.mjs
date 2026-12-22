import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob06-g1.invalid/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {};');
    }
    if (specifier === 'expo-crypto') {
      return fx('import { randomBytes } from "node:crypto"; export const getRandomBytes = (n) => new Uint8Array(randomBytes(n));');
    }
    if (specifier === 'expo-sqlite') {
      return fx('export async function openDatabaseAsync() { throw new Error("mock"); }');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { evaluateHumanOfflineAuthority } = await import('../src/features/offline-clean-core/offline-auth-cache.ts');
const { __setVaultKeyStorageForTest, sha256Hex } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  clearPassengerOfflineCache,
  loadEncryptedPassengerCache,
  loadOfflinePassengerQrCache,
  saveEncryptedPassengerCache,
  saveOfflinePassengerQrCache,
} = await import('../src/features/offline-clean-core/passenger-offline-cache.ts');
const {
  BoundedShipMapDiskCache,
  createInMemoryShipMapDiskAdapter,
} = await import('../src/features/offline-clean-core/ship-map-disk-cache.ts');

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const BOOKING_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CRUISE_A = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PAX_A = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const SHIP_A = '11111111-1111-4111-8111-111111111111';

function makeValidGlb(payloadSize = 16) {
  const total = 12 + payloadSize;
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  for (let i = 12; i < total; i += 1) buf[i] = i & 0xff;
  return buf;
}

test('G1.1: first-time offline login denied; previously authenticated offline resume allowed while valid; expired locks privileged features', () => {
  const now = 10_000_000;
  // First-time offline login -> denied
  const anonOffline = evaluateHumanOfflineAuthority({
    isOnline: false,
    authStatus: 'anonymous',
    session: null,
    nowMs: now,
  });
  assert.equal(anonOffline.state, 'ONLINE_AUTH_REQUIRED');
  assert.equal(anonOffline.canAccessOfflineReadCache, false);
  assert.equal(anonOffline.canCaptureOfflineEvents, false);

  const session = {
    accessToken: 'jwt-redacted',
    expiresAt: now + 60_000,
    signedInAt: now - 10_000,
    user: { id: USER_A, username: 'pax_a', role: 'PASSENGER', supplierId: null },
  };

  // Previously authenticated offline resume -> valid
  const offlineValid = evaluateHumanOfflineAuthority({
    isOnline: false,
    authStatus: 'restore-unavailable',
    session,
    nowMs: now,
  });
  assert.equal(offlineValid.state, 'OFFLINE_RESUMED_VALID');
  assert.equal(offlineValid.canAccessOfflineReadCache, true);
  assert.equal(offlineValid.canPerformOnlineMutations, false);

  // Expired offline authorization -> locked
  const offlineExpired = evaluateHumanOfflineAuthority({
    isOnline: false,
    authStatus: 'expired',
    session: { ...session, expiresAt: now - 1000 },
    hasPreviouslyVerifiedOfflineGrant: false,
    nowMs: now,
  });
  assert.equal(offlineExpired.state, 'OFFLINE_AUTHORIZATION_EXPIRED');
  assert.equal(offlineExpired.canAccessOfflineReadCache, false);
  assert.equal(offlineExpired.canCaptureOfflineEvents, false);
});

test('G1.3: encrypted passenger read cache & offline QR policy isolate accounts and never expose expired/uncertain QR', async () => {
  const keys = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => keys.get(k) ?? null,
    setItemAsync: async (k, v) => { keys.set(k, v); },
    deleteItemAsync: async k => { keys.delete(k); },
  });
  const db = createInMemorySqliteDriver();
  __setSqliteDriverForTest(db.driver);

  const scopeA = { apiUrl: BACKEND, ownerUserId: USER_A };
  const scopeB = { apiUrl: BACKEND, ownerUserId: USER_B };

  await saveEncryptedPassengerCache(scopeA, 'trip:current', { cruiseTitle: 'Ha Long Heritage' });
  const loadedA = await loadEncryptedPassengerCache(scopeA, 'trip:current');
  assert.equal(loadedA?.data.cruiseTitle, 'Ha Long Heritage');
  assert.ok(loadedA?.staleNotice.includes('ngoại tuyến'));

  // Account B cannot read Account A's cache
  const loadedB = await loadEncryptedPassengerCache(scopeB, 'trip:current');
  assert.equal(loadedB, null);

  // Uncertain or expired QR cannot be cached
  await assert.rejects(
    () =>
      saveOfflinePassengerQrCache(
        scopeA,
        {
          bookingId: BOOKING_A,
          cruiseId: CRUISE_A,
          bookingPassengerId: PAX_A,
          qrToken: 'QR-secret-1',
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          expiresAtMs: Date.now() + 60_000,
          status: 'ACTIVE',
        },
        { isUncertain: true },
      ),
    /chưa xác minh/,
  );

  // Valid active QR caches encrypted & returns explicit offline disclaimer
  const expMs = Date.now() + 60_000;
  await saveOfflinePassengerQrCache(scopeA, {
    bookingId: BOOKING_A,
    cruiseId: CRUISE_A,
    bookingPassengerId: PAX_A,
    qrToken: 'QR-secret-active',
    expiresAt: new Date(expMs).toISOString(),
    expiresAtMs: expMs,
    status: 'ACTIVE',
  });
  const cachedQr = await loadOfflinePassengerQrCache(scopeA, BOOKING_A, PAX_A);
  assert.equal(cachedQr?.entry.qrToken, 'QR-secret-active');
  assert.ok(cachedQr?.disclaimer.includes('không đảm bảo máy chủ'));

  // After expiration -> returns null
  const expiredQr = await loadOfflinePassengerQrCache(scopeA, BOOKING_A, PAX_A, expMs + 1000);
  assert.equal(expiredQr, null);

  await clearPassengerOfflineCache(scopeA);
  assert.equal(await loadEncryptedPassengerCache(scopeA, 'trip:current'), null);

  __setSqliteDriverForTest(null);
  __setVaultKeyStorageForTest(null);
});

test('G1.4: bounded ship-map disk cache enforces host authorization, SHA-256, corruption eviction, atomic abort cleanup, and LRU budget', async () => {
  const { adapter, files } = createInMemoryShipMapDiskAdapter();
  const cache = new BoundedShipMapDiskCache(adapter, { maxBytes: 80, maxEntries: 2 });

  const glb1 = makeValidGlb(20); // 32 bytes
  const glb2 = makeValidGlb(20); // 32 bytes
  const glb3 = makeValidGlb(20); // 32 bytes

  const desc1 = {
    apiUrl: BACKEND,
    ownerUserId: USER_A,
    shipId: SHIP_A,
    assetUrl: `${BACKEND}/ships/${SHIP_A}/model-v1.glb`,
    modelVersion: 'v1',
    expectedByteLength: glb1.byteLength,
    expectedSha256Hex: sha256Hex(glb1),
  };

  // Unauthorized host rejected
  await assert.rejects(
    () => cache.storeVerifiedAssetAtomically({ ...desc1, assetUrl: 'https://evil.invalid/model.glb' }, glb1),
    /không thuộc máy chủ/,
  );

  // Interrupted download cleans temp file and does not publish
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(() => cache.storeVerifiedAssetAtomically(desc1, glb1, ac.signal), /hủy/);
  assert.equal(files.size, 0);

  // Valid store & verified read
  const path1 = await cache.storeVerifiedAssetAtomically(desc1, glb1);
  const hit1 = await cache.readVerifiedCachedAsset(desc1);
  assert.equal(hit1?.byteLength, glb1.byteLength);

  // Cross-account reuse blocked
  const hitOtherUser = await cache.readVerifiedCachedAsset({ ...desc1, ownerUserId: USER_B });
  assert.equal(hitOtherUser, null);

  // Corrupt disk bytes -> evicted on read
  files.get(path1).bytes[15] ^= 0xff;
  const corruptRead = await cache.readVerifiedCachedAsset(desc1);
  assert.equal(corruptRead, null);
  assert.equal(files.has(path1), false);

  // Bounded LRU eviction (maxEntries = 2)
  await cache.storeVerifiedAssetAtomically(desc1, glb1);
  await cache.storeVerifiedAssetAtomically({ ...desc1, modelVersion: 'v2', expectedSha256Hex: sha256Hex(glb2) }, glb2);
  await cache.storeVerifiedAssetAtomically({ ...desc1, modelVersion: 'v3', expectedSha256Hex: sha256Hex(glb3) }, glb3);
  assert.equal(files.size, 2);
});
