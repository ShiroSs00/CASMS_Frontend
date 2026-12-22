import { create } from 'zustand';
import { api, ApiError } from '@/lib/api';
import { registerSessionCleanup } from '@/features/auth/session-store';
import type { QrWorkspaceMetadata } from './passenger-clean-core-types';

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const KNOWN_SERVER_QR_STATUSES = new Set(['', 'ACTIVE', 'EXPIRED', 'REVOKED', 'ROTATED']);

function assertUuid(value: string, label: string): string {
  const trimmed = value.trim();
  if (!UUID_PATTERN.test(trimmed)) {
    throw new ApiError(`Mã ${label} không hợp lệ.`, 400, 'INVALID_ID');
  }
  return trimmed;
}

/** Exact match: TripOpsDtos.QrIssueResponse */
export type QrIssueResponse = {
  credentialId: string;
  cruiseId: string;
  bookingPassengerId: string;
  qrToken: string;
  expiresAt: string;
  status: string;
};

export type QrTokenScope = {
  apiUrl: string;
  owner: string;
  signedInAt: number;
  bookingId: string;
  cruiseId?: string;
  bookingPassengerId: string;
};

export type ScopedQrCredential = QrIssueResponse & {
  scopeKey: string;
  expiresAtMs: number;
  issuedAtMs: number;
};

export type UncertainQrMutation = {
  action: 'issue' | 'revoke';
  atMs: number;
};

export function qrScopeKey(scope: QrTokenScope): string {
  return [
    scope.apiUrl,
    scope.owner.toLowerCase(),
    String(scope.signedInAt),
    scope.bookingId.toLowerCase(),
    (scope.cruiseId ?? '').toLowerCase(),
    scope.bookingPassengerId.toLowerCase(),
  ].join('|');
}

type QrTokenStoreState = {
  entries: Record<string, ScopedQrCredential>;
  uncertain: Record<string, UncertainQrMutation>;
  inFlight: Record<string, 'issue' | 'revoke'>;
};

/**
 * In-memory-only QR token & shared mutation-lock store.
 * - Never persisted to AsyncStorage or URL params.
 * - Strictly scoped to environment + owner + signedInAt + bookingId + cruiseId + bookingPassengerId.
 * - Shared mutation locks survive route unmount/remount.
 * - Wiped immediately on logout, expiry, or account switch via registerSessionCleanup.
 */
export const usePassengerQrTokenStore = create<QrTokenStoreState>(() => ({
  entries: {},
  uncertain: {},
  inFlight: {},
}));

export function storeScopedQrToken(scope: QrTokenScope, response: QrIssueResponse, issuedAtMs = Date.now()) {
  const expiresAtMs = Date.parse(response.expiresAt);
  if (!Number.isFinite(expiresAtMs) || response.status.toUpperCase() !== 'ACTIVE') {
    throw new ApiError('Thông tin mã QR từ máy chủ không hợp lệ.', 502, 'CONTRACT_VIOLATION');
  }
  const key = qrScopeKey(scope);
  usePassengerQrTokenStore.setState(state => {
    const nextUncertain = { ...state.uncertain };
    delete nextUncertain[key];
    return {
      entries: {
        ...state.entries,
        [key]: { ...response, scopeKey: key, expiresAtMs, issuedAtMs },
      },
      uncertain: nextUncertain,
    };
  });
}

export function clearScopedQrToken(scope: QrTokenScope) {
  const key = qrScopeKey(scope);
  usePassengerQrTokenStore.setState(state => {
    if (!(key in state.entries)) return state;
    const next = { ...state.entries };
    delete next[key];
    return { entries: next };
  });
}

export function markQrScopeUncertain(scope: QrTokenScope, action: 'issue' | 'revoke', atMs = Date.now()) {
  const key = qrScopeKey(scope);
  usePassengerQrTokenStore.setState(state => {
    const nextEntries = { ...state.entries };
    delete nextEntries[key];
    return {
      entries: nextEntries,
      uncertain: {
        ...state.uncertain,
        [key]: { action, atMs },
      },
    };
  });
}

export function clearQrScopeUncertain(scope: QrTokenScope) {
  const key = qrScopeKey(scope);
  usePassengerQrTokenStore.setState(state => {
    if (!(key in state.uncertain)) return state;
    const next = { ...state.uncertain };
    delete next[key];
    return { uncertain: next };
  });
}

export function acquireQrMutationLock(scope: QrTokenScope, action: 'issue' | 'revoke'): boolean {
  const key = qrScopeKey(scope);
  const current = usePassengerQrTokenStore.getState();
  // G0.2: Reject acquiring a mutation lock while this scope has an unreconciled uncertain mutation.
  if (key in current.inFlight || key in current.uncertain) return false;
  usePassengerQrTokenStore.setState(state => ({
    inFlight: { ...state.inFlight, [key]: action },
  }));
  return true;
}

export function releaseQrMutationLock(scope: QrTokenScope) {
  const key = qrScopeKey(scope);
  usePassengerQrTokenStore.setState(state => {
    if (!(key in state.inFlight)) return state;
    const next = { ...state.inFlight };
    delete next[key];
    return { inFlight: next };
  });
}

export function purgeExpiredQrTokens(nowMs = Date.now()) {
  usePassengerQrTokenStore.setState(state => {
    let changed = false;
    const next: Record<string, ScopedQrCredential> = {};
    for (const [k, entry] of Object.entries(state.entries)) {
      if (entry.expiresAtMs > nowMs && entry.status.toUpperCase() === 'ACTIVE') {
        next[k] = entry;
      } else {
        changed = true;
      }
    }
    return changed ? { entries: next } : state;
  });
}

export function clearAllQrTokens() {
  usePassengerQrTokenStore.setState({ entries: {}, uncertain: {}, inFlight: {} });
}

registerSessionCleanup(async () => {
  clearAllQrTokens();
});

export function validateQrIssueResponse(
  raw: unknown,
  expectedBookingPassengerId: string,
  expectedCruiseId?: string,
): QrIssueResponse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('Phản hồi cấp mã QR không hợp lệ.', 502, 'CONTRACT_VIOLATION');
  }
  const rec = raw as Record<string, unknown>;
  const token = typeof rec.qrToken === 'string' ? rec.qrToken : '';
  const status = typeof rec.status === 'string' ? rec.status.trim() : '';
  if (
    typeof rec.credentialId !== 'string' || !UUID_PATTERN.test(rec.credentialId)
    || typeof rec.cruiseId !== 'string' || !UUID_PATTERN.test(rec.cruiseId)
    || (expectedCruiseId && rec.cruiseId.toLowerCase() !== expectedCruiseId.toLowerCase())
    || typeof rec.bookingPassengerId !== 'string' || !UUID_PATTERN.test(rec.bookingPassengerId)
    || rec.bookingPassengerId.toLowerCase() !== expectedBookingPassengerId.toLowerCase()
    || !token.trim() || /\s/.test(token)
    || typeof rec.expiresAt !== 'string' || !Number.isFinite(Date.parse(rec.expiresAt))
    || status.toUpperCase() !== 'ACTIVE'
  ) {
    throw new ApiError('Dữ liệu mã QR từ máy chủ không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  }
  return {
    credentialId: rec.credentialId,
    cruiseId: rec.cruiseId,
    bookingPassengerId: rec.bookingPassengerId,
    qrToken: token,
    expiresAt: rec.expiresAt,
    status,
  };
}

export async function issuePassengerQr(
  bookingId: string,
  bookingPassengerId: string,
  expectedCruiseId?: string,
): Promise<QrIssueResponse> {
  const bId = assertUuid(bookingId, 'đặt chỗ');
  const pId = assertUuid(bookingPassengerId, 'hành khách');
  const raw = await api.request<unknown>(`/bookings/${bId}/passengers/${pId}/qr`, {
    method: 'POST',
  });
  return validateQrIssueResponse(raw, pId, expectedCruiseId);
}

export async function revokePassengerQr(
  bookingId: string,
  bookingPassengerId: string,
): Promise<void> {
  const bId = assertUuid(bookingId, 'đặt chỗ');
  const pId = assertUuid(bookingPassengerId, 'hành khách');
  await api.request<void>(`/bookings/${bId}/passengers/${pId}/qr/revoke`, {
    method: 'POST',
  });
}

export type QrDisplayState =
  | 'NOT_ELIGIBLE'
  | 'NO_CREDENTIAL'
  | 'ACTIVE_WITH_TOKEN'
  | 'ACTIVE_NO_RAW_TOKEN'
  | 'EXPIRED'
  | 'REVOKED'
  | 'UNCERTAIN';

export type ResolveQrDisplayOptions = {
  metadataFetchedAtMs?: number;
  uncertain?: boolean;
};

/**
 * FIX-R03: Strict server-authoritative QR display state machine.
 * - Never allows a non-ACTIVE or expired local token to render.
 * - Never allows a stale local token to override confirmed absence (status=null) or contradicting expiry.
 * - Fails closed to UNCERTAIN on unknown server status, malformed expiration, or pending uncertain mutation.
 * - Preserves a freshly issued credential only while cached metadata predates issuedAtMs.
 */
export type QrPermissionInput = {
  isSelf: boolean;
  scopeValid: boolean;
  uncertain: boolean;
  qrMetadata: QrWorkspaceMetadata | null | undefined;
  isBooker: boolean;
  cruiseStatus: string | null | undefined;
};

/**
 * G0.1: Single production QR permission decision function.
 * Backend PassengerWorkspaceService.loadQrMetadata returns: ISSUE_QR, ROTATE_QR, REVOKE_QR.
 */
export function resolveQrPermissions(input: QrPermissionInput): { canIssue: boolean; canRevoke: boolean } {
  if (!input.scopeValid || input.uncertain) {
    return { canIssue: false, canRevoke: false };
  }
  if (input.isSelf) {
    if (!input.qrMetadata || !input.qrMetadata.qrIssuanceEligible) {
      return { canIssue: false, canRevoke: false };
    }
    const actions = new Set(input.qrMetadata.allowedActions.map(a => a.trim().toUpperCase()));
    return {
      canIssue: actions.has('ISSUE_QR') || actions.has('ROTATE_QR'),
      canRevoke: actions.has('REVOKE_QR'),
    };
  }
  const status = (input.cruiseStatus ?? '').trim().toUpperCase();
  const bookerEligible = Boolean(input.isBooker) && (status === 'APPROVED' || status === 'IN_PROGRESS');
  return { canIssue: bookerEligible, canRevoke: bookerEligible };
}

export type QrReconciliationCheckInput = {
  actualRequestStartedAtMs: number | null;
  uncertainAtMs: number;
  isSelfTarget: boolean;
  matchesTarget: boolean;
  hasValidMetadata: boolean;
};

/**
 * FIX-08: Pure production guard for clearing QR mutation uncertainty.
 * Requires a genuinely fresh transport request that STARTED strictly AFTER uncertainAtMs,
 * preventing React Query deduplication of a pre-mutation in-flight fetch from clearing uncertainty.
 */
export function canClearQrUncertainty(input: QrReconciliationCheckInput): boolean {
  if (!input.isSelfTarget || !input.matchesTarget || !input.hasValidMetadata) {
    return false;
  }
  if (typeof input.actualRequestStartedAtMs !== 'number' || !Number.isFinite(input.actualRequestStartedAtMs)) {
    return false;
  }
  return input.actualRequestStartedAtMs > input.uncertainAtMs;
}

export function resolveQrDisplayState(
  metadata: QrWorkspaceMetadata | null | undefined,
  inMemoryToken: ScopedQrCredential | null | undefined,
  nowMs = Date.now(),
  options?: ResolveQrDisplayOptions,
): QrDisplayState {
  if (options?.uncertain) {
    return 'UNCERTAIN';
  }
  if (!metadata || typeof metadata.qrIssuanceEligible !== 'boolean') {
    return 'NOT_ELIGIBLE';
  }
  if (!metadata.qrIssuanceEligible) {
    return 'NOT_ELIGIBLE';
  }

  const rawStatus = metadata.activeCredentialStatus;
  if (rawStatus !== null && rawStatus !== undefined && typeof rawStatus !== 'string') {
    return 'UNCERTAIN';
  }
  const serverStatus = (rawStatus ?? '').trim().toUpperCase();
  if (!KNOWN_SERVER_QR_STATUSES.has(serverStatus)) {
    return 'UNCERTAIN';
  }

  let serverExpMs = NaN;
  if (metadata.activeCredentialExpiresAt !== null && metadata.activeCredentialExpiresAt !== undefined) {
    if (typeof metadata.activeCredentialExpiresAt !== 'string') return 'UNCERTAIN';
    serverExpMs = Date.parse(metadata.activeCredentialExpiresAt);
    if (!Number.isFinite(serverExpMs)) return 'UNCERTAIN';
  }

  const localValid = Boolean(
    inMemoryToken
      && inMemoryToken.status.trim().toUpperCase() === 'ACTIVE'
      && Number.isFinite(inMemoryToken.expiresAtMs)
      && inMemoryToken.expiresAtMs > nowMs,
  );

  const isFreshlyIssuedBeforeRefresh = Boolean(
    localValid
      && typeof options?.metadataFetchedAtMs === 'number'
      && typeof inMemoryToken?.issuedAtMs === 'number'
      && inMemoryToken.issuedAtMs > options.metadataFetchedAtMs,
  );

  if (isFreshlyIssuedBeforeRefresh) {
    return 'ACTIVE_WITH_TOKEN';
  }

  if (serverStatus === 'REVOKED' || serverStatus === 'ROTATED') {
    return 'REVOKED';
  }
  if (serverStatus === 'EXPIRED' || (Number.isFinite(serverExpMs) && serverExpMs <= nowMs)) {
    return 'EXPIRED';
  }
  if (serverStatus === '') {
    return 'NO_CREDENTIAL';
  }
  // serverStatus === 'ACTIVE'
  // G0.2: Confirmed ACTIVE state requires a valid authoritative server expiration timestamp.
  if (!Number.isFinite(serverExpMs)) {
    return 'UNCERTAIN';
  }
  if (localValid && inMemoryToken) {
    // Reject local token if its expiration contradicts authoritative server metadata.
    if (Math.abs(serverExpMs - inMemoryToken.expiresAtMs) > 2000) {
      return 'ACTIVE_NO_RAW_TOKEN';
    }
    return 'ACTIVE_WITH_TOKEN';
  }
  return 'ACTIVE_NO_RAW_TOKEN';
}
