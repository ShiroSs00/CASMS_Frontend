import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { spacing } from '@/constants/ocevie';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { ConfirmAction } from '@/features/passenger-actions/PassengerActionUI';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { ApiError } from '@/lib/api';

import { usePos } from './PosLayout';
import { cardReader, cardReadMessage, readNfcHardwareStatus, type NfcHardwareStatus } from './nfc-reader';
import { posTheme, type PosStatusTone } from './pos-theme';
import { Notice, PosStatusBadge, posError } from './pos-ui';

type Preview = { code: string; bookingPassengerId: string; passengerName: string };

const nfcHardwareMeta: Record<NfcHardwareStatus, { label: string; tone: PosStatusTone }> = {
  ready: { label: 'NFC sẵn sàng', tone: 'completed' },
  disabled: { label: 'NFC chưa bật', tone: 'waiting' },
  unsupported: { label: 'Thiết bị không hỗ trợ NFC', tone: 'error' },
  unavailable: { label: 'NFC chưa khả dụng', tone: 'neutral' },
};

export function PosCardAction({
  preview,
  onIdentified,
  onCompleted,
}: {
  preview?: Preview;
  onIdentified?: (result: { bookingPassengerId: string; passengerName: string }) => void;
  onCompleted?: () => void;
}) {
  const pos = usePos();
  const deviceTz = useDeviceTimeZone();
  const [nfcStatus, setNfcStatus] = useState<NfcHardwareStatus | null>(null);
  const [identifier, setIdentifier] = useState<string>();
  const [phase, setPhase] = useState<'idle' | 'reading' | 'confirming' | 'uncertain' | 'looking' | 'done'>('idle');
  const [message, setMessage] = useState<string>();
  const [resultInfo, setResultInfo] = useState<{ passengerName: string; confirmedAt?: string | null }>();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const generation = useRef(0);
  const lock = useRef(false);
  const mutating = useRef(false);
  const uncertain = useRef(false);

  const refreshNfcStatus = useCallback(async () => {
    const next = await readNfcHardwareStatus();
    setNfcStatus(next);
  }, []);

  const clearNative = useCallback(() => {
    void cardReader.cancel().catch(() => {});
    // Never release an active confirmation mutation lock or wipe uncertain reconciliation state on blur.
    if (mutating.current) return;
    generation.current += 1;
    if (!uncertain.current) {
      setIdentifier(undefined);
    }
    setConfirmOpen(false);
    setPhase(uncertain.current ? 'uncertain' : 'idle');
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshNfcStatus();
      return () => {
        clearNative();
      };
    }, [clearNative, refreshNfcStatus]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') clearNative();
      if (state === 'active') void refreshNfcStatus();
    });
    return () => subscription.remove();
  }, [clearNative, refreshNfcStatus]);

  useEffect(() => {
    return () => {
      void cardReader.cancel().catch(() => {});
    };
  }, []);

  async function read() {
    if (lock.current || uncertain.current) return;
    lock.current = true;
    const version = ++generation.current;
    setPhase('reading');
    setMessage(undefined);
    setIdentifier(undefined);
    setResultInfo(undefined);
    try {
      pos.assertReady();
      const uid = await cardReader.read();
      if (version !== generation.current) return;
      pos.assertReady();
      setNfcStatus('ready');
      if (preview) {
        setIdentifier(uid);
        setPhase('idle');
      } else {
        setPhase('looking');
        const result = await pos.client.lookupCard(uid);
        if (version !== generation.current) return;
        pos.assertReady();
        setResultInfo({ passengerName: result.passengerName, confirmedAt: result.confirmedAt });
        setPhase('done');
        onIdentified?.(result);
      }
    } catch (error) {
      if (version === generation.current) {
        setPhase('idle');
        setMessage(error instanceof ApiError ? posError(error) : cardReadMessage(error));
        void refreshNfcStatus();
      }
    } finally {
      lock.current = false;
    }
  }

  async function issue() {
    if (!preview || !identifier || lock.current || uncertain.current) return;
    lock.current = true;
    mutating.current = true;
    const version = ++generation.current;
    setPhase('confirming');
    setMessage(undefined);
    let sent = false;
    try {
      pos.assertReady();
      const latest = await pos.client.previewCard(preview.code);
      if (version !== generation.current) return;
      pos.assertReady();
      if (latest.bookingPassengerId !== preview.bookingPassengerId) {
        throw new ApiError(
          'Thông tin hành khách trên mã nhận thẻ đã thay đổi.',
          409,
          'POS_CARD_IDENTITY_CHANGED',
        );
      }
      // From this point the server may commit even if the connection is lost.
      sent = true;
      uncertain.current = true;
      const result = await pos.client.confirmCard(preview.code, identifier);
      if (version !== generation.current) return;
      pos.assertReady();
      if (result.bookingPassengerId !== preview.bookingPassengerId) {
        throw new ApiError(
          'Thẻ không khớp với hồ sơ hành khách đã xem trước.',
          409,
          'POS_CARD_IDENTITY_MISMATCH',
        );
      }
      uncertain.current = false;
      setIdentifier(undefined);
      setResultInfo({ passengerName: result.passengerName, confirmedAt: result.confirmedAt });
      setPhase('done');
      setConfirmOpen(false);
      onCompleted?.();
    } catch (error) {
      if (version !== generation.current) return;
      setPhase(sent ? 'uncertain' : 'idle');
      setConfirmOpen(false);
      setMessage(
        sent
          ? 'Chưa xác nhận được kết quả cấp thẻ. Không gửi lại yêu cầu cấp thẻ mới. Hãy đối soát bằng tra cứu thẻ hoặc liên hệ quản lý.'
          : posError(error),
      );
    } finally {
      mutating.current = false;
      lock.current = false;
    }
  }

  async function reconcile() {
    if (!identifier || !preview || lock.current) return;
    lock.current = true;
    const version = ++generation.current;
    setPhase('looking');
    try {
      pos.assertReady();
      const result = await pos.client.lookupCard(identifier);
      if (version !== generation.current) return;
      pos.assertReady();
      if (result.bookingPassengerId !== preview.bookingPassengerId) {
        throw new ApiError(
          'Thẻ không khớp với hồ sơ hành khách đã xem trước.',
          409,
          'POS_CARD_IDENTITY_MISMATCH',
        );
      }
      uncertain.current = false;
      setResultInfo({ passengerName: result.passengerName, confirmedAt: result.confirmedAt });
      setPhase('done');
      setIdentifier(undefined);
      setMessage(undefined);
      onCompleted?.();
    } catch {
      if (version === generation.current) {
        setPhase('uncertain');
        setMessage('Chưa đối soát được thẻ cho hồ sơ này. Liên hệ quản lý; không gửi lại lệnh cấp thẻ.');
      }
    } finally {
      lock.current = false;
    }
  }

  const hwBadge = nfcStatus ? nfcHardwareMeta[nfcStatus] : null;
  const isIssueMode = !!preview;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <View style={styles.iconBox}>
            <MaterialIcon name="assignment_ind" size={20} color={posTheme.brand.teal} />
          </View>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>
              {isIssueMode ? 'Gắn thẻ NFC cho hành khách' : 'Tra cứu thẻ NFC hành khách'}
            </Text>
            <Text style={styles.subtitle}>
              {isIssueMode
                ? 'Bước 2: Đọc thẻ vật lý và xác nhận cấp thẻ'
                : 'Đọc thẻ vật lý để xác minh hành khách trong chuyến'}
            </Text>
          </View>
        </View>
        {hwBadge && <PosStatusBadge label={hwBadge.label} tone={hwBadge.tone} />}
      </View>

      {isIssueMode && (
        <View style={styles.passengerBox}>
          <Text style={styles.passengerLabel}>Hành khách đã xác minh qua mã QR</Text>
          <Text style={styles.passengerName}>{preview.passengerName}</Text>
        </View>
      )}

      {!!message && <Notice tone={phase === 'uncertain' ? 'error' : 'warning'}>{message}</Notice>}

      {phase === 'done' && resultInfo ? (
        <View style={styles.doneBox}>
          <PosStatusBadge
            label={isIssueMode ? 'Đã cấp thẻ thành công' : 'Đã xác minh thẻ trong chuyến'}
            tone="completed"
          />
          <Text style={styles.resultName}>{resultInfo.passengerName}</Text>
          {!!resultInfo.confirmedAt && (
            <Text style={styles.resultMeta}>
              Xác nhận lúc {formatDeviceDateTime(resultInfo.confirmedAt, deviceTz)}
            </Text>
          )}
          {!isIssueMode && (
            <PassengerButton
              label="Đọc thẻ khác"
              variant="secondary"
              disabled={!pos.verified}
              onPress={() => { void read(); }}
            />
          )}
        </View>
      ) : phase === 'uncertain' ? (
        <View style={styles.actionStack}>
          <Notice tone="warning">
            Trạng thái cấp thẻ chưa được xác nhận do gián đoạn kết nối. Không dùng thẻ khác hoặc gửi lại cấp thẻ trước khi đối soát.
          </Notice>
          {identifier && (
            <PassengerButton
              label="Đối soát bằng tra cứu thẻ"
              disabled={!pos.verified}
              onPress={() => { void reconcile(); }}
            />
          )}
        </View>
      ) : (
        <View style={styles.actionStack}>
          <Text style={styles.guidance}>
            {phase === 'reading'
              ? 'Đưa thẻ NFC vật lý lại sát mặt lưng thiết bị và giữ yên…'
              : phase === 'looking'
                ? 'Đang xác minh thông tin thẻ với hệ thống…'
                : identifier
                  ? 'Đã đọc thẻ NFC thành công. Đối chiếu đúng hành khách rồi xác nhận cấp thẻ.'
                  : isIssueMode
                    ? 'Mã nhận thẻ đã hợp lệ (thẻ chưa được cấp). Nhấn nút bên dưới để đọc thẻ NFC vật lý.'
                    : 'Đọc thẻ vật lý để xác minh hành khách trong chuyến hiện tại. Kết quả tra cứu không tự ghi nhận giao dịch.'}
          </Text>

          {identifier && isIssueMode && (
            <View style={styles.readOkRow}>
              <MaterialIcon name="check_circle" size={18} color={posTheme.status.completed.foreground} />
              <Text style={styles.readOkText}>Đã nhận diện thẻ NFC hợp lệ</Text>
            </View>
          )}

          {identifier && isIssueMode && (
            <PassengerButton
              label="Xác nhận cấp thẻ cho hành khách"
              disabled={!pos.verified || phase === 'confirming'}
              loading={phase === 'confirming'}
              onPress={() => setConfirmOpen(true)}
            />
          )}

          <PassengerButton
            label={
              isIssueMode
                ? identifier
                  ? 'Đọc lại thẻ NFC khác'
                  : 'Đọc thẻ NFC'
                : 'Đọc thẻ và tra cứu'
            }
            variant={identifier ? 'secondary' : 'filled'}
            loading={phase === 'reading' || phase === 'looking'}
            disabled={!pos.verified || phase === 'confirming'}
            onPress={() => { void read(); }}
          />

          {phase === 'reading' && (
            <PassengerButton label="Hủy đọc thẻ" variant="text" onPress={clearNative} />
          )}
        </View>
      )}

      <ConfirmAction
        visible={confirmOpen}
        title="Xác nhận cấp thẻ hành khách"
        description={`Gắn thẻ NFC vừa đọc cho hành khách ${preview?.passengerName ?? ''}. Chỉ tiếp tục sau khi đã đối chiếu đúng người nhận tại quầy.`}
        pending={phase === 'confirming'}
        error={null}
        disabled={!pos.verified || !identifier || phase === 'uncertain'}
        onClose={() => { if (phase !== 'confirming') setConfirmOpen(false); }}
        onConfirm={() => { void issue(); }}
      />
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
    gap: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1, minWidth: 200 },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: posTheme.brand.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerCopy: { flex: 1, gap: 2 },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: posTheme.text.primary },
  subtitle: { fontSize: 13, lineHeight: 18, color: posTheme.text.secondary },
  passengerBox: {
    backgroundColor: posTheme.surface.cardMuted,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: 4,
  },
  passengerLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: posTheme.text.muted },
  passengerName: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: posTheme.text.primary },
  doneBox: {
    backgroundColor: posTheme.status.completed.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: posTheme.status.completed.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  resultName: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: posTheme.text.primary },
  resultMeta: { fontSize: 13, lineHeight: 18, color: posTheme.text.secondary },
  actionStack: { gap: spacing.sm },
  guidance: { fontSize: 14, lineHeight: 20, color: posTheme.text.secondary },
  readOkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: posTheme.status.completed.background,
  },
  readOkText: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: posTheme.status.completed.foreground },
});
