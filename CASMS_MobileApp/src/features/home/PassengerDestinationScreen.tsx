import { StyleSheet, Text, View } from 'react-native';

import { OceVieSignatureSurface } from '@/components/passenger/OceVieSignatureSurface';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImageCard } from '@/components/passenger/PassengerImageCard';
import { PassengerMediaGallery } from '@/components/passenger/PassengerMediaGallery';
import { DetailSkeleton } from '@/components/passenger/PassengerSkeleton';
import { SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing } from '@/constants/ocevie';
import {
  resolveCabinGallery,
  resolveServiceMedia,
  resolveShipGallery,
  resolveShipMedia,
} from '@/constants/passenger-media';
import { formatDay, formatDeviceDateTime } from '@/features/itinerary/api-format';
import { useSelectedItinerary } from '@/features/itinerary/itinerary-api';
import { Facts } from '@/features/itinerary/ItineraryUI';
import { usePassengerCatalogue } from '@/features/passenger-actions/catalogue-hooks';
import { ErrorNotice, LivePage, Loading, SingleVoyageStatusView } from '@/features/passenger-actions/PassengerActionUI';
import { passengerApi, usePassengerQuery } from '@/features/passenger-actions/passenger-hooks';
import { statusText, voyageAllowsActions } from '@/features/passenger-actions/passenger-model';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { ApiError } from '@/lib/api';

import { voyageLabel } from './voyage-home-model';

export function PassengerDestinationScreen() {
  const nav = usePassengerNavigation();
  const deviceTz = useDeviceTimeZone();
  const { stackActions } = usePassengerLayout();
  const catalog = useSelectedItinerary();
  const { voyage, cruise, context, booking } = catalog;
  const cabin = catalog.person;
  const shipId = cruise?.shipId ?? '';
  const status = cruise?.status ?? voyage?.cruiseStatus;

  const shipDetail = usePassengerQuery(
    ['ship-detail', shipId],
    signal => passengerApi.shipDetail(shipId, signal),
    'SHIP_READ',
    catalog.voyageStatus === 'ready' && !!shipId,
  );

  const decks = usePassengerQuery(
    ['decks', shipId],
    signal => passengerApi.decks(shipId, signal),
    'DECK_READ',
    catalog.voyageStatus === 'ready' && !!shipId,
  );

  const catalogue = usePassengerCatalogue({
    bookingId: voyage?.bookingId,
    bookingPassengerId: voyage?.bookingPassengerId ?? '',
    cruiseId: voyage?.cruiseId ?? '',
    enabled: catalog.voyageStatus === 'ready' && !!voyage?.bookingPassengerId && !!voyage?.cruiseId,
  });

  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(async () => {
    const tasks: Promise<unknown>[] = [catalog.refetch()];
    if (voyage) tasks.push(booking.refetch());
    if (voyage && context.can('CRUISE_READ')) tasks.push(catalog.refetchCruise());
    if (shipId && context.can('SHIP_READ')) tasks.push(shipDetail.refetch());
    if (shipId && context.can('DECK_READ')) tasks.push(decks.refetch());
    if (voyage?.bookingPassengerId && voyage?.cruiseId) tasks.push(catalogue.refetch());
    await Promise.allSettled(tasks);
  });

  const ship = shipDetail.error ? undefined : shipDetail.data;
  const shipName = ship?.shipName ?? cruise?.shipName ?? booking.data?.shipName ?? null;
  const shipAccessDenied = shipDetail.error instanceof ApiError && shipDetail.error.status === 403;

  const shipSpecs: [string, string][] = [];
  if (ship?.shipTypeName) shipSpecs.push(['Loại tàu', ship.shipTypeName]);
  if (ship?.totalCapacity != null) shipSpecs.push(['Tổng sức chứa', `${ship.totalCapacity.toLocaleString('vi-VN')} người`]);
  if (ship?.totalDecks != null) shipSpecs.push(['Số boong', `${ship.totalDecks} tầng`]);
  if (ship?.lengthMeters != null) shipSpecs.push(['Chiều dài', `${ship.lengthMeters} m`]);
  if (ship?.beamMeters != null) shipSpecs.push(['Chiều rộng', `${ship.beamMeters} m`]);
  if (ship?.productionYear != null) shipSpecs.push(['Năm đóng tàu', String(ship.productionYear)]);
  if (ship?.manufacturerName) shipSpecs.push(['Nhà máy đóng tàu', ship.manufacturerName]);
  if (ship?.origin) shipSpecs.push(['Xuất xứ', ship.origin]);
  if (ship?.commissionDate) shipSpecs.push(['Ngày hạ thủy', formatDay(ship.commissionDate)]);
  if (ship?.engineType) shipSpecs.push(['Động cơ', ship.engineType]);

  const placedExperiences = (catalogue.services ?? [])
    .filter(service => service.status === 'ACTIVE' && (service.placements?.length ?? 0) > 0)
    .slice(0, 6);

  const sortedDecks = (decks.data ?? [])
    .filter(deck => deck.shipId === shipId)
    .sort((a, b) => a.deckNumber - b.deckNumber);

  const cabinStatusText = cabin?.cabinNumber
    ? `Phòng ${cabin.cabinNumber}`
    : cabin?.cabinId
      ? 'Đã gán phòng, chưa có số phòng'
      : cabin
        ? 'Chưa được phân bổ cabin vật lý'
        : 'Chưa xác minh được hồ sơ cabin';

  const cabinFacts: [string, string][] = [
    ['Hành khách', cabin?.fullName ?? 'Đang xác minh'],
    ['Tình trạng cabin', cabinStatusText],
  ];
  if (cabin?.deckNumber != null) cabinFacts.push(['Boong', `Tầng ${cabin.deckNumber}`]);
  if (cabin?.cabinType) cabinFacts.push(['Hạng cabin', statusText(cabin.cabinType)]);
  if (cabin?.tourPackageName) cabinFacts.push(['Gói đi kèm', cabin.tourPackageName]);

  return (
    <LivePage title="Khám phá tàu" permission="BOOKING_READ" onRefresh={onRefresh} refreshing={manualRefreshing}>
      {catalog.voyageStatus === 'resolving' || catalog.voyageStatus === 'switching' ? (
        <DetailSkeleton />
      ) : catalog.voyageStatus !== 'ready' ? (
        <SingleVoyageStatusView
          status={catalog.voyageStatus}
          error={catalog.error}
          paused={catalog.fetchStatus === 'paused'}
          onRetry={onRefresh}
        />
      ) : voyage ? (
        <>
          <ErrorNotice error={booking.error ?? catalog.cruiseError} retry={onRefresh} />

          <PassengerImageCard
            variant="hero"
            media={resolveShipMedia({
              shipId,
              shipTypeId: ship?.shipTypeId,
              shipName,
              cruiseId: voyage.cruiseId,
              cruiseStatus: status ?? voyage.cruiseStatus,
            })}
            recyclingKey={`ship-hero-${shipId || voyage.cruiseId}`}
            title={shipName ?? voyage.cruiseName}
            subtitle={shipName ? voyage.cruiseName : undefined}
            badge={{
              label: voyageLabel[status ?? voyage.cruiseStatus],
              backgroundColor: brand.midnight,
              textColor: brand.pearl,
            }}>
            <Facts
              items={[
                [
                  'Khởi hành',
                  cruise?.departureDatetime
                    ? formatDeviceDateTime(cruise.departureDatetime, deviceTz)
                    : voyage.startDate
                      ? formatDay(voyage.startDate)
                      : 'Đang cập nhật',
                ],
                [
                  'Kết thúc',
                  cruise?.returnDatetime
                    ? formatDeviceDateTime(cruise.returnDatetime, deviceTz)
                    : voyage.endDate
                      ? formatDay(voyage.endDate)
                      : 'Đang cập nhật',
                ],
              ]}
            />
            {!!shipId && (
              <OceVieSignatureSurface variant="ship-explorer" compact>
                <Text style={styles.explorerEyebrow}>KHÁM PHÁ KHÔNG GIAN 3D</Text>
                <Text style={styles.explorerCopy}>
                  Quan sát bố cục các boong và vị trí tiện ích trên con tàu bằng mô hình tương tác.
                </Text>
                <PassengerButton
                  label="Khám phá tàu 3D"
                  icon="directions_boat"
                  onPress={() => { nav.openDetail('/ship-explorer'); }}
                />
              </OceVieSignatureSurface>
            )}
          </PassengerImageCard>

          <View style={styles.section}>
            <SectionHeading title="Hình ảnh không gian tàu" />
            <PassengerMediaGallery
              items={resolveShipGallery({
                shipId,
                shipTypeId: ship?.shipTypeId,
                shipName,
              })}
              aspectRatio={16 / 9}
              recyclingPrefix={`ship-gallery-${shipId || voyage.cruiseId}`}
              title={shipName ?? voyage.cruiseName}
            />
          </View>

          {!!shipId && context.can('SHIP_READ') && (
            <View style={styles.section}>
              <SectionHeading title="Thông tin về tàu" />
              {shipDetail.isLoading && <Loading text="Đang tải thông số con tàu…" />}
              {!shipAccessDenied && shipDetail.error && (
                <ErrorNotice error={shipDetail.error} retry={() => { void shipDetail.refetch(); }} />
              )}
              {shipSpecs.length > 0 && <Facts items={shipSpecs} />}
              {shipDetail.isSuccess && shipSpecs.length === 0 && (
                <Text style={ui.body}>Thông số chi tiết của tàu đang được cập nhật.</Text>
              )}
            </View>
          )}

          <View style={styles.section}>
            <SectionHeading title="Cabin của bạn" />
            {booking.isLoading && !cabin ? (
              <Loading text="Đang tải thông tin cabin…" />
            ) : (
              <View style={styles.cabinCard}>
                <PassengerMediaGallery
                  items={resolveCabinGallery(cabin?.cabinType)}
                  aspectRatio={16 / 9}
                  recyclingPrefix={`cabin-gallery-${cabin?.bookingPassengerId ?? voyage.bookingPassengerId}`}
                  title={cabin?.cabinNumber ? `Cabin ${cabin.cabinNumber}` : 'Cabin hành khách'}
                />
                <View style={styles.cabinHeaderRow}>
                  <View style={styles.cabinTitleWrap}>
                    <Text style={styles.cabinTitle}>
                      {cabin?.cabinNumber ? `Cabin ${cabin.cabinNumber}` : 'Cabin hành khách'}
                    </Text>
                    {!!cabin?.cabinType && <Text style={ui.caption}>{statusText(cabin.cabinType)}</Text>}
                  </View>
                  {cabin?.deckNumber != null && (
                    <View style={styles.cabinDeckPill}>
                      <Text style={styles.cabinDeckPillText}>Tầng {cabin.deckNumber}</Text>
                    </View>
                  )}
                </View>
                <Facts items={cabinFacts} />
              </View>
            )}
          </View>

          {placedExperiences.length > 0 && (
            <View style={styles.section}>
              <SectionHeading
                title="Khám phá trên tàu"
                action="Tất cả dịch vụ"
                onPress={() => { nav.openTab('/services'); }}
              />
              {placedExperiences.map(service => {
                const media = resolveServiceMedia({
                  id: service.id,
                  code: service.code,
                  categoryName: service.categoryName,
                  type: service.type,
                  name: service.name,
                });
                const locationText = service.placements
                  ?.map(p => (p.areaName ? `${p.deckName} · ${p.areaName}` : p.deckName))
                  .join(' / ');
                return (
                  <PassengerImageCard
                    key={service.id}
                    variant="catalog"
                    media={media}
                    recyclingKey={`ship-exp-${service.id}`}
                    title={service.name}
                    subtitle={locationText}
                    badge={
                      service.categoryName
                        ? { label: service.categoryName, backgroundColor: brand.midnight, textColor: brand.pearl }
                        : undefined
                    }
                    onPress={() => { nav.openTab('/services'); }}>
                    {!!service.description && (
                      <Text style={ui.body} numberOfLines={2}>{service.description}</Text>
                    )}
                  </PassengerImageCard>
                );
              })}
            </View>
          )}

          {!!shipId && context.can('DECK_READ') && (
            <View style={styles.section}>
              <SectionHeading title="Các boong trên tàu" />
              <ErrorNotice error={decks.error} retry={() => { void decks.refetch(); }} />
              {decks.isLoading && <Loading text="Đang tải danh mục boong…" />}
              {decks.fetchStatus === 'paused' && (
                <Text style={ui.body}>Đang chờ kết nối để tải thông tin boong tàu.</Text>
              )}
              {sortedDecks.length > 0 && (
                <View style={styles.deckList}>
                  {sortedDecks.map(deck => (
                    <View key={deck.deckId} style={styles.deckRow}>
                      <View style={styles.deckBadge}>
                        <Text style={styles.deckNumber}>Tầng {deck.deckNumber}</Text>
                      </View>
                      <Text style={styles.deckName}>{deck.deckName || `Boong số ${deck.deckNumber}`}</Text>
                    </View>
                  ))}
                </View>
              )}
              {decks.isSuccess && sortedDecks.length === 0 && (
                <Text style={ui.body}>Danh mục boong tàu đang được cập nhật.</Text>
              )}
            </View>
          )}

          <View style={[styles.actions, stackActions && styles.actionsStacked]}>
            {!!catalog.itineraryId && (
              <View style={stackActions ? undefined : styles.actionHalf}>
                <PassengerButton label="Xem lịch trình" onPress={() => { nav.dismissToTab('/itinerary'); }} />
              </View>
            )}
            {voyageAllowsActions(status) && (
              <View style={stackActions ? undefined : styles.actionHalf}>
                <PassengerButton label="Dịch vụ trên tàu" variant="secondary" onPress={() => { nav.openTab('/services'); }} />
              </View>
            )}
          </View>
        </>
      ) : null}
    </LivePage>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  explorerEyebrow: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 1,
    color: brand.tealLight,
  },
  explorerCopy: {
    fontSize: 13,
    lineHeight: 19,
    color: '#D7E3EA',
  },
  cabinCard: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: spacing.md,
  },
  cabinHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cabinTitleWrap: { flex: 1, gap: 2 },
  cabinTitle: { fontSize: 17, lineHeight: 23, fontWeight: '700', color: brand.navy },
  cabinDeckPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: brand.midnight,
  },
  cabinDeckPillText: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: brand.pearl },
  deckList: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    overflow: 'hidden',
  },
  deckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: lightTheme.divider,
  },
  deckBadge: {
    minWidth: 72,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: brand.tealSoft,
    alignItems: 'center',
  },
  deckNumber: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: brand.tealDark },
  deckName: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: brand.navy },
  actions: { flexDirection: 'row', gap: spacing.sm },
  actionsStacked: { flexDirection: 'column' },
  actionHalf: { flex: 1 },
});
