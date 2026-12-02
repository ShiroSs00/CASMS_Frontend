import { useQuery } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { spacing } from '@/constants/ocevie';
import { isCrewRole } from '@/features/crew/crew-access';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { usePosRefresh } from '@/hooks/use-pos-refresh';

import { usePos } from './PosLayout';
import { derivePosSessionHealth, PosSessionStatus } from './PosSessionStatus';
import { workspaceRoleLabel } from './pos-access';
import { readAreaLabel, readCruiseLabel, readShipLabel } from './pos-api';
import { useCardOperationLocked } from './pos-card-storage';
import { posTheme } from './pos-theme';
import {
  Notice,
  PosColumns,
  PosHeader,
  PosPage,
  PosSectionHeader,
  posError,
  posPane,
  usePosConfirmation,
} from './pos-ui';

export function PosSessionScreen() {
  const pos = usePos();
  const deviceTz = useDeviceTimeZone();
  const cardLocked = useCardOperationLocked();
  const { scope } = pos;
  const { shipId, areaId } = scope.terminal;

  const cruise = useQuery({
    queryKey: [...pos.key, 'cruise-label'],
    queryFn: ({ signal }) => readCruiseLabel(scope.cruiseId, signal),
    enabled: pos.employeePermissions.includes('CRUISE_READ'),
    retry: false,
  });
  const cruiseLabel =
    !cruise.error &&
    cruise.data?.cruiseId.toLowerCase() === scope.cruiseId.toLowerCase() &&
    cruise.data.shipId?.toLowerCase() === shipId.toLowerCase()
      ? cruise.data
      : undefined;

  const ship = useQuery({
    queryKey: [...pos.key, 'ship-label'],
    queryFn: ({ signal }) => readShipLabel(shipId, signal),
    enabled: !cruiseLabel?.shipName && pos.employeePermissions.includes('SHIP_READ'),
    retry: false,
  });
  const shipLabel =
    !ship.error && ship.data?.shipId.toLowerCase() === shipId.toLowerCase() ? ship.data.shipName : undefined;

  const area = useQuery({
    queryKey: [...pos.key, 'area-label'],
    queryFn: ({ signal }) => readAreaLabel(shipId, areaId, signal),
    enabled: pos.employeePermissions.includes('SHIP_READ'),
    retry: false,
  });

  const confirm = usePosConfirmation(() => {}, true, false);

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    const tasks: Promise<unknown>[] = [pos.refreshSession()];
    if (pos.employeePermissions.includes('CRUISE_READ')) tasks.push(cruise.refetch());
    if (pos.employeePermissions.includes('SHIP_READ')) {
      tasks.push(area.refetch());
      if (!cruiseLabel?.shipName) tasks.push(ship.refetch());
    }
    await Promise.allSettled(tasks);
  });

  const health = derivePosSessionHealth({
    verified: pos.verified,
    isFetching: pos.isVerifying,
    sessionError: pos.sessionError,
    expiresAt: pos.expiresAt,
  });

  function requestEnd(signOut: boolean) {
    confirm.open({
      title: signOut ? 'Đăng xuất khỏi ứng dụng' : 'Kết thúc phiên POS',
      description: signOut
        ? 'Phiên POS hiện tại sẽ được đóng theo khả năng kết nối và tài khoản nhân viên sẽ đăng xuất. Giao dịch đang chờ đối soát (nếu có) vẫn được giữ nguyên trên thiết bị.'
        : 'Phiên làm việc trên điểm POS này sẽ kết thúc và bạn sẽ quay về bước chọn điểm phục vụ. Giao dịch đang chờ đối soát (nếu có) vẫn được giữ nguyên.',
      run: () => pos.end(signOut),
    });
  }

  const facts: [string, string][] = [
    ['Nhân viên', pos.username],
    ['Vai trò', workspaceRoleLabel(pos.employeeRoles)],
    ['Điểm phục vụ', `${scope.terminal.name} (${scope.terminal.code})`],
    ['Tàu', cruiseLabel?.shipName ?? shipLabel ?? 'Đang cập nhật'],
    ['Khu vực', !area.error && area.data ? area.data : 'Đang cập nhật'],
    ['Chuyến', cruiseLabel?.cruiseName ?? 'Đang cập nhật'],
    ['Hiệu lực phiên đến', formatDeviceDateTime(pos.expiresAt, deviceTz)],
  ];

  return (
    <PosPage title="Phiên làm việc" wide refresh={onRefresh} refreshing={refreshing}>
      <PosHeader
        eyebrow="PHIÊN LÀM VIỆC"
        title={scope.terminal.name}
        subtitle={`${pos.username} · ${scope.terminal.code}`}
        right={<PosSessionStatus health={health} compact onDark />}
      />

      {!!pos.sessionError && (
        <Notice tone="error" retry={onRefresh}>
          {posError(pos.sessionError)}
        </Notice>
      )}

      <PosColumns>
        <View style={posPane}>
          <PosSectionHeader title="Trạng thái xác minh" />
          <PosSessionStatus health={health} />

          <View style={styles.factCard}>
            {facts.map(([label, value], index) => (
              <View
                key={label}
                style={[styles.factRow, index < facts.length - 1 && styles.factDivider]}>
                <Text style={styles.factLabel}>{label}</Text>
                <Text style={styles.factValue}>{value}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={posPane}>
          <PosSectionHeader title="Thao tác phiên" />
          <View style={styles.actionCard}>
            <Text style={styles.actionHint}>
              Để đổi sang điểm phục vụ hoặc thiết bị khác, hãy kết thúc phiên hiện tại rồi thực hiện xác thực lại.
            </Text>
            <PassengerButton
              label="Cập nhật trạng thái phiên"
              variant="secondary"
              loading={refreshing}
              onPress={onRefresh}
            />
            {cardLocked && (
              <Notice tone="warning">
                Đang có lệnh cấp thẻ hoặc đối soát thẻ đang xử lý. Vui lòng hoàn tất trước khi kết thúc phiên POS.
              </Notice>
            )}
            {isCrewRole(pos.employeeRoles) && (
              <PassengerButton
                label="Kết thúc POS & về không gian Crew"
                variant="secondary"
                disabled={confirm.pending || cardLocked}
                onPress={() => {
                  confirm.open({
                    title: 'Quay về không gian Crew',
                    description:
                      'Phiên làm việc trên điểm POS này sẽ kết thúc an toàn và đưa bạn về không gian công việc Crew. Giao dịch chờ đối soát (nếu có) vẫn được giữ nguyên trên thiết bị.',
                    run: async () => {
                      await pos.end(false);
                      router.replace('/crew' as Href);
                    },
                  });
                }}
              />
            )}
            <PassengerButton
              label="Kết thúc phiên POS"
              variant="secondary"
              disabled={confirm.pending || cardLocked}
              onPress={() => requestEnd(false)}
            />
            <PassengerButton
              label="Đăng xuất"
              variant="text"
              disabled={confirm.pending}
              onPress={() => requestEnd(true)}
            />
          </View>
        </View>
      </PosColumns>

      {confirm.ui}
    </PosPage>
  );
}

const styles = StyleSheet.create({
  factCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  factRow: {
    paddingVertical: 12,
    gap: 4,
  },
  factDivider: {
    borderBottomWidth: 1,
    borderBottomColor: posTheme.surface.divider,
  },
  factLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: posTheme.text.muted,
  },
  factValue: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: posTheme.text.primary,
  },
  actionCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  actionHint: {
    fontSize: 13,
    lineHeight: 19,
    color: posTheme.text.secondary,
    marginBottom: spacing.xs,
  },
});
