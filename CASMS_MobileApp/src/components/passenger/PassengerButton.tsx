import { useEffect } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { motion } from '@/constants/motion';
import { controls } from '@/constants/ocevie';
import { useThemeTokens } from '@/design-system';
import { hapticRecognition } from '@/lib/haptics';

import { MaterialIcon, type MaterialIconName } from './MaterialIcon';
import { useMotionPreference } from './useMotionPreference';

export function PassengerButton({
  label,
  loadingLabel,
  accessibilityLabel,
  onPress,
  icon,
  variant = 'filled',
  disabled = false,
  loading = false,
  compact = false,
}: {
  label: string;
  loadingLabel?: string;
  accessibilityLabel?: string;
  onPress: () => void;
  icon?: MaterialIconName;
  variant?: 'filled' | 'text' | 'secondary' | 'premium' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
}) {
  const { colors } = useThemeTokens();
  const scale = useSharedValue(1);
  const reduceMotion = useMotionPreference();
  const blocked = disabled || loading;
  const shouldScale = !reduceMotion && variant !== 'text';

  useEffect(() => {
    if (blocked || !shouldScale) {
      cancelAnimation(scale);
      scale.set(1);
    }
    return () => {
      cancelAnimation(scale);
      scale.set(1);
    };
  }, [blocked, scale, shouldScale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
    borderRadius: controls.radius,
    overflow: 'hidden' as const,
  }));

  const textColor = blocked
    ? loading && variant === 'filled'
      ? colors.primaryActionText
      : colors.textTertiary
    : variant === 'danger'
      ? colors.status.error.fg
      : variant === 'text' || variant === 'secondary'
        ? colors.accent
        : variant === 'premium'
          ? '#061523'
          : colors.primaryActionText;

  const rippleColor = variant === 'danger'
    ? colors.status.error.bg
    : variant === 'text' || variant === 'secondary'
      ? colors.accentSoft
      : 'rgba(255,255,255,0.18)';

  const displayLabel = loading ? (loadingLabel ?? 'Đang xử lý…') : label;

  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={loading ? `${accessibilityLabel ?? label}, đang xử lý` : (accessibilityLabel ?? label)}
        accessibilityState={{ disabled: blocked, busy: loading }}
        disabled={blocked}
        onPress={() => {
          if (variant === 'filled' || variant === 'premium' || variant === 'danger') {
            hapticRecognition();
          }
          onPress();
        }}
        onPressIn={() => {
          if (!shouldScale) return;
          scale.set(withTiming(motion.pressScale, { duration: motion.pressIn, easing: Easing.bezier(...motion.easeOut) }));
        }}
        onPressOut={() => {
          if (!shouldScale) return;
          scale.set(withTiming(1, { duration: motion.pressOut, easing: Easing.bezier(...motion.easeOut) }));
        }}
        android_ripple={{ color: rippleColor }}
        style={({ pressed }) => [
          styles.base,
          variant === 'text'
            ? styles.text
            : [styles.filled, { backgroundColor: colors.primaryAction }],
          variant === 'secondary' && { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.accent },
          variant === 'premium' && { backgroundColor: colors.accentGold },
          variant === 'danger' && { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.status.error.fg },
          compact && styles.compact,
          disabled && !loading && variant !== 'text' && { backgroundColor: colors.surfaceMuted, borderColor: colors.divider },
          loading && variant === 'filled' && styles.loadingFilled,
          blocked && variant === 'text' && styles.disabledText,
          pressed && (variant === 'text' || variant === 'danger') && !blocked && {
            backgroundColor: variant === 'danger' ? colors.status.error.bg : colors.accentSoft,
          },
        ]}>
        <View style={styles.content}>
          {loading && (
            <View style={styles.slot}>
              <ActivityIndicator size="small" color={textColor} />
            </View>
          )}
          {icon && variant === 'text' && !loading && (
            <View style={styles.slot}>
              <MaterialIcon name={icon} color={textColor} size={18} />
            </View>
          )}
          <Text style={[styles.label, { color: textColor }]}>
            {displayLabel}
          </Text>
          {icon && variant !== 'text' && !loading && (
            <View style={styles.slot}>
              <MaterialIcon name={icon} color={textColor} size={20} />
            </View>
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: controls.radius,
    borderCurve: 'continuous',
    paddingHorizontal: 20,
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
  slot: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filled: { minHeight: controls.buttonHeight, paddingVertical: 14 },
  text: { minHeight: controls.touch, paddingHorizontal: 12, paddingVertical: 8 },
  compact: { minHeight: controls.touch, paddingHorizontal: 16, paddingVertical: 10 },
  loadingFilled: { opacity: 0.9 },
  disabledText: { opacity: 0.55 },
  label: { fontSize: 15, lineHeight: 22, fontWeight: '600', flexShrink: 1, textAlign: 'center' },
});
