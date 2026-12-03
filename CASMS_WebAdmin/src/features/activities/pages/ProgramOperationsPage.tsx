import { useCallback, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { journeyTime, SHIP_TIME_ZONE, validTimeZone, zonedInput } from '@/shared/lib/journey-time'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, Tabs } from '@/shared/ui'
import { activityApi } from '../api/activity-api'
import { ActivityFrame, ActivityState } from '../components/ActivityUI'
import { activityStatusLabels, activityTime, type Activity, type CruiseOption, type Registration } from '../model/activity'
import { registrationAccess } from '../model/activity-permissions'
import styles from '../components/Activities.module.css'

type ProgramTab = 'schedule' | 'activities' | 'excursions'
type CruiseStatus = 'DRAFT' | 'PUBLISHED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
type ExcursionStatus = 'PLANNED' | 'OPEN' | 'FULL' | 'CLOSED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'

type ProgramExcursion = {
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
  | { kind: 'excursion'; id: string; excursion: ProgramExcursion }

const CRUISE_STATUS_LABELS: Record<CruiseStatus, string> = {
  DRAFT: 'Chưa công bố',
  PUBLISHED: 'Đã công bố',
  IN_PROGRESS: 'Đang vận hành',
  COMPLETED: 'Đã kết thúc chuyến',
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
  { value: 'ALL', label: 'Tất cả trạng thái chuyến' },
  { value: 'PUBLISHED', label: CRUISE_STATUS_LABELS.PUBLISHED },
  { value: 'IN_PROGRESS', label: CRUISE_STATUS_LABELS.IN_PROGRESS },
  { value: 'COMPLETED', label: CRUISE_STATUS_LABELS.COMPLETED },
  { value: 'DRAFT', label: CRUISE_STATUS_LABELS.DRAFT },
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

function activityTone(status: string): 'neutral' | 'info' | 'success' | 'warning' | 'error' {
  switch (status) {
    case 'OPEN':
    case 'IN_PROGRESS':
      return 'info'
    case 'COMPLETED':
      return 'success'
    case 'FULL':
      return 'warning'
    case 'CANCELLED':
      return 'error'
    default:
      return 'neutral'
  }
}

function excursionTone(status: ExcursionStatus): 'neutral' | 'info' | 'success' | 'warning' | 'error' {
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

function cruiseDepartureDateKey(iso: string): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return ''
  try {
    return zonedInput(iso, SHIP_TIME_ZONE).slice(0, 10)
  } catch {
    return iso.slice(0, 10)
  }
}

function buildReturnTo(cruiseId: string, tab: ProgramTab): string {
  return `/admin/program-operations?cruiseId=${encodeURIComponent(cruiseId)}&tab=${encodeURIComponent(tab)}`
}

function formatExcursionTime(value: string): string {
  return Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('vi-VN', { hourCycle: 'h23' }) : 'Chưa có thông tin'
}

type AgendaInput = {
  item: AgendaProgramItem
  name: string
  startIso: string
  endIso: string
  isPortBased: boolean
  timeZoneId?: string | null
}

function formatDateHeading(isoDate: string): string {
  const [y, m, d] = isoDate.split('-')
  return `${d}/${m}/${y}`
}

function groupProgramAgenda(entries: readonly AgendaInput[]) {
  const groups = new Map<
    string,
    {
      groupKey: string
      title: string
      orderKind: 0 | 1
      dateKey: string
      tzSort: string
      rows: Array<{ item: AgendaProgramItem; sortTs: number; timeText: string; name: string }>
    }
  >()

  for (const entry of entries) {
    const startTs = entry.startIso ? Date.parse(entry.startIso) : Number.NaN
    const endTs = entry.endIso ? Date.parse(entry.endIso) : Number.NaN
    const effectiveTz = entry.isPortBased && validTimeZone(entry.timeZoneId) ? entry.timeZoneId : SHIP_TIME_ZONE

    if (!entry.startIso || !entry.endIso || !Number.isFinite(startTs) || !Number.isFinite(endTs)) {
      const key = 'missing-time'
      const bucket = groups.get(key) ?? { groupKey: key, title: 'Chưa có giờ tổ chức', orderKind: 1 as const, dateKey: '', tzSort: '', rows: [] }
      bucket.rows.push({ item: entry.item, sortTs: Number.MAX_SAFE_INTEGER, timeText: 'Chưa có giờ tổ chức', name: entry.name })
      groups.set(key, bucket)
      continue
    }

    const startWall = zonedInput(entry.startIso, effectiveTz!)
    const endWall = zonedInput(entry.endIso, effectiveTz!)
    const startDate = startWall.slice(0, 10)
    const endDate = endWall.slice(0, 10)
    const startClock = startWall.slice(11, 16)
    const endClock = endWall.slice(11, 16)
    const daySpan = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000)

    const timeText = startDate === endDate
      ? `${startClock} – ${endClock}`
      : daySpan === 1
        ? `${startClock} – ${endClock} (qua đêm)`
        : `${journeyTime(entry.startIso, effectiveTz!)} → ${journeyTime(entry.endIso, effectiveTz!)}`

    const groupKey = `${startDate}|${effectiveTz}`
    const title = entry.isPortBased && validTimeZone(entry.timeZoneId)
      ? `${formatDateHeading(startDate)} · Giờ cảng (${effectiveTz})`
      : `${formatDateHeading(startDate)} · Giờ tàu (UTC+7)`
    const bucket = groups.get(groupKey) ?? { groupKey, title, orderKind: 0 as const, dateKey: startDate, tzSort: effectiveTz!, rows: [] }
    bucket.rows.push({ item: entry.item, sortTs: startTs, timeText, name: entry.name })
    groups.set(groupKey, bucket)
  }

  return Array.from(groups.values())
    .sort((a, b) => a.orderKind - b.orderKind || a.dateKey.localeCompare(b.dateKey) || a.tzSort.localeCompare(b.tzSort))
    .map((group) => ({
      groupKey: group.groupKey,
      title: group.title,
      rows: group.rows.sort((a, b) => a.sortTs - b.sortTs || a.name.localeCompare(b.name, 'vi')),
    }))
}

async function loadCruiseStops(cruiseId: string, signal?: AbortSignal): Promise<Map<string, string | null>> {
  const stopTimeZones = new Map<string, string | null>()
  try {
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
      if (res.status !== 'fulfilled' || !Array.isArray(res.value)) continue
      for (const stop of res.value) {
        if (!stop?.cruiseStopId) continue
        stopTimeZones.set(stop.cruiseStopId, stop.portTimeZoneId ?? stop.timeZoneId ?? portTzMap.get(stop.portId) ?? null)
      }
    }
  } catch {
    // Keep empty stop timezone map if stop context endpoints are restricted.
  }
  return stopTimeZones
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
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | CruiseStatus>('ALL')
  const [departureDate, setDepartureDate] = useState('')

  const filtered = useMemo(() => {
    if (!cruises) return []
    const needle = search.trim().toLocaleLowerCase('vi')
    return cruises
      .filter((cruise) => {
        if (statusFilter !== 'ALL' && cruise.status !== statusFilter) return false
        if (departureDate && cruiseDepartureDateKey(cruise.departureDatetime) !== departureDate) return false
        if (!needle) return true
        return (
          cruise.cruiseName.toLocaleLowerCase('vi').includes(needle)
          || cruise.cruiseCode.toLocaleLowerCase('vi').includes(needle)
        )
      })
      .sort((a, b) => Date.parse(b.departureDatetime) - Date.parse(a.departureDatetime))
  }, [cruises, search, statusFilter, departureDate])

  return (
    <ActivityFrame>
      <PageHeader
        title="Điều hành chương trình"
        description="Chọn chuyến đi để điều phối lịch hoạt động trên tàu, tour trên bờ, đăng ký và tiến độ tham gia thực tế."
        actions={<Button tone="secondary" onClick={onRetry}>Tải lại</Button>}
      />
      <Panel>
        <div className={styles.filters}>
          <Field htmlFor="ops-cruise-search" label="Tìm chuyến đi">
            <input
              id="ops-cruise-search"
              type="search"
              placeholder="Tên hoặc mã chuyến…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </Field>
          <Field htmlFor="ops-cruise-status" label="Trạng thái chuyến">
            <select
              id="ops-cruise-status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as 'ALL' | CruiseStatus)}
            >
              {CRUISE_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </Field>
          <Field htmlFor="ops-cruise-date" label="Ngày khởi hành (giờ tàu)">
            <input
              id="ops-cruise-date"
              type="date"
              value={departureDate}
              onChange={(event) => setDepartureDate(event.target.value)}
            />
          </Field>
          {(search || statusFilter !== 'ALL' || departureDate) && (
            <Button
              tone="secondary"
              onClick={() => {
                setSearch('')
                setStatusFilter('ALL')
                setDepartureDate('')
              }}
            >
              Xóa bộ lọc
            </Button>
          )}
        </div>

        {loading && <Loading label="Đang tải danh sách chuyến đi…" />}
        {error && (
          <Notice tone="error" title="Không tải được danh sách chuyến đi">
            <p>{error instanceof Error ? error.message : 'Vui lòng thử lại.'}</p>
            <Button onClick={onRetry}>Thử lại</Button>
          </Notice>
        )}
        {!loading && !error && !filtered.length && (
          <Empty title="Chưa có chuyến phù hợp">
            <p>{cruises?.length ? 'Điều chỉnh bộ lọc để xem các chuyến khác.' : 'Chưa có chuyến đi nào trong hệ thống.'}</p>
          </Empty>
        )}
        {filtered.length > 0 && (
          <DataTable
            label="Danh sách chuyến điều hành chương trình"
            headers={['Chuyến đi', 'Khởi hành', 'Kết thúc', 'Trạng thái', 'Thao tác']}
          >
            {filtered.map((cruise) => {
              const targetUrl = `/admin/program-operations?cruiseId=${encodeURIComponent(cruise.cruiseId)}`
              const statusLabel = cruise.status
                ? (CRUISE_STATUS_LABELS[cruise.status as CruiseStatus] ?? cruise.status)
                : 'Chưa rõ'
              return (
                <tr key={cruise.cruiseId}>
                  <td>
                    <Link className={styles.recordName} to={targetUrl}>
                      {cruise.cruiseName}
                    </Link>
                    <span className={styles.recordCode}>{cruise.cruiseCode}</span>
                  </td>
                  <td>{activityTime(cruise.departureDatetime)}</td>
                  <td>{activityTime(cruise.returnDatetime)}</td>
                  <td><Badge label={statusLabel} tone={cruiseTone(cruise.status)} /></td>
                  <td>
                    <ButtonLink size="compact" autoWidth tone="secondary" to={targetUrl}>
                      Mở điều hành
                    </ButtonLink>
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </Panel>
    </ActivityFrame>
  )
}

export function ProgramOperationsPage() {
  const access = useSessionAccess()
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedCruiseId = searchParams.get('cruiseId')?.trim() ?? ''
  const rawTab = searchParams.get('tab')
  const activeTab: ProgramTab = rawTab === 'activities' || rawTab === 'excursions' || rawTab === 'schedule' ? rawTab : 'schedule'

  const [itemSearch, setItemSearch] = useState('')

  const cruisesQuery = useReadQuery<CruiseOption[]>(
    `program-ops-cruises:${access.userId ?? 'anon'}`,
    useCallback((signal) => activityApi.cruises(signal), []),
  )

  const canReadActivities = access.canDo('ACTIVITY_READ')
  const canReadExcursions = access.canDo('EXCURSION_READ')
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

  const excursionsQuery = useReadQuery<{ items: ProgramExcursion[]; stopTimeZones: Map<string, string | null> } | null>(
    `program-ops-excursions:${access.userId ?? 'anon'}:${selectedCruiseId}:${canReadExcursions}`,
    useCallback(
      async (signal) => {
        if (!selectedCruiseId || !canReadExcursions) return null
        const [allExcursions, scopedResult, stopTimeZones] = await Promise.all([
          apiRequest<ProgramExcursion[]>('/shore-excursions', { signal }),
          apiRequest<Array<{ id?: string; shoreExcursionId?: string }>>(
            `/cruise-plans/${encodeURIComponent(selectedCruiseId)}/excursions`,
            { signal },
          ).then(
            (rows) => ({ ok: true as const, rows }),
            (err) => {
              if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
                return { ok: true as const, rows: [] }
              }
              return { ok: false as const, error: err }
            },
          ),
          loadCruiseStops(selectedCruiseId, signal),
        ])

        if (!scopedResult.ok) {
          throw scopedResult.error
        }

        const scopedIds = new Set<string>()
        for (const row of scopedResult.rows) {
          if (typeof row?.id === 'string') scopedIds.add(row.id)
          if (typeof row?.shoreExcursionId === 'string') scopedIds.add(row.shoreExcursionId)
        }

        const items = (Array.isArray(allExcursions) ? allExcursions : []).filter(
          (ex) => scopedIds.has(ex.shoreExcursionId) || (ex.cruiseStopId ? stopTimeZones.has(ex.cruiseStopId) : false),
        )
        return { items, stopTimeZones }
      },
      [selectedCruiseId, canReadExcursions],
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

  const verifiedQtyByActivity = useMemo(() => {
    if (!registrationsQuery.data) return null
    const map = new Map<string, number>()
    for (const reg of registrationsQuery.data) {
      if (!reg.activityId || reg.status === 'CANCELLED') continue
      map.set(reg.activityId, (map.get(reg.activityId) ?? 0) + reg.quantity)
    }
    return map
  }, [registrationsQuery.data])

  const verifiedQtyByExcursion = useMemo(() => {
    if (!registrationsQuery.data) return null
    const map = new Map<string, number>()
    for (const reg of registrationsQuery.data) {
      if (!reg.excursionId || reg.status === 'CANCELLED') continue
      map.set(reg.excursionId, (map.get(reg.excursionId) ?? 0) + reg.quantity)
    }
    return map
  }, [registrationsQuery.data])

  const reloadAll = useCallback(() => {
    cruisesQuery.retry()
    activitiesQuery.retry()
    excursionsQuery.retry()
    registrationsQuery.retry()
  }, [cruisesQuery, activitiesQuery, excursionsQuery, registrationsQuery])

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

  const returnTo = buildReturnTo(selectedCruiseId, activeTab)
  const activities = activitiesQuery.data ?? []
  const excursions = excursionsQuery.data?.items ?? []
  const stopTimeZones = excursionsQuery.data?.stopTimeZones ?? new Map<string, string | null>()
  const searchLower = itemSearch.trim().toLocaleLowerCase('vi')

  const filteredActivities = activities.filter((item) => {
    if (!searchLower) return true
    return (
      item.name.toLocaleLowerCase('vi').includes(searchLower)
      || item.code.toLocaleLowerCase('vi').includes(searchLower)
      || (item.location ?? '').toLocaleLowerCase('vi').includes(searchLower)
    )
  })

  const filteredExcursions = excursions.filter((item) => {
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

  const setActiveTab = (next: string) => {
    const nextTab: ProgramTab = next === 'activities' || next === 'excursions' || next === 'schedule' ? next : 'schedule'
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('cruiseId', selectedCruiseId)
    nextParams.set('tab', nextTab)
    setSearchParams(nextParams, { replace: true })
  }

  const cruiseStatusText = selectedCruise?.status
    ? (CRUISE_STATUS_LABELS[selectedCruise.status as CruiseStatus] ?? selectedCruise.status)
    : null

  return (
    <ActivityFrame>
      <PageHeader
        title={selectedCruise ? `Điều hành chương trình · ${selectedCruise.cruiseName}` : 'Điều hành chương trình'}
        description={selectedCruise
          ? `${selectedCruise.cruiseCode} · ${activityTime(selectedCruise.departureDatetime)} → ${activityTime(selectedCruise.returnDatetime)}`
          : 'Theo dõi và điều hành hoạt động trên tàu cùng tour trên bờ theo chuyến.'}
        actions={
          <>
            {cruiseStatusText && <Badge label={cruiseStatusText} tone={cruiseTone(selectedCruise?.status)} />}
            <ButtonLink tone="secondary" to="/admin/program-operations">Chọn chuyến khác</ButtonLink>
            <Button tone="secondary" onClick={reloadAll}>Tải lại</Button>
          </>
        }
      />

      {cruisesQuery.error && (
        <Notice tone="warning" title="Chưa đọc được thông tin chung của chuyến">
          {cruisesQuery.error instanceof Error ? cruisesQuery.error.message : 'Vui lòng thử tải lại.'}
        </Notice>
      )}
      {!cruisesQuery.loading && !cruisesQuery.error && cruisesQuery.data && !selectedCruise && (
        <Notice tone="warning" title="Không tìm thấy chuyến trong danh sách hiện tại">
          Kiểm tra lại mã chuyến hoặc quay lại danh sách để chọn chuyến khác.
        </Notice>
      )}

      <div className={styles.filters}>
        <Field htmlFor="ops-program-search" label="Tìm trong chương trình chuyến">
          <input
            id="ops-program-search"
            type="search"
            placeholder="Tên, mã, địa điểm hoặc nhà cung cấp…"
            value={itemSearch}
            onChange={(event) => setItemSearch(event.target.value)}
          />
        </Field>
      </div>

      <Tabs
        id="program-ops-tabs"
        label="Điều hành chương trình chuyến"
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { key: 'schedule', label: 'Lịch chương trình' },
          { key: 'activities', label: `Hoạt động trên tàu (${filteredActivities.length})` },
          { key: 'excursions', label: `Tour trên bờ (${filteredExcursions.length})` },
        ]}
      />

      {activeTab === 'schedule' && (
        <Panel title="Lịch chương trình theo thời gian">
          {(activitiesQuery.loading || excursionsQuery.loading) && <Loading label="Đang tải lịch chương trình…" />}
          {activitiesQuery.error && <ActivityState loading={false} error={activitiesQuery.error} retry={activitiesQuery.retry} />}
          {excursionsQuery.error && (
            <Notice tone="error" title="Không tải được danh sách tour trên bờ">
              <p>{excursionsQuery.error instanceof Error ? excursionsQuery.error.message : 'Vui lòng thử lại.'}</p>
              <Button onClick={excursionsQuery.retry}>Thử lại</Button>
            </Notice>
          )}
          {registrationsQuery.error && (
            <Notice tone="warning" title="Chưa tải được số lượng đăng ký xác nhận">
              Số chỗ đã đăng ký của hoạt động chưa được đối chiếu từ máy chủ.
            </Notice>
          )}
          {!activitiesQuery.loading && !excursionsQuery.loading && !agendaGroups.length && (
            <Empty title="Chưa có mục chương trình">
              <p>{searchLower ? 'Không tìm thấy hoạt động hay tour khớp từ khóa.' : 'Chuyến này chưa có hoạt động trên tàu hoặc tour trên bờ.'}</p>
            </Empty>
          )}
          {agendaGroups.map((group) => (
            <section key={group.groupKey} style={{ marginBottom: '20px' }}>
              <h3 style={{ marginBlock: '0 8px' }}>{group.title}</h3>
              <DataTable
                label={group.title}
                headers={['Thời gian', 'Tên mục', 'Phân loại', 'Địa điểm / Tập trung', 'Đăng ký / Sức chứa', 'Trạng thái', 'Thao tác']}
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
                    const verifiedQty = verifiedQtyByActivity?.get(act.id)
                    const capacityText = verifiedQty != null ? `${verifiedQty} / ${act.capacity}` : `Sức chứa ${act.capacity}`
                    return (
                      <tr key={`act-${act.id}`}>
                        <td>{row.timeText}</td>
                        <td>
                          <Link className={styles.recordName} to={detailUrl}>{act.name}</Link>
                          <span className={styles.recordCode}>{act.code}</span>
                        </td>
                        <td><Badge label="Hoạt động trên tàu" tone="info" /></td>
                        <td>{locationText}</td>
                        <td>{capacityText}</td>
                        <td><Badge label={activityStatusLabels[act.status] ?? act.status} tone={activityTone(act.status)} /></td>
                        <td><ButtonLink size="compact" autoWidth tone="secondary" to={detailUrl}>Chi tiết</ButtonLink></td>
                      </tr>
                    )
                  }
                  const ex = row.item.excursion
                  const detailUrl = `/admin/shore-excursions/${encodeURIComponent(ex.shoreExcursionId)}?cruiseId=${encodeURIComponent(selectedCruiseId)}&returnTo=${encodeURIComponent(returnTo)}`
                  const regCount = verifiedQtyByExcursion?.get(ex.shoreExcursionId) ?? ex.registeredParticipants
                  return (
                    <tr key={`exc-${ex.shoreExcursionId}`}>
                      <td>{row.timeText}</td>
                      <td>
                        <Link className={styles.recordName} to={detailUrl}>{ex.excursionName}</Link>
                        {ex.excursionCode && <span className={styles.recordCode}>{ex.excursionCode}</span>}
                      </td>
                      <td><Badge label="Tour trên bờ" tone="neutral" /></td>
                      <td>{ex.meetingPoint}</td>
                      <td>{`${regCount} / ${ex.maximumCapacity}`}</td>
                      <td><Badge label={EXCURSION_STATUS_LABELS[ex.status] ?? ex.status} tone={excursionTone(ex.status)} /></td>
                      <td><ButtonLink size="compact" autoWidth tone="secondary" to={detailUrl}>Chi tiết</ButtonLink></td>
                    </tr>
                  )
                })}
              </DataTable>
            </section>
          ))}
        </Panel>
      )}

      {activeTab === 'activities' && (
        <Panel title="Hoạt động trên tàu">
          {!canReadActivities && <Notice tone="warning" title="Chưa có quyền xem hoạt động trên tàu">Tài khoản cần quyền đọc hoạt động.</Notice>}
          <ActivityState {...activitiesQuery} />
          {!activitiesQuery.loading && !activitiesQuery.error && !filteredActivities.length && (
            <Empty title="Chưa có hoạt động trên tàu" />
          )}
          {filteredActivities.length > 0 && (
            <DataTable
              label="Hoạt động trên tàu trong chuyến"
              headers={['Hoạt động', 'Thời gian', 'Địa điểm', 'Đăng ký / Sức chứa', 'Trạng thái', 'Thao tác']}
            >
              {filteredActivities.map((act) => {
                const detailUrl = `/admin/activities/${encodeURIComponent(act.id)}?cruiseId=${encodeURIComponent(selectedCruiseId)}&returnTo=${encodeURIComponent(returnTo)}`
                const verifiedQty = verifiedQtyByActivity?.get(act.id)
                const locationText = [
                  act.deckName || (act.deckNumber != null ? `Boong ${act.deckNumber}` : null),
                  act.cabinNumber ? `Cabin ${act.cabinNumber}` : null,
                  act.location,
                ].filter(Boolean).join(' · ') || 'Chưa ghi địa điểm'
                return (
                  <tr key={act.id}>
                    <td>
                      <Link className={styles.recordName} to={detailUrl}>{act.name}</Link>
                      <span className={styles.recordCode}>{act.code}</span>
                    </td>
                    <td>{`${activityTime(act.startTime)} → ${activityTime(act.endTime)}`}</td>
                    <td>{locationText}</td>
                    <td>{verifiedQty != null ? `${verifiedQty} / ${act.capacity}` : `Sức chứa ${act.capacity}`}</td>
                    <td><Badge label={activityStatusLabels[act.status] ?? act.status} tone={activityTone(act.status)} /></td>
                    <td><ButtonLink size="compact" autoWidth tone="secondary" to={detailUrl}>Chi tiết</ButtonLink></td>
                  </tr>
                )
              })}
            </DataTable>
          )}
        </Panel>
      )}

      {activeTab === 'excursions' && (
        <Panel title="Tour trên bờ">
          {!canReadExcursions && <Notice tone="warning" title="Chưa có quyền xem tour trên bờ">Tài khoản cần quyền đọc tour trên bờ.</Notice>}
          {excursionsQuery.loading && <Loading label="Đang tải tour trên bờ…" />}
          {excursionsQuery.error && (
            <Notice tone="error" title="Không tải được danh sách tour trên bờ">
              <p>{excursionsQuery.error instanceof Error ? excursionsQuery.error.message : 'Vui lòng thử lại.'}</p>
              <Button onClick={excursionsQuery.retry}>Thử lại</Button>
            </Notice>
          )}
          {!excursionsQuery.loading && !excursionsQuery.error && !filteredExcursions.length && (
            <Empty title="Chưa có tour trên bờ" />
          )}
          {filteredExcursions.length > 0 && (
            <DataTable
              label="Tour trên bờ trong chuyến"
              headers={['Tour trên bờ', 'Thời gian', 'Điểm tập trung & Nhà cung cấp', 'Đăng ký / Tối đa', 'Trạng thái', 'Thao tác']}
            >
              {filteredExcursions.map((ex) => {
                const detailUrl = `/admin/shore-excursions/${encodeURIComponent(ex.shoreExcursionId)}?cruiseId=${encodeURIComponent(selectedCruiseId)}&returnTo=${encodeURIComponent(returnTo)}`
                const regCount = verifiedQtyByExcursion?.get(ex.shoreExcursionId) ?? ex.registeredParticipants
                return (
                  <tr key={ex.shoreExcursionId}>
                    <td>
                      <Link className={styles.recordName} to={detailUrl}>{ex.excursionName}</Link>
                      {ex.excursionCode && <span className={styles.recordCode}>{ex.excursionCode}</span>}
                    </td>
                    <td>{`${formatExcursionTime(ex.startTime)} → ${formatExcursionTime(ex.plannedReturnTime)}`}</td>
                    <td>{`${ex.meetingPoint} · ${ex.supplierName}`}</td>
                    <td>{`${regCount} / ${ex.maximumCapacity}`}</td>
                    <td><Badge label={EXCURSION_STATUS_LABELS[ex.status] ?? ex.status} tone={excursionTone(ex.status)} /></td>
                    <td><ButtonLink size="compact" autoWidth tone="secondary" to={detailUrl}>Chi tiết</ButtonLink></td>
                  </tr>
                )
              })}
            </DataTable>
          )}
        </Panel>
      )}
    </ActivityFrame>
  )
}
