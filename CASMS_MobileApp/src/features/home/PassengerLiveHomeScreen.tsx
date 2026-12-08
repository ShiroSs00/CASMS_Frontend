import { RefreshControl, ScrollView, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImageCard } from '@/components/passenger/PassengerImageCard';
import { PassengerListItem } from '@/components/passenger/PassengerListItem';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { HeroSkeleton, ListItemSkeleton } from '@/components/passenger/PassengerSkeleton';
import { SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand } from '@/constants/ocevie';
import { resolveCruiseMedia, resolveServiceMedia } from '@/constants/passenger-media';
import { formatDay, formatDeviceDateTime, formatDeviceTime, stopsForDay } from '@/features/itinerary/api-format';
import { useLiveItinerary } from '@/features/itinerary/itinerary-api';
import { usePassengerCatalogue } from '@/features/passenger-actions/catalogue-hooks';
import { ErrorNotice, SingleVoyageStatusView } from '@/features/passenger-actions/PassengerActionUI';
import { passengerApi, usePassengerQuery } from '@/features/passenger-actions/passenger-hooks';
import { priceLabel, voyageAllowsActions } from '@/features/passenger-actions/passenger-model';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { useNow } from '@/hooks/use-now';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';

import {
  checkInWindowState,
  homeLifecycleStage,
  isActivityOnDay,
  itineraryToday,
  nextRegisteredActivity,
  voyageLabel,
} from './voyage-home-model';
import { homeStyles, QuickActionGrid, type QuickActionItem, VoyageSummaryCard } from './VoyageHomeParts';

export function PassengerLiveHomeScreen() {
  const nav = usePassengerNavigation();
  const deviceTz = useDeviceTimeZone();
  const { catalog, detail, canRead } = useLiveItinerary();
  const { context, voyage, cruise, booking, person } = catalog;
  const bookingId = voyage?.bookingId ?? '';
  const bookingPassengerId = voyage?.bookingPassengerId ?? '';
  const cruiseId = voyage?.cruiseId ?? '';
  const canReadBooking = context.can('BOOKING_READ');
  const now = useNow(60000);
  const today = itineraryToday(detail.data?.days ?? [], now);
  const next = nextRegisteredActivity(voyage, now);
  const status = cruise?.status ?? voyage?.cruiseStatus;
  const departureDatetime = cruise?.departureDatetime ?? booking.data?.departureDatetime;
  const returnDatetime = cruise?.returnDatetime ?? booking.data?.returnDatetime;
  const canUseVoyage =
    catalog.voyageStatus === 'ready' &&
    voyageAllowsActions(status) &&
    !booking.error &&
    !catalog.error &&
    !!person &&
    !booking.isFetching &&
    !catalog.isFetching;
  const canReadActivities = context.can('ACTIVITY_READ') || context.can('EXCURSION_READ');
  const profile = context.ready ? context.me.data : undefined;
  const paused = context.me.fetchStatus === 'paused' || catalog.fetchStatus === 'paused';

  const checkinQuery = usePassengerQuery(
    ['checkin', bookingPassengerId],
    signal => passengerApi.checkin(bookingPassengerId, signal),
    'CHECKIN_READ',
    catalog.voyageStatus === 'ready' && !!bookingPassengerId && status === 'PUBLISHED',
  );

  const catalogue = usePassengerCatalogue({
    bookingId,
    bookingPassengerId,
    cruiseId,
    enabled: catalog.voyageStatus === 'ready' && voyageAllowsActions(status) && !!bookingPassengerId && !!cruiseId,
  });

  const featuredServices = (catalogue.services ?? [])
    .filter(item => item.status === 'ACTIVE')
    .slice(0, 3);

  const lifecycle = homeLifecycleStage({
    cruiseStatus: status,
    departureDatetime,
    checkinStatus: checkinQuery.error ? undefined : checkinQuery.data?.checkinStatus,
    now,
  });
  const checkInWindow = checkInWindowState(departureDatetime, now);

  const nextIsToday = !!next && isActivityOnDay(next.startTime, today);
  const todayStops = today ? stopsForDay(today, detail.data?.stops ?? []) : [];

  async function refresh() {
    const tasks: Promise<unknown>[] = [context.me.refetch()];
    if (canReadBooking) tasks.push(catalog.refetch());
    if (bookingId && canReadBooking) tasks.push(booking.refetch());
    if (voyage && context.can('CRUISE_READ')) tasks.push(catalog.refetchCruise());
    if (catalog.itineraryId && canRead) tasks.push(detail.refetch());
    if (bookingPassengerId && context.can('CHECKIN_READ') && status === 'PUBLISHED') tasks.push(checkinQuery.refetch());
    if (bookingPassengerId && cruiseId && voyageAllowsActions(status)) tasks.push(catalogue.refetch());
    await Promise.allSettled(tasks);
  }
  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(refresh);

  const quickActions: QuickActionItem[] = [];
  if (voyage && catalog.voyageStatus === 'ready') {
    if (context.can('CHECKIN_READ')) {
      quickActions.push({
        key: 'card',
        label: 'Thẻ hành khách',
        subtitle: 'Nhận thẻ tại quầy',
        icon: 'qr_code_2',
        onPress: () => { nav.openDetail('/passenger-qr'); },
      });
    }
    if (canReadBooking) {
      quickActions.push({
        key: 'spending',
        label: 'Chi tiêu',
        subtitle: 'Hạn mức & sao kê',
        icon: 'account_balance_wallet',
        onPress: () => { nav.openDetail('/spending'); },
      });
      quickActions.push({
        key: 'packages',
        label: 'Quyền lợi',
        subtitle: 'Gói đi kèm',
        icon: 'restaurant',
        onPress: () => { nav.openDetail('/passenger-packages'); },
      });
      quickActions.push({
        key: 'ship',
        label: 'Khám phá tàu',
        subtitle: 'Tàu & cabin',
        icon: 'directions_boat',
        onPress: () => { nav.openDetail('/cruise'); },
      });
    }
  }

  return (
    <PassengerScaffold selected="home">
      <ScrollView
        contentContainerStyle={homeStyles.content}
        refreshControl={<RefreshControl refreshing={manualRefreshing} onRefresh={onRefresh} tintColor={brand.teal} />}>
        <View style={homeStyles.greeting}>
          <Text accessibilityRole="header" style={homeStyles.title}>
            {person?.fullName ?? profile?.fullName ?? profile?.username ?? 'Chuyến đi của bạn'}
          </Text>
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

        {voyage && (
          <>
            <VoyageSummaryCard
              title={voyage.cruiseName}
              ship={
                cruise?.shipName ??
                (person ? booking.data?.shipName : null) ??
                (catalog.cruiseError || booking.error ? 'Chưa tải được thông tin tàu' : 'Chưa có thông tin tàu')
              }
              dates={
                departureDatetime
                  ? formatDeviceDateTime(departureDatetime, deviceTz)
                  : voyage.startDate
                    ? formatDay(voyage.startDate)
                    : 'Đang cập nhật'
              }
              returnDate={
                returnDatetime
                  ? formatDeviceDateTime(returnDatetime, deviceTz)
                  : voyage.endDate
                    ? formatDay(voyage.endDate)
                    : undefined
              }
              label={voyageLabel[status ?? voyage.cruiseStatus]}
              cabin={
                person?.cabinNumber
                  ? `Phòng ${person.cabinNumber}${person.deckNumber != null ? ` · Tầng ${person.deckNumber}` : ''}`
                  : person?.cabinId
                    ? 'Đã gán phòng, chưa có số phòng'
                    : person
                      ? 'Chưa được phân bổ cabin'
                      : undefined
              }
              media={resolveCruiseMedia({
                cruiseId: voyage.cruiseId,
                cruiseStatus: status ?? voyage.cruiseStatus,
                cruiseName: voyage.cruiseName,
              })}
              recyclingKey={`${voyage.bookingId}:${voyage.bookingPassengerId}:${voyage.cruiseId}:${catalog.activationSeq}`}
              onPress={() => { nav.openDetail('/cruise'); }}
              onSwitch={catalog.voyageCount > 1 ? () => { nav.openDetail('/select-voyage'); } : undefined}
            />
            <ErrorNotice error={booking.error ?? catalog.cruiseError} retry={onRefresh} />
            {booking.isLoading && !person && <ListItemSkeleton count={1} />}
            {booking.isSuccess && !booking.error && !person && (
              <Text style={ui.body}>
                Hồ sơ hành khách chưa khớp với chuyến đi hiện tại. Vui lòng tải lại hoặc liên hệ hỗ trợ.
              </Text>
            )}
          </>
        )}

        {voyage && catalog.voyageStatus === 'ready' && lifecycle === 'boarding-ready' && (
          <View style={homeStyles.lifecycleCard}>
            <Text style={homeStyles.lifecycleEyebrow}>THỦ TỤC LÊN TÀU</Text>
            <Text style={ui.sectionTitle}>Hồ sơ đủ điều kiện lên tàu</Text>
            <Text style={ui.body}>
              Bạn đã hoàn tất thủ tục trực tuyến. Việc lên tàu và nhận thẻ hành khách được xác nhận trực tiếp tại quầy.
            </Text>
            {context.can('CHECKIN_READ') && (
              <PassengerButton
                label="Mở thẻ hành khách"
                icon="arrow_forward"
                onPress={() => { nav.openDetail('/passenger-qr'); }}
              />
            )}
          </View>
        )}

        {voyage && catalog.voyageStatus === 'ready' && lifecycle === 'checkin-open' && context.can('CHECKIN_READ') && (
          <View style={homeStyles.lifecycleCard}>
            <Text style={homeStyles.lifecycleEyebrow}>ĐANG MỞ THỦ TỤC</Text>
            <Text style={ui.sectionTitle}>Hoàn tất thủ tục lên tàu</Text>
            <Text style={ui.body}>
              Cửa sổ làm thủ tục trực tuyến đang mở cho đến giờ khởi hành
              {departureDatetime ? ` (${formatDeviceTime(departureDatetime, deviceTz)})` : ''}.
            </Text>
            <PassengerButton
              label="Làm thủ tục lên tàu"
              icon="arrow_forward"
              onPress={() => { nav.openDetail('/check-in'); }}
            />
          </View>
        )}

        {voyage && catalog.voyageStatus === 'ready' && lifecycle === 'checkin-closed' && (
          <View style={[homeStyles.lifecycleCard, homeStyles.lifecycleCardMuted]}>
            <Text style={homeStyles.lifecycleEyebrow}>THỦ TỤC TRỰC TUYẾN ĐÃ ĐÓNG</Text>
            <Text style={ui.sectionTitle}>Đã qua giờ làm thủ tục trực tuyến</Text>
            <Text style={ui.body}>
              Đã qua giờ làm thủ tục trực tuyến. Vui lòng theo dõi thông tin khởi hành hoặc liên hệ quầy dịch vụ hành khách.
            </Text>
            <PassengerButton
              label="Liên hệ hỗ trợ"
              variant="secondary"
              onPress={() => { nav.openDetail('/support'); }}
            />
          </View>
        )}

        {voyage && catalog.voyageStatus === 'ready' && lifecycle === 'pre-departure' && context.can('CHECKIN_READ') && (
          <View style={[homeStyles.lifecycleCard, homeStyles.lifecycleCardMuted]}>
            <Text style={homeStyles.lifecycleEyebrow}>CHUẨN BỊ CHUYẾN ĐI</Text>
            <Text style={ui.sectionTitle}>Thủ tục lên tàu trực tuyến</Text>
            <Text style={ui.body}>
              {checkInWindow.state === 'before-window'
                ? `Thủ tục trực tuyến mở từ ${formatDeviceDateTime(new Date(checkInWindow.opensAtMs).toISOString(), deviceTz)} (3 giờ trước giờ khởi hành).`
                : 'Bạn có thể kiểm tra thông tin hồ sơ và cabin trước khi khởi hành.'}
            </Text>
            <PassengerButton
              label="Xem thủ tục lên tàu"
              variant="secondary"
              onPress={() => { nav.openDetail('/check-in'); }}
            />
          </View>
        )}

        {voyage && catalog.voyageStatus === 'ready' && lifecycle === 'closed' && (
          <View style={[homeStyles.lifecycleCard, homeStyles.lifecycleCardMuted]}>
            <Text style={ui.sectionTitle}>Chuyến đi đã kết thúc</Text>
            <Text style={ui.body}>
              Bạn có thể xem lại lịch trình, quyền lợi và sao kê chi tiêu của hành trình này.
            </Text>
          </View>
        )}

        {quickActions.length > 0 && (
          <View style={homeStyles.section}>
            <SectionHeading title="Tiện ích nhanh" />
            <QuickActionGrid items={quickActions} />
          </View>
        )}

        {voyage && (
          <View style={homeStyles.section}>
            <SectionHeading
              title="Lịch trình hôm nay"
              action={catalog.itineraryId && canRead ? 'Xem toàn bộ' : undefined}
              onPress={catalog.itineraryId && canRead ? () => { nav.openTab('/itinerary'); } : undefined}
            />
            {!catalog.itineraryId ? (
              <Text style={ui.body}>Hải trình chưa khả dụng.</Text>
            ) : !canRead ? (
              <Text style={ui.body}>Tài khoản chưa có quyền xem hải trình.</Text>
            ) : detail.error ? (
              <ErrorNotice error={detail.error} retry={() => { void detail.refetch(); }} />
            ) : detail.fetchStatus === 'paused' ? (
              <Text style={ui.body}>Đang chờ kết nối để tải lịch trình.</Text>
            ) : detail.isLoading ? (
              <ListItemSkeleton count={1} />
            ) : detail.data?.daysDenied ? (
              <Text style={ui.body}>Không có quyền xem lịch theo ngày.</Text>
            ) : today ? (
              <PassengerListItem
                title={
                  today.dayType === 'SEA_DAY'
                    ? `Ngày ${today.dayNumber} · Ngày trên biển`
                    : `Ngày ${today.dayNumber} · ${formatDay(today.date)}`
                }
                supporting={
                  today.description ||
                  todayStops.map(stop => stop.destinationName ?? stop.portName).filter(Boolean).join(' · ') ||
                  (today.dayType === 'SEA_DAY' ? 'Tàu di chuyển trên biển' : 'Xem chi tiết các mốc trong ngày')
                }
                icon="sailing"
                onPress={() => { nav.openTab('/itinerary'); }}
              />
            ) : detail.isSuccess ? (
              <Text style={ui.body}>Chưa có lịch trình cho ngày hôm nay.</Text>
            ) : null}

            {next && nextIsToday && canReadActivities && (
              <PassengerListItem
                title={next.name}
                supporting={`Đã xác nhận hôm nay · ${formatDeviceTime(next.startTime, deviceTz)}`}
                icon="explore"
                onPress={() => { nav.openDetail('/passenger-activities'); }}
              />
            )}
          </View>
        )}

        {voyage && next && !nextIsToday && canReadActivities && (
          <View style={homeStyles.section}>
            <SectionHeading title="Sắp tới" />
            <PassengerListItem
              title={next.name}
              supporting={`Đã xác nhận · ${formatDeviceDateTime(next.startTime, deviceTz)}`}
              icon="explore"
              onPress={() => { nav.openDetail('/passenger-activities'); }}
            />
          </View>
        )}

        {canUseVoyage && featuredServices.length > 0 && (
          <View style={homeStyles.section}>
            <SectionHeading
              title="Trải nghiệm trên tàu"
              action="Xem dịch vụ"
              onPress={() => { nav.openTab('/services'); }}
            />
            {featuredServices.map(service => {
              const media = resolveServiceMedia({
                id: service.id,
                code: service.code,
                categoryName: service.categoryName,
                type: service.type,
                name: service.name,
              });
              return (
                <PassengerImageCard
                  key={service.id}
                  variant="catalog"
                  media={media}
                  recyclingKey={`home-service-${service.id}`}
                  title={service.name}
                  subtitle={service.categoryName ?? undefined}
                  onPress={() => {
                    nav.openDetail({
                      pathname: '/passenger-services',
                      params: { serviceId: service.id, ...(voyage?.bookingId ? { bookingId: voyage.bookingId } : {}) },
                    });
                  }}>
                  <Text style={ui.amountValue}>
                    {priceLabel(service.price, service.currency)}
                    {service.unitCode ? ` / ${service.unitCode}` : ''}
                  </Text>
                </PassengerImageCard>
              );
            })}
          </View>
        )}

        <View style={homeStyles.section}>
          <PassengerListItem
            compact
            title="Trung tâm hỗ trợ"
            supporting="Hướng dẫn hành khách và an toàn trên tàu"
            icon="support_agent"
            onPress={() => { nav.openDetail('/support'); }}
          />
        </View>
      </ScrollView>
    </PassengerScaffold>
  );
}
