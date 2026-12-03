import { ApiError } from '@/shared/api'
import { SHIP_TIME_ZONE, wallTimeToInstant } from '@/shared/lib/journey-time'
import type {
  ProgramItem,
  ProgramResourceType,
  ProgramTarget,
  ProgramUpdate,
  ProgramUpdateItem,
} from './api'

export type SourceDefaults = {
  capacity?: number | null
  requiredStaffCount?: number | null
  suggestedDurationMinutes?: number | null
  location?: string | null
  meetingPoint?: string | null
}

export type ProgramDraftEntry = {
  key: string
  resourceType: ProgramResourceType
  resourceId: string
  resourceName: string
  requiresSchedule: boolean
  targets: ProgramTarget[]
  // SERVICE fields
  serviceDeckId: string
  serviceLocationNote: string
  startsAt: string
  endsAt: string
  serviceLocation: string
  serviceCapacity: string
  serviceStaffCount: string
  supplierId: string
  // ACTIVITY fields
  areaId: string
  deckId: string
  cabinId: string
  startTime: string
  endTime: string
  activityLocation: string
  meetingPoint: string
  activityCapacity: string
  activityStaffCount: string
}

export type ProgramItemFieldErrors = Record<string, Record<string, string>>

export function programItemKey(resourceType: ProgramResourceType, resourceId: string): string {
  return `${resourceType}:${resourceId}`
}

export function buildProgramDrafts(
  items: readonly ProgramItem[],
  existing: readonly ProgramDraftEntry[] = [],
  defaultsByKey: ReadonlyMap<string, SourceDefaults> = new Map(),
): ProgramDraftEntry[] {
  const existingMap = new Map(existing.map(entry => [entry.key, entry] as const))
  return items.map(item => {
    const key = programItemKey(item.resourceType, item.resourceId)
    const prev = existingMap.get(key)
    const defaults = defaultsByKey.get(key)
    if (prev) {
      // Preserve user-entered draft values while updating snapshot targets & metadata.
      return {
        ...prev,
        resourceName: item.resourceName,
        requiresSchedule: item.requiresSchedule,
        targets: item.targets,
      }
    }
    return {
      key,
      resourceType: item.resourceType,
      resourceId: item.resourceId,
      resourceName: item.resourceName,
      requiresSchedule: item.requiresSchedule,
      targets: item.targets,
      serviceDeckId: '',
      serviceLocationNote: '',
      startsAt: '',
      endsAt: '',
      serviceLocation: defaults?.location ?? '',
      serviceCapacity: defaults?.capacity != null ? String(defaults.capacity) : '',
      serviceStaffCount: defaults?.requiredStaffCount != null ? String(defaults.requiredStaffCount) : '',
      supplierId: '',
      areaId: '',
      deckId: '',
      cabinId: '',
      startTime: '',
      endTime: '',
      activityLocation: defaults?.location ?? '',
      meetingPoint: defaults?.meetingPoint ?? '',
      activityCapacity: defaults?.capacity != null ? String(defaults.capacity) : '',
      activityStaffCount: defaults?.requiredStaffCount != null ? String(defaults.requiredStaffCount) : '',
    }
  })
}

export function applySourceDefaultsToDrafts(
  drafts: readonly ProgramDraftEntry[],
  defaultsByKey: ReadonlyMap<string, SourceDefaults>,
): ProgramDraftEntry[] {
  return drafts.map(draft => {
    const defaults = defaultsByKey.get(draft.key)
    if (!defaults) return draft
    return {
      ...draft,
      serviceCapacity: draft.serviceCapacity || (defaults.capacity != null ? String(defaults.capacity) : ''),
      serviceStaffCount: draft.serviceStaffCount || (defaults.requiredStaffCount != null ? String(defaults.requiredStaffCount) : ''),
      serviceLocation: draft.serviceLocation || (defaults.location ?? ''),
      activityCapacity: draft.activityCapacity || (defaults.capacity != null ? String(defaults.capacity) : ''),
      activityStaffCount: draft.activityStaffCount || (defaults.requiredStaffCount != null ? String(defaults.requiredStaffCount) : ''),
      activityLocation: draft.activityLocation || (defaults.location ?? ''),
      meetingPoint: draft.meetingPoint || (defaults.meetingPoint ?? ''),
    }
  })
}

function parseOptionalPositiveInt(raw: string): { valid: boolean; value: number | null } {
  const trimmed = raw.trim()
  if (!trimmed) return { valid: true, value: null }
  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 2147483647) {
    return { valid: false, value: null }
  }
  return { valid: true, value: parsed }
}

export function buildProgramUpdatePayload(
  cruiseRevision: number,
  drafts: readonly ProgramDraftEntry[],
  options: {
    departure?: string | null
    arrival?: string | null
    areaDeckById?: ReadonlyMap<string, string | null>
    areaNameById?: ReadonlyMap<string, string>
  } = {},
): { payload: ProgramUpdate | null; errors: ProgramItemFieldErrors } {
  const errors: ProgramItemFieldErrors = {}
  const items: ProgramUpdateItem[] = []
  const setErr = (key: string, field: string, message: string) => {
    if (!errors[key]) errors[key] = {}
    errors[key][field] = message
  }

  const depMs = options.departure ? Date.parse(options.departure) : Number.NaN
  const arrMs = options.arrival ? Date.parse(options.arrival) : Number.NaN

  for (const draft of drafts) {
    const targets = draft.targets.map(t => ({
      offerId: t.offerId,
      offerRevision: t.offerRevision,
      benefitId: t.benefitId,
    }))

    if (draft.resourceType === 'SERVICE') {
      if (!draft.serviceDeckId) {
        setErr(draft.key, 'serviceDeckId', 'Chọn boong gợi ý cho dịch vụ.')
      }
      const note = draft.serviceLocationNote.trim()
      if (!note) {
        setErr(draft.key, 'serviceLocationNote', 'Nhập nhu cầu bố trí dịch vụ.')
      } else if (note.length > 500) {
        setErr(draft.key, 'serviceLocationNote', 'Nhu cầu bố trí tối đa 500 ký tự.')
      }

      let serviceSchedule: ProgramUpdateItem['serviceSchedule'] = null
      if (draft.requiresSchedule) {
        let startsAt = ''
        let endsAt = ''
        if (!draft.startsAt) setErr(draft.key, 'startsAt', 'Chọn thời điểm bắt đầu phục vụ.')
        if (!draft.endsAt) setErr(draft.key, 'endsAt', 'Chọn thời điểm kết thúc phục vụ.')
        if (draft.startsAt && draft.endsAt) {
          try {
            startsAt = wallTimeToInstant(draft.startsAt, SHIP_TIME_ZONE)
            endsAt = wallTimeToInstant(draft.endsAt, SHIP_TIME_ZONE)
            const sMs = Date.parse(startsAt)
            const eMs = Date.parse(endsAt)
            if (sMs >= eMs) {
              setErr(draft.key, 'endsAt', 'Giờ kết thúc phải sau giờ bắt đầu.')
            } else if ((!Number.isNaN(depMs) && sMs < depMs) || (!Number.isNaN(arrMs) && eMs > arrMs)) {
              setErr(draft.key, 'startsAt', 'Thời gian phục vụ phải nằm trong khoảng thời gian chuyến đi.')
            }
          } catch {
            setErr(draft.key, 'startsAt', 'Thời gian phục vụ không đúng định dạng 24h.')
          }
        }
        const loc = draft.serviceLocation.trim()
        if (!loc) setErr(draft.key, 'location', 'Nhập địa điểm phục vụ.')
        const cap = parseOptionalPositiveInt(draft.serviceCapacity)
        if (!cap.valid || cap.value == null) {
          setErr(draft.key, 'capacity', 'Nhập sức chứa khách là số nguyên dương.')
        }
        const staff = parseOptionalPositiveInt(draft.serviceStaffCount)
        if (!staff.valid) {
          setErr(draft.key, 'requiredStaffCount', 'Số nhân viên yêu cầu phải là số nguyên dương.')
        }
        if (startsAt && endsAt && loc && cap.valid && cap.value != null && staff.valid) {
          serviceSchedule = {
            startsAt,
            endsAt,
            location: loc,
            capacity: cap.value,
            requiredStaffCount: staff.value,
            supplierId: draft.supplierId || null,
          }
        }
      }

      if (!errors[draft.key]) {
        items.push({
          resourceType: 'SERVICE',
          resourceId: draft.resourceId,
          targets,
          serviceDeckId: draft.serviceDeckId,
          serviceLocationNote: note,
          ...(draft.requiresSchedule && serviceSchedule ? { serviceSchedule } : {}),
        })
      }
      continue
    }

    // ACTIVITY
    let startTime = ''
    let endTime = ''
    if (!draft.startTime) setErr(draft.key, 'startTime', 'Chọn giờ bắt đầu hoạt động.')
    if (!draft.endTime) setErr(draft.key, 'endTime', 'Chọn giờ kết thúc hoạt động.')
    if (draft.startTime && draft.endTime) {
      try {
        startTime = wallTimeToInstant(draft.startTime, SHIP_TIME_ZONE)
        endTime = wallTimeToInstant(draft.endTime, SHIP_TIME_ZONE)
        const sMs = Date.parse(startTime)
        const eMs = Date.parse(endTime)
        if (sMs >= eMs) {
          setErr(draft.key, 'endTime', 'Giờ kết thúc phải sau giờ bắt đầu.')
        } else if ((!Number.isNaN(depMs) && sMs < depMs) || (!Number.isNaN(arrMs) && eMs > arrMs)) {
          setErr(draft.key, 'startTime', 'Thời gian hoạt động phải nằm trong khoảng thời gian chuyến đi.')
        }
      } catch {
        setErr(draft.key, 'startTime', 'Thời gian hoạt động không đúng định dạng 24h.')
      }
    }
    const derivedLocation = draft.activityLocation.trim()
      || (draft.areaId ? (options.areaNameById?.get(draft.areaId) ?? '') : '')
    if (!derivedLocation) {
      setErr(draft.key, 'activityLocation', 'Chọn khu vực hoặc nhập địa điểm tổ chức hoạt động.')
    }
    const derivedDeckId = draft.deckId || (draft.areaId ? (options.areaDeckById?.get(draft.areaId) ?? '') : '')
    const cap = parseOptionalPositiveInt(draft.activityCapacity)
    if (!cap.valid) {
      setErr(draft.key, 'activityCapacity', 'Sức chứa khách phải là số nguyên dương.')
    }
    const staff = parseOptionalPositiveInt(draft.activityStaffCount)
    if (!staff.valid) {
      setErr(draft.key, 'activityStaffCount', 'Số nhân viên yêu cầu phải là số nguyên dương.')
    }

    if (!errors[draft.key]) {
      items.push({
        resourceType: 'ACTIVITY',
        resourceId: draft.resourceId,
        targets,
        activitySchedule: {
          startTime,
          endTime,
          location: derivedLocation,
          areaId: draft.areaId || null,
          deckId: derivedDeckId || null,
          cabinId: draft.cabinId || null,
          capacity: cap.value,
          meetingPoint: draft.meetingPoint.trim() || null,
          requiredStaffCount: staff.value,
        },
      })
    }
  }

  if (Object.keys(errors).length > 0 || items.length === 0) {
    return { payload: null, errors }
  }
  return { payload: { expectedCruiseRevision: cruiseRevision, items }, errors: {} }
}

/** Maps both 400 VALIDATION_FAILED (indexed field paths) and 422 domain errors (resourceType/resourceId/field). */
export function mapProgramUpdateErrors(
  cause: unknown,
  orderedDrafts: readonly ProgramDraftEntry[],
): ProgramItemFieldErrors {
  const mapped: ProgramItemFieldErrors = {}
  if (!(cause instanceof ApiError) || !cause.details || typeof cause.details !== 'object') {
    return mapped
  }
  const details = cause.details as Record<string, unknown>

  // 422 / domain structured error: { resourceType, resourceId, field }
  if (typeof details.resourceType === 'string' && typeof details.resourceId === 'string') {
    const key = `${details.resourceType}:${details.resourceId}`
    const field = typeof details.field === 'string' && details.field ? details.field : '_item'
    mapped[key] = { [field]: cause.message }
    return mapped
  }

  // 400 VALIDATION_FAILED: { "items[0].activitySchedule.startTime": "must not be null", ... }
  for (const [path, rawMsg] of Object.entries(details)) {
    if (typeof rawMsg !== 'string') continue
    const match = /^items\[(\d+)\]\.(.+)$/.exec(path)
    if (!match) continue
    const index = Number(match[1])
    const draft = orderedDrafts[index]
    if (!draft) continue
    const subPath = match[2]
    const leaf = subPath.split('.').pop() ?? '_item'
    const normalizedField =
      draft.resourceType === 'ACTIVITY' && leaf === 'location'
        ? 'activityLocation'
        : draft.resourceType === 'ACTIVITY' && leaf === 'capacity'
          ? 'activityCapacity'
          : draft.resourceType === 'ACTIVITY' && leaf === 'requiredStaffCount'
            ? 'activityStaffCount'
            : leaf
    if (!mapped[draft.key]) mapped[draft.key] = {}
    mapped[draft.key][normalizedField] = rawMsg
  }
  return mapped
}
