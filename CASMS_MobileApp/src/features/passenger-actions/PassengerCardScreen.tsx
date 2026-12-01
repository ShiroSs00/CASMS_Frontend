import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import QRCode from 'react-native-qrcode-svg';
import { brand, spacing } from '@/constants/ocevie';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { ui } from '@/components/passenger/PassengerUI';
import { useSelectedItinerary } from '@/features/itinerary/itinerary-api';
import { useNow } from '@/hooks/use-now';
import { ApiError, getApiUrl } from '@/lib/api';
import { LivePage, ErrorNotice, Loading, SingleVoyageStatusView } from './PassengerActionUI';
import { passengerApi, usePassengerAction, usePassengerQuery } from './passenger-hooks';
import { remainingClaimSeconds } from './card-contracts';
import { voyageAllowsActions } from './passenger-model';

export function PassengerCardScreen() {
  const catalog = useSelectedItinerary();
  return <CardWorkspace key={`${getApiUrl()}:${catalog.context.owner}:${catalog.context.auth.session?.signedInAt}:${catalog.activationSeq}:${catalog.voyage?.bookingPassengerId ?? ''}`} catalog={catalog} />;
}
function CardWorkspace({ catalog }: { catalog: ReturnType<typeof useSelectedItinerary> }) {
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const { context, voyage, person, booking, cruise } = catalog;
  const requested = typeof bookingId === 'string' ? bookingId.trim().toLowerCase() : '';
  const routeMismatch = !!requested && !!voyage?.bookingId && requested !== voyage.bookingId.toLowerCase();
  const id = !routeMismatch ? voyage?.bookingPassengerId ?? '' : '';
  const status = usePassengerQuery(['checkin', id], signal => passengerApi.checkin(id, signal), 'CHECKIN_READ', !!id);
  const card = usePassengerQuery(['card-status', voyage?.bookingId, voyage?.cruiseId, id], signal => passengerApi.cardStatus(id, signal), 'CHECKIN_READ', !!id);
  const action = usePassengerAction<void>();
  const [claim, setClaim] = useState<Awaited<ReturnType<typeof passengerApi.cardClaim>>>();
  const [assignmentConfirmed, setAssigned] = useState(false);
  const assigned = !card.error && card.data?.status === 'ASSIGNED' || assignmentConfirmed;
  const [expired, setExpired] = useState(false);
  const { width } = useWindowDimensions();
  const generation = useRef(0);
  const locked = useRef(false);
  const now = useNow();
  useFocusEffect(useCallback(() => {
    const ref = generation;
    return () => { ref.current++; locked.current = false; setClaim(undefined); };
  }, []));
  useEffect(() => {
    const ref = generation;
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') { generation.current++; locked.current = false; setClaim(undefined); }
    });
    return () => { ref.current++; listener.remove(); };
  }, []);
  const remaining = claim ? remainingClaimSeconds(claim.expiresAt, now) : 0;
  useEffect(() => { if (!claim) return; const timer = setTimeout(() => { setClaim(undefined); setExpired(true); }, Math.max(0, Date.parse(claim.expiresAt) - Date.now())); return () => clearTimeout(timer); }, [claim]);
  const closedVoyage = !voyageAllowsActions(cruise?.status ?? voyage?.cruiseStatus);
  const eligible = !closedVoyage && context.ready && context.can('CHECKIN_READ') && !!person && !booking.error && !catalog.error && !catalog.isFetching && !booking.isFetching
    && !status.error && !status.isFetching && status.data?.checkinStatus === 'BoardingReady'
    && !card.error && !card.isFetching && card.data?.status === 'NOT_ASSIGNED' && !assigned;
  async function requestClaim() {
    if (!eligible || locked.current || assigned) return;
    locked.current = true; setClaim(undefined); setExpired(false);
    const version = ++generation.current;
    try {
      await action.mutateAsync(async assertCurrent => {
        const latest = await passengerApi.checkin(id);
        const currentCard = await passengerApi.cardStatus(id);
        assertCurrent();
        if (currentCard.status === 'ASSIGNED') { if (version === generation.current) setAssigned(true); return; }
        if (currentCard.status !== 'NOT_ASSIGNED') throw new Error('Thẻ chưa khả dụng trong chuyến này.');
        if (version !== generation.current || latest.checkinStatus !== 'BoardingReady') throw new Error('Hồ sơ nhận thẻ đã thay đổi. Vui lòng kiểm tra lại.');
        const result = await passengerApi.cardClaim(id);
        assertCurrent();
        if (version === generation.current) setClaim(result);
      });
    } catch (error) {
      if (version === generation.current && error instanceof ApiError && error.code === 'PASSENGER_CARD_ALREADY_ASSIGNED') setAssigned(true);
    } finally { if (version === generation.current) locked.current = false; }
  }
  return <LivePage title="Thẻ hành khách" permission="CHECKIN_READ" onRefresh={() => { setClaim(undefined); void card.refetch(); void status.refetch(); void catalog.refetch(); }} refreshing={card.isRefetching || status.isRefetching}>
    {catalog.voyageStatus !== 'ready' || routeMismatch ? (
      <SingleVoyageStatusView
        status={catalog.voyageStatus}
        error={catalog.error}
        paused={catalog.fetchStatus === 'paused'}
        routeMismatch={routeMismatch}
        onRetry={() => { void catalog.refetch(); }}
      />
    ) : <>
      <ErrorNotice error={booking.error ?? card.error ?? status.error} retry={() => { void catalog.refetch(); if (id) { void status.refetch(); void card.refetch(); } }} />
      {booking.isLoading || status.isLoading || card.isLoading ? <Loading /> : null}
      {card.fetchStatus === 'paused' && <Text style={ui.body}>Đang chờ kết nối để xác minh thẻ.</Text>}
      {voyage && <View style={ui.card}>
        <Text style={ui.sectionTitle}>{person?.fullName ?? 'Đang xác minh hành khách'}</Text>
        <Text style={ui.body}>{voyage.cruiseName}</Text>
        {!!cruise?.shipName && <Text style={ui.body}>{cruise.shipName}</Text>}
        <Text style={ui.body}>{person?.cabinNumber ? 'Phòng ' + person.cabinNumber : 'Chưa có thông tin phòng'}</Text>
      </View>}
      {!eligible && !assigned && <Text style={ui.body}>{closedVoyage && voyage ? 'Chuyến đã kết thúc hoặc bị hủy. Thông tin thẻ chỉ có thể xem lại.' : 'Hoàn tất thủ tục lên tàu để yêu cầu mã nhận thẻ hành khách.'}</Text>}
      {card.data?.status === 'NOT_ASSIGNED' && !card.error && <Text style={ui.body}>Chưa cấp thẻ hành khách.</Text>}
      {card.data?.status === 'UNAVAILABLE' && <Text style={ui.body}>Thẻ chưa khả dụng trong chuyến này.</Text>}
      {assigned ? <Text accessibilityLiveRegion="polite" style={ui.body}>Hồ sơ này đã được cấp thẻ.{card.data?.confirmedAt ? ` Xác nhận lúc ${new Date(card.data.confirmedAt).toLocaleString('vi-VN')}.` : ''} Liên hệ quầy nếu cần kiểm tra thẻ.</Text> : <>
        <ErrorNotice error={action.error} />
        {eligible && !claim && !expired && <Text style={ui.body}>Bạn chưa có mã nhận thẻ đang hiển thị. Yêu cầu mã khi sẵn sàng đến quầy.</Text>}
        {eligible && claim && remaining > 0 && <View style={[ui.card, { alignItems: 'center', padding: spacing.xxl, backgroundColor: brand.white }]}>
          <View accessible accessibilityLabel="Mã QR nhận thẻ hành khách. Đưa mã này cho nhân viên tại quầy.">
            <QRCode value={claim.code} size={Math.max(120, Math.min(260, width - 128))} quietZone={16} color={brand.midnight} backgroundColor={brand.white} />
          </View>
          <Text style={ui.body}>Còn hiệu lực {remaining} giây.</Text>
        </View>}
        {expired && <Text accessibilityLiveRegion="polite" style={ui.body}>Mã đã hết hạn. Yêu cầu mã mới để tiếp tục nhận thẻ.</Text>}
        <Text style={ui.body}>Đến quầy dịch vụ hành khách và đưa mã QR cho nhân viên. Mã mới sẽ thay thế mã trước đó.</Text>
        {card.data?.status === 'NOT_ASSIGNED' && !card.error && <PassengerButton label={claim || expired ? 'Yêu cầu mã mới' : 'Yêu cầu mã nhận thẻ'} disabled={!eligible}
          loading={action.isPending} onPress={() => { void requestClaim(); }} />
        }
      </>}
    </>}
  </LivePage>;
}
