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

import {
  SlidingSegmentedControl,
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
import {
  AppInput,
  BentoCard,
  BentoCell,
  BentoRow,
  GlassContainer,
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

function QuickBentoTile({
  icon,
  title,
  subtitle,
  iconBg,
  iconColor,
  staggerIndex,
  onPress,
}: {
  icon: MaterialIconName;
  title: string;
  subtitle: string;
  iconBg: string;
  iconColor: string;
  staggerIndex?: number;
  onPress: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <BentoCard
      variant="glass"
      density="spacious"
      staggerIndex={staggerIndex}
      accessibilityLabel={`${title}, ${subtitle}`}
      onPress={onPress}
      style={styles.tileCard}>
      <View style={[styles.tileIconWrap, { backgroundColor: iconBg }]}>
        <MaterialIcon name={icon} color={iconColor} size={22} />
      </View>
      <Text style={[typography.h3, { color: colors.textPrimary }]} numberOfLines={1}>{title}</Text>
      <Text style={[typography.caption, { color: colors.textSecondary }]} numberOfLines={1}>{subtitle}</Text>
    </BentoCard>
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
  const { colors } = useThemeTokens();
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
      opacity: interpolate(scrollY.value, [0, 150], [1, 0.86], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(scrollY.value, [0, 150], [1, 0.965], Extrapolation.CLAMP) },
      ],
    };
  });

  const stickyHeaderStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [85, 145], [0, 1], Extrapolation.CLAMP),
    transform: [
      { translateY: reduced ? 0 : interpolate(scrollY.value, [85, 145], [-12, 0], Extrapolation.CLAMP) },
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
  const showStickyBar = Boolean(bookingId && (trip || matchedHomeCard));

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
              <BentoCard variant="glass" density="compact" style={styles.actionListCard}>
                <ActionRow title="Xem danh sách đặt chỗ" icon="assignment_ind" onPress={() => router.push('/passenger-bookings')} />
                <ActionRow title="Tài khoản & hồ sơ" icon="person" onPress={() => router.push('/account')} />
              </BentoCard>
            </View>
          ) : detail.isLoading && !trip && !matchedHomeCard ? (
            <VoyageLoadingSkeleton label="Đang tải chi tiết chuyến đi…" />
          ) : (
            <View style={styles.section}>
              <Animated.View style={heroScrollStyle}>
                <VoyageEntrance variant="hero">
                  <BentoCard variant="hero" density="spacious" style={styles.heroCard}>
                    <View style={styles.heroOrbit} accessible={false} pointerEvents="none" />
                    <View style={styles.heroTopRow}>
                      <StatusBadge
                        label={tripStatusLabel(activeCruiseStatus)}
                        tone={heroTone.tone}
                        live={heroTone.live}
                      />
                      {trip?.bookingCode && (
                        <Text style={[styles.heroCode, { color: colors.accentGold }]}>{trip.bookingCode}</Text>
                      )}
                    </View>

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
                        <MaterialIcon name="location_on" color={colors.accentGold} size={16} />
                        <Text style={[styles.heroShipName, { color: colors.textOnHeroSecondary }]} numberOfLines={2}>
                          {parsedTitle.routeSubtitle}
                        </Text>
                      </View>
                    ) : null}

                    {shipDisplayName && (
                      <View style={styles.heroShipRow}>
                        <MaterialIcon name="directions_boat" color={colors.accentGold} size={16} />
                        <Text style={[typography.caption, { color: colors.textOnHeroSecondary, flex: 1 }]} numberOfLines={1}>
                          {shipDisplayName}
                        </Text>
                      </View>
                    )}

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

                    {trip && (
                      <View
                        style={[
                          styles.heroCabinStrip,
                          { backgroundColor: colors.heroSurfaceInset, borderColor: colors.heroBorder },
                        ]}>
                        <View style={styles.heroCabinItem}>
                          <Text style={[typography.micro, { color: colors.textOnHeroSecondary }]}>Cabin</Text>
                          <Text style={[typography.caption, { color: colors.textOnHero, fontWeight: '700' }]}>
                            {trip.myCabinCode ?? 'Chưa phân'}
                            {trip.myDeckCode ? ` · Tầng ${trip.myDeckCode}` : ''}
                          </Text>
                        </View>
                        <View style={styles.heroCabinItem}>
                          <Text style={[typography.micro, { color: colors.textOnHeroSecondary }]}>Check-in</Text>
                          <Text style={[typography.caption, { color: colors.textOnHero, fontWeight: '700' }]}>
                            {checkinStatusLabel(trip.myCheckinStatus)}
                          </Text>
                        </View>
                        <View style={styles.heroCabinItem}>
                          <Text style={[typography.micro, { color: colors.textOnHeroSecondary }]}>Đi cùng</Text>
                          <Text style={[typography.caption, { color: colors.textOnHero, fontWeight: '700' }]}>
                            {trip.travelCompanions.length} khách
                          </Text>
                        </View>
                      </View>
                    )}
                  </BentoCard>
                </VoyageEntrance>
              </Animated.View>

              {detail.error && <ErrorBlock error={detail.error} onRetry={() => { void detail.refetch(); }} />}

              <View style={styles.bentoStack}>
                <BentoRow>
                  <BentoCell>
                    <QuickBentoTile
                      icon="qr_code_2"
                      title="Thẻ QR"
                      subtitle="Lên tàu & dịch vụ"
                      iconBg={colors.accentGoldSoft}
                      iconColor={colors.accentGoldText}
                      staggerIndex={0}
                      onPress={() => router.push('/passenger-qr')}
                    />
                  </BentoCell>
                  <BentoCell>
                    <QuickBentoTile
                      icon="explore"
                      title="Bản đồ 3D"
                      subtitle="Tầng & khu vực"
                      iconBg={colors.accentSoft}
                      iconColor={colors.accent}
                      staggerIndex={1}
                      onPress={() => router.push('/ship-explorer')}
                    />
                  </BentoCell>
                </BentoRow>
                <BentoRow>
                  <BentoCell>
                    <QuickBentoTile
                      icon="sailing"
                      title="Lịch trình"
                      subtitle="Các điểm cảng dừng"
                      iconBg={colors.surfaceMuted}
                      iconColor={colors.textPrimary}
                      staggerIndex={2}
                      onPress={() => router.push('/itinerary')}
                    />
                  </BentoCell>
                  <BentoCell>
                    <QuickBentoTile
                      icon="room_service"
                      title="Dịch vụ"
                      subtitle="Quyền lợi & hoạt động"
                      iconBg={colors.accentGoldSoft}
                      iconColor={colors.accentGoldText}
                      staggerIndex={3}
                      onPress={() => router.push('/services')}
                    />
                  </BentoCell>
                </BentoRow>
              </View>

              {nextStopInfo.stop && (
                <BentoCard
                  variant="glass"
                  density="spacious"
                  staggerIndex={4}
                  onPress={() => router.push('/itinerary')}>
                  <View style={styles.spotlightTop}>
                    <View style={[styles.spotlightIcon, { backgroundColor: colors.accentSoft }]}>
                      <MaterialIcon name="sailing" color={colors.accent} size={20} />
                    </View>
                    <View style={styles.spotlightText}>
                      <Text style={[typography.micro, { color: colors.accent }]}>
                        {nextStopInfo.kind === 'current-port' ? 'Đang neo đậu tại cảng' : 'Điểm dừng tiếp theo'}
                      </Text>
                      <Text style={[typography.h3, { color: colors.textPrimary }]} numberOfLines={1}>
                        {nextStopInfo.stop.portName}
                      </Text>
                    </View>
                    <StatusBadge
                      label={timingStatusLabel(nextStopInfo.stop.timingStatus)}
                      tone={timingTone(nextStopInfo.stop.timingStatus)}
                    />
                  </View>
                  <View style={[styles.spotlightFooter, { borderTopColor: colors.divider }]}>
                    <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                      Dự kiến đến: {formatVietnamDateTime(nextStopInfo.stop.plannedArrivalAt)}
                    </Text>
                    <MaterialIcon name="chevron_right" color={colors.accent} size={18} />
                  </View>
                </BentoCard>
              )}

              <BentoCard variant="glass" density="compact" staggerIndex={5} style={styles.actionListCard}>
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
              </BentoCard>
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
            {trips.data?.map((trip, index) => {
              const selected = activeBookingId?.toLowerCase() === trip.bookingId.toLowerCase();
              const tone = tripStatusTone(trip.cruiseStatus);
              const parsedTrip = parseVoyageTitle(trip.cruiseTitle);
              return (
                <BentoCard
                  key={trip.bookingId}
                  variant="glass"
                  density="spacious"
                  staggerIndex={index}
                  style={selected ? { borderColor: colors.accentGold, borderWidth: 1.5 } : undefined}>
                  <View style={styles.cardHeaderRow}>
                    <StatusBadge label={tripStatusLabel(trip.cruiseStatus)} tone={tone.tone} live={tone.live} />
                    {selected && <StatusBadge label="Đang chọn" tone="gold" />}
                  </View>
                  <View style={styles.heroTitleRow}>
                    <Text style={[typography.h2, { color: colors.textPrimary, flexShrink: 1 }]}>{parsedTrip.shipTitle}</Text>
                    {parsedTrip.durationBadge && (
                      <View style={[styles.durationPillCompact, { backgroundColor: colors.accentGoldSoft }]}>
                        <Text style={[styles.durationPillCompactText, { color: colors.accentGoldText }]}>
                          {parsedTrip.durationBadge}
                        </Text>
                      </View>
                    )}
                  </View>
                  {parsedTrip.routeSubtitle && (
                    <View style={styles.metaRow}>
                      <MaterialIcon name="location_on" color={colors.accent} size={15} />
                      <Text style={[typography.caption, { color: colors.textSecondary, flex: 1 }]} numberOfLines={2}>
                        {parsedTrip.routeSubtitle}
                      </Text>
                    </View>
                  )}
                    <View style={styles.metaRow}>
                      <MaterialIcon name="directions_boat" color={colors.accent} size={16} />
                      <Text style={[typography.caption, { color: colors.textSecondary }]}>
                        {trip.shipName || 'Chưa cập nhật tàu'} · Mã {trip.bookingCode}
                      </Text>
                    </View>
                    <View style={[styles.schedulePill, { backgroundColor: colors.surfaceMuted }]}>
                      <Text style={[typography.caption, { color: colors.textPrimary, fontWeight: '600' }]}>
                        {formatVietnamDateTime(trip.departureAt)} → {formatVietnamDateTime(trip.returnAt)}
                      </Text>
                    </View>
                    <View style={styles.cardAction}>
                      {selected ? (
                        <SecondaryButton
                          label="Tiếp tục với chuyến này"
                          icon="check_circle"
                          onPress={() => {
                            if (scope && (isSameLiveScope(scope) || useAuth.getState().mode === 'offline')) {
                              setScopedBookingId(scope, trip.bookingId);
                              router.replace('/home');
                            }
                          }}
                        />
                      ) : (
                        <PrimaryButton
                          label="Chọn chuyến này"
                          icon="arrow_forward"
                          onPress={() => {
                            if (scope && (isSameLiveScope(scope) || useAuth.getState().mode === 'offline')) {
                              setScopedBookingId(scope, trip.bookingId);
                              router.replace('/home');
                            }
                          }}
                        />
                      )}
                    </View>
                  </BentoCard>
              );
            })}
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
              <Animated.View style={heroScrollStyle}>
                <VoyageEntrance variant="hero">
                  <BentoCard variant="hero" density="spacious">
                    <StatusBadge
                      label={tripStatusLabel(detail.data?.cruiseStatus)}
                      tone={tripStatusTone(detail.data?.cruiseStatus).tone}
                      live={tripStatusTone(detail.data?.cruiseStatus).live}
                    />
                    <View style={styles.heroTitleRow}>
                      <Text style={[typography.h2, { color: colors.textOnHero, flexShrink: 1 }]}>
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
                  </BentoCard>
                </VoyageEntrance>
              </Animated.View>

              <View style={styles.timeline}>
                {stops.map((stop, index) => {
                  const isLast = index === stops.length - 1;
                  const isNext = nextStopInfo.stop?.seq === stop.seq && nextStopInfo.stop?.portCode === stop.portCode;
                  const isDeparted = Boolean(stop.actualDepartedAt);
                  const editorialTime = formatEditorialTimePair(stop.plannedArrivalAt, stop.plannedDepartureAt);
                  return (
                    <View key={`${stop.seq}-${stop.portCode}`} style={styles.timelineRow}>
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

                      <View style={styles.timelineCardWrap}>
                        <BentoCard
                          variant="glass"
                          density="spacious"
                          staggerIndex={index}
                          style={isNext ? { borderColor: colors.accentGold, borderWidth: 1.5 } : undefined}>
                          <View style={styles.cardHeaderRow}>
                            <Text style={[typography.h3, { color: colors.textPrimary, flex: 1 }]}>{stop.portName}</Text>
                            <StatusBadge
                              label={timingStatusLabel(stop.timingStatus)}
                              tone={timingTone(stop.timingStatus)}
                              live={isNext && nextStopInfo.kind === 'current-port'}
                            />
                          </View>
                          {typeof stop.delayMinutes === 'number' && stop.delayMinutes > 0 && (
                            <Text style={[typography.caption, { color: colors.status.warning.fg }]}>
                              Điều chỉnh trễ khoảng {stop.delayMinutes} phút
                            </Text>
                          )}

                          {/* Editorial tabular-nums time pair */}
                          <View style={[styles.editorialTimeBlock, { borderTopColor: colors.divider }]}>
                            <View style={styles.editorialTimeRow}>
                              <MaterialIcon name="schedule" color={colors.accent} size={16} />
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

                          {(stop.estimatedArrivalAt || stop.estimatedDepartureAt || stop.actualArrivedAt || stop.actualDepartedAt) && (
                            <View style={[styles.actualBox, { borderTopColor: colors.divider }]}>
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
                        </BentoCard>
                      </View>
                    </View>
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
            <BentoCard variant="glass" density="spacious">
              <View style={styles.profileHeader}>
                <View style={[styles.avatar, { backgroundColor: colors.heroSurface, borderColor: colors.accentGold }]}>
                  <Text style={[styles.avatarText, { color: colors.textOnHero }]}>{initialsFromName(displayName)}</Text>
                </View>
                <View style={styles.profileInfo}>
                  <Text style={[typography.h2, { color: colors.textPrimary }]}>{displayName}</Text>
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
            </BentoCard>
          </VoyageEntrance>
        )}

        {/* Live Light / Dark / System Theme Switcher */}
        <VoyageEntrance delay={staggerDelay(1)}>
          <BentoCard variant="glass" density="spacious">
            <SectionHeading title="Giao diện" />
            <SlidingSegmentedControl
              items={THEME_OPTIONS}
              selected={preference}
              onSelect={setPreference}
              tone={colors.scheme === 'dark' ? 'navy' : 'light'}
            />
          </BentoCard>
        </VoyageEntrance>

        <VoyageEntrance delay={staggerDelay(2)}>
          <BentoCard variant="glass" density="compact" style={styles.actionListCard}>
            <ActionRow title="Đặt chỗ của tôi" icon="assignment_ind" onPress={() => router.push('/passenger-bookings')} />
            <ActionRow title="Gói & quyền lợi cá nhân" icon="room_service" onPress={() => router.push('/passenger-packages')} />
            <ActionRow title="Hỗ trợ hành khách" icon="support_agent" onPress={() => router.push('/support')} />
          </BentoCard>
        </VoyageEntrance>

        <VoyageEntrance delay={staggerDelay(3)}>
          <BentoCard variant="glass" density="spacious">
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
          </BentoCard>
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
