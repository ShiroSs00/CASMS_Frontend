import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImage } from '@/components/passenger/PassengerImage';
import { Disclosure, PassengerSheet, ui } from '@/components/passenger/PassengerUI';
import { spacing } from '@/constants/ocevie';
import { resolveServiceMedia } from '@/constants/passenger-media';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { EntitlementSummary } from '@/features/passenger-actions/EntitlementSummary';
import { money } from '@/features/passenger-actions/passenger-model';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePosNavigation } from '@/hooks/use-pos-navigation';
import { usePosRefresh } from '@/hooks/use-pos-refresh';
import { ApiError } from '@/lib/api';

import { usePos, usePosRequests } from './PosLayout';
import { PosProductMenuPanel } from './PosProductMenuPanel';
import { PosServiceDetail } from './PosServiceDetail';
import { derivePosSessionHealth, PosSessionStatus } from './PosSessionStatus';
import { passengerReference } from './pos-access';
import { readRequestEntitlement, type PosContext, type PosRequest, type RequestAction } from './pos-api';
import { posColumns, posUseNavigationRail } from './pos-layout-metrics';
import { fulfillmentInput, requestActions as actions, verifyRequestOutcome } from './pos-lifecycle';
import { samePosScope, usePosScopeGuard } from './pos-scope';
import { posTheme, type PosStatusTone } from './pos-theme';
import {
  Field,
  Notice,
  PosEmptyState,
  PosHeader,
  PosPage,
  PosSearchField,
  PosStatusBadge,
  QueryState,
  posError,
  usePosConfirmation,
} from './pos-ui';

const requestLabels: Record<RequestAction, string> = {
  assign: 'Nhận phân công',
  accept: 'Tiếp nhận yêu cầu',
  reject: 'Từ chối',
  start: 'Bắt đầu phục vụ',
  complete: 'Hoàn tất phục vụ',
  cancel: 'Hủy yêu cầu',
};

const requestStatusMeta: Record<PosRequest['status'], { label: string; tone: PosStatusTone }> = {
  REQUESTED: { label: 'Chờ tiếp nhận', tone: 'waiting' },
  ACCEPTED: { label: 'Đã tiếp nhận', tone: 'active' },
  IN_PROGRESS: { label: 'Đang phục vụ', tone: 'active' },
  COMPLETED: { label: 'Hoàn tất', tone: 'completed' },
  REJECTED: { label: 'Đã từ chối', tone: 'error' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

const requestFilterTabs = [
  { id: 'open', label: 'Cần xử lý' },
  { id: 'mine', label: 'Được giao cho tôi' },
  { id: 'COMPLETED', label: 'Đã hoàn tất' },
  { id: 'closed', label: 'Từ chối / hủy' },
  { id: 'all', label: 'Tất cả' },
] as const;

const openStates: readonly PosRequest['status'][] = ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS'];
const closedStates: readonly PosRequest['status'][] = ['REJECTED', 'CANCELLED'];

function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase()
    .trim();
}

function isOutsideUsageWindow(
  usageStartsAt?: string | null,
  usageEndsAt?: string | null,
): boolean {
  const nowMs = Date.now();
  const startsAt = usageStartsAt ? Date.parse(usageStartsAt) : NaN;
  const endsAt = usageEndsAt ? Date.parse(usageEndsAt) : NaN;
  return (
    (Number.isFinite(startsAt) && startsAt > nowMs) ||
    (Number.isFinite(endsAt) && endsAt <= nowMs)
  );
}

export function PosServices() {
  const pos = usePos();
  const nav = usePosNavigation(pos.scopeKey);
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'sale'>('all');
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);

  const canReadServices = pos.capabilities.canReadServices;
  const canReadMenu = pos.capabilities.canReadMenu;
  const [catalogueTab, setCatalogueTab] = useState<'services' | 'menu'>(
    canReadServices ? 'services' : 'menu',
  );
  const activeTab =
    catalogueTab === 'menu' && canReadMenu
      ? 'menu'
      : canReadServices
        ? 'services'
        : 'menu';

  const query = useQuery({
    queryKey: [...pos.key, 'services'],
    queryFn: ({ signal }) => pos.client.services(signal),
    enabled: canReadServices,
    retry: false,
  });

  const menuQuery = useQuery({
    queryKey: [...pos.key, 'menu-items'],
    queryFn: ({ signal }) => pos.client.menuItems(signal),
    enabled: canReadMenu,
    retry: false,
  });

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    const tasks: Promise<unknown>[] = [pos.refreshSession()];
    if (canReadServices) tasks.push(query.refetch());
    if (canReadMenu) tasks.push(menuQuery.refetch());
    await Promise.allSettled(tasks);
  });

  const health = derivePosSessionHealth({
    verified: pos.verified,
    isFetching: pos.isVerifying,
    sessionError: pos.sessionError,
    expiresAt: pos.expiresAt,
  });

  const readable = useMemo(
    () =>
      new Map(
        pos.scope.services
          .filter(service => service.permissions.includes('SERVICE_READ'))
          .map(service => [service.serviceId, service]),
      ),
    [pos.scope.services],
  );

  const canFilterSale = useMemo(
    () => [...readable.values()].some(service => service.permissions.includes('SERVICE_SALE')),
    [readable],
  );

  const rows = useMemo(() => {
    if (query.error instanceof ApiError && query.error.status === 403) return [];
    const q = normalizeSearch(search);
    return (query.data ?? []).filter(item => {
      const scoped = readable.get(item.serviceId);
      if (!scoped) return false;
      if (filter === 'sale' && canFilterSale && !scoped.permissions.includes('SERVICE_SALE')) return false;
      if (!q) return true;
      return normalizeSearch(`${item.name} ${item.code}`).includes(q);
    });
  }, [canFilterSale, filter, query.data, query.error, readable, search]);

  const selectedService = selectedServiceId ? (readable.get(selectedServiceId) ?? null) : null;

  const horizontalInset = insets.left + insets.right;
  const sidebarWidth = posUseNavigationRail(width, fontScale, horizontalInset) ? posTheme.metrics.railWidth : 0;
  const twoCol = posColumns(width, fontScale, { horizontalInset, sidebarWidth }) === 2;

  if (!canReadServices && !canReadMenu) {
    return (
      <PosPage title="Dịch vụ & thực đơn" wide>
        <PosEmptyState
          icon="lock"
          title="Chưa có quyền xem danh mục phục vụ"
          description="Điểm phục vụ hoặc tài khoản hiện tại chưa được cấp quyền xem dịch vụ hoặc thực đơn sản phẩm."
        />
      </PosPage>
    );
  }

  return (
    <PosPage title="Dịch vụ & thực đơn" wide refresh={onRefresh} refreshing={refreshing}>
      <PosHeader
        eyebrow={activeTab === 'menu' ? 'THỰC ĐƠN SẢN PHẨM' : 'DANH MỤC DỊCH VỤ'}
        title={pos.scope.terminal.name}
        subtitle={
          activeTab === 'menu'
            ? 'Thực đơn đã phê duyệt tại điểm phục vụ hiện tại'
            : `${readable.size} dịch vụ thuộc điểm phục vụ hiện tại`
        }
        right={<PosSessionStatus health={health} compact onDark />}
      />

      {!!pos.sessionError && (
        <Notice tone="error" retry={onRefresh}>
          {posError(pos.sessionError)}
        </Notice>
      )}

      {canReadServices && canReadMenu && (
        <View style={styles.chipRow}>
          {(
            [
              ['services', 'Danh mục dịch vụ'],
              ['menu', 'Thực đơn sản phẩm'],
            ] as const
          ).map(([id, label]) => {
            const active = activeTab === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setCatalogueTab(id)}
                style={[styles.chip, active && styles.chipActive]}>
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      <PosSearchField
        label={activeTab === 'menu' ? 'Tìm sản phẩm' : 'Tìm dịch vụ'}
        value={search}
        onChangeText={setSearch}
        placeholder={activeTab === 'menu' ? 'Tên sản phẩm, mã món hoặc mã thực đơn…' : 'Tên dịch vụ hoặc mã dịch vụ…'}
      />

      {activeTab === 'menu' ? (
        <PosProductMenuPanel
          query={menuQuery}
          terminalId={pos.scope.terminal.terminalId}
          areaId={pos.scope.terminal.areaId}
          search={search}
          canSellProducts={pos.capabilities.canSellProducts}
          verified={pos.verified}
          twoCol={twoCol}
          onStartProductSale={selectionId => {
            nav.navigate({ pathname: '/staff-pos/usage', params: { saleKind: 'PRODUCT', selectionId } });
          }}
        />
      ) : (
        <>
          {canFilterSale && (
            <View style={styles.chipRow}>
              {(
                [
                  ['all', 'Tất cả dịch vụ'],
                  ['sale', 'Có thể ghi nhận mới'],
                ] as const
              ).map(([id, label]) => {
                const active = filter === id;
                return (
                  <Pressable
                    key={id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setFilter(id)}
                    style={[styles.chip, active && styles.chipActive]}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <QueryState query={query} />

          {!query.isPending && !query.error && rows.length === 0 && (
            <PosEmptyState
              icon="room_service"
              title="Không có dịch vụ phù hợp"
              description={search ? 'Thử thay đổi từ khóa tìm kiếm hoặc bỏ bộ lọc hiện tại.' : 'Điểm phục vụ này chưa có dịch vụ hoạt động.'}
            />
          )}

          {rows.length > 0 && (
            <View style={[styles.serviceGrid, twoCol && styles.serviceGridTwoCol]}>
              {rows.map(item => {
                const scoped = readable.get(item.serviceId);
                const canSell = !!scoped?.permissions.includes('SERVICE_SALE');
                const media = resolveServiceMedia({
                  id: item.serviceId,
                  code: item.code,
                  name: item.name,
                });

                return (
                  <Pressable
                    key={item.serviceId}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name}. ${item.unitPrice !== null && item.currency ? money(item.unitPrice, item.currency) : 'Chưa có giá'}`}
                    onPress={() => setSelectedServiceId(item.serviceId)}
                    android_ripple={{ color: posTheme.brand.tealSoft }}
                    style={({ pressed }) => [
                      styles.serviceCard,
                      twoCol && styles.serviceCardHalf,
                      pressed && styles.cardPressed,
                    ]}>
                    <View style={styles.serviceThumb}>
                      <PassengerImage
                        media={media}
                        aspectRatio={1}
                        recyclingKey={`pos-svc-${item.serviceId}`}
                        accessibilityLabel={media.alt}
                      />
                    </View>
                    <View style={styles.serviceBody}>
                      <Text style={styles.serviceCode} numberOfLines={1}>{item.code}</Text>
                      <Text style={styles.serviceName} numberOfLines={2}>{item.name}</Text>
                      <Text style={styles.servicePrice}>
                        {item.unitPrice !== null && item.currency
                          ? money(item.unitPrice, item.currency)
                          : 'Theo yêu cầu'}
                      </Text>
                      <PosStatusBadge
                        label={canSell ? 'Ghi nhận mới' : 'Phục vụ yêu cầu'}
                        tone={canSell ? 'completed' : 'neutral'}
                      />
                    </View>
                    <MaterialIcon name="chevron_right" size={20} color={posTheme.text.muted} />
                  </Pressable>
                );
              })}
            </View>
          )}

          <PosServiceDetail
            service={selectedService}
            canSell={!!selectedService?.permissions.includes('SERVICE_SALE')}
            verified={pos.verified}
            onClose={() => setSelectedServiceId(null)}
            onStartSale={serviceId => {
              nav.navigate({ pathname: '/staff-pos/usage', params: { serviceId } });
            }}
          />
        </>
      )}
    </PosPage>
  );
}

export function PosRequests() {
  const pos = usePos();
  const cache = useQueryClient();
  const deviceTz = useDeviceTimeZone();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<string>('open');
  const [detailRowId, setDetailRowId] = useState<string | null>(null);
  const fulfilled = useRef('');
  const assertScope = usePosScopeGuard();

  const services = useMemo(
    () =>
      new Map<string, PosContext['services'][number]>(
        pos.scope.services
          .filter(service => service.permissions.includes('SERVICE_REQUEST_READ'))
          .map(service => [service.serviceId, service]),
      ),
    [pos.scope.services],
  );

  const query = usePosRequests(pos, true);

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    const tasks: Promise<unknown>[] = [
      pos.refreshSession(),
      query.refetch(),
      cache.invalidateQueries({ queryKey: [...pos.key, 'entitlement'] }),
    ];
    await Promise.allSettled(tasks);
  });

  const confirm = usePosConfirmation(
    () => {
      void pos.refreshSession();
      void query.refetch();
      void cache.invalidateQueries({ queryKey: [...pos.key, 'entitlement'] });
    },
    pos.verified && !query.error && !query.isFetching,
  );

  async function send(row: PosRequest, action: RequestAction) {
    assertScope();
    const freshContext = await pos.client.context();
    assertScope();
    if (!samePosScope(freshContext, pos.scope)) {
      throw new ApiError('Ngữ cảnh POS đã thay đổi.', 409, 'POS_REVERIFY');
    }
    cache.setQueryData([...pos.key, 'context'], freshContext);

    const freshRows = await pos.client.requests();
    assertScope();
    cache.setQueryData([...pos.key, 'requests'], freshRows);

    const current = freshRows.find(item => item.id === row.id);
    const service = freshContext.services.find(item => item.serviceId === row.serviceId);
    if (
      !current ||
      current.serviceId !== row.serviceId ||
      current.bookingPassengerId !== row.bookingPassengerId ||
      current.scheduleId !== row.scheduleId ||
      current.quantity !== row.quantity ||
      current.fareBenefitSnapshotId !== row.fareBenefitSnapshotId ||
      current.fulfillmentUnitCode !== row.fulfillmentUnitCode ||
      current.status !== row.status ||
      current.assignedUserId !== row.assignedUserId ||
      !service?.permissions.includes('SERVICE_REQUEST_READ') ||
      !actions(current, pos.owner, service.permissions).includes(action)
    ) {
      throw new ApiError('Yêu cầu hoặc phân công đã thay đổi. Kiểm tra lại danh sách.', 409, 'POS_REVERIFY');
    }

    if (action === 'complete' && current.fareBenefitSnapshotId) {
      const canVerifyEntitlement = ['SERVICE_REQUEST_READ', 'SERVICE_REQUEST_CREATE', 'SERVICE_REQUEST_EXECUTE'].some(
        permission => pos.employeePermissions.includes(permission),
      );
      if (!canVerifyEntitlement || !current.bookingPassengerId) {
        throw new ApiError(
          'Tài khoản chưa đủ quyền hoặc thiếu hồ sơ hành khách để xác minh quyền lợi trước khi hoàn tất phục vụ.',
          403,
        );
      }
      const entCheck = await readRequestEntitlement(
        pos.owner,
        pos.signedInAt,
        current.id,
        current.bookingPassengerId,
      );
      assertScope();
      if (!entCheck.entitlement) {
        throw new ApiError(
          'Không xác minh được quyền lợi cho yêu cầu này. Không thể hoàn tất theo chế độ không quyền lợi.',
          409,
          'POS_REVERIFY',
        );
      }
      if (entCheck.entitlement.grantId.toLowerCase() !== current.fareBenefitSnapshotId.toLowerCase()) {
        throw new ApiError(
          'Mã quyền lợi trả về không khớp hồ sơ yêu cầu dịch vụ. Liên hệ quản lý để đối soát.',
          502,
          'POS_INVALID_RESPONSE',
        );
      }
      if (entCheck.entitlement.status !== 'ACTIVE') {
        throw new ApiError(
          'Quyền lợi gắn với yêu cầu này không còn ở trạng thái hiệu lực.',
          409,
          'POS_REVERIFY',
        );
      }
      if (!['INCLUDED', 'UNLIMITED_INCLUDED', 'LIMITED_INCLUDED'].includes(entCheck.entitlement.inclusion)) {
        throw new ApiError(
          'Loại quyền lợi không hỗ trợ hoàn tất theo gói đã mua.',
          409,
          'POS_REVERIFY',
        );
      }
      if (isOutsideUsageWindow(entCheck.entitlement.usageStartsAt, entCheck.entitlement.usageEndsAt)) {
        throw new ApiError(
          'Thời điểm hiện tại nằm ngoài thời hạn áp dụng của quyền lợi.',
          409,
          'BENEFIT_USAGE_WINDOW_INVALID',
        );
      }
      const fulfillmentBlocker = entCheck.entitlement.blockers.find(b =>
        ['ENTITLEMENT_EXHAUSTED', 'BENEFIT_USAGE_WINDOW_INVALID', 'ENTITLEMENT_NOT_ACTIVE', 'BENEFIT_USAGE_UNIT_UNSUPPORTED'].includes(b.code),
      );
      if (fulfillmentBlocker) {
        throw new ApiError(fulfillmentBlocker.message || 'Quyền lợi đang bị chặn hoàn tất phục vụ.', 409, fulfillmentBlocker.code);
      }
      if (
        entCheck.entitlement.inclusion === 'LIMITED_INCLUDED'
        && entCheck.entitlement.remainingQuantity !== null
        && entCheck.entitlement.remainingQuantity < current.quantity
      ) {
        throw new ApiError(
          'Định mức quyền lợi còn lại không đủ để hoàn tất số lượng của yêu cầu này.',
          409,
          'ENTITLEMENT_EXHAUSTED',
        );
      }
      if (!entCheck.entitlement.serviceUnitCode?.trim() || !current.fulfillmentUnitCode?.trim()
        || entCheck.entitlement.serviceUnitCode !== current.fulfillmentUnitCode) {
        throw new ApiError(
          'Đơn vị phục vụ không khớp với quyền lợi đã duyệt. Liên hệ quản lý để kiểm tra.',
          409,
          'POS_FULFILLMENT_REQUIRED',
        );
      }
    }

    const result = await pos.client.requestAction(
      row.id,
      action,
      action === 'complete' ? fulfillmentInput(current, fulfilled.current) : undefined,
    );
    verifyRequestOutcome(current, result, action, pos.owner);
    await cache.invalidateQueries({ queryKey: pos.key });
    return result;
  }

  function triggerAction(row: PosRequest, service: PosContext['services'][number], action: RequestAction) {
    fulfilled.current = '';
    confirm.open({
      title: requestLabels[action],
      description: `${service.name} · Số lượng ${row.quantity}. ${
        action === 'complete'
          ? 'Xác nhận đã phục vụ đầy đủ dịch vụ. Hệ thống ghi nhận mức sử dụng và quyền lợi theo yêu cầu hiện có, không thu phí hay tạo giao dịch bán mới.'
          : 'Hệ thống sẽ xác minh lại trạng thái và phân công trước khi cập nhật.'
      }`,
      content:
        action === 'complete' && row.fareBenefitSnapshotId
          ? (pending, clearFailure) => (
              <FulfillmentField
                key={row.id}
                unit={row.fulfillmentUnitCode}
                quantity={row.quantity}
                disabled={pending}
                onChange={value => {
                  fulfilled.current = value;
                  clearFailure();
                }}
              />
            )
          : undefined,
      run: () => send(row, action),
    });
  }

  const health = derivePosSessionHealth({
    verified: pos.verified,
    isFetching: pos.isVerifying,
    sessionError: pos.sessionError,
    expiresAt: pos.expiresAt,
  });

  const rows = useMemo(() => {
    if (query.error instanceof ApiError && query.error.status === 403) return [];
    const q = normalizeSearch(search);
    return (query.data ?? []).flatMap(row => {
      const service = services.get(row.serviceId);
      if (!service) return [];
      if (filter === 'open' && !openStates.includes(row.status)) return [];
      if (filter === 'mine' && row.assignedUserId !== pos.owner) return [];
      if (filter === 'closed' && !closedStates.includes(row.status)) return [];
      if (filter === 'COMPLETED' && row.status !== 'COMPLETED') return [];
      if (q && !normalizeSearch(`${service.name} ${service.code} ${row.note ?? ''}`).includes(q)) return [];
      return [{ row, service }];
    });
  }, [filter, pos.owner, query.data, query.error, search, services]);

  const detailEntry = useMemo(() => {
    if (!detailRowId || !query.data) return null;
    const found = query.data.find(item => item.id === detailRowId);
    if (!found) return null;
    const service = services.get(found.serviceId);
    if (!service) return null;
    return { row: found, service };
  }, [detailRowId, query.data, services]);

  if (!services.size) {
    return (
      <PosPage title="Yêu cầu phục vụ" wide>
        <PosEmptyState
          icon="lock"
          title="Chưa có quyền xem yêu cầu phục vụ"
          description="Điểm phục vụ hoặc tài khoản hiện tại chưa được cấp quyền theo dõi yêu cầu dịch vụ."
        />
      </PosPage>
    );
  }

  return (
    <PosPage title="Yêu cầu phục vụ" wide refresh={onRefresh} refreshing={refreshing}>
      <PosHeader
        eyebrow="HÀNG ĐỢI PHỤC VỤ"
        title="Yêu cầu phục vụ"
        subtitle={`${pos.scope.terminal.name} · ${pos.username}`}
        right={<PosSessionStatus health={health} compact onDark />}
      />

      {!!pos.sessionError && (
        <Notice tone="error" retry={onRefresh}>
          {posError(pos.sessionError)}
        </Notice>
      )}

      <PosSearchField
        label="Tìm yêu cầu"
        value={search}
        onChangeText={setSearch}
        placeholder="Tên dịch vụ hoặc nội dung ghi chú…"
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {requestFilterTabs.map(tab => {
          const active = filter === tab.id;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setFilter(tab.id)}
              style={[styles.chip, active && styles.chipActive]}>
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <QueryState query={query} />

      {!query.isPending && !query.error && rows.length === 0 && (
        <PosEmptyState
          icon="check_circle"
          title="Không có yêu cầu phù hợp"
          description="Thử chuyển bộ lọc hoặc kéo xuống để tải lại danh sách yêu cầu mới nhất."
        />
      )}

      <View style={styles.requestList}>
        {rows.map(({ row, service }) => {
          const meta = requestStatusMeta[row.status];
          const availableActions = actions(row, pos.owner, service.permissions);
          const isMine = row.assignedUserId === pos.owner;

          return (
            <View key={row.id} style={styles.requestCard}>
              <View style={styles.requestTop}>
                <View style={styles.requestTitleCol}>
                  <Text style={styles.requestTitle}>{service.name}</Text>
                  <Text style={styles.requestMeta}>
                    Số lượng: {row.quantity} · {formatDeviceDateTime(row.requestTime, deviceTz)}
                  </Text>
                </View>
                <PosStatusBadge label={meta.label} tone={meta.tone} />
              </View>

              <View style={styles.requestSubRow}>
                <Text style={styles.requestSub}>
                  {isMine ? 'Giao cho bạn' : row.assignedUserId ? 'Đã phân công' : 'Chưa phân công'}
                </Text>
                <Text style={styles.requestSub}>·</Text>
                <Text style={styles.requestSub} numberOfLines={1}>
                  {row.bookingPassengerId ? passengerReference(row.bookingPassengerId) : 'Chưa liên kết hồ sơ'}
                </Text>
              </View>

              {!!row.note && (
                <Text style={styles.requestNote} numberOfLines={2}>
                  {row.note}
                </Text>
              )}

              <View style={styles.requestActionRow}>
                {availableActions.map(action => (
                  <PassengerButton
                    key={action}
                    compact
                    label={requestLabels[action]}
                    variant={
                      action === 'complete' || action === 'accept' || action === 'start'
                        ? 'filled'
                        : action === 'cancel' || action === 'reject'
                          ? 'text'
                          : 'secondary'
                    }
                    disabled={!pos.verified || query.isFetching || !!query.error || confirm.pending}
                    onPress={() => triggerAction(row, service, action)}
                  />
                ))}
                <PassengerButton
                  compact
                  label="Chi tiết"
                  variant="text"
                  onPress={() => setDetailRowId(row.id)}
                />
              </View>
            </View>
          );
        })}
      </View>

      <PassengerSheet
        expanded
        visible={detailEntry !== null}
        contentKey={detailEntry?.row.id}
        title={detailEntry ? detailEntry.service.name : 'Chi tiết yêu cầu'}
        onClose={() => setDetailRowId(null)}>
        {detailEntry && (
          <View style={styles.sheetContent}>
            <View style={styles.sheetTopRow}>
              <PosStatusBadge
                label={requestStatusMeta[detailEntry.row.status].label}
                tone={requestStatusMeta[detailEntry.row.status].tone}
              />
              <Text style={styles.requestMeta}>
                Số lượng: {detailEntry.row.quantity}
              </Text>
            </View>

            <View style={styles.infoBox}>
              <Text style={styles.infoLine}>
                Thời gian yêu cầu: {formatDeviceDateTime(detailEntry.row.requestTime, deviceTz)}
              </Text>
              {detailEntry.row.completedAt && (
                <Text style={styles.infoLine}>
                  Hoàn tất lúc: {formatDeviceDateTime(detailEntry.row.completedAt, deviceTz)}
                </Text>
              )}
              <Text style={styles.infoLine}>
                Phân công:{' '}
                {detailEntry.row.assignedUserId === pos.owner
                  ? 'Đã giao cho bạn'
                  : detailEntry.row.assignedUserId
                    ? 'Đã phân công nhân viên khác'
                    : 'Chưa phân công'}
              </Text>
              <Text style={styles.infoLine}>
                Hành khách:{' '}
                {detailEntry.row.bookingPassengerId
                  ? passengerReference(detailEntry.row.bookingPassengerId)
                  : 'Chưa có liên kết hồ sơ'}
              </Text>
              {(detailEntry.row.fulfilledQuantity !== null ||
                detailEntry.row.status === 'COMPLETED' ||
                detailEntry.row.status === 'IN_PROGRESS') && (
                <Text style={styles.infoLine}>
                  Đã phục vụ: {detailEntry.row.fulfilledQuantity ?? 'Chưa có số liệu'}{' '}
                  {detailEntry.row.fulfillmentUnitCode ?? ''}
                </Text>
              )}
              {detailEntry.row.unitPriceSnapshot !== null && (
                <Text style={styles.infoLine}>
                  Giá tham chiếu: {money(detailEntry.row.unitPriceSnapshot, detailEntry.row.currencySnapshot)}
                </Text>
              )}
              {!!detailEntry.row.note && <Text style={styles.infoLine}>Ghi chú: {detailEntry.row.note}</Text>}
            </View>

            {detailEntry.row.usageMode === 'ONBOARD' && (
              <Notice tone="info">
                Yêu cầu được ghi nhận tại quầy. Hoàn tất yêu cầu này không tạo giao dịch bán mới.
              </Notice>
            )}

            {!!detailEntry.row.fareBenefitSnapshotId && !!detailEntry.row.bookingPassengerId && (
              <RequestEntitlement row={detailEntry.row} />
            )}

            <Disclosure title="Thông tin kỹ thuật đối chiếu">
              <Text selectable style={ui.caption}>
                Mã hồ sơ hành khách: {detailEntry.row.bookingPassengerId ?? 'Chưa có liên kết'}
                {detailEntry.row.scheduleId ? `\nMã lịch phục vụ: ${detailEntry.row.scheduleId}` : ''}
              </Text>
            </Disclosure>

            {actions(detailEntry.row, pos.owner, detailEntry.service.permissions).length > 0 && (
              <View style={styles.sheetActions}>
                {actions(detailEntry.row, pos.owner, detailEntry.service.permissions).map(action => (
                  <PassengerButton
                    key={action}
                    label={requestLabels[action]}
                    variant={
                      action === 'complete' || action === 'accept' || action === 'start'
                        ? 'filled'
                        : action === 'cancel' || action === 'reject'
                          ? 'text'
                          : 'secondary'
                    }
                    disabled={!pos.verified || query.isFetching || !!query.error || confirm.pending}
                    onPress={() => {
                      const targetRow = detailEntry.row;
                      const targetService = detailEntry.service;
                      setDetailRowId(null);
                      triggerAction(targetRow, targetService, action);
                    }}
                  />
                ))}
              </View>
            )}

            <PassengerButton label="Đóng" variant="text" onPress={() => setDetailRowId(null)} />
          </View>
        )}
      </PassengerSheet>

      {confirm.ui}
    </PosPage>
  );
}

function FulfillmentField({
  unit,
  quantity,
  disabled,
  onChange,
}: {
  unit: string | null;
  quantity: number;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [value, setValue] = useState('');
  const trimmed = value.trim();
  const error =
    trimmed && (!/^\d+$/.test(trimmed) || Number(trimmed) !== quantity)
      ? `Số lượng đã phục vụ phải bằng ${quantity}.`
      : undefined;
  return (
    <View style={styles.infoBox}>
      <Text style={styles.infoLine}>
        Xác nhận đã phục vụ đủ {quantity} {unit ?? '(chưa có đơn vị)'}.
      </Text>
      <Field
        label={`Số lượng đã phục vụ (${unit ?? 'chưa có đơn vị'})`}
        value={value}
        keyboardType="number-pad"
        editable={!disabled}
        error={error}
        onChangeText={next => {
          setValue(next);
          onChange(next);
        }}
      />
    </View>
  );
}

function RequestEntitlement({ row }: { row: PosRequest }) {
  const pos = usePos();
  const allowed = ['SERVICE_REQUEST_READ', 'SERVICE_REQUEST_CREATE', 'SERVICE_REQUEST_EXECUTE'].some(permission =>
    pos.employeePermissions.includes(permission),
  );
  const query = useQuery({
    queryKey: [...pos.key, 'entitlement', row.id, row.bookingPassengerId],
    queryFn: ({ signal }) => readRequestEntitlement(pos.owner, pos.signedInAt, row.id, row.bookingPassengerId!, signal),
    enabled: allowed && pos.verified,
    retry: false,
  });

  if (!allowed) {
    return (
      <Text style={ui.caption}>
        Quyền lợi và định mức sẽ được hệ thống kiểm tra khi hoàn tất phục vụ.
      </Text>
    );
  }
  return (
    <View style={styles.entitlementWrap}>
      <Text style={styles.boxHeading}>Quyền lợi áp dụng</Text>
      <QueryState query={query} />
      {!query.error && query.data?.entitlement && <EntitlementSummary rows={[query.data.entitlement]} variant="compact" />}
      {!query.error && query.data && !query.data.entitlement && (
        <Notice tone="warning">
          Hệ thống chưa trả thông tin quyền lợi cho yêu cầu này. Hệ thống sẽ kiểm tra trực tiếp khi hoàn tất.
        </Notice>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    backgroundColor: posTheme.surface.card,
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: posTheme.brand.tealSoft,
    borderColor: posTheme.brand.teal,
  },
  chipText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: posTheme.text.secondary },
  chipTextActive: { color: posTheme.brand.tealDark, fontWeight: '700' },
  serviceGrid: { gap: spacing.sm },
  serviceGridTwoCol: { flexDirection: 'row', flexWrap: 'wrap' },
  serviceCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  serviceCardHalf: {
    flexBasis: '48%',
    flexGrow: 1,
  },
  cardPressed: {
    backgroundColor: posTheme.surface.pressed,
    borderColor: posTheme.brand.teal,
  },
  serviceThumb: {
    width: 56,
    height: 56,
    borderRadius: 12,
    overflow: 'hidden',
    flexShrink: 0,
  },
  serviceBody: { flex: 1, minWidth: 0, gap: 4 },
  serviceCode: { fontSize: 11, lineHeight: 15, fontWeight: '600', color: posTheme.text.muted },
  serviceName: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: posTheme.text.primary },
  servicePrice: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    color: posTheme.brand.tealDark,
    fontVariant: ['tabular-nums'],
  },
  requestList: { gap: spacing.sm },
  requestCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  requestTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  requestTitleCol: { flex: 1, gap: 2 },
  requestTitle: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: posTheme.text.primary },
  requestMeta: { fontSize: 13, lineHeight: 18, color: posTheme.text.secondary },
  requestSubRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  requestSub: { fontSize: 12, lineHeight: 16, color: posTheme.text.muted },
  requestNote: { fontSize: 13, lineHeight: 19, color: posTheme.text.primary },
  requestActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
    paddingTop: 4,
  },
  sheetContent: { gap: spacing.md },
  sheetTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  infoBox: {
    backgroundColor: posTheme.surface.cardMuted,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: 6,
  },
  boxHeading: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: posTheme.text.primary },
  infoLine: { fontSize: 14, lineHeight: 20, color: posTheme.text.primary },
  entitlementWrap: { gap: spacing.xs },
  sheetActions: { gap: spacing.xs },
});
