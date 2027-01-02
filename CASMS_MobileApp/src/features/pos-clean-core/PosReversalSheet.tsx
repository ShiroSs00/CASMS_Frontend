import { Text } from 'react-native';

import { OutlinedField } from '@/components/passenger/OutlinedField';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerSheet } from '@/components/passenger/PassengerUI';
import { typography, useThemeTokens } from '@/design-system';

import type { ServiceUsageView } from './pos-device-api';

export function PosReversalSheet({
  target,
  reason,
  onChangeReason,
  reversing,
  onConfirm,
  onClose,
}: {
  target: ServiceUsageView | null;
  reason: string;
  onChangeReason: (value: string) => void;
  reversing: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <PassengerSheet
      visible={target !== null}
      title="Xác nhận hoàn tác sử dụng dịch vụ"
      dismissible={!reversing}
      onClose={onClose}>
      <Text style={[typography.body, { color: colors.textSecondary }]}>
        Hoàn tác sự kiện sử dụng dịch vụ (không phải hoàn tiền tài chính). Vui lòng nhập lý do cụ thể.
      </Text>
      <OutlinedField
        label="Lý do hoàn tác"
        icon="assignment_ind"
        value={reason}
        onChangeText={onChangeReason}
        placeholder="Ví dụ: Quét nhầm dịch vụ"
        onBlur={() => {}}
        onSubmitEditing={() => {}}
      />
      <PassengerButton
        label={reversing ? 'Đang hoàn tác…' : 'Xác nhận hoàn tác'}
        loading={reversing}
        disabled={reversing || !reason.trim()}
        onPress={onConfirm}
      />
    </PassengerSheet>
  );
}
