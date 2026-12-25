import { type ReactNode, useEffect, useState } from 'react';
import {
  type LayoutChangeEvent,
  Pressable,
  type PressableProps,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeInDown,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { motion, staggerDelay } from '@/constants/motion';
import { brand, controls } from '@/constants/ocevie';
import { useThemeTokens } from '@/design-system';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { hapticRecognition, hapticSelection } from '@/lib/haptics';

/**
 * UI-thread tactile pressable with 120ms scale-down (0.97), generous hitSlop,
 * and optional light haptic feedback. Respects Reduce Motion.
 */
export function TactilePressable({
  children,
  style,
  scaleTo = motion.cardPressScale,
  haptic = 'none',
  disabled = false,
  onPress,
  onPressIn,
  onPressOut,
  ...rest
}: PressableProps & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  haptic?: 'none' | 'selection' | 'light';
}) {
  const reduced = useMotionPreference();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (disabled || reduced) {
      cancelAnimation(scale);
      scale.set(1);
    }
    return () => {
      cancelAnimation(scale);
    };
  }, [disabled, reduced, scale]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  return (
    <Animated.View style={animStyle}>
      <Pressable
        disabled={disabled}
        pressRetentionOffset={16}
        onPress={e => {
          if (haptic === 'selection') hapticSelection();
          else if (haptic === 'light') hapticRecognition();
          onPress?.(e);
        }}
        onPressIn={e => {
          if (!reduced && !disabled) {
            scale.set(withTiming(scaleTo, { duration: motion.pressIn, easing: Easing.bezier(...motion.easeOut) }));
          }
          onPressIn?.(e);
        }}
        onPressOut={e => {
          if (!reduced && !disabled) {
            scale.set(withTiming(1, { duration: motion.pressOut, easing: Easing.bezier(...motion.easeOut) }));
          }
          onPressOut?.(e);
        }}
        style={style}
        {...rest}>
        {children}
      </Pressable>
    </Animated.View>
  );
}

/**
 * Subtle UI-thread breathing pulse for active status beacons or splash emblems.
 * Freezes cleanly at 1.0 when Reduce Motion is enabled.
 */
export function PulseBeacon({
  color = brand.gold,
  size = 8,
  active = true,
}: {
  color?: string;
  size?: number;
  active?: boolean;
}) {
  const reduced = useMotionPreference();
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (reduced || !active) {
      cancelAnimation(pulse);
      pulse.set(0);
      return;
    }
    pulse.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: motion.pulseCycle * 0.55, easing: Easing.bezier(...motion.easeOut) }),
          withTiming(0, { duration: motion.pulseCycle * 0.45, easing: Easing.bezier(...motion.easeIn) }),
        ),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(pulse);
  }, [active, pulse, reduced]);

  const haloStyle = useAnimatedStyle(() => ({
    opacity: 0.45 * (1 - pulse.get()),
    transform: [{ scale: 1 + pulse.get() * 1.15 }],
  }));

  return (
    <View style={{ width: size * 2, height: size * 2, alignItems: 'center', justifyContent: 'center' }} accessible={false}>
      {active && !reduced && (
        <Animated.View
          style={[
            {
              position: 'absolute',
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: color,
            },
            haloStyle,
          ]}
        />
      )}
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

/**
 * UI-thread opacity shimmer placeholder (zero layout thrash).
 * Replaces generic ActivityIndicator spinners for luxury loading states.
 */
export function ShimmerBlock({
  height,
  width = '100%',
  radius = 12,
  delay = 0,
  style,
}: {
  height: number;
  width?: number | `${number}%`;
  radius?: number;
  delay?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useThemeTokens();
  const reduced = useMotionPreference();
  const opacity = useSharedValue(reduced ? 0.72 : 0.48);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(opacity);
      opacity.set(0.72);
      return;
    }
    const loop = withRepeat(
      withSequence(
        withTiming(0.88, { duration: motion.shimmerCycle / 2, easing: Easing.bezier(...motion.easeInOut) }),
        withTiming(0.45, { duration: motion.shimmerCycle / 2, easing: Easing.bezier(...motion.easeInOut) }),
      ),
      -1,
      false,
    );
    opacity.set(delay > 0 ? withDelay(delay, loop) : loop);
    return () => cancelAnimation(opacity);
  }, [delay, opacity, reduced]);

  const animStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  return (
    <Animated.View
      accessible={false}
      style={[
        {
          height,
          width,
          borderRadius: radius,
          borderCurve: 'continuous',
          backgroundColor: colors.surfaceMuted,
        },
        animStyle,
        style,
      ]}
    />
  );
}

/**
 * Pre-composed luxury Bento skeleton matching Hero + 2x2 Bento Grid + Spotlight card.
 */
export function VoyageLoadingSkeleton({ label = 'Đang tải dữ liệu…' }: { label?: string }) {
  return (
    <View style={styles.skeletonWrap} accessibilityRole="progressbar" accessibilityLabel={label}>
      <ShimmerBlock height={204} radius={24} />
      <View style={styles.skeletonRow}>
        <ShimmerBlock height={106} radius={20} delay={60} style={{ flex: 1 }} />
        <ShimmerBlock height={106} radius={20} delay={110} style={{ flex: 1 }} />
      </View>
      <View style={styles.skeletonRow}>
        <ShimmerBlock height={106} radius={20} delay={150} style={{ flex: 1 }} />
        <ShimmerBlock height={106} radius={20} delay={190} style={{ flex: 1 }} />
      </View>
      <ShimmerBlock height={96} radius={20} delay={220} />
    </View>
  );
}

/** Shared Reanimated 4 spring layout transition for deck switches, filters, and expandables. */
export const SPRING_LAYOUT_TRANSITION = LinearTransition.springify().damping(20).stiffness(200);

/** Creates a fast, subtle staggered FadeInDown entering animation (respecting Reduced Motion). */
export function createStaggeredEntrance(index: number, reduced = false) {
  if (reduced) return undefined;
  return FadeInDown.duration(260)
    .delay(staggerDelay(index, 40, 200))
    .easing(Easing.bezier(...motion.easeOut));
}

/**
 * Semantic OceVie status pill badge with optional live breathing beacon.
 */
export type StatusPillTone = 'gold' | 'teal' | 'navy' | 'success' | 'warning' | 'error' | 'neutral';

export function StatusPill({
  label,
  tone = 'teal',
  live = false,
}: {
  label: string;
  tone?: StatusPillTone;
  live?: boolean;
}) {
  const { colors } = useThemeTokens();
  const palette =
    tone === 'gold'
      ? { bg: colors.accentGoldSoft, fg: colors.accentGoldText, border: colors.accentGold, dot: colors.accentGold }
      : tone === 'teal'
        ? { bg: colors.accentSoft, fg: colors.accent, border: colors.glassBorder, dot: colors.accent }
        : tone === 'navy'
          ? colors.status.neutral
          : colors.status[tone];

  return (
    <View style={[styles.pill, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      {live && <PulseBeacon color={palette.dot} size={6} active />}
      <Text style={[styles.pillText, { color: palette.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/**
 * Animated sliding segmented control — measures each segment once via onLayout,
 * then glides the active pill smoothly on the UI thread with EASE_IN_OUT + haptics.
 */
export function SlidingSegmentedControl<T extends string>({
  items,
  selected,
  onSelect,
  tone = 'light',
}: {
  items: readonly { key: T; label: string }[];
  selected: T;
  onSelect: (key: T) => void;
  tone?: 'light' | 'navy';
}) {
  const { colors } = useThemeTokens();
  const reduced = useMotionPreference();
  const [layouts, setLayouts] = useState<Record<string, { x: number; width: number }>>({});
  const pillX = useSharedValue(0);
  const pillW = useSharedValue(0);
  const initialized = useSharedValue(false);

  const activeLayout = layouts[selected];

  useEffect(() => {
    if (!activeLayout) return;
    if (reduced || !initialized.get()) {
      pillX.set(activeLayout.x);
      pillW.set(activeLayout.width);
      initialized.set(true);
      return;
    }
    const cfg = { duration: motion.segmented, easing: Easing.bezier(...motion.easeInOut) };
    pillX.set(withTiming(activeLayout.x, cfg));
    pillW.set(withTiming(activeLayout.width, cfg));
  }, [activeLayout, initialized, pillW, pillX, reduced]);

  const indicatorStyle = useAnimatedStyle(() => ({
    opacity: pillW.get() > 0 ? 1 : 0,
    transform: [{ translateX: pillX.get() }],
    width: pillW.get(),
  }));

  function handleSegmentLayout(key: string, event: LayoutChangeEvent) {
    const { x, width } = event.nativeEvent.layout;
    setLayouts(prev => {
      const existing = prev[key];
      if (existing && Math.abs(existing.x - x) < 0.5 && Math.abs(existing.width - width) < 0.5) {
        return prev;
      }
      return { ...prev, [key]: { x, width } };
    });
  }

  return (
    <View
      style={[
        styles.segmentTrack,
        tone === 'navy'
          ? styles.segmentTrackNavy
          : { backgroundColor: colors.surfaceMuted, borderColor: colors.divider },
      ]}
      accessibilityRole="tablist">
      <Animated.View
        pointerEvents="none"
        style={[
          styles.segmentPill,
          tone === 'navy'
            ? { backgroundColor: colors.accentGold }
            : [styles.segmentPillLight, { backgroundColor: colors.primaryAction }],
          indicatorStyle,
        ]}
      />
      {items.map(item => {
        const active = item.key === selected;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            hitSlop={4}
            onLayout={e => handleSegmentLayout(item.key, e)}
            onPress={() => {
              if (!active) {
                hapticSelection();
                onSelect(item.key);
              }
            }}
            style={styles.segmentItem}>
            <Text
              numberOfLines={1}
              style={[
                styles.segmentLabel,
                {
                  color:
                    tone === 'navy'
                      ? (active ? '#061523' : colors.textOnHeroSecondary)
                      : (active ? colors.primaryActionText : colors.textSecondary),
                  fontWeight: active ? '700' : '600',
                },
              ]}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Helper to expose clamped stagger for sections without importing motion directly.
 */
export { staggerDelay };

const styles = StyleSheet.create({
  skeletonWrap: { gap: 16 },
  skeletonRow: { flexDirection: 'row', gap: 12 },
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  segmentTrack: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: controls.radius,
    borderCurve: 'continuous',
    padding: 4,
    borderWidth: 1,
  },
  segmentTrackNavy: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  segmentPill: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    left: 0,
    borderRadius: controls.radius - 3,
    borderCurve: 'continuous',
  },
  segmentPillLight: {
    shadowColor: brand.midnight,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 2,
  },
  segmentItem: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    zIndex: 1,
  },
  segmentLabel: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
});
