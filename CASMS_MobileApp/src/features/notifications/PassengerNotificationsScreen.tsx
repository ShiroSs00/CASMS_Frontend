import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { ListItemSkeleton } from '@/components/passenger/PassengerSkeleton';
import { EmptyState, FilterChips, PassengerSheet, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { useAuth } from '@/features/auth/session-store';
import { dateAt, formatDeviceDateTime, formatDeviceTime } from '@/features/itinerary/api-format';
import type { PassengerNotification } from '@/features/passenger-actions/passenger-api';
import { ErrorNotice, LivePage, SingleVoyageStatusView } from '@/features/passenger-actions/PassengerActionUI';
import { passengerApi, passengerKey, usePassengerAction } from '@/features/passenger-actions/passenger-hooks';
import { useVoyageSelection } from '@/features/passenger-actions/voyage-selection';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { getApiUrl } from '@/lib/api';

import { notificationDestination } from './notification-contracts';
import { useVoyageNotifications } from './notification-hooks';
import { useNotificationSyncStatus } from './NotificationSync';

type NotificationSection = {
  key: 'today' | 'yesterday' | 'earlier';
  title: string;
  data: PassengerNotification[];
};

function notificationIcon(type: string | null | undefined): MaterialIconName {
  const key = (type ?? '').toUpperCase();
  if (key.includes('SCHEDULE') || key.includes('ITINERARY') || key.includes('CRUISE')) return 'sailing';
  if (key.includes('SERVICE')) return 'room_service';
  if (key.includes('ACTIVITY') || key.includes('EXCURSION') || key.includes('TOUR')) return 'explore';
  if (key.includes('CHECKIN') || key.includes('BOARDING') || key.includes('CARD')) return 'assignment_ind';
  return 'notifications';
}

function groupByDeviceDate(rows: readonly PassengerNotification[], deviceTz: string | undefined): NotificationSection[] {
  const now = new Date();
  const todayIso = dateAt(now.toISOString(), deviceTz ?? null);
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayIso = dateAt(yesterday.toISOString(), deviceTz ?? null);

  const todayRows: PassengerNotification[] = [];
  const yesterdayRows: PassengerNotification[] = [];
  const earlierRows: PassengerNotification[] = [];

  for (const row of rows) {
    const rowDay = dateAt(row.createdAt, deviceTz ?? null);
    if (todayIso && rowDay === todayIso) {
      todayRows.push(row);
    } else if (yesterdayIso && rowDay === yesterdayIso) {
      yesterdayRows.push(row);
    } else {
      earlierRows.push(row);
    }
  }

  const sections: NotificationSection[] = [];
  if (todayRows.length) sections.push({ key: 'today', title: 'Hôm nay', data: todayRows });
  if (yesterdayRows.length) sections.push({ key: 'yesterday', title: 'Hôm qua', data: yesterdayRows });
  if (earlierRows.length) sections.push({ key: 'earlier', title: 'Trước đó', data: earlierRows });
  return sections;
}

export function PassengerNotificationsScreen({ embedded = false }: { embedded?: boolean }) {
  const nav = usePassengerNavigation();
  const deviceTz = useDeviceTimeZone();
  const { trip, inbox, scopedRows, unreadRows } = useVoyageNotifications();
  const syncStatus = useNotificationSyncStatus();
  const read = usePassengerAction<PassengerNotification>();
  const batchRead = usePassengerAction<number>();
  const cache = useQueryClient();
  const lock = useRef(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [selectedEntry, setSelectedEntry] = useState<{ scope: string; id: string }>();

  const activeScopeKey = `${trip.voyage?.bookingPassengerId ?? ''}:${trip.activationSeq}`;
  const selectedId = selectedEntry?.scope === activeScopeKey ? selectedEntry.id : undefined;
  const setSelectedId = (id: string | undefined) => {
    setSelectedEntry(id ? { scope: activeScopeKey, id } : undefined);
  };

  const selected = scopedRows.find(item => item.notificationId === selectedId);
  const visibleRows = filter === 'unread' ? unreadRows : scopedRows;
  const sections = useMemo(() => groupByDeviceDate(visibleRows, deviceTz), [visibleRows, deviceTz]);

  async function markRead(notificationId: string) {
    if (lock.current) return;
    lock.current = true;
    const original = useAuth.getState().session;
    const backend = getApiUrl();
    const expectedBP = trip.voyage?.bookingPassengerId;
    const expectedSeq = trip.activationSeq;
    try {
      const { result, owner } = await read.mutateAsync(() => passengerApi.markNotificationRead(notificationId));
      const current = useAuth.getState().session;
      const activeSel = useVoyageSelection.getState().selection;
      if (
        getApiUrl() === backend &&
        current &&
        current.user.id === owner &&
        current.signedInAt === original?.signedInAt &&
        (!expectedBP || (activeSel?.bookingPassengerId === expectedBP && activeSel?.activationSeq === expectedSeq))
      ) {
        cache.setQueryData<PassengerNotification[]>(passengerKey(owner, current.signedInAt, 'notifications'), items =>
          items?.map(item => (item.notificationId === result.notificationId ? { ...item, readAt: result.readAt } : item)),
        );
      }
    } catch {
      /* Keep the message open and show the mutation error. */
    } finally {
      lock.current = false;
    }
  }

  /** Mark only notifications belonging to the current Active Voyage; never call account-wide read-all. */
  async function markScopedUnreadRead() {
    if (lock.current || !unreadRows.length) return;
    lock.current = true;
    const ids = unreadRows.map(item => item.notificationId);
    const original = useAuth.getState().session;
    const backend = getApiUrl();
    const expectedBP = trip.voyage?.bookingPassengerId;
    const expectedSeq = trip.activationSeq;
    try {
      await batchRead.mutateAsync(async assertCurrent => {
        let count = 0;
        for (const id of ids) {
          assertCurrent();
          const activeSel = useVoyageSelection.getState().selection;
          if (!expectedBP || activeSel?.bookingPassengerId !== expectedBP || activeSel?.activationSeq !== expectedSeq) {
            break;
          }
          const updated = await passengerApi.markNotificationRead(id);
          const current = useAuth.getState().session;
          if (getApiUrl() === backend && current && current.user.id === original?.user.id && current.signedInAt === original?.signedInAt) {
            cache.setQueryData<PassengerNotification[]>(passengerKey(current.user.id, current.signedInAt, 'notifications'), items =>
              items?.map(item => (item.notificationId === updated.notificationId ? { ...item, readAt: updated.readAt } : item)),
            );
          }
          count++;
        }
        return count;
      });
    } catch {
      /* GET reconciliation remains available; never auto retry PATCH. */
    } finally {
      lock.current = false;
    }
  }

  const destination = selected
    ? notificationDestination(selected, trip.voyage ? [trip.voyage] : [], trip.voyage?.bookingPassengerId)
    : undefined;
  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(async () => {
    await Promise.allSettled([inbox.refetch(), trip.refetch()]);
  });

  const voyageReady = trip.voyageStatus === 'ready';
  const showDisconnectedNotice = voyageReady && (syncStatus === 'retrying' || syncStatus === 'denied');
  const showList = voyageReady && !inbox.error && inbox.isSuccess && scopedRows.length > 0;
  const showEmpty = voyageReady && !inbox.error && inbox.isSuccess && scopedRows.length === 0;
  const showFilteredEmpty = showList && filter === 'unread' && unreadRows.length === 0;
  const showLoading = voyageReady && !inbox.error && inbox.isPending && inbox.fetchStatus !== 'paused';
  const showPaused = voyageReady && inbox.fetchStatus === 'paused' && !scopedRows.length;

  return (
    <LivePage title="Thông báo" permission="NOTIFICATION_READ" detail={!embedded} selected="notifications" scroll={false}>
      <SectionList
        sections={showList && !showFilteredEmpty ? sections : []}
        keyExtractor={item => item.notificationId}
        stickySectionHeadersEnabled={false}
        style={{ flex: 1 }}
        contentContainerStyle={ui.content}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        onRefresh={onRefresh}
        refreshing={manualRefreshing}
        ListHeaderComponent={
          <View style={styles.headerStack}>
            {!voyageReady ? (
              <SingleVoyageStatusView
                status={trip.voyageStatus}
                error={trip.error}
                paused={trip.fetchStatus === 'paused'}
                onRetry={onRefresh}
              />
            ) : showPaused ? (
              <EmptyState title="Chưa thể kết nối" description="Kết nối mạng rồi kéo xuống để tải lại thông báo." />
            ) : inbox.error ? (
              <ErrorNotice error={inbox.error} retry={onRefresh} />
            ) : showLoading ? (
              <ListItemSkeleton count={4} />
            ) : showEmpty ? (
              <EmptyState icon="notifications" title="Chưa có thông báo" description="Các cập nhật về lịch trình, dịch vụ và chuyến đi sẽ hiển thị tại đây." />
            ) : (
              <>
                {showDisconnectedNotice && (
                  <Text accessibilityLiveRegion="polite" style={ui.caption}>
                    Kết nối cập nhật đang gián đoạn. Kéo xuống để tải lại thông báo mới nhất.
                  </Text>
                )}
                <FilterChips
                  items={[
                    { key: 'all', label: 'Tất cả' },
                    { key: 'unread', label: unreadRows.length > 0 ? `Chưa đọc (${unreadRows.length})` : 'Chưa đọc' },
                  ]}
                  selected={filter}
                  onSelect={setFilter}
                />
                <ErrorNotice error={batchRead.error} retry={onRefresh} />
                {unreadRows.length > 0 && (
                  <PassengerButton
                    compact
                    label="Đánh dấu tất cả đã đọc"
                    variant="secondary"
                    disabled={read.isPending || inbox.isFetching}
                    loading={batchRead.isPending}
                    onPress={() => { void markScopedUnreadRead(); }}
                  />
                )}
                {showFilteredEmpty && (
                  <EmptyState icon="check_circle" title="Bạn đã đọc tất cả thông báo" />
                )}
              </>
            )}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            {section.title}
          </Text>
        )}
        renderItem={({ item, section }) => {
          const unread = !item.readAt;
          const timeText = section.key === 'today'
            ? formatDeviceTime(item.createdAt, deviceTz)
            : formatDeviceDateTime(item.createdAt, deviceTz);
          const icon = notificationIcon(item.notificationType);
          const disabled = read.isPending || batchRead.isPending;

          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${unread ? 'Chưa đọc. ' : ''}${item.title}. ${timeText}`}
              accessibilityState={{ disabled }}
              disabled={disabled}
              android_ripple={{ color: brand.tealSoft }}
              onPress={() => {
                if (lock.current) return;
                read.reset();
                setSelectedId(item.notificationId);
                if (unread) void markRead(item.notificationId);
              }}
              style={({ pressed }) => [
                styles.row,
                unread && styles.rowUnread,
                pressed && styles.rowPressed,
              ]}>
              <View style={[styles.rowIcon, unread && styles.rowIconUnread]}>
                <MaterialIcon name={icon} color={unread ? brand.teal : lightTheme.textSecondary} size={20} />
              </View>
              <View style={styles.rowBody}>
                <View style={styles.rowTop}>
                  <Text style={[styles.rowTitle, unread && styles.rowTitleUnread]} numberOfLines={2}>
                    {item.title}
                  </Text>
                  {unread && <View accessible={false} style={styles.unreadDot} />}
                </View>
                {!!item.content && (
                  <Text style={styles.rowPreview} numberOfLines={2}>
                    {item.content}
                  </Text>
                )}
                <Text style={styles.rowTime}>{timeText}</Text>
              </View>
            </Pressable>
          );
        }}
      />

      <PassengerSheet
        expanded
        visible={!!selected}
        contentKey={selected?.notificationId}
        title="Chi tiết thông báo"
        onClose={() => setSelectedId(undefined)}>
        <View style={styles.detailStack}>
          <Text style={ui.caption}>{formatDeviceDateTime(selected?.createdAt, deviceTz)}</Text>
          <Text accessibilityRole="header" style={ui.sectionTitle}>{selected?.title}</Text>
          <Text selectable style={ui.body}>{selected?.content}</Text>
          <ErrorNotice error={read.error} />
          {selected && !selected.readAt && (
            <PassengerButton
              label="Đánh dấu đã đọc"
              loading={read.isPending}
              onPress={() => { void markRead(selected.notificationId); }}
            />
          )}
          {selected?.notificationType === 'CRUISE_SCHEDULE_CHANGE' && (
            <View style={styles.disclaimerBox}>
              <Text style={styles.disclaimerText}>
                Đánh dấu đã đọc không thay thế xác nhận điều chỉnh chuyến đi với quầy dịch vụ.
              </Text>
            </View>
          )}
          {destination?.kind === 'itinerary' &&
            trip.context.ready &&
            !trip.error &&
            !trip.isFetching &&
            (trip.context.can('ITINERARY_READ') || trip.context.can('CRUISE_READ')) && (
              <PassengerButton
                label="Xem lịch trình liên quan"
                variant="secondary"
                onPress={() => {
                  setSelectedId(undefined);
                  nav.openTab('/itinerary');
                }}
              />
            )}
          {destination?.kind === 'unavailable' && selected?.notificationType === 'CRUISE_SCHEDULE_CHANGE' && (
            <Text style={ui.body}>
              Thông báo chưa có liên kết hải trình khả dụng cho chuyến đi hiện tại. Vui lòng liên hệ quầy dịch vụ nếu cần kiểm tra.
            </Text>
          )}
          <PassengerButton
            label="Hỗ trợ hành khách"
            variant="text"
            onPress={() => {
              setSelectedId(undefined);
              nav.openDetail('/support');
            }}
          />
        </View>
      </PassengerSheet>
    </LivePage>
  );
}

const styles = StyleSheet.create({
  headerStack: { gap: spacing.md },
  sectionTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: lightTheme.textSecondary,
    letterSpacing: 0.4,
    paddingTop: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: controls.cardRadius,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    marginBottom: spacing.sm,
  },
  rowUnread: {
    backgroundColor: '#F2F9FA',
    borderColor: '#C4DFE3',
  },
  rowPressed: { opacity: 0.82 },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: lightTheme.surfaceHover,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowIconUnread: { backgroundColor: brand.tealSoft },
  rowBody: { flex: 1, minWidth: 0, gap: 4 },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  rowTitle: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: '500', color: brand.navy },
  rowTitleUnread: { fontWeight: '700' },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: brand.teal,
    marginTop: 6,
    flexShrink: 0,
  },
  rowPreview: { fontSize: 13, lineHeight: 19, color: lightTheme.textSecondary },
  rowTime: { fontSize: 12, lineHeight: 16, color: lightTheme.placeholder },
  detailStack: { gap: spacing.md },
  disclaimerBox: {
    backgroundColor: statusColors.warning.background,
    borderRadius: 12,
    padding: spacing.md,
  },
  disclaimerText: { fontSize: 13, lineHeight: 19, color: statusColors.warning.foreground },
});
