import { evaluatePosCatalogReadiness } from '../offline-clean-core/offline-capture';
import type { PersistedOfflineSessionBundle } from '../offline-clean-core/offline-session-api';
import type { PosDeviceCredential } from './device-credential-store';
import type { FrozenUsageIntent } from './pos-device-api';
import { getPosSelectionBlockReason } from './pos-selection-guard';

export type PosTransitionKind =
  | 'UNPAIR'
  | 'PAIR'
  | 'DIRECT_PAIR'
  | 'RETRY_UNPAIR_PERSISTENCE';

export type PosScopedOpKind =
  | 'PREPARE'
  | 'SUBMIT_NEW'
  | 'RETRY_UNCERTAIN'
  | 'OFFLINE_CAPTURE'
  | 'REVERSE'
  | 'RETRY_REVERSAL'
  | 'RETRY_JOURNAL'
  | 'MANUAL_SYNC'
  | 'ACK';

export type PosOpKind = PosTransitionKind | PosScopedOpKind;

export type PosOpToken = {
  readonly id: number;
  readonly kind: PosOpKind;
  readonly scopeKey: string;
  readonly generation: number;
};

export type PosOpAcquireResult =
  | { ok: true; token: PosOpToken }
  | { ok: false; reason: string };

export type PosGateBusyFlags = {
  preparing: boolean;
  submitting: boolean;
  reversing: boolean;
  acknowledging: boolean;
  syncingManual: boolean;
  unpairing: boolean;
  pairing: boolean;
  retryingUnpairPersistence: boolean;
  transitionActive: boolean;
  anyBusy: boolean;
};

export function buildPosCredentialScopeKey(
  apiUrl: string,
  credential: Pick<PosDeviceCredential, 'deviceId' | 'shipId' | 'credentialId' | 'generation' | 'cruiseId'> | null,
): string {
  if (!credential) return '';
  return [
    apiUrl.trim().toLowerCase(),
    credential.deviceId.toLowerCase(),
    credential.shipId.toLowerCase(),
    credential.credentialId,
    String(credential.generation),
    (credential.cruiseId ?? '').toLowerCase(),
  ].join(':');
}

const TRANSITION_KINDS = new Set<PosOpKind>([
  'UNPAIR',
  'PAIR',
  'DIRECT_PAIR',
  'RETRY_UNPAIR_PERSISTENCE',
]);
const CAPTURE_WRITE_KINDS = new Set<PosOpKind>([
  'SUBMIT_NEW',
  'RETRY_UNCERTAIN',
  'OFFLINE_CAPTURE',
  'RETRY_JOURNAL',
]);
const REVERSAL_KINDS = new Set<PosOpKind>(['REVERSE', 'RETRY_REVERSAL']);
const ALL_WRITE_KINDS = new Set<PosOpKind>([
  'SUBMIT_NEW',
  'RETRY_UNCERTAIN',
  'OFFLINE_CAPTURE',
  'RETRY_JOURNAL',
  'REVERSE',
  'RETRY_REVERSAL',
  'MANUAL_SYNC',
  'ACK',
]);

/**
 * V5.3 R09/R10/R11: Unified synchronous lifecycle & per-scope mutual-exclusion coordinator.
 * - Separates exclusive authority transitions (UNPAIR / PAIR / DIRECT_PAIR / RETRY_UNPAIR_PERSISTENCE)
 *   from scoped operational locks (PREPARE / SUBMIT / OFFLINE / REVERSE / RETRY / MANUAL_SYNC / ACK).
 * - External scope invalidation (`invalidateScope`) clears stale scoped operational locks immediately
 *   (preventing stuck loading on scope switch — R08/R11) while NEVER clearing an in-flight
 *   `activeTransition` until its owning token calls `completeTransition` or `release` (fixing R09).
 */
export class PosOperationGate {
  private scopeKey = '';
  private generation = 0;
  private nextTokenId = 0;
  private activeTransition: PosOpToken | null = null;
  private activeOps = new Map<number, PosOpToken>();
  private listeners = new Set<() => void>();

  constructor(initialScopeKey = '') {
    this.scopeKey = initialScopeKey;
  }

  getGeneration(): number {
    return this.generation;
  }

  getScopeKey(): string {
    return this.scopeKey;
  }

  getActiveTransition(): PosOpToken | null {
    return this.activeTransition;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Advances generation and clears scoped operational locks for the outgoing scope (R08/R11).
   * CRITICAL R09 invariant: NEVER clears `activeTransition` — exclusive UNPAIR/PAIR/RETRY persistence
   * ownership stays held until the owning invocation finishes and calls `completeTransition`/`release`.
   */
  invalidateScope(nextScopeKey: string): number {
    if (nextScopeKey === this.scopeKey && this.activeOps.size === 0) {
      return this.generation;
    }
    this.generation += 1;
    this.scopeKey = nextScopeKey;
    this.activeOps.clear();
    this.emit();
    return this.generation;
  }

  /**
   * Atomically finalizes an exclusive authority transition (UNPAIR / PAIR / DIRECT_PAIR / RETRY_UNPAIR_PERSISTENCE).
   * Only the owning transition token may commit the new scope and release the transition lock.
   */
  completeTransition(token: PosOpToken, nextScopeKey: string): boolean {
    if (!this.activeTransition || this.activeTransition.id !== token.id) {
      return false;
    }
    this.activeTransition = null;
    this.activeOps.clear();
    this.generation += 1;
    this.scopeKey = nextScopeKey;
    this.emit();
    return true;
  }

  acquire(kind: PosOpKind, expectedScopeKey: string): PosOpAcquireResult {
    const isTransition = TRANSITION_KINDS.has(kind);

    if (this.activeTransition) {
      const tKind = this.activeTransition.kind;
      const reason =
        tKind === 'UNPAIR' || tKind === 'RETRY_UNPAIR_PERSISTENCE'
          ? 'Đang hoàn tất hủy ghép nối thiết bị POS. Không thể thực hiện thao tác khác lúc này.'
          : 'Đang kích hoạt hoặc ghép nối thiết bị POS. Vui lòng chờ hoàn tất.';
      return { ok: false, reason };
    }

    // For DIRECT_PAIR from OperationsWorkspace, allow transitioning from any current scope as long as no ops are active.
    if (kind !== 'DIRECT_PAIR' && expectedScopeKey !== this.scopeKey) {
      return {
        ok: false,
        reason: 'Phạm vi thiết bị POS đã thay đổi. Vui lòng kiểm tra lại trước khi thao tác.',
      };
    }

    const activeTokens = [...this.activeOps.values()];

    if (isTransition) {
      if (activeTokens.length > 0) {
        return {
          ok: false,
          reason: 'Đang có thao tác POS đang xử lý (tải danh mục, ghi nhận, đồng bộ, hoàn tác hoặc ACK). Vui lòng chờ hoàn tất trước.',
        };
      }
      const token: PosOpToken = {
        id: ++this.nextTokenId,
        kind,
        scopeKey: this.scopeKey,
        generation: this.generation,
      };
      this.activeTransition = token;
      this.emit();
      return { ok: true, token };
    }

    if (kind === 'PREPARE') {
      if (activeTokens.some(t => t.kind === 'PREPARE')) {
        return { ok: false, reason: 'Đang tải danh mục dịch vụ. Vui lòng chờ hoàn tất.' };
      }
    } else if (kind === 'MANUAL_SYNC') {
      if (activeTokens.some(t => t.kind === 'MANUAL_SYNC' || t.kind === 'ACK')) {
        return { ok: false, reason: 'Đang đồng bộ dữ liệu hoặc xác nhận nguồn. Vui lòng chờ hoàn tất.' };
      }
    } else if (kind === 'ACK') {
      if (activeTokens.some(t => ALL_WRITE_KINDS.has(t.kind))) {
        return {
          ok: false,
          reason: 'Đang có giao dịch, đồng bộ hoặc hoàn tác đang xử lý. Không thể gửi xác nhận nguồn cùng lúc.',
        };
      }
    } else if (REVERSAL_KINDS.has(kind)) {
      if (activeTokens.some(t => REVERSAL_KINDS.has(t.kind) || t.kind === 'ACK')) {
        return { ok: false, reason: 'Đang xử lý hoàn tác hoặc xác nhận nguồn. Vui lòng chờ hoàn tất.' };
      }
    } else if (CAPTURE_WRITE_KINDS.has(kind)) {
      if (activeTokens.some(t => CAPTURE_WRITE_KINDS.has(t.kind) || t.kind === 'ACK')) {
        return { ok: false, reason: 'Đang gửi hoặc lưu giao dịch dịch vụ khác. Vui lòng chờ hoàn tất.' };
      }
    }

    const token: PosOpToken = {
      id: ++this.nextTokenId,
      kind,
      scopeKey: this.scopeKey,
      generation: this.generation,
    };
    this.activeOps.set(token.id, token);
    this.emit();
    return { ok: true, token };
  }

  isCurrent(token: PosOpToken, liveScopeKey: string): boolean {
    if (TRANSITION_KINDS.has(token.kind)) {
      return this.activeTransition?.id === token.id;
    }
    return (
      this.activeTransition === null
      && token.generation === this.generation
      && token.scopeKey === this.scopeKey
      && liveScopeKey === this.scopeKey
    );
  }

  release(token: PosOpToken): boolean {
    if (this.activeTransition?.id === token.id) {
      this.activeTransition = null;
      this.emit();
      return true;
    }
    if (!this.activeOps.has(token.id)) return false;
    this.activeOps.delete(token.id);
    this.emit();
    return true;
  }

  getBusyFlags(): PosGateBusyFlags {
    let preparing = false;
    let submitting = false;
    let reversing = false;
    let acknowledging = false;
    let syncingManual = false;
    const unpairing = this.activeTransition?.kind === 'UNPAIR';
    const pairing = this.activeTransition?.kind === 'PAIR' || this.activeTransition?.kind === 'DIRECT_PAIR';
    const retryingUnpairPersistence = this.activeTransition?.kind === 'RETRY_UNPAIR_PERSISTENCE';

    for (const token of this.activeOps.values()) {
      switch (token.kind) {
        case 'PREPARE':
          preparing = true;
          break;
        case 'SUBMIT_NEW':
        case 'RETRY_UNCERTAIN':
        case 'OFFLINE_CAPTURE':
        case 'RETRY_JOURNAL':
          submitting = true;
          break;
        case 'REVERSE':
        case 'RETRY_REVERSAL':
          reversing = true;
          break;
        case 'MANUAL_SYNC':
          syncingManual = true;
          break;
        case 'ACK':
          acknowledging = true;
          break;
      }
    }

    const transitionActive = this.activeTransition !== null;
    return {
      preparing,
      submitting,
      reversing,
      acknowledging,
      syncingManual,
      unpairing,
      pairing,
      retryingUnpairPersistence,
      transitionActive,
      anyBusy: transitionActive || this.activeOps.size > 0,
    };
  }
}

/** Module-level singleton coordinator shared across PosDeviceWorkspace & OperationsWorkspace (R09/R10). */
export const posLifecycleCoordinator = new PosOperationGate('');

export type FrozenNewCaptureContext = {
  intent: FrozenUsageIntent;
  scopeKey: string;
  snapshotVersion: number;
  cruiseId: string;
  offeringId: string;
  productId: string;
  quantityInput: string;
};

export type FinalPosSubmitGuardResult =
  | { allowed: true }
  | { allowed: false; invalidateIntent: boolean; reason: string };

/**
 * V5.2/V5.3 R07 & R13: Final commit-time guard before NEW journal write or network submit.
 */
export function evaluateFinalPosSubmitGuard(params: {
  mode: 'NEW_CAPTURE';
  frozen: FrozenNewCaptureContext;
  liveCredential: PosDeviceCredential | null;
  liveBundle: PersistedOfflineSessionBundle | null;
  liveApiUrl: string;
  nowMs: number;
} | {
  mode: 'RETRY_PRIOR_DURABLE';
  expectedScopeKey: string;
  expectedCruiseId: string;
  liveCredential: PosDeviceCredential | null;
  liveApiUrl: string;
  nowMs: number;
}): FinalPosSubmitGuardResult {
  const { liveCredential, liveApiUrl, nowMs } = params;
  if (!liveCredential) {
    return {
      allowed: false,
      invalidateIntent: params.mode === 'NEW_CAPTURE',
      reason: 'Thiết bị POS chưa ghép nối hoặc đã bị ngắt kết nối.',
    };
  }
  if (liveCredential.expiresAtMs <= nowMs) {
    return {
      allowed: false,
      invalidateIntent: params.mode === 'NEW_CAPTURE',
      reason: 'Khóa thiết bị POS đã hết hạn. Cần ghép nối lại từ quản lý.',
    };
  }

  const liveScopeKey = buildPosCredentialScopeKey(liveApiUrl, liveCredential);

  if (params.mode === 'RETRY_PRIOR_DURABLE') {
    if (liveScopeKey !== params.expectedScopeKey) {
      return {
        allowed: false,
        invalidateIntent: false,
        reason: 'Phạm vi thiết bị hoặc chuyến đi đã thay đổi — không thể gửi lại giao dịch của phạm vi cũ.',
      };
    }
    if ((liveCredential.cruiseId ?? '').toLowerCase() !== params.expectedCruiseId.toLowerCase()) {
      return {
        allowed: false,
        invalidateIntent: false,
        reason: 'Chuyến đi hiện tại không khớp giao dịch gốc — không thể gửi lại xuyên phạm vi.',
      };
    }
    return { allowed: true };
  }

  const { frozen, liveBundle } = params;
  if (liveScopeKey !== frozen.scopeKey) {
    return {
      allowed: false,
      invalidateIntent: true,
      reason: 'Phạm vi thiết bị hoặc chuyến đi đã thay đổi sau khi khóa yêu cầu. Vui lòng kiểm tra và tạo lại.',
    };
  }
  if ((liveCredential.cruiseId ?? '').toLowerCase() !== frozen.cruiseId.toLowerCase()) {
    return {
      allowed: false,
      invalidateIntent: true,
      reason: 'Chuyến đi của yêu cầu đã khóa không còn khớp thiết bị hiện tại.',
    };
  }

  const readiness = evaluatePosCatalogReadiness({
    bundle: liveBundle,
    credential: liveCredential,
    apiUrl: liveApiUrl,
    nowMs,
  });
  if (!readiness.usableForNewCapture || !liveBundle) {
    return {
      allowed: false,
      invalidateIntent: true,
      reason: readiness.detail ?? 'Danh mục dịch vụ đã hết hạn hoặc không còn khớp phạm vi. Hãy cập nhật danh mục trước khi ghi nhận mới.',
    };
  }
  if (liveBundle.session.snapshotVersion !== frozen.snapshotVersion) {
    return {
      allowed: false,
      invalidateIntent: true,
      reason: `Danh mục đã cập nhật lên phiên bản v${liveBundle.session.snapshotVersion}. Vui lòng kiểm tra lại lựa chọn trước khi xác nhận.`,
    };
  }

  const offerings = liveBundle.snapshot.payload.offerings ?? [];
  const selectedOffering = offerings.find(
    o => o.cruiseOfferingId.toLowerCase() === frozen.offeringId.trim().toLowerCase(),
  ) ?? null;

  const blockReason = getPosSelectionBlockReason({
    offeringsCount: offerings.length,
    selectedOffering,
    selectedProductId: frozen.productId,
    catalogReady: readiness.usableForNewCapture,
    quantityInput: frozen.quantityInput,
  });
  if (blockReason) {
    return {
      allowed: false,
      invalidateIntent: true,
      reason: blockReason,
    };
  }

  return { allowed: true };
}

/**
 * V5.3 R12: Pure event-consumption tracker for one-shot Lottie animations.
 * Guarantees Lottie plays strictly once per fresh confirmed eventId and NEVER replays on
 * sheet reopen, remount, no-op sync, partial/fail, or Reduce Motion.
 */
export class OneShotMotionTracker {
  private consumed = new Set<string>();

  tryConsume(eventKey: string | null | undefined, reducedMotion = false): boolean {
    if (reducedMotion || !eventKey) return false;
    if (this.consumed.has(eventKey)) return false;
    this.consumed.add(eventKey);
    if (this.consumed.size > 200) {
      const oldest = this.consumed.values().next().value;
      if (oldest) this.consumed.delete(oldest);
    }
    return true;
  }

  hasConsumed(eventKey: string | null | undefined): boolean {
    return Boolean(eventKey && this.consumed.has(eventKey));
  }

  reset(): void {
    this.consumed.clear();
  }
}

export const posMotionEventTracker = new OneShotMotionTracker();

/**
 * V5.2/V5.3 U14 & R13: Stepper math & strict integer validation (1..100).
 * Rejects leading zeros ("01"), decimals, empty, 0, >100 without silent clamping.
 */
export function describePosQuantityError(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Nhập số lượng từ 1 đến 100.';
  if (!/^[1-9]\d*$/.test(trimmed)) return 'Số lượng phải là số nguyên dương từ 1 đến 100 (không có số 0 đầu).';
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    return 'Số lượng phải nằm trong khoảng 1 đến 100.';
  }
  return null;
}

export function stepPosQuantity(raw: string, delta: -1 | 1): string {
  const trimmed = raw.trim();
  const parsed = /^[1-9]\d*$/.test(trimmed) ? Number.parseInt(trimmed, 10) : 1;
  const base = Number.isInteger(parsed) ? Math.min(100, Math.max(1, parsed)) : 1;
  const next = Math.min(100, Math.max(1, base + delta));
  return String(next);
}
