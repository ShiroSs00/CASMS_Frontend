import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import {
  SHIP_TIME_ZONE,
  formatIsoDateInZone,
  formatTime24,
  journeyTime,
  validTimeZone,
  wallTimeToInstant,
  zonedInput,
} from '@/shared/lib/journey-time'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { useCallback, useMemo, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Empty, Field, Notice, Panel, UnsavedForms, useFormChanges } from '@/shared/ui'
import {
  createOperationalWindow,
  removeOperationalWindow,
  serviceOperationalWindows,
  serviceSlots,
  type ServiceOperationalWindow,
} from '../api/schedule-api'
import { CatalogState } from './CatalogUI'
import styles from './Catalog.module.css'

const PAGE_SIZE = 8

function paginate<T>(items: readonly T[], page: number, pageSize = PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const start = (safePage - 1) * pageSize
  return {
    page: safePage,
    totalPages,
    items: items.slice(start, start + pageSize),
    start: items.length === 0 ? 0 : start + 1,
    end: Math.min(items.length, start + pageSize),
  }
}

function groupByBusinessDay(windows: readonly ServiceOperationalWindow[]) {
  const groups = new Map<string, ServiceOperationalWindow[]>()
  for (const w of windows) {
    const zone = validTimeZone(w.timeZoneId) ? w.timeZoneId : SHIP_TIME_ZONE
    const day = formatIsoDateInZone(w.startsAt, zone) || 'Không rõ ngày'
    const list = groups.get(day) ?? []
    list.push(w)
    groups.set(day, list)
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
}

function ServiceScheduleWorkspace({ serviceId }: { serviceId: string }) {
  const access = useSessionAccess()
  const canCreate = access.roles.includes('ACTIVITY_SERVICE_MANAGER') && access.canDo('SERVICE_UPDATE')
  const canCruise = access.canDo('CRUISE_READ')

  const slots = useReadQuery(
    `service-slots:${access.userId}:${serviceId}`,
    useCallback(signal => serviceSlots(serviceId, signal), [serviceId]),
  )
  const opWindows = useReadQuery(
    `service-op-windows:${access.userId}:${serviceId}`,
    useCallback(signal => serviceOperationalWindows(serviceId, signal), [serviceId]),
  )
  const cruises = useReadQuery(
    `service-slot-cruises:${access.userId}:${canCreate}:${canCruise}`,
    useCallback(async signal => {
      const rows: { cruiseId: string; cruiseName: string; status: string; departureDatetime: string; returnDatetime: string }[] = []
      if (!canCreate || !canCruise) return rows
      for (let page = 0, pages = 1; page < pages; page++) {
        const data = await apiRequest<{ content: typeof rows; totalPages: number }>('/cruise', { signal, query: { page, size: 100 } })
        if (!Array.isArray(data.content) || !Number.isSafeInteger(data.totalPages)) throw new Error('Chưa tải được các chuyến.')
        rows.push(...data.content)
        pages = data.totalPages
      }
      return rows.filter(row => !['CANCELLED', 'COMPLETED'].includes(row.status))
    }, [canCreate, canCruise]),
  )

  // Shared cruise filter & pagination states
  const [filterCruiseId, setFilterCruiseId] = useState('')
  const [slotPage, setSlotPage] = useState(1)
  const [opPage, setOpPage] = useState(1)
  const [selectedOpIds, setSelectedOpIds] = useState<Set<string>>(() => new Set())

  // Reservation Slot form state
  const [cruiseId, setCruiseId] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [location, setLocation] = useState('')
  const [capacity, setCapacity] = useState('')
  const [stopId, setStopId] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  // Operational Window form state (OQ-09 Option B: no physical location, no capacity)
  const [opCruiseId, setOpCruiseId] = useState('')
  const [opStopId, setOpStopId] = useState('')
  const [opStart, setOpStart] = useState('')
  const [opEnd, setOpEnd] = useState('')
  const [opStaffCount, setOpStaffCount] = useState('1')
  const [opNotes, setOpNotes] = useState('')
  const [opError, setOpError] = useState('')
  const [opBusy, setOpBusy] = useState(false)

  type Options = {
    cruiseRevision: number
    stops: { id: string; name: string; sequence: number; timeZoneId: string | null }[]
    suppliers: { id: string; name: string }[]
    services: { id: string; scheduled: boolean }[]
  }

  const options = useReadQuery(
    `service-schedule-options:${access.userId}:${cruiseId}`,
    useCallback(async signal => {
      if (!cruiseId) return null
      const value = await apiRequest<Options>(`/cruise-plans/${cruiseId}/program-options`, { signal })
      if (!Number.isSafeInteger(value.cruiseRevision) || !Array.isArray(value.stops) || !Array.isArray(value.suppliers) || !Array.isArray(value.services)) {
        throw new Error('Chưa đối chiếu được dữ liệu cấu hình lịch dịch vụ.')
      }
      return value
    }, [cruiseId]),
  )

  const opOptions = useReadQuery(
    `service-op-window-options:${access.userId}:${opCruiseId}`,
    useCallback(async signal => {
      if (!opCruiseId) return null
      const value = await apiRequest<Options>(`/cruise-plans/${opCruiseId}/program-options`, { signal })
      if (!Number.isSafeInteger(value.cruiseRevision) || !Array.isArray(value.stops)) {
        throw new Error('Chưa tải được thông tin chuyến cho khung giờ vận hành.')
      }
      return value
    }, [opCruiseId]),
  )

  const selectedCruise = cruises.data?.find(item => item.cruiseId === cruiseId)
  const selectedStop = options.data?.stops.find(s => s.id === stopId)
  const zone = stopId ? selectedStop?.timeZoneId : SHIP_TIME_ZONE
  const effectiveZone = validTimeZone(zone) ? zone : SHIP_TIME_ZONE
  const cruiseMinDate = selectedCruise ? formatIsoDateInZone(selectedCruise.departureDatetime, effectiveZone) : undefined
  const cruiseMaxDate = selectedCruise ? formatIsoDateInZone(selectedCruise.returnDatetime, effectiveZone) : undefined

  const selectedOpCruise = cruises.data?.find(item => item.cruiseId === opCruiseId)
  const selectedOpStop = opOptions.data?.stops.find(s => s.id === opStopId)
  const opZone = opStopId ? selectedOpStop?.timeZoneId : SHIP_TIME_ZONE
  const effectiveOpZone = validTimeZone(opZone) ? opZone : SHIP_TIME_ZONE
  const opMinDate = selectedOpCruise ? formatIsoDateInZone(selectedOpCruise.departureDatetime, effectiveOpZone) : undefined
  const opMaxDate = selectedOpCruise ? formatIsoDateInZone(selectedOpCruise.returnDatetime, effectiveOpZone) : undefined

  function pickCruise(nextCruiseId: string) {
    setCruiseId(nextCruiseId)
    setStopId('')
    setSupplierId('')
    setError('')
    setStart('')
    setEnd('')
  }

  function pickOpCruise(nextCruiseId: string) {
    setOpCruiseId(nextCruiseId)
    setOpStopId('')
    setOpError('')
    setOpStart('')
    setOpEnd('')
  }

  useFormChanges(Boolean(start || end || location || capacity || opStart || opEnd || opNotes), busy || opBusy)

  const pending = useRef<{
    before: Set<string>; cruiseId: string; stopId: string; startsAt: string; endsAt: string; location: string; capacity: number
  } | null>(null)

  async function createSlot(e: FormEvent) {
    e.preventDefault()
    if (lock.current || uncertain || !canCreate || options.loading || options.error || !options.data) return
    if (!options.data.services.some(s => s.id === serviceId && s.scheduled)) {
      setError('Dịch vụ cần có trên tàu và được cấu hình đặt theo lịch trước khi tạo Reservation Slot.')
      return
    }
    let startsAt: string
    let endsAt: string
    try {
      startsAt = wallTimeToInstant(start, zone ?? '')
      endsAt = wallTimeToInstant(end, zone ?? '')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Ngày giờ chưa hợp lệ.')
      return
    }
    const cruise = cruises.data?.find(item => item.cruiseId === cruiseId)
    if (!cruise || Date.parse(endsAt) <= Date.parse(startsAt) || !location.trim() || !Number.isSafeInteger(Number(capacity)) || Number(capacity) < 1) {
      setError('Chọn chuyến, giờ 24h hợp lệ, mô tả địa điểm và sức chứa nguyên dương.')
      return
    }
    if (Date.parse(startsAt) < Date.parse(cruise.departureDatetime) || Date.parse(endsAt) > Date.parse(cruise.returnDatetime)) {
      setError('Chọn giờ bắt đầu và kết thúc trong khoảng từ lúc tàu khởi hành đến lúc tàu trở về.')
      return
    }
    if (!slots.data || slots.loading || slots.error) {
      setError('Cần tải lịch hiện hành trước khi tạo.')
      return
    }
    pending.current = {
      before: new Set(slots.data.map(s => s.id)),
      cruiseId,
      stopId,
      startsAt,
      endsAt,
      location: location.trim(),
      capacity: Number(capacity),
    }
    lock.current = true
    setBusy(true)
    setError('')
    let saved = false
    try {
      const row = await apiRequest<{ id: string; cruiseId: string }>(`/cruise-plans/${cruiseId}/serving-windows`, {
        method: 'POST',
        ifMatch: options.data.cruiseRevision,
        body: {
          serviceId,
          cruiseStopId: stopId || null,
          supplierId: supplierId || null,
          startsAt,
          endsAt,
          location: location.trim(),
          capacity: Number(capacity),
        },
      })
      saved = true
      const fresh = await serviceSlots(serviceId)
      if (!row.id || row.cruiseId !== cruiseId || !fresh.some(slot =>
        slot.id === row.id && slot.cruiseId === cruiseId && (slot.cruiseStopId ?? '') === stopId
        && Date.parse(slot.startsAt) === Date.parse(startsAt) && Date.parse(slot.endsAt) === Date.parse(endsAt)
        && slot.capacity === Number(capacity) && slot.location === location.trim())) {
        throw new Error('Chưa đối chiếu được khung đặt chỗ đã tạo. Tải lại lịch trước khi tạo lại.')
      }
      slots.retry()
      options.retry()
      setStart('')
      setEnd('')
      setLocation('')
      setCapacity('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa tạo được lịch dịch vụ.')
      if (saved || mutationOutcomeUnknown(reason)) setUncertain(true)
      if (reason instanceof ApiError && reason.code === 'STALE_REVISION') options.retry()
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function reconcile() {
    if (lock.current || !pending.current) return
    lock.current = true
    setBusy(true)
    try {
      const actual = await serviceSlots(serviceId)
      const expected = pending.current
      const matches = actual.filter(s =>
        !expected.before.has(s.id) && s.cruiseId === expected.cruiseId && (s.cruiseStopId ?? '') === expected.stopId
        && Date.parse(s.startsAt) === Date.parse(expected.startsAt) && Date.parse(s.endsAt) === Date.parse(expected.endsAt)
        && s.location === expected.location && s.capacity === expected.capacity)
      if (matches.length !== 1) {
        setError('Chưa đối chiếu được duy nhất khung đặt chỗ vừa gửi. Không gửi lại khi chưa xác nhận kết quả.')
        slots.retry()
        return
      }
      setUncertain(false)
      pending.current = null
      setError('')
      setStart('')
      setEnd('')
      setLocation('')
      setCapacity('')
      slots.retry()
      options.retry()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa đối chiếu được lịch.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function handleCreateOpWindow(e: FormEvent) {
    e.preventDefault()
    if (opBusy || !canCreate || !opCruiseId || !opOptions.data) return
    let startsAt: string
    let endsAt: string
    try {
      startsAt = wallTimeToInstant(opStart, effectiveOpZone)
      endsAt = wallTimeToInstant(opEnd, effectiveOpZone)
    } catch (reason) {
      setOpError(reason instanceof Error ? reason.message : 'Ngày giờ 24h chưa hợp lệ.')
      return
    }
    const staffNum = Number(opStaffCount)
    if (!Number.isSafeInteger(staffNum) || staffNum < 1) {
      setOpError('Số nhân viên phục vụ phải là số nguyên dương từ 1 trở lên.')
      return
    }
    if (Date.parse(endsAt) <= Date.parse(startsAt)) {
      setOpError('Giờ kết thúc phải sau giờ bắt đầu.')
      return
    }
    setOpBusy(true)
    setOpError('')
    try {
      await createOperationalWindow(opCruiseId, opOptions.data.cruiseRevision, {
        serviceId,
        cruiseStopId: opStopId || null,
        startsAt,
        endsAt,
        requiredStaffCount: staffNum,
        notes: opNotes.trim() || null,
      })
      opWindows.retry()
      opOptions.retry()
      setOpStart('')
      setOpEnd('')
      setOpNotes('')
    } catch (reason) {
      setOpError(reason instanceof Error ? reason.message : 'Chưa lưu được khung giờ vận hành.')
      if (reason instanceof ApiError && reason.code === 'STALE_REVISION') opOptions.retry()
    } finally {
      setOpBusy(false)
    }
  }

  async function handleDeleteOpWindow(w: ServiceOperationalWindow) {
    if (opBusy || !canCreate) return
    setOpBusy(true)
    setOpError('')
    try {
      const opt = await apiRequest<Options>(`/cruise-plans/${w.cruiseId}/program-options`)
      await removeOperationalWindow(w.cruiseId, w.id, opt.cruiseRevision)
      setSelectedOpIds(prev => {
        const next = new Set(prev)
        next.delete(w.id)
        return next
      })
      opWindows.retry()
      if (w.cruiseId === opCruiseId) opOptions.retry()
    } catch (reason) {
      setOpError(reason instanceof Error ? reason.message : 'Chưa xóa được khung giờ vận hành.')
    } finally {
      setOpBusy(false)
    }
  }

  const filteredSlots = useMemo(() => {
    const list = slots.data ?? []
    if (!filterCruiseId) return list
    return list.filter(s => s.cruiseId === filterCruiseId)
  }, [slots.data, filterCruiseId])
  const pagedSlots = paginate(filteredSlots, slotPage)

  const filteredOpWindows = useMemo(() => {
    const list = opWindows.data ?? []
    if (!filterCruiseId) return list
    return list.filter(w => w.cruiseId === filterCruiseId)
  }, [opWindows.data, filterCruiseId])
  const pagedOpWindows = paginate(filteredOpWindows, opPage)
  const timelineDays = useMemo(() => groupByBusinessDay(filteredOpWindows), [filteredOpWindows])

  const allCruiseOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of cruises.data ?? []) map.set(c.cruiseId, c.cruiseName)
    for (const w of opWindows.data ?? []) if (w.cruiseId && w.cruiseName) map.set(w.cruiseId, w.cruiseName)
    for (const s of slots.data ?? []) if (s.cruiseId && s.cruiseName) map.set(s.cruiseId, s.cruiseName)
    return [...map.entries()]
  }, [cruises.data, opWindows.data, slots.data])

  return (
    <div style={{ display: 'grid', gap: '20px' }}>
      {allCruiseOptions.length > 1 && (
        <Field htmlFor="schedule-cruise-filter" label="Lọc theo chuyến khởi hành (giữ nguyên khi chuyển trang)">
          <select
            id="schedule-cruise-filter"
            value={filterCruiseId}
            onChange={e => {
              setFilterCruiseId(e.target.value)
              setSlotPage(1)
              setOpPage(1)
            }}
          >
            <option value="">Tất cả chuyến ({allCruiseOptions.length})</option>
            {allCruiseOptions.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </Field>
      )}

      {/* SECTION 1: OPERATIONAL WINDOWS (OQ-09 Option B — separate domain from Reservation Slots) */}
      <Panel title="Khung giờ vận hành (Operational Window — 24h)">
        <p style={{ marginTop: 0 }}>
          Khung giờ vận hành xác định thời gian dịch vụ mở phục vụ trong chuyến (áp dụng cho cả dịch vụ walk-in và đặt lịch), <strong>không yêu cầu vị trí vật lý</strong> và tách biệt hoàn toàn với Reservation Slot.
        </p>
        <CatalogState {...opWindows} />

        {timelineDays.length > 0 && (
          <section aria-label="Dòng thời gian theo ngày (Day Timeline)" style={{ marginBottom: '16px' }}>
            <h4 style={{ margin: '0 0 8px' }}>Dòng thời gian theo ngày (Day Timeline — 24h)</h4>
            <div style={{ display: 'grid', gap: '8px' }}>
              {timelineDays.map(([day, items]) => (
                <div
                  key={day}
                  style={{
                    border: '1px solid var(--border-subtle, #D5E0E4)',
                    borderRadius: '8px',
                    padding: '10px 12px',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <strong style={{ minWidth: '104px', fontVariantNumeric: 'tabular-nums' }}>{day}</strong>
                  {items.map(w => {
                    const wZone = validTimeZone(w.timeZoneId) ? w.timeZoneId : SHIP_TIME_ZONE
                    return (
                      <Badge
                        key={w.id}
                        tone="info"
                        label={`${formatTime24(w.startsAt, wZone)}–${formatTime24(w.endsAt, wZone)} · ${w.requiredStaffCount} NV${w.portName ? ` (${w.portName})` : ''}`}
                      />
                    )
                  })}
                </div>
              ))}
            </div>
          </section>
        )}

        {opWindows.data && filteredOpWindows.length > 0 && (
          <>
            <DataTable
              label="Danh sách khung giờ vận hành"
              headers={['Chọn', 'Chuyến khởi hành', 'Múi giờ / Cảng', 'Thời gian (24h)', 'Nhân sự', 'Ghi chú', ...(canCreate ? ['Thao tác'] : [])]}
            >
              {pagedOpWindows.items.map(w => {
                const wZone = validTimeZone(w.timeZoneId) ? w.timeZoneId : SHIP_TIME_ZONE
                const checked = selectedOpIds.has(w.id)
                return (
                  <tr key={w.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Chọn khung giờ vận hành ${w.id}`}
                        checked={checked}
                        onChange={e => setSelectedOpIds(prev => {
                          const next = new Set(prev)
                          if (e.target.checked) next.add(w.id)
                          else next.delete(w.id)
                          return next
                        })}
                      />
                    </td>
                    <td>{w.cruiseName || cruises.data?.find(c => c.cruiseId === w.cruiseId)?.cruiseName || w.cruiseId}</td>
                    <td>{w.portName ? `${w.portName} (${wZone})` : `Giờ tàu (${SHIP_TIME_ZONE})`}</td>
                    <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {journeyTime(w.startsAt, wZone)} → {journeyTime(w.endsAt, wZone)}
                    </td>
                    <td>{w.requiredStaffCount}</td>
                    <td>{w.notes || '—'}</td>
                    {canCreate && (
                      <td>
                        <Button
                          size="compact"
                          tone="text"
                          autoWidth
                          disabled={opBusy}
                          onClick={() => void handleDeleteOpWindow(w)}
                        >
                          Xóa
                        </Button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </DataTable>
            {pagedOpWindows.totalPages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px' }}>
                <span>Hiển thị {pagedOpWindows.start}–{pagedOpWindows.end} / {filteredOpWindows.length} khung vận hành (đã chọn {selectedOpIds.size})</span>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <Button size="compact" tone="secondary" autoWidth disabled={pagedOpWindows.page <= 1} onClick={() => setOpPage(pagedOpWindows.page - 1)}>Trước</Button>
                  <span>Trang {pagedOpWindows.page}/{pagedOpWindows.totalPages}</span>
                  <Button size="compact" tone="secondary" autoWidth disabled={pagedOpWindows.page >= pagedOpWindows.totalPages} onClick={() => setOpPage(pagedOpWindows.page + 1)}>Sau</Button>
                </div>
              </div>
            )}
          </>
        )}
        {opWindows.data && filteredOpWindows.length === 0 && (
          <Empty title="Chưa có khung giờ vận hành nào" />
        )}

        {canCreate && canCruise && (
          <section aria-label="Thêm khung giờ vận hành" style={{ marginTop: '16px' }}>
            <h3>Thêm khung giờ vận hành (không yêu cầu vị trí vật lý)</h3>
            <CatalogState {...cruises} />
            <form className={styles.editor} noValidate onSubmit={handleCreateOpWindow}>
              <Field htmlFor="op-cruise" label="Chuyến *">
                <select id="op-cruise" required disabled={opBusy} value={opCruiseId} onChange={e => pickOpCruise(e.target.value)}>
                  <option value="">Chọn chuyến</option>
                  {cruises.data?.map(c => <option key={c.cruiseId} value={c.cruiseId}>{c.cruiseName}</option>)}
                </select>
              </Field>
              <CatalogState {...opOptions} />
              <Field htmlFor="op-stop" label="Lần ghé cảng (tùy chọn)">
                <select id="op-stop" value={opStopId} disabled={opBusy || opOptions.loading} onChange={e => { setOpStopId(e.target.value); setOpError('') }}>
                  <option value="">Trên tàu (Giờ Việt Nam)</option>
                  {opOptions.data?.stops.map(s => <option key={s.id} value={s.id}>{s.sequence} · {s.name}</option>)}
                </select>
              </Field>
              <DateTime24Field
                id="op-start"
                label="Bắt đầu vận hành (24h HH:mm) *"
                minDate={opMinDate}
                maxDate={opMaxDate}
                required
                disabled={opBusy}
                value={opStart}
                onChange={setOpStart}
              />
              <DateTime24Field
                id="op-end"
                label="Kết thúc vận hành (24h HH:mm) *"
                minDate={opMinDate}
                maxDate={opMaxDate}
                required
                disabled={opBusy}
                value={opEnd}
                onChange={setOpEnd}
              />
              <Field htmlFor="op-staff" label="Số nhân sự cần *">
                <input id="op-staff" type="number" min={1} step={1} required disabled={opBusy} value={opStaffCount} onChange={e => setOpStaffCount(e.target.value)} />
              </Field>
              <Field htmlFor="op-notes" label="Ghi chú vận hành (tùy chọn)">
                <input id="op-notes" maxLength={500} disabled={opBusy} value={opNotes} onChange={e => setOpNotes(e.target.value)} />
              </Field>
              {opError && <Notice title="Chưa lưu được khung giờ vận hành" tone="error">{opError}</Notice>}
              <div className={styles.editorActions}>
                <Button type="submit" busy={opBusy} disabled={!opCruiseId || opOptions.loading || Boolean(opOptions.error) || !opOptions.data}>
                  Lưu khung giờ vận hành
                </Button>
              </div>
            </form>
          </section>
        )}
      </Panel>

      {/* SECTION 2: RESERVATION SLOTS (ServiceSchedule — preserved separately) */}
      <Panel title="Khung đặt chỗ đang mở (Reservation Slot)">
        <CatalogState {...slots} />
        {slots.data && filteredSlots.length > 0 && (
          <>
            <DataTable
              label="Khung đặt chỗ dịch vụ"
              headers={['Chuyến khởi hành', 'Tàu / cảng', 'Thời gian (24h)', 'Địa điểm', 'Còn chỗ', 'Trạng thái']}
            >
              {pagedSlots.items.map(s => (
                <tr key={s.id}>
                  <td>{s.cruiseName || cruises.data?.find(c => c.cruiseId === s.cruiseId)?.cruiseName || 'Chưa đọc được tên chuyến'}</td>
                  <td>{[s.shipName, s.portName].filter(Boolean).join(' · ') || 'Chưa có thông tin'}</td>
                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {s.cruiseStopId && !validTimeZone(s.timeZoneId)
                      ? 'Chưa có múi giờ cảng'
                      : <>{journeyTime(s.startsAt, s.timeZoneId ?? SHIP_TIME_ZONE)} → {journeyTime(s.endsAt, s.timeZoneId ?? SHIP_TIME_ZONE)}</>}
                  </td>
                  <td>{s.location}</td>
                  <td>{s.remainingCapacity}/{s.capacity}</td>
                  <td>
                    <Badge
                      label={({ OPEN: 'Đang mở', CLOSED: 'Đã đóng', CANCELLED: 'Đã hủy' } as Record<string, string>)[s.status] ?? 'Trạng thái chưa được hỗ trợ'}
                      tone={s.status === 'OPEN' ? 'success' : 'neutral'}
                    />
                  </td>
                </tr>
              ))}
            </DataTable>
            {pagedSlots.totalPages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px' }}>
                <span>Hiển thị {pagedSlots.start}–{pagedSlots.end} / {filteredSlots.length} khung đặt chỗ</span>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <Button size="compact" tone="secondary" autoWidth disabled={pagedSlots.page <= 1} onClick={() => setSlotPage(pagedSlots.page - 1)}>Trước</Button>
                  <span>Trang {pagedSlots.page}/{pagedSlots.totalPages}</span>
                  <Button size="compact" tone="secondary" autoWidth disabled={pagedSlots.page >= pagedSlots.totalPages} onClick={() => setSlotPage(pagedSlots.page + 1)}>Sau</Button>
                </div>
              </div>
            )}
          </>
        )}
        {slots.data && filteredSlots.length === 0 && <Empty title="Chưa có khung đặt chỗ nào được mở" />}

        {canCreate && canCruise && (
          <section aria-label="Thêm khung đặt chỗ theo chuyến" style={{ marginTop: '16px' }}>
            <h3>Thêm khung đặt chỗ theo chuyến (Reservation Slot)</h3>
            <p>Chỉ dành cho dịch vụ được cấu hình cho phép đặt theo lịch (có sức chứa đặt chỗ). Dịch vụ walk-in chỉ cần Khung giờ vận hành ở trên.</p>
            <CatalogState {...cruises} />
            <form className={styles.editor} noValidate onSubmit={createSlot}>
              <Field htmlFor="slot-cruise" label="Chuyến *">
                <select id="slot-cruise" required disabled={busy || uncertain} value={cruiseId} onChange={e => pickCruise(e.target.value)}>
                  <option value="">Chọn chuyến</option>
                  {cruises.data?.map(c => <option key={c.cruiseId} value={c.cruiseId}>{c.cruiseName}</option>)}
                </select>
              </Field>
              <CatalogState {...options} />
              {options.data && !options.data.services.some(s => s.id === serviceId && s.scheduled) && (
                <Notice title="Chưa cấu hình được khung đặt chỗ cho dịch vụ này" tone="warning">
                  Kiểm tra dịch vụ đã được thêm cho tàu và đã bật đặt theo lịch.
                </Notice>
              )}
              <Field htmlFor="slot-stop" label="Lần ghé cảng (nếu có)">
                <select id="slot-stop" value={stopId} disabled={busy || uncertain || options.loading} onChange={e => { setStopId(e.target.value); setError('') }}>
                  <option value="">Không gắn lần ghé cảng</option>
                  {options.data?.stops.map(s => <option key={s.id} value={s.id}>{s.sequence} · {s.name}</option>)}
                </select>
              </Field>
              <Field htmlFor="slot-supplier" label="Nhà cung cấp (nếu có)">
                <select id="slot-supplier" value={supplierId} disabled={busy || uncertain || options.loading} onChange={e => setSupplierId(e.target.value)}>
                  <option value="">Chưa chọn nhà cung cấp</option>
                  {options.data?.suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <p>
                {selectedCruise ? (
                  <>
                    <strong>Trong lịch chuyến · {stopId ? (zone ?? 'múi giờ cảng chưa được xác minh') : 'Giờ tàu (Việt Nam)'}</strong>{' '}
                    {journeyTime(selectedCruise.departureDatetime, effectiveZone)} – {journeyTime(selectedCruise.returnDatetime, effectiveZone)}
                    {' '}({zonedInput(selectedCruise.departureDatetime, effectiveZone).slice(11, 16)}–{zonedInput(selectedCruise.returnDatetime, effectiveZone).slice(11, 16)})
                  </>
                ) : (
                  <>Giờ nhập 24h (HH:mm) theo {zone ?? 'múi giờ cảng chưa được xác minh'}.</>
                )}
              </p>
              <Field htmlFor="slot-location" label="Mô tả địa điểm phục vụ *">
                <input id="slot-location" maxLength={250} required disabled={busy} value={location} onChange={e => setLocation(e.target.value)} />
              </Field>
              <DateTime24Field
                id="slot-start"
                label="Bắt đầu (24h HH:mm) *"
                minDate={cruiseMinDate}
                maxDate={cruiseMaxDate}
                required
                disabled={busy}
                value={start}
                onChange={setStart}
              />
              <DateTime24Field
                id="slot-end"
                label="Kết thúc (24h HH:mm) *"
                minDate={cruiseMinDate}
                maxDate={cruiseMaxDate}
                required
                disabled={busy}
                value={end}
                onChange={setEnd}
              />
              <Field htmlFor="slot-capacity" label="Sức chứa *">
                <input id="slot-capacity" type="number" min={1} step={1} required disabled={busy} value={capacity} onChange={e => setCapacity(e.target.value)} />
              </Field>
              {error && <Notice title="Chưa mở được khung đặt chỗ" tone="error">{error}</Notice>}
              <div className={styles.editorActions}>
                <Button
                  type="submit"
                  busy={busy}
                  disabled={uncertain || slots.loading || Boolean(slots.error) || !zone || !options.data?.services.some(s => s.id === serviceId && s.scheduled) || options.loading || Boolean(options.error) || cruises.loading || Boolean(cruises.error)}
                >
                  Mở khung đặt chỗ
                </Button>
              </div>
            </form>
            {uncertain && (
              <Notice title="Cần đối chiếu trước khi tạo tiếp">
                Tải lại lịch dịch vụ để kiểm tra kết quả đã lưu; biểu mẫu gửi lại đang bị khóa.
                <Button tone="secondary" onClick={() => void reconcile()}>Kiểm tra lại khung đặt chỗ vừa gửi</Button>
              </Notice>
            )}
          </section>
        )}
      </Panel>
    </div>
  )
}

export function ServiceSchedules(props: { serviceId: string }) {
  return (
    <UnsavedForms>
      <ServiceScheduleWorkspace key={props.serviceId} {...props} />
    </UnsavedForms>
  )
}
