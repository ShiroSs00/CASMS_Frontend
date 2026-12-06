import { useCallback, useId, useRef, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { Button, Empty, Field, Modal, Notice, RecordFacts } from '@/shared/ui'
import { useDeadlinePassed } from '@/shared/lib/use-deadline'
import { realBookingApi, type BookingDetail } from '../api/real-booking-api'
import { bookingRoomEvidence, isEmptyRoom, type BookedRoom } from '../model/cabin-only-booking'
import { bookingMutationFailure } from '../model/booking-mutation'
import { cabinTypeName } from '../model/booking-presentation'
import { BookingReadState } from './RealBookingUI'
import styles from './CabinOnlyBooking.module.css'

type MoveIntent = { booking: BookingDetail; group: BookedRoom; targetId: string }
type MoveOutcome = 'moved' | 'moved-with-other-changes' | 'unchanged' | 'changed' | 'unverified'

function commercialTermsEvidence(booking: BookingDetail) {
  return JSON.stringify([
    booking.currency, booking.agreedFareAmount, booking.requiredDepositAmount, booking.paymentPlan,
    booking.finalPaymentDueAt,
    [...booking.installments]
      .sort((a, b) => a.sequenceNo - b.sequenceNo)
      .map(item => [item.sequenceNo, item.requiredAmount, item.currency, item.dueAt, item.installmentType]),
  ])
}

function concurrentLifecycleEvidence(booking: BookingDetail) {
  return JSON.stringify([
    booking.bookingStatus, booking.holdExpiresAt, booking.contractStatus, booking.contractReference, booking.contractAcceptedAt,
    booking.contractDocumentReference, booking.totalPaidAmount, booking.grossCollectedAmount, booking.completedRefundAmount,
    booking.collectibleOutstanding, booking.outstandingBalance,
    [...booking.installments]
      .sort((a, b) => a.sequenceNo - b.sequenceNo)
      .map(item => [item.sequenceNo, item.status, item.paidAmount, item.outstandingAmount, item.paid]),
  ])
}

function moveOutcome(latest: BookingDetail, intent: MoveIntent): MoveOutcome {
  const before = intent.booking
  if (latest.bookingId !== before.bookingId || latest.cruiseId !== before.cruiseId) return 'unverified'
  const roomEvidence = bookingRoomEvidence(latest)
  if (roomEvidence.mode !== 'cabin-only') return 'unverified'
  const group = roomEvidence.groups.find(room => room.groupKey === intent.group.groupKey)
  if (!group || group.cabinType !== intent.group.cabinType
    || group.members.length !== intent.group.members.length
    || !intent.group.members.every(member => group.members.some(person => person.bookingPassengerId === member.bookingPassengerId))) return 'changed'
  const activeGroup = new Set(intent.group.members.map(member => member.bookingPassengerId))
  const after = new Map(latest.passengers.map(person => [person.bookingPassengerId, person]))
  if (before.passengers.length !== latest.passengers.length
    || commercialTermsEvidence(before) !== commercialTermsEvidence(latest)
    || before.passengers.some(person => {
      if (activeGroup.has(person.bookingPassengerId)) return false
      const current = after.get(person.bookingPassengerId)
      return !current || current.participationStatus !== person.participationStatus
        || current.cabinId !== person.cabinId || current.cabinGroupKey !== person.cabinGroupKey
    })) return 'changed'
  if (group.cabinId !== intent.targetId) return group.cabinId === intent.group.cabinId ? 'unchanged' : 'changed'
  return concurrentLifecycleEvidence(before) === concurrentLifecycleEvidence(latest)
    ? 'moved'
    : 'moved-with-other-changes'
}

const recoveryCopy = {
  unchanged: 'Hồ sơ vẫn ghi nhận phòng cũ. Chưa thể kết luận yêu cầu đã dừng xử lý; hãy kiểm tra lại kết quả trước khi gửi thêm.',
  changed: 'Hồ sơ có thay đổi khác với yêu cầu đã gửi. Hãy đối chiếu hồ sơ trước khi thực hiện thêm thao tác.',
  unverified: 'Chưa đọc được đầy đủ nhóm khách và kết quả đổi phòng. Hãy tải lại kết quả đã gửi.',
}

export function CabinGroupRelocation({ booking, groups, disabled, onUncertain, onRead, onChanged }: {
  booking: BookingDetail; groups: BookedRoom[]; disabled: boolean
  onUncertain: (value: boolean) => void
  onRead: (latest: BookingDetail) => void
  onChanged: (message: string) => void
}) {
  const id = useId()
  const lock = useRef(false)
  const [open, setOpen] = useState(false)
  const [groupKey, setGroup] = useState('')
  const [targetId, setTarget] = useState('')
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState<MoveIntent | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const group = pending?.group ?? groups.find(room => room.groupKey === groupKey)
  const sourceId = group?.cabinId
  const cabinType = group?.cabinType
  const minCapacity = group?.members.length
  const cruiseId = booking.cruiseId
  const holdExpired = useDeadlinePassed(booking.holdExpiresAt, booking.bookingStatus === 'Draft')
  const departed = useDeadlinePassed(booking.departureDatetime)
  const available = useReadQuery(`booking-group-relocation:${cruiseId}:${booking.bookingId}:${groupKey}:${sourceId}:${cabinType}:${minCapacity}:${open}`,
    useCallback(signal => open && cabinType && minCapacity
      ? realBookingApi.cabins(cruiseId, signal, { cabinType, minCapacity }) : Promise.resolve(null),
    [open, cruiseId, cabinType, minCapacity]))
  const candidates = available.data?.filter(cabin => group && cabin.cabinId !== group.cabinId
    && cabin.cabinType === group.cabinType && cabin.capacity >= group.members.length && isEmptyRoom(cabin))
  const blockedReason = holdExpired ? 'Đặt chỗ nháp đã hết hạn giữ phòng.'
    : departed ? 'Đã đến giờ khởi hành.'
    : !booking.departureDatetime ? 'Hồ sơ chưa cung cấp giờ khởi hành.'
    : booking.bookingStatus === 'Draft' && !booking.holdExpiresAt ? 'Hồ sơ chưa cung cấp hạn giữ phòng.'
    : disabled ? 'Cần hoàn tất việc cập nhật hoặc đối chiếu hồ sơ trước khi đổi phòng.' : null
  const canMove = blockedReason === null
  const candidateReady = !available.loading && !available.refreshing && !available.stale && !available.error
    && candidates?.some(cabin => cabin.cabinId === targetId)

  async function readResult(intent: MoveIntent) {
    const latest = await realBookingApi.get(intent.booking.bookingId)
    const outcome = moveOutcome(latest, intent)
    onRead(latest)
    if (outcome !== 'moved' && outcome !== 'moved-with-other-changes') {
      setError(recoveryCopy[outcome])
      return
    }
    setPending(null)
    onUncertain(false)
    setOpen(false)
    available.retry()
    onChanged(outcome === 'moved-with-other-changes'
      ? 'Đã xác minh đổi phòng cho cả nhóm. Hồ sơ có cập nhật khác, hãy đối chiếu thông tin hiện tại.'
      : 'Đã đổi phòng cho cả nhóm')
  }

  async function recover() {
    if (!pending || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await readResult(pending)
    } catch {
      setError(recoveryCopy.unverified)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function submit() {
    if (lock.current || pending || !canMove || !group || !candidateReady
      || Date.parse(booking.departureDatetime ?? '') <= Date.now()
      || (booking.bookingStatus === 'Draft' && Date.parse(booking.holdExpiresAt ?? '') <= Date.now())) return
    lock.current = true
    setBusy(true)
    setError('')
    const intent = { booking, group, targetId }
    try {
      try {
        await realBookingApi.changeCabin(group.members[0].bookingPassengerId, targetId, reason, true)
      } catch (value) {
        const failure = bookingMutationFailure(value)
        if (!failure.uncertain) {
          setError(failure.message)
          setTarget('')
          available.retry()
          return
        }
      }
      setPending(intent)
      onUncertain(true)
      await readResult(intent)
    } catch {
      setError(recoveryCopy.unverified)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <>
    {blockedReason && !pending && <p id={id + '-blocked'}>{blockedReason}</p>}
    <Button tone="secondary" aria-describedby={blockedReason && !pending ? id + '-blocked' : undefined} disabled={!pending && !canMove} onClick={() => {
      if (!pending) {
        setGroup(groups.length === 1 ? groups[0].groupKey : '')
        setTarget('')
        setReason('')
        setError('')
      }
      setOpen(true)
    }}>{pending ? 'Kiểm tra kết quả đổi phòng' : 'Đổi phòng cho cả nhóm'}</Button>
    {open && <Modal title="Đổi phòng cho cả nhóm" busy={busy} onClose={() => setOpen(false)} footer={<>
      <Button tone="secondary" onClick={() => setOpen(false)} disabled={busy}>Quay lại</Button>
      {pending ? <Button busy={busy} onClick={() => void recover()}>Kiểm tra kết quả</Button> :
        <Button busy={busy} disabled={!canMove || !candidateReady}
          onClick={() => void submit()}>Xác nhận đổi phòng</Button>}
    </>}>
      <div className={styles.groups}>
        <Field htmlFor={id + '-group'} label="Nhóm khách cần đổi phòng">
          <select id={id + '-group'} value={groupKey} disabled={busy || Boolean(pending)} onChange={event => { setGroup(event.target.value); setTarget('') }}>
            <option value="">Chọn nhóm khách</option>
            {groups.map(room => <option key={room.groupKey} value={room.groupKey}>
              Phòng {room.members[0].cabinNumber ?? cabinTypeName(room.cabinType)} · {room.members.length} khách
            </option>)}
          </select>
        </Field>
        {group && <>
          <RecordFacts entries={[
            ['Phòng hiện tại', group.members[0].cabinNumber ?? 'Chưa cung cấp'],
            ['Hạng phòng đã mua', cabinTypeName(group.cabinType)],
            ['Cùng chuyển phòng', group.members.map(person => person.fullName).join(', ')],
          ]} />
          {!pending && <><BookingReadState {...available} publicResource="phòng trống cùng hạng" />
            {available.refreshing && <p role="status">Đang cập nhật phòng trống cùng hạng…</p>}
            {candidates?.length === 0 && !available.stale && <Empty title="Chưa có phòng khác trống nguyên phòng và cùng hạng" />}</>}
          <Field htmlFor={id + '-room'} label="Phòng mới cùng hạng">
            <select id={id + '-room'} value={targetId} disabled={busy || Boolean(pending) || available.stale || !candidates?.length}
              onChange={event => setTarget(event.target.value)}>
              <option value="">Chọn phòng mới</option>
              {candidates?.map(cabin => <option key={cabin.cabinId} value={cabin.cabinId}>
                {cabin.cabinNumber} · {cabin.deckName ?? (cabin.deckNumber != null ? `Boong ${cabin.deckNumber}` : 'Chưa có thông tin boong')} · Sức chứa {cabin.capacity} khách
              </option>)}
            </select>
          </Field>
        </>}
        <Field htmlFor={id + '-reason'} label="Lý do đổi phòng">
          <textarea id={id + '-reason'} value={reason} disabled={busy || Boolean(pending)} onChange={event => setReason(event.target.value)} />
        </Field>
        <p>Đổi phòng giữ nguyên giá đã chốt và lịch thanh toán.</p>
        {error && <Notice title={pending ? 'Cần đối chiếu kết quả đổi phòng' : 'Chưa đổi được phòng'} tone={pending ? 'warning' : 'error'}>{error}</Notice>}
      </div>
    </Modal>}
  </>
}
