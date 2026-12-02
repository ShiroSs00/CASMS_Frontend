import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';

/**
 * OceVie POS operational design tokens.
 * Built on canonical OceVie brand colors without mutating shared Passenger tokens.
 */
export const posTheme = {
  brand: {
    midnight: brand.midnight, // #061A2B
    navy: brand.navy,         // #0B2A4A
    teal: brand.teal,         // #0E6B7A
    tealDark: brand.tealDark,
    tealSoft: brand.tealSoft,
    gold: brand.gold,         // #D4AF37
    pearl: brand.pearl,
    white: brand.white,
  },
  surface: {
    canvas: '#F3F6F8',
    card: lightTheme.surface,
    cardMuted: '#F7F9FB',
    elevated: brand.white,
    headerDark: brand.midnight,
    headerBorder: '#163854',
    border: '#D5DFE6',
    borderStrong: lightTheme.controlBorder,
    divider: lightTheme.divider,
    pressed: '#E6F1F3',
  },
  text: {
    primary: brand.navy,
    secondary: '#455A6B',
    muted: '#5F7382',
    onDark: brand.pearl,
    onDarkMuted: '#B8C9D4',
    accent: brand.teal,
  },
  status: {
    waiting: {
      background: statusColors.warning.background,
      foreground: statusColors.warning.foreground,
      border: '#E6C98A',
      dot: '#B7791F',
    },
    active: {
      background: brand.tealSoft,
      foreground: brand.tealDark,
      border: '#A7D7DE',
      dot: brand.teal,
    },
    completed: {
      background: statusColors.success.background,
      foreground: statusColors.success.foreground,
      border: '#A9D9BE',
      dot: '#1D7A48',
    },
    error: {
      background: statusColors.error.background,
      foreground: statusColors.error.foreground,
      border: '#E9B4B4',
      dot: '#C53030',
    },
    neutral: {
      background: statusColors.neutral.background,
      foreground: statusColors.neutral.foreground,
      border: '#CBD5DD',
      dot: '#64748B',
    },
  },
  metrics: {
    touchMin: Math.max(controls.touch, 48),
    cardRadius: 16,
    controlRadius: controls.radius,
    gutter: spacing.lg,
    railWidth: 84,
    bottomBarHeight: 64,
  },
} as const;

export type PosStatusTone = keyof typeof posTheme.status;
