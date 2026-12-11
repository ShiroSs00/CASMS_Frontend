import { StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerMediaGallery } from '@/components/passenger/PassengerMediaGallery';
import { CatalogueSkeleton as SharedCatalogueSkeleton, DetailSkeleton } from '@/components/passenger/PassengerSkeleton';
import { PassengerSheet, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { resolveServiceGallery } from '@/constants/passenger-media';
import { formatDeviceTimeRange } from '@/features/itinerary/api-format';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { useNow } from '@/hooks/use-now';

import { usePassengerServiceDetail } from './catalogue-hooks';
import { entitlementStateInfo, matchingEntitlements, type Entitlement } from './onboard-contracts';
import { onboardError } from './onboard-errors';
import { ErrorNotice } from './PassengerActionUI';
import { priceLabel } from './passenger-model';
import type { Service, ServiceSchedule } from './passenger-types';

export function scheduleText(slot: ServiceSchedule, deviceTz?: string | null) {
  return `${formatDeviceTimeRange(slot.startsAt, slot.endsAt, deviceTz ?? undefined)} · ${slot.location}`;
}

export function CatalogueSkeleton() {
  return <SharedCatalogueSkeleton count={3} />;
}

export function ServiceDetail({
  bookingId,
  serviceId,
  cruiseId,
  personId,
  entitlements,
  canRequest,
  beforeDeparture,
  onClose,
  onRequest,
}: {
  bookingId?: string;
  serviceId: string;
  cruiseId: string;
  personId: string;
  entitlements: Entitlement[];
  canRequest: boolean;
  beforeDeparture: boolean;
  onClose(): void;
  onRequest(service: Service): void;
}) {
  const detail = usePassengerServiceDetail({ bookingId, bookingPassengerId: personId, cruiseId, serviceId });
  const deviceTz = useDeviceTimeZone();
  const item = detail.service;
  const slots = detail.schedules;
  const now = useNow(60000);
  const needsSchedule = item?.requiresSchedule || item?.preCruiseUsagePolicy === 'PER_DAY';
  const cruiseSlots = slots?.filter(slot => slot.cruiseId === cruiseId) ?? [];
  const availableSlot = cruiseSlots.some(
    slot => slot.status === 'OPEN' && slot.remainingCapacity > 0 && Date.parse(slot.endsAt) > now,
  );
  const scheduleBlocked = !!needsSchedule && (detail.isFetching || !!detail.error || !availableSlot);
  const grants = matchingEntitlements(entitlements, personId, 'SERVICE', serviceId);
  const usableGrants = grants.filter(g => entitlementStateInfo(g, now).canReserve);
  const blockedIndependentSale =
    item?.canSellIndependently === false && usableGrants.length === 0;

  const disabledReason = !item
    ? null
    : !canRequest
      ? 'Cần hồ sơ hợp lệ trong chuyến đang chọn và quyền gửi yêu cầu.'
      : item.status !== 'ACTIVE'
        ? 'Dịch vụ hiện tạm ngừng tiếp nhận yêu cầu.'
        : blockedIndependentSale
          ? 'Dịch vụ này không bán độc lập và hiện chưa có quyền lợi gói khả dụng để áp dụng.'
          : beforeDeparture && item.canBuyPreCruise === false
            ? 'Dịch vụ này không nhận yêu cầu trước chuyến.'
            : !beforeDeparture && item.canBuyOnboard === false
              ? 'Dịch vụ này không nhận yêu cầu trên tàu.'
              : scheduleBlocked
                ? detail.isFetching
                  ? 'Đang kiểm tra lịch phục vụ trước khi gửi yêu cầu…'
                  : 'Chưa xác minh được khung giờ còn chỗ và còn thời gian phục vụ.'
                : item.capacity === 0 && !needsSchedule
                  ? 'Dịch vụ đã hết khả năng tiếp nhận.'
                  : null;

  const requestDisabled =
    !item ||
    !canRequest ||
    !!detail.error ||
    detail.isFetching ||
    item.status !== 'ACTIVE' ||
    blockedIndependentSale ||
    scheduleBlocked ||
    (!needsSchedule && item.capacity === 0) ||
    (beforeDeparture && item.canBuyPreCruise === false) ||
    (!beforeDeparture && item.canBuyOnboard === false);

  const gallery = item
    ? resolveServiceGallery({
        id: item.id,
        code: item.code,
        categoryName: item.categoryName,
        type: item.type,
        name: item.name,
      })
    : [];

  return (
    <PassengerSheet expanded visible contentKey={serviceId} title={item?.name ?? 'Chi tiết dịch vụ'} onClose={onClose}>
      <ErrorNotice error={onboardError(detail.error)} retry={() => { void detail.refetch(); }} />
      {detail.isLoading && <DetailSkeleton />}
      {detail.fetchStatus === 'paused' && !item && (
        <Text style={ui.body}>Đang chờ kết nối để tải chi tiết dịch vụ.</Text>
      )}
      {detail.isSuccess && !item && (
        <Text style={ui.body}>Dịch vụ không còn khả dụng trong chuyến đang chọn.</Text>
      )}

      {item && gallery.length > 0 && (
        <View style={styles.section}>
          <PassengerMediaGallery
            items={gallery}
            aspectRatio={16 / 9}
            recyclingPrefix={`service-detail-${item.id}`}
            title={item.name}
          />

          <View style={styles.metaRow}>
            {!!item.categoryName && (
              <View style={styles.categoryPill}>
                <Text style={styles.categoryText}>{item.categoryName}</Text>
              </View>
            )}
            <Text style={styles.priceText}>
              {priceLabel(item.price, item.currency)}
              {item.unitCode ? ` / ${item.unitCode}` : ''}
            </Text>
          </View>

          <Text style={ui.caption}>Giá niêm yết không thay cho quyền lợi gói và tình trạng tiếp nhận thực tế.</Text>

          {!!item.description && <Text style={ui.body}>{item.description}</Text>}

          <View style={styles.infoBox}>
            <Text style={styles.boxLabel}>Khả năng tiếp nhận</Text>
            <Text style={styles.boxValue}>
              {item.capacity != null
                ? `Còn khả năng tiếp nhận: ${item.capacity}. Hệ thống sẽ kiểm tra lại khi gửi.`
                : 'Chưa có số liệu chỗ còn lại.'}
            </Text>
            {!!item.placements?.length && (
              <>
                <Text style={[styles.boxLabel, { marginTop: spacing.xs }]}>Vị trí phục vụ</Text>
                {item.placements.map((placement, index) => (
                  <Text key={index} style={styles.boxValue}>
                    {placement.deckName}
                    {placement.areaName ? ` · ${placement.areaName}` : ''}
                  </Text>
                ))}
              </>
            )}
          </View>

          <View style={styles.section}>
            <Text style={ui.sectionTitle}>Quyền lợi của bạn</Text>
            {grants.length ? (
              grants.map(grant => (
                <View key={grant.grantId} style={styles.grantCard}>
                  <Text style={styles.grantTitle}>{grant.benefitName}</Text>
                  <Text style={ui.caption}>
                    Còn lại: {grant.remainingQuantity ?? 'Chưa có số liệu'} {grant.serviceUnitCode ?? ''} ·{' '}
                    {grant.canRegister ? 'Đủ điều kiện theo quyền lợi.' : 'Cần kiểm tra điều kiện quyền lợi.'}
                  </Text>
                  {grant.blockers.map((blocker, index) => (
                    <Text key={index} style={styles.blockerText}>
                      {blocker.message}
                    </Text>
                  ))}
                </View>
              ))
            ) : (
              <Text style={ui.body}>
                Chưa có quyền lợi liên kết trực tiếp với dịch vụ này. Nhân viên sẽ kiểm tra điều kiện khi xác nhận.
              </Text>
            )}
          </View>

          <View style={styles.section}>
            <View style={styles.scheduleHeader}>
              <Text style={ui.sectionTitle}>Lịch phục vụ của chuyến</Text>
              <Text style={ui.caption}>Giờ theo thiết bị</Text>
            </View>
            {cruiseSlots.length ? (
              cruiseSlots.map(slot => (
                <View key={slot.id} style={styles.slotCard}>
                  <Text style={styles.slotTime}>{scheduleText(slot, deviceTz)}</Text>
                  <Text style={ui.caption}>
                    {slot.remainingCapacity > 0 ? `Còn ${slot.remainingCapacity} chỗ` : 'Hết chỗ'}
                    {slot.portName ? ` · ${slot.portName}` : ''}
                  </Text>
                </View>
              ))
            ) : detail.isSuccess ? (
              <Text style={ui.body}>Chưa có khung giờ phục vụ được công bố cho chuyến này.</Text>
            ) : null}
          </View>

          {!!disabledReason && (
            <View style={styles.reasonBox}>
              <Text style={styles.reasonText}>{disabledReason}</Text>
            </View>
          )}

          <PassengerButton
            label="Gửi yêu cầu dịch vụ"
            disabled={requestDisabled}
            onPress={() => onRequest(item)}
          />
        </View>
      )}

      <PassengerButton label="Đóng" variant="text" onPress={onClose} />
    </PassengerSheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  heroWrap: { borderRadius: 14, overflow: 'hidden' },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm },
  categoryPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#E8F0F3',
  },
  categoryText: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: brand.teal },
  priceText: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: brand.navy },
  infoBox: {
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: 4,
  },
  boxLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: lightTheme.textSecondary },
  boxValue: { fontSize: 14, lineHeight: 20, color: brand.navy },
  grantCard: {
    backgroundColor: lightTheme.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: 4,
  },
  grantTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: brand.navy },
  blockerText: { fontSize: 13, lineHeight: 19, color: statusColors.warning.foreground },
  scheduleHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  slotCard: {
    backgroundColor: lightTheme.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: 4,
  },
  slotTime: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: brand.navy },
  reasonBox: {
    backgroundColor: statusColors.warning.background,
    borderRadius: 12,
    padding: spacing.md,
  },
  reasonText: { fontSize: 13, lineHeight: 19, color: statusColors.warning.foreground },
});
