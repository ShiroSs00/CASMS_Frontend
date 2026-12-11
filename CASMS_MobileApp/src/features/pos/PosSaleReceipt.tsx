import { StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { Disclosure, ui } from '@/components/passenger/PassengerUI';
import { VerifiedSuccessBadge } from '@/components/passenger/VerifiedSuccessBadge';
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
  canReverse = false,
  verified = false,
  onReverse,
}: {
  sale: Sale;
  serviceName?: string;
  passengerLabel?: string;
  confirmed?: boolean;
  canReverse?: boolean;
  verified?: boolean;
  onReverse?: (sale: Sale) => void;
}) {
  const deviceTz = useDeviceTimeZone();
  const isReversed = !!sale.reversedAt;
  const isProduct = sale.saleKind === 'PRODUCT';
  const snap = sale.menuItemSnapshot;
  const displayName = isProduct
    ? (snap?.displayName ?? serviceName ?? 'Sản phẩm thực đơn')
    : serviceName;
  const unitSuffix = isProduct && snap?.unitCode ? ` ${snap.unitCode}` : '';
  const quantityLabel = isProduct ? `${sale.quantity}${unitSuffix}` : '1 lượt';
  const expectedBase = sale.unitPrice * sale.quantity;
  const hasTaxDifference = Math.abs(sale.amount - expectedBase) > 0.0001;
  const showReverseAction = isProduct && !isReversed && canReverse && !!onReverse;

  return (
    <View style={[styles.card, isReversed ? styles.cardReversed : confirmed ? styles.cardSuccess : null]}>
      <View style={styles.headerRow}>
        <View style={styles.titleWrap}>
          {confirmed && !isReversed && <VerifiedSuccessBadge size={24} animate />}
          <Text accessibilityRole="header" style={styles.title}>
            {isProduct
              ? confirmed ? 'Kết quả ghi nhận sản phẩm' : 'Bản ghi bán sản phẩm'
              : confirmed ? 'Kết quả ghi nhận dịch vụ' : 'Bản ghi sử dụng dịch vụ'}
          </Text>
        </View>
        <PosStatusBadge
          label={isReversed ? 'Đã đảo ghi nhận' : 'Đã xác nhận'}
          tone={isReversed ? 'waiting' : 'completed'}
        />
      </View>

      <View style={styles.amountBox}>
        <Text style={styles.amountLabel}>
          Tổng ghi nhận vào hạn mức ({quantityLabel})
        </Text>
        <Text style={styles.amountValue}>{formatMoney(sale.amount, sale.currency)}</Text>
        {hasTaxDifference && (
          <Text style={styles.taxNote}>Đã bao gồm thuế áp dụng theo hệ thống</Text>
        )}
      </View>

      <View style={styles.metaList}>
        {!!displayName && (
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>{isProduct ? 'Sản phẩm' : 'Dịch vụ'}</Text>
            <Text style={styles.metaValue}>{displayName}</Text>
          </View>
        )}
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Đơn giá đã duyệt</Text>
          <Text style={styles.metaValue}>{formatMoney(sale.unitPrice, sale.currency)}</Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Số lượng</Text>
          <Text style={styles.metaValue}>{quantityLabel}</Text>
        </View>
        {isProduct && snap?.baseAmountVnd !== null && snap?.baseAmountVnd !== undefined && (
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Tạm tính trước thuế</Text>
            <Text style={styles.metaValue}>{formatMoney(snap.baseAmountVnd, sale.currency)}</Text>
          </View>
        )}
        {isProduct && snap?.taxAmountVnd !== null && snap?.taxAmountVnd !== undefined && snap.taxAmountVnd > 0 && (
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Thuế áp dụng</Text>
            <Text style={styles.metaValue}>{formatMoney(snap.taxAmountVnd, sale.currency)}</Text>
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

      {showReverseAction && (
        <PassengerButton
          compact
          label="Hoàn trả / đảo giao dịch sản phẩm"
          variant="secondary"
          disabled={!verified}
          onPress={() => onReverse(sale)}
        />
      )}

      <Disclosure title="Mã tham chiếu giao dịch">
        <Text selectable style={ui.caption}>
          Bản ghi POS: {sale.saleId}
          {'\n'}Khoản ghi nhận: {sale.chargeId}
          {!isProduct && sale.serviceRequestId ? `\nYêu cầu dịch vụ: ${sale.serviceRequestId}` : ''}
          {isProduct && sale.productId ? `\nMã sản phẩm: ${sale.productId}` : ''}
          {isProduct && sale.menuItemSelectionId ? `\nMã thực đơn duyệt: ${sale.menuItemSelectionId}` : ''}
          {isProduct && snap?.approvalRevision !== null && snap?.approvalRevision !== undefined
            ? `\nPhiên bản duyệt: #${snap.approvalRevision}`
            : ''}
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
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
  },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: posTheme.text.primary, flexShrink: 1 },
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
  taxNote: { fontSize: 12, lineHeight: 16, color: posTheme.text.secondary },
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
