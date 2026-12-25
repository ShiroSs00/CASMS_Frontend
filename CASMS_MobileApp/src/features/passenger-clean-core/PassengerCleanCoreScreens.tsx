import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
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
  SlidingSegmentedControl,
  TactilePressable,
  VoyageLoadingSkeleton,
  staggerDelay,
} from '@/components/motion/MotionPrimitives';
import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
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
  AppInput,
  BentoCard,
  EditorialCarouselCard,
  GlassContainer,
  LuxuryImageHero,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
  type StatusBadgeTone,
  type ThemePreference,
  radii,
  space,
  typography,
  useDesignSystem,
  useThemeTokens,
} from '@/design-system';
import { authActions, useAuth } from '@/features/auth/session-store';
import { ApiError, getApiUrl } from '@/lib/api';
import { checkinStatusLabel } from '@/lib/display-labels';
import { formatEditorialTimePair, parseVoyageTitle } from '@/lib/voyage-title';

import {
  bookingStatusLabel,
  formatVnd,
  paymentStatusLabel,
  timingStatusLabel,
  tripStatusLabel,
} from './passenger-clean-core-api';
import {
  useActiveBookingId,
  useBookingDetailQuery,
  useChangePassengerPasswordMutation,
  useMyBookingsQuery,
  usePassengerHomeQuery,
  usePassengerProfileQuery,
  usePassengerScope,
  usePassengerTripsQuery,
  useTripDetailQuery,
  useUpdatePassengerProfileMutation,
} from './passenger-clean-core-hooks';
import { formatVietnamDateTime, resolveNextStop } from './passenger-services-model';
import { OfflineCacheBanner } from './OfflineCacheBanner';
import { setScopedBookingId } from './passenger-trip-store';

const THEME_OPTIONS: readonly { key: ThemePreference; label: string }[] = [
  { key: 'system', label: 'Hệ thống' },
  { key: 'light', label: 'Sáng' },
  { key: 'dark', label: 'Tối' },
];

function tripStatusTone(status: string | null | undefined): { tone: StatusBadgeTone; live: boolean } {
  const s = (status ?? '').toUpperCase();
  if (s === 'IN_PROGRESS') return { tone: 'gold', live: true };
  if (s === 'APPROVED' || s === 'OPEN') return { tone: 'gold', live: false };
  if (s === 'COMPLETED') return { tone: 'info', live: false };
  if (s === 'CANCELLED') return { tone: 'error', live: false };
  return { tone: 'neutral', live: false };
}

function timingTone(status: string | null | undefined): StatusBadgeTone {
  const s = (status ?? '').toUpperCase();
  if (s === 'DELAYED' || s === 'LATE' || s === 'DELAYED_ESTIMATE' || s === 'ACTUAL_DELAYED') return 'warning';
  if (s === 'ON_TIME' || s === 'ON_SCHEDULE' || s === 'ARRIVED' || s === 'DEPARTED' || s === 'ACTUAL_RECORDED') return 'success';
  if (s === 'CANCELLED') return 'error';
  return 'info';
}

function initialsFromName(name: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (!clean) return 'OV';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function ErrorBlock({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const message = error instanceof ApiError
    ? error.message
    : 'Không thể tải dữ liệu. Vui lòng thử lại.';
  return (
    <StatusBanner
      tone="error"
      title="Chưa tải được dữ liệu"
      message={message}
      action={<SecondaryButton label="Thử lại" compact onPress={onRetry} />}
    />
  );
}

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

function isSameLiveScope(expected: { apiUrl: string; owner: string; signedInAt: number } | null): boolean {
  if (!expected) return false;
  const state = useAuth.getState();
  return (
    state.status === 'authenticated'
    && Boolean(state.session)
    && state.session!.user.id === expected.owner
    && state.session!.signedInAt === expected.signedInAt
    && getApiUrl() === expected.apiUrl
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
  const onScroll = useAnimatedScrollHandler({
    onScroll: event => {
      scrollY.value = event.contentOffset.y;
    },
  });

  const heroScrollStyle = useAnimatedStyle(() => {
    if (reduced) return {};
    return {
      opacity: interpolate(scrollY.value, [0, 220], [1, 0.88], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(scrollY.value, [0, 220], [1, 0.985], Extrapolation.CLAMP) },
      ],
    };
  });

  const stickyHeaderStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [175, 240], [0, 1], Extrapolation.CLAMP),
    transform: [
      { translateY: reduced ? 0 : interpolate(scrollY.value, [175, 240], [-12, 0], Extrapolation.CLAMP) },
    ],
  }));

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

  return (
    <PassengerScaffold title="Trang chủ">
      <View style={styles.scrollHost}>
        {showStickyBar && (
          <Animated.View style={[styles.stickyOverlay, stickyHeaderStyle]} pointerEvents="none">
            <GlassContainer style={styles.stickyGlassBar}>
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
            </GlassContainer>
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
              {/* Full-bleed edge-to-edge luxury photography hero */}
              <Animated.View style={[styles.fullBleedHeroWrap, heroScrollStyle]}>
                <LuxuryImageHero
                  media={heroMedia}
                  height={trip ? 332 : 296}
                  scrimColors={[
                    'rgba(4, 15, 26, 0.20)',
                    'rgba(5, 20, 34, 0.52)',
                    'rgba(6, 22, 37, 0.94)',
                  ]}>
                  <View style={[styles.fullBleedHeroBody, trip && { paddingBottom: 46 }]}>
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
                        <Text style={[typography.display, { color: colors.textOnHero, flexShrink: 1 }]} accessibilityRole="header">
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

              {/* Overlapping floating quick-stats strip */}
              {trip && (
                <VoyageEntrance delay={40}>
                  <View
                    style={[
                      styles.floatingStatsStrip,
                      elevation.bento,
                      {
                        backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
                        borderColor: isDark ? colors.glassBorder : colors.border,
                      },
                    ]}>
                    <View style={styles.floatingStatCell}>
                      <Text style={[typography.micro, { color: colors.textSecondary }]}>Cabin</Text>
                      <Text style={[typography.bodyStrong, { color: colors.textPrimary }]} numberOfLines={1}>
                        {trip.myCabinCode ?? 'Chưa phân'}
                        {trip.myDeckCode ? ` · T${trip.myDeckCode}` : ''}
                      </Text>
                    </View>
                    <View style={[styles.floatingStatDivider, { backgroundColor: colors.divider }]} accessible={false} />
                    <View style={styles.floatingStatCell}>
                      <Text style={[typography.micro, { color: colors.textSecondary }]}>Check-in</Text>
                      <Text style={[typography.bodyStrong, { color: colors.accent }]} numberOfLines={1}>
                        {checkinStatusLabel(trip.myCheckinStatus)}
                      </Text>
                    </View>
                    <View style={[styles.floatingStatDivider, { backgroundColor: colors.divider }]} accessible={false} />
                    <View style={styles.floatingStatCell}>
                      <Text style={[typography.micro, { color: colors.textSecondary }]}>Đi cùng</Text>
                      <Text style={[typography.bodyStrong, { color: colors.textPrimary, fontVariant: ['tabular-nums'] }]} numberOfLines={1}>
                        {trip.travelCompanions.length} khách
                      </Text>
                    </View>
                  </View>
                </VoyageEntrance>
              )}

              {detail.error && <ErrorBlock error={detail.error} onRetry={() => { void detail.refetch(); }} />}

              {/* Sleek airy horizontal action dock (non-blocky) */}
              <VoyageEntrance delay={staggerDelay(1)}>
                <View style={styles.actionDock}>
                  <ActionDockItem
                    icon="qr_code_2"
                    label="Thẻ QR"
                    iconBg={colors.accentGoldSoft}
                    iconColor={colors.accentGoldText}
                    onPress={() => router.push('/passenger-qr')}
                  />
                  <ActionDockItem
                    icon="explore"
                    label="Bản đồ 3D"
                    iconBg={colors.accentSoft}
                    iconColor={colors.accent}
                    onPress={() => router.push('/ship-explorer')}
                  />
                  <ActionDockItem
                    icon="sailing"
                    label="Lịch trình"
                    iconBg={colors.surfaceMuted}
                    iconColor={colors.textPrimary}
                    onPress={() => router.push('/itinerary')}
                  />
                  <ActionDockItem
                    icon="room_service"
                    label="Dịch vụ"
                    iconBg={colors.accentGoldSoft}
                    iconColor={colors.accentGoldText}
                    onPress={() => router.push('/services')}
                  />
                </View>
              </VoyageEntrance>

              {/* Borderless editorial Next Stop row with rounded destination thumbnail */}
              {nextStopInfo.stop && nextStopMedia && (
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
                    <Image
                      source={resolveImageSource(nextStopMedia)}
                      placeholder={{ blurhash: nextStopMedia.blurhash }}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      transition={300}
                      style={styles.spotlightThumb}
                      accessible={false}
                    />
                    <View style={styles.spotlightText}>
                      <Text style={[typography.micro, { color: colors.accent }]}>
                        {nextStopInfo.kind === 'current-port' ? 'Đang neo đậu tại cảng' : 'Điểm dừng tiếp theo'}
                      </Text>
                      <Text style={[typography.h3, { color: colors.textPrimary }]} numberOfLines={1}>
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
                  <SectionHeading title="Tiện ích hành trình" />
                  <View style={[styles.borderlessList, { borderTopColor: colors.divider }]}>
                    {isBooker && (
                      <ActionRow
                        title="Chi tiết đặt chỗ & cabin"
                        icon="assignment_ind"
                        onPress={() => router.push({ pathname: '/passenger-bookings/[bookingId]', params: { bookingId } })}
                      />
                    )}
                    <ActionRow
                      title="Đổi chuyến đi"
                      badge={tripCount > 1 ? `${tripCount} chuyến` : undefined}
                      icon="directions_boat"
                      onPress={() => router.push('/select-voyage')}
                    />
                    <ActionRow
                      title="Tài khoản & hồ sơ"
                      icon="person"
                      onPress={() => router.push('/account')}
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
  const { scope } = usePassengerScope();
  const trips = usePassengerTripsQuery();
  const activeBookingId = useActiveBookingId();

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
        ) : (trips.data?.length ?? 0) === 0 ? (
          <EmptyState
            icon="directions_boat"
            title="Chưa có chuyến đi"
            description="Chuyến đi sẽ xuất hiện sau khi đặt chỗ được xác nhận."
          />
        ) : (
          <View style={styles.section}>
            <OfflineCacheBanner
              visible={trips.fromOfflineCache}
              cachedAtMs={trips.cachedAtMs}
              staleNotice={trips.staleNotice}
            />
            <SectionHeading title={`Chuyến đi của bạn (${trips.data?.length ?? 0})`} />
            {/* Horizontal snapping peek carousel with real maritime photography */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              decelerationRate="fast"
              snapToInterval={296}
              snapToAlignment="start"
              style={styles.carouselbleed}
              contentContainerStyle={styles.carouselContent}>
              {trips.data?.map(trip => {
                const selected = activeBookingId?.toLowerCase() === trip.bookingId.toLowerCase();
                const tone = tripStatusTone(trip.cruiseStatus);
                const parsedTrip = parseVoyageTitle(trip.cruiseTitle, trip.shipName);
                const media = resolveVoyageHeroMedia(trip.cruiseTitle, trip.shipName);
                return (
                  <EditorialCarouselCard
                    key={trip.bookingId}
                    media={media}
                    width={284}
                    height={252}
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
                        <Text style={[typography.caption, { color: colors.textOnHeroSecondary, fontVariant: ['tabular-nums'] }]} numberOfLines={1}>
                          {formatVietnamDateTime(trip.departureAt)} → {formatVietnamDateTime(trip.returnAt)}
                        </Text>
                      </View>
                    }
                    onPress={() => selectTrip(trip.bookingId)}
                  />
                );
              })}
            </ScrollView>

            {/* Borderless editorial list of all trips for quick scanning & explicit CTA */}
            <View style={[styles.borderlessList, { borderTopColor: colors.divider }]}>
              {trips.data?.map(trip => {
                const selected = activeBookingId?.toLowerCase() === trip.bookingId.toLowerCase();
                const parsedTrip = parseVoyageTitle(trip.cruiseTitle, trip.shipName);
                return (
                  <View key={`row-${trip.bookingId}`} style={[styles.tripEditorialRow, { borderBottomColor: colors.divider }]}>
                    <View style={styles.tripEditorialText}>
                      <View style={styles.stickyTitleRow}>
                        <Text style={[typography.h3, { color: colors.textPrimary, flexShrink: 1 }]} numberOfLines={1}>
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
                      <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                        {trip.bookingCode} · {formatVietnamDateTime(trip.departureAt)}
                      </Text>
                    </View>
                    {selected ? (
                      <SecondaryButton
                        label="Tiếp tục"
                        compact
                        onPress={() => selectTrip(trip.bookingId)}
                      />
                    ) : (
                      <PrimaryButton
                        label="Chọn chuyến này"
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
  const { colors } = useThemeTokens();
  const reduced = useMotionPreference();
  const bookingId = useActiveBookingId();
  const detail = useTripDetailQuery(bookingId);
  const stops = detail.data?.itinerary ?? [];
  const nextStopInfo = resolveNextStop(stops);

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: event => {
      scrollY.value = event.contentOffset.y;
    },
  });

  const heroScrollStyle = useAnimatedStyle(() => {
    if (reduced) return {};
    return {
      opacity: interpolate(scrollY.value, [0, 130], [1, 0.86], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(scrollY.value, [0, 130], [1, 0.965], Extrapolation.CLAMP) },
      ],
    };
  });

  const stickyHeaderStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [75, 130], [0, 1], Extrapolation.CLAMP),
    transform: [
      { translateY: reduced ? 0 : interpolate(scrollY.value, [75, 130], [-12, 0], Extrapolation.CLAMP) },
    ],
  }));

  const parsedTitle = useMemo(() => parseVoyageTitle(detail.data?.cruiseTitle), [detail.data?.cruiseTitle]);
  const showStickyBar = Boolean(bookingId && stops.length > 0 && detail.data);

  return (
    <PassengerScaffold title="Lịch trình">
      <View style={styles.scrollHost}>
        {showStickyBar && (
          <Animated.View style={[styles.stickyOverlay, stickyHeaderStyle]} pointerEvents="none">
            <GlassContainer style={styles.stickyGlassBar}>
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
                  {stops.length} điểm cảng
                  {detail.data?.durationDays ? ` · ${detail.data.durationDays} ngày hải trình` : ''}
                </Text>
              </View>
              <StatusBadge
                label={tripStatusLabel(detail.data?.cruiseStatus)}
                tone={tripStatusTone(detail.data?.cruiseStatus).tone}
                live={tripStatusTone(detail.data?.cruiseStatus).live}
                size="sm"
              />
            </GlassContainer>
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
              description="Chọn một chuyến đi ở Trang chủ để xem lịch trình."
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
              <Animated.View style={[styles.fullBleedHeroWrap, heroScrollStyle]}>
                <LuxuryImageHero
                  media={resolveVoyageHeroMedia(detail.data?.cruiseTitle, detail.data?.shipSummary?.name)}
                  height={232}>
                  <View style={styles.fullBleedHeroBody}>
                    <StatusBadge
                      label={tripStatusLabel(detail.data?.cruiseStatus)}
                      tone={tripStatusTone(detail.data?.cruiseStatus).tone}
                      live={tripStatusTone(detail.data?.cruiseStatus).live}
                    />
                    <View style={styles.heroBottomInfo}>
                      <View style={styles.heroTitleRow}>
                        <Text style={[typography.h1, { color: colors.textOnHero, flexShrink: 1 }]}>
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
                      {parsedTitle.routeSubtitle && (
                        <View style={styles.heroShipRow}>
                          <MaterialIcon name="location_on" color={colors.accentGold} size={15} />
                          <Text style={[typography.caption, { color: colors.textOnHeroSecondary, flex: 1 }]} numberOfLines={2}>
                            {parsedTitle.routeSubtitle}
                          </Text>
                        </View>
                      )}
                      <Text style={[typography.caption, { color: colors.textOnHeroSecondary }]}>
                        {stops.length} điểm cảng
                        {detail.data?.durationDays ? ` · ${detail.data.durationDays} ngày hải trình` : ''}
                      </Text>
                    </View>
                  </View>
                </LuxuryImageHero>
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
                            <View
                              style={[
                                styles.timelineLine,
                                { backgroundColor: isDeparted ? colors.accent : colors.divider },
                              ]}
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
                              transition={300}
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

export function CleanCoreBookingsListScreen() {
  const router = useRouter();
  const { colors } = useThemeTokens();
  const bookings = useMyBookingsQuery();

  return (
    <PassengerScaffold title="Đặt chỗ của tôi" detail>
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={bookings.isFetching} onRefresh={() => { void bookings.refetch(); }} tintColor={colors.accent} />}>
        {bookings.isLoading && !bookings.data ? (
          <VoyageLoadingSkeleton label="Đang tải danh sách đặt chỗ…" />
        ) : bookings.error ? (
          <ErrorBlock error={bookings.error} onRetry={() => { void bookings.refetch(); }} />
        ) : (bookings.data?.length ?? 0) === 0 ? (
          <EmptyState
            icon="assignment_ind"
            title="Chưa có đặt chỗ"
            description="Chưa có đặt chỗ nào gắn với tài khoản này."
          />
        ) : (
          <View style={styles.section}>
            {bookings.data?.map((booking, index) => (
              <VoyageEntrance key={booking.id} delay={staggerDelay(index)}>
                <BentoCard variant="glass" density="spacious">
                  <View style={styles.cardHeaderRow}>
                    <StatusBadge label={bookingStatusLabel(booking.bookingStatus)} tone="info" />
                    <StatusBadge label={paymentStatusLabel(booking.paymentStatus)} tone="neutral" />
                  </View>
                  <Text style={[typography.h2, { color: colors.textPrimary }]}>{booking.cruiseTitle ?? booking.bookingCode}</Text>
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>Mã đặt chỗ: {booking.bookingCode}</Text>
                  <View style={[styles.amountStrip, { borderTopColor: colors.divider }]}>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>Tổng giá trị</Text>
                    <Text style={[typography.bodyStrong, { color: colors.textPrimary, fontVariant: ['tabular-nums'] }]}>
                      {formatVnd(booking.totalAmountVnd)}
                    </Text>
                  </View>
                  <SecondaryButton
                    label="Xem chi tiết đặt chỗ"
                    icon="chevron_right"
                    onPress={() => router.push({ pathname: '/passenger-bookings/[bookingId]', params: { bookingId: booking.id } })}
                  />
                </BentoCard>
              </VoyageEntrance>
            ))}
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

export function CleanCoreBookingDetailScreen({ bookingId }: { bookingId: string | undefined }) {
  const { colors } = useThemeTokens();
  const booking = useBookingDetailQuery(bookingId);

  return (
    <PassengerScaffold title="Chi tiết đặt chỗ" detail>
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={booking.isFetching} onRefresh={() => { if (bookingId) void booking.refetch(); }} tintColor={colors.accent} />}>
        {!bookingId ? (
          <EmptyState title="Thiếu mã đặt chỗ" description="Không tìm thấy mã đặt chỗ hợp lệ." />
        ) : booking.isLoading && !booking.data ? (
          <VoyageLoadingSkeleton label="Đang tải chi tiết đặt chỗ…" />
        ) : booking.error ? (
          <ErrorBlock error={booking.error} onRetry={() => { void booking.refetch(); }} />
        ) : booking.data ? (
          <View style={styles.section}>
            <VoyageEntrance variant="hero">
              <BentoCard variant="hero" density="spacious">
                <View style={styles.cardHeaderRow}>
                  <StatusBadge label={bookingStatusLabel(booking.data.bookingStatus)} tone="gold" />
                  <Text style={[styles.heroCode, { color: colors.accentGold }]}>{booking.data.bookingCode}</Text>
                </View>
                <Text style={[typography.h2, { color: colors.textOnHero }]}>
                  {booking.data.cruiseTitle ?? booking.data.bookingCode}
                </Text>
                <Text style={[typography.caption, { color: colors.textOnHeroSecondary }]}>
                  Gói: {booking.data.packageName ?? 'Chưa cập nhật'} · {paymentStatusLabel(booking.data.paymentStatus)}
                </Text>
                <View
                  style={[
                    styles.heroCabinStrip,
                    { backgroundColor: colors.heroSurfaceInset, borderColor: colors.heroBorder },
                  ]}>
                  <View style={styles.heroCabinItem}>
                    <Text style={[typography.micro, { color: colors.textOnHeroSecondary }]}>Tổng cộng</Text>
                    <Text style={[typography.caption, { color: colors.textOnHero, fontWeight: '700' }]}>
                      {formatVnd(booking.data.totalAmountVnd)}
                    </Text>
                  </View>
                  <View style={styles.heroCabinItem}>
                    <Text style={[typography.micro, { color: colors.textOnHeroSecondary }]}>Đã thanh toán</Text>
                    <Text style={[typography.caption, { color: colors.textOnHero, fontWeight: '700' }]}>
                      {formatVnd(booking.data.paidAmountVnd)}
                    </Text>
                  </View>
                </View>
              </BentoCard>
            </VoyageEntrance>

            <BentoCard variant="glass" density="spacious">
              <SectionHeading title="Phòng / Cabin" />
              {booking.data.rooms.length === 0 ? (
                <Text style={[typography.caption, { color: colors.textSecondary }]}>Chưa có thông tin phòng.</Text>
              ) : (
                booking.data.rooms.map(room => (
                  <View key={room.id} style={[styles.listRow, { borderTopColor: colors.divider }]}>
                    <Text style={[typography.bodyStrong, { color: colors.textPrimary, flex: 1 }]}>
                      {room.cabinCode ? `Cabin ${room.cabinCode}` : 'Chưa gán số'}
                      {room.cabinTypeName ? ` · ${room.cabinTypeName}` : ''}
                    </Text>
                    <Text style={[typography.bodyStrong, { color: colors.textPrimary, fontVariant: ['tabular-nums'] }]}>
                      {formatVnd(room.roomPriceSnapshotVnd)}
                    </Text>
                  </View>
                ))
              )}
            </BentoCard>

            <BentoCard variant="glass" density="spacious">
              <SectionHeading title="Hành khách" />
              {booking.data.passengers.length === 0 ? (
                <Text style={[typography.caption, { color: colors.textSecondary }]}>Chưa có danh sách hành khách.</Text>
              ) : (
                booking.data.passengers.map(p => (
                  <View key={p.id} style={[styles.listRow, { borderTopColor: colors.divider }]}>
                    <Text style={[typography.bodyStrong, { color: colors.textPrimary, flex: 1 }]}>{p.fullName}</Text>
                    <StatusBadge label={checkinStatusLabel(p.checkinStatus)} tone="info" />
                  </View>
                ))
              )}
            </BentoCard>
          </View>
        ) : null}
      </ScrollView>
    </PassengerScaffold>
  );
}

export function CleanCoreAccountScreen() {
  const router = useRouter();
  const { preference, setPreference, tokens } = useDesignSystem();
  const { colors } = tokens;
  const { scope } = usePassengerScope();
  const session = useAuth(state => state.session);
  const profile = usePassengerProfileQuery();
  const updateProfile = useUpdatePassengerProfileMutation();
  const changePassword = useChangePassengerPasswordMutation();

  const [fullNameDraft, setFullNameDraft] = useState('');
  const [emailDraft, setEmailDraft] = useState('');
  const [profileNotice, setProfileNotice] = useState<string>();
  const [editingProfile, setEditingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordNotice, setPasswordNotice] = useState<string>();
  const [loggingOut, setLoggingOut] = useState(false);

  const profileLockRef = useRef(false);
  const passwordLockRef = useRef(false);

  function startEdit() {
    setFullNameDraft(profile.data?.fullName ?? '');
    setEmailDraft(profile.data?.personalEmail ?? '');
    setProfileNotice(undefined);
    setEditingProfile(true);
  }

  async function saveProfile() {
    if (profileLockRef.current || !profile.data || !scope) return;
    const trimmedName = fullNameDraft.trim();
    const trimmedEmail = emailDraft.trim();
    if (trimmedName.length > 200) {
      setProfileNotice('Họ và tên tối đa 200 ký tự.');
      return;
    }
    if (trimmedEmail.length > 254) {
      setProfileNotice('Email tối đa 254 ký tự.');
      return;
    }
    const originatingScope = scope;
    if (!isSameLiveScope(originatingScope)) return;

    profileLockRef.current = true;
    setProfileNotice(undefined);
    try {
      await updateProfile.mutateAsync({
        revision: profile.data.revision,
        fullName: trimmedName || null,
        dateOfBirth: profile.data.dateOfBirth,
        nationality: profile.data.nationality,
        personalEmail: trimmedEmail || null,
      });
      if (!isSameLiveScope(originatingScope)) return;
      setEditingProfile(false);
      setProfileNotice('Đã cập nhật thông tin hồ sơ.');
    } catch (error) {
      if (!isSameLiveScope(originatingScope)) return;
      if (error instanceof ApiError && error.status === 409) {
        void profile.refetch();
        setProfileNotice('Hồ sơ vừa được cập nhật nơi khác. Vui lòng kiểm tra lại và lưu.');
      } else {
        setProfileNotice(error instanceof ApiError ? error.message : 'Không thể cập nhật hồ sơ lúc này.');
      }
    } finally {
      profileLockRef.current = false;
    }
  }

  async function submitPasswordChange() {
    if (passwordLockRef.current || !scope) return;
    if (!currentPassword || !newPassword) {
      setPasswordNotice('Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.');
      return;
    }
    if (newPassword.length > 72 || currentPassword.length > 72) {
      setPasswordNotice('Mật khẩu vượt quá độ dài tối đa 72 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordNotice('Mật khẩu xác nhận không khớp.');
      return;
    }
    const originatingScope = scope;
    if (!isSameLiveScope(originatingScope)) return;

    passwordLockRef.current = true;
    setPasswordNotice(undefined);
    try {
      await changePassword.mutateAsync({ currentPassword, newPassword });
      if (!isSameLiveScope(originatingScope)) return;
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await authActions.logout();
    } catch (error) {
      if (!isSameLiveScope(originatingScope)) return;
      setPasswordNotice(error instanceof ApiError ? error.message : 'Không thể đổi mật khẩu lúc này.');
    } finally {
      passwordLockRef.current = false;
    }
  }

  const displayName = profile.data?.fullName ?? session?.user.username ?? 'Hành khách';

  return (
    <PassengerScaffold title="Tài khoản">
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={profile.isFetching} onRefresh={() => { void profile.refetch(); }} tintColor={colors.accent} />}>
        {profile.isLoading && !profile.data ? (
          <VoyageLoadingSkeleton label="Đang tải hồ sơ hành khách…" />
        ) : profile.error ? (
          <ErrorBlock error={profile.error} onRetry={() => { void profile.refetch(); }} />
        ) : (
          <VoyageEntrance variant="hero">
            <View style={styles.editorialProfileSection}>
              <View style={styles.profileHeader}>
                <View style={[styles.avatar, { backgroundColor: colors.heroSurface, borderColor: colors.accentGold }]}>
                  <Text style={[styles.avatarText, { color: colors.textOnHero }]}>{initialsFromName(displayName)}</Text>
                </View>
                <View style={styles.profileInfo}>
                  <Text style={[typography.h1, { color: colors.textPrimary }]}>{displayName}</Text>
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>
                    @{profile.data?.username ?? session?.user.username}
                  </Text>
                </View>
              </View>

              <View style={[styles.profileMetaList, { borderTopColor: colors.divider }]}>
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  Số điện thoại: {profile.data?.normalizedPhone ?? 'Chưa cập nhật'}
                </Text>
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  Email: {profile.data?.personalEmail ?? 'Chưa cập nhật'}
                </Text>
              </View>

              {profileNotice && (
                <StatusBanner
                  tone={profileNotice.startsWith('Đã cập nhật') ? 'success' : 'error'}
                  message={profileNotice}
                />
              )}
              {profile.data && !editingProfile && (
                <SecondaryButton label="Chỉnh sửa hồ sơ" onPress={startEdit} />
              )}
              {editingProfile && (
                <View style={styles.form}>
                  <AppInput
                    label="Họ và tên"
                    value={fullNameDraft}
                    onChangeText={setFullNameDraft}
                    icon="person"
                    autoCapitalize="words"
                  />
                  <AppInput
                    label="Email cá nhân"
                    value={emailDraft}
                    onChangeText={setEmailDraft}
                    icon="mail"
                    keyboardType="email-address"
                    onSubmitEditing={() => { void saveProfile(); }}
                  />
                  <PrimaryButton label="Lưu hồ sơ" loading={updateProfile.isPending} onPress={() => { void saveProfile(); }} />
                  <PassengerButton label="Hủy" variant="text" onPress={() => setEditingProfile(false)} />
                </View>
              )}
            </View>
          </VoyageEntrance>
        )}

        {/* Borderless Appearance section */}
        <VoyageEntrance delay={staggerDelay(1)}>
          <View style={[styles.editorialDividerSection, { borderTopColor: colors.divider }]}>
            <SectionHeading title="Giao diện" />
            <SlidingSegmentedControl
              items={THEME_OPTIONS}
              selected={preference}
              onSelect={setPreference}
              tone={colors.scheme === 'dark' ? 'navy' : 'light'}
            />
          </View>
        </VoyageEntrance>

        {/* Borderless Account utilities */}
        <VoyageEntrance delay={staggerDelay(2)}>
          <View style={[styles.borderlessList, { borderTopColor: colors.divider }]}>
            <ActionRow title="Đặt chỗ của tôi" icon="assignment_ind" onPress={() => router.push('/passenger-bookings')} />
            <ActionRow title="Gói & quyền lợi cá nhân" icon="room_service" onPress={() => router.push('/passenger-packages')} />
            <ActionRow title="Hỗ trợ hành khách" icon="support_agent" onPress={() => router.push('/support')} />
          </View>
        </VoyageEntrance>

        {/* Borderless Security section */}
        <VoyageEntrance delay={staggerDelay(3)}>
          <View style={[styles.editorialDividerSection, { borderTopColor: colors.divider }]}>
            <SectionHeading title="Đổi mật khẩu" />
            <AppInput
              label="Mật khẩu hiện tại"
              value={currentPassword}
              onChangeText={setCurrentPassword}
              password
            />
            <AppInput
              label="Mật khẩu mới"
              value={newPassword}
              onChangeText={setNewPassword}
              password
            />
            <AppInput
              label="Xác nhận mật khẩu mới"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              password
              onSubmitEditing={() => { void submitPasswordChange(); }}
            />
            {passwordNotice && <StatusBanner tone="error" message={passwordNotice} />}
            <SecondaryButton
              label="Đổi mật khẩu & đăng nhập lại"
              loading={changePassword.isPending}
              onPress={() => { void submitPasswordChange(); }}
            />
          </View>
        </VoyageEntrance>

        <SecondaryButton
          label="Đăng xuất"
          tone="danger"
          loading={loggingOut}
          onPress={() => {
            setLoggingOut(true);
            void authActions.logout().finally(() => setLoggingOut(false));
          }}
        />
      </ScrollView>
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
  stickyGlassBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radii.lg,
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
    gap: 2,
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
});
