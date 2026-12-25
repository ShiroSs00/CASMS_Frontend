import { create } from 'zustand';
import { registerSessionCleanup } from '@/features/auth/session-store';
import { decryptVaultJson, encryptVaultJson } from '@/features/offline-clean-core/crypto-vault';
import {
  getEncryptedSqliteDriver,
  runSerializedDbTransaction,
  type SqliteRow,
} from '@/features/offline-clean-core/encrypted-sqlite-store';

export type TripSelectionScope = {
  apiUrl: string;
  owner: string;
  signedInAt: number;
};

type SelectedTripState = {
  scope: TripSelectionScope | null;
  bookingId: string | null;
  selectionSeq: number;
};

const NAMESPACE = 'passenger_trip_selection_v1';
const BOOKING_ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const useSelectedTrip = create<SelectedTripState>(() => ({
  scope: null,
  bookingId: null,
  selectionSeq: 0,
}));

function matchesScope(a: TripSelectionScope | null, b: TripSelectionScope | null): boolean {
  if (!a || !b) return false;
  return a.apiUrl === b.apiUrl && a.owner.toLowerCase() === b.owner.toLowerCase() && a.signedInAt === b.signedInAt;
}

function selectionEntryKey(scope: TripSelectionScope): string {
  return `${scope.apiUrl}|${scope.owner.toLowerCase()}|${scope.signedInAt}`;
}

function selectionAad(scope: TripSelectionScope): string {
  return `${NAMESPACE}|${selectionEntryKey(scope)}`;
}

function isValidBookingId(value: unknown): value is string {
  return typeof value === 'string' && BOOKING_ID_PATTERN.test(value.trim());
}

async function persistScopedSelection(scope: TripSelectionScope, bookingId: string | null, seq: number): Promise<void> {
  try {
    const db = await getEncryptedSqliteDriver();
    const key = selectionEntryKey(scope);
    if (useSelectedTrip.getState().selectionSeq !== seq) return;
    if (!bookingId) {
      await runSerializedDbTransaction(db, async tx => {
        if (useSelectedTrip.getState().selectionSeq !== seq) return;
        await tx.runAsync('DELETE FROM kv_encrypted WHERE namespace = ? AND entry_key = ?', [NAMESPACE, key]);
      });
      return;
    }
    const cipher = await encryptVaultJson({ bookingId, updatedAtMs: Date.now() }, selectionAad(scope));
    if (useSelectedTrip.getState().selectionSeq !== seq) return;
    await runSerializedDbTransaction(db, async tx => {
      if (useSelectedTrip.getState().selectionSeq !== seq) return;
      await tx.runAsync(
        `INSERT OR REPLACE INTO kv_encrypted (
          namespace, entry_key, api_url, principal_id, updated_at_ms, expires_at_ms, ciphertext_b64
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [NAMESPACE, key, scope.apiUrl, scope.owner.toLowerCase(), Date.now(), null, cipher],
      );
    });
  } catch {
    // Non-fatal persistence failure: in-memory selection remains intact.
  }
}

async function clearPersistedSelections(): Promise<void> {
  try {
    const db = await getEncryptedSqliteDriver();
    await runSerializedDbTransaction(db, async tx => {
      await tx.runAsync('DELETE FROM kv_encrypted WHERE namespace = ?', [NAMESPACE]);
    });
  } catch {
    // Non-fatal cleanup failure.
  }
}

export function getScopedBookingId(scope: TripSelectionScope | null): string | null {
  const state = useSelectedTrip.getState();
  return matchesScope(state.scope, scope) ? state.bookingId : null;
}

export function setScopedBookingId(scope: TripSelectionScope, bookingId: string | null) {
  const normalized = bookingId && isValidBookingId(bookingId) ? bookingId.trim() : null;
  let nextSeq = 0;
  useSelectedTrip.setState(prev => {
    nextSeq = prev.selectionSeq + 1;
    return { scope, bookingId: normalized, selectionSeq: nextSeq };
  });
  void persistScopedSelection(scope, normalized, nextSeq);
}

/**
 * MOB09-F02 (UX-01): Restores persisted selected bookingId scoped strictly by
 * (apiUrl, owner, signedInAt). Guards against stale async races during logout/account switch.
 */
export async function hydrateScopedBookingId(scope: TripSelectionScope): Promise<string | null> {
  const current = useSelectedTrip.getState();
  if (matchesScope(current.scope, scope) && current.bookingId) {
    return current.bookingId;
  }
  const startSeq = current.selectionSeq;
  try {
    const db = await getEncryptedSqliteDriver();
    const key = selectionEntryKey(scope);
    const row = await db.getFirstAsync<SqliteRow>(
      'SELECT * FROM kv_encrypted WHERE namespace = ? AND entry_key = ?',
      [NAMESPACE, key],
    );
    if (!row) return null;
    if (row.api_url !== scope.apiUrl || String(row.principal_id) !== scope.owner.toLowerCase()) {
      return null;
    }
    const decoded = await decryptVaultJson<{ bookingId?: unknown }>(
      String(row.ciphertext_b64),
      selectionAad(scope),
    );
    if (!isValidBookingId(decoded?.bookingId)) {
      await runSerializedDbTransaction(db, async tx => {
        await tx.runAsync('DELETE FROM kv_encrypted WHERE namespace = ? AND entry_key = ?', [NAMESPACE, key]);
      });
      return null;
    }
    // Race guard: do not apply if a newer selection, logout, or account switch happened while reading.
    if (useSelectedTrip.getState().selectionSeq !== startSeq) {
      return getScopedBookingId(scope);
    }
    const restoredId = decoded.bookingId.trim();
    useSelectedTrip.setState(prev => ({
      scope,
      bookingId: restoredId,
      selectionSeq: prev.selectionSeq + 1,
    }));
    return restoredId;
  } catch {
    return null;
  }
}

export function clearSelectedTrip() {
  useSelectedTrip.setState(prev => ({ scope: null, bookingId: null, selectionSeq: prev.selectionSeq + 1 }));
}

// Automatically clear in-memory and persisted trip selection whenever session clears, logs out, or rotates scope.
registerSessionCleanup(async () => {
  clearSelectedTrip();
  await clearPersistedSelections();
});
