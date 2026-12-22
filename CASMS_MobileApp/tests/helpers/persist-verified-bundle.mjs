import { encryptVaultJson } from '../../src/features/offline-clean-core/crypto-vault.ts';
import { getEncryptedSqliteDriver } from '../../src/features/offline-clean-core/encrypted-sqlite-store.ts';

/**
 * Test-only fixture helper: persists a signed offline session bundle into the encrypted SQLite
 * trusted repository (`offline_session_v2`) so production code requires ZERO test bypasses (MOB07-R01).
 */
export async function persistVerifiedBundle(bundle) {
  const db = await getEncryptedSqliteDriver();
  const entryKey = `${bundle.apiUrl}|${bundle.principalType}|${bundle.principalId.toLowerCase()}|${bundle.session.cruiseId.toLowerCase()}|${bundle.session.sessionId.toLowerCase()}`;
  const cipher = await encryptVaultJson(bundle, `offline_session_v2|${entryKey}`);
  await db.runAsync(
    `INSERT OR REPLACE INTO kv_encrypted (
      namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      'offline_session_v2',
      entryKey,
      bundle.apiUrl,
      bundle.principalId.toLowerCase(),
      Date.now(),
      Date.parse(bundle.session.uploadValidUntil),
      cipher,
    ],
  );
  return bundle;
}
