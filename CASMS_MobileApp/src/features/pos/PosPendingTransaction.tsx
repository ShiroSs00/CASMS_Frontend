import { StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { Disclosure, ui } from '@/components/passenger/PassengerUI';
import { spacing } from '@/constants/ocevie';
import { ApiError } from '@/lib/api';

import type { PendingRecord, PendingSale } from './pos-storage';
import { isProductPendingSale } from './sale-journal-contract';
import { posTheme } from './pos-theme';
import { Notice, PosStatusBadge, posError } from './pos-ui';

function formatMoney(value: number, currency: string) {
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} ${currency}`;
}

export function PosPendingTransaction({
  record,
  canReplay,
  verified,
  busy,
  onReconcile,
}: {
  record: PendingRecord | null | undefined;
  canReplay: boolean;
  verified: boolean;
  busy: boolean;
  onReconcile: (sale: PendingSale) => void;
}) {
  if (!record) return null;

  if (record.kind === 'blocked') {
    return (
      <Notice tone="warning">
        Thiết bị còn giao dịch đang chờ đối soát thuộc phiên hoặc nhân viên khác. Vui lòng nhờ người lập giao dịch hoặc quản lý đối soát trước khi ghi nhận giao dịch mới.
      </Notice>
    );
  }

  if (record.kind === 'corrupted') {
    return (
      <Notice tone="error">
        {posError(
          new ApiError(
            'Hồ sơ giao dịch chờ trên thiết bị không đọc được. Liên hệ quản lý để đối soát; chưa thể tạo giao dịch mới.',
            409,
            'POS_JOURNAL_CORRUPTED',
          ),
        )}
      </Notice>
    );
  }

  const { sale, previousSession } = record;
  const isProduct = isProductPendingSale(sale);
  const qtyText = isProduct
    ? `${sale.input.quantity}${sale.unitCode ? ` ${sale.unitCode}` : ''}`
    : '1 lượt';

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text accessibilityRole="header" style={styles.title}>
          Giao dịch cần đối soát
        </Text>
        <PosStatusBadge label="Chờ xác minh" tone="waiting" />
      </View>

      {previousSession && (
        <Notice tone="warning">
          Giao dịch này được lập ở lần đăng nhập trước của bạn. Hãy kiểm tra kết quả trước khi lập giao dịch mới.
        </Notice>
      )}

      <View style={styles.summaryBox}>
        <Text style={styles.serviceName}>{sale.serviceName}</Text>
        <Text style={styles.priceLine}>
          {sale.reviewPrice
            ? `${formatMoney(sale.reviewPrice.amount, sale.reviewPrice.currency)} × ${qtyText}`
            : 'Chưa có đơn giá xác nhận trong hồ sơ lưu'}
        </Text>
        {isProduct && (
          <Text style={ui.caption}>
            Phiên bản duyệt #{sale.reviewPrice.approvalRevision}
            {sale.taxIncluded ? ' · Giá đã gồm thuế' : ' · Tổng cuối cùng bao gồm thuế áp dụng'}
          </Text>
        )}
      </View>

      {!sale.reviewPrice && (
        <Notice tone="warning">
          Hồ sơ cũ chưa có đơn giá và loại tiền đã xác nhận. Liên hệ quản lý để đối soát; hồ sơ vẫn được giữ an toàn.
        </Notice>
      )}

      {!!sale.reviewPrice && !canReplay && (
        <Notice tone="warning">
          Quyền ghi nhận mục này đã thay đổi trong phiên hiện tại. Liên hệ quản lý để đối soát.
        </Notice>
      )}

      <Disclosure title="Thông tin đối soát kỹ thuật">
        <Text selectable style={ui.caption}>
          Loại giao dịch: {isProduct ? 'Sản phẩm thực đơn' : 'Dịch vụ'}
          {'\n'}Hồ sơ hành khách: {sale.input.bookingPassengerId}
          {'\n'}Tài khoản: {sale.input.onboardAccountId}
          {isProduct ? `\nMã thực đơn duyệt: ${sale.input.menuItemSelectionId}` : ''}
          {'\n'}Mã đối soát: {sale.input.idempotencyKey}
        </Text>
      </Disclosure>

      <PassengerButton
        label="Kiểm tra kết quả giao dịch"
        disabled={!verified || !canReplay || busy}
        onPress={() => onReconcile(sale)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1.5,
    borderColor: posTheme.status.waiting.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: posTheme.text.primary },
  summaryBox: {
    backgroundColor: posTheme.surface.cardMuted,
    borderRadius: 12,
    padding: spacing.md,
    gap: 2,
  },
  serviceName: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: posTheme.text.primary },
  priceLine: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: posTheme.brand.tealDark,
    fontVariant: ['tabular-nums'],
  },
});
