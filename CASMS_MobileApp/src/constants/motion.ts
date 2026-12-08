/**
 * OceVie Motion Design System — centralized timing, easing, and spring presets.
 * Reanimated 4 is the primary animation engine; all presets respect reduced motion.
 */
export const motion = {
  pressIn: 90,
  pressOut: 120,
  tab: 180,
  content: 180,
  entrance: 210,
  screen: 250,
  sheetIn: 280,
  sheetOut: 200,
  status: 160,
  progress: 260,
  confirmed: 320,
  splashLogo: 560,
  pressScale: 0.985,
  cardPressScale: 0.99,
  splashScaleFrom: 0.96,
  easeOut: [0.2, 0, 0, 1] as const,
  easeIn: [0.4, 0, 1, 1] as const,
  easeInOut: [0.4, 0, 0.2, 1] as const,
  /** Reanimated designer spring configs (no bounce unless gesture-driven). */
  springSettle: { duration: 360, dampingRatio: 1 } as const,
  springSheet: { duration: 300, dampingRatio: 0.88 } as const,
  springTactile: { duration: 220, dampingRatio: 0.92 } as const,
} as const;
