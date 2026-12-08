import { uuid as nativeUuid } from 'expo';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImage } from '@/components/passenger/PassengerImage';
import { PassengerImageCard } from '@/components/passenger/PassengerImageCard';
import { EmptyState, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { resolveActivityMedia, resolveExcursionMedia } from '@/constants/passenger-media';
import { formatDeviceDateTime, formatDeviceTimeRange } from '@/features/itinerary/api-format';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { useNow } from '@/hooks/use-now';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { ApiError, getApiUrl } from '@/lib/api';

import { useOnboardEntitlements, useOnboardGuard, useOnboardKey, useOnboardSelection } from './onboard-context';
import { entitlementStateInfo, matchingEntitlements } from './onboard-contracts';
import { onboardError } from './onboard-errors';
import { ConfirmAction, ErrorNotice, Input, LivePage, Loading, SingleVoyageStatusView } from './PassengerActionUI';
import { passengerApi, usePassengerAction, usePassengerContext, usePassengerQuery } from './passenger-hooks';
import {
  canRegister,
  positiveQuantity,
  priceLabel,
  programStatusLabel,
  quantityError,
  registrationActions,
  statusText,
} from './passenger-model';
import { PassengerProgramDetail, programStatusTone, type ProgramDetailItem } from './PassengerProgramDetail';
import type { Registration } from './passenger-types';
import { registrationTimingError, sameProgramSchedule } from './passenger-validation';
import { verifyRegistrationOperation, type RegistrationOperation } from './registration-operation';
import { beginRegistrationOperation, clearRegistrationOperation, readRegistrationOperation } from './registration-operation-store';
import { CatalogueSkeleton } from './ServiceDetail';

type Target = {
  id: string;
  name: string;
  kind: 'activity' | 'excursion';
  startTime: string;
  endTime: string;
  status: string;
  available: number | null;
  cruiseStopId?: string;
};
type Program = { startTime: string; endTime: string; status: string };
type Operation =
  | { kind: 'register'; target: Target }
  | { kind: 'confirm' | 'edit' | 'cancel'; registration: Registration; schedule?: Program };

function registrationStatusTone(status: string) {
  const normalized = status.toUpperCase();
  if (normalized === 'CONFIRMED' || normalized === 'COMPLETED') return statusColors.success;
  if (normalized === 'CANCELLED' || normalized === 'REJECTED') return statusColors.error;
  return statusColors.warning;
}

export function PassengerActivitiesScreen() {
  return <ActivitiesWorkspace key={useOnboardKey()} />;
}

function ActivitiesWorkspace() {
  const params = useLocalSearchParams<{ bookingId?: string; view?: string }>();
  const nav = usePassengerNavigation();
  const { stackActions } = usePassengerLayout();
  const selection = useOnboardSelection(typeof params.bookingId === 'string' ? params.bookingId : '');
  const context = usePassengerContext();
  const cruiseId = selection.cruiseId;
  const assertScope = useOnboardGuard(selection);
  const now = useNow(60000);
  const deviceTz = useDeviceTimeZone();
  const entitlements = useOnboardEntitlements(selection);
  const [detailItem, setDetailItem] = useState<ProgramDetailItem | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [outcomeUnknown, setOutcomeUnknown] = useState(false);

  const activities = usePassengerQuery(['activities', cruiseId, selection.bookingPassengerId], passengerApi.activities, 'ACTIVITY_READ');
  const excursions = usePassengerQuery(
    ['excursions', cruiseId, selection.voyage?.itineraryId, selection.bookingPassengerId],
    signal => passengerApi.excursions(cruiseId, signal),
    'EXCURSION_READ',
    !!cruiseId && context.can('ITINERARY_READ') && context.can('CRUISE_STOP_READ'),
  );
  const registrations = usePassengerQuery(['registrations', cruiseId, selection.bookingPassengerId], passengerApi.registrations, 'ACTIVITY_REGISTRATION');

  const [tab, setTab] = useState<'activities' | 'excursions' | 'registrations'>(
    params.view === 'excursions'
      ? 'excursions'
      : params.view === 'registrations'
        ? 'registrations'
        : 'activities',
  );
  const [operation, setOperation] = useState<Operation | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState<unknown>(null);
  const action = usePassengerAction();
  const lock = useRef(false);
  const [success, setSuccess] = useState(false);
  const [pendingOperation, setPendingOperation] = useState<RegistrationOperation | null>(null);
  const [journalLoaded, setJournalLoaded] = useState(false);
  const [journalError, setJournalError] = useState<unknown>(null);
  const [journalAttempt, setJournalAttempt] = useState(0);
  const owner = context.owner;
  const backend = getApiUrl();
  const signedInAt = context.auth.session?.signedInAt;

  useEffect(() => {
    let live = true;
    if (!owner || !context.ready) return;
    void readRegistrationOperation(owner, backend).then(saved => {
      if (live) {
        setPendingOperation(saved);
        setJournalLoaded(true);
        setJournalError(null);
      }
    }).catch(error => {
      if (live) setJournalError(error);
    });
    return () => { live = false; };
  }, [owner, backend, context.ready, journalAttempt]);

  const uncertain = outcomeUnknown || !!pendingOperation || !journalLoaded;
  const activityId = operation?.kind === 'register' && operation.target.kind === 'activity' ? operation.target.id : '';
  const availability = usePassengerQuery(
    ['activity-availability', cruiseId, selection.bookingPassengerId, activityId],
    signal => passengerApi.activityAvailability(activityId, signal),
    'ACTIVITY_READ',
    !!activityId,
  );
  const activeActivities = (activities.data ?? []).filter(a => a.cruiseId === cruiseId);
  const hasBooking = selection.ready;
  const mine = (registrations.data ?? []).filter(row => row.bookingPassengerId === selection.bookingPassengerId);

  function program(row: Registration): Program | undefined {
    if (row.activityId) return activeActivities.find(item => item.id === row.activityId);
    const item = excursions.data?.find(entry => entry.shoreExcursionId === row.excursionId);
    return item ? { startTime: item.startTime, endTime: item.plannedReturnTime, status: item.status } : undefined;
  }

  const pendingBelongsToCurrent = !!pendingOperation
    && pendingOperation.owner === owner
    && pendingOperation.backend === backend
    && pendingOperation.bookingId === selection.bookingId
    && pendingOperation.cruiseId === cruiseId
    && pendingOperation.bookingPassengerId === selection.bookingPassengerId;
  const foreignPendingOperation = !!pendingOperation && !!selection.bookingId && !pendingBelongsToCurrent;

  async function reconcile() {
    if (lock.current) return;
    lock.current = true;
    setReconciling(true);
    try {
      assertScope();
      if (pendingOperation) {
        if (!pendingBelongsToCurrent) {
          throw new Error('Đăng ký đang chờ thuộc hồ sơ chuyến đi khác. Vui lòng liên hệ hỗ trợ để kiểm tra.');
        }
        const result = await passengerApi.registrationByOperationKey(pendingOperation.key);
        assertScope();
        verifyRegistrationOperation(result, pendingOperation);
        if (context.can('ACTIVITY_REGISTRATION')) {
          const detail = await passengerApi.registration(result.id);
          assertScope();
          verifyRegistrationOperation(detail, pendingOperation);
          if (detail.id !== result.id) throw new Error('Đăng ký chưa khớp kết quả đối soát.');
        }
        await clearRegistrationOperation(pendingOperation);
        assertScope();
        setPendingOperation(null);
      }
      const result = await registrations.refetch();
      assertScope();
      if (result.error || !result.data) throw new Error('Chưa cập nhật được đăng ký.');
      if (context.can('ACTIVITY_READ')) void activities.refetch();
      if (context.can('EXCURSION_READ') && context.can('ITINERARY_READ') && context.can('CRUISE_STOP_READ')) void excursions.refetch();
      if (context.can('BOOKING_READ')) void entitlements.refetch();
      void selection.source.refetch();
      setOutcomeUnknown(false);
      setOperation(null);
      setTab('registrations');
      setValidation(null);
      action.reset();
    } catch (error) {
      setValidation(error);
    } finally {
      lock.current = false;
      setReconciling(false);
    }
  }

  function open(value: Operation) {
    if (lock.current || uncertain || !selection.ready || registrations.isFetching || !!registrations.error) return;
    action.reset();
    setSuccess(false);
    setValidation(null);
    setQuantity(value.kind === 'register' ? '1' : String(value.registration.quantity));
    setReason('');
    setOperation(value.kind === 'register' ? value : { ...value, schedule: program(value.registration) });
  }

  function duplicate(target: Pick<Target, 'id' | 'kind'>) {
    return (registrations.data ?? []).some(
      r =>
        r.bookingPassengerId === selection.bookingPassengerId &&
        ['PENDING', 'CONFIRMED'].includes(r.status) &&
        (target.kind === 'activity' ? r.activityId === target.id : r.excursionId === target.id),
    );
  }

  async function submit() {
    if (!operation || lock.current || uncertain || !selection.ready) return;
    let amount = 1;
    try {
      if (operation.kind === 'register' || operation.kind === 'edit') {
        amount = positiveQuantity(quantity);
        const resourceType =
          operation.kind === 'register'
            ? (operation.target.kind === 'activity' ? 'ACTIVITY' : 'EXCURSION')
            : (operation.registration.activityId ? 'ACTIVITY' : 'EXCURSION');
        const resourceId =
          operation.kind === 'register'
            ? operation.target.id
            : (operation.registration.activityId ?? operation.registration.excursionId ?? '');
        const matchedGrants = resourceId
          ? matchingEntitlements(entitlements.data ?? [], selection.bookingPassengerId, resourceType, resourceId)
          : [];
        const hasNonExcludedGrant = matchedGrants.some(g => entitlementStateInfo(g).kind !== 'excluded');
        if (hasNonExcludedGrant && amount !== 1) {
          throw new Error('Đăng ký theo quyền lợi áp dụng tối đa 1 suất cho mỗi hành khách.');
        }
      }
    } catch (error) {
      setValidation(error);
      return;
    }
    const captured = operation;
    const person = selection.bookingPassengerId;
    lock.current = true;
    setValidation(null);
    let sent = false;
    try {
      await action.mutateAsync(async assertCurrent => {
        assertScope();
        if (captured.kind === 'register') {
          if (!hasBooking || !person) throw new Error('Chọn hồ sơ trong đặt chỗ đã xác nhận.');
          if (!context.can(captured.target.kind === 'activity' ? 'ACTIVITY_REGISTRATION' : 'EXCURSION_BOOKING')) {
            throw new Error('Tài khoản chưa có quyền đăng ký.');
          }
          let available = captured.target.available;
          let status = captured.target.status;
          const existing = context.can('ACTIVITY_REGISTRATION') ? await passengerApi.registrations() : [];
          assertCurrent();
          assertScope();
          if (
            existing.some(
              r =>
                r.bookingPassengerId === person &&
                ['PENDING', 'CONFIRMED'].includes(r.status) &&
                (captured.target.kind === 'activity' ? r.activityId === captured.target.id : r.excursionId === captured.target.id),
            )
          ) {
            throw new Error('Hồ sơ đã có đăng ký cho hoạt động hoặc tour này. Hãy cập nhật Đăng ký của tôi.');
          }
          if (captured.target.kind === 'activity') {
            const current = await passengerApi.activity(captured.target.id);
            assertCurrent();
            assertScope();
            if (current.cruiseId !== cruiseId || !sameProgramSchedule(captured.target, current)) {
              throw new Error('Lịch hoạt động đã thay đổi. Hãy tải lại và xác nhận lịch mới.');
            }
            const latest = await passengerApi.activityAvailability(captured.target.id);
            if (latest.activityId !== captured.target.id) throw new Error('Không kiểm tra được chỗ trống.');
            available = latest.availableSeats;
            status = latest.status;
          } else {
            const current = await passengerApi.excursions(cruiseId);
            assertCurrent();
            assertScope();
            if (
              !current.some(
                e =>
                  e.shoreExcursionId === captured.target.id &&
                  e.cruiseStopId === captured.target.cruiseStopId &&
                  sameProgramSchedule(captured.target, { startTime: e.startTime, endTime: e.plannedReturnTime }),
              )
            ) {
              throw new Error('Tour hoặc lịch cảng đã thay đổi. Hãy tải lại trước khi đăng ký.');
            }
            const latest = await passengerApi.excursionAvailability(captured.target.id, amount);
            if (latest.shoreExcursionId !== captured.target.id) throw new Error('Không kiểm tra được chỗ trống của tour.');
            if (
              latest.cruiseStopId !== captured.target.cruiseStopId ||
              !sameProgramSchedule(captured.target, { startTime: latest.startTime, endTime: latest.plannedReturnTime })
            ) {
              throw new Error('Tour đã thay đổi điểm dừng hoặc lịch. Vui lòng tải lại.');
            }
            available = latest.availableCapacity ?? null;
            status = latest.status;
          }
          if (!canRegister(status, captured.target.endTime, available, amount, Date.now())) {
            throw new Error('Hoạt động hoặc tour không còn mở hoặc không đủ chỗ cho số lượng này.');
          }
          // Fresh scoped entitlement preflight before registration.
          const freshEntitlements = await passengerApi.entitlements(selection.bookingId);
          assertCurrent();
          assertScope();
          const targetKind = captured.target.kind === 'activity' ? 'ACTIVITY' : 'EXCURSION';
          const freshGrants = matchingEntitlements(freshEntitlements, person, targetKind, captured.target.id);
          if (freshGrants.length > 0) {
            const states = freshGrants.map(g => entitlementStateInfo(g, Date.now()));
            if (states.some(s => s.canReserve) && amount !== 1) {
              throw new Error('Đăng ký theo quyền lợi áp dụng tối đa 1 suất cho mỗi hành khách.');
            }
            const nonExcluded = states.filter(s => s.kind !== 'excluded');
            if (nonExcluded.length > 0 && nonExcluded.every(s => !s.canReserve)) {
              throw new Error('Quyền lợi cho hoạt động hoặc tour này hiện không khả dụng, đã hết hạn hoặc đã dùng hết định mức.');
            }
          }
          assertCurrent();
          assertScope();
          if (!owner || signedInAt === undefined) throw new Error('Phiên đăng nhập đã thay đổi.');
          const journal = await beginRegistrationOperation({
            version: 1,
            key: nativeUuid.v4(),
            backend,
            owner,
            signedInAt,
            bookingId: selection.bookingId,
            cruiseId,
            bookingPassengerId: person,
            kind: captured.target.kind,
            resourceId: captured.target.id,
            quantity: amount,
          }).catch(async error => {
            const saved = await readRegistrationOperation(owner, backend);
            assertCurrent();
            assertScope();
            setPendingOperation(saved);
            throw error;
          });
          assertCurrent();
          assertScope();
          setPendingOperation(journal);
          sent = true;
          const result = await passengerApi.register(captured.target.kind, captured.target.id, person, amount, journal.key);
          assertCurrent();
          assertScope();
          verifyRegistrationOperation(result, journal);
          const targetId = captured.target.kind === 'activity' ? result?.activityId : result?.excursionId;
          if (!result?.id || result.bookingPassengerId !== person || result.quantity !== amount || targetId !== captured.target.id) {
            throw new ApiError('Chưa xác nhận được đăng ký đã gửi.', 502);
          }
          await clearRegistrationOperation(journal);
          assertCurrent();
          assertScope();
          setPendingOperation(null);
          return result;
        }
        if (!context.can('ACTIVITY_REGISTRATION')) throw new Error('Tài khoản chưa có quyền sửa đăng ký.');
        const latest = await passengerApi.registration(captured.registration.id);
        assertCurrent();
        assertScope();
        if (
          latest.id !== captured.registration.id ||
          latest.bookingPassengerId !== person ||
          latest.activityId !== captured.registration.activityId ||
          latest.excursionId !== captured.registration.excursionId
        ) {
          throw new Error('Đăng ký không khớp hồ sơ.');
        }
        if ((captured.kind === 'cancel' && latest.status === 'CANCELLED') || (captured.kind === 'confirm' && latest.status === 'CONFIRMED')) {
          return latest;
        }
        if (!registrationActions(latest).includes(captured.kind)) throw new Error('Trạng thái đăng ký đã thay đổi. Hãy tải lại.');
        let resource: Program | undefined;
        if (latest.activityId && context.can('ACTIVITY_READ')) {
          const current = await passengerApi.activity(latest.activityId);
          assertCurrent();
          assertScope();
          if (current.cruiseId !== cruiseId) throw new Error('Hoạt động không thuộc chuyến đã chọn.');
          resource = current;
        } else if (latest.excursionId && context.can('EXCURSION_READ') && context.can('ITINERARY_READ') && context.can('CRUISE_STOP_READ')) {
          const rows = await passengerApi.excursions(cruiseId);
          assertCurrent();
          assertScope();
          const current = rows.find(item => item.shoreExcursionId === latest.excursionId);
          if (!current) throw new Error('Tour không còn thuộc hải trình đã chọn.');
          resource = { startTime: current.startTime, endTime: current.plannedReturnTime, status: current.status };
        }
        if (captured.schedule && resource && !sameProgramSchedule(captured.schedule, resource)) {
          throw new Error('Lịch đã thay đổi. Cập nhật và mở lại xác nhận để kiểm tra lịch mới.');
        }
        const timingError = registrationTimingError(captured.kind, resource, Date.now());
        if (timingError) throw new Error(timingError);
        if (captured.kind === 'edit') {
          // Verify operation-level entitlement identity independently of canReserve.
          let opEntitlement = null;
          try {
            const opEntResp = await passengerApi.registrationFareEntitlement(latest.id, person);
            assertCurrent();
            assertScope();
            opEntitlement = opEntResp.entitlement;
          } catch (error) {
            // If endpoint is forbidden/unavailable, fall back safely to scoped booking entitlements check below.
            if (!(error instanceof ApiError && [403, 404].includes(error.status))) throw error;
          }

          if (opEntitlement) {
            if (amount !== 1) {
              throw new Error('Đăng ký theo quyền lợi áp dụng tối đa 1 suất cho mỗi hành khách.');
            }
            const opState = entitlementStateInfo(opEntitlement, Date.now());
            if (!opState.canReserve && opState.kind !== 'limited' && opState.kind !== 'unlimited') {
              throw new Error('Quyền lợi gắn với đăng ký này hiện không còn khả dụng để chỉnh sửa.');
            }
          } else {
            const freshEntitlements = await passengerApi.entitlements(selection.bookingId);
            assertCurrent();
            assertScope();
            const editKind = latest.activityId ? 'ACTIVITY' : 'EXCURSION';
            const editResourceId = latest.activityId ?? latest.excursionId ?? '';
            const freshGrants = editResourceId
              ? matchingEntitlements(freshEntitlements, person, editKind, editResourceId)
              : [];
            const nonExcluded = freshGrants.filter(g => entitlementStateInfo(g, Date.now()).kind !== 'excluded');
            if (nonExcluded.length > 0) {
              if (amount !== 1) {
                throw new Error('Đăng ký theo quyền lợi áp dụng tối đa 1 suất cho mỗi hành khách.');
              }
              if (nonExcluded.every(g => !entitlementStateInfo(g, Date.now()).canReserve)) {
                throw new Error('Quyền lợi cho hoạt động hoặc tour này hiện không khả dụng, đã hết hạn hoặc đã dùng hết định mức.');
              }
            }
          }
        }
        sent = true;
        const result =
          captured.kind === 'confirm'
            ? await passengerApi.confirmRegistration(captured.registration.id)
            : captured.kind === 'edit'
              ? await passengerApi.updateRegistration(captured.registration.id, amount, latest.notes)
              : await passengerApi.cancelRegistration(captured.registration.id, reason);
        assertCurrent();
        assertScope();
        if (
          result?.id !== captured.registration.id ||
          result.activityId !== latest.activityId ||
          result.excursionId !== latest.excursionId ||
          result.bookingPassengerId !== person ||
          result.status !== (captured.kind === 'confirm' ? 'CONFIRMED' : captured.kind === 'cancel' ? 'CANCELLED' : 'PENDING') ||
          (captured.kind === 'edit' && result.quantity !== amount)
        ) {
          throw new ApiError('Chưa xác nhận được đăng ký đã cập nhật.', 502);
        }
        return result;
      });
      setSuccess(true);
      setOperation(null);
      setTab('registrations');
    } catch (error) {
      if (sent && (!(error instanceof ApiError) || error.status === 0 || error.status >= 500)) setOutcomeUnknown(true);
    } finally {
      lock.current = false;
    }
  }

  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(async () => {
    await Promise.allSettled([
      activities.refetch(),
      excursions.refetch(),
      registrations.refetch(),
      entitlements.refetch(),
      selection.source.refetch(),
      ...(selection.bookingId ? [selection.booking.refetch()] : []),
    ]);
  });

  function detailTarget(item: ProgramDetailItem): Target {
    if (item.kind === 'ACTIVITY') {
      return {
        id: item.activity.id,
        name: item.activity.name,
        kind: 'activity',
        startTime: item.activity.startTime,
        endTime: item.activity.endTime,
        status: item.activity.status,
        available: null,
      };
    }
    return {
      id: item.excursion.shoreExcursionId,
      name: item.excursion.excursionName,
      kind: 'excursion',
      startTime: item.excursion.startTime,
      endTime: item.excursion.plannedReturnTime,
      status: item.excursion.status,
      available: item.excursion.availableCapacity ?? null,
      cruiseStopId: item.excursion.cruiseStopId,
    };
  }

  const detailMeta = (() => {
    if (!detailItem) {
      return { alreadyRegistered: false, canBook: false, registerDisabled: true, disabledReason: null as string | null, target: null as Target | null };
    }
    const target = detailTarget(detailItem);
    const alreadyRegistered = duplicate(target);
    const canBook = context.can(target.kind === 'activity' ? 'ACTIVITY_REGISTRATION' : 'EXCURSION_BOOKING');
    const canOpenNow = canRegister(target.status, target.endTime, target.available, 1, now);
    const registerDisabled = !hasBooking || alreadyRegistered || !canOpenNow || uncertain || registrations.isFetching || !!registrations.error;
    let disabledReason: string | null = null;
    if (!canBook) {
      disabledReason = 'Tài khoản chưa có quyền đăng ký cho mục này.';
    } else if (alreadyRegistered) {
      disabledReason = 'Bạn đã có đăng ký cho trải nghiệm này. Kiểm tra trong mục Đăng ký của tôi.';
    } else if (!hasBooking) {
      disabledReason = 'Chuyến đi hiện không cho phép gửi đăng ký mới.';
    } else if (uncertain) {
      disabledReason = 'Đang có đăng ký chờ đối soát. Vui lòng đối soát trước khi đăng ký thêm.';
    } else if (registrations.isFetching || !!registrations.error) {
      disabledReason = 'Cần hoàn tất tải danh sách đăng ký hiện tại trước khi gửi đăng ký mới.';
    } else if (!canOpenNow) {
      disabledReason = target.available === 0
        ? 'Trải nghiệm đã hết chỗ.'
        : 'Trải nghiệm hiện không mở đăng ký hoặc đã kết thúc.';
    }
    return { alreadyRegistered, canBook, registerDisabled, disabledReason, target };
  })();

  const registrationGroups: { key: string; title: string; rows: Registration[] }[] = [];
  const upcomingRegs: Registration[] = [];
  const endedRegs: Registration[] = [];
  const cancelledRegs: Registration[] = [];
  for (const row of mine) {
    const sched = program(row);
    const regStatus = row.status.toUpperCase();
    const progStatus = sched?.status?.toUpperCase() ?? '';
    const ended = sched?.endTime ? Date.parse(sched.endTime) < now : false;
    if (regStatus === 'CANCELLED' || regStatus === 'REJECTED' || progStatus === 'CANCELLED') {
      cancelledRegs.push(row);
    } else if (regStatus === 'COMPLETED' || progStatus === 'COMPLETED' || ended) {
      endedRegs.push(row);
    } else {
      upcomingRegs.push(row);
    }
  }
  if (upcomingRegs.length) registrationGroups.push({ key: 'upcoming', title: 'Sắp diễn ra', rows: upcomingRegs });
  if (endedRegs.length) registrationGroups.push({ key: 'ended', title: 'Đã kết thúc', rows: endedRegs });
  if (cancelledRegs.length) registrationGroups.push({ key: 'cancelled', title: 'Đã hủy hoặc không còn khả dụng', rows: cancelledRegs });

  return (
    <LivePage title="Hoạt động & tour" onRefresh={onRefresh} refreshing={manualRefreshing}>
      {selection.status !== 'ready' || selection.routeMismatch ? (
        <SingleVoyageStatusView
          status={selection.status}
          error={selection.source.error}
          paused={selection.source.fetchStatus === 'paused'}
          routeMismatch={selection.routeMismatch}
          onRetry={() => { void selection.source.refetch(); }}
        />
      ) : (
        <>
          <Text style={ui.caption}>Giờ theo thiết bị · Chạm vào từng trải nghiệm để xem chi tiết và quyền lợi của bạn.</Text>
          <ErrorNotice
            error={selection.booking.error ?? entitlements.error}
            retry={() => { if (selection.bookingId) void selection.booking.refetch(); void entitlements.refetch(); }}
          />
          {(activities.fetchStatus === 'paused' || excursions.fetchStatus === 'paused' || registrations.fetchStatus === 'paused') && (
            <Text style={ui.body}>Đang chờ kết nối để cập nhật danh mục và đăng ký.</Text>
          )}
          {!journalLoaded && !journalError && <Loading text="Đang kiểm tra đăng ký đang chờ…" />}
          <ErrorNotice error={journalError} retry={() => { setJournalError(null); setJournalAttempt(value => value + 1); }} />
          {!selection.allowsActions && selection.voyage && (
            <Text style={ui.body}>Chuyến đi đã kết thúc hoặc bị hủy. Bạn chỉ có thể xem lại hoạt động và đăng ký trước đó.</Text>
          )}
          {(registrations.isFetching || !!registrations.error) && (
            <Text style={ui.caption}>Đang đồng bộ danh sách đăng ký hiện tại trước khi gửi thay đổi.</Text>
          )}
          {(outcomeUnknown || pendingBelongsToCurrent) && (
            <View style={ui.card}>
              <Text style={ui.body}>
                Đăng ký đang chờ được kiểm tra. Đối soát kết quả gốc trước khi tiếp tục. Nếu chưa tìm thấy, hồ sơ được giữ để quầy hỗ trợ kiểm tra.
              </Text>
              <PassengerButton label="Đối soát đăng ký" loading={reconciling} onPress={() => { void reconcile(); }} />
            </View>
          )}
          {foreignPendingOperation && (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Đăng ký trước cần hỗ trợ kiểm tra</Text>
              <Text style={ui.body}>
                Thiết bị đang lưu một đăng ký chưa rõ kết quả thuộc hồ sơ khác. Hệ thống giữ nguyên bản ghi để tránh gửi trùng; vui lòng liên hệ hỗ trợ để kiểm tra.
              </Text>
              <PassengerButton label="Liên hệ hỗ trợ" variant="secondary" onPress={() => { nav.openDetail('/support'); }} />
            </View>
          )}
          {!operation && <ErrorNotice error={onboardError(validation)} />}
          {success && (
            <Text accessibilityLiveRegion="polite" style={styles.successText}>
              Đã cập nhật đăng ký của bạn.
            </Text>
          )}

          <View style={styles.segmented} accessibilityRole="tablist">
            {([
              ['activities', 'Trên tàu', 0.9],
              ['excursions', 'Tour trên bờ', 1.05],
              ['registrations', 'Đăng ký của tôi', 1.25],
            ] as const).map(([key, label, weight]) => {
              const isSelected = tab === key;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="tab"
                  aria-selected={isSelected}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => setTab(key)}
                  style={[styles.segment, { flex: weight }, isSelected && styles.segmentSelected]}>
                  <Text style={[styles.segmentText, isSelected && styles.segmentTextSelected]} numberOfLines={1}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {tab === 'activities' && (
            !context.can('ACTIVITY_READ') ? (
              <Text style={ui.body}>Tài khoản chưa có quyền xem hoạt động trên tàu.</Text>
            ) : (
              <>
                <ErrorNotice error={activities.error} retry={() => { void activities.refetch(); }} />
                {activities.isLoading && <CatalogueSkeleton />}
                {!!cruiseId && !activities.isPending && !activities.error && !activeActivities.length && (
                  <EmptyState title="Chưa có hoạt động trên tàu" />
                )}
                {activeActivities.map(item => {
                  const media = resolveActivityMedia({ id: item.id, code: item.code, kind: 'activity', name: item.name });
                  const tone = programStatusTone(item.status);
                  const registered = duplicate({ id: item.id, kind: 'activity' });
                  return (
                    <PassengerImageCard
                      key={item.id}
                      variant="catalog"
                      media={media}
                      recyclingKey={`activity-card-${item.id}`}
                      title={item.name}
                      subtitle={formatDeviceTimeRange(item.startTime, item.endTime, deviceTz)}
                      badge={{ label: programStatusLabel(item.status), backgroundColor: tone.background, textColor: tone.foreground }}
                      secondaryBadge={registered ? { label: 'Đã đăng ký', backgroundColor: brand.gold, textColor: brand.midnight } : undefined}
                      onPress={() => { if (!detailItem && !operation) setDetailItem({ kind: 'ACTIVITY', activity: item }); }}>
                      <Text style={ui.caption}>
                        {item.location ?? 'Địa điểm trên tàu'}
                        {item.deckNumber != null ? ` · Tầng ${item.deckNumber}` : ''}
                      </Text>
                      <View style={styles.cardFooter}>
                        <Text style={styles.priceValue}>{priceLabel(item.price, item.currencyCode)}</Text>
                        <Text style={styles.cardActionHint}>Xem chi tiết ›</Text>
                      </View>
                    </PassengerImageCard>
                  );
                })}
              </>
            )
          )}

          {tab === 'excursions' && (
            !context.can('EXCURSION_READ') || !context.can('ITINERARY_READ') || !context.can('CRUISE_STOP_READ') ? (
              <Text style={ui.body}>Tài khoản chưa có đủ quyền xem tour theo hải trình.</Text>
            ) : (
              <>
                <ErrorNotice error={excursions.error} retry={() => { void excursions.refetch(); }} />
                {!!cruiseId && excursions.isLoading && <CatalogueSkeleton />}
                {!!cruiseId && !excursions.isPending && !excursions.error && !excursions.data?.length && (
                  <EmptyState title="Chưa có tour trên bờ" />
                )}
                {excursions.data?.map(item => {
                  const media = resolveExcursionMedia({
                    id: item.shoreExcursionId,
                    portName: item.portName,
                    name: item.excursionName,
                  });
                  const tone = programStatusTone(item.status);
                  const registered = duplicate({ id: item.shoreExcursionId, kind: 'excursion' });
                  return (
                    <PassengerImageCard
                      key={item.shoreExcursionId}
                      variant="catalog"
                      media={media}
                      recyclingKey={`excursion-card-${item.shoreExcursionId}`}
                      title={item.excursionName}
                      subtitle={formatDeviceTimeRange(item.startTime, item.plannedReturnTime, deviceTz)}
                      badge={{ label: programStatusLabel(item.status), backgroundColor: tone.background, textColor: tone.foreground }}
                      secondaryBadge={
                        registered
                          ? { label: 'Đã đăng ký', backgroundColor: brand.gold, textColor: brand.midnight }
                          : item.portName
                            ? { label: `Cảng ${item.portName}`, backgroundColor: brand.pearl, textColor: brand.navy }
                            : undefined
                      }
                      onPress={() => { if (!detailItem && !operation) setDetailItem({ kind: 'EXCURSION', excursion: item }); }}>
                      <Text style={ui.caption}>
                        Điểm tập trung: {item.meetingPoint ?? 'Đang cập nhật'}
                        {item.availableCapacity != null ? ` · Còn ${item.availableCapacity} chỗ` : ''}
                      </Text>
                      <View style={styles.cardFooter}>
                        <Text style={styles.priceValue}>{priceLabel(item.price, item.currencyCode)}</Text>
                        <Text style={styles.cardActionHint}>Xem chi tiết ›</Text>
                      </View>
                    </PassengerImageCard>
                  );
                })}
              </>
            )
          )}

          {tab === 'registrations' && (
            !context.can('ACTIVITY_REGISTRATION') ? (
              <Text style={ui.body}>Tài khoản chưa có quyền xem đăng ký.</Text>
            ) : (
              <>
                <ErrorNotice error={registrations.error} retry={() => { void registrations.refetch(); }} />
                {registrations.isLoading && <Loading />}
                {!!selection.bookingPassengerId && !registrations.isPending && !registrations.error && !mine.length && (
                  <EmptyState title="Chưa có đăng ký nào" />
                )}
                {registrationGroups.map(group => (
                  <View key={group.key} style={styles.regGroup}>
                    <Text accessibilityRole="header" style={styles.regGroupTitle}>{group.title}</Text>
                    {group.rows.map(row => {
                      const activityMatch = row.activityId ? activities.data?.find(a => a.id === row.activityId) : undefined;
                      const excursionMatch = row.excursionId ? excursions.data?.find(e => e.shoreExcursionId === row.excursionId) : undefined;
                      const rowTitle = row.activityId
                        ? activityMatch?.name ?? 'Hoạt động trên tàu'
                        : excursionMatch?.excursionName ?? 'Tour trên bờ';
                      const rowKindLabel = row.activityId ? 'Hoạt động trên tàu' : 'Tour trên bờ';
                      const rowMedia = row.activityId
                        ? resolveActivityMedia({
                            id: row.activityId,
                            code: activityMatch?.code,
                            kind: 'activity',
                            name: rowTitle,
                          })
                        : resolveExcursionMedia({
                            id: row.excursionId ?? row.id,
                            portName: excursionMatch?.portName,
                            name: rowTitle,
                          });
                      const schedule = program(row);
                      const meetingText = activityMatch?.meetingPoint ?? activityMatch?.location ?? excursionMatch?.meetingPoint ?? null;
                      const programCancelled = schedule?.status?.toUpperCase() === 'CANCELLED';
                      const programEnded = schedule?.endTime ? Date.parse(schedule.endTime) < now : false;
                      const tone = registrationStatusTone(row.status);
                      const actions = registrationActions(row);
                      const cancelTiming = actions.includes('cancel') ? registrationTimingError('cancel', schedule, now) : null;
                      const confirmTiming = actions.includes('confirm') ? registrationTimingError('confirm', schedule, now) : null;
                      const baseDisabled = !hasBooking || uncertain || registrations.isFetching || !!registrations.error;
                      const canOpenDetail = !!(activityMatch || excursionMatch);

                      return (
                        <View key={row.id} style={styles.regCard}>
                          <Pressable
                            disabled={!canOpenDetail}
                            accessibilityRole={canOpenDetail ? 'button' : undefined}
                            onPress={() => {
                              if (detailItem || operation) return;
                              if (activityMatch) setDetailItem({ kind: 'ACTIVITY', activity: activityMatch });
                              else if (excursionMatch) setDetailItem({ kind: 'EXCURSION', excursion: excursionMatch });
                            }}
                            style={styles.regTop}>
                            <View style={styles.regThumb}>
                              <PassengerImage media={rowMedia} aspectRatio={1} recyclingKey={`reg-thumb-${row.id}`} accessibilityLabel={rowMedia.alt} />
                            </View>
                            <View style={styles.regInfo}>
                              <View style={styles.regTitleRow}>
                                <Text style={styles.regTitle}>{rowTitle}</Text>
                                <View style={[styles.statusPill, { backgroundColor: tone.background }]}>
                                  <Text style={[styles.statusText, { color: tone.foreground }]}>{statusText(row.status)}</Text>
                                </View>
                              </View>
                              <Text style={ui.caption}>
                                {rowKindLabel} · {row.quantity} chỗ
                                {programCancelled ? ' · Chương trình đã hủy' : programEnded ? ' · Chương trình đã kết thúc' : ''}
                              </Text>
                              <Text style={styles.regTime}>
                                {schedule
                                  ? formatDeviceTimeRange(schedule.startTime, schedule.endTime, deviceTz)
                                  : `Đăng ký lúc ${formatDeviceDateTime(row.registeredAt, deviceTz)}`}
                              </Text>
                              {!!meetingText && (
                                <Text style={ui.caption} numberOfLines={1}>Điểm tập trung: {meetingText}</Text>
                              )}
                            </View>
                          </Pressable>
                          {!!cancelTiming && <Text style={ui.caption}>{cancelTiming}</Text>}
                          {!!confirmTiming && <Text style={ui.caption}>{confirmTiming}</Text>}
                          {actions.length > 0 && (
                            <View style={[styles.regActions, stackActions && styles.regActionsStacked]}>
                              {actions.includes('confirm') && (
                                <PassengerButton
                                  compact
                                  label="Xác nhận tham gia"
                                  disabled={baseDisabled || !!confirmTiming}
                                  onPress={() => open({ kind: 'confirm', registration: row })}
                                />
                              )}
                              {actions.includes('edit') && (
                                <PassengerButton
                                  compact
                                  label="Sửa số lượng"
                                  variant="secondary"
                                  disabled={baseDisabled}
                                  onPress={() => open({ kind: 'edit', registration: row })}
                                />
                              )}
                              {actions.includes('cancel') && (
                                <PassengerButton
                                  compact
                                  label="Hủy đăng ký"
                                  variant="danger"
                                  disabled={baseDisabled || !!cancelTiming}
                                  onPress={() => open({ kind: 'cancel', registration: row })}
                                />
                              )}
                            </View>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ))}
              </>
            )
          )}

          <PassengerProgramDetail
            item={detailItem}
            entitlements={entitlements.data ?? []}
            personId={selection.bookingPassengerId}
            deviceTz={deviceTz}
            alreadyRegistered={detailMeta.alreadyRegistered}
            canBook={detailMeta.canBook}
            registerDisabled={detailMeta.registerDisabled}
            disabledReason={detailMeta.disabledReason}
            onClose={() => setDetailItem(null)}
            onRegister={() => {
              if (!detailMeta.target) return;
              const target = detailMeta.target;
              setDetailItem(null);
              open({ kind: 'register', target });
            }}
          />

          <ConfirmAction
            visible={!!operation}
            title={
              operation?.kind === 'register'
                ? 'Gửi đăng ký'
                : operation?.kind === 'confirm'
                  ? 'Xác nhận tham gia'
                  : operation?.kind === 'edit'
                    ? 'Lưu số lượng'
                    : 'Xác nhận hủy đăng ký'
            }
            description={
              operation?.kind === 'register'
                ? `${operation.target.name}. Sau khi gửi, bạn có thể xác nhận tham gia trong Đăng ký của tôi.`
                : operation?.kind === 'cancel'
                  ? 'Đăng ký sẽ được hủy theo điều kiện của hoạt động hoặc tour.'
                  : 'Hệ thống sẽ kiểm tra trạng thái và số chỗ hiện tại trước khi lưu.'
            }
            onClose={() => { if (!lock.current) setOperation(null); }}
            onConfirm={() => { void submit(); }}
            pending={action.isPending}
            error={onboardError(action.error)}
            dirty={
              !!operation &&
              (((operation.kind === 'register' || operation.kind === 'edit') &&
                quantity !== (operation.kind === 'register' ? '1' : String(operation.registration.quantity))) ||
                (operation.kind === 'cancel' && !!reason))
            }
            disabled={!selection.ready || uncertain || (!!activityId && (availability.isPending || !!availability.error || availability.data?.availableSeats === 0))}>
            {!!activityId && (
              <>
                {availability.isLoading && <Loading text="Đang kiểm tra chỗ trống…" />}
                {availability.fetchStatus === 'paused' && <Text style={ui.body}>Đang chờ kết nối để kiểm tra chỗ trống.</Text>}
                <ErrorNotice error={availability.error} retry={() => { void availability.refetch(); }} />
                {availability.data && <Text style={ui.body}>Còn {availability.data.availableSeats} chỗ</Text>}
              </>
            )}
            {(operation?.kind === 'register' || operation?.kind === 'edit') && (
              <>
                <Text style={ui.caption}>
                  Chỉ xác nhận đăng ký theo kết quả hệ thống. Giá niêm yết không phải xác nhận khoản phí đã phát sinh.
                </Text>
                <Input
                  label="Số chỗ đăng ký"
                  value={quantity}
                  onChange={setQuantity}
                  numeric
                  maxLength={10}
                  disabled={action.isPending}
                  error={quantityError(quantity)}
                />
              </>
            )}
            {operation?.kind === 'cancel' && (
              <Input label="Lý do hủy nếu có" value={reason} onChange={setReason} multiline maxLength={500} disabled={action.isPending} />
            )}
            <ErrorNotice error={onboardError(validation)} />
          </ConfirmAction>
        </>
      )}
    </LivePage>
  );
}

const styles = StyleSheet.create({
  successText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: statusColors.success.foreground,
    backgroundColor: statusColors.success.background,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    overflow: 'hidden',
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: controls.radius,
    padding: 4,
    gap: 4,
    borderWidth: 1,
    borderColor: lightTheme.divider,
  },
  segment: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    paddingHorizontal: 6,
  },
  segmentSelected: { backgroundColor: brand.navy },
  segmentText: { fontSize: 13, fontWeight: '600', color: lightTheme.textSecondary },
  segmentTextSelected: { color: brand.pearl },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingTop: 2,
  },
  priceValue: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    color: brand.navy,
  },
  cardActionHint: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: brand.teal,
  },
  regGroup: {
    gap: spacing.sm,
  },
  regGroupTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: lightTheme.textSecondary,
    letterSpacing: 0.3,
  },
  regCard: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: spacing.sm,
  },
  regTop: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  regThumb: {
    width: 64,
    height: 64,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: brand.midnight,
  },
  regInfo: {
    flex: 1,
    gap: 4,
  },
  regTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  regTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    color: brand.navy,
    flex: 1,
  },
  regTime: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: brand.teal,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
  regActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: lightTheme.divider,
  },
  regActionsStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
});
