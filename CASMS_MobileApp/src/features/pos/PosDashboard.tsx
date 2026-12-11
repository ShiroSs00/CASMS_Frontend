import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { spacing } from '@/constants/ocevie';
import { formatDeviceTime, formatDeviceTimeRange } from '@/features/itinerary/api-format';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePosNavigation } from '@/hooks/use-pos-navigation';
import { usePosRefresh } from '@/hooks/use-pos-refresh';

import { usePos, usePosActivities, usePosRequests } from './PosLayout';
import { derivePosSessionHealth, PosSessionStatus } from './PosSessionStatus';
import { passengerReference, passengersFromRequests, workspaceRoleLabel } from './pos-access';
import { readAreaLabel, readCruiseLabel, readShipLabel, type PosRequest } from './pos-api';
import { posTheme, type PosStatusTone } from './pos-theme';
import {
  Notice,
  PosActionTile,
  PosColumns,
  PosEmptyState,
  PosHeader,
  PosMetricCard,
  PosPage,
  PosSectionHeader,
  PosStatusBadge,
  QueryState,
  posError,
  posPane,
  usePosConfirmation,
} from './pos-ui';

const requestStatusMeta: Record<PosRequest['status'], { label: string; tone: PosStatusTone }> = {
  REQUESTED: { label: 'Chờ tiếp nhận', tone: 'waiting' },
  ACCEPTED: { label: 'Đã tiếp nhận', tone: 'active' },
  IN_PROGRESS: { label: 'Đang phục vụ', tone: 'active' },
  COMPLETED: { label: 'Hoàn tất', tone: 'completed' },
  REJECTED: { label: 'Đã từ chối', tone: 'error' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

const activityStatusMeta: Record<string, { label: string; tone: PosStatusTone }> = {
  PLANNED: { label: 'Chưa mở', tone: 'neutral' },
  OPEN: { label: 'Đang mở', tone: 'active' },
  FULL: { label: 'Đã đủ chỗ', tone: 'waiting' },
  IN_PROGRESS: { label: 'Đang diễn ra', tone: 'completed' },
  COMPLETED: { label: 'Hoàn tất', tone: 'neutral' },
  CANCELLED: { label: 'Đã hủy', tone: 'error' },
};

function requestPriority(row: PosRequest, owner: string): number {
  const isOwn = row.assignedUserId === owner;
  if (isOwn && row.status === 'IN_PROGRESS') return 0;
  if (isOwn && row.status === 'ACCEPTED') return 1;
  if (isOwn && row.status === 'REQUESTED') return 2;
  if (row.status === 'REQUESTED' && !row.assignedUserId) return 3;
  if (row.status === 'IN_PROGRESS' || row.status === 'ACCEPTED') return 4;
  return 5;
}

export function PosDashboard() {
  const pos = usePos();
  const nav = usePosNavigation(pos.scopeKey);
  const deviceTz = useDeviceTimeZone();
  const { scope, capabilities } = pos;
  const { shipId, areaId } = scope.terminal;

  const cruise = useQuery({
    queryKey: [...pos.key, 'cruise-label'],
    queryFn: ({ signal }) => readCruiseLabel(scope.cruiseId, signal),
    enabled: pos.employeePermissions.includes('CRUISE_READ'),
    retry: false,
  });
  const cruiseLabel =
    !cruise.error &&
    cruise.data?.cruiseId.toLowerCase() === scope.cruiseId.toLowerCase() &&
    cruise.data.shipId?.toLowerCase() === shipId.toLowerCase()
      ? cruise.data
      : undefined;

  const ship = useQuery({
    queryKey: [...pos.key, 'ship-label'],
    queryFn: ({ signal }) => readShipLabel(shipId, signal),
    enabled: !cruiseLabel?.shipName && pos.employeePermissions.includes('SHIP_READ'),
    retry: false,
  });
  const shipLabel =
    !ship.error && ship.data?.shipId.toLowerCase() === shipId.toLowerCase() ? ship.data.shipName : undefined;

  const area = useQuery({
    queryKey: [...pos.key, 'area-label'],
    queryFn: ({ signal }) => readAreaLabel(shipId, areaId, signal),
    enabled: pos.employeePermissions.includes('SHIP_READ'),
    retry: false,
  });

  const requests = usePosRequests(pos, capabilities.canReadRequests);
  const activities = usePosActivities();
  const confirm = usePosConfirmation(() => {}, true, false);

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    const tasks: Promise<unknown>[] = [pos.refreshSession()];
    if (capabilities.canReadRequests) tasks.push(requests.refetch());
    if (capabilities.canReadActivities) tasks.push(activities.refetch());
    if (pos.employeePermissions.includes('CRUISE_READ')) tasks.push(cruise.refetch());
    if (pos.employeePermissions.includes('SHIP_READ')) {
      tasks.push(area.refetch());
      if (!cruiseLabel?.shipName) tasks.push(ship.refetch());
    }
    await Promise.allSettled(tasks);
  });

  const health = derivePosSessionHealth({
    verified: pos.verified,
    isFetching: pos.isVerifying,
    sessionError: pos.sessionError,
    expiresAt: pos.expiresAt,
  });

  const serviceNameById = useMemo(
    () => new Map(scope.services.map(item => [item.serviceId, item.name])),
    [scope.services],
  );

  const requestRows = useMemo(
    () => (requests.error ? [] : (requests.data ?? [])),
    [requests.data, requests.error],
  );

  const passengerOptions = useMemo(
    () => passengersFromRequests(scope.services, requestRows),
    [requestRows, scope.services],
  );

  const pendingCount = useMemo(
    () => (!requests.error && requests.data ? requests.data.filter(row => row.status === 'REQUESTED').length : null),
    [requests.data, requests.error],
  );

  const inProgressCount = useMemo(
    () =>
      !requests.error && requests.data
        ? requests.data.filter(row => row.status === 'ACCEPTED' || row.status === 'IN_PROGRESS').length
        : null,
    [requests.data, requests.error],
  );

  const previewRequests = useMemo(() => {
    const actionable = requestRows.filter(
      row => row.status === 'REQUESTED' || row.status === 'ACCEPTED' || row.status === 'IN_PROGRESS',
    );
    return [...actionable]
      .sort((a, b) => {
        const diff = requestPriority(a, pos.owner) - requestPriority(b, pos.owner);
        if (diff !== 0) return diff;
        return Date.parse(a.requestTime) - Date.parse(b.requestTime);
      })
      .slice(0, 4);
  }, [pos.owner, requestRows]);

  const activityRows = useMemo(
    () => (activities.error ? [] : (activities.data ?? [])),
    [activities.data, activities.error],
  );

  const previewActivities = useMemo(() => activityRows.slice(0, 3), [activityRows]);

  function requestEnd(signOut: boolean) {
    confirm.open({
      title: signOut ? 'Đăng xuất khỏi ứng dụng' : 'Kết thúc phiên POS',
      description: signOut
        ? 'Phiên POS sẽ được đóng theo khả năng kết nối và tài khoản nhân viên sẽ đăng xuất. Giao dịch đang chờ đối soát (nếu có) vẫn được giữ nguyên.'
        : 'Bạn sẽ cần xác thực lại thiết bị khi mở phiên mới. Giao dịch đang chờ đối soát (nếu có) vẫn được giữ nguyên.',
      run: () => pos.end(signOut),
    });
  }

  const canUseCardScanner = capabilities.canIssuePassengerCard || capabilities.canLookupPassengerCard;

  return (
    <PosPage title="Tổng quan" standalone hideHeader wide refresh={onRefresh} refreshing={refreshing}>
      <PosHeader
        eyebrow="OCEVIE POS"
        title={scope.terminal.name}
        subtitle={`${pos.username} · ${workspaceRoleLabel(pos.employeeRoles)} · ${scope.terminal.code}`}
        right={<PosSessionStatus health={health} compact onDark />}
      />

      {!!pos.sessionError && (
        <Notice tone="error" retry={onRefresh}>
          {posError(pos.sessionError)}
        </Notice>
      )}

      <PosColumns>
        <View style={posPane}>
          {/* Session context summary */}
          <View style={styles.summaryCard}>
            <PosSectionHeader
              title="Điểm phục vụ hiện tại"
              actionLabel="Phiên làm việc"
              onAction={() => { nav.navigate('/staff-pos/session'); }}
            />
            <View style={styles.summaryList}>
              <View style={styles.summaryRow}>
                <MaterialIcon name="directions_boat" size={18} color={posTheme.brand.teal} />
                <Text style={styles.summaryLabel}>Tàu</Text>
                <Text style={styles.summaryValue} numberOfLines={1}>
                  {cruiseLabel?.shipName ?? shipLabel ?? 'Đang cập nhật'}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <MaterialIcon name="explore" size={18} color={posTheme.brand.teal} />
                <Text style={styles.summaryLabel}>Khu vực</Text>
                <Text style={styles.summaryValue} numberOfLines={1}>
                  {!area.error && area.data ? area.data : 'Đang cập nhật'}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <MaterialIcon name="sailing" size={18} color={posTheme.brand.teal} />
                <Text style={styles.summaryLabel}>Chuyến</Text>
                <Text style={styles.summaryValue} numberOfLines={2}>
                  {cruiseLabel?.cruiseName ?? 'Đang cập nhật'}
                </Text>
              </View>
            </View>
          </View>

          {/* Real operational metrics */}
          {(capabilities.canReadRequests || capabilities.canReadActivities) && (
            <View style={styles.section}>
              <PosSectionHeader title="Tổng quan vận hành" />
              <View style={styles.metricsGrid}>
                {capabilities.canReadRequests && (
                  <>
                    <PosMetricCard
                      icon="notifications"
                      label="Chờ tiếp nhận"
                      value={pendingCount}
                      hint="Trong điểm phục vụ"
                      tone="waiting"
                      loading={requests.isPending && !requests.error}
                      error={!!requests.error}
                      onPress={() => { nav.navigate('/staff-pos/requests'); }}
                    />
                    <PosMetricCard
                      icon="assignment_ind"
                      label="Đang phục vụ"
                      value={inProgressCount}
                      hint="Đã nhận / đang làm"
                      tone="active"
                      loading={requests.isPending && !requests.error}
                      error={!!requests.error}
                      onPress={() => { nav.navigate('/staff-pos/requests'); }}
                    />
                  </>
                )}
                {capabilities.canReadActivities && (
                  <PosMetricCard
                    icon="explore"
                    label="Hoạt động"
                    value={!activities.error && activities.data ? activities.data.length : null}
                    hint="Thuộc điểm phục vụ"
                    tone="completed"
                    loading={activities.isPending && !activities.error}
                    error={!!activities.error}
                    onPress={() => { nav.navigate('/staff-pos/activities'); }}
                  />
                )}
              </View>
            </View>
          )}

          {/* Quick operational actions — strictly capability-gated */}
          {capabilities.hasAnyOperationalTask ? (
            <View style={styles.section}>
              <PosSectionHeader title="Thao tác nhanh" />
              <View style={styles.actionStack}>
                {capabilities.canReadRequests && (
                  <PosActionTile
                    icon="assignment_ind"
                    title="Yêu cầu phục vụ"
                    subtitle={
                      capabilities.canExecuteRequests
                        ? 'Tiếp nhận và thực hiện yêu cầu từ hành khách'
                        : 'Theo dõi danh sách yêu cầu tại điểm phục vụ'
                    }
                    badge={pendingCount && pendingCount > 0 ? `${pendingCount} chờ` : undefined}
                    onPress={() => { nav.navigate('/staff-pos/requests'); }}
                  />
                )}
                {(capabilities.canReadServices || capabilities.canReadMenu) && (
                  <PosActionTile
                    icon="room_service"
                    title={capabilities.canReadMenu ? 'Dịch vụ & thực đơn' : 'Danh mục dịch vụ'}
                    subtitle="Xem dịch vụ, thực đơn sản phẩm và đơn giá đã duyệt tại khu vực"
                    onPress={() => { nav.navigate('/staff-pos/services'); }}
                  />
                )}
                {capabilities.canSellAny && (
                  <PosActionTile
                    icon="account_balance_wallet"
                    title="Ghi nhận sử dụng & bán hàng"
                    subtitle="Kiểm tra hạn mức hành khách và ghi nhận dịch vụ hoặc sản phẩm"
                    onPress={() => { nav.navigate('/staff-pos/usage'); }}
                  />
                )}
                {capabilities.canReadActivities && (
                  <PosActionTile
                    icon="explore"
                    title="Hoạt động trên tàu"
                    subtitle={
                      capabilities.canRecordAttendance
                        ? 'Danh sách hoạt động và điểm danh hành khách'
                        : 'Xem hoạt động khả dụng tại điểm phục vụ'
                    }
                    onPress={() => { nav.navigate('/staff-pos/activities'); }}
                  />
                )}
                {canUseCardScanner && (
                  <PosActionTile
                    icon="qr_code_2"
                    title="Quét mã nhận thẻ & đọc thẻ"
                    subtitle="Quét QR cấp thẻ hành khách hoặc đọc thẻ NFC tra cứu"
                    onPress={() => { nav.navigate('/staff-pos/scanner'); }}
                  />
                )}
              </View>
            </View>
          ) : (
            <PosEmptyState
              icon="explore"
              title="Chưa có tác vụ trong điểm phục vụ này"
              description="Thiết bị và chuyến hiện tại chưa có dịch vụ hoặc hoạt động được phân quyền cho bạn."
            />
          )}
        </View>

        <View style={posPane}>
          {/* Work Queue Preview */}
          {capabilities.canReadRequests && (
            <View style={styles.section}>
              <PosSectionHeader
                title="Hàng đợi cần chú ý"
                actionLabel="Tất cả yêu cầu"
                onAction={() => { nav.navigate('/staff-pos/requests'); }}
              />
              <QueryState query={requests} />
              {!requests.isPending && !requests.error && previewRequests.length === 0 && (
                <PosEmptyState
                  icon="check_circle"
                  title="Không có yêu cầu chờ xử lý"
                  description="Các yêu cầu phục vụ mới trong điểm POS này sẽ hiển thị ngay tại đây."
                />
              )}
              {previewRequests.length > 0 && (
                <View style={styles.listCard}>
                  {previewRequests.map((row, idx) => {
                    const meta = requestStatusMeta[row.status];
                    const serviceName = serviceNameById.get(row.serviceId) ?? 'Dịch vụ tại điểm phục vụ';
                    const isMine = row.assignedUserId === pos.owner;
                    const guestHint = row.bookingPassengerId
                      ? passengerReference(row.bookingPassengerId, passengerOptions)
                      : null;

                    return (
                      <Pressable
                        key={row.id}
                        accessibilityRole="button"
                        onPress={() => { nav.navigate('/staff-pos/requests'); }}
                        android_ripple={{ color: posTheme.brand.tealSoft }}
                        style={({ pressed }) => [
                          styles.queueRow,
                          idx < previewRequests.length - 1 && styles.rowDivider,
                          pressed && styles.rowPressed,
                        ]}>
                        <View style={styles.queueTop}>
                          <Text style={styles.queueTitle} numberOfLines={2}>
                            {serviceName}
                          </Text>
                          <PosStatusBadge label={meta.label} tone={meta.tone} />
                        </View>
                        <Text style={styles.queueMeta}>
                          Số lượng: {row.quantity} · {formatDeviceTime(row.requestTime, deviceTz)}
                          {isMine ? ' · Giao cho bạn' : ''}
                        </Text>
                        {!!guestHint && (
                          <Text style={styles.queueSub} numberOfLines={1}>
                            {guestHint}
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {/* Activities in current terminal scope */}
          {capabilities.canReadActivities && (
            <View style={styles.section}>
              <PosSectionHeader
                title="Hoạt động tại điểm phục vụ"
                actionLabel="Xem tất cả"
                onAction={() => { nav.navigate('/staff-pos/activities'); }}
              />
              <QueryState
                query={activities}
                empty={
                  !activities.isPending && !activities.error && activityRows.length === 0
                    ? 'Chưa có hoạt động nào trong điểm phục vụ này.'
                    : undefined
                }
              />
              {previewActivities.length > 0 && (
                <View style={styles.listCard}>
                  {previewActivities.map((entry, idx) => {
                    const meta = activityStatusMeta[entry.activity.status] ?? {
                      label: entry.activity.status,
                      tone: 'neutral' as PosStatusTone,
                    };
                    return (
                      <Pressable
                        key={entry.activity.id}
                        accessibilityRole="button"
                        onPress={() => { nav.navigate('/staff-pos/activities'); }}
                        android_ripple={{ color: posTheme.brand.tealSoft }}
                        style={({ pressed }) => [
                          styles.queueRow,
                          idx < previewActivities.length - 1 && styles.rowDivider,
                          pressed && styles.rowPressed,
                        ]}>
                        <View style={styles.queueTop}>
                          <Text style={styles.queueTitle} numberOfLines={2}>
                            {entry.activity.name}
                          </Text>
                          <PosStatusBadge label={meta.label} tone={meta.tone} />
                        </View>
                        <Text style={styles.queueMeta}>
                          {formatDeviceTimeRange(entry.activity.startTime, entry.activity.endTime, deviceTz)}
                        </Text>
                        {!!entry.activity.location && (
                          <Text style={styles.queueSub} numberOfLines={1}>
                            {entry.activity.location}
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {/* Session footer controls */}
          <View style={styles.sessionFooter}>
            <PassengerButton
              label="Kết thúc phiên"
              variant="secondary"
              disabled={confirm.pending}
              onPress={() => requestEnd(false)}
            />
            <PassengerButton
              label="Đăng xuất"
              variant="text"
              disabled={confirm.pending}
              onPress={() => requestEnd(true)}
            />
          </View>
        </View>
      </PosColumns>

      {confirm.ui}
    </PosPage>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  summaryCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  summaryList: { gap: 8 },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryLabel: {
    width: 68,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: posTheme.text.muted,
  },
  summaryValue: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: posTheme.text.primary,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  actionStack: { gap: spacing.sm },
  listCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    overflow: 'hidden',
  },
  queueRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    gap: 4,
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: posTheme.surface.divider,
  },
  rowPressed: {
    backgroundColor: posTheme.surface.pressed,
  },
  queueTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  queueTitle: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: posTheme.text.primary,
  },
  queueMeta: {
    fontSize: 13,
    lineHeight: 18,
    color: posTheme.text.secondary,
  },
  queueSub: {
    fontSize: 12,
    lineHeight: 16,
    color: posTheme.text.muted,
  },
  sessionFooter: {
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
});
