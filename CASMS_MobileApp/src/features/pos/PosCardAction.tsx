import { uuid as nativeUuid } from 'expo';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { VerifiedSuccessBadge } from '@/components/passenger/VerifiedSuccessBadge';
import { spacing } from '@/constants/ocevie';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { ConfirmAction } from '@/features/passenger-actions/PassengerActionUI';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { ApiError } from '@/lib/api';
import { hapticRecognition, hapticSuccess } from '@/lib/haptics';

import { usePos } from './PosLayout';
import { cardReader, cardReadMessage, readNfcHardwareStatus, type NfcHardwareStatus } from './nfc-reader';
import {
  acquireCardOperationLock,
  buildCardRecoveryScope,
  clearPendingCardIssue,
  releaseCardOperationLock,
  savePendingCardIssue,
  type PendingCardIssue,
} from './pos-card-storage';
import { posTheme, type PosStatusTone } from './pos-theme';
import { Notice, PosStatusBadge, posError } from './pos-ui';

type Preview = { code: string; bookingPassengerId: string; passengerName: string };

let nextReaderOwnerId = 0;

function createReaderOwnerToken(): string {
  nextReaderOwnerId += 1;
  return `pos-card-${nextReaderOwnerId}`;
}

const nfcHardwareMeta: Record<NfcHardwareStatus, { label: string; tone: PosStatusTone }> = {
  ready: { label: 'NFC sẵn sàng', tone: 'completed' },
  disabled: { label: 'NFC chưa bật', tone: 'waiting' },
  unsupported: { label: 'Thiết bị không hỗ trợ NFC', tone: 'error' },
  unavailable: { label: 'NFC chưa khả dụng', tone: 'neutral' },
};

export function PosCardAction({
  preview,
  recovered,
  onIdentified,
  onCompleted,
  onJournalUpdated,
}: {
  preview?: Preview;
  recovered?: PendingCardIssue;
  onIdentified?: (result: { bookingPassengerId: string; passengerName: string }) => void;
  onCompleted?: () => void;
  onJournalUpdated?: () => void;
}) {
  const pos = usePos();
  const deviceTz = useDeviceTimeZone();

  const recoveryScope = useMemo(
    () =>
      buildCardRecoveryScope({
        owner: pos.owner,
        shipId: pos.scope.terminal.shipId,
        terminalId: pos.scope.terminal.terminalId,
        areaId: pos.scope.terminal.areaId,
        cruiseId: pos.scope.cruiseId,
      }),
    [pos.owner, pos.scope.cruiseId, pos.scope.terminal.areaId, pos.scope.terminal.shipId, pos.scope.terminal.terminalId],
  );

  const [nfcStatus, setNfcStatus] = useState<NfcHardwareStatus | null>(null);
  const [identifier, setIdentifier] = useState<string | undefined>(() => recovered?.cardIdentifier);
  const [pendingEntry, setPendingEntry] = useState<PendingCardIssue | undefined>(() => recovered);
  const [phase, setPhase] = useState<'idle' | 'reading' | 'confirming' | 'uncertain' | 'looking' | 'done'>(() =>
    recovered ? 'uncertain' : 'idle',
  );
  const [message, setMessage] = useState<string | undefined>(() =>
    recovered
      ? 'Có lệnh cấp thẻ chưa xác nhận kết quả trước đó. Đối soát bằng tra cứu thẻ trước khi cấp thẻ mới.'
      : undefined,
  );
  const [resultInfo, setResultInfo] = useState<{ passengerName: string; confirmedAt?: string | null }>();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const readerOwnerRef = useRef<string | null>(null);
  if (readerOwnerRef.current === null) {
    readerOwnerRef.current = createReaderOwnerToken();
  }

  const generation = useRef(0);
  const localBusy = useRef(false);
  const mutating = useRef(false);
  const uncertain = useRef(Boolean(recovered));
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Block hardware back navigation while confirming or reconciling an uncertain card issuance.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      return mutating.current || uncertain.current;
    });
    return () => sub.remove();
  }, []);

  const refreshNfcStatus = useCallback(async () => {
    const next = await readNfcHardwareStatus();
    if (mountedRef.current) setNfcStatus(next);
  }, []);

  const clearNative = useCallback(() => {
    const owner = readerOwnerRef.current ?? undefined;
    void cardReader.cancel(owner).catch(() => {});
    // Never release an active mutation lock or wipe uncertain reconciliation state on blur/background.
    if (mutating.current || uncertain.current) return;
    generation.current += 1;
    setIdentifier(undefined);
    setConfirmOpen(false);
    setPhase('idle');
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
    const owner = readerOwnerRef.current ?? undefined;
    return () => {
      void cardReader.cancel(owner).catch(() => {});
    };
  }, []);

  const isIssueMode = Boolean(preview || pendingEntry);
  const expectedBookingPassengerId = pendingEntry?.expectedBookingPassengerId ?? preview?.bookingPassengerId;
  const passengerHeading =
    preview?.passengerName ??
    (expectedBookingPassengerId
      ? `Hồ sơ khách #${expectedBookingPassengerId.slice(-6).toUpperCase()}`
      : 'Hành khách');

  async function read() {
    if (localBusy.current || uncertain.current || pendingEntry) return;
    localBusy.current = true;
    const version = ++generation.current;
    const owner = readerOwnerRef.current ?? undefined;
    setPhase('reading');
    setMessage(undefined);
    setIdentifier(undefined);
    setResultInfo(undefined);
    try {
      pos.assertReady();
      const uid = await cardReader.read(owner);
      if (!mountedRef.current || version !== generation.current) return;
      pos.assertReady();
      hapticRecognition();
      setNfcStatus('ready');
      if (preview) {
        setIdentifier(uid);
        setPhase('idle');
      } else {
        setPhase('looking');
        const result = await pos.client.lookupCard(uid);
        if (!mountedRef.current || version !== generation.current) return;
        pos.assertReady();
        setResultInfo({ passengerName: result.passengerName, confirmedAt: result.confirmedAt });
        setPhase('done');
        onIdentified?.(result);
      }
    } catch (error) {
      if (mountedRef.current && version === generation.current) {
        setPhase('idle');
        setMessage(error instanceof ApiError ? posError(error) : cardReadMessage(error));
        void refreshNfcStatus();
      }
    } finally {
      localBusy.current = false;
    }
  }

  async function issue() {
    if (!preview || !identifier || localBusy.current || uncertain.current || pendingEntry) return;
    const operationId = nativeUuid.v4();
    if (!acquireCardOperationLock(operationId)) return;

    localBusy.current = true;
    mutating.current = true;
    const version = ++generation.current;
    setPhase('confirming');
    setMessage(undefined);
    let sent = false;
    let cleared = false;
    let persisted: PendingCardIssue | null = null;
    try {
      pos.assertReady();
      const latest = await pos.client.previewCard(preview.code);
      if (version !== generation.current) return;
      pos.assertReady();
      if (latest.bookingPassengerId.toLowerCase() !== preview.bookingPassengerId.toLowerCase()) {
        throw new ApiError(
          'Thông tin hành khách trên mã nhận thẻ đã thay đổi.',
          409,
          'POS_CARD_IDENTITY_CHANGED',
        );
      }

      // Persist durable v2 journal BEFORE sending confirmCard. If persistence fails, abort cleanly.
      persisted = await savePendingCardIssue(recoveryScope, {
        operationId,
        expectedBookingPassengerId: preview.bookingPassengerId,
        cardIdentifier: identifier,
        createdAt: Date.now(),
      });
      if (mountedRef.current) {
        setPendingEntry(persisted);
      }
      onJournalUpdated?.();

      // Re-validate active POS session right before sending the single confirm mutation.
      pos.assertReady();
      sent = true;
      uncertain.current = true;
      const result = await pos.client.confirmCard(preview.code, identifier);
      pos.assertReady();
      if (result.bookingPassengerId.toLowerCase() !== preview.bookingPassengerId.toLowerCase()) {
        throw new ApiError(
          'Thẻ không khớp với hồ sơ hành khách đã xem trước.',
          409,
          'POS_CARD_IDENTITY_MISMATCH',
        );
      }
      await clearPendingCardIssue(recoveryScope, operationId);
      cleared = true;
      pos.assertReady();
      if (mountedRef.current) {
        hapticSuccess();
      }
      uncertain.current = false;
      onJournalUpdated?.();
      if (mountedRef.current) {
        setPendingEntry(undefined);
        setIdentifier(undefined);
        setResultInfo({ passengerName: result.passengerName, confirmedAt: result.confirmedAt });
        setPhase('done');
        setConfirmOpen(false);
      }
      onCompleted?.();
    } catch (error) {
      if (cleared) return;
      if (mountedRef.current) {
        setPhase(sent ? 'uncertain' : 'idle');
        setConfirmOpen(false);
        setMessage(
          sent
            ? 'Chưa xác nhận được kết quả cấp thẻ. Không gửi lại yêu cầu cấp thẻ mới. Hãy đối soát bằng tra cứu thẻ hoặc liên hệ quản lý.'
            : posError(error),
        );
      }
    } finally {
      mutating.current = false;
      localBusy.current = false;
      releaseCardOperationLock(operationId);
    }
  }

  async function reconcile() {
    const activePending = pendingEntry;
    const targetCardId = activePending?.cardIdentifier ?? identifier;
    if (!activePending || !targetCardId || localBusy.current) return;

    const reconcileOpId = `reconcile:${activePending.operationId}`;
    if (!acquireCardOperationLock(reconcileOpId)) return;

    localBusy.current = true;
    mutating.current = true;
    setPhase('looking');
    let cleared = false;
    try {
      pos.assertReady();
      const result = await pos.client.lookupCard(targetCardId);
      pos.assertReady();
      if (
        result.bookingPassengerId.toLowerCase() !==
        activePending.expectedBookingPassengerId.toLowerCase()
      ) {
        throw new ApiError(
          'Thẻ không khớp với hồ sơ hành khách đã xem trước.',
          409,
          'POS_CARD_IDENTITY_MISMATCH',
        );
      }
      await clearPendingCardIssue(recoveryScope, activePending.operationId);
      cleared = true;
      pos.assertReady();
      uncertain.current = false;
      onJournalUpdated?.();
      if (mountedRef.current) {
        setPendingEntry(undefined);
        setIdentifier(undefined);
        setResultInfo({ passengerName: result.passengerName, confirmedAt: result.confirmedAt });
        setPhase('done');
        setMessage(undefined);
      }
      onCompleted?.();
    } catch {
      if (cleared) return;
      if (mountedRef.current) {
        setPhase('uncertain');
        setMessage(
          'Chưa đối soát được thẻ khớp với hồ sơ này. Không xóa hồ sơ chờ và không gửi lại lệnh cấp thẻ; hãy thử đối soát lại hoặc liên hệ quản lý.',
        );
      }
    } finally {
      mutating.current = false;
      localBusy.current = false;
      releaseCardOperationLock(reconcileOpId);
    }
  }

  const hwBadge = nfcStatus ? nfcHardwareMeta[nfcStatus] : null;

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
              {pendingEntry
                ? 'Đang chờ đối soát kết quả cấp thẻ đã gửi'
                : isIssueMode
                  ? 'Bước 2: Đọc thẻ vật lý và xác nhận cấp thẻ'
                  : 'Đọc thẻ vật lý để xác minh hành khách trong chuyến'}
            </Text>
          </View>
        </View>
        {hwBadge && <PosStatusBadge label={hwBadge.label} tone={hwBadge.tone} />}
      </View>

      {isIssueMode && (
        <View style={styles.passengerBox}>
          <Text style={styles.passengerLabel}>
            {pendingEntry ? 'Hồ sơ hành khách cần đối soát' : 'Hành khách đã xác minh qua mã QR'}
          </Text>
          <Text style={styles.passengerName}>{passengerHeading}</Text>
        </View>
      )}

      {!!message && <Notice tone={phase === 'uncertain' || pendingEntry ? 'error' : 'warning'}>{message}</Notice>}

      {phase === 'done' && resultInfo ? (
        <View style={styles.doneBox}>
          <View style={styles.doneHeaderRow}>
            <VerifiedSuccessBadge size={24} animate />
            <PosStatusBadge
              label={isIssueMode ? 'Đã cấp thẻ thành công' : 'Đã xác minh thẻ trong chuyến'}
              tone="completed"
            />
          </View>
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
      ) : phase === 'uncertain' || (pendingEntry && phase === 'looking') ? (
        <View style={styles.actionStack}>
          <Notice tone="warning">
            Trạng thái cấp thẻ chưa được xác nhận. Không dùng thẻ khác hoặc gửi lại cấp thẻ trước khi đối soát thành công.
          </Notice>
          <PassengerButton
            label="Đối soát bằng tra cứu thẻ"
            loading={phase === 'looking'}
            disabled={!pos.verified || phase === 'looking'}
            onPress={() => { void reconcile(); }}
          />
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
        description={`Gắn thẻ NFC vừa đọc cho ${passengerHeading}. Chỉ tiếp tục sau khi đã đối chiếu đúng người nhận tại quầy.`}
        pending={phase === 'confirming'}
        error={null}
        disabled={!pos.verified || !identifier || phase === 'uncertain' || Boolean(pendingEntry)}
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
  doneHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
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
