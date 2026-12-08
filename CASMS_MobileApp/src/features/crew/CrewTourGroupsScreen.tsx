import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { controls, spacing } from '@/constants/ocevie';
import { resolveExcursionMedia } from '@/constants/passenger-media';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { useCrewNavigation } from '@/hooks/use-crew-navigation';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePosRefresh } from '@/hooks/use-pos-refresh';
import { hapticSelection } from '@/lib/haptics';

import { posTheme } from '../pos/pos-theme';
import {
  PosEmptyState,
  PosHeader,
  PosPage,
  PosSearchField,
  PosStatusBadge,
  QueryState,
} from '../pos/pos-ui';
import { useAssignedTourGroups, useCrew } from './CrewLayout';
import type { TourGroupStatus } from './crew-contracts';
import { tourGroupSortPriority, tourGroupStatusMeta } from './crew-lifecycle';

type GroupFilter = 'ALL' | TourGroupStatus;

const FILTERS: readonly { key: GroupFilter; label: string }[] = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'ASSEMBLING', label: 'Đang tập trung' },
  { key: 'DEPARTED', label: 'Đã khởi hành' },
  { key: 'PLANNED', label: 'Đang chuẩn bị' },
  { key: 'RETURNED', label: 'Đã quay về' },
  { key: 'CANCELLED', label: 'Đã hủy' },
];

export function CrewTourGroupsScreen() {
  const crew = useCrew();
  const nav = useCrewNavigation(crew.scopeKey);
  const deviceTz = useDeviceTimeZone();
  const groupsQuery = useAssignedTourGroups();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<GroupFilter>('ALL');

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    const tasks: Promise<unknown>[] = [crew.refreshEmployee()];
    if (crew.capabilities.canReadTourGroups) tasks.push(groupsQuery.refetch());
    await Promise.allSettled(tasks);
  });

  const sorted = useMemo(() => {
    if (groupsQuery.error || !groupsQuery.data) return [];
    return [...groupsQuery.data].sort((a, b) => {
      const diff = tourGroupSortPriority(a.status) - tourGroupSortPriority(b.status);
      if (diff !== 0) return diff;
      const aTime = Date.parse(a.assemblyTime ?? a.plannedDepartureTime ?? '');
      const bTime = Date.parse(b.assemblyTime ?? b.plannedDepartureTime ?? '');
      return (Number.isFinite(aTime) ? aTime : 0) - (Number.isFinite(bTime) ? bTime : 0);
    });
  }, [groupsQuery.data, groupsQuery.error]);

  const counts = useMemo(() => {
    const map: Record<GroupFilter, number> = {
      ALL: sorted.length,
      ASSEMBLING: 0,
      DEPARTED: 0,
      PLANNED: 0,
      RETURNED: 0,
      CANCELLED: 0,
    };
    for (const item of sorted) {
      map[item.status] += 1;
    }
    return map;
  }, [sorted]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sorted.filter(item => {
      if (filter !== 'ALL' && item.status !== filter) return false;
      if (!term) return true;
      const haystack = [item.groupCode, item.excursionName, item.meetingPoint]
        .filter((v): v is string => Boolean(v))
        .join(' ')
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [filter, search, sorted]);

  if (!crew.capabilities.canReadTourGroups) {
    return (
      <PosPage title="Đoàn tour được phân công" hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Đoàn tour được phân công" />
        <PosEmptyState
          icon="lock"
          title="Chưa được cấp quyền xem đoàn tour"
          description="Tài khoản hiện tại chưa có quyền xem danh sách đoàn tour tham quan bờ."
        />
      </PosPage>
    );
  }

  return (
    <PosPage
      title="Đoàn tour được phân công"
      hideHeader
      refreshing={refreshing}
      refresh={onRefresh}>
      <PosHeader
        eyebrow="OCEVIE CREW"
        title="Đoàn tour được phân công"
        subtitle="Chỉ hiển thị các đoàn tour được giao cho bạn phụ trách."
      />

      <PosSearchField
        label="Tìm đoàn tour"
        value={search}
        onChangeText={setSearch}
        placeholder="Tìm theo tên đoàn, tên tour hoặc điểm tập trung…"
      />

      <View style={styles.filterRow}>
        {FILTERS.map(item => {
          const active = filter === item.key;
          const count = counts[item.key];
          if (item.key !== 'ALL' && count === 0 && !active) return null;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                if (!active) hapticSelection();
                setFilter(item.key);
              }}
              style={({ pressed }) => [
                styles.chip,
                active && styles.chipActive,
                pressed && { opacity: 0.8 },
              ]}>
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {item.label} ({count})
              </Text>
            </Pressable>
          );
        })}
      </View>

      <QueryState query={groupsQuery} />

      {!groupsQuery.isPending && !groupsQuery.error && sorted.length === 0 ? (
        <PosEmptyState
          icon="explore"
          title="Chưa có đoàn tour được phân công"
          description="Khi quản lý phân công bạn hướng dẫn đoàn tham quan bờ, đoàn tour sẽ xuất hiện tại đây."
        />
      ) : null}

      {!groupsQuery.isPending && !groupsQuery.error && sorted.length > 0 && filtered.length === 0 ? (
        <PosEmptyState
          icon="search"
          title="Không có đoàn tour phù hợp"
          description="Thử xóa từ khóa tìm kiếm hoặc chọn bộ lọc khác."
          actionLabel="Xem tất cả đoàn"
          onAction={() => {
            setSearch('');
            setFilter('ALL');
          }}
        />
      ) : null}

      {!groupsQuery.isPending && !groupsQuery.error && filtered.length > 0 ? (
        <View style={styles.list}>
          {filtered.map(group => {
            const meta = tourGroupStatusMeta[group.status];
            const media = resolveExcursionMedia({
              id: group.shoreExcursionId,
              name: group.excursionName ?? group.groupCode,
            });
            const timeLine = group.assemblyTime
              ? `Tập trung: ${formatDeviceDateTime(group.assemblyTime, deviceTz)}`
              : group.plannedDepartureTime
                ? `Khởi hành dự kiến: ${formatDeviceDateTime(group.plannedDepartureTime, deviceTz)}`
                : 'Chưa cập nhật giờ tập trung';
            const returnLine = group.plannedReturnTime
              ? `Dự kiến quay về: ${formatDeviceDateTime(group.plannedReturnTime, deviceTz)}`
              : null;

            return (
              <Pressable
                key={group.tourGroupId}
                accessibilityRole="button"
                accessibilityLabel={`Mở chi tiết đoàn ${group.groupCode}`}
                onPress={() =>
                  nav.navigate({
                    pathname: '/crew/tours/[groupId]',
                    params: { groupId: group.tourGroupId },
                  })
                }
                android_ripple={{ color: posTheme.brand.tealSoft }}
                style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}>
                <Image
                  source={media.asset}
                  style={styles.thumb}
                  contentFit="cover"
                  accessibilityLabel={media.alt}
                />
                <View style={styles.cardBody}>
                  <View style={styles.cardTop}>
                    <Text style={styles.cardTitle} numberOfLines={2}>
                      {group.groupCode}
                    </Text>
                    <PosStatusBadge label={meta.label} tone={meta.tone} />
                  </View>
                  {group.excursionName ? (
                    <Text style={styles.excursionName} numberOfLines={2}>
                      {group.excursionName}
                    </Text>
                  ) : null}
                  <Text style={styles.metaLine}>{timeLine}</Text>
                  {returnLine ? <Text style={styles.metaLine}>{returnLine}</Text> : null}
                  <View style={styles.cardFooter}>
                    <Text style={styles.meetingText} numberOfLines={1}>
                      {group.meetingPoint ? `Điểm tập trung: ${group.meetingPoint}` : 'Điểm tập trung: Chưa cập nhật'}
                    </Text>
                    <View style={styles.openCue}>
                      <Text style={styles.openCueText}>
                        {group.status === 'ASSEMBLING' || group.status === 'DEPARTED'
                          ? 'Điểm danh'
                          : 'Chi tiết'}
                      </Text>
                      <MaterialIcon name="chevron_right" size={18} color={posTheme.brand.tealDark} />
                    </View>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </PosPage>
  );
}

const styles = StyleSheet.create({
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    minHeight: controls.touch,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    backgroundColor: posTheme.surface.card,
    justifyContent: 'center',
  },
  chipActive: {
    borderColor: posTheme.brand.teal,
    backgroundColor: posTheme.brand.tealSoft,
  },
  chipText: { fontSize: 13, fontWeight: '600', color: posTheme.text.secondary },
  chipTextActive: { color: posTheme.brand.tealDark, fontWeight: '700' },
  list: { gap: spacing.sm },
  card: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    overflow: 'hidden',
  },
  thumb: {
    width: '100%',
    height: 112,
    backgroundColor: posTheme.surface.cardMuted,
  },
  cardBody: { padding: spacing.md, gap: 6 },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  cardTitle: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '800', color: posTheme.text.primary },
  excursionName: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: posTheme.brand.tealDark },
  metaLine: { fontSize: 13, lineHeight: 18, color: posTheme.text.secondary },
  cardFooter: {
    marginTop: 4,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: posTheme.surface.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  meetingText: { flex: 1, fontSize: 12.5, color: posTheme.text.muted },
  openCue: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  openCueText: { fontSize: 13, fontWeight: '700', color: posTheme.brand.tealDark },
});
