import { StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { AmountRow } from '@/components/passenger/PassengerUI';
import { spacing } from '@/constants/ocevie';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';

import { PosSaleReceipt } from './PosSaleReceipt';
import type { PosStatement, Sale } from './pos-api';
import { posTheme, type PosStatusTone } from './pos-theme';
import { Notice, PosSectionHeader, PosStatusBadge, QueryState } from './pos-ui';

const historyMeta: Record<string, { label: string; tone: PosStatusTone }> = {
  CHARGE: { label: 'Ghi nhận sử dụng', tone: 'active' },
  ADJUSTMENT: { label: 'Điều chỉnh hạn mức', tone: 'neutral' },
  VOID: { label: 'Đảo ghi nhận', tone: 'waiting' },
  REFUND: { label: 'Hoàn hạn mức', tone: 'completed' },
};

function formatSignedMoney(value: number, currency: string) {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} ${currency}`;
}

function formatMoney(value: number, currency: string) {
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} ${currency}`;
}

export function PosStatementPanel({
  statement,
  selectedSaleId,
  saleDetailQuery,
  verified,
  canReverse = false,
  serviceNameById,
  onToggleSale,
  onReverseSale,
}: {
  statement: PosStatement;
  selectedSaleId: string;
  saleDetailQuery: {
    isPending: boolean;
    fetchStatus: 'fetching' | 'paused' | 'idle';
    error: unknown;
    data: Sale | undefined;
    refetch: () => unknown;
  };
  verified: boolean;
  canReverse?: boolean;
  serviceNameById: ReadonlyMap<string, string>;
  onToggleSale: (saleId: string) => void;
  onReverseSale?: (sale: Sale) => void;
}) {
  const deviceTz = useDeviceTimeZone();
  const { budget, history } = statement;
  const rows = [...history].reverse();

  return (
    <View style={styles.section}>
      <PosSectionHeader title="Hạn mức & lịch sử tài khoản" />

      <Notice tone="neutral">
        Hạn mức cá nhân áp dụng cho hành khách đã tra cứu. Lịch sử bên dưới hiển thị các giao dịch ghi nhận trên tài khoản trên tàu này.
      </Notice>

      <View style={styles.budgetCard}>
        <AmountRow label="Hạn mức tài khoản được cấp" value={formatMoney(budget.allocatedAmount, budget.currency)} />
        <AmountRow label="Đã sử dụng trên tài khoản" value={formatMoney(budget.usedAmount, budget.currency)} />
        <AmountRow label="Tài khoản còn khả dụng" value={formatMoney(budget.accountRemaining, budget.currency)} />
        <AmountRow label="Hành khách còn khả dụng" value={formatMoney(budget.remainingAmount, budget.currency)} prominent />
      </View>

      {rows.length === 0 ? (
        <Notice tone="neutral">Chưa có giao dịch sử dụng hạn mức nào được ghi nhận.</Notice>
      ) : (
        <View style={styles.historyList}>
          {rows.map(row => {
            const meta =
              row.sourceType === 'POS_PRODUCT_REVERSAL'
                ? { label: 'Hoàn trả sản phẩm', tone: 'waiting' as PosStatusTone }
                : historyMeta[row.type] ?? { label: row.type, tone: 'neutral' as PosStatusTone };
            const canOpenSale =
              (row.sourceType === 'POS_SALE' || row.sourceType === 'POS_PRODUCT_REVERSAL')
              && !!row.sourceReferenceId;
            const isSelected = canOpenSale && selectedSaleId === row.sourceReferenceId;

            return (
              <View key={row.transactionId} style={styles.historyCard}>
                <View style={styles.historyTop}>
                  <PosStatusBadge label={meta.label} tone={meta.tone} />
                  <Text style={styles.historyAmount}>
                    {formatSignedMoney(row.amount, budget.currency)}
                  </Text>
                </View>

                <Text style={styles.historyTime}>
                  {formatDeviceDateTime(row.recordedAt, deviceTz)}
                </Text>

                {canOpenSale && (
                  <PassengerButton
                    compact
                    label={isSelected ? 'Ẩn chi tiết ghi nhận' : 'Xem chi tiết ghi nhận'}
                    variant="text"
                    disabled={!verified}
                    onPress={() => onToggleSale(row.sourceReferenceId!)}
                  />
                )}

                {isSelected && (
                  <View style={styles.saleDetailWrap}>
                    <QueryState query={saleDetailQuery} />
                    {saleDetailQuery.data && !saleDetailQuery.error && (
                      <PosSaleReceipt
                        sale={saleDetailQuery.data}
                        serviceName={saleDetailQuery.data.serviceId ? serviceNameById.get(saleDetailQuery.data.serviceId) : undefined}
                        canReverse={canReverse}
                        verified={verified}
                        onReverse={onReverseSale}
                      />
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  budgetCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  historyList: { gap: spacing.xs },
  historyCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: 6,
  },
  historyTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  historyAmount: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: posTheme.text.primary,
    fontVariant: ['tabular-nums'],
  },
  historyTime: { fontSize: 12, lineHeight: 16, color: posTheme.text.muted },
  saleDetailWrap: { marginTop: spacing.xs, gap: spacing.xs },
});
