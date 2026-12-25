import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { type ReactNode } from 'react';
import { Platform, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { useThemeTokens } from './ThemeContext';

/**
 * Static floating Glassmorphism surface for bottom tab bars, sticky headers,
 * modals, and bottom sheets ONLY.
 *
 * Performance Guardrails:
 * - NEVER use inside FlatList / FlashList / ScrollView rows (use `BentoCard` instead).
 * - iOS (when Liquid Glass is available): renders native `GlassView` with `regular` style.
 * - Android & non-Liquid-Glass iOS/Web: renders clean high-opacity translucent fallback
 *   (`0.90` alpha) + 1px hairline border to avoid Android real-time blur jank/artifacts.
 */
export function GlassContainer({
  children,
  radius = 20,
  elevated = true,
  style,
}: {
  children: ReactNode;
  radius?: number;
  elevated?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, elevation } = useThemeTokens();
  const useNativeIosGlass = Platform.OS === 'ios' && isLiquidGlassAvailable();

  const sharedFrame: StyleProp<ViewStyle> = [
    styles.base,
    {
      borderRadius: radius,
      borderColor: colors.glassBorder,
    },
    elevated ? elevation.floating : undefined,
    style,
  ];

  if (useNativeIosGlass) {
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme={colors.scheme}
        style={sharedFrame}>
        {children}
      </GlassView>
    );
  }

  return (
    <View
      style={[
        sharedFrame,
        { backgroundColor: colors.glassSurfaceFallback },
      ]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
});
