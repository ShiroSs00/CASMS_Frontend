import { gcm } from '@noble/ciphers/aes.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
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

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.trim();
  if (!clean) {
    throw new ApiError('Dữ liệu mã hóa trống.', 500, 'DECRYPT_FAILED');
  }
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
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
    const decoded = new TextDecoder().decode(plaintext);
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
