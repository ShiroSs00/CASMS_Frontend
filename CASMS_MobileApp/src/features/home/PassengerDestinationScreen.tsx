import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { readPublicModel } from './ship-information';
import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { DetailSkeleton } from '@/components/passenger/PassengerSkeleton';
import { EmptyState, ui } from '@/components/passenger/PassengerUI';
import { useSelectedItinerary } from '@/features/itinerary/itinerary-api';
import { Facts } from '@/features/itinerary/ItineraryUI';
import { formatDay, statusLabel } from '@/features/itinerary/api-format';
import { ErrorNotice, LivePage, Loading, SingleVoyageStatusView } from '@/features/passenger-actions/PassengerActionUI';
import { passengerApi, passengerKey, usePassengerQuery } from '@/features/passenger-actions/passenger-hooks';
import { dateTime, statusText } from '@/features/passenger-actions/passenger-model';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';

export function PassengerDestinationScreen() {
  const catalog = useSelectedItinerary();
  const { voyage, cruise, context, booking } = catalog;
  const cabin = catalog.person;
  const shipId = cruise?.shipId ?? '';
  const scope = JSON.stringify(passengerKey(context.owner, context.auth.session?.signedInAt, shipId, voyage?.bookingPassengerId));
  const [modelScope, setModelScope] = useState('');
  const model = usePassengerQuery(['public-ship-model', shipId], async signal => readPublicModel(
    await api.request(`/ships/${shipId}/public-model`, { signal, authenticated: false }), shipId), 'BOOKING_READ', !!shipId && modelScope === scope);
  const decks = usePassengerQuery(['decks', shipId], signal => passengerApi.decks(shipId, signal), 'DECK_READ', !!shipId);
  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(async () => {
    const tasks: Promise<unknown>[] = [catalog.refetch()];
    if (voyage) tasks.push(booking.refetch());
    if (voyage && context.can('CRUISE_READ')) tasks.push(catalog.refetchCruise());
    if (shipId && context.can('DECK_READ')) tasks.push(decks.refetch());
    if (modelScope === scope && shipId) tasks.push(model.refetch());
    await Promise.allSettled(tasks);
  });
  return <LivePage title="Thông tin chuyến đi" permission="BOOKING_READ" onRefresh={onRefresh}
    refreshing={manualRefreshing}>
    {catalog.voyageStatus === 'resolving' || catalog.voyageStatus === 'switching' ? (
      <DetailSkeleton />
    ) : catalog.voyageStatus !== 'ready' ? (
      <SingleVoyageStatusView
        status={catalog.voyageStatus}
        error={catalog.error}
        paused={catalog.fetchStatus === 'paused'}
        onRetry={onRefresh}
      />
    ) : voyage ? <>
      <ErrorNotice error={booking.error ?? catalog.cruiseError} retry={onRefresh} />
      <Text style={ui.eyebrow}>{voyage.bookingReference}</Text>
      <Text accessibilityRole="header" style={ui.title}>{voyage.cruiseName}</Text>
      {!!cruise?.shipName && <Text style={ui.sectionTitle}>{cruise.shipName}</Text>}
      <Facts items={[
        ['Khởi hành', cruise?.departureDatetime ? dateTime(cruise.departureDatetime) : voyage.startDate ? formatDay(voyage.startDate) : 'Chưa cập nhật'],
        ['Kết thúc', cruise?.returnDatetime ? dateTime(cruise.returnDatetime) : voyage.endDate ? formatDay(voyage.endDate) : 'Chưa cập nhật'],
        ['Trạng thái', statusLabel(cruise?.status ?? voyage.cruiseStatus)],
      ]} />
      <View style={ui.card}>
        <Text accessibilityRole="header" style={ui.sectionTitle}>Cabin của bạn</Text>
        {booking.isLoading && !cabin && <Loading text="Đang tải thông tin cabin…" />}
        <Facts items={[
          ['Hành khách', cabin?.fullName ?? 'Đang xác minh'],
          ['Phòng', cabin?.cabinNumber ?? (cabin?.cabinId ? 'Đã gán, chưa có số phòng' : cabin ? 'Chưa được gán' : 'Chưa xác minh được')],
          ...(cabin?.deckNumber != null ? [['Tầng', String(cabin.deckNumber)] as [string, string]] : []),
          ...(cabin?.cabinType ? [['Hạng cabin', statusText(cabin.cabinType)] as [string, string]] : []),
          ...(cabin?.tourPackageName ? [['Gói đi kèm', cabin.tourPackageName] as [string, string]] : []),
        ]} />
      </View>
      {!!catalog.itineraryId && <PassengerButton label="Xem hải trình" onPress={() => router.dismissTo('/itinerary')} />}
      {!!shipId && <>
        <PassengerButton label="Kiểm tra sơ đồ tàu đã công bố" variant="secondary" onPress={() => { if (modelScope === scope) void model.refetch(); else setModelScope(scope); }} />
        {modelScope === scope && <>
          {model.isLoading && <Loading text="Đang kiểm tra thông tin sơ đồ tàu…" />}
          {model.fetchStatus === 'paused' && <Text style={ui.body}>Đang chờ kết nối để kiểm tra sơ đồ tàu.</Text>}
          {model.error instanceof ApiError && model.error.status === 404 ? <EmptyState title="Sơ đồ tàu chưa được công bố" /> : <ErrorNotice error={model.error} />}
          {!model.error && model.data && <View style={ui.card}>
            <Text style={ui.sectionTitle}>{model.data.manifest.name}</Text>
            <Text style={ui.caption}>Phiên bản công bố: {model.data.manifest.revision}</Text>
            <Text style={ui.body}>Hiện chưa có chế độ xem sơ đồ tương tác trong ứng dụng. Thông tin tầng và cabin được hiển thị bên dưới theo hồ sơ chuyến đi.</Text>
          </View>}
        </>}
      </>}
      {!!shipId && context.can('DECK_READ') && <>
        <Text accessibilityRole="header" style={ui.sectionTitle}>Các tầng trên tàu</Text>
        <ErrorNotice error={decks.error} retry={() => { void decks.refetch(); }} />
        {decks.isLoading && <Loading text="Đang tải thông tin tầng…" />}
        {decks.fetchStatus === 'paused' && <Text style={ui.body}>Đang chờ kết nối để tải thông tin tầng.</Text>}
        {decks.data?.filter(deck => deck.shipId === shipId).sort((a, b) => a.deckNumber - b.deckNumber).map(deck =>
          <View key={deck.deckId} style={ui.card}>
            <Text style={ui.eyebrow}>Tầng {deck.deckNumber}</Text>
            {!!deck.deckName && <Text style={ui.body}>{deck.deckName}</Text>}
          </View>)}
        {decks.isSuccess && !decks.data?.some(deck => deck.shipId === shipId) && <Text style={ui.body}>Thông tin tầng đang được cập nhật.</Text>}
      </>}
    </> : null}
  </LivePage>;
}
