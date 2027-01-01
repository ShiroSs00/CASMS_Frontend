import { useRouter } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { VoyageLoadingSkeleton, staggerDelay } from '@/components/motion/MotionPrimitives';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { EmptyState, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { BentoCard, SecondaryButton, StatusBadge, radii, space, typography, useThemeTokens } from '@/design-system';
import { checkinStatusLabel } from '@/lib/display-labels';

import { bookingStatusLabel, formatVnd, paymentStatusLabel } from './passenger-clean-core-api';
import { useBookingDetailQuery, useMyBookingsQuery } from './passenger-clean-core-hooks';
import { ErrorBlock } from './passenger-screen-helpers';

export function formatBookingCurrencyAmount(
  amount: number | null | undefined,
  currency: string | null | undefined,
): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return 'Chưa có dữ liệu';
  }
  const normalizedCurrency = currency?.trim().toUpperCase();
  if (normalizedCurrency && normalizedCurrency !== 'VND') {
    return `${Math.round(amount).toLocaleString('vi-VN')} ${normalizedCurrency}`;
  }
  return formatVnd(amount);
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
                    <Text style={[typography.caption, { color: colors.textOnHero, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                      {formatBookingCurrencyAmount(booking.data.totalAmountVnd, booking.data.currency)}
                    </Text>
                  </View>
                  <View style={styles.heroCabinItem}>
                    <Text style={[typography.micro, { color: colors.textOnHeroSecondary }]}>Đã thanh toán</Text>
                    <Text style={[typography.caption, { color: colors.textOnHero, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                      {formatBookingCurrencyAmount(booking.data.paidAmountVnd, booking.data.currency)}
                    </Text>
                  </View>
                </View>
              </BentoCard>
            </VoyageEntrance>

            <BentoCard variant="glass" density="spacious">
              <SectionHeading title="Chi phí đặt chỗ" />
              <View style={[styles.breakdownRow, { borderTopColor: colors.divider }]}>
                <Text style={[typography.body, styles.breakdownLabel, { color: colors.textSecondary }]}>
                  Tiền phòng
                </Text>
                <Text style={[typography.bodyStrong, styles.breakdownValue, { color: colors.textPrimary }]}>
                  {formatBookingCurrencyAmount(booking.data.roomTotalVnd, booking.data.currency)}
                </Text>
              </View>
              <View style={[styles.breakdownRow, { borderTopColor: colors.divider }]}>
                <Text style={[typography.body, styles.breakdownLabel, { color: colors.textSecondary }]}>
                  Tiền gói dịch vụ
                </Text>
                <Text style={[typography.bodyStrong, styles.breakdownValue, { color: colors.textPrimary }]}>
                  {formatBookingCurrencyAmount(booking.data.packageTotalVnd, booking.data.currency)}
                </Text>
              </View>
              <View style={[styles.breakdownRow, { borderTopColor: colors.divider }]}>
                <Text style={[typography.bodyStrong, styles.breakdownLabel, { color: colors.textPrimary }]}>
                  Tổng cộng
                </Text>
                <Text style={[typography.bodyStrong, styles.breakdownValue, { color: colors.textPrimary }]}>
                  {formatBookingCurrencyAmount(booking.data.totalAmountVnd, booking.data.currency)}
                </Text>
              </View>
              <View style={[styles.breakdownRow, { borderTopColor: colors.divider }]}>
                <Text style={[typography.bodyStrong, styles.breakdownLabel, { color: colors.textPrimary }]}>
                  Đã thanh toán
                </Text>
                <Text style={[typography.bodyStrong, styles.breakdownValue, { color: colors.accent }]}>
                  {formatBookingCurrencyAmount(booking.data.paidAmountVnd, booking.data.currency)}
                </Text>
              </View>
            </BentoCard>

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

const styles = StyleSheet.create({
  section: { gap: space.md },
  cardHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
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
  breakdownRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
    paddingVertical: space.xs,
    borderTopWidth: 1,
  },
  breakdownLabel: {
    flexShrink: 1,
  },
  breakdownValue: {
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
});
