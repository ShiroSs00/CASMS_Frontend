import { StatusBanner } from '@/components/passenger/StatusBanner';

import { formatVietnamDateTime } from './passenger-services-model';

/**
 * Shared OceVie offline cache indicator (G06).
 * Concise single-banner distinction between cached offline data and live server state.
 */
export function OfflineCacheBanner({
  visible = true,
  cachedAtMs,
  staleNotice,
}: {
  visible?: boolean;
  cachedAtMs: number | null | undefined;
  staleNotice: string | null | undefined;
}) {
  if (!visible) return null;
  const timeLabel = cachedAtMs ? formatVietnamDateTime(new Date(cachedAtMs).toISOString()) : null;
  const message = timeLabel
    ? `Dữ liệu ngoại tuyến · cập nhật ${timeLabel}`
    : (staleNotice ?? 'Đang hiển thị dữ liệu ngoại tuyến đã lưu.');
  return (
    <StatusBanner
      tone="offline"
      title="Chế độ ngoại tuyến"
      message={message}
    />
  );
}
