import { Pressable, StyleSheet, Text, View } from 'react-native';

import { brand, controls, lightTheme, spacing } from '@/constants/ocevie';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';
import { hapticSelection } from '@/lib/haptics';

export type SegmentedOption<T extends string> = {
  key: T;
  label: string;
  count?: number;
};

/**
 * Responsive OceVie segmented control (UX-F01, UX-F03):
 * - Enforces >= 48dp effective touch targets on every segment.
 * - Adapts to narrow widths and large system font scales (>= 1.3x) by wrapping/stacking
 *   instead of truncating Vietnamese labels to a single line.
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
          <Pressable
            key={option.key}
            accessibilityRole="tab"
            accessibilityLabel={displayLabel}
            accessibilityState={{ selected: active, disabled }}
            disabled={disabled}
            android_ripple={{ color: brand.tealSoft }}
            onPress={() => {
              if (!active) hapticSelection();
              onSelect(option.key);
            }}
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
          </Pressable>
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
});
