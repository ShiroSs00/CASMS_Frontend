import { journeyTime, SHIP_TIME_ZONE, validTimeZone, zonedInput } from '@/shared/lib/journey-time'
import type { ProgramIssue } from '../api/mainflow-api'

export type ProgramKind = 'activities' | 'excursions' | 'packages' | 'serving-windows'
export type CompletionIssue = { code: string; kind: string; id: string; message: string }
export type ProgramRowIssue = { code: string; label: string }

const ISSUE_LABELS: Record<string, string> = {
  ACTIVITY_AREA_REQUIRED: 'Thiếu khu vực',
  ACTIVITY_OUTSIDE_CRUISE: 'Ngoài thời gian chuyến',
  EXCURSION_OUTSIDE_PORT_CALL: 'Ngoài thời gian ghé cảng',
  EXCURSION_OUTSIDE_CRUISE: 'Ngoài thời gian ghé cảng',
  EXCURSION_DISEMBARKATION_OVERLAP: 'Trùng giờ trả khách',
  EXCURSION_DESTINATION_NOT_PLANNED: 'Điểm tham quan chưa hợp lệ',
  EXCURSION_DESTINATION_NOT_SERVED: 'Điểm tham quan chưa hợp lệ',
  EXCURSION_SUPPLIER_INVALID: 'Nhà cung cấp chưa hợp lệ',
  SERVING_WINDOW_INVALID: 'Lịch phục vụ chưa hợp lệ',
  V3_PROGRAM_SUPPLY_REQUIRED: 'Thiếu nguồn cung hợp lệ',
  V3_PROGRAM_PRICE_REQUIRED: 'Thiếu giá bán hợp lệ',
  V3_INTERNAL_GUIDANCE_INVALID: 'Hướng dẫn nội bộ chưa hợp lệ',
  PROGRAM_DETAILS_REQUIRED: 'Thiếu thông tin cấu hình',
  ACTIVITY_CAPACITY_REQUIRED: 'Thiếu thông tin cấu hình',
  EXCURSION_CAPACITY_REQUIRED: 'Thiếu thông tin cấu hình',
  ACTIVITY_PRICE_REQUIRED: 'Thiếu thông tin cấu hình',
  EXCURSION_PRICE_REQUIRED: 'Thiếu thông tin cấu hình',
  ACTIVITY_CURRENCY_REQUIRED: 'Thiếu thông tin cấu hình',
  EXCURSION_CURRENCY_REQUIRED: 'Thiếu thông tin cấu hình',
}

export function collectProgramItemIssues({
  kind,
  itemId,
  areaId,
  validAreaIds,
  programIssues = [],
  completionIssues = [],
}: {
  kind: ProgramKind
  itemId: string
  areaId?: string | null
  validAreaIds?: ReadonlySet<string>
  programIssues?: readonly ProgramIssue[]
  completionIssues?: readonly CompletionIssue[]
}): {
  badges: ProgramRowIssue[]
  codes: ReadonlySet<string>
  hasIssue: boolean
} {
  if (kind === 'packages') return { badges: [], codes: new Set(), hasIssue: false }

  const matchesProgramKind = (issueKind: string) =>
    (kind === 'activities' && issueKind === 'ACTIVITY')
    || (kind === 'excursions' && issueKind === 'EXCURSION')
    || (kind === 'serving-windows' && issueKind === 'SERVICE')

  const matchesCompletionKind = (issue: CompletionIssue) =>
    (kind === 'activities' && issue.kind === 'ACTIVITY')
    || (kind === 'excursions' && (issue.kind === 'EXCURSION' || issue.kind === 'SHORE'))
    || (kind === 'serving-windows' && ((issue.kind === 'SERVICE_WINDOW' && issue.code !== 'INCLUDED_BENEFIT_UNAVAILABLE') ||
      (issue.kind === 'SERVICE' && (issue.code === 'V3_PROGRAM_SUPPLY_REQUIRED' || issue.code === 'V3_PROGRAM_PRICE_REQUIRED'))))

  const foundCodes: string[] = []
  if (kind === 'activities' && validAreaIds && (!areaId || !validAreaIds.has(areaId))) {
    foundCodes.push('ACTIVITY_AREA_REQUIRED')
  }
  for (const issue of programIssues) {
    if (issue.itemId === itemId && matchesProgramKind(issue.kind)) foundCodes.push(issue.code)
  }
  for (const issue of completionIssues) {
    if (issue.id === itemId && matchesCompletionKind(issue)) foundCodes.push(issue.code)
  }

  const codes = new Set(foundCodes)
  const seenLabels = new Set<string>()
  const badges: ProgramRowIssue[] = []
  for (const code of codes) {
    const label = ISSUE_LABELS[code] ?? 'Cần kiểm tra'
    if (seenLabels.has(label)) continue
    seenLabels.add(label)
    badges.push({ code, label })
  }

  return { badges, codes, hasIssue: badges.length > 0 }
}

export function resolveProgramFilterView<T extends { name: string; location?: string | null }>(
  items: readonly T[],
  hasIssueFn: (item: T) => boolean,
  search: string,
  onlyIssues: boolean,
) {
  const issueCount = items.filter(hasIssueFn).length
  const queryLower = search.trim().toLocaleLowerCase('vi')
  const filtered = items.filter(item => {
    if (onlyIssues && !hasIssueFn(item)) return false
    if (!queryLower) return true
    return item.name.toLocaleLowerCase('vi').includes(queryLower)
      || (item.location ?? '').toLocaleLowerCase('vi').includes(queryLower)
  })
  return {
    issueCount,
    filtered,
    showIssueFilter: issueCount > 0 || onlyIssues,
    allIssuesResolvedWhileFiltered: onlyIssues && issueCount === 0,
    isFiltered: Boolean(queryLower) || onlyIssues,
  }
}

export type AgendaEntryInput<T> = {
  item: T
  name: string
  startIso?: string | null
  endIso?: string | null
  isPortBased: boolean
  timeZoneId?: string | null
}

export type ProgramAgendaRow<T> = {
  item: T
  sortTs: number
  timeText: string
  tzLabel: string
  timeZoneId: string | null
}

export type ProgramAgendaGroup<T> = {
  groupKey: string
  title: string
  rows: ProgramAgendaRow<T>[]
}

function formatDateHeading(isoDate: string): string {
  const [y, m, d] = isoDate.split('-')
  return `${d}/${m}/${y}`
}

export function buildProgramAgenda<T>(entries: readonly AgendaEntryInput<T>[]): ProgramAgendaGroup<T>[] {
  const groups = new Map<string, {
    groupKey: string
    title: string
    orderKind: 0 | 1 | 2
    dateKey: string
    tzSort: string
    rows: (ProgramAgendaRow<T> & { name: string })[]
  }>()

  for (const entry of entries) {
    const startTs = entry.startIso ? Date.parse(entry.startIso) : Number.NaN
    const endTs = entry.endIso ? Date.parse(entry.endIso) : Number.NaN
    const hasValidTimes = Boolean(entry.startIso && entry.endIso && Number.isFinite(startTs) && Number.isFinite(endTs))
    const effectiveTz = entry.isPortBased
      ? (validTimeZone(entry.timeZoneId) ? entry.timeZoneId : null)
      : SHIP_TIME_ZONE
    const tzLabel = entry.isPortBased
      ? (effectiveTz ? `Giờ cảng (${effectiveTz})` : 'Chưa có múi giờ cảng')
      : 'Giờ tàu (UTC+7)'

    if (!hasValidTimes) {
      const key = 'missing-time'
      const bucket = groups.get(key) ?? { groupKey: key, title: 'Chưa có giờ tổ chức', orderKind: 2 as const, dateKey: '', tzSort: '', rows: [] }
      bucket.rows.push({ item: entry.item, name: entry.name, sortTs: Number.MAX_SAFE_INTEGER, timeText: 'Chưa có giờ tổ chức', tzLabel, timeZoneId: effectiveTz })
      groups.set(key, bucket)
      continue
    }

    if (!effectiveTz) {
      const key = 'missing-timezone'
      const bucket = groups.get(key) ?? { groupKey: key, title: 'Chưa có múi giờ cảng', orderKind: 1 as const, dateKey: '', tzSort: '', rows: [] }
      bucket.rows.push({ item: entry.item, name: entry.name, sortTs: startTs, timeText: 'Chưa có múi giờ cảng', tzLabel, timeZoneId: null })
      groups.set(key, bucket)
      continue
    }

    const startWall = zonedInput(entry.startIso!, effectiveTz)
    const endWall = zonedInput(entry.endIso!, effectiveTz)
    const startDate = startWall.slice(0, 10)
    const endDate = endWall.slice(0, 10)
    const startClock = startWall.slice(11, 16)
    const endClock = endWall.slice(11, 16)
    const daySpan = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000)

    const timeText = startDate === endDate
      ? `${startClock} – ${endClock}`
      : daySpan === 1
        ? `${startClock} – ${endClock} (qua đêm)`
        : `${journeyTime(entry.startIso!, effectiveTz)} → ${journeyTime(entry.endIso!, effectiveTz)}`

    const groupKey = `${startDate}|${effectiveTz}`
    const title = entry.isPortBased
      ? `${formatDateHeading(startDate)} · Giờ cảng (${effectiveTz})`
      : `${formatDateHeading(startDate)} · Giờ tàu (UTC+7)`
    const bucket = groups.get(groupKey) ?? { groupKey, title, orderKind: 0 as const, dateKey: startDate, tzSort: effectiveTz, rows: [] }
    bucket.rows.push({ item: entry.item, name: entry.name, sortTs: startTs, timeText, tzLabel, timeZoneId: effectiveTz })
    groups.set(groupKey, bucket)
  }

  return Array.from(groups.values())
    .sort((a, b) =>
      a.orderKind - b.orderKind
      || a.dateKey.localeCompare(b.dateKey)
      || a.tzSort.localeCompare(b.tzSort),
    )
    .map(group => ({
      groupKey: group.groupKey,
      title: group.title,
      rows: group.rows
        .sort((a, b) => a.sortTs - b.sortTs || a.name.localeCompare(b.name, 'vi'))
        .map(({ item, sortTs, timeText, tzLabel, timeZoneId }) => ({ item, sortTs, timeText, tzLabel, timeZoneId })),
    }))
}

export function formatSessionCapacity(capacity: number | null | undefined): string {
  return capacity == null ? 'Chưa có sức chứa' : `${capacity} chỗ`
}

export function formatSessionStaff(requiredStaffCount: number | null | undefined): string {
  return requiredStaffCount == null ? 'Chưa định mức nhân sự' : `${requiredStaffCount} nhân sự`
}

export function formatSessionPrice(price: number | null | undefined, currency: string | null | undefined): string {
  if (price == null) return 'Chưa có giá riêng'
  const code = currency?.trim().toUpperCase()
  if (!Number.isFinite(price) || price < 0 || !code) return 'Chưa có giá bán hợp lệ'
  return `${new Intl.NumberFormat('vi-VN').format(price)} ${code}`
}
