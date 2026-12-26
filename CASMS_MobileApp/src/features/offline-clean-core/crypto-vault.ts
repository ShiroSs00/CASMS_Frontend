import { gcm } from '@noble/ciphers/aes.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import * as ExpoCrypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { ApiError } from '@/lib/api';

const MASTER_KEY_STORE_ID = 'casms.mob06.vault.aes256.key.v1';
const NONCE_BYTES = 12;
const KEY_BYTES = 32;

export type SecureKeyStorage = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string, options?: SecureStore.SecureStoreOptions): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

const defaultSecureKeyStorage: SecureKeyStorage = {
  getItemAsync: key => SecureStore.getItemAsync(key),
  setItemAsync: (key, value, options) => SecureStore.setItemAsync(key, value, options),
  deleteItemAsync: key => SecureStore.deleteItemAsync(key),
};

let activeKeyStorage: SecureKeyStorage = defaultSecureKeyStorage;
let cachedMasterKey: Uint8Array | null = null;
let keyInitPromise: Promise<Uint8Array> | null = null;

export function __setVaultKeyStorageForTest(storage: SecureKeyStorage | null): void {
  activeKeyStorage = storage ?? defaultSecureKeyStorage;
  cachedMasterKey = null;
  keyInitPromise = null;
}

export function __resetVaultKeyCacheForTest(): void {
  cachedMasterKey = null;
  keyInitPromise = null;
}

export function getSecureRandomBytes(length: number): Uint8Array {
  if (!Number.isInteger(length) || length <= 0) {
    throw new ApiError('Độ dài dữ liệu ngẫu nhiên không hợp lệ.', 500, 'CSPRNG_UNAVAILABLE');
  }
  // MOB-11.1 F01: Native Hermes (Android/iOS) does not define globalThis.crypto.getRandomValues by default.
  // Prefer ExpoCrypto.getRandomBytes (backed by Android SecureRandom / iOS SecRandomCopyBytes),
  // then fall back to Web Crypto CSPRNG (Node/browser). NEVER fall back to Math.random().
  if (typeof ExpoCrypto?.getRandomBytes === 'function') {
    const nativeBytes = ExpoCrypto.getRandomBytes(length);
    if (nativeBytes instanceof Uint8Array && nativeBytes.length === length) {
      return nativeBytes;
    }
  }
  const webCrypto = globalThis.crypto;
  if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    const buf = new Uint8Array(length);
    webCrypto.getRandomValues(buf);
    return buf;
  }
  throw new ApiError('Không có nguồn sinh số ngẫu nhiên an toàn (CSPRNG) trên thiết bị.', 500, 'CSPRNG_UNAVAILABLE');
}

/**
 * Cryptographically secure RFC 4122 UUID v4 generator backed by CSPRNG.
 */
export function generateSecureUuidV4(): string {
  const bytes = getSecureRandomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytesToHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Exact SHA-256 lowercase hex digest matching Java OfflineEventFingerprint.sha256Hex.
 */
export function sha256Hex(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? utf8ToBytes(input) : input;
  return bytesToHex(sha256(bytes));
}

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64_ALPHABET.length; i += 1) {
  B64_LOOKUP[B64_ALPHABET.charCodeAt(i)] = i;
}

/**
 * Pure RFC 4648 Base64 encoder (Hermes-safe; zero dependency on browser btoa).
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < len;
    const hasB2 = i + 2 < len;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHABET[(triplet >> 18) & 0x3f];
    out += B64_ALPHABET[(triplet >> 12) & 0x3f];
    out += hasB1 ? B64_ALPHABET[(triplet >> 6) & 0x3f] : '=';
    out += hasB2 ? B64_ALPHABET[triplet & 0x3f] : '=';
  }
  return out;
}

/**
 * Pure RFC 4648 Base64 decoder (Hermes-safe; zero dependency on browser atob).
 */
export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  if (!clean || clean.length % 4 !== 0) {
    throw new ApiError('Dữ liệu mã hóa không hợp lệ.', 500, 'DECRYPT_FAILED');
  }
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;
  const outLen = (clean.length / 4) * 3 - padding;
  const out = new Uint8Array(outLen);
  let outIdx = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const c2 = clean.charCodeAt(i + 2);
    const c3 = clean.charCodeAt(i + 3);
    const v0 = c0 < 128 ? B64_LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? B64_LOOKUP[c1] : -1;
    const v2 = c2 === 61 ? 0 : (c2 < 128 ? B64_LOOKUP[c2] : -1);
    const v3 = c3 === 61 ? 0 : (c3 < 128 ? B64_LOOKUP[c3] : -1);
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
      throw new ApiError('Ký tự Base64 không hợp lệ.', 500, 'DECRYPT_FAILED');
    }
    const triplet = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (outIdx < outLen) out[outIdx++] = (triplet >> 16) & 0xff;
    if (outIdx < outLen) out[outIdx++] = (triplet >> 8) & 0xff;
    if (outIdx < outLen) out[outIdx++] = triplet & 0xff;
  }
  return out;
}

/**
 * Pure RFC 3629 UTF-8 decoder (Hermes-safe; handles full Vietnamese Unicode & emoji without TextDecoder).
 */
export function bytesToUtf8(bytes: Uint8Array): string {
  const chunks: string[] = [];
  let i = 0;
  const len = bytes.length;
  while (i < len) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      chunks.push(String.fromCharCode(b0));
    } else if ((b0 & 0xe0) === 0xc0) {
      if (i >= len) throw new Error('Truncated 2-byte UTF-8');
      const b1 = bytes[i++];
      if ((b1 & 0xc0) !== 0x80) throw new Error('Invalid UTF-8 continuation');
      const cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
      if (cp < 0x80) throw new Error('Overlong UTF-8');
      chunks.push(String.fromCharCode(cp));
    } else if ((b0 & 0xf0) === 0xe0) {
      if (i + 1 >= len) throw new Error('Truncated 3-byte UTF-8');
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) throw new Error('Invalid UTF-8 continuation');
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) throw new Error('Invalid 3-byte UTF-8');
      chunks.push(String.fromCharCode(cp));
    } else if ((b0 & 0xf8) === 0xf0) {
      if (i + 2 >= len) throw new Error('Truncated 4-byte UTF-8');
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) {
        throw new Error('Invalid UTF-8 continuation');
      }
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      if (cp < 0x10000 || cp > 0x10ffff) throw new Error('Invalid 4-byte UTF-8');
      const offset = cp - 0x10000;
      chunks.push(String.fromCharCode(0xd800 + (offset >> 10), 0xdc00 + (offset & 0x3ff)));
    } else {
      throw new Error('Invalid UTF-8 lead byte');
    }
  }
  return chunks.join('');
}

let hasExistingEncryptedRowsCheck: (() => Promise<boolean>) | null = null;

export function registerExistingEncryptedRowsCheck(fn: (() => Promise<boolean>) | null): void {
  hasExistingEncryptedRowsCheck = fn;
}

/**
 * Loads or generates the 256-bit AES-GCM master key in SecureStore.
 * FIX-02: If encrypted records already exist in SQLite and the master key is missing from SecureStore,
 * FAIL CLOSED with MISSING_ENCRYPTION_KEY — NEVER silently generate a new key that orphans pending records.
 */
export async function getOrCreateVaultMasterKey(allowCreate = true): Promise<Uint8Array> {
  if (cachedMasterKey) return cachedMasterKey;
  if (!allowCreate) {
    const existing = await activeKeyStorage.getItemAsync(MASTER_KEY_STORE_ID);
    if (!existing) {
      throw new ApiError(
        'Thiếu khóa mã hóa cục bộ trong SecureStore; không thể giải mã dữ liệu ngoại tuyến.',
        500,
        'MISSING_ENCRYPTION_KEY',
      );
    }
    const decoded = base64ToBytes(existing);
    if (decoded.length !== KEY_BYTES) {
      throw new ApiError('Khóa mã hóa cục bộ bị hỏng định dạng.', 500, 'MISSING_ENCRYPTION_KEY');
    }
    cachedMasterKey = decoded;
    return decoded;
  }

  if (!keyInitPromise) {
    keyInitPromise = (async () => {
      const existing = await activeKeyStorage.getItemAsync(MASTER_KEY_STORE_ID);
      if (existing) {
        const decoded = base64ToBytes(existing);
        if (decoded.length !== KEY_BYTES) {
          throw new ApiError('Khóa mã hóa cục bộ bị hỏng định dạng.', 500, 'MISSING_ENCRYPTION_KEY');
        }
        cachedMasterKey = decoded;
        return decoded;
      }
      if (hasExistingEncryptedRowsCheck && (await hasExistingEncryptedRowsCheck())) {
        throw new ApiError(
          'Phát hiện bản ghi mã hóa đang tồn tại nhưng thiếu khóa giải mã trong SecureStore; tạm khóa để tránh làm mất dữ liệu chờ đồng bộ.',
          500,
          'MISSING_ENCRYPTION_KEY',
        );
      }
      const fresh = getSecureRandomBytes(KEY_BYTES);
      const encoded = bytesToBase64(fresh);
      await activeKeyStorage.setItemAsync(MASTER_KEY_STORE_ID, encoded, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
      cachedMasterKey = fresh;
      return fresh;
    })().finally(() => {
      keyInitPromise = null;
    });
  }
  return keyInitPromise;
}

/**
 * Encrypts a UTF-8 JSON-serializable object using AES-256-GCM with AAD binding.
 * Output format: "v1.<nonceB64>.<ciphertextWithTagB64>".
 */
export async function encryptVaultJson(value: unknown, aad: string): Promise<string> {
  const key = await getOrCreateVaultMasterKey(true);
  const nonce = getSecureRandomBytes(NONCE_BYTES);
  const plaintext = utf8ToBytes(JSON.stringify(value));
  const aadBytes = utf8ToBytes(aad);
  const sealed = gcm(key, nonce, aadBytes).encrypt(plaintext);
  return `v1.${bytesToBase64(nonce)}.${bytesToBase64(sealed)}`;
}

/**
 * Decrypts and authenticates an AES-256-GCM envelope with AAD verification.
 * Fails closed on tampered ciphertext, wrong AAD, or missing key.
 */
export async function decryptVaultJson<T>(envelope: string, aad: string): Promise<T> {
  const key = await getOrCreateVaultMasterKey(false);
  const parts = envelope.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new ApiError('Bản ghi mã hóa sai phiên bản hoặc bị hỏng.', 500, 'DECRYPT_FAILED');
  }
  try {
    const nonce = base64ToBytes(parts[1]);
    const sealed = base64ToBytes(parts[2]);
    if (nonce.length !== NONCE_BYTES) {
      throw new Error('Invalid nonce length');
    }
    const aadBytes = utf8ToBytes(aad);
    const plaintext = gcm(key, nonce, aadBytes).decrypt(sealed);
    const decoded = bytesToUtf8(plaintext);
    return JSON.parse(decoded) as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      'Không thể xác thực hoặc giải mã bản ghi cục bộ (có thể bị hỏng hoặc sai khóa).',
      500,
      'DECRYPT_FAILED',
    );
  }
}
