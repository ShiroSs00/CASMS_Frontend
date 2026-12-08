import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { OceVieSignatureSurface } from '@/components/passenger/OceVieSignatureSurface';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { AmountRow, EmptyState, PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { useAuth } from '@/features/auth/session-store';
import { isPassengerWorkspace } from '@/features/auth/workspace-navigation';
import { dateAt, formatDay, formatDeviceDateTime, formatDeviceTime } from '@/features/itinerary/api-format';
import { useSelectedItinerary } from '@/features/itinerary/itinerary-api';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { ApiError, getApiUrl } from '@/lib/api';

import { financialMoney } from './booking-financials';
import { useOnboardKey } from './onboard-context';
import { ErrorNotice, LivePage, Loading, SingleVoyageStatusView } from './PassengerActionUI';
import { passengerApi, usePassengerQuery } from './passenger-hooks';
import { personalPermissions } from './passenger-model';
import { scopedSelection, useVoyageSelection } from './voyage-selection';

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

const settlementLabels: Record<string, string> = {
  OPEN: 'Đang mở ghi nhận',
  PENDING_SETTLEMENT: 'Chờ quyết toán tại quầy',
  SETTLED: 'Đã quyết toán',
  CLOSED: 'Đã đóng tài khoản',
};

const accountStatusNotes: Record<string, string> = {
  PENDING_ACTIVATION: 'Tài khoản chi tiêu trên tàu đang chờ kích hoạt trước khi phát sinh giao dịch.',
  POSTING_BLOCKED: 'Tài khoản hiện tạm ngừng ghi nhận chi tiêu mới. Vui lòng liên hệ quầy lễ tân để kiểm tra.',
  SUSPENDED: 'Tài khoản chi tiêu đang tạm khóa. Vui lòng liên hệ quầy lễ tân để được hỗ trợ.',
  CLOSED: 'Tài khoản đã đóng. Trạng thái đóng tài khoản không tự động xác nhận hoàn tất quyết toán cuối chuyến hay điều kiện rời tàu.',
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
  return <SpendingWorkspace key={useOnboardKey()} />;
}

function SpendingWorkspace() {
  const client = useQueryClient();
  const nav = usePassengerNavigation();
  const deviceTz = useDeviceTimeZone();
  const trip = useSelectedItinerary();
  const { voyage, person } = trip;
  const bookingId = voyage?.bookingId;
  const cruiseId = voyage?.cruiseId;
  const passengerId = person?.passengerId;
  const activationSeq = trip.activationSeq;
  const ready =
    trip.voyageStatus === 'ready' &&
    !!voyage &&
    !!person &&
    !trip.error &&
    !trip.booking.error &&
    !trip.isPending &&
    !trip.booking.isPending;
  const scope = [bookingId, voyage?.bookingPassengerId, cruiseId, passengerId, activationSeq];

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

  // Track selected transactionId (never stale object snapshots) so opened detail updates live on refresh.
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);
  const data = ready && !account.error && !statement.error ? statement.data : undefined;
  const selectedTx = selectedTxId
    ? (data?.transactions.find(tx => tx.transactionId === selectedTxId) ?? null)
    : null;
  const error = trip.error ?? trip.booking.error ?? account.error ?? statement.error;
  const missing = account.error instanceof ApiError && account.error.status === 404;
  const statementUnavailable = statement.error instanceof ApiError && statement.error.status === 404;
  const denied = error instanceof ApiError && [401, 403].includes(error.status);
  const waiting = account.fetchStatus === 'paused' || statement.fetchStatus === 'paused';
  const loading = trip.isLoading || trip.booking.isLoading || account.isLoading || statement.isLoading;
  const displayError =
    error instanceof ApiError && ['FOLIO_CURRENCY', 'FOLIO_LEDGER_UNRECONCILED'].includes(error.code ?? '')
      ? new Error('Sao kê có số liệu hoặc loại tiền cần đối soát. Vui lòng liên hệ quầy lễ tân để kiểm tra.')
      : error instanceof ApiError
        ? error
        : new Error('Chưa xác minh được sao kê của bạn. Vui lòng tải lại hoặc liên hệ quầy.');

  const { refreshing: manualRefreshing, onRefresh: refresh } = usePassengerRefresh(async () => {
    const expectedBackend = getApiUrl();
    const expectedAuth = useAuth.getState();
    const expectedOwner = expectedAuth.session?.user.id;
    const expectedSignedInAt = expectedAuth.session?.signedInAt;
    const expectedBookingId = bookingId;
    const expectedBookingPassengerId = voyage?.bookingPassengerId;
    const expectedCruiseId = cruiseId;
    const expectedPassengerId = passengerId;
    const expectedActivationSeq = activationSeq;
    const previousAccountId = onboardAccount?.onboardAccountId;
    const expectedScope = [
      expectedBookingId,
      expectedBookingPassengerId,
      expectedCruiseId,
      expectedPassengerId,
      expectedActivationSeq,
    ] as const;

    function scopeStillMatches() {
      if (
        !expectedOwner
        || expectedSignedInAt === undefined
        || !expectedBookingId
        || !expectedBookingPassengerId
        || !expectedCruiseId
        || !expectedPassengerId
        || expectedActivationSeq === undefined
      ) {
        return false;
      }
      const liveAuth = useAuth.getState();
      if (
        liveAuth.status !== 'authenticated'
        || liveAuth.mode !== 'live'
        || !liveAuth.session
        || liveAuth.session.expiresAt <= Date.now()
        || !isPassengerWorkspace(liveAuth.session.user)
        || liveAuth.session.user.id !== expectedOwner
        || liveAuth.session.signedInAt !== expectedSignedInAt
        || getApiUrl() !== expectedBackend
      ) {
        return false;
      }
      const voyageState = useVoyageSelection.getState();
      if (voyageState.switching) return false;
      const liveSel = scopedSelection(
        { owner: expectedOwner, apiUrl: expectedBackend, signedInAt: expectedSignedInAt },
        voyageState.selection,
      );
      if (!liveSel) return false;
      return (
        liveSel.activationSeq === expectedActivationSeq
        && liveSel.bookingId.toLowerCase() === expectedBookingId.toLowerCase()
        && liveSel.bookingPassengerId.toLowerCase() === expectedBookingPassengerId.toLowerCase()
        && (!liveSel.cruiseId || liveSel.cruiseId.toLowerCase() === expectedCruiseId.toLowerCase())
      );
    }

    const baseTasks: Promise<unknown>[] = [trip.refetch()];
    if (expectedBookingId) baseTasks.push(trip.booking.refetch());
    await Promise.allSettled(baseTasks);

    if (!ready || !scopeStillMatches() || !expectedOwner || expectedSignedInAt === undefined || !expectedBookingId || !expectedCruiseId || !expectedPassengerId) {
      return;
    }

    const meKey = ['passenger', expectedBackend, expectedOwner, expectedSignedInAt, 'me'] as const;
    const accountQueryKey = ['passenger', expectedBackend, expectedOwner, expectedSignedInAt, 'folio-account', ...expectedScope] as const;
    const statementKeyFor = (acctId: string) =>
      ['passenger', expectedBackend, expectedOwner, expectedSignedInAt, 'passenger-folio', ...expectedScope, acctId] as const;

    // Revalidate live BOOKING_READ authority before refreshing folio account and statement.
    try {
      const freshMe = await client.fetchQuery({
        queryKey: meKey,
        queryFn: ({ signal }) => passengerApi.me(signal),
        staleTime: 0,
      });
      if (!scopeStillMatches()) return;
      const freshPermissions = personalPermissions(expectedOwner, freshMe);
      if (!freshPermissions || !freshPermissions.includes('BOOKING_READ')) {
        await client.cancelQueries({ queryKey: accountQueryKey, exact: true });
        client.removeQueries({ queryKey: accountQueryKey, exact: true });
        if (previousAccountId) {
          const staleKey = statementKeyFor(previousAccountId);
          await client.cancelQueries({ queryKey: staleKey, exact: true });
          client.removeQueries({ queryKey: staleKey, exact: true });
        }
        return;
      }
    } catch {
      return;
    }

    let freshAccount: Awaited<ReturnType<typeof passengerApi.folioAccount>>;
    try {
      freshAccount = await client.fetchQuery({
        queryKey: accountQueryKey,
        queryFn: ({ signal }) => passengerApi.folioAccount(expectedBookingId, expectedCruiseId, signal),
        staleTime: 0,
      });
    } catch {
      return;
    }

    if (!scopeStillMatches()) return;

    if (previousAccountId && previousAccountId !== freshAccount.onboardAccountId) {
      // Account identity changed: clear stale tx selection and cancel/remove obsolete statement query.
      setSelectedTxId(null);
      const staleStatementKey = statementKeyFor(previousAccountId);
      await client.cancelQueries({ queryKey: staleStatementKey, exact: true });
      client.removeQueries({ queryKey: staleStatementKey, exact: true });
      // Recheck scope after awaiting cancellation before fetching the replacement account statement.
      if (!scopeStillMatches()) return;
    }

    if (!scopeStillMatches()) return;

    const freshStatementKey = statementKeyFor(freshAccount.onboardAccountId);
    try {
      await client.fetchQuery({
        queryKey: freshStatementKey,
        queryFn: ({ signal }) => passengerApi.passengerFolio(freshAccount, expectedPassengerId, signal),
        staleTime: 0,
      });
    } catch {
      return;
    }

    if (!scopeStillMatches()) {
      client.removeQueries({ queryKey: freshStatementKey, exact: true });
    }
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
                    {accountStatusNotes[data.accountStatus] && (
                      <View style={styles.noticeCard}>
                        <Text style={styles.noticeText}>{accountStatusNotes[data.accountStatus]}</Text>
                      </View>
                    )}

                    <SectionHeading title="Tổng quan chi tiêu cá nhân" />
                    <View style={ui.card}>
                      <AmountRow label="Tổng chi phí cá nhân đã ghi sổ" value={money(data.totalCharges, data.currency)} />
                      <AmountRow label="Tổng khoản ghi có / hoàn / đảo" value={money(data.totalCredits, data.currency)} />
                      <AmountRow
                        label="Trạng thái tài khoản"
                        value={accountLabels[data.accountStatus] ?? data.accountStatus}
                      />
                      {!!onboardAccount?.settlementStatus && (
                        <AmountRow
                          label="Trạng thái quyết toán"
                          value={settlementLabels[onboardAccount.settlementStatus] ?? onboardAccount.settlementStatus}
                        />
                      )}
                    </View>
                    <Text style={ui.caption}>
                      Số liệu phản ánh phần chi tiêu cá nhân trên tàu. Các khoản quyết toán cuối chuyến, tiền cọc phòng và xác nhận rời tàu được thực hiện trực tiếp tại quầy lễ tân.
                    </Text>

                    <SectionHeading title="Hạn mức chi tiêu cá nhân" />
                    {!data.memberLimits.length && (
                      <EmptyState
                        title="Chưa có hạn mức cá nhân được hiển thị"
                        description="Danh sách hạn mức trống không có nghĩa là không giới hạn chi tiêu. Liên hệ quầy lễ tân nếu bạn cần kiểm tra hạn mức áp dụng."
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
                      Các khoản chi tiêu hợp lệ trên tàu được ghi nhận vào hạn mức nội bộ, không phải số dư ví tiền gửi hay tiền mặt có thể rút.
                    </Text>

                    <PassengerButton
                      compact
                      variant="secondary"
                      label="Liên hệ quầy lễ tân / hỗ trợ đối soát"
                      onPress={() => { nav.openDetail('/support'); }}
                    />

                    <SectionHeading title="Lịch sử giao dịch cá nhân" />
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
              onPress={() => { if (!selectedTxId) setSelectedTxId(item.transactionId); }}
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
        visible={!!selectedTxId}
        contentKey={selectedTxId ?? undefined}
        title="Chi tiết giao dịch"
        onClose={() => setSelectedTxId(null)}>
        {statement.isFetching && (
          <Text style={ui.caption}>Đang cập nhật dữ liệu giao dịch mới nhất…</Text>
        )}
        {selectedTx ? (
          <View style={styles.detailStack}>
            <Text style={ui.sectionTitle}>
              {selectedTx.description || typeLabels[selectedTx.transactionType] || 'Giao dịch chi tiêu'}
            </Text>
            <View style={styles.detailBox}>
              <AmountRow label="Số tiền ghi sổ" value={money(selectedTx.amount, selectedTx.currency)} prominent />
              <Text style={ui.body}>Loại giao dịch: {typeLabels[selectedTx.transactionType] ?? selectedTx.transactionType}</Text>
              <Text style={ui.body}>Trạng thái: {statusLabels[selectedTx.status] ?? selectedTx.status}</Text>
              <Text style={ui.body}>Thời gian: {formatDeviceDateTime(selectedTx.transactionTime, deviceTz)}</Text>
              {!!selectedTx.outletOrLocation && <Text style={ui.body}>Địa điểm: {selectedTx.outletOrLocation}</Text>}
            </View>
            {['REVERSAL', 'VOID', 'REFUND'].includes(selectedTx.transactionType) && (
              <Text style={ui.caption}>
                Đây là bút toán điều chỉnh/đảo ghi nhận trên tài khoản nội bộ trên tàu, không tự động xác nhận giao dịch hoàn tiền ngân hàng bên ngoài.
              </Text>
            )}
            <Text style={ui.caption}>
              Số liệu hiển thị theo sao kê được ghi nhận từ hệ thống. Nếu cần đối soát hoặc thắc mắc khoản ghi nhận, vui lòng liên hệ quầy lễ tân.
            </Text>
          </View>
        ) : (
          <EmptyState
            title="Giao dịch không còn trong danh sách hiện tại"
            description="Bản ghi này không còn hiển thị trong lần tải sao kê mới nhất. Hãy đóng để xem lại danh sách."
          />
        )}
        <PassengerButton label="Đóng" onPress={() => setSelectedTxId(null)} />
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
  noticeCard: {
    backgroundColor: statusColors.warning.background,
    borderRadius: 12,
    padding: spacing.md,
  },
  noticeText: { fontSize: 13, lineHeight: 19, color: statusColors.warning.foreground },
});
