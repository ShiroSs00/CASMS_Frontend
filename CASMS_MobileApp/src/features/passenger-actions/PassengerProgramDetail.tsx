import { StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImage } from '@/components/passenger/PassengerImage';
import { PassengerSheet, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { resolveActivityMedia, resolveDestinationMedia } from '@/constants/passenger-media';
import { formatDeviceTimeRange, formatTime, timeZoneLabel, validTimeZone } from '@/features/itinerary/api-format';

import { EntitlementSummary } from './EntitlementSummary';
import { matchingEntitlements, type Entitlement } from './onboard-contracts';
import { priceLabel, programStatusLabel } from './passenger-model';
import type { Activity, Excursion } from './passenger-types';

export type ProgramDetailItem =
  | { kind: 'ACTIVITY'; activity: Omit<Activity, 'capacity'> & { capacity?: number | null } }
  | { kind: 'EXCURSION'; excursion: Excursion };

export function programStatusTone(status: string) {
  const normalized = status.toUpperCase();
  if (normalized === 'OPEN' || normalized === 'CONFIRMED' || normalized === 'COMPLETED') return statusColors.success;
  if (normalized === 'CANCELLED' || normalized === 'FULL' || normalized === 'CLOSED') return statusColors.error;
  if (normalized === 'IN_PROGRESS' || normalized === 'PLANNED') return statusColors.info;
  return statusColors.warning;
}

export function PassengerProgramDetail({
  item,
  entitlements,
  personId,
  deviceTz,
  alreadyRegistered,
  canBook,
  registerDisabled,
  disabledReason,
  onClose,
  onRegister,
}: {
  item: ProgramDetailItem | null;
  entitlements: Entitlement[];
  personId: string;
  deviceTz: string | null;
  alreadyRegistered: boolean;
  canBook: boolean;
  registerDisabled: boolean;
  disabledReason: string | null;
  onClose(): void;
  onRegister(): void;
}) {
  if (!item) {
    return (
      <PassengerSheet expanded visible={false} title="Chi tiết trải nghiệm" onClose={onClose}>
        {null}
      </PassengerSheet>
    );
  }

  const isActivity = item.kind === 'ACTIVITY';
  const id = isActivity ? item.activity.id : item.excursion.shoreExcursionId;
  const title = isActivity ? item.activity.name : item.excursion.excursionName;
  const status = isActivity ? item.activity.status : item.excursion.status;
  const startTime = isActivity ? item.activity.startTime : item.excursion.startTime;
  const endTime = isActivity ? item.activity.endTime : item.excursion.plannedReturnTime;
  const price = isActivity ? item.activity.price : item.excursion.price;
  const currency = isActivity ? item.activity.currencyCode : item.excursion.currencyCode;
  const tone = programStatusTone(status);

  const media = isActivity
    ? resolveActivityMedia({ id, kind: 'activity', name: title })
    : item.excursion.portName
      ? resolveDestinationMedia(item.excursion.portName)
      : resolveActivityMedia({ id, kind: 'excursion', name: title });

  const portZone = !isActivity ? validTimeZone(item.excursion.portTimeZoneId) : null;
  const grants = matchingEntitlements(entitlements, personId, item.kind, id);

  return (
    <PassengerSheet expanded visible contentKey={`${item.kind}-${id}`} title={title} onClose={onClose}>
      <View style={styles.section}>
        <View style={styles.heroWrap}>
          <PassengerImage
            media={media}
            aspectRatio={16 / 9}
            recyclingKey={`program-detail-${item.kind}-${id}`}
            accessibilityLabel={media.alt}
          />
        </View>

        <View style={styles.metaRow}>
          <View style={[styles.statusPill, { backgroundColor: tone.background }]}>
            <Text style={[styles.statusText, { color: tone.foreground }]}>{programStatusLabel(status)}</Text>
          </View>
          <Text style={styles.priceText}>{priceLabel(price, currency)}</Text>
        </View>

        <View style={styles.infoBox}>
          <Text style={styles.boxLabel}>Thời gian (giờ theo thiết bị)</Text>
          <Text style={styles.boxValue}>{formatDeviceTimeRange(startTime, endTime, deviceTz ?? undefined)}</Text>
          {portZone && (
            <Text style={ui.caption}>
              Giờ cảng tham chiếu ({timeZoneLabel(portZone, startTime)}): {formatTime(startTime, portZone)} – {formatTime(endTime, portZone)}
            </Text>
          )}
        </View>

        {isActivity ? (
          <View style={styles.infoBox}>
            <Text style={styles.boxLabel}>Địa điểm & sức chứa</Text>
            <Text style={styles.boxValue}>{item.activity.location ?? 'Địa điểm trên tàu đang cập nhật'}</Text>
            {!!item.activity.meetingPoint && (
              <Text style={ui.body}>Điểm tập trung: {item.activity.meetingPoint}</Text>
            )}
            {item.activity.deckNumber != null && (
              <Text style={ui.caption}>
                Tầng {item.activity.deckNumber}
                {item.activity.cabinNumber ? ` · Phòng ${item.activity.cabinNumber}` : ''}
              </Text>
            )}
            {item.activity.capacity != null && (
              <Text style={ui.caption}>
                Sức chứa tối đa: {item.activity.capacity} chỗ · Số chỗ còn lại được kiểm tra khi đăng ký.
              </Text>
            )}
          </View>
        ) : (
          <View style={styles.infoBox}>
            <Text style={styles.boxLabel}>Thông tin điểm dừng & tập trung</Text>
            {!!item.excursion.portName && <Text style={styles.boxValue}>Cảng {item.excursion.portName}</Text>}
            <Text style={ui.body}>
              Điểm tập trung: {item.excursion.meetingPoint ?? 'Đang cập nhật'}
            </Text>
            <Text style={ui.caption}>
              {item.excursion.availableCapacity != null
                ? `Còn ${item.excursion.availableCapacity} chỗ`
                : 'Chưa có số liệu chỗ còn lại'}
            </Text>
          </View>
        )}

        {isActivity && !!item.activity.description && (
          <Text style={ui.body}>{item.activity.description}</Text>
        )}

        {!isActivity && item.excursion.status === 'CANCELLED' && !!item.excursion.cancellationReason && (
          <View style={styles.reasonBox}>
            <Text style={styles.reasonText}>{item.excursion.cancellationReason}</Text>
          </View>
        )}

        <View style={styles.section}>
          <Text style={ui.sectionTitle}>Quyền lợi của bạn</Text>
          {grants.length ? (
            <EntitlementSummary rows={grants} />
          ) : (
            <Text style={ui.body}>
              Chưa có quyền lợi liên kết trực tiếp cho mục này. Giá niêm yết và điều kiện đăng ký sẽ được xác nhận khi gửi.
            </Text>
          )}
        </View>

        {!!disabledReason && (
          <View style={styles.reasonBox}>
            <Text style={styles.reasonText}>{disabledReason}</Text>
          </View>
        )}

        {canBook && (
          <PassengerButton
            label={
              alreadyRegistered
                ? 'Đã có đăng ký'
                : isActivity
                  ? 'Đăng ký hoạt động'
                  : 'Đăng ký tour'
            }
            disabled={registerDisabled}
            onPress={onRegister}
          />
        )}
      </View>

      <PassengerButton label="Đóng" variant="text" onPress={onClose} />
    </PassengerSheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  heroWrap: { borderRadius: 14, overflow: 'hidden' },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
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
  priceText: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: brand.navy,
  },
  infoBox: {
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: 4,
  },
  boxLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: lightTheme.textSecondary },
  boxValue: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: brand.navy },
  reasonBox: {
    backgroundColor: statusColors.warning.background,
    borderRadius: 12,
    padding: spacing.md,
  },
  reasonText: { fontSize: 13, lineHeight: 19, color: statusColors.warning.foreground },
});
