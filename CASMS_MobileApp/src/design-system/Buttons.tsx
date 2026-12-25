import { useEffect } from 'react';
import {
  ActivityIndicator,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { motion } from '@/constants/motion';
import { hapticRecognition } from '@/lib/haptics';

import { useThemeTokens } from './ThemeContext';

type ButtonProps = {
  label: string;
  loadingLabel?: string;
  accessibilityLabel?: string;
  icon?: MaterialIconName;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
  tone?: 'default' | 'gold' | 'danger';
  style?: StyleProp<ViewStyle>;
};

function BaseActionButton({
  variant,
  label,
  loadingLabel,
  accessibilityLabel,
  icon,
  onPress,
  disabled = false,
  loading = false,
  compact = false,
  tone = 'default',
  style,
}: ButtonProps & { variant: 'primary' | 'secondary' }) {
  const { colors, radii } = useThemeTokens();
  const reduced = useMotionPreference();
  const scale = useSharedValue(1);
  const blocked = disabled || loading;

  useEffect(() => {
    if (blocked || reduced) {
      cancelAnimation(scale);
      scale.set(1);
    }
    return () => cancelAnimation(scale);
  }, [blocked, reduced, scale]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  const isPrimary = variant === 'primary';

  let bgColor: string;
  let borderColor: string;
  let textColor: string;

  if (isPrimary) {
    if (tone === 'gold') {
      bgColor = colors.accentGold;
      borderColor = colors.accentGold;
      textColor = '#061523';
    } else if (tone === 'danger') {
      bgColor = colors.status.error.fg;
      borderColor = colors.status.error.fg;
      textColor = '#FFFFFF';
    } else {
      bgColor = colors.primaryAction;
      borderColor = colors.primaryAction;
      textColor = colors.primaryActionText;
    }
  } else {
    if (tone === 'danger') {
      bgColor = colors.surface;
      borderColor = colors.status.error.fg;
      textColor = colors.status.error.fg;
    } else if (tone === 'gold') {
      bgColor = colors.accentGoldSoft;
      borderColor = colors.accentGold;
      textColor = colors.accentGoldText;
    } else {
      bgColor = colors.surface;
      borderColor = colors.accent;
      textColor = colors.accent;
    }
  }

  const displayLabel = loading ? (loadingLabel ?? 'Đang xử lý…') : label;

  return (
    <Animated.View style={[animStyle, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={loading ? `${accessibilityLabel ?? label}, đang xử lý` : (accessibilityLabel ?? label)}
        accessibilityState={{ disabled: blocked, busy: loading }}
        disabled={blocked}
        onPress={() => {
          hapticRecognition();
          onPress();
        }}
        onPressIn={() => {
          if (blocked || reduced) return;
          scale.set(withTiming(motion.pressScale, { duration: motion.pressIn, easing: Easing.bezier(...motion.easeOut) }));
        }}
        onPressOut={() => {
          if (blocked || reduced) return;
          scale.set(withTiming(1, { duration: motion.pressOut, easing: Easing.bezier(...motion.easeOut) }));
        }}
        android_ripple={{ color: isPrimary ? 'rgba(255,255,255,0.18)' : colors.accentSoft }}
        style={[
          styles.base,
          {
            minHeight: compact ? 46 : 52,
            borderRadius: radii.md,
            backgroundColor: bgColor,
            borderColor,
            borderWidth: isPrimary ? 0 : 1.5,
            opacity: disabled && !loading ? 0.5 : loading ? 0.88 : 1,
          },
        ]}>
        <View style={styles.content}>
          {loading && <ActivityIndicator size="small" color={textColor} />}
          <Text style={[styles.label, { color: textColor }]} numberOfLines={1}>
            {displayLabel}
          </Text>
          {icon && !loading && <MaterialIcon name={icon} color={textColor} size={19} />}
        </View>
      </Pressable>
    </Animated.View>
  );
}

/** High-emphasis thumb-friendly CTA for Customer & POS primary actions. */
export function PrimaryButton(props: ButtonProps) {
  return <BaseActionButton {...props} variant="primary" />;
}

/** Outlined / tinted secondary action button matching Light & Dark tokens. */
export function SecondaryButton(props: ButtonProps) {
  return <BaseActionButton {...props} variant="secondary" />;
}

const styles = StyleSheet.create({
  base: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 22,
  },
  label: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    textAlign: 'center',
    flexShrink: 1,
  },
});
