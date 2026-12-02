import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { spacing } from '@/constants/ocevie';
import { resolveActivityMedia } from '@/constants/passenger-media';
import { formatDeviceDateTime, formatDeviceTimeRange } from '@/features/itinerary/api-format';
import { Choice } from '@/features/passenger-actions/PassengerActionUI';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePosRefresh } from '@/hooks/use-pos-refresh';
import { ApiError } from '@/lib/api';

import { usePos, usePosActivities, usePosRequests } from './PosLayout';
import { passengerReference, passengersFromRequests } from './pos-access';
import { uuid, type ActivityAction, type AttendanceAction, type PosActivity } from './pos-api';
import { activityActions, attendanceActions, verifyAttendanceOutcome, verifyRegistrationOutcome } from './pos-lifecycle';
import { samePosScope, usePosScopeGuard } from './pos-scope';
import { posTheme, type PosStatusTone } from './pos-theme';
import {
  Field,
  Notice,
  PosEmptyState,
  PosHeader,
  PosMetricCard,
  PosPage,
  PosReveal,
  PosSearchField,
  PosSectionHeader,
  PosStatusBadge,
  QueryState,
  posError,
  usePosConfirmation,
} from './pos-ui';

const attendanceLabels: Record<AttendanceAction, string> = {
  'check-in': 'Điểm danh vào',
  checkout: 'Ghi nhận rời hoạt động',
  complete: 'Hoàn tất tham gia',
  'no-show': 'Ghi nhận vắng mặt',
};

const activityLabels: Record<ActivityAction, string> = {
  open: 'Mở đăng ký',
  start: 'Bắt đầu hoạt động',
  complete: 'Hoàn tất hoạt động',
  cancel: 'Hủy hoạt động',
};

const activityStatusMeta: Record<string, { label: string; tone: PosStatusTone }> = {
  DRAFT: { label: 'Bản nháp', tone: 'neutral' },
  SCHEDULED: { label: 'Đã lên lịch', tone: 'neutral' },
  OPEN: { label: 'Đang mở đăng ký', tone: 'active' },
  FULL: { label: 'Đã đủ chỗ', tone: 'waiting' },
  IN_PROGRESS: { label: 'Đang diễn ra', tone: 'active' },
  COMPLETED: { label: 'Hoàn tất', tone: 'completed' },
  CANCELLED: { label: 'Đã hủy', tone: 'error' },
};

const registrationStatusMeta: Record<string, { label: string; tone: PosStatusTone }> = {
  PENDING: { label: 'Chờ duyệt', tone: 'waiting' },
  CONFIRMED: { label: 'Đã xác nhận', tone: 'completed' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
  WAITLISTED: { label: 'Danh sách chờ', tone: 'waiting' },
};

const attendanceStatusMeta: Record<string, { label: string; tone: PosStatusTone }> = {
  REGISTERED: { label: 'Chờ điểm danh', tone: 'waiting' },
  CHECKED_IN: { label: 'Đã điểm danh', tone: 'active' },
  IN_PROGRESS: { label: 'Đã ghi nhận rời hoạt động', tone: 'waiting' },
  COMPLETED: { label: 'Hoàn tất', tone: 'completed' },
  NO_SHOW: { label: 'Vắng mặt', tone: 'error' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

const ACTIVITY_FILTERS: readonly { key: string; label: string }[] = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'IN_PROGRESS', label: 'Đang diễn ra' },
  { key: 'OPEN', label: 'Đang mở' },
  { key: 'FULL', label: 'Đã đủ chỗ' },
  { key: 'SCHEDULED', label: 'Đã lên lịch' },
  { key: 'COMPLETED', label: 'Hoàn tất' },
  { key: 'CANCELLED', label: 'Đã hủy' },
];

function activitySortPriority(status: string): number {
  if (status === 'IN_PROGRESS') return 0;
  if (status === 'OPEN') return 1;
  if (status === 'FULL') return 2;
  if (status === 'SCHEDULED') return 3;
  if (status === 'COMPLETED') return 4;
  return 5;
}

/** 30-second clock for time-window gates without 1-second rerender churn. */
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

export function PosActivities() {
  const pos = usePos();
  const deviceTz = useDeviceTimeZone();
  const query = usePosActivities();
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');

  const denied = query.error instanceof ApiError && [401, 403, 404].includes(query.error.status);
  const detail = !denied ? query.data?.find(item => item.activity.id === selected) : undefined;

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    pos.refreshSession();
    await query.refetch();
  });

  const sorted = useMemo(() => {
    if (denied || !query.data) return [];
    return [...query.data].sort((a, b) => {
      const diff = activitySortPriority(a.activity.status) - activitySortPriority(b.activity.status);
      if (diff !== 0) return diff;
      return Date.parse(a.activity.startTime) - Date.parse(b.activity.startTime);
    });
  }, [denied, query.data]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: sorted.length };
    for (const item of sorted) {
      map[item.activity.status] = (map[item.activity.status] ?? 0) + 1;
    }
    return map;
  }, [sorted]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sorted.filter(item => {
      if (filter !== 'ALL' && item.activity.status !== filter) return false;
      if (!term) return true;
      const haystack = [
        item.activity.name,
        item.activity.code,
        item.activity.location,
        item.activity.meetingPoint,
      ]
        .filter((v): v is string => Boolean(v))
        .join(' ')
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [filter, search, sorted]);

  if (!pos.scope.terminal.permissions.includes('ACTIVITY_READ')) {
    return (
      <PosPage title="Hoạt động trên tàu" hideHeader>
        <PosHeader eyebrow="OCEVIE POS" title="Hoạt động trên tàu" />
        <PosEmptyState
          icon="lock"
          title="Chưa được cấp quyền xem hoạt động"
          description="Phiên làm việc hiện tại chưa có quyền quản lý hoặc theo dõi hoạt động trên tàu."
        />
      </PosPage>
    );
  }

  if (detail) {
    return (
      <ActivityDetail
        key={detail.activity.id}
        item={detail}
        onBack={() => setSelected('')}
        reloadActivities={() => {
          pos.refreshSession();
          void query.refetch();
        }}
        refreshing={query.isFetching}
        activitiesError={query.error}
      />
    );
  }

  return (
    <PosPage title="Hoạt động trên tàu" hideHeader refresh={onRefresh} refreshing={refreshing}>
      <PosHeader
        eyebrow="OCEVIE POS"
        title="Hoạt động trên tàu"
        subtitle="Theo dõi lịch, xử lý đăng ký và điểm danh hành khách tham gia."
      />

      {!!pos.sessionError && (
        <Notice tone="error" retry={pos.refreshSession}>
          {posError(pos.sessionError)}
        </Notice>
      )}

      <PosSearchField
        label="Tìm hoạt động"
        value={search}
        onChangeText={setSearch}
        placeholder="Tìm theo tên hoạt động, mã hoặc địa điểm…"
      />

      <View style={styles.filterRow}>
        {ACTIVITY_FILTERS.map(item => {
          const count = counts[item.key] ?? 0;
          if (item.key !== 'ALL' && count === 0) return null;
          const active = filter === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setFilter(item.key)}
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

      <QueryState query={query} />

      {!query.isPending && !query.error && sorted.length === 0 ? (
        <PosEmptyState
          icon="explore"
          title="Chưa có hoạt động được phân công"
          description="Khi chuyến có hoạt động trên tàu thuộc phạm vi POS này, danh sách sẽ hiển thị tại đây."
        />
      ) : null}

      {!query.isPending && !query.error && sorted.length > 0 && filtered.length === 0 ? (
        <PosEmptyState
          icon="search"
          title="Không có hoạt động phù hợp"
          description="Thử xóa từ khóa hoặc chuyển sang bộ lọc trạng thái khác."
          actionLabel="Xem tất cả hoạt động"
          onAction={() => {
            setSearch('');
            setFilter('ALL');
          }}
        />
      ) : null}

      {!denied && filtered.length > 0 ? (
        <View style={styles.list}>
          {filtered.map(item => {
            const { activity } = item;
            const status = activityStatusMeta[activity.status] ?? {
              label: activity.status,
              tone: 'neutral' as const,
            };
            const media = resolveActivityMedia({
              id: activity.id,
              code: activity.code,
              name: activity.name,
            });
            return (
              <Pressable
                key={activity.id}
                accessibilityRole="button"
                accessibilityLabel={`Mở chi tiết ${activity.name}`}
                onPress={() => setSelected(activity.id)}
                android_ripple={{ color: posTheme.brand.tealSoft }}
                style={({ pressed }) => [styles.activityCard, pressed && { opacity: 0.9 }]}>
                <Image
                  source={media.asset}
                  style={styles.activityThumb}
                  contentFit="cover"
                  accessibilityLabel={media.alt}
                />
                <View style={styles.activityBody}>
                  <View style={styles.cardTop}>
                    <Text style={styles.codeEyebrow}>{activity.code}</Text>
                    <PosStatusBadge label={status.label} tone={status.tone} />
                  </View>
                  <Text style={styles.activityTitle} numberOfLines={2}>
                    {activity.name}
                  </Text>
                  <Text style={styles.metaText}>
                    {formatDeviceTimeRange(activity.startTime, activity.endTime, deviceTz)}
                  </Text>
                  {!!activity.location && (
                    <Text style={styles.metaText} numberOfLines={1}>
                      Địa điểm: {activity.location}
                    </Text>
                  )}
                  {!!activity.meetingPoint && (
                    <Text style={styles.metaText} numberOfLines={1}>
                      Điểm tập trung: {activity.meetingPoint}
                    </Text>
                  )}
                  <View style={styles.cardFooter}>
                    <Text style={styles.capacityText}>
                      {activity.capacity !== null ? `Sức chứa cấu hình: ${activity.capacity}` : 'Không giới hạn cấu hình'}
                    </Text>
                    <View style={styles.openCue}>
                      <Text style={styles.openCueText}>Điều hành</Text>
                      <MaterialIcon name="chevron_right" size={18} color={posTheme.brand.tealDark} />
                    </View>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </PosPage>
  );
}

type DetailTab = 'registrations' | 'attendance';

function ActivityDetail({
  item,
  onBack,
  reloadActivities,
  refreshing,
  activitiesError,
}: {
  item: PosActivity;
  onBack: () => void;
  reloadActivities: () => void;
  refreshing: boolean;
  activitiesError: unknown;
}) {
  const pos = usePos();
  const deviceTz = useDeviceTimeZone();
  const cache = useQueryClient();
  const { activity, permissions } = item;
  const canRegister = permissions.includes('ACTIVITY_REGISTRATION');
  const canAttend = permissions.includes('ACTIVITY_ATTENDANCE');
  const canLifecycle = permissions.includes('ACTIVITY_LIFECYCLE');
  const now = useOperationalClock();
  const canCreate = activity.status === 'OPEN' && Date.parse(activity.endTime) > now;

  const [tab, setTab] = useState<DetailTab>(canAttend && !canRegister ? 'attendance' : 'registrations');
  const [passenger, setPassenger] = useState('');
  const [seats, setSeats] = useState('1');
  const quantity = Number(seats);

  const requests = usePosRequests(pos, canRegister && canCreate);
  const passengerOptions = requests.error ? [] : passengersFromRequests(pos.scope.services, requests.data ?? []);

  const registrations = useQuery({
    queryKey: [...pos.key, 'registrations', activity.id],
    queryFn: ({ signal }) => pos.client.registrations(activity.id, signal),
    enabled: canRegister || canAttend,
    retry: false,
    refetchInterval: pos.verified ? 20_000 : false,
    refetchIntervalInBackground: false,
  });

  const participation = useQuery({
    queryKey: [...pos.key, 'participations', activity.id],
    queryFn: ({ signal }) => pos.client.participations(activity.id, signal),
    enabled: canAttend,
    retry: false,
    refetchInterval: pos.verified ? 20_000 : false,
    refetchIntervalInBackground: false,
  });

  const reload = useCallback(() => {
    reloadActivities();
    if (canRegister || canAttend) void registrations.refetch();
    if (canAttend) void participation.refetch();
  }, [canAttend, canRegister, participation, registrations, reloadActivities]);

  const { refreshing: pullRefreshing, onRefresh } = usePosRefresh(async () => {
    reloadActivities();
    const tasks: Promise<unknown>[] = [];
    if (canRegister || canAttend) tasks.push(registrations.refetch());
    if (canAttend) tasks.push(participation.refetch());
    await Promise.allSettled(tasks);
  });

  const verified = pos.verified && !refreshing && !activitiesError;
  const registrationReady = verified && !!registrations.data && !registrations.error && !registrations.isFetching;
  const attendanceReady = verified && !!participation.data && !participation.error && !participation.isFetching;
  const confirm = usePosConfirmation(reload, verified);
  const assertScope = usePosScopeGuard();
  const changedSeats = useRef('');

  const currentActivity = useCallback(
    async (permission: string) => {
      assertScope();
      const scope = await pos.client.context();
      assertScope();
      if (!samePosScope(scope, pos.scope)) throw new ApiError('Ngữ cảnh POS đã thay đổi.', 409, 'POS_REVERIFY');
      cache.setQueryData([...pos.key, 'context'], scope);
      const rows = await pos.client.activities();
      assertScope();
      cache.setQueryData([...pos.key, 'activities'], rows);
      const current = rows.find(entry => entry.activity.id === activity.id);
      if (
        !current?.permissions.includes(permission) ||
        current.activity.status === 'CANCELLED' ||
        (current.activity.cruiseId && current.activity.cruiseId !== pos.scope.cruiseId)
      ) {
        throw new ApiError('Hoạt động hoặc quyền đã thay đổi.', 409, 'POS_REVERIFY');
      }
      return current.activity;
    },
    [assertScope, pos.client, pos.scope, pos.key, cache, activity.id],
  );

  const currentRegistrations = useCallback(async () => {
    const rows = await pos.client.registrations(activity.id);
    assertScope();
    if (rows.some(row => row.activityId !== activity.id || row.excursionId)) {
      throw new ApiError('Đăng ký ngoài hoạt động.', 502, 'POS_INVALID_RESPONSE');
    }
    cache.setQueryData([...pos.key, 'registrations', activity.id], rows);
    return rows;
  }, [pos.client, pos.key, cache, activity.id, assertScope]);

  const changeRegistration = useCallback(
    async (id: string, action: 'confirm' | 'cancel' | 'update') => {
      const current = await currentActivity('ACTIVITY_REGISTRATION');
      const row = (await currentRegistrations()).find(registration => registration.id === id);
      const before = registrations.data?.find(registration => registration.id === id);
      const allowed =
        action === 'cancel'
          ? row && ['PENDING', 'CONFIRMED'].includes(row.status) && Date.parse(current.startTime) > Date.now()
          : row?.status === 'PENDING' &&
            (action === 'update' ||
              (['OPEN', 'FULL'].includes(current.status) && Date.parse(current.endTime) > Date.now()));
      if (
        !row ||
        !before ||
        row.bookingPassengerId !== before.bookingPassengerId ||
        row.quantity !== before.quantity ||
        row.activityId !== before.activityId ||
        row.status !== before.status ||
        !allowed
      ) {
        throw new ApiError('Đăng ký đã được cập nhật. Kiểm tra lại danh sách.', 409, 'POS_REVERIFY');
      }
      const nextQuantity = action === 'update' ? Number(changedSeats.current) : row.quantity;
      if (
        !Number.isSafeInteger(nextQuantity) ||
        nextQuantity < 1 ||
        nextQuantity > 2147483647 ||
        (action === 'update' && !/^\d+$/.test(changedSeats.current.trim()))
      ) {
        throw new ApiError('Số chỗ không hợp lệ.', 422, 'POS_QUANTITY_INVALID');
      }
      const result =
        action === 'update'
          ? await pos.client.updateRegistration(id, nextQuantity, row.notes)
          : await pos.client.registrationAction(id, action);
      verifyRegistrationOutcome(row, result, action, nextQuantity);
      await cache.invalidateQueries({ queryKey: pos.key });
      return result;
    },
    [currentActivity, currentRegistrations, registrations.data, pos.client, pos.key, cache],
  );

  const changeActivity = useCallback(
    async (action: ActivityAction) => {
      const current = await currentActivity('ACTIVITY_LIFECYCLE');
      if (!activityActions(current, Date.now()).includes(action)) {
        throw new ApiError('Trạng thái hoạt động đã thay đổi.', 409, 'POS_REVERIFY');
      }
      const result = await pos.client.activityAction(activity.id, action);
      await cache.invalidateQueries({ queryKey: pos.key });
      return result;
    },
    [currentActivity, activity.id, pos.client, pos.key, cache],
  );

  const changeAttendance = useCallback(
    async (id: string, action: AttendanceAction) => {
      const current = await currentActivity('ACTIVITY_ATTENDANCE');
      const rows = await pos.client.participations(activity.id);
      assertScope();
      cache.setQueryData([...pos.key, 'participations', activity.id], rows);
      const row = rows.find(entry => entry.id === id);
      const before = participation.data?.find(entry => entry.id === id);
      const registration = (await currentRegistrations()).find(entry => entry.id === row?.registrationId);
      if (
        !row ||
        !before ||
        row.registrationId !== before.registrationId ||
        row.status !== before.status ||
        !registration ||
        (action === 'check-in' && registration.status !== 'CONFIRMED') ||
        !attendanceActions(row, current, Date.now()).includes(action)
      ) {
        throw new ApiError('Điểm danh hoặc đăng ký đã thay đổi.', 409, 'POS_REVERIFY');
      }
      const result = await pos.client.attendance(id, action);
      verifyAttendanceOutcome(row, result, action);
      await cache.invalidateQueries({ queryKey: pos.key });
      return result;
    },
    [currentActivity, currentRegistrations, activity.id, pos.client, pos.key, cache, assertScope, participation.data],
  );

  const duplicate = registrations.data?.some(
    row =>
      row.bookingPassengerId.toLowerCase() === passenger.trim().toLowerCase() &&
      ['PENDING', 'CONFIRMED'].includes(row.status),
  );
  const valid =
    uuid.safeParse(passenger.trim()).success &&
    /^\d+$/.test(seats) &&
    Number.isInteger(quantity) &&
    quantity > 0 &&
    quantity <= 2147483647 &&
    !duplicate;

  const passengerByRegistration = useMemo(
    () => new Map(registrations.data?.map(row => [row.id, row.bookingPassengerId])),
    [registrations.data],
  );

  const registrationRows = useMemo(
    () => (registrations.error || !registrations.data ? [] : registrations.data),
    [registrations.data, registrations.error],
  );
  const participationRows = useMemo(
    () => (participation.error || !participation.data ? [] : participation.data),
    [participation.data, participation.error],
  );

  const attendanceMetrics = useMemo(() => {
    const active = participationRows.filter(p => p.status !== 'CANCELLED');
    const checkedIn = active.filter(p => ['CHECKED_IN', 'IN_PROGRESS', 'COMPLETED'].includes(p.status)).length;
    const completed = active.filter(p => p.status === 'COMPLETED').length;
    return { total: active.length, checkedIn, completed };
  }, [participationRows]);

  const status = activityStatusMeta[activity.status] ?? {
    label: activity.status,
    tone: 'neutral' as const,
  };
  const media = resolveActivityMedia({
    id: activity.id,
    code: activity.code,
    name: activity.name,
  });
  const lifecycleActions = canLifecycle ? activityActions(activity, now) : [];

  return (
    <PosPage
      title="Chi tiết hoạt động"
      hideHeader
      refresh={onRefresh}
      refreshing={pullRefreshing || registrations.isRefetching || participation.isRefetching}>
      <View style={styles.backRow}>
        <PassengerButton
          compact
          label="← Danh sách hoạt động"
          variant="text"
          disabled={confirm.pending}
          onPress={onBack}
        />
      </View>

      <PosReveal>
        <View style={styles.heroCard}>
          <Image
            source={media.asset}
            style={styles.heroImage}
            contentFit="cover"
            accessibilityLabel={media.alt}
          />
          <View style={styles.heroBody}>
            <View style={styles.cardTop}>
              <Text style={styles.codeEyebrow}>{activity.code}</Text>
              <PosStatusBadge label={status.label} tone={status.tone} />
            </View>
            <Text style={styles.heroTitle}>{activity.name}</Text>
            <Text style={styles.metaText}>
              {formatDeviceTimeRange(activity.startTime, activity.endTime, deviceTz)}
            </Text>
            {!!activity.location && <Text style={styles.metaText}>Địa điểm: {activity.location}</Text>}
            {!!activity.meetingPoint && (
              <Text style={styles.metaText}>Điểm tập trung: {activity.meetingPoint}</Text>
            )}
            {activity.capacity !== null && (
              <Text style={styles.capacityText}>Sức chứa cấu hình: {activity.capacity}</Text>
            )}
          </View>
        </View>
      </PosReveal>

      {!!activitiesError && (
        <Notice tone="error" retry={reload}>
          {posError(activitiesError)}
        </Notice>
      )}
      {!!pos.sessionError && (
        <Notice tone="error" retry={pos.refreshSession}>
          {posError(pos.sessionError)}
        </Notice>
      )}

      {lifecycleActions.length > 0 && (
        <View style={styles.card}>
          <PosSectionHeader title="Điều hành trạng thái hoạt động" />
          <View style={styles.actionRow}>
            {lifecycleActions.map(action => (
              <PassengerButton
                compact
                key={action}
                label={activityLabels[action]}
                variant={action === 'cancel' ? 'text' : 'secondary'}
                disabled={!verified || confirm.pending}
                onPress={() =>
                  confirm.open({
                    title: activityLabels[action],
                    description: activity.name,
                    run: () => changeActivity(action),
                  })
                }
              />
            ))}
          </View>
        </View>
      )}

      {(canRegister || canAttend) && canAttend ? (
        <View style={styles.tabBar} accessibilityRole="tablist">
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === 'registrations' }}
            onPress={() => setTab('registrations')}
            style={[styles.tabButton, tab === 'registrations' && styles.tabButtonActive]}>
            <Text style={[styles.tabText, tab === 'registrations' && styles.tabTextActive]}>
              Đăng ký ({registrationRows.length})
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === 'attendance' }}
            onPress={() => setTab('attendance')}
            style={[styles.tabButton, tab === 'attendance' && styles.tabButtonActive]}>
            <Text style={[styles.tabText, tab === 'attendance' && styles.tabTextActive]}>
              Điểm danh ({participationRows.length})
            </Text>
          </Pressable>
        </View>
      ) : null}

      {(canRegister || canAttend) && tab === 'registrations' && (
        <>
          {canRegister && canCreate && (
            <View style={styles.card}>
              <PosSectionHeader title="Đăng ký hành khách mới" />
              {passengerOptions.length > 0 && (
                <Choice
                  label="Hành khách từ yêu cầu trong phiên"
                  value={passenger}
                  items={passengerOptions}
                  onChange={setPassenger}
                  disabled={!pos.verified || confirm.pending || confirm.isOpen}
                />
              )}
              <Field
                label="Mã hồ sơ hành khách"
                value={passenger}
                onChangeText={setPassenger}
                maxLength={36}
                editable={!confirm.pending && !confirm.isOpen}
                error={
                  passenger.trim() && !uuid.safeParse(passenger.trim()).success
                    ? 'Mã hồ sơ hành khách phải là UUID hợp lệ.'
                    : undefined
                }
              />
              <Field
                label="Số chỗ"
                value={seats}
                onChangeText={setSeats}
                keyboardType="number-pad"
                maxLength={10}
                editable={!confirm.pending && !confirm.isOpen}
                error={
                  seats.trim() &&
                  (!/^\d+$/.test(seats.trim()) ||
                    !Number.isInteger(quantity) ||
                    quantity < 1 ||
                    quantity > 2147483647)
                    ? 'Số chỗ phải là số nguyên dương hợp lệ.'
                    : undefined
                }
              />
              {duplicate && <Notice tone="warning">Hành khách đã có đăng ký cho hoạt động này.</Notice>}
              <PassengerButton
                label="Xem lại đăng ký"
                disabled={!valid || !registrationReady || confirm.pending}
                onPress={() =>
                  confirm.open({
                    title: 'Đăng ký hoạt động',
                    description: `${activity.name} · ${quantity} chỗ · ${passengerReference(passenger.trim(), passengerOptions)}`,
                    run: async () => {
                      const current = await currentActivity('ACTIVITY_REGISTRATION');
                      if (
                        current.status !== 'OPEN' ||
                        Date.parse(current.endTime) <= Date.now() ||
                        (await currentRegistrations()).some(
                          row =>
                            row.bookingPassengerId.toLowerCase() === passenger.trim().toLowerCase() &&
                            ['PENDING', 'CONFIRMED'].includes(row.status),
                        )
                      ) {
                        throw new ApiError('Điều kiện đăng ký đã thay đổi.', 409, 'POS_REVERIFY');
                      }
                      await pos.client.register(activity.id, passenger.trim(), quantity);
                      await cache.invalidateQueries({ queryKey: pos.key });
                      assertScope();
                      setPassenger('');
                      setSeats('1');
                    },
                  })
                }
              />
            </View>
          )}

          <PosSectionHeader title="Danh sách đăng ký" />
          <QueryState query={registrations} />
          {!registrations.isPending && !registrations.error && registrationRows.length === 0 ? (
            <PosEmptyState
              icon="assignment_ind"
              title="Chưa có đăng ký"
              description="Chưa có hành khách nào đăng ký hoạt động này."
            />
          ) : null}

          {!registrations.error && registrationRows.length > 0 ? (
            <View style={styles.list}>
              {registrationRows.map(row => {
                const regStatus = registrationStatusMeta[row.status] ?? {
                  label: row.status,
                  tone: 'neutral' as const,
                };
                return (
                  <View style={styles.card} key={row.id}>
                    <View style={styles.cardTop}>
                      <Text style={styles.rowTitle}>
                        {passengerReference(row.bookingPassengerId, passengerOptions)}
                      </Text>
                      <PosStatusBadge label={regStatus.label} tone={regStatus.tone} />
                    </View>
                    <Text style={styles.metaText}>Số chỗ: {row.quantity}</Text>
                    {!!row.notes && <Text style={styles.metaText}>{row.notes}</Text>}
                    {canRegister &&
                      activity.status !== 'CANCELLED' &&
                      (row.status === 'PENDING' || row.status === 'CONFIRMED') && (
                        <View style={styles.actionRow}>
                          {row.status === 'PENDING' && (
                            <PassengerButton
                              compact
                              label="Sửa số chỗ"
                              variant="secondary"
                              disabled={!registrationReady || confirm.pending}
                              onPress={() => {
                                changedSeats.current = String(row.quantity);
                                confirm.open({
                                  title: 'Sửa số chỗ đăng ký',
                                  description: activity.name,
                                  content: (pending, clearFailure) => (
                                    <RegistrationSeatsField
                                      initial={String(row.quantity)}
                                      disabled={pending}
                                      onChange={value => {
                                        changedSeats.current = value;
                                        clearFailure();
                                      }}
                                    />
                                  ),
                                  run: () => changeRegistration(row.id, 'update'),
                                });
                              }}
                            />
                          )}
                          {row.status === 'PENDING' &&
                            ['OPEN', 'FULL'].includes(activity.status) &&
                            Date.parse(activity.endTime) > now && (
                              <PassengerButton
                                compact
                                label="Duyệt đăng ký"
                                disabled={!registrationReady || confirm.pending}
                                onPress={() =>
                                  confirm.open({
                                    title: 'Duyệt đăng ký',
                                    description: `${activity.name} · ${passengerReference(row.bookingPassengerId, passengerOptions)}`,
                                    run: () => changeRegistration(row.id, 'confirm'),
                                  })
                                }
                              />
                            )}
                          <PassengerButton
                            compact
                            label="Hủy đăng ký"
                            variant="text"
                            disabled={!registrationReady || confirm.pending || Date.parse(activity.startTime) <= now}
                            onPress={() =>
                              confirm.open({
                                title: 'Hủy đăng ký',
                                description: `${activity.name} · ${passengerReference(row.bookingPassengerId, passengerOptions)}`,
                                run: () => changeRegistration(row.id, 'cancel'),
                              })
                            }
                          />
                        </View>
                      )}
                  </View>
                );
              })}
            </View>
          ) : null}
        </>
      )}

      {canAttend && tab === 'attendance' && (
        <>
          <View style={styles.metricsRow}>
            <View style={styles.metricCell}>
              <PosMetricCard
                icon="person"
                label="Danh sách tham gia"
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

          <PosSectionHeader title="Điểm danh và tham gia" />
          <QueryState query={participation} />
          {!participation.isPending && !participation.error && participationRows.length === 0 ? (
            <PosEmptyState
              icon="person"
              title="Chưa có người tham gia để điểm danh"
              description="Hành khách sau khi được duyệt đăng ký sẽ xuất hiện tại đây để điểm danh."
            />
          ) : null}

          {!participation.error && participationRows.length > 0 ? (
            <View style={styles.list}>
              {participationRows.map(row => {
                const person = passengerByRegistration.get(row.registrationId);
                const attStatus = attendanceStatusMeta[row.status] ?? {
                  label: row.status,
                  tone: 'neutral' as const,
                };
                const actions = attendanceActions(row, activity, now);
                return (
                  <View style={styles.card} key={row.id}>
                    <View style={styles.cardTop}>
                      <Text style={styles.rowTitle}>
                        {person ? passengerReference(person, passengerOptions) : 'Chưa có thông tin hồ sơ hành khách'}
                      </Text>
                      <PosStatusBadge label={attStatus.label} tone={attStatus.tone} />
                    </View>
                    {!!row.checkInTime && (
                      <Text style={styles.metaText}>
                        Điểm danh vào: {formatDeviceDateTime(row.checkInTime, deviceTz)}
                      </Text>
                    )}
                    {!!row.checkOutTime && (
                      <Text style={styles.metaText}>
                        Ghi nhận rời: {formatDeviceDateTime(row.checkOutTime, deviceTz)}
                      </Text>
                    )}
                    {actions.length > 0 && (
                      <View style={styles.actionRow}>
                        {actions.map(action => (
                          <PassengerButton
                            compact
                            key={action}
                            label={attendanceLabels[action]}
                            variant={action === 'check-in' || action === 'complete' ? 'filled' : 'secondary'}
                            disabled={!attendanceReady || confirm.pending}
                            onPress={() =>
                              confirm.open({
                                title: attendanceLabels[action],
                                description: `${activity.name} · ${person ? passengerReference(person, passengerOptions) : 'Chưa có thông tin hồ sơ hành khách'}`,
                                run: () => changeAttendance(row.id, action),
                              })
                            }
                          />
                        ))}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          ) : null}
        </>
      )}

      {confirm.ui}
    </PosPage>
  );
}

function RegistrationSeatsField({
  initial,
  disabled,
  onChange,
}: {
  initial: string;
  disabled: boolean;
  onChange(value: string): void;
}) {
  const [value, setValue] = useState(initial);
  const trimmed = value.trim();
  const parsed = Number(trimmed);
  const error =
    !trimmed || !/^\d+$/.test(trimmed) || !Number.isSafeInteger(parsed) || parsed < 1 || parsed > 2147483647
      ? 'Số chỗ phải là số nguyên dương hợp lệ.'
      : undefined;
  return (
    <Field
      label="Số chỗ đăng ký"
      keyboardType="number-pad"
      maxLength={10}
      editable={!disabled}
      value={value}
      error={error}
      onChangeText={next => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

const styles = StyleSheet.create({
  backRow: { alignItems: 'flex-start' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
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
  activityCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    overflow: 'hidden',
  },
  activityThumb: { width: '100%', height: 112, backgroundColor: posTheme.surface.cardMuted },
  activityBody: { padding: spacing.md, gap: 6 },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  codeEyebrow: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.6, color: posTheme.brand.tealDark },
  activityTitle: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: posTheme.text.primary },
  metaText: { fontSize: 13, lineHeight: 18, color: posTheme.text.secondary },
  capacityText: { fontSize: 12.5, color: posTheme.text.muted },
  cardFooter: {
    marginTop: 4,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: posTheme.surface.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  openCue: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  openCueText: { fontSize: 13, fontWeight: '700', color: posTheme.brand.tealDark },
  heroCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    overflow: 'hidden',
  },
  heroImage: { width: '100%', height: 140, backgroundColor: posTheme.surface.cardMuted },
  heroBody: { padding: spacing.md, gap: 6 },
  heroTitle: { fontSize: 19, lineHeight: 25, fontWeight: '800', color: posTheme.text.primary },
  card: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  rowTitle: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '800', color: posTheme.text.primary },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: posTheme.surface.cardMuted,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  tabButton: {
    flex: 1,
    minHeight: 42,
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
});
