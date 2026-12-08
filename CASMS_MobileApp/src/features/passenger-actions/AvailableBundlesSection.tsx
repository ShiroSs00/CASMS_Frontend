import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { EmptyState, PassengerSheet, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { formatDay } from '@/features/itinerary/api-format';
import { ApiError } from '@/lib/api';

import type { PublicBundle } from './bundle-contracts';
import { ErrorNotice, Loading } from './PassengerActionUI';
import { money, priceLabel } from './passenger-model';

function voucherNotice(bundle: PublicBundle) {
  if (bundle.requiresVoucherCode) {
    return 'Gói có chương trình ưu đãi yêu cầu mã voucher hợp lệ khi đặt chỗ. Giá niêm yết hiện tại chưa áp dụng giảm giá.';
  }
  if (bundle.discountAmount > 0) {
    return `Ưu đãi công khai đang áp dụng: giảm ${money(bundle.discountAmount, bundle.currency)}.`;
  }
  return null;
}

export function AvailableBundlesSection({
  query,
  cruiseName,
}: {
  query: {
    isLoading: boolean;
    isSuccess: boolean;
    fetchStatus: 'fetching' | 'paused' | 'idle';
    error: unknown;
    data: PublicBundle[] | undefined;
    refetch: () => unknown;
  };
  cruiseName?: string;
}) {
  const [selected, setSelected] = useState<PublicBundle | null>(null);
  const denied = query.error instanceof ApiError && query.error.status === 403;

  if (denied) {
    return (
      <EmptyState
        title="Chưa có quyền xem gói dịch vụ của chuyến"
        description="Tài khoản hiện tại chưa được cấp quyền xem danh mục gói dịch vụ công khai."
      />
    );
  }

  return (
    <View style={styles.wrap}>
      <ErrorNotice error={query.error} retry={() => { void query.refetch(); }} />

      {query.isLoading && <Loading text="Đang tải gói dịch vụ của chuyến…" />}

      {query.fetchStatus === 'paused' && !query.data && (
        <Text style={ui.body}>Đang chờ kết nối mạng để tải danh mục gói dịch vụ.</Text>
      )}

      {query.isSuccess && (!query.data || query.data.length === 0) && (
        <EmptyState
          title="Chưa có gói dịch vụ đang mở bán"
          description="Chuyến đi hiện tại chưa có gói dịch vụ nào đang mở bán công khai."
        />
      )}

      {query.data && query.data.length > 0 && (
        <>
          <View style={styles.infoNote}>
            <Text style={styles.infoNoteText}>
              Danh mục dưới đây là gói dịch vụ thương mại mở bán cho {cruiseName ?? 'chuyến đi này'}, không phải quyền lợi đã mua của bạn. Việc chọn mua gói được thực hiện trong luồng đặt chỗ WebBooking; ứng dụng di động hiện chỉ hỗ trợ tra cứu thông tin gói.
            </Text>
          </View>

          {query.data.map(bundle => {
            const hasPublicDiscount = !bundle.requiresVoucherCode && bundle.discountAmount > 0;
            const dateRange = [
              bundle.startDate ? formatDay(bundle.startDate) : null,
              bundle.endDate ? formatDay(bundle.endDate) : null,
            ].filter(Boolean).join(' – ');

            return (
              <Pressable
                key={bundle.packageId}
                accessibilityRole="button"
                accessibilityLabel={`${bundle.packageName}. Xem chi tiết gói dịch vụ`}
                onPress={() => setSelected(bundle)}
                android_ripple={{ color: brand.tealSoft }}
                style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
                <View style={styles.cardHeader}>
                  <View style={styles.titleCol}>
                    <Text style={styles.code}>{bundle.packageCode} · Phiên bản #{bundle.commercialRevision}</Text>
                    <Text style={styles.title}>{bundle.packageName}</Text>
                  </View>
                  <View style={styles.quotaPill}>
                    <Text style={styles.quotaPillText}>Còn {bundle.quotaRemaining} suất</Text>
                  </View>
                </View>

                {!!bundle.description && (
                  <Text style={ui.body} numberOfLines={2}>{bundle.description}</Text>
                )}

                <View style={styles.priceRow}>
                  <Text style={styles.netPrice}>{priceLabel(bundle.netPrice, bundle.currency)}</Text>
                  {hasPublicDiscount && (
                    <Text style={styles.grossStrike}>{money(bundle.grossPrice, bundle.currency)}</Text>
                  )}
                </View>

                {bundle.requiresVoucherCode && (
                  <Text style={styles.voucherHint}>Có ưu đãi khi nhập mã voucher hợp lệ lúc đặt chỗ</Text>
                )}

                <View style={styles.footerRow}>
                  <Text style={ui.caption}>
                    {bundle.components.length} thành phần{dateRange ? ` · ${dateRange}` : ''}
                  </Text>
                  <Text style={styles.detailHint}>Chi tiết ›</Text>
                </View>
              </Pressable>
            );
          })}
        </>
      )}

      <PassengerSheet
        expanded
        visible={!!selected}
        contentKey={selected?.packageId}
        title={selected?.packageName ?? 'Chi tiết gói dịch vụ'}
        onClose={() => setSelected(null)}>
        {selected && (
          <View style={styles.sheetBody}>
            <Text style={ui.caption}>
              Mã gói: {selected.packageCode} · Phiên bản thương mại #{selected.commercialRevision}
            </Text>
            {!!selected.description && <Text style={ui.body}>{selected.description}</Text>}

            <View style={styles.priceBox}>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Giá gốc gói</Text>
                <Text style={styles.rowValue}>{priceLabel(selected.grossPrice, selected.currency)}</Text>
              </View>
              {!selected.requiresVoucherCode && selected.discountAmount > 0 && (
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>Ưu đãi công khai</Text>
                  <Text style={styles.rowValue}>−{money(selected.discountAmount, selected.currency)}</Text>
                </View>
              )}
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Giá niêm yết hiện tại</Text>
                <Text style={styles.rowValueProminent}>{priceLabel(selected.netPrice, selected.currency)}</Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Suất mở bán còn lại</Text>
                <Text style={styles.rowValue}>
                  {selected.quotaRemaining} / {selected.maxSaleQuantity}
                </Text>
              </View>
            </View>

            {voucherNotice(selected) && (
              <View style={styles.voucherBox}>
                <Text style={styles.voucherBoxText}>{voucherNotice(selected)}</Text>
              </View>
            )}

            {selected.components.length > 0 && (
              <View style={styles.componentsSection}>
                <Text style={styles.sectionTitle}>Thành phần trong gói</Text>
                {selected.components.map(comp => (
                  <View key={comp.componentKey} style={styles.componentRow}>
                    <View style={styles.componentCopy}>
                      <Text style={styles.componentName}>{comp.resourceName}</Text>
                      <Text style={ui.caption}>
                        {comp.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}
                        {' · '}Định mức: {comp.quantityLimit}
                        {comp.unitCode ? ` ${comp.unitCode}` : ''}
                      </Text>
                    </View>
                    <Text style={styles.componentPrice}>{priceLabel(comp.lineGrossAmount, comp.currency)}</Text>
                  </View>
                ))}
              </View>
            )}

            <Text style={ui.caption}>
              Đây là thông tin tham khảo gói thương mại của chuyến đi, không tự động cấp quyền lợi. Để mua thêm hoặc điều chỉnh gói sau khi xác nhận đặt chỗ, vui lòng liên hệ quầy dịch vụ hoặc bộ phận hỗ trợ.
            </Text>

            <PassengerButton label="Đóng" onPress={() => setSelected(null)} />
          </View>
        )}
      </PassengerSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  infoNote: {
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
  },
  infoNoteText: { fontSize: 13, lineHeight: 19, color: brand.navy },
  card: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: spacing.xs,
  },
  pressed: { opacity: 0.84 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm },
  titleCol: { flex: 1, gap: 2 },
  code: { fontSize: 11, lineHeight: 15, fontWeight: '600', color: lightTheme.textSecondary },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: brand.navy },
  quotaPill: {
    backgroundColor: statusColors.info.background,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  quotaPillText: { fontSize: 11, lineHeight: 15, fontWeight: '600', color: statusColors.info.foreground },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm, paddingTop: 2 },
  netPrice: { fontSize: 17, lineHeight: 23, fontWeight: '700', color: brand.tealDark, fontVariant: ['tabular-nums'] },
  grossStrike: {
    fontSize: 13,
    lineHeight: 18,
    color: lightTheme.textSecondary,
    textDecorationLine: 'line-through',
    fontVariant: ['tabular-nums'],
  },
  voucherHint: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: statusColors.warning.foreground },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: lightTheme.divider,
  },
  detailHint: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: brand.teal },
  sheetBody: { gap: spacing.md },
  priceBox: {
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: 8,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  rowLabel: { fontSize: 13, lineHeight: 18, color: lightTheme.textSecondary },
  rowValue: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: brand.navy, fontVariant: ['tabular-nums'] },
  rowValueProminent: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: brand.tealDark, fontVariant: ['tabular-nums'] },
  voucherBox: {
    backgroundColor: statusColors.warning.background,
    borderRadius: 12,
    padding: spacing.md,
  },
  voucherBoxText: { fontSize: 13, lineHeight: 19, color: statusColors.warning.foreground },
  componentsSection: { gap: spacing.xs },
  sectionTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: brand.navy },
  componentRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: lightTheme.divider,
  },
  componentCopy: { flex: 1, gap: 2 },
  componentName: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: brand.navy },
  componentPrice: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: brand.navy, fontVariant: ['tabular-nums'] },
});
