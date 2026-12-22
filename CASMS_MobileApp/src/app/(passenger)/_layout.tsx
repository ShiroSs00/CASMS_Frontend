import { Redirect, Tabs, usePathname } from 'expo-router';
import { ActivityIndicator, Easing, View } from 'react-native';

import { PassengerTabBar } from '@/components/passenger/PassengerNavigation';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { motion } from '@/constants/motion';
import { passengerLightColors as colors } from '@/constants/passenger-light-theme';
import { resolvePassengerGuardDecision } from '@/features/auth/passenger-guard-decision';
import { useAuth } from '@/features/auth/session-store';
import { loginLink } from '@/features/auth/workspace-navigation';
import { SessionRestoreUnavailableView } from '@/features/launch/SessionRestoreUnavailableView';

export const unstable_settings = { anchor: 'home' };

export default function PassengerTabsLayout() {
  const status = useAuth(state => state.status);
  const mode = useAuth(state => state.mode);
  const session = useAuth(state => state.session);
  const offlineResumedSession = useAuth(state => state.offlineResumedSession);
  const offlineAuthority = useAuth(state => state.offlineAuthority);
  const reduced = useMotionPreference();
  const path = usePathname();

  // CLEAN-05 (G02): Unified passenger guard supporting both LIVE_VERIFIED ('allow') and OFFLINE_RESUMED_VALID ('allow-offline').
  const decision = resolvePassengerGuardDecision(status, session, undefined, {
    mode,
    offlineResumedSession,
    offlineAuthority,
  });

  if (decision === 'loading') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator accessibilityLabel="Đang khôi phục phiên" />
      </View>
    );
  }
  if (decision === 'restore-unavailable') {
    return <SessionRestoreUnavailableView tone="light" />;
  }
  if (decision === 'login') {
    const loginState = status === 'authenticated' ? 'expired' : status;
    return <Redirect href={loginLink(loginState, path)} />;
  }
  if (decision === 'non-passenger') return <Redirect href="/loading" />;

  return (
    <Tabs
      backBehavior="history"
      tabBar={props => <PassengerTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        lazy: true,
        popToTopOnBlur: false,
        sceneStyle: { backgroundColor: colors.surface },
        animation: reduced ? 'none' : 'fade',
        transitionSpec: {
          animation: 'timing',
          config: { duration: reduced ? 0 : motion.tab, easing: Easing.bezier(...motion.easeOut) },
        },
      }}>
      <Tabs.Screen name="home" options={{ title: 'Trang chủ' }} />
      <Tabs.Screen name="itinerary" options={{ title: 'Lịch trình' }} />
      <Tabs.Screen name="services" options={{ title: 'Dịch vụ' }} />
      <Tabs.Screen name="account" options={{ title: 'Tài khoản' }} />
    </Tabs>
  );
}
