import { type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { brand, controls, spacing } from '@/constants/ocevie';

export type OceVieSurfaceVariant =
  | 'voyage-hero'
  | 'passenger-identity'
  | 'premium-feature'
  | 'financial-overview'
  | 'ship-explorer';

const surfacePalette: Record<OceVieSurfaceVariant, { background: string; border: string; accent: string; wave: string }> = {
  'voyage-hero': {
    background: brand.navy,
    border: '#173E63',
    accent: brand.gold,
    wave: brand.tealLight,
  },
  'passenger-identity': {
    background: brand.midnight,
    border: '#163854',
    accent: brand.gold,
    wave: brand.tealLight,
  },
  'premium-feature': {
    background: brand.navy,
    border: '#1B496E',
    accent: brand.gold,
    wave: brand.tealLight,
  },
  'financial-overview': {
    background: brand.midnight,
    border: '#163854',
    accent: brand.gold,
    wave: brand.tealLight,
  },
  'ship-explorer': {
    background: brand.midnight,
    border: '#1B496E',
    accent: brand.tealLight,
    wave: brand.gold,
  },
};

/**
 * OceVie Vietnamese Maritime Luxury signature surface.
 * Uses subtle static SVG wave, horizon, and Dong Son geometric arc motifs
 * strictly as low-contrast decoration without altering the official OceVie logo.
 */
export function OceVieSignatureSurface({
  variant = 'passenger-identity',
  children,
  style,
}: {
  variant?: OceVieSurfaceVariant;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = surfacePalette[variant];

  return (
    <View
      style={[
        styles.surface,
        { backgroundColor: palette.background, borderColor: palette.border },
        style,
      ]}>
      <View style={styles.motifWrap} pointerEvents="none" accessible={false}>
        <Svg width="100%" height="100%" viewBox="0 0 360 180" preserveAspectRatio="xMaxYMid slice">
          <Circle cx="332" cy="24" r="64" stroke={palette.accent} strokeWidth="1" strokeOpacity="0.14" fill="none" />
          <Circle cx="332" cy="24" r="44" stroke={palette.accent} strokeWidth="0.8" strokeOpacity="0.12" strokeDasharray="3 5" fill="none" />
          <Path
            d="M0 142 C 72 126, 138 158, 210 142 C 268 128, 316 144, 360 132"
            stroke={palette.wave}
            strokeWidth="1.2"
            strokeOpacity="0.16"
            fill="none"
          />
          <Path
            d="M0 158 C 84 146, 152 172, 232 156 C 288 144, 326 156, 360 148"
            stroke={palette.accent}
            strokeWidth="0.9"
            strokeOpacity="0.12"
            fill="none"
          />
        </Svg>
      </View>
      <View style={styles.content}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  surface: {
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  motifWrap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
});
