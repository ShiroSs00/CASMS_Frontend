import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import './register-typescript.mjs';

const API_URL = 'https://fcraft.io.vn/api';
process.env.EXPO_PUBLIC_API_URL = API_URL;

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') {
      return fx("export const Platform = { OS: 'android' }; export const AppState = { addEventListener: () => ({ remove() {} }) };");
    }
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export async function getItemAsync() { return null; } export async function setItemAsync() {} export async function deleteItemAsync() {}');
    }
    if (specifier === 'expo-crypto') {
      return fx('import { randomBytes } from "node:crypto"; export const getRandomBytes = (n) => new Uint8Array(randomBytes(n));');
    }
    if (specifier === 'expo-sqlite') {
      return fx('export async function openDatabaseAsync() { throw new Error("native-sqlite-mock"); }');
    }
    return next(specifier, ctx);
  },
});

const {
  __resetVaultKeyCacheForTest,
  __setVaultKeyStorageForTest,
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  decryptVaultJson,
  encryptVaultJson,
  getSecureRandomBytes,
} = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest } = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  __clearPassengerCacheDiagnosticsForTest,
  inspectPassengerOfflineSnapshot,
  loadEncryptedPassengerCache,
  recordPassengerCacheWriteFailure,
  recordPassengerCacheWriteSuccess,
  saveEncryptedPassengerCache,
} = await import('../src/features/offline-clean-core/passenger-offline-cache.ts');
const { ApiError } = await import('../src/lib/api/index.ts');
const { buildAppGradleReleasePatch, patchAppGradleForQaRelease } = await import('../scripts/build-qa-android.mjs');

const USER_A = '11111111-1111-4111-8111-111111111111';
const BOOKING_A = '66666666-6666-4666-8666-666666666666';
const CRUISE_A = '33333333-3333-4333-8333-333333333333';

function createRealInMemorySqlite() {
  const db = new DatabaseSync(':memory:');
  const norm = params => (params ?? []).map(v => (v === undefined ? null : v));
  const driver = {
    async execAsync(sql) { db.exec(sql); },
    async runAsync(sql, params = []) {
      const info = db.prepare(sql).run(...norm(params));
      return { changes: Number(info.changes ?? 0) };
    },
    async getFirstAsync(sql, params = []) {
      return db.prepare(sql).get(...norm(params)) ?? null;
    },
    async getAllAsync(sql, params = []) {
      return db.prepare(sql).all(...norm(params));
    },
    async withTransactionAsync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        await fn();
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* ignore */ }
        throw err;
      }
    },
    async withExclusiveTransactionAsync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        await fn(driver);
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* ignore */ }
        throw err;
      }
    },
  };
  return driver;
}

function setupIsolatedVault() {
  const kv = new Map();
  __resetVaultKeyCacheForTest();
  __clearPassengerCacheDiagnosticsForTest();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => kv.get(k) ?? null,
    setItemAsync: async (k, v) => { kv.set(k, v); },
    deleteItemAsync: async k => { kv.delete(k); },
  });
  __setSqliteDriverForTest(createRealInMemorySqlite());
}

test('MOB-11.1 F01: crypto-vault works on Hermes without globalThis.crypto, TextDecoder, btoa, or atob', async () => {
  setupIsolatedVault();
  const origCryptoDesc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  const origTextDecoder = globalThis.TextDecoder;
  const origBtoa = globalThis.btoa;
  const origAtob = globalThis.atob;

  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
  globalThis.TextDecoder = undefined;
  globalThis.btoa = undefined;
  globalThis.atob = undefined;

  try {
    const rnd = getSecureRandomBytes(32);
    assert.equal(rnd.length, 32);

    const b64 = bytesToBase64(rnd);
    assert.deepEqual(base64ToBytes(b64), rnd);

    const payload = {
      ship: 'Sóng Xanh · 2N1Đ 🚢',
      route: 'Cảng tàu khách quốc tế Hạ Long · Hang Sửng Sốt · Đảo Ti Tốp',
      passengers: ['Nguyễn Nhật Quang', 'Nguyễn Bảo Quỳnh'],
    };
    const aad = 'passenger_read_cache_v1|https://fcraft.io.vn/api|test|home';
    const sealed = await encryptVaultJson(payload, aad);
    assert.ok(sealed.startsWith('v1.'));
    const opened = await decryptVaultJson(sealed, aad);
    assert.deepEqual(opened, payload);

    // Direct UTF-8 multibyte check
    assert.equal(bytesToUtf8(new TextEncoder().encode('Hạ Long · Đảo Ti Tốp ⚓')), 'Hạ Long · Đảo Ti Tốp ⚓');
  } finally {
    if (origCryptoDesc) Object.defineProperty(globalThis, 'crypto', origCryptoDesc);
    globalThis.TextDecoder = origTextDecoder;
    globalThis.btoa = origBtoa;
    globalThis.atob = origAtob;
  }
});

test('MOB-11.1 F01: passenger offline cache distinguishes MISSING, WRITE_FAILED, STORAGE_UNAVAILABLE, and COMPLETE', async () => {
  setupIsolatedVault();
  const scope = { apiUrl: API_URL, ownerUserId: USER_A };

  const initial = await inspectPassengerOfflineSnapshot(scope);
  assert.equal(initial.status, 'MISSING');

  // Simulate non-fatal cache write failure (e.g. generic write error)
  recordPassengerCacheWriteFailure(scope, 'home', new Error('disk io transient'));
  const writeFailed = await inspectPassengerOfflineSnapshot(scope);
  assert.equal(writeFailed.status, 'WRITE_FAILED');

  // Simulate storage unavailable (e.g. CSPRNG_UNAVAILABLE or STORAGE_FULL)
  recordPassengerCacheWriteFailure(scope, 'trips', new ApiError('full', 500, 'STORAGE_FULL'));
  const storageUnavail = await inspectPassengerOfflineSnapshot(scope);
  assert.equal(storageUnavail.status, 'STORAGE_UNAVAILABLE');

  // Successful encrypted writes clear diagnostics and report COMPLETE
  await saveEncryptedPassengerCache(scope, 'home', { currentTripConflict: false, ship: 'Sóng Xanh' });
  recordPassengerCacheWriteSuccess(scope, 'home');
  await saveEncryptedPassengerCache(scope, 'trips', [{ bookingId: BOOKING_A, cruiseId: CRUISE_A }]);
  recordPassengerCacheWriteSuccess(scope, 'trips');

  const ready = await inspectPassengerOfflineSnapshot(scope);
  assert.equal(ready.status, 'COMPLETE');
  assert.equal(ready.tripsReady, true);
  assert.equal(ready.homeReady, true);
  assert.equal(ready.tripCount, 1);

  const loadedHome = await loadEncryptedPassengerCache(scope, 'home');
  assert.equal(loadedHome?.data?.ship, 'Sóng Xanh');
});

const REALISTIC_EXPO_APP_GRADLE = `
android {
    namespace 'com.casms.mobile'
    // Comment mentioning release { signingConfig signingConfigs.debug }
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        /* block comment mentioning release { } */
        release {
            // Caution! In production, you need to generate your own keystore file.
            signingConfig signingConfigs.debug
            minifyEnabled true
            proguardFiles getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro"
            packagingOptions {
                pickFirst "lib/**/libc++_shared.so"
            }
        }
    }
}
`;

test('MOB-11.1 F02: patchAppGradleForQaRelease patches ONLY buildTypes.release and leaves buildTypes.debug untouched', () => {
  const patch = buildAppGradleReleasePatch({
    keystorePath: 'D:\\CAPSTONE\\qa-signing\\ocevie-mob08-qa.keystore',
    keyAlias: 'ocevie-mob08-qa',
    cmakeAppStageDir: 'D:\\CAPSTONE\\m11s\\c\\a',
    shortNodeModulesPath: 'D:\\CAPSTONE\\m11s\\n',
    realNodeModulesPath: 'D:\\CAPSTONE\\mob09-worktree\\CASMS_MobileApp\\node_modules',
  });

  const patched = patchAppGradleForQaRelease(REALISTIC_EXPO_APP_GRADLE, patch, true);

  // Extract buildTypes block and verify debug vs release individually
  const btIdx = patched.indexOf('buildTypes {');
  assert.ok(btIdx > 0);
  const btPart = patched.slice(btIdx);
  const debugIdx = btPart.indexOf('debug {');
  const releaseIdx = btPart.indexOf('release {');
  assert.ok(debugIdx >= 0 && releaseIdx > debugIdx);

  const debugBlock = btPart.slice(debugIdx, releaseIdx);
  const releaseBlock = btPart.slice(releaseIdx);

  assert.match(debugBlock, /signingConfig\s+signingConfigs\.debug/, 'buildTypes.debug MUST keep signingConfigs.debug');
  assert.doesNotMatch(debugBlock, /signingConfig\s+signingConfigs\.release/, 'buildTypes.debug MUST NOT use signingConfigs.release');
  assert.match(releaseBlock, /signingConfig\s+signingConfigs\.release/, 'buildTypes.release MUST use signingConfigs.release');
  assert.doesNotMatch(releaseBlock, /signingConfig\s+signingConfigs\.debug/, 'buildTypes.release MUST NOT keep signingConfigs.debug');
  assert.ok(patched.includes("storeFile file('D:/CAPSTONE/qa-signing/ocevie-mob08-qa.keystore')"));
});

test('MOB-11.1 F02: patchAppGradleForQaRelease fails closed on unexpected Gradle template', () => {
  const patch = buildAppGradleReleasePatch({
    keystorePath: 'D:\\qa.keystore',
    keyAlias: 'qa',
    cmakeAppStageDir: 'D:\\c\\a',
    shortNodeModulesPath: 'D:\\n',
    realNodeModulesPath: 'D:\\real\\node_modules',
  });

  assert.throws(
    () => patchAppGradleForQaRelease('android { namespace "com.casms.mobile" }', patch, false),
    /Failed to locate signingConfigs/,
  );
  assert.throws(
    () => patchAppGradleForQaRelease('android { signingConfigs { debug {} } buildTypes { debug { signingConfig signingConfigs.debug } } }', patch, false),
    /Failed to locate buildTypes\.debug or buildTypes\.release/,
  );
});
