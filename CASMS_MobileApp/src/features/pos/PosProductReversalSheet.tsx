import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerSheet } from '@/components/passenger/PassengerUI';
import { spacing } from '@/constants/ocevie';
import { ApiError } from '@/lib/api';

import { usePos } from './PosLayout';
import type { ReversalKind, Sale } from './pos-api';
import { usePosScopeGuard } from './pos-scope';
import {
  acquireActiveSaleLock,
  clearPendingReversal,
  readPendingReversal,
  releaseActiveSaleLock,
  savePendingReversal,
  type PendingReversal,
  type PendingReversalRecord,
  type SaleScope,
} from './pos-storage';
import { posTheme } from './pos-theme';
import { Field, Notice, posError, uncertainWrite } from './pos-ui';
import {
  reversalKindLabel,
  snapshotOriginalProductSale,
  verifyReversalSaleIdentity,
} from './reversal-journal-contract';

function formatMoney(value: number, currency: string) {
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} ${currency}`;
}

export function PosProductReversalSheet({
  sale,
  pendingReversal,
  onClose,
  onReversed,
  onPendingReversalChanged,
}: {
  sale: Sale | null;
  pendingReversal: PendingReversalRecord | null | undefined;
  onClose: () => void;
  onReversed: (updated: Sale, alreadyReversed?: boolean) => void;
  onPendingReversalChanged: () => void;
}) {
  const isResumingJournal =
    !sale && pendingReversal?.kind === 'own';

  if (isResumingJournal && pendingReversal?.kind === 'own') {
    return (
      <PosProductReversalForm
        key={pendingReversal.reversal.originalSale.saleId}
        sale={null}
        existingJournal={pendingReversal.reversal}
        pendingRecord={pendingReversal}
        onClose={onClose}
        onReversed={onReversed}
        onPendingReversalChanged={onPendingReversalChanged}
      />
    );
  }

  if (!sale || sale.saleKind !== 'PRODUCT' || sale.reversedAt) {
    return (
      <PassengerSheet visible={false} title="Hoàn trả giao dịch sản phẩm" onClose={onClose}>
        {null}
      </PassengerSheet>
    );
  }

  const matchingJournal =
    pendingReversal?.kind === 'own'
    && pendingReversal.reversal.originalSale.saleId.toLowerCase() === sale.saleId.toLowerCase()
      ? pendingReversal.reversal
      : null;

  return (
    <PosProductReversalForm
      key={sale.saleId}
      sale={sale}
      existingJournal={matchingJournal}
      pendingRecord={pendingReversal}
      onClose={onClose}
      onReversed={onReversed}
      onPendingReversalChanged={onPendingReversalChanged}
    />
  );
}

function PosProductReversalForm({
  sale,
  existingJournal,
  pendingRecord,
  onClose,
  onReversed,
  onPendingReversalChanged,
}: {
  sale: Sale | null;
  existingJournal: PendingReversal | null;
  pendingRecord: PendingReversalRecord | null | undefined;
  onClose: () => void;
  onReversed: (updated: Sale, alreadyReversed?: boolean) => void;
  onPendingReversalChanged: () => void;
}) {
  const pos = usePos();
  const cache = useQueryClient();
  const assertScope = usePosScopeGuard();
  const { terminalId, areaId } = pos.scope.terminal;
  const saleScope: SaleScope = {
    owner: pos.owner,
    terminalId,
    areaId,
    cruiseId: pos.scope.cruiseId,
    signedInAt: pos.signedInAt,
  };

  const originalSnapshot = existingJournal
    ? existingJournal.originalSale
    : sale
      ? snapshotOriginalProductSale(sale)
      : null;

  const hasOtherBlockingJournal =
    !!pendingRecord
    && (
      pendingRecord.kind !== 'own'
      || (originalSnapshot && pendingRecord.reversal.originalSale.saleId.toLowerCase() !== originalSnapshot.saleId.toLowerCase())
    );

  const [kind, setKind] = useState<ReversalKind>(existingJournal?.reversalKind ?? 'REFUND_ONLY');
  const [returnedQtyText, setReturnedQtyText] = useState(
    String(existingJournal?.returnedQuantity ?? originalSnapshot?.quantity ?? 1),
  );
  const [reason, setReason] = useState(existingJournal?.reason ?? '');
  const [step, setStep] = useState<'form' | 'confirm' | 'unresolved'>(
    existingJournal ? 'unresolved' : 'form',
  );
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>();
  const [infoMsg, setInfoMsg] = useState<string>();
  const busyRef = useRef(false);

  if (!originalSnapshot) {
    return (
      <PassengerSheet visible={false} title="Hoàn trả giao dịch sản phẩm" onClose={onClose}>
        {null}
      </PassengerSheet>
    );
  }

  const productLabel = originalSnapshot.displayName ?? 'Sản phẩm thực đơn';
  const unitLabel = originalSnapshot.unitCode ? ` ${originalSnapshot.unitCode}` : '';
  const trimmedReason = reason.trim();
  const reasonError =
    reason.length > 0 && !trimmedReason
      ? 'Vui lòng nhập lý do hoàn trả.'
      : trimmedReason.length > 500
        ? 'Lý do hoàn trả tối đa 500 ký tự.'
        : undefined;

  const parsedQty = /^\d+$/.test(returnedQtyText.trim()) ? Number(returnedQtyText.trim()) : NaN;
  const qtyError =
    kind === 'PHYSICAL_RETURN' && (!Number.isSafeInteger(parsedQty) || parsedQty < 1 || parsedQty > originalSnapshot.quantity)
      ? `Số lượng hàng trả thực tế phải từ 1 đến ${originalSnapshot.quantity}.`
      : undefined;

  const canProceed =
    pos.verified
    && pos.capabilities.canSellProducts
    && !hasOtherBlockingJournal
    && trimmedReason.length >= 1
    && trimmedReason.length <= 500
    && !qtyError
    && !submitting
    && !verifying;

  const reversalLockKey = `reversal:${originalSnapshot.saleId}`;

  async function verifyViaGet() {
    if (!originalSnapshot || busyRef.current) return;
    if (!acquireActiveSaleLock(terminalId)) {
      setErrorMsg('Thiết bị đang xử lý một giao dịch khác. Vui lòng chờ hoàn tất.');
      return;
    }
    if (!acquireActiveSaleLock(reversalLockKey)) {
      releaseActiveSaleLock(terminalId);
      setErrorMsg('Yêu cầu kiểm tra hoàn trả này đang được xử lý.');
      return;
    }
    busyRef.current = true;
    setVerifying(true);
    setErrorMsg(undefined);
    setInfoMsg(undefined);
    try {
      assertScope();
      const latest = await pos.client.sale(originalSnapshot.saleId);
      assertScope();
      verifyReversalSaleIdentity(originalSnapshot, latest, false);
      if (latest.reversedAt) {
        try {
          await clearPendingReversal(saleScope, originalSnapshot.saleId);
        } catch {
          // Journal remains if storage delete fails; still refresh authoritative state if scope holds.
        }
        assertScope();
        onPendingReversalChanged();
        cache.setQueryData([...pos.key, 'sale', latest.saleId], latest);
        void cache.invalidateQueries({ queryKey: pos.key });
        onReversed(latest, true);
        onClose();
        return;
      }
      // Do NOT treat a single GET without reversedAt as proof that the previous POST failed.
      setInfoMsg(
        'Máy chủ hiện chưa ghi nhận thời điểm đảo giao dịch. Hồ sơ hoàn trả vẫn được giữ nguyên để tránh gửi trùng — vui lòng kiểm tra lại sau hoặc liên hệ quản lý đối soát.',
      );
    } catch (error) {
      setErrorMsg(posError(error));
    } finally {
      setVerifying(false);
      busyRef.current = false;
      releaseActiveSaleLock(reversalLockKey);
      releaseActiveSaleLock(terminalId);
    }
  }

  async function submitReversal() {
    if (!originalSnapshot || !canProceed || busyRef.current) return;
    if (!acquireActiveSaleLock(terminalId)) {
      setErrorMsg('Thiết bị đang xử lý một giao dịch khác. Vui lòng chờ hoàn tất.');
      return;
    }
    if (!acquireActiveSaleLock(reversalLockKey)) {
      releaseActiveSaleLock(terminalId);
      setErrorMsg('Yêu cầu hoàn trả cho giao dịch này đang được xử lý.');
      return;
    }

    busyRef.current = true;
    setSubmitting(true);
    setErrorMsg(undefined);
    setInfoMsg(undefined);

    try {
      assertScope();
      const existing = await readPendingReversal(saleScope).catch(() => {
        throw new ApiError('Không đọc được hồ sơ hoàn trả trên thiết bị.', 409, 'POS_JOURNAL');
      });
      if (existing) {
        onPendingReversalChanged();
        if (existing.kind === 'own' && existing.reversal.originalSale.saleId.toLowerCase() === originalSnapshot.saleId.toLowerCase()) {
          setStep('unresolved');
          setErrorMsg('Giao dịch này đã có hồ sơ hoàn trả chờ đối soát. Hãy kiểm tra trạng thái thay vì gửi lại.');
          return;
        }
        throw new ApiError('Thiết bị còn hồ sơ hoàn trả khác cần đối soát trước.', 409, 'POS_SALE_BUSY');
      }

      // Re-read authoritative original sale before persisting journal and sending POST.
      const currentOriginal = await pos.client.sale(originalSnapshot.saleId);
      assertScope();
      verifyReversalSaleIdentity(originalSnapshot, currentOriginal, false);
      if (currentOriginal.reversedAt) {
        // Authoritative historical state: already reversed before this attempt.
        cache.setQueryData([...pos.key, 'sale', currentOriginal.saleId], currentOriginal);
        void cache.invalidateQueries({ queryKey: pos.key });
        onReversed(currentOriginal, true);
        onClose();
        return;
      }

      const journalPayload: PendingReversal = {
        version: 1,
        state: 'PENDING_VERIFICATION',
        originalSale: originalSnapshot,
        reversalKind: kind,
        reason: trimmedReason,
        ...(kind === 'PHYSICAL_RETURN' ? { returnedQuantity: parsedQty } : {}),
      };

      // Persist immutable reversal intent BEFORE sending the single POST.
      try {
        await savePendingReversal(saleScope, journalPayload);
        onPendingReversalChanged();
      } catch {
        onPendingReversalChanged();
        throw new ApiError('Không lưu được hồ sơ hoàn trả trên thiết bị. Chưa gửi yêu cầu.', 409, 'POS_JOURNAL');
      }

      let updated: Sale;
      try {
        assertScope();
        updated = await pos.client.reverseProductSale(
          originalSnapshot.saleId,
          {
            reversalKind: kind,
            reason: trimmedReason,
            ...(kind === 'PHYSICAL_RETURN' ? { returnedQuantity: parsedQty } : {}),
          },
          originalSnapshot,
        );
        assertScope();
      } catch (error) {
        if (error instanceof ApiError && error.code === 'POS_SALE_ALREADY_REVERSED') {
          // Verify authoritative already-reversed sale via GET; never claim this request caused it.
          try {
            assertScope();
            const historical = await pos.client.sale(originalSnapshot.saleId);
            assertScope();
            verifyReversalSaleIdentity(originalSnapshot, historical, true);
            await clearPendingReversal(saleScope, originalSnapshot.saleId).catch(() => {});
            assertScope();
            onPendingReversalChanged();
            cache.setQueryData([...pos.key, 'sale', historical.saleId], historical);
            void cache.invalidateQueries({ queryKey: pos.key });
            onReversed(historical, true);
            onClose();
            return;
          } catch {
            setStep('unresolved');
            setErrorMsg('Giao dịch đã được đảo trước đó nhưng chưa xác minh được bản ghi mới nhất. Hãy kiểm tra lại trạng thái giao dịch.');
            return;
          }
        }

        if (
          uncertainWrite(error)
          || (error instanceof ApiError && (error.code === 'POS_REVERIFY' || error.code === 'POS_INVALID_RESPONSE'))
        ) {
          setStep('unresolved');
          setErrorMsg('Chưa xác nhận được kết quả hoàn trả. Hồ sơ hoàn trả đã được lưu an toàn để kiểm tra lại — không tự gửi lại yêu cầu.');
          return;
        }

        // Definitive business rejection (e.g. account closed, invalid quantity, missing reason, forbidden).
        await clearPendingReversal(saleScope, originalSnapshot.saleId).catch(() => {});
        try {
          assertScope();
        } catch {
          return;
        }
        onPendingReversalChanged();
        setErrorMsg(posError(error));
        setStep('form');
        return;
      }

      try {
        await clearPendingReversal(saleScope, originalSnapshot.saleId);
      } catch {
        // Reversal confirmed on server even if local cleanup failed.
      }
      assertScope();
      onPendingReversalChanged();
      cache.setQueryData([...pos.key, 'sale', updated.saleId], updated);
      void cache.invalidateQueries({ queryKey: pos.key });
      onReversed(updated, false);
      onClose();
    } catch (error) {
      setErrorMsg(posError(error));
    } finally {
      setSubmitting(false);
      busyRef.current = false;
      releaseActiveSaleLock(reversalLockKey);
      releaseActiveSaleLock(terminalId);
    }
  }

  return (
    <PassengerSheet
      expanded
      visible
      contentKey={`${originalSnapshot.saleId}:${step}`}
      title="Hoàn trả giao dịch sản phẩm"
      onClose={() => { if (!submitting && !verifying) onClose(); }}>
      <View style={styles.content}>
        <View style={styles.summaryBox}>
          <Text style={styles.itemName}>{productLabel}</Text>
          <Text style={styles.meta}>
            Số lượng đã ghi nhận: {originalSnapshot.quantity}{unitLabel} · Tổng ghi nhận: {formatMoney(originalSnapshot.amount, originalSnapshot.currency)}
          </Text>
        </View>

        {hasOtherBlockingJournal && (
          <Notice tone="warning">
            Thiết bị hiện còn một hồ sơ hoàn trả khác đang chờ đối soát (hoặc thuộc phiên/nhân viên khác). Cần đối soát trước khi lập hoàn trả mới.
          </Notice>
        )}

        {errorMsg && <Notice tone="error">{errorMsg}</Notice>}
        {infoMsg && <Notice tone="info">{infoMsg}</Notice>}

        {step === 'unresolved' ? (
          <View style={styles.block}>
            <Notice tone="warning">
              Hồ sơ hoàn trả cho giao dịch này đang chờ xác minh ({reversalKindLabel(kind)}
              {kind === 'PHYSICAL_RETURN' && Number.isSafeInteger(parsedQty) ? ` · ${parsedQty}${unitLabel}` : ''}).
              Hệ thống không tự gửi lại yêu cầu hoàn trả để tránh xử lý trùng.
            </Notice>
            <View style={styles.confirmMeta}>
              <Text style={styles.metaLabel}>Lý do đã ghi nhận</Text>
              <Text style={styles.metaValue}>{trimmedReason}</Text>
            </View>
            <PassengerButton
              label="Kiểm tra trạng thái giao dịch gốc"
              loading={verifying}
              disabled={!pos.verified || verifying}
              onPress={() => { void verifyViaGet(); }}
            />
            <PassengerButton label="Đóng (giữ hồ sơ chờ)" variant="text" disabled={verifying} onPress={onClose} />
          </View>
        ) : step === 'confirm' ? (
          <View style={styles.block}>
            <Notice tone="warning">
              {kind === 'REFUND_ONLY'
                ? `Xác nhận hoàn toàn bộ khoản ghi nhận ${formatMoney(originalSnapshot.amount, originalSnapshot.currency)} vào hạn mức nội bộ và KHÔNG hoàn tồn kho.`
                : `Xác nhận hoàn toàn bộ khoản ghi nhận ${formatMoney(originalSnapshot.amount, originalSnapshot.currency)} vào hạn mức nội bộ và hoàn lại ${parsedQty}${unitLabel} hàng trả thực tế vào kho. Số lượng hàng trả chỉ dùng cho hoàn kho, không phải hoàn tiền một phần.`}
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
                  label={`Số lượng hàng trả thực tế (1 – ${originalSnapshot.quantity})`}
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
