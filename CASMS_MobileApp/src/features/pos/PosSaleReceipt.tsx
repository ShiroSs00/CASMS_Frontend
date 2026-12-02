import { StyleSheet, Text, View } from 'react-native';

import { Disclosure, ui } from '@/components/passenger/PassengerUI';
import { spacing } from '@/constants/ocevie';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';

import type { Sale } from './pos-api';
import { posTheme } from './pos-theme';
import { PosStatusBadge } from './pos-ui';

function formatMoney(value: number, currency: string) {
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} ${currency}`;
}

export function PosSaleReceipt({
  sale,
  serviceName,
  passengerLabel,
  confirmed = false,
}: {
  sale: Sale;
  serviceName?: string;
  passengerLabel?: string;
  confirmed?: boolean;
}) {
  const deviceTz = useDeviceTimeZone();
  const isReversed = !!sale.reversedAt;

  return (
    <View style={[styles.card, isReversed ? styles.cardReversed : confirmed ? styles.cardSuccess : null]}>
      <View style={styles.headerRow}>
        <Text accessibilityRole="header" style={styles.title}>
          {confirmed ? 'Kết quả ghi nhận dịch vụ' : 'Bản ghi sử dụng dịch vụ'}
        </Text>
        <PosStatusBadge
          label={isReversed ? 'Đã đảo ghi nhận' : 'Đã xác nhận'}
          tone={isReversed ? 'waiting' : 'completed'}
        />
      </View>

      <View style={styles.amountBox}>
        <Text style={styles.amountLabel}>Tổng ghi nhận (1 lượt)</Text>
        <Text style={styles.amountValue}>{formatMoney(sale.amount, sale.currency)}</Text>
      </View>

      <View style={styles.metaList}>
        {!!serviceName && (
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Dịch vụ</Text>
            <Text style={styles.metaValue}>{serviceName}</Text>
          </View>
        )}
        {!!passengerLabel && (
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Hành khách</Text>
            <Text style={styles.metaValue}>{passengerLabel}</Text>
          </View>
        )}
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Thời gian ghi nhận</Text>
          <Text style={styles.metaValue}>{formatDeviceDateTime(sale.createdAt, deviceTz)}</Text>
        </View>
        {sale.reversedAt && (
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Thời gian đảo ghi nhận</Text>
            <Text style={styles.metaValue}>{formatDeviceDateTime(sale.reversedAt, deviceTz)}</Text>
          </View>
        )}
      </View>

      <Disclosure title="Mã tham chiếu giao dịch">
        <Text selectable style={ui.caption}>
          Bản ghi POS: {sale.saleId}
          {'\n'}Khoản ghi nhận: {sale.chargeId}
          {'\n'}Yêu cầu dịch vụ: {sale.serviceRequestId}
        </Text>
      </Disclosure>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardSuccess: {
    borderColor: posTheme.status.completed.border,
  },
  cardReversed: {
    borderColor: posTheme.status.waiting.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: posTheme.text.primary },
  amountBox: {
    backgroundColor: posTheme.surface.cardMuted,
    borderRadius: 12,
    padding: spacing.md,
    gap: 2,
  },
  amountLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: posTheme.text.muted },
  amountValue: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    color: posTheme.text.primary,
    fontVariant: ['tabular-nums'],
  },
  metaList: { gap: 6 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  metaLabel: { fontSize: 13, lineHeight: 18, color: posTheme.text.muted },
  metaValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: posTheme.text.primary,
  },
});
