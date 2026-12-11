import * as SplashScreen from 'expo-splash-screen';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { motion } from '@/constants/motion';
import { appEntryTokens as entry } from '@/constants/ocevie';
import { useAuth } from '@/features/auth/session-store';
import { SessionRestoreUnavailableView } from './SessionRestoreUnavailableView';

export function PassengerLaunchScreen({ restoringOnly = false }: { restoringOnly?: boolean }) {
  const status = useAuth(state => state.status);

  useEffect(() => {
    if (status === 'restoring' || status === 'restore-unavailable' || restoringOnly) return;
    router.replace(status === 'authenticated'
      ? '/loading'
      : { pathname: '/login', params: { state: status } });
  }, [status, restoringOnly]);

  if (status === 'restore-unavailable') {
    return <SessionRestoreUnavailableView tone="dark" />;
  }

  return (
    <SafeAreaView
      style={styles.screen}
      onLayout={() => {
        void SplashScreen.hideAsync().catch(console.warn);
      }}>
      <View style={styles.center}>
        <VoyageEntrance variant="scale" duration={motion.splashLogo}>
          <View style={styles.brand}>
            <OceVieBrand variant="stacked" />
          </View>
        </VoyageEntrance>
        <View
          style={styles.status}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Đang mở ứng dụng"
          accessibilityLiveRegion="polite"
          accessibilityState={{ busy: true }}>
          <ActivityIndicator size="small" color={entry.loading.onDark} accessible={false} />
          <Text style={styles.caption}>Đang mở ứng dụng…</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: entry.background.dark,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: entry.spacing.screenX,
    gap: 32,
  },
  brand: {
    alignItems: 'center',
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 24,
  },
  caption: {
    ...entry.typography.caption,
    color: entry.text.onDarkSecondary,
    textAlign: 'center',
  },
});
