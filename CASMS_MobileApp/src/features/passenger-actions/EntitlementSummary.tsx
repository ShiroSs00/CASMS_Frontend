import { StyleSheet, Text, View } from 'react-native';

import { PassengerImage } from '@/components/passenger/PassengerImage';
import { ui } from '@/components/passenger/PassengerUI';
import { brand, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import {
  resolveActivityMedia,
  resolveBrandArtwork,
  resolveExcursionMedia,
  resolveServiceMedia,
} from '@/constants/passenger-media';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';

import {
  activePendingReservations,
  closedEntitlementOperations,
  completedEntitlementOperations,
  entitlementStateInfo,
  type Entitlement,
} from './onboard-contracts';

function resolveEntitlementMedia(row: Entitlement) {
  const first = row.occurrences[0];
  if (first?.resourceType === 'EXCURSION') {
    return resolveExcursionMedia({ id: first.resourceId, name: first.name });
  }
  if (first?.resourceType === 'ACTIVITY') {
    return resolveActivityMedia({ id: first.resourceId, kind: 'activity', name: first.name });
  }
  if (first?.resourceType === 'SERVICE') {
    return resolveServiceMedia({ id: first.resourceId, name: first.name || row.benefitName });
  }
  if (row.benefitName) {
    return resolveServiceMedia({ id: row.grantId, name: row.benefitName });
  }
  return resolveBrandArtwork('concierge-pattern');
}

export const entitlementInclusions: Record<string, string> = {
  INCLUDED: 'Đã bao gồm trong gói',
  UNLIMITED_INCLUDED: 'Không giới hạn theo gói',
  LIMITED_INCLUDED: 'Bao gồm theo định mức',
  OPTIONAL: 'Cần xác nhận mua thêm',
  NOT_INCLUDED: 'Không bao gồm trong gói',
};

export const entitlementStates: Record<string, string> = {
  ACTIVE: 'Đang hiệu lực',
  INACTIVE: 'Không còn hiệu lực',
};

const operationStates: Record<string, string> = {
  PENDING: 'Đang chờ xác nhận',
  CONFIRMED: 'Đã xác nhận, chờ tham gia',
  REQUESTED: 'Đang chờ tiếp nhận',
  ACCEPTED: 'Đã tiếp nhận',
  IN_PROGRESS: 'Đang thực hiện',
  COMPLETED: 'Hồ sơ đã kết thúc',
  CANCELLED: 'Đã hủy',
  REJECTED: 'Đã từ chối',
};

export function entitlementTone(status: string, stateKind?: ReturnType<typeof entitlementStateInfo>['kind']) {
  if (stateKind === 'expired' || stateKind === 'exhausted' || stateKind === 'excluded') return statusColors.neutral;
  if (stateKind === 'blocked' || stateKind === 'not-started' || stateKind === 'unknown' || stateKind === 'unverified-quota') {
    return statusColors.warning;
  }
  return status === 'ACTIVE' ? statusColors.success : statusColors.neutral;
}

export function EntitlementSummary({
  rows,
  variant = 'detail',
}: {
  rows: Entitlement[];
  variant?: 'compact' | 'detail';
}) {
  const deviceTz = useDeviceTimeZone();

  return (
    <>
      {rows.map(row => {
        const stateInfo = entitlementStateInfo(row);
        const isUnlimited = row.inclusion === 'UNLIMITED_INCLUDED';
        const tone = entitlementTone(row.status, stateInfo.kind);
        const unit = row.serviceUnitCode ?? row.usageUnit ?? '';
        const pendingOps = activePendingReservations(row);
        const completedOps = completedEntitlementOperations(row);
        const closedOps = closedEntitlementOperations(row);
        const hasQuotaNumbers =
          !isUnlimited &&
          row.grantedQuantity != null &&
          row.grantedQuantity > 0 &&
          row.usedQuantity != null &&
          row.usedQuantity >= 0;
        const usedRatio = hasQuotaNumbers
          ? Math.min(100, Math.round((row.usedQuantity! / row.grantedQuantity!) * 100))
          : null;

        const entitlementMedia = variant === 'detail' ? resolveEntitlementMedia(row) : null;

        return (
          <View key={row.grantId} style={styles.container}>
            <View style={styles.headerRow}>
              {entitlementMedia && (
                <View style={styles.thumb}>
                  <PassengerImage
                    media={entitlementMedia}
                    aspectRatio={1}
                    recyclingKey={`entitlement-detail-${row.grantId}`}
                    accessibilityLabel={entitlementMedia.alt}
                  />
                </View>
              )}
              <View style={styles.header}>
                <View style={[styles.badge, { backgroundColor: tone.background }]}>
                  <Text style={[styles.badgeText, { color: tone.foreground }]}>
                    {stateInfo.label}
                  </Text>
                </View>
                <Text style={styles.title}>{row.benefitName}</Text>
                {!!row.sourcePackageName && <Text style={ui.caption}>{row.sourcePackageName}</Text>}
              </View>
            </View>

            <View style={styles.quotaBox}>
              <Text style={styles.inclusionText}>
                {entitlementInclusions[row.inclusion] ?? 'Quyền lợi cần được xác minh tại quầy'}
              </Text>
              {stateInfo.kind === 'excluded' ? (
                <Text style={ui.caption}>
                  {row.inclusion === 'OPTIONAL'
                    ? 'Mục tùy chọn không tự động miễn phí; cần xác nhận mua thêm nếu muốn sử dụng.'
                    : 'Mục này không bao gồm trong gói hiện tại.'}
                </Text>
              ) : isUnlimited ? (
                <Text style={ui.caption}>Không giới hạn số lượt theo điều kiện gói đã áp dụng.</Text>
              ) : (
                <>
                  <View style={styles.metricsRow}>
                    {row.grantedQuantity != null && (
                      <View style={styles.metric}>
                        <Text style={ui.caption}>Được cấp</Text>
                        <Text style={styles.metricValue}>
                          {row.grantedQuantity}
                          {unit ? ` ${unit}` : ''}
                        </Text>
                      </View>
                    )}
                    {row.usedQuantity != null && (
                      <View style={styles.metric}>
                        <Text style={ui.caption}>Đã sử dụng</Text>
                        <Text style={styles.metricValue}>
                          {row.usedQuantity}
                          {unit ? ` ${unit}` : ''}
                        </Text>
                      </View>
                    )}
                    {row.remainingQuantity != null && (
                      <View style={styles.metric}>
                        <Text style={ui.caption}>Còn lại</Text>
                        <Text style={[styles.metricValue, { color: row.remainingQuantity > 0 ? brand.teal : statusColors.error.foreground }]}>
                          {row.remainingQuantity}
                          {unit ? ` ${unit}` : ''}
                        </Text>
                      </View>
                    )}
                  </View>
                  {row.remainingQuantity == null && (
                    <Text style={ui.caption}>
                      Chưa có số liệu định mức còn lại từ hệ thống (không tự suy diễn là không giới hạn).
                    </Text>
                  )}
                  {pendingOps.length > 0 && (
                    <Text style={ui.caption}>
                      Đang có {pendingOps.length} lượt giữ chỗ / yêu cầu chờ xử lý (riêng với số lượt đã hoàn tất).
                    </Text>
                  )}
                  {usedRatio !== null && (
                    <View
                      accessibilityRole="progressbar"
                      accessibilityLabel="Tỷ lệ quyền lợi đã sử dụng"
                      accessibilityValue={{ min: 0, max: 100, now: usedRatio }}
                      style={styles.track}>
                      <View style={[styles.fill, { width: `${usedRatio}%` }]} />
                    </View>
                  )}
                </>
              )}
            </View>

            {variant === 'detail' && (row.usageStartsAt || row.usageEndsAt) && (
              <Text style={ui.caption}>
                Thời hạn áp dụng: {row.usageStartsAt ? formatDeviceDateTime(row.usageStartsAt, deviceTz) : 'Từ khi bắt đầu'} –{' '}
                {row.usageEndsAt ? formatDeviceDateTime(row.usageEndsAt, deviceTz) : 'Đến hết chuyến'}
              </Text>
            )}

            {variant === 'detail' && row.occurrences.length > 0 && (
              <View style={styles.subSection}>
                <Text style={styles.subHeading}>Áp dụng cho</Text>
                {row.occurrences.map(resource => (
                  <Text key={resource.resourceType + resource.resourceId} style={ui.body}>
                    • {resource.resourceType === 'SERVICE' ? 'Dịch vụ' : resource.resourceType === 'ACTIVITY' ? 'Hoạt động' : 'Tour'}: {resource.name}
                  </Text>
                ))}
              </View>
            )}

            {variant === 'detail' && pendingOps.length > 0 && (
              <View style={styles.subSection}>
                <Text style={styles.subHeading}>Đang chờ xử lý / giữ chỗ</Text>
                {pendingOps.map(operation => (
                  <Text key={operation.operation_type + operation.operation_id} style={ui.body}>
                    • {operation.operation_type === 'REGISTRATION' ? 'Đăng ký' : operation.operation_type === 'SERVICE_REQUEST' ? 'Yêu cầu dịch vụ' : 'Thao tác liên quan'}
                    {' · '}{operationStates[operation.status] ?? 'Đang xử lý'}
                    {' · '}Số lượng {operation.quantity}
                  </Text>
                ))}
              </View>
            )}

            {variant === 'detail' && completedOps.length > 0 && (
              <View style={styles.subSection}>
                <Text style={styles.subHeading}>Hồ sơ đăng ký / yêu cầu đã kết thúc</Text>
                {completedOps.map(operation => (
                  <Text key={operation.operation_type + operation.operation_id} style={ui.body}>
                    • {operation.operation_type === 'REGISTRATION' ? 'Đăng ký' : operation.operation_type === 'SERVICE_REQUEST' ? 'Yêu cầu dịch vụ' : 'Thao tác liên quan'}
                    {' · '}{operation.operation_type === 'REGISTRATION' ? 'Hồ sơ đã kết thúc' : 'Đã hoàn tất'}
                    {' · '}Số lượng {operation.quantity}
                  </Text>
                ))}
                <Text style={ui.caption}>
                  Mức tiêu thụ quyền lợi thực tế được tính theo số liệu &ldquo;Đã sử dụng&rdquo; do hệ thống ghi nhận ở trên.
                </Text>
              </View>
            )}

            {variant === 'detail' && closedOps.length > 0 && (
              <View style={styles.subSection}>
                <Text style={styles.subHeading}>Yêu cầu / đăng ký đã hủy hoặc từ chối</Text>
                {closedOps.map(operation => (
                  <Text key={operation.operation_type + operation.operation_id} style={ui.caption}>
                    • {operation.operation_type === 'REGISTRATION' ? 'Đăng ký' : operation.operation_type === 'SERVICE_REQUEST' ? 'Yêu cầu dịch vụ' : 'Thao tác liên quan'}
                    {' · '}{operationStates[operation.status] ?? operation.status}
                    {' · '}Số lượng {operation.quantity}
                  </Text>
                ))}
              </View>
            )}

            <Text style={ui.caption}>
              {stateInfo.canUseNow
                ? 'Đủ điều kiện sử dụng ngay theo xác nhận của hệ thống.'
                : stateInfo.canReserve
                  ? 'Chưa đến thời hạn sử dụng trực tiếp; có thể kiểm tra đặt trước theo lịch phù hợp.'
                  : stateInfo.kind === 'expired'
                    ? 'Quyền lợi đã hết thời hạn sử dụng.'
                    : stateInfo.kind === 'exhausted'
                      ? 'Quyền lợi đã sử dụng hết định mức được cấp.'
                      : 'Cần kiểm tra thêm điều kiện sử dụng trước khi áp dụng.'}
            </Text>

            {row.blockers.length > 0 && (
              <View style={styles.blockerBox}>
                {row.blockers.map((blocker, index) => (
                  <Text key={blocker.code + index} style={styles.blockerText}>
                    {blocker.message}
                  </Text>
                ))}
              </View>
            )}
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  thumb: { width: 56, height: 56, borderRadius: 12, overflow: 'hidden', flexShrink: 0 },
  header: { flex: 1, gap: 4, alignItems: 'flex-start' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: brand.navy },
  quotaBox: {
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: spacing.sm,
  },
  inclusionText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: brand.navy },
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  metric: { minWidth: 78, gap: 2 },
  metricValue: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: brand.navy, fontVariant: ['tabular-nums'] },
  track: { height: 7, borderRadius: 4, backgroundColor: lightTheme.divider, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: brand.teal, borderRadius: 4 },
  subSection: { gap: 4 },
  subHeading: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: brand.navy },
  blockerBox: {
    backgroundColor: statusColors.warning.background,
    borderRadius: 12,
    padding: spacing.md,
    gap: 4,
  },
  blockerText: { fontSize: 13, lineHeight: 19, color: statusColors.warning.foreground },
});
