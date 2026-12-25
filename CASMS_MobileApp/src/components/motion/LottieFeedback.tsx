import LottieView, { type AnimationObject } from 'lottie-react-native';
import { Platform, StyleSheet, View } from 'react-native';

import emptyCompassSource from '../../assets/lottie/empty-compass.json';
import offlineWaveSource from '../../assets/lottie/offline-wave.json';
import successCheckSource from '../../assets/lottie/success-check.json';
import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { useThemeTokens } from '@/design-system';

export type LottieFeedbackKind = 'success' | 'empty' | 'offline';

const SOURCES: Record<LottieFeedbackKind, AnimationObject> = {
  success: successCheckSource as unknown as AnimationObject,
  empty: emptyCompassSource as unknown as AnimationObject,
  offline: offlineWaveSource as unknown as AnimationObject,
};

const FALLBACK_ICONS: Record<LottieFeedbackKind, MaterialIconName> = {
  success: 'check_circle',
  empty: 'explore',
  offline: 'wifi_off',
};

/**
 * 100% offline local Lottie feedback component for check-in/POS confirmations,
 * empty states, and offline screens.
 * Automatically falls back to a crisp static MaterialIcon when Reduce Motion is enabled or on web.
 */
export function LottieFeedback({
  kind,
  size = 64,
  loop = kind !== 'success',
}: {
  kind: LottieFeedbackKind;
  size?: number;
  loop?: boolean;
}) {
  const reduced = useMotionPreference();
  const { colors } = useThemeTokens();

  if (reduced || Platform.OS === 'web') {
    const iconColor =
      kind === 'success'
        ? colors.status.success.fg
        : colors.accent;
    const bgColor =
      kind === 'success'
        ? colors.status.success.bg
        : colors.accentSoft;
    return (
      <View
        accessible={false}
        style={[
          styles.fallback,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: bgColor },
        ]}>
        <MaterialIcon name={FALLBACK_ICONS[kind]} color={iconColor} size={Math.round(size * 0.5)} />
      </View>
    );
  }

  return (
    <View accessible={false} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <LottieView
        source={SOURCES[kind]}
        autoPlay
        loop={loop}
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
