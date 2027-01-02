import { evaluatePosCatalogReadiness } from '../offline-clean-core/offline-capture';
import type { PersistedOfflineSessionBundle } from '../offline-clean-core/offline-session-api';
import type { PosDeviceCredential } from './device-credential-store';
import type { FrozenUsageIntent } from './pos-device-api';
import {
  buildPosCredentialScopeKey,
  nextAuthoritativeMotionEventId,
  OneShotMotionTracker,
  posLifecycleCoordinator,
  posMotionEventTracker,
  PosOperationGate,
  type PosGateBusyFlags,
  type PosOpAcquireResult,
  type PosOpKind,
  type PosOpToken,
  type PosScopedOpKind,
  type PosTransitionKind,
} from './pos-lifecycle-coordinator';
import { getPosSelectionBlockReason } from './pos-selection-guard';

export {
  buildPosCredentialScopeKey,
  nextAuthoritativeMotionEventId,
  OneShotMotionTracker,
  posLifecycleCoordinator,
  posMotionEventTracker,
  PosOperationGate,
  type PosGateBusyFlags,
  type PosOpAcquireResult,
  type PosOpKind,
  type PosOpToken,
  type PosScopedOpKind,
  type PosTransitionKind,
};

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
 * V5.2/V5.3.1 R07 & R13: Final commit-time guard before NEW journal write or network submit.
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
 * V5.2/V5.3.1 U14 & R13: Stepper math & strict integer validation (1..100).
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
