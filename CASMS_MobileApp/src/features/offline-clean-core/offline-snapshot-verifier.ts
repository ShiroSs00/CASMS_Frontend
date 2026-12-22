import { ed25519 } from '@noble/curves/ed25519.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

import { ApiError } from '@/lib/api';

import { base64ToBytes, sha256Hex } from './crypto-vault';

// Exact 12-byte ASN.1 X.509 SPKI DER header for Ed25519 (OID 1.3.101.112)
const ED25519_SPKI_PREFIX = new Uint8Array([
  0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
]);

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_PATTERN.test(v.trim());
}

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export type TrustedSnapshotPublicKey = {
  keyId: string;
  algorithm: string;
  format: string;
  publicKeyBase64: string;
  active: boolean;
};

export type SnapshotPublicKeyView = {
  keyId: string;
  algorithm: string;
  format: string;
  publicKeyBase64: string;
  trustedKeys: TrustedSnapshotPublicKey[];
};

export type SnapshotMenuItem = {
  productId: string;
  displayName: string;
  portionDescription: string | null;
  enabled: boolean;
};

export type SnapshotWindow = {
  windowId: string;
  seq: number;
  cruisePortId: string | null;
  startsAt: string;
  endsAt: string;
  capacity: number;
};

export type SnapshotOffering = {
  cruiseOfferingId: string;
  offeringId: string;
  offeringName: string;
  description: string | null;
  locationType: string;
  shipAreaId: string | null;
  menuId: string | null;
  menuItems: SnapshotMenuItem[];
  windows: SnapshotWindow[];
};

export type SnapshotPassengerEntry = {
  bookingPassengerId: string;
  displayInitials: string;
  checkinStatus: string;
  qrTokenHash: string | null;
  qrIssuedAt: string | null;
  qrExpiresAt: string | null;
  eligibleCruiseOfferingIds: string[];
};

export type OperationalSnapshotPayload = {
  cruiseId: string;
  cruiseCode: string;
  shipId: string;
  actorType: 'DEVICE' | 'HUMAN';
  deviceId: string | null;
  actorUserId: string | null;
  posPlacementId: string | null;
  shipAreaId: string | null;
  departureAt: string | null;
  returnAt: string | null;
  offerings: SnapshotOffering[];
  passengers: SnapshotPassengerEntry[];
};

export type OperationalSnapshotMetadata = {
  snapshotId: string;
  snapshotVersion: number;
  sessionId: string;
  cruiseId: string;
  shipId: string;
  actorType: 'DEVICE' | 'HUMAN';
  deviceId: string | null;
  actorUserId: string | null;
  posPlacementId: string | null;
  issuedAt: string;
  captureValidFrom: string;
  captureValidUntil: string;
  uploadValidUntil: string;
  payloadChecksum: string;
  signatureAlgorithm: string;
  signingKeyId: string;
  serverSignature: string;
};

export type VerifiedOperationalSnapshot = {
  apiUrl: string;
  metadata: OperationalSnapshotMetadata;
  payload: OperationalSnapshotPayload;
  verifiedAtMs: number;
};

export type TrustedSessionBinding = {
  apiUrl: string;
  sessionId: string;
  snapshotId: string;
  snapshotVersion: number;
  cruiseId: string;
  actorType: 'DEVICE' | 'HUMAN';
  deviceId: string | null;
  actorUserId: string | null;
  shipId?: string | null;
  captureValidFrom: string;
  captureValidUntil: string;
  uploadValidUntil: string;
  minAllowedSnapshotVersion?: number;
};

/**
 * Validates an X.509 SPKI DER Base64 Ed25519 public key and extracts the raw 32-byte key.
 */
export function extractEd25519PublicKeyFromSpkiBase64(spkiBase64: string): Uint8Array {
  const der = base64ToBytes(spkiBase64);
  if (der.length !== 44) {
    throw new ApiError('Khóa công khai Ed25519 SPKI không đúng độ dài chuẩn (44 bytes).', 502, 'INVALID_PUBLIC_KEY');
  }
  for (let i = 0; i < ED25519_SPKI_PREFIX.length; i += 1) {
    if (der[i] !== ED25519_SPKI_PREFIX[i]) {
      throw new ApiError('Cấu trúc ASN.1 SPKI của khóa công khai Ed25519 không hợp lệ.', 502, 'INVALID_PUBLIC_KEY');
    }
  }
  return der.subarray(12, 44);
}

/**
 * G2.3: Streaming raw JSON tokenizer that extracts the EXACT raw substring of a top-level property
 * (such as `@JsonRawValue payloadJson`) without ever re-serializing via JSON.stringify().
 */
export function extractRawJsonPropertyValue(rawJson: string, targetProperty: string): string | null {
  const len = rawJson.length;
  let i = 0;

  function skipWs() {
    while (i < len && /\s/.test(rawJson[i])) i += 1;
  }

  function readJsonString(): { raw: string; decoded: string } {
    const start = i;
    if (rawJson[i] !== '"') throw new Error('Expected string');
    i += 1;
    while (i < len) {
      const ch = rawJson[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        i += 1;
        const raw = rawJson.slice(start, i);
        return { raw, decoded: JSON.parse(raw) as string };
      }
      i += 1;
    }
    throw new Error('Unterminated string');
  }

  function skipJsonValue(): string {
    skipWs();
    const start = i;
    if (i >= len) throw new Error('Unexpected EOF');
    const ch = rawJson[i];
    if (ch === '"') {
      readJsonString();
      return rawJson.slice(start, i);
    }
    if (ch === '{' || ch === '[') {
      const open = ch;
      const close = ch === '{' ? '}' : ']';
      let depth = 0;
      let inStr = false;
      while (i < len) {
        const c = rawJson[i];
        if (inStr) {
          if (c === '\\') {
            i += 2;
            continue;
          }
          if (c === '"') inStr = false;
        } else {
          if (c === '"') inStr = true;
          else if (c === open) depth += 1;
          else if (c === close) {
            depth -= 1;
            if (depth === 0) {
              i += 1;
              return rawJson.slice(start, i);
            }
          }
        }
        i += 1;
      }
      throw new Error('Unterminated composite JSON value');
    }
    while (i < len && !/[\s,}\]]/.test(rawJson[i])) i += 1;
    return rawJson.slice(start, i);
  }

  skipWs();
  if (rawJson[i] !== '{') return null;
  i += 1;
  skipWs();
  if (rawJson[i] === '}') return null;

  while (i < len) {
    skipWs();
    if (rawJson[i] !== '"') return null;
    const key = readJsonString();
    skipWs();
    if (rawJson[i] !== ':') return null;
    i += 1;
    const rawVal = skipJsonValue();
    if (key.decoded === targetProperty) {
      return rawVal;
    }
    skipWs();
    if (rawJson[i] === ',') {
      i += 1;
      continue;
    }
    if (rawJson[i] === '}') break;
    return null;
  }
  return null;
}

/**
 * Exact Java `OfflineSyncService.snapshotSigningEnvelope` representation.
 * Preserves verbatim ISO-8601 Instant strings and literal "null" for null UUID fields.
 */
export function buildSnapshotSigningEnvelope(meta: OperationalSnapshotMetadata): string {
  return [
    meta.snapshotId,
    meta.cruiseId,
    meta.shipId,
    meta.actorType,
    meta.deviceId ?? 'null',
    meta.actorUserId ?? 'null',
    meta.posPlacementId ?? 'null',
    String(meta.snapshotVersion),
    meta.issuedAt,
    meta.captureValidFrom,
    meta.captureValidUntil,
    meta.payloadChecksum,
    meta.signingKeyId,
  ].join('|');
}

export function validatePublicKeyView(raw: unknown): SnapshotPublicKeyView {
  if (
    !isObject(raw)
    || typeof raw.keyId !== 'string' || !raw.keyId.trim()
    || raw.algorithm !== 'Ed25519'
    || raw.format !== 'X.509-SPKI-DER-BASE64'
    || typeof raw.publicKeyBase64 !== 'string'
    || !Array.isArray(raw.trustedKeys)
  ) {
    throw new ApiError('Danh sách khóa công khai ký snapshot không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  }
  // Validate active key SPKI structure
  extractEd25519PublicKeyFromSpkiBase64(raw.publicKeyBase64);

  const trustedKeys: TrustedSnapshotPublicKey[] = [];
  for (const item of raw.trustedKeys) {
    if (
      !isObject(item)
      || typeof item.keyId !== 'string' || !item.keyId.trim()
      || item.algorithm !== 'Ed25519'
      || item.format !== 'X.509-SPKI-DER-BASE64'
      || typeof item.publicKeyBase64 !== 'string'
      || typeof item.active !== 'boolean'
    ) {
      throw new ApiError('Khóa trong danh sách tin cậy không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
    }
    extractEd25519PublicKeyFromSpkiBase64(item.publicKeyBase64);
    trustedKeys.push({
      keyId: item.keyId.trim(),
      algorithm: item.algorithm,
      format: item.format,
      publicKeyBase64: item.publicKeyBase64.trim(),
      active: item.active,
    });
  }
  return {
    keyId: raw.keyId.trim(),
    algorithm: raw.algorithm,
    format: raw.format,
    publicKeyBase64: raw.publicKeyBase64.trim(),
    trustedKeys,
  };
}

function normalizeNullableUuid(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (!isUuid(v)) throw new ApiError('Trường UUID trong snapshot không hợp lệ.', 502, 'SNAPSHOT_INVALID');
  return v.trim();
}

function validateSnapshotPayload(raw: unknown): OperationalSnapshotPayload {
  if (
    !isObject(raw)
    || !isUuid(raw.cruiseId)
    || typeof raw.cruiseCode !== 'string'
    || !isUuid(raw.shipId)
    || (raw.actorType !== 'DEVICE' && raw.actorType !== 'HUMAN')
    || !Array.isArray(raw.offerings)
    || !Array.isArray(raw.passengers)
  ) {
    throw new ApiError('Nội dung payload snapshot ngoại tuyến không đúng định dạng.', 502, 'SNAPSHOT_INVALID');
  }
  return {
    cruiseId: raw.cruiseId,
    cruiseCode: raw.cruiseCode,
    shipId: raw.shipId,
    actorType: raw.actorType,
    deviceId: normalizeNullableUuid(raw.deviceId),
    actorUserId: normalizeNullableUuid(raw.actorUserId),
    posPlacementId: normalizeNullableUuid(raw.posPlacementId),
    shipAreaId: normalizeNullableUuid(raw.shipAreaId),
    departureAt: typeof raw.departureAt === 'string' ? raw.departureAt : null,
    returnAt: typeof raw.returnAt === 'string' ? raw.returnAt : null,
    offerings: raw.offerings as SnapshotOffering[],
    passengers: raw.passengers as SnapshotPassengerEntry[],
  };
}

/**
 * G2.4: Full fail-closed cryptographic & binding verification of raw HTTP snapshot response bytes.
 */
export function verifyRawOperationalSnapshotResponse(
  rawResponseText: string,
  trustedKeyring: SnapshotPublicKeyView,
  binding: TrustedSessionBinding,
  nowMs = Date.now(),
): VerifiedOperationalSnapshot {
  let parsedOuter: unknown;
  try {
    parsedOuter = JSON.parse(rawResponseText);
  } catch {
    throw new ApiError('Phản hồi snapshot ngoại tuyến không phải JSON hợp lệ.', 502, 'SNAPSHOT_INVALID');
  }
  if (!isObject(parsedOuter)) {
    throw new ApiError('Phản hồi snapshot ngoại tuyến không hợp lệ.', 502, 'SNAPSHOT_INVALID');
  }

  // Extract raw @JsonRawValue payloadJson bytes verbatim from HTTP body
  const rawPayloadSegment = extractRawJsonPropertyValue(rawResponseText, 'payloadJson');
  if (!rawPayloadSegment) {
    throw new ApiError('Thiếu payloadJson gốc trong phản hồi snapshot.', 502, 'SNAPSHOT_INVALID');
  }
  // Support both embedded @JsonRawValue object and JSON-string-encoded canonical payload if ever wrapped
  const canonicalPayloadText = rawPayloadSegment.startsWith('"')
    ? (JSON.parse(rawPayloadSegment) as string)
    : rawPayloadSegment;

  if (
    !isUuid(parsedOuter.snapshotId)
    || typeof parsedOuter.snapshotVersion !== 'number' || !Number.isInteger(parsedOuter.snapshotVersion) || parsedOuter.snapshotVersion < 1
    || !isUuid(parsedOuter.sessionId)
    || !isUuid(parsedOuter.cruiseId)
    || !isUuid(parsedOuter.shipId)
    || (parsedOuter.actorType !== 'DEVICE' && parsedOuter.actorType !== 'HUMAN')
    || typeof parsedOuter.issuedAt !== 'string' || !Number.isFinite(Date.parse(parsedOuter.issuedAt))
    || typeof parsedOuter.captureValidFrom !== 'string' || !Number.isFinite(Date.parse(parsedOuter.captureValidFrom))
    || typeof parsedOuter.captureValidUntil !== 'string' || !Number.isFinite(Date.parse(parsedOuter.captureValidUntil))
    || typeof parsedOuter.uploadValidUntil !== 'string' || !Number.isFinite(Date.parse(parsedOuter.uploadValidUntil))
    || typeof parsedOuter.payloadChecksum !== 'string' || !/^[0-9a-f]{64}$/i.test(parsedOuter.payloadChecksum)
    || parsedOuter.signatureAlgorithm !== 'Ed25519'
    || typeof parsedOuter.signingKeyId !== 'string' || !parsedOuter.signingKeyId.trim()
    || typeof parsedOuter.serverSignature !== 'string' || !parsedOuter.serverSignature.trim()
  ) {
    throw new ApiError('Siêu dữ liệu chữ ký snapshot không hợp lệ hoặc thuật toán không được hỗ trợ.', 502, 'SNAPSHOT_INVALID');
  }

  const metadata: OperationalSnapshotMetadata = {
    snapshotId: parsedOuter.snapshotId,
    snapshotVersion: parsedOuter.snapshotVersion,
    sessionId: parsedOuter.sessionId,
    cruiseId: parsedOuter.cruiseId,
    shipId: parsedOuter.shipId,
    actorType: parsedOuter.actorType,
    deviceId: normalizeNullableUuid(parsedOuter.deviceId),
    actorUserId: normalizeNullableUuid(parsedOuter.actorUserId),
    posPlacementId: normalizeNullableUuid(parsedOuter.posPlacementId),
    issuedAt: parsedOuter.issuedAt,
    captureValidFrom: parsedOuter.captureValidFrom,
    captureValidUntil: parsedOuter.captureValidUntil,
    uploadValidUntil: parsedOuter.uploadValidUntil,
    payloadChecksum: parsedOuter.payloadChecksum.toLowerCase(),
    signatureAlgorithm: parsedOuter.signatureAlgorithm,
    signingKeyId: parsedOuter.signingKeyId.trim(),
    serverSignature: parsedOuter.serverSignature.trim(),
  };

  // 1. Verify exact SHA-256 of raw canonical payload
  const actualChecksum = sha256Hex(canonicalPayloadText);
  if (actualChecksum !== metadata.payloadChecksum) {
    throw new ApiError('Mã băm SHA-256 của dữ liệu snapshot không khớp (nghi ngờ bị chỉnh sửa).', 409, 'SNAPSHOT_TAMPERED');
  }

  // 2. Lookup exact signingKeyId in trusted Backend keyring (fail closed on unknown key)
  const trustedEntry = trustedKeyring.trustedKeys.find(k => k.keyId === metadata.signingKeyId)
    ?? (trustedKeyring.keyId === metadata.signingKeyId
      ? {
          keyId: trustedKeyring.keyId,
          algorithm: trustedKeyring.algorithm,
          format: trustedKeyring.format,
          publicKeyBase64: trustedKeyring.publicKeyBase64,
          active: true,
        }
      : null);
  if (!trustedEntry) {
    throw new ApiError(`Khóa ký snapshot (${metadata.signingKeyId}) không nằm trong danh sách tin cậy.`, 409, 'UNTRUSTED_SIGNING_KEY');
  }

  // 3. Verify Ed25519 signature over exact Java signing envelope
  const rawPubKey = extractEd25519PublicKeyFromSpkiBase64(trustedEntry.publicKeyBase64);
  const sigBytes = base64ToBytes(metadata.serverSignature);
  const envelope = buildSnapshotSigningEnvelope(metadata);
  let sigOk = false;
  try {
    sigOk = ed25519.verify(sigBytes, utf8ToBytes(envelope), rawPubKey);
  } catch {
    sigOk = false;
  }
  if (!sigOk) {
    throw new ApiError('Chữ ký Ed25519 của snapshot ngoại tuyến không hợp lệ.', 409, 'SNAPSHOT_SIGNATURE_INVALID');
  }

  // 4. Verify outer metadata matches trusted session binding & anti-rollback
  if (
    metadata.sessionId.toLowerCase() !== binding.sessionId.toLowerCase()
    || metadata.snapshotId.toLowerCase() !== binding.snapshotId.toLowerCase()
    || metadata.snapshotVersion !== binding.snapshotVersion
    || metadata.cruiseId.toLowerCase() !== binding.cruiseId.toLowerCase()
    || metadata.actorType !== binding.actorType
    || (metadata.deviceId ?? '').toLowerCase() !== (binding.deviceId ?? '').toLowerCase()
    || (metadata.actorUserId ?? '').toLowerCase() !== (binding.actorUserId ?? '').toLowerCase()
    || (binding.shipId && metadata.shipId.toLowerCase() !== binding.shipId.toLowerCase())
    || metadata.captureValidFrom !== binding.captureValidFrom
    || metadata.captureValidUntil !== binding.captureValidUntil
    || metadata.uploadValidUntil !== binding.uploadValidUntil
  ) {
    throw new ApiError('Snapshot không khớp phạm vi phiên, thiết bị, tài khoản hoặc thời hạn đã cấp.', 409, 'SNAPSHOT_SCOPE_MISMATCH');
  }

  if (typeof binding.minAllowedSnapshotVersion === 'number' && metadata.snapshotVersion < binding.minAllowedSnapshotVersion) {
    throw new ApiError('Phát hiện snapshot phiên bản cũ hơn (rollback); từ chối kích hoạt.', 409, 'SNAPSHOT_ROLLBACK');
  }

  if (Date.parse(metadata.uploadValidUntil) <= nowMs) {
    throw new ApiError('Snapshot ngoại tuyến đã quá hạn tải lên.', 409, 'SNAPSHOT_EXPIRED');
  }

  // 5. Verify signed payload internal identities match outer metadata
  const payload = validateSnapshotPayload(JSON.parse(canonicalPayloadText));
  if (
    payload.cruiseId.toLowerCase() !== metadata.cruiseId.toLowerCase()
    || payload.shipId.toLowerCase() !== metadata.shipId.toLowerCase()
    || payload.actorType !== metadata.actorType
    || (payload.deviceId ?? '').toLowerCase() !== (metadata.deviceId ?? '').toLowerCase()
    || (payload.actorUserId ?? '').toLowerCase() !== (metadata.actorUserId ?? '').toLowerCase()
    || (payload.posPlacementId ?? '').toLowerCase() !== (metadata.posPlacementId ?? '').toLowerCase()
  ) {
    throw new ApiError('Danh tính bên trong payload snapshot không khớp siêu dữ liệu đã ký.', 409, 'SNAPSHOT_PAYLOAD_MISMATCH');
  }

  return {
    apiUrl: binding.apiUrl,
    metadata,
    payload,
    verifiedAtMs: nowMs,
  };
}
