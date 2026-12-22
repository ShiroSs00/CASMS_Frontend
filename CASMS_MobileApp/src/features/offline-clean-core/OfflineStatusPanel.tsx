import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { brand, controls, lightTheme, spacing, typeScale } from '@/constants/ocevie';

export type OfflineSyncBadgeState =
  | 'ONLINE'
  | 'OFFLINE'
  | 'SAVED_ON_DEVICE'
  | 'SYNCING'
  | 'UNCERTAIN'
  | 'NEEDS_REVIEW'
  | 'SYNCED'
  | 'SESSION_EXPIRED';

export function offlineStatusLabel(state: OfflineSyncBadgeState): string {
  switch (state) {
    case 'ONLINE': return 'Đang trực tuyến';
    case 'OFFLINE': return 'Đang ngoại tuyến';
    case 'SAVED_ON_DEVICE': return 'Đã lưu trên thiết bị';
    case 'SYNCING': return 'Đang đồng bộ';
    case 'UNCERTAIN': return 'Chưa xác nhận được kết quả';
    case 'NEEDS_REVIEW': return 'Cần đối soát';
    case 'SYNCED': return 'Đã đồng bộ';
    case 'SESSION_EXPIRED': return 'Phiên ngoại tuyến đã hết hạn';
  }
}

export type OfflineStatusPanelUnresolvedItem = {
  localTxId: string;
  label: string;
  state: string;
  canRetry: boolean;
  onRetry?: () => void;
};

export type OfflineStatusPanelProps = {
  connectionState: OfflineSyncBadgeState;
  sessionExpiryLabel?: string | null;
  lastUpdatedLabel?: string | null;
  pendingCount: number;
  uncertainCount: number;
  confirmedCount: number;
  reviewRequiredCount: number;
  lastSyncLabel?: string | null;
  safeErrorMessage?: string | null;
  syncing?: boolean;
  defaultExpanded?: boolean;
  onManualRetry?: () => void;
  unresolvedItems?: OfflineStatusPanelUnresolvedItem[];
};

/**
 * G5.2 + MOB062-F06 + MOB07.5/07.6:
 * Compact-by-default, expandable operational status panel following OceVie tokens & >=44dp touch targets.
 * Strictly avoids displaying raw JWTs, device tokens, session tokens, or QR credentials.
 */
export function OfflineStatusPanel({
  connectionState,
  sessionExpiryLabel,
  lastUpdatedLabel,
  pendingCount,
  uncertainCount,
  confirmedCount,
  reviewRequiredCount,
  lastSyncLabel,
  safeErrorMessage,
  syncing = false,
  defaultExpanded,
  onManualRetry,
  unresolvedItems = [],
}: OfflineStatusPanelProps) {
  const hasAttention =
    pendingCount > 0 || uncertainCount > 0 || reviewRequiredCount > 0 || Boolean(safeErrorMessage);
  const [expanded, setExpanded] = useState<boolean>(defaultExpanded ?? hasAttention);

  const isWarning =
    connectionState === 'OFFLINE'
    || connectionState === 'UNCERTAIN'
    || connectionState === 'NEEDS_REVIEW'
    || connectionState === 'SESSION_EXPIRED';

  return (
    <View style={styles.card} accessibilityRole="summary">
      <Pressable
        onPress={() => setExpanded(prev => !prev)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${offlineStatusLabel(connectionState)}. ${expanded ? 'Thu gọn chi tiết đồng bộ' : 'Xem chi tiết đồng bộ'}`}
        style={styles.headerTouchRow}>
        <View style={styles.headerLeft}>
          <Text style={[styles.badge, isWarning ? styles.badgeWarn : styles.badgeOk]}>
            {offlineStatusLabel(connectionState)}
          </Text>
          <Text style={styles.compactSummary}>
            Chờ: {pendingCount} · Chưa rõ: {uncertainCount} · Đối soát: {reviewRequiredCount}
          </Text>
        </View>
        <Text style={styles.toggleText}>{expanded ? 'Thu gọn' : 'Chi tiết'}</Text>
      </Pressable>

      {safeErrorMessage && (
        <Text style={styles.errorText} accessibilityRole="alert">
          {safeErrorMessage}
        </Text>
      )}

      {expanded && (
        <View style={styles.detailsBody}>
          <View style={styles.metricsRow}>
            <View style={styles.metric}>
              <Text style={styles.metricValue}>{pendingCount}</Text>
              <Text style={styles.caption}>Lưu trên máy</Text>
            </View>
            <View style={styles.metric}>
              <Text style={styles.metricValue}>{uncertainCount}</Text>
              <Text style={styles.caption}>Chưa xác nhận</Text>
            </View>
            <View style={styles.metric}>
              <Text style={styles.metricValue}>{confirmedCount}</Text>
              <Text style={styles.caption}>Đã đồng bộ</Text>
            </View>
            <View style={styles.metric}>
              <Text style={styles.metricValue}>{reviewRequiredCount}</Text>
              <Text style={styles.caption}>Cần đối soát</Text>
            </View>
          </View>

          {lastUpdatedLabel && (
            <Text style={styles.caption}>Dữ liệu cập nhật lần cuối: {lastUpdatedLabel}</Text>
          )}
          {sessionExpiryLabel && (
            <Text style={styles.caption}>Hạn phiên ngoại tuyến: {sessionExpiryLabel}</Text>
          )}
          {lastSyncLabel && (
            <Text style={styles.caption}>Đồng bộ thành công gần nhất: {lastSyncLabel}</Text>
          )}

          {unresolvedItems.length > 0 && (
            <View style={styles.unresolvedBox}>
              <Text style={styles.unresolvedHeading}>Giao dịch cần xác nhận / đối soát ({unresolvedItems.length})</Text>
              {unresolvedItems.slice(0, 5).map(item => (
                <View key={item.localTxId} style={styles.unresolvedRow}>
                  <Text style={styles.caption}>
                    {item.label} · {item.state}
                  </Text>
                  {item.canRetry && item.onRetry && (
                    <PassengerButton
                      label="Gửi lại đúng mã cũ"
                      variant="secondary"
                      disabled={syncing}
                      onPress={item.onRetry}
                    />
                  )}
                </View>
              ))}
            </View>
          )}

          {onManualRetry && (pendingCount > 0 || uncertainCount > 0) && (
            <PassengerButton
              label={syncing ? 'Đang đồng bộ…' : 'Đồng bộ lại ngay'}
              variant="secondary"
              loading={syncing}
              disabled={syncing}
              onPress={onManualRetry}
            />
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  headerTouchRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  badge: {
    ...typeScale.caption,
    fontWeight: '700',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeOk: {
    color: '#0F6B4A',
    backgroundColor: '#E7F6EF',
  },
  badgeWarn: {
    color: '#9A3412',
    backgroundColor: '#FEF3C7',
  },
  compactSummary: {
    ...typeScale.caption,
    color: lightTheme.textSecondary,
  },
  toggleText: {
    ...typeScale.caption,
    color: brand.navy,
    fontWeight: '600',
  },
  detailsBody: {
    gap: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: lightTheme.border,
  },
  metricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  metric: {
    minWidth: 72,
    gap: 2,
  },
  metricValue: {
    ...typeScale.title,
    color: brand.navy,
    fontWeight: '700',
  },
  caption: {
    ...typeScale.caption,
    color: lightTheme.textSecondary,
  },
  unresolvedBox: {
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
  unresolvedHeading: {
    ...typeScale.caption,
    color: brand.navy,
    fontWeight: '700',
  },
  unresolvedRow: {
    gap: spacing.xs,
  },
  errorText: {
    ...typeScale.caption,
    color: '#B42318',
    fontWeight: '600',
  },
});
