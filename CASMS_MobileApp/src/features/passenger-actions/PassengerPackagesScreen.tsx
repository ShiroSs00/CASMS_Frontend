import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImage } from '@/components/passenger/PassengerImage';
import { EmptyState, PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing } from '@/constants/ocevie';
import {
  resolveActivityMedia,
  resolveBrandArtwork,
  resolveExcursionMedia,
  resolveServiceMedia,
} from '@/constants/passenger-media';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';

import { AvailableBundlesSection } from './AvailableBundlesSection';
import { entitlementInclusions, EntitlementSummary, entitlementTone } from './EntitlementSummary';
import { useAvailableCruiseBundles, useOnboardEntitlements, useOnboardKey, useOnboardSelection } from './onboard-context';
import { entitlementStateInfo, type Entitlement } from './onboard-contracts';
import { ErrorNotice, LivePage, Loading, SingleVoyageStatusView } from './PassengerActionUI';

export function PassengerPackagesScreen() {
  return <PackageWorkspace key={useOnboardKey()} />;
}

function benefitMedia(row: Entitlement) {
  const first = row.occurrences[0];
  if (first?.resourceType === 'EXCURSION') {
    return resolveExcursionMedia({ id: first.resourceId, name: first.name });
  }
  if (first?.resourceType === 'ACTIVITY') {
    return resolveActivityMedia({ id: first.resourceId, kind: 'activity', name: first.name });
  }
  if (first?.resourceType === 'SERVICE') {
    return resolveServiceMedia({ id: first.resourceId, name: first.name || row.benefitName });
  }
  if (row.benefitName) {
    return resolveServiceMedia({ id: row.grantId, name: row.benefitName });
  }
  return resolveBrandArtwork('concierge-pattern');
}

function PackageWorkspace() {
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const selection = useOnboardSelection(typeof bookingId === 'string' ? bookingId : '');
  const entitlements = useOnboardEntitlements(selection);
  const availableBundles = useAvailableCruiseBundles(selection);
  const [activeTab, setActiveTab] = useState<'owned' | 'available'>('owned');
  const [selected, setSelected] = useState<Entitlement | null>(null);

  const rows = (entitlements.data ?? []).filter(row => row.bookingPassengerId === selection.bookingPassengerId);
  const activeRows = rows.filter(row => row.status === 'ACTIVE');
  const inactiveRows = rows.filter(row => row.status !== 'ACTIVE');

  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(async () => {
    const tasks: Promise<unknown>[] = [
      entitlements.refetch(),
      availableBundles.refetch(),
      selection.source.refetch(),
    ];
    if (selection.bookingId) tasks.push(selection.booking.refetch());
    await Promise.allSettled(tasks);
  });

  function renderBenefitCard(row: Entitlement) {
    const media = benefitMedia(row);
    const stateInfo = entitlementStateInfo(row);
    const tone = entitlementTone(row.status, stateInfo.kind);
    const isUnlimited = row.inclusion === 'UNLIMITED_INCLUDED';
    const unit = row.serviceUnitCode ?? row.usageUnit ?? '';
    const hasQuotaNumbers =
      !isUnlimited &&
      row.grantedQuantity != null &&
      row.grantedQuantity > 0 &&
      row.usedQuantity != null &&
      row.usedQuantity >= 0;
    const usedRatio = hasQuotaNumbers
      ? Math.min(100, Math.round((row.usedQuantity! / row.grantedQuantity!) * 100))
      : null;

    return (
      <Pressable
        key={row.grantId}
        accessibilityRole="button"
        accessibilityLabel={`${row.benefitName}. Xem chi tiết quyền lợi`}
        onPress={() => { if (!selected) setSelected(row); }}
        android_ripple={{ color: brand.tealSoft }}
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
        <View style={styles.cardTop}>
          <View style={styles.thumb}>
            <PassengerImage media={media} aspectRatio={1} recyclingKey={`benefit-${row.grantId}`} accessibilityLabel={media.alt} />
          </View>
          <View style={styles.cardBody}>
            <View style={[styles.badge, { backgroundColor: tone.background }]}>
              <Text style={[styles.badgeText, { color: tone.foreground }]}>
                {stateInfo.label}
              </Text>
            </View>
            <Text style={styles.cardTitle}>{row.benefitName}</Text>
            {!!row.sourcePackageName && <Text style={ui.caption}>{row.sourcePackageName}</Text>}
          </View>
        </View>

        <View style={styles.cardMeta}>
          <Text style={styles.quotaLine}>
            {isUnlimited
              ? entitlementInclusions.UNLIMITED_INCLUDED
              : row.remainingQuantity != null
                ? `Còn lại: ${row.remainingQuantity}${unit ? ` ${unit}` : ''}`
                : entitlementInclusions[row.inclusion] ?? 'Chưa có định mức từ hệ thống'}
          </Text>
          <Text style={styles.detailHint}>Chi tiết ›</Text>
        </View>

        {usedRatio !== null && (
          <View
            accessibilityRole="progressbar"
            accessibilityLabel="Tỷ lệ quyền lợi đã sử dụng"
            accessibilityValue={{ min: 0, max: 100, now: usedRatio }}
            style={styles.track}>
            <View style={[styles.fill, { width: `${usedRatio}%` }]} />
          </View>
        )}
      </Pressable>
    );
  }

  return (
    <LivePage title="Quyền lợi của bạn" permission="BOOKING_READ" onRefresh={onRefresh} refreshing={manualRefreshing}>
      {selection.status !== 'ready' || selection.routeMismatch ? (
        <SingleVoyageStatusView
          status={selection.status}
          error={selection.source.error}
          paused={selection.source.fetchStatus === 'paused'}
          routeMismatch={selection.routeMismatch}
          onRetry={() => { void selection.source.refetch(); }}
        />
      ) : (
        <>
          <View style={styles.tabRow}>
            {(
              [
                ['owned', 'Quyền lợi của tôi'],
                ['available', 'Gói dịch vụ của chuyến'],
              ] as const
            ).map(([id, label]) => {
              const active = activeTab === id;
              return (
                <Pressable
                  key={id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setActiveTab(id)}
                  style={[styles.tabChip, active && styles.tabChipActive]}>
                  <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>

          {activeTab === 'available' ? (
            <AvailableBundlesSection
              query={availableBundles}
              cruiseName={selection.voyage?.cruiseName}
            />
          ) : (
            <>
              <ErrorNotice
                error={selection.booking.error ?? entitlements.error}
                retry={() => { if (selection.bookingId) void selection.booking.refetch(); void entitlements.refetch(); }}
              />
              {entitlements.isLoading && <Loading text="Đang tải quyền lợi của bạn…" />}
              {entitlements.fetchStatus === 'paused' && (
                <Text style={ui.body}>Đang chờ kết nối để cập nhật quyền lợi. Hãy kiểm tra mạng.</Text>
              )}
              {!!selection.bookingPassengerId && entitlements.isSuccess && !rows.length && (
                <EmptyState
                  title="Chưa có quyền lợi được cấp"
                  description="Hệ thống chưa ghi nhận quyền lợi đã mua cho hồ sơ của bạn trong chuyến này. Bạn có thể xem danh mục gói dịch vụ của chuyến ở tab bên cạnh."
                />
              )}

              {rows.length > 0 && (
                <View style={styles.overviewCard}>
                  <Text style={styles.overviewEyebrow}>{selection.voyage?.cruiseName ?? 'Chuyến đi hiện tại'}</Text>
                  <Text style={styles.overviewCount}>{activeRows.length} quyền lợi đang hiệu lực</Text>
                  <Text style={styles.overviewSub}>
                    Chạm từng mục để xem thời hạn áp dụng, lượt chờ xử lý và lượt đã sử dụng.
                  </Text>
                </View>
              )}

              {activeRows.length > 0 && (
                <View style={styles.section}>
                  <SectionHeading title="Đang hiệu lực" />
                  {activeRows.map(renderBenefitCard)}
                </View>
              )}

              {inactiveRows.length > 0 && (
                <View style={styles.section}>
                  <SectionHeading title="Không còn hiệu lực" />
                  {inactiveRows.map(renderBenefitCard)}
                </View>
              )}

              <Text style={ui.caption}>
                Quyền lợi và định mức do hệ thống xác nhận riêng cho hồ sơ hành khách của bạn.
              </Text>
            </>
          )}

          <PassengerSheet
            expanded
            visible={!!selected}
            contentKey={selected?.grantId}
            title="Chi tiết quyền lợi"
            onClose={() => setSelected(null)}>
            {selected && <EntitlementSummary rows={[selected]} variant="detail" />}
            <PassengerButton label="Đóng" onPress={() => setSelected(null)} />
          </PassengerSheet>
        </>
      )}
    </LivePage>
  );
}

const styles = StyleSheet.create({
  tabRow: { flexDirection: 'row', gap: spacing.xs },
  tabChip: {
    flex: 1,
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    backgroundColor: lightTheme.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabChipActive: {
    backgroundColor: brand.tealSoft,
    borderColor: brand.teal,
  },
  tabText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: lightTheme.textSecondary },
  tabTextActive: { color: brand.tealDark, fontWeight: '700' },
  overviewCard: {
    backgroundColor: brand.navy,
    borderRadius: controls.cardRadius,
    padding: spacing.lg,
    gap: 4,
  },
  overviewEyebrow: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: brand.tealLight },
  overviewCount: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: brand.pearl },
  overviewSub: { fontSize: 13, lineHeight: 19, color: '#C9D8E2' },
  section: { gap: spacing.md },
  card: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: spacing.sm,
  },
  pressed: { opacity: 0.82 },
  cardTop: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  thumb: {
    width: 60,
    height: 60,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: brand.midnight,
    flexShrink: 0,
  },
  cardBody: { flex: 1, minWidth: 0, gap: 4, alignItems: 'flex-start' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
  cardTitle: { fontSize: 15, lineHeight: 21, fontWeight: '700', color: brand.navy },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: lightTheme.divider,
  },
  quotaLine: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: brand.navy, flex: 1 },
  detailHint: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: brand.teal },
  track: { height: 6, borderRadius: 3, backgroundColor: lightTheme.divider, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: brand.teal, borderRadius: 3 },
});
