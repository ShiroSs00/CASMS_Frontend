import { api, ApiError, getApiUrl } from '@/lib/api';
import { registerSessionCleanup, useAuth } from '@/features/auth/session-store';
import { isPassengerWorkspace } from '@/features/auth/workspace-navigation';
import {
  loadEncryptedPassengerCache,
  saveEncryptedPassengerCache,
} from '@/features/offline-clean-core/passenger-offline-cache';
import { getProductionShipMapDiskCache } from '@/features/offline-clean-core/ship-map-disk-cache';
import {
  ccPassengerKey,
  isVerifiedPassengerScope,
  runInVerifiedPassengerScope,
} from './passenger-clean-core-hooks';
import type { TripSelectionScope } from './passenger-trip-store';
import type { TripCacheMetadata, TripOfferingWindowView } from './passenger-clean-core-types';

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SHA256_PATTERN = /^[0-9a-f]{64}$/i;
const KNOWN_ASSET_AVAILABILITY = new Set(['AVAILABLE', 'NO_ASSET', 'PASSENGER_SAFE_ASSET_PENDING']);
export const MAX_SHIP_GLB_BYTES = 24 * 1024 * 1024; // 24 MB cap

const GLB_MAGIC = 0x46546c67; // "glTF" little-endian
const GLB_CHUNK_JSON = 0x4e4f534a; // "JSON" little-endian
const GLB_CHUNK_BIN = 0x004e4942; // "BIN\0" little-endian

export type ShipMapAreaView = {
  modelAreaId: string;
  physicalAreaId: string | null;
  areaCode: string;
  displayName: string;
  areaType: string;
  deckCode: string;
  capacity: number | null;
  geometryJson: unknown;
};

export type ShipMapDeckView = {
  deckCode: string;
  ordinal: number;
  displayName: string;
  areas: ShipMapAreaView[];
};

export type ShipMapCabinMarker = {
  bookingPassengerId: string;
  label: string;
  cabinCode: string | null;
  cabinTypeName: string | null;
  deckCode: string | null;
  managedCompanion: boolean;
};

export type ShipMapOnboardServiceMarker = {
  cruiseOfferingId: string;
  benefitCategory: string;
  offeringName: string;
  deckCode: string | null;
  physicalAreaId: string | null;
  modelAreaId: string | null;
  locationSummary: string | null;
  hasEntitlement: boolean;
  entitlementSource: string | null;
  scheduledWindows: TripOfferingWindowView[];
};

export type ShipMapShoreActivityView = {
  cruiseOfferingId: string;
  offeringName: string;
  locationSummary: string | null;
  hasEntitlement: boolean;
  scheduledWindows: TripOfferingWindowView[];
};

/** Exact match: PassengerWorkspaceDtos.ShipMapView */
export type ShipMapView = {
  bookingId: string;
  cruiseId: string;
  shipId: string;
  shipModelId: string | null;
  modelVersionId: string | null;
  shipCode: string;
  shipName: string;
  manifestSha256: string | null;
  assetAvailability: 'AVAILABLE' | 'NO_ASSET' | 'PASSENGER_SAFE_ASSET_PENDING';
  assetSha256: string | null;
  assetByteLength: number | null;
  assetEndpointPath: string | null;
  decks: ShipMapDeckView[];
  cabinMarkers: ShipMapCabinMarker[];
  onboardServices: ShipMapOnboardServiceMarker[];
  shoreActivities: ShipMapShoreActivityView[];
  cacheMetadata: TripCacheMetadata | null;
};

function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_PATTERN.test(v);
}

function isNullableUuid(v: unknown): boolean {
  return v === null || v === undefined || isUuid(v);
}

function isNullableString(v: unknown): boolean {
  return v === null || v === undefined || typeof v === 'string';
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function contractError(detail: string): ApiError {
  return new ApiError(`Dữ liệu sơ đồ tàu không đúng định dạng (${detail}).`, 502, 'CONTRACT_VIOLATION');
}

function validateScheduledWindows(raw: unknown, label: string): void {
  if (!Array.isArray(raw)) throw contractError(`${label}.scheduledWindows`);
  for (const w of raw) {
    if (
      !isObject(w)
      || !isUuid(w.windowId)
      || !isFiniteNumber(w.seq)
      || typeof w.startsAt !== 'string'
      || typeof w.endsAt !== 'string'
      || !isFiniteNumber(w.capacity)
    ) {
      throw contractError(`${label}.scheduledWindow`);
    }
  }
}

export function canonicalShipMapAssetPath(bookingId: string): string {
  return `/api/passenger/me/trips/${bookingId.toLowerCase()}/ship-map/asset`;
}

export function resolveAreaNodeCandidate(area: ShipMapAreaView): string | null {
  if (isObject(area.geometryJson)) {
    const nodeName = area.geometryJson.nodeName ?? area.geometryJson.glbNodeName ?? area.geometryJson.meshName;
    if (typeof nodeName === 'string' && nodeName.trim()) {
      return nodeName.trim();
    }
  }
  return area.areaCode.trim() || null;
}

export function validateShipMapResponse(
  raw: unknown,
  expectedBookingId: string,
  expectedCruiseId?: string | null,
): ShipMapView {
  if (!isObject(raw)) throw contractError('ship-map-object');
  if (!isUuid(raw.bookingId) || raw.bookingId.toLowerCase() !== expectedBookingId.toLowerCase()) {
    throw contractError('bookingId-mismatch');
  }
  if (!isUuid(raw.cruiseId)) throw contractError('cruiseId');
  if (expectedCruiseId && raw.cruiseId.toLowerCase() !== expectedCruiseId.toLowerCase()) {
    throw contractError('cruiseId-mismatch');
  }
  if (!isUuid(raw.shipId) || typeof raw.shipCode !== 'string' || typeof raw.shipName !== 'string') {
    throw contractError('ship-identity');
  }
  if (!isNullableUuid(raw.shipModelId) || !isNullableUuid(raw.modelVersionId)) {
    throw contractError('model-identity');
  }
  if (typeof raw.assetAvailability !== 'string' || !KNOWN_ASSET_AVAILABILITY.has(raw.assetAvailability)) {
    throw contractError('assetAvailability');
  }
  if (raw.manifestSha256 !== null && raw.manifestSha256 !== undefined) {
    if (typeof raw.manifestSha256 !== 'string' || !SHA256_PATTERN.test(raw.manifestSha256)) {
      throw contractError('manifestSha256');
    }
  }
  if (raw.assetSha256 !== null && raw.assetSha256 !== undefined) {
    if (typeof raw.assetSha256 !== 'string' || !SHA256_PATTERN.test(raw.assetSha256)) {
      throw contractError('assetSha256');
    }
  }
  if (raw.assetByteLength !== null && raw.assetByteLength !== undefined) {
    if (!isFiniteNumber(raw.assetByteLength) || raw.assetByteLength <= 0 || raw.assetByteLength > MAX_SHIP_GLB_BYTES) {
      throw contractError('assetByteLength');
    }
  }
  if (raw.assetEndpointPath !== null && raw.assetEndpointPath !== undefined) {
    const expectedPath = canonicalShipMapAssetPath(expectedBookingId);
    if (typeof raw.assetEndpointPath !== 'string' || raw.assetEndpointPath.toLowerCase() !== expectedPath) {
      throw contractError('assetEndpointPath');
    }
  }

  // Nested arrays: reject null or malformed items while accepting valid empty arrays.
  if (!Array.isArray(raw.decks)) throw contractError('decks');
  for (const deck of raw.decks) {
    if (
      !isObject(deck)
      || typeof deck.deckCode !== 'string'
      || !isFiniteNumber(deck.ordinal)
      || typeof deck.displayName !== 'string'
      || !Array.isArray(deck.areas)
    ) {
      throw contractError('deck-item');
    }
    for (const area of deck.areas) {
      if (
        !isObject(area)
        || !isUuid(area.modelAreaId)
        || !isNullableUuid(area.physicalAreaId)
        || typeof area.areaCode !== 'string'
        || typeof area.displayName !== 'string'
        || typeof area.areaType !== 'string'
        || typeof area.deckCode !== 'string'
        || (area.capacity !== null && area.capacity !== undefined && !isFiniteNumber(area.capacity))
      ) {
        throw contractError('area-item');
      }
      if (area.geometryJson !== null && area.geometryJson !== undefined && typeof area.geometryJson !== 'object') {
        throw contractError('area-geometryJson');
      }
    }
  }

  if (!Array.isArray(raw.cabinMarkers)) throw contractError('cabinMarkers');
  for (const cabin of raw.cabinMarkers) {
    if (
      !isObject(cabin)
      || !isUuid(cabin.bookingPassengerId)
      || typeof cabin.label !== 'string'
      || !isNullableString(cabin.cabinCode)
      || !isNullableString(cabin.cabinTypeName)
      || !isNullableString(cabin.deckCode)
      || typeof cabin.managedCompanion !== 'boolean'
    ) {
      throw contractError('cabin-marker');
    }
  }

  if (!Array.isArray(raw.onboardServices)) throw contractError('onboardServices');
  for (const svc of raw.onboardServices) {
    if (
      !isObject(svc)
      || !isUuid(svc.cruiseOfferingId)
      || typeof svc.benefitCategory !== 'string'
      || typeof svc.offeringName !== 'string'
      || !isNullableString(svc.deckCode)
      || !isNullableUuid(svc.physicalAreaId)
      || !isNullableUuid(svc.modelAreaId)
      || !isNullableString(svc.locationSummary)
      || typeof svc.hasEntitlement !== 'boolean'
      || !isNullableString(svc.entitlementSource)
    ) {
      throw contractError('onboard-service');
    }
    validateScheduledWindows(svc.scheduledWindows, 'onboard-service');
  }

  if (!Array.isArray(raw.shoreActivities)) throw contractError('shoreActivities');
  for (const act of raw.shoreActivities) {
    if (
      !isObject(act)
      || !isUuid(act.cruiseOfferingId)
      || typeof act.offeringName !== 'string'
      || !isNullableString(act.locationSummary)
      || typeof act.hasEntitlement !== 'boolean'
    ) {
      throw contractError('shore-activity');
    }
    validateScheduledWindows(act.scheduledWindows, 'shore-activity');
  }

  if (raw.cacheMetadata !== null && raw.cacheMetadata !== undefined) {
    if (
      !isObject(raw.cacheMetadata)
      || !isUuid(raw.cacheMetadata.cruiseId)
      || !isUuid(raw.cacheMetadata.shipId)
      || typeof raw.cacheMetadata.generatedAt !== 'string'
    ) {
      throw contractError('cacheMetadata');
    }
  }

  return raw as unknown as ShipMapView;
}

/** Pure-JS RFC 6234 SHA-256 producing lowercase hex (works in Hermes + Node without extra deps). */
export function sha256Hex(data: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = data.length * 8;
  const paddedLen = (((data.length + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((W[i - 15] >>> 7) | (W[i - 15] << 25)) ^ ((W[i - 15] >>> 18) | (W[i - 15] << 14)) ^ (W[i - 15] >>> 3);
      const s1 = ((W[i - 2] >>> 17) | (W[i - 2] << 15)) ^ ((W[i - 2] >>> 19) | (W[i - 2] << 13)) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H).map(x => x.toString(16).padStart(8, '0')).join('');
}

function decodeUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8').decode(bytes);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

/**
 * FIX-R07: Structural GLB 2.0 + SHA-256 + byte-length validator.
 * Rejects header-only buffers, mismatched totalLength, corrupt/out-of-bounds chunks,
 * missing/invalid JSON chunk, oversized files, and SHA-256 mismatches.
 */
export function validateGlbBinary(
  bytes: Uint8Array,
  expectedSha256: string,
  maxBytes = MAX_SHIP_GLB_BYTES,
  expectedByteLength?: number | null,
): { sha256: string; byteLength: number } {
  if (!SHA256_PATTERN.test(expectedSha256)) {
    throw new ApiError('Mã kiểm tra SHA-256 của mô hình không hợp lệ.', 502, 'ASSET_CHECKSUM_INVALID');
  }
  if (bytes.byteLength < 20) {
    throw new ApiError('Tệp mô hình 3D bị lỗi hoặc thiếu dữ liệu GLB.', 502, 'ASSET_CORRUPT');
  }
  if (bytes.byteLength > maxBytes) {
    throw new ApiError('Tệp mô hình 3D vượt quá giới hạn dung lượng cho phép.', 413, 'ASSET_TOO_LARGE');
  }
  if (typeof expectedByteLength === 'number' && expectedByteLength > 0 && bytes.byteLength !== expectedByteLength) {
    throw new ApiError('Kích thước thực tế của tệp mô hình 3D không khớp manifest.', 502, 'ASSET_SIZE_MISMATCH');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(4, true) !== 2) {
    throw new ApiError('Tệp mô hình không phải định dạng GLB 2.0 hợp lệ.', 502, 'ASSET_UNSUPPORTED_FORMAT');
  }
  const declaredLength = view.getUint32(8, true);
  if (declaredLength !== bytes.byteLength) {
    throw new ApiError('Độ dài khai báo trong header GLB không khớp tệp tải về.', 502, 'ASSET_LENGTH_MISMATCH');
  }

  // First chunk MUST be JSON.
  let offset = 12;
  const firstChunkLen = view.getUint32(offset, true);
  const firstChunkType = view.getUint32(offset + 4, true);
  if (firstChunkType !== GLB_CHUNK_JSON || firstChunkLen === 0 || firstChunkLen % 4 !== 0 || offset + 8 + firstChunkLen > bytes.byteLength) {
    throw new ApiError('Cấu trúc JSON chunk của tệp GLB không hợp lệ.', 502, 'ASSET_INVALID_JSON_CHUNK');
  }
  const jsonBytes = bytes.subarray(offset + 8, offset + 8 + firstChunkLen);
  try {
    const parsed = JSON.parse(decodeUtf8(jsonBytes).trim()) as unknown;
    if (!isObject(parsed) || !isObject(parsed.asset) || typeof parsed.asset.version !== 'string') {
      throw new Error('invalid glTF asset header');
    }
  } catch {
    throw new ApiError('Nội dung JSON trong tệp GLB bị hỏng hoặc không hợp lệ.', 502, 'ASSET_INVALID_JSON_CHUNK');
  }

  offset += 8 + firstChunkLen;
  while (offset < bytes.byteLength) {
    if (offset + 8 > bytes.byteLength) {
      throw new ApiError('Header chunk tiếp theo trong tệp GLB bị cắt cụt.', 502, 'ASSET_CORRUPT_CHUNK');
    }
    const chunkLen = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    if (chunkLen % 4 !== 0 || offset + 8 + chunkLen > bytes.byteLength) {
      throw new ApiError('Ranh giới chunk trong tệp GLB không hợp lệ.', 502, 'ASSET_CORRUPT_CHUNK');
    }
    if (chunkType !== GLB_CHUNK_BIN && chunkType !== GLB_CHUNK_JSON) {
      // Unknown chunk types must still respect 4-byte aligned bounds (already checked above).
    }
    offset += 8 + chunkLen;
  }

  const actualSha = sha256Hex(bytes);
  if (actualSha.toLowerCase() !== expectedSha256.toLowerCase()) {
    throw new ApiError('Tệp mô hình 3D không khớp mã toàn vẹn SHA-256.', 502, 'ASSET_CHECKSUM_MISMATCH');
  }
  return { sha256: actualSha, byteLength: bytes.byteLength };
}

function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    result += alphabet[(triple >> 18) & 63];
    result += alphabet[(triple >> 12) & 63];
    result += i + 1 < bytes.length ? alphabet[(triple >> 6) & 63] : '=';
    result += i + 2 < bytes.length ? alphabet[triple & 63] : '=';
  }
  return result;
}

/**
 * FIX-R08: Bounded verified binary cache (max 1 Uint8Array entry; avoids retaining multiple
 * large Base64 strings in JS heap). Cleared immediately on logout/account switch.
 * Note: expo-file-system is not installed in package.json under MOB-04.1 scope lock;
 * this bounded verified Uint8Array cache serves as the fail-closed fallback.
 */
const verifiedGlbBytesCache = new Map<string, Uint8Array>();
const MAX_CACHE_ENTRIES = 1;

export function clearInMemoryGlbCacheOnly() {
  verifiedGlbBytesCache.clear();
}

export function clearVerifiedGlbCache() {
  verifiedGlbBytesCache.clear();
  void getProductionShipMapDiskCache().clearAll().catch(() => {});
}

export function verifiedGlbCacheSize(): number {
  return verifiedGlbBytesCache.size;
}

registerSessionCleanup(async () => {
  clearVerifiedGlbCache();
  await getProductionShipMapDiskCache().clearAll().catch(() => {});
});

export function glbCacheKey(params: {
  apiUrl: string;
  owner: string;
  signedInAt: number;
  bookingId: string;
  modelVersionId: string;
  assetSha256: string;
}): string {
  return [
    params.apiUrl,
    params.owner.toLowerCase(),
    String(params.signedInAt),
    params.bookingId.toLowerCase(),
    params.modelVersionId.toLowerCase(),
    params.assetSha256.toLowerCase(),
  ].join('|');
}

export async function getPassengerShipMap(
  bookingId: string,
  expectedCruiseId?: string | null,
  signal?: AbortSignal,
): Promise<ShipMapView> {
  if (!UUID_PATTERN.test(bookingId.trim())) {
    throw new ApiError('Mã đặt chỗ không hợp lệ.', 400, 'INVALID_BOOKING_ID');
  }
  const raw = await api.request<unknown>(`/passenger/me/trips/${bookingId.trim()}/ship-map`, {
    method: 'GET',
    signal,
  });
  return validateShipMapResponse(raw, bookingId.trim(), expectedCruiseId);
}

export type ShipMapCachedResult = {
  data: ShipMapView;
  fromOfflineCache: boolean;
  cachedAtMs: number | null;
  staleNotice: string | null;
};

/**
 * PRE-F01: Canonical route-level query configuration for PassengerShipMapWorkspace.
 * - Uses explicit `{ allowOfflineRead: true }` so valid OFFLINE_RESUMED_VALID sessions enable local cache reads.
 * - Separates live and offline query keys so stale cache entries never masquerade as live data.
 * - Uses `networkMode: 'always'` so React Query executes local encrypted cache reads while disconnected.
 * - Enforces pre- and post-request verified passenger scope via `runInVerifiedPassengerScope`.
 */
export function buildShipMapQueryConfig(params: {
  scope: TripSelectionScope | null;
  isOfflineMode: boolean;
  bookingId: string | null;
  expectedCruiseId: string | null;
  nowMs?: number;
  fetcher?: (bookingId: string, expectedCruiseId: string, signal?: AbortSignal) => Promise<ShipMapView>;
}) {
  const { scope, isOfflineMode, bookingId, expectedCruiseId, nowMs = Date.now(), fetcher } = params;
  const enabled = Boolean(
    scope
      && bookingId
      && expectedCruiseId
      && isVerifiedPassengerScope(scope, nowMs, { allowOfflineRead: true }),
  );
  return {
    queryKey: ccPassengerKey(
      scope,
      'ship-map',
      isOfflineMode ? 'offline' : 'live',
      bookingId ?? 'none',
      expectedCruiseId ?? 'none',
    ),
    enabled,
    networkMode: 'always' as const,
    queryFn: ({ signal }: { signal?: AbortSignal }) =>
      runInVerifiedPassengerScope(
        scope,
        () =>
          getPassengerShipMapWithOfflineCache({
            bookingId: bookingId!,
            expectedCruiseId: expectedCruiseId!,
            signal,
            fetcher,
          }),
        { allowOfflineRead: true },
      ),
  };
}

/**
 * CLEAN-F04 (G05): End-to-end offline-capable Ship Map metadata loader.
 * - Persists verified ShipMapView into encrypted passenger cache bound to (apiUrl, userId, bookingId, cruiseId).
 * - In OFFLINE_RESUMED_VALID mode, loads verified cached metadata with 0 network calls and re-validates DTO + scope.
 * - Fails closed with OFFLINE_SHIP_MAP_UNAVAILABLE on offline cache miss or invalid/corrupted/mismatched cache.
 */
export async function getPassengerShipMapWithOfflineCache(params: {
  bookingId: string;
  expectedCruiseId: string;
  signal?: AbortSignal;
  fetcher?: (bookingId: string, expectedCruiseId: string, signal?: AbortSignal) => Promise<ShipMapView>;
}): Promise<ShipMapCachedResult> {
  const { bookingId, expectedCruiseId, signal, fetcher = getPassengerShipMap } = params;
  const trimmedBooking = bookingId.trim();
  const trimmedCruise = expectedCruiseId.trim();
  if (!UUID_PATTERN.test(trimmedBooking) || !UUID_PATTERN.test(trimmedCruise)) {
    throw new ApiError('Thông tin chuyến đi không hợp lệ.', 400, 'INVALID_ID');
  }

  const auth = useAuth.getState();
  const nowMs = Date.now();
  const isLiveAuthorized = Boolean(
    auth.status === 'authenticated'
      && auth.mode !== 'offline'
      && auth.session
      && isPassengerWorkspace(auth.session.user)
      && auth.session.expiresAt > nowMs,
  );
  const isOfflineAuthorized = Boolean(
    auth.mode === 'offline'
      && auth.offlineAuthority?.state === 'OFFLINE_RESUMED_VALID'
      && auth.offlineResumedSession
      && isPassengerWorkspace(auth.offlineResumedSession.user)
      && auth.offlineResumedSession.expiresAt > nowMs,
  );
  if (!isLiveAuthorized && !isOfflineAuthorized) {
    throw new ApiError('Phiên đăng nhập đã hết hạn hoặc không có quyền truy cập.', 401, 'UNAUTHORIZED');
  }
  const activeSession = isLiveAuthorized ? auth.session! : auth.offlineResumedSession!;
  const apiUrl = getApiUrl();
  const userId = activeSession.user.id;
  const cacheResource = `ship-map:${trimmedBooking.toLowerCase()}:${trimmedCruise.toLowerCase()}`;

  const tryReadVerifiedCache = async (): Promise<ShipMapCachedResult | null> => {
    const cached = await loadEncryptedPassengerCache<unknown>(
      { apiUrl, ownerUserId: userId },
      cacheResource,
      Date.now(),
    ).catch(() => null);
    if (!cached) return null;
    try {
      const validated = validateShipMapResponse(cached.data, trimmedBooking, trimmedCruise);
      return {
        data: validated,
        fromOfflineCache: true,
        cachedAtMs: cached.cachedAtMs,
        staleNotice:
          cached.staleNotice
          ?? 'Đang hiển thị sơ đồ tàu đã lưu ngoại tuyến (có thể chưa phản ánh cập nhật mới nhất).',
      };
    } catch {
      return null;
    }
  };

  if (!isLiveAuthorized) {
    const cachedResult = await tryReadVerifiedCache();
    if (!cachedResult) {
      throw new ApiError(
        'Chưa có dữ liệu sơ đồ tàu được lưu ngoại tuyến cho chuyến đi này. Vui lòng kết nối mạng để tải lần đầu.',
        0,
        'OFFLINE_SHIP_MAP_UNAVAILABLE',
      );
    }
    return cachedResult;
  }

  try {
    const liveData = await fetcher(trimmedBooking, trimmedCruise, signal);
    // Re-verify live scope before saving to encrypted cache
    const after = useAuth.getState();
    if (
      after.status === 'authenticated'
      && after.mode !== 'offline'
      && after.session?.user.id === userId
      && after.session.signedInAt === activeSession.signedInAt
      && getApiUrl() === apiUrl
    ) {
      await saveEncryptedPassengerCache(
        { apiUrl, ownerUserId: userId },
        cacheResource,
        liveData,
      ).catch(() => {});
    }
    return {
      data: liveData,
      fromOfflineCache: false,
      cachedAtMs: Date.now(),
      staleNotice: null,
    };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
      throw error;
    }
    const fallback = await tryReadVerifiedCache();
    if (fallback) return fallback;
    throw error;
  }
}

/**
 * FIX-R07/R08: Authenticated binary GLB fetch with strict pre/during/post integrity checks:
 * - Verified PASSENGER role + unexpired session before AND after download.
 * - Bearer token in header ONLY (`redirect: 'error'`, `cache: 'no-store'`).
 * - Mandatory `X-Asset-Sha256` header check + `ETag` verification (when present).
 * - Actual byte length check against manifest + structural GLB 2.0 & SHA-256 verification.
 * - Canceled/stale requests never publish into the bounded binary cache.
 */
export async function fetchAuthenticatedShipMapAssetBase64(params: {
  bookingId: string;
  modelVersionId: string;
  expectedAssetSha256: string;
  expectedByteLength?: number | null;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const { bookingId, modelVersionId, expectedAssetSha256, expectedByteLength, signal, fetchImpl = fetch } = params;
  if (!UUID_PATTERN.test(bookingId) || !UUID_PATTERN.test(modelVersionId)) {
    throw new ApiError('Thông tin mô hình tàu không hợp lệ.', 400, 'INVALID_ID');
  }
  if (!SHA256_PATTERN.test(expectedAssetSha256)) {
    throw new ApiError('Mã kiểm tra SHA-256 của mô hình không hợp lệ.', 502, 'ASSET_CHECKSUM_INVALID');
  }
  if (typeof expectedByteLength === 'number' && (expectedByteLength <= 0 || expectedByteLength > MAX_SHIP_GLB_BYTES)) {
    throw new ApiError('Kích thước mô hình 3D vượt quá giới hạn cho phép.', 413, 'ASSET_TOO_LARGE');
  }

  const auth = useAuth.getState();
  const nowMs = Date.now();
  const isLiveAuthorized = Boolean(
    auth.status === 'authenticated'
      && auth.mode !== 'offline'
      && auth.session
      && isPassengerWorkspace(auth.session.user)
      && auth.session.expiresAt > nowMs,
  );
  const isOfflineAuthorized = Boolean(
    auth.mode === 'offline'
      && auth.offlineAuthority?.state === 'OFFLINE_RESUMED_VALID'
      && auth.offlineResumedSession
      && isPassengerWorkspace(auth.offlineResumedSession.user)
      && auth.offlineResumedSession.expiresAt > nowMs,
  );
  if (!isLiveAuthorized && !isOfflineAuthorized) {
    throw new ApiError('Phiên đăng nhập đã hết hạn hoặc không có quyền truy cập.', 401, 'UNAUTHORIZED');
  }
  const activeSession = isLiveAuthorized ? auth.session! : auth.offlineResumedSession!;
  const originApiUrl = getApiUrl();
  const originOwner = activeSession.user.id;
  const originSignedInAt = activeSession.signedInAt;
  const cacheKey = glbCacheKey({
    apiUrl: originApiUrl,
    owner: originOwner,
    signedInAt: originSignedInAt,
    bookingId,
    modelVersionId,
    assetSha256: expectedAssetSha256,
  });

  if (signal?.aborted) {
    throw new ApiError('Đã hủy tải mô hình 3D.', 499, 'ABORTED');
  }

  const cachedBytes = verifiedGlbBytesCache.get(cacheKey);
  if (cachedBytes) {
    // G0.4: Revalidate cached byte length against manifest & max cap; evict invalid entries.
    const lengthValid =
      cachedBytes.byteLength >= 20
      && cachedBytes.byteLength <= MAX_SHIP_GLB_BYTES
      && (typeof expectedByteLength !== 'number' || cachedBytes.byteLength === expectedByteLength);
    if (lengthValid) {
      return bytesToBase64(cachedBytes);
    }
    verifiedGlbBytesCache.delete(cacheKey);
  }

  const url = `${originApiUrl}/passenger/me/trips/${bookingId}/ship-map/asset`;
  const diskDescriptor = {
    apiUrl: originApiUrl,
    ownerUserId: originOwner,
    shipId: bookingId,
    assetUrl: url,
    modelVersion: modelVersionId,
    expectedSha256Hex: expectedAssetSha256,
    expectedByteLength: expectedByteLength ?? null,
  };

  // FIX-07: Check bounded private native disk cache (survives app restart & offline reads).
  const diskHit = await getProductionShipMapDiskCache().readVerifiedCachedAsset(diskDescriptor).catch(() => null);
  if (diskHit) {
    if (signal?.aborted) {
      throw new ApiError('Đã hủy tải mô hình 3D.', 499, 'ABORTED');
    }
    if (verifiedGlbBytesCache.size >= MAX_CACHE_ENTRIES) {
      verifiedGlbBytesCache.clear();
    }
    verifiedGlbBytesCache.set(cacheKey, diskHit);
    return bytesToBase64(diskHit);
  }

  // CLEAN-05 (G05): In offline mode, NEVER attempt live network download or fabricate a fake 3D model on cache miss.
  if (!isLiveAuthorized) {
    throw new ApiError(
      'Chưa có mô hình tàu 3D đã xác minh trong bộ nhớ ngoại tuyến cho chuyến đi này.',
      0,
      'OFFLINE_SHIP_MODEL_UNAVAILABLE',
    );
  }

  const response = await fetchImpl(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${activeSession.accessToken}`,
      Accept: 'model/gltf-binary, application/octet-stream',
    },
    cache: 'no-store',
    redirect: 'error',
    signal,
  });

  if (signal?.aborted) {
    throw new ApiError('Đã hủy tải mô hình 3D.', 499, 'ABORTED');
  }
  if (!response.ok) {
    throw new ApiError('Không tải được mô hình 3D của tàu.', response.status, 'ASSET_DOWNLOAD_FAILED');
  }

  // FIX-R07: PassengerWorkspaceApi.java always sets X-Asset-Sha256; reject if missing or mismatched.
  const headerSha = response.headers.get('X-Asset-Sha256')?.trim();
  if (!headerSha || !SHA256_PATTERN.test(headerSha) || headerSha.toLowerCase() !== expectedAssetSha256.toLowerCase()) {
    throw new ApiError('Header X-Asset-Sha256 thiếu hoặc không khớp manifest.', 502, 'ASSET_HEADER_MISMATCH');
  }
  const etag = response.headers.get('ETag')?.replace(/^W\//, '').replace(/^"|"$/g, '').trim();
  if (etag && SHA256_PATTERN.test(etag) && etag.toLowerCase() !== expectedAssetSha256.toLowerCase()) {
    throw new ApiError('ETag của tệp mô hình không khớp manifest.', 502, 'ASSET_ETAG_MISMATCH');
  }
  const contentLengthHeader = response.headers.get('Content-Length');
  if (contentLengthHeader) {
    const parsedLen = Number(contentLengthHeader);
    if (Number.isFinite(parsedLen) && parsedLen > MAX_SHIP_GLB_BYTES) {
      throw new ApiError('Tệp mô hình 3D vượt quá giới hạn dung lượng 24 MB.', 413, 'ASSET_TOO_LARGE');
    }
  }

  const buffer = await response.arrayBuffer();
  if (signal?.aborted) {
    throw new ApiError('Đã hủy tải mô hình 3D.', 499, 'ABORTED');
  }

  const bytes = new Uint8Array(buffer);
  validateGlbBinary(bytes, expectedAssetSha256, MAX_SHIP_GLB_BYTES, expectedByteLength);

  // FIX-R07D: Re-verify full session scope + expiry + role + environment before publishing to cache.
  const live = useAuth.getState();
  if (
    signal?.aborted
    || live.status !== 'authenticated'
    || !live.session
    || !isPassengerWorkspace(live.session.user)
    || live.session.expiresAt <= Date.now()
    || live.session.user.id !== originOwner
    || live.session.signedInAt !== originSignedInAt
    || getApiUrl() !== originApiUrl
  ) {
    throw new ApiError('Phiên đăng nhập đã thay đổi hoặc hết hạn trong lúc tải mô hình.', 401, 'SCOPE_CHANGED');
  }

  if (verifiedGlbBytesCache.size >= MAX_CACHE_ENTRIES) {
    verifiedGlbBytesCache.clear();
  }
  verifiedGlbBytesCache.set(cacheKey, bytes);
  void getProductionShipMapDiskCache().storeVerifiedAssetAtomically(diskDescriptor, bytes, signal).catch(() => {});
  return bytesToBase64(bytes);
}

export function assetAvailabilityLabel(status: string | null | undefined): string {
  switch (status) {
    case 'AVAILABLE': return 'Mô hình 3D sẵn sàng';
    case 'NO_ASSET': return 'Tàu chưa có mô hình 3D';
    case 'PASSENGER_SAFE_ASSET_PENDING': return 'Mô hình 3D đang chờ kiểm duyệt an toàn cho hành khách';
    default: return 'Mô hình 3D chưa khả dụng';
  }
}
