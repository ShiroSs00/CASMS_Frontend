import { StyleSheet, Text, View } from 'react-native';

import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { ApiError } from '@/lib/api';

import { posTheme, type PosStatusTone } from './pos-theme';

export type PosSessionHealth = 'active' | 'verifying' | 'offline' | 'expired' | 'revoked';

export function derivePosSessionHealth(input: {
  verified: boolean;
  isFetching: boolean;
  sessionError: unknown;
  expiresAt?: string;
  nowMs?: number;
}): PosSessionHealth {
  const { verified, isFetching, sessionError, expiresAt, nowMs = Date.now() } = input;
  if (expiresAt && Date.parse(expiresAt) <= nowMs) return 'expired';
  if (sessionError instanceof ApiError) {
    if (sessionError.status === 0 || sessionError.code === 'POS_NETWORK' || sessionError.code === 'POS_TIMEOUT') {
      return 'offline';
    }
    if (sessionError.status === 401) return 'expired';
    if (sessionError.status === 403 || sessionError.status === 404) return 'revoked';
  }
  if (sessionError) return 'offline';
  if (verified) return 'active';
  if (isFetching) return 'verifying';
  return 'verifying';
}

const healthMeta: Record<
  PosSessionHealth,
  { label: string; detail: string; icon: MaterialIconName; tone: PosStatusTone }
> = {
  active: {
    label: 'Phiên đang hoạt động',
    detail: 'Đã xác minh thiết bị và phân công hiện tại.',
    icon: 'check_circle',
    tone: 'completed',
  },
  verifying: {
    label: 'Đang xác minh',
    detail: 'Đang kiểm tra trạng thái phiên với hệ thống.',
    icon: 'explore',
    tone: 'active',
  },
  offline: {
    label: 'Mất kết nối',
    detail: 'Không xác minh được phiên. Kiểm tra mạng trước khi thao tác.',
    icon: 'wifi_off',
    tone: 'waiting',
  },
  expired: {
    label: 'Phiên hết hạn',
    detail: 'Cần mở lại phiên làm việc để tiếp tục thao tác.',
    icon: 'lock',
    tone: 'error',
  },
  revoked: {
    label: 'Không còn quyền thiết bị',
    detail: 'Quyền sử dụng thiết bị hoặc phân công đã thay đổi.',
    icon: 'error',
    tone: 'error',
  },
};

export function PosSessionStatus({
  health,
  compact = false,
  onDark = false,
}: {
  health: PosSessionHealth;
  compact?: boolean;
  onDark?: boolean;
}) {
  const info = healthMeta[health];
  const colors = posTheme.status[info.tone];

  if (compact) {
    return (
      <View
        accessibilityRole="text"
        accessibilityLabel={`Trạng thái phiên: ${info.label}`}
        style={[
          styles.pill,
          onDark
            ? { backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.22)' }
            : { backgroundColor: colors.background, borderColor: colors.border },
        ]}>
        <View style={[styles.dot, { backgroundColor: onDark ? (health === 'active' ? '#58D68D' : posTheme.brand.gold) : colors.dot }]} />
        <Text
          style={[
            styles.pillText,
            { color: onDark ? posTheme.text.onDark : colors.foreground },
          ]}
          numberOfLines={1}>
          {info.label}
        </Text>
      </View>
    );
  }

  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={`Trạng thái phiên: ${info.label}. ${info.detail}`}
      style={[
        styles.banner,
        { backgroundColor: colors.background, borderColor: colors.border },
      ]}>
      <MaterialIcon name={info.icon} size={20} color={colors.foreground} />
      <View style={styles.bannerCopy}>
        <Text style={[styles.bannerTitle, { color: colors.foreground }]}>{info.label}</Text>
        <Text style={[styles.bannerDetail, { color: colors.foreground }]}>{info.detail}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  pillText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  bannerCopy: {
    flex: 1,
    gap: 2,
  },
  bannerTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  bannerDetail: {
    fontSize: 13,
    lineHeight: 18,
  },
});
