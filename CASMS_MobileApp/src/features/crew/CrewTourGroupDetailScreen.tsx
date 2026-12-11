import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { controls, spacing } from '@/constants/ocevie';
import { resolveExcursionMedia } from '@/constants/passenger-media';
import { useAuth } from '@/features/auth/session-store';
import { formatDeviceDateTime, formatTime, validTimeZone } from '@/features/itinerary/api-format';
import { Loading } from '@/features/passenger-actions/PassengerActionUI';
import { useCrewNavigation } from '@/hooks/use-crew-navigation';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePosRefresh } from '@/hooks/use-pos-refresh';
import { ApiError, getApiUrl } from '@/lib/api';
import { hapticSelection, hapticSuccess } from '@/lib/haptics';

import { posTheme } from '../pos/pos-theme';
import {
  Notice,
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
import { useCrew } from './CrewLayout';
import {
  listTourGroupPassengers,
  readCrewExcursion,
  readTourGroupDetail,
  readTourGroupPassenger,
  recordTourDeparture,
  recordTourReturn,
  verifyCrewEmployeeAuthorization,
} from './crew-api';
import {
  crewUuid,
  type TourGroup,
  type TourGroupPassenger,
  type TourGroupPassengerAssignmentStatus,
} from './crew-contracts';
import {
  canRecordDeparture,
  canRecordReturn,
  crewPassengerDisplayName,
  passengerAssignmentStatusMeta,
  tourGroupStatusMeta,
  verifyDepartureOutcome,
  verifyReturnOutcome,
} from './crew-lifecycle';
import {
  clearPendingTourAttendance,
  setPendingTourAttendance,
  useCrewPendingHydration,
  usePendingTourAttendanceMap,
  type PendingTourAttendance,
} from './crew-pending-store';

type AttendanceActionKind = 'departure' | 'return';
type PassengerFilter = 'ALL' | TourGroupPassengerAssignmentStatus;

type BannerNotice = {
  tone: 'completed' | 'error' | 'waiting';
  title: string;
  body: string;
};

const PASSENGER_FILTERS: readonly { key: PassengerFilter; label: string }[] = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'ASSIGNED', label: 'Chưa điểm danh' },
  { key: 'CHECKED_IN', label: 'Đã có mặt' },
  { key: 'COMPLETED', label: 'Đã quay về' },
  { key: 'CANCELLED', label: 'Đã hủy' },
];

function isGuideRevokedError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.code !== 'CREW_PERMISSION_REVOKED' &&
    (error.status === 403 || error.code === 'CREW_GUIDE_REVOKED')
  );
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

function isUncertainMutationError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
}

function FactRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.factRow}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

export function CrewTourGroupDetailScreen({ groupId }: { groupId: string }) {
  const crew = useCrew();
  const nav = useCrewNavigation(crew.scopeKey);
  const deviceTz = useDeviceTimeZone();
  const queryClient = useQueryClient();

  const validGroupId = useMemo(() => {
    const parsed = crewUuid.safeParse(groupId);
    return parsed.success ? parsed.data : null;
  }, [groupId]);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<PassengerFilter>('ALL');
  const [banner, setBanner] = useState<BannerNotice | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const busyRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const revokedHandledRef = useRef(false);

  const journalHydration = useCrewPendingHydration(crew.backend, crew.owner);
  const pendingByAssignmentId = usePendingTourAttendanceMap(
    crew.backend,
    crew.owner,
    validGroupId ?? 'invalid',
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const detailKey = useMemo(
    () => [...crew.key, 'tour-group', validGroupId ?? 'invalid'] as const,
    [crew.key, validGroupId],
  );
  const passengersKey = useMemo(
    () => [...crew.key, 'tour-group-passengers', validGroupId ?? 'invalid'] as const,
    [crew.key, validGroupId],
  );

  const groupQuery = useQuery({
    queryKey: detailKey,
    queryFn: ({ signal }) => readTourGroupDetail(crew.owner, crew.signedInAt, validGroupId!, signal),
    enabled: Boolean(validGroupId) && crew.capabilities.canReadTourGroups,
    retry: false,
  });

  const group = groupQuery.error ? undefined : groupQuery.data;

  const passengersQuery = useQuery({
    queryKey: passengersKey,
    queryFn: ({ signal }) =>
      listTourGroupPassengers(
        crew.owner,
        crew.signedInAt,
        group!.tourGroupId,
        group!.shoreExcursionId,
        signal,
      ),
    enabled: Boolean(group) && crew.capabilities.canReadTourPassengers,
    retry: false,
  });

  const excursionQuery = useQuery({
    queryKey: [...crew.key, 'excursion', group?.shoreExcursionId ?? 'none'],
    queryFn: ({ signal }) =>
      readCrewExcursion(crew.owner, crew.signedInAt, group!.shoreExcursionId, signal),
    enabled: Boolean(group?.shoreExcursionId) && crew.capabilities.canReadExcursions,
    retry: false,
  });

  const handleGuideRevoked = useCallback(() => {
    if (revokedHandledRef.current) return;
    revokedHandledRef.current = true;
    void queryClient.cancelQueries({ queryKey: detailKey });
    void queryClient.cancelQueries({ queryKey: passengersKey });
    queryClient.removeQueries({ queryKey: detailKey });
    queryClient.removeQueries({ queryKey: passengersKey });
    void queryClient.invalidateQueries({ queryKey: [...crew.key, 'tour-groups'] });
    void crew.refreshEmployee();
    nav.navigate('/crew/tours');
  }, [crew, detailKey, nav, passengersKey, queryClient]);

  useEffect(() => {
    if (isGuideRevokedError(groupQuery.error) || isGuideRevokedError(passengersQuery.error)) {
      handleGuideRevoked();
    }
  }, [groupQuery.error, handleGuideRevoked, passengersQuery.error]);

  const reloadAll = useCallback(() => {
    if (!validGroupId) return;
    void groupQuery.refetch();
    if (crew.capabilities.canReadTourPassengers) void passengersQuery.refetch();
  }, [crew.capabilities.canReadTourPassengers, groupQuery, passengersQuery, validGroupId]);

  const confirm = usePosConfirmation(reloadAll, Boolean(group), false);

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    if (!validGroupId) return;
    const tasks: Promise<unknown>[] = [crew.refreshEmployee(), groupQuery.refetch()];
    if (crew.capabilities.canReadTourPassengers) tasks.push(passengersQuery.refetch());
    if (crew.capabilities.canReadExcursions && group?.shoreExcursionId) tasks.push(excursionQuery.refetch());
    await Promise.allSettled(tasks);
  });

  const passengers = useMemo(
    () => (passengersQuery.error || !passengersQuery.data ? [] : passengersQuery.data),
    [passengersQuery.data, passengersQuery.error],
  );

  // Real progress strictly from loaded passenger rows — never use maximumCapacity as denominator.
  const attendanceStats = useMemo(() => {
    const active = passengers.filter(p => p.assignmentStatus !== 'CANCELLED');
    const assigned = active.filter(p => p.assignmentStatus === 'ASSIGNED').length;
    const departed = active.filter(
      p => p.assignmentStatus === 'CHECKED_IN' || p.assignmentStatus === 'COMPLETED',
    ).length;
    const returned = active.filter(p => p.assignmentStatus === 'COMPLETED').length;
    return { totalActive: active.length, assigned, departed, returned };
  }, [passengers]);

  const filterCounts = useMemo(() => {
    const map: Record<PassengerFilter, number> = {
      ALL: passengers.length,
      ASSIGNED: 0,
      CHECKED_IN: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    };
    for (const row of passengers) {
      map[row.assignmentStatus] += 1;
    }
    return map;
  }, [passengers]);

  const filteredPassengers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return passengers.filter(row => {
      if (filter !== 'ALL' && row.assignmentStatus !== filter) return false;
      if (!term) return true;
      const name = crewPassengerDisplayName(row).toLowerCase();
      return name.includes(term);
    });
  }, [filter, passengers, search]);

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

  const updatePassengerRowInCache = useCallback(
    (updated: TourGroupPassenger) => {
      queryClient.setQueryData<TourGroupPassenger[]>(passengersKey, prev =>
        prev
          ? prev.map(row =>
              row.tourGroupPassengerId === updated.tourGroupPassengerId ? updated : row,
            )
          : prev,
      );
    },
    [passengersKey, queryClient],
  );

  const executeAttendance = useCallback(
    async (snapshotGroup: TourGroup, snapshotPassenger: TourGroupPassenger, kind: AttendanceActionKind) => {
      const id = snapshotPassenger.tourGroupPassengerId;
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
      if (pendingByAssignmentId[id]) {
        throw new ApiError('Hồ sơ hành khách này đang chờ đối soát kết quả trước đó.', 409);
      }

      markBusy(id, true);
      setBanner(null);
      let persistedEntry: PendingTourAttendance | null = null;
      let mutationSent = false;
      try {
        // 1-2. Fresh employee identity & effective permission verification
        await verifyCrewEmployeeAuthorization(
          crew.owner,
          crew.signedInAt,
          'TOUR_GROUP_PASSENGER_ATTENDANCE',
        );

        // 3-4. Fresh preflight reads: tour group & assignment
        const [freshGroup, freshPassenger] = await Promise.all([
          readTourGroupDetail(crew.owner, crew.signedInAt, snapshotGroup.tourGroupId),
          readTourGroupPassenger(crew.owner, crew.signedInAt, id),
        ]);
        queryClient.setQueryData(detailKey, freshGroup);

        // 5-6. Exact identity & drift check against opened confirmation
        if (
          freshGroup.tourGroupId !== snapshotGroup.tourGroupId ||
          freshGroup.shoreExcursionId !== snapshotGroup.shoreExcursionId ||
          freshPassenger.tourGroupPassengerId !== snapshotPassenger.tourGroupPassengerId ||
          freshPassenger.tourGroupId !== freshGroup.tourGroupId ||
          freshPassenger.shoreExcursionId !== freshGroup.shoreExcursionId ||
          freshPassenger.passengerId !== snapshotPassenger.passengerId ||
          freshGroup.status !== snapshotGroup.status ||
          freshPassenger.assignmentStatus !== snapshotPassenger.assignmentStatus
        ) {
          void passengersQuery.refetch();
          throw new ApiError(
            'Trạng thái đoàn hoặc hành khách vừa thay đổi. Vui lòng đóng xác nhận và kiểm tra lại danh sách.',
            409,
          );
        }

        // 7-8. Validate action on fresh state
        const validNow =
          kind === 'departure'
            ? canRecordDeparture(freshGroup, freshPassenger, true)
            : canRecordReturn(freshGroup, freshPassenger, true);
        if (!validNow) {
          throw new ApiError(
            kind === 'departure'
              ? 'Trạng thái đoàn hoặc hành khách không còn phù hợp để điểm danh khởi hành.'
              : 'Trạng thái đoàn hoặc hành khách không còn phù hợp để xác nhận quay về.',
            409,
          );
        }

        // 9. Persist durable recovery journal BEFORE sending the single mutation
        const candidateEntry: PendingTourAttendance = {
          backend: crew.backend,
          owner: crew.owner,
          tourGroupId: snapshotGroup.tourGroupId,
          shoreExcursionId: snapshotGroup.shoreExcursionId,
          tourGroupPassengerId: id,
          passengerId: snapshotPassenger.passengerId,
          action: kind,
          expectedStatus: kind === 'departure' ? 'CHECKED_IN' : 'COMPLETED',
          createdAt: Date.now(),
        };
        await setPendingTourAttendance(candidateEntry);
        persistedEntry = candidateEntry;

        // Revalidate live employee scope after journal persistence and before POST.
        assertCrewScopeActive(crew.backend, crew.owner, crew.signedInAt);

        mutationSent = true;
        const raw =
          kind === 'departure'
            ? await recordTourDeparture(crew.owner, crew.signedInAt, id)
            : await recordTourReturn(crew.owner, crew.signedInAt, id);
        const verified =
          kind === 'departure'
            ? verifyDepartureOutcome(freshPassenger, raw)
            : verifyReturnOutcome(freshPassenger, raw);

        updatePassengerRowInCache(verified);
        await clearPendingTourAttendance(candidateEntry);
        if (mountedRef.current && isCrewScopeActive(crew.backend, crew.owner, crew.signedInAt)) {
          hapticSuccess();
          setBanner({
            tone: 'completed',
            title: kind === 'departure' ? 'Đã điểm danh khởi hành' : 'Đã xác nhận quay về',
            body: `${crewPassengerDisplayName(verified)} · ${
              kind === 'departure'
                ? formatDeviceDateTime(verified.checkedInAt, deviceTz)
                : formatDeviceDateTime(verified.returnedAt, deviceTz)
            }`,
          });
        }
        void queryClient.invalidateQueries({ queryKey: [...crew.key, 'tour-groups'] });
      } catch (error) {
        if (error instanceof ApiError && error.code === 'CREW_PERMISSION_REVOKED') {
          if (persistedEntry) {
            await clearPendingTourAttendance(persistedEntry).catch(() => {});
          }
          void crew.refreshEmployee();
          throw error;
        }
        if (isGuideRevokedError(error)) {
          if (persistedEntry) {
            await clearPendingTourAttendance(persistedEntry).catch(() => {});
          }
          handleGuideRevoked();
          return;
        }
        if (mutationSent && isUncertainMutationError(error)) {
          // Durable journal was already persisted prior to mutation; keep it for GET reconciliation.
          return;
        }
        if (persistedEntry) {
          await clearPendingTourAttendance(persistedEntry).catch(() => {});
        }
        throw error;
      } finally {
        markBusy(id, false);
      }
    },
    [
      crew,
      detailKey,
      deviceTz,
      handleGuideRevoked,
      journalHydration.blocked,
      journalHydration.ready,
      journalHydration.status,
      markBusy,
      passengersQuery,
      pendingByAssignmentId,
      queryClient,
      updatePassengerRowInCache,
    ],
  );

  const reconcileAttendance = useCallback(
    async (passenger: TourGroupPassenger) => {
      const id = passenger.tourGroupPassengerId;
      if (busyRef.current.has(id)) return;
      const pending = pendingByAssignmentId[id];
      if (!pending) return;

      markBusy(id, true);
      try {
        await verifyCrewEmployeeAuthorization(
          crew.owner,
          crew.signedInAt,
          'TOUR_GROUP_PASSENGER_ATTENDANCE',
        );
        const fresh = await readTourGroupPassenger(crew.owner, crew.signedInAt, id);

        // Exact-identity verification before updating cache or clearing pending state
        if (
          fresh.tourGroupPassengerId !== pending.tourGroupPassengerId ||
          fresh.tourGroupId !== pending.tourGroupId ||
          fresh.shoreExcursionId !== pending.shoreExcursionId ||
          fresh.passengerId !== pending.passengerId
        ) {
          throw new ApiError('Hồ sơ đối soát không khớp hành khách ban đầu.', 502, 'CREW_INVALID_RESPONSE');
        }

        updatePassengerRowInCache(fresh);
        const resolved =
          fresh.assignmentStatus === 'CANCELLED' ||
          (pending.action === 'departure'
            ? (fresh.assignmentStatus === 'CHECKED_IN' && Boolean(fresh.checkedInAt)) ||
              fresh.assignmentStatus === 'COMPLETED'
            : fresh.assignmentStatus === 'COMPLETED' && Boolean(fresh.returnedAt));

        if (resolved) {
          await clearPendingTourAttendance(pending);
        }

        if (mountedRef.current) {
          setBanner({
            tone: resolved ? 'completed' : 'waiting',
            title: resolved
              ? 'Đã đối soát trạng thái hệ thống'
              : 'Hệ thống đang hiển thị trạng thái chưa thay đổi',
            body: resolved
              ? `${crewPassengerDisplayName(fresh)} hiện ở trạng thái "${passengerAssignmentStatusMeta[fresh.assignmentStatus].label}" trên máy chủ.`
              : `${crewPassengerDisplayName(fresh)} hiện vẫn ở trạng thái "${passengerAssignmentStatusMeta[fresh.assignmentStatus].label}". Chưa thể kết luận chắc chắn yêu cầu trước đã bị hủy; kiểm tra lại hoặc liên hệ quản lý trước khi thao tác tiếp.`,
          });
        }
        void groupQuery.refetch();
      } catch (error) {
        if (error instanceof ApiError && error.code === 'CREW_PERMISSION_REVOKED') {
          void crew.refreshEmployee();
        } else if (isGuideRevokedError(error)) {
          handleGuideRevoked();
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
      crew,
      groupQuery,
      handleGuideRevoked,
      markBusy,
      pendingByAssignmentId,
      updatePassengerRowInCache,
    ],
  );

  const promptAttendance = useCallback(
    (currentGroup: TourGroup, passenger: TourGroupPassenger, kind: AttendanceActionKind) => {
      const id = passenger.tourGroupPassengerId;
      if (busyRef.current.has(id) || pendingByAssignmentId[id]) return;
      const name = crewPassengerDisplayName(passenger);
      confirm.open({
        title: kind === 'departure' ? 'Xác nhận điểm danh khởi hành' : 'Xác nhận quay về',
        description:
          kind === 'departure'
            ? `Ghi nhận hành khách ${name} đã có mặt để khởi hành cùng đoàn "${currentGroup.groupCode}".`
            : `Ghi nhận hành khách ${name} đã quay về an toàn cùng đoàn "${currentGroup.groupCode}".`,
        run: () => executeAttendance(currentGroup, passenger, kind),
      });
    },
    [confirm, executeAttendance, pendingByAssignmentId],
  );

  if (!validGroupId) {
    return (
      <PosPage title="Chi tiết đoàn tour" hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Mã đoàn tour không hợp lệ" />
        <PosEmptyState
          icon="error"
          title="Không tìm thấy đoàn tour"
          description="Đường dẫn đoàn tour không đúng định dạng."
          actionLabel="Về danh sách đoàn tour"
          onAction={() => nav.navigate('/crew/tours')}
        />
      </PosPage>
    );
  }

  if (!crew.capabilities.canReadTourGroups) {
    return (
      <PosPage title="Chi tiết đoàn tour" hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Chi tiết đoàn tour" />
        <PosEmptyState
          icon="lock"
          title="Chưa được cấp quyền xem đoàn tour"
          description="Liên hệ quản lý phụ trách để kiểm tra quyền công việc của bạn."
          actionLabel="Về trang công việc"
          onAction={() => nav.navigate('/crew')}
        />
      </PosPage>
    );
  }

  if (groupQuery.isPending && !groupQuery.error) {
    return (
      <PosPage title="Chi tiết đoàn tour" hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Đang tải thông tin đoàn tour" />
        <View style={posPane}>
          <Loading text="Đang tải chi tiết đoàn tour…" />
        </View>
      </PosPage>
    );
  }

  if (!group || groupQuery.error) {
    return (
      <PosPage title="Chi tiết đoàn tour" hideHeader refreshing={refreshing} refresh={onRefresh}>
        <PosHeader eyebrow="OCEVIE CREW" title="Không tải được đoàn tour" />
        <PosEmptyState
          icon="error"
          title="Chưa thể hiển thị chi tiết đoàn tour"
          description={posError(groupQuery.error)}
          actionLabel="Thử lại"
          onAction={() => { void groupQuery.refetch(); }}
          secondaryLabel="Về danh sách đoàn"
          onSecondary={() => nav.navigate('/crew/tours')}
        />
      </PosPage>
    );
  }

  const groupMeta = tourGroupStatusMeta[group.status];
  const excursion = excursionQuery.error ? null : excursionQuery.data ?? null;
  const media = resolveExcursionMedia({
    id: group.shoreExcursionId,
    name: excursion?.excursionName ?? group.excursionName ?? group.groupCode,
    portName: excursion?.portName,
  });
  const portTz = validTimeZone(excursion?.portTimeZoneId);
  const showPortTzNote = Boolean(portTz && portTz !== deviceTz);
  const countMismatch =
    !passengersQuery.isPending &&
    !passengersQuery.error &&
    group.assignedPassengers !== attendanceStats.totalActive;

  const stageGuidance =
    group.status === 'ASSEMBLING'
      ? 'Đoàn đang tập trung — có thể điểm danh khởi hành cho hành khách chưa điểm danh.'
      : group.status === 'DEPARTED'
        ? 'Đoàn đã khởi hành — có thể xác nhận quay về cho hành khách đã điểm danh khởi hành.'
        : group.status === 'RETURNED'
          ? 'Đoàn đã quay về — vẫn có thể hoàn tất xác nhận quay về cho hành khách còn lại.'
          : group.status === 'PLANNED'
            ? 'Đoàn đang chuẩn bị — chỉ mở điểm danh khởi hành khi đoàn chuyển sang trạng thái Đang tập trung.'
            : 'Đoàn đã hủy — không thể thực hiện điểm danh.';

  return (
    <PosPage
      title={group.groupCode}
      hideHeader
      refreshing={refreshing}
      refresh={onRefresh}>
      <View style={styles.heroCard}>
        <Image source={media.asset} style={styles.heroImage} contentFit="cover" accessibilityLabel={media.alt} />
        <View style={styles.heroBody}>
          <View style={styles.heroTop}>
            <Text style={styles.heroEyebrow}>ĐOÀN THAM QUAN BỜ</Text>
            <PosStatusBadge label={groupMeta.label} tone={groupMeta.tone} />
          </View>
          <Text style={styles.heroTitle}>{group.groupCode}</Text>
          {group.excursionName ? (
            <Text style={styles.heroExcursion}>{group.excursionName}</Text>
          ) : null}
          <Text style={styles.guidanceText}>{stageGuidance}</Text>
        </View>
      </View>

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

      {journalHydration.blocked ? (
        <Notice tone="error">
          {journalHydration.status === 'failed'
            ? 'Chưa thể kiểm tra thao tác điểm danh đang chờ trên thiết bị. Các thao tác điểm danh đang tạm khóa; vui lòng khởi động lại ứng dụng hoặc liên hệ quản lý.'
            : 'Dữ liệu điểm danh lưu tạm trên thiết bị cần quản lý kiểm tra. Các thao tác điểm danh đang tạm khóa để tránh ghi trùng.'}
        </Notice>
      ) : !journalHydration.ready ? (
        <Notice tone="warning">
          Đang kiểm tra trạng thái điểm danh trước đó trên thiết bị. Các nút điểm danh sẽ sẵn sàng ngay khi hoàn tất.
        </Notice>
      ) : null}

      <View style={styles.infoCard}>
        <PosSectionHeader title="Lịch trình & điểm tập trung" />
        <FactRow label="Điểm tập trung" value={group.meetingPoint ?? 'Chưa cập nhật'} />
        <FactRow
          label="Giờ tập trung"
          value={
            group.assemblyTime
              ? `${formatDeviceDateTime(group.assemblyTime, deviceTz)}${
                  showPortTzNote ? ` (Giờ cảng: ${formatTime(group.assemblyTime, portTz)})` : ''
                }`
              : 'Chưa cập nhật'
          }
        />
        <FactRow
          label="Khởi hành dự kiến"
          value={
            group.plannedDepartureTime
              ? `${formatDeviceDateTime(group.plannedDepartureTime, deviceTz)}${
                  showPortTzNote ? ` (Giờ cảng: ${formatTime(group.plannedDepartureTime, portTz)})` : ''
                }`
              : 'Chưa cập nhật'
          }
        />
        <FactRow
          label="Quay về dự kiến"
          value={
            group.plannedReturnTime
              ? `${formatDeviceDateTime(group.plannedReturnTime, deviceTz)}${
                  showPortTzNote ? ` (Giờ cảng: ${formatTime(group.plannedReturnTime, portTz)})` : ''
                }`
              : 'Chưa cập nhật'
          }
        />
        {group.actualDepartureTime ? (
          <FactRow label="Khởi hành thực tế" value={formatDeviceDateTime(group.actualDepartureTime, deviceTz)} />
        ) : null}
        {group.actualReturnTime ? (
          <FactRow label="Quay về thực tế" value={formatDeviceDateTime(group.actualReturnTime, deviceTz)} />
        ) : null}
        {group.guideName ? <FactRow label="Hướng dẫn viên phụ trách" value={group.guideName} /> : null}
        {group.maximumCapacity != null ? (
          <FactRow label="Sức chứa tối đa" value={`${group.maximumCapacity} khách`} />
        ) : null}
        {excursion?.portName ? <FactRow label="Cảng dừng" value={excursion.portName} /> : null}
        {excursion?.supplierName ? <FactRow label="Đơn vị tổ chức" value={excursion.supplierName} /> : null}
      </View>

      <PosSectionHeader title="Điểm danh hành khách" />

      {!crew.capabilities.canReadTourPassengers ? (
        <PosEmptyState
          icon="lock"
          title="Chưa được cấp quyền xem danh sách hành khách"
          description="Liên hệ quản lý để được cấp quyền xem và điểm danh hành khách trong đoàn."
        />
      ) : passengersQuery.isPending && !passengersQuery.error ? (
        <View style={posPane}>
          <Loading text="Đang tải danh sách hành khách của đoàn…" />
        </View>
      ) : passengersQuery.error ? (
        <PosEmptyState
          icon="error"
          title="Không tải được danh sách hành khách"
          description={posError(passengersQuery.error)}
          actionLabel="Tải lại danh sách"
          onAction={() => { void passengersQuery.refetch(); }}
        />
      ) : (
        <>
          {countMismatch && (
            <Notice tone="warning" retry={reloadAll}>
              Số hành khách đang hiển thị ({attendanceStats.totalActive}) chưa khớp với tổng phân bổ của đoàn ({group.assignedPassengers}). Hãy tải lại để đồng bộ dữ liệu mới nhất.
            </Notice>
          )}

          <View style={styles.metricsRow}>
            <View style={styles.metricCell}>
              <PosMetricCard
                icon="person"
                label="Tổng hành khách"
                value={String(attendanceStats.totalActive)}
                hint={filterCounts.CANCELLED > 0 ? `${filterCounts.CANCELLED} đã hủy` : 'Trong đoàn'}
                tone="neutral"
              />
            </View>
            <View style={styles.metricCell}>
              <PosMetricCard
                icon="directions_boat"
                label="Đã khởi hành"
                value={`${attendanceStats.departed}/${attendanceStats.totalActive}`}
                hint={
                  countMismatch
                    ? 'Cần tải lại'
                    : attendanceStats.assigned > 0
                      ? `Còn ${attendanceStats.assigned}`
                      : attendanceStats.totalActive > 0
                        ? 'Đã đủ'
                        : 'Chưa có khách'
                }
                tone={attendanceStats.departed > 0 ? 'active' : 'waiting'}
              />
            </View>
            <View style={styles.metricCell}>
              <PosMetricCard
                icon="check_circle"
                label="Đã quay về"
                value={`${attendanceStats.returned}/${attendanceStats.totalActive}`}
                hint={
                  countMismatch
                    ? 'Cần tải lại'
                    : attendanceStats.totalActive > 0 && attendanceStats.returned === attendanceStats.totalActive
                      ? 'Đủ đoàn'
                      : 'Đang theo dõi'
                }
                tone={attendanceStats.returned > 0 ? 'completed' : 'neutral'}
              />
            </View>
          </View>

          <PosSearchField
            label="Tìm hành khách"
            value={search}
            onChangeText={setSearch}
            placeholder="Nhập tên hành khách trong đoàn…"
          />

          <View style={styles.filterRow}>
            {PASSENGER_FILTERS.map(item => {
              const active = filter === item.key;
              const count = filterCounts[item.key];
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

          {filteredPassengers.length === 0 ? (
            <PosEmptyState
              icon="person"
              title={passengers.length === 0 ? 'Chưa có hành khách trong đoàn' : 'Không tìm thấy hành khách phù hợp'}
              description={
                passengers.length === 0
                  ? 'Quản lý chưa phân bổ hành khách nào vào đoàn tour này.'
                  : 'Thử xóa từ khóa hoặc chọn bộ lọc trạng thái khác.'
              }
              actionLabel={passengers.length === 0 ? undefined : 'Xem tất cả'}
              onAction={
                passengers.length === 0
                  ? undefined
                  : () => {
                      setSearch('');
                      setFilter('ALL');
                    }
              }
            />
          ) : (
            <View style={styles.passengerList}>
              {filteredPassengers.map(row => {
                const statusMeta = passengerAssignmentStatusMeta[row.assignmentStatus];
                const name = crewPassengerDisplayName(row);
                const isBusy = Boolean(busyIds[row.tourGroupPassengerId]);
                const pending = pendingByAssignmentId[row.tourGroupPassengerId];
                const allowDeparture = canRecordDeparture(group, row, crew.capabilities.canRecordTourAttendance);
                const allowReturn = canRecordReturn(group, row, crew.capabilities.canRecordTourAttendance);

                return (
                  <View key={row.tourGroupPassengerId} style={styles.passengerCard}>
                    <View style={styles.passengerTop}>
                      <View style={styles.passengerIdentity}>
                        <Text style={styles.passengerName}>{name}</Text>
                        <Text style={styles.passengerMeta}>
                          {row.checkedInAt
                            ? `Khởi hành: ${formatDeviceDateTime(row.checkedInAt, deviceTz)}`
                            : 'Chưa ghi nhận giờ khởi hành'}
                        </Text>
                        {row.returnedAt ? (
                          <Text style={styles.passengerMeta}>
                            Quay về: {formatDeviceDateTime(row.returnedAt, deviceTz)}
                          </Text>
                        ) : null}
                      </View>
                      <PosStatusBadge label={statusMeta.shortLabel} tone={statusMeta.tone} />
                    </View>

                    {pending ? (
                      <View style={styles.uncertainBox}>
                        <Text style={styles.uncertainText}>
                          Chưa xác nhận được kết quả {pending.action === 'departure' ? 'điểm danh khởi hành' : 'xác nhận quay về'}. Kiểm tra lại trạng thái trên hệ thống trước khi thao tác tiếp.
                        </Text>
                        <PassengerButton
                          label="Kiểm tra lại kết quả"
                          variant="secondary"
                          loading={isBusy}
                          disabled={isBusy}
                          onPress={() => { void reconcileAttendance(row); }}
                        />
                      </View>
                    ) : allowDeparture ? (
                      <PassengerButton
                        label="Điểm danh khởi hành"
                        variant="filled"
                        loading={isBusy}
                        disabled={isBusy || confirm.pending || !journalHydration.ready || journalHydration.blocked}
                        onPress={() => promptAttendance(group, row, 'departure')}
                      />
                    ) : allowReturn ? (
                      <PassengerButton
                        label="Xác nhận quay về"
                        variant="filled"
                        loading={isBusy}
                        disabled={isBusy || confirm.pending || !journalHydration.ready || journalHydration.blocked}
                        onPress={() => promptAttendance(group, row, 'return')}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </>
      )}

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
  heroImage: { width: '100%', height: 140, backgroundColor: posTheme.surface.cardMuted },
  heroBody: { padding: spacing.md, gap: 6 },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  heroEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7, color: posTheme.brand.tealDark },
  heroTitle: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: posTheme.text.primary },
  heroExcursion: { fontSize: 14.5, lineHeight: 20, fontWeight: '600', color: posTheme.brand.tealDark },
  guidanceText: { fontSize: 13.5, lineHeight: 19, color: posTheme.text.secondary, marginTop: 2 },
  banner: {
    borderRadius: 12,
    borderWidth: 1,
    padding: spacing.md,
    gap: 4,
  },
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
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  metricCell: { flexGrow: 1, flexBasis: 108, minWidth: 100 },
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
  passengerList: { gap: spacing.sm },
  passengerCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  passengerTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  passengerIdentity: { flex: 1, minWidth: 0, gap: 3 },
  passengerName: { fontSize: 15.5, lineHeight: 21, fontWeight: '800', color: posTheme.text.primary },
  passengerMeta: { fontSize: 12.5, lineHeight: 17, color: posTheme.text.secondary },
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
