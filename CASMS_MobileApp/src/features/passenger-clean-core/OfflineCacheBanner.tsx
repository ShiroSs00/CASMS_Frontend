import { StyleSheet, Text, View } from 'react-native';

import { ui } from '@/components/passenger/PassengerUI';
import { brand, controls, spacing } from '@/constants/ocevie';

import { formatVietnamDateTime } from './passenger-services-model';

/**
 * Shared OceVie offline cache provenance banner (G06).
 * Explicitly distinguishes cached/stale passenger data from live server state.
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
  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={styles.title}>Đang xem dữ liệu lưu tạm ngoại tuyến</Text>
      {timeLabel && <Text style={ui.caption}>Cập nhật lần cuối: {timeLabel}</Text>}
      <Text style={ui.caption}>
        {staleNotice ?? 'Dữ liệu lưu tạm ngoại tuyến — có thể chưa phản ánh cập nhật mới nhất từ máy chủ.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: brand.tealSoft,
    borderRadius: controls.radius,
    borderWidth: 1,
    borderColor: brand.teal,
    padding: spacing.md,
    gap: 4,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: brand.navy,
  },
});
