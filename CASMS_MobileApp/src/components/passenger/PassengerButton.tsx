import { useEffect } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { motion } from '@/constants/motion';
import { appEntryTokens as entry, brand, controls } from '@/constants/ocevie';
import { passengerLightColors as colors } from '@/constants/passenger-light-theme';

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
      ? entry.button.primaryText
      : entry.disabled.text
    : variant === 'danger'
      ? colors.error
      : variant === 'text' || variant === 'secondary'
        ? colors.secondary
        : variant === 'premium'
          ? colors.onTertiaryContainer
          : colors.onPrimary;

  const rippleColor = variant === 'danger'
    ? colors.errorContainer
    : variant === 'text' || variant === 'secondary'
      ? entry.button.textRipple
      : variant === 'premium'
        ? entry.button.premiumRipple
        : entry.button.primaryRipple;

  const displayLabel = loading ? (loadingLabel ?? 'Đang xử lý…') : label;

  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={loading ? `${accessibilityLabel ?? label}, đang xử lý` : (accessibilityLabel ?? label)}
        accessibilityState={{ disabled: blocked, busy: loading }}
        disabled={blocked}
        onPress={onPress}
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
          variant === 'text' ? styles.text : styles.filled,
          variant === 'secondary' && styles.secondary,
          variant === 'premium' && styles.premium,
          variant === 'danger' && styles.danger,
          compact && styles.compact,
          disabled && !loading && variant !== 'text' && styles.disabled,
          loading && variant === 'filled' && styles.loadingFilled,
          blocked && variant === 'text' && styles.disabledText,
          pressed && (variant === 'text' || variant === 'danger') && !blocked && (variant === 'danger' ? styles.pressedDanger : styles.pressed),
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
  filled: { minHeight: controls.buttonHeight, paddingVertical: 14, backgroundColor: colors.primary },
  secondary: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: brand.teal },
  premium: { backgroundColor: colors.tertiaryContainer },
  danger: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.error },
  text: { minHeight: controls.touch, paddingHorizontal: 12, paddingVertical: 8 },
  compact: { minHeight: controls.touch, paddingHorizontal: 16, paddingVertical: 10 },
  disabled: { backgroundColor: entry.disabled.background, borderColor: entry.disabled.border },
  loadingFilled: { opacity: 0.9 },
  disabledText: { opacity: 0.55 },
  pressed: { backgroundColor: colors.secondaryContainer },
  pressedDanger: { backgroundColor: colors.errorContainer },
  label: { fontSize: 15, lineHeight: 22, fontWeight: '600', flexShrink: 1, textAlign: 'center' },
});
