import { StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImage } from '@/components/passenger/PassengerImage';
import { PassengerSheet } from '@/components/passenger/PassengerUI';
import { spacing } from '@/constants/ocevie';
import { formatMediaAttribution, resolveServiceMedia } from '@/constants/passenger-media';
import { money } from '@/features/passenger-actions/passenger-model';

import type { PosContext } from './pos-api';
import { posTheme } from './pos-theme';
import { Notice, PosStatusBadge } from './pos-ui';

type PosServiceItem = PosContext['services'][number];

export function PosServiceDetail({
  service,
  canSell,
  verified,
  onClose,
  onStartSale,
}: {
  service: PosServiceItem | null;
  canSell: boolean;
  verified: boolean;
  onClose: () => void;
  onStartSale?: (serviceId: string) => void;
}) {
  if (!service) {
    return (
      <PassengerSheet visible={false} title="Chi tiết dịch vụ" onClose={onClose}>
        {null}
      </PassengerSheet>
    );
  }

  const media = resolveServiceMedia({
    id: service.serviceId,
    code: service.code,
    name: service.name,
  });
  const attribution = formatMediaAttribution(media);

  const canReadRequests = service.permissions.includes('SERVICE_REQUEST_READ');
  const canExecuteRequests = service.permissions.includes('SERVICE_REQUEST_EXECUTE');
  const canAssignRequests = service.permissions.includes('SERVICE_REQUEST_ASSIGN');

  const capabilitiesSummary: string[] = ['Xem danh mục tại điểm phục vụ'];
  if (canReadRequests) capabilitiesSummary.push('Theo dõi yêu cầu phục vụ');
  if (canAssignRequests) capabilitiesSummary.push('Nhận phân công yêu cầu');
  if (canExecuteRequests) capabilitiesSummary.push('Thực hiện và hoàn tất yêu cầu');
  if (canSell) capabilitiesSummary.push('Ghi nhận dịch vụ mới theo hạn mức');

  return (
    <PassengerSheet visible contentKey={service.serviceId} title={service.name} onClose={onClose}>
      <View style={styles.content}>
        <View style={styles.mediaRow}>
          <View style={styles.thumbWrap}>
            <PassengerImage
              media={media}
              aspectRatio={1}
              recyclingKey={`pos-service-detail-${service.serviceId}`}
              accessibilityLabel={media.alt}
            />
          </View>
          <View style={styles.headerMeta}>
            <Text style={styles.codeLabel}>Mã dịch vụ: {service.code}</Text>
            <Text style={styles.priceValue}>
              {service.unitPrice !== null && service.currency
                ? money(service.unitPrice, service.currency)
                : 'Chưa có đơn giá niêm yết'}
            </Text>
            <PosStatusBadge
              label={canSell ? 'Có thể ghi nhận dịch vụ mới' : 'Phục vụ theo yêu cầu'}
              tone={canSell ? 'completed' : 'active'}
            />
          </View>
        </View>

        {!!attribution && <Text style={styles.attribution}>{attribution}</Text>}

        <View style={styles.infoBox}>
          <Text style={styles.boxHeading}>Quyền thao tác tại điểm phục vụ này</Text>
          {capabilitiesSummary.map(line => (
            <Text key={line} style={styles.boxLine}>
              • {line}
            </Text>
          ))}
        </View>

        {canSell && service.unitPrice !== null && service.currency ? (
          <PassengerButton
            label="Ghi nhận dịch vụ này"
            icon="arrow_forward"
            disabled={!verified}
            onPress={() => {
              onClose();
              onStartSale?.(service.serviceId);
            }}
          />
        ) : canSell ? (
          <Notice tone="warning">
            Dịch vụ này chưa có đơn giá hợp lệ để ghi nhận giao dịch mới.
          </Notice>
        ) : null}

        <PassengerButton label="Đóng" variant="text" onPress={onClose} />
      </View>
    </PassengerSheet>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.md },
  mediaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  thumbWrap: {
    width: 76,
    height: 76,
    borderRadius: 14,
    overflow: 'hidden',
    flexShrink: 0,
  },
  headerMeta: { flex: 1, gap: 4 },
  codeLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: posTheme.text.muted },
  priceValue: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: posTheme.text.primary,
    fontVariant: ['tabular-nums'],
  },
  attribution: { fontSize: 11, lineHeight: 15, color: posTheme.text.muted },
  infoBox: {
    backgroundColor: posTheme.surface.cardMuted,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: 6,
  },
  boxHeading: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: posTheme.text.primary },
  boxLine: { fontSize: 13, lineHeight: 19, color: posTheme.text.secondary },
});
