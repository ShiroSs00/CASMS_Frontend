import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  AppState,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import {
  SPRING_LAYOUT_TRANSITION,
  TactilePressable,
  VoyageLoadingSkeleton,
} from '@/components/motion/MotionPrimitives';
import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { EmptyState, PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { motion } from '@/constants/motion';
import { spacing } from '@/constants/ocevie';
import {
  BentoCard,
  BentoCell,
  BentoRow,
  SecondaryButton,
  StatusBadge,
  type StatusBadgeTone,
  radii,
  space,
  typography,
  useThemeTokens,
} from '@/design-system';
import { passengerPackagesLink, shipExplorerLink } from '@/features/auth/workspace-navigation';
import { ApiError } from '@/lib/api';
import { attendanceStatusLabel, checkinStatusLabel, deckDisplayLabel, regulationScopeLabel } from '@/lib/display-labels';

import { useActiveBookingId, usePassengerScope, useTripDetailQuery } from './passenger-clean-core-hooks';
import { OfflineCacheBanner } from './OfflineCacheBanner';
import { useSelectedTrip } from './passenger-trip-store';
import {
  classifyEntitlement,
  describeUsageHistoryState,
  ENTITLEMENT_GROUP_LABELS,
  entitlementSourceLabel,
  filterEntitlements,
  formatEntitlementValidity,
  formatVietnamDateTime,
  groupEntitlementKey,
  menuProvenanceLabel,
  menusForOffering,
  syncCompletenessLabel,
  type EntitlementGroupKey,
  type ServicesFilter,
} from './passenger-services-model';
import type { TripEntitlementDetail } from './passenger-clean-core-types';

const FILTER_OPTIONS: { key: ServicesFilter; label: string }[] = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'SERVICE', label: 'Dịch vụ' },
  { key: 'ACTIVITY', label: 'Hoạt động' },
  { key: 'ACTIVE', label: 'Đang hiệu lực' },
  { key: 'SCHEDULED', label: 'Theo lịch' },
];

type SelectedEntitlementRef = {
  entitlementId: string;
  bookingId: string;
  apiUrl: string;
  owner: string;
  signedInAt: number;
  selectionSeq: number;
};

function entitlementTone(state: string): StatusBadgeTone {
  if (state === 'ACTIVE_NOW') return 'success';
  if (state === 'UPCOMING' || state === 'SCHEDULED_INFO') return 'info';
  if (state === 'EXPIRED' || state === 'REVOKED_OR_INACTIVE') return 'neutral';
  return 'warning';
}

function computeNextBoundaryDelayMs(entitlements: TripEntitlementDetail[] | undefined, nowMs: number): number {
  let nearestDelta = 30_000;
  for (const item of entitlements ?? []) {
    for (const ts of [item.validFrom, item.validTo]) {
      if (!ts) continue;
      const ms = Date.parse(ts);
      if (!Number.isFinite(ms)) continue;
      const delta = ms - nowMs;
      if (delta > 0 && delta < nearestDelta) {
        nearestDelta = delta;
      }
    }
  }
  return Math.max(250, Math.min(60_000, nearestDelta + 50));
}

export function CleanCoreServicesWorkspace({
  initialFilter = 'ALL',
  title = 'Dịch vụ & hoạt động',
}: {
  initialFilter?: ServicesFilter;
  title?: string;
}) {
  const router = useRouter();
  const { bookingId: routeBookingId } = useLocalSearchParams<{ bookingId?: string | string[] }>();
  const requestedBookingId = Array.isArray(routeBookingId) ? routeBookingId[0] : routeBookingId;
  const { colors } = useThemeTokens();
  const reduced = useMotionPreference();
  const { scope } = usePassengerScope();
  const bookingId = useActiveBookingId(requestedBookingId);
  const selectionSeq = useSelectedTrip(s => s.selectionSeq);
  const detail = useTripDetailQuery(bookingId);
  const [filter, setFilter] = useState<ServicesFilter>(initialFilter);
  const [selectedRef, setSelectedRef] = useState<SelectedEntitlementRef | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const delayMs = computeNextBoundaryDelayMs(detail.data?.entitlements, nowMs);
    const timer = setTimeout(() => {
      setNowMs(Date.now());
    }, delayMs);
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        setNowMs(Date.now());
      }
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [detail.data?.entitlements, nowMs]);

  const filtered = useMemo(
    () => filterEntitlements(detail.data?.entitlements ?? [], filter, nowMs),
    [detail.data?.entitlements, filter, nowMs],
  );

  const grouped = useMemo(() => {
    const map = new Map<EntitlementGroupKey, TripEntitlementDetail[]>();
    for (const item of filtered) {
      const key = groupEntitlementKey(item);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [filtered]);

  const selected = useMemo(() => {
    if (!selectedRef || !bookingId || !scope || !detail.data) return null;
    if (
      selectedRef.bookingId.toLowerCase() !== bookingId.toLowerCase()
      || selectedRef.apiUrl !== scope.apiUrl
      || selectedRef.owner !== scope.owner
      || selectedRef.signedInAt !== scope.signedInAt
      || selectedRef.selectionSeq !== selectionSeq
    ) {
      return null;
    }
    return detail.data.entitlements.find(e => e.entitlementId === selectedRef.entitlementId) ?? null;
  }, [selectedRef, bookingId, scope, detail.data, selectionSeq]);

  const selectedMenus = useMemo(
    () => (selected && detail.data ? menusForOffering(detail.data.menus, selected.cruiseOfferingId) : []),
    [detail.data, selected],
  );

  const usage = detail.data?.usageHistory;
  const regulations = detail.data?.regulations ?? [];
  const selectedGroup = selected ? groupEntitlementKey(selected) : null;

  return (
    <PassengerScaffold title={title}>
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={detail.isFetching} tintColor={colors.accent} onRefresh={() => { if (bookingId) void detail.refetch(); }} />}>
        {!bookingId ? (
          <EmptyState
            icon="room_service"
            title="Chưa chọn chuyến đi"
            description="Chọn một chuyến đi ở tab Chuyến đi để xem dịch vụ và quyền lợi."
          />
        ) : detail.isLoading && !detail.data ? (
          <VoyageLoadingSkeleton label="Đang tải dịch vụ & quyền lợi…" />
        ) : detail.error ? (
          <StatusBanner
            tone="error"
            title="Chưa tải được dịch vụ"
            message={detail.error instanceof ApiError ? detail.error.message : 'Vui lòng thử lại.'}
            action={<SecondaryButton label="Thử lại" compact onPress={() => { void detail.refetch(); }} />}
          />
        ) : (
          <View style={styles.section}>
            <OfflineCacheBanner
              visible={detail.fromOfflineCache}
              cachedAtMs={detail.cachedAtMs}
              staleNotice={detail.staleNotice}
            />

            <VoyageEntrance variant="hero">
              <TactilePressable
                accessibilityRole="button"
                accessibilityLabel="Xem gói và quyền lợi cá nhân"
                haptic="selection"
                scaleTo={0.985}
                onPress={() => router.push(passengerPackagesLink(bookingId))}
                style={[
                  styles.packageSummaryCard,
                  {
                    backgroundColor: colors.heroSurface,
                    borderColor: colors.heroBorder,
                  },
                ]}>
                <View style={styles.packageSummaryTop}>
                  <View style={styles.packageSummaryLead}>
                    <Text style={[typography.h3, { color: colors.textOnHero }]} numberOfLines={1}>
                      Gói & quyền lợi cá nhân
                    </Text>
                    <Text style={[typography.caption, { color: colors.textOnHeroSecondary }]} numberOfLines={1}>
                      {detail.data?.packageName ?? 'Xem chi tiết gói & đặc quyền đã đăng ký'}
                    </Text>
                  </View>
                  <View style={styles.packageSummaryTrail}>
                    <StatusBadge
                      label={`${detail.data?.entitlements?.length ?? 0} quyền lợi`}
                      tone="gold"
                      size="sm"
                    />
                    <MaterialIcon name="chevron_right" color={colors.accentGold} size={20} />
                  </View>
                </View>
              </TactilePressable>
            </VoyageEntrance>

            <View accessibilityRole="tablist" accessibilityLabel="Bộ lọc dịch vụ và hoạt động" style={styles.filterWrap}>
              {FILTER_OPTIONS.map(opt => {
                const active = filter === opt.key;
                return (
                  <TactilePressable
                    key={opt.key}
                    accessibilityRole="button"
                    accessibilityLabel={opt.label}
                    accessibilityState={{ selected: active }}
                    haptic="selection"
                    onPress={() => setFilter(opt.key)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.primaryAction : colors.surface,
                        borderColor: active ? colors.primaryAction : colors.borderStrong,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption,
                        {
                          color: active ? colors.primaryActionText : colors.textPrimary,
                          fontWeight: active ? '700' : '600',
                        },
                      ]}>
                      {opt.label}
                    </Text>
                  </TactilePressable>
                );
              })}
            </View>

            {grouped.length === 0 ? (
              <EmptyState
                icon="room_service"
                title="Chưa có mục phù hợp"
                description="Không có dịch vụ hoặc hoạt động nào khớp bộ lọc hiện tại."
              />
            ) : (
              <Animated.View
                key={filter}
                entering={reduced ? undefined : FadeIn.duration(motion.filterTransition)}
                layout={reduced ? undefined : SPRING_LAYOUT_TRANSITION}
                style={styles.section}>
                {grouped.map(([groupKey, items]) => (
                  <Animated.View key={groupKey} layout={reduced ? undefined : SPRING_LAYOUT_TRANSITION} style={styles.groupBlock}>
                    <SectionHeading title={ENTITLEMENT_GROUP_LABELS[groupKey]} />
                    <View style={styles.serviceList}>
                      {items.map(item => {
                        const cls = classifyEntitlement(item, nowMs);
                        const isShore = groupKey === 'SHORE_ACTIVITY';
                        const deckLabel = !isShore ? deckDisplayLabel(item.deckCode) : null;
                        const placeParts = [item.locationSummary?.trim(), deckLabel].filter(Boolean);
                        const locationLine = placeParts.length > 0
                          ? placeParts.join(' · ')
                          : `Nguồn: ${entitlementSourceLabel(item.entitlementSource)}`;
                        const validityText = formatEntitlementValidity(item.validFrom, item.validTo);
                        return (
                          <TactilePressable
                            key={item.entitlementId}
                            accessibilityRole="button"
                            accessibilityLabel={`${item.offeringName}, ${cls.label}`}
                            haptic="selection"
                            scaleTo={0.985}
                            onPress={() => {
                              if (bookingId && scope) {
                                setSelectedRef({
                                  entitlementId: item.entitlementId,
                                  bookingId,
                                  apiUrl: scope.apiUrl,
                                  owner: scope.owner,
                                  signedInAt: scope.signedInAt,
                                  selectionSeq,
                                });
                              }
                            }}
                            style={[
                              styles.serviceRowCard,
                              {
                                backgroundColor: colors.surface,
                                borderColor: colors.border,
                              },
                            ]}>
                            <View style={styles.serviceRowHeader}>
                              <Text style={[typography.h3, { color: colors.textPrimary, flex: 1 }]}>
                                {item.offeringName}
                              </Text>
                              <MaterialIcon name="chevron_right" color={colors.textSecondary} size={20} />
                            </View>
                            <View style={styles.serviceBadgeRow}>
                              <StatusBadge
                                label={cls.label}
                                tone={entitlementTone(cls.key)}
                                live={cls.key === 'ACTIVE_NOW' && Boolean(item.currentlyScheduled)}
                                size="sm"
                              />
                              {item.currentlyScheduled && (
                                <StatusBadge label="Trong khung lịch" tone="gold" size="sm" />
                              )}
                            </View>
                            <Text style={[typography.caption, { color: colors.textSecondary }]}>
                              {locationLine}
                            </Text>
                            {validityText ? (
                              <Text style={[typography.micro, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                                Hiệu lực: {validityText}
                              </Text>
                            ) : null}
                          </TactilePressable>
                        );
                      })}
                    </View>
                  </Animated.View>
                ))}
              </Animated.View>
            )}

            {/* ISS-03: Stacked full-width header so long sync badge never squeezes heading */}
            <View style={[styles.editorialSection, { borderTopColor: colors.divider }]}>
              <View style={styles.historyHeaderStack}>
                <Text style={[typography.h2, { color: colors.textPrimary }]} accessibilityRole="header">
                  Lịch sử sử dụng & điểm danh
                </Text>
                <StatusBadge label={syncCompletenessLabel(usage?.syncCompleteness)} tone="neutral" size="sm" />
              </View>
              {usage?.lastSyncedAt && (
                <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                  Cập nhật gần nhất: {formatVietnamDateTime(usage.lastSyncedAt)}
                </Text>
              )}
              {(() => {
                const historyView = describeUsageHistoryState(usage);
                return (
                  <>
                    {historyView.partialBannerText && (
                      <Text style={[typography.caption, { color: colors.textSecondary }]}>
                        {historyView.partialBannerText}
                      </Text>
                    )}

                    <BentoRow gap={12}>
                      <BentoCell>
                        <View style={[styles.summaryBox, { backgroundColor: colors.surfaceMuted }]}>
                          <Text style={[typography.metric, { color: colors.textPrimary, fontVariant: ['tabular-nums'] }]}>
                            {historyView.usageCountText}
                          </Text>
                          <Text style={[typography.caption, { color: colors.textSecondary }]}>
                            {historyView.usageCountLabel}
                          </Text>
                        </View>
                      </BentoCell>
                      <BentoCell>
                        <View style={[styles.summaryBox, { backgroundColor: colors.surfaceMuted }]}>
                          <Text style={[typography.metric, { color: colors.textPrimary, fontVariant: ['tabular-nums'] }]}>
                            {historyView.attendanceCountText}
                          </Text>
                          <Text style={[typography.caption, { color: colors.textSecondary }]}>
                            {historyView.attendanceCountLabel}
                          </Text>
                        </View>
                      </BentoCell>
                    </BentoRow>

                    {!usage || (usage.usageEvents?.length ?? 0) === 0 ? (
                      <Text style={[typography.caption, { color: colors.textSecondary }]}>
                        {historyView.usageEmptyText}
                      </Text>
                    ) : (
                      usage.usageEvents.map(ev => (
                        <View key={ev.usageEventId} style={[styles.historyRow, { borderTopColor: colors.divider }]}>
                          <Text style={[typography.bodyStrong, { color: colors.textPrimary }]}>{ev.offeringName}</Text>
                          <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                            {formatVietnamDateTime(ev.occurredAt)}
                            {ev.locationSummary ? ` · ${ev.locationSummary}` : ''}
                          </Text>
                        </View>
                      ))
                    )}

                    <View style={[styles.divider, { backgroundColor: colors.divider }]} />
                    {!usage || (usage.attendanceEvents?.length ?? 0) === 0 ? (
                      <Text style={[typography.caption, { color: colors.textSecondary }]}>
                        {historyView.attendanceEmptyText}
                      </Text>
                    ) : (
                      usage.attendanceEvents.map(ev => (
                        <View key={ev.attendanceId} style={[styles.historyRow, { borderTopColor: colors.divider }]}>
                          <Text style={[typography.bodyStrong, { color: colors.textPrimary }]}>{ev.offeringName}</Text>
                          <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                            {formatVietnamDateTime(ev.occurredAt)} · {attendanceStatusLabel(ev.attendanceStatus)}
                            {ev.locationContext ? ` · ${ev.locationContext}` : ''}
                          </Text>
                        </View>
                      ))
                    )}
                  </>
                );
              })()}
            </View>

            {regulations.length > 0 && (
              <View style={[styles.editorialSection, { borderTopColor: colors.divider }]}>
                <SectionHeading title="Quy định dành cho hành khách" />
                {regulations.map(reg => (
                  <View key={`${reg.code}-${reg.version}`} style={[styles.historyRow, { borderTopColor: colors.divider }]}>
                    <Text style={[typography.h3, { color: colors.textPrimary }]}>{reg.title}</Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      {regulationScopeLabel(reg.scopeKind)} · Phiên bản {reg.version}
                    </Text>
                    <Text style={[typography.body, { color: colors.textSecondary }]}>{reg.body}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <PassengerSheet
        visible={selected !== null}
        title={selected?.offeringName ?? 'Chi tiết dịch vụ'}
        onClose={() => setSelectedRef(null)}>
        {selected && (
          <View style={styles.section}>
            <StatusBadge
              label={classifyEntitlement(selected, nowMs).label}
              tone={entitlementTone(classifyEntitlement(selected, nowMs).key)}
            />
            {selected.description && (
              <Text style={[typography.body, { color: colors.textSecondary }]}>{selected.description}</Text>
            )}
            <View style={[styles.detailMetaBox, { backgroundColor: colors.surfaceMuted }]}>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>
                Nguồn quyền lợi: {entitlementSourceLabel(selected.entitlementSource)}
              </Text>
              <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                Hiệu lực: {formatEntitlementValidity(selected.validFrom, selected.validTo) ?? 'Chưa giới hạn thời gian'}
              </Text>
              {(() => {
                const selectedDeckLabel = selectedGroup !== 'SHORE_ACTIVITY' ? deckDisplayLabel(selected.deckCode) : null;
                const placeParts = [selected.locationSummary?.trim(), selectedDeckLabel].filter(Boolean);
                if (placeParts.length === 0) return null;
                return (
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>
                    {selectedGroup === 'SHORE_ACTIVITY' ? 'Điểm trên bờ: ' : 'Địa điểm: '}
                    {placeParts.join(' · ')}
                  </Text>
                );
              })()}
              {selected.usageConditions && (
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  Điều kiện: {selected.usageConditions}
                </Text>
              )}
            </View>
            {selectedGroup !== 'SHORE_ACTIVITY' && (selected.modelAreaId || selected.deckCode) && (
              <SecondaryButton
                label="Xem vị trí trên bản đồ tàu"
                icon="explore"
                onPress={() => {
                  setSelectedRef(null);
                  router.push(
                    shipExplorerLink({
                      bookingId,
                      deckCode: selected.deckCode,
                      areaId: selected.modelAreaId,
                    }),
                  );
                }}
              />
            )}
            {selected.scheduledWindows.length > 0 && (
              <View style={styles.groupBlock}>
                <SectionHeading title="Khung giờ tổ chức" />
                {selected.scheduledWindows.map(win => (
                  <View key={win.windowId} style={[styles.windowRow, { backgroundColor: colors.surfaceMuted }]}>
                    <Text style={[typography.bodyStrong, { color: colors.textPrimary }]}>Khung {win.seq}</Text>
                    <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                      {formatVietnamDateTime(win.startsAt)} → {formatVietnamDateTime(win.endsAt)}
                    </Text>
                    <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                      Sức chứa: {win.capacity}
                    </Text>
                  </View>
                ))}
              </View>
            )}
            {selectedMenus.length > 0 && (
              <View style={styles.groupBlock}>
                <SectionHeading title="Thực đơn liên quan" />
                {selectedMenus.map(menu => (
                  <View key={menu.menuId} style={[styles.menuCard, { backgroundColor: colors.surfaceMuted }]}>
                    <Text style={[typography.h3, { color: colors.textPrimary }]}>
                      {menu.menuName}
                    </Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      {menuProvenanceLabel(menu.menuProvenance)}
                    </Text>
                    {menu.items
                      .slice()
                      .sort((a, b) => a.sortOrder - b.sortOrder)
                      .map(mi => (
                        <Text key={mi.menuItemId} style={[typography.body, { color: colors.textPrimary }]}>
                          • {mi.displayName}
                          {mi.portionDescription ? ` (${mi.portionDescription})` : ''}
                          {!mi.enabled ? ' — Tạm ngừng' : ''}
                        </Text>
                      ))}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </PassengerSheet>
    </PassengerScaffold>
  );
}

export function CleanCorePackagesScreen() {
  const { bookingId: routeBookingId } = useLocalSearchParams<{ bookingId?: string | string[] }>();
  const requestedBookingId = Array.isArray(routeBookingId) ? routeBookingId[0] : routeBookingId;
  const { colors } = useThemeTokens();
  const bookingId = useActiveBookingId(requestedBookingId);
  const detail = useTripDetailQuery(bookingId);
  const data = detail.data;
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const entitlements = data?.entitlements ?? [];

  useEffect(() => {
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        setNowMs(Date.now());
      }
    });
    return () => {
      sub.remove();
    };
  }, []);

  return (
    <PassengerScaffold title="Gói & quyền lợi" detail>
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={detail.isFetching} tintColor={colors.accent} onRefresh={() => { if (bookingId) void detail.refetch(); }} />}>
        {!bookingId ? (
          <EmptyState icon="room_service" title="Chưa chọn chuyến đi" description="Chọn một chuyến đi để xem quyền lợi cá nhân." />
        ) : detail.isLoading && !data ? (
          <VoyageLoadingSkeleton label="Đang tải gói và quyền lợi…" />
        ) : detail.error ? (
          <EmptyState icon="error" title="Chưa tải được quyền lợi" description="Vui lòng thử lại sau." />
        ) : (
          <View style={styles.section}>
            <OfflineCacheBanner
              visible={detail.fromOfflineCache}
              cachedAtMs={detail.cachedAtMs}
              staleNotice={detail.staleNotice}
            />
            <VoyageEntrance variant="hero">
              <BentoCard variant="hero" density="spacious">
                <StatusBadge label={`${entitlements.length} quyền lợi được cấp`} tone="gold" />
                <Text style={[typography.h1, { color: colors.textOnHero }]}>
                  {data?.packageName ?? 'Quyền lợi cá nhân'}
                </Text>
                {data?.isBooker && !data?.isParticipant && (
                  <Text style={[typography.caption, { color: colors.textOnHeroSecondary }]}>
                    Tài khoản người đặt chỗ không gắn quyền lợi cá nhân trực tiếp trên chuyến này.
                  </Text>
                )}
              </BentoCard>
            </VoyageEntrance>

            {entitlements.length > 0 ? (
              <BentoCard variant="glass" density="spacious">
                <SectionHeading title={`Quyền lợi cá nhân (${entitlements.length})`} />
                {entitlements.map(item => {
                  const cls = classifyEntitlement(item, nowMs);
                  const groupKey = groupEntitlementKey(item);
                  const isShore = groupKey === 'SHORE_ACTIVITY';
                  const deckLabel = !isShore ? deckDisplayLabel(item.deckCode) : null;
                  const placeParts = [item.locationSummary?.trim(), deckLabel].filter(Boolean);
                  const validityText = formatEntitlementValidity(item.validFrom, item.validTo);
                  return (
                    <View key={item.entitlementId} style={[styles.entitlementRow, { borderTopColor: colors.divider }]}>
                      <View style={styles.entitlementRowHeader}>
                        <Text style={[typography.bodyStrong, { color: colors.textPrimary, flex: 1 }]}>
                          {item.offeringName}
                        </Text>
                        <StatusBadge label={cls.label} tone={entitlementTone(cls.key)} size="sm" />
                      </View>
                      <Text style={[typography.caption, { color: colors.textSecondary }]}>
                        {ENTITLEMENT_GROUP_LABELS[groupKey]} · {entitlementSourceLabel(item.entitlementSource)}
                      </Text>
                      {placeParts.length > 0 && (
                        <Text style={[typography.caption, { color: colors.textSecondary }]}>
                          {isShore ? 'Điểm trên bờ: ' : 'Địa điểm: '}
                          {placeParts.join(' · ')}
                        </Text>
                      )}
                      {validityText && (
                        <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                          Hiệu lực: {validityText}
                        </Text>
                      )}
                    </View>
                  );
                })}
              </BentoCard>
            ) : data && (!data.isBooker || data.isParticipant) ? (
              <EmptyState
                icon="room_service"
                title="Chưa có quyền lợi cá nhân"
                description="Quyền lợi đi kèm chuyến đi của bạn sẽ hiển thị tại đây."
              />
            ) : null}

            {(data?.managedCompanions?.length ?? 0) > 0 && (
              <BentoCard variant="glass" density="spacious">
                <SectionHeading title="Người đi cùng do bạn quản lý" />
                {data?.managedCompanions.map(comp => (
                  <View key={comp.bookingPassengerId} style={[styles.historyRow, { borderTopColor: colors.divider }]}>
                    <Text style={[typography.bodyStrong, { color: colors.textPrimary }]}>{comp.fullName}</Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      Check-in: {checkinStatusLabel(comp.checkinStatus)} · {comp.activeEntitlementCount} quyền lợi
                    </Text>
                  </View>
                ))}
              </BentoCard>
            )}
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.md },
  fullBleedHeroWrap: {
    marginHorizontal: -spacing.xl,
    marginTop: -spacing.lg,
  },
  packageHeroBody: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingVertical: space.lg,
    gap: space.md,
  },
  carouselBleed: {
    marginHorizontal: -spacing.xl,
  },
  carouselContent: {
    paddingHorizontal: spacing.xl,
    gap: space.sm,
  },
  editorialSection: {
    borderTopWidth: 1,
    paddingTop: space.lg,
    gap: space.sm,
  },
  groupBlock: { gap: space.xs },
  packageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  packageIconWrap: {
    width: 44,
    height: 44,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  packageTextCol: { flex: 1, minWidth: 0, gap: 2 },
  packageSummaryCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: space.md,
  },
  packageSummaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  packageSummaryLead: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  packageSummaryTrail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  filterWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  serviceList: { gap: space.sm },
  serviceRowCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: space.md,
    gap: 6,
  },
  serviceRowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  serviceBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  historyHeaderStack: {
    gap: space.xs,
    alignItems: 'flex-start',
  },
  filterRow: { flexDirection: 'row', gap: space.xs, paddingVertical: 2 },
  chip: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    paddingVertical: 10,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  offeringIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offeringHeaderText: { flex: 1, minWidth: 0, gap: 2 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  summaryBox: {
    borderRadius: radii.md,
    padding: space.sm,
    gap: 2,
  },
  historyRow: { gap: 2, paddingTop: space.xs, borderTopWidth: 1 },
  entitlementRow: { gap: 4, paddingTop: space.sm, borderTopWidth: 1 },
  entitlementRowHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  divider: { height: 1, marginVertical: space.xxs },
  detailMetaBox: {
    borderRadius: radii.md,
    padding: space.sm,
    gap: 4,
  },
  windowRow: {
    borderRadius: radii.sm,
    padding: space.sm,
    gap: 2,
  },
  menuCard: {
    borderRadius: radii.md,
    padding: space.sm,
    gap: 6,
  },
});
