import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { SlidingSegmentedControl } from '@/components/motion/MotionPrimitives';
import { OutlinedField } from '@/components/passenger/OutlinedField';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { EmptyState, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { spacing } from '@/constants/ocevie';
import { type DesignTokens, StatusBadge, useThemeTokens } from '@/design-system';
import { authActions, useAuth } from '@/features/auth/session-store';
import { resolveOperationalGuardDecision } from '@/features/auth/passenger-guard-decision';
import { workspaceRoleLabel } from '@/features/auth/workspace-navigation';
import { ApiError, getApiUrl } from '@/lib/api';
import {
  attendanceStatusLabel,
  checkinStatusLabel,
  cruiseStatusLabel,
  passengerStatusLabel,
  posDeviceStatusLabel,
} from '@/lib/display-labels';
import { hapticSelection, hapticSuccess } from '@/lib/haptics';
import { OfflineStatusPanel } from '@/features/offline-clean-core/OfflineStatusPanel';
import { buildOfflineOperationalViewModel } from '@/features/offline-clean-core/offline-workspace-viewmodel';
import {
  captureOfflineAttendance,
  captureOfflineCheckIn,
} from '@/features/offline-clean-core/offline-capture';
import {
  triggerForegroundOfflineSync,
  useOfflineLifecycleStore,
} from '@/features/offline-clean-core/offline-lifecycle';
import {
  canCreateHumanOfflineSession,
  listRetainedOfflineSessions,
  loadPersistedOfflineSession,
  prepareVerifiedOfflineSession,
  type PersistedOfflineSessionBundle,
} from '@/features/offline-clean-core/offline-session-api';
import {
  acknowledgeSourceCompletion,
  buildReconciliationContextKey,
  fetchCruiseSyncStatus,
  type CruiseSyncStatusView,
} from '@/features/offline-clean-core/source-reconciliation';
import {
  isUnresolvedTxState,
  listScopedJournalRecords,
  useTransactionJournalHealth,
  type JournalRecord,
} from '@/features/offline-clean-core/transaction-journal';

import { posDeviceActions, usePosDeviceStore } from './device-credential-store';
import { buildPosCredentialScopeKey, posLifecycleCoordinator } from './pos-operation-gate';
import {
  checkInCruisePassenger,
  createAttendanceIntent,
  hydrateUnresolvedOperationsFromJournal,
  listCruiseManifestPassengers,
  listCruiseOfferings,
  listCruiseWindows,
  listOperationalCruises,
  resolveOperationalCapabilities,
  retryUnresolvedAttendanceFromJournal,
  submitAttendanceIntent,
  useOperationsIntentStore,
  type FrozenAttendanceIntent,
  type ManifestPassengerEntry,
  type OperationalCruiseSummary,
  type OperationalOfferingSummary,
  type OperationalWindowSummary,
} from './operations-api';
import { validateOpaqueQrToken } from './pos-device-api';
import {
  buildLocalBootstrapTransferJson,
  filterEligibleProvisioningCruises,
  listOperationalShips,
  listShipPosDevices,
  parseStrictTtlHours,
  provisionPosDeviceCredential,
  revokePosDeviceCredential,
  type DeviceCredentialResponse,
  type OperationalPosDeviceSummary,
  type OperationalShipSummary,
} from './pos-provisioning-api';

import {
  CheckinConfirmSheet,
  ProvisionDeviceConfirmSheet,
  RevokeDeviceConfirmSheet,
  type ImmutableCheckinConfirm,
  type ImmutableProvisionConfirm,
  type ImmutableRevokeDeviceConfirm,
} from './OperationsModals';

type OpsTab = 'checkin' | 'attendance' | 'provisioning';

/**
 * FIX-18: Wrapper keyed by (apiUrl, userId, signedInAt) so switching accounts or environments
 * guarantees complete unmount/reset of all manifest, catalog, selection, and credential state.
 */
export function OperationsWorkspace() {
  const session = useAuth(s => s.session);
  const mode = useAuth(s => s.mode);
  const offlineResumedSession = useAuth(s => s.offlineResumedSession);
  const active = session ?? (mode === 'offline' ? offlineResumedSession : null);
  const sessionKey = active ? `${getApiUrl()}:${active.user.id}:${active.signedInAt}:${mode}` : 'anon';
  return <OperationsWorkspaceContent key={sessionKey} />;
}

function OperationsWorkspaceContent() {
  const router = useRouter();
  const tokens = useThemeTokens();
  const styles = useMemo(() => createOpsStyles(tokens), [tokens]);
  const status = useAuth(s => s.status);
  const mode = useAuth(s => s.mode);
  const liveSession = useAuth(s => s.session);
  const offlineResumedSession = useAuth(s => s.offlineResumedSession);
  const offlineAuthority = useAuth(s => s.offlineAuthority);
  const guardDecision = resolveOperationalGuardDecision(
    { status, mode, session: liveSession, offlineResumedSession, offlineAuthority },
    role => resolveOperationalCapabilities(role).canAccessWorkspace,
  );
  const session = guardDecision === 'allow-live' ? liveSession : guardDecision === 'allow-offline' ? offlineResumedSession : null;
  const caps = useMemo(() => resolveOperationalCapabilities(session?.user.role), [session?.user.role]);

  const defaultTab: OpsTab = caps.canCheckIn
    ? 'checkin'
    : caps.canRecordAttendance
      ? 'attendance'
      : 'provisioning';
  const [activeTab, setActiveTab] = useState<OpsTab>(defaultTab);
  const [notice, setNotice] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  // FIX-R08: Named operational catalog state
  const [cruises, setCruises] = useState<OperationalCruiseSummary[]>([]);
  const [selectedCruiseId, setSelectedCruiseId] = useState<string | null>(null);
  const [offerings, setOfferings] = useState<OperationalOfferingSummary[]>([]);
  const [windows, setWindows] = useState<OperationalWindowSummary[]>([]);
  const [selectedOfferingId, setSelectedOfferingId] = useState<string | null>(null);
  const [selectedWindowId, setSelectedWindowId] = useState<string | null>(null);

  // Check-in manifest state (strictly bound to selectedCruiseId)
  const [manifest, setManifest] = useState<ManifestPassengerEntry[]>([]);
  const [searchText, setSearchText] = useState('');
  const [loadingManifest, setLoadingManifest] = useState(false);
  const [checkinConfirm, setCheckinConfirm] = useState<ImmutableCheckinConfirm | null>(null);
  const [checkinNote, setCheckinNote] = useState('');
  const [checkingIn, setCheckingIn] = useState(false);
  const manifestAbortRef = useRef<AbortController | null>(null);
  const manifestRequestSeqRef = useRef(0);
  const uncertainCheckins = useOperationsIntentStore(s => s.uncertainCheckins);

  // Attendance camera & intent state
  const [permission, requestPermission] = useCameraPermissions();
  const [appActive, setAppActive] = useState(true);
  const [screenFocused, setScreenFocused] = useState(true);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedQr, setScannedQr] = useState<string | null>(null);
  const [pendingAttendance, setPendingAttendance] = useState<FrozenAttendanceIntent | null>(null);
  const [submittingAttendance, setSubmittingAttendance] = useState(false);
  const lastAttendanceIntent = useOperationsIntentStore(s => s.lastAttendanceIntent);
  const scanLockedRef = useRef(false);
  const screenFocusedRef = useRef(true);
  const appActiveRef = useRef(true);

  // FIX-R07 & FIX-R08 & FIX-06 & V5.1 R02: Named ship/device/voyage provisioning with immutable frozen target
  const [ships, setShips] = useState<OperationalShipSummary[]>([]);
  const [selectedShipId, setSelectedShipId] = useState<string | null>(null);
  const [provisionCruiseId, setProvisionCruiseId] = useState<string | null>(null);
  const [devices, setDevices] = useState<OperationalPosDeviceSummary[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [devicesError, setDevicesError] = useState<string | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [ttlHours, setTtlHours] = useState('24');
  const [confirmProvisionTarget, setConfirmProvisionTarget] = useState<ImmutableProvisionConfirm | null>(null);
  const [confirmRevokeDeviceTarget, setConfirmRevokeDeviceTarget] = useState<ImmutableRevokeDeviceConfirm | null>(null);
  const [provisioning, setProvisioning] = useState(false);
  const [issuedCredential, setIssuedCredential] = useState<{
    credential: DeviceCredentialResponse;
    frozenCruiseId: string;
    frozenCruiseCode: string;
    actorUserId: string;
  } | null>(null);
  const [showTransferJson, setShowTransferJson] = useState(false);

  // FIX-08, FIX-10, FIX-17: Real offline session preparation & durable journal status
  const isOnline = useOfflineLifecycleStore(s => s.isOnline);
  const syncing = useOfflineLifecycleStore(s => s.syncing);
  const lastSyncAtMs = useOfflineLifecycleStore(s => s.lastSyncAtMs);
  const lastSyncError = useOfflineLifecycleStore(s => s.lastSyncError);
  const [offlineBundle, setOfflineBundle] = useState<PersistedOfflineSessionBundle | null>(null);
  const [preparedBundles, setPreparedBundles] = useState<PersistedOfflineSessionBundle[]>([]);
  const [allJournalRecords, setAllJournalRecords] = useState<JournalRecord[]>([]);
  const [unresolvedRecords, setUnresolvedRecords] = useState<JournalRecord[]>([]);
  const [journalError, setJournalError] = useState<string | null>(null);
  const [preparingOffline, setPreparingOffline] = useState(false);
  const [journalCounts, setJournalCounts] = useState({ pending: 0, uncertain: 0, confirmed: 0, review: 0 });
  const [scopedServerSyncStatus, setScopedServerSyncStatus] = useState<{
    scopeKey: string;
    view: CruiseSyncStatusView;
  } | null>(null);
  const [checkingSyncStatus, setCheckingSyncStatus] = useState(false);
  const [acknowledgingSource, setAcknowledgingSource] = useState(false);
  const [scopedZeroEventsConfirm, setScopedZeroEventsConfirm] = useState<{
    scopeKey: string;
    confirmed: boolean;
  }>({ scopeKey: '', confirmed: false });
  const syncStatusReqGenRef = useRef(0);
  const ackReqGenRef = useRef(0);

  const sessionKey = session ? `${getApiUrl()}:${session.user.id}:${session.signedInAt}` : 'anon';
  const currentReconcileScopeKey = session && selectedCruiseId
    ? buildReconciliationContextKey({
        apiUrl: getApiUrl(),
        sourceType: 'HUMAN',
        actorUserId: session.user.id,
        sessionSignedInAt: session.signedInAt,
        cruiseId: selectedCruiseId,
      })
    : '';
  const serverSyncStatus =
    scopedServerSyncStatus && scopedServerSyncStatus.scopeKey === currentReconcileScopeKey
      ? scopedServerSyncStatus.view
      : null;
  const zeroEventsConfirmed =
    scopedZeroEventsConfirm.scopeKey === currentReconcileScopeKey && scopedZeroEventsConfirm.confirmed;

  const loadHumanJournalAndBundle = useCallback(async () => {
    if (!session || (guardDecision !== 'allow-live' && guardDecision !== 'allow-offline')) return null;
    const apiUrl = getApiUrl();
    try {
      if (guardDecision === 'allow-live') {
        await hydrateUnresolvedOperationsFromJournal();
      }
      const records = await listScopedJournalRecords({
        apiUrl,
        principalType: 'HUMAN',
        principalId: session.user.id,
        cruiseId: selectedCruiseId ?? undefined,
      });
      const counts = {
        pending: records.filter(r => r.state === 'READY' || r.state === 'SENDING').length,
        uncertain: records.filter(r => r.state === 'UNCERTAIN' || r.state === 'RECONCILIATION_REQUIRED').length,
        confirmed: records.filter(r => r.state === 'CONFIRMED').length,
        review: records.filter(r => r.state === 'NEEDS_REVIEW').length,
      };
      const unresolved = records.filter(r => isUnresolvedTxState(r.state));
      const allPrepared = await listRetainedOfflineSessions(apiUrl, 'HUMAN', session.user.id).catch(() => []);
      const bundle = selectedCruiseId
        ? await loadPersistedOfflineSession(apiUrl, 'HUMAN', session.user.id, selectedCruiseId).catch(() => null)
        : allPrepared[0] ?? null;
      return { counts, records, unresolved, allPrepared, bundle, error: null as string | null };
    } catch (err) {
      return {
        counts: { pending: 0, uncertain: 0, confirmed: 0, review: 0 },
        records: [] as JournalRecord[],
        unresolved: [] as JournalRecord[],
        allPrepared: [] as PersistedOfflineSessionBundle[],
        bundle: null as PersistedOfflineSessionBundle | null,
        error: err instanceof ApiError ? err.message : 'Không thể đọc nhật ký vận hành cục bộ.',
      };
    }
  }, [guardDecision, selectedCruiseId, session]);

  const refreshHumanJournalAndBundle = useCallback(async () => {
    const result = await loadHumanJournalAndBundle();
    if (!result) return;
    setJournalCounts(result.counts);
    setAllJournalRecords(result.records);
    setUnresolvedRecords(result.unresolved);
    setPreparedBundles(result.allPrepared);
    setOfflineBundle(result.bundle);
    setJournalError(result.error);
  }, [loadHumanJournalAndBundle]);

  useEffect(() => {
    let cancelled = false;
    void loadHumanJournalAndBundle().then(result => {
      if (cancelled || !result) return;
      setJournalCounts(result.counts);
      setAllJournalRecords(result.records);
      setUnresolvedRecords(result.unresolved);
      setPreparedBundles(result.allPrepared);
      setOfflineBundle(result.bundle);
      setJournalError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [loadHumanJournalAndBundle, lastSyncAtMs]);

  const offlineViewModel = useMemo(
    () => (offlineBundle ? buildOfflineOperationalViewModel(offlineBundle, allJournalRecords) : null),
    [allJournalRecords, offlineBundle],
  );

  async function handlePrepareHumanOffline() {
    if (preparingOffline || !selectedCruiseId) return;
    setPreparingOffline(true);
    setNotice(null);
    try {
      const bundle = await prepareVerifiedOfflineSession({ mode: 'HUMAN', cruiseId: selectedCruiseId });
      setOfflineBundle(bundle);
      setNotice({
        tone: 'info',
        text: `Đã chuẩn bị snapshot ngoại tuyến v${bundle.session.snapshotVersion} cho chuyến đi.`,
      });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể chuẩn bị phiên ngoại tuyến.',
      });
    } finally {
      setPreparingOffline(false);
    }
  }

  useFocusEffect(
    useCallback(() => {
      screenFocusedRef.current = true;
      setScreenFocused(true);
      return () => {
        screenFocusedRef.current = false;
        setScreenFocused(false);
        setScannerOpen(false);
        setScannedQr(null);
        setPendingAttendance(null);
        setIssuedCredential(null);
        setShowTransferJson(false);
        setConfirmProvisionTarget(null);
        setConfirmRevokeDeviceTarget(null);
        scanLockedRef.current = false;
      };
    }, []),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      const active = next === 'active';
      appActiveRef.current = active;
      setAppActive(active);
      if (!active) {
        setScannerOpen(false);
        scanLockedRef.current = false;
      }
    });
    return () => sub.remove();
  }, []);

  // FIX-R09: Load authorized cruises/ships & cancel on session change or unmount.
  useEffect(() => {
    if (status !== 'authenticated' || !session || !caps.canAccessWorkspace) return;
    const ac = new AbortController();
    void listOperationalCruises(ac.signal).then(setCruises).catch(() => {});
    if (caps.canProvisionDevice) {
      void listOperationalShips(ac.signal).then(setShips).catch(() => {});
    }
    return () => {
      ac.abort();
      manifestAbortRef.current?.abort();
    };
  }, [caps.canAccessWorkspace, caps.canProvisionDevice, session, sessionKey, status]);

  // Load offerings & windows when selectedCruiseId changes for attendance.
  useEffect(() => {
    if (!selectedCruiseId || !caps.canRecordAttendance) return;
    const ac = new AbortController();
    void Promise.all([
      listCruiseOfferings(selectedCruiseId, ac.signal),
      listCruiseWindows(selectedCruiseId, ac.signal),
    ])
      .then(([offs, wins]) => {
        if (ac.signal.aborted) return;
        setOfferings(offs);
        setWindows(wins);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [caps.canRecordAttendance, selectedCruiseId]);

  // Load POS devices when selectedShipId changes.
  useEffect(() => {
    if (!selectedShipId || !caps.canProvisionDevice) return;
    const ac = new AbortController();
    void listShipPosDevices(selectedShipId, ac.signal)
      .then(list => {
        if (ac.signal.aborted) return;
        setDevices(list);
        setDevicesError(null);
      })
      .catch(err => {
        if (ac.signal.aborted) return;
        setDevices([]);
        setDevicesError(err instanceof ApiError ? err.message : 'Không thể tải danh sách thiết bị POS.');
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoadingDevices(false);
      });
    return () => ac.abort();
  }, [caps.canProvisionDevice, selectedShipId]);

  async function handleCheckServerSyncStatus() {
    if (!selectedCruiseId || !session || !isOnline || guardDecision !== 'allow-live' || checkingSyncStatus) return;
    const reqGen = ++syncStatusReqGenRef.current;
    const expectedApiUrl = getApiUrl();
    const expectedUserId = session.user.id.toLowerCase();
    const expectedSignedInAt = session.signedInAt;
    const expectedCruiseId = selectedCruiseId.toLowerCase();
    const expectedScopeKey = buildReconciliationContextKey({
      apiUrl: expectedApiUrl,
      sourceType: 'HUMAN',
      actorUserId: expectedUserId,
      sessionSignedInAt: expectedSignedInAt,
      cruiseId: expectedCruiseId,
    });
    setCheckingSyncStatus(true);
    setNotice(null);
    try {
      const view = await fetchCruiseSyncStatus({
        cruiseId: selectedCruiseId,
        authMode: 'HUMAN',
        expectedActorUserId: session.user.id,
        expectedSignedInAt: session.signedInAt,
      });
      // PRE-F02: Discard late response if cruise, principal, session generation, or API origin changed while in flight.
      const live = useAuth.getState();
      if (
        reqGen !== syncStatusReqGenRef.current
        || getApiUrl() !== expectedApiUrl
        || live.status !== 'authenticated'
        || live.mode === 'offline'
        || !live.session
        || live.session.user.id.toLowerCase() !== expectedUserId
        || live.session.signedInAt !== expectedSignedInAt
        || view.cruiseId.toLowerCase() !== expectedCruiseId
      ) {
        return;
      }
      setScopedServerSyncStatus({ scopeKey: expectedScopeKey, view });
      setNotice({
        tone: 'info',
        text: `Trạng thái chuyến trên máy chủ: ${view.cruiseStatus} · Đồng bộ: ${view.syncStatus} (${view.reconciledSourceCount}/${view.totalSourceCount} nguồn).`,
      });
    } catch (error) {
      if (reqGen !== syncStatusReqGenRef.current) return;
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể kiểm tra trạng thái đối soát trên máy chủ.',
      });
    } finally {
      if (reqGen === syncStatusReqGenRef.current) setCheckingSyncStatus(false);
    }
  }

  async function handleAcknowledgeSource() {
    if (!offlineBundle || !serverSyncStatus || !session || acknowledgingSource) return;
    const live = useAuth.getState();
    const expectedApiUrl = getApiUrl();
    const expectedUserId = session.user.id.toLowerCase();
    const expectedSignedInAt = session.signedInAt;
    const expectedCruiseId = offlineBundle.session.cruiseId.toLowerCase();
    if (
      live.status !== 'authenticated'
      || live.mode === 'offline'
      || !live.session
      || live.session.expiresAt <= Date.now()
      || live.session.user.id.toLowerCase() !== expectedUserId
      || live.session.signedInAt !== expectedSignedInAt
      || offlineBundle.apiUrl !== expectedApiUrl
      || expectedCruiseId !== serverSyncStatus.cruiseId.toLowerCase()
    ) {
      setNotice({ tone: 'error', text: 'Phạm vi phiên hoặc chuyến đi đã thay đổi. Vui lòng kiểm tra lại trạng thái máy chủ trước khi xác nhận.' });
      return;
    }
    const health = useTransactionJournalHealth.getState();
    if (!health.storageHealthy || journalError || journalCounts.pending > 0 || journalCounts.uncertain > 0 || journalCounts.review > 0) {
      setNotice({ tone: 'error', text: 'Còn giao dịch chưa hoàn tất hoặc kho lưu trữ chưa sẵn sàng; không thể gửi ACK.' });
      return;
    }
    if (serverSyncStatus.cruiseStatus.trim().toUpperCase() !== 'COMPLETED') {
      setNotice({ tone: 'error', text: 'Chỉ được xác nhận hoàn tất nguồn khi máy chủ báo chuyến đã COMPLETED.' });
      return;
    }
    const ackGen = ++ackReqGenRef.current;
    setAcknowledgingSource(true);
    setNotice(null);
    try {
      const view = await acknowledgeSourceCompletion({
        bundle: offlineBundle,
        cruiseStatus: serverSyncStatus.cruiseStatus,
        zeroEventsConfirmedByOperator: journalCounts.confirmed === 0 ? zeroEventsConfirmed : undefined,
        expectedSessionSignedInAt: expectedSignedInAt,
      });
      if (ackGen !== ackReqGenRef.current) return;
      setNotice({
        tone: 'info',
        text: `Đã xác nhận hoàn tất nguồn (${view.reconciledEventCount} sự kiện · ${view.cruiseSyncStatus}).`,
      });
    } catch (error) {
      if (ackGen !== ackReqGenRef.current) return;
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể xác nhận hoàn tất nguồn dữ liệu.',
      });
    } finally {
      if (ackGen === ackReqGenRef.current) setAcknowledgingSource(false);
    }
  }

  async function handleOfflineAttendanceDirect() {
    if (!offlineBundle || !session || !selectedOfferingId || !selectedWindowId || !scannedQr) {
      setNotice({ tone: 'error', text: 'Vui lòng chọn hoạt động, khung giờ từ snapshot và quét mã QR hành khách.' });
      return;
    }
    setSubmittingAttendance(true);
    setNotice(null);
    try {
      await captureOfflineAttendance({
        bundle: offlineBundle,
        humanRole: session.user.role,
        cruiseOfferingId: selectedOfferingId,
        offeringWindowId: selectedWindowId,
        qrToken: scannedQr,
      });
      setScannedQr(null);
      await refreshHumanJournalAndBundle();
      setNotice({ tone: 'info', text: 'Đã lưu điểm danh ngoại tuyến trên thiết bị (chờ đồng bộ).' });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể lưu điểm danh ngoại tuyến.',
      });
    } finally {
      setSubmittingAttendance(false);
    }
  }

  const filteredOfflinePassengers = useMemo(() => {
    if (!offlineViewModel) return [];
    const q = searchText.trim().toLowerCase();
    if (!q) return offlineViewModel.passengers;
    return offlineViewModel.passengers.filter(p => p.displayInitials.toLowerCase().includes(q));
  }, [offlineViewModel, searchText]);

  const offlineSelectedOffering = offlineViewModel?.offerings.find(o => o.cruiseOfferingId === selectedOfferingId) ?? null;

  if ((guardDecision !== 'allow-live' && guardDecision !== 'allow-offline') || !session || !caps.canAccessWorkspace) {
    return (
      <PassengerScaffold title="Không gian vận hành">
        <View style={ui.content}>
          <EmptyState
            title="Không có quyền truy cập vận hành"
            description="Tài khoản hiện tại không thuộc vai trò vận hành được cấp phép cho check-in, điểm danh hoặc cấp khóa thiết bị POS."
          />
          <PassengerButton label="Quay lại" variant="secondary" onPress={() => router.replace('/loading')} />
        </View>
      </PassengerScaffold>
    );
  }

  const selectedCruise = cruises.find(c => c.id === selectedCruiseId) ?? null;
  const selectedOffering = offerings.find(o => o.id === selectedOfferingId) ?? null;
  const offeringWindows = windows.filter(w => !selectedOfferingId || w.cruiseOfferingId === selectedOfferingId);
  const selectedShip = ships.find(s => s.id === selectedShipId) ?? null;
  const selectedDevice = devices.find(d => d.id === selectedDeviceId) ?? null;

  function handleSelectCruise(cruiseId: string) {
    manifestAbortRef.current?.abort();
    manifestRequestSeqRef.current += 1;
    syncStatusReqGenRef.current += 1;
    ackReqGenRef.current += 1;
    setLoadingManifest(false);
    setCheckingSyncStatus(false);
    setAcknowledgingSource(false);
    setScopedServerSyncStatus(null);
    setScopedZeroEventsConfirm({ scopeKey: '', confirmed: false });
    setSelectedCruiseId(cruiseId);
    // FIX-R09 + FIX-05: Clear old manifest, loading state, dialog, offering, window & QR when changing cruise.
    setManifest([]);
    setCheckinConfirm(null);
    setOfferings([]);
    setWindows([]);
    setSelectedOfferingId(null);
    setSelectedWindowId(null);
    setScannedQr(null);
    setPendingAttendance(null);
    setNotice(null);
  }

  const filteredManifest = manifest.filter(item => {
    if (selectedCruiseId && item.cruiseId.toLowerCase() !== selectedCruiseId.toLowerCase()) return false;
    const q = searchText.trim().toLowerCase();
    if (!q) return true;
    return (
      item.fullName.toLowerCase().includes(q)
      || item.bookingCode.toLowerCase().includes(q)
      || (item.cabinCode ?? '').toLowerCase().includes(q)
    );
  });

  async function handleLoadManifest() {
    if (!selectedCruiseId || loadingManifest) return;
    manifestAbortRef.current?.abort();
    const ac = new AbortController();
    manifestAbortRef.current = ac;
    const reqSeq = ++manifestRequestSeqRef.current;
    const targetCruiseId = selectedCruiseId;
    setLoadingManifest(true);
    setNotice(null);
    try {
      const rows = await listCruiseManifestPassengers(targetCruiseId, ac.signal);
      if (ac.signal.aborted || reqSeq !== manifestRequestSeqRef.current) return;
      setManifest(rows);
      setNotice({ tone: 'info', text: `Đã tải ${rows.length} hành khách trên chuyến đi.` });
    } catch (error) {
      if (ac.signal.aborted || reqSeq !== manifestRequestSeqRef.current) return;
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể tải danh sách hành khách.',
      });
    } finally {
      if (reqSeq === manifestRequestSeqRef.current) setLoadingManifest(false);
    }
  }

  async function handleConfirmCheckin(immutable: ImmutableCheckinConfirm) {
    if (checkingIn) return;
    const paxState = immutable.entry.passengerStatus.trim().toUpperCase();
    if (immutable.entry.checkinStatus === 'CHECKED_IN' || (paxState !== 'CONFIRMED' && paxState !== 'ACTIVE')) {
      setCheckinConfirm(null);
      setNotice({ tone: 'error', text: 'Hành khách không đủ điều kiện check-in (trạng thái đã hủy hoặc không hợp lệ).' });
      return;
    }
    setCheckingIn(true);
    setNotice(null);
    try {
      if (!isOnline && offlineBundle && session) {
        await captureOfflineCheckIn({
          bundle: offlineBundle,
          humanRole: session.user.role,
          bookingPassengerId: immutable.entry.bookingPassengerId,
          note: checkinNote,
        });
        setCheckinConfirm(null);
        setCheckinNote('');
        await refreshHumanJournalAndBundle();
        hapticSuccess();
        setNotice({ tone: 'info', text: 'Đã lưu trên thiết bị (check-in ngoại tuyến chờ đồng bộ, chưa xác nhận trên máy chủ).' });
      } else {
        const res = await checkInCruisePassenger(immutable.cruiseId, immutable.entry.bookingPassengerId, checkinNote);
        setManifest(prev =>
          prev.map(p => (p.bookingPassengerId === res.bookingPassengerId ? { ...p, checkinStatus: res.checkinStatus } : p)),
        );
        setCheckinConfirm(null);
        setCheckinNote('');
        await refreshHumanJournalAndBundle();
        hapticSuccess();
        setNotice({ tone: 'info', text: `Đã check-in hành khách (${checkinStatusLabel(res.checkinStatus)}).` });
      }
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể check-in hành khách lúc này.',
      });
    } finally {
      setCheckingIn(false);
    }
  }

  function handleAttendanceQr(raw: string) {
    if (scanLockedRef.current || !screenFocusedRef.current || !appActiveRef.current) return;
    try {
      const validated = validateOpaqueQrToken(raw);
      scanLockedRef.current = true;
      setScannerOpen(false);
      setScannedQr(validated);
      setPendingAttendance(null);
      setNotice(null);
      hapticSuccess();
    } catch {
      setNotice({ tone: 'error', text: 'Mã QR không hợp lệ hoặc không phải mã hành khách OceVie.' });
    }
  }

  function handlePrepareAttendance() {
    setNotice(null);
    if (!scannedQr || !selectedCruiseId || !selectedOfferingId || !selectedWindowId) {
      setNotice({ tone: 'error', text: 'Vui lòng chọn chuyến, hoạt động, khung giờ và quét mã QR trước khi xác nhận.' });
      return;
    }
    try {
      const intent = createAttendanceIntent({
        cruiseId: selectedCruiseId,
        cruiseOfferingId: selectedOfferingId,
        offeringWindowId: selectedWindowId,
        qrToken: scannedQr,
      });
      setPendingAttendance(intent);
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Thông tin điểm danh chưa hợp lệ.',
      });
    }
  }

  async function handleSubmitAttendance(intent: FrozenAttendanceIntent) {
    if (submittingAttendance) return;
    setSubmittingAttendance(true);
    setNotice(null);
    try {
      if (!isOnline && offlineBundle && session) {
        await captureOfflineAttendance({
          bundle: offlineBundle,
          humanRole: session.user.role,
          cruiseOfferingId: intent.request.cruiseOfferingId,
          offeringWindowId: intent.request.offeringWindowId,
          qrToken: intent.request.qrToken,
        });
        setScannedQr(null);
        setPendingAttendance(null);
        scanLockedRef.current = false;
        await refreshHumanJournalAndBundle();
        hapticSuccess();
        setNotice({ tone: 'info', text: 'Đã lưu trên thiết bị (điểm danh ngoại tuyến chờ đồng bộ).' });
      } else {
        const view = await submitAttendanceIntent(intent);
        setScannedQr(null);
        setPendingAttendance(null);
        scanLockedRef.current = false;
        await refreshHumanJournalAndBundle();
        hapticSuccess();
        setNotice({
          tone: 'info',
          text: `Điểm danh thành công (${view.locationContext} · ${attendanceStatusLabel(view.attendanceStatus)}).`,
        });
      }
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể ghi nhận điểm danh.',
      });
    } finally {
      setSubmittingAttendance(false);
    }
  }

  function handleOpenProvisionConfirm() {
    if (!selectedShipId || !selectedDeviceId || !session) return;
    const eligibleCruises = filterEligibleProvisioningCruises(cruises, selectedShipId);
    const matchedCruise = eligibleCruises.find(c => c.id === provisionCruiseId) ?? null;
    if (!matchedCruise) {
      setNotice({
        tone: 'error',
        text: 'Vui lòng chọn một chuyến đi hợp lệ thuộc cùng tàu trước khi cấp khóa POS.',
      });
      return;
    }
    setNotice(null);
    try {
      const parsedTtl = parseStrictTtlHours(ttlHours);
      setConfirmProvisionTarget({
        shipId: selectedShipId,
        shipName: selectedShip?.name ?? selectedShipId,
        deviceId: selectedDeviceId,
        deviceName: selectedDevice?.name ?? selectedDeviceId,
        cruiseId: matchedCruise.id,
        cruiseCode: matchedCruise.code,
        cruiseTitle: matchedCruise.title,
        actorUserId: session.user.id,
        ttlHours: parsedTtl,
      });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Thời hạn khóa thiết bị POS không hợp lệ.',
      });
    }
  }

  async function handleConfirmProvisionDevice(immutable: ImmutableProvisionConfirm) {
    if (provisioning) return;
    const liveAuth = useAuth.getState();
    if (liveAuth.status !== 'authenticated' || liveAuth.session?.user.id !== immutable.actorUserId) {
      setConfirmProvisionTarget(null);
      setNotice({ tone: 'error', text: 'Phiên đăng nhập quản lý đã thay đổi; hủy cấp khóa.' });
      return;
    }
    setConfirmProvisionTarget(null);
    setProvisioning(true);
    setNotice(null);
    setIssuedCredential(null);
    setShowTransferJson(false);
    try {
      const res = await provisionPosDeviceCredential(immutable.shipId, immutable.deviceId, immutable.ttlHours);
      // G0.4: Do NOT redisplay secret if actor/session changed or screen blurred/unmounted while request was in flight.
      const postAuth = useAuth.getState();
      if (
        !screenFocusedRef.current
        || postAuth.status !== 'authenticated'
        || postAuth.session?.user.id !== immutable.actorUserId
      ) {
        return;
      }
      setIssuedCredential({
        credential: res,
        frozenCruiseId: immutable.cruiseId,
        frozenCruiseCode: immutable.cruiseCode,
        actorUserId: immutable.actorUserId,
      });
      hapticSuccess();
      setNotice({
        tone: 'info',
        text: `Đã cấp khóa thiết bị POS mới cho chuyến ${immutable.cruiseCode}. Hãy ghép nối ngay hoặc bàn giao một lần bên dưới.`,
      });
    } catch (error) {
      if (!screenFocusedRef.current) return;
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể cấp khóa thiết bị POS.',
      });
    } finally {
      if (screenFocusedRef.current) setProvisioning(false);
    }
  }

  async function handlePairThisDeviceNow() {
    if (!issuedCredential) return;
    const liveAuth = useAuth.getState();
    if (liveAuth.status !== 'authenticated' || !liveAuth.session || liveAuth.session.expiresAt <= Date.now()) {
      setIssuedCredential(null);
      setShowTransferJson(false);
      setNotice({ tone: 'error', text: 'Phiên quản lý đã hết hạn hoặc đăng xuất; không thể ghép nối khóa tạm.' });
      return;
    }
    const directPairAcq = posLifecycleCoordinator.acquire('DIRECT_PAIR', posLifecycleCoordinator.getScopeKey());
    if (!directPairAcq.ok) {
      setNotice({ tone: 'error', text: directPairAcq.reason });
      return;
    }
    const { token: pairToken } = directPairAcq;
    let completed = false;
    try {
      // V5.3.1 F02/F03 (R14): Guard outgoing paired device against silent replacement when durable unresolved/review/unreadable journal exists.
      const outgoingCred = usePosDeviceStore.getState().credential;
      if (outgoingCred) {
        const health = useTransactionJournalHealth.getState();
        if (!health.storageHealthy) {
          setNotice({
            tone: 'error',
            text: 'Bộ nhớ nhật ký thiết bị POS hiện tại đang lỗi; không thể thay thế khóa trực tiếp cho tới khi khôi phục lưu trữ.',
          });
          return;
        }
        const outgoingRecords = await listScopedJournalRecords({
          apiUrl: getApiUrl(),
          principalType: 'DEVICE',
          principalId: outgoingCred.deviceId,
        });
        const blockingCount = outgoingRecords.filter(
          r => isUnresolvedTxState(r.state) || r.state === 'NEEDS_REVIEW',
        ).length;
        if (blockingCount > 0) {
          setNotice({
            tone: 'error',
            text: `Thiết bị POS đang ghép nối còn ${blockingCount} giao dịch chưa đồng bộ hoặc cần đối soát. Hãy đồng bộ/xử lý trước khi thay thế khóa mới.`,
          });
          return;
        }
      }
      // Verify live human session hasn't changed while awaiting journal preflight
      const liveActorAfterCheck = useAuth.getState().session;
      if (!liveActorAfterCheck || liveActorAfterCheck.user.id !== issuedCredential.actorUserId) {
        setNotice({ tone: 'error', text: 'Phiên quản lý đã thay đổi; hủy ghép nối khóa tạm.' });
        return;
      }
      const pairedCred = await posDeviceActions.pair({
        credentialId: issuedCredential.credential.credentialId,
        deviceId: issuedCredential.credential.deviceId,
        shipId: issuedCredential.credential.shipId,
        deviceToken: issuedCredential.credential.deviceToken,
        expiresAt: issuedCredential.credential.expiresAt,
        status: 'ACTIVE',
        cruiseId: issuedCredential.frozenCruiseId,
      });
      // V5.3.1 R14: Use actual committed PosDeviceCredential (real generation > 0), never literal generation: 1.
      const nextScope = buildPosCredentialScopeKey(getApiUrl(), pairedCred);
      posLifecycleCoordinator.completeTransition(pairToken, nextScope);
      completed = true;
      setIssuedCredential(null);
      setShowTransferJson(false);
      setNotice({
        tone: 'info',
        text: `Đã lưu khóa POS (chuyến ${issuedCredential.frozenCruiseCode}) trực tiếp vào thiết bị này và xóa khóa tạm khỏi màn hình.`,
      });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể ghép nối thiết bị này.',
      });
    } finally {
      if (!completed) {
        posLifecycleCoordinator.release(pairToken);
      }
    }
  }

  async function handleConfirmRevokeDevice(immutable: ImmutableRevokeDeviceConfirm) {
    if (provisioning) return;
    const liveAuth = useAuth.getState();
    if (liveAuth.status !== 'authenticated' || liveAuth.session?.user.id !== immutable.actorUserId) {
      setConfirmRevokeDeviceTarget(null);
      setNotice({ tone: 'error', text: 'Phiên đăng nhập quản lý đã thay đổi; hủy thu hồi khóa.' });
      return;
    }
    setConfirmRevokeDeviceTarget(null);
    setProvisioning(true);
    setNotice(null);
    try {
      await revokePosDeviceCredential(immutable.shipId, immutable.deviceId);
      setIssuedCredential(null);
      setShowTransferJson(false);
      setNotice({ tone: 'info', text: 'Đã thu hồi khóa thiết bị POS trên máy chủ.' });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Không thể thu hồi khóa thiết bị POS.',
      });
    } finally {
      setProvisioning(false);
    }
  }

  const availableTabs: { key: OpsTab; label: string }[] = [
    ...(caps.canCheckIn ? [{ key: 'checkin' as const, label: 'Check-in' }] : []),
    ...(caps.canRecordAttendance ? [{ key: 'attendance' as const, label: 'Điểm danh' }] : []),
    ...(caps.canProvisionDevice ? [{ key: 'provisioning' as const, label: 'Thiết bị POS' }] : []),
  ];

  return (
    <PassengerScaffold
      surface="operational"
      title="Vận hành chuyến đi"
      subtitle={`${workspaceRoleLabel(session.user.role)} · ${session.user.username}`}
      headerRight={
        <StatusBadge
          label={isOnline ? 'Trực tuyến' : 'Ngoại tuyến'}
          tone={isOnline ? 'success' : 'warning'}
          live={isOnline}
          size="sm"
        />
      }>
      <ScrollView contentContainerStyle={ui.content}>
        {availableTabs.length > 1 && (
          <View style={{ marginBottom: spacing.sm }}>
            <SlidingSegmentedControl
              items={availableTabs}
              selected={activeTab}
              onSelect={setActiveTab}
              tone="navy"
            />
          </View>
        )}

        {notice && (
          <View style={{ marginBottom: spacing.md }}>
            <StatusBanner
              tone={notice.tone === 'error' ? 'error' : 'success'}
              animatedSuccess={notice.tone === 'info'}
              message={notice.text}
            />
          </View>
        )}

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
            label:
              r.operationKind === 'ONLINE_ATTENDANCE'
                ? 'Điểm danh trực tuyến'
                : r.operationKind === 'ONLINE_CHECK_IN'
                  ? 'Check-in (cần tải lại danh sách để đối soát)'
                  : r.operationKind,
            state: r.state,
            canRetry: r.operationKind === 'ONLINE_ATTENDANCE' && isOnline,
            onRetry:
              r.operationKind === 'ONLINE_ATTENDANCE'
                ? () => {
                    void retryUnresolvedAttendanceFromJournal(r.localTxId)
                      .then(() => refreshHumanJournalAndBundle())
                      .catch(err => {
                        setNotice({
                          tone: 'error',
                          text: err instanceof ApiError ? err.message : 'Gửi lại điểm danh chưa thành công.',
                        });
                        void refreshHumanJournalAndBundle();
                      });
                  }
                : undefined,
          }))}
          onManualRetry={() => {
            void triggerForegroundOfflineSync({ manual: true }).then(() => refreshHumanJournalAndBundle());
          }}
        />

        {!isOnline && preparedBundles.length > 0 && (
          <View style={styles.card}>
            <SectionHeading title="Chuyến đi đã chuẩn bị ngoại tuyến" />
            <View style={styles.tabRow}>
              {preparedBundles.map(b => (
                <Pressable
                  hitSlop={4}
                  key={b.session.sessionId}
                  onPress={() => {
                    hapticSelection();
                    setSelectedCruiseId(b.session.cruiseId);
                    setOfflineBundle(b);
                  }}
                  style={[styles.chip, selectedCruiseId === b.session.cruiseId && styles.chipActive]}>
                  <Text style={[styles.chipText, selectedCruiseId === b.session.cruiseId && styles.chipTextActive]}>
                    {b.snapshot.payload.cruiseCode} (v{b.session.snapshotVersion})
                  </Text>
                </Pressable>
              ))}
            </View>
            {offlineViewModel && (
              <View style={{ gap: spacing.sm }}>
                <Text style={styles.captionText}>
                  Snapshot v{offlineViewModel.snapshotVersion} · {offlineViewModel.passengers.length} hành khách (tên viết tắt) · {offlineViewModel.offerings.length} hoạt động/dịch vụ.
                </Text>
                {caps.canCheckIn && (
                  <View style={{ gap: spacing.xs }}>
                    <OutlinedField
                      label="Tìm hành khách trong snapshot (tên viết tắt)"
                      icon="search"
                      value={searchText}
                      onChangeText={setSearchText}
                      placeholder="VD: N.V.A."
                      onBlur={() => {}}
                      onSubmitEditing={() => {}}
                    />
                    {filteredOfflinePassengers.map(pax => (
                      <View key={pax.bookingPassengerId} style={styles.tabRow}>
                        <Text style={styles.bodyText}>{pax.displayInitials}</Text>
                        <Text style={styles.captionText}> · {pax.checkinStateLabel}</Text>
                        {pax.effectiveCheckinState === 'NOT_CHECKED_IN' && (
                          <PassengerButton
                            label="Check-in ngoại tuyến"
                            variant="secondary"
                            onPress={() => {
                              setCheckinConfirm({
                                cruiseId: offlineViewModel.cruiseId,
                                cruiseTitle: selectedCruise?.title ?? offlineViewModel.cruiseId,
                                entry: {
                                  cruiseId: offlineViewModel.cruiseId,
                                  bookingId: '',
                                  bookingCode: '',
                                  bookingPassengerId: pax.bookingPassengerId,
                                  fullName: pax.displayInitials,
                                  cabinCode: null,
                                  checkinStatus: pax.snapshotCheckinStatus,
                                  passengerStatus: 'ACTIVE',
                                },
                              });
                            }}
                          />
                        )}
                      </View>
                    ))}
                  </View>
                )}
                {caps.canRecordAttendance && offlineViewModel.offerings.length > 0 && (
                  <View style={{ gap: spacing.xs }}>
                    <Text style={styles.rowTitle}>Điểm danh ngoại tuyến theo snapshot</Text>
                    <View style={styles.tabRow}>
                      {offlineViewModel.offerings.map(off => (
                        <Pressable
                          hitSlop={4}
                          key={off.cruiseOfferingId}
                          onPress={() => {
                            setSelectedOfferingId(off.cruiseOfferingId);
                            setSelectedWindowId(off.windows[0]?.windowId ?? null);
                          }}
                          style={[styles.chip, selectedOfferingId === off.cruiseOfferingId && styles.chipActive]}>
                          <Text style={[styles.chipText, selectedOfferingId === off.cruiseOfferingId && styles.chipTextActive]}>
                            {off.offeringName}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    {offlineSelectedOffering && offlineSelectedOffering.windows.length > 0 && (
                      <View style={styles.tabRow}>
                        {offlineSelectedOffering.windows.map(w => (
                          <Pressable
                            hitSlop={4}
                            key={w.windowId}
                            onPress={() => setSelectedWindowId(w.windowId)}
                            style={[styles.chip, selectedWindowId === w.windowId && styles.chipActive]}>
                            <Text style={[styles.chipText, selectedWindowId === w.windowId && styles.chipTextActive]}>
                              Khung #{w.seq}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    )}
                    <PassengerButton
                      label={submittingAttendance ? 'Đang lưu điểm danh…' : 'Lưu điểm danh ngoại tuyến'}
                      variant="secondary"
                      disabled={submittingAttendance || !selectedOfferingId || !selectedWindowId || !scannedQr}
                      onPress={() => { void handleOfflineAttendanceDirect(); }}
                    />
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        {isOnline && guardDecision === 'allow-live' && selectedCruiseId && offlineBundle && (
          <View style={styles.card}>
            <SectionHeading title="Đối soát hoàn tất nguồn dữ liệu" />
            {serverSyncStatus && (
              <Text style={styles.captionText}>
                Chuyến: {serverSyncStatus.cruiseStatus} · Trạng thái đồng bộ: {serverSyncStatus.syncStatus}
              </Text>
            )}
            <PassengerButton
              label={checkingSyncStatus ? 'Đang kiểm tra máy chủ…' : 'Kiểm tra trạng thái đồng bộ chuyến'}
              variant="secondary"
              loading={checkingSyncStatus}
              onPress={() => { void handleCheckServerSyncStatus(); }}
            />
            {serverSyncStatus?.cruiseStatus.trim().toUpperCase() === 'COMPLETED' && (
              <View style={{ gap: spacing.xs }}>
                {journalCounts.confirmed === 0 && (
                  <Pressable
                    hitSlop={4}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: zeroEventsConfirmed }}
                    onPress={() =>
                      setScopedZeroEventsConfirm(prev => ({
                        scopeKey: currentReconcileScopeKey,
                        confirmed: prev.scopeKey === currentReconcileScopeKey ? !prev.confirmed : true,
                      }))
                    }
                    style={[styles.chip, zeroEventsConfirmed && styles.chipActive]}>
                    <Text style={[styles.chipText, zeroEventsConfirmed && styles.chipTextActive]}>
                      {zeroEventsConfirmed
                        ? '✓ Đã xác nhận nguồn này phát sinh 0 sự kiện'
                        : 'Xác nhận thủ công nguồn này phát sinh 0 sự kiện'}
                    </Text>
                  </Pressable>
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
                  onPress={() => { void handleAcknowledgeSource(); }}
                />
              </View>
            )}
          </View>
        )}

        {canCreateHumanOfflineSession(session.user.role) && selectedCruiseId && (
          <View style={styles.card}>
            <SectionHeading title="Chuẩn bị hoạt động ngoại tuyến" />
            {offlineBundle ? (
              <Text style={styles.captionText}>
                Snapshot v{offlineBundle.session.snapshotVersion} · Hạn ghi nhận: {offlineBundle.session.captureValidUntil}
              </Text>
            ) : (
              <Text style={styles.captionText}>Chưa chuẩn bị snapshot ngoại tuyến cho chuyến đi này.</Text>
            )}
            <PassengerButton
              label={preparingOffline ? 'Đang tải & xác minh chữ ký…' : 'Chuẩn bị sử dụng ngoại tuyến'}
              variant="secondary"
              loading={preparingOffline}
              disabled={preparingOffline || !isOnline}
              onPress={() => {
                void handlePrepareHumanOffline();
              }}
            />
          </View>
        )}

        {(activeTab === 'checkin' || activeTab === 'attendance') && (
          <View style={styles.card}>
            <SectionHeading title="Chọn chuyến đi được phân công" />
            {cruises.length === 0 ? (
              <Text style={styles.captionText}>Chưa có chuyến đi khả dụng trong phạm vi phân công.</Text>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
                {cruises.map(c => {
                  const active = c.id === selectedCruiseId;
                  return (
                    <Pressable
                      hitSlop={4}
                      key={c.id}
                      accessibilityRole="button"
                      onPress={() => {
                        hapticSelection();
                        handleSelectCruise(c.id);
                      }}
                      style={[styles.chip, active && styles.chipActive]}>
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {c.title} · {cruiseStatusLabel(c.status)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        )}

        {activeTab === 'checkin' && caps.canCheckIn && (
          <View style={styles.card}>
            <SectionHeading title="Check-in hành khách theo danh sách" />
            {Object.keys(uncertainCheckins).length > 0 && (
              <Text style={styles.errorText} accessibilityRole="alert">
                Có {Object.keys(uncertainCheckins).length} lượt check-in chưa rõ kết quả trên máy chủ. Hãy tải lại danh sách hành khách để đối chiếu trước khi thao tác lại.
              </Text>
            )}
            <PassengerButton
              label={loadingManifest ? 'Đang tải danh sách…' : 'Tải danh sách hành khách'}
              loading={loadingManifest}
              disabled={!selectedCruiseId || loadingManifest}
              onPress={() => {
                void handleLoadManifest();
              }}
            />
            {manifest.length > 0 && (
              <>
                <OutlinedField
                  label="Tìm tên, mã đặt chỗ hoặc cabin"
                  icon="search"
                  value={searchText}
                  onChangeText={setSearchText}
                  onBlur={() => {}}
                  onSubmitEditing={() => {}}
                />
                {filteredManifest.map(p => {
                  const paxState = p.passengerStatus.trim().toUpperCase();
                  const canCheckInRow =
                    p.checkinStatus !== 'CHECKED_IN'
                    && (paxState === 'CONFIRMED' || paxState === 'ACTIVE');
                  return (
                    <View key={p.bookingPassengerId} style={styles.listRow}>
                      <Text style={styles.rowTitle}>{p.fullName}</Text>
                      <Text style={styles.captionText}>
                        {p.bookingCode} · Cabin {p.cabinCode ?? '—'} · {checkinStatusLabel(p.checkinStatus)} ({passengerStatusLabel(p.passengerStatus)})
                      </Text>
                      {canCheckInRow && selectedCruise && (
                        <PassengerButton
                          label="Thực hiện check-in"
                          variant="secondary"
                          onPress={() => {
                            setCheckinConfirm({ cruiseId: selectedCruise.id, cruiseTitle: selectedCruise.title, entry: p });
                            setCheckinNote('');
                          }}
                        />
                      )}
                    </View>
                  );
                })}
              </>
            )}
          </View>
        )}

        {activeTab === 'attendance' && caps.canRecordAttendance && (
          <View style={styles.card}>
            <SectionHeading title="Điểm danh hoạt động (trên tàu & trên bờ)" />
            {offerings.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
                {offerings.map(off => {
                  const active = off.id === selectedOfferingId;
                  return (
                    <Pressable
                      hitSlop={4}
                      key={off.id}
                      accessibilityRole="button"
                      onPress={() => {
                        hapticSelection();
                        setSelectedOfferingId(off.id);
                        setSelectedWindowId(null);
                        setPendingAttendance(null);
                      }}
                      style={[styles.chip, active && styles.chipActive]}>
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{off.name}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
            {offeringWindows.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
                {offeringWindows.map(win => {
                  const active = win.id === selectedWindowId;
                  return (
                    <Pressable
                      hitSlop={4}
                      key={win.id}
                      accessibilityRole="button"
                      onPress={() => {
                        hapticSelection();
                        setSelectedWindowId(win.id);
                        setPendingAttendance(null);
                      }}
                      style={[styles.chip, active && styles.chipActive]}>
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        Khung {win.seq}: {win.startsAt.slice(11, 16)}–{win.endsAt.slice(11, 16)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {scannerOpen && appActive && screenFocused ? (
              permission?.granted ? (
                <View style={styles.scannerBox}>
                  <CameraView
                    style={styles.camera}
                    facing="back"
                    barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                    onBarcodeScanned={({ data }) => handleAttendanceQr(data)}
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
                <PassengerButton label="Cấp quyền máy ảnh" onPress={() => { void requestPermission(); }} />
              )
            ) : (
              <PassengerButton
                label={scannedQr ? 'Quét lại mã QR hành khách' : 'Quét mã QR điểm danh'}
                variant="secondary"
                disabled={!selectedCruiseId || !selectedOfferingId || !selectedWindowId}
                onPress={() => {
                  scanLockedRef.current = false;
                  setScannerOpen(true);
                }}
              />
            )}

            {scannedQr && (
              <View style={styles.noticeBox}>
                <Text style={styles.rowTitle}>Đã quét mã QR (chưa xác minh trước khi gửi)</Text>
                <Text style={styles.captionText}>
                  Chuyến: {selectedCruise?.title ?? '—'} · Hoạt động: {selectedOffering?.name ?? '—'}
                </Text>
                {!pendingAttendance ? (
                  <PassengerButton label="Khóa yêu cầu điểm danh" onPress={handlePrepareAttendance} />
                ) : (
                  <PassengerButton
                    label={submittingAttendance ? 'Đang ghi nhận…' : 'Xác nhận điểm danh'}
                    loading={submittingAttendance}
                    disabled={submittingAttendance}
                    onPress={() => {
                      void handleSubmitAttendance(pendingAttendance);
                    }}
                  />
                )}
              </View>
            )}

            {lastAttendanceIntent?.state === 'uncertain' && (
              <PassengerButton
                label="Gửi lại đúng yêu cầu điểm danh trước"
                variant="secondary"
                disabled={submittingAttendance}
                onPress={() => {
                  void handleSubmitAttendance(lastAttendanceIntent.intent);
                }}
              />
            )}
          </View>
        )}

        {activeTab === 'provisioning' && caps.canProvisionDevice && (
          <View style={styles.card}>
            <SectionHeading title="Cấp / thu hồi khóa thiết bị POS" />
            {ships.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
                {ships.map(s => {
                  const active = s.id === selectedShipId;
                  return (
                    <Pressable
                      hitSlop={4}
                      key={s.id}
                      accessibilityRole="button"
                      onPress={() => {
                        hapticSelection();
                        setSelectedShipId(s.id);
                        setProvisionCruiseId(null);
                        setSelectedDeviceId(null);
                        setDevices([]);
                        setDevicesError(null);
                        setLoadingDevices(true);
                        setIssuedCredential(null);
                      }}
                      style={[styles.chip, active && styles.chipActive]}>
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{s.name}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
            {selectedShipId && loadingDevices && (
              <Text style={styles.captionText}>Đang tải danh sách thiết bị POS…</Text>
            )}
            {selectedShipId && devicesError && (
              <StatusBanner tone="error" message={devicesError} />
            )}
            {selectedShipId && !loadingDevices && !devicesError && devices.length === 0 && (
              <Text style={styles.captionText}>Tàu này chưa có thiết bị POS khả dụng.</Text>
            )}
            {devices.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
                {devices.map(d => {
                  const active = d.id === selectedDeviceId;
                  const label = d.deviceModel ? `${d.code} · ${d.deviceModel}` : d.name;
                  return (
                    <Pressable
                      hitSlop={4}
                      key={d.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        hapticSelection();
                        setSelectedDeviceId(d.id);
                        setIssuedCredential(null);
                      }}
                      style={[styles.chip, active && styles.chipActive]}>
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {label} ({posDeviceStatusLabel(d.status)})
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
            {selectedShipId && (() => {
              const eligibleCruises = filterEligibleProvisioningCruises(cruises, selectedShipId);
              return (
                <View style={{ gap: 6 }}>
                  <Text style={styles.captionText}>Chuyến đi gắn cho thiết bị POS (bắt buộc, cùng tàu):</Text>
                  {eligibleCruises.length === 0 ? (
                    <Text style={styles.captionText}>
                      Chưa có chuyến đi hợp lệ (đang diễn ra/sẵn sàng) trên tàu này trong danh sách được cấp quyền.
                    </Text>
                  ) : (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
                      {eligibleCruises.map(c => {
                        const active = c.id === provisionCruiseId;
                        return (
                          <Pressable
                            hitSlop={4}
                            key={c.id}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => {
                              hapticSelection();
                              setProvisionCruiseId(c.id);
                              setIssuedCredential(null);
                            }}
                            style={[styles.chip, active && styles.chipActive]}>
                            <Text style={[styles.chipText, active && styles.chipTextActive]}>
                              {c.code} · {cruiseStatusLabel(c.status)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  )}
                </View>
              );
            })()}
            <OutlinedField
              label="Thời hạn khóa (1–720 giờ)"
              icon="schedule"
              keyboardType="number-pad"
              value={ttlHours}
              onChangeText={setTtlHours}
              onBlur={() => {}}
              onSubmitEditing={() => {}}
            />
            <PassengerButton
              label={provisioning ? 'Đang xử lý…' : 'Cấp / xoay vòng khóa thiết bị POS'}
              loading={provisioning}
              disabled={
                provisioning
                || !selectedShipId
                || !selectedDeviceId
                || !filterEligibleProvisioningCruises(cruises, selectedShipId).some(c => c.id === provisionCruiseId)
              }
              onPress={handleOpenProvisionConfirm}
            />
            <PassengerButton
              label="Thu hồi khóa thiết bị trên máy chủ"
              variant="secondary"
              disabled={provisioning || !selectedShipId || !selectedDeviceId}
              onPress={() => {
                if (!selectedShipId || !selectedDeviceId) return;
                setConfirmRevokeDeviceTarget({
                  shipId: selectedShipId,
                  shipName: selectedShip?.name ?? selectedShipId,
                  deviceId: selectedDeviceId,
                  deviceName: selectedDevice?.name ?? selectedDeviceId,
                  actorUserId: session.user.id,
                });
              }}
            />

            {issuedCredential && (
              <View style={styles.noticeBox}>
                <Text style={styles.rowTitle}>Bàn giao khóa thiết bị POS một lần</Text>
                <Text style={styles.captionText}>
                  Chuyến: {issuedCredential.frozenCruiseCode} · Hạn khóa: {issuedCredential.credential.expiresAt}. Khóa bí mật chỉ hiển thị một lần và không được lưu vào bộ nhớ không mã hóa.
                </Text>
                <PassengerButton
                  label="Ghép nối trực tiếp trên thiết bị này"
                  onPress={() => {
                    void handlePairThisDeviceNow();
                  }}
                />
                <PassengerButton
                  label={showTransferJson ? 'Ẩn gói bàn giao v1' : 'Hiển thị gói bàn giao v1 (cho máy POS khác)'}
                  variant="secondary"
                  onPress={() => setShowTransferJson(v => !v)}
                />
                {showTransferJson && (
                  <Text selectable style={styles.transferBox}>
                    {buildLocalBootstrapTransferJson(issuedCredential.credential, issuedCredential.frozenCruiseId)}
                  </Text>
                )}
                <PassengerButton
                  label="Xóa khóa tạm khỏi màn hình"
                  variant="text"
                  onPress={() => {
                    setIssuedCredential(null);
                    setShowTransferJson(false);
                  }}
                />
              </View>
            )}
          </View>
        )}

        <PassengerButton
          label="Đăng xuất tài khoản vận hành"
          variant="text"
          onPress={() => {
            setIssuedCredential(null);
            void authActions.logout().then(() => router.replace('/login'));
          }}
        />
      </ScrollView>

      <CheckinConfirmSheet
        target={checkinConfirm}
        note={checkinNote}
        onChangeNote={setCheckinNote}
        submitting={checkingIn}
        onConfirm={target => {
          void handleConfirmCheckin(target);
        }}
        onClose={() => setCheckinConfirm(null)}
      />

      <ProvisionDeviceConfirmSheet
        target={confirmProvisionTarget}
        submitting={provisioning}
        onConfirm={target => {
          void handleConfirmProvisionDevice(target);
        }}
        onClose={() => setConfirmProvisionTarget(null)}
      />

      <RevokeDeviceConfirmSheet
        target={confirmRevokeDeviceTarget}
        submitting={provisioning}
        onConfirm={target => {
          void handleConfirmRevokeDevice(target);
        }}
        onClose={() => setConfirmRevokeDeviceTarget(null)}
      />
    </PassengerScaffold>
  );
}

function createOpsStyles(tokens: DesignTokens) {
  const { colors, radii, space, typography, elevation } = tokens;
  const isDark = colors.scheme === 'dark';
  return StyleSheet.create({
    opsHero: {
      position: 'relative',
      overflow: 'hidden',
      borderRadius: radii.bento,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.heroBorder,
      padding: space.md,
      gap: space.xxs + 2,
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
    opsHeroTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.xs,
    },
    opsHeroRole: { ...typography.caption, fontWeight: '700', color: colors.accentGold },
    opsHeroTitle: { ...typography.h2, color: colors.textOnHero },
    opsHeroSub: { ...typography.caption, color: colors.textOnHeroSecondary },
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
    tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xxs },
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
    noticeBox: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: radii.md,
      padding: space.sm,
      gap: space.xs,
    },
    transferBox: {
      ...typography.caption,
      fontFamily: 'monospace',
      color: colors.textPrimary,
      backgroundColor: colors.surface,
      padding: space.sm,
      borderRadius: radii.sm,
      borderWidth: 1,
      borderColor: colors.border,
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
    errorText: { ...typography.caption, color: colors.status.error.fg },
    infoText: { ...typography.caption, color: colors.status.success.fg },
  });
}
