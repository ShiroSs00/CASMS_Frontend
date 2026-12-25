import * as SplashScreen from 'expo-splash-screen';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PulseBeacon } from '@/components/motion/MotionPrimitives';
import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { motion } from '@/constants/motion';
import { darkColors, radii, space, typography } from '@/design-system';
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
      <View style={styles.ambientRingOuter} accessible={false} pointerEvents="none" />
      <View style={styles.ambientRingInner} accessible={false} pointerEvents="none" />
      <View style={styles.center}>
        <VoyageEntrance variant="scale" duration={motion.splashLogo}>
          <View style={styles.brand}>
            <OceVieBrand variant="stacked" />
            <View style={styles.goldRule} accessible={false} />
          </View>
        </VoyageEntrance>
        <View
          style={styles.status}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Đang mở ứng dụng"
          accessibilityLiveRegion="polite"
          accessibilityState={{ busy: true }}>
          <PulseBeacon color={darkColors.accentGold} size={7} active />
          <Text style={styles.caption}>Đang mở ứng dụng…</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: darkColors.background,
    overflow: 'hidden',
  },
  ambientRingOuter: {
    position: 'absolute',
    width: 440,
    height: 440,
    borderRadius: 220,
    borderWidth: 1,
    borderColor: 'rgba(226, 190, 76, 0.14)',
    top: '18%',
    alignSelf: 'center',
  },
  ambientRingInner: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
    borderWidth: 1,
    borderColor: 'rgba(95, 198, 204, 0.16)',
    top: '26%',
    alignSelf: 'center',
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: space.xl,
    gap: space.xxl,
  },
  brand: {
    alignItems: 'center',
    gap: space.sm,
  },
  goldRule: {
    width: 44,
    height: 2,
    borderRadius: 1,
    backgroundColor: darkColors.accentGold,
    opacity: 0.9,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    minHeight: 32,
    paddingHorizontal: space.md,
    paddingVertical: space.xxs + 2,
    borderRadius: radii.pill,
    backgroundColor: darkColors.glassSurface,
    borderWidth: 1,
    borderColor: darkColors.glassBorder,
  },
  caption: {
    ...typography.caption,
    color: darkColors.textSecondary,
    textAlign: 'center',
  },
});
