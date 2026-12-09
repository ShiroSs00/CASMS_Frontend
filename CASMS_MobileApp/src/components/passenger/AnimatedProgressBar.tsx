import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { motion } from '@/constants/motion';
import { brand, lightTheme } from '@/constants/ocevie';

import { useMotionPreference } from './useMotionPreference';

/**
 * Transform-based (scaleX) Reanimated progress bar (MOTION-F02):
 * - Runs on the UI thread with zero per-frame layout passes.
 * - Left-aligned transformOrigin with outer-track clipping for clean rounded ends.
 * - Never animates unknown values from zero; respects reduced motion and cancels on unmount.
 */
export function AnimatedProgressBar({
  ratio,
  color = brand.teal,
  trackColor = lightTheme.surfaceHover,
  height = 6,
  accessibilityLabel,
}: {
  ratio: number;
  color?: string;
  trackColor?: string;
  height?: number;
  accessibilityLabel?: string;
}) {
  const reduced = useMotionPreference();
  const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  const progress = useSharedValue(clamped);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(progress);
      progress.set(clamped);
    } else {
      progress.set(
        withTiming(clamped, {
          duration: motion.progress,
          easing: Easing.bezier(...motion.easeOut),
        }),
      );
    }
    return () => {
      cancelAnimation(progress);
    };
  }, [clamped, progress, reduced]);

  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: progress.get() }],
  }));

  return (
    <View
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? 'progressbar' : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={
        accessibilityLabel
          ? { min: 0, max: 100, now: Math.round(clamped * 100) }
          : undefined
      }
      style={[styles.track, { height, borderRadius: height / 2, backgroundColor: trackColor }]}>
      <Animated.View
        style={[
          styles.fill,
          { height, borderRadius: height / 2, backgroundColor: color },
          fillStyle,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    overflow: 'hidden',
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: '100%',
    transformOrigin: 'left',
  },
});
