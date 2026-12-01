import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { OceVieSignatureSurface } from '@/components/passenger/OceVieSignatureSurface';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { useSelectedItinerary } from '@/features/itinerary/itinerary-api';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { useNow } from '@/hooks/use-now';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { ApiError, getApiUrl } from '@/lib/api';

import { remainingClaimSeconds } from './card-contracts';
import { ErrorNotice, LivePage, Loading, SingleVoyageStatusView } from './PassengerActionUI';
import { passengerApi, usePassengerAction, usePassengerQuery } from './passenger-hooks';
import { voyageAllowsActions } from './passenger-model';

export function PassengerCardScreen() {
  const catalog = useSelectedItinerary();
  return (
    <CardWorkspace
      key={`${getApiUrl()}:${catalog.context.owner}:${catalog.context.auth.session?.signedInAt}:${catalog.activationSeq}:${catalog.voyage?.bookingPassengerId ?? ''}`}
      catalog={catalog}
    />
  );
}

function CardWorkspace({ catalog }: { catalog: ReturnType<typeof useSelectedItinerary> }) {
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const deviceTz = useDeviceTimeZone();
  const { context, voyage, person, booking, cruise } = catalog;
  const requested = typeof bookingId === 'string' ? bookingId.trim().toLowerCase() : '';
  const routeMismatch = !!requested && !!voyage?.bookingId && requested !== voyage.bookingId.toLowerCase();
  const id = !routeMismatch ? voyage?.bookingPassengerId ?? '' : '';
  const status = usePassengerQuery(['checkin', id], signal => passengerApi.checkin(id, signal), 'CHECKIN_READ', !!id);
  const card = usePassengerQuery(['card-status', voyage?.bookingId, voyage?.cruiseId, id], signal => passengerApi.cardStatus(id, signal), 'CHECKIN_READ', !!id);
  const action = usePassengerAction<void>();
  const [claim, setClaim] = useState<Awaited<ReturnType<typeof passengerApi.cardClaim>>>();
  const [assignmentConfirmed, setAssigned] = useState(false);
  const assigned = (!card.error && card.data?.status === 'ASSIGNED') || assignmentConfirmed;
  const [expired, setExpired] = useState(false);
  const { width } = useWindowDimensions();
  const generation = useRef(0);
  const locked = useRef(false);
  const now = useNow();

  useFocusEffect(
    useCallback(() => {
      const ref = generation;
      return () => {
        ref.current++;
        setClaim(undefined);
      };
    }, []),
  );

  useEffect(() => {
    const ref = generation;
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        generation.current++;
        setClaim(undefined);
      }
    });
    return () => {
      ref.current++;
      listener.remove();
    };
  }, []);

  const remaining = claim ? remainingClaimSeconds(claim.expiresAt, now) : 0;
  useEffect(() => {
    if (!claim) return;
    const timer = setTimeout(() => {
      setClaim(undefined);
      setExpired(true);
    }, Math.max(0, Date.parse(claim.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [claim]);

  const closedVoyage = !voyageAllowsActions(cruise?.status ?? voyage?.cruiseStatus);
  const eligible =
    !closedVoyage &&
    context.ready &&
    context.can('CHECKIN_READ') &&
    !!person &&
    !booking.error &&
    !catalog.error &&
    !catalog.isFetching &&
    !booking.isFetching &&
    !status.error &&
    !status.isFetching &&
    status.data?.checkinStatus === 'BoardingReady' &&
    !card.error &&
    !card.isFetching &&
    card.data?.status === 'NOT_ASSIGNED' &&
    !assigned;

  async function requestClaim() {
    if (!eligible || locked.current || assigned) return;
    locked.current = true;
    setClaim(undefined);
    setExpired(false);
    const version = ++generation.current;
    try {
      await action.mutateAsync(async assertCurrent => {
        const latest = await passengerApi.checkin(id);
        const currentCard = await passengerApi.cardStatus(id);
        assertCurrent();
        if (currentCard.status === 'ASSIGNED') {
          if (version === generation.current) setAssigned(true);
          return;
        }
        if (currentCard.status !== 'NOT_ASSIGNED') throw new Error('Thẻ chưa khả dụng trong chuyến này.');
        if (version !== generation.current || latest.checkinStatus !== 'BoardingReady') {
          throw new Error('Hồ sơ nhận thẻ đã thay đổi. Vui lòng kiểm tra lại.');
        }
        const result = await passengerApi.cardClaim(id);
        assertCurrent();
        if (version === generation.current) setClaim(result);
      });
    } catch (error) {
      if (version === generation.current && error instanceof ApiError && error.code === 'PASSENGER_CARD_ALREADY_ASSIGNED') {
        setAssigned(true);
      }
    } finally {
      locked.current = false;
    }
  }

  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(async () => {
    setClaim(undefined);
    const tasks: Promise<unknown>[] = [catalog.refetch()];
    if (id) {
      tasks.push(card.refetch(), status.refetch());
    }
    await Promise.allSettled(tasks);
  });

  const cardStatusLabel = assigned
    ? 'Đã cấp thẻ vật lý'
    : card.data?.status === 'UNAVAILABLE'
      ? 'Chưa khả dụng'
      : eligible
        ? 'Sẵn sàng nhận thẻ'
        : 'Chưa cấp thẻ';

  return (
    <LivePage title="Thẻ hành khách" permission="CHECKIN_READ" onRefresh={onRefresh} refreshing={manualRefreshing}>
      {catalog.voyageStatus !== 'ready' || routeMismatch ? (
        <SingleVoyageStatusView
          status={catalog.voyageStatus}
          error={catalog.error}
          paused={catalog.fetchStatus === 'paused'}
          routeMismatch={routeMismatch}
          onRetry={() => { void catalog.refetch(); }}
        />
      ) : (
        <>
          <ErrorNotice
            error={booking.error ?? card.error ?? status.error}
            retry={() => {
              void catalog.refetch();
              if (id) {
                void status.refetch();
                void card.refetch();
              }
            }}
          />
          {booking.isLoading || status.isLoading || card.isLoading ? <Loading text="Đang xác minh trạng thái thẻ…" /> : null}
          {card.fetchStatus === 'paused' && <Text style={ui.body}>Đang chờ kết nối để xác minh thẻ.</Text>}

          {voyage && (
            <OceVieSignatureSurface variant="passenger-identity">
              <View style={styles.identityTop}>
                <OceVieBrand variant="horizontal" dark scale={0.82} />
                <View style={styles.statusChip}>
                  <Text style={styles.statusChipText}>{cardStatusLabel}</Text>
                </View>
              </View>
              <View style={styles.identityBody}>
                <Text style={styles.passengerName}>{person?.fullName ?? 'Đang xác minh hành khách'}</Text>
                <Text style={styles.voyageMeta}>{cruise?.shipName ?? voyage.cruiseName}</Text>
                <Text style={styles.cabinMeta}>
                  {person?.cabinNumber
                    ? `Phòng ${person.cabinNumber}${person.deckNumber != null ? ` · Tầng ${person.deckNumber}` : ''}`
                    : 'Chưa có số phòng'}
                </Text>
              </View>
            </OceVieSignatureSurface>
          )}

          {assigned ? (
            <View style={styles.assignedCard}>
              <MaterialIcon name="check_circle" color={statusColors.success.foreground} size={24} />
              <View style={styles.assignedCopy}>
                <Text accessibilityLiveRegion="polite" style={styles.assignedTitle}>
                  Thẻ hành khách đã được cấp
                </Text>
                <Text style={ui.body}>
                  {card.data?.confirmedAt
                    ? `Xác nhận cấp thẻ lúc ${formatDeviceDateTime(card.data.confirmedAt, deviceTz)}. `
                    : ''}
                  Sử dụng thẻ vật lý khi sử dụng dịch vụ trên tàu. Liên hệ quầy dịch vụ nếu cần hỗ trợ về thẻ.
                </Text>
              </View>
            </View>
          ) : card.data?.status === 'UNAVAILABLE' && !card.error ? (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Thẻ chưa khả dụng</Text>
              <Text style={ui.body}>
                Thẻ hành khách chưa khả dụng trong chuyến đi này. Vui lòng liên hệ quầy dịch vụ để được hỗ trợ.
              </Text>
            </View>
          ) : !eligible ? (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Chưa đủ điều kiện yêu cầu mã nhận thẻ</Text>
              <Text style={ui.body}>
                {closedVoyage && voyage
                  ? 'Chuyến đã kết thúc hoặc bị hủy. Thông tin thẻ chỉ có thể xem lại.'
                  : 'Hoàn tất thủ tục lên tàu để yêu cầu mã QR nhận thẻ hành khách tại quầy.'}
              </Text>
            </View>
          ) : (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Mã QR nhận thẻ tại quầy</Text>
              <Text style={ui.caption}>
                Đây là mã nhận thẻ hành khách vật lý tại quầy lễ tân, không phải thẻ lên tàu.
              </Text>
              <ErrorNotice error={action.error} />

              {claim && remaining > 0 ? (
                <View style={styles.qrFrame}>
                  <View
                    accessible
                    accessibilityLabel="Mã QR nhận thẻ hành khách. Đưa mã này cho nhân viên tại quầy.">
                    <QRCode
                      value={claim.code}
                      size={Math.max(140, Math.min(240, width - 136))}
                      quietZone={16}
                      color={brand.midnight}
                      backgroundColor={brand.white}
                    />
                  </View>
                  <Text style={styles.countdown}>Còn hiệu lực {remaining} giây</Text>
                </View>
              ) : expired ? (
                <View style={styles.noticeBox}>
                  <Text accessibilityLiveRegion="polite" style={styles.noticeText}>
                    Mã nhận thẻ đã hết hạn. Hãy yêu cầu mã mới khi bạn sẵn sàng xuất trình tại quầy.
                  </Text>
                </View>
              ) : (
                <Text style={ui.body}>
                  Khi sẵn sàng đến quầy dịch vụ hành khách, nhấn nút bên dưới để tạo mã nhận thẻ ngắn hạn.
                </Text>
              )}

              <PassengerButton
                label={claim || expired ? 'Yêu cầu mã mới' : 'Yêu cầu mã nhận thẻ'}
                disabled={!eligible}
                loading={action.isPending}
                onPress={() => { void requestClaim(); }}
              />
            </View>
          )}
        </>
      )}
    </LivePage>
  );
}

const styles = StyleSheet.create({
  identityCard: {
    backgroundColor: brand.midnight,
    borderRadius: controls.cardRadius,
    padding: spacing.lg,
    gap: spacing.md,
    borderWidth: 1,
    borderColor: '#163854',
  },
  identityTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  statusChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(212, 175, 55, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(212, 175, 55, 0.45)',
  },
  statusChipText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: brand.gold },
  identityBody: { gap: 4 },
  passengerName: { fontSize: 21, lineHeight: 28, fontWeight: '700', color: brand.pearl },
  voyageMeta: { fontSize: 14, lineHeight: 20, color: '#C9D8E2' },
  cabinMeta: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: brand.tealLight },
  assignedCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: controls.cardRadius,
    backgroundColor: statusColors.success.background,
  },
  assignedCopy: { flex: 1, gap: 4 },
  assignedTitle: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: statusColors.success.foreground },
  qrFrame: {
    alignItems: 'center',
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.md,
    borderRadius: 16,
    backgroundColor: brand.white,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    gap: spacing.md,
  },
  countdown: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    color: brand.navy,
    fontVariant: ['tabular-nums'],
  },
  noticeBox: {
    backgroundColor: statusColors.warning.background,
    borderRadius: 12,
    padding: spacing.md,
  },
  noticeText: { fontSize: 13, lineHeight: 19, color: statusColors.warning.foreground },
});
