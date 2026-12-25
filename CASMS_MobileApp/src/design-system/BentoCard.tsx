import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useMemo } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { Easing, FadeInDown, LinearTransition } from 'react-native-reanimated';

import { TactilePressable } from '@/components/motion/MotionPrimitives';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { motion, staggerDelay } from '@/constants/motion';

import { useThemeTokens } from './ThemeContext';

export type BentoCardVariant = 'default' | 'glass' | 'hero' | 'tinted';
export type BentoDensity = 'spacious' | 'compact';

const EASE_OUT = Easing.bezier(...motion.easeOut);
const SPRING_LAYOUT = LinearTransition.springify().damping(20).stiffness(200);

/**
 * Flagship performance-safe Bento Grid card.
 *
 * - Fixes Android Light Mode double-frame halo: uses a single crisp opaque surface
 *   (`colors.surface` in Light, `colors.surfaceElevated` in Dark) + 1px hairline border
 *   instead of stacking Android `elevation` over translucent rgba.
 * - `variant="hero"` renders a rich maritime `LinearGradient` with a subtle champagne-gold
 *   top accent hairline.
 * - Supports optional staggered `FadeInDown` entrance & `LinearTransition.springify()` layout
 *   animations, respecting system Reduced Motion.
 * - NEVER mounts real-time `BlurView` inside ScrollView / FlatList items.
 */
export function BentoCard({
  children,
  variant = 'glass',
  density = 'spacious',
  onPress,
  disabled = false,
  accessibilityLabel,
  staggerIndex,
  animateLayout = false,
  style,
}: {
  children: ReactNode;
  variant?: BentoCardVariant;
  density?: BentoDensity;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  /** Optional index for staggered FadeInDown entrance (skipped when Reduced Motion is active). */
  staggerIndex?: number;
  /** Enables Reanimated LinearTransition.springify() for dynamic expand/filter reflows. */
  animateLayout?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, radii, space, elevation } = useThemeTokens();
  const reduced = useMotionPreference();
  const isDark = colors.scheme === 'dark';

  const entering = useMemo(() => {
    if (reduced || staggerIndex === undefined) return undefined;
    return FadeInDown.duration(260).delay(staggerDelay(staggerIndex, 40, 200)).easing(EASE_OUT);
  }, [reduced, staggerIndex]);

  const layoutAnim = !reduced && animateLayout ? SPRING_LAYOUT : undefined;

  const padding = density === 'compact' ? space.md : space.lg;
  const gap = density === 'compact' ? space.xs : space.sm;
  const radius = variant === 'hero' ? radii.bento : radii.lg;

  const isHero = variant === 'hero';
  const surfaceStyle: ViewStyle = isHero
    ? {
        backgroundColor: colors.heroSurface,
        borderColor: colors.heroBorder,
        ...elevation.bento,
      }
    : variant === 'tinted'
      ? {
          backgroundColor: colors.accentSoft,
          borderColor: isDark ? colors.glassBorder : colors.border,
          ...elevation.none,
        }
      : {
          // Single crisp surface eliminates Android translucent-rgba + elevation inner box bleed
          backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
          borderColor: isDark ? colors.glassBorder : colors.border,
          ...(variant === 'glass' ? elevation.bento : elevation.card),
        };

  const innerContent = isHero ? (
    <LinearGradient
      colors={colors.heroGradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.heroGradient, { padding, gap }]}>
      <View
        accessible={false}
        pointerEvents="none"
        style={[styles.goldTopHairline, { backgroundColor: colors.accentGold }]}
      />
      {children}
    </LinearGradient>
  ) : (
    children
  );

  const frameStyle: StyleProp<ViewStyle> = [
    styles.base,
    {
      borderRadius: radius,
      ...(isHero ? {} : { padding, gap }),
    },
    surfaceStyle,
    style,
  ];

  const cardNode = onPress ? (
    <TactilePressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      scaleTo={motion.pressScale}
      haptic="selection"
      onPress={onPress}
      style={frameStyle}>
      {innerContent}
    </TactilePressable>
  ) : (
    <View style={frameStyle} accessibilityLabel={accessibilityLabel}>
      {innerContent}
    </View>
  );

  if (entering || layoutAnim) {
    return (
      <Animated.View entering={entering} layout={layoutAnim}>
        {cardNode}
      </Animated.View>
    );
  }

  return cardNode;
}

/**
 * Two-column Bento Grid row helper with consistent 12px gutter.
 */
export function BentoRow({
  children,
  gap = 12,
  style,
}: {
  children: ReactNode;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.row, { gap }, style]}>{children}</View>;
}

/**
 * Flex cell inside a BentoRow (`flex` controls proportional span, e.g. 1:1 or 2:1).
 */
export function BentoCell({
  children,
  span = 1,
  style,
}: {
  children: ReactNode;
  span?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[{ flex: span, minWidth: 0 }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  heroGradient: {
    position: 'relative',
    width: '100%',
  },
  goldTopHairline: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 1.5,
    opacity: 0.55,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    width: '100%',
  },
});
