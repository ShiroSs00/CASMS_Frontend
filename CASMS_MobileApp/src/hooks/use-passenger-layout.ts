import { useWindowDimensions } from 'react-native';

import { contentLayout, spacing } from '@/constants/ocevie';

/**
 * Shared responsive layout helper for Passenger screens.
 * Uses real window dimensions and fontScale rather than hardcoded device models.
 */
export function usePassengerLayout() {
  const { width, height, fontScale } = useWindowDimensions();
  const isLargeFont = fontScale >= 1.25;
  const isExtraLargeFont = fontScale >= 1.45;
  const isCompact = width < 360 || isLargeFont;
  const isNarrow = width < 340 || isExtraLargeFont;
  const isTablet = width >= 600;
  const horizontalPadding = width < 360 ? spacing.lg : spacing.xl;
  const maxContentWidth = contentLayout.passenger;
  const contentWidth = Math.max(240, Math.min(width, maxContentWidth) - horizontalPadding * 2);

  return {
    width,
    height,
    fontScale,
    isCompact,
    isNarrow,
    isTablet,
    isLargeFont,
    isExtraLargeFont,
    horizontalPadding,
    maxContentWidth,
    contentWidth,
    /** Switch side-by-side button rows to vertical stacking on narrow screens or large font scales. */
    stackActions: isCompact,
  };
}
