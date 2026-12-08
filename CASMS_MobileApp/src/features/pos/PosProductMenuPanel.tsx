import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { spacing } from '@/constants/ocevie';
import { money } from '@/features/passenger-actions/passenger-model';
import { ApiError } from '@/lib/api';

import type { AvailableMenuItem } from './pos-api';
import { posTheme } from './pos-theme';
import { PosEmptyState, PosStatusBadge, QueryState } from './pos-ui';

function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase()
    .trim();
}

export function PosProductMenuPanel({
  query,
  terminalId,
  areaId,
  search,
  canSellProducts,
  verified,
  twoCol,
  onStartProductSale,
}: {
  query: {
    isPending: boolean;
    fetchStatus: 'fetching' | 'paused' | 'idle';
    error: unknown;
    data: AvailableMenuItem[] | undefined;
    refetch: () => unknown;
  };
  terminalId: string;
  areaId: string;
  search: string;
  canSellProducts: boolean;
  verified: boolean;
  twoCol: boolean;
  onStartProductSale: (selectionId: string) => void;
}) {
  const denied = query.error instanceof ApiError && query.error.status === 403;

  const scopedRows = useMemo(() => {
    if (denied || !query.data) return [];
    const targetTerminal = terminalId.toLowerCase();
    const targetArea = areaId.toLowerCase();
    return query.data.filter(
      item =>
        item.terminalId.toLowerCase() === targetTerminal
        && item.areaId.toLowerCase() === targetArea,
    );
  }, [areaId, denied, query.data, terminalId]);

  const rows = useMemo(() => {
    const q = normalizeSearch(search);
    if (!q) return scopedRows;
    return scopedRows.filter(item =>
      normalizeSearch(
        `${item.displayName} ${item.itemCode ?? ''} ${item.productCode ?? ''} ${item.menuCode} ${item.portionDescription ?? ''}`,
      ).includes(q),
    );
  }, [scopedRows, search]);

  if (denied) {
    return (
      <PosEmptyState
        icon="lock"
        title="Chưa có quyền xem thực đơn sản phẩm"
        description="Thiết bị POS hoặc tài khoản hiện tại chưa được cấp quyền xem thực đơn đã phê duyệt."
      />
    );
  }

  return (
    <View style={styles.wrap}>
      <QueryState query={query} />

      {!query.isPending && !query.error && rows.length === 0 && (
        <PosEmptyState
          icon="room_service"
          title={search ? 'Không tìm thấy sản phẩm phù hợp' : 'Chưa có sản phẩm trong thực đơn'}
          description={
            search
              ? 'Thử thay đổi từ khóa tìm kiếm hoặc kéo xuống để cập nhật thực đơn.'
              : 'Điểm phục vụ này hiện chưa có món hàng nào trong thực đơn được phê duyệt.'
          }
        />
      )}

      {rows.length > 0 && (
        <View style={[styles.grid, twoCol && styles.gridTwoCol]}>
          {rows.map(item => {
            const outOfStock = !item.available || (item.remainingStock !== null && item.remainingStock <= 0);
            const stockLabel = outOfStock
              ? 'Hết hàng'
              : item.remainingStock !== null
                ? `Còn ${item.remainingStock}`
                : 'Còn hàng';
            const stockTone = outOfStock
              ? 'error'
              : item.remainingStock !== null && item.remainingStock <= 5
                ? 'waiting'
                : 'completed';

            return (
              <View
                key={item.selectionId}
                style={[styles.card, twoCol && styles.cardHalf, outOfStock && styles.cardOutOfStock]}>
                <View style={styles.cardTop}>
                  <View style={styles.titleCol}>
                    <Text style={styles.code} numberOfLines={1}>
                      {item.itemCode ?? item.productCode ?? item.menuCode}
                    </Text>
                    <Text style={styles.name} numberOfLines={2}>
                      {item.displayName}
                    </Text>
                  </View>
                  <PosStatusBadge label={stockLabel} tone={stockTone} />
                </View>

                {!!item.portionDescription && (
                  <Text style={styles.portion} numberOfLines={2}>
                    {item.portionDescription}
                  </Text>
                )}

                <View style={styles.priceRow}>
                  <Text style={styles.price}>
                    {money(item.approvedUnitPrice, item.currency)}
                    {item.unitCode ? ` / ${item.unitCode}` : ''}
                  </Text>
                  <Text style={styles.taxMeta}>
                    {item.taxIncluded ? 'Giá đã gồm thuế' : 'Chưa gồm thuế'}
                  </Text>
                </View>

                {canSellProducts && (
                  <Pressable
                    accessibilityRole="none"
                    style={styles.actionWrap}>
                    <PassengerButton
                      compact
                      label={outOfStock ? 'Tạm hết hàng' : 'Ghi nhận sản phẩm'}
                      variant={outOfStock ? 'secondary' : 'filled'}
                      disabled={outOfStock || !verified}
                      onPress={() => onStartProductSale(item.selectionId)}
                    />
                  </Pressable>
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
  wrap: { gap: spacing.sm },
  grid: { gap: spacing.sm },
  gridTwoCol: { flexDirection: 'row', flexWrap: 'wrap' },
  card: {
    backgroundColor: posTheme.surface.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  cardHalf: {
    flexBasis: '48%',
    flexGrow: 1,
  },
  cardOutOfStock: {
    opacity: 0.72,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  titleCol: { flex: 1, minWidth: 0, gap: 2 },
  code: { fontSize: 11, lineHeight: 15, fontWeight: '600', color: posTheme.text.muted },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: posTheme.text.primary },
  portion: { fontSize: 13, lineHeight: 18, color: posTheme.text.secondary },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
    paddingTop: 2,
  },
  price: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: posTheme.brand.tealDark,
    fontVariant: ['tabular-nums'],
  },
  taxMeta: { fontSize: 12, lineHeight: 16, color: posTheme.text.muted },
  actionWrap: { paddingTop: 4 },
});
