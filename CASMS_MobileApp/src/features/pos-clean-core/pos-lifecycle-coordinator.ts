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
  | 'AUTO_DEVICE_SYNC'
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
  syncingAutoDevice: boolean;
  unpairing: boolean;
  pairing: boolean;
  retryingUnpairPersistence: boolean;
  transitionActive: boolean;
  anyBusy: boolean;
};

export type PosCredentialScopeFields = {
  deviceId: string;
  shipId: string;
  credentialId: string;
  generation: number;
  cruiseId?: string | null;
};

export function buildPosCredentialScopeKey(
  apiUrl: string,
  credential: PosCredentialScopeFields | null | undefined,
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
const SYNC_KINDS = new Set<PosOpKind>(['MANUAL_SYNC', 'AUTO_DEVICE_SYNC']);
const ALL_MUTATING_DEVICE_KINDS = new Set<PosOpKind>([
  'SUBMIT_NEW',
  'RETRY_UNCERTAIN',
  'OFFLINE_CAPTURE',
  'RETRY_JOURNAL',
  'REVERSE',
  'RETRY_REVERSAL',
  'MANUAL_SYNC',
  'AUTO_DEVICE_SYNC',
  'ACK',
]);

/**
 * V5.3.1 F01 (R09/R10/R14): Dependency-free synchronous POS lifecycle & mutual-exclusion coordinator.
 *
 * Key invariants:
 * 1. Physical ownership (`activeTransition` + `activeOps`) is SEPARATE from UI freshness (`generation` / `scopeKey`).
 * 2. Repeated `invalidateScope(sameScope)` (e.g. StrictMode / remount / focus) is an idempotent NO-OP:
 *    it never advances generation and never drops in-flight work.
 * 3. True external scope change (`nextScopeKey !== scopeKey`) advances `generation` & updates `scopeKey`
 *    so UI surfaces invalidate immediately, while RETAINING physical ownership of in-flight ops/transitions
 *    until their owning async invocations actually settle and call `release(token)` / `completeTransition(token)`.
 * 4. `isCurrent(token, liveScopeKey)` requires actual active membership (`activeTransition?.id === token.id`
 *    or `activeOps.has(token.id)`): a released token ALWAYS returns `false`.
 * 5. Explicit compatibility matrix serializes `AUTO_DEVICE_SYNC` and `MANUAL_SYNC` against device writes,
 *    `ACK`, and authority transitions (`UNPAIR`/`PAIR`/`DIRECT_PAIR`/`RETRY_UNPAIR_PERSISTENCE`), while
 *    leaving unrelated human sync completely unlocked.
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

  getActiveOpsCount(): number {
    return this.activeOps.size;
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
   * Synchronizes external scope changes for UI freshness.
   * - Same scope (`nextScopeKey === this.scopeKey`): idempotent NO-OP (never invalidates active work).
   * - Different scope: advances `generation` & updates `scopeKey` so UI resets immediately, while
   *   KEEPING `activeTransition` AND in-flight `activeOps` physically owned until settled/released.
   */
  invalidateScope(nextScopeKey: string): number {
    if (nextScopeKey === this.scopeKey) {
      return this.generation;
    }
    this.generation += 1;
    this.scopeKey = nextScopeKey;
    this.emit();
    return this.generation;
  }

  /**
   * Atomically finalizes an exclusive authority transition (UNPAIR / PAIR / DIRECT_PAIR / RETRY_UNPAIR_PERSISTENCE).
   * Only the owning transition token may commit the resulting scope and release transition ownership.
   */
  completeTransition(token: PosOpToken, nextScopeKey: string): boolean {
    if (!this.activeTransition || this.activeTransition.id !== token.id) {
      return false;
    }
    this.activeTransition = null;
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

    if (kind !== 'DIRECT_PAIR' && expectedScopeKey !== this.scopeKey) {
      return {
        ok: false,
        reason: 'Phạm vi thiết bị POS đã thay đổi. Vui lòng kiểm tra lại trước khi thao tác.',
      };
    }

    const activeTokens = [...this.activeOps.values()];

    if (isTransition) {
      // Cannot start PAIR / DIRECT_PAIR / UNPAIR / RETRY_UNPAIR_PERSISTENCE while ANY device op is still physically in-flight.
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
    } else if (SYNC_KINDS.has(kind)) {
      if (
        activeTokens.some(
          t => SYNC_KINDS.has(t.kind) || CAPTURE_WRITE_KINDS.has(t.kind) || t.kind === 'ACK',
        )
      ) {
        return {
          ok: false,
          reason: 'Đang có giao dịch, đồng bộ thiết bị hoặc xác nhận nguồn đang xử lý. Vui lòng chờ hoàn tất.',
        };
      }
    } else if (kind === 'ACK') {
      if (activeTokens.some(t => ALL_MUTATING_DEVICE_KINDS.has(t.kind))) {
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
      if (
        activeTokens.some(
          t => CAPTURE_WRITE_KINDS.has(t.kind) || SYNC_KINDS.has(t.kind) || t.kind === 'ACK',
        )
      ) {
        return { ok: false, reason: 'Đang gửi, lưu hoặc đồng bộ giao dịch thiết bị khác. Vui lòng chờ hoàn tất.' };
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
    const owned = this.activeOps.get(token.id);
    if (!owned) return false;
    return (
      this.activeTransition === null
      && owned.generation === this.generation
      && owned.scopeKey === this.scopeKey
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

  /**
   * Returns busy flags scoped to the CURRENT active `scopeKey` for UI controls (so a new scope
   * isn't visually stuck on an outgoing scope's abandoned read), while `transitionActive` & `anyBusy`
   * truthfully reflect physical ownership across all active transitions/ops.
   */
  getBusyFlags(): PosGateBusyFlags {
    let preparing = false;
    let submitting = false;
    let reversing = false;
    let acknowledging = false;
    let syncingManual = false;
    let syncingAutoDevice = false;
    const unpairing = this.activeTransition?.kind === 'UNPAIR';
    const pairing = this.activeTransition?.kind === 'PAIR' || this.activeTransition?.kind === 'DIRECT_PAIR';
    const retryingUnpairPersistence = this.activeTransition?.kind === 'RETRY_UNPAIR_PERSISTENCE';

    for (const token of this.activeOps.values()) {
      if (token.scopeKey !== this.scopeKey || token.generation !== this.generation) {
        continue;
      }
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
        case 'AUTO_DEVICE_SYNC':
          syncingAutoDevice = true;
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
      syncingAutoDevice,
      unpairing,
      pairing,
      retryingUnpairPersistence,
      transitionActive,
      anyBusy: transitionActive || this.activeOps.size > 0,
    };
  }
}

/** Singleton lifecycle coordinator shared by POS UI, Operations direct pair, and offline sync engine. */
export const posLifecycleCoordinator = new PosOperationGate('');

/**
 * V5.3.1 R12/R16: Scoped monotonic one-shot motion event tracker.
 * - Atomically consumes each authoritative eventId at most once.
 * - Under Reduce Motion, marks the event handled (returns false) so toggling motion back on later
 *   never retroactively replays stale celebrations.
 * - Global monotonic sequence prevents remount key collisions.
 */
let globalMotionEventSeq = 0;

export function nextAuthoritativeMotionEventId(prefix: string, scopeKey: string): string {
  globalMotionEventSeq += 1;
  return `${prefix}:${scopeKey}:${globalMotionEventSeq}`;
}

export class OneShotMotionTracker {
  private consumed = new Set<string>();

  tryConsume(eventKey: string | null | undefined, reducedMotion = false): boolean {
    if (!eventKey) return false;
    if (this.consumed.has(eventKey)) return false;
    this.consumed.add(eventKey);
    if (this.consumed.size > 300) {
      const oldest = this.consumed.values().next().value;
      if (oldest) this.consumed.delete(oldest);
    }
    return !reducedMotion;
  }

  hasConsumed(eventKey: string | null | undefined): boolean {
    return Boolean(eventKey && this.consumed.has(eventKey));
  }

  reset(): void {
    this.consumed.clear();
  }
}

export const posMotionEventTracker = new OneShotMotionTracker();
