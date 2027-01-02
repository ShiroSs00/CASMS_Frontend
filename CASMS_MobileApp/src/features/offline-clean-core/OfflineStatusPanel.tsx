import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { LottieFeedback } from '@/components/motion/LottieFeedback';
import { SPRING_LAYOUT_TRANSITION } from '@/components/motion/MotionPrimitives';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { posMotionEventTracker } from '@/features/pos-clean-core/pos-operation-gate';
import {
  BentoCard,
  BentoCell,
  BentoRow,
  SecondaryButton,
  StatusBadge,
  type StatusBadgeTone,
  radii,
  space,
  typography,
  useThemeTokens,
} from '@/design-system';
import { hapticSelection } from '@/lib/haptics';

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

function statusBadgeTone(state: OfflineSyncBadgeState): { tone: StatusBadgeTone; live: boolean } {
  switch (state) {
    case 'ONLINE':
    case 'SYNCED':
      return { tone: 'success', live: state === 'ONLINE' };
    case 'SYNCING':
    case 'SAVED_ON_DEVICE':
      return { tone: 'info', live: state === 'SYNCING' };
    case 'OFFLINE':
    case 'UNCERTAIN':
    case 'NEEDS_REVIEW':
      return { tone: 'warning', live: false };
    case 'SESSION_EXPIRED':
      return { tone: 'error', live: false };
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
  journalUnavailable?: boolean;
  /** V5.3 R12: Monotonic fresh sync-success event key; Lottie plays once per fresh key and never replays on reopen. */
  syncSuccessEventKey?: string | null;
  lastSyncLabel?: string | null;
  safeErrorMessage?: string | null;
  syncing?: boolean;
  defaultExpanded?: boolean;
  onManualRetry?: () => void;
  unresolvedItems?: OfflineStatusPanelUnresolvedItem[];
};

/**
 * Compact-by-default, expandable operational status panel built with compact Bento tokens
 * & >=48dp touch targets. Never displays raw JWTs, device tokens, session tokens, or QR credentials.
 */
export function OfflineStatusPanel({
  connectionState,
  sessionExpiryLabel,
  lastUpdatedLabel,
  pendingCount,
  uncertainCount,
  confirmedCount,
  reviewRequiredCount,
  journalUnavailable = false,
  syncSuccessEventKey = null,
  lastSyncLabel,
  safeErrorMessage,
  syncing = false,
  defaultExpanded,
  onManualRetry,
  unresolvedItems = [],
}: OfflineStatusPanelProps) {
  const { colors } = useThemeTokens();
  const reduced = useMotionPreference();
  const hasAttention =
    pendingCount > 0 || uncertainCount > 0 || reviewRequiredCount > 0 || Boolean(safeErrorMessage);
  const [expanded, setExpanded] = useState<boolean>(defaultExpanded ?? hasAttention);
  const [eligibleSyncKey] = useState<string | null>(() =>
    connectionState === 'SYNCED' && syncSuccessEventKey && !reduced
      ? (posMotionEventTracker.hasConsumed(syncSuccessEventKey) ? null : syncSuccessEventKey)
      : null,
  );
  const badge = statusBadgeTone(connectionState);

  useEffect(() => {
    if (eligibleSyncKey) {
      posMotionEventTracker.tryConsume(eligibleSyncKey, reduced);
    }
  }, [eligibleSyncKey, reduced]);

  const showSyncLottie =
    connectionState === 'SYNCED'
    && Boolean(syncSuccessEventKey)
    && eligibleSyncKey === syncSuccessEventKey
    && !reduced;

  const countDisplay = (n: number) => (journalUnavailable ? '—' : String(n));

  return (
    <BentoCard variant="glass" density="compact" animateLayout style={styles.card}>
      <Pressable
        onPress={() => {
          hapticSelection();
          setExpanded(prev => !prev);
        }}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${offlineStatusLabel(connectionState)}. ${expanded ? 'Thu gọn chi tiết đồng bộ' : 'Xem chi tiết đồng bộ'}`}
        style={styles.headerTouchRow}>
        <View style={styles.headerLeft}>
          {showSyncLottie ? (
            <LottieFeedback kind="sync" size={28} loop={false} />
          ) : null}
          <StatusBadge label={offlineStatusLabel(connectionState)} tone={badge.tone} live={badge.live} size="sm" />
          <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
            {journalUnavailable
              ? 'Không đọc được bộ nhớ nhật ký cục bộ'
              : `Chờ: ${pendingCount} · Chưa rõ: ${uncertainCount} · Đối soát: ${reviewRequiredCount}`}
          </Text>
        </View>
        <Text style={[typography.caption, { color: colors.accent, fontWeight: '700' }]}>
          {expanded ? 'Thu gọn' : 'Chi tiết'}
        </Text>
      </Pressable>

      {safeErrorMessage && <StatusBanner tone="error" message={safeErrorMessage} />}

      {expanded && (
        <Animated.View
          entering={reduced ? undefined : FadeIn.duration(160)}
          layout={reduced ? undefined : SPRING_LAYOUT_TRANSITION}
          style={[styles.detailsBody, { borderTopColor: colors.divider }]}>
          <BentoRow gap={8}>
            <BentoCell>
              <View style={[styles.metricBox, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[typography.metric, { color: colors.textPrimary }]}>{countDisplay(pendingCount)}</Text>
                <Text style={[typography.micro, { color: colors.textSecondary }]}>Lưu trên máy</Text>
              </View>
            </BentoCell>
            <BentoCell>
              <View style={[styles.metricBox, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[typography.metric, { color: colors.textPrimary }]}>{countDisplay(uncertainCount)}</Text>
                <Text style={[typography.micro, { color: colors.textSecondary }]}>Chưa xác nhận</Text>
              </View>
            </BentoCell>
          </BentoRow>
          <BentoRow gap={8}>
            <BentoCell>
              <View style={[styles.metricBox, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[typography.metric, { color: colors.textPrimary }]}>{countDisplay(confirmedCount)}</Text>
                <Text style={[typography.micro, { color: colors.textSecondary }]}>Đã đồng bộ</Text>
              </View>
            </BentoCell>
            <BentoCell>
              <View style={[styles.metricBox, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[typography.metric, { color: colors.textPrimary }]}>{countDisplay(reviewRequiredCount)}</Text>
                <Text style={[typography.micro, { color: colors.textSecondary }]}>Cần đối soát</Text>
              </View>
            </BentoCell>
          </BentoRow>

          {lastUpdatedLabel && (
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Cập nhật lần cuối: {lastUpdatedLabel}
            </Text>
          )}
          {sessionExpiryLabel && (
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Hạn phiên ngoại tuyến: {sessionExpiryLabel}
            </Text>
          )}
          {lastSyncLabel && (
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Đồng bộ thành công gần nhất: {lastSyncLabel}
            </Text>
          )}

          {unresolvedItems.length > 0 && (
            <View style={styles.unresolvedBox}>
              <Text style={[typography.label, { color: colors.textPrimary }]}>
                Giao dịch cần xác nhận / đối soát ({unresolvedItems.length})
              </Text>
              {unresolvedItems.slice(0, 5).map(item => (
                <View key={item.localTxId} style={[styles.unresolvedRow, { borderTopColor: colors.divider }]}>
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>
                    {item.label} · {item.state}
                  </Text>
                  {item.canRetry && item.onRetry && (
                    <SecondaryButton
                      label="Gửi lại đúng mã cũ"
                      compact
                      disabled={syncing}
                      onPress={item.onRetry}
                    />
                  )}
                </View>
              ))}
            </View>
          )}

          {onManualRetry && (pendingCount > 0 || uncertainCount > 0) && (
            <SecondaryButton
              label={syncing ? 'Đang đồng bộ…' : 'Đồng bộ lại ngay'}
              compact
              loading={syncing}
              disabled={syncing}
              onPress={onManualRetry}
            />
          )}
        </Animated.View>
      )}
    </BentoCard>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: space.sm,
  },
  headerTouchRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.xs,
  },
  detailsBody: {
    gap: space.xs,
    paddingTop: space.xs,
    borderTopWidth: 1,
  },
  metricBox: {
    borderRadius: radii.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    gap: 2,
  },
  unresolvedBox: {
    gap: space.xs,
    paddingTop: space.xs,
  },
  unresolvedRow: {
    gap: space.xs,
    paddingTop: space.xs,
    borderTopWidth: 1,
  },
});
