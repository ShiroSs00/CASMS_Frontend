import { MotionPreferenceProvider, useMotionPreference } from '@/components/passenger/useMotionPreference';
import { Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState, Platform, ScrollView } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { EmptyState, ui } from '@/components/passenger/PassengerUI';
import { darkColors, DesignSystemProvider, useDesignSystem } from '@/design-system';
import { queryClient } from '@/lib/query-client';
import { syncAppQueryFocus } from '@/lib/app-query-focus';
import { authActions } from '@/features/auth/session-store';
import {
  handleAppForegroundResume,
  initializeOfflineRuntime,
  probeBackendConnectivity,
  startConnectivityMonitor,
  stopConnectivityMonitor,
} from '@/features/offline-clean-core/offline-lifecycle';
import { usePassengerNavigationLifecycle } from '@/hooks/use-passenger-navigation';
import { apiConfiguration } from '@/lib/api';

void SplashScreen.preventAutoHideAsync().catch(console.warn);

export default function RootLayout() {
  if (apiConfiguration.error) {
    return <PassengerScaffold title="Kết nối OceVie">
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={ui.content}>
        <EmptyState title="Chưa thể kết nối" description="Địa chỉ máy chủ chưa được cấu hình đúng. Vui lòng liên hệ đội ngũ hỗ trợ để kiểm tra bản ứng dụng." />
      </ScrollView>
    </PassengerScaffold>;
  }
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <DesignSystemProvider>
        <MotionPreferenceProvider><RootContent /></MotionPreferenceProvider>
      </DesignSystemProvider>
    </GestureHandlerRootView>
  );
}

function RootContent() {
  const reduced = useMotionPreference();
  usePassengerNavigationLifecycle();
  useEffect(() => {
    void initializeOfflineRuntime();
    void probeBackendConnectivity();
    startConnectivityMonitor();
    void authActions.restore();
    syncAppQueryFocus(AppState.currentState, Platform.OS);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void handleAppForegroundResume();
      }
      syncAppQueryFocus(state, Platform.OS);
    });
    return () => {
      stopConnectivityMonitor();
      subscription.remove();
    };
  }, []);

  const pathname = usePathname();
  const { scheme, tokens } = useDesignSystem();
  const darkEntry = pathname === '/' || pathname === '/splash' || pathname === '/loading' || pathname === '/login';
  const statusBarStyle = darkEntry || scheme === 'dark' ? 'light' : 'dark';
  const screenCanvas = tokens.colors.background;
  const darkCanvas = darkColors.background;
  const fadeAnimation = reduced ? 'none' : 'fade';

  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style={statusBarStyle} />
      <Stack screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: darkEntry ? darkCanvas : screenCanvas },
        animation: reduced ? 'none' : 'slide_from_right',
      }}>
        <Stack.Screen
          name="index"
          options={{ animation: 'none', contentStyle: { backgroundColor: darkCanvas } }}
        />
        <Stack.Screen
          name="splash"
          options={{ animation: 'none', gestureEnabled: false, contentStyle: { backgroundColor: darkCanvas } }}
        />
        <Stack.Screen
          name="login"
          options={{ animation: fadeAnimation, gestureEnabled: false, contentStyle: { backgroundColor: darkCanvas } }}
        />
        <Stack.Screen
          name="loading"
          options={{ animation: fadeAnimation, gestureEnabled: false, contentStyle: { backgroundColor: darkCanvas } }}
        />
        <Stack.Screen
          name="select-voyage"
          options={{ animation: fadeAnimation, contentStyle: { backgroundColor: screenCanvas } }}
        />
        <Stack.Screen
          name="forgot-password"
          options={{ animation: reduced ? 'none' : 'slide_from_right', contentStyle: { backgroundColor: screenCanvas } }}
        />
        <Stack.Screen
          name="support"
          options={{ animation: reduced ? 'none' : 'slide_from_right', contentStyle: { backgroundColor: screenCanvas } }}
        />
        <Stack.Screen
          name="(passenger)"
          options={{ animation: fadeAnimation, gestureEnabled: false, contentStyle: { backgroundColor: screenCanvas } }}
        />
      </Stack>
    </QueryClientProvider>
  );
}
