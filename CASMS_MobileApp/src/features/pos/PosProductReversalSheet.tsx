import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerSheet } from '@/components/passenger/PassengerUI';
import { spacing } from '@/constants/ocevie';
import { ApiError } from '@/lib/api';

import { usePos } from './PosLayout';
import type { ReversalKind, Sale } from './pos-api';
import { usePosScopeGuard } from './pos-scope';
import { posTheme } from './pos-theme';
import { Field, Notice, posError, uncertainWrite } from './pos-ui';

function formatMoney(value: number, currency: string) {
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} ${currency}`;
}

export function PosProductReversalSheet({
  sale,
  onClose,
  onReversed,
}: {
  sale: Sale | null;
  onClose: () => void;
  onReversed: (updated: Sale) => void;
}) {
  if (!sale || sale.saleKind !== 'PRODUCT' || sale.reversedAt) {
    return (
      <PassengerSheet visible={false} title="Hoàn trả giao dịch sản phẩm" onClose={onClose}>
        {null}
      </PassengerSheet>
    );
  }
  return <PosProductReversalForm key={sale.saleId} sale={sale} onClose={onClose} onReversed={onReversed} />;
}

function PosProductReversalForm({
  sale,
  onClose,
  onReversed,
}: {
  sale: Sale;
  onClose: () => void;
  onReversed: (updated: Sale) => void;
}) {
  const pos = usePos();
  const assertScope = usePosScopeGuard();
  const [kind, setKind] = useState<ReversalKind>('REFUND_ONLY');
  const [returnedQtyText, setReturnedQtyText] = useState(String(sale.quantity));
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'form' | 'confirm' | 'unresolved'>('form');
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>();
  const busyRef = useRef(false);

  const productLabel = sale.menuItemSnapshot?.displayName ?? 'Sản phẩm thực đơn';
  const unitLabel = sale.menuItemSnapshot?.unitCode ? ` ${sale.menuItemSnapshot.unitCode}` : '';
  const trimmedReason = reason.trim();
  const reasonError =
    reason.length > 0 && !trimmedReason
      ? 'Vui lòng nhập lý do hoàn trả.'
      : trimmedReason.length > 500
        ? 'Lý do hoàn trả tối đa 500 ký tự.'
        : undefined;

  const parsedQty = /^\d+$/.test(returnedQtyText.trim()) ? Number(returnedQtyText.trim()) : NaN;
  const qtyError =
    kind === 'PHYSICAL_RETURN' && (!Number.isSafeInteger(parsedQty) || parsedQty < 1 || parsedQty > sale.quantity)
      ? `Số lượng hàng trả thực tế phải từ 1 đến ${sale.quantity}.`
      : undefined;

  const canProceed =
    pos.verified
    && pos.capabilities.canSellProducts
    && trimmedReason.length >= 1
    && trimmedReason.length <= 500
    && !qtyError
    && !submitting
    && !verifying;

  async function verifyViaGet(targetSaleId: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setVerifying(true);
    setErrorMsg(undefined);
    try {
      assertScope();
      const latest = await pos.client.sale(targetSaleId);
      assertScope();
      if (latest.saleId.toLowerCase() !== targetSaleId.toLowerCase()) {
        throw new ApiError('Bản ghi kiểm tra không khớp giao dịch gốc.', 502, 'POS_INVALID_RESPONSE');
      }
      if (latest.reversedAt) {
        onReversed(latest);
        onClose();
        return;
      }
      setErrorMsg('Giao dịch gốc trên máy chủ hiện chưa ghi nhận trạng thái đã đảo. Kiểm tra lại hoặc liên hệ quản lý.');
    } catch (error) {
      setErrorMsg(posError(error));
    } finally {
      setVerifying(false);
      busyRef.current = false;
    }
  }

  async function submitReversal() {
    if (!sale || !canProceed || busyRef.current) return;
    busyRef.current = true;
    setSubmitting(true);
    setErrorMsg(undefined);
    try {
      assertScope();
      const updated = await pos.client.reverseProductSale(sale.saleId, {
        reversalKind: kind,
        reason: trimmedReason,
        ...(kind === 'PHYSICAL_RETURN' ? { returnedQuantity: parsedQty } : {}),
      });
      assertScope();
      if (!updated.reversedAt) {
        setStep('unresolved');
        setErrorMsg('Chưa xác nhận được thời điểm đảo giao dịch từ máy chủ. Hãy kiểm tra lại trạng thái giao dịch.');
        return;
      }
      onReversed(updated);
      onClose();
    } catch (error) {
      if (uncertainWrite(error) || (error instanceof ApiError && error.code === 'POS_REVERIFY')) {
        setStep('unresolved');
        try {
          assertScope();
          const latest = await pos.client.sale(sale.saleId);
          assertScope();
          if (latest.saleId.toLowerCase() === sale.saleId.toLowerCase() && latest.reversedAt) {
            onReversed(latest);
            onClose();
            return;
          }
        } catch {
          // Stay in unresolved verification state without repeating POST.
        }
        setErrorMsg('Chưa xác nhận được kết quả hoàn trả do sự cố kết nối. Không tự gửi lại yêu cầu — hãy kiểm tra trạng thái giao dịch gốc.');
      } else {
        setErrorMsg(posError(error));
        setStep('form');
      }
    } finally {
      setSubmitting(false);
      busyRef.current = false;
    }
  }

  return (
    <PassengerSheet
      expanded
      visible
      contentKey={`${sale.saleId}:${step}`}
      title="Hoàn trả giao dịch sản phẩm"
      onClose={() => { if (!submitting && !verifying) onClose(); }}>
      <View style={styles.content}>
        <View style={styles.summaryBox}>
          <Text style={styles.itemName}>{productLabel}</Text>
          <Text style={styles.meta}>
            Số lượng đã ghi nhận: {sale.quantity}{unitLabel} · Tổng ghi nhận: {formatMoney(sale.amount, sale.currency)}
          </Text>
        </View>

        {errorMsg && <Notice tone="error">{errorMsg}</Notice>}

        {step === 'unresolved' ? (
          <View style={styles.block}>
            <Notice tone="warning">
              Trạng thái hoàn trả chưa được xác nhận chắc chắn. Hệ thống không tự gửi lại lệnh hoàn trả để tránh xử lý trùng.
            </Notice>
            <PassengerButton
              label="Kiểm tra lại trạng thái giao dịch"
              loading={verifying}
              disabled={!pos.verified || verifying}
              onPress={() => { void verifyViaGet(sale.saleId); }}
            />
            <PassengerButton label="Đóng" variant="text" disabled={verifying} onPress={onClose} />
          </View>
        ) : step === 'confirm' ? (
          <View style={styles.block}>
            <Notice tone="warning">
              {kind === 'REFUND_ONLY'
                ? `Xác nhận hoàn toàn bộ khoản ghi nhận ${formatMoney(sale.amount, sale.currency)} vào hạn mức nội bộ và KHÔNG hoàn tồn kho.`
                : `Xác nhận hoàn toàn bộ khoản ghi nhận ${formatMoney(sale.amount, sale.currency)} vào hạn mức nội bộ và hoàn lại ${parsedQty}${unitLabel} hàng trả thực tế vào kho. Số lượng hàng trả chỉ dùng cho hoàn kho, không phải hoàn tiền một phần.`}
            </Notice>
            <View style={styles.confirmMeta}>
              <Text style={styles.metaLabel}>Lý do hoàn trả</Text>
              <Text style={styles.metaValue}>{trimmedReason}</Text>
            </View>
            <PassengerButton
              label="Xác nhận hoàn trả"
              loading={submitting}
              disabled={!canProceed}
              onPress={() => { void submitReversal(); }}
            />
            <PassengerButton
              label="Quay lại chỉnh sửa"
              variant="secondary"
              disabled={submitting}
              onPress={() => { setErrorMsg(undefined); setStep('form'); }}
            />
          </View>
        ) : (
          <View style={styles.block}>
            <Text style={styles.sectionLabel}>Hình thức hoàn trả</Text>
            <View style={styles.modeList}>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: kind === 'REFUND_ONLY', checked: kind === 'REFUND_ONLY' }}
                onPress={() => setKind('REFUND_ONLY')}
                style={[styles.modeCard, kind === 'REFUND_ONLY' && styles.modeCardActive]}>
                <Text style={styles.modeTitle}>Hoàn ghi nhận không trả kho (REFUND_ONLY)</Text>
                <Text style={styles.modeDesc}>
                  Đảo toàn bộ số tiền đã ghi nhận về hạn mức nội bộ, không cộng lại tồn kho.
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: kind === 'PHYSICAL_RETURN', checked: kind === 'PHYSICAL_RETURN' }}
                onPress={() => setKind('PHYSICAL_RETURN')}
                style={[styles.modeCard, kind === 'PHYSICAL_RETURN' && styles.modeCardActive]}>
                <Text style={styles.modeTitle}>Trả hàng vật lý & hoàn kho (PHYSICAL_RETURN)</Text>
                <Text style={styles.modeDesc}>
                  Đảo toàn bộ số tiền đã ghi nhận và cộng lại số lượng hàng trả thực tế vào kho (không phải hoàn tiền một phần).
                </Text>
              </Pressable>
            </View>

            {kind === 'PHYSICAL_RETURN' && (
              <View style={styles.qtyWrap}>
                <Field
                  label={`Số lượng hàng trả thực tế (1 – ${sale.quantity})`}
                  value={returnedQtyText}
                  keyboardType="number-pad"
                  maxLength={3}
                  onChangeText={setReturnedQtyText}
                  error={qtyError}
                />
              </View>
            )}

            <Field
              label={`Lý do hoàn trả (${trimmedReason.length}/500)`}
              value={reason}
              multiline
              maxLength={500}
              placeholder="Nhập lý do hoàn tiền / trả hàng…"
              onChangeText={setReason}
              error={reasonError}
            />

            <PassengerButton
              label="Tiếp tục xác nhận"
              disabled={!canProceed}
              onPress={() => { setErrorMsg(undefined); setStep('confirm'); }}
            />
            <PassengerButton label="Hủy" variant="text" onPress={onClose} />
          </View>
        )}
      </View>
    </PassengerSheet>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.md },
  summaryBox: {
    backgroundColor: posTheme.surface.cardMuted,
    borderRadius: 12,
    padding: spacing.md,
    gap: 4,
  },
  itemName: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: posTheme.text.primary },
  meta: { fontSize: 13, lineHeight: 18, color: posTheme.text.secondary },
  block: { gap: spacing.sm },
  sectionLabel: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: posTheme.text.primary },
  modeList: { gap: spacing.xs },
  modeCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    backgroundColor: posTheme.surface.card,
    padding: spacing.md,
    gap: 4,
  },
  modeCardActive: {
    borderColor: posTheme.brand.teal,
    backgroundColor: posTheme.brand.tealSoft,
  },
  modeTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: posTheme.text.primary },
  modeDesc: { fontSize: 12, lineHeight: 17, color: posTheme.text.secondary },
  qtyWrap: { marginTop: 2 },
  confirmMeta: {
    backgroundColor: posTheme.surface.cardMuted,
    borderRadius: 10,
    padding: spacing.sm,
    gap: 2,
  },
  metaLabel: { fontSize: 12, lineHeight: 16, color: posTheme.text.muted },
  metaValue: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: posTheme.text.primary },
});
