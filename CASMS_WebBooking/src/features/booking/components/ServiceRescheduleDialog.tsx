import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { Button, Field, Loading, Modal, Notice } from '@/shared/ui'
import { customerExtrasApi, type CustomerServiceRequest } from '../api/customer-extras-api'
import { bookingWhen } from '../model/real-booking-view'
import { serviceRequestErrorCopy } from '../model/passenger-service-requests'
import styles from './LiveBooking.module.css'

export function ServiceRescheduleDialog({ request, passengerId, onClose, onSaved }: {
  request: CustomerServiceRequest; passengerId: string; onClose: () => void; onSaved: () => void
}) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer) }, [])
  const data = useReadQuery(`reschedule:${passengerId}:${request.id}`, useCallback(async signal => {
    const [current, catalogue] = await Promise.all([customerExtrasApi.request(request.id, signal), customerExtrasApi.passengerCatalogue(passengerId, signal)])
    return { current, service: catalogue.services.find(row => row.serviceId === current.serviceId) }
  }, [passengerId, request.id]))
  const [slotId, setSlotId] = useState(''), [quantity, setQuantity] = useState(String(request.quantity))
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [unknown, setUnknown] = useState(false)
  const pending = useRef<{ signature: string; body: { expectedScheduleId: string; scheduleId: string; quantity: number; idempotencyKey: string } } | null>(null)
  const lock = useRef(false)
  const current = data.data?.current
  const canChange = current?.status === 'REQUESTED' && Boolean(current.scheduleId) && current.assignedUserId == null
  const slots = data.data?.service?.schedules ?? []
  const selected = slots.find(row => row.scheduleId === slotId)
  const maximum = selected ? selected.remainingCapacity + (selected.scheduleId === current?.scheduleId ? current.quantity : 0) : 0
  const valid = Boolean(selected) && Number.isSafeInteger(Number(quantity)) && Number(quantity) > 0 && Number(quantity) <= maximum
  async function save(retry = false) {
    if (lock.current || (!retry && (!canChange || (data.loading || Boolean(data.error)) || !valid || !current?.scheduleId))) return
    let body = pending.current?.body
    if (!retry) {
      const payload = { expectedScheduleId: current!.scheduleId!, scheduleId: slotId, quantity: Number(quantity) }
      const signature = JSON.stringify(payload)
      if (pending.current?.signature !== signature) pending.current = { signature, body: { ...payload, idempotencyKey: crypto.randomUUID() } }
      body = pending.current!.body
    }
    if (!body) return
    lock.current = true; setBusy(true); setError('')
    try { await customerExtrasApi.rescheduleRequest(request.id, body); onSaved() }
    catch (cause) {
      const uncertain = !(cause instanceof ApiError) || cause.status === 0 || cause.status >= 500
      setUnknown(uncertain)
      setError(uncertain ? 'Chưa biết thay đổi đã được ghi nhận chưa. Kiểm tra kết quả trước khi chọn giờ khác.' : serviceRequestErrorCopy(cause))
      if (!uncertain) { pending.current = null; data.retry() }
    } finally { lock.current = false; setBusy(false) }
  }
  return <Modal title="Đổi giờ sử dụng dịch vụ" busy={busy} onClose={onClose} footer={<>
    <Button tone="secondary" disabled={busy} onClick={onClose}>Quay lại</Button>
    <Button disabled={busy || (!unknown && ((data.loading || Boolean(data.error)) || !canChange || !valid))} onClick={() => void save(unknown)}>{unknown ? 'Kiểm tra kết quả đổi giờ' : 'Xác nhận đổi giờ'}</Button>
  </>}>
    <div className={styles.stack}>
      <p>Chọn giờ mới cho yêu cầu đang chờ. Nếu giờ mới hết chỗ, giờ đã đặt của bạn được giữ nguyên.</p>
      {data.loading && <Loading label="Đang tải giờ có thể chọn…"/>}
      {data.error && <Notice tone="error" title="Chưa tải được giờ phục vụ"><Button tone="secondary" onClick={data.retry}>Tải lại giờ phục vụ</Button></Notice>}
      {current?.scheduledStart && <p>Giờ hiện tại: <strong>{bookingWhen(current.scheduledStart)}{current.scheduledEnd ? ` → ${bookingWhen(current.scheduledEnd)}` : ''}</strong></p>}
      {current && !canChange && <Notice title="Yêu cầu không còn ở bước đổi giờ">Chỉ đổi được yêu cầu đang chờ và chưa được phân công phục vụ. Liên hệ bộ phận dịch vụ nếu cần hỗ trợ.</Notice>}
      <Field htmlFor="reschedule-slot" label="Giờ muốn sử dụng *"><select id="reschedule-slot" value={slotId} disabled={busy || unknown || (data.loading || Boolean(data.error)) || !canChange} onChange={event => { setSlotId(event.target.value); setError('') }}>
        <option value="">Chọn giờ mới</option>{slots.map(row => <option key={row.scheduleId} value={row.scheduleId} disabled={Date.parse(row.startsAt) <= now || (row.remainingCapacity <= 0 && row.scheduleId !== current?.scheduleId)}>{bookingWhen(row.startsAt)} → {bookingWhen(row.endsAt)} · {row.location ?? 'Địa điểm theo dịch vụ'} · {row.scheduleId === current?.scheduleId ? 'Giờ đang đặt' : `Còn ${row.remainingCapacity} chỗ`}</option>)}
      </select></Field>
      {data.data && !slots.length && <p>Chưa có giờ khác đang nhận đặt. Giờ đã đặt của bạn vẫn được giữ.</p>}
      <Field htmlFor="reschedule-quantity" label="Số chỗ *" error={selected && !valid ? `Chọn từ 1 đến ${maximum} chỗ cho giờ này.` : undefined}><input id="reschedule-quantity" type="number" min={1} step={1} value={quantity} disabled={busy || unknown || !canChange} onChange={event => setQuantity(event.target.value)}/></Field>
      {error && <Notice title={unknown ? 'Cần kiểm tra kết quả' : 'Chưa đổi được giờ'} tone="error">{error}</Notice>}
    </div>
  </Modal>
}
