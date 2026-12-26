import { Redirect, useLocalSearchParams, usePathname } from 'expo-router';
import { type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';

import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { EmptyState, ui } from '@/components/passenger/PassengerUI';
import { useThemeTokens } from '@/design-system';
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
  const { colors } = useThemeTokens();
  const status = useAuth(state => state.status);
  const mode = useAuth(state => state.mode);
  const session = useAuth(state => state.session);
  const offlineResumedSession = useAuth(state => state.offlineResumedSession);
  const offlineAuthority = useAuth(state => state.offlineAuthority);
  const path = usePathname();
  const params = useLocalSearchParams<{ bookingId?: string | string[] }>();
  const rawBookingId = Array.isArray(params.bookingId) ? params.bookingId[0] : params.bookingId;

  const decision = resolvePassengerGuardDecision(status, session, undefined, {
    mode,
    offlineResumedSession,
    offlineAuthority,
  });
  if (decision === 'loading') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.accent} accessibilityLabel="Đang khôi phục phiên" />
      </View>
    );
  }
  if (decision === 'restore-unavailable') {
    return <SessionRestoreUnavailableView tone={colors.scheme === 'dark' ? 'dark' : 'light'} />;
  }
  if (decision === 'login') {
    const loginState = status === 'authenticated' ? 'expired' : status;
    return <Redirect href={loginLink(loginState, path, rawBookingId)} />;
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
