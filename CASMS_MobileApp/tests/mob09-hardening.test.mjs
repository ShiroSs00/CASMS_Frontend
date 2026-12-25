import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://fcraft.io.vn/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const secureMem = new Map();
globalThis.__mob09Secure = {
  getItemAsync: async k => secureMem.get(k) ?? null,
  setItemAsync: async (k, v) => { secureMem.set(k, v); },
  deleteItemAsync: async k => { secureMem.delete(k); },
};

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__mob09Secure;');
    }
    if (specifier === 'expo-file-system') {
      return fx("export const documentDirectory = null; export const EncodingType = { Base64: 'base64' };");
    }
    if (specifier.startsWith('@/')) {
      const target = specifier === '@/lib/api' ? 'lib/api/index.ts' : `${specifier.slice(2)}.ts`;
      return next(new URL(`../src/${target}`, import.meta.url).href, ctx);
    }
    return next(specifier, ctx);
  },
});

const {
  clearPassengerOfflineCache,
  inspectPassengerOfflineSnapshot,
  saveEncryptedPassengerCache,
} = await import('../src/features/offline-clean-core/passenger-offline-cache.ts');
const { encryptVaultJson } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const {
  getEncryptedSqliteDriver,
  runSerializedDbTransaction,
} = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const {
  clearSelectedTrip,
  getScopedBookingId,
  hydrateScopedBookingId,
  setScopedBookingId,
} = await import('../src/features/passenger-clean-core/passenger-trip-store.ts');
const { resolveOperationalCapabilities } = await import('../src/features/pos-clean-core/operations-api.ts');
const {
  areaTypeLabel,
  attendanceStatusLabel,
  checkinStatusLabel,
} = await import('../src/lib/display-labels.ts');
const { authActions, useAuth } = await import('../src/features/auth/session-store.ts');
const {
  AUTHORIZED_QA_CERT_SHA256,
  assertSafeStageCleanup,
  buildAppGradleReleasePatch,
  finalizeQaApkArtifact,
  patchAppGradleForQaRelease,
  validateQaBuildEnv,
  verifyApkSignature,
} = await import('../scripts/build-qa-android.mjs');

const APP_ROOT = join(import.meta.dirname, '..');

function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

test('MOB09.2-R02 & R03: inspectPassengerOfflineSnapshot accurately classifies COMPLETE, PARTIAL_TRIPS_ONLY, PARTIAL_HOME_ONLY, MISSING, EXPIRED, empty trips, invalid payload, metadata mismatch, and bad timestamps', async () => {
  const scopeA = { apiUrl: BACKEND, ownerUserId: '11111111-1111-4111-8111-111111111111' };
  const scopeB = { apiUrl: BACKEND, ownerUserId: '22222222-2222-4222-8222-222222222222' };
  const scopeOtherOrigin = { apiUrl: 'https://other.ocevie.example/api', ownerUserId: scopeA.ownerUserId };

  await clearPassengerOfflineCache(scopeA);
  await clearPassengerOfflineCache(scopeB);
  await clearPassengerOfflineCache(scopeOtherOrigin);

  // 1. Missing cache
  const missing = await inspectPassengerOfflineSnapshot(scopeA);
  assert.equal(missing.status, 'MISSING');
  assert.equal(missing.tripsReady, false);
  assert.equal(missing.homeReady, false);

  // 2. Home only -> PARTIAL_HOME_ONLY (tripsReady MUST be false!)
  await saveEncryptedPassengerCache(scopeA, 'home', { upcomingTripCount: 1 });
  const homeOnly = await inspectPassengerOfflineSnapshot(scopeA);
  assert.equal(homeOnly.status, 'PARTIAL_HOME_ONLY');
  assert.equal(homeOnly.tripsReady, false);
  assert.equal(homeOnly.homeReady, true);

  // 3. Complete valid cache (home + trips)
  await saveEncryptedPassengerCache(scopeA, 'trips', [
    { bookingId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cruiseId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' },
  ]);
  const complete = await inspectPassengerOfflineSnapshot(scopeA);
  assert.equal(complete.status, 'COMPLETE');
  assert.equal(complete.tripsReady, true);
  assert.equal(complete.homeReady, true);
  assert.equal(complete.tripCount, 1);

  // Cross-account and cross-origin isolation
  assert.equal((await inspectPassengerOfflineSnapshot(scopeB)).status, 'MISSING');
  assert.equal((await inspectPassengerOfflineSnapshot(scopeOtherOrigin)).status, 'MISSING');

  // 4. Empty trip list + valid home -> COMPLETE with tripCount=0
  await saveEncryptedPassengerCache(scopeA, 'trips', []);
  const emptyTrips = await inspectPassengerOfflineSnapshot(scopeA);
  assert.equal(emptyTrips.status, 'COMPLETE');
  assert.equal(emptyTrips.tripsReady, true);
  assert.equal(emptyTrips.tripCount, 0);

  // 5. Trips only -> PARTIAL_TRIPS_ONLY
  await clearPassengerOfflineCache(scopeA);
  await saveEncryptedPassengerCache(scopeA, 'trips', [
    { bookingId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cruiseId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' },
  ]);
  const tripsOnly = await inspectPassengerOfflineSnapshot(scopeA);
  assert.equal(tripsOnly.status, 'PARTIAL_TRIPS_ONLY');
  assert.equal(tripsOnly.tripsReady, true);
  assert.equal(tripsOnly.homeReady, false);

  // 6. Invalid trips payload (missing cruiseId) -> CORRUPTED
  await saveEncryptedPassengerCache(scopeA, 'trips', [{ bookingId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }]);
  assert.equal((await inspectPassengerOfflineSnapshot(scopeA)).status, 'CORRUPTED');

  // 7. Expired home record -> EXPIRED (not fresh available)
  await clearPassengerOfflineCache(scopeA);
  await saveEncryptedPassengerCache(scopeA, 'home', { upcomingTripCount: 1 }, Date.now() - 5000);
  const expiredHome = await inspectPassengerOfflineSnapshot(scopeA);
  assert.equal(expiredHome.status, 'EXPIRED');
  assert.equal(expiredHome.homeReady, false);

  // 8. Invalid home metadata (principal_id mismatch) -> CORRUPTED
  const db = await getEncryptedSqliteDriver();
  const homeKey = `${scopeA.apiUrl}|${scopeA.ownerUserId}|home`;
  const validCipher = await encryptVaultJson({ data: { ok: true }, cachedAtMs: Date.now() }, `passenger_read_cache_v1|${scopeA.apiUrl}|${scopeA.ownerUserId}|${homeKey}`);
  await runSerializedDbTransaction(db, async tx => {
    await tx.runAsync(
      `INSERT OR REPLACE INTO kv_encrypted (
        namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['passenger_read_cache_v1', homeKey, scopeA.apiUrl, 'wrong-principal', Date.now(), null, validCipher],
    );
  });
  assert.equal((await inspectPassengerOfflineSnapshot(scopeA)).status, 'CORRUPTED');

  // 9. Invalid home timestamp (cachedAtMs <= 0) -> CORRUPTED
  const badTsCipher = await encryptVaultJson({ data: { ok: true }, cachedAtMs: -1 }, `passenger_read_cache_v1|${scopeA.apiUrl}|${scopeA.ownerUserId}|${homeKey}`);
  await runSerializedDbTransaction(db, async tx => {
    await tx.runAsync(
      `INSERT OR REPLACE INTO kv_encrypted (
        namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['passenger_read_cache_v1', homeKey, scopeA.apiUrl, scopeA.ownerUserId, Date.now(), null, badTsCipher],
    );
  });
  assert.equal((await inspectPassengerOfflineSnapshot(scopeA)).status, 'CORRUPTED');

  await clearPassengerOfflineCache(scopeA);
});

test('MOB09.2-R01: deferred-promise offline resume race tests (online promotion, logout, account switch, expiry, and valid resume)', async () => {
  const futureExp = Date.now() + 30 * 60 * 1000;
  const userA = {
    accessToken: 'a.b.c',
    expiresAt: futureExp,
    signedInAt: 1700000010000,
    user: { id: '11111111-1111-4111-8111-111111111111', username: 'p1', role: 'PASSENGER', roles: ['PASSENGER'] },
  };
  const userB = {
    accessToken: 'd.e.f',
    expiresAt: futureExp,
    signedInAt: 1700000020000,
    user: { id: '22222222-2222-4222-8222-222222222222', username: 'p2', role: 'PASSENGER', roles: ['PASSENGER'] },
  };

  // Case 1: Offline inspection pending -> online verification promotes session to live -> MUST NOT downgrade!
  useAuth.setState({ status: 'restore-unavailable', mode: 'live', session: null, offlineResumedSession: userA, offlineAuthority: null });
  const cand1 = authActions.captureOfflineResumeCandidate();
  assert.ok(cand1);
  const d1 = deferred();
  const race1 = d1.promise.then(() => authActions.resumeOfflineWorkspace({ snapshotStatus: 'COMPLETE', expectedCandidate: cand1 }));
  // Simulate online verification succeeding while inspection is pending
  useAuth.setState({ status: 'authenticated', mode: 'live', session: userA, offlineResumedSession: null, offlineAuthority: null });
  d1.resolve();
  const res1 = await race1;
  assert.equal(res1.state, 'ONLINE_VERIFIED');
  assert.equal(useAuth.getState().mode, 'live');
  assert.equal(useAuth.getState().status, 'authenticated');

  // Case 2: Offline inspection pending -> logout -> stale resume rejected
  useAuth.setState({ status: 'restore-unavailable', mode: 'live', session: null, offlineResumedSession: userA, offlineAuthority: null });
  const cand2 = authActions.captureOfflineResumeCandidate();
  const d2 = deferred();
  const race2 = d2.promise.then(() => authActions.resumeOfflineWorkspace({ snapshotStatus: 'COMPLETE', expectedCandidate: cand2 }));
  await authActions.logout();
  d2.resolve();
  const res2 = await race2;
  assert.equal(res2.state, 'ONLINE_AUTH_REQUIRED');
  assert.equal(useAuth.getState().mode, 'live');

  // Case 3: Offline inspection pending -> account switch -> stale resume rejected
  useAuth.setState({ status: 'restore-unavailable', mode: 'live', session: null, offlineResumedSession: userA, offlineAuthority: null });
  const cand3 = authActions.captureOfflineResumeCandidate();
  const d3 = deferred();
  const race3 = d3.promise.then(() => authActions.resumeOfflineWorkspace({ snapshotStatus: 'COMPLETE', expectedCandidate: cand3 }));
  useAuth.setState({ status: 'restore-unavailable', mode: 'live', session: null, offlineResumedSession: userB, offlineAuthority: null });
  d3.resolve();
  const res3 = await race3;
  assert.equal(res3.state, 'ONLINE_AUTH_REQUIRED');
  assert.equal(useAuth.getState().mode, 'live');
  assert.equal(useAuth.getState().offlineResumedSession?.user.id, userB.user.id);

  // Case 4: Offline inspection pending -> expiry -> stale resume rejected
  useAuth.setState({ status: 'restore-unavailable', mode: 'live', session: null, offlineResumedSession: userA, offlineAuthority: null });
  const cand4 = authActions.captureOfflineResumeCandidate();
  const d4 = deferred();
  const race4 = d4.promise.then(() => authActions.resumeOfflineWorkspace({ nowMs: futureExp + 1000, snapshotStatus: 'COMPLETE', expectedCandidate: cand4 }));
  d4.resolve();
  const res4 = await race4;
  assert.equal(res4.state, 'OFFLINE_AUTHORIZATION_EXPIRED');
  assert.equal(useAuth.getState().mode, 'live');

  // Case 5: Valid same-session offline resume -> succeeds cleanly
  useAuth.setState({ status: 'restore-unavailable', mode: 'live', session: null, offlineResumedSession: userA, offlineAuthority: null });
  const cand5 = authActions.captureOfflineResumeCandidate();
  const d5 = deferred();
  const race5 = d5.promise.then(() => authActions.resumeOfflineWorkspace({ snapshotStatus: 'COMPLETE', expectedCandidate: cand5 }));
  d5.resolve();
  const res5 = await race5;
  assert.equal(res5.state, 'OFFLINE_RESUMED_VALID');
  assert.equal(useAuth.getState().mode, 'offline');
  assert.equal(res5.canPerformOnlineMutations, false);
  await authActions.logout();
});

test('MOB09-F02: trip selection persists scoped by (apiUrl, owner, signedInAt) and isolates accounts/origins', async () => {
  const scopeA = { apiUrl: BACKEND, owner: '33333333-3333-4333-8333-333333333333', signedInAt: 1700000001000 };
  const scopeB = { apiUrl: BACKEND, owner: '44444444-4444-4444-8444-444444444444', signedInAt: 1700000001000 };
  const scopeNewSession = { ...scopeA, signedInAt: 1700000009999 };
  const bookingId = 'd1840879-d0e2-5eef-9ab8-9ca2ec7bc20d';

  setScopedBookingId(scopeA, bookingId);
  assert.equal(getScopedBookingId(scopeA), bookingId);
  assert.equal(getScopedBookingId(scopeB), null);

  await new Promise(r => setTimeout(r, 80));

  clearSelectedTrip();
  assert.equal(getScopedBookingId(scopeA), null);

  const restored = await hydrateScopedBookingId(scopeA);
  assert.equal(restored, bookingId);
  assert.equal(getScopedBookingId(scopeA), bookingId);

  assert.equal(await hydrateScopedBookingId(scopeB), null);
  assert.equal(await hydrateScopedBookingId(scopeNewSession), null);

  setScopedBookingId(scopeA, 'not-a-uuid');
  assert.equal(getScopedBookingId(scopeA), null);
  clearSelectedTrip();
});

test('MOB09-F03: operational role capabilities strictly enforce approved Mobile role policy', () => {
  assert.deepEqual(resolveOperationalCapabilities('OPERATIONS_MANAGER'), {
    canAccessWorkspace: true,
    canCheckIn: true,
    canRecordAttendance: true,
    canProvisionDevice: true,
  });
  assert.deepEqual(resolveOperationalCapabilities('ACTIVITY_SERVICE_MANAGER'), {
    canAccessWorkspace: true,
    canCheckIn: false,
    canRecordAttendance: true,
    canProvisionDevice: false,
  });
  assert.deepEqual(resolveOperationalCapabilities('SHIP_MANAGER'), {
    canAccessWorkspace: true,
    canCheckIn: false,
    canRecordAttendance: false,
    canProvisionDevice: true,
  });
  for (const role of ['PASSENGER', 'ADMIN', 'SUPPLIER', 'CRUISE_MANAGER', 'FINANCE_OFFICER', 'STAFF_MANAGER']) {
    const caps = resolveOperationalCapabilities(role);
    assert.equal(caps.canAccessWorkspace, false, `Role ${role} must not access Operations workspace`);
  }
});

test('MOB09-F06: centralized Vietnamese display labels map raw backend enums cleanly', () => {
  assert.equal(checkinStatusLabel('CHECKED_IN'), 'Đã check-in');
  assert.equal(checkinStatusLabel('NOT_CHECKED_IN'), 'Chưa check-in');
  assert.equal(checkinStatusLabel(null), 'Chưa cập nhật');
  assert.equal(areaTypeLabel('OTHER'), 'Khu vực chung');
  assert.equal(areaTypeLabel('SERVICE'), 'Khu vực dịch vụ');
  assert.equal(attendanceStatusLabel('ATTENDED'), 'Đã điểm danh');
});

test('MOB09-F06/F09/F10: static regression guards for UI-01, UX-02, Android permissions, and QA build script', () => {
  const loginSrc = readFileSync(join(APP_ROOT, 'src/features/auth/PassengerLoginScreen.tsx'), 'utf8');
  assert.equal(loginSrc.includes('<StatusBar'), false, 'PassengerLoginScreen must not override root StatusBar');

  const loadingSrc = readFileSync(join(APP_ROOT, 'src/features/launch/PassengerLoadingScreen.tsx'), 'utf8');
  assert.equal(loadingSrc.includes('giai đoạn tiếp theo'), false, 'Obsolete MOB-01 copy must be removed');

  const appJson = JSON.parse(readFileSync(join(APP_ROOT, 'app.json'), 'utf8'));
  const blocked = appJson.expo.android.blockedPermissions ?? [];
  assert.ok(blocked.includes('android.permission.SYSTEM_ALERT_WINDOW'));
  assert.ok(blocked.includes('android.permission.READ_EXTERNAL_STORAGE'));
  assert.ok(blocked.includes('android.permission.WRITE_EXTERNAL_STORAGE'));
  assert.equal(JSON.stringify(appJson).toLowerCase().includes('nfc'), false);

  assert.throws(() => validateQaBuildEnv({ EXPO_PUBLIC_API_URL: 'http://127.0.0.1:8080/api' }), /HTTPS/);
  assert.throws(() => validateQaBuildEnv({ EXPO_PUBLIC_API_URL: 'https://fcraft.io.vn/api' }), /CASMS_QA_KEYSTORE_PATH/);
});

test('MOB09.1-F01/F05 & MOB09.2-R06: unused axios removed, zero NFC/BLE, and SVG usage restricted to static MaterialIcon + local QRCode', () => {
  const pkg = JSON.parse(readFileSync(join(APP_ROOT, 'package.json'), 'utf8'));
  assert.equal('axios' in (pkg.dependencies ?? {}), false, 'Unused axios dependency must be removed');
  assert.equal(JSON.stringify(pkg.dependencies ?? {}).toLowerCase().includes('nfc'), false);
  assert.equal(JSON.stringify(pkg.dependencies ?? {}).toLowerCase().includes('ble-plx'), false);

  const iconSrc = readFileSync(join(APP_ROOT, 'src/components/passenger/MaterialIcon.tsx'), 'utf8');
  assert.equal(/SvgXml|SvgCss|SvgUri|css-select|domutils/.test(iconSrc), false);
});

test('MOB09.1-F03: rapid logout/clearSelectedTrip wins over in-flight setScopedBookingId persistence', async () => {
  const scope = { apiUrl: BACKEND, owner: '55555555-5555-4555-8555-555555555555', signedInAt: 1700000022222 };
  const bookingId = '179f9227-e78e-5a96-9151-e8d99fe11b9a';
  setScopedBookingId(scope, bookingId);
  clearSelectedTrip();
  await new Promise(r => setTimeout(r, 80));
  assert.equal(getScopedBookingId(scope), null);
  assert.equal(await hydrateScopedBookingId(scope), null);
});

test('MOB09.2-R04: build output path safety & verified copy before stage cleanup (dummy files)', async () => {
  const base = join(tmpdir(), `casms-r04-test-${Date.now()}`);
  const stageDir = join(base, 'stage');
  const dummyApk = join(stageDir, 'app-release.apk');
  const externalOut = join(base, 'out', 'nested', 'OceVie-QA.apk');
  mkdirSync(stageDir, { recursive: true });
  writeFileSync(dummyApk, 'dummy-apk-payload-bytes-for-r04-test');

  try {
    // Rejects cleanStage=true with missing output path
    assert.throws(() => assertSafeStageCleanup({ stageDir, outputPath: '', cleanStage: true }), /CASMS_QA_APK_OUT/);
    // Rejects cleanStage=true with output path inside stageDir
    assert.throws(() => assertSafeStageCleanup({ stageDir, outputPath: join(stageDir, 'copy.apk'), cleanStage: true }), /outside/);

    // Succeeds with external output path, verifies size+hash, cleans stage, preserves copied APK
    const result = await finalizeQaApkArtifact({
      sourceApkPath: dummyApk,
      stageDir,
      outputPath: externalOut,
      cleanStage: true,
    });
    assert.equal(result.stageCleaned, true);
    assert.equal(existsSync(stageDir), false, 'Stage directory should be removed after verified copy');
    assert.equal(existsSync(externalOut), true, 'External output APK must be preserved');
    assert.equal(result.bytes, Buffer.byteLength('dummy-apk-payload-bytes-for-r04-test'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('MOB09.2-R05 & F06: post-build apksigner verification rejects failed verify or wrong/debug cert and accepts authorized QA cert', () => {
  const patch = buildAppGradleReleasePatch({
    keystorePath: "D:\\My QA Keys\\o'cevie qa.keystore",
    keyAlias: 'ocevie-mob08-qa',
    cmakeAppStageDir: 'C:\\Temp Space\\c\\a',
    shortNodeModulesPath: 'C:\\Temp Space\\n',
    realNodeModulesPath: 'D:\\CAPSTONE\\CASMS_MobileApp\\node_modules',
  });
  assert.equal('envSecrets' in patch, false, 'Patch object must never carry plaintext secrets');
  assert.ok(patch.signingBlock.includes("o\\'cevie qa.keystore"));
  assert.throws(() => patchAppGradleForQaRelease('android {}', patch, true), /signingConfigs/);

  // Authorized QA cert passes
  const ok = verifyApkSignature({
    apksignerPath: 'apksigner.bat',
    apkPath: 'dummy.apk',
    expectedCertSha256: AUTHORIZED_QA_CERT_SHA256,
    runner: () => ({
      status: 0,
      stdout: `Verifies\nV2 Signer: certificate SHA-256 digest: ${AUTHORIZED_QA_CERT_SHA256}\n`,
      stderr: '',
    }),
  });
  assert.equal(ok.verified, true);
  assert.equal(ok.certSha256, AUTHORIZED_QA_CERT_SHA256);

  // Unexpected/debug cert fails closed
  assert.throws(
    () => verifyApkSignature({
      apksignerPath: 'apksigner.bat',
      apkPath: 'dummy.apk',
      expectedCertSha256: AUTHORIZED_QA_CERT_SHA256,
      runner: () => ({
        status: 0,
        stdout: 'Verifies\nV2 Signer: certificate SHA-256 digest: 0000000000000000000000000000000000000000000000000000000000000000\n',
        stderr: '',
      }),
    }),
    /Unexpected APK signing certificate/,
  );

  // Non-zero apksigner exit fails closed
  assert.throws(
    () => verifyApkSignature({
      apksignerPath: 'apksigner.bat',
      apkPath: 'dummy.apk',
      runner: () => ({ status: 1, stdout: '', stderr: 'DOES NOT VERIFY' }),
    }),
    /signature verification failed/,
  );
});
