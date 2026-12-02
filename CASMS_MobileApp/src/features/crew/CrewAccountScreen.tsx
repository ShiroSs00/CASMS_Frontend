import { StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { spacing } from '@/constants/ocevie';
import { authActions } from '@/features/auth/session-store';
import { useCrewNavigation } from '@/hooks/use-crew-navigation';
import { usePosRefresh } from '@/hooks/use-pos-refresh';

import { workspaceRoleLabel } from '../pos/pos-access';
import { posTheme } from '../pos/pos-theme';
import {
  PosActionTile,
  PosColumns,
  PosHeader,
  PosPage,
  PosSectionHeader,
  PosStatusBadge,
  posPane,
  usePosConfirmation,
} from '../pos/pos-ui';
import { useCrew } from './CrewLayout';

export function CrewAccountScreen() {
  const crew = useCrew();
  const nav = useCrewNavigation(crew.scopeKey);
  const confirm = usePosConfirmation(() => {}, true, false);

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    await crew.refreshEmployee();
  });

  const displayName = crew.employee.fullName?.trim() || crew.employee.username;
  const facts: [string, string][] = [
    ['Nhân viên', displayName],
    ['Tài khoản', crew.employee.username],
    ['Vai trò nghiệp vụ', workspaceRoleLabel(crew.employee.roles)],
    ['Trạng thái tài khoản', crew.employee.status === 'ACTIVE' ? 'Đang hoạt động' : crew.employee.status],
  ];

  return (
    <PosPage title="Tài khoản nhân viên" wide refresh={onRefresh} refreshing={refreshing}>
      <PosHeader
        eyebrow="OCEVIE CREW"
        title={displayName}
        subtitle={workspaceRoleLabel(crew.employee.roles)}
        right={<PosStatusBadge label="Đã xác minh" tone="completed" />}
      />

      <PosColumns>
        <View style={posPane}>
          <PosSectionHeader title="Thông tin tài khoản" />
          <View style={styles.factCard}>
            {facts.map(([label, value], index) => (
              <View key={label} style={[styles.factRow, index < facts.length - 1 && styles.factDivider]}>
                <Text style={styles.factLabel}>{label}</Text>
                <Text style={styles.factValue}>{value}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={posPane}>
          <PosSectionHeader title="Không gian làm việc & phiên" />
          <View style={styles.stack}>
            {crew.capabilities.canOpenPos && (
              <PosActionTile
                icon="room_service"
                title="Mở điểm phục vụ POS"
                subtitle="Chuyển sang không gian POS để xác thực thiết bị và phục vụ tại quầy"
                onPress={() => { nav.navigate('/staff-pos'); }}
              />
            )}

            <View style={styles.actionCard}>
              <PassengerButton
                label="Cập nhật thông tin tài khoản"
                variant="secondary"
                loading={refreshing}
                onPress={onRefresh}
              />
              <PassengerButton
                label="Đăng xuất"
                variant="text"
                disabled={confirm.pending}
                onPress={() => {
                  confirm.open({
                    title: 'Đăng xuất tài khoản nhân viên',
                    description: 'Bạn sẽ cần đăng nhập lại để tiếp tục công việc. Giao dịch POS chờ đối soát (nếu có trên thiết bị) vẫn được giữ an toàn.',
                    run: () => authActions.logout(),
                  });
                }}
              />
            </View>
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
  factRow: { paddingVertical: 12, gap: 4 },
  factDivider: { borderBottomWidth: 1, borderBottomColor: posTheme.surface.divider },
  factLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: posTheme.text.muted },
  factValue: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: posTheme.text.primary },
  stack: { gap: spacing.sm },
  actionCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.lg,
    gap: spacing.xs,
  },
});
