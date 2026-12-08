import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { controls, spacing } from '@/constants/ocevie';
import { resolveActivityMedia } from '@/constants/passenger-media';
import { formatDeviceTimeRange } from '@/features/itinerary/api-format';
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
import { useAssignedActivities, useCrew } from './CrewLayout';
import type { CrewActivityStatus } from './crew-contracts';
import { crewActivitySortPriority, crewActivityStatusMeta } from './crew-lifecycle';

type ActivityFilter = 'ALL' | CrewActivityStatus;

const FILTERS: readonly { key: ActivityFilter; label: string }[] = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'IN_PROGRESS', label: 'Đang diễn ra' },
  { key: 'OPEN', label: 'Đang mở đăng ký' },
  { key: 'FULL', label: 'Đã đủ chỗ' },
  { key: 'PLANNED', label: 'Đang chuẩn bị' },
  { key: 'COMPLETED', label: 'Hoàn tất' },
  { key: 'CANCELLED', label: 'Đã hủy' },
];

export function CrewActivitiesScreen() {
  const crew = useCrew();
  const nav = useCrewNavigation(crew.scopeKey);
  const deviceTz = useDeviceTimeZone();
  const activitiesQuery = useAssignedActivities();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ActivityFilter>('ALL');

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    const tasks: Promise<unknown>[] = [crew.refreshEmployee()];
    if (crew.capabilities.canReadActivities) tasks.push(activitiesQuery.refetch());
    await Promise.allSettled(tasks);
  });

  const sorted = useMemo(() => {
    if (activitiesQuery.error || !activitiesQuery.data) return [];
    return [...activitiesQuery.data].sort((a, b) => {
      const diff = crewActivitySortPriority(a.status) - crewActivitySortPriority(b.status);
      if (diff !== 0) return diff;
      const aTime = Date.parse(a.startTime ?? '');
      const bTime = Date.parse(b.startTime ?? '');
      return (Number.isFinite(aTime) ? aTime : 0) - (Number.isFinite(bTime) ? bTime : 0);
    });
  }, [activitiesQuery.data, activitiesQuery.error]);

  const counts = useMemo(() => {
    const map: Record<ActivityFilter, number> = {
      ALL: sorted.length,
      IN_PROGRESS: 0,
      OPEN: 0,
      FULL: 0,
      PLANNED: 0,
      COMPLETED: 0,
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
      const haystack = [item.name, item.code, item.location, item.meetingPoint, item.deckName]
        .filter((v): v is string => Boolean(v))
        .join(' ')
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [filter, search, sorted]);

  if (!crew.capabilities.canReadActivities) {
    return (
      <PosPage title="Hoạt động được phân công" hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Hoạt động được phân công" />
        <PosEmptyState
          icon="lock"
          title="Chưa được cấp quyền xem hoạt động"
          description="Tài khoản hiện tại chưa có quyền xem danh sách hoạt động trên tàu được phân công."
        />
      </PosPage>
    );
  }

  return (
    <PosPage
      title="Hoạt động được phân công"
      hideHeader
      refreshing={refreshing}
      refresh={onRefresh}>
      <PosHeader
        eyebrow="OCEVIE CREW"
        title="Hoạt động được phân công"
        subtitle="Theo dõi hoạt động trên tàu thuộc phạm vi phân công và điểm danh hành khách."
      />

      <PosSearchField
        label="Tìm hoạt động"
        value={search}
        onChangeText={setSearch}
        placeholder="Tìm theo tên hoạt động, mã hoặc địa điểm…"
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

      <QueryState query={activitiesQuery} />

      {!activitiesQuery.isPending && !activitiesQuery.error && sorted.length === 0 ? (
        <PosEmptyState
          icon="explore"
          title="Chưa có hoạt động được phân công"
          description="Khi quản lý phân công bạn phụ trách hoạt động trên tàu, danh sách sẽ hiển thị tại đây."
        />
      ) : null}

      {!activitiesQuery.isPending && !activitiesQuery.error && sorted.length > 0 && filtered.length === 0 ? (
        <PosEmptyState
          icon="search"
          title="Không có hoạt động phù hợp"
          description="Thử xóa từ khóa hoặc chuyển sang bộ lọc trạng thái khác."
          actionLabel="Xem tất cả hoạt động"
          onAction={() => {
            setSearch('');
            setFilter('ALL');
          }}
        />
      ) : null}

      {!activitiesQuery.isPending && !activitiesQuery.error && filtered.length > 0 ? (
        <View style={styles.list}>
          {filtered.map(activity => {
            const meta = crewActivityStatusMeta[activity.status];
            const media = resolveActivityMedia({
              id: activity.id,
              code: activity.code,
              name: activity.name,
            });
            const place =
              activity.location ??
              (activity.deckName ? `Boong ${activity.deckName}` : null) ??
              activity.meetingPoint ??
              'Chưa cập nhật địa điểm';

            return (
              <Pressable
                key={activity.id}
                accessibilityRole="button"
                accessibilityLabel={`Mở chi tiết hoạt động ${activity.name}`}
                onPress={() =>
                  nav.navigate({
                    pathname: '/crew/activities/[activityId]',
                    params: { activityId: activity.id },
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
                    <Text style={styles.codeEyebrow}>{activity.code}</Text>
                    <PosStatusBadge label={meta.label} tone={meta.tone} />
                  </View>
                  <Text style={styles.cardTitle} numberOfLines={2}>
                    {activity.name}
                  </Text>
                  <Text style={styles.metaLine}>
                    {formatDeviceTimeRange(activity.startTime, activity.endTime, deviceTz)}
                  </Text>
                  <View style={styles.cardFooter}>
                    <Text style={styles.placeText} numberOfLines={1}>
                      {place}
                    </Text>
                    <View style={styles.openCue}>
                      <Text style={styles.openCueText}>
                        {activity.status === 'IN_PROGRESS' && crew.capabilities.canRecordActivityAttendance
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
  chipActive: { borderColor: posTheme.brand.teal, backgroundColor: posTheme.brand.tealSoft },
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
  thumb: { width: '100%', height: 108, backgroundColor: posTheme.surface.cardMuted },
  cardBody: { padding: spacing.md, gap: 6 },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  codeEyebrow: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.6, color: posTheme.brand.tealDark },
  cardTitle: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: posTheme.text.primary },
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
  placeText: { flex: 1, fontSize: 12.5, color: posTheme.text.muted },
  openCue: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  openCueText: { fontSize: 13, fontWeight: '700', color: posTheme.brand.tealDark },
});
