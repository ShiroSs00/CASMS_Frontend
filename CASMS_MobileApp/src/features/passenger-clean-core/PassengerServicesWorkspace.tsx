import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { EmptyState, PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, typeScale } from '@/constants/ocevie';
import { ApiError } from '@/lib/api';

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
  const { scope } = usePassengerScope();
  const bookingId = useActiveBookingId();
  const selectionSeq = useSelectedTrip(s => s.selectionSeq);
  const detail = useTripDetailQuery(bookingId);
  const [filter, setFilter] = useState<ServicesFilter>(initialFilter);
  const [selectedRef, setSelectedRef] = useState<SelectedEntitlementRef | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // FIX-R11: schedule timer at exact next validFrom/validTo expiration boundary + foreground AppState refresh.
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

  // FIX-R03 / FIX-R11: resolve live entitlement from validated current trip detail & current selectionSeq ONLY.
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
        refreshControl={<RefreshControl refreshing={detail.isFetching} onRefresh={() => { if (bookingId) void detail.refetch(); }} />}>
        {!bookingId ? (
          <EmptyState
            title="Chưa chọn chuyến đi"
            description="Hãy chọn một chuyến đi ở Trang chủ để xem quyền lợi, dịch vụ và hoạt động."
          />
        ) : detail.isLoading && !detail.data ? (
          <View style={styles.loading} accessibilityRole="progressbar">
            <ActivityIndicator color={brand.navy} />
            <Text style={ui.caption}>Đang tải dịch vụ & quyền lợi…</Text>
          </View>
        ) : detail.error ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Chưa tải được dịch vụ</Text>
            <Text style={ui.body} accessibilityRole="alert">
              {detail.error instanceof ApiError ? detail.error.message : 'Vui lòng thử lại sau.'}
            </Text>
            <PassengerButton label="Thử lại" variant="secondary" onPress={() => { void detail.refetch(); }} />
          </View>
        ) : (
          <View style={styles.section}>
            <OfflineCacheBanner
              visible={detail.fromOfflineCache}
              cachedAtMs={detail.cachedAtMs}
              staleNotice={detail.staleNotice}
            />
            <PassengerButton
              label="Xem gói & quyền lợi cá nhân"
              variant="secondary"
              onPress={() => router.push('/passenger-packages')}
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
              {FILTER_OPTIONS.map(opt => {
                const active = filter === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setFilter(opt.key)}
                    style={[styles.chip, active && styles.chipActive]}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{opt.label}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {grouped.length === 0 ? (
              <EmptyState
                title="Chưa có mục phù hợp"
                description="Không có dịch vụ hoặc hoạt động nào khớp bộ lọc hiện tại cho chuyến đi này."
              />
            ) : (
              grouped.map(([groupKey, items]) => (
                <View key={groupKey} style={styles.section}>
                  <SectionHeading title={ENTITLEMENT_GROUP_LABELS[groupKey]} />
                  {items.map(item => {
                    const cls = classifyEntitlement(item, nowMs);
                    const isShore = groupKey === 'SHORE_ACTIVITY';
                    return (
                      <Pressable
                        key={item.entitlementId}
                        accessibilityRole="button"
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
                        style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
                        <Text style={styles.cardTitle}>{item.offeringName}</Text>
                        <Text style={styles.statusText}>
                          {cls.label}
                          {item.currentlyScheduled ? ' · Đang trong khung tổ chức' : ''}
                        </Text>
                        <Text style={ui.caption}>Nguồn: {entitlementSourceLabel(item.entitlementSource)}</Text>
                        {item.locationSummary && (
                          <Text style={ui.caption}>
                            {isShore ? 'Điểm trên bờ: ' : 'Địa điểm: '}
                            {item.locationSummary}
                            {!isShore && item.deckCode ? ` · Tầng ${item.deckCode}` : ''}
                          </Text>
                        )}
                        {item.validFrom && (
                          <Text style={ui.caption}>
                            Hiệu lực: {formatVietnamDateTime(item.validFrom)} → {formatVietnamDateTime(item.validTo)}
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              ))
            )}

            <View style={styles.card}>
              <SectionHeading title="Lịch sử sử dụng & điểm danh" />
              <Text style={ui.caption}>
                Trạng thái đồng bộ: {syncCompletenessLabel(usage?.syncCompleteness)}
              </Text>
              {usage?.lastSyncedAt && (
                <Text style={ui.caption}>Cập nhật gần nhất: {formatVietnamDateTime(usage.lastSyncedAt)}</Text>
              )}
              <Text style={ui.body}>
                Lượt dùng dịch vụ hợp lệ: {usage?.validUsageCount ?? 0}
              </Text>
              {(usage?.usageEvents?.length ?? 0) === 0 ? (
                <Text style={ui.caption}>Chưa có sự kiện sử dụng dịch vụ được ghi nhận.</Text>
              ) : (
                usage?.usageEvents.map(ev => (
                  <View key={ev.usageEventId} style={styles.historyRow}>
                    <Text style={ui.body}>{ev.offeringName}</Text>
                    <Text style={ui.caption}>
                      {formatVietnamDateTime(ev.occurredAt)} · {ev.syncStatus}
                      {ev.locationSummary ? ` · ${ev.locationSummary}` : ''}
                    </Text>
                  </View>
                ))
              )}

              <View style={styles.divider} />
              <Text style={ui.body}>
                Lượt điểm danh hoạt động: {usage?.attendanceCount ?? 0}
              </Text>
              {(usage?.attendanceEvents?.length ?? 0) === 0 ? (
                <Text style={ui.caption}>Chưa có sự kiện điểm danh hoạt động được ghi nhận.</Text>
              ) : (
                usage?.attendanceEvents.map(ev => (
                  <View key={ev.attendanceId} style={styles.historyRow}>
                    <Text style={ui.body}>{ev.offeringName}</Text>
                    <Text style={ui.caption}>
                      {formatVietnamDateTime(ev.occurredAt)} · {ev.attendanceStatus}
                      {ev.locationContext ? ` · ${ev.locationContext}` : ''}
                    </Text>
                  </View>
                ))
              )}
            </View>

            {regulations.length > 0 && (
              <View style={styles.section}>
                <SectionHeading title="Quy định dành cho hành khách" />
                {regulations.map(reg => (
                  <View key={`${reg.code}-${reg.version}`} style={styles.card}>
                    <Text style={styles.cardTitle}>{reg.title}</Text>
                    <Text style={ui.caption}>{reg.scopeKind} · Phiên bản {reg.version}</Text>
                    <Text style={ui.body}>{reg.body}</Text>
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
            <Text style={styles.statusText}>{classifyEntitlement(selected, nowMs).label}</Text>
            {selected.description && <Text style={ui.body}>{selected.description}</Text>}
            <Text style={ui.caption}>Nguồn quyền lợi: {entitlementSourceLabel(selected.entitlementSource)}</Text>
            {selected.locationSummary && (
              <Text style={ui.caption}>
                {selectedGroup === 'SHORE_ACTIVITY' ? 'Điểm trên bờ: ' : 'Địa điểm: '}
                {selected.locationSummary}
                {selectedGroup !== 'SHORE_ACTIVITY' && selected.deckCode ? ` · Tầng ${selected.deckCode}` : ''}
              </Text>
            )}
            {selected.usageConditions && (
              <Text style={ui.caption}>Điều kiện sử dụng: {selected.usageConditions}</Text>
            )}
            {selectedGroup !== 'SHORE_ACTIVITY' && (selected.modelAreaId || selected.deckCode) && (
              <PassengerButton
                label="Xem vị trí trên bản đồ tàu"
                variant="secondary"
                onPress={() => {
                  setSelectedRef(null);
                  router.push({
                    pathname: '/ship-explorer',
                    params: {
                      ...(selected.deckCode ? { deckCode: selected.deckCode } : {}),
                      ...(selected.modelAreaId ? { areaId: selected.modelAreaId } : {}),
                    },
                  });
                }}
              />
            )}
            {selected.scheduledWindows.length > 0 && (
              <View style={styles.section}>
                <SectionHeading title="Khung giờ tổ chức" />
                {selected.scheduledWindows.map(win => (
                  <Text key={win.windowId} style={ui.caption}>
                    Khung {win.seq}: {formatVietnamDateTime(win.startsAt)} → {formatVietnamDateTime(win.endsAt)} (Sức chứa: {win.capacity})
                  </Text>
                ))}
              </View>
            )}
            {selectedMenus.length > 0 && (
              <View style={styles.section}>
                <SectionHeading title="Thực đơn liên quan" />
                {selectedMenus.map(menu => (
                  <View key={menu.menuId} style={styles.historyRow}>
                    <Text style={styles.cardTitle}>
                      {menu.menuName} (v{menu.version})
                    </Text>
                    <Text style={ui.caption}>{menuProvenanceLabel(menu.menuProvenance)}</Text>
                    {menu.items
                      .slice()
                      .sort((a, b) => a.sortOrder - b.sortOrder)
                      .map(mi => (
                        <Text key={mi.menuItemId} style={ui.body}>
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
  const bookingId = useActiveBookingId();
  const detail = useTripDetailQuery(bookingId);
  const data = detail.data;

  return (
    <PassengerScaffold title="Gói & quyền lợi">
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={detail.isFetching} onRefresh={() => { if (bookingId) void detail.refetch(); }} />}>
        {!bookingId ? (
          <EmptyState title="Chưa chọn chuyến đi" description="Hãy chọn một chuyến đi để xem quyền lợi cá nhân." />
        ) : detail.isLoading && !data ? (
          <View style={styles.loading} accessibilityRole="progressbar">
            <ActivityIndicator color={brand.navy} />
          </View>
        ) : detail.error ? (
          <EmptyState title="Chưa tải được quyền lợi" description="Vui lòng thử lại sau." />
        ) : (
          <View style={styles.section}>
            <OfflineCacheBanner
              visible={detail.fromOfflineCache}
              cachedAtMs={detail.cachedAtMs}
              staleNotice={detail.staleNotice}
            />
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{data?.packageName ?? 'Quyền lợi cá nhân'}</Text>
              <Text style={ui.caption}>
                Số quyền lợi đang gắn: {data?.entitlements?.length ?? 0}
              </Text>
              {data?.isBooker && !data?.isParticipant && (
                <Text style={ui.caption}>
                  Bạn là người đặt chỗ và không có quyền lợi cá nhân trực tiếp trên chuyến này.
                </Text>
              )}
            </View>
            {(data?.managedCompanions?.length ?? 0) > 0 && (
              <View style={styles.card}>
                <SectionHeading title="Người đi cùng do bạn quản lý" />
                {data?.managedCompanions.map(comp => (
                  <Text key={comp.bookingPassengerId} style={ui.body}>
                    {comp.fullName} · Check-in: {comp.checkinStatus} · {comp.activeEntitlementCount} quyền lợi
                  </Text>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  loading: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: spacing.sm },
  filterRow: { flexDirection: 'row', gap: spacing.xs, paddingVertical: 4 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
  },
  chipActive: {
    backgroundColor: brand.navy,
    borderColor: brand.navy,
  },
  chipText: { ...typeScale.caption, color: lightTheme.textSecondary, fontWeight: '600' },
  chipTextActive: { color: brand.pearl },
  card: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: 4,
  },
  pressed: { opacity: 0.8 },
  cardTitle: { ...typeScale.section, color: brand.navy },
  statusText: { ...typeScale.caption, color: brand.teal, fontWeight: '700' },
  historyRow: { gap: 2, paddingTop: 4 },
  divider: { height: 1, backgroundColor: lightTheme.divider, marginVertical: spacing.xs },
});
