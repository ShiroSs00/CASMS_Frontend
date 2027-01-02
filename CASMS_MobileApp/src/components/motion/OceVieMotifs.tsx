import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { motion } from '@/constants/motion';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { useThemeTokens } from '@/design-system';

/**
 * M01: Original OceVie Horizon Line + Compass Mark SVG reveal.
 * Runs once on initial mount (280ms, no splash delay, no loop, instant under Reduce Motion).
 */
export function HorizonLineReveal({
  tone = 'gold',
  width = 164,
}: {
  tone?: 'gold' | 'teal' | 'hero';
  width?: number;
}) {
  const { colors } = useThemeTokens();
  const reduced = useMotionPreference();
  const hasPlayed = useRef(reduced);
  const progress = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(progress);
      progress.set(1);
      hasPlayed.current = true;
      return;
    }
    if (hasPlayed.current) return;
    progress.set(
      withTiming(1, {
        duration: motion.horizonReveal,
        easing: Easing.bezier(...motion.easeOut),
      }),
    );
    hasPlayed.current = true;
    return () => cancelAnimation(progress);
  }, [progress, reduced]);

  const animatedStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: reduced ? 1 : 0.25 + 0.75 * p,
      transform: [{ scaleX: reduced ? 1 : 0.86 + 0.14 * p }],
    };
  });

  const strokeColor =
    tone === 'hero'
      ? colors.accentGold
      : tone === 'teal'
        ? colors.accent
        : colors.accentGold;
  const mutedLine =
    tone === 'hero'
      ? 'rgba(212, 175, 55, 0.36)'
      : colors.divider;

  return (
    <Animated.View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.horizonWrap, animatedStyle]}>
      <Svg width={width} height={18} viewBox="0 0 164 18" fill="none">
        <Line x1="2" y1="9" x2="62" y2="9" stroke={mutedLine} strokeWidth="1.25" strokeLinecap="round" />
        <Path
          d="M66 9 C70 5, 74 5, 78 9 C80 11, 84 11, 86 9 C90 5, 94 5, 98 9"
          stroke={strokeColor}
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <Circle cx="82" cy="9" r="2.2" fill={strokeColor} />
        <Line x1="102" y1="9" x2="162" y2="9" stroke={mutedLine} strokeWidth="1.25" strokeLinecap="round" />
      </Svg>
    </Animated.View>
  );
}

/**
 * M05: Original SVG maritime route connector for CleanCoreItineraryScreen.
 * Renders solid departed leg or subtle dashed upcoming leg + compass tick based on authoritative stop status.
 */
export function JourneyPathConnector({
  departed,
  active,
  height = 56,
}: {
  departed: boolean;
  active: boolean;
  height?: number;
}) {
  const { colors } = useThemeTokens();
  const strokeColor = departed
    ? colors.accent
    : active
      ? colors.accentGold
      : colors.border;

  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.connectorWrap}>
      <Svg width={16} height={height} viewBox={`0 0 16 ${height}`} fill="none">
        <Line
          x1="8"
          y1="2"
          x2="8"
          y2={Math.max(8, height - 2)}
          stroke={strokeColor}
          strokeWidth={departed || active ? '2.2' : '1.6'}
          strokeDasharray={departed ? undefined : '4 4'}
          strokeLinecap="round"
        />
        {active && (
          <Circle cx="8" cy={Math.round(height / 2)} r="2.5" fill={colors.accentGold} />
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  horizonWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectorWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
    minHeight: 36,
  },
});
