/**
 * SC-FE-R1 / R1.1-02: Port Operations & Trip Timing API adapters (TripOperationsApi).
 * Pure module (zero React/DOM imports) for direct Node testability.
 */

import { cleanCoreRequest } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'

export type TimingIncidentCategory =
  | 'WEATHER'
  | 'TECHNICAL_DELAY'
  | 'PORT_RESTRICTION'
  | 'OPERATIONAL'
  | 'OTHER'

export const TIMING_INCIDENT_CATEGORY_LABELS: Readonly<Record<TimingIncidentCategory, string>> = {
  WEATHER: 'Thời tiết / biển động',
  PORT_RESTRICTION: 'Hạn chế / ùn tắc cầu cảng',
  TECHNICAL_DELAY: 'Kỹ thuật tàu',
  OPERATIONAL: 'Điều phối vận hành',
  OTHER: 'Nguyên nhân khác',
}

export type ActualStopEventType =
  | 'ACTUAL_ARRIVAL'
  | 'ACTUAL_DISEMBARK'
  | 'ACTUAL_RETURN_TO_SHIP'
  | 'ACTUAL_DEPARTURE'

export const ACTUAL_STOP_EVENT_TYPE_LABELS: Readonly<Record<ActualStopEventType, string>> = {
  ACTUAL_ARRIVAL: 'Cập cảng thực tế',
  ACTUAL_DISEMBARK: 'Khách bắt đầu xuống bờ',
  ACTUAL_RETURN_TO_SHIP: 'Khách quay lại tàu',
  ACTUAL_DEPARTURE: 'Rời cảng thực tế',
}

export type StopActualEventAllowance = {
  readonly stopKind: 'DEPARTURE' | 'INTERMEDIATE' | 'FINAL'
  readonly allowedTypes: readonly ActualStopEventType[]
  readonly disallowedReasons: Readonly<Partial<Record<ActualStopEventType, string>>>
  readonly recommendedNext: ActualStopEventType | null
}

/**
 * Mirrors BE PR #163 (BE-03 + R01) VoyagePortOperationsService.recordActualStopEvent():
 * - Departure port (seq == 1): ACTUAL_DEPARTURE allowed directly without ACTUAL_ARRIVAL.
 * - Intermediate port (1 < seq < maxSeq): ACTUAL_ARRIVAL required first; ARRIVAL -> DEPARTURE valid if no disembark;
 *   if ACTUAL_DISEMBARK recorded, ACTUAL_RETURN_TO_SHIP required before ACTUAL_DEPARTURE.
 * - Final port (maxSeq > 1 && seq == maxSeq): ACTUAL_DEPARTURE strictly disallowed; ACTUAL_ARRIVAL ends voyage port log.
 */
export function evaluateAllowedActualStopEvents(
  stop: Pick<
    OperationalStopTimelineView,
    'seq' | 'actualArrivalAt' | 'actualDisembarkAt' | 'actualReturnToShipAt' | 'actualDepartureAt'
  >,
  maxSeq: number,
): StopActualEventAllowance {
  const isFinal = maxSeq > 1 && stop.seq === maxSeq
  const isDeparture = stop.seq === 1
  const stopKind: StopActualEventAllowance['stopKind'] = isFinal ? 'FINAL' : isDeparture ? 'DEPARTURE' : 'INTERMEDIATE'

  const disallowed: Partial<Record<ActualStopEventType, string>> = {}
  const allowed: ActualStopEventType[] = []

  // 1. ACTUAL_ARRIVAL
  if (stop.actualArrivalAt) {
    disallowed.ACTUAL_ARRIVAL = 'Đã ghi nhận (dùng Đính chính nếu cần sửa giờ)'
  } else {
    allowed.push('ACTUAL_ARRIVAL')
  }

  // 2. ACTUAL_DISEMBARK
  if (stop.actualDisembarkAt) {
    disallowed.ACTUAL_DISEMBARK = 'Đã ghi nhận (dùng Đính chính nếu cần sửa giờ)'
  } else if (!isDeparture && !stop.actualArrivalAt) {
    disallowed.ACTUAL_DISEMBARK = 'Cần ghi nhận cập cảng trước'
  } else {
    allowed.push('ACTUAL_DISEMBARK')
  }

  // 3. ACTUAL_RETURN_TO_SHIP
  if (stop.actualReturnToShipAt) {
    disallowed.ACTUAL_RETURN_TO_SHIP = 'Đã ghi nhận (dùng Đính chính nếu cần sửa giờ)'
  } else if (!isDeparture && !stop.actualArrivalAt) {
    disallowed.ACTUAL_RETURN_TO_SHIP = 'Cần ghi nhận cập cảng trước'
  } else if (!stop.actualDisembarkAt) {
    disallowed.ACTUAL_RETURN_TO_SHIP = 'Cần ghi nhận khách xuống bờ trước'
  } else {
    allowed.push('ACTUAL_RETURN_TO_SHIP')
  }

  // 4. ACTUAL_DEPARTURE
  if (isFinal) {
    disallowed.ACTUAL_DEPARTURE = 'Không áp dụng tại cảng cuối hải trình'
  } else if (stop.actualDepartureAt) {
    disallowed.ACTUAL_DEPARTURE = 'Đã ghi nhận (dùng Đính chính nếu cần sửa giờ)'
  } else if (!isDeparture && !stop.actualArrivalAt) {
    disallowed.ACTUAL_DEPARTURE = 'Cần ghi nhận cập cảng trước'
  } else if (stop.actualDisembarkAt && !stop.actualReturnToShipAt) {
    disallowed.ACTUAL_DEPARTURE = 'Cần ghi nhận khách quay lại tàu trước khi rời cảng'
  } else {
    allowed.push('ACTUAL_DEPARTURE')
  }

  let recommendedNext: ActualStopEventType | null
  if (isDeparture) {
    if (!stop.actualDepartureAt && (!stop.actualDisembarkAt || stop.actualReturnToShipAt)) {
      recommendedNext = 'ACTUAL_DEPARTURE'
    } else if (stop.actualDisembarkAt && !stop.actualReturnToShipAt) {
      recommendedNext = 'ACTUAL_RETURN_TO_SHIP'
    } else {
      recommendedNext = allowed[0] ?? null
    }
  } else if (isFinal) {
    if (!stop.actualArrivalAt) {
      recommendedNext = 'ACTUAL_ARRIVAL'
    } else if (stop.actualDisembarkAt && !stop.actualReturnToShipAt) {
      recommendedNext = 'ACTUAL_RETURN_TO_SHIP'
    } else {
      recommendedNext = null
    }
  } else {
    if (!stop.actualArrivalAt) {
      recommendedNext = 'ACTUAL_ARRIVAL'
    } else if (stop.actualDisembarkAt && !stop.actualReturnToShipAt) {
      recommendedNext = 'ACTUAL_RETURN_TO_SHIP'
    } else if (!stop.actualDepartureAt) {
      recommendedNext = 'ACTUAL_DEPARTURE'
    } else {
      recommendedNext = null
    }
  }

  return {
    stopKind,
    allowedTypes: allowed,
    disallowedReasons: disallowed,
    recommendedNext,
  }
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
  effectiveArrivalAt: string | null
  effectiveDepartureAt: string | null
  estimateRevision: number | null
  overdueNeedsReport: boolean
  actualArrivalAt: string | null
  actualDepartureAt: string | null
  actualDisembarkAt: string | null
  actualReturnToShipAt: string | null
  arrivalExceedsMaxSpeed: boolean
  arrivalDiscrepancyNote: string | null
  timingStatus: string | null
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
  revision: number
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
  exceedsMaxSpeed?: boolean
  discrepancyNote?: string | null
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

export type DownstreamConflictView = {
  code: string
  severity: string
  entityId: string | null
  message: string
}

export type OperationalTimelineView = {
  cruiseId: string
  cruiseStatus: string
  revision: number
  stops: readonly OperationalStopTimelineView[]
  incidents: readonly TimingIncidentView[]
  actualEvents: readonly ActualStopEventView[]
  affectedActivities: readonly AffectedOperationalActivityView[]
  downstreamConflicts: readonly DownstreamConflictView[]
}

export type OperationalEstimatePreviewResponse = {
  cruiseId: string
  targetStopId: string | null
  feasible: boolean
  baseRevision: number
  stops: readonly OperationalStopTimelineView[]
  affectedActivities: readonly AffectedOperationalActivityView[]
  warnings: readonly string[]
  notice: string | null
}

export type OperationalEstimatePayloadInput = {
  baseRevision: number
  stopId: string
  clientRequestId?: string
  incidentId?: string | null
  confirmStopIds?: readonly string[]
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
    case 'TECHNICAL_DELAY':
    case 'PORT_RESTRICTION':
    case 'OPERATIONAL':
    case 'OTHER':
      return raw
    case 'PORT_CONGESTION':
      return 'PORT_RESTRICTION'
    case 'TECHNICAL':
      return 'TECHNICAL_DELAY'
    default:
      throw new CleanCoreApiError({ message: 'Loại sự cố chưa được hỗ trợ. Hãy tải lại lịch cảng.',
        kind: 'malformed', status: 502, code: 'INVALID_INCIDENT_CATEGORY' })
  }
}

export function normalizeActualEventType(raw: string): ActualStopEventType {
  switch (raw) {
    case 'ACTUAL_ARRIVAL':
    case 'ARRIVAL':
      return 'ACTUAL_ARRIVAL'
    case 'ACTUAL_DISEMBARK':
      return 'ACTUAL_DISEMBARK'
    case 'ACTUAL_RETURN_TO_SHIP':
      return 'ACTUAL_RETURN_TO_SHIP'
    case 'ACTUAL_DEPARTURE':
    case 'DEPARTURE':
      return 'ACTUAL_DEPARTURE'
    default:
      throw new CleanCoreApiError({ message: 'Không xác định được loại sự kiện thực tế.',
        kind: 'malformed', status: 502, code: 'INVALID_ACTUAL_EVENT_TYPE' })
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
  // Keep the timeline readable, but an existing estimate without its revision cannot be edited.
  const revision = raw.currentEstimate == null
    ? (raw.estimateRevision ?? (raw.estimatedArrivalAt || raw.estimatedDepartureAt ? null : 0))
    : isRecord(raw.currentEstimate) ? raw.currentEstimate.estimateRevision : null
  const actual = isRecord(raw.actual) ? raw.actual : raw
  const plannedArrivalAt = optStr(raw, 'plannedArrivalAt')
  const plannedDepartureAt = optStr(raw, 'plannedDepartureAt')
  const effectiveArrivalAt = optStr(raw, 'effectiveArrivalAt')
  const effectiveDepartureAt = optStr(raw, 'effectiveDepartureAt')
  const rawEstArrival = optStr(estimate, 'estimatedArrivalAt')
  const rawEstDeparture = optStr(estimate, 'estimatedDepartureAt')
  // Preview responses from BE populate effectiveArrivalAt/effectiveDepartureAt even when currentEstimate is null
  const estimatedArrivalAt = rawEstArrival ?? (effectiveArrivalAt && effectiveArrivalAt !== plannedArrivalAt ? effectiveArrivalAt : null)
  const estimatedDepartureAt = rawEstDeparture ?? (effectiveDepartureAt && effectiveDepartureAt !== plannedDepartureAt ? effectiveDepartureAt : null)
  const actualArrivalAt = optStr(actual, 'actualArrivalAt')
  const beDelay = optNum(raw, 'delayMinutes')
  const explicitActualDelay = optNum(raw, 'actualDelayMinutes')
  const explicitEstDelay = optNum(raw, 'estimatedDelayMinutes') ?? optNum(estimate, 'delayDeltaMinutes')
  const computedEstDelay =
    explicitEstDelay !== null
      ? explicitEstDelay
      : !actualArrivalAt
        ? beDelay
        : estimatedArrivalAt && plannedArrivalAt && Number.isFinite(Date.parse(estimatedArrivalAt)) && Number.isFinite(Date.parse(plannedArrivalAt))
          ? Math.round((Date.parse(estimatedArrivalAt) - Date.parse(plannedArrivalAt)) / 60_000)
          : null
  const computedActualDelay =
    explicitActualDelay !== null
      ? explicitActualDelay
      : actualArrivalAt
        ? beDelay
        : null
  return {
    stopId: str(raw, 'stopId', str(raw, 'id')),
    seq: num(raw, 'seq'),
    portId: str(raw, 'portId'),
    portCode: str(raw, 'portCode'),
    portName: optStr(raw, 'portName'),
    plannedArrivalAt,
    plannedDepartureAt,
    estimatedArrivalAt,
    estimatedDepartureAt,
    effectiveArrivalAt: effectiveArrivalAt ?? actualArrivalAt ?? estimatedArrivalAt ?? plannedArrivalAt,
    effectiveDepartureAt: effectiveDepartureAt ?? optStr(actual, 'actualDepartureAt') ?? estimatedDepartureAt ?? plannedDepartureAt,
    estimateRevision: typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0 ? revision : null,
    overdueNeedsReport: estimate.overdueNeedsReport === true,
    actualArrivalAt,
    actualDepartureAt: optStr(actual, 'actualDepartureAt'),
    actualDisembarkAt: optStr(actual, 'actualDisembarkAt'),
    actualReturnToShipAt: optStr(actual, 'actualReturnToShipAt'),
    arrivalExceedsMaxSpeed: actual.arrivalExceedsMaxSpeed === true,
    arrivalDiscrepancyNote: optStr(actual, 'arrivalDiscrepancyNote'),
    timingStatus: optStr(raw, 'timingStatus'),
    estimatedDelayMinutes: computedEstDelay,
    actualDelayMinutes: computedActualDelay,
  }
}

export function decodeActualStopEvent(raw: unknown): ActualStopEventView | null {
  if (!isRecord(raw)) return null
  const exceedsMaxSpeed = raw.exceedsMaxSpeedFlag === true || raw.exceedsMaxSpeed === true
  const discrepancyNote = optStr(raw, 'discrepancyNote')
  return {
    id: str(raw, 'id'),
    stopId: str(raw, 'cruisePortId', str(raw, 'stopId')),
    eventType: normalizeActualEventType(str(raw, 'eventType')),
    occurredAt: str(raw, 'actualAt', str(raw, 'occurredAt')),
    supersedesEventId: optStr(raw, 'supersedesEventId'),
    correctionReason: optStr(raw, 'correctionReason'),
    internalNote: optStr(raw, 'operationalNote') ?? optStr(raw, 'internalNote'),
    publicNotice: optStr(raw, 'publicNotice'),
    recordedAt: optStr(raw, 'recordedAt') ?? optStr(raw, 'createdAt'),
    recordedBy: optStr(raw, 'recordedBy'),
    ...(exceedsMaxSpeed ? { exceedsMaxSpeed: true } : {}),
    ...(discrepancyNote ? { discrepancyNote } : {}),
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
    // Fail-closed: never default missing status to IN_PROGRESS
    cruiseStatus: str(raw, 'cruiseStatus', str(raw, 'status', '')),
    revision: num(raw, 'revision', 0),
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
          revision: num(i, 'revision', 0),
        }))
      : [],
    actualEvents: Array.isArray(raw.actualEvents)
      ? raw.actualEvents.map(decodeActualStopEvent).filter((x): x is ActualStopEventView => x !== null)
      : [],
    affectedActivities: warnings.map(decodeAffectedActivity).filter((x): x is AffectedOperationalActivityView => x !== null),
    downstreamConflicts: Array.isArray(raw.downstreamConflicts)
      ? raw.downstreamConflicts
          .filter(isRecord)
          .map(c => ({
            code: str(c, 'code', 'CONFLICT'),
            severity: str(c, 'severity', 'WARNING'),
            entityId: optStr(c, 'entityId'),
            message: str(c, 'message'),
          }))
          .filter(c => Boolean(c.message))
      : [],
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
    category: decodeCategory(input.category),
    delayKnown: input.delayKnown,
    reportedDelayMinutes: input.delayKnown ? reportedDelayMinutes : null,
    publicSafeSummary,
    internalNote,
    occurredAt,
    clientRequestId,
  }
}

/**
 * Builds strictly validated operational-estimate payload matching BE TripOpsDtos
 * (@JsonIgnoreProperties(ignoreUnknown = false)):
 * - Preview: { targetStopId, incidentId?, estimatedArrivalAt?, estimatedDepartureAt?, delayDeltaMinutes?, baseRevision, publicSafeReason?, internalNote? }
 * - Commit: Preview fields + { confirmStopIds?, clientRequestId }
 * - Mutually exclusive: EITHER delayDeltaMinutes OR absolute estimatedArrivalAt/estimatedDepartureAt (never both).
 * - NEVER includes shiftActivities.
 */
export function buildOperationalEstimatePayload(
  input: OperationalEstimatePayloadInput,
  forCommit: boolean = Boolean(input.clientRequestId?.trim()),
): Record<string, unknown> {
  if (!input.stopId.trim()) {
    throw new CleanCoreApiError({
      message: 'Vui lòng chọn điểm dừng cần cập nhật dự kiến.',
      status: 400,
      kind: 'config',
      code: 'STOP_REQUIRED',
    })
  }
  // FE-OPS-01: Never promote internal reason into customer-facing publicSafeReason.
  const publicSafeReason = input.publicNotice?.trim() || null
  const base: Record<string, unknown> = {
    baseRevision: input.baseRevision,
    targetStopId: input.stopId.trim(),
    ...(input.incidentId?.trim() ? { incidentId: input.incidentId.trim() } : {}),
    ...(publicSafeReason ? { publicSafeReason } : {}),
    ...(input.internalNote?.trim() ? { internalNote: input.internalNote.trim() } : {}),
  }
  if (forCommit) {
    if (input.clientRequestId?.trim()) base.clientRequestId = input.clientRequestId.trim()
    if (input.confirmStopIds && input.confirmStopIds.length > 0) base.confirmStopIds = [...input.confirmStopIds]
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

export function listActualStopEvents(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/actual-itinerary`,
    auth: 'required',
    signal: params.signal,
    decode: (raw): ActualStopEventView[] => {
      if (!Array.isArray(raw)) return []
      return raw.map(decodeActualStopEvent).filter((x): x is ActualStopEventView => x !== null)
    },
    fetchImpl: params.fetchImpl,
  })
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
  revision?: number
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
      ...(params.revision !== undefined ? { revision: params.revision } : {}),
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
  const body = buildOperationalEstimatePayload(params.input, false)
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/operational-estimates/preview`,
    auth: 'required',
    body,
    signal: params.signal,
    decode: (raw): OperationalEstimatePreviewResponse => {
      if (!isRecord(raw) || typeof raw.feasible !== 'boolean'
        || (raw.cruiseId !== undefined && raw.cruiseId !== params.cruiseId)
        || (raw.targetStopId !== undefined && raw.targetStopId !== params.input.stopId)
        || (raw.baseRevision !== undefined && raw.baseRevision !== params.input.baseRevision)
        || !Array.isArray(raw.projectedStops) || !raw.projectedStops.every(isRecord)
        || !Array.isArray(raw.projectedActivityImpacts) || !raw.projectedActivityImpacts.every(isRecord)
        || !Array.isArray(raw.downstreamConflicts)
        || !raw.downstreamConflicts.every(item => (typeof item === 'string' && item.trim())
          || (isRecord(item) && optStr(item, 'message') && !(raw.feasible && item.severity === 'BLOCKER')))
        || (raw.feasible && (raw.cruiseId !== params.cruiseId || raw.targetStopId !== params.input.stopId
          || !raw.projectedStops.some(stop => stop.stopId === params.input.stopId)))) {
        throw new CleanCoreApiError({
          message: 'Chưa kiểm tra được ảnh hưởng của thay đổi. Vui lòng tải lại và xem trước lần nữa.',
          status: 502, kind: 'malformed', code: 'INVALID_ESTIMATE_PREVIEW',
        })
      }
      const rawStops = raw.projectedStops
      const rawImpacts = raw.projectedActivityImpacts
      const rawWarnings: string[] = []
      if (Array.isArray(raw.downstreamConflicts)) {
        for (const item of raw.downstreamConflicts) {
          if (typeof item === 'string' && item.trim()) {
            rawWarnings.push(item.trim())
          } else if (isRecord(item) && typeof item.message === 'string' && item.message.trim()) {
            rawWarnings.push(item.message.trim())
          }
        }
      }
      if (Array.isArray(raw.warnings)) {
        for (const w of raw.warnings) {
          if (typeof w === 'string' && w.trim()) rawWarnings.push(w.trim())
        }
      }
      return {
        cruiseId: str(raw, 'cruiseId', params.cruiseId),
        targetStopId: optStr(raw, 'targetStopId') ?? params.input.stopId,
        feasible: raw.feasible,
        baseRevision: num(raw, 'baseRevision', params.input.baseRevision),
        stops: rawStops.map(decodeOperationalStop),
        affectedActivities: rawImpacts
          .map(decodeAffectedActivity)
          .filter((x): x is AffectedOperationalActivityView => x !== null),
        warnings: rawWarnings,
        notice: optStr(raw, 'notice'),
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
  const body = buildOperationalEstimatePayload(params.input, true)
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
  eventType: ActualStopEventType | 'ARRIVAL' | 'DEPARTURE'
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
  const operationalNote = params.internalNote?.trim() || null
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/stops/${params.stopId}/actual-events`,
    auth: 'required',
    idempotencyKey: params.clientEventId,
    // Matches BE TripOpsDtos.ActualStopEventInput (@JsonIgnoreProperties(ignoreUnknown = false))
    body: {
      clientEventId: params.clientEventId,
      eventType: normalizeActualEventType(params.eventType),
      actualAt: params.occurredAt,
      ...(params.supersedesEventId ? { supersedesEventId: params.supersedesEventId } : {}),
      ...(params.correctionReason?.trim() ? { correctionReason: params.correctionReason.trim() } : {}),
      operationalNote,
    },
    signal: params.signal,
    decode: raw => (isRecord(raw) ? raw : {}),
    fetchImpl: params.fetchImpl,
  })
}

/**
 * FE-OPS-03: True only when an error guarantees the backend did NOT persist the mutation.
 * Timeout, network, and 5xx errors MUST retain the same Idempotency-Key across retries.
 */
export function isDefinitiveNonCreatedError(err: unknown): boolean {
  return (
    err instanceof CleanCoreApiError
    && err.kind === 'http'
    && (err.status === 400 || err.status === 403 || err.status === 404 || err.status === 409 || err.status === 422)
  )
}

// --- Post-Approval Voyage Execution, T-3 Ship Inspection, Actual Cost & Offline Sync Closure ---

export type CruiseLifecycleTransitionView = {
  cruiseId: string
  status: string
  saleControl: string
  actualDepartureAt: string | null
  actualReturnAt: string | null
  revision: number
}

function decodeLifecycleTransition(raw: unknown, fallbackCruiseId: string): CruiseLifecycleTransitionView {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Phản hồi chuyển trạng thái vận hành chuyến không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_LIFECYCLE_RESPONSE',
    })
  }
  return {
    cruiseId: str(raw, 'cruiseId', fallbackCruiseId),
    status: str(raw, 'status'),
    saleControl: str(raw, 'saleControl'),
    actualDepartureAt: optStr(raw, 'actualDepartureAt'),
    actualReturnAt: optStr(raw, 'actualReturnAt'),
    revision: num(raw, 'revision', 0),
  }
}

export function startCruiseVoyage(params: {
  cruiseId: string
  revision: number
  note?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/start`,
    auth: 'required',
    body: {
      revision: params.revision,
      ...(params.note?.trim() ? { note: params.note.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeLifecycleTransition(raw, params.cruiseId),
    fetchImpl: params.fetchImpl,
  })
}

export function completeCruiseVoyage(params: {
  cruiseId: string
  revision: number
  note?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/complete`,
    auth: 'required',
    body: {
      revision: params.revision,
      ...(params.note?.trim() ? { note: params.note.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeLifecycleTransition(raw, params.cruiseId),
    fetchImpl: params.fetchImpl,
  })
}

export type ShipInspectionItemView = {
  id: string
  itemCode: string
  label: string
  mandatory: boolean
  passed: boolean
  evidenceNote: string | null
  checkedBy: string | null
  checkedAt: string | null
}

export type ShipInspectionView = {
  id: string
  cruiseId: string
  shipId: string
  status: string
  departureReady: boolean
  checklistTemplateId: string | null
  t3Policy: string | null
  dueStatus: string | null
  items: readonly ShipInspectionItemView[]
}

function decodeShipInspection(raw: unknown): ShipInspectionView {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu hồ sơ kiểm tra tàu trước khởi hành không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_SHIP_INSPECTION',
    })
  }
  return {
    id: str(raw, 'id'),
    cruiseId: str(raw, 'cruiseId'),
    shipId: str(raw, 'shipId'),
    status: str(raw, 'status', 'PENDING'),
    departureReady: raw.departureReady === true,
    checklistTemplateId: optStr(raw, 'checklistTemplateId'),
    t3Policy: optStr(raw, 't3Policy'),
    dueStatus: optStr(raw, 'dueStatus'),
    items: raw.items.filter(isRecord).map(it => ({
      id: str(it, 'id'),
      itemCode: str(it, 'itemCode'),
      label: str(it, 'label'),
      mandatory: it.mandatory === true,
      passed: it.passed === true,
      evidenceNote: optStr(it, 'evidenceNote'),
      checkedBy: optStr(it, 'checkedBy'),
      checkedAt: optStr(it, 'checkedAt'),
    })),
  }
}

export function getCruiseShipInspection(params: {
  cruiseId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/inspection`,
    auth: 'required',
    signal: params.signal,
    decode: decodeShipInspection,
    fetchImpl: params.fetchImpl,
  })
}

export function upsertCruiseInspectionItem(params: {
  cruiseId: string
  itemCode: string
  label: string
  mandatory: boolean
  passed: boolean
  evidenceNote?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PUT',
    path: `/cruises/${params.cruiseId}/inspection/items`,
    auth: 'required',
    body: {
      itemCode: params.itemCode.trim(),
      label: params.label.trim(),
      mandatory: params.mandatory,
      passed: params.passed,
      evidenceNote: params.evidenceNote?.trim() || null,
    },
    signal: params.signal,
    decode: decodeShipInspection,
    fetchImpl: params.fetchImpl,
  })
}

export function updateCruiseActualCost(params: {
  cruiseId: string
  costId: string
  actualVnd: number
  expectedRevision?: number | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  if (!Number.isSafeInteger(params.actualVnd) || params.actualVnd < 0) {
    throw new CleanCoreApiError({
      message: 'Chi phí thực tế phải là số nguyên không âm (VND).',
      status: 400,
      kind: 'config',
      code: 'INVALID_ACTUAL_COST_VND',
    })
  }
  return cleanCoreRequest({
    method: 'PUT',
    path: `/cruises/${params.cruiseId}/costs/${params.costId}/actual`,
    auth: 'required',
    body: {
      actualVnd: params.actualVnd,
      ...(params.expectedRevision !== undefined && params.expectedRevision !== null
        ? { expectedRevision: params.expectedRevision }
        : {}),
    },
    signal: params.signal,
    decode: raw => (isRecord(raw) ? raw : {}),
    fetchImpl: params.fetchImpl,
  })
}

export type SyncSourceSummaryView = {
  sourceId: string
  sourceType: string
  originKind: string
  deviceId: string | null
  actorUserId: string | null
  sourceStatus: string
  declaredEventCount: number | null
  acknowledgedAt: string | null
  diagnosticNote: string | null
}

export type CruiseSyncStatusView = {
  cruiseId: string
  cruiseCode: string
  cruiseStatus: string
  syncStatus: string
  sourceInventoryStatus: string
  expectedSourceCount: number
  reconciledSourceCount: number
  missingSourceCount: number
  openReviewCount: number
  acceptedOfflineCount: number
  rejectedOfflineCount: number
  eligibleToClose: boolean
  closureBlockers: readonly string[]
  closedAt: string | null
  closureNote: string | null
  reopenedAt: string | null
  reopenReason: string | null
  sources: readonly SyncSourceSummaryView[]
}

export type OfflineReviewResolutionAction = 'APPROVE_REPROCESS' | 'REJECT_CLOSE'

function decodeCruiseSyncStatus(raw: unknown): CruiseSyncStatusView {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu trạng thái đồng bộ chuyến không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_SYNC_STATUS',
    })
  }
  return {
    cruiseId: str(raw, 'cruiseId'),
    cruiseCode: str(raw, 'cruiseCode'),
    cruiseStatus: str(raw, 'cruiseStatus'),
    syncStatus: str(raw, 'syncStatus', 'NOT_STARTED'),
    sourceInventoryStatus: str(raw, 'sourceInventoryStatus', 'UNPREPARED'),
    expectedSourceCount: num(raw, 'expectedSourceCount', 0),
    reconciledSourceCount: num(raw, 'reconciledSourceCount', 0),
    missingSourceCount: num(raw, 'missingSourceCount', 0),
    openReviewCount: num(raw, 'openReviewCount', 0),
    acceptedOfflineCount: num(raw, 'acceptedOfflineCount', 0),
    rejectedOfflineCount: num(raw, 'rejectedOfflineCount', 0),
    eligibleToClose: raw.eligibleToClose === true,
    closureBlockers: Array.isArray(raw.closureBlockers)
      ? raw.closureBlockers.filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
      : [],
    closedAt: optStr(raw, 'closedAt'),
    closureNote: optStr(raw, 'closureNote'),
    reopenedAt: optStr(raw, 'reopenedAt'),
    reopenReason: optStr(raw, 'reopenReason'),
    sources: Array.isArray(raw.sources)
      ? raw.sources.filter(isRecord).map(s => ({
          sourceId: str(s, 'sourceId'),
          sourceType: str(s, 'sourceType'),
          originKind: str(s, 'originKind'),
          deviceId: optStr(s, 'deviceId'),
          actorUserId: optStr(s, 'actorUserId'),
          sourceStatus: str(s, 'sourceStatus'),
          declaredEventCount: optNum(s, 'declaredEventCount'),
          acknowledgedAt: optStr(s, 'acknowledgedAt'),
          diagnosticNote: optStr(s, 'diagnosticNote'),
        }))
      : [],
  }
}

export function getCruiseSyncStatus(params: {
  cruiseId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/sync-status`,
    auth: 'required',
    signal: params.signal,
    decode: decodeCruiseSyncStatus,
    fetchImpl: params.fetchImpl,
  })
}

export function confirmCruiseZeroSyncSources(params: {
  cruiseId: string
  note: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const trimmed = params.note.trim()
  if (!trimmed) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập ghi chú xác nhận không có nguồn ngoại tuyến.',
      status: 400,
      kind: 'config',
      code: 'ZERO_SOURCE_NOTE_REQUIRED',
    })
  }
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/sync/confirm-zero-sources`,
    auth: 'required',
    body: { note: trimmed },
    signal: params.signal,
    decode: decodeCruiseSyncStatus,
    fetchImpl: params.fetchImpl,
  })
}

export function closeCruiseSync(params: {
  cruiseId: string
  note?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/sync/close`,
    auth: 'required',
    body: params.note?.trim() ? { note: params.note.trim() } : {},
    signal: params.signal,
    decode: decodeCruiseSyncStatus,
    fetchImpl: params.fetchImpl,
  })
}

export function reopenCruiseSync(params: {
  cruiseId: string
  reason: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const trimmed = params.reason.trim()
  if (!trimmed) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập lý do mở lại đồng bộ chuyến.',
      status: 400,
      kind: 'config',
      code: 'REOPEN_REASON_REQUIRED',
    })
  }
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/sync/reopen`,
    auth: 'required',
    body: { reason: trimmed },
    signal: params.signal,
    decode: decodeCruiseSyncStatus,
    fetchImpl: params.fetchImpl,
  })
}

export function resolveCruiseOfflineReview(params: {
  cruiseId: string
  reviewId: string
  action: OfflineReviewResolutionAction
  note: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const trimmed = params.note.trim()
  if (!trimmed) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập ghi chú lý do xử lý bản ghi ngoại tuyến.',
      status: 400,
      kind: 'config',
      code: 'OFFLINE_REVIEW_NOTE_REQUIRED',
    })
  }
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/offline-reviews/${params.reviewId}/resolve`,
    auth: 'required',
    body: {
      action: params.action,
      note: trimmed,
    },
    signal: params.signal,
    decode: raw => (isRecord(raw) ? raw : {}),
    fetchImpl: params.fetchImpl,
  })
}

export type CruiseOfflineReviewItem = {
  reviewId: string
  clientEventId: string
  cruiseId: string
  eventType: string
  actorType: string | null
  deviceId: string | null
  occurredAt: string
  receivedAt: string | null
  status: string
  reasonCode: string | null
  note: string | null
  legacyV34: boolean
  resolutionStatus: string | null
  resolvedAt: string | null
  resolutionNote: string | null
}

export function listCruiseOfflineReviewsForStudio(params: {
  cruiseId: string
  status?: 'NEEDS_REVIEW' | 'ALL'
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const query: Record<string, string | undefined> = {}
  if (params.status) query.status = params.status
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/offline-reviews`,
    auth: 'required',
    query,
    signal: params.signal,
    decode: (raw): readonly CruiseOfflineReviewItem[] => {
      if (!Array.isArray(raw)) return []
      return raw.filter(isRecord).map(r => ({
        reviewId: str(r, 'reviewId'),
        clientEventId: str(r, 'clientEventId'),
        cruiseId: str(r, 'cruiseId', params.cruiseId),
        eventType: str(r, 'eventType'),
        actorType: optStr(r, 'actorType'),
        deviceId: optStr(r, 'deviceId'),
        occurredAt: str(r, 'occurredAt'),
        receivedAt: optStr(r, 'receivedAt'),
        status: str(r, 'status'),
        reasonCode: optStr(r, 'reasonCode'),
        note: optStr(r, 'note'),
        legacyV34: r.legacyV34 === true,
        resolutionStatus: optStr(r, 'resolutionStatus'),
        resolvedAt: optStr(r, 'resolvedAt'),
        resolutionNote: optStr(r, 'resolutionNote'),
      }))
    },
    fetchImpl: params.fetchImpl,
  })
}

export function markSyncSourceDiagnostic(params: {
  cruiseId: string
  sourceId: string
  note: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const trimmed = params.note.trim()
  if (!trimmed) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập ghi chú sự cố nguồn thiết bị ngoại tuyến.',
      status: 400,
      kind: 'config',
      code: 'SOURCE_DIAGNOSTIC_NOTE_REQUIRED',
    })
  }
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/sync/sources/${params.sourceId}/diagnostic`,
    auth: 'required',
    body: { note: trimmed },
    signal: params.signal,
    decode: (raw): SyncSourceSummaryView => {
      if (!isRecord(raw)) {
        throw new CleanCoreApiError({
          message: 'Phản hồi đánh dấu sự cố nguồn không hợp lệ.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_SOURCE_DIAGNOSTIC',
        })
      }
      return {
        sourceId: str(raw, 'sourceId', params.sourceId),
        sourceType: str(raw, 'sourceType'),
        originKind: str(raw, 'originKind'),
        deviceId: optStr(raw, 'deviceId'),
        actorUserId: optStr(raw, 'actorUserId'),
        sourceStatus: str(raw, 'sourceStatus'),
        declaredEventCount: optNum(raw, 'declaredEventCount'),
        acknowledgedAt: optStr(raw, 'acknowledgedAt'),
        diagnosticNote: optStr(raw, 'diagnosticNote'),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

/**
 * Normalizes operational timeline/conflict/warning text from BE so internal role abbreviations
 * (OPS, ASM/Staff Manager) or raw conflict code prefixes never leak into user-facing UI (P01–P07).
 */
export function sanitizeOpsNarrativeVi(raw: string | null | undefined): string {
  if (!raw) return ''
  let text = raw.trim()
  if (!text) return ''
  text = text.replace(/^(RETURN_BOUNDARY_EXCEEDED|NEXT_VOYAGE_TURNAROUND_CONFLICT):\s*/i, '')
  text = text.replace(/ASM\/Staff Manager/gi, 'Quản lý dịch vụ và nhân sự chuyến')
  text = text.replace(/\bOPS\b/g, 'Quản lý vận hành')
  text = text.replace(/\bASM\b/g, 'Quản lý dịch vụ & hoạt động')
  return text.trim()
}
