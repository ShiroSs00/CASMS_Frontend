import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { spacing } from '@/constants/ocevie';
import { cardPreview, claimCode } from '@/features/passenger-actions/card-contracts';
import { Loading } from '@/features/passenger-actions/PassengerActionUI';
import { usePosNavigation } from '@/hooks/use-pos-navigation';

import { usePos } from './PosLayout';
import { PosCardAction } from './PosCardAction';
import { derivePosSessionHealth, PosSessionStatus } from './PosSessionStatus';
import {
  buildCardRecoveryScope,
  isCardOperationLocked,
  readPendingCardIssue,
  useCardOperationLocked,
} from './pos-card-storage';
import { posTheme } from './pos-theme';
import { Notice, PosEmptyState, PosHeader, PosPage, PosStatusBadge, posError } from './pos-ui';

export function PosScanner() {
  const pos = usePos();
  const nav = usePosNavigation(pos.scopeKey);
  const queryClient = useQueryClient();
  const canIssue = pos.capabilities.canIssuePassengerCard;
  const canLookup = pos.capabilities.canLookupPassengerCard;
  const canUse = canIssue || canLookup;
  const [mode, setMode] = useState<'issue' | 'lookup'>(canIssue ? 'issue' : 'lookup');
  const operationLocked = useCardOperationLocked();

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

  const journalKey = useMemo(
    () => [
      'pos-card-journal',
      recoveryScope.backend,
      recoveryScope.owner,
      recoveryScope.shipId,
      recoveryScope.terminalId,
      recoveryScope.areaId,
      recoveryScope.cruiseId,
    ] as const,
    [recoveryScope],
  );

  const journalQuery = useQuery({
    queryKey: journalKey,
    queryFn: () => readPendingCardIssue(recoveryScope),
    enabled: canIssue,
    retry: false,
    staleTime: 0,
  });

  const refreshJournal = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: journalKey });
  }, [journalKey, queryClient]);

  const journal = journalQuery.data;
  const hasBlockingJournal =
    canIssue &&
    (journalQuery.isPending ||
      journalQuery.isError ||
      !journal ||
      journal.kind !== 'empty');

  const ownPendingIssue = journal?.kind === 'own' ? journal.entry : null;
  const modeSwitchDisabled = operationLocked || ownPendingIssue !== null;
  const effectiveMode =
    modeSwitchDisabled && canIssue
      ? 'issue'
      : mode === 'issue' && canIssue
        ? 'issue'
        : canLookup
          ? 'lookup'
          : 'issue';

  const health = derivePosSessionHealth({
    verified: pos.verified,
    isFetching: pos.isVerifying,
    sessionError: pos.sessionError,
    expiresAt: pos.expiresAt,
  });

  return (
    <PosPage title="Quét mã & đọc thẻ" wide>
      <PosHeader
        eyebrow="XÁC MINH HÀNH KHÁCH"
        title={effectiveMode === 'issue' ? 'Cấp thẻ hành khách' : 'Tra cứu thẻ hành khách'}
        subtitle={
          effectiveMode === 'issue'
            ? 'Quét mã QR nhận thẻ do hành khách xuất trình, sau đó đọc thẻ NFC vật lý.'
            : 'Đọc thẻ NFC vật lý để xác minh hành khách trong chuyến hiện tại.'
        }
        right={<PosSessionStatus health={health} compact onDark />}
      />

      {!!pos.sessionError && (
        <Notice tone="error" retry={() => { void pos.refreshSession(); }}>
          {posError(pos.sessionError)}
        </Notice>
      )}

      {!canUse ? (
        <PosEmptyState
          icon="lock"
          title="Chưa được cấp quyền nghiệp vụ thẻ"
          description="Tài khoản hiện tại chưa có quyền cấp thẻ hoặc tra cứu thẻ hành khách tại quầy."
          actionLabel="Quay lại tổng quan"
          onAction={() => { nav.goBack('/staff-pos'); }}
        />
      ) : (
        <>
          {canIssue && canLookup && (
            <View style={styles.modeBar} accessibilityRole="tablist">
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: effectiveMode === 'issue', disabled: modeSwitchDisabled }}
                disabled={modeSwitchDisabled}
                onPress={() => {
                  if (!isCardOperationLocked()) setMode('issue');
                }}
                style={[
                  styles.modeTab,
                  effectiveMode === 'issue' && styles.modeTabActive,
                  modeSwitchDisabled && effectiveMode !== 'issue' && styles.modeTabDisabled,
                ]}>
                <MaterialIcon
                  name="qr_code_2"
                  size={18}
                  color={effectiveMode === 'issue' ? posTheme.brand.tealDark : posTheme.text.secondary}
                />
                <Text style={[styles.modeText, effectiveMode === 'issue' && styles.modeTextActive]}>
                  Cấp thẻ hành khách
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: effectiveMode === 'lookup', disabled: modeSwitchDisabled }}
                disabled={modeSwitchDisabled}
                onPress={() => {
                  if (!isCardOperationLocked()) setMode('lookup');
                }}
                style={[
                  styles.modeTab,
                  effectiveMode === 'lookup' && styles.modeTabActive,
                  modeSwitchDisabled && effectiveMode !== 'lookup' && styles.modeTabDisabled,
                ]}>
                <MaterialIcon
                  name="assignment_ind"
                  size={18}
                  color={effectiveMode === 'lookup' ? posTheme.brand.tealDark : posTheme.text.secondary}
                />
                <Text style={[styles.modeText, effectiveMode === 'lookup' && styles.modeTextActive]}>
                  Tra cứu thẻ NFC
                </Text>
              </Pressable>
            </View>
          )}

          {effectiveMode === 'issue' ? (
            journalQuery.isPending ? (
              <View style={styles.stepBanner}>
                <Loading text="Đang kiểm tra hồ sơ cấp thẻ chờ trên thiết bị…" />
              </View>
            ) : journalQuery.isError || !journal || journal.kind === 'unavailable' ? (
              <PosEmptyState
                icon="error"
                title="Không đọc được hồ sơ cấp thẻ trên thiết bị"
                description="Tạm khóa cấp thẻ mới để tránh bỏ sót lệnh đang chờ đối soát. Thử kiểm tra lại bộ nhớ thiết bị."
                actionLabel="Kiểm tra lại"
                onAction={() => { void journalQuery.refetch(); }}
                secondaryLabel="Quay lại"
                onSecondary={() => { nav.goBack('/staff-pos'); }}
              />
            ) : journal.kind === 'corrupted' ? (
              <PosEmptyState
                icon="error"
                title="Hồ sơ cấp thẻ chờ bị lỗi dữ liệu"
                description="Không thể xác minh trạng thái cấp thẻ trước đó trên thiết bị này. Vui lòng liên hệ quản lý để đối soát trước khi cấp thẻ mới."
                actionLabel="Kiểm tra lại"
                onAction={() => { void journalQuery.refetch(); }}
              />
            ) : journal.kind === 'blocked' ? (
              <PosEmptyState
                icon="lock"
                title="Còn hồ sơ cấp thẻ chưa đối soát"
                description={
                  journal.reason === 'legacy-v1'
                    ? 'Thiết bị còn hồ sơ cấp thẻ từ phiên bản trước chưa thể xác minh môi trường. Vui lòng liên hệ quản lý để đối soát trước khi cấp thẻ mới.'
                    : 'Thiết bị còn lệnh cấp thẻ chưa đối soát thuộc phiên, nhân viên hoặc phạm vi khác. Đăng nhập đúng phạm vi để đối soát hoặc liên hệ quản lý.'
                }
                actionLabel="Kiểm tra lại"
                onAction={() => { void journalQuery.refetch(); }}
              />
            ) : ownPendingIssue ? (
              <PosCardAction
                key={`recover:${ownPendingIssue.operationId}`}
                recovered={ownPendingIssue}
                onJournalUpdated={refreshJournal}
                onCompleted={refreshJournal}
              />
            ) : !hasBlockingJournal ? (
              <ScannerCamera
                key={`issue:${pos.scopeKey}`}
                enabled={pos.verified}
                operationLocked={operationLocked}
                onJournalUpdated={refreshJournal}
                onBack={() => {
                  if (!isCardOperationLocked()) nav.goBack('/staff-pos');
                }}
                preview={code => {
                  pos.assertReady();
                  return pos.client.previewCard(code);
                }}
              />
            ) : null
          ) : pos.verified ? (
            <PosCardAction key={`lookup:${pos.scopeKey}`} />
          ) : (
            <Notice tone="warning">Cần xác minh phiên làm việc trước khi đọc thẻ NFC.</Notice>
          )}
        </>
      )}
    </PosPage>
  );
}

function ScannerCamera({
  enabled,
  operationLocked,
  onJournalUpdated,
  onBack,
  preview,
}: {
  enabled: boolean;
  operationLocked: boolean;
  onJournalUpdated: () => void;
  onBack: () => void;
  preview: (code: string) => Promise<unknown>;
}) {
  const [permission, requestPermission, getPermission] = useCameraPermissions({ get: false });
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [requested, setRequested] = useState(false);
  const [torch, setTorch] = useState(false);
  const [failure, setFailure] = useState<'permission' | 'camera'>();
  const [result, setResult] = useState<'pending' | 'verified' | 'invalid' | 'error'>();
  const [claim, setClaim] = useState<{ code: string; bookingPassengerId: string; passengerName: string }>();
  const [error, setError] = useState<unknown>();

  const generation = useRef(0);
  const locked = useRef(false);
  const inFlightPreviewVersion = useRef<number | null>(null);

  const refreshPermission = useCallback(async () => {
    try {
      await getPermission();
      setFailure(current => (current === 'permission' ? undefined : current));
    } catch {
      setFailure('permission');
    }
  }, [getPermission]);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void refreshPermission();
      return () => {
        setTorch(false);
        setFocused(false);
        if (isCardOperationLocked()) return;
        generation.current += 1;
        locked.current = false;
        setResult(undefined);
        setClaim(undefined);
        setError(undefined);
      };
    }, [refreshPermission]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      setTorch(false);
      setActive(state === 'active');
      if (state === 'active' && focused) void refreshPermission();
      if (isCardOperationLocked()) return;
      generation.current += 1;
      locked.current = false;
      setResult(undefined);
      setClaim(undefined);
      setError(undefined);
    });
    return () => subscription.remove();
  }, [focused, refreshPermission]);

  function reset() {
    if (isCardOperationLocked()) return;
    generation.current += 1;
    locked.current = false;
    setClaim(undefined);
    setError(undefined);
    setFailure(undefined);
    setResult(undefined);
  }

  if (!enabled) {
    return <Notice tone="neutral">Camera tạm dừng trong khi xác minh phiên làm việc.</Notice>;
  }
  if (failure === 'permission') {
    return (
      <PosEmptyState
        icon="error"
        title="Không kiểm tra được quyền camera"
        description="Vui lòng thử kiểm tra lại quyền truy cập camera của ứng dụng."
        actionLabel="Thử lại"
        onAction={() => { void refreshPermission(); }}
      />
    );
  }
  if (!permission) {
    return <Notice>Đang kiểm tra quyền camera…</Notice>;
  }
  if (!permission.granted) {
    return (
      <PosEmptyState
        icon="qr_code_2"
        title="Cần quyền truy cập camera"
        description={
          permission.canAskAgain
            ? 'Cho phép sử dụng camera để quét mã QR nhận thẻ tại quầy.'
            : 'Quyền camera đã bị từ chối. Mở Cài đặt thiết bị để cấp quyền cho OceVie.'
        }
        actionLabel={permission.canAskAgain ? 'Cho phép camera' : Platform.OS !== 'web' ? 'Mở Cài đặt' : undefined}
        onAction={() => {
          if (permission.canAskAgain) {
            setRequested(true);
            void requestPermission()
              .then(() => setFailure(undefined))
              .catch(() => setFailure('permission'))
              .finally(() => setRequested(false));
          } else if (Platform.OS !== 'web') {
            void Linking.openSettings().catch(() => setFailure('permission'));
          }
        }}
        secondaryLabel="Quay lại"
        onSecondary={onBack}
      />
    );
  }
  if (requested) {
    return <Notice>Đang xin quyền truy cập camera…</Notice>;
  }
  if (failure === 'camera') {
    return (
      <PosEmptyState
        icon="error"
        title="Camera hiện không khả dụng"
        description="Không thể khởi tạo camera trên thiết bị. Kiểm tra lại quyền và thử lại."
        actionLabel="Thử mở lại camera"
        onAction={reset}
        secondaryLabel="Quay lại"
        onSecondary={onBack}
      />
    );
  }

  if (result) {
    return (
      <View style={styles.resultSection}>
        <View style={styles.stepBanner}>
          <PosStatusBadge
            label={
              result === 'pending'
                ? 'Đang xác minh mã QR…'
                : result === 'verified'
                  ? 'Bước 1 hoàn tất · Đã xác minh mã QR'
                  : 'Không xác minh được mã QR'
            }
            tone={result === 'verified' ? 'completed' : result === 'pending' ? 'active' : 'error'}
          />
          {result === 'invalid' && (
            <Text style={styles.resultNote}>
              Mã vừa quét không phải mã nhận thẻ hợp lệ. Vui lòng yêu cầu hành khách mở đúng mã nhận thẻ.
            </Text>
          )}
          {result === 'error' && <Notice tone="error">{posError(error)}</Notice>}
          {result === 'verified' && (
            <Text style={styles.resultNote}>
              Mã nhận thẻ đã được xác minh hợp lệ. Thẻ vật lý chưa được cấp cho đến khi đọc thẻ NFC và xác nhận bên dưới.
            </Text>
          )}
        </View>

        {result === 'verified' && claim && (
          <PosCardAction preview={claim} onJournalUpdated={onJournalUpdated} />
        )}

        <PassengerButton
          label={result === 'pending' ? 'Hủy xác minh' : 'Quét mã nhận thẻ khác'}
          variant="secondary"
          disabled={operationLocked}
          onPress={reset}
        />
      </View>
    );
  }

  return (
    <View style={styles.cameraSection}>
      <View style={styles.previewWrap}>
        {focused && active && (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onMountError={() => setFailure('camera')}
            onBarcodeScanned={async ({ data }) => {
              if (
                locked.current ||
                inFlightPreviewVersion.current !== null ||
                isCardOperationLocked() ||
                !enabled ||
                !focused ||
                !active
              ) {
                return;
              }
              locked.current = true;
              const parsed = claimCode.safeParse(data);
              if (!parsed.success) {
                setResult('invalid');
                return;
              }
              const version = ++generation.current;
              inFlightPreviewVersion.current = version;
              setResult('pending');
              try {
                const value = cardPreview.parse(await preview(parsed.data));
                if (version !== generation.current) return;
                setClaim({ ...value, code: parsed.data });
                setResult('verified');
              } catch (err) {
                if (version !== generation.current) return;
                setError(err);
                setResult('error');
              } finally {
                if (inFlightPreviewVersion.current === version) {
                  inFlightPreviewVersion.current = null;
                }
              }
            }}
          />
        )}
        <View pointerEvents="none" accessible={false} style={styles.finderOverlay}>
          <View style={styles.finderFrame} />
          <View style={styles.finderHintPill}>
            <Text style={styles.finderHintText}>Đưa mã QR nhận thẻ vào giữa khung</Text>
          </View>
        </View>
      </View>

      <View style={styles.cameraControls}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={torch ? 'Tắt đèn flash' : 'Bật đèn flash'}
          accessibilityState={{ selected: torch }}
          onPress={() => setTorch(v => !v)}
          style={({ pressed }) => [
            styles.controlBtn,
            torch && styles.controlBtnActive,
            pressed && { opacity: 0.78 },
          ]}>
          <MaterialIcon
            name={torch ? 'visibility_off' : 'visibility'}
            size={18}
            color={torch ? posTheme.brand.tealDark : posTheme.text.primary}
          />
          <Text style={[styles.controlBtnText, torch && styles.controlBtnTextActive]}>
            {torch ? 'Tắt đèn' : 'Bật đèn'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          onPress={onBack}
          style={({ pressed }) => [styles.controlBtn, pressed && { opacity: 0.78 }]}>
          <MaterialIcon name="arrow_back" size={18} color={posTheme.text.primary} />
          <Text style={styles.controlBtnText}>Quay lại</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  modeBar: {
    flexDirection: 'row',
    backgroundColor: posTheme.surface.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: 4,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  modeTabActive: {
    backgroundColor: posTheme.brand.tealSoft,
  },
  modeTabDisabled: {
    opacity: 0.45,
  },
  modeText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: posTheme.text.secondary },
  modeTextActive: { color: posTheme.brand.tealDark, fontWeight: '700' },
  cameraSection: { gap: spacing.md },
  previewWrap: {
    aspectRatio: 1,
    maxHeight: 420,
    width: '100%',
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: posTheme.brand.midnight,
    borderRadius: posTheme.metrics.cardRadius,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: posTheme.surface.headerBorder,
  },
  finderOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  finderFrame: {
    width: '66%',
    aspectRatio: 1,
    borderWidth: 2.5,
    borderColor: posTheme.brand.gold,
    borderRadius: 20,
  },
  finderHintPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(6, 26, 43, 0.82)',
  },
  finderHintText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: posTheme.text.onDark,
  },
  cameraControls: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  controlBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    backgroundColor: posTheme.surface.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  controlBtnActive: {
    backgroundColor: posTheme.brand.tealSoft,
    borderColor: posTheme.brand.teal,
  },
  controlBtnText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: posTheme.text.primary },
  controlBtnTextActive: { color: posTheme.brand.tealDark, fontWeight: '700' },
  resultSection: { gap: spacing.md },
  stepBanner: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  resultNote: { fontSize: 14, lineHeight: 20, color: posTheme.text.secondary },
});
