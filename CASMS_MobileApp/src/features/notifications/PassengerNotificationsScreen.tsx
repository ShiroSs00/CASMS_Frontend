import { filterVoyageNotifications, notificationDestination } from './notification-contracts';
import { syncStatusText, useNotificationSyncStatus } from './NotificationSync';
import { useSelectedItinerary } from '@/features/itinerary/itinerary-api';
import { getApiUrl } from '@/lib/api';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerListItem } from '@/components/passenger/PassengerListItem';
import { PassengerSheet, EmptyState, ui } from '@/components/passenger/PassengerUI';
import { ErrorNotice, LivePage, Loading, SingleVoyageStatusView } from '@/features/passenger-actions/PassengerActionUI';
import { passengerApi, passengerKey, usePassengerAction, usePassengerQuery } from '@/features/passenger-actions/passenger-hooks';
import { dateTime } from '@/features/passenger-actions/passenger-model';
import type { PassengerNotification } from '@/features/passenger-actions/passenger-api';
import { useAuth } from '@/features/auth/session-store';

export function PassengerNotificationsScreen({ embedded = false }: { embedded?: boolean }) {
  const inbox = usePassengerQuery(['notifications'], passengerApi.notifications, 'NOTIFICATION_READ');
  const trip = useSelectedItinerary();
  const syncStatus = useNotificationSyncStatus();
  const read = usePassengerAction<PassengerNotification>();
  const batchRead = usePassengerAction<number>();
  const cache = useQueryClient();
  const lock = useRef(false);
  const [selectedId, setSelectedId] = useState<string>();

  const scopedRows = !inbox.error
    ? filterVoyageNotifications(inbox.data ?? [], trip.voyage?.bookingPassengerId)
    : [];
  const unreadRows = scopedRows.filter(item => !item.readAt);
  const selected = scopedRows.find(item => item.notificationId === selectedId);

  async function markRead(notificationId: string) {
    if (lock.current) return;
    lock.current = true;
    const original = useAuth.getState().session, backend = getApiUrl();
    try {
      const { result, owner } = await read.mutateAsync(() => passengerApi.markNotificationRead(notificationId));
      const current = useAuth.getState().session;
      if (getApiUrl() === backend && current && current.user.id === owner && current.signedInAt === original?.signedInAt) {
        cache.setQueryData<PassengerNotification[]>(passengerKey(owner, current.signedInAt, 'notifications'), items =>
          items?.map(item => item.notificationId === result.notificationId ? { ...item, readAt: result.readAt } : item));
      }
    }
    catch { /* Keep the message open and show the mutation error. */ }
    finally { lock.current = false; }
  }

  /** Mark only notifications belonging to the current voyage scope; never call account-wide read-all. */
  async function markScopedUnreadRead() {
    if (lock.current || !unreadRows.length) return;
    lock.current = true;
    const ids = unreadRows.map(item => item.notificationId);
    const original = useAuth.getState().session, backend = getApiUrl();
    try {
      const { owner } = await batchRead.mutateAsync(async assertCurrent => {
        let count = 0;
        for (const id of ids) {
          assertCurrent();
          const updated = await passengerApi.markNotificationRead(id);
          const current = useAuth.getState().session;
          if (getApiUrl() === backend && current && current.user.id === original?.user.id && current.signedInAt === original?.signedInAt) {
            cache.setQueryData<PassengerNotification[]>(passengerKey(current.user.id, current.signedInAt, 'notifications'), items =>
              items?.map(item => item.notificationId === updated.notificationId ? { ...item, readAt: updated.readAt } : item));
          }
          count++;
        }
        return count;
      });
      void owner;
    }
    catch { /* GET reconciliation remains available; never auto retry PATCH. */ }
    finally { lock.current = false; }
  }

  const destination = selected
    ? notificationDestination(selected, trip.voyage ? [trip.voyage] : [], trip.voyage?.bookingPassengerId)
    : undefined;
  const refresh = () => { void inbox.refetch(); void trip.refetch(); };

  return <LivePage title="Thông báo" permission="NOTIFICATION_READ" detail={!embedded} selected="notifications" scroll={false}>
    <FlatList data={scopedRows} keyExtractor={item => item.notificationId}
      style={{ flex: 1 }} contentContainerStyle={ui.content} contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled" initialNumToRender={12} onRefresh={refresh} refreshing={inbox.isRefetching}
      ListHeaderComponent={<View style={{ gap: 16 }}>
        <Text accessibilityLiveRegion="polite" style={ui.caption}>{syncStatusText[syncStatus]}</Text>
        {trip.voyageStatus !== 'ready' && (
          <SingleVoyageStatusView
            status={trip.voyageStatus}
            error={trip.error}
            paused={trip.fetchStatus === 'paused'}
            onRetry={refresh}
          />
        )}
        {!inbox.error && trip.voyageStatus === 'ready' && (
          <Text style={ui.sectionTitle}>Chưa đọc: {unreadRows.length}</Text>
        )}
        <ErrorNotice error={batchRead.error} retry={refresh} />
        {trip.voyageStatus === 'ready' && (
          <PassengerButton
            label="Đánh dấu đã đọc tất cả"
            variant="secondary"
            disabled={!unreadRows.length || !!inbox.error || read.isPending || inbox.isFetching}
            loading={batchRead.isPending}
            onPress={() => { void markScopedUnreadRead(); }}
          />
        )}
        {inbox.fetchStatus === 'paused' && <EmptyState title="Đang chờ kết nối" description="Kết nối mạng rồi kéo xuống để tải lại thông báo." />}
        <ErrorNotice error={inbox.error} retry={() => { void inbox.refetch(); }} />
        {inbox.isPending && inbox.fetchStatus !== 'paused' ? <Loading text="Đang tải thông báo…" /> : inbox.isSuccess && !inbox.error && !scopedRows.length &&
          <EmptyState icon="notifications" title="Chưa có thông báo" />}
      </View>}
      renderItem={({ item }) => <PassengerListItem compact title={item.title}
        supporting={`${item.readAt ? 'Đã đọc' : 'Chưa đọc'} · ${dateTime(item.createdAt)}`} icon="notifications"
        disabled={read.isPending || batchRead.isPending} onPress={() => {
          if (lock.current) return;
          read.reset();
          setSelectedId(item.notificationId);
          if (!item.readAt) void markRead(item.notificationId);
        }} />}
    />
    <PassengerSheet visible={!!selected} title="Chi tiết thông báo" onClose={() => setSelectedId(undefined)}>
      <View style={{ gap: 8 }}>
        <Text style={ui.caption}>{dateTime(selected?.createdAt)}</Text>
        <Text accessibilityRole="header" style={ui.sectionTitle}>{selected?.title}</Text>
        <Text selectable style={ui.body}>{selected?.content}</Text>
        <ErrorNotice error={read.error} />
        {selected && !selected.readAt && <PassengerButton label="Đánh dấu đã đọc" loading={read.isPending}
          onPress={() => { void markRead(selected.notificationId); }} />}
        {selected?.notificationType === 'CRUISE_SCHEDULE_CHANGE' && <Text style={ui.caption}>Đánh dấu đã đọc không thay thế xác nhận điều chỉnh chuyến đi với quầy dịch vụ.</Text>}
        {destination?.kind === 'itinerary' && trip.context.ready && !trip.error && !trip.isFetching
          && (trip.context.can('ITINERARY_READ') || trip.context.can('CRUISE_READ')) &&
          <PassengerButton label="Xem lịch trình liên quan"
            variant="secondary" onPress={() => {
              setSelectedId(undefined); router.dismissTo('/itinerary');
            }} />}
        {destination?.kind === 'unavailable' && selected?.notificationType === 'CRUISE_SCHEDULE_CHANGE' && (
          <Text style={ui.body}>Thông báo chưa có liên kết hải trình khả dụng cho chuyến đi hiện tại. Vui lòng liên hệ quầy dịch vụ nếu cần kiểm tra.</Text>
        )}
        <PassengerButton label="Trung tâm hỗ trợ" variant="text" onPress={() => { setSelectedId(undefined); router.push('/support'); }} />
      </View>
    </PassengerSheet>
  </LivePage>;
}
