/**
 * UI-only editorial formatters for OceVie cruise titles and itinerary timestamps.
 * Never mutates API payloads or domain models.
 */

export type ParsedVoyageTitle = {
  /** Prominent ship or voyage name (e.g., "Sóng Xanh") */
  shipTitle: string;
  /** Compact duration badge if present (e.g., "2N1Đ", "3N2Đ") */
  durationBadge: string | null;
  /** Cleaned route subtitle with middot separators (e.g., "Cảng Hạ Long · Hang Sửng Sốt · Đảo Ti Tốp") */
  routeSubtitle: string | null;
  /** Departure date label if embedded in title (e.g., "06/12/2026") */
  dateLabel: string | null;
  /** Original raw string preserved for accessibility/fallbacks */
  raw: string;
};

const DURATION_RE = /^(\d+\s*[Nn]\s*\d+\s*[ĐđDd]|\d+\s*(?:ngày|days?))$/i;
const DATE_RE = /^\d{1,2}\/\d{1,2}\/\d{2,4}$/;

/**
 * Splits concatenated OceVie cruise titles such as:
 * "Sóng Xanh – Cảng tàu khách quốc tế Hạ Long / Hang Sửng Sốt / Đảo Ti Tốp – 2N1Đ – 06/12/2026"
 * into editorial title, duration badge, route subtitle, and date label.
 */
export function parseVoyageTitle(
  rawTitle: string | null | undefined,
  fallbackShipName?: string | null,
): ParsedVoyageTitle {
  const raw = (rawTitle ?? '').trim();
  if (!raw) {
    return {
      shipTitle: (fallbackShipName ?? '').trim() || 'Chuyến đi OceVie',
      durationBadge: null,
      routeSubtitle: null,
      dateLabel: null,
      raw: '',
    };
  }

  // Split on en-dash / em-dash / spaced hyphen
  const segments = raw
    .split(/\s+[–—-]\s+/)
    .map(s => s.trim())
    .filter(Boolean);

  if (segments.length <= 1) {
    return {
      shipTitle: raw,
      durationBadge: null,
      routeSubtitle: null,
      dateLabel: null,
      raw,
    };
  }

  const shipTitle = segments[0];
  let durationBadge: string | null = null;
  let dateLabel: string | null = null;
  const routeParts: string[] = [];

  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i];
    if (!durationBadge && DURATION_RE.test(seg)) {
      durationBadge = seg.replace(/\s+/g, '').toUpperCase().replace(/D$/, 'Đ');
      continue;
    }
    if (!dateLabel && DATE_RE.test(seg)) {
      dateLabel = seg;
      continue;
    }
    routeParts.push(seg);
  }

  const routeSubtitle = routeParts.length > 0
    ? routeParts
        .join(' · ')
        .split(/\s*\/\s*/)
        .map(s => s.trim())
        .filter(Boolean)
        .join(' · ')
    : null;

  return {
    shipTitle,
    durationBadge,
    routeSubtitle,
    dateLabel,
    raw,
  };
}

export type EditorialTimePair = {
  /** Compact bold tabular time pair, e.g. "11:55 → 16:55" or "10:00" */
  timeRange: string;
  /** Subtle date label underneath, e.g. "06/12/2026" or "06/12 → 07/12/2026" */
  dateLabel: string | null;
};

function formatVnParts(
  iso: string | null | undefined,
): { hm: string; dm: string; dmy: string; yyyy: number } | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  // Convert to Vietnam UTC+7 deterministically across Node/Android/iOS
  const vn = new Date(ms + 7 * 60 * 60 * 1000);
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mm = String(vn.getUTCMinutes()).padStart(2, '0');
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mo = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = vn.getUTCFullYear();
  return { hm: `${hh}:${mm}`, dm: `${dd}/${mo}`, dmy: `${dd}/${mo}/${yyyy}`, yyyy };
}

/**
 * Formats an arrival/departure ISO pair into an editorial tabular-nums time range
 * with a subtle date subtitle underneath.
 */
export function formatEditorialTimePair(
  startIso: string | null | undefined,
  endIso: string | null | undefined,
): EditorialTimePair {
  const start = formatVnParts(startIso);
  const end = formatVnParts(endIso);

  if (start && end) {
    const sameDay = start.dmy === end.dmy;
    const timeRange = sameDay && start.hm === end.hm ? start.hm : `${start.hm} → ${end.hm}`;
    const dateLabel = sameDay
      ? start.dmy
      : start.yyyy !== end.yyyy
        ? `${start.dmy} → ${end.dmy}`
        : `${start.dm} → ${end.dmy}`;
    return { timeRange, dateLabel };
  }
  if (start) {
    return { timeRange: start.hm, dateLabel: start.dmy };
  }
  if (end) {
    return { timeRange: end.hm, dateLabel: end.dmy };
  }
  return { timeRange: '—', dateLabel: null };
}
