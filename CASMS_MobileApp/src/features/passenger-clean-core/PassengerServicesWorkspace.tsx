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
import Animated from 'react-native-reanimated';

import { MEDIA, resolveServiceMedia } from '../../assets/media';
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
import { spacing } from '@/constants/ocevie';
import {
  BentoCard,
  BentoCell,
  BentoRow,
  EditorialCarouselCard,
  LuxuryImageHero,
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
import { checkinStatusLabel } from '@/lib/display-labels';

import { useActiveBookingId, usePassengerScope, useTripDetailQuery } from './passenger-clean-core-hooks';
import { OfflineCacheBanner } from './OfflineCacheBanner';
import { useSelectedTrip } from './passenger-trip-store';
import {
  classifyEntitlement,
  ENTITLEMENT_GROUP_LABELS,
  entitlementSourceLabel,
  filterEntitlements,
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
            description="Chọn một chuyến đi ở Trang chủ để xem dịch vụ và quyền lợi."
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
                haptic="selection"
                scaleTo={0.985}
                onPress={() => router.push(passengerPackagesLink(bookingId))}
                style={styles.fullBleedHeroWrap}>
                <LuxuryImageHero media={MEDIA.fineDining} height={196}>
                  <View style={styles.packageHeroBody}>
                    <StatusBadge
                      label={`${detail.data?.entitlements?.length ?? 0} quyền lợi`}
                      tone="gold"
                      size="sm"
                    />
                    <View style={styles.packageRow}>
                      <View style={styles.packageTextCol}>
                        <Text style={[typography.h1, { color: colors.textOnHero }]}>Gói & quyền lợi cá nhân</Text>
                        <Text style={[typography.caption, { color: colors.textOnHeroSecondary }]}>
                          {detail.data?.packageName ?? 'Xem chi tiết gói & đặc quyền'}
                        </Text>
                      </View>
                      <MaterialIcon name="chevron_right" color={colors.accentGold} size={22} />
                    </View>
                  </View>
                </LuxuryImageHero>
              </TactilePressable>
            </VoyageEntrance>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
              {FILTER_OPTIONS.map(opt => {
                const active = filter === opt.key;
                return (
                  <TactilePressable
                    key={opt.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    haptic="selection"
                    onPress={() => setFilter(opt.key)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.primaryAction : colors.surface,
                        borderColor: active ? colors.primaryAction : colors.border,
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
            </ScrollView>

            {grouped.length === 0 ? (
              <EmptyState
                icon="room_service"
                title="Chưa có mục phù hợp"
                description="Không có dịch vụ hoặc hoạt động nào khớp bộ lọc hiện tại."
              />
            ) : (
              <Animated.View layout={reduced ? undefined : SPRING_LAYOUT_TRANSITION} style={styles.section}>
                {grouped.map(([groupKey, items]) => (
                  <Animated.View key={groupKey} layout={reduced ? undefined : SPRING_LAYOUT_TRANSITION} style={styles.groupBlock}>
                    <SectionHeading title={ENTITLEMENT_GROUP_LABELS[groupKey]} />
                    {/* Horizontal snapping peek carousel of photography-led service cards */}
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      decelerationRate="fast"
                      snapToInterval={272}
                      snapToAlignment="start"
                      style={styles.carouselBleed}
                      contentContainerStyle={styles.carouselContent}>
                      {items.map(item => {
                        const cls = classifyEntitlement(item, nowMs);
                        const isShore = groupKey === 'SHORE_ACTIVITY';
                        const subtitle = item.locationSummary
                          ? `${item.locationSummary}${!isShore && item.deckCode ? ` · Tầng ${item.deckCode}` : ''}`
                          : `Nguồn: ${entitlementSourceLabel(item.entitlementSource)}`;
                        return (
                          <EditorialCarouselCard
                            key={item.entitlementId}
                            media={resolveServiceMedia(item.offeringName, groupKey)}
                            width={260}
                            height={196}
                            title={item.offeringName}
                            subtitle={subtitle}
                            badge={
                              <>
                                <StatusBadge
                                  label={cls.label}
                                  tone={entitlementTone(cls.key)}
                                  live={cls.key === 'ACTIVE_NOW' && Boolean(item.currentlyScheduled)}
                                  size="sm"
                                />
                                {item.currentlyScheduled && (
                                  <StatusBadge label="Đang mở" tone="gold" size="sm" />
                                )}
                              </>
                            }
                            footer={
                              item.validFrom ? (
                                <Text style={[typography.micro, { color: colors.textOnHeroSecondary, fontVariant: ['tabular-nums'] }]} numberOfLines={1}>
                                  {formatVietnamDateTime(item.validFrom)} → {formatVietnamDateTime(item.validTo)}
                                </Text>
                              ) : undefined
                            }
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
                          />
                        );
                      })}
                    </ScrollView>
                  </Animated.View>
                ))}
              </Animated.View>
            )}

            {/* Borderless editorial Usage History section */}
            <View style={[styles.editorialSection, { borderTopColor: colors.divider }]}>
              <View style={styles.cardTopRow}>
                <Text style={[typography.h2, { color: colors.textPrimary, flex: 1 }]}>Lịch sử sử dụng & điểm danh</Text>
                <StatusBadge label={syncCompletenessLabel(usage?.syncCompleteness)} tone="neutral" size="sm" />
              </View>
              {usage?.lastSyncedAt && (
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  Cập nhật gần nhất: {formatVietnamDateTime(usage.lastSyncedAt)}
                </Text>
              )}

              <BentoRow gap={12}>
                <BentoCell>
                  <View style={[styles.summaryBox, { backgroundColor: colors.surfaceMuted }]}>
                    <Text style={[typography.metric, { color: colors.textPrimary }]}>{usage?.validUsageCount ?? 0}</Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>Lượt dùng dịch vụ</Text>
                  </View>
                </BentoCell>
                <BentoCell>
                  <View style={[styles.summaryBox, { backgroundColor: colors.surfaceMuted }]}>
                    <Text style={[typography.metric, { color: colors.textPrimary }]}>{usage?.attendanceCount ?? 0}</Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>Lượt điểm danh</Text>
                  </View>
                </BentoCell>
              </BentoRow>

              {(usage?.usageEvents?.length ?? 0) === 0 ? (
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  Chưa có sự kiện sử dụng dịch vụ.
                </Text>
              ) : (
                usage?.usageEvents.map(ev => (
                  <View key={ev.usageEventId} style={[styles.historyRow, { borderTopColor: colors.divider }]}>
                    <Text style={[typography.bodyStrong, { color: colors.textPrimary }]}>{ev.offeringName}</Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      {formatVietnamDateTime(ev.occurredAt)} · {ev.syncStatus}
                      {ev.locationSummary ? ` · ${ev.locationSummary}` : ''}
                    </Text>
                  </View>
                ))
              )}

              <View style={[styles.divider, { backgroundColor: colors.divider }]} />
              {(usage?.attendanceEvents?.length ?? 0) === 0 ? (
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  Chưa có sự kiện điểm danh hoạt động.
                </Text>
              ) : (
                usage?.attendanceEvents.map(ev => (
                  <View key={ev.attendanceId} style={[styles.historyRow, { borderTopColor: colors.divider }]}>
                    <Text style={[typography.bodyStrong, { color: colors.textPrimary }]}>{ev.offeringName}</Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      {formatVietnamDateTime(ev.occurredAt)} · {ev.attendanceStatus}
                      {ev.locationContext ? ` · ${ev.locationContext}` : ''}
                    </Text>
                  </View>
                ))
              )}
            </View>

            {regulations.length > 0 && (
              <View style={[styles.editorialSection, { borderTopColor: colors.divider }]}>
                <SectionHeading title="Quy định dành cho hành khách" />
                {regulations.map(reg => (
                  <View key={`${reg.code}-${reg.version}`} style={[styles.historyRow, { borderTopColor: colors.divider }]}>
                    <Text style={[typography.h3, { color: colors.textPrimary }]}>{reg.title}</Text>
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      {reg.scopeKind} · Phiên bản {reg.version}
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
              {selected.locationSummary && (
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  {selectedGroup === 'SHORE_ACTIVITY' ? 'Điểm trên bờ: ' : 'Địa điểm: '}
                  {selected.locationSummary}
                  {selectedGroup !== 'SHORE_ACTIVITY' && selected.deckCode ? ` · Tầng ${selected.deckCode}` : ''}
                </Text>
              )}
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
                    <Text style={[typography.caption, { color: colors.textSecondary }]}>
                      {formatVietnamDateTime(win.startsAt)} → {formatVietnamDateTime(win.endsAt)} · Sức chứa {win.capacity}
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
                      {menu.menuName} (v{menu.version})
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
                <StatusBadge label={`${data?.entitlements?.length ?? 0} quyền lợi đang gắn`} tone="gold" />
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
  filterRow: { flexDirection: 'row', gap: space.xs, paddingVertical: 2 },
  chip: {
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
