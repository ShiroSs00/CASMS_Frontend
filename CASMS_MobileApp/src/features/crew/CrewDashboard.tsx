import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { spacing } from '@/constants/ocevie';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { useCrewNavigation } from '@/hooks/use-crew-navigation';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePosRefresh } from '@/hooks/use-pos-refresh';

import { posTheme } from '../pos/pos-theme';
import {
  PosActionTile,
  PosColumns,
  PosEmptyState,
  PosMetricCard,
  PosPage,
  PosSectionHeader,
  PosStatusBadge,
  QueryState,
  posPane,
} from '../pos/pos-ui';
import { useAssignedTourGroups, useCrew } from './CrewLayout';
import { tourGroupSortPriority, tourGroupStatusMeta } from './crew-lifecycle';

export function CrewDashboard() {
  const crew = useCrew();
  const nav = useCrewNavigation(crew.scopeKey);
  const deviceTz = useDeviceTimeZone();
  const groupsQuery = useAssignedTourGroups();

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    const tasks: Promise<unknown>[] = [crew.refreshEmployee()];
    if (crew.capabilities.canReadTourGroups) tasks.push(groupsQuery.refetch());
    await Promise.allSettled(tasks);
  });

  const groups = useMemo(
    () =>
      groupsQuery.error || !groupsQuery.data
        ? []
        : [...groupsQuery.data].sort((a, b) => {
            const diff = tourGroupSortPriority(a.status) - tourGroupSortPriority(b.status);
            if (diff !== 0) return diff;
            return Date.parse(a.assemblyTime ?? a.plannedDepartureTime ?? '') - Date.parse(b.assemblyTime ?? b.plannedDepartureTime ?? '');
          }),
    [groupsQuery.data, groupsQuery.error],
  );

  const assemblingCount = useMemo(
    () => (!groupsQuery.error && groupsQuery.data ? groupsQuery.data.filter(g => g.status === 'ASSEMBLING').length : null),
    [groupsQuery.data, groupsQuery.error],
  );
  const departedCount = useMemo(
    () => (!groupsQuery.error && groupsQuery.data ? groupsQuery.data.filter(g => g.status === 'DEPARTED').length : null),
    [groupsQuery.data, groupsQuery.error],
  );
  const activeAttendanceGroups = useMemo(
    () => groups.filter(g => g.status === 'ASSEMBLING' || g.status === 'DEPARTED' || g.status === 'RETURNED').slice(0, 4),
    [groups],
  );

  const displayName = crew.employee.fullName?.trim() || crew.employee.username;

  return (
    <PosPage title="Công việc của bạn" standalone hideHeader wide refresh={onRefresh} refreshing={refreshing}>
      <View style={styles.heroCard}>
        <View style={styles.heroTop}>
          <OceVieBrand variant="horizontal" dark />
          <PosStatusBadge label="Tài khoản đang hoạt động" tone="completed" />
        </View>
        <View style={styles.heroCopy}>
          <Text style={styles.eyebrow}>OCEVIE CREW</Text>
          <Text accessibilityRole="header" style={styles.heroTitle}>
            {displayName}
          </Text>
          <Text style={styles.heroSubtitle}>
            Nhân viên trên tàu · Công việc được phân công
          </Text>
        </View>
      </View>

      <PosColumns>
        <View style={posPane}>
          {crew.capabilities.canReadTourGroups && (
            <View style={styles.section}>
              <PosSectionHeader title="Đoàn tour được phân công" />
              <View style={styles.metricsGrid}>
                <PosMetricCard
                  icon="explore"
                  label="Đoàn được giao"
                  value={!groupsQuery.error && groupsQuery.data ? groupsQuery.data.length : null}
                  hint="Phụ trách hướng dẫn"
                  tone="active"
                  loading={groupsQuery.isPending && !groupsQuery.error}
                  error={!!groupsQuery.error}
                  onPress={() => { nav.navigate('/crew/tours'); }}
                />
                <PosMetricCard
                  icon="notifications"
                  label="Đang tập trung"
                  value={assemblingCount}
                  hint="Cần điểm danh đi"
                  tone="waiting"
                  loading={groupsQuery.isPending && !groupsQuery.error}
                  error={!!groupsQuery.error}
                  onPress={() => { nav.navigate('/crew/tours'); }}
                />
                <PosMetricCard
                  icon="sailing"
                  label="Đã khởi hành"
                  value={departedCount}
                  hint="Đang thực hiện tour"
                  tone="completed"
                  loading={groupsQuery.isPending && !groupsQuery.error}
                  error={!!groupsQuery.error}
                  onPress={() => { nav.navigate('/crew/tours'); }}
                />
              </View>
            </View>
          )}

          <View style={styles.section}>
            <PosSectionHeader title="Không gian tác nghiệp" />
            <View style={styles.actionStack}>
              {crew.capabilities.canReadTourGroups && (
                <PosActionTile
                  icon="explore"
                  title="Đoàn tour được phân công"
                  subtitle={
                    crew.capabilities.canRecordTourAttendance
                      ? 'Xem lịch tập trung và điểm danh hành khách khởi hành / quay về'
                      : 'Theo dõi danh sách đoàn tour bạn đang phụ trách'
                  }
                  badge={assemblingCount && assemblingCount > 0 ? `${assemblingCount} tập trung` : undefined}
                  onPress={() => { nav.navigate('/crew/tours'); }}
                />
              )}
              {crew.capabilities.canOpenPos && (
                <PosActionTile
                  icon="room_service"
                  title="Điểm phục vụ POS"
                  subtitle="Mở phiên thiết bị POS để xử lý yêu cầu dịch vụ, hoạt động hoặc giao dịch tại quầy"
                  onPress={() => { nav.navigate('/staff-pos'); }}
                />
              )}
              <PosActionTile
                icon="person"
                title="Tài khoản nhân viên"
                subtitle="Xem trạng thái tài khoản, chuyển điểm phục vụ hoặc đăng xuất"
                onPress={() => { nav.navigate('/crew/account'); }}
              />
            </View>
          </View>
        </View>

        <View style={posPane}>
          {crew.capabilities.canReadTourGroups && (
            <View style={styles.section}>
              <PosSectionHeader
                title="Đoàn cần theo dõi & điểm danh"
                actionLabel="Tất cả đoàn"
                onAction={() => { nav.navigate('/crew/tours'); }}
              />
              <QueryState query={groupsQuery} />
              {!groupsQuery.isPending && !groupsQuery.error && groups.length === 0 && (
                <PosEmptyState
                  icon="explore"
                  title="Chưa có đoàn tour được phân công"
                  description="Khi bạn được phân công hướng dẫn đoàn tham quan, thông tin tập trung và danh sách điểm danh sẽ hiển thị tại đây."
                />
              )}
              {activeAttendanceGroups.length > 0 && (
                <View style={styles.listCard}>
                  {activeAttendanceGroups.map((group, idx) => {
                    const meta = tourGroupStatusMeta[group.status];
                    return (
                      <Pressable
                        key={group.tourGroupId}
                        accessibilityRole="button"
                        onPress={() => {
                          nav.navigate({
                            pathname: '/crew/tours/[groupId]',
                            params: { groupId: group.tourGroupId },
                          });
                        }}
                        android_ripple={{ color: posTheme.brand.tealSoft }}
                        style={({ pressed }) => [
                          styles.groupRow,
                          idx < activeAttendanceGroups.length - 1 && styles.rowDivider,
                          pressed && styles.rowPressed,
                        ]}>
                        <View style={styles.groupTop}>
                          <Text style={styles.groupTitle} numberOfLines={2}>
                            {group.excursionName ?? `Đoàn ${group.groupCode}`}
                          </Text>
                          <PosStatusBadge label={meta.label} tone={meta.tone} />
                        </View>
                        <Text style={styles.groupMeta}>
                          Mã đoàn: {group.groupCode} · {group.assignedPassengers} hành khách
                        </Text>
                        {!!group.meetingPoint && (
                          <Text style={styles.groupSub} numberOfLines={1}>
                            Điểm tập trung: {group.meetingPoint}
                          </Text>
                        )}
                        {!!group.assemblyTime && (
                          <Text style={styles.groupSub}>
                            Tập trung: {formatDeviceDateTime(group.assemblyTime, deviceTz)}
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          )}
        </View>
      </PosColumns>
    </PosPage>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    backgroundColor: posTheme.surface.headerDark,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.headerBorder,
    padding: spacing.lg,
    gap: spacing.md,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  heroCopy: { gap: 4 },
  eyebrow: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 1.1,
    color: posTheme.brand.gold,
  },
  heroTitle: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: posTheme.text.onDark },
  heroSubtitle: { fontSize: 13, lineHeight: 19, color: posTheme.text.onDarkMuted },
  section: { gap: spacing.sm },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  actionStack: { gap: spacing.sm },
  listCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    overflow: 'hidden',
  },
  groupRow: { paddingHorizontal: spacing.md, paddingVertical: 14, gap: 4 },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: posTheme.surface.divider },
  rowPressed: { backgroundColor: posTheme.surface.pressed },
  groupTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  groupTitle: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '700', color: posTheme.text.primary },
  groupMeta: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: posTheme.brand.tealDark },
  groupSub: { fontSize: 12, lineHeight: 17, color: posTheme.text.secondary },
});
