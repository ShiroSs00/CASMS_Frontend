import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImageCard } from '@/components/passenger/PassengerImageCard';
import { EmptyState, FilterChips, PassengerSheet, SearchField, ui } from '@/components/passenger/PassengerUI';
import { SegmentedControl } from '@/components/passenger/SegmentedControl';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { resolveServiceMedia } from '@/constants/passenger-media';
import { useAuth } from '@/features/auth/session-store';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { useNow } from '@/hooks/use-now';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { ApiError, getApiUrl } from '@/lib/api';

import { usePassengerCatalogue } from './catalogue-hooks';
import { EntitlementSummary } from './EntitlementSummary';
import { useOnboardEntitlements, useOnboardGuard, useOnboardKey, useOnboardSelection } from './onboard-context';
import {
  entitlementStateInfo,
  evaluateServiceReservationQuota,
  filterServices,
  matchesRequestIntent,
  matchingEntitlements,
  ownRequests,
  serviceNoteFingerprint,
} from './onboard-contracts';
import { onboardError } from './onboard-errors';
import { Choice, ConfirmAction, ErrorNotice, Input, LivePage, Loading, SingleVoyageStatusView } from './PassengerActionUI';
import { passengerApi, usePassengerAction, usePassengerContext, usePassengerQuery } from './passenger-hooks';
import {
  positiveQuantity,
  priceLabel,
  quantityError,
  serviceRequestActions,
  serviceRequestInput,
  serviceRequestStatusLabel,
} from './passenger-model';
import type { Service, ServiceRequest } from './passenger-types';
import { mayClearRejectedServiceIntent, verifyServiceRecovery } from './passenger-validation';
import {
  beginServiceOperation,
  clearServiceOperation,
  newServiceOperationKey,
  readServiceOperation,
  type PendingServiceOperation,
} from './service-operation-store';
import { CatalogueSkeleton, scheduleText, ServiceDetail } from './ServiceDetail';
import { catalogueSchedules, passengerCataloguePermissions } from './synced-contracts';

type Operation = { kind: 'create'; service: Service } | { kind: 'edit'; request: ServiceRequest } | { kind: 'cancel'; request: ServiceRequest };

function requestStatusTone(status: string) {
  if (status === 'COMPLETED') return statusColors.success;
  if (status === 'REJECTED' || status === 'CANCELLED') return statusColors.error;
  if (status === 'IN_PROGRESS' || status === 'ACCEPTED') return statusColors.info;
  return statusColors.warning;
}

export function PassengerServiceRequestsScreen({ embedded = false }: { embedded?: boolean }) {
  return <ServiceRequestsWorkspace key={useOnboardKey()} embedded={embedded} />;
}

function ServiceRequestsWorkspace({ embedded }: { embedded: boolean }) {
  const params = useLocalSearchParams<{ bookingId?: string; tab?: string; serviceId?: string }>();
  const nav = usePassengerNavigation();
  const { stackActions } = usePassengerLayout();
  const selection = useOnboardSelection(typeof params.bookingId === 'string' ? params.bookingId : '');
  const context = usePassengerContext();
  const assertScope = useOnboardGuard(selection);
  const entitlements = useOnboardEntitlements(selection);
  const deviceTz = useDeviceTimeZone();
  const [category, setCategory] = useState('');
  const [detailId, setDetailId] = useState('');
  const [dismissedServiceParam, setDismissedServiceParam] = useState('');
  const [inspectRequest, setInspectRequest] = useState<ServiceRequest | null>(null);
  const [requestFilter, setRequestFilter] = useState<'all' | 'active' | 'completed'>('all');
  const catalogue = usePassengerCatalogue({
    bookingId: selection.bookingId,
    bookingPassengerId: selection.bookingPassengerId,
    cruiseId: selection.cruiseId,
    enabled: !selection.routeMismatch,
  });
  const services = catalogue;
  const serviceRows = catalogue.services;
  const requestPermissions = ['SERVICE_REQUEST_READ', 'SERVICE_REQUEST_CREATE'] as const;
  const requests = usePassengerQuery(
    ['service-requests', selection.bookingId, selection.bookingPassengerId, selection.cruiseId],
    passengerApi.requests,
    requestPermissions,
  );
  const now = useNow(60000);
  const [tab, setTab] = useState<'catalog' | 'requests'>(params.tab === 'requests' ? 'requests' : 'catalog');
  const [search, setSearch] = useState('');
  const [operation, setOperation] = useState<Operation | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [note, setNote] = useState('');
  const [validation, setValidation] = useState<unknown>(null);
  const action = usePassengerAction();
  const [slotId, setSlotId] = useState('');
  const [pendingOperation, setPendingOperation] = useState<PendingServiceOperation | null>(null);
  const [operationLoaded, setOperationLoaded] = useState(false);
  const [journalError, setJournalError] = useState<unknown>(null);
  const [journalAttempt, setJournalAttempt] = useState(0);
  const pendingRef = useRef<PendingServiceOperation | null>(null);
  const payloadRef = useRef<string | null>(null);
  const submitLock = useRef(false);
  const serviceId = operation?.kind === 'create' ? operation.service.id : '';
  const requestedServiceId = typeof params.serviceId === 'string' ? params.serviceId.trim() : '';
  const autoDetailId =
    !detailId
    && !operation
    && requestedServiceId
    && dismissedServiceParam !== requestedServiceId
    && selection.status === 'ready'
    && !selection.routeMismatch
    && serviceRows?.some(s => s.id === requestedServiceId && s.status === 'ACTIVE')
      ? requestedServiceId
      : '';
  const activeDetailId = detailId || autoDetailId;
  const requestedServiceUnavailable =
    Boolean(requestedServiceId)
    && dismissedServiceParam !== requestedServiceId
    && selection.status === 'ready'
    && !selection.routeMismatch
    && services.isSuccess
    && !services.error
    && !serviceRows?.some(s => s.id === requestedServiceId && s.status === 'ACTIVE');
  const slotsData = useMemo(
    () => (catalogue.data && serviceId ? catalogueSchedules(catalogue.data, serviceId) : undefined),
    [catalogue.data, serviceId],
  );
  const slots = { isPending: catalogue.isPending, isFetching: catalogue.isFetching, error: catalogue.error, refetch: catalogue.refetch };
  const matchingSlots = slotsData?.filter(slot => slot.cruiseId === selection.cruiseId);

  useEffect(() => {
    let current = true;
    if (!context.ready || !context.owner) return;
    void readServiceOperation(context.owner).then(value => {
      if (!current) return;
      pendingRef.current = value;
      setPendingOperation(value);
      setOperationLoaded(true);
      setJournalError(null);
    }).catch(error => { if (current) setJournalError(error); });
    return () => { current = false; };
  }, [context.ready, context.owner, journalAttempt]);

  const pendingBelongsToCurrent = !!pendingOperation
    && pendingOperation.bookingId === selection.bookingId
    && pendingOperation.bookingPassengerId === selection.bookingPassengerId;
  const foreignPendingOperation = !!pendingOperation && !!selection.bookingId && !pendingBelongsToCurrent;

  async function recover() {
    const owner = context.owner;
    const pending = pendingRef.current;
    if (!owner || !pending || submitLock.current) return;
    if (pending.bookingId !== selection.bookingId || pending.bookingPassengerId !== selection.bookingPassengerId) {
      setValidation(new Error('Yêu cầu đang chờ thuộc hồ sơ chuyến đi khác. Vui lòng liên hệ quầy dịch vụ hành khách để kiểm tra.'));
      return;
    }
    submitLock.current = true;
    const epoch = context.auth.session?.signedInAt;
    const backend = getApiUrl();
    setValidation(null);
    try {
      const saved = await passengerApi.requestByOperationKey(pending.key);
      assertScope();
      if (useAuth.getState().session?.user.id !== owner || useAuth.getState().session?.signedInAt !== epoch || getApiUrl() !== backend) return;
      verifyServiceRecovery(saved, pending);
      await clearServiceOperation(owner, pending.key);
      assertScope();
      pendingRef.current = null;
      payloadRef.current = null;
      setPendingOperation(null);
      setOperation(null);
      setTab('requests');
      await requests.refetch();
      if (context.can('BOOKING_READ')) void entitlements.refetch();
      if (context.can('SERVICE_READ')) void services.refetch();
    } catch (error) {
      if (useAuth.getState().session?.user.id !== owner || useAuth.getState().session?.signedInAt !== epoch || getApiUrl() !== backend) return;
      setValidation(error instanceof ApiError && error.status === 404
        ? new Error('Chưa thấy yêu cầu đã lưu. Bạn có thể mở lại dịch vụ bên dưới và gửi lại với cùng mã thao tác.')
        : error);
    } finally {
      submitLock.current = false;
    }
  }

  const active = filterServices(serviceRows ?? [], search, category);
  const categories = [...new Map((serviceRows ?? []).filter(s => s.categoryId && s.categoryName).map(s => [s.categoryId!, s.categoryName!])).entries()];
  const own = ownRequests(requests.data ?? [], selection.bookingId, selection.bookingPassengerId);
  const visibleRequests = own.filter(
    row => requestFilter === 'all' || (requestFilter === 'active' ? ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS'].includes(row.status) : row.status === 'COMPLETED'),
  );
  const beforeDeparture = !!selection.booking.data && now < Date.parse(selection.booking.data.departureDatetime);
  const selectedPerson = selection.person;
  const canCreate = selection.ready && !foreignPendingOperation;

  function open(value: Operation) {
    if (submitLock.current || !selection.ready || !operationLoaded || (value.kind !== 'create' && (!!pendingOperation || requests.isFetching || !!requests.error))) return;
    action.reset();
    setValidation(null);
    setSlotId('');
    setQuantity(value.kind === 'create' ? '1' : String(value.request.quantity));
    setNote(value.kind === 'create' ? '' : value.request.note ?? '');
    setOperation(value);
    const pending = pendingRef.current;
    if (value.kind === 'create' && pending?.serviceId === value.service.id && pending.bookingPassengerId === selection.bookingPassengerId && pending.payload) {
      setQuantity(String(pending.payload.quantity));
      setNote('');
      setSlotId(pending.payload.scheduleId ?? '');
    }
  }

  function submit() {
    if (!operation || !selection.ready || action.isPending || submitLock.current || !operationLoaded || !context.can('SERVICE_REQUEST_CREATE')) return;
    let amount = 1;
    try {
      if (operation.kind !== 'cancel') amount = positiveQuantity(quantity);
      if (note.length > 500) throw new Error('Ghi chú tối đa 500 ký tự.');
    } catch (error) {
      setValidation(error);
      return;
    }
    const captured = operation;
    const person = selection.bookingPassengerId;
    if (captured.kind === 'create') {
      const service = captured.service;
      if (beforeDeparture && service.canBuyPreCruise === false) { setValidation(new Error('Dịch vụ không nhận yêu cầu trước chuyến.')); return; }
      if (!beforeDeparture && service.canBuyOnboard === false) { setValidation(new Error('Dịch vụ không nhận yêu cầu trên tàu.')); return; }
      if ((service.requiresSchedule || service.preCruiseUsagePolicy === 'PER_DAY') && !slotId) {
        setValidation(new Error('Chọn lịch phục vụ cho dịch vụ này.'));
        return;
      }
      if (slotId && (slots.isFetching || slots.error || !matchingSlots?.some(slot => slot.id === slotId
        && slot.status === 'OPEN' && slot.remainingCapacity >= amount && Date.parse(slot.endsAt) > Date.now()))) {
        setValidation(new Error('Lịch đã chọn không còn đủ chỗ hoặc đã kết thúc.'));
        return;
      }
    }
    if (captured.kind === 'create' && !canCreate) { setValidation(new Error('Vui lòng chọn hồ sơ trong đặt chỗ đã xác nhận.')); return; }
    if (captured.kind !== 'cancel') {
      const service = captured.kind === 'create' ? captured.service : serviceRows?.find(s => s.id === captured.request.serviceId);
      if (!service) { setValidation(new Error('Vui lòng tải lại thông tin dịch vụ trước khi sửa yêu cầu.')); return; }
      try {
        amount = serviceRequestInput(
          (captured.kind === 'create' ? Boolean(slotId) : Boolean(captured.request.scheduleId))
            ? { ...service, capacity: null } : service,
          quantity,
          note,
        ).quantity;
      } catch (error) {
        setValidation(error);
        return;
      }
    }
    setValidation(null);
    submitLock.current = true;
    action.mutate(async assertCurrent => {
      assertScope();
      const owner = context.owner;
      if (!owner || useAuth.getState().session?.user.id !== owner) {
        throw new Error('Phiên hành khách đã thay đổi.');
      }
      if (captured.kind !== 'create') {
        const latest = await passengerApi.request(captured.request.id);
        assertCurrent();
        assertScope();
        if (latest.bookingId !== selection.bookingId || latest.bookingPassengerId !== person || latest.serviceId !== captured.request.serviceId) {
          throw new Error('Yêu cầu không thuộc hồ sơ đang chọn.');
        }
        if (captured.kind === 'cancel' && latest.status === 'CANCELLED') return latest;
        if (!serviceRequestActions(latest.status).includes(captured.kind) || (captured.kind === 'edit' && latest.usageMode === 'ONBOARD')) {
          throw new Error('Trạng thái yêu cầu vừa thay đổi. Hãy tải lại.');
        }
        if (captured.kind === 'edit' && latest.fareBenefitSnapshotId) {
          const freshEntitlements = await passengerApi.entitlements(selection.bookingId);
          assertCurrent();
          assertScope();
          const matchedGrant = freshEntitlements.find(
            g => g.bookingPassengerId === person && g.grantId === latest.fareBenefitSnapshotId,
          );
          if (!matchedGrant) {
            throw new Error('Không xác minh được quyền lợi gắn với yêu cầu này. Vui lòng tải lại.');
          }
          const grantState = entitlementStateInfo(matchedGrant, Date.now());
          if (grantState.kind === 'inactive' || grantState.kind === 'expired' || grantState.kind === 'excluded' || grantState.kind === 'unknown') {
            throw new Error('Quyền lợi gắn với yêu cầu này không còn khả dụng để chỉnh sửa.');
          }
          const quotaCheck = evaluateServiceReservationQuota(matchedGrant, amount, latest.id);
          if (!quotaCheck.eligible) {
            throw new Error(quotaCheck.reason ?? 'Số lượng chỉnh sửa vượt quá định mức quyền lợi còn lại.');
          }
        }
        const result = captured.kind === 'cancel'
          ? await passengerApi.cancelRequest(latest.id)
          : await passengerApi.updateRequest(latest.id, amount, note);
        assertCurrent();
        assertScope();
        if (result.id !== latest.id || result.serviceId !== latest.serviceId || (result.scheduleId ?? null) !== (latest.scheduleId ?? null)
          || result.bookingPassengerId !== person || result.bookingId !== selection.bookingId
          || (captured.kind === 'edit' && (result.note ?? '') !== note.trim())
          || (captured.kind === 'cancel' ? result.status !== 'CANCELLED' : result.status !== 'REQUESTED' || result.quantity !== amount)) {
          throw new Error('Chưa xác nhận được kết quả cập nhật yêu cầu.');
        }
        return result;
      }
      if (pendingRef.current) {
        let prior: ServiceRequest | undefined;
        try { prior = await passengerApi.requestByOperationKey(pendingRef.current.key); }
        catch (error) { if (!(error instanceof ApiError && error.status === 404)) throw error; }
        assertCurrent();
        assertScope();
        if (prior) {
          verifyServiceRecovery(prior, pendingRef.current);
          if (!matchesRequestIntent(prior, { serviceId: captured.service.id, bookingPassengerId: person, bookingId: selection.bookingId, quantity: amount, scheduleId: slotId, note })) {
            throw new Error('Yêu cầu đang chờ không khớp hồ sơ. Hãy đối chiếu trước khi tạo yêu cầu mới.');
          }
          await clearServiceOperation(owner, pendingRef.current.key);
          assertCurrent();
          assertScope();
          pendingRef.current = null;
          payloadRef.current = null;
          setPendingOperation(null);
          return prior;
        }
      }
      const scoped = await passengerApi.scopedServices(person, selection.cruiseId);
      assertCurrent();
      assertScope();
      const fresh = scoped.find(row => row.id === captured.service.id);
      if (!fresh) throw new Error('Dịch vụ không còn khả dụng trong chuyến đang chọn.');
      const preDeparture = Date.now() < Date.parse(selection.booking.data!.departureDatetime);
      if (fresh.status !== 'ACTIVE' || (preDeparture ? !fresh.canBuyPreCruise : fresh.canBuyOnboard === false)) {
        throw new Error('Dịch vụ không còn nhận yêu cầu trong thời gian này. Hãy cập nhật danh mục.');
      }
      if (fresh.price !== captured.service.price || fresh.currency !== captured.service.currency || fresh.requiresSchedule !== captured.service.requiresSchedule || fresh.preCruiseUsagePolicy !== captured.service.preCruiseUsagePolicy) {
        throw new Error('Giá hoặc điều kiện dịch vụ vừa thay đổi. Tải lại và mở lại xác nhận.');
      }
      // Fresh scoped entitlement preflight before creating a new request (after any historical recovery).
      const freshEntitlements = await passengerApi.entitlements(selection.bookingId);
      assertCurrent();
      assertScope();
      const serviceGrants = matchingEntitlements(freshEntitlements, person, 'SERVICE', captured.service.id);
      if (serviceGrants.length === 1) {
        const grant = serviceGrants[0];
        const state = entitlementStateInfo(grant, Date.now());
        if (state.kind === 'excluded' && fresh.canSellIndependently === false) {
          throw new Error('Dịch vụ này không bán độc lập và không bao gồm trong gói quyền lợi hiện tại.');
        }
        if ((state.kind === 'inactive' || state.kind === 'expired' || state.kind === 'exhausted' || state.kind === 'blocked')
          && fresh.canSellIndependently === false) {
          throw new Error('Quyền lợi cho dịch vụ này hiện không khả dụng hoặc đã hết định mức.');
        }
        if (state.canReserve) {
          const quotaCheck = evaluateServiceReservationQuota(grant, amount);
          if (!quotaCheck.eligible) {
            throw new Error(quotaCheck.reason ?? 'Số lượng yêu cầu vượt quá định mức quyền lợi còn lại.');
          }
        }
      } else if (serviceGrants.length === 0 && fresh.canSellIndependently === false) {
        throw new Error('Dịch vụ này không bán độc lập và hiện chưa có quyền lợi gói phù hợp để áp dụng.');
      }
      if (slotId) {
        const freshSlots = await passengerApi.scopedSchedules(person, selection.cruiseId, captured.service.id);
        assertCurrent();
        assertScope();
        if (!freshSlots.some(slot => slot.id === slotId && slot.cruiseId === selection.cruiseId && slot.status === 'OPEN'
          && slot.remainingCapacity >= amount && Date.parse(slot.endsAt) > Date.now())) {
          throw new Error('Lịch đã thay đổi hoặc không còn đủ chỗ. Vui lòng chọn lại.');
        }
      }
      if (!slotId && !pendingRef.current) {
        if (fresh.capacity !== null && fresh.capacity < amount) {
          throw new Error('Dịch vụ không còn đủ khả năng tiếp nhận số lượng này.');
        }
      }
      const payload = JSON.stringify({ serviceId: captured.service.id, person, quantity: amount, note: note.trim(), slotId });
      if (payloadRef.current && payloadRef.current !== payload) {
        throw new Error('Giữ nguyên nội dung của yêu cầu đang chờ đối chiếu.');
      }
      let pending = pendingRef.current;
      const newKey = pending ? undefined : newServiceOperationKey();
      if (pending && (pending.serviceId !== captured.service.id || pending.bookingPassengerId !== person)) {
        throw new Error('Đối chiếu yêu cầu trước trước khi tạo yêu cầu cho dịch vụ khác.');
      }
      if (!pending) {
        pending = {
          key: newKey!,
          serviceId: captured.service.id,
          bookingId: selection.bookingId,
          bookingPassengerId: person,
          payload: { quantity: amount, scheduleId: slotId || null, noteFingerprint: serviceNoteFingerprint(note) },
        };
      }
      if (pending.payload && (pending.payload.quantity !== amount || (pending.payload.scheduleId ?? '') !== slotId || pending.payload.noteFingerprint !== serviceNoteFingerprint(note))) {
        throw new Error('Giữ nguyên nội dung yêu cầu đang chờ đối chiếu.');
      }
      pending = await beginServiceOperation(owner, pending);
      pendingRef.current = pending;
      setPendingOperation(pending);
      if (pending.serviceId !== captured.service.id || pending.bookingPassengerId !== person || pending.bookingId !== selection.bookingId
        || (pending.payload && (pending.payload.quantity !== amount || (pending.payload.scheduleId ?? '') !== slotId || pending.payload.noteFingerprint !== serviceNoteFingerprint(note)))) {
        throw new Error('Đang có yêu cầu khác cần đối chiếu. Kiểm tra yêu cầu đã lưu trước khi gửi tiếp.');
      }
      pendingRef.current = pending;
      payloadRef.current = payload;
      setPendingOperation(pending);
      if (useAuth.getState().session?.user.id !== owner) {
        throw new Error('Phiên hành khách đã thay đổi.');
      }
      assertCurrent();
      assertScope();
      let saved: ServiceRequest;
      try {
        saved = await passengerApi.createRequest(captured.service.id, person, amount, note, slotId || undefined, pending.key);
        assertCurrent();
        assertScope();
      } catch (error) {
        assertCurrent();
        assertScope();
        if (error instanceof ApiError && mayClearRejectedServiceIntent(error.status, newKey, pending.key)) {
          await clearServiceOperation(owner, pending.key);
          pendingRef.current = null;
          payloadRef.current = null;
          setPendingOperation(null);
        }
        throw error;
      }
      verifyServiceRecovery(saved, pending);
      await clearServiceOperation(owner, pending.key);
      pendingRef.current = null;
      payloadRef.current = null;
      setPendingOperation(null);
      return saved;
    }, {
      onSuccess: () => { setOperation(null); setTab('requests'); },
      onSettled: () => { submitLock.current = false; },
    });
  }

  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(async () => {
    await Promise.allSettled([
      services.refetch(),
      requests.refetch(),
      entitlements.refetch(),
      selection.source.refetch(),
      ...(selection.bookingId ? [selection.booking.refetch()] : []),
    ]);
  });

  const inspectServiceName = inspectRequest
    ? serviceRows?.find(s => s.id === inspectRequest.serviceId)?.name ?? 'Yêu cầu dịch vụ'
    : 'Chi tiết yêu cầu';

  return (
    <LivePage
      title="Dịch vụ trên tàu"
      permission={passengerCataloguePermissions}
      detail={!embedded}
      selected="services"
      onRefresh={onRefresh}
      refreshing={manualRefreshing}>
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
          <View style={[styles.shortcutRow, stackActions && styles.shortcutColumn]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => { nav.openDetail('/passenger-activities'); }}
              style={({ pressed }) => [styles.shortcutPill, pressed && styles.pressed]}>
              <MaterialIcon name="explore" color={brand.teal} size={18} />
              <Text style={styles.shortcutText}>Hoạt động & tour</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => { nav.openDetail('/passenger-packages'); }}
              style={({ pressed }) => [styles.shortcutPill, pressed && styles.pressed]}>
              <MaterialIcon name="account_balance_wallet" color={brand.teal} size={18} />
              <Text style={styles.shortcutText}>Quyền lợi của bạn</Text>
            </Pressable>
          </View>

          {!selection.allowsActions && selection.voyage && (
            <Text style={ui.body}>Chuyến đi đã kết thúc hoặc bị hủy. Bạn chỉ có thể xem lại dịch vụ và yêu cầu trước đó.</Text>
          )}
          {!operationLoaded && !journalError && <Loading text="Đang kiểm tra yêu cầu đang chờ…" />}
          <ErrorNotice error={journalError} retry={() => { setJournalError(null); setJournalAttempt(value => value + 1); }} />
          <ErrorNotice
            error={selection.booking.error ?? entitlements.error}
            retry={() => { if (selection.bookingId) void selection.booking.refetch(); void entitlements.refetch(); }}
          />
          {(services.fetchStatus === 'paused' || requests.fetchStatus === 'paused') && (
            <Text style={ui.body}>Đang chờ kết nối. Kiểm tra mạng và kéo xuống để cập nhật; chưa gửi thêm yêu cầu khi kết quả cũ chưa rõ.</Text>
          )}
          {pendingBelongsToCurrent && (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Yêu cầu cần đối chiếu</Text>
              <Text style={ui.body}>
                Lần gửi trước chưa rõ kết quả. Kiểm tra trước khi gửi tiếp. Nếu cần gửi lại, giữ nguyên số lượng, lịch và nhập lại đúng ghi chú trước đó.
              </Text>
              <PassengerButton label="Kiểm tra yêu cầu đã lưu" disabled={action.isPending} onPress={() => { void recover(); }} />
            </View>
          )}
          {foreignPendingOperation && (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Yêu cầu trước cần hỗ trợ kiểm tra</Text>
              <Text style={ui.body}>
                Thiết bị đang lưu một yêu cầu dịch vụ chưa rõ kết quả thuộc hồ sơ khác. Hệ thống giữ nguyên bản ghi để tránh gửi trùng; vui lòng liên hệ hỗ trợ để kiểm tra.
              </Text>
              <PassengerButton label="Liên hệ hỗ trợ" variant="secondary" onPress={() => { nav.openDetail('/support'); }} />
            </View>
          )}
          <ErrorNotice error={onboardError(validation)} />

          <SegmentedControl
            accessibilityLabel="Chế độ xem dịch vụ"
            selected={tab}
            onSelect={setTab}
            options={[
              { key: 'catalog', label: 'Khám phá' },
              { key: 'requests', label: 'Yêu cầu của tôi', ...(own.length ? { count: own.length } : {}) },
            ]}
          />

          {tab === 'catalog' ? (
            !context.can('SERVICE_READ') ? (
              <EmptyState
                icon="lock"
                title="Chưa có quyền xem danh mục dịch vụ"
                description="Tài khoản hiện tại chưa được cấp quyền xem danh mục dịch vụ trên tàu."
              />
            ) : (
              <>
                {requestedServiceUnavailable && (
                  <View style={ui.card}>
                    <Text style={ui.sectionTitle}>Dịch vụ không còn khả dụng</Text>
                    <Text style={ui.body}>
                      Dịch vụ bạn chọn hiện không còn trong danh mục hoạt động của chuyến đi này.
                    </Text>
                    <PassengerButton
                      compact
                      variant="secondary"
                      label="Về danh mục dịch vụ"
                      onPress={() => setDismissedServiceParam(requestedServiceId)}
                    />
                  </View>
                )}
                <SearchField placeholder="Tìm dịch vụ trên tàu" value={search} onChangeText={setSearch} />
                {!!categories.length && (
                  <FilterChips
                    items={[{ key: '', label: 'Tất cả danh mục' }, ...categories.map(([key, label]) => ({ key, label }))]}
                    selected={category}
                    onSelect={setCategory}
                  />
                )}
                <ErrorNotice error={onboardError(services.error)} retry={() => { void services.refetch(); }} />
                {services.fetchStatus === 'paused' && (
                  <Text style={ui.body}>Đang chờ kết nối để tải danh mục dịch vụ.</Text>
                )}
                {services.isLoading && <CatalogueSkeleton />}
                {selection.status === 'ready'
                  && !selection.routeMismatch
                  && services.isSuccess
                  && !services.isPending
                  && !services.error
                  && !active.length && (
                  <EmptyState
                    title={search || category ? 'Không tìm thấy dịch vụ phù hợp' : 'Chưa có dịch vụ khả dụng'}
                    description={
                      search || category
                        ? 'Thử xóa từ khóa tìm kiếm hoặc chuyển sang tất cả danh mục.'
                        : 'Hiện chưa có dịch vụ nào mở cho chuyến đi của bạn.'
                    }
                    action={search || category ? 'Đặt lại bộ lọc' : undefined}
                    onPress={
                      search || category
                        ? () => {
                            setSearch('');
                            setCategory('');
                          }
                        : undefined
                    }
                  />
                )}
              {active.map(service => {
                const media = resolveServiceMedia({
                  id: service.id,
                  code: service.code,
                  categoryName: service.categoryName,
                  type: service.type,
                  name: service.name,
                });
                const locationHint = service.placements?.[0]
                  ? `${service.placements[0].deckName}${service.placements[0].areaName ? ` · ${service.placements[0].areaName}` : ''}`
                  : undefined;
                return (
                  <PassengerImageCard
                    key={service.id}
                    variant="catalog"
                    media={media}
                    recyclingKey={`service-card-${service.id}`}
                    title={service.name}
                    subtitle={locationHint}
                    badge={{
                      label: service.categoryName ?? 'Dịch vụ trên tàu',
                      backgroundColor: brand.midnight,
                      textColor: brand.pearl,
                    }}
                    secondaryBadge={
                      service.requiresSchedule
                        ? { label: 'Chọn khung giờ', backgroundColor: brand.pearl, textColor: brand.navy }
                        : undefined
                    }
                    onPress={() => { if (!detailId && !operation) setDetailId(service.id); }}>
                    {!!service.description && (
                      <Text style={ui.body} numberOfLines={2}>
                        {service.description}
                      </Text>
                    )}
                    <View style={styles.cardFooter}>
                      <Text style={styles.priceValue}>
                        {priceLabel(service.price, service.currency)}
                        {service.unitCode ? ` / ${service.unitCode}` : ''}
                      </Text>
                      <Text style={styles.cardActionHint}>Xem chi tiết ›</Text>
                    </View>
                  </PassengerImageCard>
                );
              })}
              </>
            )
          ) : !requestPermissions.some(context.can) ? (
            <Text style={ui.body}>Tài khoản chưa có quyền xem yêu cầu dịch vụ.</Text>
          ) : (
            <>
              <FilterChips
                items={[
                  { key: 'all', label: 'Tất cả' },
                  { key: 'active', label: 'Đang xử lý' },
                  { key: 'completed', label: 'Đã hoàn tất' },
                ]}
                selected={requestFilter}
                onSelect={setRequestFilter}
              />
              <ErrorNotice error={requests.error} retry={() => { void requests.refetch(); }} />
              {requests.fetchStatus === 'paused' && (
                <Text style={ui.body}>Đang chờ kết nối để cập nhật yêu cầu của bạn.</Text>
              )}
              {requests.isLoading && <Loading />}
              {selection.status === 'ready'
                && !selection.routeMismatch
                && !selection.source.isPending
                && !selection.source.error
                && !!selection.bookingId
                && requests.isSuccess
                && !requests.isPending
                && !requests.error
                && !visibleRequests.length && (
                <EmptyState
                  title={own.length > 0 && requestFilter !== 'all' ? 'Không có yêu cầu trong mục lọc này' : 'Chưa có yêu cầu dịch vụ'}
                  description={
                    own.length > 0 && requestFilter !== 'all'
                      ? 'Bạn có thể chuyển sang "Tất cả" để xem toàn bộ yêu cầu đã gửi.'
                      : 'Khi bạn gửi yêu cầu dịch vụ cho chuyến đi này, trạng thái xử lý sẽ hiển thị tại đây.'
                  }
                  action={own.length > 0 && requestFilter !== 'all' ? 'Xem tất cả yêu cầu' : undefined}
                  onPress={own.length > 0 && requestFilter !== 'all' ? () => setRequestFilter('all') : undefined}
                />
              )}
              {visibleRequests.map(request => {
                const tone = requestStatusTone(request.status);
                const serviceName = serviceRows?.find(s => s.id === request.serviceId)?.name ?? 'Yêu cầu dịch vụ';
                const canEdit =
                  context.can('SERVICE_REQUEST_CREATE') &&
                  request.usageMode !== 'ONBOARD' &&
                  serviceRequestActions(request.status).includes('edit') &&
                  !!serviceRows?.some(s => s.id === request.serviceId && s.status === 'ACTIVE');
                const canCancel =
                  context.can('SERVICE_REQUEST_CREATE') &&
                  serviceRequestActions(request.status).includes('cancel');
                const actionDisabled = !selection.ready || !operationLoaded || !!pendingOperation || requests.isFetching || !!requests.error;

                return (
                  <View key={request.id} style={styles.requestCard}>
                    <View style={styles.requestHeader}>
                      <View style={[styles.statusPill, { backgroundColor: tone.background }]}>
                        <Text style={[styles.statusText, { color: tone.foreground }]}>
                          {serviceRequestStatusLabel(request.status)}
                        </Text>
                      </View>
                      <Text style={styles.requestTitle}>{serviceName}</Text>
                    </View>
                    <Text style={ui.caption}>
                      Số lượng: {request.quantity} · {formatDeviceDateTime(request.requestTime, deviceTz)}
                    </Text>
                    {!!request.completedAt && (
                      <Text style={ui.caption}>Hoàn tất: {formatDeviceDateTime(request.completedAt, deviceTz)}</Text>
                    )}
                    {!!request.note && (
                      <Text style={ui.body} numberOfLines={2}>
                        Ghi chú: {request.note}
                      </Text>
                    )}
                    <View style={[styles.requestActions, stackActions && styles.requestActionsStacked]}>
                      <View style={stackActions ? undefined : styles.actionSlot}>
                        <PassengerButton
                          compact
                          label="Chi tiết"
                          variant="text"
                          onPress={() => { if (!inspectRequest && !operation) setInspectRequest(request); }}
                        />
                      </View>
                      {canEdit && (
                        <View style={stackActions ? undefined : styles.actionSlot}>
                          <PassengerButton
                            compact
                            label="Sửa"
                            variant="secondary"
                            disabled={actionDisabled}
                            onPress={() => open({ kind: 'edit', request })}
                          />
                        </View>
                      )}
                      {canCancel && (
                        <View style={stackActions ? undefined : styles.actionSlot}>
                          <PassengerButton
                            compact
                            label="Hủy"
                            variant="danger"
                            disabled={actionDisabled}
                            onPress={() => open({ kind: 'cancel', request })}
                          />
                        </View>
                      )}
                    </View>
                  </View>
                );
              })}
            </>
          )}

          {!!activeDetailId && (
            <ServiceDetail
              key={activeDetailId}
              bookingId={selection.bookingId}
              serviceId={activeDetailId}
              cruiseId={selection.cruiseId}
              personId={selection.bookingPassengerId}
              entitlements={entitlements.data ?? []}
              beforeDeparture={beforeDeparture}
              canRequest={
                canCreate &&
                context.can('SERVICE_REQUEST_CREATE') &&
                operationLoaded &&
                (!pendingOperation || (pendingOperation.serviceId === activeDetailId && pendingOperation.bookingPassengerId === selection.bookingPassengerId))
              }
              onClose={() => {
                if (requestedServiceId) setDismissedServiceParam(requestedServiceId);
                setDetailId('');
              }}
              onRequest={service => {
                if (requestedServiceId) setDismissedServiceParam(requestedServiceId);
                setDetailId('');
                open({ kind: 'create', service });
              }}
            />
          )}

          <PassengerSheet
            expanded
            visible={!!inspectRequest}
            contentKey={inspectRequest?.id}
            title="Chi tiết yêu cầu"
            onClose={() => setInspectRequest(null)}>
            {inspectRequest && (
              <View style={styles.detailStack}>
                <Text style={ui.sectionTitle}>{inspectServiceName}</Text>
                <View style={styles.detailBox}>
                  <Text style={ui.body}>Trạng thái: {serviceRequestStatusLabel(inspectRequest.status)}</Text>
                  <Text style={ui.body}>Số lượng yêu cầu: {inspectRequest.quantity}</Text>
                  <Text style={ui.body}>
                    Đã phục vụ: {inspectRequest.fulfilledQuantity ?? 'Chưa ghi nhận'} {inspectRequest.fulfillmentUnitCode ?? ''}
                  </Text>
                  <Text style={ui.body}>Thời gian gửi: {formatDeviceDateTime(inspectRequest.requestTime, deviceTz)}</Text>
                  {!!inspectRequest.completedAt && (
                    <Text style={ui.body}>Thời gian hoàn tất: {formatDeviceDateTime(inspectRequest.completedAt, deviceTz)}</Text>
                  )}
                  {inspectRequest.usageMode && inspectRequest.usageMode !== 'LEGACY' && (
                    <Text style={ui.body}>
                      Hình thức: {inspectRequest.usageMode === 'PRE_CRUISE' ? 'Trước chuyến' : 'Trên tàu'}
                    </Text>
                  )}
                  {inspectRequest.fareBenefitSnapshotId && (
                    <Text style={ui.body}>Đã liên kết quyền lợi gói du thuyền.</Text>
                  )}
                  {!!inspectRequest.usagePolicySnapshot && (
                    <Text style={ui.caption}>
                      Định mức:{' '}
                      {inspectRequest.usagePolicySnapshot === 'UNLIMITED'
                        ? 'Không giới hạn'
                        : inspectRequest.usagePolicySnapshot === 'PER_DAY'
                          ? 'Mỗi ngày'
                          : 'Mỗi chuyến'}
                      {inspectRequest.usageLimitSnapshot == null ? '' : ` · ${inspectRequest.usageLimitSnapshot}`}
                    </Text>
                  )}
                  {inspectRequest.unitPriceSnapshot != null && (
                    <Text style={ui.caption}>
                      Giá tham chiếu lúc gửi: {priceLabel(inspectRequest.unitPriceSnapshot, inspectRequest.currencySnapshot ?? null)}
                    </Text>
                  )}
                </View>
                {!!inspectRequest.note && (
                  <View style={styles.detailBox}>
                    <Text style={ui.caption}>Ghi chú của bạn</Text>
                    <Text style={ui.body}>{inspectRequest.note}</Text>
                  </View>
                )}
              </View>
            )}
            <PassengerButton label="Đóng" onPress={() => setInspectRequest(null)} />
          </PassengerSheet>

          <ConfirmAction
            visible={!!operation}
            dirty={
              !!operation &&
              operation.kind !== 'cancel' &&
              (quantity !== (operation.kind === 'create' ? '1' : String(operation.request.quantity)) ||
                note !== (operation.kind === 'create' ? '' : operation.request.note ?? '') ||
                !!slotId)
            }
            title={
              operation?.kind === 'create'
                ? 'Xác nhận gửi yêu cầu'
                : operation?.kind === 'edit'
                  ? 'Lưu thay đổi yêu cầu'
                  : 'Xác nhận hủy yêu cầu'
            }
            description={
              operation?.kind === 'cancel'
                ? 'Bạn muốn hủy yêu cầu dịch vụ này?'
                : 'Yêu cầu cần được nhân viên xác nhận. Chưa thu tiền ở bước này.'
            }
            onClose={() => { if (!submitLock.current) setOperation(null); }}
            onConfirm={submit}
            pending={action.isPending}
            disabled={!operationLoaded || !selection.ready}
            error={onboardError(action.error)}>
            {operation?.kind === 'create' && (
              <View style={ui.card}>
                <Text style={ui.sectionTitle}>{operation.service.name}</Text>
                <Text style={ui.body}>
                  {selectedPerson?.fullName}
                  {selectedPerson?.cabinNumber ? ` · Phòng ${selectedPerson.cabinNumber}` : ''}
                </Text>
                <Text style={ui.caption}>Đơn giá: {priceLabel(operation.service.price, operation.service.currency)}</Text>
              </View>
            )}
            {operation?.kind === 'create' && (
              <EntitlementSummary rows={matchingEntitlements(entitlements.data ?? [], selection.bookingPassengerId, 'SERVICE', operation.service.id)} />
            )}
            {!!operation && operation.kind !== 'create' && (
              <Text style={ui.sectionTitle}>{serviceRows?.find(s => s.id === operation.request.serviceId)?.name ?? 'Yêu cầu dịch vụ'}</Text>
            )}
            {operation?.kind === 'create' && (
              <>
                {slots.isPending && <Loading text="Đang tải lịch phục vụ…" />}
                <ErrorNotice error={slots.error} retry={() => { void slots.refetch(); }} />
                <Choice
                  label="Lịch phục vụ của chuyến (giờ theo thiết bị)"
                  value={slotId}
                  items={[
                    ...(!operation.service.requiresSchedule && operation.service.preCruiseUsagePolicy !== 'PER_DAY'
                      ? [{ id: '', label: 'Không chọn khung giờ' }]
                      : []),
                    ...(matchingSlots ?? [])
                      .filter(slot => slot.remainingCapacity >= Number(quantity) && Date.parse(slot.endsAt) > now && slot.status === 'OPEN')
                      .map(slot => ({ id: slot.id, label: scheduleText(slot, deviceTz) })),
                  ]}
                  onChange={setSlotId}
                  disabled={!!pendingOperation?.payload || action.isPending || slots.isFetching || Boolean(slots.error)}
                />
              </>
            )}
            {operation?.kind !== 'cancel' && (
              <>
                <Input
                  label="Số lượng"
                  value={quantity}
                  onChange={setQuantity}
                  numeric
                  maxLength={10}
                  disabled={action.isPending || !!pendingOperation?.payload}
                  error={quantityError(quantity)}
                />
                <Input label="Ghi chú nếu có" value={note} onChange={setNote} multiline maxLength={500} disabled={action.isPending} />
              </>
            )}
            <ErrorNotice error={onboardError(validation)} />
          </ConfirmAction>
        </>
      )}
    </LivePage>
  );
}

const styles = StyleSheet.create({
  shortcutRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  shortcutColumn: {
    flexDirection: 'column',
  },
  shortcutPill: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: controls.radius,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
  },
  shortcutText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: brand.navy,
  },
  pressed: { opacity: 0.8 },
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
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    paddingHorizontal: 8,
  },
  segmentSelected: { backgroundColor: brand.navy },
  segmentText: { fontSize: 14, fontWeight: '600', color: lightTheme.textSecondary },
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
  requestCard: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  requestHeader: {
    gap: 6,
    alignItems: 'flex-start',
  },
  requestTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    color: brand.navy,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  requestActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: lightTheme.divider,
  },
  requestActionsStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  actionSlot: {
    flex: 1,
  },
  detailStack: { gap: spacing.md },
  detailBox: {
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: 6,
  },
});
