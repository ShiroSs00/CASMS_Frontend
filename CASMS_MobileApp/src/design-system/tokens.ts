import type { TextStyle, ViewStyle } from 'react-native';

import { brand } from '../constants/ocevie';

export type ColorSchemeMode = 'light' | 'dark';
export type ThemePreference = 'system' | ColorSchemeMode;

export type StatusToken = {
  fg: string;
  bg: string;
  border: string;
  dot: string;
};

export type SemanticColors = {
  scheme: ColorSchemeMode;
  /** Primary screen canvas */
  background: string;
  /** Subtle secondary canvas for grouped sections */
  backgroundSubtle: string;
  /** Standard opaque card surface */
  surface: string;
  /** Elevated modal/sheet surface */
  surfaceElevated: string;
  /** Muted inset surface (badges, chips, input fill) */
  surfaceMuted: string;
  /** Simulated glass surface for Bento cards (semi-transparent rgba, never real-time BlurView) */
  glassSurface: string;
  /** High-opacity translucent fallback for Android floating GlassContainer (0.88–0.92 opacity) */
  glassSurfaceFallback: string;
  /** Thin 1px translucent glass edge */
  glassBorder: string;
  /** Subtle top sheen border for glass surfaces */
  glassHighlight: string;
  /** Primary readable text (WCAG AA >= 4.5:1) */
  textPrimary: string;
  /** Secondary body / metadata text (WCAG AA >= 4.5:1) */
  textSecondary: string;
  /** Placeholder & subtle hint text */
  textTertiary: string;
  /** Text rendered on primary accent buttons */
  textOnAccent: string;
  /** Text rendered on deep maritime hero cards */
  textOnHero: string;
  /** Secondary text rendered on deep maritime hero cards */
  textOnHeroSecondary: string;
  /** Standard card & input border */
  border: string;
  /** High-contrast input/control border (>= 3:1 non-text contrast) */
  borderStrong: string;
  /** Hairline row divider */
  divider: string;
  /** Focus ring & active outline */
  focusRing: string;
  /** Primary brand interactive accent (Ocean Teal) */
  accent: string;
  accentSoft: string;
  accentPressed: string;
  /** Primary CTA fill (Deep Navy in Light, Bright Teal in Dark) */
  primaryAction: string;
  primaryActionText: string;
  /** Luxury maritime champagne-gold accent */
  accentGold: string;
  accentGoldText: string;
  accentGoldSoft: string;
  /** Signature deep maritime hero card */
  heroSurface: string;
  heroGradient: readonly [string, string, string];
  heroSurfaceInset: string;
  heroBorder: string;
  /** Disabled control surface & text */
  disabled: string;
  disabledText: string;
  /** Semantic status palette */
  status: {
    success: StatusToken;
    warning: StatusToken;
    error: StatusToken;
    info: StatusToken;
    neutral: StatusToken;
  };
};

/**
 * Light Mode — Crisp Maritime Pearl & Ocean Teal with Champagne Gold accents.
 */
export const lightColors: SemanticColors = {
  scheme: 'light',
  background: brand.pearl, // #F8F6EC
  backgroundSubtle: '#F1EFE4',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#EDF3F4',
  glassSurface: 'rgba(255, 255, 255, 0.78)',
  glassSurfaceFallback: 'rgba(255, 255, 255, 0.90)',
  glassBorder: 'rgba(11, 42, 74, 0.10)',
  glassHighlight: 'rgba(255, 255, 255, 0.95)',
  textPrimary: brand.navy, // #0B2A4A
  textSecondary: '#4B6273',
  textTertiary: '#5C707F',
  textOnAccent: '#FFFFFF',
  textOnHero: brand.pearl,
  textOnHeroSecondary: '#C8D8E4',
  border: '#D5E0E4',
  borderStrong: '#6C7F8E',
  divider: '#E6EDF0',
  focusRing: brand.teal,
  accent: brand.teal, // #0E6B7A
  accentSoft: '#DDF1F0',
  accentPressed: '#0B5662',
  primaryAction: brand.navy,
  primaryActionText: '#FFFFFF',
  accentGold: brand.gold, // #D4AF37
  accentGoldText: '#7A5915',
  accentGoldSoft: '#F7EFD9',
  heroSurface: brand.navy,
  heroGradient: ['#061A2B', '#0B2A4A', '#0E4860'] as const,
  heroSurfaceInset: 'rgba(6, 26, 43, 0.44)',
  heroBorder: 'rgba(212, 175, 55, 0.28)',
  disabled: '#E4EAEB',
  disabledText: '#5C707F',
  status: {
    success: { fg: '#146C43', bg: '#EAF6EF', border: '#BEE5CE', dot: '#146C43' },
    warning: { fg: '#8F4F00', bg: '#FFF4DD', border: '#F0D59B', dot: '#B86A00' },
    error: { fg: '#B42318', bg: '#FFF0EF', border: '#F3C4BF', dot: '#B42318' },
    info: { fg: '#0E5B69', bg: '#E6F5F6', border: '#B9DFDF', dot: '#0E6B7A' },
    neutral: { fg: '#4B6273', bg: '#EDF3F4', border: '#D5E0E4', dot: '#5C707F' },
  },
};

/**
 * Dark Mode — Deep Maritime Midnight & Slate with Luminous Teal & Champagne Gold accents.
 * Calibrated for night deck visibility and low-glare cabin browsing.
 */
export const darkColors: SemanticColors = {
  scheme: 'dark',
  background: '#061523',
  backgroundSubtle: '#0A1E30',
  surface: '#0E253A',
  surfaceElevated: '#132E47',
  surfaceMuted: '#163550',
  glassSurface: 'rgba(18, 45, 70, 0.72)',
  glassSurfaceFallback: 'rgba(13, 34, 54, 0.90)',
  glassBorder: 'rgba(195, 218, 232, 0.14)',
  glassHighlight: 'rgba(255, 255, 255, 0.08)',
  textPrimary: '#F5F4EC',
  textSecondary: '#B6C9D6',
  textTertiary: '#8FA8BA',
  textOnAccent: '#061523',
  textOnHero: '#F5F4EC',
  textOnHeroSecondary: '#B6C9D6',
  border: '#21425E',
  borderStrong: '#4A7291',
  divider: '#1B3852',
  focusRing: '#5FC6CC',
  accent: '#5FC6CC',
  accentSoft: 'rgba(95, 198, 204, 0.16)',
  accentPressed: '#45AEB4',
  primaryAction: '#5FC6CC',
  primaryActionText: '#061523',
  accentGold: '#E2BE4C',
  accentGoldText: '#F1D476',
  accentGoldSoft: 'rgba(226, 190, 76, 0.16)',
  heroSurface: '#0B243B',
  heroGradient: ['#07192A', '#0C2842', '#104057'] as const,
  heroSurfaceInset: 'rgba(6, 21, 35, 0.56)',
  heroBorder: 'rgba(226, 190, 76, 0.30)',
  disabled: '#163046',
  disabledText: '#8FA8BA',
  status: {
    success: { fg: '#6EE0A8', bg: 'rgba(34, 165, 102, 0.16)', border: 'rgba(110, 224, 168, 0.30)', dot: '#6EE0A8' },
    warning: { fg: '#F7C66A', bg: 'rgba(224, 152, 24, 0.16)', border: 'rgba(247, 198, 106, 0.30)', dot: '#F7C66A' },
    error: { fg: '#FF9A92', bg: 'rgba(217, 63, 52, 0.18)', border: 'rgba(255, 154, 146, 0.32)', dot: '#FF9A92' },
    info: { fg: '#7ED7DC', bg: 'rgba(95, 198, 204, 0.16)', border: 'rgba(126, 215, 220, 0.30)', dot: '#7ED7DC' },
    neutral: { fg: '#B6C9D6', bg: 'rgba(182, 201, 214, 0.12)', border: 'rgba(182, 201, 214, 0.22)', dot: '#9AB3C4' },
  },
};

/** Strict 4px / 8px spatial grid */
export const space = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
} as const;

/** Consistent radius tokens across Customer & POS modules */
export const radii = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  bento: 24,
  sheet: 30,
  pill: 999,
} as const;

/** Authoritative typography hierarchy */
export const typography: Record<
  'display' | 'h1' | 'h2' | 'h3' | 'body' | 'bodyStrong' | 'label' | 'caption' | 'micro' | 'metric',
  TextStyle
> = {
  display: { fontSize: 28, lineHeight: 35, fontWeight: '700', letterSpacing: -0.5 },
  h1: { fontSize: 24, lineHeight: 31, fontWeight: '700', letterSpacing: -0.4 },
  h2: { fontSize: 19, lineHeight: 26, fontWeight: '700', letterSpacing: -0.25 },
  h3: { fontSize: 16, lineHeight: 22, fontWeight: '600', letterSpacing: -0.1 },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' },
  bodyStrong: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  micro: { fontSize: 11, lineHeight: 15, fontWeight: '600', letterSpacing: 0.2 },
  metric: { fontSize: 22, lineHeight: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
};

/** Elevation & depth presets calibrated per color scheme */
export function getElevations(scheme: ColorSchemeMode): Record<'none' | 'card' | 'bento' | 'floating' | 'sheet', ViewStyle> {
  const isDark = scheme === 'dark';
  return {
    none: {},
    card: {
      shadowColor: '#040F1A',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: isDark ? 0.26 : 0.05,
      shadowRadius: 8,
      elevation: isDark ? 3 : 1,
    },
    bento: {
      shadowColor: '#040F1A',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: isDark ? 0.34 : 0.07,
      shadowRadius: 14,
      elevation: isDark ? 5 : 2,
    },
    floating: {
      shadowColor: '#040F1A',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0.42 : 0.12,
      shadowRadius: 20,
      elevation: 8,
    },
    sheet: {
      shadowColor: '#040F1A',
      shadowOffset: { width: 0, height: -8 },
      shadowOpacity: isDark ? 0.48 : 0.18,
      shadowRadius: 24,
      elevation: 16,
    },
  };
}

export type DesignTokens = {
  colors: SemanticColors;
  space: typeof space;
  radii: typeof radii;
  typography: typeof typography;
  elevation: ReturnType<typeof getElevations>;
};

export function getThemeTokens(scheme: ColorSchemeMode): DesignTokens {
  return {
    colors: scheme === 'dark' ? darkColors : lightColors,
    space,
    radii,
    typography,
    elevation: getElevations(scheme),
  };
}
