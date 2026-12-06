import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { journeyTime, SHIP_TIME_ZONE, wallTimeToInstant, formatIsoDateInZone, formatTime24 } from '@/shared/lib/journey-time'
import { Badge, Button, DataTable, Field, Loading, Modal, Notice, Panel, RecordFacts, useFormChanges, useWorkspaceChange } from '@/shared/ui'
import { fixedReservationsApi } from './api'
import { createOperationalWindow, type ServiceOperationalWindow } from './api'
import { reservationMessage, reservationSummary, type FixedReservation } from './model'
import { SlotRosterPanel } from './SlotRosterPanel'
import styles from './FixedServiceReservations.module.css'

function errorCopy(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return 'Bạn chưa được phép thực hiện việc này trên chuyến đang chọn. Kiểm tra tài khoản và phạm vi công việc.'
    if (error.status === 401) return 'Phiên làm việc đã hết hạn. Đăng nhập lại trước khi tiếp tục.'
    if (error.code) return reservationMessage(error.code)
  }
  return 'Chưa xác nhận được kết quả. Giữ thông tin đang nhập và tải lại danh sách trước khi tiếp tục.'
}

function timeLabel(row: Pick<FixedReservation, 'startsAt' | 'endsAt' | 'timeZoneId'>) {
  const firstDay = formatIsoDateInZone(row.startsAt, row.timeZoneId)
  const lastDay = formatIsoDateInZone(row.endsAt, row.timeZoneId)
  return firstDay === lastDay
    ? `${firstDay.split('-').reverse().join('/')} · ${formatTime24(row.startsAt, row.timeZoneId)}–${formatTime24(row.endsAt, row.timeZoneId)}`
    : `${journeyTime(row.startsAt, row.timeZoneId)} → ${journeyTime(row.endsAt, row.timeZoneId)}`
}

export function FixedServiceReservations({ cruiseId, cruiseStatus, refreshKey = '' }: { cruiseId: string; cruiseStatus: string; refreshKey?: string | number }) {
  const access = useSessionAccess()
  if (!access.roles.includes('OPERATIONS_MANAGER') || !access.has('CRUISE_READ')) return null
  return <ReservationWorkspace key={`${access.userId}:${cruiseId}`} cruiseId={cruiseId} cruiseStatus={cruiseStatus} refreshKey={refreshKey}/>
}

function ReservationWorkspace({ cruiseId, cruiseStatus, refreshKey }: { cruiseId: string; cruiseStatus: string; refreshKey: string | number }) {
  const access = useSessionAccess()
  const windows = useReadQuery(`fixed-windows:${cruiseId}:${refreshKey}`, useCallback(signal => fixedReservationsApi.windows(cruiseId, signal), [cruiseId]))
  const changeWorkspace = useWorkspaceChange()
  const [selectedId, setSelectedId] = useState('')
  const [creating, setCreating] = useState(false)
  const selectable = windows.data?.filter(row => row.requiresSchedule && row.status === 'ACTIVE') ?? []
  const selected = selectable.find(row => row.id === selectedId) ?? selectable[0]
  return <Panel title="Lượt đặt dịch vụ" subtitle="Chuẩn bị các giờ khách có thể chọn, rồi mở nhận đặt khi chuyến đủ điều kiện.">
    <div className={styles.stack}>
      <div className={styles.toolbar}>
        <p>Khung mở cửa cho biết khi nào dịch vụ hoạt động. Mỗi lượt đặt là một khoảng thời gian khách có thể chọn trong khung đó.</p>
        <div className={styles.actions}>
          <Button tone="secondary" autoWidth disabled={windows.loading || windows.refreshing} onClick={windows.retry}>Cập nhật danh sách</Button>
          {access.has('CRUISE_VALIDATE') && cruiseStatus === 'DRAFT' && <Button tone="secondary" autoWidth onClick={() => setCreating(true)}>Thêm khung mở cửa</Button>}
        </div>
      </div>
      {windows.loading && <Loading label="Đang tải dịch vụ và khung mở cửa…"/>}
      {windows.error && <Notice tone="error" title="Chưa tải được khung mở cửa"><p>Thông tin chưa được cập nhật. Tải lại để chọn đúng dịch vụ của chuyến.</p><Button tone="secondary" onClick={windows.retry}>Thử lại</Button></Notice>}
      {!windows.loading && !windows.error && selectable.length === 0 && <Notice title="Chưa có khung mở cửa cho dịch vụ đặt trước">
        <p>Cần có dịch vụ đặt trước và khung mở cửa của chuyến trước khi chuẩn bị lượt đặt. Dịch vụ sử dụng trực tiếp không cần tạo lượt tại đây.</p>
        {cruiseStatus !== 'DRAFT' && <p>Đối chiếu chương trình đã bàn giao với Quản lý hoạt động và dịch vụ.</p>}
      </Notice>}
      {selected && !windows.error && <>
        <Field htmlFor="fixed-window" label="Dịch vụ và khung mở cửa">
          <select id="fixed-window" value={selected.id} disabled={windows.stale} onChange={event => { const next = event.target.value; changeWorkspace(() => setSelectedId(next)) }}>
            {selectable.map(row => <option key={row.id} value={row.id}>{row.serviceName} · {journeyTime(row.startsAt, row.timeZoneId ?? SHIP_TIME_ZONE)} → {journeyTime(row.endsAt, row.timeZoneId ?? SHIP_TIME_ZONE)}</option>)}
          </select>
        </Field>
        <WindowReservations key={`${access.userId}:${cruiseId}:${selected.id}`} window={selected} cruiseStatus={cruiseStatus} parentStale={windows.stale}/>
      </>}
    </div>
    {creating && <CreateWindow cruiseId={cruiseId} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); windows.retry() }}/ >}
  </Panel>
}

function WindowReservations({ window, cruiseStatus, parentStale }: { window: ServiceOperationalWindow; cruiseStatus: string; parentStale: boolean }) {
  const access = useSessionAccess()
  const cruiseId = window.cruiseId
  const rows = useReadQuery(`fixed-slots:${cruiseId}:${window.id}`, useCallback(signal => fixedReservationsApi.list(cruiseId, window.id, signal), [cruiseId, window.id]))
  const [preview, setPreview] = useState<FixedReservation[] | null>(null)
  const [location, setLocation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const [confirmation, setConfirmation] = useState<{ slot: FixedReservation; open: boolean } | null>(null)
  const [allocation, setAllocation] = useState('')
  const [regenerateOpen, setRegenerateOpen] = useState(false)
  const [regenerateLocation, setRegenerateLocation] = useState('')
  const [date, setDate] = useState('')
  const [onlyOpen, setOnlyOpen] = useState(false)
  const [rosterSlotId, setRosterSlotId] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer) }, [])
  const lock = useRef(false)
  useFormChanges(Boolean(location.trim() || regenerateLocation.trim() || confirmation || regenerateOpen), busy)
  const canWrite = access.has('CRUISE_VALIDATE')
  const canRegenerate = canWrite && window.status === 'ACTIVE' && !['CANCELLED', 'COMPLETED'].includes(cruiseStatus)
  const canReadRoster = access.canDo('SERVICE_REQUEST_READ')
    && (access.roles.includes('OPERATIONS_MANAGER') || access.roles.includes('ADMIN') || access.roles.includes('ONBOARD_STAFF'))
  const stale = rows.stale || parentStale
  const disabled = busy || stale || uncertain
  const items = rows.data ?? []
  const rosterSlot = rosterSlotId ? items.find(row => row.id === rosterSlotId) ?? null : null
  const legacyPoolCapacity = items.find(row => row.poolCapacity != null)?.poolCapacity ?? preview?.find(row => row.poolCapacity != null)?.poolCapacity ?? null
  const summary = reservationSummary(items)
  const day = (row: FixedReservation) => new Intl.DateTimeFormat('sv-SE', { timeZone: row.timeZoneId, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(row.startsAt))
  const dates = [...new Set(items.map(day))]
  const visible = items.filter(row => (!date || day(row) === date) && (!onlyOpen || row.status === 'OPEN'))
  const phaseAllowsOpening = ['PUBLISHED', 'IN_PROGRESS'].includes(cruiseStatus)

  async function recover() {
    if (lock.current) return
    lock.current = true; setBusy(true)
    try {
      await fixedReservationsApi.list(cruiseId, window.id)
      setUncertain(false); setError(''); setPreview(null); setConfirmation(null); setRegenerateOpen(false); rows.retry()
      setSuccess('Đã đối chiếu danh sách hiện tại. Kiểm tra các lượt trước khi tiếp tục.')
    } catch (cause) { setError(errorCopy(cause)) }
    finally { lock.current = false; setBusy(false) }
  }

  async function act(task: () => Promise<unknown>, message: string, mutation = false) {
    if (lock.current || disabled) return
    lock.current = true; setBusy(true); setError(''); setSuccess('')
    try { await task(); setSuccess(message); if (mutation) { rows.retry(); setConfirmation(null) } }
    catch (cause) {
      setError(errorCopy(cause))
      if (mutation) {
        rows.retry()
        if (!(cause instanceof ApiError) || cause.status >= 500 || cause.status === 0) setUncertain(true)
      }
    } finally { lock.current = false; setBusy(false) }
  }

  const slotAction = (row: FixedReservation) => (
    <div className={styles.rowActions}>
      {canReadRoster && row.id && (
        <Button tone="secondary" size="compact" autoWidth onClick={() => setRosterSlotId(row.id)}>
          Danh sách khách ({row.reserved})
        </Button>
      )}
      {canWrite && row.status !== 'CANCELLED' && (
        <Button
          tone="secondary"
          size="compact"
          autoWidth
          disabled={disabled || (row.status !== 'OPEN' && (!phaseAllowsOpening || Date.parse(row.startsAt) <= now))}
          onClick={() => { setError(''); setAllocation(String(row.capacity)); setConfirmation({ slot: row, open: row.status !== 'OPEN' }) }}
        >
          {row.status === 'OPEN' ? 'Tạm đóng nhận đặt' : 'Mở nhận đặt'}
        </Button>
      )}
    </div>
  )
  const slotState = (row: FixedReservation) => <><Badge label={row.available ? 'Đang nhận đặt' : row.status === 'OPEN' ? 'Đang mở · Chưa nhận thêm' : reservationMessage(row.status)} tone={row.available ? 'success' : 'neutral'}/>{row.blocker && !['DRAFT', 'CLOSED', 'OPEN'].includes(row.blocker) && <p className={styles.reason}>{reservationMessage(row.blocker)}</p>}</>

  if (rosterSlot) {
    return (
      <SlotRosterPanel
        cruiseId={cruiseId}
        serviceName={window.serviceName}
        slot={rosterSlot}
        slotTimeText={timeLabel(rosterSlot)}
        onBack={() => setRosterSlotId(null)}
        onChanged={rows.retry}
      />
    )
  }

  return <div className={styles.stack}>
    <RecordFacts entries={[
      ['Dịch vụ', window.serviceName], ['Khung mở cửa', `${journeyTime(window.startsAt, window.timeZoneId ?? SHIP_TIME_ZONE)} → ${journeyTime(window.endsAt, window.timeZoneId ?? SHIP_TIME_ZONE)}`],
      ['Giờ hiển thị', (window.timeZoneId ?? SHIP_TIME_ZONE) === SHIP_TIME_ZONE ? 'Giờ Việt Nam (UTC+7)' : (window.timeZoneId ?? '').split('/').at(-1)?.replaceAll('_', ' ') ?? 'Giờ tại điểm phục vụ'], ['Điểm ghé cảng', window.portName ?? 'Trên tàu'],
    ]}/>
    {!canWrite && <Notice title="Bạn đang xem thông tin lượt đặt">Tài khoản cần quyền quản lý vận hành chuyến để tạo hoặc mở/đóng lượt.</Notice>}
    {!phaseAllowsOpening && <Notice title="Có thể chuẩn bị lượt, chưa mở nhận đặt">Chỉ mở nhận đặt khi chuyến đã công bố hoặc đang khởi hành. Tạo lượt trước sẽ lưu ở trạng thái chưa mở.</Notice>}
    {rows.loading && <Loading label="Đang tải các lượt đặt…"/>}
    {rows.error && <Notice tone="error" title="Chưa cập nhật được lượt đặt"><p>Danh sách có thể chưa phản ánh những thay đổi mới. Giữ thông tin đang nhập và thử tải lại.</p><Button tone="secondary" onClick={rows.retry}>Tải lại lượt đặt</Button></Notice>}
    {error && <Notice tone="error" title="Cần kiểm tra trước khi tiếp tục"><p>{error}</p>{uncertain && <Button tone="secondary" disabled={busy} onClick={() => void recover()}>Đối chiếu kết quả vừa thực hiện</Button>}</Notice>}
    {success && <Notice tone="success" title="Đã cập nhật">{success}</Notice>}
    <section className={styles.prepare} aria-label="Chuẩn bị lượt đặt">
      <div><h3>Chuẩn bị giờ cho khách chọn</h3><p>Xem trước cách chia lượt theo thời lượng và sức chứa trong danh mục dịch vụ. Tạo lượt không tự mở nhận khách.</p></div>
      {canWrite && <div className={styles.actions}>
        <Button autoWidth tone="secondary" disabled={disabled} onClick={() => void act(async () => setPreview(await fixedReservationsApi.preview(cruiseId, window.id)), 'Đã tải các giờ dự kiến. Kiểm tra trước khi tạo lượt.')}>Xem trước các lượt</Button>
        {canRegenerate && <Button autoWidth tone="secondary" disabled={disabled} onClick={() => { setError(''); setRegenerateLocation(location); setRegenerateOpen(true) }}>Tái tạo lượt dịch vụ</Button>}
      </div>}
      {preview && <>
        <p><strong>{preview.length} lượt · {reservationSummary(preview).seats} chỗ</strong> theo cấu hình hiện tại. Khoảng cuối không đủ thời lượng sẽ không tạo lượt.</p>
        {preview.length === 0 ? <p>Khung mở cửa chưa đủ thời gian cho một lượt. Điều chỉnh thời lượng dịch vụ hoặc khung mở cửa trước khi tạo.</p> : <div className={styles.previewList} aria-label="Các giờ dự kiến">{preview.map(row => <div key={row.startsAt}><strong>{timeLabel(row)}</strong><span>{row.capacity} chỗ · {row.id ? 'Đã có lượt' : reservationMessage(row.blocker)}</span></div>)}</div>}
        {preview.some(row => !row.id && Date.parse(row.startsAt) > now) && <>
          <Field htmlFor="fixed-location" label="Địa điểm phục vụ khách *" hint="Ví dụ: Spa tầng 3, quầy tiếp đón. Không thay thế vị trí đã được Quản lý tàu phân công.">
            <input id="fixed-location" required maxLength={250} value={location} disabled={busy} onChange={event => setLocation(event.target.value)}/>
          </Field>
          <Button autoWidth disabled={disabled || !location.trim()} onClick={() => void act(async () => { await fixedReservationsApi.generate(cruiseId, window.id, location); setPreview(null); setLocation('') }, 'Đã tạo lượt. Các lượt mới chưa mở nhận đặt.', true)}>Tạo các lượt chưa có</Button>
        </>}
      </>}
    </section>
    {rows.data && <>
      <div className={styles.summary} aria-label="Tình hình nhận đặt"><span><strong>{summary.slots}</strong> lượt đã tạo</span><span><strong>{summary.reserved}/{summary.seats}</strong> chỗ đã đặt</span><span><strong>{summary.accepting}</strong> lượt còn nhận khách</span></div>
      <div className={styles.filters}>
        <Field htmlFor="fixed-day" label="Ngày phục vụ"><select id="fixed-day" value={date} onChange={event => setDate(event.target.value)}><option value="">Tất cả ngày</option>{dates.map(value => <option key={value} value={value}>{value.split('-').reverse().join('/')}</option>)}</select></Field>
        <label className={styles.check}><input type="checkbox" checked={onlyOpen} onChange={event => setOnlyOpen(event.target.checked)}/>Chỉ lượt đang mở nhận đặt</label>
      </div>
      {visible.length ? <><div className={styles.desktopList}><DataTable label="Danh sách lượt đặt dịch vụ" headers={['Giờ phục vụ', 'Đã đặt / Tổng chỗ', 'Còn chỗ', 'Tình trạng nhận khách', 'Thao tác']}>
        {visible.map(row => <tr key={row.id!}>
          <th scope="row">{timeLabel(row)}</th><td className={styles.number}>{row.reserved}/{row.capacity}</td><td className={styles.number}>{row.remaining}</td>
          <td>{slotState(row)}</td>
          <td>{slotAction(row)}</td>
        </tr>)}
      </DataTable></div>
      <div className={styles.mobileList} aria-label="Các lượt đặt trên màn hình nhỏ">{visible.map(row => <article key={row.id!} className={styles.mobileSlot}>
        <h4>{timeLabel(row)}</h4>{slotState(row)}
        <p><strong>{row.reserved}/{row.capacity}</strong> chỗ đã đặt · <strong>{row.remaining}</strong> chỗ còn lại</p>
        {slotAction(row)}
      </article>)}</div></> : <p>{items.length ? 'Không có lượt phù hợp với bộ lọc. Chọn ngày khác hoặc bỏ lọc lượt đang mở.' : 'Chưa tạo lượt nào. Xem trước các giờ dự kiến để chuẩn bị lượt cho khách.'}</p>}
    </>}
    {legacyPoolCapacity != null && <details className={styles.pool}><summary>Thông tin giới hạn phục vụ chung (dữ liệu lịch sử · chỉ xem)</summary>
      <p>Giới hạn lịch sử ghi nhận từ dữ liệu cũ: {legacyPoolCapacity} khách đồng thời. Phiên bản hiện hành kiểm soát xung đột khu vực và POS theo cấu hình bố trí.</p>
    </details>}
    {regenerateOpen && <Modal title="Tái tạo lượt dịch vụ" busy={busy} onClose={() => { if (!busy) setRegenerateOpen(false) }} footer={<>
      <Button tone="secondary" disabled={busy} onClick={() => setRegenerateOpen(false)}>Quay lại</Button>
      <Button disabled={disabled || !regenerateLocation.trim() || regenerateLocation.trim().length > 250} onClick={() => void act(async () => {
        const canonical = await fixedReservationsApi.generate(cruiseId, window.id, regenerateLocation, true)
        setPreview(null)
        setRegenerateOpen(false)
        setRegenerateLocation('')
        if (rosterSlotId && !canonical.some(row => row.id === rosterSlotId)) setRosterSlotId(null)
        if (date && !canonical.some(row => day(row) === date)) setDate('')
      }, 'Đã tái tạo lượt dịch vụ theo cấu hình hiện hành. Các lượt mới chưa tự động mở nhận đặt.', true)}>Xác nhận tái tạo lượt</Button>
    </>}>
      <div className={styles.stack}>
        <p><strong>{window.serviceName}</strong> · {journeyTime(window.startsAt, window.timeZoneId ?? SHIP_TIME_ZONE)} → {journeyTime(window.endsAt, window.timeZoneId ?? SHIP_TIME_ZONE)}</p>
        <Notice title="Lưu ý trước khi tái tạo lượt" tone="warning">
          <ul>
            <li>Các lượt tương lai không còn phù hợp với cấu hình hiện hành và chưa từng có lịch sử yêu cầu đặt có thể được thay thế.</li>
            <li>Hệ thống giữ nguyên các lượt đã qua, lượt đã hủy và mọi lượt đã từng có lịch sử đặt chỗ.</li>
            <li>Các lượt mới được tạo sẽ ở trạng thái chưa mở nhận đặt.</li>
          </ul>
        </Notice>
        <Field htmlFor="fixed-regenerate-location" label="Địa điểm phục vụ khách *" hint="Tối đa 250 ký tự. Ví dụ: Spa tầng 3, quầy tiếp đón.">
          <input id="fixed-regenerate-location" required maxLength={250} value={regenerateLocation} disabled={busy} onChange={event => setRegenerateLocation(event.target.value)}/>
        </Field>
        {error && <Notice title="Chưa hoàn tất tái tạo lượt" tone="error"><p>{error}</p>{uncertain && <Button disabled={busy} tone="secondary" onClick={() => void recover()}>Đối chiếu kết quả</Button>}</Notice>}
      </div>
    </Modal>}
    {confirmation && <Modal title={confirmation.open ? 'Mở nhận đặt cho lượt này' : 'Tạm đóng nhận đặt'} busy={busy} onClose={() => setConfirmation(null)} footer={<>
      <Button tone="secondary" disabled={busy} onClick={() => setConfirmation(null)}>Quay lại</Button>
      <Button disabled={disabled || (confirmation.open && (!Number.isSafeInteger(Number(allocation)) || Number(allocation) < 1))} onClick={() => void act(() => fixedReservationsApi.setOpen(cruiseId, window.id, confirmation.slot.id!, confirmation.open ? { open: true, slotCapacity: Number(allocation) } : { open: false }), confirmation.open ? 'Lượt đã mở nhận đặt. Khách có thể chọn khi các điều kiện phục vụ còn hợp lệ.' : 'Đã dừng nhận khách mới. Các yêu cầu đã đặt được giữ nguyên.', true)}>{confirmation.open ? 'Mở nhận đặt' : 'Xác nhận tạm đóng'}</Button>
    </>}>
      <div className={styles.stack}><p><strong>{window.serviceName}</strong> · {timeLabel(confirmation.slot)}</p>
        <p>Đã đặt {confirmation.slot.reserved}/{confirmation.slot.capacity} chỗ.</p>
        {!confirmation.open ? <p>Dừng nhận khách mới cho lượt này. Các yêu cầu đã đặt và chỗ đang giữ vẫn được giữ nguyên.</p> : <>
          <Field htmlFor="fixed-allocation" label="Số khách tối đa của lượt" hint="Không vượt sức chứa dịch vụ. Lượt đã có lịch sử đặt phải giữ nguyên sức chứa."><input id="fixed-allocation" type="number" min={Math.max(1, confirmation.slot.reserved)} step={1} value={allocation} disabled={busy} onChange={event => setAllocation(event.target.value)}/></Field>
        </>}
        {error && <Notice title="Chưa hoàn tất thay đổi" tone="error"><p>{error}</p>{uncertain && <Button disabled={busy} tone="secondary" onClick={() => void recover()}>Đối chiếu kết quả</Button>}</Notice>}
      </div>
    </Modal>}
  </div>
}

type WindowOptions = { cruiseRevision: number; services: { id: string; name: string; scheduled: boolean }[]; stops: { id: string; name: string; timeZoneId: string | null }[] }
function CreateWindow({ cruiseId, onClose, onSaved }: { cruiseId: string; onClose: () => void; onSaved: () => void }) {
  const options = useReadQuery(`fixed-window-options:${cruiseId}`, useCallback(async signal => {
    const [options, cruise] = await Promise.all([apiRequest<Omit<WindowOptions, 'cruiseRevision'>>(`/cruise-plans/${encodeURIComponent(cruiseId)}/program-options`, { signal }), apiRequest<{ revision: number }>(`/cruise/${encodeURIComponent(cruiseId)}`, { signal })])
    if (!Number.isSafeInteger(cruise.revision) || !Array.isArray(options.services) || !Array.isArray(options.stops)) throw new Error('Chưa đọc được cấu hình chuyến.')
    return { ...options, cruiseRevision: cruise.revision }
  }, [cruiseId]))
  const [serviceId, setServiceId] = useState(''), [stopId, setStopId] = useState(''), [start, setStart] = useState(''), [end, setEnd] = useState(''), [staff, setStaff] = useState('1'), [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const lock = useRef(false)
  const zone = options.data?.stops.find(row => row.id === stopId)?.timeZoneId ?? SHIP_TIME_ZONE
  async function save() {
    if (lock.current || options.stale || !options.data) return
    const startsAt = wallTimeToInstant(start, zone), endsAt = wallTimeToInstant(end, zone)
    if (!serviceId || !startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt) || !Number.isSafeInteger(Number(staff)) || Number(staff) < 1) { setError('Chọn dịch vụ, giờ kết thúc sau giờ bắt đầu và số nhân sự nguyên dương.'); return }
    lock.current = true; setBusy(true); setError('')
    try { await createOperationalWindow(cruiseId, options.data.cruiseRevision, { serviceId, cruiseStopId: stopId || null, startsAt, endsAt, requiredStaffCount: Number(staff), notes: notes.trim() || null }); onSaved() }
    catch (cause) { setError(errorCopy(cause)); options.retry() }
    finally { lock.current = false; setBusy(false) }
  }
  return <Modal title="Thêm khung mở cửa dịch vụ" busy={busy} onClose={onClose} footer={<><Button tone="secondary" disabled={busy} onClick={onClose}>Hủy</Button><Button disabled={busy || options.stale} onClick={() => void save()}>Lưu khung mở cửa</Button></>}>
    <div className={styles.stack}>
      <p>Lưu thời gian dịch vụ hoạt động trên chuyến. Sau khi lưu, xem trước và tạo các lượt khách có thể đặt.</p>
      {options.loading && <Loading label="Đang tải dịch vụ của chuyến…"/>}
      {options.error && <Notice title="Chưa tải được thông tin chuyến" tone="error"><Button tone="secondary" onClick={options.retry}>Thử lại</Button></Notice>}
      <Field htmlFor="fixed-service" label="Dịch vụ đặt trước *"><select id="fixed-service" value={serviceId} disabled={busy || options.stale} onChange={event => setServiceId(event.target.value)}><option value="">Chọn dịch vụ</option>{options.data?.services.filter(row => row.scheduled).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
      <Field htmlFor="fixed-stop" label="Điểm ghé cảng"><select id="fixed-stop" value={stopId} disabled={busy || options.stale} onChange={event => { setStopId(event.target.value); setStart(''); setEnd('') }}><option value="">Trên tàu</option>{options.data?.stops.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
      <p>Múi giờ áp dụng: {zone}</p>
      <DateTime24Field id="fixed-start" label="Bắt đầu mở cửa *" value={start} onChange={setStart} disabled={busy}/>
      <DateTime24Field id="fixed-end" label="Kết thúc mở cửa *" value={end} onChange={setEnd} disabled={busy}/>
      <Field htmlFor="fixed-staff" label="Nhu cầu nhân sự *" hint="Dùng cho phân công nhân sự, không quy đổi thành số khách."><input id="fixed-staff" type="number" min={1} step={1} value={staff} disabled={busy} onChange={event => setStaff(event.target.value)}/></Field>
      <Field htmlFor="fixed-notes" label="Ghi chú chuẩn bị"><textarea id="fixed-notes" maxLength={500} value={notes} disabled={busy} onChange={event => setNotes(event.target.value)}/></Field>
      {error && <Notice title="Chưa lưu được khung mở cửa" tone="error">{error}</Notice>}
    </div>
  </Modal>
}
