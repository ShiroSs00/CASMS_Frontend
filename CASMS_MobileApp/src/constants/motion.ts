/** Quiet, short transitions shared by the OceVie passenger experience. */
export const motion = {
  pressIn: 90,
  pressOut: 120,
  content: 180,
  sheetIn: 260,
  sheetOut: 200,
  tab: 160,
  entrance: 220,
  screen: 240,
  splashLogo: 220,
  splashScaleFrom: 0.96,
  easeOut: [0.2, 0, 0, 1],
  easeIn: [0.4, 0, 1, 1],
} as const;
