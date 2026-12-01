import { useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { OceVieSignatureSurface } from '@/components/passenger/OceVieSignatureSurface';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { AmountRow, EmptyState, PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { dateAt, formatDay, formatDeviceDateTime, formatDeviceTime } from '@/features/itinerary/api-format';
import { useSelectedItinerary } from '@/features/itinerary/itinerary-api';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { ApiError } from '@/lib/api';

import { financialMoney } from './booking-financials';
import { ErrorNotice, LivePage, Loading, SingleVoyageStatusView } from './PassengerActionUI';
import { passengerApi, usePassengerQuery } from './passenger-hooks';

const money = (amount: number, currency: string) => financialMoney(amount, currency, { signed: true });

const accountLabels: Record<string, string> = {
  ACTIVE: 'Đang hoạt động',
  PENDING_ACTIVATION: 'Chờ kích hoạt',
  POSTING_BLOCKED: 'Tạm ngừng ghi chi tiêu',
  SUSPENDED: 'Tạm khóa',
  CLOSED: 'Đã đóng',
};

const typeLabels: Record<string, string> = {
  CHARGE: 'Chi phí',
  PAYMENT: 'Thanh toán',
  REFUND: 'Hoàn tiền',
  REVERSAL: 'Đảo giao dịch',
  VOID: 'Hủy ghi nhận',
  ADJUSTMENT: 'Điều chỉnh',
};

const statusLabels: Record<string, string> = {
  POSTED: 'Đã ghi sổ',
  PENDING: 'Đang chờ',
  VOIDED: 'Đã hủy',
  REVERSED: 'Đã đảo',
  FAILED: 'Không thành công',
  CANCELLED: 'Đã hủy',
};

type FolioStatement = Awaited<ReturnType<typeof passengerApi.passengerFolio>>;
type FolioTransaction = FolioStatement['transactions'][number];

function transactionIcon(type: string): MaterialIconName {
  if (type === 'PAYMENT') return 'account_balance_wallet';
  if (type === 'REFUND' || type === 'REVERSAL' || type === 'ADJUSTMENT') return 'check_circle';
  if (type === 'VOID') return 'error';
  return 'room_service';
}

function transactionTone(status: string) {
  if (status === 'POSTED') return statusColors.success;
  if (status === 'VOIDED' || status === 'REVERSED' || status === 'FAILED' || status === 'CANCELLED') return statusColors.error;
  return statusColors.warning;
}

export function PassengerSpendingScreen() {
  const deviceTz = useDeviceTimeZone();
  const trip = useSelectedItinerary();
  const { voyage, person } = trip;
  const bookingId = voyage?.bookingId;
  const cruiseId = voyage?.cruiseId;
  const passengerId = person?.passengerId;
  const ready =
    trip.voyageStatus === 'ready' &&
    !!voyage &&
    !!person &&
    !trip.error &&
    !trip.booking.error &&
    !trip.isPending &&
    !trip.booking.isPending;
  const scope = [bookingId, voyage?.bookingPassengerId, cruiseId, passengerId];

  const account = usePassengerQuery(
    ['folio-account', ...scope],
    signal => {
      if (!bookingId || !cruiseId) throw new Error('Chưa xác minh được thông tin chuyến đi.');
      return passengerApi.folioAccount(bookingId, cruiseId, signal);
    },
    'BOOKING_READ',
    ready,
  );
  const onboardAccount = account.data;

  const statement = usePassengerQuery(
    ['passenger-folio', ...scope, onboardAccount?.onboardAccountId],
    signal => {
      if (!onboardAccount || !passengerId) throw new Error('Cần xác minh hồ sơ hành khách trước khi tải sao kê.');
      return passengerApi.passengerFolio(onboardAccount, passengerId, signal);
    },
    'BOOKING_READ',
    ready && !!onboardAccount && !account.error,
  );

  const [selectedTx, setSelectedTx] = useState<FolioTransaction | null>(null);
  const data = ready && !account.error && !statement.error ? statement.data : undefined;
  const error = trip.error ?? trip.booking.error ?? account.error ?? statement.error;
  const missing = account.error instanceof ApiError && account.error.status === 404;
  const statementUnavailable = statement.error instanceof ApiError && statement.error.status === 404;
  const denied = error instanceof ApiError && [401, 403].includes(error.status);
  const waiting = account.fetchStatus === 'paused' || statement.fetchStatus === 'paused';
  const loading = trip.isLoading || trip.booking.isLoading || account.isLoading || statement.isLoading;
  const displayError =
    error instanceof ApiError && ['FOLIO_CURRENCY', 'FOLIO_LEDGER_UNRECONCILED'].includes(error.code ?? '')
      ? new Error('Sao kê có số liệu hoặc loại tiền cần đối soát. Vui lòng liên hệ quầy để kiểm tra.')
      : error instanceof ApiError
        ? error
        : new Error('Chưa xác minh được sao kê của bạn. Vui lòng tải lại hoặc liên hệ quầy.');

  const { refreshing: manualRefreshing, onRefresh: refresh } = usePassengerRefresh(async () => {
    const tasks: Promise<unknown>[] = [trip.refetch()];
    if (bookingId) tasks.push(trip.booking.refetch());
    if (ready) {
      tasks.push(account.refetch());
      if (account.data) tasks.push(statement.refetch());
    }
    await Promise.allSettled(tasks);
  });

  const sections = useMemo(() => {
    const list = data?.transactions ?? [];
    if (!list.length) return [];
    const now = new Date();
    const todayIso = dateAt(now.toISOString(), deviceTz ?? null);
    const yesterdayIso = dateAt(new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(), deviceTz ?? null);
    const map = new Map<string, { key: string; title: string; data: FolioTransaction[] }>();

    for (const tx of list) {
      const dayKey = dateAt(tx.transactionTime, deviceTz ?? null) ?? 'unknown';
      let title = 'Giao dịch';
      if (dayKey === todayIso) title = 'Hôm nay';
      else if (dayKey === yesterdayIso) title = 'Hôm qua';
      else if (dayKey !== 'unknown') title = formatDay(dayKey);

      const existing = map.get(dayKey);
      if (existing) existing.data.push(tx);
      else map.set(dayKey, { key: dayKey, title, data: [tx] });
    }
    return [...map.values()];
  }, [data?.transactions, deviceTz]);

  return (
    <LivePage title="Chi tiêu trên tàu" permission="BOOKING_READ" scroll={false}>
      <SectionList
        sections={sections}
        keyExtractor={item => item.transactionId}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={ui.content}
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="automatic"
        initialNumToRender={12}
        refreshing={manualRefreshing}
        onRefresh={refresh}
        ListHeaderComponent={
          <View style={{ gap: spacing.lg }}>
            {trip.voyageStatus !== 'ready' ? (
              <SingleVoyageStatusView
                status={trip.voyageStatus}
                error={trip.error}
                paused={trip.fetchStatus === 'paused'}
                onRetry={refresh}
              />
            ) : (
              <>
                {voyage && (
                  <OceVieSignatureSurface variant="financial-overview">
                    <View style={styles.heroTop}>
                      <OceVieBrand variant="horizontal" dark scale={0.76} />
                      {account.data && !account.error && (
                        <View style={styles.accountBadge}>
                          <Text style={styles.accountBadgeText}>
                            {accountLabels[account.data.accountStatus] ?? account.data.accountStatus}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.heroTitle}>{voyage.cruiseName}</Text>
                    {data?.statementAsOf && (
                      <Text style={styles.heroMeta}>
                        Cập nhật lúc {formatDeviceDateTime(data.statementAsOf, deviceTz)}
                      </Text>
                    )}
                    {voyage.cruiseStatus === 'COMPLETED' && (
                      <Text style={styles.heroMeta}>Chuyến đã kết thúc. Bạn có thể xem lại sao kê.</Text>
                    )}
                  </OceVieSignatureSurface>
                )}

                {loading && !data && <Loading text="Đang tải chi tiêu cá nhân…" />}
                {waiting && <EmptyState title="Đang chờ kết nối" description="Kết nối mạng để cập nhật sao kê." />}
                {missing ? (
                  <EmptyState
                    title="Chưa có tài khoản chi tiêu"
                    description="Tài khoản chi tiêu của chuyến này chưa khả dụng. Bạn có thể kiểm tra lại hoặc liên hệ quầy."
                  />
                ) : statementUnavailable ? (
                  <EmptyState
                    title="Sao kê chưa khả dụng"
                    description="Chưa tải được sao kê của tài khoản trong chuyến này. Vui lòng kiểm tra lại hoặc liên hệ quầy."
                  />
                ) : denied ? (
                  <EmptyState
                    title="Chưa xem được sao kê"
                    description="Phiên hoặc quyền xem hồ sơ đã thay đổi. Vui lòng kiểm tra tài khoản."
                  />
                ) : error ? (
                  <ErrorNotice error={displayError} retry={refresh} />
                ) : null}

                {data && (
                  <>
                    <SectionHeading title="Hạn mức cá nhân" />
                    {!data.memberLimits.length && (
                      <EmptyState
                        title="Chưa có hạn mức cá nhân"
                        description="Chưa có hạn mức được cung cấp cho hồ sơ của bạn."
                      />
                    )}
                    {data.memberLimits.length > 1 && (
                      <Text style={ui.caption}>Các hạn mức được hiển thị riêng theo sao kê, không cộng gộp.</Text>
                    )}
                    {data.memberLimits.map((limit, index) => {
                      const pct =
                        limit.limitAmount > 0 && limit.spentAmount >= 0
                          ? Math.min(100, Math.round((limit.spentAmount / limit.limitAmount) * 100))
                          : null;
                      return (
                        <View key={`${limit.passengerId}:${index}`} style={ui.card}>
                          {data.memberLimits.length > 1 && <Text style={ui.caption}>Hạn mức {index + 1}</Text>}
                          <AmountRow label="Hạn mức được cấp" value={money(limit.limitAmount, data.currency)} />
                          <AmountRow label="Đã sử dụng" value={money(limit.spentAmount, data.currency)} />
                          <AmountRow label="Còn khả dụng" value={money(limit.remainingAmount, data.currency)} prominent />
                          {pct !== null && (
                            <View
                              accessibilityRole="progressbar"
                              accessibilityLabel="Tỷ lệ hạn mức đã sử dụng"
                              accessibilityValue={{ min: 0, max: 100, now: pct }}
                              style={styles.track}>
                              <View style={[styles.fill, { width: `${pct}%` }]} />
                            </View>
                          )}
                        </View>
                      );
                    })}
                    <Text style={ui.caption}>
                      Hạn mức còn khả dụng là khả năng chi tiêu, không phải tiền gửi. Số tiền cần thanh toán cuối cùng chưa được cung cấp trên màn hình này.
                    </Text>
                    <SectionHeading title="Lịch sử chi tiêu" />
                  </>
                )}
              </>
            )}
          </View>
        }
        ListEmptyComponent={
          data ? (
            <EmptyState
              icon="account_balance_wallet"
              title="Chưa có giao dịch"
              description="Sao kê cá nhân chưa có giao dịch được ghi nhận."
            />
          ) : undefined
        }
        renderSectionHeader={({ section }) => (
          <Text accessibilityRole="header" style={styles.sectionHeader}>
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => {
          const tone = transactionTone(item.status);
          const isCancelled = ['VOIDED', 'REVERSED', 'FAILED', 'CANCELLED'].includes(item.status);
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.description || typeLabels[item.transactionType] || 'Giao dịch'}. ${money(item.amount, item.currency)}`}
              onPress={() => { if (!selectedTx) setSelectedTx(item); }}
              android_ripple={{ color: brand.tealSoft }}
              style={({ pressed }) => [styles.txRow, pressed && styles.txPressed]}>
              <View style={styles.txIcon}>
                <MaterialIcon name={transactionIcon(item.transactionType)} color={isCancelled ? statusColors.error.foreground : brand.teal} size={20} />
              </View>
              <View style={styles.txBody}>
                <Text style={styles.txTitle} numberOfLines={2}>
                  {item.description || typeLabels[item.transactionType] || 'Giao dịch chi tiêu'}
                </Text>
                <Text style={ui.caption}>
                  {typeLabels[item.transactionType] ?? 'Giao dịch'}
                  {item.outletOrLocation ? ` · ${item.outletOrLocation}` : ''} · {formatDeviceTime(item.transactionTime, deviceTz)}
                </Text>
                <View style={styles.txFooter}>
                  <Text style={[styles.txAmount, isCancelled && styles.txAmountCancelled]}>
                    {money(item.amount, item.currency)}
                  </Text>
                  <View style={[styles.txBadge, { backgroundColor: tone.background }]}>
                    <Text style={[styles.txBadgeText, { color: tone.foreground }]}>
                      {statusLabels[item.status] ?? 'Đang cập nhật'}
                    </Text>
                  </View>
                </View>
              </View>
            </Pressable>
          );
        }}
      />

      <PassengerSheet
        expanded
        visible={!!selectedTx}
        contentKey={selectedTx?.transactionId}
        title="Chi tiết giao dịch"
        onClose={() => setSelectedTx(null)}>
        {selectedTx && (
          <View style={styles.detailStack}>
            <Text style={ui.sectionTitle}>
              {selectedTx.description || typeLabels[selectedTx.transactionType] || 'Giao dịch chi tiêu'}
            </Text>
            <View style={styles.detailBox}>
              <AmountRow label="Số tiền" value={money(selectedTx.amount, selectedTx.currency)} prominent />
              <Text style={ui.body}>Loại giao dịch: {typeLabels[selectedTx.transactionType] ?? 'Chưa xác định'}</Text>
              <Text style={ui.body}>Trạng thái: {statusLabels[selectedTx.status] ?? 'Đang cập nhật'}</Text>
              <Text style={ui.body}>Thời gian: {formatDeviceDateTime(selectedTx.transactionTime, deviceTz)}</Text>
              {!!selectedTx.outletOrLocation && <Text style={ui.body}>Địa điểm: {selectedTx.outletOrLocation}</Text>}
            </View>
            <Text style={ui.caption}>
              Số liệu hiển thị theo sao kê được ghi nhận từ hệ thống. Liên hệ quầy dịch vụ nếu cần đối soát chi tiết.
            </Text>
          </View>
        )}
        <PassengerButton label="Đóng" onPress={() => setSelectedTx(null)} />
      </PassengerSheet>
    </LivePage>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    backgroundColor: brand.midnight,
    borderRadius: controls.cardRadius,
    padding: spacing.lg,
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: '#163854',
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: 4,
  },
  accountBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(212, 175, 55, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(212, 175, 55, 0.45)',
  },
  accountBadgeText: { fontSize: 11, lineHeight: 15, fontWeight: '700', color: brand.gold },
  heroTitle: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: brand.pearl },
  heroMeta: { fontSize: 12, lineHeight: 18, color: '#C9D8E2' },
  track: { height: spacing.sm, borderRadius: spacing.xs, backgroundColor: lightTheme.divider, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: brand.teal },
  sectionHeader: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: lightTheme.textSecondary,
    paddingTop: spacing.xs,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: controls.cardRadius,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    marginBottom: spacing.sm,
  },
  txPressed: { opacity: 0.82 },
  txIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: lightTheme.surfaceHover,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  txBody: { flex: 1, minWidth: 0, gap: 4 },
  txTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: brand.navy },
  txFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: 4,
  },
  txAmount: { fontSize: 15, lineHeight: 21, fontWeight: '700', color: brand.navy, fontVariant: ['tabular-nums'] },
  txAmountCancelled: { color: lightTheme.textSecondary, textDecorationLine: 'line-through' },
  txBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  txBadgeText: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
  detailStack: { gap: spacing.md },
  detailBox: {
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: 8,
  },
});
