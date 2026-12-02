import { contentLayout, spacing } from '../../constants/ocevie';

export type PosLayoutInput = {
  horizontalInset?: number;
  gutter?: number;
  sidebarWidth?: number;
  maxWidth?: number;
};

/** Effective readable width available for POS panes after safe area, gutters, sidebar, and maxWidth. */
export function posAvailableWidth(width: number, options?: PosLayoutInput): number {
  if (!Number.isFinite(width) || width <= 0) return 0;
  const inset = options?.horizontalInset ?? 0;
  const gutter = options?.gutter ?? spacing.xl * 2;
  const sidebar = options?.sidebarWidth ?? 0;
  const maxWidth = options?.maxWidth ?? contentLayout.pos;
  const usable = Math.max(0, width - inset - sidebar);
  const constrained = Math.min(usable, maxWidth);
  return Math.max(0, constrained - gutter);
}

/** Large text, narrow split windows, and sidebar-constrained viewports retain a single column. */
export function posColumns(width: number, fontScale: number, options?: PosLayoutInput): 1 | 2 {
  if (!Number.isFinite(width) || !Number.isFinite(fontScale) || fontScale <= 0) return 1;
  const effectiveWidth = options ? posAvailableWidth(width, options) : width;
  const threshold = options ? 640 : contentLayout.split;
  return effectiveWidth / Math.max(1, fontScale) >= threshold ? 2 : 1;
}

/** Use a left navigation rail on tablet/landscape screens when width and fontScale comfortably allow it. */
export function posUseNavigationRail(width: number, fontScale: number, horizontalInset = 0): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(fontScale) || fontScale <= 0) return false;
  return (width - horizontalInset) / Math.max(1, fontScale) >= 760;
}
