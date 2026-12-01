import { router } from 'expo-router';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { PassengerListItem } from '@/components/passenger/PassengerListItem';
import { HeroSkeleton, ListItemSkeleton } from '@/components/passenger/PassengerSkeleton';
import { SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { ErrorNotice, SingleVoyageStatusView } from '@/features/passenger-actions/PassengerActionUI';
import { dateTime, voyageAllowsActions } from '@/features/passenger-actions/passenger-model';
import { useLiveItinerary } from '@/features/itinerary/itinerary-api';
import { formatDay, stopsForDay } from '@/features/itinerary/api-format';
import { useNow } from '@/hooks/use-now';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { brand } from '@/constants/ocevie';
import { resolveCruiseMedia } from '@/constants/passenger-media';
import { VoyageSummaryCard, homeStyles } from './VoyageHomeParts';
import { itineraryToday, nextRegisteredActivity, voyageLabel } from './voyage-home-model';
import { passengerCataloguePermissions } from '@/features/passenger-actions/synced-contracts';

export function PassengerLiveHomeScreen() {
  const { catalog, detail, canRead } = useLiveItinerary();
  const { context, voyage, cruise, booking, person } = catalog;
  const bookingId = voyage?.bookingId ?? '';
  const canReadBooking = context.can('BOOKING_READ');
  const now = useNow(60000);
  const today = itineraryToday(detail.data?.days ?? [], now);
  const next = nextRegisteredActivity(voyage, now);
  const status = cruise?.status ?? voyage?.cruiseStatus;
  const canUseVoyage = catalog.voyageStatus === 'ready' && voyageAllowsActions(status) && !booking.error && !catalog.error && !!person && !booking.isFetching && !catalog.isFetching;
  const canReadActivities = context.can('ACTIVITY_READ') || context.can('EXCURSION_READ');
  const profile = context.ready ? context.me.data : undefined;
  const paused = context.me.fetchStatus === 'paused' || catalog.fetchStatus === 'paused';

  async function refresh() {
    const tasks: Promise<unknown>[] = [context.me.refetch()];
    if (canReadBooking) tasks.push(catalog.refetch());
    if (bookingId && canReadBooking) tasks.push(booking.refetch());
    if (voyage && context.can('CRUISE_READ')) tasks.push(catalog.refetchCruise());
    if (catalog.itineraryId && canRead) tasks.push(detail.refetch());
    await Promise.allSettled(tasks);
  }
  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(refresh);

  return <PassengerScaffold selected="home">
    <ScrollView contentContainerStyle={homeStyles.content} refreshControl={<RefreshControl
      refreshing={manualRefreshing} onRefresh={onRefresh} tintColor={brand.teal} />}>
      <View style={homeStyles.greeting}>
        <Text accessibilityRole="header" style={homeStyles.title}>{person?.fullName ?? profile?.fullName ?? profile?.username ?? 'Chuyến đi của bạn'}</Text>
      </View>
      {catalog.voyageStatus === 'resolving' || catalog.voyageStatus === 'switching' ? (
        <HeroSkeleton />
      ) : catalog.voyageStatus !== 'ready' ? (
        <SingleVoyageStatusView
          status={catalog.voyageStatus}
          error={context.error ?? catalog.error}
          paused={paused}
          onRetry={onRefresh}
        />
      ) : null}
      {voyage && <>
        <VoyageSummaryCard title={voyage.cruiseName}
          ship={cruise?.shipName ?? (person ? booking.data?.shipName : null) ?? (catalog.cruiseError || booking.error ? 'Chưa tải được thông tin tàu' : 'Chưa có thông tin tàu')}
          dates={cruise?.departureDatetime || booking.data?.departureDatetime ? dateTime(cruise?.departureDatetime ?? booking.data?.departureDatetime)
            : voyage.startDate ? formatDay(voyage.startDate) : 'chưa cập nhật'}
          returnDate={cruise?.returnDatetime || booking.data?.returnDatetime ? dateTime(cruise?.returnDatetime ?? booking.data?.returnDatetime)
            : voyage.endDate ? formatDay(voyage.endDate) : undefined}
          label={voyageLabel[status ?? voyage.cruiseStatus]}
          cabin={person?.cabinNumber ? `Phòng ${person.cabinNumber}${person.deckNumber != null ? ` · Tầng ${person.deckNumber}` : ''}`
            : person?.cabinId ? 'Đã gán phòng, chưa có số phòng' : person ? 'Chưa được gán phòng' : undefined}
          media={resolveCruiseMedia({ cruiseId: voyage.cruiseId, cruiseStatus: status ?? voyage.cruiseStatus })}
          recyclingKey={`${voyage.bookingId}:${voyage.bookingPassengerId}:${voyage.cruiseId}:${catalog.activationSeq}`}
          onPress={() => router.push('/cruise')}
          onSwitch={catalog.voyageCount > 1 ? () => router.push('/select-voyage') : undefined} />
        <ErrorNotice error={booking.error ?? catalog.cruiseError} retry={onRefresh} />
        {booking.isLoading && !person && <ListItemSkeleton count={1} />}
        {booking.isSuccess && !booking.error && !person &&
          <Text style={ui.body}>Hồ sơ hành khách chưa khớp với chuyến đi hiện tại. Vui lòng tải lại hoặc liên hệ hỗ trợ.</Text>}
      </>}
      {voyage && <View style={homeStyles.section}>
        <SectionHeading title="Lịch trình hôm nay" />
        {!catalog.itineraryId ? <Text style={ui.body}>Hải trình chưa khả dụng.</Text>
          : !canRead ? <Text style={ui.body}>Tài khoản chưa có quyền xem hải trình.</Text>
            : detail.error ? <ErrorNotice error={detail.error} retry={() => { void detail.refetch(); }} />
              : detail.fetchStatus === 'paused' ? <Text style={ui.body}>Đang chờ kết nối để tải lịch trình.</Text>
                : detail.isLoading ? <ListItemSkeleton count={1} />
                : detail.data?.daysDenied ? <Text style={ui.body}>Không có quyền xem lịch theo ngày.</Text>
                  : today ? <PassengerListItem title={`Ngày ${today.dayNumber} · ${formatDay(today.date)}`}
                    supporting={today.description || stopsForDay(today, detail.data?.stops ?? []).map(stop => stop.portName ?? stop.destinationName).filter(Boolean).join(' · ')}
                    icon="sailing" onPress={() => router.navigate('/itinerary')} />
                    : detail.isSuccess ? <Text style={ui.body}>Chưa xác định được lịch hôm nay theo múi giờ của tàu.</Text> : null}
        {next && canReadActivities && <PassengerListItem title={next.name} supporting={`Hoạt động đã xác nhận · ${dateTime(next.startTime)}`}
          icon="explore" onPress={() => router.push('/passenger-activities')} />}
      </View>}
      {canUseVoyage && <View style={homeStyles.section}><SectionHeading title="Tiện ích chuyến đi" />
        {context.can('CHECKIN_READ') && <PassengerListItem compact title="Thủ tục lên tàu" supporting="" icon="assignment_ind"
          onPress={() => router.push('/check-in')} />}
        {canReadActivities && <PassengerListItem compact title="Hoạt động và tour" supporting="" icon="explore"
          onPress={() => router.push('/passenger-activities')} />}
        {passengerCataloguePermissions.some(context.can) && <PassengerListItem compact title="Dịch vụ trên tàu" supporting="" icon="room_service"
          onPress={() => router.navigate('/services')} />}
      </View>}
      <PassengerListItem compact title="Trung tâm hỗ trợ" supporting="" icon="support_agent" onPress={() => router.push('/support')} />
    </ScrollView>
  </PassengerScaffold>;
}
