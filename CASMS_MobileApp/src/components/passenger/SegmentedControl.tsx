import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { motion } from '@/constants/motion';
import { brand, controls, lightTheme, spacing } from '@/constants/ocevie';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';
import { hapticSelection } from '@/lib/haptics';

import { useMotionPreference } from './useMotionPreference';

export type SegmentedOption<T extends string> = {
  key: T;
  label: string;
  count?: number;
};

function SegmentItem({
  displayLabel,
  active,
  disabled,
  stackVertically,
  wrapItems,
  onPress,
}: {
  displayLabel: string;
  active: boolean;
  disabled: boolean;
  stackVertically: boolean;
  wrapItems: boolean;
  onPress: () => void;
}) {
  const reduced = useMotionPreference();
  const focusProgress = useSharedValue(active ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(focusProgress);
      focusProgress.set(active ? 1 : 0);
      return;
    }
    focusProgress.set(
      withTiming(active ? 1 : 0, {
        duration: motion.tab,
        easing: Easing.bezier(...motion.easeOut),
      }),
    );
    return () => {
      cancelAnimation(focusProgress);
    };
  }, [active, focusProgress, reduced]);

  const indicatorStyle = useAnimatedStyle(() => ({
    opacity: focusProgress.get(),
    transform: [{ scaleX: 0.4 + 0.6 * focusProgress.get() }],
  }));

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={displayLabel}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      android_ripple={{ color: brand.tealSoft }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.item,
        !stackVertically && !wrapItems && styles.itemFlex,
        wrapItems && styles.itemWrap,
        stackVertically && styles.itemStacked,
        active && styles.itemActive,
        pressed && !active && !disabled && styles.itemPressed,
        disabled && styles.itemDisabled,
      ]}>
      <Text
        style={[styles.label, active && styles.labelActive]}
        numberOfLines={stackVertically ? 3 : 2}>
        {displayLabel}
      </Text>
      <Animated.View pointerEvents="none" style={[styles.activeBar, indicatorStyle]} />
    </Pressable>
  );
}

/**
 * Responsive OceVie segmented control (UX-F01, UX-F03, MOTION-F04):
 * - Enforces >= 48dp effective touch targets on every segment.
 * - Per-item UI-thread Reanimated indicator safe for row, wrapped, and stacked layouts.
 * - Adapts to narrow widths and large system font scales (>= 1.3x) without truncating labels.
 */
export function SegmentedControl<T extends string>({
  options,
  selected,
  onSelect,
  disabled = false,
  accessibilityLabel,
}: {
  options: readonly SegmentedOption<T>[];
  selected: T;
  onSelect: (key: T) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const { width, isCompact, isLargeFont, fontScale } = usePassengerLayout();
  const stackVertically = (isCompact && options.length >= 3) || fontScale >= 1.5;
  const wrapItems = !stackVertically && (isLargeFont || width < 380);

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.container,
        stackVertically && styles.containerStacked,
        wrapItems && styles.containerWrap,
      ]}>
      {options.map(option => {
        const active = option.key === selected;
        const displayLabel =
          option.count !== undefined ? `${option.label} (${option.count})` : option.label;
        return (
          <SegmentItem
            key={option.key}
            displayLabel={displayLabel}
            active={active}
            disabled={disabled}
            stackVertically={stackVertically}
            wrapItems={wrapItems}
            onPress={() => {
              if (!active) hapticSelection();
              onSelect(option.key);
            }}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: controls.radius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.xs,
    gap: spacing.xs,
    borderCurve: 'continuous',
  },
  containerWrap: {
    flexWrap: 'wrap',
  },
  containerStacked: {
    flexDirection: 'column',
  },
  item: {
    minHeight: controls.touch,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  itemFlex: {
    flex: 1,
    minWidth: 0,
  },
  itemWrap: {
    flexGrow: 1,
    flexBasis: '46%',
  },
  itemStacked: {
    width: '100%',
  },
  itemActive: {
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: brand.teal,
  },
  itemPressed: {
    backgroundColor: brand.tealSoft,
  },
  itemDisabled: {
    opacity: 0.55,
  },
  label: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
    color: lightTheme.textSecondary,
    textAlign: 'center',
  },
  labelActive: {
    color: brand.tealDark,
    fontWeight: '700',
  },
  activeBar: {
    position: 'absolute',
    bottom: 0,
    width: 24,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: brand.teal,
  },
});
