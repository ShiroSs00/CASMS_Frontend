import { type ReactNode } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { TactilePressable } from '@/components/motion/MotionPrimitives';
import { motion } from '@/constants/motion';

import { useThemeTokens } from './ThemeContext';

export type BentoCardVariant = 'default' | 'glass' | 'hero' | 'tinted';
export type BentoDensity = 'spacious' | 'compact';

/**
 * Performance-safe Bento Grid card for ScrollView / FlatList items.
 *
 * Guardrail: NEVER mounts a real-time BlurView. Simulates subtle glassmorphism
 * using semi-transparent rgba backgrounds, 1px translucent borders, and soft shadows.
 * Supports spacious Customer rhythm and compact POS density.
 */
export function BentoCard({
  children,
  variant = 'glass',
  density = 'spacious',
  onPress,
  disabled = false,
  accessibilityLabel,
  style,
}: {
  children: ReactNode;
  variant?: BentoCardVariant;
  density?: BentoDensity;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, radii, space, elevation } = useThemeTokens();

  const surfaceStyle: ViewStyle =
    variant === 'hero'
      ? {
          backgroundColor: colors.heroSurface,
          borderColor: colors.heroBorder,
          ...elevation.bento,
        }
      : variant === 'tinted'
        ? {
            backgroundColor: colors.accentSoft,
            borderColor: colors.glassBorder,
            ...elevation.none,
          }
        : variant === 'default'
          ? {
              backgroundColor: colors.surface,
              borderColor: colors.divider,
              ...elevation.card,
            }
          : {
              // Simulated glass: translucent rgba + 1px hairline border + soft depth
              backgroundColor: colors.glassSurface,
              borderColor: colors.glassBorder,
              ...elevation.bento,
            };

  const cardStyle: StyleProp<ViewStyle> = [
    styles.base,
    {
      borderRadius: variant === 'hero' ? radii.bento : radii.lg,
      padding: density === 'compact' ? space.md : space.lg,
      gap: density === 'compact' ? space.xs : space.sm,
    },
    surfaceStyle,
    style,
  ];

  if (onPress) {
    return (
      <TactilePressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        disabled={disabled}
        scaleTo={motion.cardPressScale}
        haptic="selection"
        onPress={onPress}
        style={cardStyle}>
        {children}
      </TactilePressable>
    );
  }

  return (
    <View style={cardStyle} accessibilityLabel={accessibilityLabel}>
      {children}
    </View>
  );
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
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    width: '100%',
  },
});
