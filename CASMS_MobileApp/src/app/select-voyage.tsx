import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';

import { passengerLightColors as colors } from '@/constants/passenger-light-theme';
import { useAuth } from '@/features/auth/session-store';
import { loginLink, workspaceDestination } from '@/features/auth/workspace-navigation';
import { PassengerVoyagePickerScreen } from '@/features/home/PassengerVoyagePickerScreen';
import { SessionRestoreUnavailableView } from '@/features/launch/SessionRestoreUnavailableView';

export default function SelectVoyageRoute() {
  const status = useAuth(state => state.status);
  const session = useAuth(state => state.session);

  if (status === 'restoring') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator accessibilityLabel="Đang khôi phục phiên" />
      </View>
    );
  }
  if (status === 'restore-unavailable') {
    return <SessionRestoreUnavailableView tone="light" />;
  }
  if (status !== 'authenticated' || !session) {
    return <Redirect href={loginLink(status, '/select-voyage')} />;
  }
  const workspace = workspaceDestination(session.user);
  if (workspace !== '/home') {
    return <Redirect href={workspace ?? '/loading'} />;
  }
  return <PassengerVoyagePickerScreen />;
}
