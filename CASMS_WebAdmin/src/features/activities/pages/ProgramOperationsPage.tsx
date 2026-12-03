import { useCallback, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { journeyTime, SHIP_TIME_ZONE, validTimeZone, zonedInput } from '@/shared/lib/journey-time'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Icon, Loading, Notice, PageHeader, Tabs } from '@/shared/ui'
import { activityApi } from '../api/activity-api'
import { ActivityFrame } from '../components/ActivityUI'
import { activityStatusLabels, type Activity, type CruiseOption, type Registration } from '../model/activity'
import { registrationAccess } from '../model/activity-permissions'
import styles from './ProgramOperations.module.css'

type ProgramTab = 'schedule' | 'activities' | 'excursions'
type CruiseStatus = 'DRAFT' | 'PUBLISHED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
type ExcursionStatus = 'PLANNED' | 'OPEN' | 'FULL' | 'CLOSED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'

export type ProgramExcursionRecord = {
  shoreExcursionId: string
  cruiseStopId: string | null
  excursionCode: string | null
  excursionName: string
  supplierName: string
  startTime: string
  plannedReturnTime: string
  meetingPoint: string
  maximumCapacity: number
  registeredParticipants: number
  status: ExcursionStatus
}

type AgendaProgramItem =
  | { kind: 'activity'; id: string; activity: Activity }
  | { kind: 'excursion'; id: string; excursion: ProgramExcursionRecord }

type RegistrationCounts = {
  registered: number
  confirmed: number
}

const LIST_PAGE_SIZE = 10

const CRUISE_STATUS_LABELS: Record<CruiseStatus, string> = {
  DRAFT: 'Chưa công bố',
  PUBLISHED: 'Đã công bố',
  IN_PROGRESS: 'Đang vận hành',
  COMPLETED: 'Đã kết thúc',
  CANCELLED: 'Đã hủy',
}

const EXCURSION_STATUS_LABELS: Record<ExcursionStatus, string> = {
  PLANNED: 'Đã lên kế hoạch',
  OPEN: 'Đang mở đăng ký',
  FULL: 'Hết chỗ',
  CLOSED: 'Đã đóng đăng ký',
  IN_PROGRESS: 'Đang diễn ra',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy',
}

const CRUISE_STATUS_OPTIONS: ReadonlyArray<{ value: 'ALL' | CruiseStatus; label: string }> = [
  { value: 'ALL', label: 'Tất cả trạng thái' },
  { value: 'IN_PROGRESS', label: CRUISE_STATUS_LABELS.IN_PROGRESS },
  { value: 'PUBLISHED', label: CRUISE_STATUS_LABELS.PUBLISHED },
  { value: 'DRAFT', label: CRUISE_STATUS_LABELS.DRAFT },
  { value: 'COMPLETED', label: CRUISE_STATUS_LABELS.COMPLETED },
  { value: 'CANCELLED', label: CRUISE_STATUS_LABELS.CANCELLED },
]

function cruiseTone(status?: string): 'neutral' | 'info' | 'success' | 'warning' | 'error' {
  switch (status) {
    case 'IN_PROGRESS':
      return 'warning'
    case 'PUBLISHED':
      return 'info'
    case 'COMPLETED':
      return 'success'
    case 'CANCELLED':
      return 'error'
    default:
      return 'neutral'
  }
}

function itemStatusTone(status: string): 'neutral' | 'info' | 'success' | 'warning' | 'error' {
  switch (status) {
    case 'OPEN':
    case 'IN_PROGRESS':
      return 'info'
    case 'COMPLETED':
      return 'success'
    case 'FULL':
    case 'CLOSED':
      return 'warning'
    case 'CANCELLED':
      return 'error'
    default:
      return 'neutral'
  }
}

function cruiseActionLabel(status?: string): string {
  switch (status) {
    case 'IN_PROGRESS':
    case 'PUBLISHED':
      return 'Mở điều hành'
    case 'COMPLETED':
      return 'Xem kết quả'
    default:
      return 'Xem chương trình'
  }
}

function cruiseSortPriority(cruise: CruiseOption, nowTs: number): number {
  const dep = Date.parse(cruise.departureDatetime)
  switch (cruise.status) {
    case 'IN_PROGRESS':
      return 0
    case 'PUBLISHED':
      return Number.isFinite(dep) && dep >= nowTs ? 1 : 2
    case 'DRAFT':
      return 3
    case 'COMPLETED':
      return 4
    case 'CANCELLED':
      return 5
    default:
      return 6
  }
}

function shipDateKey(iso: string): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return ''
  try {
    return zonedInput(iso, SHIP_TIME_ZONE).slice(0, 10)
  } catch {
    return iso.slice(0, 10)
  }
}

function formatDateHeading(isoDate: string): string {
  const [y, m, d] = isoDate.split('-')
  return y && m && d ? `${d}/${m}/${y}` : isoDate
}

function formatCompactRange(startIso: string, endIso: string): { primary: string; secondary: string | null } {
  if (!startIso || !Number.isFinite(Date.parse(startIso))) {
    return { primary: 'Chưa có lịch', secondary: null }
  }
  const startWall = zonedInput(startIso, SHIP_TIME_ZONE)
  const startDate = formatDateHeading(startWall.slice(0, 10))
  const startClock = startWall.slice(11, 16)
  if (!endIso || !Number.isFinite(Date.parse(endIso))) {
    return { primary: `${startDate} ${startClock}`, secondary: null }
  }
  const endWall = zonedInput(endIso, SHIP_TIME_ZONE)
  const endDate = formatDateHeading(endWall.slice(0, 10))
  const endClock = endWall.slice(11, 16)
  if (startDate === endDate) {
    return { primary: `${startDate}`, secondary: `${startClock} – ${endClock}` }
  }
  return { primary: `${startDate} – ${endDate}`, secondary: `${startClock} → ${endClock}` }
}

function formatShortTimeWindow(startIso: string, endIso: string, tz: string): string {
  if (!startIso || !endIso || !Number.isFinite(Date.parse(startIso)) || !Number.isFinite(Date.parse(endIso))) {
    return 'Chưa có giờ tổ chức'
  }
  const startWall = zonedInput(startIso, tz)
  const endWall = zonedInput(endIso, tz)
  const startDate = startWall.slice(0, 10)
  const endDate = endWall.slice(0, 10)
  const startClock = startWall.slice(11, 16)
  const endClock = endWall.slice(11, 16)
  if (startDate === endDate) return `${startClock} – ${endClock}`
  const daySpan = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000)
  if (daySpan === 1) return `${startClock} – ${endClock} (+1 ngày)`
  return `${journeyTime(startIso, tz)} → ${journeyTime(endIso, tz)}`
}

type AgendaInput = {
  item: AgendaProgramItem
  name: string
  startIso: string
  endIso: string
  isPortBased: boolean
  timeZoneId?: string | null
}

function groupProgramAgenda(entries: readonly AgendaInput[]) {
  const groups = new Map<
    string,
    {
      groupKey: string
      dateKey: string
      title: string
      tzLabel: string
      orderKind: 0 | 1
      tzSort: string
      rows: Array<{ item: AgendaProgramItem; sortTs: number; timeText: string; name: string }>
    }
  >()

  for (const entry of entries) {
    const startTs = entry.startIso ? Date.parse(entry.startIso) : Number.NaN
    const endTs = entry.endIso ? Date.parse(entry.endIso) : Number.NaN
    const hasPortTz = entry.isPortBased && validTimeZone(entry.timeZoneId)
    const effectiveTz = hasPortTz ? entry.timeZoneId! : SHIP_TIME_ZONE
    const tzLabel = hasPortTz ? `Giờ cảng (${effectiveTz})` : 'Giờ tàu (UTC+7)'

    if (!entry.startIso || !entry.endIso || !Number.isFinite(startTs) || !Number.isFinite(endTs)) {
      const key = 'missing-time'
      const bucket = groups.get(key) ?? {
        groupKey: key,
        dateKey: '',
        title: 'Chưa có giờ tổ chức',
        tzLabel,
        orderKind: 1 as const,
        tzSort: '',
        rows: [],
      }
      bucket.rows.push({ item: entry.item, sortTs: Number.MAX_SAFE_INTEGER, timeText: 'Chưa có giờ tổ chức', name: entry.name })
      groups.set(key, bucket)
      continue
    }

    const startWall = zonedInput(entry.startIso, effectiveTz)
    const startDate = startWall.slice(0, 10)
    const timeText = formatShortTimeWindow(entry.startIso, entry.endIso, effectiveTz)
    const groupKey = `${startDate}|${effectiveTz}`
    const title = formatDateHeading(startDate)
    const bucket = groups.get(groupKey) ?? {
      groupKey,
      dateKey: startDate,
      title,
      tzLabel,
      orderKind: 0 as const,
      tzSort: effectiveTz,
      rows: [],
    }
    bucket.rows.push({ item: entry.item, sortTs: startTs, timeText, name: entry.name })
    groups.set(groupKey, bucket)
  }

  return Array.from(groups.values())
    .sort((a, b) => a.orderKind - b.orderKind || a.dateKey.localeCompare(b.dateKey) || a.tzSort.localeCompare(b.tzSort))
    .map((group) => ({
      groupKey: group.groupKey,
      dateKey: group.dateKey,
      title: group.title,
      tzLabel: group.tzLabel,
      rows: group.rows.sort((a, b) => a.sortTs - b.sortTs || a.name.localeCompare(b.name, 'vi')),
    }))
}

async function loadStopTimeZonesFromOptions(cruiseId: string, signal?: AbortSignal): Promise<Map<string, string | null>> {
  const stopTimeZones = new Map<string, string | null>()
  try {
    const opts = await apiRequest<{ stops?: Array<{ id?: string; cruiseStopId?: string; timeZoneId?: string | null }> }>(
      `/cruise-plans/${encodeURIComponent(cruiseId)}/program-options`,
      { signal },
    )
    for (const stop of opts?.stops ?? []) {
      const stopId = stop.id ?? stop.cruiseStopId
      if (stopId) stopTimeZones.set(stopId, stop.timeZoneId ?? null)
    }
  } catch {
    // Optional timezone enrichment only; ship timezone fallback applies.
  }
  return stopTimeZones
}

async function loadVerifiedStopsFallback(cruiseId: string, signal?: AbortSignal): Promise<Map<string, string | null>> {
  const stopTimeZones = new Map<string, string | null>()
  const first = await apiRequest<{ content?: Array<{ itineraryId: string; cruiseId?: string | null }>; totalPages?: number }>(
    '/itineraries',
    { query: { page: 0, size: 100 }, signal },
  )
  const itineraries = [...(first.content ?? [])]
  const totalPages = first.totalPages ?? 1
  for (let page = 1; page < totalPages; page++) {
    const next = await apiRequest<{ content?: Array<{ itineraryId: string; cruiseId?: string | null }> }>(
      '/itineraries',
      { query: { page, size: 100 }, signal },
    )
    itineraries.push(...(next.content ?? []))
  }
  const matching = itineraries.filter((item) => item.cruiseId === cruiseId)
  if (!matching.length) return stopTimeZones

  const [portsResult, ...stopResults] = await Promise.allSettled([
    apiRequest<Array<{ portId: string; timeZoneId?: string | null }>>('/ports/active', { signal }),
    ...matching.map((item) =>
      apiRequest<Array<{ cruiseStopId: string; portId: string; timeZoneId?: string | null; portTimeZoneId?: string | null }>>(
        `/cruise-stops/by-itinerary/${encodeURIComponent(item.itineraryId)}`,
        { signal },
      ),
    ),
  ])

  const portTzMap = new Map<string, string | null>()
  if (portsResult.status === 'fulfilled' && Array.isArray(portsResult.value)) {
    for (const port of portsResult.value) {
      portTzMap.set(port.portId, port.timeZoneId ?? null)
    }
  }

  for (const res of stopResults) {
    if (res.status === 'rejected') throw res.reason
    for (const stop of res.value ?? []) {
      if (!stop?.cruiseStopId) continue
      stopTimeZones.set(stop.cruiseStopId, stop.portTimeZoneId ?? stop.timeZoneId ?? portTzMap.get(stop.portId) ?? null)
    }
  }
  return stopTimeZones
}

function isForbiddenError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403
}

function buildDetailReturnTo(
  cruiseId: string,
  tab: ProgramTab,
  itemQ: string,
  day: string,
  itemStatus: string,
): string {
  const q = new URLSearchParams({ cruiseId, tab })
  if (itemQ.trim()) q.set('itemQ', itemQ.trim())
  if (day) q.set('day', day)
  if (itemStatus && itemStatus !== 'ALL') q.set('itemStatus', itemStatus)
  return `/admin/program-operations?${q.toString()}`
}

function renderRegistrationCell(
  verifiedCounts: RegistrationCounts | null | undefined,
  registrationsReady: boolean,
  fallbackRegistered?: number,
) {
  if (registrationsReady) {
    const counts = verifiedCounts ?? { registered: 0, confirmed: 0 }
    if (counts.registered === 0) {
      return <span className={styles.numericCell}>0</span>
    }
    return (
      <span className={styles.numericCell} title={`Đã xác nhận: ${counts.confirmed}`}>
        {counts.registered}
        {counts.confirmed !== counts.registered && (
          <span className={styles.recordSub}>{counts.confirmed} xác nhận</span>
        )}
      </span>
    )
  }
  if (typeof fallbackRegistered === 'number') {
    return <span className={styles.numericCell}>{fallbackRegistered}</span>
  }
  return <span className={styles.unverified}>Chưa xác minh</span>
}

function CruiseOperationPicker({
  cruises,
  loading,
  error,
  onRetry,
}: {
  cruises: CruiseOption[] | null
  loading: boolean
  error: Error | null
  onRetry: () => void
}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const search = searchParams.get('q') ?? ''
  const rawStatus = searchParams.get('status') ?? 'ALL'
  const statusFilter: 'ALL' | CruiseStatus =
    rawStatus === 'DRAFT' || rawStatus === 'PUBLISHED' || rawStatus === 'IN_PROGRESS' || rawStatus === 'COMPLETED' || rawStatus === 'CANCELLED'
      ? rawStatus
      : 'ALL'
  const departureDate = searchParams.get('departureDate') ?? ''
  const rawPage = Number(searchParams.get('page') ?? '1')
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1

  const updateFilters = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === 'ALL') next.delete(key)
      else next.set(key, value)
    }
    setSearchParams(next, { replace: true, preventScrollReset: true })
  }

  const [nowTs] = useState(() => Date.now())
  const filtered = useMemo(() => {
    if (!cruises) return []
    const needle = search.trim().toLocaleLowerCase('vi')
    return cruises
      .filter((cruise) => {
        if (statusFilter !== 'ALL' && cruise.status !== statusFilter) return false
        if (departureDate && shipDateKey(cruise.departureDatetime) !== departureDate) return false
        if (!needle) return true
        return (
          cruise.cruiseName.toLocaleLowerCase('vi').includes(needle)
          || cruise.cruiseCode.toLocaleLowerCase('vi').includes(needle)
        )
      })
      .sort((a, b) => {
        const diff = cruiseSortPriority(a, nowTs) - cruiseSortPriority(b, nowTs)
        if (diff !== 0) return diff
        if (a.status === 'PUBLISHED' && b.status === 'PUBLISHED') {
          return Date.parse(a.departureDatetime) - Date.parse(b.departureDatetime)
        }
        return Date.parse(b.departureDatetime) - Date.parse(a.departureDatetime)
      })
  }, [cruises, nowTs, search, statusFilter, departureDate])

  const totalPages = Math.max(1, Math.ceil(filtered.length / LIST_PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paged = filtered.slice((safePage - 1) * LIST_PAGE_SIZE, safePage * LIST_PAGE_SIZE)
  const hasActiveFilter = Boolean(search.trim() || statusFilter !== 'ALL' || departureDate)

  const listBackQuery = searchParams.toString()

  return (
    <ActivityFrame>
      <div className={styles.workspace}>
        <PageHeader
          title="Điều hành chương trình"
          actions={<Button tone="secondary" size="compact" onClick={onRetry}>Làm mới</Button>}
        />

        <div className={styles.toolbar} role="search" aria-label="Lọc chuyến điều hành">
          <div className={styles.toolbarSearch}>
            <Field htmlFor="ops-cruise-search" label="Tìm chuyến">
              <input
                id="ops-cruise-search"
                type="search"
                placeholder="Tên hoặc mã chuyến…"
                value={search}
                onChange={(event) => updateFilters({ q: event.target.value, page: null })}
              />
            </Field>
          </div>
          <div className={styles.toolbarSelect}>
            <Field htmlFor="ops-cruise-status" label="Trạng thái">
              <select
                id="ops-cruise-status"
                value={statusFilter}
                onChange={(event) => updateFilters({ status: event.target.value, page: null })}
              >
                {CRUISE_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className={styles.toolbarDate}>
            <Field htmlFor="ops-cruise-date" label="Ngày khởi hành">
              <input
                id="ops-cruise-date"
                type="date"
                value={departureDate}
                onChange={(event) => updateFilters({ departureDate: event.target.value, page: null })}
              />
            </Field>
          </div>
          {hasActiveFilter && (
            <div className={styles.toolbarActions}>
              <Button
                tone="secondary"
                size="compact"
                onClick={() => updateFilters({ q: null, status: null, departureDate: null, page: null })}
              >
                Xóa lọc
              </Button>
            </div>
          )}
        </div>

        {loading && !cruises && <Loading label="Đang tải danh sách chuyến khởi hành…" />}
        {error && (
          <Notice tone={isForbiddenError(error) ? 'warning' : 'error'} title={isForbiddenError(error) ? 'Chưa có quyền xem danh sách chuyến' : 'Không tải được danh sách chuyến'}>
            <p>{error.message}</p>
            {!isForbiddenError(error) && <Button tone="secondary" size="compact" onClick={onRetry}>Thử lại</Button>}
          </Notice>
        )}
        {!loading && !error && cruises && filtered.length === 0 && (
          <Empty title={hasActiveFilter ? 'Không có chuyến phù hợp bộ lọc' : 'Chưa có chuyến khởi hành'}>
            {hasActiveFilter && (
              <p>
                <Button tone="secondary" size="compact" onClick={() => updateFilters({ q: null, status: null, departureDate: null, page: null })}>
                  Xóa bộ lọc
                </Button>
              </p>
            )}
          </Empty>
        )}
        {paged.length > 0 && (
          <>
            <DataTable
              label="Danh sách chuyến khởi hành"
              headers={['Chuyến khởi hành', 'Thời gian (UTC+7)', 'Trạng thái', 'Thao tác']}
            >
              {paged.map((cruise) => {
                const detailParams = new URLSearchParams({ cruiseId: cruise.cruiseId })
                if (listBackQuery) detailParams.set('fromList', listBackQuery)
                const targetUrl = `/admin/program-operations?${detailParams.toString()}`
                const statusLabel = cruise.status
                  ? (CRUISE_STATUS_LABELS[cruise.status as CruiseStatus] ?? cruise.status)
                  : 'Chưa xác định'
                const range = formatCompactRange(cruise.departureDatetime, cruise.returnDatetime)
                return (
                  <tr key={cruise.cruiseId}>
                    <td>
                      <Link className={styles.recordLink} to={targetUrl}>{cruise.cruiseName}</Link>
                      <span className={styles.recordSub}>{cruise.cruiseCode}</span>
                    </td>
                    <td>
                      <div className={styles.timeRange}>
                        <span>{range.primary}</span>
                        {range.secondary && <span className={styles.timeRangeSub}>{range.secondary}</span>}
                      </div>
                    </td>
                    <td><Badge label={statusLabel} tone={cruiseTone(cruise.status)} /></td>
                    <td>
                      <ButtonLink size="compact" autoWidth tone={cruise.status === 'IN_PROGRESS' ? 'primary' : 'secondary'} to={targetUrl}>
                        {cruiseActionLabel(cruise.status)}
                      </ButtonLink>
                    </td>
                  </tr>
                )
              })}
            </DataTable>

            {totalPages > 1 && (
              <div className={styles.pagination}>
                <span>
                  Trang {safePage} / {totalPages} · {filtered.length} chuyến
                </span>
                <div className={styles.paginationButtons}>
                  <Button
                    tone="secondary"
                    size="compact"
                    disabled={safePage <= 1}
                    onClick={() => updateFilters({ page: String(safePage - 1) })}
                  >
                    Trước
                  </Button>
                  <Button
                    tone="secondary"
                    size="compact"
                    disabled={safePage >= totalPages}
                    onClick={() => updateFilters({ page: String(safePage + 1) })}
                  >
                    Sau
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </ActivityFrame>
  )
}

export function ProgramOperationsPage({
  fetchExcursions,
}: {
  fetchExcursions?: (signal?: AbortSignal) => Promise<ProgramExcursionRecord[]>
} = {}) {
  const access = useSessionAccess()
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedCruiseId = searchParams.get('cruiseId')?.trim() ?? ''
  const rawTab = searchParams.get('tab')
  const activeTab: ProgramTab = rawTab === 'activities' || rawTab === 'excursions' || rawTab === 'schedule' ? rawTab : 'schedule'
  const itemSearch = searchParams.get('itemQ') ?? ''
  const selectedDay = searchParams.get('day') ?? ''
  const statusFilter = searchParams.get('itemStatus') ?? 'ALL'
  const fromList = searchParams.get('fromList') ?? ''

  const cruisesQuery = useReadQuery<CruiseOption[]>(
    `program-ops-cruises:${access.userId ?? 'anon'}`,
    useCallback((signal) => activityApi.cruises(signal), []),
  )

  const canReadActivities = access.canDo('ACTIVITY_READ')
  const canReadExcursions = access.canDo('EXCURSION_READ') && Boolean(fetchExcursions)
  const canReadActivityReg = registrationAccess(access, 'activities').read
  const canReadExcursionReg = registrationAccess(access, 'excursions').read
  const canReadRegistrations = canReadActivityReg || canReadExcursionReg

  const activitiesQuery = useReadQuery<Activity[] | null>(
    `program-ops-activities:${access.userId ?? 'anon'}:${selectedCruiseId}:${canReadActivities}`,
    useCallback(
      async (signal) => {
        if (!selectedCruiseId || !canReadActivities) return null
        const rows = await activityApi.list(signal)
        return rows.filter((item) => item.cruiseId === selectedCruiseId)
      },
      [selectedCruiseId, canReadActivities],
    ),
  )

  const excursionsQuery = useReadQuery<{ items: ProgramExcursionRecord[]; stopTimeZones: Map<string, string | null> } | null>(
    `program-ops-excursions:${access.userId ?? 'anon'}:${selectedCruiseId}:${canReadExcursions}`,
    useCallback(
      async (signal) => {
        if (!selectedCruiseId || !canReadExcursions || !fetchExcursions) return null

        // Scoped query first to determine which excursions belong to this cruise without scanning all itineraries.
        const [allExcursions, scopedResult] = await Promise.all([
          fetchExcursions(signal),
          apiRequest<Array<{ id?: string; shoreExcursionId?: string; cruiseStopId?: string | null }>>(
            `/cruise-plans/${encodeURIComponent(selectedCruiseId)}/excursions`,
            { signal },
          ).then(
            (rows) => ({ status: 'ok' as const, rows }),
            (err) => {
              if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
                return { status: 'fallback' as const, error: err }
              }
              return { status: 'error' as const, error: err }
            },
          ),
        ])

        if (scopedResult.status === 'error') {
          throw scopedResult.error
        }

        if (scopedResult.status === 'ok') {
          const scopedIds = new Set<string>()
          for (const row of scopedResult.rows) {
            if (typeof row?.id === 'string') scopedIds.add(row.id)
            if (typeof row?.shoreExcursionId === 'string') scopedIds.add(row.shoreExcursionId)
          }
          const items = allExcursions.filter((ex) => scopedIds.has(ex.shoreExcursionId))
          const stopTimeZones = items.some((ex) => Boolean(ex.cruiseStopId))
            ? await loadStopTimeZonesFromOptions(selectedCruiseId, signal)
            : new Map<string, string | null>()
          return { items, stopTimeZones }
        }

        // Scoped cruise-plan endpoint returned 403/404: verify stops belonging strictly to this cruise.
        const stopTimeZones = await loadVerifiedStopsFallback(selectedCruiseId, signal)
        const items = allExcursions.filter((ex) => Boolean(ex.cruiseStopId && stopTimeZones.has(ex.cruiseStopId)))
        return { items, stopTimeZones }
      },
      [selectedCruiseId, canReadExcursions, fetchExcursions],
    ),
  )

  const registrationsQuery = useReadQuery<Registration[] | null>(
    `program-ops-registrations:${access.userId ?? 'anon'}:${selectedCruiseId}:${canReadRegistrations}`,
    useCallback(
      async (signal) => {
        if (!selectedCruiseId || !canReadRegistrations) return null
        return activityApi.registrations(undefined, signal)
      },
      [selectedCruiseId, canReadRegistrations],
    ),
  )

  const selectedCruise = useMemo(
    () => cruisesQuery.data?.find((item) => item.cruiseId === selectedCruiseId) ?? null,
    [cruisesQuery.data, selectedCruiseId],
  )

  const regCountsByActivity = useMemo(() => {
    if (!registrationsQuery.data || registrationsQuery.error) return null
    const map = new Map<string, RegistrationCounts>()
    for (const reg of registrationsQuery.data) {
      if (!reg.activityId || reg.status === 'CANCELLED') continue
      const current = map.get(reg.activityId) ?? { registered: 0, confirmed: 0 }
      current.registered += reg.quantity
      if (reg.status === 'CONFIRMED' || reg.status === 'COMPLETED') {
        current.confirmed += reg.quantity
      }
      map.set(reg.activityId, current)
    }
    return map
  }, [registrationsQuery.data, registrationsQuery.error])

  const regCountsByExcursion = useMemo(() => {
    if (!registrationsQuery.data || registrationsQuery.error) return null
    const map = new Map<string, RegistrationCounts>()
    for (const reg of registrationsQuery.data) {
      if (!reg.excursionId || reg.status === 'CANCELLED') continue
      const current = map.get(reg.excursionId) ?? { registered: 0, confirmed: 0 }
      current.registered += reg.quantity
      if (reg.status === 'CONFIRMED' || reg.status === 'COMPLETED') {
        current.confirmed += reg.quantity
      }
      map.set(reg.excursionId, current)
    }
    return map
  }, [registrationsQuery.data, registrationsQuery.error])

  const reloadAll = useCallback(() => {
    cruisesQuery.retry()
    activitiesQuery.retry()
    excursionsQuery.retry()
    registrationsQuery.retry()
  }, [cruisesQuery, activitiesQuery, excursionsQuery, registrationsQuery])

  const updateDetailParams = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams)
      next.set('cruiseId', selectedCruiseId)
      for (const [key, value] of Object.entries(patch)) {
        if (!value || value === 'ALL') next.delete(key)
        else next.set(key, value)
      }
      setSearchParams(next, { replace: true, preventScrollReset: true })
    },
    [searchParams, selectedCruiseId, setSearchParams],
  )

  const activitiesReady = canReadActivities && activitiesQuery.data != null && !activitiesQuery.error
  const excursionsReady = canReadExcursions && excursionsQuery.data != null && !excursionsQuery.error
  const registrationsReady = canReadRegistrations && registrationsQuery.data != null && !registrationsQuery.error

  const activities = useMemo(() => (activitiesReady ? (activitiesQuery.data ?? []) : []), [activitiesReady, activitiesQuery.data])
  const excursions = useMemo(() => (excursionsReady ? (excursionsQuery.data?.items ?? []) : []), [excursionsReady, excursionsQuery.data])
  const stopTimeZones = useMemo(() => excursionsQuery.data?.stopTimeZones ?? new Map<string, string | null>(), [excursionsQuery.data])

  const availableDays = useMemo(() => {
    const daySet = new Set<string>()
    for (const act of activities) {
      const d = shipDateKey(act.startTime)
      if (d) daySet.add(d)
    }
    for (const ex of excursions) {
      const tz = ex.cruiseStopId && validTimeZone(stopTimeZones.get(ex.cruiseStopId))
        ? stopTimeZones.get(ex.cruiseStopId)!
        : SHIP_TIME_ZONE
      if (ex.startTime && Number.isFinite(Date.parse(ex.startTime))) {
        daySet.add(zonedInput(ex.startTime, tz).slice(0, 10))
      }
    }
    return [...daySet].sort()
  }, [activities, excursions, stopTimeZones])

  const availableStatuses = useMemo(() => {
    const map = new Map<string, string>()
    for (const act of activities) {
      map.set(act.status, activityStatusLabels[act.status] ?? act.status)
    }
    for (const ex of excursions) {
      map.set(ex.status, EXCURSION_STATUS_LABELS[ex.status] ?? ex.status)
    }
    return [...map.entries()]
  }, [activities, excursions])

  if (!selectedCruiseId) {
    return (
      <CruiseOperationPicker
        cruises={cruisesQuery.data}
        loading={cruisesQuery.loading}
        error={cruisesQuery.error}
        onRetry={cruisesQuery.retry}
      />
    )
  }

  const searchLower = itemSearch.trim().toLocaleLowerCase('vi')
  const hasItemFilter = Boolean(searchLower || selectedDay || (statusFilter && statusFilter !== 'ALL'))

  const filteredActivities = activities.filter((item) => {
    if (selectedDay && shipDateKey(item.startTime) !== selectedDay) return false
    if (statusFilter !== 'ALL' && item.status !== statusFilter) return false
    if (!searchLower) return true
    return (
      item.name.toLocaleLowerCase('vi').includes(searchLower)
      || item.code.toLocaleLowerCase('vi').includes(searchLower)
      || (item.location ?? '').toLocaleLowerCase('vi').includes(searchLower)
    )
  })

  const filteredExcursions = excursions.filter((item) => {
    if (selectedDay) {
      const tz = item.cruiseStopId && validTimeZone(stopTimeZones.get(item.cruiseStopId))
        ? stopTimeZones.get(item.cruiseStopId)!
        : SHIP_TIME_ZONE
      const d = item.startTime && Number.isFinite(Date.parse(item.startTime))
        ? zonedInput(item.startTime, tz).slice(0, 10)
        : ''
      if (d !== selectedDay) return false
    }
    if (statusFilter !== 'ALL' && item.status !== statusFilter) return false
    if (!searchLower) return true
    return (
      item.excursionName.toLocaleLowerCase('vi').includes(searchLower)
      || (item.excursionCode ?? '').toLocaleLowerCase('vi').includes(searchLower)
      || item.meetingPoint.toLocaleLowerCase('vi').includes(searchLower)
      || item.supplierName.toLocaleLowerCase('vi').includes(searchLower)
    )
  })

  const agendaGroups = groupProgramAgenda([
    ...filteredActivities.map((act) => ({
      item: { kind: 'activity' as const, id: act.id, activity: act },
      name: act.name,
      startIso: act.startTime,
      endIso: act.endTime,
      isPortBased: false,
    })),
    ...filteredExcursions.map((ex) => {
      const stopTz = ex.cruiseStopId ? (stopTimeZones.get(ex.cruiseStopId) ?? null) : null
      return {
        item: { kind: 'excursion' as const, id: ex.shoreExcursionId, excursion: ex },
        name: ex.excursionName,
        startIso: ex.startTime,
        endIso: ex.plannedReturnTime,
        isPortBased: Boolean(stopTz),
        timeZoneId: stopTz,
      }
    }),
  ])

  const backListUrl = fromList ? `/admin/program-operations?${fromList}` : '/admin/program-operations'
  const returnTo = buildDetailReturnTo(selectedCruiseId, activeTab, itemSearch, selectedDay, statusFilter)
  const cruiseStatusText = selectedCruise?.status
    ? (CRUISE_STATUS_LABELS[selectedCruise.status as CruiseStatus] ?? selectedCruise.status)
    : null
  const headerRange = selectedCruise ? formatCompactRange(selectedCruise.departureDatetime, selectedCruise.returnDatetime) : null

  const scheduleLoading = (canReadActivities && activitiesQuery.loading && !activitiesQuery.data)
    || (canReadExcursions && excursionsQuery.loading && !excursionsQuery.data)
  const anyScheduleError = Boolean(activitiesQuery.error || excursionsQuery.error)
  const totalLoadedItems = activities.length + excursions.length

  const activityTabLabel = activitiesReady ? `Hoạt động (${filteredActivities.length})` : 'Hoạt động'
  const excursionTabLabel = excursionsReady ? `Tour trên bờ (${filteredExcursions.length})` : 'Tour trên bờ'

  return (
    <ActivityFrame>
      <div className={styles.workspace}>
        <PageHeader
          title={selectedCruise ? selectedCruise.cruiseName : 'Điều hành chương trình'}
          breadcrumbItems={[
            { label: 'Điều hành chương trình', to: backListUrl },
            { label: selectedCruise?.cruiseCode ?? selectedCruiseId, to: `/admin/program-operations?cruiseId=${encodeURIComponent(selectedCruiseId)}` },
          ]}
          actions={
            <>
              {cruiseStatusText && <Badge label={cruiseStatusText} tone={cruiseTone(selectedCruise?.status)} />}
              <ButtonLink tone="secondary" size="compact" to={backListUrl}>Chọn chuyến khác</ButtonLink>
              <Button tone="secondary" size="compact" onClick={reloadAll}>Làm mới</Button>
            </>
          }
        />

        {selectedCruise && headerRange && (
          <div className={styles.headerMeta} aria-label="Thông tin chuyến khởi hành">
            <span className={styles.headerMetaItem}><strong>{selectedCruise.cruiseCode}</strong></span>
            <span className={styles.headerMetaSep} aria-hidden="true">·</span>
            <span className={styles.headerMetaItem}>
              {headerRange.primary}{headerRange.secondary ? ` (${headerRange.secondary})` : ''} · Giờ tàu UTC+7
            </span>
          </div>
        )}

        {!cruisesQuery.loading && !cruisesQuery.error && cruisesQuery.data && !selectedCruise && (
          <Notice tone="warning" title="Không tìm thấy chuyến khởi hành trong phạm vi hiện tại">
            Kiểm tra lại mã chuyến hoặc quay lại danh sách để chọn chuyến khác.
          </Notice>
        )}

        <Tabs
          id="program-ops-tabs"
          label="Điều hành chương trình chuyến"
          value={activeTab}
          onChange={(next) => updateDetailParams({ tab: next })}
          items={[
            { key: 'schedule', label: 'Lịch chương trình' },
            { key: 'activities', label: activityTabLabel },
            { key: 'excursions', label: excursionTabLabel },
          ]}
        />

        <div className={styles.toolbar} role="search" aria-label="Lọc nội dung chương trình">
          <div className={styles.toolbarSearch}>
            <Field htmlFor="ops-program-search" label="Tìm nội dung">
              <input
                id="ops-program-search"
                type="search"
                placeholder="Tên, mã, địa điểm hoặc nhà cung cấp…"
                value={itemSearch}
                onChange={(event) => updateDetailParams({ itemQ: event.target.value })}
              />
            </Field>
          </div>
          {availableDays.length > 0 && (
            <div className={styles.toolbarSelect}>
              <Field htmlFor="ops-program-day" label="Ngày tổ chức">
                <select
                  id="ops-program-day"
                  value={selectedDay}
                  onChange={(event) => updateDetailParams({ day: event.target.value })}
                >
                  <option value="">Tất cả các ngày</option>
                  {availableDays.map((day) => (
                    <option key={day} value={day}>{formatDateHeading(day)}</option>
                  ))}
                </select>
              </Field>
            </div>
          )}
          {availableStatuses.length > 0 && (
            <div className={styles.toolbarSelect}>
              <Field htmlFor="ops-program-status" label="Trạng thái">
                <select
                  id="ops-program-status"
                  value={statusFilter}
                  onChange={(event) => updateDetailParams({ itemStatus: event.target.value })}
                >
                  <option value="ALL">Tất cả trạng thái</option>
                  {availableStatuses.map(([code, label]) => (
                    <option key={code} value={code}>{label}</option>
                  ))}
                </select>
              </Field>
            </div>
          )}
          {hasItemFilter && (
            <div className={styles.toolbarActions}>
              <Button
                tone="secondary"
                size="compact"
                onClick={() => updateDetailParams({ itemQ: null, day: null, itemStatus: null })}
              >
                Xóa lọc
              </Button>
            </div>
          )}
        </div>

        {activeTab === 'schedule' && (
          <div
            id="program-ops-tabs-panel-schedule"
            role="tabpanel"
            aria-labelledby="program-ops-tabs-tab-schedule"
            className={styles.tabPanel}
          >
            {activitiesQuery.error && (
              <Notice tone={isForbiddenError(activitiesQuery.error) ? 'warning' : 'error'} title="Lịch chưa đầy đủ · Không tải được hoạt động trên tàu">
                <div className={styles.partialNotice}>
                  <span>{activitiesQuery.error.message}</span>
                  {!isForbiddenError(activitiesQuery.error) && (
                    <Button tone="secondary" size="compact" onClick={activitiesQuery.retry}>Tải lại hoạt động</Button>
                  )}
                </div>
              </Notice>
            )}

            {excursionsQuery.error && (
              <Notice tone={isForbiddenError(excursionsQuery.error) ? 'warning' : 'error'} title="Lịch chưa đầy đủ · Không tải được tour trên bờ">
                <div className={styles.partialNotice}>
                  <span>{excursionsQuery.error.message}</span>
                  {!isForbiddenError(excursionsQuery.error) && (
                    <Button tone="secondary" size="compact" onClick={excursionsQuery.retry}>Tải lại tour</Button>
                  )}
                </div>
              </Notice>
            )}

            {registrationsQuery.error && (
              <Notice tone="warning" title="Chưa xác minh được số khách đăng ký">
                <div className={styles.partialNotice}>
                  <span>Số khách đăng ký đang hiển thị ở trạng thái chưa xác minh.</span>
                  <Button tone="secondary" size="compact" onClick={registrationsQuery.retry}>Tải lại đăng ký</Button>
                </div>
              </Notice>
            )}

            {scheduleLoading && <Loading label="Đang tải lịch chương trình…" />}

            {!scheduleLoading && !anyScheduleError && totalLoadedItems === 0 && (
              <Empty title="Chưa có chương trình trong chuyến này" />
            )}

            {!scheduleLoading && totalLoadedItems > 0 && agendaGroups.length === 0 && (
              <Empty title="Không có mục chương trình phù hợp bộ lọc">
                <p>
                  <Button tone="secondary" size="compact" onClick={() => updateDetailParams({ itemQ: null, day: null, itemStatus: null })}>
                    Xóa bộ lọc
                  </Button>
                </p>
              </Empty>
            )}

            {agendaGroups.map((group) => (
              <section key={group.groupKey} className={styles.agendaGroup}>
                <header className={styles.agendaGroupHeader}>
                  <h2 className={styles.agendaGroupTitle}>{group.title}</h2>
                  <span className={styles.agendaGroupMeta}>
                    {group.tzLabel} · {group.rows.length} nội dung
                  </span>
                </header>
                <DataTable
                  label={`Lịch ngày ${group.title}`}
                  numericColumns={[3, 4]}
                  headers={['Thời gian', 'Nội dung', 'Địa điểm / Tập trung', 'Khách đăng ký', 'Sức chứa', 'Trạng thái', 'Thao tác']}
                >
                  {group.rows.map((row) => {
                    if (row.item.kind === 'activity') {
                      const act = row.item.activity
                      const detailUrl = `/admin/activities/${encodeURIComponent(act.id)}?cruiseId=${encodeURIComponent(selectedCruiseId)}&returnTo=${encodeURIComponent(returnTo)}`
                      const locationText = [
                        act.deckName || (act.deckNumber != null ? `Boong ${act.deckNumber}` : null),
                        act.cabinNumber ? `Cabin ${act.cabinNumber}` : null,
                        act.location,
                      ].filter(Boolean).join(' · ') || 'Chưa ghi địa điểm'
                      return (
                        <tr key={`act-${act.id}`}>
                          <td className={styles.numericCell}>{row.timeText}</td>
                          <td>
                            <div className={styles.itemCell}>
                              <span className={`${styles.kindIcon} ${styles.kindActivity}`} title="Hoạt động trên tàu">
                                <Icon name="calendarRange" size={14} />
                              </span>
                              <div>
                                <Link className={styles.recordLink} to={detailUrl}>{act.name}</Link>
                                <span className={styles.recordSub}>Hoạt động · {act.code}</span>
                              </div>
                            </div>
                          </td>
                          <td>{locationText}</td>
                          <td data-numeric>{renderRegistrationCell(regCountsByActivity?.get(act.id), registrationsReady)}</td>
                          <td data-numeric className={styles.numericCell}>{act.capacity}</td>
                          <td><Badge label={activityStatusLabels[act.status] ?? act.status} tone={itemStatusTone(act.status)} /></td>
                          <td><ButtonLink size="compact" autoWidth tone="secondary" to={detailUrl}>Chi tiết</ButtonLink></td>
                        </tr>
                      )
                    }
                    const ex = row.item.excursion
                    const detailUrl = `/admin/shore-excursions/${encodeURIComponent(ex.shoreExcursionId)}?cruiseId=${encodeURIComponent(selectedCruiseId)}&returnTo=${encodeURIComponent(returnTo)}`
                    return (
                      <tr key={`exc-${ex.shoreExcursionId}`}>
                        <td className={styles.numericCell}>{row.timeText}</td>
                        <td>
                          <div className={styles.itemCell}>
                            <span className={`${styles.kindIcon} ${styles.kindExcursion}`} title="Tour trên bờ">
                              <Icon name="bus" size={14} />
                            </span>
                            <div>
                              <Link className={styles.recordLink} to={detailUrl}>{ex.excursionName}</Link>
                              <span className={styles.recordSub}>Tour trên bờ{ex.excursionCode ? ` · ${ex.excursionCode}` : ''}</span>
                            </div>
                          </div>
                        </td>
                        <td>{ex.meetingPoint}</td>
                        <td data-numeric>
                          {renderRegistrationCell(regCountsByExcursion?.get(ex.shoreExcursionId), registrationsReady, ex.registeredParticipants)}
                        </td>
                        <td data-numeric className={styles.numericCell}>{ex.maximumCapacity}</td>
                        <td><Badge label={EXCURSION_STATUS_LABELS[ex.status] ?? ex.status} tone={itemStatusTone(ex.status)} /></td>
                        <td><ButtonLink size="compact" autoWidth tone="secondary" to={detailUrl}>Chi tiết</ButtonLink></td>
                      </tr>
                    )
                  })}
                </DataTable>
              </section>
            ))}
          </div>
        )}

        {activeTab === 'activities' && (
          <div
            id="program-ops-tabs-panel-activities"
            role="tabpanel"
            aria-labelledby="program-ops-tabs-tab-activities"
            className={styles.tabPanel}
          >
            {!canReadActivities && (
              <Notice tone="warning" title="Chưa có quyền xem hoạt động trên tàu">
                Tài khoản hiện không có quyền đọc hoạt động.
              </Notice>
            )}
            {canReadActivities && activitiesQuery.loading && !activitiesQuery.data && (
              <Loading label="Đang tải hoạt động trên tàu…" />
            )}
            {activitiesQuery.error && (
              <Notice tone={isForbiddenError(activitiesQuery.error) ? 'warning' : 'error'} title="Không tải được hoạt động trên tàu">
                <p>{activitiesQuery.error.message}</p>
                {!isForbiddenError(activitiesQuery.error) && (
                  <Button tone="secondary" size="compact" onClick={activitiesQuery.retry}>Thử lại</Button>
                )}
              </Notice>
            )}
            {activitiesReady && activities.length === 0 && (
              <Empty title="Chưa có hoạt động trên tàu trong chuyến này" />
            )}
            {activitiesReady && activities.length > 0 && filteredActivities.length === 0 && (
              <Empty title="Không có hoạt động phù hợp bộ lọc">
                <p>
                  <Button tone="secondary" size="compact" onClick={() => updateDetailParams({ itemQ: null, day: null, itemStatus: null })}>
                    Xóa bộ lọc
                  </Button>
                </p>
              </Empty>
            )}
            {filteredActivities.length > 0 && (
              <DataTable
                label="Hoạt động trên tàu"
                numericColumns={[3, 4]}
                headers={['Hoạt động', 'Thời gian (UTC+7)', 'Địa điểm', 'Khách đăng ký', 'Sức chứa', 'Trạng thái', 'Thao tác']}
              >
                {filteredActivities.map((act) => {
                  const detailUrl = `/admin/activities/${encodeURIComponent(act.id)}?cruiseId=${encodeURIComponent(selectedCruiseId)}&returnTo=${encodeURIComponent(returnTo)}`
                  const locationText = [
                    act.deckName || (act.deckNumber != null ? `Boong ${act.deckNumber}` : null),
                    act.cabinNumber ? `Cabin ${act.cabinNumber}` : null,
                    act.location,
                  ].filter(Boolean).join(' · ') || 'Chưa ghi địa điểm'
                  const range = formatCompactRange(act.startTime, act.endTime)
                  return (
                    <tr key={act.id}>
                      <td>
                        <Link className={styles.recordLink} to={detailUrl}>{act.name}</Link>
                        <span className={styles.recordSub}>{act.code}</span>
                      </td>
                      <td>
                        <div className={styles.timeRange}>
                          <span>{range.primary}</span>
                          {range.secondary && <span className={styles.timeRangeSub}>{range.secondary}</span>}
                        </div>
                      </td>
                      <td>{locationText}</td>
                      <td data-numeric>{renderRegistrationCell(regCountsByActivity?.get(act.id), registrationsReady)}</td>
                      <td data-numeric className={styles.numericCell}>{act.capacity}</td>
                      <td><Badge label={activityStatusLabels[act.status] ?? act.status} tone={itemStatusTone(act.status)} /></td>
                      <td><ButtonLink size="compact" autoWidth tone="secondary" to={detailUrl}>Chi tiết</ButtonLink></td>
                    </tr>
                  )
                })}
              </DataTable>
            )}
          </div>
        )}

        {activeTab === 'excursions' && (
          <div
            id="program-ops-tabs-panel-excursions"
            role="tabpanel"
            aria-labelledby="program-ops-tabs-tab-excursions"
            className={styles.tabPanel}
          >
            {!canReadExcursions && (
              <Notice tone="warning" title="Chưa có quyền xem tour trên bờ">
                Tài khoản hiện không có quyền đọc tour trên bờ.
              </Notice>
            )}
            {canReadExcursions && excursionsQuery.loading && !excursionsQuery.data && (
              <Loading label="Đang tải tour trên bờ…" />
            )}
            {excursionsQuery.error && (
              <Notice tone={isForbiddenError(excursionsQuery.error) ? 'warning' : 'error'} title="Không tải được danh sách tour trên bờ">
                <p>{excursionsQuery.error.message}</p>
                {!isForbiddenError(excursionsQuery.error) && (
                  <Button tone="secondary" size="compact" onClick={excursionsQuery.retry}>Thử lại</Button>
                )}
              </Notice>
            )}
            {excursionsReady && excursions.length === 0 && (
              <Empty title="Chưa có tour trên bờ trong chuyến này" />
            )}
            {excursionsReady && excursions.length > 0 && filteredExcursions.length === 0 && (
              <Empty title="Không có tour trên bờ phù hợp bộ lọc">
                <p>
                  <Button tone="secondary" size="compact" onClick={() => updateDetailParams({ itemQ: null, day: null, itemStatus: null })}>
                    Xóa bộ lọc
                  </Button>
                </p>
              </Empty>
            )}
            {filteredExcursions.length > 0 && (
              <DataTable
                label="Tour trên bờ"
                numericColumns={[3, 4]}
                headers={['Tour trên bờ', 'Thời gian', 'Điểm tập trung & Nhà cung cấp', 'Khách đăng ký', 'Sức chứa', 'Trạng thái', 'Thao tác']}
              >
                {filteredExcursions.map((ex) => {
                  const detailUrl = `/admin/shore-excursions/${encodeURIComponent(ex.shoreExcursionId)}?cruiseId=${encodeURIComponent(selectedCruiseId)}&returnTo=${encodeURIComponent(returnTo)}`
                  const tz = ex.cruiseStopId && validTimeZone(stopTimeZones.get(ex.cruiseStopId))
                    ? stopTimeZones.get(ex.cruiseStopId)!
                    : SHIP_TIME_ZONE
                  const startWall = ex.startTime && Number.isFinite(Date.parse(ex.startTime)) ? zonedInput(ex.startTime, tz) : ''
                  const dateText = startWall ? formatDateHeading(startWall.slice(0, 10)) : ''
                  const clockText = formatShortTimeWindow(ex.startTime, ex.plannedReturnTime, tz)
                  return (
                    <tr key={ex.shoreExcursionId}>
                      <td>
                        <Link className={styles.recordLink} to={detailUrl}>{ex.excursionName}</Link>
                        {ex.excursionCode && <span className={styles.recordSub}>{ex.excursionCode}</span>}
                      </td>
                      <td>
                        <div className={styles.timeRange}>
                          <span>{dateText || clockText}</span>
                          {dateText && <span className={styles.timeRangeSub}>{clockText}</span>}
                        </div>
                      </td>
                      <td>
                        <span>{ex.meetingPoint}</span>
                        <span className={styles.recordSub}>{ex.supplierName}</span>
                      </td>
                      <td data-numeric>
                        {renderRegistrationCell(regCountsByExcursion?.get(ex.shoreExcursionId), registrationsReady, ex.registeredParticipants)}
                      </td>
                      <td data-numeric className={styles.numericCell}>{ex.maximumCapacity}</td>
                      <td><Badge label={EXCURSION_STATUS_LABELS[ex.status] ?? ex.status} tone={itemStatusTone(ex.status)} /></td>
                      <td><ButtonLink size="compact" autoWidth tone="secondary" to={detailUrl}>Chi tiết</ButtonLink></td>
                    </tr>
                  )
                })}
              </DataTable>
            )}
          </div>
        )}
      </div>
    </ActivityFrame>
  )
}
