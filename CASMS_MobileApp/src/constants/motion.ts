/**
 * OceVie Motion Design System v2 — UI-thread Reanimated 4 physics, curves, and pure worklet math.
 *
 * Calibrated for luxury maritime hospitality:
 * - Decisive exponential ease-out for UI entrances (never sluggish, never bouncy).
 * - Smooth ease-in-out for on-screen spatial gliding (tab pills, segmented controls).
 * - Velocity-preserving springs exclusively for finger-driven gestures (bottom sheets).
 * - Every primitive respects system Reduce Motion.
 */
export const motion = {
  /** Micro-interaction press feedback (M03: 90–150ms ceiling for high-frequency taps). */
  pressIn: 95,
  pressOut: 130,
  pressScale: 0.98,
  cardPressScale: 0.985,
  tilePressScale: 0.97,

  /** Spatial transitions & Horizon Flow choreography (M01–M09). */
  horizonReveal: 280,
  tab: 210,
  segmented: 220,
  content: 190,
  entrance: 250,
  heroEntrance: 310,
  itineraryReveal: 220,
  filterTransition: 160,
  staggerStep: 40,
  staggerCap: 160,
  screen: 240,
  sheetIn: 280,
  sheetOut: 210,
  status: 160,
  progress: 260,
  confirmed: 340,
  confirmedLottie: 480,
  qrScanFeedback: 150,
  imageFade: 180,
  splashLogo: 520,
  shimmerCycle: 1250,
  pulseCycle: 1850,

  /** Scale & offset floors (M01: 6–12dp subtle travel). */
  entranceOffsetY: 10,
  heroOffsetY: 12,
  splashScaleFrom: 0.95,

  /** Cubic-bezier curves [x1, y1, x2, y2]. */
  easeOut: [0.23, 1, 0.32, 1] as const,
  easeIn: [0.4, 0, 1, 1] as const,
  easeInOut: [0.77, 0, 0.175, 1] as const,
  easeSheet: [0.32, 0.72, 0, 1] as const,

  /** Reanimated designer spring configs. */
  springSettle: { duration: 360, dampingRatio: 1 } as const,
  springSheet: { duration: 300, dampingRatio: 0.88 } as const,
  springSheetDismiss: { duration: 260, dampingRatio: 1, overshootClamping: true } as const,
  springTactile: { duration: 240, dampingRatio: 0.9 } as const,
} as const;

/**
 * Exponential-decay momentum projection (Apple UIScrollView formula).
 * Determines where a finger flick would naturally come to rest.
 */
export function projectVelocity(velocity: number, decelerationRate = 0.998): number {
  'worklet';
  if (!Number.isFinite(velocity)) return 0;
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Progressive rubber-band resistance past a boundary so dragging feels physical.
 */
export function rubberbandOffset(overshoot: number, dimension: number, constant = 0.55): number {
  'worklet';
  if (!Number.isFinite(overshoot) || !Number.isFinite(dimension) || dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/**
 * Computes a bounded stagger delay for list/section entrances (clamped so deep items never lag).
 */
export function staggerDelay(
  index: number,
  stepMs: number = motion.staggerStep,
  capMs: number = motion.staggerCap,
): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  return Math.min(Math.floor(index) * stepMs, capMs);
}
