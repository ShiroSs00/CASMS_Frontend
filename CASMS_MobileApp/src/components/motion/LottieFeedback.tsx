import LottieView, { type AnimationObject } from 'lottie-react-native';
import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import emptyCompassSource from '../../assets/lottie/empty-compass.json';
import ocevieHorizonCheckSource from '../../assets/lottie/ocevie-horizon-check.json';
import offlineWaveSource from '../../assets/lottie/offline-wave.json';
import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { useThemeTokens } from '@/design-system';

export type LottieFeedbackKind = 'success' | 'sync' | 'empty' | 'offline';

const SOURCES: Record<LottieFeedbackKind, AnimationObject> = {
  success: ocevieHorizonCheckSource as unknown as AnimationObject,
  sync: ocevieHorizonCheckSource as unknown as AnimationObject,
  empty: emptyCompassSource as unknown as AnimationObject,
  offline: offlineWaveSource as unknown as AnimationObject,
};

const FALLBACK_ICONS: Record<LottieFeedbackKind, MaterialIconName> = {
  success: 'check_circle',
  sync: 'check_circle',
  empty: 'explore',
  offline: 'wifi_off',
};

/**
 * 100% offline original OceVie Lottie feedback component (M07).
 * - One-shot only for authoritative server confirmations ('success') and completed sync ('sync').
 * - Never autoplays infinite decorative loops on static screens.
 * - Falls back cleanly to a crisp static MaterialIcon when Reduce Motion is enabled or on web.
 * - Resets animation cleanly on unmount.
 */
export function LottieFeedback({
  kind,
  size = 44,
  loop = false,
}: {
  kind: LottieFeedbackKind;
  size?: number;
  loop?: boolean;
}) {
  const reduced = useMotionPreference();
  const { colors } = useThemeTokens();
  const lottieRef = useRef<LottieView>(null);
  const effectiveLoop = kind === 'success' || kind === 'sync' ? false : loop;

  useEffect(() => {
    const ref = lottieRef.current;
    return () => {
      ref?.reset();
    };
  }, []);

  if (reduced || Platform.OS === 'web') {
    const isPositive = kind === 'success' || kind === 'sync';
    const iconColor = isPositive ? colors.status.success.fg : colors.accent;
    const bgColor = isPositive ? colors.status.success.bg : colors.accentSoft;
    return (
      <View
        accessible={false}
        style={[
          styles.fallback,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: bgColor },
        ]}>
        <MaterialIcon name={FALLBACK_ICONS[kind]} color={iconColor} size={Math.round(size * 0.54)} />
      </View>
    );
  }

  return (
    <View accessible={false} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <LottieView
        ref={lottieRef}
        source={SOURCES[kind]}
        autoPlay
        loop={effectiveLoop}
        style={{ width: size, height: size }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
