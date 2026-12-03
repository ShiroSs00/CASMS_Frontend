import { useLocation } from 'react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { BookingPassengerPicker } from '@/domain/booking-context'
import { Badge, Button, DataTable, Empty, Field, Modal, Notice, Panel } from '@/shared/ui'
import { activityApi } from '../api/activity-api'
import { activityTime, registrationLabels, participationLabels, type Registration, type Participation } from '../model/activity'
import { attendanceActions } from '../model/activity-actions'
import { registrationAccess } from '../model/activity-permissions'
import { ActivityState } from './ActivityUI'
import {OperationalCruisePackageEntitlement} from '@/domain/cruise-package'
type Context = { kind: 'activities' | 'excursions'; id: string; cruiseId: string; status: string; startTime: string; endTime: string; canManageLifecycle?: boolean; cruiseStatus?: string | null }
const labels = { create: 'Đăng ký tham gia', update: 'Lưu số chỗ và ghi chú', confirm: 'Xác nhận đăng ký', cancel: 'Hủy đăng ký', 'check-in': 'Điểm danh vào', checkout: 'Ghi nhận ra', complete: 'Hoàn thành lượt tham gia', 'no-show': 'Ghi nhận vắng mặt' }
export function RegistrationPanel({ context, mode = 'all', readOnlyAttendance = false }: { context: Context; mode?: 'all' | 'registrations' | 'participation'; readOnlyAttendance?: boolean }) {
  const asmWorkspace = useLocation().pathname.startsWith('/asm/')
  const now = useActivityClock()
  const access = useSessionAccess(), lock = useRef(false)
  const policy=registrationAccess(access,context.kind,{ canManageLifecycle: context.canManageLifecycle, cruiseStatus: context.cruiseStatus })
  const load = useCallback((signal: AbortSignal) => policy.read ? activityApi.registrations(context.kind === 'activities' ? context.id : undefined, signal).then(rows => rows.filter(item => context.kind === 'activities' ? item.activityId === context.id : item.excursionId === context.id)) : Promise.resolve(null), [context.id, context.kind, policy.read])
  const list = useReadQuery('registrations:' + access.userId + ':' + policy.read + ':' + context.kind + context.id, load)
  const [selected, setSelected] = useState(''), [passengerId, setPassengerId] = useState(''), [quantity, setQuantity] = useState(1), [reason, setReason] = useState('')
  const [editQuantity, setEditQuantity] = useState<number | null>(null)
  const [editNotes, setEditNotes] = useState<string | null>(null)
  const [formError, setFormError] = useState('')
  const [action, setAction] = useState<'create' | 'update' | 'confirm' | 'cancel' | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const detail = useReadQuery('registration:' + access.userId + ':' + policy.read + ':' + selected, useCallback(signal => policy.read && selected ? activityApi.registration(selected, signal) : Promise.resolve(null), [selected,policy.read]))
  const current = detail.data && (context.kind === 'activities' ? detail.data.activityId === context.id : detail.data.excursionId === context.id) ? detail.data : null
  const updatedQuantity = editQuantity ?? current?.quantity ?? 1
  const notes = editNotes ?? current?.notes ?? ''
  const entitlement=useReadQuery(`registration-fare:${current?.id??''}:${current?.status??''}`,useCallback(signal=>current?activityApi.registrationEntitlement(current.id,signal):Promise.resolve(null),[current]))
  const canRegisterAt = (at:number) => policy.create && Boolean(context.cruiseId) && context.status === 'OPEN' && Date.parse(context.endTime) > at && Boolean(passengerId)
  const canRegister=canRegisterAt(now)
  const allowed = (value: NonNullable<typeof action>, at=now) => value === 'create' ? canRegisterAt(at) : policy.manage && Boolean(current && (value === 'cancel' ? ['PENDING', 'CONFIRMED'].includes(current.status) && Date.parse(context.startTime) > at : current.status === 'PENDING'))
  async function confirm() {
    if (!action || !allowed(action,Date.now()) || lock.current) return
    const seats = action === 'update' ? updatedQuantity : quantity
    if ((action === 'create' || action === 'update') && (!Number.isSafeInteger(seats) || seats < 1 || seats > 2147483647)) {
      setError('Số chỗ phải là số nguyên dương hợp lệ.')
      return
    }
    if (action === 'update' && notes.length > 500) {
      setError('Ghi chú tối đa 500 ký tự.')
      return
    }
    lock.current = true; setBusy(true); setError('')
    try {
      if (action === 'create') await activityApi.register(context.kind, context.id, passengerId, quantity)
      else if (action === 'update') {
        await activityApi.updateRegistration(selected, updatedQuantity, notes)
        setEditQuantity(null)
        setEditNotes(null)
      }
      else await activityApi.registrationAction(selected, action, reason.trim() || undefined)
      setAction(null); list.retry(); detail.retry()
    } catch (value) { setError(value instanceof Error ? value.message : 'Chưa thay đổi được đăng ký.') }
    finally { lock.current = false; setBusy(false) }
  }
  if (!policy.read && !policy.attend && !policy.readParticipation) {
    if (mode === 'all') return null
    return (
      <Panel title={mode === 'participation' ? 'Tiến độ tham gia' : 'Đăng ký tham gia'}>
        <Notice tone="info" title="Chưa khả dụng ở giai đoạn hiện tại">
          Chức năng đăng ký và theo dõi tham gia chỉ mở khi chuyến đã qua giai đoạn lập bản nháp và tài khoản có quyền phù hợp.
        </Notice>
      </Panel>
    )
  }
  if (!policy.read) return <Panel title="Đăng ký tham gia"><Notice title="Chưa có quyền xem đăng ký">Tài khoản cần quyền quản lý đăng ký hoặc điểm danh.</Notice></Panel>
  const registrationLabel = (item: { passengerName?: string | null; bookingReference?: string | null }, index: number) => {
    const parts = [item.passengerName?.trim(), item.bookingReference?.trim()].filter(Boolean)
    return parts.length ? parts.join(' · ') : `Hành khách #${index + 1}`
  }
  function openActionModal(next: NonNullable<typeof action>) {
    setFormError('')
    setError('')
    if (next === 'create' || next === 'update') {
      const seats = next === 'update' ? updatedQuantity : quantity
      if (!Number.isSafeInteger(seats) || seats < 1 || seats > 2147483647) {
        setFormError('Số chỗ phải là số nguyên dương từ 1 trở lên.')
        return
      }
      if (next === 'update' && notes.length > 500) {
        setFormError('Ghi chú tối đa 500 ký tự.')
        return
      }
    }
    setAction(next)
  }
  const showRegistrations = mode === 'all' || mode === 'registrations'
  const showParticipation = (mode === 'all' || mode === 'participation') && (policy.attend || policy.readParticipation)
  return <>
    {showRegistrations && <Panel title="Đăng ký tham gia"><ActivityState {...list} />{list.data && (!list.data.length ? <Empty title="Chưa có đăng ký" /> : <DataTable label="Đăng ký tham gia" numericColumns={[1]} headers={['Hành khách / Đặt chỗ', 'Số chỗ', 'Trạng thái', 'Thời gian', 'Thao tác']} >{list.data.map((item, index) => <tr key={item.id}><td>{registrationLabel(item, index)}</td><td data-numeric>{item.quantity}</td><td>{registrationLabels[item.status] ?? 'Trạng thái chưa được hỗ trợ'}</td><td>{activityTime(item.registeredAt)}</td><td><Button tone="text" onClick={() => { setSelected(item.id); setEditQuantity(null); setEditNotes(null); setReason(''); setFormError('') }}>Xem đăng ký</Button></td></tr>)}</DataTable>)}{policy.create && access.has('BOOKING_READ') && <><p>Chọn đặt chỗ đã xác nhận và hành khách của đúng chuyến. Số chỗ còn lại được kiểm tra lại khi lưu.</p><BookingPassengerPicker key={context.cruiseId} cruiseId={context.cruiseId} allowedStatuses={['Confirmed']} value={passengerId} onChange={person => setPassengerId(person?.bookingPassengerId ?? '')} /><Field htmlFor="registration-quantity" label="Số chỗ *" error={formError && !selected ? formError : undefined}><input id="registration-quantity" type="number" min={1} step={1} required value={Number.isNaN(quantity) ? '' : quantity} onChange={event => { setQuantity(event.target.value ? Number(event.target.value) : NaN); setFormError('') }} /></Field><Button disabled={!canRegister || busy} onClick={() => openActionModal('create')}>Đăng ký tham gia</Button></>}</Panel>}
    {showRegistrations && selected && <Panel title="Đăng ký đã chọn"><ActivityState {...detail} /><ActivityState {...entitlement}/><OperationalCruisePackageEntitlement entitlement={entitlement.data}/>{current && <><p>{registrationLabels[current.status] ?? 'Trạng thái chưa được hỗ trợ'} · {current.quantity} chỗ · {activityTime(current.registeredAt)}</p>{policy.manage && current.status === 'PENDING' && <><Field htmlFor="registration-edit-quantity" label="Số chỗ đã đăng ký *" error={formError || undefined}><input id="registration-edit-quantity" type="number" min={1} step={1} max={2147483647} required value={Number.isNaN(updatedQuantity) ? '' : updatedQuantity} onChange={event => { setEditQuantity(event.target.valueAsNumber); setFormError('') }} /></Field><Field htmlFor="registration-notes" label="Ghi chú"><textarea id="registration-notes" maxLength={500} value={notes} onChange={event => setEditNotes(event.target.value)} /></Field></>}{policy.manage && <Field htmlFor="registration-cancel-reason" label="Lý do hủy (nếu có)"><input id="registration-cancel-reason" value={reason} onChange={event => setReason(event.target.value)} /></Field>}{(['update', 'confirm', 'cancel'] as const).filter(() => policy.manage).map(value => <Button key={value} disabled={!allowed(value) || busy} tone={value === 'cancel' ? 'danger' : 'secondary'} onClick={() => openActionModal(value)}>{labels[value]}</Button>)}</>}</Panel>}
    {showParticipation && list.data && <ParticipationPanel registrations={list.data} context={context} readOnlyAttendance={readOnlyAttendance || asmWorkspace || !policy.attend} />}
    {showParticipation && !list.data && <Panel title="Tiến độ tham gia"><ActivityState {...list} /></Panel>}
    {action && (action === 'create' ? policy.create : policy.manage) && <Modal title={labels[action]} busy={busy} protectChanges={false} onClose={() => setAction(null)} footer={<>
      <Button tone="secondary" disabled={busy} onClick={() => setAction(null)}>Hủy</Button>
      <Button tone={action === 'cancel' ? 'danger' : 'primary'} busy={busy} disabled={!allowed(action)} onClick={() => void confirm()}>{labels[action]}</Button>
    </>}><p>Xác nhận {labels[action].toLocaleLowerCase('vi')}? Thao tác này thay đổi đăng ký thực tế.</p>{error && <Notice title="Chưa thực hiện được" tone="error">{error}</Notice>}</Modal>}</>
}
function useActivityClock(){const [now,setNow]=useState(Date.now);useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),15000);return()=>clearInterval(timer)},[]);return now}

function ParticipationPanel({ registrations, context, readOnlyAttendance = false }: { registrations: Registration[]; context: Context; readOnlyAttendance?: boolean }) {
  const now=useActivityClock()
  const registrationIds=registrations.map(item=>item.id)
  const list = useReadQuery('activity-participations', activityApi.participations), access = useSessionAccess(), lock = useRef(false)
  const [selected, setSelected] = useState(''), [action, setAction] = useState<ReturnType<typeof attendanceActions>[number] | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const detail = useReadQuery('participation:' + selected, useCallback(signal => selected ? activityApi.participation(selected, signal) : Promise.resolve(null), [selected]))
  const current: Participation | null = detail.data && registrationIds.includes(detail.data.registrationId) ? detail.data : null
  const entitlement=useReadQuery(`participation-fare:${current?.registrationId??''}:${current?.status??''}`,useCallback(signal=>current?activityApi.registrationEntitlement(current.registrationId,signal):Promise.resolve(null),[current]))
  const rows = list.data?.filter(item => registrationIds.includes(item.registrationId))
  const attendedCount = rows?.filter(item => ['CHECKED_IN', 'IN_PROGRESS', 'COMPLETED'].includes(item.status)).length ?? 0
  const pendingCount = rows?.filter(item => item.status === 'REGISTERED').length ?? 0
  const noShowCount = rows?.filter(item => item.status === 'NO_SHOW').length ?? 0
  async function confirm() {
    if (readOnlyAttendance || !action || !current || !access.canDo('ACTIVITY_ATTENDANCE') || !attendanceActions(current, context).includes(action) || lock.current) return
    lock.current = true; setBusy(true); setError('')
    try { await activityApi.attendance(current.id, action); setAction(null); detail.retry(); list.retry() }
    catch (value) { setError(value instanceof Error ? value.message : 'Chưa cập nhật điểm danh.') }
    finally { lock.current = false; setBusy(false) }
  }
  return <Panel title={readOnlyAttendance ? 'Tiến độ tham gia (Giám sát)' : 'Tham gia & điểm danh'}>
    {rows && (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
        <Badge label={`Đã tham gia: ${attendedCount}`} tone="success" />
        <Badge label={`Chưa điểm danh: ${pendingCount}`} tone="warning" />
        {noShowCount > 0 && <Badge label={`Vắng mặt: ${noShowCount}`} tone="error" />}
      </div>
    )}
    <ActivityState {...list} /><ActivityState {...entitlement}/><OperationalCruisePackageEntitlement entitlement={entitlement.data}/>
    {rows && (!rows.length ? <Empty title="Chưa có lượt tham gia được xác nhận" /> : <DataTable label="Lượt tham gia" headers={readOnlyAttendance ? ['Hành khách', 'Trạng thái tham gia', 'Điểm danh vào', 'Ghi nhận ra'] : ['Hành khách', 'Trạng thái tham gia', 'Điểm danh vào', 'Ghi nhận ra', 'Thao tác']}>
      {rows.map(item=><tr key={item.id}><th scope="row">{registrations.find(row=>row.id===item.registrationId)?.passengerName||'Chưa có tên hành khách'}</th><td><Badge label={participationLabels[item.status]??'Trạng thái chưa được hỗ trợ'} tone={item.status==='COMPLETED'||item.status==='CHECKED_IN'?'success':item.status==='NO_SHOW'?'error':'neutral'}/></td><td>{activityTime(item.checkInTime)}</td><td>{activityTime(item.checkOutTime)}</td>{!readOnlyAttendance && <td><Button tone="text" autoWidth onClick={()=>setSelected(item.id)}>Xem lượt tham gia</Button></td>}</tr>)}
    </DataTable>)}
    {!readOnlyAttendance && selected && <ActivityState {...detail} />}
    {!readOnlyAttendance && current && <><p>{participationLabels[current.status] ?? 'Trạng thái chưa được hỗ trợ'} · {activityTime(current.checkInTime)} → {activityTime(current.checkOutTime)}</p>{attendanceActions(current, context, now).map(value => (access.canDo('ACTIVITY_ATTENDANCE') ? <Button key={value} disabled={!access.canDo('ACTIVITY_ATTENDANCE') || busy} onClick={() => { setAction(value); setError('') }}>{labels[value]}</Button> : null))}<p>Ghi nhận ra chuyển sang đang tham gia; cần hoàn thành riêng để chốt lượt. Vắng mặt chỉ ghi nhận sau giờ kết thúc.</p></>}
    {!readOnlyAttendance && action && access.canDo('ACTIVITY_ATTENDANCE') && <Modal title={labels[action]} busy={busy} protectChanges={false} onClose={() => setAction(null)} footer={<>
      <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={() => setAction(null)}>Hủy</Button>
      <Button busy={busy} onClick={() => void confirm()}>{labels[action]}</Button>
    </>}><p>Xác nhận thực hiện thao tác <strong>{labels[action].toLocaleLowerCase('vi')}</strong> cho lượt tham gia này?</p>{error && <Notice title="Chưa thực hiện được" tone="error">{error}</Notice>}</Modal>}</Panel>
}
