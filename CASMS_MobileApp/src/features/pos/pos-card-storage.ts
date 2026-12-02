import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { z } from 'zod';

import { ApiError, getApiUrl } from '@/lib/api';

const legacyV1Key = 'ocevie.pos.pending-card-issue.v1';
const terminalCardKey = (terminalId: string) => `ocevie.pos.pending-card-terminal.${terminalId}`;
const accessibility = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const uuidSchema = z.guid();

export const cardRecoveryScopeSchema = z.object({
  backend: z.string().min(1),
  owner: uuidSchema,
  shipId: uuidSchema,
  terminalId: uuidSchema,
  areaId: uuidSchema,
  cruiseId: uuidSchema,
});
export type CardRecoveryScope = z.infer<typeof cardRecoveryScopeSchema>;

/** Minimal durable v2 card issuance journal: NO raw QR claim code, NO passengerName, NO tokens. */
const pendingCardIssueV2Schema = z.object({
  version: z.literal(2),
  operationId: z.string().min(1),
  scope: cardRecoveryScopeSchema,
  expectedBookingPassengerId: uuidSchema,
  cardIdentifier: z.string().min(1),
  createdAt: z.number(),
});
export type PendingCardIssue = z.infer<typeof pendingCardIssueV2Schema>;

export type CardJournalReadResult =
  | { kind: 'empty' }
  | { kind: 'own'; entry: PendingCardIssue }
  | { kind: 'blocked'; reason: 'other-scope' | 'legacy-v1' }
  | { kind: 'corrupted' }
  | { kind: 'unavailable' };

let webMemoryFallback: PendingCardIssue | null = null;
let journalQueue: Promise<unknown> = Promise.resolve();

function serializeJournal<T>(work: () => Promise<T>): Promise<T> {
  const next = journalQueue.catch(() => {}).then(work);
  journalQueue = next;
  return next;
}

function sameRecoveryScope(a: CardRecoveryScope, b: CardRecoveryScope): boolean {
  return (
    a.backend === b.backend &&
    a.owner.toLowerCase() === b.owner.toLowerCase() &&
    a.shipId.toLowerCase() === b.shipId.toLowerCase() &&
    a.terminalId.toLowerCase() === b.terminalId.toLowerCase() &&
    a.areaId.toLowerCase() === b.areaId.toLowerCase() &&
    a.cruiseId.toLowerCase() === b.cruiseId.toLowerCase()
  );
}

function sameIntent(a: PendingCardIssue, b: PendingCardIssue): boolean {
  return (
    a.operationId === b.operationId &&
    a.expectedBookingPassengerId.toLowerCase() === b.expectedBookingPassengerId.toLowerCase() &&
    a.cardIdentifier.toUpperCase() === b.cardIdentifier.toUpperCase() &&
    sameRecoveryScope(a.scope, b.scope)
  );
}

function parseV2(raw: string): PendingCardIssue | null {
  try {
    const parsed = pendingCardIssueV2Schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function readInternal(scope: CardRecoveryScope): Promise<CardJournalReadResult> {
  if (Platform.OS === 'web') {
    if (!webMemoryFallback) return { kind: 'empty' };
    return sameRecoveryScope(webMemoryFallback.scope, scope)
      ? { kind: 'own', entry: webMemoryFallback }
      : { kind: 'blocked', reason: 'other-scope' };
  }

  let rawV2: string | null;
  let rawV1: string | null;
  try {
    rawV2 = await SecureStore.getItemAsync(terminalCardKey(scope.terminalId));
    rawV1 = await SecureStore.getItemAsync(legacyV1Key);
  } catch {
    return { kind: 'unavailable' };
  }

  // Legacy v1 lacked backend URL & shipId; never guess its environment or delete it automatically.
  if (rawV1 !== null) {
    return { kind: 'blocked', reason: 'legacy-v1' };
  }

  if (rawV2 === null) {
    return { kind: 'empty' };
  }

  const parsed = parseV2(rawV2);
  if (!parsed) {
    return { kind: 'corrupted' };
  }

  if (!sameRecoveryScope(parsed.scope, scope)) {
    return { kind: 'blocked', reason: 'other-scope' };
  }

  return { kind: 'own', entry: parsed };
}

export function buildCardRecoveryScope(input: {
  owner: string;
  shipId: string;
  terminalId: string;
  areaId: string;
  cruiseId: string;
}): CardRecoveryScope {
  return cardRecoveryScopeSchema.parse({
    backend: getApiUrl(),
    ...input,
  });
}

export function readPendingCardIssue(scope: CardRecoveryScope): Promise<CardJournalReadResult> {
  return serializeJournal(() => readInternal(scope));
}

/**
 * Atomic read-before-write reservation.
 * Refuses to overwrite another pending issue or continue if native SecureStore fails.
 */
export function savePendingCardIssue(
  scope: CardRecoveryScope,
  entry: Omit<PendingCardIssue, 'version' | 'scope'>,
): Promise<PendingCardIssue> {
  const fullEntry: PendingCardIssue = pendingCardIssueV2Schema.parse({
    version: 2,
    scope,
    ...entry,
    cardIdentifier: entry.cardIdentifier.toUpperCase(),
  });

  return serializeJournal(async () => {
    const current = await readInternal(scope);
    if (current.kind === 'unavailable') {
      throw new ApiError('Không đọc được bộ nhớ bảo mật trên thiết bị. Chưa gửi lệnh cấp thẻ.', 500, 'POS_JOURNAL');
    }
    if (current.kind === 'corrupted') {
      throw new ApiError('Hồ sơ cấp thẻ chờ trên thiết bị bị lỗi dữ liệu. Liên hệ quản lý để đối soát.', 409, 'POS_JOURNAL_CORRUPTED');
    }
    if (current.kind === 'blocked') {
      throw new ApiError('Còn hồ sơ cấp thẻ chưa đối soát ở phạm vi khác. Không thể ghi đè.', 409, 'POS_SALE_BUSY');
    }
    if (current.kind === 'own' && !sameIntent(current.entry, fullEntry)) {
      throw new ApiError('Còn lệnh cấp thẻ trước đó chưa hoàn tất đối soát.', 409, 'POS_SALE_BUSY');
    }

    if (Platform.OS === 'web') {
      webMemoryFallback = fullEntry;
      return fullEntry;
    }

    try {
      await SecureStore.setItemAsync(
        terminalCardKey(scope.terminalId),
        JSON.stringify(fullEntry),
        accessibility,
      );
    } catch {
      throw new ApiError('Không lưu được hồ sơ chờ cấp thẻ trên thiết bị. Chưa gửi lệnh cấp thẻ.', 500, 'POS_JOURNAL');
    }
    return fullEntry;
  });
}

/** Clear journal strictly by exact operationId so stale requests can never erase a newer entry. */
export function clearPendingCardIssue(scope: CardRecoveryScope, operationId: string): Promise<void> {
  return serializeJournal(async () => {
    const current = await readInternal(scope);
    if (current.kind === 'empty') return;
    if (current.kind !== 'own' || current.entry.operationId !== operationId) {
      throw new ApiError('Hồ sơ cấp thẻ chờ đã thay đổi.', 409, 'POS_SALE_BUSY');
    }
    if (Platform.OS === 'web') {
      webMemoryFallback = null;
      return;
    }
    await SecureStore.deleteItemAsync(terminalCardKey(scope.terminalId));
  });
}

// --- Shared synchronous operation lock (never depends on React effect timing or unmount) ---

let activeCardOperationId: string | null = null;
const lockListeners = new Set<() => void>();

function emitLock() {
  for (const listener of lockListeners) {
    listener();
  }
}

export function acquireCardOperationLock(operationId: string): boolean {
  if (activeCardOperationId !== null && activeCardOperationId !== operationId) {
    return false;
  }
  activeCardOperationId = operationId;
  emitLock();
  return true;
}

export function releaseCardOperationLock(operationId: string): void {
  if (activeCardOperationId !== operationId) return;
  activeCardOperationId = null;
  emitLock();
}

export function isCardOperationLocked(): boolean {
  return activeCardOperationId !== null;
}

function subscribeLock(listener: () => void) {
  lockListeners.add(listener);
  return () => {
    lockListeners.delete(listener);
  };
}

export function useCardOperationLocked(): boolean {
  return useSyncExternalStore(subscribeLock, isCardOperationLocked, isCardOperationLocked);
}
