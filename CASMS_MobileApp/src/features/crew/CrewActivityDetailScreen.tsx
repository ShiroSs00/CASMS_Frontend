import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { controls, spacing } from '@/constants/ocevie';
import { resolveActivityMedia } from '@/constants/passenger-media';
import { useAuth } from '@/features/auth/session-store';
import { formatDeviceDateTime, formatDeviceTimeRange } from '@/features/itinerary/api-format';
import { Loading } from '@/features/passenger-actions/PassengerActionUI';
import { useCrewNavigation } from '@/hooks/use-crew-navigation';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePosRefresh } from '@/hooks/use-pos-refresh';
import { ApiError, getApiUrl } from '@/lib/api';
import { hapticSelection, hapticSuccess } from '@/lib/haptics';

import { posTheme } from '../pos/pos-theme';
import {
  PosEmptyState,
  PosHeader,
  PosMetricCard,
  PosPage,
  PosSearchField,
  PosSectionHeader,
  PosStatusBadge,
  posError,
  posPane,
  usePosConfirmation,
} from '../pos/pos-ui';
import { useCrew, useCrewActivityParticipations } from './CrewLayout';
import {
  listActivityRegistrations,
  readActivityParticipation,
  readActivityRegistration,
  readAssignedActivity,
  recordActivityAttendance,
  verifyCrewEmployeeAuthorization,
} from './crew-api';
import {
  crewUuid,
  type CrewActivity,
  type CrewActivityParticipation,
  type CrewActivityRegistration,
  type CrewAttendanceAction,
  type CrewParticipationStatus,
} from './crew-contracts';
import {
  crewActivityAttendanceActions,
  crewActivityStatusMeta,
  crewAttendanceActionLabels,
  crewParticipationStatusMeta,
  crewRegistrationStatusMeta,
  shortBookingPassengerReference,
  verifyCrewActivityAttendanceOutcome,
} from './crew-lifecycle';
import {
  clearPendingActivityAttendance,
  setPendingActivityAttendance,
  useCrewPendingHydration,
  usePendingActivityAttendanceMap,
  type PendingActivityAttendance,
} from './crew-pending-store';

type DetailTab = 'attendance' | 'registrations';
type ParticipationFilter = 'ALL' | CrewParticipationStatus;

type BannerNotice = {
  tone: 'completed' | 'error' | 'waiting';
  title: string;
  body: string;
};

const PARTICIPATION_FILTERS: readonly { key: ParticipationFilter; label: string }[] = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'REGISTERED', label: 'Chờ điểm danh' },
  { key: 'CHECKED_IN', label: 'Đã điểm danh vào' },
  { key: 'IN_PROGRESS', label: 'Đã ghi nhận rời' },
  { key: 'COMPLETED', label: 'Hoàn tất' },
  { key: 'NO_SHOW', label: 'Vắng mặt' },
  { key: 'CANCELLED', label: 'Đã hủy' },
];

function isAccessRevokedError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 403 || error.code === 'CREW_ACCESS_REVOKED' || error.code === 'CREW_PERMISSION_REVOKED')
  );
}

function isUncertainMutationError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
}

function isCrewScopeActive(backend: string, owner: string, signedInAt: number): boolean {
  const live = useAuth.getState();
  return (
    live.status === 'authenticated' &&
    Boolean(live.session) &&
    live.session!.expiresAt > Date.now() &&
    live.session!.user.id === owner &&
    live.session!.signedInAt === signedInAt &&
    getApiUrl() === backend
  );
}

function assertCrewScopeActive(backend: string, owner: string, signedInAt: number): void {
  if (!isCrewScopeActive(backend, owner, signedInAt)) {
    throw new ApiError('Phiên làm việc nhân viên đã thay đổi. Chưa gửi thao tác.', 409, 'CREW_SCOPE_CHANGED');
  }
}

function expectedStatusForAction(action: CrewAttendanceAction): CrewParticipationStatus {
  if (action === 'check-in') return 'CHECKED_IN';
  if (action === 'checkout') return 'IN_PROGRESS';
  if (action === 'complete') return 'COMPLETED';
  return 'NO_SHOW';
}

function isResolvedActivityStatus(action: CrewAttendanceAction, status: CrewParticipationStatus): boolean {
  if (status === 'CANCELLED') return true;
  if (action === 'check-in') return status === 'CHECKED_IN' || status === 'IN_PROGRESS' || status === 'COMPLETED';
  if (action === 'checkout') return status === 'IN_PROGRESS' || status === 'COMPLETED';
  if (action === 'complete') return status === 'COMPLETED';
  return status === 'NO_SHOW';
}

function useOperationalClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function FactRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.factRow}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

export function CrewActivityDetailScreen({ activityId }: { activityId: string }) {
  const crew = useCrew();
  const nav = useCrewNavigation(crew.scopeKey);
  const deviceTz = useDeviceTimeZone();
  const queryClient = useQueryClient();
  const uiNow = useOperationalClock();

  const validActivityId = useMemo(() => {
    const parsed = crewUuid.safeParse(activityId);
    return parsed.success ? parsed.data : null;
  }, [activityId]);

  const [tab, setTab] = useState<DetailTab>(
    crew.capabilities.canReadActivityParticipations ? 'attendance' : 'registrations',
  );
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ParticipationFilter>('ALL');
  const [banner, setBanner] = useState<BannerNotice | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const busyRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const revokedHandledRef = useRef(false);

  const journalHydration = useCrewPendingHydration(crew.backend, crew.owner);
  const pendingByParticipationId = usePendingActivityAttendanceMap(
    crew.backend,
    crew.owner,
    validActivityId ?? 'invalid',
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const detailKey = useMemo(
    () => [...crew.key, 'activity', validActivityId ?? 'invalid'] as const,
    [crew.key, validActivityId],
  );
  const registrationsKey = useMemo(
    () => [...crew.key, 'activity-registrations', validActivityId ?? 'invalid'] as const,
    [crew.key, validActivityId],
  );
  const participationsKey = useMemo(
    () => [...crew.key, 'activity-participations'] as const,
    [crew.key],
  );

  const activityQuery = useQuery({
    queryKey: detailKey,
    queryFn: ({ signal }) => readAssignedActivity(crew.owner, crew.signedInAt, validActivityId!, signal),
    enabled: Boolean(validActivityId) && crew.capabilities.canReadActivities,
    retry: false,
  });

  const activity = activityQuery.error ? undefined : activityQuery.data;

  const registrationsQuery = useQuery({
    queryKey: registrationsKey,
    queryFn: ({ signal }) =>
      listActivityRegistrations(crew.owner, crew.signedInAt, activity!.id, signal),
    enabled: Boolean(activity) && crew.capabilities.canReadActivityRegistrations,
    retry: false,
  });

  const participationsQuery = useCrewActivityParticipations(
    Boolean(activity) && crew.capabilities.canReadActivityParticipations,
  );

  const handleAssignmentRevoked = useCallback(() => {
    if (revokedHandledRef.current) return;
    revokedHandledRef.current = true;
    void queryClient.cancelQueries({ queryKey: detailKey });
    void queryClient.cancelQueries({ queryKey: registrationsKey });
    queryClient.removeQueries({ queryKey: detailKey });
    queryClient.removeQueries({ queryKey: registrationsKey });
    void queryClient.invalidateQueries({ queryKey: [...crew.key, 'activities'] });
    void crew.refreshEmployee();
    nav.navigate('/crew/activities');
  }, [crew, detailKey, nav, queryClient, registrationsKey]);

  useEffect(() => {
    if (isAccessRevokedError(activityQuery.error)) {
      handleAssignmentRevoked();
    }
  }, [activityQuery.error, handleAssignmentRevoked]);

  const reloadAll = useCallback(() => {
    if (!validActivityId) return;
    void activityQuery.refetch();
    if (crew.capabilities.canReadActivityRegistrations) void registrationsQuery.refetch();
    if (crew.capabilities.canReadActivityParticipations) void participationsQuery.refetch();
  }, [
    activityQuery,
    crew.capabilities.canReadActivityParticipations,
    crew.capabilities.canReadActivityRegistrations,
    participationsQuery,
    registrationsQuery,
    validActivityId,
  ]);

  const confirm = usePosConfirmation(reloadAll, Boolean(activity), false);

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    if (!validActivityId) return;
    const tasks: Promise<unknown>[] = [crew.refreshEmployee(), activityQuery.refetch()];
    if (crew.capabilities.canReadActivityRegistrations) tasks.push(registrationsQuery.refetch());
    if (crew.capabilities.canReadActivityParticipations) tasks.push(participationsQuery.refetch());
    await Promise.allSettled(tasks);
  });

  const registrations = useMemo(
    () => (registrationsQuery.error || !registrationsQuery.data ? [] : registrationsQuery.data),
    [registrationsQuery.data, registrationsQuery.error],
  );

  const registrationById = useMemo(() => {
    const map = new Map<string, CrewActivityRegistration>();
    for (const row of registrations) {
      map.set(row.id.toLowerCase(), row);
    }
    return map;
  }, [registrations]);

  // Strict join by registrationId against verified registrations of THIS activity (never by index or short ref).
  const joinedParticipations = useMemo(() => {
    if (participationsQuery.error || !participationsQuery.data || registrationsQuery.error || !registrationsQuery.data) {
      return [];
    }
    const items: { participation: CrewActivityParticipation; registration: CrewActivityRegistration }[] = [];
    for (const p of participationsQuery.data) {
      const reg = registrationById.get(p.registrationId.toLowerCase());
      if (reg && reg.activityId?.toLowerCase() === activity?.id.toLowerCase() && !reg.excursionId) {
        items.push({ participation: p, registration: reg });
      }
    }
    return items;
  }, [
    activity?.id,
    participationsQuery.data,
    participationsQuery.error,
    registrationById,
    registrationsQuery.data,
    registrationsQuery.error,
  ]);

  const participationCounts = useMemo(() => {
    const map: Record<ParticipationFilter, number> = {
      ALL: joinedParticipations.length,
      REGISTERED: 0,
      CHECKED_IN: 0,
      IN_PROGRESS: 0,
      COMPLETED: 0,
      NO_SHOW: 0,
      CANCELLED: 0,
    };
    for (const item of joinedParticipations) {
      map[item.participation.status] += 1;
    }
    return map;
  }, [joinedParticipations]);

  const attendanceMetrics = useMemo(() => {
    const active = joinedParticipations.filter(item => item.participation.status !== 'CANCELLED');
    const checkedIn = active.filter(item =>
      ['CHECKED_IN', 'IN_PROGRESS', 'COMPLETED'].includes(item.participation.status),
    ).length;
    const completed = active.filter(item => item.participation.status === 'COMPLETED').length;
    return { total: active.length, checkedIn, completed };
  }, [joinedParticipations]);

  const filteredParticipations = useMemo(() => {
    const term = search.trim().toLowerCase();
    return joinedParticipations.filter(({ participation, registration }) => {
      if (filter !== 'ALL' && participation.status !== filter) return false;
      if (!term) return true;
      const refText = shortBookingPassengerReference(registration.bookingPassengerId).toLowerCase();
      return (
        refText.includes(term) ||
        registration.bookingPassengerId.toLowerCase().includes(term) ||
        (registration.notes?.toLowerCase().includes(term) ?? false)
      );
    });
  }, [filter, joinedParticipations, search]);

  const filteredRegistrations = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return registrations;
    return registrations.filter(row => {
      const refText = shortBookingPassengerReference(row.bookingPassengerId).toLowerCase();
      return (
        refText.includes(term) ||
        row.bookingPassengerId.toLowerCase().includes(term) ||
        (row.notes?.toLowerCase().includes(term) ?? false)
      );
    });
  }, [registrations, search]);

  const markBusy = useCallback((id: string, busy: boolean) => {
    if (busy) busyRef.current.add(id);
    else busyRef.current.delete(id);
    if (mountedRef.current) {
      setBusyIds(prev => {
        if (busy) return { ...prev, [id]: true };
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  }, []);

  const updateParticipationInCache = useCallback(
    (updated: CrewActivityParticipation) => {
      queryClient.setQueryData<CrewActivityParticipation[]>(participationsKey, prev =>
        prev ? prev.map(row => (row.id === updated.id ? updated : row)) : prev,
      );
    },
    [participationsKey, queryClient],
  );

  const executeAttendance = useCallback(
    async (
      snapshotActivity: CrewActivity,
      snapshotRegistration: CrewActivityRegistration,
      snapshotParticipation: CrewActivityParticipation,
      action: CrewAttendanceAction,
    ) => {
      const id = snapshotParticipation.id;
      if (busyRef.current.has(id)) return;
      if (journalHydration.blocked) {
        throw new ApiError(
          journalHydration.status === 'failed'
            ? 'Không thể đọc hồ sơ chờ đối soát trên thiết bị. Vui lòng thử lại hoặc liên hệ quản lý.'
            : 'Hồ sơ chờ đối soát trên thiết bị bị lỗi định dạng. Vui lòng liên hệ quản lý trước khi thao tác tiếp.',
          409,
          'CREW_JOURNAL_BLOCKED',
        );
      }
      if (!journalHydration.ready) {
        throw new ApiError('Đang khôi phục trạng thái hồ sơ chờ đối soát. Vui lòng thử lại sau giây lát.', 409);
      }
      if (pendingByParticipationId[id]) {
        throw new ApiError('Lượt tham gia này đang chờ đối soát kết quả trước đó.', 409);
      }

      markBusy(id, true);
      setBanner(null);
      let persistedEntry: PendingActivityAttendance | null = null;
      let mutationSent = false;
      try {
        // 1-2. Fresh employee identity & effective permission verification
        await verifyCrewEmployeeAuthorization(crew.owner, crew.signedInAt, 'ACTIVITY_ATTENDANCE');

        // 3-5. Fresh preflight reads: activity, registration, participation
        const [freshActivity, freshRegistration, freshParticipation] = await Promise.all([
          readAssignedActivity(crew.owner, crew.signedInAt, snapshotActivity.id),
          readActivityRegistration(crew.owner, crew.signedInAt, snapshotRegistration.id),
          readActivityParticipation(crew.owner, crew.signedInAt, snapshotParticipation.id),
        ]);

        // 6. Exact identity & drift verification
        if (
          freshActivity.id !== snapshotActivity.id ||
          freshRegistration.id !== snapshotRegistration.id ||
          freshRegistration.activityId !== freshActivity.id ||
          freshRegistration.excursionId !== null ||
          freshRegistration.bookingPassengerId !== snapshotRegistration.bookingPassengerId ||
          freshParticipation.id !== snapshotParticipation.id ||
          freshParticipation.registrationId !== freshRegistration.id ||
          freshParticipation.status !== snapshotParticipation.status ||
          freshRegistration.status !== snapshotRegistration.status
        ) {
          void activityQuery.refetch();
          void registrationsQuery.refetch();
          void participationsQuery.refetch();
          throw new ApiError('Trạng thái hoạt động hoặc lượt tham gia vừa thay đổi. Vui lòng kiểm tra lại danh sách.', 409);
        }

        // 7. Re-validate action at exact preflight Date.now()
        const allowedNow = crewActivityAttendanceActions(
          freshParticipation,
          freshRegistration,
          freshActivity,
          Date.now(),
          true,
        );
        if (!allowedNow.includes(action)) {
          throw new ApiError('Thao tác điểm danh không còn hợp lệ theo trạng thái hoặc khung giờ hiện tại.', 409);
        }

        // 8. Persist durable recovery journal BEFORE sending the single mutation
        const candidateEntry: PendingActivityAttendance = {
          backend: crew.backend,
          owner: crew.owner,
          activityId: snapshotActivity.id,
          registrationId: snapshotRegistration.id,
          participationId: id,
          bookingPassengerId: snapshotRegistration.bookingPassengerId,
          action,
          expectedStatus: expectedStatusForAction(action),
          createdAt: Date.now(),
        };
        await setPendingActivityAttendance(candidateEntry);
        persistedEntry = candidateEntry;

        // Revalidate live employee scope after journal persistence and before POST.
        assertCrewScopeActive(crew.backend, crew.owner, crew.signedInAt);

        mutationSent = true;
        const raw = await recordActivityAttendance(crew.owner, crew.signedInAt, id, action);
        const verified = verifyCrewActivityAttendanceOutcome(freshParticipation, raw, action);

        updateParticipationInCache(verified);
        await clearPendingActivityAttendance(candidateEntry);
        if (mountedRef.current && isCrewScopeActive(crew.backend, crew.owner, crew.signedInAt)) {
          hapticSuccess();
          setBanner({
            tone: 'completed',
            title: `Đã ${crewAttendanceActionLabels[action].toLowerCase()}`,
            body: `${shortBookingPassengerReference(freshRegistration.bookingPassengerId)} · ${crewParticipationStatusMeta[verified.status].label}`,
          });
        }
        void queryClient.invalidateQueries({ queryKey: registrationsKey });
        void queryClient.invalidateQueries({ queryKey: [...crew.key, 'activities'] });
      } catch (error) {
        if (isAccessRevokedError(error)) {
          if (persistedEntry) {
            await clearPendingActivityAttendance(persistedEntry).catch(() => {});
          }
          if (error instanceof ApiError && error.code === 'CREW_PERMISSION_REVOKED') {
            void crew.refreshEmployee();
            throw error;
          }
          handleAssignmentRevoked();
          return;
        }
        if (mutationSent && isUncertainMutationError(error)) {
          // Durable journal was already persisted prior to mutation; keep it for GET reconciliation.
          return;
        }
        if (persistedEntry) {
          await clearPendingActivityAttendance(persistedEntry).catch(() => {});
        }
        throw error;
      } finally {
        markBusy(id, false);
      }
    },
    [
      activityQuery,
      crew,
      handleAssignmentRevoked,
      journalHydration.blocked,
      journalHydration.ready,
      journalHydration.status,
      markBusy,
      participationsQuery,
      pendingByParticipationId,
      queryClient,
      registrationsKey,
      registrationsQuery,
      updateParticipationInCache,
    ],
  );

  const reconcileAttendance = useCallback(
    async (participation: CrewActivityParticipation) => {
      const id = participation.id;
      if (busyRef.current.has(id)) return;
      const pending = pendingByParticipationId[id];
      if (!pending) return;

      markBusy(id, true);
      try {
        await verifyCrewEmployeeAuthorization(crew.owner, crew.signedInAt, 'ACTIVITY_ATTENDANCE');
        const [freshParticipation, freshRegistration] = await Promise.all([
          readActivityParticipation(crew.owner, crew.signedInAt, id),
          readActivityRegistration(crew.owner, crew.signedInAt, pending.registrationId),
        ]);

        if (
          freshParticipation.id !== pending.participationId ||
          freshParticipation.registrationId !== pending.registrationId ||
          freshRegistration.id !== pending.registrationId ||
          freshRegistration.activityId !== pending.activityId ||
          freshRegistration.excursionId !== null ||
          freshRegistration.bookingPassengerId !== pending.bookingPassengerId
        ) {
          throw new ApiError('Hồ sơ đối soát không khớp lượt tham gia ban đầu.', 502, 'CREW_INVALID_RESPONSE');
        }

        updateParticipationInCache(freshParticipation);
        const resolved = isResolvedActivityStatus(pending.action, freshParticipation.status);
        if (resolved) {
          await clearPendingActivityAttendance(pending);
        }
        if (mountedRef.current) {
          setBanner({
            tone: resolved ? 'completed' : 'waiting',
            title: resolved
              ? 'Đã đối soát trạng thái hệ thống'
              : 'Hệ thống đang hiển thị trạng thái chưa thay đổi',
            body: resolved
              ? `${shortBookingPassengerReference(pending.bookingPassengerId)} hiện ở trạng thái "${crewParticipationStatusMeta[freshParticipation.status].label}" trên máy chủ.`
              : `${shortBookingPassengerReference(pending.bookingPassengerId)} hiện vẫn ở trạng thái "${crewParticipationStatusMeta[freshParticipation.status].label}". Chưa thể kết luận chắc chắn yêu cầu trước đã bị hủy; kiểm tra lại hoặc liên hệ quản lý trước khi thao tác tiếp.`,
          });
        }
        void registrationsQuery.refetch();
      } catch (error) {
        if (isAccessRevokedError(error)) {
          handleAssignmentRevoked();
          return;
        }
        if (mountedRef.current) {
          setBanner({
            tone: 'error',
            title: 'Chưa thể đối soát trạng thái',
            body: posError(error),
          });
        }
      } finally {
        markBusy(id, false);
      }
    },
    [
      crew.owner,
      crew.signedInAt,
      handleAssignmentRevoked,
      markBusy,
      pendingByParticipationId,
      registrationsQuery,
      updateParticipationInCache,
    ],
  );

  const promptAttendance = useCallback(
    (
      currentActivity: CrewActivity,
      registration: CrewActivityRegistration,
      participation: CrewActivityParticipation,
      action: CrewAttendanceAction,
    ) => {
      if (busyRef.current.has(participation.id) || pendingByParticipationId[participation.id]) return;
      const label = crewAttendanceActionLabels[action];
      const refText = shortBookingPassengerReference(registration.bookingPassengerId);
      confirm.open({
        title: `Xác nhận ${label.toLowerCase()}`,
        description: `${label} cho ${refText} tại hoạt động "${currentActivity.name}".`,
        run: () => executeAttendance(currentActivity, registration, participation, action),
      });
    },
    [confirm, executeAttendance, pendingByParticipationId],
  );

  if (!validActivityId) {
    return (
      <PosPage title="Chi tiết hoạt động" hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Mã hoạt động không hợp lệ" />
        <PosEmptyState
          icon="error"
          title="Không tìm thấy hoạt động"
          description="Đường dẫn hoạt động không đúng định dạng."
          actionLabel="Về danh sách hoạt động"
          onAction={() => nav.navigate('/crew/activities')}
        />
      </PosPage>
    );
  }

  if (!crew.capabilities.canReadActivities) {
    return (
      <PosPage title="Chi tiết hoạt động" hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Chi tiết hoạt động" />
        <PosEmptyState
          icon="lock"
          title="Chưa được cấp quyền xem hoạt động"
          description="Liên hệ quản lý phụ trách để kiểm tra quyền công việc của bạn."
          actionLabel="Về trang công việc"
          onAction={() => nav.navigate('/crew')}
        />
      </PosPage>
    );
  }

  if (activityQuery.isPending && !activityQuery.error) {
    return (
      <PosPage title="Chi tiết hoạt động" hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Đang tải thông tin hoạt động" />
        <View style={posPane}>
          <Loading text="Đang tải chi tiết hoạt động…" />
        </View>
      </PosPage>
    );
  }

  if (!activity || activityQuery.error) {
    return (
      <PosPage title="Chi tiết hoạt động" hideHeader refreshing={refreshing} refresh={onRefresh}>
        <PosHeader eyebrow="OCEVIE CREW" title="Không tải được hoạt động" />
        <PosEmptyState
          icon="error"
          title="Chưa thể hiển thị chi tiết hoạt động"
          description={posError(activityQuery.error)}
          actionLabel="Thử lại"
          onAction={() => { void activityQuery.refetch(); }}
          secondaryLabel="Về danh sách hoạt động"
          onSecondary={() => nav.navigate('/crew/activities')}
        />
      </PosPage>
    );
  }

  const meta = crewActivityStatusMeta[activity.status];
  const media = resolveActivityMedia({ id: activity.id, code: activity.code, name: activity.name });
  const participationDataReady =
    !registrationsQuery.isPending &&
    !registrationsQuery.error &&
    !participationsQuery.isPending &&
    !participationsQuery.error;

  const canShowAttendance = crew.capabilities.canReadActivityParticipations;
  const canShowRegistrations = crew.capabilities.canReadActivityRegistrations;

  return (
    <PosPage title={activity.name} hideHeader refreshing={refreshing} refresh={onRefresh}>
      <View style={styles.heroCard}>
        <Image source={media.asset} style={styles.heroImage} contentFit="cover" accessibilityLabel={media.alt} />
        <View style={styles.heroBody}>
          <View style={styles.heroTop}>
            <Text style={styles.heroEyebrow}>{activity.code}</Text>
            <PosStatusBadge label={meta.label} tone={meta.tone} />
          </View>
          <Text style={styles.heroTitle}>{activity.name}</Text>
          <Text style={styles.heroTime}>
            {formatDeviceTimeRange(activity.startTime, activity.endTime, deviceTz)}
          </Text>
          {activity.description ? <Text style={styles.heroDesc}>{activity.description}</Text> : null}
        </View>
      </View>

      {journalHydration.blocked ? (
        <View accessibilityRole="alert" style={[styles.banner, styles.bannerError]}>
          <Text style={styles.bannerTitle}>
            {journalHydration.status === 'failed'
              ? 'Chưa thể kiểm tra thao tác điểm danh đang chờ'
              : 'Dữ liệu điểm danh lưu tạm cần quản lý kiểm tra'}
          </Text>
          <Text style={styles.bannerBody}>
            Các thao tác điểm danh đang tạm khóa để tránh ghi trùng. Vui lòng khởi động lại ứng dụng hoặc liên hệ quản lý.
          </Text>
        </View>
      ) : !journalHydration.ready ? (
        <View style={[styles.banner, styles.bannerWarn]}>
          <Text style={styles.bannerTitle}>Đang kiểm tra trạng thái điểm danh trước đó…</Text>
          <Text style={styles.bannerBody}>
            Các nút điểm danh sẽ sẵn sàng ngay khi hoàn tất kiểm tra các thao tác đang chờ trên thiết bị.
          </Text>
        </View>
      ) : null}

      {banner ? (
        <View
          accessibilityRole="alert"
          style={[
            styles.banner,
            banner.tone === 'completed'
              ? styles.bannerSuccess
              : banner.tone === 'waiting'
                ? styles.bannerWarn
                : styles.bannerError,
          ]}>
          <View style={styles.bannerTop}>
            <Text style={styles.bannerTitle}>{banner.title}</Text>
            <Pressable onPress={() => setBanner(null)} accessibilityRole="button" hitSlop={8}>
              <Text style={styles.bannerDismiss}>Đóng</Text>
            </Pressable>
          </View>
          <Text style={styles.bannerBody}>{banner.body}</Text>
        </View>
      ) : null}

      <View style={styles.infoCard}>
        <PosSectionHeader title="Tổng quan hoạt động" />
        <FactRow label="Địa điểm" value={activity.location ?? 'Chưa cập nhật'} />
        {activity.meetingPoint ? <FactRow label="Điểm tập trung" value={activity.meetingPoint} /> : null}
        {activity.deckName ? (
          <FactRow
            label="Boong"
            value={activity.deckNumber != null ? `Boong ${activity.deckNumber} · ${activity.deckName}` : activity.deckName}
          />
        ) : null}
        {activity.cabinNumber ? <FactRow label="Phòng / khu vực" value={activity.cabinNumber} /> : null}
        {activity.capacity != null ? <FactRow label="Sức chứa cấu hình" value={`${activity.capacity} chỗ`} /> : null}
      </View>

      {canShowAttendance && canShowRegistrations ? (
        <View style={styles.tabBar} accessibilityRole="tablist">
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === 'attendance' }}
            onPress={() => setTab('attendance')}
            style={[styles.tabButton, tab === 'attendance' && styles.tabButtonActive]}>
            <Text style={[styles.tabText, tab === 'attendance' && styles.tabTextActive]}>
              Điểm danh {participationDataReady ? `(${joinedParticipations.length})` : ''}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === 'registrations' }}
            onPress={() => setTab('registrations')}
            style={[styles.tabButton, tab === 'registrations' && styles.tabButtonActive]}>
            <Text style={[styles.tabText, tab === 'registrations' && styles.tabTextActive]}>
              Đăng ký {!registrationsQuery.isPending && !registrationsQuery.error ? `(${registrations.length})` : ''}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {tab === 'attendance' && canShowAttendance ? (
        <>
          <PosSectionHeader title="Danh sách tham gia & điểm danh" />

          {registrationsQuery.isPending || participationsQuery.isPending ? (
            <View style={posPane}>
              <Loading text="Đang tải danh sách tham gia…" />
            </View>
          ) : registrationsQuery.error || participationsQuery.error ? (
            <PosEmptyState
              icon="error"
              title="Không tải được danh sách tham gia"
              description={posError(registrationsQuery.error ?? participationsQuery.error)}
              actionLabel="Tải lại"
              onAction={reloadAll}
            />
          ) : (
            <>
              <View style={styles.metricsRow}>
                <View style={styles.metricCell}>
                  <PosMetricCard
                    icon="person"
                    label="Lượt tham gia"
                    value={String(attendanceMetrics.total)}
                    tone="neutral"
                  />
                </View>
                <View style={styles.metricCell}>
                  <PosMetricCard
                    icon="check_circle"
                    label="Đã điểm danh"
                    value={`${attendanceMetrics.checkedIn}/${attendanceMetrics.total}`}
                    tone={attendanceMetrics.checkedIn > 0 ? 'active' : 'waiting'}
                  />
                </View>
                <View style={styles.metricCell}>
                  <PosMetricCard
                    icon="sailing"
                    label="Hoàn tất"
                    value={`${attendanceMetrics.completed}/${attendanceMetrics.total}`}
                    tone={attendanceMetrics.completed > 0 ? 'completed' : 'neutral'}
                  />
                </View>
              </View>

              <PosSearchField
                label="Tìm lượt tham gia"
                value={search}
                onChangeText={setSearch}
                placeholder="Tìm theo mã hồ sơ khách hoặc ghi chú…"
              />

              <View style={styles.filterRow}>
                {PARTICIPATION_FILTERS.map(item => {
                  const active = filter === item.key;
                  const count = participationCounts[item.key];
                  if (item.key !== 'ALL' && count === 0 && !active) return null;
                  return (
                    <Pressable
                      key={item.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        if (!active) hapticSelection();
                        setFilter(item.key);
                      }}
                      style={({ pressed }) => [
                        styles.chip,
                        active && styles.chipActive,
                        pressed && { opacity: 0.8 },
                      ]}>
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {item.label} ({count})
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {filteredParticipations.length === 0 ? (
                <PosEmptyState
                  icon="person"
                  title={
                    joinedParticipations.length === 0
                      ? 'Chưa có lượt tham gia để điểm danh'
                      : 'Không có lượt tham gia phù hợp'
                  }
                  description={
                    joinedParticipations.length === 0
                      ? 'Chỉ các đăng ký đã xác nhận mới có bản ghi tham gia để điểm danh.'
                      : 'Thử xóa từ khóa hoặc chọn bộ lọc khác.'
                  }
                  actionLabel={joinedParticipations.length === 0 ? undefined : 'Xem tất cả'}
                  onAction={
                    joinedParticipations.length === 0
                      ? undefined
                      : () => {
                          setSearch('');
                          setFilter('ALL');
                        }
                  }
                />
              ) : (
                <View style={styles.list}>
                  {filteredParticipations.map(({ participation, registration }) => {
                    const pMeta = crewParticipationStatusMeta[participation.status];
                    const isBusy = Boolean(busyIds[participation.id]);
                    const pending = pendingByParticipationId[participation.id];
                    const actions = crewActivityAttendanceActions(
                      participation,
                      registration,
                      activity,
                      uiNow,
                      crew.capabilities.canRecordActivityAttendance,
                    );

                    return (
                      <View key={participation.id} style={styles.itemCard}>
                        <View style={styles.itemTop}>
                          <View style={styles.itemIdentity}>
                            <Text style={styles.itemTitle}>
                              {shortBookingPassengerReference(registration.bookingPassengerId)}
                            </Text>
                            <Text style={styles.itemMeta}>Số chỗ: {registration.quantity}</Text>
                            {participation.checkInTime ? (
                              <Text style={styles.itemMeta}>
                                Điểm danh vào: {formatDeviceDateTime(participation.checkInTime, deviceTz)}
                              </Text>
                            ) : null}
                            {participation.checkOutTime ? (
                              <Text style={styles.itemMeta}>
                                Rời hoạt động: {formatDeviceDateTime(participation.checkOutTime, deviceTz)}
                              </Text>
                            ) : null}
                          </View>
                          <PosStatusBadge label={pMeta.label} tone={pMeta.tone} />
                        </View>

                        {pending ? (
                          <View style={styles.uncertainBox}>
                            <Text style={styles.uncertainText}>
                              {`Chưa xác nhận được kết quả thao tác "${crewAttendanceActionLabels[pending.action]}". Kiểm tra lại trạng thái trên hệ thống trước khi thao tác tiếp.`}
                            </Text>
                            <PassengerButton
                              label="Kiểm tra lại kết quả"
                              variant="secondary"
                              loading={isBusy}
                              disabled={isBusy}
                              onPress={() => { void reconcileAttendance(participation); }}
                            />
                          </View>
                        ) : actions.length > 0 ? (
                          <View style={styles.actionRow}>
                            {actions.map(action => (
                              <PassengerButton
                                compact
                                key={action}
                                label={crewAttendanceActionLabels[action]}
                                variant={action === 'check-in' || action === 'complete' ? 'filled' : 'secondary'}
                                loading={isBusy}
                                disabled={isBusy || confirm.pending || !journalHydration.ready || journalHydration.blocked}
                                onPress={() => promptAttendance(activity, registration, participation, action)}
                              />
                            ))}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              )}
            </>
          )}
        </>
      ) : null}

      {tab === 'registrations' && canShowRegistrations ? (
        <>
          <PosSectionHeader title="Danh sách đăng ký" />

          {registrationsQuery.isPending ? (
            <View style={posPane}>
              <Loading text="Đang tải danh sách đăng ký…" />
            </View>
          ) : registrationsQuery.error ? (
            <PosEmptyState
              icon="error"
              title="Không tải được danh sách đăng ký"
              description={posError(registrationsQuery.error)}
              actionLabel="Tải lại"
              onAction={() => { void registrationsQuery.refetch(); }}
            />
          ) : (
            <>
              <PosSearchField
                label="Tìm đăng ký"
                value={search}
                onChangeText={setSearch}
                placeholder="Tìm theo mã hồ sơ khách hoặc ghi chú…"
              />
              {filteredRegistrations.length === 0 ? (
                <PosEmptyState
                  icon="assignment_ind"
                  title={registrations.length === 0 ? 'Chưa có đăng ký' : 'Không có đăng ký phù hợp'}
                  description={
                    registrations.length === 0
                      ? 'Chưa có hành khách nào đăng ký hoạt động này.'
                      : 'Thử xóa từ khóa tìm kiếm.'
                  }
                />
              ) : (
                <View style={styles.list}>
                  {filteredRegistrations.map(row => {
                    const rMeta = crewRegistrationStatusMeta[row.status];
                    return (
                      <View key={row.id} style={styles.itemCard}>
                        <View style={styles.itemTop}>
                          <View style={styles.itemIdentity}>
                            <Text style={styles.itemTitle}>
                              {shortBookingPassengerReference(row.bookingPassengerId)}
                            </Text>
                            <Text style={styles.itemMeta}>Số chỗ đăng ký: {row.quantity}</Text>
                            {row.registeredAt ? (
                              <Text style={styles.itemMeta}>
                                Đăng ký lúc: {formatDeviceDateTime(row.registeredAt, deviceTz)}
                              </Text>
                            ) : null}
                            {row.notes ? <Text style={styles.itemMeta}>Ghi chú: {row.notes}</Text> : null}
                          </View>
                          <PosStatusBadge label={rMeta.label} tone={rMeta.tone} />
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </>
          )}
        </>
      ) : null}

      {!canShowAttendance && !canShowRegistrations ? (
        <PosEmptyState
          icon="lock"
          title="Chỉ có quyền xem thông tin hoạt động"
          description="Tài khoản hiện tại chưa được cấp quyền xem đăng ký hoặc điểm danh hành khách."
        />
      ) : null}

      {confirm.ui}
    </PosPage>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    overflow: 'hidden',
  },
  heroImage: { width: '100%', height: 136, backgroundColor: posTheme.surface.cardMuted },
  heroBody: { padding: spacing.md, gap: 6 },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  heroEyebrow: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.6, color: posTheme.brand.tealDark },
  heroTitle: { fontSize: 19, lineHeight: 25, fontWeight: '800', color: posTheme.text.primary },
  heroTime: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: posTheme.brand.tealDark },
  heroDesc: { fontSize: 13.5, lineHeight: 19, color: posTheme.text.secondary, marginTop: 2 },
  banner: { borderRadius: 12, borderWidth: 1, padding: spacing.md, gap: 4 },
  bannerSuccess: { backgroundColor: posTheme.status.completed.background, borderColor: posTheme.status.completed.border },
  bannerWarn: { backgroundColor: posTheme.status.waiting.background, borderColor: posTheme.status.waiting.border },
  bannerError: { backgroundColor: posTheme.status.error.background, borderColor: posTheme.status.error.border },
  bannerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  bannerTitle: { fontSize: 14, fontWeight: '800', color: posTheme.text.primary, flex: 1 },
  bannerDismiss: { fontSize: 13, fontWeight: '700', color: posTheme.brand.tealDark },
  bannerBody: { fontSize: 13, lineHeight: 18, color: posTheme.text.secondary },
  infoCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  factRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: posTheme.surface.border,
  },
  factLabel: { fontSize: 13, color: posTheme.text.secondary, flexShrink: 0 },
  factValue: { fontSize: 13.5, fontWeight: '600', color: posTheme.text.primary, flex: 1, textAlign: 'right' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: posTheme.surface.cardMuted,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  tabButton: {
    flex: 1,
    minHeight: controls.touch,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  tabButtonActive: { backgroundColor: posTheme.surface.card },
  tabText: { fontSize: 13.5, fontWeight: '600', color: posTheme.text.secondary },
  tabTextActive: { color: posTheme.brand.tealDark, fontWeight: '800' },
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  metricCell: { flexGrow: 1, flexBasis: 100, minWidth: 96 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    minHeight: controls.touch,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    backgroundColor: posTheme.surface.card,
    justifyContent: 'center',
  },
  chipActive: { borderColor: posTheme.brand.teal, backgroundColor: posTheme.brand.tealSoft },
  chipText: { fontSize: 13, fontWeight: '600', color: posTheme.text.secondary },
  chipTextActive: { color: posTheme.brand.tealDark, fontWeight: '700' },
  list: { gap: spacing.sm },
  itemCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  itemIdentity: { flex: 1, minWidth: 0, gap: 3 },
  itemTitle: { fontSize: 15, lineHeight: 20, fontWeight: '800', color: posTheme.text.primary },
  itemMeta: { fontSize: 12.5, lineHeight: 17, color: posTheme.text.secondary },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  uncertainBox: {
    backgroundColor: posTheme.status.waiting.background,
    borderWidth: 1,
    borderColor: posTheme.status.waiting.border,
    borderRadius: 10,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  uncertainText: { fontSize: 13, lineHeight: 18, color: posTheme.status.waiting.foreground },
});
