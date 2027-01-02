import { evaluatePosCatalogReadiness } from '../offline-clean-core/offline-capture';
import type { PersistedOfflineSessionBundle } from '../offline-clean-core/offline-session-api';
import type { PosDeviceCredential } from './device-credential-store';
import type { FrozenUsageIntent } from './pos-device-api';
import { getPosSelectionBlockReason } from './pos-selection-guard';

export type PosOpKind =
  | 'PREPARE'
  | 'SUBMIT_NEW'
  | 'RETRY_UNCERTAIN'
  | 'OFFLINE_CAPTURE'
  | 'REVERSE'
  | 'ACK'
  | 'UNPAIR'
  | 'PAIR';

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
  unpairing: boolean;
  pairing: boolean;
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

const CAPTURE_WRITE_KINDS = new Set<PosOpKind>(['SUBMIT_NEW', 'RETRY_UNCERTAIN', 'OFFLINE_CAPTURE']);
const ALL_WRITE_KINDS = new Set<PosOpKind>([
  'SUBMIT_NEW',
  'RETRY_UNCERTAIN',
  'OFFLINE_CAPTURE',
  'REVERSE',
  'ACK',
]);

/**
 * V5.2 R06 & R08: Synchronous per-scope mutual-exclusion gate for POS async operations.
 * - Acquired synchronously BEFORE any await.
 * - Released in finally ONLY by the owning token (stale completions never clear a newer lock).
 * - Scope invalidation advances generation and resets scoped locks immediately so a new scope
 *   is never stranded in a stuck loading state while stale promises drain safely.
 */
export class PosOperationGate {
  private scopeKey = '';
  private generation = 0;
  private nextTokenId = 0;
  private active = new Map<number, PosOpToken>();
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
   * Advances generation and clears active locks for the outgoing scope so the incoming scope
   * starts clean (R08). Existing tokens from the old generation will fail `isCurrent(...)`.
   */
  invalidateScope(nextScopeKey: string): number {
    if (nextScopeKey === this.scopeKey && this.active.size === 0) {
      return this.generation;
    }
    this.generation += 1;
    this.scopeKey = nextScopeKey;
    this.active.clear();
    this.emit();
    return this.generation;
  }

  acquire(kind: PosOpKind, expectedScopeKey: string): PosOpAcquireResult {
    if (expectedScopeKey !== this.scopeKey) {
      return {
        ok: false,
        reason: 'Phạm vi thiết bị POS đã thay đổi. Vui lòng kiểm tra lại trước khi thao tác.',
      };
    }

    const activeTokens = [...this.active.values()];
    if (activeTokens.some(t => t.kind === 'UNPAIR')) {
      return {
        ok: false,
        reason: 'Đang hủy ghép nối thiết bị POS. Không thể thực hiện thao tác khác lúc này.',
      };
    }
    if (activeTokens.some(t => t.kind === 'PAIR')) {
      return {
        ok: false,
        reason: 'Đang kích hoạt thiết bị POS. Vui lòng chờ hoàn tất.',
      };
    }

    if (kind === 'UNPAIR') {
      if (activeTokens.length > 0) {
        return {
          ok: false,
          reason: 'Đang có thao tác POS đang xử lý (tải danh mục, ghi nhận, hoàn tác hoặc ACK). Vui lòng chờ hoàn tất trước khi hủy ghép nối.',
        };
      }
    } else if (kind === 'PAIR') {
      if (activeTokens.length > 0) {
        return {
          ok: false,
          reason: 'Đang có thao tác POS khác đang xử lý. Vui lòng chờ hoàn tất.',
        };
      }
    } else if (kind === 'PREPARE') {
      if (activeTokens.some(t => t.kind === 'PREPARE')) {
        return {
          ok: false,
          reason: 'Đang tải danh mục dịch vụ. Vui lòng chờ hoàn tất.',
        };
      }
    } else if (kind === 'ACK') {
      if (activeTokens.some(t => ALL_WRITE_KINDS.has(t.kind))) {
        return {
          ok: false,
          reason: 'Đang có giao dịch hoặc hoàn tác đang xử lý. Không thể gửi xác nhận nguồn cùng lúc.',
        };
      }
    } else if (kind === 'REVERSE') {
      if (activeTokens.some(t => t.kind === 'REVERSE' || t.kind === 'ACK')) {
        return {
          ok: false,
          reason: 'Đang xử lý hoàn tác hoặc xác nhận nguồn. Vui lòng chờ hoàn tất.',
        };
      }
    } else if (CAPTURE_WRITE_KINDS.has(kind)) {
      if (activeTokens.some(t => CAPTURE_WRITE_KINDS.has(t.kind) || t.kind === 'ACK')) {
        return {
          ok: false,
          reason: 'Đang gửi hoặc lưu giao dịch dịch vụ khác. Vui lòng chờ hoàn tất.',
        };
      }
    }

    const token: PosOpToken = {
      id: ++this.nextTokenId,
      kind,
      scopeKey: this.scopeKey,
      generation: this.generation,
    };
    this.active.set(token.id, token);
    this.emit();
    return { ok: true, token };
  }

  isCurrent(token: PosOpToken, liveScopeKey: string): boolean {
    return (
      token.generation === this.generation
      && token.scopeKey === this.scopeKey
      && liveScopeKey === this.scopeKey
    );
  }

  release(token: PosOpToken): boolean {
    const existing = this.active.get(token.id);
    if (!existing) return false;
    this.active.delete(token.id);
    this.emit();
    return true;
  }

  getBusyFlags(): PosGateBusyFlags {
    let preparing = false;
    let submitting = false;
    let reversing = false;
    let acknowledging = false;
    let unpairing = false;
    let pairing = false;

    for (const token of this.active.values()) {
      switch (token.kind) {
        case 'PREPARE':
          preparing = true;
          break;
        case 'SUBMIT_NEW':
        case 'RETRY_UNCERTAIN':
        case 'OFFLINE_CAPTURE':
          submitting = true;
          break;
        case 'REVERSE':
          reversing = true;
          break;
        case 'ACK':
          acknowledging = true;
          break;
        case 'UNPAIR':
          unpairing = true;
          break;
        case 'PAIR':
          pairing = true;
          break;
      }
    }

    return {
      preparing,
      submitting,
      reversing,
      acknowledging,
      unpairing,
      pairing,
      anyBusy: this.active.size > 0,
    };
  }
}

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
 * V5.2 R07: Final commit-time guard before journal write or network submit.
 * - NEW_CAPTURE: re-checks live credential scope & expiry, live catalog readiness at exact `nowMs`
 *   (nowMs >= captureValidUntil blocks), snapshot version/scope match, and frozen offering/product/qty validity.
 * - RETRY_PRIOR_DURABLE: verifies live credential still belongs to the original durable event scope,
 *   without blocking lawful idempotent recovery solely because the catalog expired afterwards.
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
 * V5.2 U14: Stepper math & strict validation for POS quantity (1..100).
 * Never silently clamps invalid user-typed raw text.
 */
export function describePosQuantityError(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Nhập số lượng từ 1 đến 100.';
  if (!/^\d+$/.test(trimmed)) return 'Số lượng phải là số nguyên từ 1 đến 100.';
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    return 'Số lượng phải nằm trong khoảng 1 đến 100.';
  }
  return null;
}

export function stepPosQuantity(raw: string, delta: -1 | 1): string {
  const trimmed = raw.trim();
  const parsed = /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : 1;
  const base = Number.isInteger(parsed) ? Math.min(100, Math.max(1, parsed)) : 1;
  const next = Math.min(100, Math.max(1, base + delta));
  return String(next);
}
