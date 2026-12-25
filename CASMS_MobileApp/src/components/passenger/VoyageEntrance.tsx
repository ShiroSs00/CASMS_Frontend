import { type ReactNode, useEffect, useRef } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { motion } from '@/constants/motion';
import { useMotionPreference } from './useMotionPreference';

/**
 * UI-thread choreographed entrance; never strands content hidden if interrupted on mount.
 * Supports `slide` (12px calibrated glide), `hero` (16px + subtle 0.985 lift), and `scale` (emblem reveal).
 */
export function VoyageEntrance({
  children,
  delay = 0,
  duration = motion.entrance,
  variant = 'slide',
  style,
}: {
  children: ReactNode;
  delay?: number;
  duration?: number;
  variant?: 'slide' | 'scale' | 'hero';
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useMotionPreference();
  const completed = useRef(reduced);
  const progress = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(progress);
      progress.set(1);
      completed.current = true;
      return;
    }
    if (completed.current) return;
    const clampedDelay = Math.max(0, Math.min(delay, motion.staggerCap));
    const resolvedDuration = variant === 'hero' ? Math.max(duration, motion.heroEntrance) : duration;
    const timing = withTiming(1, { duration: resolvedDuration, easing: Easing.bezier(...motion.easeOut) });
    progress.set(clampedDelay > 0 ? withDelay(clampedDelay, timing) : timing);
    let active = true;
    return () => {
      active = false;
      cancelAnimation(progress);
      if (!active && progress.get() >= 0.99) {
        completed.current = true;
      }
    };
  }, [delay, duration, progress, reduced, variant]);

  const animatedStyle = useAnimatedStyle(() => {
    const value = progress.get();
    if (variant === 'scale') {
      const scale = reduced ? 1 : motion.splashScaleFrom + (1 - motion.splashScaleFrom) * value;
      return { width: '100%', opacity: value, transform: [{ scale }] };
    }
    if (variant === 'hero') {
      const translateY = reduced ? 0 : (1 - value) * motion.heroOffsetY;
      const scale = reduced ? 1 : 0.985 + 0.015 * value;
      return { width: '100%', opacity: value, transform: [{ translateY }, { scale }] };
    }
    const translateY = reduced ? 0 : (1 - value) * motion.entranceOffsetY;
    return { width: '100%', opacity: value, transform: [{ translateY }] };
  });

  return <Animated.View style={[animatedStyle, style]}>{children}</Animated.View>;
}
