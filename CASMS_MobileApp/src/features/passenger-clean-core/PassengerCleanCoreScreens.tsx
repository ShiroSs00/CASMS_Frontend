import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';
import {
  type LayoutChangeEvent,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';

import { resolveDestinationMedia, resolveVoyageHeroMedia } from '../../assets/media';
import { resolveImageSource } from '../../assets/media-source';
import {
  TactilePressable,
  VoyageLoadingSkeleton,
  staggerDelay,
} from '@/components/motion/MotionPrimitives';
import { HorizonLineReveal, JourneyPathConnector } from '@/components/motion/OceVieMotifs';
import { motion } from '@/constants/motion';
import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import {
  ActionRow,
  EmptyState,
  SectionHeading,
  ui,
} from '@/components/passenger/PassengerUI';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { spacing } from '@/constants/ocevie';
import {
  EditorialCarouselCard,
  LuxuryImageHero,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
  radii,
  space,
  typography,
  useThemeTokens,
} from '@/design-system';
import { useAuth } from '@/features/auth/session-store';
import { checkinStatusLabel, deckDisplayLabel } from '@/lib/display-labels';
import { formatEditorialTimePair, parseVoyageTitle } from '@/lib/voyage-title';

import {
  timingStatusLabel,
  tripStatusLabel,
} from './passenger-clean-core-api';
import {
  useActiveBookingId,
  usePassengerHomeQuery,
  usePassengerScope,
  usePassengerTripsQuery,
  useTripDetailQuery,
} from './passenger-clean-core-hooks';
import { formatVietnamDateTime, resolveNextStop } from './passenger-services-model';
import { OfflineCacheBanner } from './OfflineCacheBanner';
import { setScopedBookingId } from './passenger-trip-store';
import { ErrorBlock, isSameLiveScope, timingTone, tripStatusTone } from './passenger-screen-helpers';

export { CleanCoreAccountScreen } from './PassengerAccountScreen';
export { CleanCoreBookingDetailScreen, CleanCoreBookingsListScreen } from './PassengerBookingsScreens';

function ActionDockItem({
  icon,
  label,
  iconBg,
  iconColor,
  onPress,
}: {
  icon: MaterialIconName;
  label: string;
  iconBg: string;
  iconColor: string;
  onPress: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <TactilePressable
      accessibilityRole="button"
      accessibilityLabel={label}
      haptic="selection"
      scaleTo={0.94}
      onPress={onPress}
      style={styles.dockItem}>
      <View style={[styles.dockIconWrap, { backgroundColor: iconBg }]}>
        <MaterialIcon name={icon} color={iconColor} size={23} />
      </View>
      <Text style={[styles.dockLabel, { color: colors.textPrimary }]} numberOfLines={1}>
        {label}
      </Text>
    </TactilePressable>
  );
}

export function CleanCoreHomeScreen() {
  const router = useRouter();
  const { colors, elevation } = useThemeTokens();
  const reduced = useMotionPreference();
  const home = usePassengerHomeQuery();
  const trips = usePassengerTripsQuery();
  const bookingId = useActiveBookingId();
  const detail = useTripDetailQuery(bookingId);

  const scrollY = useSharedValue(0);
  const heroStickyThreshold = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: event => {
      scrollY.value = event.contentOffset.y;
    },
  });

  useEffect(() => {
    heroStickyThreshold.set(0);
  }, [bookingId, heroStickyThreshold]);

  function handleHeroLayout(event: LayoutChangeEvent) {
    const { y, height } = event.nativeEvent.layout;
    if (height > 0) {
      heroStickyThreshold.set(Math.max(120, y + height - 36));
    }
  }

  const heroScrollStyle = useAnimatedStyle(() => {
    if (reduced) return {};
    return {
      opacity: interpolate(scrollY.value, [0, 220], [1, 0.88], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(scrollY.value, [0, 220], [1, 0.985], Extrapolation.CLAMP) },
      ],
    };
  });

  const stickyHeaderStyle = useAnimatedStyle(() => {
    const threshold = heroStickyThreshold.value;
    if (threshold <= 0) {
      return { opacity: 0, transform: [{ translateY: 0 }] };
    }
    const opacity = interpolate(
      scrollY.value,
      [threshold, threshold + 28],
      [0, 1],
      Extrapolation.CLAMP,
    );
    return {
      opacity,
      transform: [
        {
          translateY: reduced
            ? 0
            : interpolate(scrollY.value, [threshold, threshold + 28], [-8, 0], Extrapolation.CLAMP),
        },
      ],
    };
  });

  const refreshing = home.isFetching || trips.isFetching || detail.isFetching;
  function onRefresh() {
    void home.refetch();
    void trips.refetch();
    if (bookingId) void detail.refetch();
  }

  const trip = detail.data;
  const matchedHomeCard = bookingId && home.data?.currentTrip?.bookingId.toLowerCase() === bookingId.toLowerCase()
    ? home.data.currentTrip
    : null;
  const nextStopInfo = resolveNextStop(trip?.itinerary ?? []);
  const isBooker = trip?.isBooker ?? matchedHomeCard?.isBooker ?? false;

  const isOfflineCached = home.fromOfflineCache || trips.fromOfflineCache || detail.fromOfflineCache;
  const latestCachedAtMs = detail.cachedAtMs ?? home.cachedAtMs ?? trips.cachedAtMs ?? null;
  const activeStaleNotice = detail.staleNotice ?? home.staleNotice ?? trips.staleNotice ?? null;

  const activeCruiseStatus = trip?.cruiseStatus ?? matchedHomeCard?.cruiseStatus;
  const heroTone = tripStatusTone(activeCruiseStatus);
  const tripCount = trips.data?.length ?? 0;

  const parsedTitle = useMemo(
    () => parseVoyageTitle(trip?.cruiseTitle ?? matchedHomeCard?.cruiseTitle),
    [matchedHomeCard?.cruiseTitle, trip?.cruiseTitle],
  );
  const shipDisplayName = trip?.shipSummary?.name ?? matchedHomeCard?.shipName ?? null;
  const heroMedia = useMemo(
    () => resolveVoyageHeroMedia(trip?.cruiseTitle ?? matchedHomeCard?.cruiseTitle, shipDisplayName),
    [matchedHomeCard?.cruiseTitle, shipDisplayName, trip?.cruiseTitle],
  );
  const nextStopMedia = useMemo(
    () => (nextStopInfo.stop ? resolveDestinationMedia(nextStopInfo.stop.portName) : null),
    [nextStopInfo.stop],
  );
  const showStickyBar = Boolean(bookingId && (trip || matchedHomeCard));
  const isDark = colors.scheme === 'dark';
  const myDeckLabel = deckDisplayLabel(trip?.myDeckCode);

  return (
    <PassengerScaffold title="Chuyến đi">
      <View style={styles.scrollHost}>
        {showStickyBar && (
          <Animated.View
            style={[styles.stickyOverlay, stickyHeaderStyle]}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants">
            <View
              style={[
                styles.stickySolidBar,
                elevation.bento,
                {
                  backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
                  borderColor: isDark ? colors.glassBorder : colors.border,
                },
              ]}>
              <View style={styles.stickyTitleCol}>
                <View style={styles.stickyTitleRow}>
                  <Text style={[typography.h3, { color: colors.textPrimary, flexShrink: 1 }]} numberOfLines={1}>
                    {parsedTitle.shipTitle}
                  </Text>
                  {parsedTitle.durationBadge && (
                    <View style={[styles.durationPillCompact, { backgroundColor: colors.accentGoldSoft }]}>
                      <Text style={[styles.durationPillCompactText, { color: colors.accentGoldText }]}>
                        {parsedTitle.durationBadge}
                      </Text>
                    </View>
                  )}
                </View>
                {parsedTitle.routeSubtitle && (
                  <Text style={[typography.caption, { color: colors.textSecondary }]} numberOfLines={1}>
                    {parsedTitle.routeSubtitle}
                  </Text>
                )}
              </View>
              <StatusBadge
                label={tripStatusLabel(activeCruiseStatus)}
                tone={heroTone.tone}
                live={heroTone.live}
                size="sm"
              />
            </View>
          </Animated.View>
        )}
        <Animated.ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          contentContainerStyle={ui.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}>
          {isOfflineCached && (
            <OfflineCacheBanner cachedAtMs={latestCachedAtMs} staleNotice={activeStaleNotice} />
          )}
          {(home.isLoading && !home.data) || (trips.isLoading && !trips.data) ? (
            <VoyageLoadingSkeleton label="Đang tải thông tin chuyến đi…" />
          ) : home.error ? (
            <ErrorBlock error={home.error} onRetry={onRefresh} />
          ) : !bookingId ? (
            <View style={styles.section}>
              <EmptyState
                icon="sailing"
                title="Chưa chọn chuyến đi"
                description={
                  home.data?.currentTripConflict || tripCount > 1
                    ? 'Chọn một chuyến đi để tiếp tục.'
                    : 'Chưa có chuyến đi đang hoạt động.'
                }
              />
              {tripCount > 0 && (
                <PrimaryButton label="Chọn chuyến đi" icon="directions_boat" onPress={() => router.push('/select-voyage')} />
              )}
              <View style={[styles.borderlessList, { borderTopColor: colors.divider }]}>
                <ActionRow title="Xem danh sách đặt chỗ" icon="assignment_ind" onPress={() => router.push('/passenger-bookings')} />
                <ActionRow title="Tài khoản & hồ sơ" icon="person" onPress={() => router.push('/account')} />
              </View>
            </View>
          ) : detail.isLoading && !trip && !matchedHomeCard ? (
            <VoyageLoadingSkeleton label="Đang tải chi tiết chuyến đi…" />
          ) : (
            <View style={styles.homeStack}>
              {/* Compact Voyage Pass hero so Cabin/Check-in + Boarding QR + Next Stop fit above the fold */}
              <Animated.View style={[styles.fullBleedHeroWrap, heroScrollStyle]} onLayout={handleHeroLayout}>
                <LuxuryImageHero
                  media={heroMedia}
                  height={188}
                  scrimColors={[
                    'rgba(4, 15, 26, 0.28)',
                    'rgba(5, 20, 34, 0.62)',
                    'rgba(6, 22, 37, 0.95)',
                  ]}>
                  <View style={[styles.fullBleedHeroBody, { paddingBottom: 18 }]}>
                    <View style={styles.heroTopRow}>
                      <StatusBadge
                        label={tripStatusLabel(activeCruiseStatus)}
                        tone={heroTone.tone}
                        live={heroTone.live}
                      />
                      {trip?.bookingCode && (
                        <View style={styles.heroCodePill}>
                          <Text style={[styles.heroCode, { color: colors.accentGold }]}>{trip.bookingCode}</Text>
                        </View>
                      )}
                    </View>

                    <View style={styles.heroBottomInfo}>
                      <View style={styles.heroTitleRow}>
                        <Text style={[typography.h1, { color: colors.textOnHero, flexShrink: 1 }]} accessibilityRole="header">
                          {parsedTitle.shipTitle}
                        </Text>
                        {parsedTitle.durationBadge && (
                          <View style={[styles.heroDurationPill, { backgroundColor: colors.accentGoldSoft, borderColor: colors.accentGold }]}>
                            <Text style={[styles.heroDurationText, { color: colors.accentGold }]}>
                              {parsedTitle.durationBadge}
                            </Text>
                          </View>
                        )}
                      </View>

                      {parsedTitle.routeSubtitle ? (
                        <View style={styles.heroShipRow}>
                          <MaterialIcon name="location_on" color={colors.accentGold} size={15} />
                          <Text style={[styles.heroShipName, { color: colors.textOnHeroSecondary }]} numberOfLines={2}>
                            {parsedTitle.routeSubtitle}
                          </Text>
                        </View>
                      ) : shipDisplayName ? (
                        <View style={styles.heroShipRow}>
                          <MaterialIcon name="directions_boat" color={colors.accentGold} size={15} />
                          <Text style={[styles.heroShipName, { color: colors.textOnHeroSecondary }]} numberOfLines={1}>
                            {shipDisplayName}
                          </Text>
                        </View>
                      ) : null}

                      <View style={styles.heroScheduleRow}>
                        <View style={styles.heroScheduleCol}>
                          <Text style={[typography.micro, { color: colors.textOnHeroSecondary }]}>Khởi hành</Text>
                          <Text style={[typography.caption, { color: colors.textOnHero, fontWeight: '600', fontVariant: ['tabular-nums'] }]}>
                            {formatVietnamDateTime(trip?.departureAt ?? matchedHomeCard?.departureAt)}
                          </Text>
                        </View>
                        <View style={styles.heroScheduleDivider} accessible={false} />
                        <View style={styles.heroScheduleCol}>
                          <Text style={[typography.micro, { color: colors.textOnHeroSecondary }]}>Kết thúc</Text>
                          <Text style={[typography.caption, { color: colors.textOnHero, fontWeight: '600', fontVariant: ['tabular-nums'] }]}>
                            {formatVietnamDateTime(trip?.returnAt ?? matchedHomeCard?.returnAt)}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>
                </LuxuryImageHero>
              </Animated.View>

              {/* Prominent Voyage Pass card: Cabin / Check-in + Direct Boarding QR CTA */}
              {trip && (
                <VoyageEntrance delay={35}>
                  <View
                    style={[
                      styles.voyagePassCard,
                      elevation.bento,
                      {
                        backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
                        borderColor: isDark ? colors.glassBorder : colors.border,
                      },
                    ]}>
                    <HorizonLineReveal tone="gold" width={148} />
                    <View style={styles.voyagePassStatsRow}>
                      <View style={styles.floatingStatCell}>
                        <Text style={[typography.micro, styles.statTextCenter, { color: colors.textSecondary }]}>Cabin</Text>
                        <Text style={[typography.bodyStrong, styles.statTextCenter, { color: colors.textPrimary }]}>
                          {trip.myCabinCode ?? 'Chưa phân cabin'}
                        </Text>
                        {myDeckLabel ? (
                          <Text style={[typography.micro, styles.statTextCenter, { color: colors.textSecondary }]}>
                            {myDeckLabel}
                          </Text>
                        ) : null}
                      </View>
                      <View style={[styles.floatingStatDivider, { backgroundColor: colors.divider }]} accessible={false} />
                      <View style={styles.floatingStatCell}>
                        <Text style={[typography.micro, styles.statTextCenter, { color: colors.textSecondary }]}>Check-in</Text>
                        <Text style={[typography.bodyStrong, styles.statTextCenter, { color: colors.accent }]}>
                          {checkinStatusLabel(trip.myCheckinStatus)}
                        </Text>
                      </View>
                      <View style={[styles.floatingStatDivider, { backgroundColor: colors.divider }]} accessible={false} />
                      <View style={styles.floatingStatCell}>
                        <Text style={[typography.micro, styles.statTextCenter, { color: colors.textSecondary }]}>Hành khách</Text>
                        <Text style={[typography.bodyStrong, styles.statTextCenter, { color: colors.textPrimary, fontVariant: ['tabular-nums'] }]}>
                          {trip.travelCompanions.length} khách
                        </Text>
                      </View>
                    </View>

                    <TactilePressable
                      accessibilityRole="button"
                      accessibilityLabel="Mở thẻ QR hành khách"
                      haptic="selection"
                      scaleTo={0.985}
                      onPress={() => router.push('/passenger-qr')}
                      style={[
                        styles.qrPassCta,
                        { backgroundColor: colors.heroSurface, borderColor: colors.accentGold },
                      ]}>
                      <View style={[styles.qrPassIconWrap, { backgroundColor: colors.accentGoldSoft }]}>
                        <MaterialIcon name="qr_code_2" color={colors.accentGold} size={22} />
                      </View>
                      <View style={styles.qrPassText}>
                        <Text style={[typography.bodyStrong, { color: colors.textOnHero }]}>
                          Thẻ QR hành khách
                        </Text>
                        <Text style={[typography.caption, { color: colors.textOnHeroSecondary }]}>
                          Mở mã QR để quét khi lên tàu và dùng dịch vụ
                        </Text>
                      </View>
                      <MaterialIcon name="chevron_right" color={colors.accentGold} size={20} />
                    </TactilePressable>
                  </View>
                </VoyageEntrance>
              )}

              {detail.error && <ErrorBlock error={detail.error} onRetry={() => { void detail.refetch(); }} />}

              {/* Focused secondary actions (no duplicate bottom-tab or duplicate /select-voyage shortcuts) */}
              <VoyageEntrance delay={staggerDelay(1)}>
                <View style={styles.actionDock}>
                  {!trip && (
                    <ActionDockItem
                      icon="qr_code_2"
                      label="Thẻ QR"
                      iconBg={colors.accentGoldSoft}
                      iconColor={colors.accentGoldText}
                      onPress={() => router.push('/passenger-qr')}
                    />
                  )}
                  <ActionDockItem
                    icon="explore"
                    label="Bản đồ tàu"
                    iconBg={colors.accentSoft}
                    iconColor={colors.accent}
                    onPress={() => router.push('/ship-explorer')}
                  />
                  {tripCount > 1 && (
                    <ActionDockItem
                      icon="directions_boat"
                      label="Đổi chuyến"
                      iconBg={colors.surfaceMuted}
                      iconColor={colors.textPrimary}
                      onPress={() => router.push('/select-voyage')}
                    />
                  )}
                </View>
              </VoyageEntrance>

              {/* Borderless editorial Next Stop row (always shown when a stop exists, with wrapping port name) */}
              {nextStopInfo.stop && (
                <VoyageEntrance delay={staggerDelay(2)}>
                  <TactilePressable
                    accessibilityRole="button"
                    haptic="selection"
                    scaleTo={0.98}
                    onPress={() => router.push('/itinerary')}
                    style={[
                      styles.editorialSpotlight,
                      { borderTopColor: colors.divider, borderBottomColor: colors.divider },
                    ]}>
                    {nextStopMedia ? (
                      <Image
                        source={resolveImageSource(nextStopMedia)}
                        placeholder={{ blurhash: nextStopMedia.blurhash }}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={motion.imageFade}
                        style={styles.spotlightThumb}
                        accessible={false}
                      />
                    ) : (
                      <View style={[styles.spotlightThumbFallback, { backgroundColor: colors.accentSoft }]}>
                        <MaterialIcon name="sailing" color={colors.accent} size={22} />
                      </View>
                    )}
                    <View style={styles.spotlightText}>
                      <Text style={[typography.micro, { color: colors.accent }]}>
                        {nextStopInfo.kind === 'current-port' ? 'Đang neo đậu tại cảng' : 'Điểm dừng tiếp theo'}
                      </Text>
                      <Text style={[typography.h3, { color: colors.textPrimary }]}>
                        {nextStopInfo.stop.portName}
                      </Text>
                      <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                        Dự kiến đến: {formatVietnamDateTime(nextStopInfo.stop.plannedArrivalAt)}
                      </Text>
                    </View>
                    <View style={styles.spotlightTrail}>
                      <StatusBadge
                        label={timingStatusLabel(nextStopInfo.stop.timingStatus)}
                        tone={timingTone(nextStopInfo.stop.timingStatus)}
                        size="sm"
                      />
                      <MaterialIcon name="chevron_right" color={colors.textSecondary} size={18} />
                    </View>
                  </TactilePressable>
                </VoyageEntrance>
              )}

              {/* Borderless editorial Quick Links separated by hairline dividers */}
              <VoyageEntrance delay={staggerDelay(3)}>
                <View style={styles.borderlessSection}>
                  <SectionHeading title="Thông tin đặt chỗ" />
                  <View style={[styles.borderlessList, { borderTopColor: colors.divider }]}>
                    {isBooker && (
                      <ActionRow
                        title="Chi tiết đặt chỗ & cabin"
                        icon="assignment_ind"
                        onPress={() => router.push({ pathname: '/passenger-bookings/[bookingId]', params: { bookingId } })}
                      />
                    )}
                    <ActionRow
                      title="Đặt chỗ của tôi"
                      icon="assignment_ind"
                      onPress={() => router.push('/passenger-bookings')}
                    />
                  </View>
                </View>
              </VoyageEntrance>
            </View>
          )}
        </Animated.ScrollView>
      </View>
    </PassengerScaffold>
  );
}

export function CleanCoreTripPickerScreen() {
  const router = useRouter();
  const { colors } = useThemeTokens();
  const { width: windowWidth } = useWindowDimensions();
  const { scope } = usePassengerScope();
  const trips = usePassengerTripsQuery();
  const activeBookingId = useActiveBookingId();
  const tripList = trips.data ?? [];
  const singleCardWidth = Math.max(260, Math.min(windowWidth - spacing.xl * 2, 560));

  function selectTrip(bookingId: string) {
    if (scope && (isSameLiveScope(scope) || useAuth.getState().mode === 'offline')) {
      setScopedBookingId(scope, bookingId);
      router.replace('/home');
    }
  }

  return (
    <PassengerScaffold title="Chọn chuyến đi" detail>
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={trips.isFetching} onRefresh={() => { void trips.refetch(); }} tintColor={colors.accent} />}>
        {trips.isLoading && !trips.data ? (
          <VoyageLoadingSkeleton label="Đang tải danh sách chuyến đi…" />
        ) : trips.error ? (
          <ErrorBlock error={trips.error} onRetry={() => { void trips.refetch(); }} />
        ) : tripList.length === 0 ? (
          <EmptyState
            icon="directions_boat"
            title="Chưa có chuyến đi"
            description="Chuyến đi sẽ xuất hiện sau khi đặt chỗ được xác nhận."
          />
        ) : tripList.length === 1 ? (
          (() => {
            const trip = tripList[0];
            const selected = activeBookingId?.toLowerCase() === trip.bookingId.toLowerCase();
            const tone = tripStatusTone(trip.cruiseStatus);
            const parsedTrip = parseVoyageTitle(trip.cruiseTitle, trip.shipName);
            const media = resolveVoyageHeroMedia(trip.cruiseTitle, trip.shipName);
            return (
              <View style={styles.section}>
                <OfflineCacheBanner
                  visible={trips.fromOfflineCache}
                  cachedAtMs={trips.cachedAtMs}
                  staleNotice={trips.staleNotice}
                />
                <SectionHeading title="Chuyến đi của bạn (1)" />
                <EditorialCarouselCard
                  media={media}
                  width={singleCardWidth}
                  height={268}
                  selected={selected}
                  title={parsedTrip.durationBadge ? `${parsedTrip.shipTitle} · ${parsedTrip.durationBadge}` : parsedTrip.shipTitle}
                  subtitle={parsedTrip.routeSubtitle ?? `${trip.shipName || 'OceVie Cruises'} · ${trip.bookingCode}`}
                  badge={
                    <>
                      <StatusBadge label={tripStatusLabel(trip.cruiseStatus)} tone={tone.tone} live={tone.live} size="sm" />
                      {selected && <StatusBadge label="Đang chọn" tone="gold" size="sm" />}
                    </>
                  }
                  footer={
                    <View style={styles.carouselFooterMeta}>
                      <Text style={[typography.micro, { color: colors.accentGold, fontVariant: ['tabular-nums'] }]}>
                        {trip.bookingCode}
                      </Text>
                      <Text style={[typography.caption, { color: colors.textOnHeroSecondary, fontVariant: ['tabular-nums'] }]}>
                        {formatVietnamDateTime(trip.departureAt)} → {formatVietnamDateTime(trip.returnAt)}
                      </Text>
                    </View>
                  }
                />
                {selected ? (
                  <SecondaryButton
                    label="Tiếp tục"
                    icon="arrow_forward"
                    onPress={() => selectTrip(trip.bookingId)}
                  />
                ) : (
                  <PrimaryButton
                    label="Chọn chuyến này"
                    icon="directions_boat"
                    onPress={() => selectTrip(trip.bookingId)}
                  />
                )}
              </View>
            );
          })()
        ) : (
          <View style={styles.section}>
            <OfflineCacheBanner
              visible={trips.fromOfflineCache}
              cachedAtMs={trips.cachedAtMs}
              staleNotice={trips.staleNotice}
            />
            <SectionHeading title={`Chuyến đi của bạn (${tripList.length})`} />
            {/* Single unified scrollable list — eliminates duplicate carousel + list */}
            <View style={{ gap: space.sm }}>
              {tripList.map(trip => {
                const selected = activeBookingId?.toLowerCase() === trip.bookingId.toLowerCase();
                const tone = tripStatusTone(trip.cruiseStatus);
                const parsedTrip = parseVoyageTitle(trip.cruiseTitle, trip.shipName);
                return (
                  <View
                    key={trip.bookingId}
                    style={[
                      styles.tripListCard,
                      {
                        backgroundColor: colors.surface,
                        borderColor: selected ? colors.accent : colors.border,
                        borderWidth: selected ? 1.5 : 1,
                      },
                    ]}>
                    <View style={styles.tripListHeader}>
                      <StatusBadge label={tripStatusLabel(trip.cruiseStatus)} tone={tone.tone} live={tone.live} size="sm" />
                      {selected && <StatusBadge label="Đang chọn" tone="gold" size="sm" />}
                    </View>
                    <View style={styles.stickyTitleRow}>
                      <Text style={[typography.h3, { color: colors.textPrimary, flexShrink: 1 }]}>
                        {parsedTrip.shipTitle}
                      </Text>
                      {parsedTrip.durationBadge && (
                        <View style={[styles.durationPillCompact, { backgroundColor: colors.accentGoldSoft }]}>
                          <Text style={[styles.durationPillCompactText, { color: colors.accentGoldText }]}>
                            {parsedTrip.durationBadge}
                          </Text>
                        </View>
                      )}
                    </View>
                    {parsedTrip.routeSubtitle ? (
                      <Text style={[typography.caption, { color: colors.textSecondary }]}>
                        {parsedTrip.routeSubtitle}
                      </Text>
                    ) : null}
                    <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                      Mã đặt chỗ: {trip.bookingCode} · {formatVietnamDateTime(trip.departureAt)} → {formatVietnamDateTime(trip.returnAt)}
                    </Text>
                    {selected ? (
                      <SecondaryButton
                        label="Tiếp tục"
                        icon="arrow_forward"
                        compact
                        onPress={() => selectTrip(trip.bookingId)}
                      />
                    ) : (
                      <PrimaryButton
                        label="Chọn chuyến này"
                        icon="directions_boat"
                        compact
                        onPress={() => selectTrip(trip.bookingId)}
                      />
                    )}
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

export function CleanCoreItineraryScreen() {
  const { colors, elevation } = useThemeTokens();
  const isDark = colors.scheme === 'dark';
  const reduced = useMotionPreference();
  const bookingId = useActiveBookingId();
  const detail = useTripDetailQuery(bookingId);
  const stops = detail.data?.itinerary ?? [];
  const nextStopInfo = resolveNextStop(stops);

  const scrollY = useSharedValue(0);
  const itineraryStickyThreshold = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: event => {
      scrollY.value = event.contentOffset.y;
    },
  });

  useEffect(() => {
    itineraryStickyThreshold.set(0);
  }, [bookingId, itineraryStickyThreshold]);

  function handleItineraryHeroLayout(event: LayoutChangeEvent) {
    const { y, height } = event.nativeEvent.layout;
    if (height > 0) {
      itineraryStickyThreshold.set(Math.max(96, y + height - 24));
    }
  }

  const heroScrollStyle = useAnimatedStyle(() => {
    if (reduced) return {};
    return {
      opacity: interpolate(scrollY.value, [0, 130], [1, 0.86], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(scrollY.value, [0, 130], [1, 0.965], Extrapolation.CLAMP) },
      ],
    };
  });

  const stickyHeaderStyle = useAnimatedStyle(() => {
    const threshold = itineraryStickyThreshold.value;
    if (threshold <= 0) {
      return { opacity: 0, transform: [{ translateY: 0 }] };
    }
    const opacity = interpolate(
      scrollY.value,
      [threshold, threshold + 28],
      [0, 1],
      Extrapolation.CLAMP,
    );
    return {
      opacity,
      transform: [
        {
          translateY: reduced
            ? 0
            : interpolate(scrollY.value, [threshold, threshold + 28], [-8, 0], Extrapolation.CLAMP),
        },
      ],
    };
  });

  const parsedTitle = useMemo(() => parseVoyageTitle(detail.data?.cruiseTitle), [detail.data?.cruiseTitle]);
  const showStickyBar = Boolean(bookingId && stops.length > 0 && detail.data);

  return (
    <PassengerScaffold title="Lịch trình">
      <View style={styles.scrollHost}>
        {showStickyBar && (
          <Animated.View
            style={[styles.stickyOverlay, stickyHeaderStyle]}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants">
            <View
              style={[
                styles.stickySolidBar,
                elevation.bento,
                {
                  backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
                  borderColor: isDark ? colors.glassBorder : colors.border,
                },
              ]}>
              <View style={styles.stickyTitleCol}>
                <View style={styles.stickyTitleRow}>
                  <Text style={[typography.h3, { color: colors.textPrimary, flexShrink: 1 }]} numberOfLines={1}>
                    {parsedTitle.shipTitle}
                  </Text>
                  {parsedTitle.durationBadge && (
                    <View style={[styles.durationPillCompact, { backgroundColor: colors.accentGoldSoft }]}>
                      <Text style={[styles.durationPillCompactText, { color: colors.accentGoldText }]}>
                        {parsedTitle.durationBadge}
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={[typography.caption, { color: colors.textSecondary }]} numberOfLines={1}>
                  {stops.length} điểm dừng
                  {detail.data?.durationDays ? ` · ${detail.data.durationDays} ngày hải trình` : ''}
                </Text>
              </View>
              <StatusBadge
                label={tripStatusLabel(detail.data?.cruiseStatus)}
                tone={tripStatusTone(detail.data?.cruiseStatus).tone}
                live={tripStatusTone(detail.data?.cruiseStatus).live}
                size="sm"
              />
            </View>
          </Animated.View>
        )}
        <Animated.ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          contentContainerStyle={ui.content}
          refreshControl={<RefreshControl refreshing={detail.isFetching} onRefresh={() => { if (bookingId) void detail.refetch(); }} tintColor={colors.accent} />}>
          {!bookingId ? (
            <EmptyState
              icon="sailing"
              title="Chưa chọn chuyến đi"
              description="Chọn một chuyến đi ở tab Chuyến đi để xem lịch trình."
            />
          ) : detail.isLoading && !detail.data ? (
            <VoyageLoadingSkeleton label="Đang tải lịch trình…" />
          ) : detail.error ? (
            <ErrorBlock error={detail.error} onRetry={() => { void detail.refetch(); }} />
          ) : stops.length === 0 ? (
            <EmptyState
              icon="sailing"
              title="Lịch trình đang cập nhật"
              description="Các điểm dừng sẽ hiển thị khi được công bố."
            />
          ) : (
            <View style={styles.section}>
              <OfflineCacheBanner
                visible={detail.fromOfflineCache}
                cachedAtMs={detail.cachedAtMs}
                staleNotice={detail.staleNotice}
              />
              <Animated.View
                style={[
                  styles.itinerarySummaryCard,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  heroScrollStyle,
                ]}
                onLayout={handleItineraryHeroLayout}>
                <View style={styles.itinerarySummaryTop}>
                  <StatusBadge
                    label={tripStatusLabel(detail.data?.cruiseStatus)}
                    tone={tripStatusTone(detail.data?.cruiseStatus).tone}
                    live={tripStatusTone(detail.data?.cruiseStatus).live}
                    size="sm"
                  />
                  {parsedTitle.durationBadge && (
                    <View style={[styles.durationPillCompact, { backgroundColor: colors.accentGoldSoft }]}>
                      <Text style={[styles.durationPillCompactText, { color: colors.accentGoldText }]}>
                        {parsedTitle.durationBadge}
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={[typography.h2, { color: colors.textPrimary }]} accessibilityRole="header">
                  {parsedTitle.shipTitle}
                </Text>
                {parsedTitle.routeSubtitle && (
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>
                    {parsedTitle.routeSubtitle}
                  </Text>
                )}
                <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                  {stops.length} điểm dừng
                  {detail.data?.durationDays ? ` · ${detail.data.durationDays} ngày hải trình` : ''}
                  {detail.data?.departureAt ? ` · Khởi hành ${formatVietnamDateTime(detail.data.departureAt)}` : ''}
                </Text>
              </Animated.View>

              {/* Borderless editorial itinerary timeline with 64x64 destination thumbnails */}
              <View style={styles.timeline}>
                {stops.map((stop, index) => {
                  const isLast = index === stops.length - 1;
                  const isNext = nextStopInfo.stop?.seq === stop.seq && nextStopInfo.stop?.portCode === stop.portCode;
                  const isDeparted = Boolean(stop.actualDepartedAt);
                  const editorialTime = formatEditorialTimePair(stop.plannedArrivalAt, stop.plannedDepartureAt);
                  const stopMedia = resolveDestinationMedia(stop.portName);
                  return (
                    <VoyageEntrance key={`${stop.seq}-${stop.portCode}`} delay={staggerDelay(index)}>
                      <View style={styles.timelineRow}>
                        <View style={styles.timelineRail}>
                          <View
                            style={[
                              styles.timelineNode,
                              {
                                backgroundColor: isNext ? colors.heroSurface : isDeparted ? colors.accent : colors.surface,
                                borderColor: isNext ? colors.accentGold : isDeparted ? colors.accent : colors.border,
                              },
                            ]}>
                            <Text
                              style={[
                                styles.timelineNodeText,
                                { color: isNext || isDeparted ? colors.textOnHero : colors.textSecondary },
                              ]}>
                              {stop.seq}
                            </Text>
                          </View>
                          {!isLast && (
                            <JourneyPathConnector
                              departed={isDeparted}
                              active={isNext}
                              height={56}
                            />
                          )}
                        </View>

                        <View
                          style={[
                            styles.editorialStopItem,
                            !isLast && { borderBottomWidth: 1, borderBottomColor: colors.divider },
                          ]}>
                          <View style={styles.editorialStopTop}>
                            <Image
                              source={resolveImageSource(stopMedia)}
                              placeholder={{ blurhash: stopMedia.blurhash }}
                              contentFit="cover"
                              cachePolicy="memory-disk"
                              transition={motion.imageFade}
                              style={styles.stopThumb}
                              accessible={false}
                            />
                            <View style={styles.editorialStopHeaderCol}>
                              <View style={styles.cardHeaderRow}>
                                <Text style={[typography.h3, { color: colors.textPrimary, flex: 1 }]}>
                                  {stop.portName}
                                </Text>
                                <StatusBadge
                                  label={timingStatusLabel(stop.timingStatus)}
                                  tone={timingTone(stop.timingStatus)}
                                  live={isNext && nextStopInfo.kind === 'current-port'}
                                  size="sm"
                                />
                              </View>

                              {/* Clean borderless tabular-nums time pair */}
                              <View style={styles.editorialTimeRow}>
                                <MaterialIcon name="schedule" color={colors.accent} size={15} />
                                <Text style={[styles.editorialTimeText, { color: colors.textPrimary }]}>
                                  {editorialTime.timeRange}
                                </Text>
                              </View>
                              {editorialTime.dateLabel ? (
                                <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                                  {editorialTime.dateLabel}
                                </Text>
                              ) : null}
                            </View>
                          </View>

                          {typeof stop.delayMinutes === 'number' && stop.delayMinutes > 0 && (
                            <Text style={[typography.caption, { color: colors.status.warning.fg }]}>
                              Điều chỉnh trễ khoảng {stop.delayMinutes} phút
                            </Text>
                          )}

                          {(stop.estimatedArrivalAt || stop.estimatedDepartureAt || stop.actualArrivedAt || stop.actualDepartedAt) && (
                            <View style={styles.editorialActuals}>
                              {stop.estimatedArrivalAt && (
                                <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                                  Ước tính đến: {formatVietnamDateTime(stop.estimatedArrivalAt)}
                                </Text>
                              )}
                              {stop.estimatedDepartureAt && (
                                <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                                  Ước tính rời: {formatVietnamDateTime(stop.estimatedDepartureAt)}
                                </Text>
                              )}
                              {stop.actualArrivedAt && (
                                <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                                  Thực tế đến: {formatVietnamDateTime(stop.actualArrivedAt)}
                                </Text>
                              )}
                              {stop.actualDepartedAt && (
                                <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                                  Thực tế rời: {formatVietnamDateTime(stop.actualDepartedAt)}
                                </Text>
                              )}
                            </View>
                          )}

                          {stop.publicSafeMessage && (
                            <StatusBanner tone="info" message={stop.publicSafeMessage} />
                          )}
                        </View>
                      </View>
                    </VoyageEntrance>
                  );
                })}
              </View>
            </View>
          )}
        </Animated.ScrollView>
      </View>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.md },
  bentoStack: { gap: space.sm },
  actionListCard: { padding: 0, gap: 0 },
  cardHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  cardAction: { marginTop: space.xxs },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  schedulePill: {
    borderRadius: radii.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  scrollHost: {
    flex: 1,
    position: 'relative',
  },
  stickyOverlay: {
    position: 'absolute',
    top: space.xs,
    left: space.md,
    right: space.md,
    zIndex: 20,
  },
  stickySolidBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  stickyTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  stickyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  heroDurationPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  heroDurationText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  durationPillCompact: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  durationPillCompactText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  editorialTimeBlock: {
    borderTopWidth: 1,
    paddingTop: space.xs + 2,
    gap: 2,
  },
  editorialTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  editorialTimeText: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.2,
  },
  editorialTimeArrow: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  homeStack: {
    gap: space.lg,
  },
  fullBleedHeroWrap: {
    marginHorizontal: -spacing.xl,
    marginTop: -spacing.lg,
  },
  fullBleedHeroBody: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: space.lg,
    paddingBottom: space.lg,
    gap: space.lg,
  },
  heroBottomInfo: {
    gap: space.xs,
  },
  heroCodePill: {
    backgroundColor: 'rgba(6, 22, 37, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(226, 190, 76, 0.4)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  floatingStatsStrip: {
    marginTop: -38,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: 1,
    paddingVertical: space.sm + 2,
    paddingHorizontal: space.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  floatingStatCell: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 2,
  },
  statTextCenter: {
    textAlign: 'center',
  },
  floatingStatDivider: {
    width: 1,
    height: 28,
    marginHorizontal: space.xs,
  },
  actionDock: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: space.xxs,
    gap: space.xs,
  },
  dockItem: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  dockIconWrap: {
    width: 54,
    height: 54,
    borderRadius: 18,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  editorialSpotlight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm + 2,
    paddingVertical: space.md,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  spotlightThumb: {
    width: 64,
    height: 64,
    borderRadius: radii.md,
    borderCurve: 'continuous',
  },
  spotlightTrail: {
    alignItems: 'flex-end',
    gap: 6,
  },
  carouselbleed: {
    marginHorizontal: -spacing.xl,
  },
  carouselContent: {
    paddingHorizontal: spacing.xl,
    gap: space.sm,
  },
  carouselFooterMeta: {
    gap: 2,
  },
  tripEditorialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingVertical: space.md,
    borderBottomWidth: 1,
  },
  tripEditorialText: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  editorialStopItem: {
    flex: 1,
    paddingTop: space.xs,
    paddingBottom: space.lg,
    gap: space.xs,
  },
  editorialStopTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm + 2,
  },
  stopThumb: {
    width: 64,
    height: 64,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    marginTop: 2,
  },
  editorialStopHeaderCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  editorialActuals: {
    gap: 2,
    paddingTop: 2,
  },
  editorialProfileSection: {
    gap: space.md,
    paddingVertical: space.xs,
  },
  editorialDividerSection: {
    borderTopWidth: 1,
    paddingTop: space.lg,
    gap: space.sm,
  },
  borderlessSection: {
    gap: space.xs,
  },
  borderlessList: {
    borderTopWidth: 1,
    marginHorizontal: -space.xs,
  },
  heroCard: {
    position: 'relative',
  },
  heroOrbit: {
    position: 'absolute',
    width: 240,
    height: 240,
    borderRadius: 120,
    borderWidth: 1,
    borderColor: 'rgba(226, 190, 76, 0.18)',
    right: -70,
    top: -90,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  heroCode: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.8,
    fontVariant: ['tabular-nums'],
  },
  heroShipRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  heroShipName: { fontSize: 14, lineHeight: 20, fontWeight: '600', flex: 1 },
  heroScheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingTop: space.xxs,
  },
  heroScheduleCol: { flex: 1, gap: 2 },
  heroScheduleDivider: { width: 1, height: 28, backgroundColor: 'rgba(255, 255, 255, 0.16)' },
  heroCabinStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: 1,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs + 2,
  },
  heroCabinItem: { flex: 1, minWidth: 84, gap: 2 },
  tileCard: { gap: 4 },
  tileIconWrap: {
    width: 42,
    height: 42,
    borderRadius: radii.sm,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  spotlightTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  spotlightIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spotlightText: { flex: 1, minWidth: 0, gap: 2 },
  spotlightFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space.xs,
    borderTopWidth: 1,
  },
  timeline: { gap: 0 },
  timelineRow: { flexDirection: 'row', alignItems: 'stretch', gap: space.sm },
  timelineRail: { width: 32, alignItems: 'center' },
  timelineNode: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  timelineNodeText: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  timelineLine: {
    flex: 1,
    width: 2,
    marginVertical: 4,
  },
  timelineCardWrap: {
    flex: 1,
    marginBottom: space.sm,
  },
  timeCol: {
    borderRadius: radii.sm,
    padding: space.xs,
    gap: 2,
  },
  actualBox: {
    borderTopWidth: 1,
    paddingTop: space.xs,
    gap: 2,
  },
  amountStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space.xs,
    borderTopWidth: 1,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
    paddingVertical: space.xs,
    borderTopWidth: 1,
  },
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 18, lineHeight: 22, fontWeight: '700' },
  profileInfo: { flex: 1, minWidth: 0, gap: 2 },
  profileMetaList: {
    gap: 4,
    paddingTop: space.xs,
    borderTopWidth: 1,
  },
  form: { gap: space.sm, marginTop: space.xxs },
  tripListCard: {
    borderRadius: radii.lg,
    padding: space.md,
    gap: 6,
  },
  tripListHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  voyagePassCard: {
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: 1,
    padding: space.sm,
    gap: space.sm,
  },
  voyagePassStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  qrPassCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: 1,
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
    minHeight: 58,
  },
  qrPassIconWrap: {
    width: 40,
    height: 40,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrPassText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  spotlightThumbFallback: {
    width: 56,
    height: 56,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itinerarySummaryCard: {
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: 1,
    padding: space.md,
    gap: space.xxs + 2,
  },
  itinerarySummaryTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
});
