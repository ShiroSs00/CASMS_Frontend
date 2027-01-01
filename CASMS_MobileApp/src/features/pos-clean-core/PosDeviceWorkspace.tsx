import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { OutlinedField } from '@/components/passenger/OutlinedField';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand } from '@/constants/ocevie';
import { type DesignTokens, StatusBadge, useThemeTokens } from '@/design-system';
import { ApiError, getApiUrl } from '@/lib/api';
import { checkinStatusLabel } from '@/lib/display-labels';
import { hapticSelection, hapticSuccess } from '@/lib/haptics';
import { formatVietnamDateTime } from '@/features/passenger-clean-core/passenger-services-model';
import { OfflineStatusPanel } from '@/features/offline-clean-core/OfflineStatusPanel';
import {
  captureOfflineServiceUsage,
  evaluatePosCatalogReadiness,
  previewVerifiedQrFromSnapshot,
} from '@/features/offline-clean-core/offline-capture';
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

import { PosReversalSheet } from './PosReversalSheet';
import { getPosSelectionBlockReason } from './pos-selection-guard';

function shortId(uuid: string): string {
  return uuid.length > 8 ? `${uuid.slice(0, 8).toUpperCase()}` : uuid;
}

function currentTimeMs(): number {
  return Date.now();
}

export function PosDeviceWorkspace() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const isWide = windowWidth >= 680;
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

  const [scopedSelection, setScopedSelection] = useState<{
    scopeKey: string;
    offeringId: string;
    productId: string;
    quantity: string;
  }>({ scopeKey: '', offeringId: '', productId: '', quantity: '1' });
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedQr, setScannedQr] = useState<string | null>(null);
  const [pendingIntent, setPendingIntent] = useState<FrozenUsageIntent | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmUnpairOpen, setConfirmUnpairOpen] = useState(false);

  const [reverseTarget, setReverseTarget] = useState<ServiceUsageView | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);

  const isOnline = useOfflineLifecycleStore(s => s.isOnline);
  const syncing = useOfflineLifecycleStore(s => s.syncing);
  const lastSyncAtMs = useOfflineLifecycleStore(s => s.lastSyncAtMs);
  const lastSyncError = useOfflineLifecycleStore(s => s.lastSyncError);
  const [offlineBundle, setOfflineBundle] = useState<PersistedOfflineSessionBundle | null>(null);
  const [preparingOffline, setPreparingOffline] = useState(false);
  const [journalCounts, setJournalCounts] = useState({ pending: 0, uncertain: 0, confirmed: 0, review: 0 });

  // FIX-R10 + FIX-07 + V5.1 R03/R04: Synchronous scan/unpair/op locks, focus/active refs, monotonic opGen, and bounded clock tick.
  const scanLockedRef = useRef(false);
  const screenFocusedRef = useRef(true);
  const appActiveRef = useRef(true);
  const opGenRef = useRef(0);
  const unpairLockRef = useRef(false);
  const opBusyRef = useRef({ preparing: false, submitting: false, reversing: false, acknowledging: false });
  const [nowMs, setNowMs] = useState(() => Date.now());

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
      } else {
        setNowMs(Date.now());
      }
    });
    return () => {
      sub.remove();
    };
  }, []);

  // V5.1 R04: Bounded 15s freshness tick while active & focused so expired snapshots/QRs invalidate automatically.
  useEffect(() => {
    if (!appActive || !screenFocused) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => clearInterval(timer);
  }, [appActive, screenFocused]);

  // FIX-04 (B05) + V5.0 F02: Cruise context comes strictly from verified device credential (no free-text UUID input).
  const activeCruiseId = credential?.cruiseId ?? '';

  const [unresolvedRecords, setUnresolvedRecords] = useState<JournalRecord[]>([]);
  const [journalError, setJournalError] = useState<string | null>(null);
  const [acknowledgingSource, setAcknowledgingSource] = useState(false);
  const [scopedZeroEventsConfirm, setScopedZeroEventsConfirm] = useState<{
    scopeKey: string;
    confirmed: boolean;
  }>({ scopeKey: '', confirmed: false });
  const ackReqGenRef = useRef(0);

  // V5.1 R03: Scope key binds apiUrl, device, ship, credentialId, generation, and cruise.
  const credentialScopeKey = credential
    ? `${getApiUrl()}:${credential.deviceId}:${credential.shipId}:${credential.credentialId}:${credential.generation}:${credential.cruiseId ?? ''}`
    : '';
  const offeringIdInput = scopedSelection.scopeKey === credentialScopeKey ? scopedSelection.offeringId : '';
  const productIdInput = scopedSelection.scopeKey === credentialScopeKey ? scopedSelection.productId : '';
  const quantityInput = scopedSelection.scopeKey === credentialScopeKey ? scopedSelection.quantity : '1';

  const setOfferingIdInput = useCallback((value: string) => {
    setScopedSelection(prev => ({
      scopeKey: credentialScopeKey,
      offeringId: value,
      productId: prev.scopeKey === credentialScopeKey ? prev.productId : '',
      quantity: prev.scopeKey === credentialScopeKey ? prev.quantity : '1',
    }));
  }, [credentialScopeKey]);

  const setProductIdInput = useCallback((value: string) => {
    setScopedSelection(prev => ({
      scopeKey: credentialScopeKey,
      offeringId: prev.scopeKey === credentialScopeKey ? prev.offeringId : '',
      productId: value,
      quantity: prev.scopeKey === credentialScopeKey ? prev.quantity : '1',
    }));
  }, [credentialScopeKey]);

  const setQuantityInput = useCallback((value: string) => {
    setScopedSelection(prev => ({
      scopeKey: credentialScopeKey,
      offeringId: prev.scopeKey === credentialScopeKey ? prev.offeringId : '',
      productId: prev.scopeKey === credentialScopeKey ? prev.productId : '',
      quantity: value,
    }));
  }, [credentialScopeKey]);

  useEffect(() => {
    opGenRef.current += 1;
    scanLockedRef.current = false;
  }, [credentialScopeKey]);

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

  const isSameLiveDeviceScope = useCallback((expectedDeviceId: string, expectedGeneration: number) => {
    const live = usePosDeviceStore.getState();
    return (
      live.status === 'paired'
      && Boolean(live.credential)
      && live.credential!.deviceId.toLowerCase() === expectedDeviceId.toLowerCase()
      && live.credential!.generation === expectedGeneration
    );
  }, []);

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
    const myGen = opGenRef.current;
    const expectedDeviceId = credential?.deviceId ?? null;
    const expectedGeneration = credential?.generation ?? null;
    const result = await loadJournalAndBundle();
    if (myGen !== opGenRef.current) return;
    if (expectedDeviceId && expectedGeneration !== null && !isSameLiveDeviceScope(expectedDeviceId, expectedGeneration)) {
      return;
    }
    setJournalCounts(result.counts);
    setUnresolvedRecords(result.unresolved);
    setOfflineBundle(result.bundle);
    setJournalError(result.error);
  }, [credential, isSameLiveDeviceScope, loadJournalAndBundle]);

  useEffect(() => {
    let cancelled = false;
    const myGen = opGenRef.current;
    const expectedDeviceId = credential?.deviceId ?? null;
    const expectedGeneration = credential?.generation ?? null;
    void loadJournalAndBundle().then(result => {
      if (cancelled || myGen !== opGenRef.current) return;
      if (expectedDeviceId && expectedGeneration !== null && !isSameLiveDeviceScope(expectedDeviceId, expectedGeneration)) {
        return;
      }
      setJournalCounts(result.counts);
      setUnresolvedRecords(result.unresolved);
      setOfflineBundle(result.bundle);
      setJournalError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [credential, isSameLiveDeviceScope, loadJournalAndBundle, lastSyncAtMs]);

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

  async function handlePrepareOfflineSession() {
    if (preparingOffline || opBusyRef.current.preparing || !activeCruiseId || !credential) return;
    const myGen = opGenRef.current;
    const expectedDeviceId = credential.deviceId;
    const expectedGeneration = credential.generation;
    opBusyRef.current.preparing = true;
    setPreparingOffline(true);
    setPairNotice(null);
    setCatalogError(null);
    try {
      const bundle = await prepareVerifiedOfflineSession({ mode: 'DEVICE', cruiseId: activeCruiseId });
      if (myGen !== opGenRef.current || !isSameLiveDeviceScope(expectedDeviceId, expectedGeneration)) {
        return;
      }
      setOfflineBundle(bundle);
      setNowMs(Date.now());
      setCatalogError(null);
      setPairNotice({
        tone: 'info',
        text: `Đã tải danh mục & snapshot ngoại tuyến v${bundle.session.snapshotVersion} (hạn ghi nhận: ${formatVietnamDateTime(bundle.session.captureValidUntil)}).`,
      });
    } catch (error) {
      if (myGen !== opGenRef.current || !isSameLiveDeviceScope(expectedDeviceId, expectedGeneration)) {
        return;
      }
      const message = error instanceof ApiError
        ? (error.status ? `Lỗi tải danh mục (HTTP ${error.status}): ${error.message}` : error.message)
        : 'Không thể tải danh mục và phiên ngoại tuyến.';
      setCatalogError(message);
      setPairNotice({ tone: 'error', text: message });
    } finally {
      opBusyRef.current.preparing = false;
      if (myGen === opGenRef.current && isSameLiveDeviceScope(expectedDeviceId, expectedGeneration)) {
        setPreparingOffline(false);
      }
    }
  }

  async function handleOfflineUsageCapture() {
    if (!offlineBundle || !scannedQr || submitting || opBusyRef.current.submitting || !credential) return;
    const freshNowMs = currentTimeMs();
    setNowMs(freshNowMs);
    const freshCatalog = evaluatePosCatalogReadiness({
      bundle: offlineBundle,
      credential,
      apiUrl: getApiUrl(),
      nowMs: freshNowMs,
    });
    const blockReason = getPosSelectionBlockReason({
      offeringsCount: offerings.length,
      selectedOffering,
      selectedProductId: productIdInput,
      catalogReady: freshCatalog.usableForNewCapture,
      quantityInput,
    });
    if (blockReason) {
      setPairNotice({ tone: 'error', text: blockReason });
      return;
    }
    const myGen = opGenRef.current;
    const expectedDeviceId = credential.deviceId;
    const expectedGeneration = credential.generation;
    opBusyRef.current.submitting = true;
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
      if (myGen !== opGenRef.current || !isSameLiveDeviceScope(expectedDeviceId, expectedGeneration)) {
        return;
      }
      setScannedQr(null);
      setPendingIntent(null);
      scanLockedRef.current = false;
      await refreshJournalAndBundle();
      hapticSuccess();
      setPairNotice({ tone: 'info', text: 'Đã lưu trên thiết bị (mã hóa cục bộ, chờ đồng bộ khi có mạng).' });
    } catch (error) {
      if (myGen !== opGenRef.current || !isSameLiveDeviceScope(expectedDeviceId, expectedGeneration)) {
        return;
      }
      setPairNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể ghi nhận dịch vụ ngoại tuyến.',
      });
    } finally {
      opBusyRef.current.submitting = false;
      if (myGen === opGenRef.current && isSameLiveDeviceScope(expectedDeviceId, expectedGeneration)) {
        setSubmitting(false);
      }
    }
  }

  function updateFormField(setter: (v: string) => void, value: string) {
    setter(value);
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
      setScannedQr(null);
      setPendingIntent(null);
      setCatalogError(null);
      hapticSuccess();
      setPairNotice({ tone: 'info', text: 'Đã kích hoạt thiết bị POS thành công.' });
    } catch (error) {
      setPairNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể kích hoạt thiết bị POS.',
      });
    } finally {
      setPairing(false);
    }
  }

  async function handleConfirmUnpair() {
    if (unpairLockRef.current) return;
    if (
      preparingOffline
      || submitting
      || reversing
      || acknowledgingSource
      || opBusyRef.current.preparing
      || opBusyRef.current.submitting
      || opBusyRef.current.reversing
      || opBusyRef.current.acknowledging
    ) {
      setConfirmUnpairOpen(false);
      setPairNotice({
        tone: 'error',
        text: 'Đang có thao tác POS đang xử lý (tải danh mục, ghi nhận hoặc hoàn tác). Vui lòng chờ hoàn tất trước khi hủy ghép nối.',
      });
      return;
    }
    unpairLockRef.current = true;
    try {
      const liveCred = usePosDeviceStore.getState().credential;
      const health = useTransactionJournalHealth.getState();
      if (!health.storageHealthy || journalError) {
        setConfirmUnpairOpen(false);
        setPairNotice({
          tone: 'error',
          text: 'Bộ nhớ nhật ký giao dịch cục bộ đang lỗi hoặc chưa đọc được. Không thể hủy ghép nối an toàn lúc này.',
        });
        return;
      }
      if (liveCred) {
        const expectedDeviceId = liveCred.deviceId;
        const expectedCredId = liveCred.credentialId;
        const expectedGen = liveCred.generation;
        try {
          // V5.1 R03: Re-read full device-scoped journal across ALL cruises before allowing local unpair.
          const allDeviceRecords = await listScopedJournalRecords({
            apiUrl: getApiUrl(),
            principalType: 'DEVICE',
            principalId: expectedDeviceId,
          });
          // Re-verify live credential scope after async read so a stale dialog never unpairs a new device.
          const postReadCred = usePosDeviceStore.getState().credential;
          if (
            !postReadCred
            || postReadCred.deviceId.toLowerCase() !== expectedDeviceId.toLowerCase()
            || postReadCred.credentialId !== expectedCredId
            || postReadCred.generation !== expectedGen
          ) {
            setConfirmUnpairOpen(false);
            return;
          }
          const blockingCount = allDeviceRecords.filter(
            r => isUnresolvedTxState(r.state) || r.state === 'NEEDS_REVIEW',
          ).length;
          if (blockingCount > 0) {
            setConfirmUnpairOpen(false);
            setPairNotice({
              tone: 'error',
              text: `Đang có ${blockingCount} giao dịch chưa đồng bộ, chưa xác nhận hoặc cần đối soát. Hãy xử lý xong trước khi hủy ghép nối.`,
            });
            return;
          }
        } catch {
          setConfirmUnpairOpen(false);
          setPairNotice({
            tone: 'error',
            text: 'Không thể kiểm tra nhật ký giao dịch cục bộ. Không thể hủy ghép nối an toàn lúc này.',
          });
          return;
        }
      }
      // V5.1 R03: Advance generation, reset busy flags, honor DeviceUnpairResult, and clear all transient POS state.
      opGenRef.current += 1;
      opBusyRef.current = { preparing: false, submitting: false, reversing: false, acknowledging: false };
      setPreparingOffline(false);
      setSubmitting(false);
      setReversing(false);
      setAcknowledgingSource(false);
      setConfirmUnpairOpen(false);
      setSettingsOpen(false);
      setPairNotice(null);
      setCatalogError(null);
      const unpairResult = await posDeviceActions.unpairLocal();
      setOfferingIdInput('');
      setProductIdInput('');
      setQuantityInput('1');
      setScannedQr(null);
      setPendingIntent(null);
      setOfflineBundle(null);
      setJournalCounts({ pending: 0, uncertain: 0, confirmed: 0, review: 0 });
      setUnresolvedRecords([]);
      setJournalError(null);
      setScannerOpen(false);
      setReverseTarget(null);
      setReverseReason('');
      scanLockedRef.current = false;
      if (!unpairResult.localCleared) {
        setPairNotice({
          tone: 'error',
          text: 'Đã ngắt quyền POS trong bộ nhớ nhưng xóa khóa cục bộ chưa hoàn tất. Hãy dùng nút Thử xóa khóa cục bộ lại.',
        });
      }
    } finally {
      unpairLockRef.current = false;
    }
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
    const freshNowMs = currentTimeMs();
    setNowMs(freshNowMs);
    const freshCatalog = evaluatePosCatalogReadiness({
      bundle: offlineBundle,
      credential,
      apiUrl: getApiUrl(),
      nowMs: freshNowMs,
    });
    const blockReason = getPosSelectionBlockReason({
      offeringsCount: offerings.length,
      selectedOffering,
      selectedProductId: productIdInput,
      catalogReady: freshCatalog.usableForNewCapture,
      quantityInput,
    });
    if (blockReason) {
      setPairNotice({ tone: 'error', text: blockReason });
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
        text: `Đã ghi nhận sử dụng dịch vụ thành công (mã #${shortId(view.id)}).`,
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

  const catalogReadiness = evaluatePosCatalogReadiness({
    bundle: offlineBundle,
    credential,
    apiUrl: getApiUrl(),
    nowMs,
  });
  const offerings = catalogReadiness.status === 'SCOPE_MISMATCH'
    ? []
    : (offlineBundle?.snapshot.payload.offerings ?? []);
  const selectedOffering = offerings.find(
    o => o.cruiseOfferingId.toLowerCase() === offeringIdInput.trim().toLowerCase(),
  ) ?? null;
  const selectedMenuItem = selectedOffering?.menuItems.find(
    m => m.enabled && m.productId.toLowerCase() === productIdInput.trim().toLowerCase(),
  ) ?? null;
  const selectionBlockReason = getPosSelectionBlockReason({
    offeringsCount: offerings.length,
    selectedOffering,
    selectedProductId: productIdInput,
    catalogReady: catalogReadiness.usableForNewCapture,
    quantityInput,
  });
  const qrPreview = scannedQr
    ? previewVerifiedQrFromSnapshot({
        bundle: catalogReadiness.status === 'SCOPE_MISMATCH' ? null : offlineBundle,
        qrToken: scannedQr,
        cruiseOfferingId: offeringIdInput || null,
        nowMs,
      })
    : null;

  const hasQueueAttention =
    journalCounts.pending > 0 || journalCounts.uncertain > 0 || journalCounts.review > 0 || Boolean(journalError);

  const connectionLabel = syncing
    ? 'Đang đồng bộ'
    : !isOnline
      ? 'Ngoại tuyến'
      : journalCounts.pending > 0
        ? `Chờ đồng bộ (${journalCounts.pending})`
        : 'Trực tuyến';

  const connectionTone = syncing
    ? 'info'
    : !isOnline || hasQueueAttention
      ? 'warning'
      : 'success';

  const catalogReadyLabel = catalogReadiness.label;
  const catalogReadyTone = catalogReadiness.tone;

  const headerSubtitle = deviceStatus === 'paired' && credential
    ? (offlineBundle
        ? `Chuyến ${offlineBundle.snapshot.payload.cruiseCode} · ${offerings.length} dịch vụ`
        : 'Chưa tải danh mục dịch vụ')
    : 'Kích hoạt thiết bị quầy dịch vụ';

  return (
    <PassengerScaffold
      surface="operational"
      title="OceVie POS"
      subtitle={headerSubtitle}
      onBack={() => router.replace('/login')}
      headerRight={
        deviceStatus === 'paired' ? (
          <StatusBadge label={connectionLabel} tone={connectionTone} live={isOnline && !hasQueueAttention} size="sm" />
        ) : undefined
      }>
      <ScrollView
        contentContainerStyle={[ui.content, isWide && styles.wideContent]}
        keyboardShouldPersistTaps="handled">
        {persistenceNotice && (
          <View style={styles.noticeWrap}>
            <StatusBanner
              tone={persistenceNotice.level === 'warning' ? 'error' : 'info'}
              message={persistenceNotice.message}
              action={
                persistenceNotice.retryAvailable ? (
                  <PassengerButton
                    label="Thử xóa khóa cục bộ lại"
                    variant="secondary"
                    onPress={() => {
                      void posDeviceActions.retryUnpairPersistence();
                    }}
                  />
                ) : undefined
              }
            />
          </View>
        )}

        {deviceStatus === 'restoring' ? (
          <View style={styles.loading}>
            <ActivityIndicator color={brand.navy} />
            <Text style={styles.captionText}>Đang kiểm tra trạng thái thiết bị POS…</Text>
          </View>
        ) : deviceStatus !== 'paired' || !credential ? (
          <View style={styles.card}>
            <SectionHeading title={deviceStatus === 'expired' ? 'Khóa thiết bị POS đã hết hạn' : 'Kích hoạt thiết bị POS'} />
            <Text style={styles.bodyText}>
              Chế độ POS độc lập chỉ dùng để ghi nhận quyền lợi dịch vụ tại quầy (không thu tiền/bán lẻ). Hãy nhận gói cấu hình từ Quản lý vận hành hoặc Quản lý tàu và dán vào bên dưới.
            </Text>
            {lastError && <StatusBanner tone="error" message={lastError} />}
            <OutlinedField
              label="Gói cấu hình thiết bị"
              icon="vpn_key"
              value={bootstrapJson}
              onChangeText={setBootstrapJson}
              placeholder='Dán nguyên văn gói cấu hình v1 từ quản lý…'
              multiline
              numberOfLines={4}
              rawCode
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
              label={pairing ? 'Đang kích hoạt thiết bị…' : 'Kích hoạt thiết bị POS'}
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
            {/* Compact operational status strip (separate connection vs catalog readiness — V5.0 F01 & F04) */}
            <View style={styles.contextStrip}>
              <View style={styles.contextInfo}>
                <View style={styles.contextBadgeRow}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {offlineBundle ? `Chuyến ${offlineBundle.snapshot.payload.cruiseCode}` : 'Chế độ quầy dịch vụ POS'}
                  </Text>
                  <StatusBadge label={catalogReadyLabel} tone={catalogReadyTone} size="sm" />
                </View>
                <Text style={styles.captionText} numberOfLines={1}>
                  Hạn khóa: {formatVietnamDateTime(credential.expiresAt)}
                  {journalCounts.pending > 0 ? ` · Chờ đồng bộ: ${journalCounts.pending}` : ''}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Mở cài đặt thiết bị và đồng bộ"
                onPress={() => {
                  hapticSelection();
                  setSettingsOpen(true);
                }}
                style={({ pressed }) => [styles.settingsBtn, pressed && { opacity: 0.78 }]}>
                <MaterialIcon name="vpn_key" color={tokens.colors.accent} size={20} />
                <Text style={styles.settingsBtnText}>Thiết bị</Text>
              </Pressable>
            </View>

            {journalError && <StatusBanner tone="error" message={journalError} />}

            {/* PRIMARY TASK CARD — IMMEDIATELY ABOVE THE FOLD */}
            <View style={styles.card}>
              <SectionHeading title="Ghi nhận sử dụng dịch vụ" />

              {pairNotice && (
                <StatusBanner
                  tone={pairNotice.tone === 'error' ? 'error' : 'success'}
                  animatedSuccess={pairNotice.tone === 'info'}
                  message={pairNotice.text}
                />
              )}

              {/* Service / Product selector from verified snapshot or explicit load button */}
              {offerings.length > 0 ? (
                <View style={styles.selectorGroup}>
                  <Text style={styles.fieldLabel}>1. Chọn dịch vụ tại quầy</Text>
                  <View style={styles.chipRow}>
                    {offerings.map(off => {
                      const active = offeringIdInput.toLowerCase() === off.cruiseOfferingId.toLowerCase();
                      return (
                        <Pressable
                          hitSlop={4}
                          key={off.cruiseOfferingId}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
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
                  </View>
                  {selectedOffering && selectedOffering.menuId !== null && selectedOffering.menuItems.filter(m => m.enabled).length === 0 && (
                    <Text style={styles.errorText}>
                      Thực đơn hiện không có món khả dụng — cập nhật danh mục/liên hệ quản lý.
                    </Text>
                  )}
                  {selectedOffering && selectedOffering.menuItems.filter(m => m.enabled).length > 0 && (
                    <View style={styles.selectorGroup}>
                      <Text style={styles.fieldLabel}>Chọn món / sản phẩm</Text>
                      <View style={styles.chipRow}>
                        {selectedOffering.menuItems.filter(m => m.enabled).map(mi => {
                          const active = productIdInput.toLowerCase() === mi.productId.toLowerCase();
                          return (
                            <Pressable
                              hitSlop={4}
                              key={mi.productId}
                              accessibilityRole="button"
                              accessibilityState={{ selected: active }}
                              onPress={() => {
                                hapticSelection();
                                updateFormField(setProductIdInput, mi.productId);
                              }}
                              style={[styles.chip, active && styles.chipActive]}>
                              <Text style={[styles.chipText, active && styles.chipTextActive]}>{mi.displayName}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  )}
                </View>
              ) : (
                <View style={styles.noticeBox}>
                  <Text style={styles.rowTitle}>Cần tải danh mục dịch vụ đã xác minh</Text>
                  <Text style={styles.captionText}>
                    {activeCruiseId
                      ? 'Tải danh mục đã ký xác minh từ máy chủ để chọn dịch vụ và món theo tên (hỗ trợ cả khi ngoại tuyến).'
                      : 'Thiết bị chưa được gắn chuyến đi đang hoạt động. Liên hệ quản lý vận hành để gán chuyến cho thiết bị POS.'}
                  </Text>
                  {catalogError && <Text style={styles.errorText}>{catalogError}</Text>}
                  <PassengerButton
                    label={
                      preparingOffline
                        ? 'Đang tải danh mục…'
                        : catalogError
                          ? 'Thử tải lại danh mục dịch vụ'
                          : 'Tải danh mục dịch vụ'
                    }
                    variant="secondary"
                    loading={preparingOffline}
                    disabled={preparingOffline || !activeCruiseId || !isOnline}
                    onPress={() => {
                      void handlePrepareOfflineSession();
                    }}
                  />
                </View>
              )}

              {productIdInput.trim().length > 0 && (
                <OutlinedField
                  label="Số lượng (1–100)"
                  icon="assignment_ind"
                  keyboardType="number-pad"
                  value={quantityInput}
                  onChangeText={v => updateFormField(setQuantityInput, v)}
                  onBlur={() => {}}
                  onSubmitEditing={() => {}}
                />
              )}

              {/* Step 2: QR Scanner with viewfinder overlay */}
              {scannerOpen && appActive && screenFocused ? (
                permission?.granted ? (
                  <View style={styles.scannerBox}>
                    <View style={styles.cameraFrame}>
                      <CameraView
                        style={styles.camera}
                        facing="back"
                        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                        onBarcodeScanned={({ data }) => handleQrDetected(data)}
                      />
                      <View pointerEvents="none" style={styles.viewfinderOverlay}>
                        <View style={styles.viewfinderBox} />
                        <Text style={styles.viewfinderHint}>Đưa mã QR hành khách vào khung ngắm</Text>
                      </View>
                    </View>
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
                  label={scannedQr ? 'Quét lại mã QR hành khách' : 'Quét QR hành khách'}
                  variant={scannedQr ? 'secondary' : 'filled'}
                  icon="qr_code_2"
                  disabled={submitting}
                  onPress={() => {
                    scanLockedRef.current = false;
                    setScannerOpen(true);
                  }}
                />
              )}

              {/* Step 3: Honest post-scan review & read-only snapshot preview (V5.0 F05) */}
              {scannedQr && (
                <View style={styles.noticeBox}>
                  {qrPreview?.status === 'MATCHED' ? (
                    <>
                      <View style={styles.contextBadgeRow}>
                        <Text style={styles.rowTitle}>
                          Hành khách: {qrPreview.displayInitials}
                        </Text>
                        <StatusBadge
                          label={checkinStatusLabel(qrPreview.checkinStatus)}
                          tone={qrPreview.checkinStatus.toUpperCase() === 'CHECKED_IN' ? 'success' : 'warning'}
                          size="sm"
                        />
                        {qrPreview.offeringEligible !== null && (
                          <StatusBadge
                            label={qrPreview.offeringEligible ? 'Đủ điều kiện dịch vụ' : 'Ngoài quyền lợi snapshot'}
                            tone={qrPreview.offeringEligible ? 'success' : 'warning'}
                            size="sm"
                          />
                        )}
                      </View>
                      <Text style={styles.captionText}>
                        Bản xem trước từ snapshot v{qrPreview.snapshotVersion} — máy chủ sẽ xác minh chính thức khi ghi nhận.
                      </Text>
                    </>
                  ) : qrPreview?.status === 'EXPIRED' ? (
                    <Text style={styles.errorText}>
                      Mã QR đã hết hạn theo snapshot v{qrPreview.snapshotVersion} — đề nghị hành khách làm mới thẻ QR.
                    </Text>
                  ) : qrPreview?.status === 'NOT_YET_ISSUED' ? (
                    <Text style={styles.errorText}>
                      Mã QR chưa có hiệu lực theo snapshot v{qrPreview.snapshotVersion}.
                    </Text>
                  ) : qrPreview?.status === 'NOT_FOUND' ? (
                    <Text style={styles.rowTitle}>
                      Không thấy mã QR trong snapshot v{qrPreview.snapshotVersion} — máy chủ sẽ xác minh chính thức khi gửi trực tuyến.
                    </Text>
                  ) : (
                    <Text style={styles.rowTitle}>Đã đọc mã QR — sẽ xác minh hành khách khi ghi nhận</Text>
                  )}
                  <Text style={styles.captionText}>
                    Dịch vụ: {selectedOffering?.offeringName ?? 'Chưa chọn'}
                    {selectedMenuItem ? ` · Món: ${selectedMenuItem.displayName} (×${quantityInput})` : ''}
                  </Text>
                  {selectionBlockReason && <Text style={styles.errorText}>{selectionBlockReason}</Text>}
                  {!isOnline && offlineBundle ? (
                    <PassengerButton
                      label={submitting ? 'Đang lưu mã hóa…' : 'Lưu sử dụng dịch vụ ngoại tuyến'}
                      loading={submitting}
                      disabled={submitting || Boolean(selectionBlockReason)}
                      onPress={() => {
                        void handleOfflineUsageCapture();
                      }}
                    />
                  ) : !pendingIntent ? (
                    <PassengerButton
                      label="Kiểm tra & khóa yêu cầu"
                      disabled={Boolean(selectionBlockReason)}
                      onPress={handlePrepareUsageIntent}
                    />
                  ) : (
                    <>
                      <Text style={styles.captionText}>
                        Mã giao dịch: #{shortId(pendingIntent.request.clientEventId)} · Số mục: {pendingIntent.request.items.length}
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
                    Yêu cầu trước chưa rõ kết quả (lỗi mạng hoặc máy chủ). Gửi lại đúng mã giao dịch gốc để tránh ghi trùng.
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
            </View>

            {/* Session History */}
            {confirmedUsages.length > 0 && (
              <View style={styles.card}>
                <SectionHeading title={`Lượt ghi nhận trong phiên (${confirmedUsages.length})`} />
                {confirmedUsages.map(u => (
                  <View key={u.id} style={styles.listRow}>
                    <Text style={styles.rowTitle}>
                      Sự kiện #{shortId(u.id)} {u.reversed ? '· Đã hoàn tác' : ''}
                    </Text>
                    <Text style={styles.captionText}>
                      {formatVietnamDateTime(u.occurredAt)}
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

      {/* Secondary Sheet: Device Info, Offline Queue/Sync, Reconciliation ACK & Safe Unpair */}
      <PassengerSheet
        visible={settingsOpen}
        title="Thiết bị POS & Đồng bộ"
        onClose={() => setSettingsOpen(false)}>
        {credential && (
          <View style={styles.section}>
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
              sessionExpiryLabel={offlineBundle ? formatVietnamDateTime(offlineBundle.session.captureValidUntil) : null}
              lastUpdatedLabel={offlineBundle ? new Date(offlineBundle.snapshot.verifiedAtMs).toLocaleTimeString('vi-VN') : null}
              lastSyncLabel={lastSyncAtMs ? new Date(lastSyncAtMs).toLocaleTimeString('vi-VN') : null}
              safeErrorMessage={journalError ?? lastSyncError}
              syncing={syncing}
              defaultExpanded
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

            <View style={styles.noticeBox}>
              <Text style={styles.rowTitle}>Thông tin thiết bị đã ghép nối</Text>
              <Text style={styles.captionText}>Mã thiết bị: #{shortId(credential.deviceId)}</Text>
              <Text style={styles.captionText}>Mã tàu: #{shortId(credential.shipId)}</Text>
              <Text style={styles.captionText}>Hạn khóa: {formatVietnamDateTime(credential.expiresAt)}</Text>
              {offlineBundle && (
                <Text style={styles.captionText}>
                  Snapshot v{offlineBundle.session.snapshotVersion} · Hạn tải lên: {formatVietnamDateTime(offlineBundle.session.uploadValidUntil)}
                </Text>
              )}
            </View>

            <PassengerButton
              label={preparingOffline ? 'Đang cập nhật snapshot…' : 'Cập nhật danh mục & snapshot ngoại tuyến'}
              variant="secondary"
              loading={preparingOffline}
              disabled={preparingOffline || !activeCruiseId || !isOnline}
              onPress={() => {
                void handlePrepareOfflineSession();
              }}
            />

            {isOnline && activeCruiseId && offlineBundle && (
              <View style={styles.noticeBox}>
                <Text style={styles.rowTitle}>Đối soát hoàn tất nguồn thiết bị</Text>
                <Text style={styles.captionText}>
                  Chỉ gửi ACK sau khi chuyến đi đã hoàn thành và toàn bộ giao dịch thiết bị đã đồng bộ.
                </Text>
                {journalCounts.confirmed === 0 && (
                  <PassengerButton
                    label={
                      zeroEventsConfirmed
                        ? '✓ Đã xác nhận phát sinh 0 sự kiện'
                        : 'Xác nhận thủ công phát sinh 0 sự kiện'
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
                  label={acknowledgingSource ? 'Đang gửi xác nhận…' : 'Xác nhận hoàn tất nguồn (ACK)'}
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
            )}

            <PassengerButton
              label="Hủy ghép nối cục bộ…"
              variant="secondary"
              onPress={() => setConfirmUnpairOpen(true)}
            />
          </View>
        )}
      </PassengerSheet>

      {/* P1-3: Explicit Destructive Confirmation Sheet for Local Unpair */}
      <PassengerSheet
        visible={confirmUnpairOpen}
        title="Xác nhận hủy ghép nối thiết bị POS"
        onClose={() => setConfirmUnpairOpen(false)}>
        <Text style={styles.bodyText}>
          Thao tác này sẽ xóa khóa thiết bị POS khỏi máy này và dừng chế độ quầy dịch vụ. Lưu ý: khóa trên máy chủ sẽ không bị thu hồi; nếu cần thu hồi hẳn, quản lý phải thu hồi từ mục Thiết bị POS.
        </Text>
        <PassengerButton
          label="Xác nhận hủy ghép nối cục bộ"
          onPress={() => {
            void handleConfirmUnpair();
          }}
        />
        <PassengerButton
          label="Giữ nguyên kết nối"
          variant="text"
          onPress={() => setConfirmUnpairOpen(false)}
        />
      </PassengerSheet>

      <PosReversalSheet
        target={reverseTarget}
        reason={reverseReason}
        onChangeReason={setReverseReason}
        reversing={reversing}
        onConfirm={() => {
          void handleConfirmReverse();
        }}
        onClose={() => setReverseTarget(null)}
      />
    </PassengerScaffold>
  );
}

function createPosStyles(tokens: DesignTokens) {
  const { colors, radii, space, typography, elevation } = tokens;
  const isDark = colors.scheme === 'dark';
  return StyleSheet.create({
    wideContent: {
      maxWidth: 720,
      alignSelf: 'center',
      width: '100%',
    },
    section: { gap: space.sm },
    noticeWrap: { marginBottom: space.sm },
    loading: { paddingVertical: space.xl, alignItems: 'center', gap: space.xs },
    contextStrip: {
      backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: isDark ? colors.glassBorder : colors.border,
      paddingHorizontal: space.md,
      paddingVertical: space.sm,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.sm,
      ...elevation.card,
    },
    contextInfo: { flex: 1, minWidth: 0, gap: 4 },
    contextBadgeRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: space.xs,
    },
    settingsBtn: {
      minHeight: 48,
      minWidth: 48,
      paddingHorizontal: space.sm,
      borderRadius: radii.md,
      backgroundColor: colors.accentSoft,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    settingsBtnText: { ...typography.caption, color: colors.accent, fontWeight: '700' },
    card: {
      backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
      borderRadius: radii.lg,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: isDark ? colors.glassBorder : colors.border,
      padding: space.md,
      gap: space.sm,
      marginBottom: space.sm,
      ...elevation.card,
    },
    selectorGroup: { gap: space.xs },
    fieldLabel: { ...typography.label, color: colors.textPrimary },
    noticeBox: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: radii.md,
      padding: space.sm,
      gap: space.xs,
    },
    scannerBox: { gap: space.xs },
    cameraFrame: {
      position: 'relative',
      width: '100%',
      height: 260,
      borderRadius: radii.md,
      overflow: 'hidden',
      backgroundColor: '#061523',
    },
    camera: { width: '100%', height: '100%' },
    viewfinderOverlay: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: 'center',
      justifyContent: 'center',
      padding: space.md,
      gap: space.sm,
    },
    viewfinderBox: {
      width: 176,
      height: 176,
      borderRadius: radii.md,
      borderWidth: 2.5,
      borderColor: colors.accentGold,
      backgroundColor: 'rgba(6, 21, 35, 0.14)',
    },
    viewfinderHint: {
      ...typography.caption,
      color: '#FFFFFF',
      fontWeight: '700',
      backgroundColor: 'rgba(6, 21, 35, 0.72)',
      paddingHorizontal: space.sm,
      paddingVertical: 4,
      borderRadius: radii.pill,
      overflow: 'hidden',
    },
    listRow: {
      paddingVertical: space.xs,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
      gap: 4,
    },
    rowTitle: { ...typography.bodyStrong, color: colors.textPrimary },
    bodyText: { ...typography.body, color: colors.textSecondary },
    captionText: { ...typography.caption, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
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
