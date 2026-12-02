import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImage } from '@/components/passenger/PassengerImage';
import { PassengerImageCard } from '@/components/passenger/PassengerImageCard';
import { PassengerMediaGallery } from '@/components/passenger/PassengerMediaGallery';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { PassengerSheet } from '@/components/passenger/PassengerSheet';
import { TimelineSkeleton } from '@/components/passenger/PassengerSkeleton';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { motion } from '@/constants/motion';
import { brand, statusColors } from '@/constants/ocevie';
import { resolveCruiseMedia, resolveDestinationMedia, resolveExcursionGallery } from '@/constants/passenger-media';
import { passengerLightColors as colors } from '@/constants/passenger-light-theme';
import { useAuth } from '@/features/auth/session-store';
import { itineraryDaySelection, voyageLabel } from '@/features/home/voyage-home-model';
import { errorText, SingleVoyageStatusView } from '@/features/passenger-actions/PassengerActionUI';
import { passengerApi, passengerKey, usePassengerContext, usePassengerQuery } from '@/features/passenger-actions/passenger-hooks';
import { priceLabel } from '@/features/passenger-actions/passenger-model';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { useNow } from '@/hooks/use-now';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { ApiError, readErrorMessage } from '@/lib/api';

import {
  dateAt,
  formatDay,
  formatDeviceDateTime,
  formatDeviceTime,
  formatDeviceTimeRange,
  formatShortDay,
  formatTime,
  statusLabel,
  stopsForDay,
  timeZoneLabel,
  validTimeZone,
} from './api-format';
import { itineraryApi, useLiveItinerary, type StopDto, type TourDto } from './itinerary-api';
import { Facts, InfoRow, Notice, SheetHeading, SmallButton, styles, TimelineItem } from './ItineraryUI';

type Sheet = 'port' | 'tour' | 'groups' | 'group' | 'history' | 'clock';

function sectionError(error: unknown, section: string) {
  return error instanceof ApiError && error.status >= 500
    ? `Không tải được ${section}. Vui lòng thử lại.`
    : readErrorMessage(error, section);
}

function stopStatusLabel(status: string) {
  const key = status.toUpperCase();
  if (key === 'COMPLETED') return 'Đã hoàn tất chặng';
  if (key === 'SCHEDULED' || key === 'PLANNED') return 'Theo lịch';
  if (key === 'ARRIVED') return 'Đã cập cảng';
  if (key === 'DEPARTED') return 'Đã rời cảng';
  if (key === 'OMITTED') return 'Không ghé cảng';
  if (key === 'SUBSTITUTED') return 'Điểm dừng thay thế';
  if (key === 'CANCELLED') return 'Đã hủy';
  return statusLabel(status);
}

function stopBadgeColors(status: string) {
  if (status === 'OMITTED' || status === 'SUBSTITUTED' || status === 'CANCELLED') {
    return { backgroundColor: statusColors.warning.background, textColor: statusColors.warning.foreground };
  }
  if (status === 'COMPLETED' || status === 'ACTIVE' || status === 'ARRIVED' || status === 'DEPARTED') {
    return { backgroundColor: statusColors.success.background, textColor: statusColors.success.foreground };
  }
  return { backgroundColor: brand.midnight, textColor: brand.pearl };
}

export function PassengerLiveItineraryScreen() {
  const { detail: detailParam } = useLocalSearchParams<{ detail?: string }>();
  const nav = usePassengerNavigation();
  const { fontScale, stackActions } = usePassengerLayout();
  const reduced = useMotionPreference();
  const authStatus = useAuth(state => state.status);
  const authSession = useAuth(state => state.session);
  const context = usePassengerContext();
  const canReadGroups = context.can('TOUR_GROUP_READ');
  const { catalog, detail, canRead } = useLiveItinerary();
  const deviceTz = useDeviceTimeZone();
  const [dayId, setDayId] = useState<string>();
  const [stopId, setStopId] = useState<string>();
  const [tourId, setTourId] = useState<string>();
  const [groupId, setGroupId] = useState<string>();
  const [layout, setLayout] = useState<'daily' | 'ports'>('daily');
  const [localSheet, setSheet] = useState<Sheet | null>(null);
  const [dayBarWidth, setDayBarWidth] = useState(0);
  const dayOpacity = useSharedValue(1);

  const selectedScope = JSON.stringify(
    passengerKey(context.owner, authSession?.signedInAt, catalog.activationSeq, catalog.itineraryId, catalog.voyage?.bookingPassengerId),
  );
  const [selectedItinerary, setSelectedItinerary] = useState(selectedScope);
  if (selectedItinerary !== selectedScope) {
    setSelectedItinerary(selectedScope);
    setDayId(undefined);
    setStopId(undefined);
    setTourId(undefined);
    setGroupId(undefined);
    setSheet(null);
  }

  const now = useNow(60000);
  const data = detail.data;
  const { today, day, removedDay } = itineraryDaySelection(data?.days ?? [], dayId, now);
  const activeDayId = day?.itineraryDayId;

  useEffect(() => {
    if (!activeDayId) return;
    if (reduced) {
      cancelAnimation(dayOpacity);
      dayOpacity.set(1);
      return;
    }
    cancelAnimation(dayOpacity);
    dayOpacity.set(0.65);
    dayOpacity.set(withTiming(1, { duration: motion.content, easing: Easing.bezier(...motion.easeOut) }));
    return () => {
      cancelAnimation(dayOpacity);
      dayOpacity.set(1);
    };
  }, [activeDayId, dayOpacity, reduced]);

  const dayAnimatedStyle = useAnimatedStyle(() => ({
    opacity: dayOpacity.get(),
  }));
  const dayStops = day && data ? stopsForDay(day, data.stops) : [];
  const stop = stopId ? dayStops.find(value => value.cruiseStopId === stopId) : dayStops[0];
  const removedStop = !!stopId && !!data && !data.stops.some(value => value.cruiseStopId === stopId);

  // Operational ship timezone is preserved strictly for business day matching (dateAt / stopsForDay).
  const shipZone = validTimeZone(day?.shipTimeZoneId);
  const personalActivities = day
    ? (catalog.voyage?.registeredActivities ?? []).filter(item => dateAt(item.startTime, shipZone) === day.date)
    : [];

  const shipZoneDisplay = shipZone ? timeZoneLabel(shipZone, day?.date ? `${day.date}T12:00:00Z` : undefined) : null;
  const stopShipZone = validTimeZone(stop?.shipTimeZoneId) ?? shipZone;

  const cancelled = data?.itinerary.status === 'CANCELLED' || data?.cruise?.status === 'CANCELLED';
  const inactiveStop = stop?.status === 'OMITTED' || stop?.status === 'SUBSTITUTED' || stop?.status === 'CANCELLED';
  const canLoadTours = context.can('EXCURSION_READ') && !!data && !!stop && !inactiveStop && !cancelled && day?.dayType !== 'SEA_DAY';
  const selectedStopId = stop?.cruiseStopId ?? '';

  const tours = useQuery({
    queryKey: passengerKey(authSession?.user.id, authSession?.signedInAt, 'itinerary', catalog.voyage?.cruiseId, catalog.itineraryId, 'tours', selectedStopId),
    queryFn: ({ signal }) => itineraryApi.tours(selectedStopId, signal),
    enabled: canLoadTours && !!authSession,
  });
  const tour = tours.error ? undefined : tours.data?.find(value => value.shoreExcursionId === tourId);

  const sheet = localSheet ?? (detailParam === 'history' ? 'history' : null);
  const inbox = usePassengerQuery(['notifications'], passengerApi.notifications, 'NOTIFICATION_READ', sheet === 'history');
  const changes = inbox.data?.filter(
    item => item.notificationType === 'CRUISE_SCHEDULE_CHANGE' && !!item.bookingPassengerId && item.bookingPassengerId === catalog.voyage?.bookingPassengerId,
  ) ?? [];

  // Group browsing is read-only and does not establish a passenger assignment.
  const selectedTourId = tour?.shoreExcursionId ?? '';
  const groups = useQuery({
    queryKey: passengerKey(authSession?.user.id, authSession?.signedInAt, 'itinerary', catalog.voyage?.cruiseId, catalog.itineraryId, 'groups', selectedTourId),
    queryFn: ({ signal }) => itineraryApi.groups(selectedTourId, signal),
    enabled: canReadGroups && !!tour && !!authSession && (sheet === 'groups' || sheet === 'group'),
  });
  const group = groups.error ? undefined : groups.data?.find(value => value.tourGroupId === groupId);

  function close() {
    setSheet(null);
    if (detailParam) router.setParams({ detail: '' });
  }
  function openStop(value: StopDto) {
    setDayId(value.arrivalItineraryDayId);
    setStopId(value.cruiseStopId);
    setTourId(undefined);
    setGroupId(undefined);
    setSheet('port');
  }
  function openTour(value: TourDto) {
    setTourId(value.shoreExcursionId);
    setGroupId(undefined);
    setSheet('tour');
  }

  async function refresh() {
    const tasks: Promise<unknown>[] = [context.me.refetch()];
    if (context.can('BOOKING_READ')) tasks.push(catalog.refetch());
    if (catalog.voyage && context.can('CRUISE_READ')) tasks.push(catalog.refetchCruise());
    if (catalog.itineraryId && canRead) tasks.push(detail.refetch());
    if (canLoadTours && authSession) tasks.push(tours.refetch());
    if (canReadGroups && tour && authSession && (sheet === 'groups' || sheet === 'group')) tasks.push(groups.refetch());
    if (sheet === 'history' && context.can('NOTIFICATION_READ')) tasks.push(inbox.refetch());
    await Promise.allSettled(tasks);
  }
  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(refresh);

  const voyageTitle = catalog.voyage?.cruiseName ?? data?.cruise?.cruiseName ?? data?.itinerary.itineraryName ?? 'Lịch trình hải trình';
  const shipSubtitle = data?.cruise?.shipName ?? catalog.cruise?.shipName ?? null;
  const verifiedCruiseStatus = data?.cruise?.status ?? catalog.cruise?.status ?? catalog.voyage?.cruiseStatus;
  const headerStatusText = verifiedCruiseStatus && verifiedCruiseStatus in voyageLabel
    ? voyageLabel[verifiedCruiseStatus as keyof typeof voyageLabel]
    : data?.itinerary.status
      ? statusLabel(data.itinerary.status)
      : '';
  const heading = (title: string, subtitle: string) => <SheetHeading title={title} subtitle={subtitle} />;

  function tourList() {
    if (!canLoadTours) return <Notice text="Không có tour khả dụng tại điểm dừng này." />;
    if (tours.isPending) return <Notice text="Đang tải tour tham quan tại điểm dừng…" />;
    if (tours.error) {
      return (
        <>
          <Notice text={sectionError(tours.error, 'tour tại điểm dừng')} />
          <PassengerButton label="Tải lại tour" onPress={() => { void tours.refetch(); }} />
        </>
      );
    }
    if (!tours.data?.length) return <Notice text="Điểm dừng này chưa có tour tham quan." />;
    return tours.data.map(item => (
      <InfoRow
        key={item.shoreExcursionId}
        title={item.excursionName}
        subtitle={`${formatDeviceTimeRange(item.startTime, item.plannedReturnTime, deviceTz)} · ${statusLabel(item.status)}`}
        icon="explore"
        onPress={() => openTour(item)}
      />
    ));
  }

  function modalContent(): ReactNode {
    if (sheet === 'history') {
      return (
        <>
          {heading('Thay đổi lịch trình', 'Thông báo đã gửi cho hành trình đang chọn')}
          <Notice text="Thông báo chung không gắn riêng với chuyến này được xem trong Trung tâm thông báo." />
          {!context.can('NOTIFICATION_READ') ? (
            <Notice text="Bạn chưa có quyền xem thông báo trên tài khoản này." />
          ) : inbox.error ? (
            <>
              <Notice tone="error" text="Chưa tải được thông báo thay đổi lịch trình." />
              <PassengerButton label="Tải lại" onPress={() => { void inbox.refetch(); }} />
            </>
          ) : inbox.isPending ? (
            <Notice text="Đang tải thông báo…" />
          ) : changes.length ? (
            changes.map(item => (
              <View style={styles.change} key={item.notificationId}>
                <Text style={styles.rowTitle}>{item.title}</Text>
                <Text style={styles.small}>{formatDeviceDateTime(item.createdAt, deviceTz)}</Text>
                <Text style={styles.bodyText}>{item.content}</Text>
              </View>
            ))
          ) : (
            <Notice text="Chưa có thông báo thay đổi lịch trình nào cho chuyến đi này." />
          )}
        </>
      );
    }

    if (sheet === 'clock') {
      const nowIso = new Date(now).toISOString();
      const clockFacts: [string, string][] = [
        ['Giờ theo thiết bị', formatDeviceTime(nowIso, deviceTz)],
        ['Ngày hải trình', day ? `Ngày ${day.dayNumber} · ${formatShortDay(day.date)}` : 'Chưa có ngày'],
      ];
      if (shipZone) {
        clockFacts.push(['Giờ tàu tham chiếu', formatTime(nowIso, shipZone)]);
      }
      return (
        <>
          {heading('Giờ theo thiết bị', 'Hiển thị đồng nhất trên toàn bộ lịch trình')}
          <Notice
            text={
              shipZoneDisplay
                ? `Mọi mốc thời gian trên màn hình được hiển thị theo giờ hiện tại của thiết bị. Múi giờ tàu tham chiếu: ${shipZoneDisplay}.`
                : 'Mọi mốc thời gian trên màn hình được hiển thị theo múi giờ hiện tại của thiết bị.'
            }
          />
          <Facts items={clockFacts} />
        </>
      );
    }

    if (sheet === 'port' && stop) {
      const stopMedia = resolveDestinationMedia(stop.destinationName ?? stop.portName);
      const stopFacts: [string, string][] = [
        ['Đến dự kiến', formatDeviceDateTime(stop.plannedArrival, deviceTz)],
        ['Rời bến dự kiến', formatDeviceDateTime(stop.plannedDeparture, deviceTz)],
      ];
      if (stop.allAboardTime) {
        stopFacts.push(['Hạn có mặt trên tàu', formatDeviceDateTime(stop.allAboardTime, deviceTz)]);
      }
      if (stop.actualArrival) {
        stopFacts.push(['Đến thực tế', formatDeviceDateTime(stop.actualArrival, deviceTz)]);
      }
      if (stop.actualDeparture) {
        stopFacts.push(['Rời bến thực tế', formatDeviceDateTime(stop.actualDeparture, deviceTz)]);
      }
      return (
        <>
          <View style={styles.sheetImage}>
            <PassengerImage media={stopMedia} aspectRatio={16 / 9} recyclingKey={`sheet-stop-${stop.cruiseStopId}`} accessibilityLabel={stopMedia.alt} />
          </View>
          {heading(stop.destinationName ?? stop.portName ?? 'Điểm dừng', `${stop.portName ?? 'Cảng chưa cập nhật'} · ${statusLabel(stop.status)}`)}
          {inactiveStop ? (
            <Notice tone="warning" text={stop.cancellationReason ?? 'Điểm dừng này không còn áp dụng. Vui lòng kiểm tra điểm dừng thay thế trong hải trình.'} />
          ) : (
            <>
              <Facts items={stopFacts} />
              <Text style={styles.metaNote}>
                Giờ theo thiết bị{stopShipZone ? ` · Giờ tàu tham chiếu (${timeZoneLabel(stopShipZone, stop.plannedArrival)}): ${formatTime(stop.plannedArrival, stopShipZone)} – ${formatTime(stop.plannedDeparture, stopShipZone)}` : ''}.
              </Text>
              {!!stop.notes && <Notice text={stop.notes} />}
              <Text style={styles.sectionTitle}>Tour tham quan tại điểm dừng</Text>
              {tourList()}
            </>
          )}
        </>
      );
    }

    if (sheet === 'tour' && tour) {
      const tourGallery = resolveExcursionGallery({
        id: tour.shoreExcursionId,
        destinationName: stop?.destinationName,
        portName: stop?.portName,
        name: tour.excursionName,
      });
      const tourFacts: [string, string][] = [
        ['Khởi hành', formatDeviceDateTime(tour.startTime, deviceTz)],
        ['Dự kiến quay về', formatDeviceDateTime(tour.plannedReturnTime, deviceTz)],
      ];
      if (tour.price !== undefined) {
        tourFacts.push(['Giá tham khảo', priceLabel(tour.price, tour.currencyCode)]);
      }
      if (tour.availableCapacity !== undefined && tour.availableCapacity !== null) {
        tourFacts.push(['Chỗ còn lại', `${tour.availableCapacity} chỗ`]);
      }
      return (
        <>
          <PassengerMediaGallery
            items={tourGallery}
            aspectRatio={16 / 9}
            recyclingPrefix={`sheet-tour-${tour.shoreExcursionId}`}
            title={tour.excursionName}
          />
          {heading(tour.excursionName, `${statusLabel(tour.status)}`)}
          {tour.status === 'CANCELLED' ? (
            <Notice tone="warning" text={tour.cancellationReason ?? 'Tour này đã bị hủy.'} />
          ) : (
            <>
              <Facts items={tourFacts} />
              <Text style={styles.metaNote}>Giờ theo thiết bị.</Text>
            </>
          )}
          <InfoRow title={tour.meetingPoint ?? 'Điểm tập trung chưa cập nhật'} subtitle="Điểm tập trung · Giờ tập trung cụ thể theo từng nhóm tour" icon="explore" />
          {canReadGroups ? (
            <InfoRow title="Các nhóm tour" subtitle="Xem giờ tập trung và thông tin nhóm (chỉ xem)" icon="assignment_ind" onPress={() => setSheet('groups')} />
          ) : null}
          <InfoRow title={tour.supplierName ?? 'Chưa cập nhật đơn vị tổ chức'} subtitle="Đơn vị cung cấp tour" icon="room_service" />
        </>
      );
    }

    if (sheet === 'groups') {
      return (
        <>
          {heading('Các nhóm tour', tour?.excursionName ?? 'Tour đang chọn')}
          {!canReadGroups ? (
            <Notice text="Tài khoản chưa được cấp quyền xem nhóm tour." />
          ) : groups.isPending ? (
            <Notice text="Đang tải nhóm tour…" />
          ) : groups.error ? (
            <>
              <Notice text={sectionError(groups.error, 'nhóm tour')} />
              <PassengerButton label="Thử lại" onPress={() => { void groups.refetch(); }} />
            </>
          ) : !groups.data?.length ? (
            <Notice text="Tour này chưa có nhóm nào." />
          ) : (
            groups.data.map(item => (
              <InfoRow
                key={item.tourGroupId}
                title={item.groupCode}
                subtitle={`${item.assignedPassengers}/${item.maximumCapacity} hành khách · ${statusLabel(item.status)}`}
                icon="assignment_ind"
                onPress={() => { setGroupId(item.tourGroupId); setSheet('group'); }}
              />
            ))
          )}
        </>
      );
    }

    if (sheet === 'group' && group) {
      const groupFacts: [string, string][] = [
        ['Tập trung', formatDeviceDateTime(group.assemblyTime, deviceTz)],
        ['Khởi hành dự kiến', formatDeviceDateTime(group.plannedDepartureTime, deviceTz)],
        ['Quay về dự kiến', formatDeviceDateTime(group.plannedReturnTime, deviceTz)],
      ];
      if (group.actualDepartureTime) {
        groupFacts.push(['Khởi hành thực tế', formatDeviceDateTime(group.actualDepartureTime, deviceTz)]);
      }
      if (group.actualReturnTime) {
        groupFacts.push(['Quay về thực tế', formatDeviceDateTime(group.actualReturnTime, deviceTz)]);
      }
      return (
        <>
          {heading(`Nhóm ${group.groupCode}`, `${statusLabel(group.status)} · Thông tin chỉ xem`)}
          <Facts items={groupFacts} />
          <Text style={styles.metaNote}>Giờ theo thiết bị.</Text>
          <InfoRow title={group.meetingPoint ?? 'Điểm tập trung chưa cập nhật'} subtitle={`${group.assignedPassengers}/${group.maximumCapacity} hành khách`} icon="explore" />
          <Notice text={group.guideId ? 'Đã phân hướng dẫn viên.' : 'Chưa phân hướng dẫn viên.'} />
        </>
      );
    }

    return <Notice text="Thông tin đang cập nhật hoặc không còn khả dụng. Vui lòng tải lại hải trình." />;
  }

  const error = context.error ?? catalog.error ?? detail.error;

  return (
    <PassengerScaffold selected="itinerary">
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={manualRefreshing} onRefresh={onRefresh} tintColor={colors.primary} />}>
        {catalog.voyageStatus !== 'ready' ? (
          <SingleVoyageStatusView
            status={catalog.voyageStatus}
            error={context.error ?? catalog.error}
            paused={catalog.fetchStatus === 'paused'}
            onRetry={onRefresh}
          />
        ) : (
          <>
            {error && (
              <>
                <Notice tone="error" text={`${errorText(error)}${data ? ' Đang hiển thị dữ liệu đã tải trước đó.' : ''}`} />
                <PassengerButton label="Thử lại" onPress={onRefresh} />
              </>
            )}
            {!error && (authStatus === 'restoring' || (context.live && !context.ready) || (catalog.itineraryId && canRead && detail.isPending)) ? (
              <TimelineSkeleton />
            ) : !error && !canRead ? (
              <Notice text="Tài khoản chưa có quyền xem hải trình." />
            ) : !catalog.itineraryId && !error ? (
              <Notice text="Lịch trình của chuyến đi này đang được cập nhật." />
            ) : null}
          </>
        )}

        {data && (
          <>
            {removedStop && <Notice tone="warning" text="Điểm dừng đang xem không còn trong lịch mới. Chọn lại điểm dừng trước khi xem tour." />}
            {removedDay && <Notice tone="warning" text="Ngày đang xem không còn trong lịch mới. Đang hiển thị ngày khả dụng; hãy chọn lại ngày cần xem." />}
            {data.accessErrors.map(message => <Notice key={message} text={message} />)}

            <View style={styles.headerCard}>
              <View style={styles.headerTop}>
                <Text style={styles.ship}>{voyageTitle}</Text>
                {!!headerStatusText && (
                  <View style={styles.statusPill}>
                    <Text style={styles.statusPillText}>{headerStatusText}</Text>
                  </View>
                )}
              </View>
              {!!shipSubtitle && <Text style={styles.cruiseText}>{shipSubtitle}</Text>}
              <Text style={styles.cruiseText}>
                {formatDay(data.itinerary.startDate)} – {formatDay(data.itinerary.endDate)}
              </Text>
              <View style={styles.tools}>
                <SmallButton label="Giờ theo thiết bị" icon="explore" onPress={() => setSheet('clock')} />
                {context.can('NOTIFICATION_READ') && (
                  <SmallButton label="Thay đổi lịch trình" icon="notifications" onPress={() => setSheet('history')} />
                )}
                {layout === 'daily' && today && day?.itineraryDayId !== today.itineraryDayId && (
                  <SmallButton
                    label="Về hôm nay"
                    icon="sailing"
                    active
                    onPress={() => {
                      setDayId(today.itineraryDayId);
                      setStopId(undefined);
                      setTourId(undefined);
                    }}
                  />
                )}
              </View>
            </View>

            <View style={styles.segmented} accessibilityRole="tablist">
              {([['daily', 'Theo ngày'], ['ports', 'Các điểm dừng']] as const).map(([key, label]) => {
                const active = layout === key;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="tab"
                    aria-selected={active}
                    accessibilityState={{ selected: active }}
                    onPress={() => setLayout(key)}
                    style={[styles.segment, active && styles.selectedSegment]}>
                    <Text style={[styles.segmentText, active && styles.selectedSegmentText]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {cancelled ? (
              <Notice tone="warning" text="Hải trình/chuyến đi đã hủy. Không sử dụng lịch cũ để rời tàu. Vui lòng xem thay đổi lịch trình và liên hệ nhân sự hỗ trợ." />
            ) : layout === 'ports' ? (
              data.stops.length ? (
                <View style={styles.panel}>
                  {data.stops.map(value => {
                    const media = resolveDestinationMedia(value.destinationName ?? value.portName);
                    const badgeColor = stopBadgeColors(value.status);
                    return (
                      <PassengerImageCard
                        key={value.cruiseStopId}
                        variant="catalog"
                        media={media}
                        recyclingKey={`port-stop-${value.cruiseStopId}`}
                        title={value.destinationName ?? value.portName ?? `Điểm dừng ${value.stopOrder}`}
                        subtitle={value.portName && value.portName !== value.destinationName ? value.portName : undefined}
                        badge={{ label: stopStatusLabel(value.status), ...badgeColor }}
                        secondaryBadge={{ label: `Điểm ${value.stopOrder}`, backgroundColor: brand.pearl, textColor: brand.navy }}
                        onPress={() => openStop(value)}>
                        <Text style={styles.bodyText}>
                          {formatDeviceTimeRange(value.plannedArrival, value.plannedDeparture, deviceTz)}
                        </Text>
                        {!!value.allAboardTime && value.status !== 'OMITTED' && value.status !== 'SUBSTITUTED' && value.status !== 'CANCELLED' && (
                          <Text style={styles.tlLabelAlert}>
                            Hạn có mặt trên tàu: {formatDeviceTime(value.allAboardTime, deviceTz)}
                          </Text>
                        )}
                      </PassengerImageCard>
                    );
                  })}
                </View>
              ) : data.stopsDenied ? null : (
                <Notice text="Hải trình chưa có điểm dừng." />
              )
            ) : (
              <>
                {data.days.length === 1 && day ? (
                  <View style={styles.daySingleHeader}>
                    <Text style={styles.rowTitle}>Ngày {day.dayNumber} · {formatDay(day.date)}</Text>
                    {today?.itineraryDayId === day.itineraryDayId && (
                      <Text style={styles.todayDot}>Hôm nay</Text>
                    )}
                  </View>
                ) : data.days.length >= 2 ? (
                  <View onLayout={event => setDayBarWidth(event.nativeEvent.layout.width)}>
                    {(() => {
                      const count = data.days.length;
                      const minSlotWidth = 84;
                      const gapTotal = Math.max(0, count - 1) * 8;
                      const distributeDays =
                        count <= 4 &&
                        fontScale < 1.35 &&
                        (dayBarWidth === 0 || (dayBarWidth - gapTotal) / count >= minSlotWidth);

                      const pills = data.days.map(value => {
                        const selected = day?.itineraryDayId === value.itineraryDayId;
                        const isToday = today?.itineraryDayId === value.itineraryDayId;
                        return (
                          <Pressable
                            key={value.itineraryDayId}
                            accessibilityRole="tab"
                            aria-selected={selected}
                            accessibilityState={{ selected }}
                            onPress={() => {
                              setDayId(value.itineraryDayId);
                              setStopId(undefined);
                              setTourId(undefined);
                            }}
                            style={[
                              styles.dayPill,
                              distributeDays && styles.dayPillDistributed,
                              selected && styles.dayPillSelected,
                            ]}>
                            <Text style={[styles.dayPillTitle, selected && styles.dayPillTitleSelected]} numberOfLines={1}>
                              Ngày {value.dayNumber}
                            </Text>
                            <Text style={[styles.dayPillSub, selected && styles.dayPillSubSelected]} numberOfLines={1}>
                              {formatShortDay(value.date)}
                            </Text>
                            {isToday && <Text style={[styles.todayDot, selected && styles.todayDotSelected]}>Hôm nay</Text>}
                          </Pressable>
                        );
                      });

                      if (distributeDays) {
                        return (
                          <View
                            style={styles.dayRowDistributed}
                            accessibilityRole="tablist"
                            accessibilityLabel="Chọn ngày hải trình">
                            {pills}
                          </View>
                        );
                      }

                      return (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.dayStrip}
                          accessibilityRole="tablist"
                          accessibilityLabel="Chọn ngày hải trình">
                          {pills}
                        </ScrollView>
                      );
                    })()}
                  </View>
                ) : null}

                {!day ? (
                  data.daysDenied ? null : <Notice text="Lịch từng ngày chưa được cập nhật." />
                ) : (
                  <Animated.View style={[styles.panel, dayAnimatedStyle]}>
                      {day.dayType === 'SEA_DAY' ? (
                        <PassengerImageCard
                          variant="hero"
                          media={resolveCruiseMedia({ cruiseId: catalog.voyage?.cruiseId ?? data.cruise?.cruiseId, cruiseStatus: 'IN_PROGRESS' })}
                          recyclingKey={`sea-day-${day.itineraryDayId}`}
                          title="Ngày trên biển"
                          subtitle={formatDay(day.date)}
                          badge={{ label: 'Ngày trên biển', backgroundColor: brand.teal, textColor: brand.pearl }}>
                          <Text style={styles.bodyText}>
                            {day.description || 'Tàu di chuyển trên biển, không ghé cảng trong ngày này. Bạn có thể tận hưởng dịch vụ và hoạt động trên tàu.'}
                          </Text>
                          <View style={[styles.ctaRow, stackActions && { flexDirection: 'column' }]}>
                            <View style={stackActions ? undefined : styles.ctaHalf}>
                              <PassengerButton label="Dịch vụ trên tàu" onPress={() => { nav.openTab('/services'); }} />
                            </View>
                            <View style={stackActions ? undefined : styles.ctaHalf}>
                              <PassengerButton label="Hoạt động & tour" variant="secondary" onPress={() => { nav.openDetail('/passenger-activities'); }} />
                            </View>
                          </View>
                        </PassengerImageCard>
                      ) : (
                        <>
                          {dayStops.length > 1 && (
                            <View style={styles.tools}>
                              {dayStops.map(value => (
                                <SmallButton
                                  key={value.cruiseStopId}
                                  label={value.destinationName ?? value.portName ?? `Điểm ${value.stopOrder}`}
                                  icon="directions_boat"
                                  active={value.cruiseStopId === stop?.cruiseStopId}
                                  onPress={() => {
                                    setStopId(value.cruiseStopId);
                                    setTourId(undefined);
                                  }}
                                />
                              ))}
                            </View>
                          )}

                          {stop ? (
                            <>
                              <PassengerImageCard
                                variant="hero"
                                media={resolveDestinationMedia(stop.destinationName ?? stop.portName)}
                                recyclingKey={`port-hero-${stop.cruiseStopId}`}
                                title={stop.destinationName ?? stop.portName ?? 'Điểm dừng trong ngày'}
                                subtitle={stop.portName && stop.portName !== stop.destinationName ? stop.portName : formatDay(day.date)}
                                badge={{ label: stopStatusLabel(stop.status), ...stopBadgeColors(stop.status) }}
                                onPress={() => setSheet('port')}>
                                {!!day.description && <Text style={styles.bodyText}>{day.description}</Text>}
                                <Text style={styles.small}>Chạm để xem chi tiết điểm dừng</Text>
                              </PassengerImageCard>

                              {inactiveStop ? (
                                <Notice tone="warning" text={stop.cancellationReason ?? 'Điểm dừng này không còn áp dụng. Vui lòng kiểm tra điểm dừng thay thế trong hải trình.'} />
                              ) : (
                                <View style={styles.timelineCard}>
                                  <View style={styles.timelineHeader}>
                                    <Text style={styles.sectionTitle}>Lịch tàu tại cảng</Text>
                                    <Text style={styles.small}>Giờ theo thiết bị</Text>
                                  </View>
                                  <TimelineItem
                                    label="Đến cảng (dự kiến)"
                                    planned={formatDeviceTime(stop.plannedArrival, deviceTz)}
                                    actual={stop.actualArrival ? formatDeviceTime(stop.actualArrival, deviceTz) : null}
                                  />
                                  {!!stop.allAboardTime && (
                                    <TimelineItem
                                      label="Hạn có mặt trên tàu"
                                      planned={formatDeviceTime(stop.allAboardTime, deviceTz)}
                                      emphasis="alert"
                                    />
                                  )}
                                  <TimelineItem
                                    label="Rời cảng (dự kiến)"
                                    planned={formatDeviceTime(stop.plannedDeparture, deviceTz)}
                                    actual={stop.actualDeparture ? formatDeviceTime(stop.actualDeparture, deviceTz) : null}
                                    last
                                  />
                                </View>
                              )}
                            </>
                          ) : data.stopsDenied ? null : (
                            <Notice text="Chưa có điểm dừng trong ngày này." />
                          )}
                        </>
                      )}

                      {personalActivities.length > 0 && (
                        <View style={styles.panel}>
                          <Text style={styles.sectionTitle}>Trải nghiệm bạn đã đăng ký</Text>
                          {personalActivities.map(item => (
                            <InfoRow
                              key={item.registrationId}
                              title={item.name}
                              icon="explore"
                              subtitle={`${item.kind === 'SHORE_EXCURSION' ? 'Tour trên bờ' : 'Hoạt động trên tàu'} · ${formatDeviceTimeRange(item.startTime, item.endTime, deviceTz)} · ${statusLabel(item.activityStatus === 'CANCELLED' ? 'CANCELLED' : item.registrationStatus)}${item.location ? ` · ${item.location}` : ''}`}
                            />
                          ))}
                        </View>
                      )}

                      {day.dayType !== 'SEA_DAY' && stop && !inactiveStop && (
                        <View style={styles.panel}>
                          <Text style={styles.sectionTitle}>Tour tham quan tại {stop.destinationName ?? stop.portName ?? 'điểm dừng'}</Text>
                          {tourList()}
                        </View>
                      )}
                  </Animated.View>
                )}
              </>
            )}
          </>
        )}
      </ScrollView>

      <PassengerSheet expanded contentKey={sheet ?? undefined} visible={!!sheet} title="Chi tiết hải trình" onClose={close}>
        <View style={styles.panel}>{modalContent()}</View>
        {sheet === 'group' && <PassengerButton label="Quay lại danh sách nhóm" variant="text" onPress={() => setSheet('groups')} />}
        {sheet === 'groups' && <PassengerButton label="Quay lại chi tiết tour" variant="text" onPress={() => setSheet('tour')} />}
        {sheet === 'tour' && context.can('EXCURSION_BOOKING') && !!catalog.voyage && (
          <PassengerButton
            label="Xem tour trong chuyến này"
            variant="secondary"
            onPress={() => {
              close();
              nav.openDetail({ pathname: '/passenger-activities', params: { view: 'excursions' } });
            }}
          />
        )}
        <PassengerButton label="Đóng" onPress={close} />
      </PassengerSheet>
    </PassengerScaffold>
  );
}
