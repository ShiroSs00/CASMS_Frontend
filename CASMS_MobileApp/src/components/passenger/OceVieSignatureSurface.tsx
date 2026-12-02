import { type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, G, Line, Path } from 'react-native-svg';

import { brand, controls, spacing } from '@/constants/ocevie';

export type OceVieSurfaceVariant =
  | 'voyage-hero'
  | 'passenger-identity'
  | 'premium-feature'
  | 'financial-overview'
  | 'ship-explorer';

const surfacePalette: Record<
  OceVieSurfaceVariant,
  { background: string; border: string; accent: string; wave: string; route: boolean }
> = {
  'voyage-hero': {
    background: brand.navy,
    border: '#173E63',
    accent: brand.gold,
    wave: brand.tealLight,
    route: true,
  },
  'passenger-identity': {
    background: brand.midnight,
    border: '#163854',
    accent: brand.gold,
    wave: brand.tealLight,
    route: false,
  },
  'premium-feature': {
    background: brand.navy,
    border: '#1B496E',
    accent: brand.gold,
    wave: brand.tealLight,
    route: true,
  },
  'financial-overview': {
    background: brand.midnight,
    border: '#163854',
    accent: brand.gold,
    wave: brand.tealLight,
    route: false,
  },
  'ship-explorer': {
    background: brand.midnight,
    border: '#1B496E',
    accent: brand.tealLight,
    wave: brand.gold,
    route: true,
  },
};

const DONG_SON_RAYS = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330] as const;

/**
 * OceVie Vietnamese Maritime Luxury signature surface.
 * Uses subtle static SVG waves, horizon, maritime route, and Dong Son geometric motifs
 * strictly as low-contrast decoration without altering the official OceVie logo.
 */
export function OceVieSignatureSurface({
  variant = 'passenger-identity',
  compact = false,
  children,
  style,
}: {
  variant?: OceVieSurfaceVariant;
  compact?: boolean;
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
          {/* Dong Son bronze drum inspired concentric rings & subtle radial ticks */}
          <Circle cx="326" cy="28" r="70" stroke={palette.accent} strokeWidth="0.9" strokeOpacity="0.13" fill="none" />
          <Circle cx="326" cy="28" r="52" stroke={palette.accent} strokeWidth="0.8" strokeOpacity="0.11" strokeDasharray="3 5" fill="none" />
          <Circle cx="326" cy="28" r="34" stroke={palette.accent} strokeWidth="0.8" strokeOpacity="0.12" fill="none" />
          <G stroke={palette.accent} strokeWidth="0.7" strokeOpacity="0.1">
            {DONG_SON_RAYS.map(deg => {
              const rad = (deg * Math.PI) / 180;
              return (
                <Line
                  key={deg}
                  x1={326 + Math.cos(rad) * 38}
                  y1={28 + Math.sin(rad) * 38}
                  x2={326 + Math.cos(rad) * 48}
                  y2={28 + Math.sin(rad) * 48}
                />
              );
            })}
          </G>

          {/* Subtle maritime horizon */}
          <Line x1="0" y1="126" x2="360" y2="126" stroke={palette.accent} strokeWidth="0.6" strokeOpacity="0.1" />

          {/* Optional dashed maritime voyage route with port nodes */}
          {palette.route && (
            <G>
              <Path
                d="M18 118 Q 112 88, 194 106 T 332 68"
                stroke={palette.accent}
                strokeWidth="0.9"
                strokeOpacity="0.14"
                strokeDasharray="4 6"
                fill="none"
              />
              <Circle cx="194" cy="106" r="2.5" fill={palette.accent} fillOpacity="0.18" />
              <Circle cx="332" cy="68" r="3" fill={palette.wave} fillOpacity="0.2" />
            </G>
          )}

          {/* Layered calm ocean waves */}
          <Path
            d="M0 142 C 72 126, 138 158, 210 142 C 268 128, 316 144, 360 132"
            stroke={palette.wave}
            strokeWidth="1.1"
            strokeOpacity="0.15"
            fill="none"
          />
          <Path
            d="M0 158 C 84 146, 152 172, 232 156 C 288 144, 326 156, 360 148"
            stroke={palette.accent}
            strokeWidth="0.85"
            strokeOpacity="0.11"
            fill="none"
          />
        </Svg>
      </View>
      <View style={[styles.content, compact && styles.contentCompact]}>{children}</View>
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
  contentCompact: {
    padding: spacing.md,
    gap: spacing.sm,
  },
});
