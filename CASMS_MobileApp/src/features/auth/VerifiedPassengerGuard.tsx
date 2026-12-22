import { Redirect, usePathname } from 'expo-router';
import { type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';

import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { EmptyState, ui } from '@/components/passenger/PassengerUI';
import { passengerLightColors as colors } from '@/constants/passenger-light-theme';
import { SessionRestoreUnavailableView } from '@/features/launch/SessionRestoreUnavailableView';
import { useAuth } from './session-store';
import { loginLink } from './workspace-navigation';
import { resolvePassengerGuardDecision, type PassengerGuardDecision } from './passenger-guard-decision';

export { resolvePassengerGuardDecision, type PassengerGuardDecision };

/**
 * Reusable Expo Router boundary that verifies authentication, unexpired JWT,
 * and PASSENGER role BEFORE mounting any business screen or data hook.
 */
export function VerifiedPassengerGuard({ children }: { children: ReactNode }) {
  const status = useAuth(state => state.status);
  const mode = useAuth(state => state.mode);
  const session = useAuth(state => state.session);
  const offlineResumedSession = useAuth(state => state.offlineResumedSession);
  const offlineAuthority = useAuth(state => state.offlineAuthority);
  const path = usePathname();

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
  if (decision === 'non-passenger') {
    return <Redirect href="/loading" />;
  }
  return <>{children}</>;
}

export function DeferredFeatureScreen({ title, description }: { title: string; description: string }) {
  return (
    <VerifiedPassengerGuard>
      <PassengerScaffold title={title} detail>
        <ScrollView contentContainerStyle={ui.content}>
          <EmptyState title="Tính năng chưa khả dụng" description={description} />
        </ScrollView>
      </PassengerScaffold>
    </VerifiedPassengerGuard>
  );
}
