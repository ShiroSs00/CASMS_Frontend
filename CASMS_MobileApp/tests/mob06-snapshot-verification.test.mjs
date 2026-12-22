import assert from 'node:assert/strict';
import { generateKeyPairSync, sign as nodeSign } from 'node:crypto';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob06-g2.invalid/api';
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
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-model') return next(new URL('../src/features/auth/session-model.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const { sha256Hex } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const {
  buildSnapshotSigningEnvelope,
  verifyRawOperationalSnapshotResponse,
} = await import('../src/features/offline-clean-core/offline-snapshot-verifier.ts');
const { canCreateHumanOfflineSession } = await import('../src/features/offline-clean-core/offline-session-api.ts');

const SNAP_ID = '11111111-1111-4111-8111-111111111111';
const SESS_ID = '22222222-2222-4222-8222-222222222222';
const CRUISE_ID = '33333333-3333-4333-8333-333333333333';
const SHIP_ID = '44444444-4444-4444-8444-444444444444';
const DEVICE_ID = '55555555-5555-4555-8555-555555555555';
const OTHER_DEVICE_ID = '55555555-5555-4555-8555-555555555556';
const PLACEMENT_ID = '66666666-6666-4666-8666-666666666666';
const AREA_ID = '77777777-7777-4777-8777-777777777777';

/**
 * Generates an independent Java-compatible Ed25519 X.509 SPKI DER keypair & signed @JsonRawValue snapshot fixture.
 */
function generateJavaCompatibleKeypair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spkiDerB64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  return { spkiDerB64, privateKey };
}

function buildSignedSnapshotFixture({
  keyId = 'casms-ed25519-v1',
  privateKey,
  snapshotVersion = 2,
  issuedAt = '2026-12-22T01:00:00.123456Z',
  captureValidFrom = '2026-12-22T01:00:00.123456Z',
  captureValidUntil = '2026-12-23T01:00:00.123456Z',
  uploadValidUntil = '2026-12-30T01:00:00.123456Z',
  deviceId = DEVICE_ID,
  sessionId = SESS_ID,
}) {
  // Exact canonical JSON embedded directly as @JsonRawValue (with non-sorted or sorted whitespace preserved verbatim)
  const canonicalPayloadJson = JSON.stringify({
    actorType: 'DEVICE',
    actorUserId: null,
    cruiseCode: 'HL-2026',
    cruiseId: CRUISE_ID,
    departureAt: '2026-12-22T02:00:00Z',
    deviceId,
    offerings: [],
    passengers: [],
    posPlacementId: PLACEMENT_ID,
    returnAt: '2026-12-23T02:00:00Z',
    shipAreaId: AREA_ID,
    shipId: SHIP_ID,
  });
  const payloadChecksum = sha256Hex(canonicalPayloadJson);
  const meta = {
    snapshotId: SNAP_ID,
    snapshotVersion,
    sessionId,
    cruiseId: CRUISE_ID,
    shipId: SHIP_ID,
    actorType: 'DEVICE',
    deviceId,
    actorUserId: null,
    posPlacementId: PLACEMENT_ID,
    issuedAt,
    captureValidFrom,
    captureValidUntil,
    uploadValidUntil,
    payloadChecksum,
    signatureAlgorithm: 'Ed25519',
    signingKeyId: keyId,
    serverSignature: '',
  };
  const envelope = buildSnapshotSigningEnvelope(meta);
  const sigB64 = nodeSign(null, Buffer.from(envelope, 'utf8'), privateKey).toString('base64');

  // Construct raw JSON with @JsonRawValue payloadJson embedded directly (NOT as a quoted string!)
  const rawResponseText =
    `{"snapshotId":"${SNAP_ID}","snapshotVersion":${snapshotVersion},"sessionId":"${sessionId}",` +
    `"cruiseId":"${CRUISE_ID}","shipId":"${SHIP_ID}","actorType":"DEVICE","deviceId":"${deviceId}",` +
    `"actorUserId":null,"posPlacementId":"${PLACEMENT_ID}","issuedAt":"${issuedAt}",` +
    `"captureValidFrom":"${captureValidFrom}","captureValidUntil":"${captureValidUntil}",` +
    `"uploadValidUntil":"${uploadValidUntil}","payloadChecksum":"${payloadChecksum}",` +
    `"signatureAlgorithm":"Ed25519","signingKeyId":"${keyId}","serverSignature":"${sigB64}",` +
    `"payloadJson":${canonicalPayloadJson}}`;

  return { rawResponseText, canonicalPayloadJson, meta };
}

test('G2.1: human offline session role matrix permits OPERATIONS_MANAGER & ACTIVITY_SERVICE_MANAGER and excludes STAFF_MANAGER', () => {
  assert.equal(canCreateHumanOfflineSession('OPERATIONS_MANAGER'), true);
  assert.equal(canCreateHumanOfflineSession('ACTIVITY_SERVICE_MANAGER'), true);
  assert.equal(canCreateHumanOfflineSession('STAFF_MANAGER'), false);
  assert.equal(canCreateHumanOfflineSession('SHIP_MANAGER'), false);
  assert.equal(canCreateHumanOfflineSession('PASSENGER'), false);
});

test('G2.2–G2.4: Java-compatible Ed25519 SPKI verification, retired key rotation, tamper detection, unknown key, substitution & rollback', () => {
  const keyV1 = generateJavaCompatibleKeypair();
  const keyV2 = generateJavaCompatibleKeypair();
  const unknownKey = generateJavaCompatibleKeypair();

  const keyring = {
    keyId: 'casms-ed25519-v2',
    algorithm: 'Ed25519',
    format: 'X.509-SPKI-DER-BASE64',
    publicKeyBase64: keyV2.spkiDerB64,
    trustedKeys: [
      { keyId: 'casms-ed25519-v2', algorithm: 'Ed25519', format: 'X.509-SPKI-DER-BASE64', publicKeyBase64: keyV2.spkiDerB64, active: true },
      { keyId: 'casms-ed25519-v1', algorithm: 'Ed25519', format: 'X.509-SPKI-DER-BASE64', publicKeyBase64: keyV1.spkiDerB64, active: false },
    ],
  };

  const binding = {
    apiUrl: BACKEND,
    sessionId: SESS_ID,
    snapshotId: SNAP_ID,
    snapshotVersion: 2,
    cruiseId: CRUISE_ID,
    actorType: 'DEVICE',
    deviceId: DEVICE_ID,
    actorUserId: null,
    shipId: SHIP_ID,
    captureValidFrom: '2026-12-22T01:00:00.123456Z',
    captureValidUntil: '2026-12-23T01:00:00.123456Z',
    uploadValidUntil: '2026-12-30T01:00:00.123456Z',
    minAllowedSnapshotVersion: 2,
  };
  const nowMs = Date.parse('2026-12-22T03:00:00Z');

  // 1. Valid active-key Ed25519 fixture (with microsecond Instant precision preserved!)
  const validV2 = buildSignedSnapshotFixture({ keyId: 'casms-ed25519-v2', privateKey: keyV2.privateKey });
  const verified = verifyRawOperationalSnapshotResponse(validV2.rawResponseText, keyring, binding, nowMs);
  assert.equal(verified.metadata.snapshotId, SNAP_ID);
  assert.equal(verified.payload.cruiseCode, 'HL-2026');

  // 2. Valid retired trusted key (key rotation)
  const validRetired = buildSignedSnapshotFixture({ keyId: 'casms-ed25519-v1', privateKey: keyV1.privateKey });
  const verifiedRetired = verifyRawOperationalSnapshotResponse(validRetired.rawResponseText, keyring, binding, nowMs);
  assert.equal(verifiedRetired.metadata.signingKeyId, 'casms-ed25519-v1');

  // 3. Tampered canonical payload -> SHA-256 mismatch rejected
  const tamperedPayload = validV2.rawResponseText.replace('HL-2026', 'HL-9999');
  assert.throws(
    () => verifyRawOperationalSnapshotResponse(tamperedPayload, keyring, binding, nowMs),
    /SHA-256/,
  );

  // 4. Tampered signed metadata (captureValidUntil altered) -> Ed25519 signature invalid
  const tamperedMeta = validV2.rawResponseText.replace('2026-12-23T01:00:00.123456Z', '2026-12-24T01:00:00.123456Z');
  assert.throws(
    () => verifyRawOperationalSnapshotResponse(tamperedMeta, keyring, binding, nowMs),
    /Ed25519/,
  );

  // 5. Unknown signing key -> fail closed
  const unknownSigned = buildSignedSnapshotFixture({ keyId: 'casms-ed25519-evil', privateKey: unknownKey.privateKey });
  assert.throws(
    () => verifyRawOperationalSnapshotResponse(unknownSigned.rawResponseText, keyring, binding, nowMs),
    /không nằm trong danh sách tin cậy/,
  );

  // 6. Cross-device substitution -> rejected
  assert.throws(
    () => verifyRawOperationalSnapshotResponse(validV2.rawResponseText, keyring, { ...binding, deviceId: OTHER_DEVICE_ID }, nowMs),
    /không khớp phạm vi/,
  );

  // 7. Snapshot rollback (version 1 < minAllowedSnapshotVersion 2) -> rejected
  const olderSnap = buildSignedSnapshotFixture({ keyId: 'casms-ed25519-v2', privateKey: keyV2.privateKey, snapshotVersion: 1 });
  assert.throws(
    () =>
      verifyRawOperationalSnapshotResponse(
        olderSnap.rawResponseText,
        keyring,
        { ...binding, snapshotVersion: 1, minAllowedSnapshotVersion: 2 },
        nowMs,
      ),
    /rollback/,
  );

  // 8. Expired upload window -> rejected
  assert.throws(
    () =>
      verifyRawOperationalSnapshotResponse(
        validV2.rawResponseText,
        keyring,
        binding,
        Date.parse('2026-12-31T00:00:00Z'),
      ),
    /quá hạn/,
  );
});
