import { type ReactNode, useEffect, useRef } from 'react';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { motion } from '@/constants/motion';
import { useMotionPreference } from './useMotionPreference';

/** UI-thread opacity/transform entrance; never strands content hidden if interrupted on mount. */
export function VoyageEntrance({ children, delay = 0, duration = motion.entrance, variant = 'slide' }: {
  children: ReactNode;
  delay?: number;
  duration?: number;
  variant?: 'slide' | 'scale';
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
    const clampedDelay = Math.max(0, Math.min(delay, 120));
    const timing = withTiming(1, { duration, easing: Easing.bezier(...motion.easeOut) });
    progress.set(clampedDelay > 0 ? withDelay(clampedDelay, timing) : timing);
    let active = true;
    return () => {
      active = false;
      cancelAnimation(progress);
      // If cleaned up before reaching 1 (e.g. StrictMode remount), leave completed=false so next mount completes.
      if (!active && progress.get() >= 0.99) {
        completed.current = true;
      }
    };
  }, [delay, duration, progress, reduced]);

  const animatedStyle = useAnimatedStyle(() => {
    const value = progress.get();
    if (variant === 'scale') {
      const scale = reduced ? 1 : motion.splashScaleFrom + (1 - motion.splashScaleFrom) * value;
      return { width: '100%', opacity: value, transform: [{ scale }] };
    }
    const translateY = reduced ? 0 : (1 - value) * 8;
    return { width: '100%', opacity: value, transform: [{ translateY }] };
  });

  return <Animated.View style={animatedStyle}>{children}</Animated.View>;
}
