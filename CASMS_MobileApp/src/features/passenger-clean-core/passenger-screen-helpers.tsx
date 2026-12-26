import { StatusBanner } from '@/components/passenger/StatusBanner';
import { SecondaryButton, type StatusBadgeTone, type ThemePreference } from '@/design-system';
import { useAuth } from '@/features/auth/session-store';
import { ApiError, getApiUrl } from '@/lib/api';

export const THEME_OPTIONS: readonly { key: ThemePreference; label: string }[] = [
  { key: 'system', label: 'Hệ thống' },
  { key: 'light', label: 'Sáng' },
  { key: 'dark', label: 'Tối' },
];

export function tripStatusTone(status: string | null | undefined): { tone: StatusBadgeTone; live: boolean } {
  const s = (status ?? '').toUpperCase();
  if (s === 'IN_PROGRESS') return { tone: 'gold', live: true };
  if (s === 'APPROVED' || s === 'OPEN') return { tone: 'gold', live: false };
  if (s === 'COMPLETED') return { tone: 'info', live: false };
  if (s === 'CANCELLED') return { tone: 'error', live: false };
  return { tone: 'neutral', live: false };
}

export function timingTone(status: string | null | undefined): StatusBadgeTone {
  const s = (status ?? '').toUpperCase();
  if (s === 'DELAYED' || s === 'LATE' || s === 'DELAYED_ESTIMATE' || s === 'ACTUAL_DELAYED') return 'warning';
  if (s === 'ON_TIME' || s === 'ON_SCHEDULE' || s === 'ARRIVED' || s === 'DEPARTED' || s === 'ACTUAL_RECORDED') return 'success';
  if (s === 'CANCELLED') return 'error';
  return 'info';
}

export function initialsFromName(name: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (!clean) return 'OV';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function ErrorBlock({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const message = error instanceof ApiError
    ? error.message
    : 'Không thể tải dữ liệu. Vui lòng thử lại.';
  return (
    <StatusBanner
      tone="error"
      title="Chưa tải được dữ liệu"
      message={message}
      action={<SecondaryButton label="Thử lại" compact onPress={onRetry} />}
    />
  );
}

export function isSameLiveScope(expected: { apiUrl: string; owner: string; signedInAt: number } | null): boolean {
  if (!expected) return false;
  const state = useAuth.getState();
  return (
    state.status === 'authenticated'
    && Boolean(state.session)
    && state.session!.user.id === expected.owner
    && state.session!.signedInAt === expected.signedInAt
    && getApiUrl() === expected.apiUrl
  );
}
