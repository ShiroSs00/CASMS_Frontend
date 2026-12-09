import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { motion } from '@/constants/motion';
import { statusColors } from '@/constants/ocevie';

import { useMotionPreference } from './useMotionPreference';

/**
 * Restrained SVG checkmark feedback for authoritatively confirmed outcomes
 * (BoardingReady, confirmed POS sale receipt, confirmed card issuance).
 * Plays once on mount when animate=true; static fallback under reduced motion.
 */
export function VerifiedSuccessBadge({
  size = 24,
  animate = true,
  color = statusColors.success.foreground,
  backgroundColor = statusColors.success.background,
}: {
  size?: number;
  animate?: boolean;
  color?: string;
  backgroundColor?: string;
}) {
  const reduced = useMotionPreference();
  const shouldAnimate = animate && !reduced;
  const played = useRef(!shouldAnimate);
  const progress = useSharedValue(shouldAnimate ? 0 : 1);

  useEffect(() => {
    if (!shouldAnimate) {
      cancelAnimation(progress);
      progress.set(1);
      played.current = true;
      return;
    }
    if (played.current) return;
    progress.set(
      withTiming(1, {
        duration: motion.confirmed,
        easing: Easing.bezier(...motion.easeOut),
      }),
    );
    played.current = true;
    return () => {
      cancelAnimation(progress);
    };
  }, [progress, shouldAnimate]);

  const animatedStyle = useAnimatedStyle(() => {
    const v = progress.get();
    return {
      opacity: v,
      transform: [{ scale: 0.9 + 0.1 * v }],
    };
  });

  const iconSize = Math.round(size * 0.6);

  return (
    <Animated.View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: size / 2, backgroundColor },
        animatedStyle,
      ]}>
      <View style={styles.svgWrap}>
        <Svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
          <Path
            d="M5 13l4 4L19 7"
            stroke={color}
            strokeWidth={2.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  svgWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
