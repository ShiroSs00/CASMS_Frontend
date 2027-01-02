import { Text } from 'react-native';

import { OutlinedField } from '@/components/passenger/OutlinedField';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerSheet } from '@/components/passenger/PassengerUI';
import { typography, useThemeTokens } from '@/design-system';

import type { ManifestPassengerEntry } from './operations-api';

export type ImmutableCheckinConfirm = {
  cruiseId: string;
  cruiseTitle: string;
  entry: ManifestPassengerEntry;
};

export type ImmutableProvisionConfirm = {
  shipId: string;
  shipName: string;
  deviceId: string;
  deviceName: string;
  cruiseId: string;
  cruiseCode: string;
  cruiseTitle: string;
  actorUserId: string;
  ttlHours: number;
};

export type ImmutableRevokeDeviceConfirm = {
  shipId: string;
  shipName: string;
  deviceId: string;
  deviceName: string;
  actorUserId: string;
};

export function CheckinConfirmSheet({
  target,
  note,
  onChangeNote,
  submitting,
  onConfirm,
  onClose,
}: {
  target: ImmutableCheckinConfirm | null;
  note: string;
  onChangeNote: (value: string) => void;
  submitting: boolean;
  onConfirm: (target: ImmutableCheckinConfirm) => void;
  onClose: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <PassengerSheet
      visible={target !== null}
      title="Xác nhận check-in hành khách"
      dismissible={!submitting}
      onClose={onClose}>
      {target && (
        <>
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            Xác nhận check-in cho {target.entry.fullName} ({target.entry.bookingCode}) trên chuyến {target.cruiseTitle}.
          </Text>
          <OutlinedField
            label="Ghi chú check-in (tùy chọn)"
            icon="assignment_ind"
            value={note}
            onChangeText={onChangeNote}
            onBlur={() => {}}
            onSubmitEditing={() => {}}
          />
          <PassengerButton
            label={submitting ? 'Đang xác nhận…' : 'Xác nhận check-in'}
            loading={submitting}
            disabled={submitting}
            onPress={() => onConfirm(target)}
          />
        </>
      )}
    </PassengerSheet>
  );
}

export function ProvisionDeviceConfirmSheet({
  target,
  submitting = false,
  onConfirm,
  onClose,
}: {
  target: ImmutableProvisionConfirm | null;
  submitting?: boolean;
  onConfirm: (target: ImmutableProvisionConfirm) => void;
  onClose: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <PassengerSheet
      visible={target !== null}
      title="Xác nhận cấp / xoay vòng khóa POS"
      dismissible={!submitting}
      onClose={onClose}>
      {target && (
        <>
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            Cấp khóa mới ({target.ttlHours} giờ) cho thiết bị {target.deviceName} trên tàu {target.shipName}, gắn chuyến {target.cruiseCode} ({target.cruiseTitle}). Thao tác này sẽ tự động vô hiệu hóa khóa cũ đang hoạt động (nếu có).
          </Text>
          <PassengerButton
            label={submitting ? 'Đang cấp khóa mới…' : 'Xác nhận cấp khóa mới'}
            loading={submitting}
            disabled={submitting}
            onPress={() => onConfirm(target)}
          />
        </>
      )}
    </PassengerSheet>
  );
}

export function RevokeDeviceConfirmSheet({
  target,
  submitting = false,
  onConfirm,
  onClose,
}: {
  target: ImmutableRevokeDeviceConfirm | null;
  submitting?: boolean;
  onConfirm: (target: ImmutableRevokeDeviceConfirm) => void;
  onClose: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <PassengerSheet
      visible={target !== null}
      title="Xác nhận thu hồi khóa POS"
      dismissible={!submitting}
      onClose={onClose}>
      {target && (
        <>
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            Thu hồi khóa trên máy chủ cho thiết bị {target.deviceName} (tàu {target.shipName}) sẽ chấm dứt quyền ghi nhận dịch vụ của khóa hiện hành.
          </Text>
          <PassengerButton
            label={submitting ? 'Đang thu hồi…' : 'Xác nhận thu hồi'}
            loading={submitting}
            disabled={submitting}
            onPress={() => onConfirm(target)}
          />
        </>
      )}
    </PassengerSheet>
  );
}
