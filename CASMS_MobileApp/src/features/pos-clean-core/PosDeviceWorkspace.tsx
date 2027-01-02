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
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';

import {
  SPRING_LAYOUT_TRANSITION,
  TactilePressable,
} from '@/components/motion/MotionPrimitives';
import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { OutlinedField } from '@/components/passenger/OutlinedField';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { brand } from '@/constants/ocevie';
import { type DesignTokens, StatusBadge, useThemeTokens } from '@/design-system';
import { ApiError, getApiUrl } from '@/lib/api';
import { checkinStatusLabel } from '@/lib/display-labels';
import { hapticError, hapticRecognition, hapticSelection, hapticSuccess, hapticWarning } from '@/lib/haptics';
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
import {
  buildPosCredentialScopeKey,
  describePosQuantityError,
  evaluateFinalPosSubmitGuard,
  nextAuthoritativeMotionEventId,
  posLifecycleCoordinator,
  stepPosQuantity,
  type FrozenNewCaptureContext,
  type PosGateBusyFlags,
} from './pos-operation-gate';
import { getPosSelectionBlockReason } from './pos-selection-guard';

type PosNotice = {
  kind: 'server_success' | 'saved_local' | 'info' | 'error';
  text: string;
  eventKey?: string;
};

const INITIAL_GATE_BUSY: PosGateBusyFlags = {
  preparing: false,
  submitting: false,
  reversing: false,
  acknowledging: false,
  syncingManual: false,
  syncingAutoDevice: false,
  unpairing: false,
  pairing: false,
  retryingUnpairPersistence: false,
  transitionActive: false,
  anyBusy: false,
};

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
  const reduced = useMotionPreference();
  const tokens = useThemeTokens();
  const styles = useMemo(() => createPosStyles(tokens), [tokens]);
  const deviceStatus = usePosDeviceStore(s => s.status);
  const credential = usePosDeviceStore(s => s.credential);
  const lastError = usePosDeviceStore(s => s.lastError);
  const persistenceNotice = usePosDeviceStore(s => s.persistenceNotice);
  const journalHealthy = useTransactionJournalHealth(s => s.storageHealthy);

  const lastUsageIntent = usePosIntentStore(s => s.lastUsageIntent);
  const lastDeviceReversal = usePosIntentStore(s => s.lastDeviceReversal);
  const confirmedUsages = usePosIntentStore(s => s.confirmedUsages);

  const [permission, requestPermission] = useCameraPermissions();
  const [appActive, setAppActive] = useState(true);
  const [screenFocused, setScreenFocused] = useState(true);

  const [bootstrapJson, setBootstrapJson] = useState('');
  const [scopedNotice, setScopedNotice] = useState<{ scopeKey: string; notice: PosNotice | null }>({
    scopeKey: '',
    notice: null,
  });

  const [scopedSelection, setScopedSelection] = useState<{
    scopeKey: string;
    offeringId: string;
    productId: string;
    quantity: string;
  }>({ scopeKey: '', offeringId: '', productId: '', quantity: '1' });
  const [scopedUi, setScopedUi] = useState<{
    scopeKey: string;
    catalogError: string | null;
    scannerOpen: boolean;
    scannedQr: string | null;
    pendingCapture: FrozenNewCaptureContext | null;
    settingsOpen: boolean;
    confirmUnpairOpen: boolean;
    reverseTarget: ServiceUsageView | null;
    reverseReason: string;
  }>({
    scopeKey: '',
    catalogError: null,
    scannerOpen: false,
    scannedQr: null,
    pendingCapture: null,
    settingsOpen: false,
    confirmUnpairOpen: false,
    reverseTarget: null,
    reverseReason: '',
  });

  const isOnline = useOfflineLifecycleStore(s => s.isOnline);
  const syncing = useOfflineLifecycleStore(s => s.syncing);
  const lastSyncAtMs = useOfflineLifecycleStore(s => s.lastSyncAtMs);
  const lastSyncError = useOfflineLifecycleStore(s => s.lastSyncError);
  const deviceSyncSummary = useOfflineLifecycleStore(s => s.deviceSyncSummary);

  // V5.3.1 R11/R16: Scope-keyed journal/bundle display state + out-of-order request ordinal.
  const [scopedJournal, setScopedJournal] = useState<{
    scopeKey: string;
    loaded: boolean;
    bundle: PersistedOfflineSessionBundle | null;
    counts: { pending: number; uncertain: number; confirmed: number; review: number };
    unresolved: JournalRecord[];
    error: string | null;
  }>({
    scopeKey: '',
    loaded: false,
    bundle: null,
    counts: { pending: 0, uncertain: 0, confirmed: 0, review: 0 },
    unresolved: [],
    error: null,
  });
  const journalLoadSeqRef = useRef(0);

  // V5.3 R09/R10: Shared module-level lifecycle coordinator + mirrored lock refs.
  const scanLockedRef = useRef(false);
  const screenFocusedRef = useRef(true);
  const appActiveRef = useRef(true);
  const unpairLockRef = useRef(false);
  const opBusyRef = useRef({ preparing: false, submitting: false, reversing: false, acknowledging: false });
  const [gateBusy, setGateBusy] = useState<PosGateBusyFlags>(INITIAL_GATE_BUSY);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const syncFlags = () => {
      const flags = posLifecycleCoordinator.getBusyFlags();
      unpairLockRef.current = flags.unpairing || flags.retryingUnpairPersistence;
      opBusyRef.current = {
        preparing: flags.preparing,
        submitting: flags.submitting,
        reversing: flags.reversing,
        acknowledging: flags.acknowledging,
      };
      setGateBusy(flags);
    };
    syncFlags();
    return posLifecycleCoordinator.subscribe(syncFlags);
  }, []);

  const preparingOffline = gateBusy.preparing;
  const submitting = gateBusy.submitting;
  const reversing = gateBusy.reversing;
  const acknowledgingSource = gateBusy.acknowledging;
  const unpairing = gateBusy.unpairing;
  const pairing = gateBusy.pairing;
  const syncingManual = gateBusy.syncingManual || gateBusy.syncingAutoDevice;
  const retryingUnpairPersistence = gateBusy.retryingUnpairPersistence;

  useFocusEffect(
    useCallback(() => {
      screenFocusedRef.current = true;
      setScreenFocused(true);
      // V5.2 R08: Immediately re-evaluate clock on focus instead of waiting up to 15s.
      setNowMs(Date.now());
      return () => {
        screenFocusedRef.current = false;
        setScreenFocused(false);
        setScopedUi(prev => ({ ...prev, scannerOpen: false, scannedQr: null, pendingCapture: null }));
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
        setScopedUi(prev => ({ ...prev, scannerOpen: false }));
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

  const [scopedZeroEventsConfirm, setScopedZeroEventsConfirm] = useState<{
    scopeKey: string;
    confirmed: boolean;
  }>({ scopeKey: '', confirmed: false });
  const ackReqGenRef = useRef(0);

  // V5.3 R11: Canonical scope key binding apiUrl, device, ship, credentialId, generation, and cruise.
  const credentialScopeKey = buildPosCredentialScopeKey(getApiUrl(), credential);
  const readLiveScopeKey = useCallback(
    () => buildPosCredentialScopeKey(getApiUrl(), usePosDeviceStore.getState().credential),
    [],
  );
  const offeringIdInput = scopedSelection.scopeKey === credentialScopeKey ? scopedSelection.offeringId : '';
  const productIdInput = scopedSelection.scopeKey === credentialScopeKey ? scopedSelection.productId : '';
  const quantityInput = scopedSelection.scopeKey === credentialScopeKey ? scopedSelection.quantity : '1';

  const uiMatchesScope = scopedUi.scopeKey === credentialScopeKey;
  const catalogError = uiMatchesScope ? scopedUi.catalogError : null;
  const scannerOpen = uiMatchesScope ? scopedUi.scannerOpen : false;
  const scannedQr = uiMatchesScope ? scopedUi.scannedQr : null;
  const pendingCapture = uiMatchesScope ? scopedUi.pendingCapture : null;
  const settingsOpen = uiMatchesScope ? scopedUi.settingsOpen : false;
  const confirmUnpairOpen = uiMatchesScope ? scopedUi.confirmUnpairOpen : false;
  const reverseTarget = uiMatchesScope ? scopedUi.reverseTarget : null;
  const reverseReason = uiMatchesScope ? scopedUi.reverseReason : '';

  const pairNotice = scopedNotice.scopeKey === credentialScopeKey ? scopedNotice.notice : null;
  function setPairNotice(next: PosNotice | null, explicitScopeKey?: string) {
    const targetScope = explicitScopeKey ?? credentialScopeKey;
    if (next && next.kind === 'server_success' && !next.eventKey) {
      setScopedNotice({
        scopeKey: targetScope,
        notice: { ...next, eventKey: nextAuthoritativeMotionEventId('pos-notice', targetScope) },
      });
      return;
    }
    setScopedNotice({ scopeKey: targetScope, notice: next });
  }

  const journalMatchesScope = scopedJournal.scopeKey === credentialScopeKey;
  const journalLoadedForScope = journalMatchesScope && scopedJournal.loaded;
  const offlineBundle = journalMatchesScope ? scopedJournal.bundle : null;
  const journalCounts = journalMatchesScope
    ? scopedJournal.counts
    : { pending: 0, uncertain: 0, confirmed: 0, review: 0 };
  const unresolvedRecords = journalMatchesScope ? scopedJournal.unresolved : [];
  const journalError = journalMatchesScope ? scopedJournal.error : null;
  const scopedDeviceSyncSummary =
    deviceSyncSummary && deviceSyncSummary.scopeKey === credentialScopeKey ? deviceSyncSummary : null;
  const syncSuccessEventKey =
    scopedDeviceSyncSummary?.status === 'CONFIRMED' ? scopedDeviceSyncSummary.eventId : null;

  function setOfflineBundleForScope(bundle: PersistedOfflineSessionBundle | null, targetScope = credentialScopeKey) {
    setScopedJournal(prev => {
      const same = prev.scopeKey === targetScope;
      return {
        scopeKey: targetScope,
        loaded: same ? prev.loaded : true,
        bundle,
        counts: same ? prev.counts : { pending: 0, uncertain: 0, confirmed: 0, review: 0 },
        unresolved: same ? prev.unresolved : [],
        error: same ? prev.error : null,
      };
    });
  }

  function updateScopedUi(patch: Partial<Omit<typeof scopedUi, 'scopeKey'>>) {
    setScopedUi(prev => {
      const base =
        prev.scopeKey === credentialScopeKey
          ? prev
          : {
              scopeKey: credentialScopeKey,
              catalogError: null,
              scannerOpen: false,
              scannedQr: null,
              pendingCapture: null,
              settingsOpen: false,
              confirmUnpairOpen: false,
              reverseTarget: null,
              reverseReason: '',
            };
      return { ...base, ...patch, scopeKey: credentialScopeKey };
    });
  }

  const setCatalogError = (v: string | null) => updateScopedUi({ catalogError: v });
  const setScannerOpen = (v: boolean) => updateScopedUi({ scannerOpen: v });
  const setScannedQr = (v: string | null) => updateScopedUi({ scannedQr: v });
  const setPendingCapture = (v: FrozenNewCaptureContext | null) => updateScopedUi({ pendingCapture: v });
  const setSettingsOpen = (v: boolean) => updateScopedUi({ settingsOpen: v });
  const setConfirmUnpairOpen = (v: boolean) => updateScopedUi({ confirmUnpairOpen: v });
  const setReverseTarget = (v: ServiceUsageView | null) => updateScopedUi({ reverseTarget: v });
  const setReverseReason = (v: string) => updateScopedUi({ reverseReason: v });

  function setOfferingIdInput(value: string) {
    setScopedSelection(prev => ({
      scopeKey: credentialScopeKey,
      offeringId: value,
      productId: prev.scopeKey === credentialScopeKey ? prev.productId : '',
      quantity: prev.scopeKey === credentialScopeKey ? prev.quantity : '1',
    }));
  }

  function setProductIdInput(value: string) {
    setScopedSelection(prev => ({
      scopeKey: credentialScopeKey,
      offeringId: prev.scopeKey === credentialScopeKey ? prev.offeringId : '',
      productId: value,
      quantity: prev.scopeKey === credentialScopeKey ? prev.quantity : '1',
    }));
  }

  function setQuantityInput(value: string) {
    setScopedSelection(prev => ({
      scopeKey: credentialScopeKey,
      offeringId: prev.scopeKey === credentialScopeKey ? prev.offeringId : '',
      productId: prev.scopeKey === credentialScopeKey ? prev.productId : '',
      quantity: value,
    }));
  }

  // V5.3 R09/R11: External scope sync clears old scoped operational locks immediately
  // while NEVER dropping an in-flight exclusive transition (UNPAIR/PAIR/RETRY_UNPAIR_PERSISTENCE).
  useEffect(() => {
    posLifecycleCoordinator.invalidateScope(credentialScopeKey);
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

  async function refreshJournalAndBundle() {
    const reqSeq = ++journalLoadSeqRef.current;
    const myGen = posLifecycleCoordinator.getGeneration();
    const expectedScope = credentialScopeKey;
    const result = await loadJournalAndBundle();
    if (
      reqSeq !== journalLoadSeqRef.current
      || myGen !== posLifecycleCoordinator.getGeneration()
      || readLiveScopeKey() !== expectedScope
    ) {
      return result;
    }
    setScopedJournal({
      scopeKey: expectedScope,
      loaded: true,
      bundle: result.bundle,
      counts: result.counts,
      unresolved: result.unresolved,
      error: result.error,
    });
    return result;
  }

  useEffect(() => {
    let cancelled = false;
    const reqSeq = ++journalLoadSeqRef.current;
    const myGen = posLifecycleCoordinator.getGeneration();
    const expectedScope = credentialScopeKey;
    void loadJournalAndBundle().then(result => {
      if (
        cancelled
        || reqSeq !== journalLoadSeqRef.current
        || myGen !== posLifecycleCoordinator.getGeneration()
        || readLiveScopeKey() !== expectedScope
      ) {
        return;
      }
      setScopedJournal({
        scopeKey: expectedScope,
        loaded: true,
        bundle: result.bundle,
        counts: result.counts,
        unresolved: result.unresolved,
        error: result.error,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [credentialScopeKey, loadJournalAndBundle, lastSyncAtMs, readLiveScopeKey]);

  async function handleAcknowledgeDeviceSource() {
    if (!offlineBundle || !credential) return;
    const liveScope = readLiveScopeKey();
    const expectedApiUrl = getApiUrl();
    const expectedDeviceId = credential.deviceId.toLowerCase();
    const expectedCredId = credential.credentialId;
    const expectedGen = credential.generation;
    const liveDev = usePosDeviceStore.getState();
    if (
      liveDev.status !== 'paired'
      || !liveDev.credential
      || liveDev.credential.expiresAtMs <= currentTimeMs()
      || liveDev.credential.deviceId.toLowerCase() !== expectedDeviceId
      || liveDev.credential.credentialId !== expectedCredId
      || liveDev.credential.generation !== expectedGen
      || offlineBundle.apiUrl !== expectedApiUrl
      || offlineBundle.session.cruiseId.toLowerCase() !== activeCruiseId.toLowerCase()
    ) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: 'Khóa thiết bị hoặc chuyến đi đã thay đổi. Không thể xác nhận hoàn tất nguồn.' });
      return;
    }
    const health = useTransactionJournalHealth.getState();
    if (!health.storageHealthy || !journalLoadedForScope || journalError || journalCounts.pending > 0 || journalCounts.uncertain > 0 || journalCounts.review > 0) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: 'Còn giao dịch thiết bị chưa hoàn tất hoặc lỗi lưu trữ; không thể gửi ACK.' });
      return;
    }
    const acq = posLifecycleCoordinator.acquire('ACK', liveScope);
    if (!acq.ok) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: acq.reason });
      return;
    }
    const { token } = acq;
    const ackGen = ++ackReqGenRef.current;
    setPairNotice(null);
    try {
      const view = await acknowledgeSourceCompletion({
        bundle: offlineBundle,
        cruiseStatus: 'COMPLETED',
        zeroEventsConfirmedByOperator: journalCounts.confirmed === 0 ? zeroEventsConfirmed : undefined,
        expectedCredentialId: expectedCredId,
        expectedCredentialGeneration: expectedGen,
      });
      if (ackGen !== ackReqGenRef.current || !posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      hapticSuccess();
      setPairNotice({
        kind: 'server_success',
        text: `Đã xác nhận hoàn tất nguồn thiết bị POS (${view.reconciledEventCount} sự kiện · ${view.cruiseSyncStatus}).`,
      });
    } catch (error) {
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      hapticError();
      setPairNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể xác nhận hoàn tất nguồn thiết bị POS.',
      });
    } finally {
      posLifecycleCoordinator.release(token);
    }
  }

  async function handlePrepareOfflineSession() {
    if (!activeCruiseId || !credential) return;
    const liveScope = readLiveScopeKey();
    const acq = posLifecycleCoordinator.acquire('PREPARE', liveScope);
    if (!acq.ok) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: acq.reason });
      return;
    }
    const { token } = acq;
    setPairNotice(null);
    setCatalogError(null);
    try {
      const bundle = await prepareVerifiedOfflineSession({ mode: 'DEVICE', cruiseId: activeCruiseId });
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      setOfflineBundleForScope(bundle, liveScope);
      setPendingCapture(null);
      setNowMs(currentTimeMs());
      setCatalogError(null);
      hapticSelection();
      setPairNotice({
        kind: 'info',
        text: `Đã tải danh mục & snapshot ngoại tuyến v${bundle.session.snapshotVersion} (hạn ghi nhận: ${formatVietnamDateTime(bundle.session.captureValidUntil)}).`,
      });
    } catch (error) {
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      const message = error instanceof ApiError
        ? (error.status ? `Lỗi tải danh mục (HTTP ${error.status}): ${error.message}` : error.message)
        : 'Không thể tải danh mục và phiên ngoại tuyến.';
      hapticError();
      setCatalogError(message);
      setPairNotice({ kind: 'error', text: message });
    } finally {
      posLifecycleCoordinator.release(token);
    }
  }

  async function handleOfflineUsageCapture() {
    if (!offlineBundle || !scannedQr || !credential) return;
    const liveScope = readLiveScopeKey();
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
      hapticWarning();
      setPairNotice({ kind: 'error', text: blockReason });
      return;
    }
    const acq = posLifecycleCoordinator.acquire('OFFLINE_CAPTURE', liveScope);
    if (!acq.ok) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: acq.reason });
      return;
    }
    const { token } = acq;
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
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      setScannedQr(null);
      setPendingCapture(null);
      scanLockedRef.current = false;
      await refreshJournalAndBundle();
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      // M08: Local-only save uses distinct light haptic & local-save notice (never server-success Lottie).
      hapticRecognition();
      setPairNotice({
        kind: 'saved_local',
        text: 'Đã lưu cục bộ trên thiết bị (chờ đồng bộ máy chủ khi có mạng).',
      });
    } catch (error) {
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      hapticError();
      setPairNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể ghi nhận dịch vụ ngoại tuyến.',
      });
    } finally {
      posLifecycleCoordinator.release(token);
    }
  }

  function updateFormField(setter: (v: string) => void, value: string) {
    setter(value);
    if (pendingCapture) setPendingCapture(null);
  }

  async function handlePairFromPayload() {
    const liveScope = readLiveScopeKey();
    const acq = posLifecycleCoordinator.acquire('PAIR', liveScope);
    if (!acq.ok) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: acq.reason });
      return;
    }
    const { token } = acq;
    setPairNotice(null);
    let completed = false;
    try {
      const parsed = parseDeviceBootstrapPayload(bootstrapJson.trim());
      await posDeviceActions.pair(parsed);
      const nextScope = readLiveScopeKey();
      posLifecycleCoordinator.completeTransition(token, nextScope);
      completed = true;
      setBootstrapJson('');
      setScannedQr(null);
      setPendingCapture(null);
      setCatalogError(null);
      hapticSuccess();
      setPairNotice({ kind: 'server_success', text: 'Đã kích hoạt thiết bị POS thành công.' }, nextScope);
    } catch (error) {
      hapticError();
      setPairNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể kích hoạt thiết bị POS.',
      });
    } finally {
      if (!completed) posLifecycleCoordinator.release(token);
    }
  }

  async function handleRetryUnpairPersistence() {
    const liveScope = readLiveScopeKey();
    const acq = posLifecycleCoordinator.acquire('RETRY_UNPAIR_PERSISTENCE', liveScope);
    if (!acq.ok) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: acq.reason });
      return;
    }
    const { token } = acq;
    let completed = false;
    try {
      await posDeviceActions.retryUnpairPersistence();
      const nextScope = readLiveScopeKey();
      posLifecycleCoordinator.completeTransition(token, nextScope);
      completed = true;
    } catch (error) {
      hapticError();
      setPairNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'Thử xóa khóa cục bộ chưa thành công.',
      });
    } finally {
      if (!completed) posLifecycleCoordinator.release(token);
    }
  }

  async function handleConfirmUnpair() {
    const liveScope = readLiveScopeKey();
    // V5.3 R09: Acquire exclusive UNPAIR transition BEFORE any async journal read.
    // External invalidateScope('') while SecureStore is pending CANNOT release this token.
    const acq = posLifecycleCoordinator.acquire('UNPAIR', liveScope);
    if (!acq.ok) {
      setConfirmUnpairOpen(false);
      hapticWarning();
      setPairNotice({ kind: 'error', text: acq.reason });
      return;
    }
    const { token } = acq;
    let completed = false;
    try {
      const liveCred = usePosDeviceStore.getState().credential;
      const health = useTransactionJournalHealth.getState();
      if (!health.storageHealthy || journalError) {
        setConfirmUnpairOpen(false);
        hapticError();
        setPairNotice({
          kind: 'error',
          text: 'Bộ nhớ nhật ký giao dịch cục bộ đang lỗi hoặc chưa đọc được. Không thể hủy ghép nối an toàn lúc này.',
        });
        return;
      }
      if (liveCred) {
        const expectedDeviceId = liveCred.deviceId;
        const expectedCredId = liveCred.credentialId;
        const expectedGen = liveCred.generation;
        try {
          const allDeviceRecords = await listScopedJournalRecords({
            apiUrl: getApiUrl(),
            principalType: 'DEVICE',
            principalId: expectedDeviceId,
          });
          if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) {
            setConfirmUnpairOpen(false);
            return;
          }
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
            hapticWarning();
            setPairNotice({
              kind: 'error',
              text: `Đang có ${blockingCount} giao dịch chưa đồng bộ, chưa xác nhận hoặc cần đối soát. Hãy xử lý xong trước khi hủy ghép nối.`,
            });
            return;
          }
        } catch {
          setConfirmUnpairOpen(false);
          hapticError();
          setPairNotice({
            kind: 'error',
            text: 'Không thể kiểm tra nhật ký giao dịch cục bộ. Không thể hủy ghép nối an toàn lúc này.',
          });
          return;
        }
      }
      setConfirmUnpairOpen(false);
      setSettingsOpen(false);
      setPairNotice(null);
      setCatalogError(null);
      const unpairResult = await posDeviceActions.unpairLocal();
      const postUnpairScope = readLiveScopeKey();
      posLifecycleCoordinator.completeTransition(token, postUnpairScope);
      completed = true;
      scanLockedRef.current = false;
      if (!unpairResult.localCleared) {
        hapticError();
        setPairNotice(
          {
            kind: 'error',
            text: 'Đã ngắt quyền POS trong bộ nhớ nhưng xóa khóa cục bộ chưa hoàn tất. Hãy dùng nút Thử xóa khóa cục bộ lại.',
          },
          postUnpairScope,
        );
      }
    } finally {
      if (!completed) posLifecycleCoordinator.release(token);
    }
  }

  function handleQrDetected(rawData: string) {
    if (scanLockedRef.current || !screenFocusedRef.current || !appActiveRef.current) return;
    try {
      const validatedQr = validateOpaqueQrToken(rawData);
      scanLockedRef.current = true;
      setScannerOpen(false);
      setScannedQr(validatedQr);
      setPendingCapture(null);
      setPairNotice(null);
      // M09: Scan recognition feedback is distinct from authoritative server confirmation.
      hapticRecognition();
    } catch {
      hapticWarning();
      setPairNotice({ kind: 'error', text: 'Mã QR không hợp lệ hoặc không phải mã hành khách OceVie.' });
    }
  }

  function handlePrepareUsageIntent() {
    setPairNotice(null);
    if (!scannedQr) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: 'Vui lòng quét mã QR hành khách trước khi xác nhận.' });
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
    if (blockReason || !offlineBundle || !credential) {
      hapticWarning();
      setPairNotice({
        kind: 'error',
        text: blockReason ?? 'Danh mục dịch vụ chưa sẵn sàng. Hãy cập nhật danh mục trước.',
      });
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
      hapticSelection();
      setPendingCapture({
        intent,
        scopeKey: readLiveScopeKey(),
        snapshotVersion: offlineBundle.session.snapshotVersion,
        cruiseId: activeCruiseId,
        offeringId: offeringIdInput.trim(),
        productId: productIdInput.trim(),
        quantityInput,
      });
    } catch (error) {
      hapticWarning();
      setPairNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'Thông tin ghi nhận dịch vụ chưa hợp lệ.',
      });
    }
  }

  async function handleSubmitNewIntent(frozen: FrozenNewCaptureContext) {
    const freshNowMs = currentTimeMs();
    setNowMs(freshNowMs);
    const liveCred = usePosDeviceStore.getState().credential;
    const liveApiUrl = getApiUrl();
    // V5.2 R07: Re-verify catalog freshness (exact nowMs >= captureValidUntil), scope, and selection at final commit.
    const guard = evaluateFinalPosSubmitGuard({
      mode: 'NEW_CAPTURE',
      frozen,
      liveCredential: liveCred,
      liveBundle: offlineBundle,
      liveApiUrl,
      nowMs: freshNowMs,
    });
    if (!guard.allowed) {
      if (guard.invalidateIntent) {
        setPendingCapture(null);
      }
      hapticWarning();
      setPairNotice({ kind: 'error', text: guard.reason });
      return;
    }

    const liveScope = readLiveScopeKey();
    const acq = posLifecycleCoordinator.acquire('SUBMIT_NEW', liveScope);
    if (!acq.ok) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: acq.reason });
      return;
    }
    const { token } = acq;
    setPairNotice(null);
    try {
      const view = await submitServiceUsageIntent(frozen.intent);
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      setScannedQr(null);
      setPendingCapture(null);
      scanLockedRef.current = false;
      await refreshJournalAndBundle();
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      // M07: Authoritative server confirmation -> one-shot OceVie Lottie + success haptic.
      hapticSuccess();
      setPairNotice({
        kind: 'server_success',
        text: `Đã ghi nhận sử dụng dịch vụ thành công (mã #${shortId(view.id)}).`,
      });
    } catch (error) {
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      hapticError();
      setPairNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể ghi nhận sử dụng dịch vụ.',
      });
    } finally {
      posLifecycleCoordinator.release(token);
    }
  }

  async function handleRetryPriorUncertainIntent(intentToRetry: FrozenUsageIntent) {
    const freshNowMs = currentTimeMs();
    setNowMs(freshNowMs);
    const liveCred = usePosDeviceStore.getState().credential;
    const liveApiUrl = getApiUrl();
    const liveScope = readLiveScopeKey();
    // V5.2/V5.3 R07: Lawful retry of prior durable UNCERTAIN event uses exact same clientEventId & frozen payload.
    const guard = evaluateFinalPosSubmitGuard({
      mode: 'RETRY_PRIOR_DURABLE',
      expectedScopeKey: credentialScopeKey,
      expectedCruiseId: intentToRetry.request.cruiseId,
      liveCredential: liveCred,
      liveApiUrl,
      nowMs: freshNowMs,
    });
    if (!guard.allowed) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: guard.reason });
      return;
    }

    const acq = posLifecycleCoordinator.acquire('RETRY_UNCERTAIN', liveScope);
    if (!acq.ok) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: acq.reason });
      return;
    }
    const { token } = acq;
    setPairNotice(null);
    try {
      const view = await submitServiceUsageIntent(intentToRetry);
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      await refreshJournalAndBundle();
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      hapticSuccess();
      setPairNotice({
        kind: 'server_success',
        text: `Đã xác nhận lại giao dịch trước thành công (mã #${shortId(view.id)}).`,
      });
    } catch (error) {
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      hapticError();
      setPairNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'Gửi lại giao dịch trước chưa thành công.',
      });
    } finally {
      posLifecycleCoordinator.release(token);
    }
  }

  async function handleConfirmReverse() {
    if (!reverseTarget) return;
    const liveScope = readLiveScopeKey();
    const acq = posLifecycleCoordinator.acquire('REVERSE', liveScope);
    if (!acq.ok) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: acq.reason });
      return;
    }
    const { token } = acq;
    const targetId = reverseTarget.id;
    const reasonText = reverseReason;
    setPairNotice(null);
    try {
      const intent = createReversalIntent(targetId, reasonText, 'device');
      await submitReversalIntent(intent);
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      setReverseTarget(null);
      setReverseReason('');
      // M07: Authoritative server reversal confirmed -> one-shot OceVie Lottie + success haptic.
      hapticSuccess();
      setPairNotice({ kind: 'server_success', text: 'Đã hoàn tác sự kiện sử dụng dịch vụ trên máy chủ.' });
    } catch (error) {
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      hapticError();
      setPairNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể hoàn tác sự kiện sử dụng dịch vụ.',
      });
    } finally {
      posLifecycleCoordinator.release(token);
    }
  }

  // V5.3 R10: Guarded uncertain reversal retry (exact original intent, never swallows errors).
  async function handleRetryUncertainReversal() {
    if (!lastDeviceReversal || lastDeviceReversal.state !== 'uncertain') return;
    const liveCred = usePosDeviceStore.getState().credential;
    const freshNowMs = currentTimeMs();
    setNowMs(freshNowMs);
    if (!liveCred || liveCred.expiresAtMs <= freshNowMs) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: 'Khóa thiết bị POS đã hết hạn hoặc chưa ghép nối; không thể gửi lại hoàn tác.' });
      return;
    }
    const liveScope = readLiveScopeKey();
    const acq = posLifecycleCoordinator.acquire('RETRY_REVERSAL', liveScope);
    if (!acq.ok) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: acq.reason });
      return;
    }
    const { token } = acq;
    setPairNotice(null);
    try {
      await submitReversalIntent(lastDeviceReversal.intent);
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      await refreshJournalAndBundle();
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      hapticSuccess();
      setPairNotice({ kind: 'server_success', text: 'Đã gửi lại và xác nhận hoàn tác sự kiện trên máy chủ.' });
    } catch (error) {
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      hapticError();
      setPairNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'Gửi lại yêu cầu hoàn tác chưa thành công.',
      });
    } finally {
      posLifecycleCoordinator.release(token);
    }
  }

  // V5.3.1 R10/R16: Guarded durable journal retry through unified coordinator.
  async function handleRetryJournalRecord(localTxId: string) {
    const liveScope = readLiveScopeKey();
    const acq = posLifecycleCoordinator.acquire('RETRY_JOURNAL', liveScope);
    if (!acq.ok) {
      hapticWarning();
      setPairNotice({ kind: 'error', text: acq.reason });
      return;
    }
    const { token } = acq;
    try {
      await retryUnresolvedServiceUsageFromJournal(localTxId);
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      await refreshJournalAndBundle();
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      hapticSuccess();
      setPairNotice({ kind: 'server_success', text: 'Đã gửi lại và xác nhận giao dịch trên máy chủ.' });
    } catch (err) {
      if (!posLifecycleCoordinator.isCurrent(token, readLiveScopeKey())) return;
      hapticError();
      setPairNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Gửi lại giao dịch chưa thành công.',
      });
      await refreshJournalAndBundle();
    } finally {
      posLifecycleCoordinator.release(token);
    }
  }

  // V5.3.1 F05/F09 (R10/R16): Domain-owned manual sync (offline-lifecycle acquires MANUAL_SYNC once — zero nested deadlock).
  async function handleManualSync() {
    const expectedScope = readLiveScopeKey();
    const myGen = posLifecycleCoordinator.getGeneration();
    try {
      await triggerForegroundOfflineSync({ manual: true });
      if (myGen !== posLifecycleCoordinator.getGeneration() || readLiveScopeKey() !== expectedScope) return;
      const summary = useOfflineLifecycleStore.getState().deviceSyncSummary;
      await refreshJournalAndBundle();
      if (myGen !== posLifecycleCoordinator.getGeneration() || readLiveScopeKey() !== expectedScope) return;
      if (summary && summary.scopeKey === expectedScope) {
        if (summary.status === 'CONFLICT') {
          hapticWarning();
          setPairNotice({ kind: 'error', text: summary.error ?? 'Đang có thao tác POS khác đang xử lý.' });
        } else if (summary.status === 'AUTH_HALTED' || summary.status === 'FAILED') {
          hapticError();
          setPairNotice({ kind: 'error', text: summary.error ?? 'Đồng bộ thiết bị chưa thành công.' });
        } else if (summary.status === 'CONFIRMED') {
          hapticSuccess();
        }
      }
    } catch (err) {
      if (myGen !== posLifecycleCoordinator.getGeneration() || readLiveScopeKey() !== expectedScope) return;
      hapticError();
      setPairNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Đồng bộ thủ công chưa thành công.',
      });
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
                    label={retryingUnpairPersistence ? 'Đang thử xóa khóa cục bộ…' : 'Thử xóa khóa cục bộ lại'}
                    variant="secondary"
                    loading={retryingUnpairPersistence}
                    disabled={retryingUnpairPersistence || gateBusy.anyBusy}
                    onPress={() => {
                      void handleRetryUnpairPersistence();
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
                tone={pairNotice.kind === 'error' ? 'error' : pairNotice.kind === 'server_success' ? 'success' : 'info'}
                icon={pairNotice.kind === 'saved_local' ? 'assignment_ind' : undefined}
                animatedSuccess={pairNotice.kind === 'server_success'}
                eventKey={pairNotice.eventKey}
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
                  tone={pairNotice.kind === 'error' ? 'error' : pairNotice.kind === 'server_success' ? 'success' : 'info'}
                  icon={pairNotice.kind === 'saved_local' ? 'assignment_ind' : undefined}
                  animatedSuccess={pairNotice.kind === 'server_success'}
                  eventKey={pairNotice.eventKey}
                  message={pairNotice.text}
                />
              )}

              {/* Service / Product selector from verified snapshot or explicit load/refresh block */}
              {catalogReadiness.usableForNewCapture && offerings.length > 0 ? (
                <Animated.View layout={reduced ? undefined : SPRING_LAYOUT_TRANSITION} style={styles.selectorGroup}>
                  <Text style={styles.fieldLabel}>1. Chọn dịch vụ tại quầy</Text>
                  <View style={styles.chipRow}>
                    {offerings.map(off => {
                      const active = offeringIdInput.toLowerCase() === off.cruiseOfferingId.toLowerCase();
                      return (
                        <TactilePressable
                          hitSlop={4}
                          key={off.cruiseOfferingId}
                          accessibilityRole="button"
                          accessibilityLabel={off.offeringName}
                          accessibilityState={{ selected: active, disabled: submitting || unpairing }}
                          disabled={submitting || unpairing}
                          haptic="selection"
                          scaleTo={0.97}
                          onPress={() => {
                            updateFormField(setOfferingIdInput, off.cruiseOfferingId);
                            setProductIdInput('');
                          }}
                          style={[styles.chip, active && styles.chipActive]}>
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>{off.offeringName}</Text>
                        </TactilePressable>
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
                      <Text style={styles.fieldLabel}>2. Chọn món / sản phẩm</Text>
                      <View style={styles.chipRow}>
                        {selectedOffering.menuItems.filter(m => m.enabled).map(mi => {
                          const active = productIdInput.toLowerCase() === mi.productId.toLowerCase();
                          return (
                            <TactilePressable
                              hitSlop={4}
                              key={mi.productId}
                              accessibilityRole="button"
                              accessibilityLabel={mi.displayName}
                              accessibilityState={{ selected: active, disabled: submitting || unpairing }}
                              disabled={submitting || unpairing}
                              haptic="selection"
                              scaleTo={0.97}
                              onPress={() => {
                                updateFormField(setProductIdInput, mi.productId);
                              }}
                              style={[styles.chip, active && styles.chipActive]}>
                              <Text style={[styles.chipText, active && styles.chipTextActive]}>{mi.displayName}</Text>
                            </TactilePressable>
                          );
                        })}
                      </View>
                    </View>
                  )}
                </Animated.View>
              ) : (
                <View style={styles.noticeBox}>
                  <Text style={styles.rowTitle}>{catalogReadiness.label}</Text>
                  <Text style={styles.captionText}>
                    {!activeCruiseId
                      ? 'Thiết bị chưa được gắn chuyến đi đang hoạt động. Liên hệ quản lý vận hành để gán chuyến cho thiết bị POS.'
                      : !isOnline
                        ? 'Thiết bị đang ngoại tuyến nên chưa thể tải mới danh mục từ máy chủ. Khi có mạng trở lại, hãy bấm cập nhật danh mục.'
                        : catalogReadiness.detail ?? 'Tải danh mục đã ký xác minh từ máy chủ để chọn dịch vụ và món theo tên (hỗ trợ cả khi ngoại tuyến).'}
                  </Text>
                  {catalogError && <Text style={styles.errorText}>{catalogError}</Text>}
                  <PassengerButton
                    label={
                      preparingOffline
                        ? 'Đang tải danh mục…'
                        : catalogError || catalogReadiness.status === 'EXPIRED'
                          ? 'Cập nhật lại danh mục dịch vụ'
                          : 'Tải danh mục dịch vụ'
                    }
                    variant="secondary"
                    loading={preparingOffline}
                    disabled={preparingOffline || unpairing || !activeCruiseId || !isOnline}
                    onPress={() => {
                      void handlePrepareOfflineSession();
                    }}
                  />
                </View>
              )}

              {catalogReadiness.usableForNewCapture && productIdInput.trim().length > 0 && (() => {
                const qtyError = describePosQuantityError(quantityInput);
                const parsedQty = /^\d+$/.test(quantityInput.trim()) ? Number.parseInt(quantityInput.trim(), 10) : null;
                const minusDisabled = submitting || unpairing || (parsedQty !== null && parsedQty <= 1);
                const plusDisabled = submitting || unpairing || (parsedQty !== null && parsedQty >= 100);
                return (
                  <View style={styles.selectorGroup}>
                    <Text style={styles.fieldLabel}>3. Số lượng (1–100)</Text>
                    <View style={styles.stepperRow}>
                      <TactilePressable
                        accessibilityRole="button"
                        accessibilityLabel="Giảm số lượng"
                        accessibilityState={{ disabled: minusDisabled }}
                        disabled={minusDisabled}
                        haptic="selection"
                        scaleTo={0.95}
                        onPress={() => updateFormField(setQuantityInput, stepPosQuantity(quantityInput, -1))}
                        style={[styles.stepperBtn, minusDisabled && styles.stepperBtnDisabled]}>
                        <Text style={[styles.stepperBtnText, minusDisabled && styles.stepperBtnTextDisabled]}>−</Text>
                      </TactilePressable>
                      <TextInput
                        accessibilityLabel="Số lượng món từ 1 đến 100"
                        keyboardType="number-pad"
                        value={quantityInput}
                        editable={!submitting && !unpairing}
                        onChangeText={v => updateFormField(setQuantityInput, v)}
                        style={[styles.stepperInput, qtyError && styles.stepperInputError]}
                        maxLength={4}
                        selectTextOnFocus
                      />
                      <TactilePressable
                        accessibilityRole="button"
                        accessibilityLabel="Tăng số lượng"
                        accessibilityState={{ disabled: plusDisabled }}
                        disabled={plusDisabled}
                        haptic="selection"
                        scaleTo={0.95}
                        onPress={() => updateFormField(setQuantityInput, stepPosQuantity(quantityInput, 1))}
                        style={[styles.stepperBtn, plusDisabled && styles.stepperBtnDisabled]}>
                        <Text style={[styles.stepperBtnText, plusDisabled && styles.stepperBtnTextDisabled]}>+</Text>
                      </TactilePressable>
                    </View>
                    {qtyError ? <Text style={styles.errorText}>{qtyError}</Text> : null}
                  </View>
                );
              })()}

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
                      disabled={submitting || unpairing || Boolean(selectionBlockReason)}
                      onPress={() => {
                        void handleOfflineUsageCapture();
                      }}
                    />
                  ) : !pendingCapture ? (
                    <PassengerButton
                      label="Kiểm tra & khóa yêu cầu"
                      disabled={submitting || unpairing || Boolean(selectionBlockReason)}
                      onPress={handlePrepareUsageIntent}
                    />
                  ) : (
                    <>
                      <Text style={styles.captionText}>
                        Mã giao dịch mới: #{shortId(pendingCapture.intent.request.clientEventId)} · Snapshot v{pendingCapture.snapshotVersion} · Số mục: {pendingCapture.intent.request.items.length}
                      </Text>
                      <PassengerButton
                        label={submitting ? 'Đang gửi lên máy chủ…' : 'Xác nhận ghi nhận dịch vụ'}
                        loading={submitting}
                        disabled={submitting || unpairing}
                        onPress={() => {
                          void handleSubmitNewIntent(pendingCapture);
                        }}
                      />
                    </>
                  )}
                </View>
              )}

              {lastUsageIntent?.state === 'uncertain' && (
                <View style={styles.noticeBox}>
                  <Text style={styles.errorText}>
                    Giao dịch trước chưa rõ kết quả (#{shortId(lastUsageIntent.intent.request.clientEventId)}). Gửi lại đúng mã giao dịch gốc để tránh ghi trùng.
                  </Text>
                  <PassengerButton
                    label={submitting ? 'Đang gửi lại giao dịch trước…' : 'Gửi lại đúng giao dịch trước'}
                    variant="secondary"
                    loading={submitting}
                    disabled={submitting || unpairing}
                    onPress={() => {
                      void handleRetryPriorUncertainIntent(lastUsageIntent.intent);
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
                  label={reversing ? 'Đang gửi lại hoàn tác…' : 'Gửi lại đúng yêu cầu hoàn tác'}
                  variant="secondary"
                  loading={reversing}
                  disabled={reversing || unpairing}
                  onPress={() => {
                    void handleRetryUncertainReversal();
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
                syncing || syncingManual
                  ? 'SYNCING'
                  : !isOnline
                    ? 'OFFLINE'
                    : journalCounts.review > 0
                      ? 'NEEDS_REVIEW'
                      : journalCounts.uncertain > 0
                        ? 'UNCERTAIN'
                        : journalCounts.pending > 0
                          ? 'SAVED_ON_DEVICE'
                          : syncSuccessEventKey
                            ? 'SYNCED'
                            : 'ONLINE'
              }
              pendingCount={journalCounts.pending}
              uncertainCount={journalCounts.uncertain}
              confirmedCount={journalCounts.confirmed}
              reviewRequiredCount={journalCounts.review}
              journalUnavailable={Boolean(journalError) || !journalHealthy || !journalLoadedForScope}
              syncSuccessEventKey={syncSuccessEventKey}
              sessionExpiryLabel={offlineBundle ? formatVietnamDateTime(offlineBundle.session.captureValidUntil) : null}
              lastUpdatedLabel={offlineBundle ? new Date(offlineBundle.snapshot.verifiedAtMs).toLocaleTimeString('vi-VN') : null}
              lastSyncLabel={lastSyncAtMs ? new Date(lastSyncAtMs).toLocaleTimeString('vi-VN') : null}
              safeErrorMessage={journalError ?? lastSyncError}
              syncing={syncing || syncingManual}
              defaultExpanded
              unresolvedItems={unresolvedRecords.map(r => ({
                localTxId: r.localTxId,
                label: r.operationKind === 'ONLINE_SERVICE_USAGE' ? 'Ghi nhận dịch vụ trực tuyến' : r.operationKind,
                state: r.state,
                canRetry: r.operationKind === 'ONLINE_SERVICE_USAGE' && isOnline && !submitting && !unpairing,
                onRetry:
                  r.operationKind === 'ONLINE_SERVICE_USAGE'
                    ? () => {
                        void handleRetryJournalRecord(r.localTxId);
                      }
                    : undefined,
              }))}
              onManualRetry={() => {
                void handleManualSync();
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
              disabled={gateBusy.anyBusy}
              onPress={() => setConfirmUnpairOpen(true)}
            />
          </View>
        )}
      </PassengerSheet>

      {/* P1-3 + V5.2 R06: Explicit Destructive Confirmation Sheet for Local Unpair */}
      <PassengerSheet
        visible={confirmUnpairOpen}
        title="Xác nhận hủy ghép nối thiết bị POS"
        dismissible={!unpairing}
        onClose={() => setConfirmUnpairOpen(false)}>
        <Text style={styles.bodyText}>
          Thao tác này sẽ xóa khóa thiết bị POS khỏi máy này và dừng chế độ quầy dịch vụ. Lưu ý: khóa trên máy chủ sẽ không bị thu hồi; nếu cần thu hồi hẳn, quản lý phải thu hồi từ mục Thiết bị POS.
        </Text>
        <PassengerButton
          label={unpairing ? 'Đang kiểm tra & hủy ghép nối…' : 'Xác nhận hủy ghép nối cục bộ'}
          loading={unpairing}
          disabled={unpairing}
          onPress={() => {
            void handleConfirmUnpair();
          }}
        />
        <PassengerButton
          label="Giữ nguyên kết nối"
          variant="text"
          disabled={unpairing}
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
    stepperRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
    },
    stepperBtn: {
      width: 48,
      height: 48,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperBtnDisabled: {
      backgroundColor: colors.disabled,
      borderColor: colors.divider,
    },
    stepperBtnText: {
      fontSize: 22,
      lineHeight: 26,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    stepperBtnTextDisabled: {
      color: colors.disabledText,
    },
    stepperInput: {
      minWidth: 84,
      height: 48,
      borderRadius: radii.md,
      borderWidth: 1.5,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surface,
      color: colors.textPrimary,
      textAlign: 'center',
      fontSize: 18,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
      paddingHorizontal: space.sm,
    },
    stepperInputError: {
      borderColor: colors.status.error.fg,
    },
    errorText: { ...typography.caption, color: colors.status.error.fg },
    infoText: { ...typography.caption, color: colors.status.success.fg },
  });
}
