import { useCallback, useId, useState } from 'react'
import { Button, Empty, Field, Modal, Notice, Panel } from '@/shared/ui'
import { useReadQuery } from '@/shared/api'
import { realBookingApi, type AvailableCabin, type BookingPersonDraft } from '../api/real-booking-api'
import { isPricedRoom, roomCapacity, roomLimit } from '../model/cabin-only-booking'
import { blankBookingPerson, useLiveBooking } from '../model/live-booking-context'
import { bookingMoney, cabinTypeName } from '../model/booking-presentation'
import { BookingReadState } from './RealBookingUI'
import { BookingShipModel, type BookingModelRenderer } from './BookingShipModel'
import live from './LiveBooking.module.css'
import styles from './CabinOnlyBooking.module.css'

function cabinRoomLabel(cabin: AvailableCabin) {
  return [`Phòng ${cabin.cabinNumber}`, cabinTypeName(cabin.cabinType), cabin.deckName || (cabin.deckNumber != null ? `Boong ${cabin.deckNumber}` : '')].filter(Boolean).join(' · ')
}

const hasDetails = (person: BookingPersonDraft) => Boolean(person.fullName || person.dateOfBirth || person.nationality
  || person.documentType || person.documentNumber || person.email || person.phoneNumber)

export function CabinOnlyRoomSelection({ cabins, shipId, renderModel, onChange }: {
  cabins: AvailableCabin[]
  shipId: string
  renderModel?: BookingModelRenderer | null
  onChange: () => void
}) {
  const id = useId()
  const { draft, setDraft, errors, setErrors } = useLiveBooking()
  const grouped = new Map<string, number[]>()
  draft.passengers.forEach((person, index) => grouped.set(person.cabinId, [...(grouped.get(person.cabinId) ?? []), index]))
  const pending = grouped.get('') ?? []
  const roomIds = [...grouped.keys()].filter(Boolean)
  const available = cabins.filter(isPricedRoom)
  const [requestedModelRoom, setModelRoom] = useState('')
  const [removal, setRemoval] = useState<{ indexes: number[]; room: boolean } | null>(null)
  const modelRoom = roomIds.includes(requestedModelRoom) ? requestedModelRoom : roomIds[0] ?? ''
  const [creatingRoom, setCreatingRoom] = useState(false)
  const [modelOpen, setModelOpen] = useState(false)
  const cruiseId = draft.cruiseId
  const modelInventory = useReadQuery('booking-v3-model-inventory:' + cruiseId + ':' + modelOpen,
    useCallback(signal => modelOpen ? realBookingApi.cabins(cruiseId, signal, undefined, 'model') : Promise.resolve(null), [cruiseId, modelOpen]))
  const modelRoomIds = new Set(modelInventory.stale ? [] : modelInventory.data?.filter(isPricedRoom).map(cabin => cabin.cabinId))

  function update(passengers: BookingPersonDraft[]) {
    onChange()
    setDraft(current => ({ ...current, passengers: passengers.length ? passengers : [blankBookingPerson()] }))
    setErrors({})
  }

  function remove(indexes: number[], room: boolean) {
    if (indexes.some(index => hasDetails(draft.passengers[index]))) setRemoval({ indexes, room })
    else update(draft.passengers.filter((_, index) => !indexes.includes(index)))
  }

  function changeRoom(source: string, target: string) {
    const cabin = available.find(item => item.cabinId === target)
    if (!cabin || grouped.has(target)) return
    if (!source) {
      if (roomIds.length >= roomLimit) return
      const next = pending[0]
      update(next == null ? [...draft.passengers, { ...blankBookingPerson(), cabinId: target }]
        : draft.passengers.map((person, index) => index === next ? { ...person, cabinId: target } : person))
      setCreatingRoom(false)
    } else {
      if ((grouped.get(source)?.length ?? 0) > roomCapacity(cabin)) return
      update(draft.passengers.map(person => person.cabinId === source ? { ...person, cabinId: target } : person))
    }
    setModelRoom(target)
  }

  function assignPending(index: number, cabinId: string) {
    const cabin = available.find(item => item.cabinId === cabinId)
    if (!cabin || !grouped.has(cabinId) || grouped.get(cabinId)!.length >= roomCapacity(cabin)) return
    update(draft.passengers.map((person, i) => i === index ? { ...person, cabinId } : person))
  }

  const modelGuestCount = !creatingRoom && modelRoom ? grouped.get(modelRoom)?.length ?? 1 : 1
  const newRooms = available.filter(cabin => !grouped.has(cabin.cabinId))
  const modelCandidates = newRooms.filter(cabin => modelRoomIds.has(cabin.cabinId) && roomCapacity(cabin) >= modelGuestCount)
  return <Panel title="Phòng và nhóm khách">
    <div className={styles.groups}>
      <p className={live.helper}>Mỗi nhóm đặt nguyên phòng cho cả chuyến, kể cả khi chỉ có một khách.</p>
      {!available.length && <Empty title="Chưa có phòng trống nguyên phòng với giá đã duyệt" />}
      {pending.length > 0 && roomIds.length > 0 && <Notice title="Khách chưa có phòng" tone="warning">
        <div className={styles.roomFields}>
          {pending.map(index => <Field key={index} htmlFor={`${id}-pending-${index}`} label={draft.passengers[index].fullName || `Hành khách ${index + 1}`}>
            <select id={`${id}-pending-${index}`} value="" onChange={event => assignPending(index, event.target.value)}>
              <option value="">Chọn phòng đã thêm</option>
              {available.filter(cabin => grouped.has(cabin.cabinId) && grouped.get(cabin.cabinId)!.length < roomCapacity(cabin))
                .map(cabin => <option key={cabin.cabinId} value={cabin.cabinId}>{cabinRoomLabel(cabin)}</option>)}
            </select>
            {draft.passengers.length > 1 && <Button tone="danger" size="compact" autoWidth onClick={() => remove([index], false)}>Bỏ khách {index + 1}</Button>}
          </Field>)}
        </div>
      </Notice>}
      <ul className={styles.roomList} aria-label="Phòng đã chọn">
        {roomIds.map(cabinId => {
          const indexes = grouped.get(cabinId)!
          const firstIndex = indexes[0]
          const cabin = cabins.find(item => item.cabinId === cabinId)
          const priced = cabin && isPricedRoom(cabin)
          const error = indexes.map(index => errors[`person-${index}-cabinId`]).find(Boolean)
            ?? (!priced ? 'Phòng đã chọn không còn khả dụng. Chọn phòng thay thế cho cả nhóm.' : undefined)
          const selectId = `${id}-room-${firstIndex}`
          return <li key={cabinId}>
            <div className={styles.roomHeader}>
              <h3>{cabin ? cabinRoomLabel(cabin) : `Phòng của hành khách ${firstIndex + 1}`}</h3>
              {priced && <strong className={styles.amount}>{bookingMoney(cabin.approvedRoomPriceVnd!, 'VND')} / phòng cả chuyến</strong>}
            </div>
            {cabin && <p className={live.helper}>Sức chứa {cabin.capacity} khách · Đặt tối đa {roomCapacity(cabin)} khách/phòng{cabin.isAccessible ? ' · Hỗ trợ tiếp cận' : ''}</p>}
            <p>{indexes.map(index => draft.passengers[index].fullName || `Hành khách ${index + 1}`).join(', ')}</p>
            <div className={styles.roomFields}>
              <Field htmlFor={selectId} label="Đổi phòng cho nhóm" error={error}>
                <select id={selectId} value={cabinId} aria-invalid={Boolean(error)} aria-describedby={error ? selectId + '-hint' : undefined}
                  onChange={event => changeRoom(cabinId, event.target.value)}>
                  <option value={cabinId}>{cabin ? `Phòng ${cabin.cabinNumber} đang chọn` : 'Phòng cũ cần kiểm tra'}</option>
                  {newRooms.filter(item => roomCapacity(item) >= indexes.length).map(item =>
                    <option key={item.cabinId} value={item.cabinId}>{cabinRoomLabel(item)} · {bookingMoney(item.approvedRoomPriceVnd!, 'VND')} / phòng cả chuyến</option>)}
                </select>
              </Field>
              <Field htmlFor={selectId + '-count'} label="Số khách trong phòng">
                <select id={selectId + '-count'} value={indexes.length} disabled={!priced}
                  onChange={event => {
                    if (Number(event.target.value) > indexes.length) update([...draft.passengers, { ...blankBookingPerson(), cabinId }])
                    else remove(indexes.slice(1), false)
                  }}>
                  <option value={1}>1 khách</option>
                  {(indexes.length > 1 || (cabin && roomCapacity(cabin) === 2)) && <option value={2}>2 khách</option>}
                </select>
              </Field>
              <Button tone="danger" size="compact" autoWidth onClick={() => remove(indexes, true)}>Bỏ phòng</Button>
            </div>
          </li>
        })}
      </ul>
      {(creatingRoom || !roomIds.length) && <Field htmlFor={id + '-new'} label={roomIds.length ? 'Chọn phòng bổ sung' : 'Chọn phòng đầu tiên'}
        error={!roomIds.length ? errors['person-0-cabinId'] : undefined}>
        <select id={id + '-new'} value="" disabled={!newRooms.length || roomIds.length >= roomLimit}
          aria-invalid={!roomIds.length && Boolean(errors['person-0-cabinId'])}
          aria-describedby={!roomIds.length && errors['person-0-cabinId'] ? id + '-new-hint' : undefined}
          onChange={event => changeRoom('', event.target.value)}>
          <option value="">Chọn phòng còn trống</option>
          {newRooms.map(item => <option key={item.cabinId} value={item.cabinId}>
            {cabinRoomLabel(item)} · {roomCapacity(item)} khách tối đa · {bookingMoney(item.approvedRoomPriceVnd!, 'VND')} / phòng cả chuyến
          </option>)}
        </select>
      </Field>}
      {!creatingRoom && roomIds.length > 0 && roomIds.length < roomLimit && newRooms.length > 0
        && <div><Button tone="secondary" onClick={() => setCreatingRoom(true)}>Thêm phòng</Button></div>}
      {renderModel && available.length > 0 && <details onToggle={event => setModelOpen(event.currentTarget.open)}><summary>Xem vị trí phòng trên mô hình tàu</summary>
        <Field htmlFor={id + '-model'} label="Nhóm đang chọn phòng trên mô hình">
          <select id={id + '-model'} value={creatingRoom ? '' : modelRoom} onChange={event => {
            setModelRoom(event.target.value)
            setCreatingRoom(!event.target.value)
          }}>
            {(roomIds.length < roomLimit || !roomIds.length) && <option value="">Thêm phòng</option>}
            {roomIds.map((cabinId, index) => <option key={cabinId} value={cabinId}>
              {cabins.find(cabin => cabin.cabinId === cabinId)?.cabinNumber ?? `Phòng của nhóm ${index + 1}`} · {grouped.get(cabinId)?.length} khách
            </option>)}
          </select>
        </Field>
        {modelOpen && <BookingReadState {...modelInventory} publicResource="phòng trên mô hình tàu" />}
        {modelOpen && !modelInventory.stale && modelInventory.data && <>
          <Field htmlFor={id + '-model-cabin'} label="Phòng có thể chọn cho nhóm" hint="Chọn nguyên phòng từ danh sách đã đối chiếu. Mô hình hỗ trợ xem vị trí.">
            <select id={id + '-model-cabin'} value="" disabled={!modelCandidates.length}
              aria-describedby={id + '-model-cabin-hint'}
              onChange={event => changeRoom(creatingRoom ? '' : modelRoom, event.target.value)}>
              <option value="">Chọn phòng trống trên tàu</option>
              {modelCandidates.map(cabin => <option key={cabin.cabinId} value={cabin.cabinId}>
                {cabinRoomLabel(cabin)} · {bookingMoney(cabin.approvedRoomPriceVnd!, 'VND')} / phòng cả chuyến
              </option>)}
            </select>
          </Field>
          <BookingShipModel shipId={shipId} cabins={cabins} render={renderModel} roomSelection={{
            cabinId: creatingRoom ? '' : modelRoom,
            eligibleIds: modelCandidates.map(cabin => cabin.cabinId),
          }} />
        </>}
      </details>}
    </div>
    {removal && <Modal title={removal.room ? 'Bỏ phòng đã chọn?' : 'Bỏ hành khách?'} onClose={() => setRemoval(null)} footer={<>
      <Button tone="secondary" onClick={() => setRemoval(null)}>Giữ thông tin</Button>
      <Button tone="danger" onClick={() => {
        update(draft.passengers.filter((_, index) => !removal.indexes.includes(index)))
        setRemoval(null)
      }}>{removal.room ? 'Bỏ phòng và thông tin khách' : 'Bỏ thông tin khách'}</Button>
    </>}>
      <p>{removal.room
        ? 'Thông tin đã nhập cho khách trong phòng này sẽ bị xóa khỏi bản soạn. Bạn có thể đổi phòng để giữ nguyên thông tin của cả nhóm.'
        : 'Thông tin đã nhập cho hành khách này sẽ bị xóa khỏi bản soạn.'}</p>
    </Modal>}
  </Panel>
}
