import { type StatusBadgeTone } from '@/design-system';
import { ApiError } from '@/lib/api';

import type { QrTokenScope } from './passenger-qr-api';

export type PassengerTarget = {
  bookingPassengerId: string;
  fullName: string;
  cabinCode: string | null;
  checkinStatus: string | null;
  isSelf: boolean;
};

export type ImmutableRevokeDialogTarget = {
  qrScope: QrTokenScope;
  fullName: string;
};

export function formatCountdown(expiresAtIso: string | null, nowMs: number): string | null {
  if (!expiresAtIso) return null;
  const expMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expMs)) return null;
  const diffSec = Math.floor((expMs - nowMs) / 1000);
  if (diffSec <= 0) return 'Đã hết hạn';
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `Còn ${days} ngày ${hours} giờ`;
  if (hours > 0) return `Còn ${hours} giờ ${mins} phút`;
  return `Còn ${mins} phút ${secs} giây`;
}

export function isUncertainPostSendError(error: unknown): boolean {
  return error instanceof ApiError && (
    error.status === 0
    || error.code === 'NETWORK_ERROR'
    || error.code === 'TIMEOUT'
    || error.code === 'CONTRACT_VIOLATION'
  );
}

export function qrStatePill(state: string): { label: string; tone: StatusBadgeTone; live: boolean } {
  switch (state) {
    case 'ACTIVE_WITH_TOKEN':
      return { label: 'Thẻ QR đang hoạt động', tone: 'gold', live: true };
    case 'ACTIVE_NO_RAW_TOKEN':
      return { label: 'Đang hiệu lực trên máy chủ', tone: 'gold', live: false };
    case 'UNCERTAIN':
      return { label: 'Cần đối chiếu trạng thái', tone: 'warning', live: false };
    case 'EXPIRED':
      return { label: 'Đã hết hạn', tone: 'error', live: false };
    case 'REVOKED':
      return { label: 'Đã thu hồi', tone: 'error', live: false };
    case 'NO_CREDENTIAL':
      return { label: 'Chưa cấp thẻ QR', tone: 'info', live: false };
    default:
      return { label: 'Chưa đủ điều kiện', tone: 'neutral', live: false };
  }
}
