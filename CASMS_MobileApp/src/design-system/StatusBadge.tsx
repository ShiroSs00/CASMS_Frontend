import { StyleSheet, Text, View } from 'react-native';

import { PulseBeacon } from '@/components/motion/MotionPrimitives';

import { useThemeTokens } from './ThemeContext';

export type StatusBadgeTone = 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'gold' | 'accent';

/**
 * Semantic status pill aware of Light & Dark Mode tokens, with optional live PulseBeacon.
 */
export function StatusBadge({
  label,
  tone = 'info',
  live = false,
  size = 'md',
}: {
  label: string;
  tone?: StatusBadgeTone;
  live?: boolean;
  size?: 'sm' | 'md';
}) {
  const { colors, radii } = useThemeTokens();

  const palette =
    tone === 'gold'
      ? {
          bg: colors.accentGoldSoft,
          fg: colors.accentGoldText,
          border: colors.accentGold,
          dot: colors.accentGold,
        }
      : tone === 'accent'
        ? {
            bg: colors.accentSoft,
            fg: colors.accent,
            border: colors.glassBorder,
            dot: colors.accent,
          }
        : colors.status[tone];

  return (
    <View
      style={[
        styles.pill,
        size === 'sm' && styles.pillSm,
        {
          borderRadius: radii.pill,
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
      ]}>
      {live && <PulseBeacon color={palette.dot} size={size === 'sm' ? 5 : 6} active />}
      <Text
        style={[
          styles.label,
          size === 'sm' && styles.labelSm,
          { color: palette.fg },
        ]}
        numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
  },
  pillSm: {
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  labelSm: {
    fontSize: 11,
    lineHeight: 14,
  },
});
