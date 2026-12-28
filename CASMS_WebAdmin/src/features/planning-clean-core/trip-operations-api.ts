/**
 * SC-FE-R1 / R1.1-02: Port Operations & Trip Timing API adapters (TripOperationsApi).
 * Pure module (zero React/DOM imports) for direct Node testability.
 */

import { cleanCoreRequest } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'

export type TimingIncidentCategory =
  | 'WEATHER'
  | 'PORT_CONGESTION'
  | 'TECHNICAL'
  | 'OPERATIONAL'
  | 'OTHER'

export const TIMING_INCIDENT_CATEGORY_LABELS: Readonly<Record<TimingIncidentCategory, string>> = {
  WEATHER: 'Thời tiết / biển động',
  PORT_CONGESTION: 'Ùn tắc cầu cảng',
  TECHNICAL: 'Kỹ thuật tàu',
  OPERATIONAL: 'Điều phối vận hành',
  OTHER: 'Nguyên nhân khác',
}

export type OperationalStopTimelineView = {
  stopId: string
  seq: number
  portId: string
  portCode: string
  portName: string | null
  plannedArrivalAt: string | null
  plannedDepartureAt: string | null
  estimatedArrivalAt: string | null
  estimatedDepartureAt: string | null
  actualArrivalAt: string | null
  actualDepartureAt: string | null
  estimatedDelayMinutes: number | null
  actualDelayMinutes: number | null
}

export type TimingIncidentView = {
  id: string
  cruisePortId: string | null
  cruiseLegId: string | null
  category: TimingIncidentCategory
  delayKnown: boolean
  reportedDelayMinutes: number | null
  status: string
  internalNote: string | null
  publicSafeSummary: string | null
  occurredAt: string | null
  reportedBy: string | null
}

export type ActualStopEventView = {
  id: string
  stopId: string
  eventType: string
  occurredAt: string
  supersedesEventId: string | null
  correctionReason: string | null
  internalNote: string | null
  publicNotice: string | null
  recordedAt: string | null
  recordedBy: string | null
}

export type AffectedOperationalActivityView = {
  windowId: string | null
  offeringName: string
  stopId: string | null
  plannedStartsAt: string | null
  plannedEndsAt: string | null
  status?: string | null
  severity?: string | null
  impactReason: string
}

export type OperationalTimelineView = {
  cruiseId: string
  cruiseStatus: string
  revision: number
  stops: readonly OperationalStopTimelineView[]
  incidents: readonly TimingIncidentView[]
  actualEvents: readonly ActualStopEventView[]
  affectedActivities: readonly AffectedOperationalActivityView[]
}

export type OperationalEstimatePreviewResponse = {
  cruiseId: string
  baseRevision: number
  stops: readonly OperationalStopTimelineView[]
  affectedActivities: readonly AffectedOperationalActivityView[]
  warnings: readonly string[]
}

export type OperationalEstimatePayloadInput = {
  baseRevision: number
  stopId: string
  clientRequestId?: string
  mode: 'DELTA' | 'ABSOLUTE'
  delayDeltaMinutes?: number | null
  estimatedArrivalAt?: string | null
  estimatedDepartureAt?: string | null
  reason?: string | null
  internalNote?: string | null
  publicNotice?: string | null
}

export type TimingIncidentCreateRequest = {
  cruisePortId: string | null
  cruiseLegId: string | null
  category: TimingIncidentCategory
  delayKnown: boolean
  reportedDelayMinutes: number | null
  publicSafeSummary: string | null
  internalNote: string | null
  occurredAt: string
  clientRequestId: string
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function str(o: Record<string, unknown>, key: string, fallback = ''): string {
  const v = o[key]
  return typeof v === 'string' ? v : fallback
}

function optStr(o: Record<string, unknown>, key: string): string | null {
  const v = o[key]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

function num(o: Record<string, unknown>, key: string, fallback = 0): number {
  const v = o[key]
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return fallback
}

function optNum(o: Record<string, unknown>, key: string): number | null {
  const v = o[key]
  if (v === null || v === undefined) return null
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}

function decodeCategory(raw: unknown): TimingIncidentCategory {
  switch (raw) {
    case 'WEATHER':
    case 'PORT_CONGESTION':
    case 'TECHNICAL':
    case 'OPERATIONAL':
    case 'OTHER':
      return raw
    default:
      return 'OPERATIONAL'
  }
}

function decodeOperationalStop(raw: unknown): OperationalStopTimelineView {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu mốc thời gian vận hành điểm dừng không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_OPERATIONAL_STOP',
    })
  }
  const estimate = isRecord(raw.currentEstimate) ? raw.currentEstimate : raw
  const actual = isRecord(raw.actual) ? raw.actual : raw
  return {
    stopId: str(raw, 'stopId', str(raw, 'id')),
    seq: num(raw, 'seq'),
    portId: str(raw, 'portId'),
    portCode: str(raw, 'portCode'),
    portName: optStr(raw, 'portName'),
    plannedArrivalAt: optStr(raw, 'plannedArrivalAt'),
    plannedDepartureAt: optStr(raw, 'plannedDepartureAt'),
    estimatedArrivalAt: optStr(estimate, 'estimatedArrivalAt'),
    estimatedDepartureAt: optStr(estimate, 'estimatedDepartureAt'),
    actualArrivalAt: optStr(actual, 'actualArrivalAt'),
    actualDepartureAt: optStr(actual, 'actualDepartureAt'),
    estimatedDelayMinutes: optNum(raw, 'estimatedDelayMinutes') ?? optNum(raw, 'delayMinutes'),
    actualDelayMinutes: optNum(raw, 'actualDelayMinutes'),
  }
}

function decodeAffectedActivity(raw: unknown): AffectedOperationalActivityView | null {
  if (!isRecord(raw)) return null
  return {
    windowId: optStr(raw, 'windowId') ?? optStr(raw, 'offeringWindowId'),
    offeringName: str(raw, 'offeringName', str(raw, 'activityName', 'Hoạt động bị ảnh hưởng')),
    stopId: optStr(raw, 'stopId') ?? optStr(raw, 'cruisePortId'),
    plannedStartsAt: optStr(raw, 'fixedActivityStartsAt') ?? optStr(raw, 'plannedStartsAt') ?? optStr(raw, 'startsAt'),
    plannedEndsAt: optStr(raw, 'fixedActivityEndsAt') ?? optStr(raw, 'plannedEndsAt') ?? optStr(raw, 'endsAt'),
    status: optStr(raw, 'status'),
    severity: optStr(raw, 'severity'),
    impactReason: optStr(raw, 'summary') ?? str(raw, 'impactReason', str(raw, 'reason', 'Cần quản lý hoạt động rà soát lại lịch trình.')),
  }
}

export function decodeOperationalTimeline(raw: unknown): OperationalTimelineView {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu dòng thời gian vận hành không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_OPERATIONAL_TIMELINE',
    })
  }
  // An absent warning feed is not evidence that the schedule is clear.
  const warnings = 'activityImpactWarnings' in raw ? raw.activityImpactWarnings : raw.affectedActivities
  if (!Array.isArray(warnings) || !warnings.every(isRecord) || !Array.isArray(raw.stops)) {
    throw new CleanCoreApiError({
      message: 'Chưa thể đối chiếu lịch cảng và cảnh báo hoạt động.',
      status: 502, kind: 'malformed', code: 'INVALID_OPERATIONAL_TIMELINE',
    })
  }
  return {
    cruiseId: str(raw, 'cruiseId'),
    cruiseStatus: str(raw, 'cruiseStatus', str(raw, 'status', 'IN_PROGRESS')),
    revision: num(raw, 'revision', 1),
    stops: raw.stops.map(decodeOperationalStop),
    incidents: Array.isArray(raw.incidents)
      ? raw.incidents.filter(isRecord).map(i => ({
          id: str(i, 'id'),
          cruisePortId: optStr(i, 'cruisePortId') ?? optStr(i, 'stopId'),
          cruiseLegId: optStr(i, 'cruiseLegId'),
          category: decodeCategory(i.category),
          delayKnown: typeof i.delayKnown === 'boolean' ? i.delayKnown : optNum(i, 'reportedDelayMinutes') !== null,
          reportedDelayMinutes: optNum(i, 'reportedDelayMinutes'),
          status: str(i, 'status', 'OPEN'),
          internalNote: optStr(i, 'internalNote'),
          publicSafeSummary: optStr(i, 'publicSafeSummary') ?? optStr(i, 'publicNotice'),
          occurredAt: optStr(i, 'occurredAt') ?? optStr(i, 'reportedAt') ?? optStr(i, 'createdAt'),
          reportedBy: optStr(i, 'reportedBy'),
        }))
      : [],
    actualEvents: Array.isArray(raw.actualEvents)
      ? raw.actualEvents.filter(isRecord).map(e => ({
          id: str(e, 'id'),
          stopId: str(e, 'stopId'),
          eventType: str(e, 'eventType'),
          occurredAt: str(e, 'occurredAt'),
          supersedesEventId: optStr(e, 'supersedesEventId'),
          correctionReason: optStr(e, 'correctionReason'),
          internalNote: optStr(e, 'internalNote'),
          publicNotice: optStr(e, 'publicNotice'),
          recordedAt: optStr(e, 'recordedAt') ?? optStr(e, 'createdAt'),
          recordedBy: optStr(e, 'recordedBy'),
        }))
      : [],
    affectedActivities: warnings.map(decodeAffectedActivity).filter((x): x is AffectedOperationalActivityView => x !== null),
  }
}

/**
 * R1.1-02: Validates and builds exact TimingIncidentCreateRequest payload.
 * Uses delayKnown + reportedDelayMinutes (NEVER estimatedDelayMinutes).
 */
export function buildTimingIncidentPayload(input: {
  cruisePortId?: string | null
  cruiseLegId?: string | null
  category: TimingIncidentCategory
  delayKnown: boolean
  reportedDelayMinutes?: number | null
  publicSafeSummary?: string | null
  internalNote?: string | null
  occurredAt: string
  clientRequestId: string
}): TimingIncidentCreateRequest {
  const clientRequestId = input.clientRequestId?.trim() ?? ''
  if (!clientRequestId) {
    throw new CleanCoreApiError({
      message: 'Thiếu mã định danh yêu cầu chống trùng lặp.',
      status: 400,
      kind: 'config',
      code: 'CLIENT_REQUEST_ID_REQUIRED',
    })
  }
  const occurredAt = input.occurredAt?.trim() ?? ''
  if (!occurredAt || Number.isNaN(Date.parse(occurredAt))) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập thời điểm xảy ra sự cố hợp lệ.',
      status: 400,
      kind: 'config',
      code: 'INCIDENT_OCCURRED_AT_REQUIRED',
    })
  }
  const internalNote = input.internalNote?.trim() || null
  const publicSafeSummary = input.publicSafeSummary?.trim() || null
  if (!internalNote && !publicSafeSummary) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập mô tả sự cố (ghi chú nội bộ hoặc tóm tắt công khai).',
      status: 400,
      kind: 'config',
      code: 'INCIDENT_SUMMARY_REQUIRED',
    })
  }

  let reportedDelayMinutes: number | null = null
  if (input.delayKnown) {
    if (
      input.reportedDelayMinutes === null
      || input.reportedDelayMinutes === undefined
      || !Number.isInteger(input.reportedDelayMinutes)
      || input.reportedDelayMinutes < 0
    ) {
      throw new CleanCoreApiError({
        message: 'Khi đã xác định thời gian trễ, số phút trễ phải là số nguyên không âm.',
        status: 400,
        kind: 'config',
        code: 'INVALID_REPORTED_DELAY_MINUTES',
      })
    }
    reportedDelayMinutes = input.reportedDelayMinutes
  }

  return {
    cruisePortId: input.cruisePortId?.trim() || null,
    cruiseLegId: input.cruiseLegId?.trim() || null,
    category: input.category,
    delayKnown: input.delayKnown,
    reportedDelayMinutes: input.delayKnown ? reportedDelayMinutes : null,
    publicSafeSummary,
    internalNote,
    occurredAt,
    clientRequestId,
  }
}

/**
 * Builds strictly validated operational-estimate payload:
 * - Mutually exclusive: EITHER delayDeltaMinutes OR absolute estimatedArrivalAt/estimatedDepartureAt (never both).
 * - NEVER includes shiftActivities.
 */
export function buildOperationalEstimatePayload(input: OperationalEstimatePayloadInput): Record<string, unknown> {
  if (!input.stopId.trim()) {
    throw new CleanCoreApiError({
      message: 'Vui lòng chọn điểm dừng cần cập nhật dự kiến.',
      status: 400,
      kind: 'config',
      code: 'STOP_REQUIRED',
    })
  }
  const base: Record<string, unknown> = {
    baseRevision: input.baseRevision,
    stopId: input.stopId.trim(),
    ...(input.clientRequestId?.trim() ? { clientRequestId: input.clientRequestId.trim() } : {}),
    ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    ...(input.internalNote?.trim() ? { internalNote: input.internalNote.trim() } : {}),
    ...(input.publicNotice?.trim() ? { publicNotice: input.publicNotice.trim() } : {}),
  }

  if (input.mode === 'DELTA') {
    if (
      input.delayDeltaMinutes === null
      || input.delayDeltaMinutes === undefined
      || !Number.isInteger(input.delayDeltaMinutes)
      || input.delayDeltaMinutes === 0
    ) {
      throw new CleanCoreApiError({
        message: 'Số phút thay đổi phải là số nguyên khác 0.',
        status: 400,
        kind: 'config',
        code: 'INVALID_DELAY_DELTA_MINUTES',
      })
    }
    base.delayDeltaMinutes = input.delayDeltaMinutes
  } else {
    const arr = input.estimatedArrivalAt?.trim() || null
    const dep = input.estimatedDepartureAt?.trim() || null
    if (!arr && !dep) {
      throw new CleanCoreApiError({
        message: 'Vui lòng nhập ít nhất một mốc giờ đến hoặc giờ rời dự kiến.',
        status: 400,
        kind: 'config',
        code: 'ABSOLUTE_TIME_REQUIRED',
      })
    }
    if (arr) base.estimatedArrivalAt = arr
    if (dep) base.estimatedDepartureAt = dep
  }

  return base
}

export function getOperationalTimeline(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/operational-timeline`,
    auth: 'required',
    signal: params.signal,
    decode: decodeOperationalTimeline,
    fetchImpl: params.fetchImpl,
  })
}

export function reportTimingIncident(params: {
  cruiseId: string
  cruisePortId?: string | null
  cruiseLegId?: string | null
  category: TimingIncidentCategory
  delayKnown: boolean
  reportedDelayMinutes?: number | null
  publicSafeSummary?: string | null
  internalNote?: string | null
  occurredAt: string
  clientRequestId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const payload = buildTimingIncidentPayload(params)
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/timing-incidents`,
    auth: 'required',
    idempotencyKey: payload.clientRequestId,
    body: payload,
    signal: params.signal,
    decode: raw => (isRecord(raw) ? raw : {}),
    fetchImpl: params.fetchImpl,
  })
}

export function patchTimingIncident(params: {
  cruiseId: string
  incidentId: string
  delayKnown: boolean
  reportedDelayMinutes?: number | null
  publicSafeSummary?: string | null
  internalNote?: string | null
  status?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  if (
    params.delayKnown
    && (params.reportedDelayMinutes === null
      || params.reportedDelayMinutes === undefined
      || !Number.isInteger(params.reportedDelayMinutes)
      || params.reportedDelayMinutes < 0)
  ) {
    throw new CleanCoreApiError({
      message: 'Khi đã xác định thời gian trễ, số phút trễ phải là số nguyên không âm.',
      status: 400,
      kind: 'config',
      code: 'INVALID_REPORTED_DELAY_MINUTES',
    })
  }
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/cruises/${params.cruiseId}/timing-incidents/${params.incidentId}`,
    auth: 'required',
    body: {
      delayKnown: params.delayKnown,
      reportedDelayMinutes: params.delayKnown ? params.reportedDelayMinutes : null,
      ...(params.publicSafeSummary !== undefined ? { publicSafeSummary: params.publicSafeSummary?.trim() || null } : {}),
      ...(params.internalNote !== undefined ? { internalNote: params.internalNote?.trim() || null } : {}),
      ...(params.status ? { status: params.status } : {}),
    },
    signal: params.signal,
    decode: raw => (isRecord(raw) ? raw : {}),
    fetchImpl: params.fetchImpl,
  })
}

export function previewOperationalEstimate(params: {
  cruiseId: string
  input: OperationalEstimatePayloadInput
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const body = buildOperationalEstimatePayload(params.input)
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/operational-estimates/preview`,
    auth: 'required',
    body,
    signal: params.signal,
    decode: (raw): OperationalEstimatePreviewResponse => {
      if (!isRecord(raw)) {
        throw new CleanCoreApiError({
          message: 'Dữ liệu xem trước cập nhật dự kiến không hợp lệ.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_ESTIMATE_PREVIEW',
        })
      }
      return {
        cruiseId: str(raw, 'cruiseId', params.cruiseId),
        baseRevision: num(raw, 'baseRevision', params.input.baseRevision),
        stops: Array.isArray(raw.stops) ? raw.stops.map(decodeOperationalStop) : [],
        affectedActivities: Array.isArray(raw.affectedActivities)
          ? raw.affectedActivities.map(decodeAffectedActivity).filter((x): x is AffectedOperationalActivityView => x !== null)
          : [],
        warnings: Array.isArray(raw.warnings)
          ? raw.warnings.filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
          : [],
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function commitOperationalEstimate(params: {
  cruiseId: string
  input: OperationalEstimatePayloadInput & { clientRequestId: string }
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const body = buildOperationalEstimatePayload(params.input)
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/operational-estimates`,
    auth: 'required',
    idempotencyKey: params.input.clientRequestId,
    body,
    signal: params.signal,
    decode: decodeOperationalTimeline,
    fetchImpl: params.fetchImpl,
  })
}

export function recordActualStopEvent(params: {
  cruiseId: string
  stopId: string
  clientEventId: string
  eventType: 'ARRIVAL' | 'DEPARTURE'
  occurredAt: string
  supersedesEventId?: string | null
  correctionReason?: string | null
  internalNote?: string | null
  publicNotice?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  if (params.supersedesEventId && !(params.correctionReason?.trim())) {
    throw new CleanCoreApiError({
      message: 'Khi đính chính sự kiện thực tế phải nhập lý do đính chính.',
      status: 400,
      kind: 'config',
      code: 'CORRECTION_REASON_REQUIRED',
    })
  }
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/stops/${params.stopId}/actual-events`,
    auth: 'required',
    idempotencyKey: params.clientEventId,
    body: {
      clientEventId: params.clientEventId,
      eventType: params.eventType,
      occurredAt: params.occurredAt,
      ...(params.supersedesEventId ? { supersedesEventId: params.supersedesEventId } : {}),
      ...(params.correctionReason?.trim() ? { correctionReason: params.correctionReason.trim() } : {}),
      internalNote: params.internalNote?.trim() || null,
      publicNotice: params.publicNotice?.trim() || null,
    },
    signal: params.signal,
    decode: raw => (isRecord(raw) ? raw : {}),
    fetchImpl: params.fetchImpl,
  })
}
