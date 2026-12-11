import {
  isProductPendingSale,
  pendingSale,
  productPendingSale,
  servicePendingSale,
  type PendingSale,
} from './sale-journal-contract';
import {
  pendingReversalSchema,
  type PendingReversal,
} from './reversal-journal-contract';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { z } from 'zod';
import { registerSessionCleanup, useAuth } from '@/features/auth/session-store';
import { api, ApiError, getApiUrl } from '@/lib/api';
import { posSession, uuid, type PosSession } from './pos-api';
export type { PendingSale } from './sale-journal-contract';
export type { PendingReversal } from './reversal-journal-contract';

const sessionKey = 'ocevie.pos.session.v1';
const accessibility = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const storedSession = z.object({ owner: uuid, signedInAt: z.number(), backend: z.string(), session: posSession });
let sessionWrite: Promise<void> = Promise.resolve();
let activeSession: z.infer<typeof storedSession> | null = null;

registerSessionCleanup(() => {
  const saved = activeSession;
  activeSession = null;
  const employee = useAuth.getState().session;
  if (!saved || saved.backend !== getApiUrl() || saved.owner !== employee?.user.id
    || saved.signedInAt !== employee.signedInAt) return Promise.resolve();
  // request() captures the employee bearer synchronously before logout clears it.
  return Promise.all([
    api.request('/pos/session', { method: 'DELETE', posSession: saved.session.sessionToken }),
    clearPosSession(saved.owner, saved.signedInAt, saved.session.sessionToken),
  ]);
});

function changeSession(work: () => Promise<void>) {
  sessionWrite = sessionWrite.catch(() => {}).then(work);
  return sessionWrite;
}

export function savePosSession(owner: string, session: PosSession, signedInAt: number) {
  const backend = getApiUrl();
  return changeSession(async () => {
    const employee = useAuth.getState().session;
    if (getApiUrl() !== backend || employee?.user.id !== owner || employee.signedInAt !== signedInAt) throw new Error('Phiên nhân viên đã thay đổi.');
    await SecureStore.setItemAsync(sessionKey,
      JSON.stringify({ owner, signedInAt: employee.signedInAt, backend, session }), accessibility);
    const current = useAuth.getState().session;
    if (getApiUrl() !== backend || current?.user.id !== owner || current.signedInAt !== signedInAt) {
      await SecureStore.deleteItemAsync(sessionKey);
      throw new Error('Phiên nhân viên đã thay đổi.');
    }
    activeSession = { owner, signedInAt, backend, session };
  });
}

export function clearPosSession(owner: string, signedInAt: number, token?: string) {
  return changeSession(async () => {
    const raw = await SecureStore.getItemAsync(sessionKey);
    if (!raw) return;
    const saved = parseSession(raw);
    if (saved?.owner === owner && saved.signedInAt === signedInAt && (!token || saved.session.sessionToken === token)) {
      await SecureStore.deleteItemAsync(sessionKey);
      if (activeSession?.session.sessionToken === saved.session.sessionToken) activeSession = null;
    }
  });
}

function parseSession(raw: string) {
  try {
    const result = storedSession.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch { return null; }
}

export async function restorePosSession(owner: string, signedInAt: number) {
  await sessionWrite.catch(() => {});
  const raw = await SecureStore.getItemAsync(sessionKey);
  if (!raw) return { session: null, expired: false };
  const value = parseSession(raw);
  const employee = useAuth.getState().session;
  if (employee?.user.id !== owner || employee.signedInAt !== signedInAt) return { session: null, expired: false };
  const bound = value?.owner === owner && value.signedInAt === signedInAt && value.backend === getApiUrl();
  if (value && bound && value.session.terminal.enabled && Date.parse(value.session.expiresAt) > Date.now()) {
    activeSession = value;
    return { session: value.session, expired: false };
  }
  await changeSession(async () => {
    if (await SecureStore.getItemAsync(sessionKey) === raw) await SecureStore.deleteItemAsync(sessionKey);
  });
  return { session: null, expired: bound };
}

useAuth.subscribe((next, previous) => {
  const old = previous.session;
  if (Platform.OS !== 'web' && old
    && (old.user.id !== next.session?.user.id || old.signedInAt !== next.session?.signedInAt)) {
    void clearPosSession(old.user.id, old.signedInAt).catch(() => {});
  }
});

const scopeExtension = {
  terminalId: uuid.optional(),
  owner: uuid,
  areaId: uuid,
  cruiseId: uuid,
  signedInAt: z.number().optional(),
};
const journal = z.union([
  servicePendingSale.safeExtend(scopeExtension),
  productPendingSale.safeExtend(scopeExtension),
]);
export type SaleScope = { owner: string; terminalId: string; areaId: string; cruiseId: string; signedInAt?: number };
export type PendingRecord =
  | { kind: 'own'; sale: PendingSale; previousSession?: boolean }
  | { kind: 'blocked' }
  | { kind: 'corrupted' };

const terminalKey = (terminalId: string) => `ocevie.pos.pending-terminal.${terminalId}`;
const legacyKey = ({ owner, terminalId, areaId, cruiseId }: SaleScope) => `ocevie.pos.pending.${owner}.${terminalId}.${areaId}.${cruiseId}`;

function safeParseJson<T>(raw: string, schema: z.ZodType<T>): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function toPendingSale(saved: z.infer<typeof journal> | z.infer<typeof pendingSale>): PendingSale {
  if (saved.saleKind === 'PRODUCT') {
    return {
      version: saved.version,
      state: saved.state,
      endpoint: saved.endpoint,
      saleKind: 'PRODUCT',
      input: saved.input,
      productId: saved.productId,
      serviceName: saved.serviceName,
      unitCode: saved.unitCode,
      taxIncluded: saved.taxIncluded,
      reviewPrice: saved.reviewPrice,
      originalRequest: saved.originalRequest,
    };
  }
  return {
    ...(saved.state ? { state: saved.state } : {}),
    ...(saved.version ? { version: saved.version } : {}),
    ...(saved.endpoint ? { endpoint: saved.endpoint } : {}),
    ...(saved.saleKind ? { saleKind: saved.saleKind } : {}),
    ...(saved.originalRequest ? { originalRequest: saved.originalRequest } : {}),
    input: saved.input,
    serviceName: saved.serviceName,
    ...(saved.reviewPrice ? { reviewPrice: saved.reviewPrice } : {}),
  };
}

export async function readPendingSale(scope: SaleScope, backend = getApiUrl()): Promise<PendingRecord | null> {
  const rawJournal = await SecureStore.getItemAsync(terminalKey(scope.terminalId));
  if (rawJournal) {
    const saved = safeParseJson(rawJournal, journal);
    if (!saved) return { kind: 'corrupted' };
    if (saved.backend !== backend || saved.owner !== scope.owner || saved.terminalId && saved.terminalId !== scope.terminalId
      || saved.areaId !== scope.areaId || saved.cruiseId !== scope.cruiseId) return { kind: 'blocked' };
    const normalized = toPendingSale(saved);
    const legacy = await SecureStore.getItemAsync(legacyKey(scope));
    if (legacy) {
      const prior = safeParseJson(legacy, pendingSale);
      if (!prior) return { kind: 'corrupted' };
      if (prior.backend !== backend || !samePendingSale(toPendingSale(prior), normalized)) return { kind: 'blocked' };
    }
    return { kind: 'own', sale: normalized,
      ...(scope.signedInAt !== undefined && saved.signedInAt !== scope.signedInAt ? { previousSession: true } : {}) };
  }
  const raw = await SecureStore.getItemAsync(legacyKey(scope));
  if (!raw) return null;
  const saved = safeParseJson(raw, pendingSale);
  if (!saved) return { kind: 'corrupted' };
  if (saved.backend !== backend) return { kind: 'blocked' };
  return { kind: 'own', sale: toPendingSale(saved),
    ...(scope.signedInAt !== undefined ? { previousSession: true } : {}) };
}


// Serialize compare/write/clear in this runtime; a different employee/environment stays blocked.
let journalWrites: Promise<unknown> = Promise.resolve();
function serializeJournal<T>(work: () => Promise<T>) {
  const result = journalWrites.catch(() => {}).then(work); journalWrites = result; return result;
}
export function savePendingSale(scope: SaleScope, sale: PendingSale) {
  const backend = getApiUrl();
  return serializeJournal(async () => {
    const current = await readPendingSale(scope, backend);
    if (current && (current.kind !== 'own' || !samePendingSale(current.sale, sale)))
      throw new ApiError('Còn giao dịch khác cần đối soát.', 409, 'POS_SALE_BUSY');
    await SecureStore.setItemAsync(terminalKey(scope.terminalId),
      JSON.stringify(journal.parse({ ...sale, ...scope, backend })), accessibility);
  });
}
export function clearPendingSale(scope: SaleScope, expectedKey?: string) {
  const backend = getApiUrl();
  return serializeJournal(async () => {
    const current = await readPendingSale(scope, backend);
    if (!current) return;
    if (current.kind !== 'own' || expectedKey && current.sale.input.idempotencyKey !== expectedKey)
      throw new ApiError('Giao dịch chờ đã thay đổi.', 409, 'POS_SALE_BUSY');
    await SecureStore.deleteItemAsync(legacyKey(scope));
    await SecureStore.deleteItemAsync(terminalKey(scope.terminalId));
  });
}

function samePendingSale(a: PendingSale, b: PendingSale) {
  if (isProductPendingSale(a) !== isProductPendingSale(b)) return false;
  if (isProductPendingSale(a) && isProductPendingSale(b)) {
    return (
      a.input.idempotencyKey === b.input.idempotencyKey
      && a.input.menuItemSelectionId === b.input.menuItemSelectionId
      && a.productId === b.productId
      && a.input.bookingPassengerId === b.input.bookingPassengerId
      && a.input.onboardAccountId === b.input.onboardAccountId
      && a.input.quantity === b.input.quantity
      && a.reviewPrice.amount === b.reviewPrice.amount
      && a.reviewPrice.currency === b.reviewPrice.currency
      && a.reviewPrice.approvalRevision === b.reviewPrice.approvalRevision
      && JSON.stringify(a.originalRequest) === JSON.stringify(b.originalRequest)
    );
  }
  const sa = a as Exclude<PendingSale, { saleKind: 'PRODUCT' }>;
  const sb = b as Exclude<PendingSale, { saleKind: 'PRODUCT' }>;
  return (
    JSON.stringify(sa.originalRequest) === JSON.stringify(sb.originalRequest)
    && (sa.endpoint ?? 'legacy') === (sb.endpoint ?? 'legacy')
    && sa.input.idempotencyKey === sb.input.idempotencyKey
    && sa.input.serviceId === sb.input.serviceId
    && sa.input.bookingPassengerId === sb.input.bookingPassengerId
    && sa.input.onboardAccountId === sb.input.onboardAccountId
    && sa.input.scheduleId === sb.input.scheduleId
    && sa.input.quantity === sb.input.quantity
    && sa.reviewPrice?.amount === sb.reviewPrice?.amount
    && sa.reviewPrice?.currency === sb.reviewPrice?.currency
  );
}

const activeSaleKeys = new Set<string>();

export function acquireActiveSaleLock(key: string): boolean {
  if (activeSaleKeys.has(key)) return false;
  activeSaleKeys.add(key);
  return true;
}

export function releaseActiveSaleLock(key: string): void {
  activeSaleKeys.delete(key);
}

export function hasActiveSaleLock(): boolean {
  return activeSaleKeys.size > 0;
}

export type PendingReversalRecord =
  | { kind: 'own'; reversal: PendingReversal; previousSession?: boolean }
  | { kind: 'blocked' }
  | { kind: 'corrupted' };

const reversalTerminalKey = (terminalId: string) => `ocevie.pos.pending-reversal.${terminalId}`;

function samePendingReversal(a: PendingReversal, b: PendingReversal) {
  return (
    a.originalSale.saleId === b.originalSale.saleId
    && a.reversalKind === b.reversalKind
    && a.reason === b.reason
    && a.returnedQuantity === b.returnedQuantity
  );
}

export async function readPendingReversal(scope: SaleScope, backend = getApiUrl()): Promise<PendingReversalRecord | null> {
  if (Platform.OS === 'web') return null;
  const raw = await SecureStore.getItemAsync(reversalTerminalKey(scope.terminalId));
  if (!raw) return null;
  const saved = safeParseJson(raw, pendingReversalSchema);
  if (!saved) return { kind: 'corrupted' };
  if (
    saved.backend !== backend
    || saved.owner !== scope.owner
    || saved.terminalId !== scope.terminalId
    || saved.areaId !== scope.areaId
    || saved.cruiseId !== scope.cruiseId
  ) {
    return { kind: 'blocked' };
  }
  return {
    kind: 'own',
    reversal: {
      version: saved.version,
      state: saved.state,
      originalSale: saved.originalSale,
      reversalKind: saved.reversalKind,
      reason: saved.reason,
      ...(saved.returnedQuantity !== undefined ? { returnedQuantity: saved.returnedQuantity } : {}),
    },
    ...(scope.signedInAt !== undefined && saved.signedInAt !== scope.signedInAt ? { previousSession: true } : {}),
  };
}

export function savePendingReversal(scope: SaleScope, reversal: PendingReversal) {
  const backend = getApiUrl();
  return serializeJournal(async () => {
    if (Platform.OS === 'web') return;
    const current = await readPendingReversal(scope, backend);
    if (current && (current.kind !== 'own' || !samePendingReversal(current.reversal, reversal))) {
      throw new ApiError('Còn yêu cầu hoàn trả khác đang chờ đối soát trên thiết bị.', 409, 'POS_SALE_BUSY');
    }
    const payload = pendingReversalSchema.parse({ ...reversal, ...scope, backend });
    await SecureStore.setItemAsync(reversalTerminalKey(scope.terminalId), JSON.stringify(payload), accessibility);
  });
}

export function clearPendingReversal(scope: SaleScope, expectedSaleId?: string) {
  const backend = getApiUrl();
  return serializeJournal(async () => {
    if (Platform.OS === 'web') return;
    const current = await readPendingReversal(scope, backend);
    if (!current) return;
    if (
      current.kind !== 'own'
      || (expectedSaleId && current.reversal.originalSale.saleId.toLowerCase() !== expectedSaleId.toLowerCase())
    ) {
      throw new ApiError('Hồ sơ hoàn trả chờ đối soát đã thay đổi.', 409, 'POS_SALE_BUSY');
    }
    await SecureStore.deleteItemAsync(reversalTerminalKey(scope.terminalId));
  });
}
