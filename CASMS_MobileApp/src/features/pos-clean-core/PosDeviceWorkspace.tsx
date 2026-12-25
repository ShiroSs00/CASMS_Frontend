import { CameraView, useCameraPermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { OutlinedField } from '@/components/passenger/OutlinedField';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand, spacing } from '@/constants/ocevie';
import { type DesignTokens, useThemeTokens } from '@/design-system';
import { ApiError, getApiUrl } from '@/lib/api';
import { hapticSelection, hapticSuccess } from '@/lib/haptics';
import { OfflineStatusPanel } from '@/features/offline-clean-core/OfflineStatusPanel';
import { captureOfflineServiceUsage } from '@/features/offline-clean-core/offline-capture';
import {
  triggerForegroundOfflineSync,
  useOfflineLifecycleStore,
} from '@/features/offline-clean-core/offline-lifecycle';
import {
  loadPersistedOfflineSession,
  prepareVerifiedOfflineSession,
  type PersistedOfflineSessionBundle,
} from '@/features/offline-clean-core/offline-session-api';
import {
  isUnresolvedTxState,
  listScopedJournalRecords,
  useTransactionJournalHealth,
  type JournalRecord,
} from '@/features/offline-clean-core/transaction-journal';
import {
  acknowledgeSourceCompletion,
  buildReconciliationContextKey,
} from '@/features/offline-clean-core/source-reconciliation';

import {
  parseDeviceBootstrapPayload,
  posDeviceActions,
  usePosDeviceStore,
} from './device-credential-store';
import {
  createReversalIntent,
  createServiceUsageIntent,
  hydrateUnresolvedPosIntentsFromJournal,
  parseStrictQuantity,
  retryUnresolvedServiceUsageFromJournal,
  submitReversalIntent,
  submitServiceUsageIntent,
  usePosIntentStore,
  validateOpaqueQrToken,
  type FrozenUsageIntent,
  type ServiceUsageView,
} from './pos-device-api';

export function PosDeviceWorkspace() {
  const router = useRouter();
  const tokens = useThemeTokens();
  const styles = useMemo(() => createPosStyles(tokens), [tokens]);
  const deviceStatus = usePosDeviceStore(s => s.status);
  const credential = usePosDeviceStore(s => s.credential);
  const lastError = usePosDeviceStore(s => s.lastError);
  const persistenceNotice = usePosDeviceStore(s => s.persistenceNotice);

  const lastUsageIntent = usePosIntentStore(s => s.lastUsageIntent);
  const lastDeviceReversal = usePosIntentStore(s => s.lastDeviceReversal);
  const confirmedUsages = usePosIntentStore(s => s.confirmedUsages);

  const [permission, requestPermission] = useCameraPermissions();
  const [appActive, setAppActive] = useState(true);
  const [screenFocused, setScreenFocused] = useState(true);

  const [bootstrapJson, setBootstrapJson] = useState('');
  const [pairNotice, setPairNotice] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [pairing, setPairing] = useState(false);

  const [cruiseIdInput, setCruiseIdInput] = useState('');
  const [offeringIdInput, setOfferingIdInput] = useState('');
  const [productIdInput, setProductIdInput] = useState('');
  const [quantityInput, setQuantityInput] = useState('1');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedQr, setScannedQr] = useState<string | null>(null);
  const [pendingIntent, setPendingIntent] = useState<FrozenUsageIntent | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [reverseTarget, setReverseTarget] = useState<ServiceUsageView | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);

  // FIX-08, FIX-10, FIX-17: Real offline session preparation, snapshot catalog & durable journal status
  const isOnline = useOfflineLifecycleStore(s => s.isOnline);
  const syncing = useOfflineLifecycleStore(s => s.syncing);
  const lastSyncAtMs = useOfflineLifecycleStore(s => s.lastSyncAtMs);
  const lastSyncError = useOfflineLifecycleStore(s => s.lastSyncError);
  const [offlineBundle, setOfflineBundle] = useState<PersistedOfflineSessionBundle | null>(null);
  const [preparingOffline, setPreparingOffline] = useState(false);
  const [journalCounts, setJournalCounts] = useState({ pending: 0, uncertain: 0, confirmed: 0, review: 0 });

  // FIX-R10 + FIX-07: Synchronous 1-scan-per-session lock and focus/active refs preventing late camera callbacks.
  const scanLockedRef = useRef(false);
  const screenFocusedRef = useRef(true);
  const appActiveRef = useRef(true);

  useFocusEffect(
    useCallback(() => {
      screenFocusedRef.current = true;
      setScreenFocused(true);
      return () => {
        screenFocusedRef.current = false;
        setScreenFocused(false);
        setScannerOpen(false);
        setScannedQr(null);
        setPendingIntent(null);
        scanLockedRef.current = false;
      };
    }, []),
  );

  useEffect(() => {
    void posDeviceActions.restore();
    const sub = AppState.addEventListener('change', state => {
      const isActive = state === 'active';
      appActiveRef.current = isActive;
      setAppActive(isActive);
      if (!isActive) {
        setScannerOpen(false);
        scanLockedRef.current = false;
      }
    });
    return () => {
      sub.remove();
    };
  }, []);

  // FIX-04 (B05): Locked cruise context from verified device credential cannot be overridden by free-text input.
  const hasLockedCruise = Boolean(credential?.cruiseId);
  const activeCruiseId = credential?.cruiseId ?? cruiseIdInput.trim();

  const [unresolvedRecords, setUnresolvedRecords] = useState<JournalRecord[]>([]);
  const [journalError, setJournalError] = useState<string | null>(null);
  const [acknowledgingSource, setAcknowledgingSource] = useState(false);
  const [scopedZeroEventsConfirm, setScopedZeroEventsConfirm] = useState<{
    scopeKey: string;
    confirmed: boolean;
  }>({ scopeKey: '', confirmed: false });
  const ackReqGenRef = useRef(0);

  const currentReconcileScopeKey = credential && activeCruiseId
    ? buildReconciliationContextKey({
        apiUrl: getApiUrl(),
        sourceType: 'DEVICE',
        deviceId: credential.deviceId,
        credentialId: credential.credentialId,
        credentialGeneration: credential.generation,
        cruiseId: activeCruiseId,
      })
    : '';
  const zeroEventsConfirmed =
    scopedZeroEventsConfirm.scopeKey === currentReconcileScopeKey && scopedZeroEventsConfirm.confirmed;

  async function handleAcknowledgeDeviceSource() {
    if (!offlineBundle || !credential || acknowledgingSource) return;
    const expectedApiUrl = getApiUrl();
    const expectedDeviceId = credential.deviceId.toLowerCase();
    const expectedCredId = credential.credentialId;
    const expectedGen = credential.generation;
    const liveDev = usePosDeviceStore.getState();
    if (
      liveDev.status !== 'paired'
      || !liveDev.credential
      || liveDev.credential.expiresAtMs <= Date.now()
      || liveDev.credential.deviceId.toLowerCase() !== expectedDeviceId
      || liveDev.credential.credentialId !== expectedCredId
      || liveDev.credential.generation !== expectedGen
      || offlineBundle.apiUrl !== expectedApiUrl
      || offlineBundle.session.cruiseId.toLowerCase() !== activeCruiseId.toLowerCase()
    ) {
      setPairNotice({ tone: 'error', text: 'Khóa thiết bị hoặc chuyến đi đã thay đổi. Không thể xác nhận hoàn tất nguồn.' });
      return;
    }
    const health = useTransactionJournalHealth.getState();
    if (!health.storageHealthy || journalError || journalCounts.pending > 0 || journalCounts.uncertain > 0 || journalCounts.review > 0) {
      setPairNotice({ tone: 'error', text: 'Còn giao dịch thiết bị chưa hoàn tất hoặc lỗi lưu trữ; không thể gửi ACK.' });
      return;
    }
    const ackGen = ++ackReqGenRef.current;
    setAcknowledgingSource(true);
    setPairNotice(null);
    try {
      // PRE-F02: Backend GET /api/cruises/{id}/sync-status is Human-Bearer only (`OfflineSyncApi.java:56`);
      // POST /api/offline/sources/acknowledge accepts X-Pos-Device-Token and enforces COMPLETED server-side.
      const view = await acknowledgeSourceCompletion({
        bundle: offlineBundle,
        cruiseStatus: 'COMPLETED',
        zeroEventsConfirmedByOperator: journalCounts.confirmed === 0 ? zeroEventsConfirmed : undefined,
        expectedCredentialId: expectedCredId,
        expectedCredentialGeneration: expectedGen,
      });
      if (ackGen !== ackReqGenRef.current) return;
      setPairNotice({
        tone: 'info',
        text: `Đã xác nhận hoàn tất nguồn thiết bị POS (${view.reconciledEventCount} sự kiện · ${view.cruiseSyncStatus}).`,
      });
    } catch (error) {
      if (ackGen !== ackReqGenRef.current) return;
      setPairNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể xác nhận hoàn tất nguồn thiết bị POS.',
      });
    } finally {
      if (ackGen === ackReqGenRef.current) setAcknowledgingSource(false);
    }
  }

  const loadJournalAndBundle = useCallback(async () => {
    if (deviceStatus !== 'paired' || !credential) {
      return {
        counts: { pending: 0, uncertain: 0, confirmed: 0, review: 0 },
        unresolved: [] as JournalRecord[],
        bundle: null as PersistedOfflineSessionBundle | null,
        error: null as string | null,
      };
    }
    const apiUrl = getApiUrl();
    try {
      await hydrateUnresolvedPosIntentsFromJournal();
      const records = await listScopedJournalRecords({
        apiUrl,
        principalType: 'DEVICE',
        principalId: credential.deviceId,
        cruiseId: activeCruiseId || undefined,
      });
      const counts = {
        pending: records.filter(r => r.state === 'READY' || r.state === 'SENDING').length,
        uncertain: records.filter(r => r.state === 'UNCERTAIN' || r.state === 'RECONCILIATION_REQUIRED').length,
        confirmed: records.filter(r => r.state === 'CONFIRMED').length,
        review: records.filter(r => r.state === 'NEEDS_REVIEW').length,
      };
      const unresolved = records.filter(r => isUnresolvedTxState(r.state));
      const bundle = activeCruiseId
        ? await loadPersistedOfflineSession(apiUrl, 'DEVICE', credential.deviceId, activeCruiseId).catch(() => null)
        : null;
      return { counts, unresolved, bundle, error: null as string | null };
    } catch (err) {
      return {
        counts: { pending: 0, uncertain: 0, confirmed: 0, review: 0 },
        unresolved: [] as JournalRecord[],
        bundle: null as PersistedOfflineSessionBundle | null,
        error: err instanceof ApiError ? err.message : 'Không thể đọc nhật ký giao dịch cục bộ.',
      };
    }
  }, [activeCruiseId, credential, deviceStatus]);

  const refreshJournalAndBundle = useCallback(async () => {
    const result = await loadJournalAndBundle();
    setJournalCounts(result.counts);
    setUnresolvedRecords(result.unresolved);
    setOfflineBundle(result.bundle);
    setJournalError(result.error);
  }, [loadJournalAndBundle]);

  useEffect(() => {
    let cancelled = false;
    void loadJournalAndBundle().then(result => {
      if (cancelled) return;
      setJournalCounts(result.counts);
      setUnresolvedRecords(result.unresolved);
      setOfflineBundle(result.bundle);
      setJournalError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [loadJournalAndBundle, lastSyncAtMs]);

  async function handlePrepareOfflineSession() {
    if (preparingOffline || !activeCruiseId) return;
    setPreparingOffline(true);
    setPairNotice(null);
    try {
      const bundle = await prepareVerifiedOfflineSession({ mode: 'DEVICE', cruiseId: activeCruiseId });
      setOfflineBundle(bundle);
      setPairNotice({
        tone: 'info',
        text: `Đã chuẩn bị snapshot ngoại tuyến v${bundle.session.snapshotVersion} (hạn ghi nhận: ${bundle.session.captureValidUntil}).`,
      });
    } catch (error) {
      setPairNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể chuẩn bị phiên ngoại tuyến.',
      });
    } finally {
      setPreparingOffline(false);
    }
  }

  async function handleOfflineUsageCapture() {
    if (!offlineBundle || !scannedQr || submitting) return;
    setSubmitting(true);
    setPairNotice(null);
    try {
      const items = productIdInput.trim()
        ? [{ productId: productIdInput.trim(), quantity: parseStrictQuantity(quantityInput) }]
        : [];
      await captureOfflineServiceUsage({
        bundle: offlineBundle,
        cruiseOfferingId: offeringIdInput.trim(),
        qrToken: scannedQr,
        items,
      });
      setScannedQr(null);
      setPendingIntent(null);
      scanLockedRef.current = false;
      await refreshJournalAndBundle();
      hapticSuccess();
      setPairNotice({ tone: 'info', text: 'Đã lưu trên thiết bị (mã hóa cục bộ, chờ đồng bộ khi có mạng).' });
    } catch (error) {
      setPairNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể ghi nhận dịch vụ ngoại tuyến.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function updateFormField(setter: (v: string) => void, value: string) {
    setter(value);
    // FIX-R10: Any form edit invalidates previously frozen draft so user must review again.
    if (pendingIntent) setPendingIntent(null);
  }

  async function handlePairFromPayload() {
    if (pairing) return;
    setPairing(true);
    setPairNotice(null);
    try {
      const parsed = parseDeviceBootstrapPayload(bootstrapJson.trim());
      await posDeviceActions.pair(parsed);
      setBootstrapJson('');
      hapticSuccess();
      setPairNotice({ tone: 'info', text: 'Đã ghép nối thiết bị POS thành công.' });
    } catch (error) {
      setPairNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể ghép nối thiết bị POS.',
      });
    } finally {
      setPairing(false);
    }
  }

  async function handleUnpair() {
    await posDeviceActions.unpairLocal();
    setScannedQr(null);
    setPendingIntent(null);
    setScannerOpen(false);
    setReverseTarget(null);
    scanLockedRef.current = false;
  }

  function handleQrDetected(rawData: string) {
    if (scanLockedRef.current || !screenFocusedRef.current || !appActiveRef.current) return;
    try {
      const validatedQr = validateOpaqueQrToken(rawData);
      scanLockedRef.current = true;
      setScannerOpen(false);
      setScannedQr(validatedQr);
      setPendingIntent(null);
      setPairNotice(null);
      hapticSuccess();
    } catch {
      setPairNotice({ tone: 'error', text: 'Mã QR không hợp lệ hoặc không phải mã hành khách OceVie.' });
    }
  }

  function handlePrepareUsageIntent() {
    setPairNotice(null);
    if (!scannedQr) {
      setPairNotice({ tone: 'error', text: 'Vui lòng quét mã QR hành khách trước khi xác nhận.' });
      return;
    }
    try {
      const items = productIdInput.trim()
        ? [{ productId: productIdInput.trim(), quantity: parseStrictQuantity(quantityInput) }]
        : [];
      const intent = createServiceUsageIntent({
        cruiseId: activeCruiseId,
        cruiseOfferingId: offeringIdInput.trim(),
        qrToken: scannedQr,
        items,
      });
      setPendingIntent(intent);
    } catch (error) {
      setPairNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Thông tin ghi nhận dịch vụ chưa hợp lệ.',
      });
    }
  }

  async function handleSubmitIntent(intentToSend: FrozenUsageIntent) {
    if (submitting) return;
    setSubmitting(true);
    setPairNotice(null);
    try {
      const view = await submitServiceUsageIntent(intentToSend);
      setScannedQr(null);
      setPendingIntent(null);
      scanLockedRef.current = false;
      await refreshJournalAndBundle();
      hapticSuccess();
      setPairNotice({
        tone: 'info',
        text: `Đã ghi nhận sử dụng dịch vụ thành công (mã sự kiện: ${view.id.slice(0, 8)}…).`,
      });
    } catch (error) {
      setPairNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể ghi nhận sử dụng dịch vụ.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmReverse() {
    if (!reverseTarget || reversing) return;
    setReversing(true);
    setPairNotice(null);
    try {
      const intent = createReversalIntent(reverseTarget.id, reverseReason, 'device');
      await submitReversalIntent(intent);
      setReverseTarget(null);
      setReverseReason('');
      setPairNotice({ tone: 'info', text: 'Đã hoàn tác sự kiện sử dụng dịch vụ trên máy chủ.' });
    } catch (error) {
      setPairNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể hoàn tác sự kiện sử dụng dịch vụ.',
      });
    } finally {
      setReversing(false);
    }
  }

  return (
    <PassengerScaffold title="Chế độ thiết bị POS">
      <ScrollView contentContainerStyle={ui.content}>
        <LinearGradient
          colors={tokens.colors.heroGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.banner}>
          <View style={styles.goldTopHairline} accessible={false} pointerEvents="none" />
          <Text style={styles.bannerTitle}>Xác thực thiết bị POS độc lập</Text>
          <Text style={styles.bannerSubtitle}>
            Chế độ này sử dụng khóa thiết bị (X-Pos-Device-Token), tách biệt hoàn toàn với phiên đăng nhập hành khách và không thực hiện thu tiền/bán lẻ.
          </Text>
        </LinearGradient>

        {persistenceNotice && (
          <View style={styles.card}>
            <Text style={persistenceNotice.level === 'warning' ? styles.errorText : styles.infoText} accessibilityRole="alert">
              {persistenceNotice.message}
            </Text>
            {persistenceNotice.retryAvailable && (
              <PassengerButton
                label="Thử xóa khóa cục bộ lại"
                variant="secondary"
                onPress={() => {
                  void posDeviceActions.retryUnpairPersistence();
                }}
              />
            )}
          </View>
        )}

        {deviceStatus === 'restoring' ? (
          <View style={styles.loading}>
            <ActivityIndicator color={brand.navy} />
            <Text style={styles.captionText}>Đang kiểm tra trạng thái thiết bị POS…</Text>
          </View>
        ) : deviceStatus !== 'paired' || !credential ? (
          <View style={styles.card}>
            <SectionHeading title={deviceStatus === 'expired' ? 'Khóa thiết bị POS đã hết hạn' : 'Ghép nối thiết bị POS'} />
            {lastError && <Text style={styles.errorText} accessibilityRole="alert">{lastError}</Text>}
            <Text style={styles.bodyText}>
              Dán gói cấu hình khóa thiết bị đã được cấp bởi Quản lý vận hành hoặc Quản lý tàu (định dạng cục bộ v1, cùng môi trường máy chủ).
            </Text>
            <OutlinedField
              label="Gói cấu hình thiết bị (JSON)"
              icon="vpn_key"
              value={bootstrapJson}
              onChangeText={setBootstrapJson}
              placeholder='{"formatVersion":1,"credentialId":"...","deviceId":"...","shipId":"...","deviceToken":"...","expiresAt":"..."}'
              onBlur={() => {}}
              onSubmitEditing={() => {}}
            />
            {pairNotice && (
              <StatusBanner
                tone={pairNotice.tone === 'error' ? 'error' : 'success'}
                animatedSuccess={pairNotice.tone === 'info'}
                message={pairNotice.text}
              />
            )}
            <PassengerButton
              label={pairing ? 'Đang lưu khóa thiết bị…' : 'Kích hoạt thiết bị POS'}
              loading={pairing}
              disabled={pairing || !bootstrapJson.trim()}
              onPress={() => {
                void handlePairFromPayload();
              }}
            />
            <PassengerButton label="Quay lại đăng nhập" variant="text" onPress={() => router.replace('/login')} />
          </View>
        ) : (
          <View style={styles.section}>
            <View style={styles.card}>
              <SectionHeading title="Thiết bị POS đang hoạt động" />
              <Text style={styles.captionText}>Mã thiết bị: {credential.deviceId}</Text>
              <Text style={styles.captionText}>Mã tàu: {credential.shipId}</Text>
              <Text style={styles.captionText}>Hạn khóa: {credential.expiresAt}</Text>
              <PassengerButton
                label="Hủy ghép nối cục bộ"
                variant="secondary"
                onPress={() => {
                  void handleUnpair();
                }}
              />
            </View>

            <OfflineStatusPanel
              connectionState={
                syncing
                  ? 'SYNCING'
                  : !isOnline
                    ? 'OFFLINE'
                    : journalCounts.review > 0
                      ? 'NEEDS_REVIEW'
                      : journalCounts.uncertain > 0
                        ? 'UNCERTAIN'
                        : journalCounts.pending > 0
                          ? 'SAVED_ON_DEVICE'
                          : 'ONLINE'
              }
              pendingCount={journalCounts.pending}
              uncertainCount={journalCounts.uncertain}
              confirmedCount={journalCounts.confirmed}
              reviewRequiredCount={journalCounts.review}
              sessionExpiryLabel={offlineBundle?.session.captureValidUntil ?? null}
              lastUpdatedLabel={offlineBundle ? new Date(offlineBundle.snapshot.verifiedAtMs).toLocaleTimeString('vi-VN') : null}
              lastSyncLabel={lastSyncAtMs ? new Date(lastSyncAtMs).toLocaleTimeString('vi-VN') : null}
              safeErrorMessage={journalError ?? lastSyncError}
              syncing={syncing}
              unresolvedItems={unresolvedRecords.map(r => ({
                localTxId: r.localTxId,
                label: r.operationKind === 'ONLINE_SERVICE_USAGE' ? 'Ghi nhận dịch vụ trực tuyến' : r.operationKind,
                state: r.state,
                canRetry: r.operationKind === 'ONLINE_SERVICE_USAGE' && isOnline,
                onRetry:
                  r.operationKind === 'ONLINE_SERVICE_USAGE'
                    ? () => {
                        void retryUnresolvedServiceUsageFromJournal(r.localTxId)
                          .then(() => refreshJournalAndBundle())
                          .catch(err => {
                            setPairNotice({
                              tone: 'error',
                              text: err instanceof ApiError ? err.message : 'Gửi lại giao dịch chưa thành công.',
                            });
                            void refreshJournalAndBundle();
                          });
                      }
                    : undefined,
              }))}
              onManualRetry={() => {
                void triggerForegroundOfflineSync({ manual: true }).then(() => refreshJournalAndBundle());
              }}
            />

            <View style={styles.card}>
              <SectionHeading title="Chuẩn bị hoạt động ngoại tuyến" />
              {offlineBundle ? (
                <Text style={styles.captionText}>
                  Snapshot v{offlineBundle.session.snapshotVersion} · Hạn ghi nhận: {offlineBundle.session.captureValidUntil} · Hạn tải lên: {offlineBundle.session.uploadValidUntil}
                </Text>
              ) : (
                <Text style={styles.captionText}>Chưa có snapshot ngoại tuyến đã xác minh cho chuyến đi này.</Text>
              )}
              <PassengerButton
                label={preparingOffline ? 'Đang tải & xác minh chữ ký…' : 'Chuẩn bị sử dụng ngoại tuyến'}
                variant="secondary"
                loading={preparingOffline}
                disabled={preparingOffline || !activeCruiseId || !isOnline}
                onPress={() => {
                  void handlePrepareOfflineSession();
                }}
              />
            </View>

            {isOnline && activeCruiseId && offlineBundle && (
              <View style={styles.card}>
                <SectionHeading title="Đối soát hoàn tất nguồn thiết bị POS" />
                <Text style={styles.captionText}>
                  Chỉ gửi ACK sau khi quản lý vận hành xác nhận chuyến đi đã COMPLETED và mọi giao dịch thiết bị đã đồng bộ. Máy chủ sẽ kiểm tra trạng thái COMPLETED khi tiếp nhận ACK.
                </Text>
                <View style={{ gap: spacing.xs }}>
                  {journalCounts.confirmed === 0 && (
                    <PassengerButton
                      label={
                        zeroEventsConfirmed
                          ? '✓ Đã xác nhận thiết bị phát sinh 0 sự kiện'
                          : 'Xác nhận thủ công thiết bị phát sinh 0 sự kiện'
                      }
                      variant="secondary"
                      onPress={() =>
                        setScopedZeroEventsConfirm(prev => ({
                          scopeKey: currentReconcileScopeKey,
                          confirmed: prev.scopeKey === currentReconcileScopeKey ? !prev.confirmed : true,
                        }))
                      }
                    />
                  )}
                  <PassengerButton
                    label={acknowledgingSource ? 'Đang gửi xác nhận…' : 'Xác nhận hoàn tất nguồn thiết bị (ACK)'}
                    loading={acknowledgingSource}
                    disabled={
                      Boolean(journalError)
                      || journalCounts.pending > 0
                      || journalCounts.uncertain > 0
                      || journalCounts.review > 0
                      || (journalCounts.confirmed === 0 && !zeroEventsConfirmed)
                    }
                    onPress={() => { void handleAcknowledgeDeviceSource(); }}
                  />
                </View>
              </View>
            )}

            <View style={styles.card}>
              <SectionHeading title="Ghi nhận sử dụng dịch vụ" />
              <Text style={styles.captionText}>
                Ngữ cảnh cấu hình cục bộ — máy chủ sẽ xác minh quyền lợi, check-in và phạm vi thiết bị khi xác nhận.
              </Text>
              {hasLockedCruise ? (
                <View style={styles.noticeBox}>
                  <Text style={styles.rowTitle}>Chuyến đi đã khóa theo thiết bị POS</Text>
                  <Text style={styles.captionText}>Mã chuyến: {credential.cruiseId}</Text>
                </View>
              ) : (
                <OutlinedField
                  label="Mã chuyến đi (cruiseId)"
                  icon="directions_boat"
                  value={cruiseIdInput}
                  onChangeText={v => updateFormField(setCruiseIdInput, v)}
                  placeholder="UUID chuyến đang diễn ra"
                  onBlur={() => {}}
                  onSubmitEditing={() => {}}
                />
              )}
              {offlineBundle && offlineBundle.snapshot.payload.offerings.length > 0 ? (
                <View style={styles.noticeBox}>
                  <Text style={styles.rowTitle}>Chọn dịch vụ từ snapshot đã xác minh</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                    {offlineBundle.snapshot.payload.offerings.map(off => {
                      const active = offeringIdInput.toLowerCase() === off.cruiseOfferingId.toLowerCase();
                      return (
                        <Pressable
                          hitSlop={4}
                          key={off.cruiseOfferingId}
                          accessibilityRole="button"
                          onPress={() => {
                            hapticSelection();
                            updateFormField(setOfferingIdInput, off.cruiseOfferingId);
                            setProductIdInput('');
                          }}
                          style={[styles.chip, active && styles.chipActive]}>
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>{off.offeringName}</Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                  {(() => {
                    const selOff = offlineBundle.snapshot.payload.offerings.find(
                      o => o.cruiseOfferingId.toLowerCase() === offeringIdInput.toLowerCase(),
                    );
                    if (!selOff || selOff.menuItems.length === 0) return null;
                    return (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                        {selOff.menuItems.filter(m => m.enabled).map(mi => {
                          const active = productIdInput.toLowerCase() === mi.productId.toLowerCase();
                          return (
                            <Pressable
                              hitSlop={4}
                              key={mi.productId}
                              accessibilityRole="button"
                              onPress={() => {
                                hapticSelection();
                                updateFormField(setProductIdInput, mi.productId);
                              }}
                              style={[styles.chip, active && styles.chipActive]}>
                              <Text style={[styles.chipText, active && styles.chipTextActive]}>{mi.displayName}</Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                    );
                  })()}
                </View>
              ) : (
                <>
                  <OutlinedField
                    label="Mã dịch vụ trên chuyến (cruiseOfferingId)"
                    icon="room_service"
                    value={offeringIdInput}
                    onChangeText={v => updateFormField(setOfferingIdInput, v)}
                    placeholder="UUID dịch vụ trên tàu"
                    onBlur={() => {}}
                    onSubmitEditing={() => {}}
                  />
                  <OutlinedField
                    label="Mã sản phẩm thực đơn (productId, tùy chọn)"
                    icon="qr_code_2"
                    value={productIdInput}
                    onChangeText={v => updateFormField(setProductIdInput, v)}
                    placeholder="UUID sản phẩm (nếu dịch vụ yêu cầu)"
                    onBlur={() => {}}
                    onSubmitEditing={() => {}}
                  />
                </>
              )}
              {productIdInput.trim().length > 0 && (
                <OutlinedField
                  label="Số lượng nguyên dương (1–100)"
                  icon="assignment_ind"
                  keyboardType="number-pad"
                  value={quantityInput}
                  onChangeText={v => updateFormField(setQuantityInput, v)}
                  onBlur={() => {}}
                  onSubmitEditing={() => {}}
                />
              )}

              {scannerOpen && appActive && screenFocused ? (
                permission?.granted ? (
                  <View style={styles.scannerBox}>
                    <CameraView
                      style={styles.camera}
                      facing="back"
                      barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                      onBarcodeScanned={({ data }) => handleQrDetected(data)}
                    />
                    <PassengerButton
                      label="Đóng máy quét"
                      variant="secondary"
                      onPress={() => {
                        setScannerOpen(false);
                        scanLockedRef.current = false;
                      }}
                    />
                  </View>
                ) : (
                  <View style={styles.noticeBox}>
                    <Text style={styles.bodyText}>Cần quyền truy cập máy ảnh để quét mã QR hành khách.</Text>
                    <PassengerButton label="Cấp quyền máy ảnh" onPress={() => { void requestPermission(); }} />
                  </View>
                )
              ) : (
                <PassengerButton
                  label={scannedQr ? 'Quét lại mã QR hành khách' : 'Quét mã QR hành khách'}
                  variant="secondary"
                  disabled={submitting}
                  onPress={() => {
                    scanLockedRef.current = false;
                    setScannerOpen(true);
                  }}
                />
              )}

              {scannedQr && (
                <View style={styles.noticeBox}>
                  <Text style={styles.rowTitle}>Đã quét mã QR (chưa xác minh danh tính hành khách)</Text>
                  <Text style={styles.captionText}>
                    Chuyến: {activeCruiseId || 'Chưa chọn'} · Dịch vụ: {offeringIdInput.trim() || 'Chưa chọn'}
                  </Text>
                  {!isOnline && offlineBundle ? (
                    <PassengerButton
                      label={submitting ? 'Đang lưu mã hóa…' : 'Lưu sử dụng dịch vụ ngoại tuyến'}
                      loading={submitting}
                      disabled={submitting || !offeringIdInput.trim()}
                      onPress={() => {
                        void handleOfflineUsageCapture();
                      }}
                    />
                  ) : !pendingIntent ? (
                    <PassengerButton label="Khóa yêu cầu để xác nhận" onPress={handlePrepareUsageIntent} />
                  ) : (
                    <>
                      <Text style={styles.captionText}>
                        Mã idempotency cố định: {pendingIntent.request.clientEventId.slice(0, 8)}… · Số mục: {pendingIntent.request.items.length}
                      </Text>
                      <PassengerButton
                        label={submitting ? 'Đang gửi lên máy chủ…' : 'Xác nhận ghi nhận dịch vụ'}
                        loading={submitting}
                        disabled={submitting}
                        onPress={() => {
                          void handleSubmitIntent(pendingIntent);
                        }}
                      />
                    </>
                  )}
                </View>
              )}

              {lastUsageIntent?.state === 'uncertain' && (
                <View style={styles.noticeBox}>
                  <Text style={styles.errorText}>
                    Yêu cầu trước chưa rõ kết quả (lỗi mạng hoặc lỗi máy chủ). Có thể gửi lại đúng mã idempotency gốc để tránh ghi trùng.
                  </Text>
                  <PassengerButton
                    label="Gửi lại đúng yêu cầu trước"
                    variant="secondary"
                    disabled={submitting}
                    onPress={() => {
                      void handleSubmitIntent(lastUsageIntent.intent);
                    }}
                  />
                </View>
              )}

              {pairNotice && (
                <StatusBanner
                  tone={pairNotice.tone === 'error' ? 'error' : 'success'}
                  animatedSuccess={pairNotice.tone === 'info'}
                  message={pairNotice.text}
                />
              )}
            </View>

            {confirmedUsages.length > 0 && (
              <View style={styles.card}>
                <SectionHeading title="Lượt ghi nhận trong phiên này" />
                {confirmedUsages.map(u => (
                  <View key={u.id} style={styles.listRow}>
                    <Text style={styles.rowTitle}>
                      Sự kiện {u.id.slice(0, 8)}… {u.reversed ? '(Đã hoàn tác)' : ''}
                    </Text>
                    <Text style={styles.captionText}>
                      Trạng thái: {u.syncStatus} · {u.occurredAt}
                    </Text>
                    {!u.reversed && (
                      <PassengerButton
                        label="Hoàn tác sự kiện"
                        variant="text"
                        onPress={() => {
                          setReverseTarget(u);
                          setReverseReason('');
                        }}
                      />
                    )}
                  </View>
                ))}
              </View>
            )}

            {lastDeviceReversal?.state === 'uncertain' && (
              <View style={styles.card}>
                <Text style={styles.errorText}>Yêu cầu hoàn tác trước chưa rõ kết quả trên máy chủ.</Text>
                <PassengerButton
                  label="Gửi lại đúng yêu cầu hoàn tác"
                  variant="secondary"
                  disabled={reversing}
                  onPress={() => {
                    void submitReversalIntent(lastDeviceReversal.intent).catch(() => {});
                  }}
                />
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <PassengerSheet
        visible={reverseTarget !== null}
        title="Xác nhận hoàn tác sử dụng dịch vụ"
        onClose={() => setReverseTarget(null)}>
        <Text style={styles.bodyText}>
          Hoàn tác sự kiện sử dụng dịch vụ (không phải hoàn tiền tài chính). Vui lòng nhập lý do cụ thể.
        </Text>
        <OutlinedField
          label="Lý do hoàn tác"
          icon="assignment_ind"
          value={reverseReason}
          onChangeText={setReverseReason}
          placeholder="Ví dụ: Quét nhầm dịch vụ"
          onBlur={() => {}}
          onSubmitEditing={() => {}}
        />
        <PassengerButton
          label={reversing ? 'Đang hoàn tác…' : 'Xác nhận hoàn tác'}
          loading={reversing}
          disabled={reversing || !reverseReason.trim()}
          onPress={() => {
            void handleConfirmReverse();
          }}
        />
      </PassengerSheet>
    </PassengerScaffold>
  );
}

function createPosStyles(tokens: DesignTokens) {
  const { colors, radii, space, typography, elevation } = tokens;
  const isDark = colors.scheme === 'dark';
  return StyleSheet.create({
    section: { gap: space.sm },
    loading: { paddingVertical: space.xl, alignItems: 'center', gap: space.xs },
    banner: {
      position: 'relative',
      overflow: 'hidden',
      borderRadius: radii.lg,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.heroBorder,
      padding: space.md,
      gap: 4,
      marginBottom: space.sm,
      ...elevation.bento,
    },
    goldTopHairline: {
      position: 'absolute',
      top: 0,
      left: 20,
      right: 20,
      height: 1.5,
      backgroundColor: colors.accentGold,
      opacity: 0.65,
    },
    bannerTitle: { ...typography.h3, color: colors.textOnHero },
    bannerSubtitle: { ...typography.caption, color: colors.textOnHeroSecondary },
    card: {
      backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
      borderRadius: radii.lg,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: isDark ? colors.glassBorder : colors.border,
      padding: space.md,
      gap: space.xs,
      marginBottom: space.sm,
      ...elevation.card,
    },
    noticeBox: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: radii.md,
      padding: space.sm,
      gap: space.xs,
    },
    scannerBox: { gap: space.xs },
    camera: { width: '100%', height: 240, borderRadius: radii.md, overflow: 'hidden' },
    listRow: {
      paddingVertical: space.xs,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
      gap: 4,
    },
    rowTitle: { ...typography.bodyStrong, color: colors.textPrimary },
    bodyText: { ...typography.body, color: colors.textSecondary },
    captionText: { ...typography.caption, color: colors.textSecondary },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
    chip: {
      minHeight: 48,
      minWidth: 48,
      paddingHorizontal: space.md,
      paddingVertical: 12,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surface,
      justifyContent: 'center',
      alignItems: 'center',
    },
    chipActive: { backgroundColor: colors.primaryAction, borderColor: colors.primaryAction },
    chipText: { ...typography.caption, color: colors.textPrimary, fontWeight: '600' },
    chipTextActive: { color: colors.primaryActionText, fontWeight: '700' },
    errorText: { ...typography.caption, color: colors.status.error.fg },
    infoText: { ...typography.caption, color: colors.status.success.fg },
  });
}
