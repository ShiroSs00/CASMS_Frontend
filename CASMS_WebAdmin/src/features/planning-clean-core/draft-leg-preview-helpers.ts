/**
 * Pure helpers for SC-FE-R1 Draft Leg Preview (FE-04) and Studio Itinerary display (FE-05).
 * Zero React/DOM imports for direct Node testability.
 */

import {
  formatFeasibilityIssueVi,
  type DraftLegPreviewPinInput,
  type DraftLegPreviewStopInput,
  type DraftLegPreviewView,
  type FeasibilityIssue,
} from './planning-api'

export type EditablePreviewStop = {
  id?: string
  seq: number
  portId: string
  arrivalLocal: string
  departureLocal: string
}

const ROUTE_OR_SHIP_BLOCKER_CODES = new Set([
  'ROUTE_NOT_CONFIRMED',
  'ROUTE_NOT_APPLICABLE',
  'ROUTE_EXPIRED_AFTER_SHIFT',
  'ROUTE_DISTANCE_UNVERIFIED',
  'SHIP_MAX_SPEED_UNVERIFIED',
  'STOP_NOT_ELIGIBLE',
])

/** Converts a datetime-local string ("YYYY-MM-DDTHH:mm") into an ISO timestamp with Asia/Ho_Chi_Minh (+07:00) offset. */
export function toIctOffsetTimestamp(local: string | null | undefined): string | null {
  if (!local) return null
  const trimmed = local.trim()
  if (!trimmed) return null
  // Already carries an explicit offset or Z
  if (/(Z|[+-]\d{2}:\d{2})$/i.test(trimmed)) return trimmed
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+07:00`
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}+07:00`
  }
  return null
}

/** Converts an ISO timestamp into Asia/Ho_Chi_Minh datetime-local string ("YYYY-MM-DDTHH:mm"). */
export function toIctDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const hour = get('hour') === '24' ? '00' : get('hour')
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`
}

/** Formats an ISO timestamp in ICT as dd/MM/yyyy HH:mm, explicitly marking cross-day arrival. */
export function formatIctArrivalReference(arrivalIso: string | null | undefined, departureIso: string | null | undefined): string {
  if (!arrivalIso) return '—'
  const a = new Date(arrivalIso)
  if (Number.isNaN(a.getTime())) return arrivalIso
  const fmtDate = (d: Date) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(d)
  const fmtTime = (d: Date) => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(d)
    const rawHour = parts.find(p => p.type === 'hour')?.value ?? '00'
    const hour = rawHour === '24' ? '00' : rawHour
    const minute = parts.find(p => p.type === 'minute')?.value ?? '00'
    return `${hour}:${minute}`
  }
  const arrTime = fmtTime(a)
  const arrDate = fmtDate(a)
  if (departureIso) {
    const dep = new Date(departureIso)
    if (!Number.isNaN(dep.getTime()) && fmtDate(dep) !== arrDate) {
      return `${arrDate} ${arrTime} (qua ngày)`
    }
  }
  return `${arrDate} ${arrTime}`
}

/** Formats nullable minutes: null/undefined -> "—", real 0 -> "0 phút". */
export function formatStrictMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—'
  const rounded = Math.round(minutes)
  if (rounded === 0) return '0 phút'
  const abs = Math.abs(rounded)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  const prefix = rounded < 0 ? '-' : ''
  if (h === 0) return `${prefix}${m} phút`
  if (m === 0) return `${prefix}${h} giờ`
  return `${prefix}${h} giờ ${m} phút`
}

/** Formats nullable knots: null/undefined -> "—", real 0 -> "0 kn". */
export function formatStrictKnots(knots: number | null | undefined): string {
  if (knots === null || knots === undefined || !Number.isFinite(knots)) return '—'
  return `${Number(knots.toFixed(2))} kn`
}

/**
 * Extracts the longest contiguous valid prefix of stops for POST /api/itinerary/legs/preview.
 * Never skips an incomplete middle stop to wrongly connect non-adjacent ports.
 * Returns empty array if fewer than 2 contiguous stops are eligible.
 */
export function extractContiguousPreviewStops(
  rows: readonly EditablePreviewStop[],
): readonly DraftLegPreviewStopInput[] {
  const result: DraftLegPreviewStopInput[] = []
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    const portId = row.portId.trim()
    if (!portId) break
    const arrivalAt = toIctOffsetTimestamp(row.arrivalLocal)
    const departureAt = toIctOffsetTimestamp(row.departureLocal)

    if (i === 0) {
      if (!departureAt) break
      result.push({ seq: row.seq, portId, arrivalAt, departureAt })
      continue
    }

    // Stop i can be the destination of leg (i-1 -> i) even if arrivalAt is null and departureAt is null.
    // However, if there is a next stop (i+1), stop i can only continue the chain if stop i has departureAt.
    result.push({ seq: row.seq, portId, arrivalAt, departureAt })
    if (!departureAt) {
      break
    }
  }
  return result.length >= 2 ? result : []
}

/** Builds a stable request fingerprint to drop stale out-of-order responses. */
export function buildDraftPreviewKey(params: {
  shipId: string
  cruiseId?: string | null
  stops: readonly DraftLegPreviewStopInput[]
  legs?: readonly DraftLegPreviewPinInput[]
}): string {
  return JSON.stringify({
    shipId: params.shipId.trim(),
    cruiseId: params.cruiseId?.trim() || null,
    stops: params.stops,
    legs: params.legs ?? [],
  })
}

/**
 * "Dùng giờ đề xuất" is enabled ONLY when:
 * - not loading or error
 * - recommendedArrivalAt is a valid timestamp
 * - leg is NOT blocked by missing/inapplicable route or unverified ship speed
 */
export function canApplyRecommendedArrival(
  leg: DraftLegPreviewView | null | undefined,
  loading: boolean,
  hasError: boolean,
): boolean {
  if (!leg || loading || hasError) return false
  if (!leg.recommendedArrivalAt) return false
  if (Number.isNaN(new Date(leg.recommendedArrivalAt).getTime())) return false
  if (leg.issues.some(i => ROUTE_OR_SHIP_BLOCKER_CODES.has(i.code))) return false
  return true
}

/** Deduplicates issues with the same code or identical Vietnamese copy. */
export function deduplicateFeasibilityIssues(issues: readonly FeasibilityIssue[]): readonly FeasibilityIssue[] {
  const seen = new Set<string>()
  const out: FeasibilityIssue[] = []
  for (const iss of issues) {
    const text = formatFeasibilityIssueVi(iss)
    const key = `${iss.code || ''}|${text}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(iss)
  }
  return out
}

/** Filters ports to ACTIVE PORT/ANCHORAGE for new selections while always allowing currently saved portId. */
export function isEligiblePlanningPort(port: { status?: string; pointKind?: string }): boolean {
  const statusOk = !port.status || port.status === 'ACTIVE'
  const kindOk = !port.pointKind || port.pointKind === 'PORT' || port.pointKind === 'ANCHORAGE'
  return statusOk && kindOk
}
