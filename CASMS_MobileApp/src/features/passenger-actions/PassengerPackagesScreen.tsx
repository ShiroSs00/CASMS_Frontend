import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AnimatedProgressBar } from '@/components/passenger/AnimatedProgressBar';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImage } from '@/components/passenger/PassengerImage';
import { EmptyState, PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import {
  resolveActivityMedia,
  resolveBrandArtwork,
  resolveExcursionMedia,
  resolveServiceMedia,
} from '@/constants/passenger-media';
import { ApiError } from '@/lib/api';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';

import { entitlementInclusions, EntitlementSummary, entitlementTone } from './EntitlementSummary';
import { useOnboardEntitlements, useOnboardKey, useOnboardSelection } from './onboard-context';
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
  // Track selected grantId (never stale object snapshots) so opened detail updates live on refresh.
  const [selectedGrantId, setSelectedGrantId] = useState<string | null>(null);

  const authDenied = entitlements.error instanceof ApiError && [401, 403].includes(entitlements.error.status);
  const rows = authDenied
    ? []
    : (entitlements.data ?? []).filter(row => row.bookingPassengerId === selection.bookingPassengerId);
  const usableRows = rows.filter(row => entitlementStateInfo(row).canUseNow);
  const futureReservableRows = rows.filter(row => {
    const info = entitlementStateInfo(row);
    return !info.canUseNow && info.canReserve;
  });
  const unavailableRows = rows.filter(row => {
    const info = entitlementStateInfo(row);
    return !info.canUseNow && !info.canReserve;
  });
  const selected = !authDenied && selectedGrantId
    ? (rows.find(row => row.grantId === selectedGrantId) ?? null)
    : null;
  const showingStaleData = !authDenied && !!entitlements.error && rows.length > 0;

  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(async () => {
    const tasks: Promise<unknown>[] = [
      entitlements.refetch(),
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
        onPress={() => { if (!selectedGrantId) setSelectedGrantId(row.grantId); }}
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
          <AnimatedProgressBar
            ratio={usedRatio / 100}
            color={usedRatio >= 100 ? statusColors.error.foreground : brand.teal}
            accessibilityLabel="Tỷ lệ quyền lợi đã sử dụng"
          />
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
          <ErrorNotice
            error={selection.booking.error ?? entitlements.error}
            retry={() => { if (selection.bookingId) void selection.booking.refetch(); void entitlements.refetch(); }}
          />
          {entitlements.isLoading && <Loading text="Đang tải quyền lợi của bạn…" />}
          {entitlements.fetchStatus === 'paused' && (
            <Text style={ui.body}>Đang chờ kết nối để cập nhật quyền lợi. Hãy kiểm tra mạng.</Text>
          )}
          {showingStaleData && (
            <Text style={ui.caption}>
              Đang hiển thị dữ liệu quyền lợi đã lưu tạm do lỗi kết nối. Kéo xuống để xác minh lại thông tin mới nhất từ máy chủ.
            </Text>
          )}
          {!!selection.bookingPassengerId && entitlements.isSuccess && !rows.length && (
            <EmptyState
              title="Chưa có quyền lợi được cấp"
              description="Hệ thống chưa ghi nhận quyền lợi đã mua cho hồ sơ của bạn trong chuyến này. Liên hệ quầy dịch vụ nếu bạn cần kiểm tra."
            />
          )}

          {rows.length > 0 && (
            <View style={styles.overviewCard}>
              <Text style={styles.overviewEyebrow}>{selection.voyage?.cruiseName ?? 'Chuyến đi hiện tại'}</Text>
              <Text style={styles.overviewCount}>{usableRows.length} quyền lợi đang có thể sử dụng</Text>
              <Text style={styles.overviewSub}>
                {futureReservableRows.length > 0
                  ? `${futureReservableRows.length} quyền lợi mở đặt trước theo lịch · Chạm từng mục để xem chi tiết.`
                  : 'Chạm từng mục để xem thời hạn áp dụng, lượt chờ xử lý và định mức đã sử dụng.'}
              </Text>
            </View>
          )}

          {usableRows.length > 0 && (
            <View style={styles.section}>
              <SectionHeading title="Đang có thể sử dụng" />
              {usableRows.map(renderBenefitCard)}
            </View>
          )}

          {futureReservableRows.length > 0 && (
            <View style={styles.section}>
              <SectionHeading title="Chưa đến hạn sử dụng (có thể đặt trước)" />
              {futureReservableRows.map(renderBenefitCard)}
            </View>
          )}

          {unavailableRows.length > 0 && (
            <View style={styles.section}>
              <SectionHeading title="Đã dùng hết, hết hạn hoặc chưa khả dụng" />
              {unavailableRows.map(renderBenefitCard)}
            </View>
          )}

          <Text style={ui.caption}>
            Quyền lợi và định mức do hệ thống xác nhận riêng cho hồ sơ hành khách của bạn.
          </Text>

          <PassengerSheet
            expanded
            visible={!!selectedGrantId && !authDenied}
            contentKey={selectedGrantId ?? undefined}
            title="Chi tiết quyền lợi"
            onClose={() => setSelectedGrantId(null)}>
            {entitlements.isFetching && (
              <Text style={ui.caption}>Đang cập nhật dữ liệu quyền lợi mới nhất…</Text>
            )}
            {showingStaleData && (
              <Text style={ui.caption}>Dữ liệu đang hiển thị là bản lưu tạm chưa xác minh mới nhất.</Text>
            )}
            {selected ? (
              <EntitlementSummary rows={[selected]} variant="detail" />
            ) : (
              <EmptyState
                title="Quyền lợi không còn trong danh sách hiện tại"
                description="Quyền lợi này không còn khả dụng trong dữ liệu mới nhất của hồ sơ. Hãy đóng và kiểm tra lại danh sách."
              />
            )}
            <PassengerButton label="Đóng" onPress={() => setSelectedGrantId(null)} />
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
