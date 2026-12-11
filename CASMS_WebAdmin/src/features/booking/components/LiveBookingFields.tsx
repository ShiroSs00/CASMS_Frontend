import { Button, Field, Panel } from '@/shared/ui'
import { approvedRoomPriceAmount, type AvailableCabin, type BookingPersonDraft } from '../api/real-booking-api'
import { eligibleCabins } from '../model/booking-cabin-selection'
import { blankBookingPerson, useLiveBooking } from '../model/live-booking-context'
import { bookingMoney, cabinTypeName } from '../model/booking-presentation'
import styles from './LiveBooking.module.css'
import { CustomerPackageDetails } from './CustomerPackageDetails'

export type BookingPackageOption = { id: string; name: string; price: number; currency: string }
export function CabinPassengerFields({ cabins, packages, saleCurrency, publicJourney = false, cabinOnly = false }: { cabins: AvailableCabin[] | null; packages: BookingPackageOption[] | null; saleCurrency?: string; publicJourney?: boolean; cabinOnly?: boolean }) {
  const { draft, setDraft, errors, setErrors } = useLiveBooking()
  const currency = saleCurrency ?? draft.currency
  function update(index: number, key: 'cabinId' | 'tourPackageId', value: string) {
    setDraft(current => ({ ...current, passengers: current.passengers.map((person, i) => i === index ? { ...person, [key]: value } : person) }))
    setErrors(current => { const next = { ...current }; delete next[`person-${index}-${key}`]; return next })
  }
  return <div className={styles.stack}>
    {cabinOnly && <p className={styles.helper}><strong>Phòng độc lập</strong> · Mỗi phòng tính giá cả phòng cho toàn chuyến (tối đa 2 khách/phòng, chọn phòng còn trống nguyên phòng).</p>}
    {draft.passengers.map((person, index) => {
      const eligibleIds = cabinOnly && cabins
        ? new Set(eligibleCabins(cabins, draft.passengers, index, null, { cabinOnly: true }).map(item => item.cabinId))
        : null
      return <Panel className={styles.passengerCard} key={index} title={`Hành khách ${index + 1}${person.fullName ? ' · ' + person.fullName : ''}`}>
      <Field htmlFor={`person-${index}-cabinId`} label={`Phòng cho hành khách ${index + 1} *`} hint={cabinOnly ? 'Chọn phòng còn trống nguyên phòng (tối đa 2 khách ở chung một phòng).' : publicJourney ? 'Chọn cùng một phòng cho các hành khách ở chung, trong số chỗ còn lại.' : undefined} error={errors[`person-${index}-cabinId`]}>
        <select id={`person-${index}-cabinId`} value={person.cabinId} aria-invalid={Boolean(errors[`person-${index}-cabinId`])} aria-describedby={cabinOnly || publicJourney || errors[`person-${index}-cabinId`] ? `person-${index}-cabinId-hint` : undefined} onChange={event => update(index, 'cabinId', event.target.value)}>
          <option value="">Chọn phòng trống</option>
          {person.cabinId && !cabins?.some(item => item.cabinId === person.cabinId) && <option value={person.cabinId}>Phòng đã chọn cần kiểm tra lại</option>}
          {cabins?.map(cabin => {
            const others = draft.passengers.filter((other, i) => i !== index && other.cabinId === cabin.cabinId).length
            const roomPrice = approvedRoomPriceAmount(cabin)
            const disabledOption = cabinOnly
              ? (!eligibleIds!.has(cabin.cabinId) && person.cabinId !== cabin.cabinId)
              : (cabin.remainingCapacity <= others && person.cabinId !== cabin.cabinId)
            const priceText = cabinOnly
              ? (roomPrice != null ? ` · Giá cả phòng cho toàn chuyến: ${bookingMoney(roomPrice, 'VND')}` : ' · Giá phòng chưa được xác nhận')
              : ''
            const availabilityText = cabinOnly
              ? (cabin.remainingCapacity !== cabin.capacity ? ' · Phòng không còn khả dụng' : ` · Sức chứa tối đa ${cabin.capacity} khách`)
              : ` · Còn ${Math.max(0, cabin.remainingCapacity - others)} chỗ`
            return <option key={cabin.cabinId} value={cabin.cabinId} disabled={disabledOption}>{cabin.deckNumber == null ? 'Chưa có thông tin boong' : `Boong ${cabin.deckNumber}`} · {cabin.cabinNumber} · {cabinTypeName(cabin.cabinType)}{availabilityText}{priceText}{cabin.isAccessible ? ' · Hỗ trợ tiếp cận' : ''}</option>
          })}
        </select>
      </Field>
      {publicJourney && cabins?.filter(cabin => cabin.cabinId === person.cabinId).map(cabin => <p key={cabin.cabinId} className={styles.selection}>Đã chọn <strong>phòng {cabin.cabinNumber}</strong> · {cabinTypeName(cabin.cabinType)} · {cabin.deckName || (cabin.deckNumber == null ? 'Chưa có thông tin boong' : `Boong ${cabin.deckNumber}`)}. Sức chứa tối đa {cabin.capacity} khách; {draft.passengers.filter(other => other.cabinId === cabin.cabinId).length} khách trong nhóm đang chọn phòng này.{cabin.estimatedPrice != null && <><br />Giá tham chiếu ước tính / khách: {new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 20 }).format(cabin.estimatedPrice)} · chưa có đơn vị tiền tệ. Giá vé và tiền tệ áp dụng xem ở kết quả đặt chỗ.</>}</p>)}
      <Field htmlFor={`person-${index}-tourPackageId`} label={`Gói cho hành khách ${index + 1} (tùy chọn)`} hint={publicJourney ? 'Có thể bỏ qua. Giá gói hiển thị riêng, chưa phải tổng giá đặt chỗ.' : undefined} error={errors[`person-${index}-tourPackageId`]}>
        <select id={`person-${index}-tourPackageId`} value={person.tourPackageId} disabled={!packages && !person.tourPackageId} aria-invalid={Boolean(errors[`person-${index}-tourPackageId`])} aria-describedby={publicJourney || errors[`person-${index}-tourPackageId`] ? `person-${index}-tourPackageId-hint` : undefined} onChange={event => update(index, 'tourPackageId', event.target.value)}>
          <option value="">Không chọn gói</option>
          {person.tourPackageId && !packages?.some(item => item.id === person.tourPackageId) && <option value={person.tourPackageId}>Gói đã chọn cần kiểm tra lại</option>}
          {packages?.map(pack => <option key={pack.id} value={pack.id} disabled={pack.currency !== currency}>{pack.name} · {publicJourney ? bookingMoney(pack.price, pack.currency) : `${pack.price} ${pack.currency}`}{pack.currency !== currency ? ` · Khác tiền tệ đặt chỗ (${currency})` : ''}</option>)}
        </select>
      </Field>
      {publicJourney && person.tourPackageId && <CustomerPackageDetails key={person.tourPackageId} id={person.tourPackageId} passenger={index + 1} />}
      {index > 0 && <Button tone="secondary" onClick={() => setDraft(current => ({ ...current, passengers: current.passengers.filter((_, i) => i !== index) }))}>Bỏ hành khách {index + 1}</Button>}
    </Panel>
    })}
    <Button tone="secondary" onClick={() => setDraft(current => ({ ...current, passengers: [...current.passengers, blankBookingPerson()] }))}>Thêm hành khách</Button>
    <p>Đặt chỗ đang dùng {currency}. Chỉ chọn gói cùng tiền tệ; hệ thống không tự quy đổi. Chọn gói không tự động giữ chỗ dịch vụ hoặc hoạt động trong gói. Phòng còn trống sẽ được kiểm tra lại khi gửi đặt chỗ.</p>
  </div>
}

const NATIONALITY_OPTIONS = [
  ['VN', 'Việt Nam (VN)'],
  ['US', 'Hoa Kỳ (US)'],
  ['SG', 'Singapore (SG)'],
  ['JP', 'Nhật Bản (JP)'],
  ['KR', 'Hàn Quốc (KR)'],
  ['CN', 'Trung Quốc (CN)'],
  ['TH', 'Thái Lan (TH)'],
  ['MY', 'Malaysia (MY)'],
  ['ID', 'Indonesia (ID)'],
  ['PH', 'Philippines (PH)'],
  ['AU', 'Úc (AU)'],
  ['GB', 'Vương quốc Anh (GB)'],
  ['FR', 'Pháp (FR)'],
  ['DE', 'Đức (DE)'],
  ['CA', 'Canada (CA)'],
  ['TW', 'Đài Loan (TW)'],
  ['HK', 'Hồng Kông (HK)'],
] as const

export function PassengerDetailsFields({ publicJourney = false, representativeEmailRequired = false, cabinSummary, passengerOrder, onAdd, onRemove }: {
  publicJourney?: boolean; representativeEmailRequired?: boolean; cabinSummary?: (person: BookingPersonDraft) => string
  passengerOrder?: number[]
  onAdd?: () => void; onRemove?: (index: number) => void
}) {
  const { draft, setDraft, errors, setErrors } = useLiveBooking()
  function update(index: number, key: keyof BookingPersonDraft, value: string) {
    setDraft(current => ({ ...current, passengers: current.passengers.map((person, i) => i === index ? { ...person, [key]: value } : person) }))
    setErrors(current => { const next = { ...current }; delete next[`person-${index}-${key}`]; return next })
  }
  const fields = [
    ['fullName', 'Họ tên *', 'text', 100], ['dateOfBirth', 'Ngày sinh (tùy chọn)', 'date', undefined],
    ['email', 'Email', 'email', undefined],
    ['phoneNumber', 'Số điện thoại', 'tel', 16], ['documentNumber', 'Số giấy tờ (tùy chọn)', 'text', 30],
  ] as const
  return <div className={styles.stack}>{(passengerOrder ?? draft.passengers.map((_, index) => index)).map(index => {
    const person = draft.passengers[index]
    return <Panel className={styles.passengerCard} key={index} title={`Hành khách ${index + 1}${index === 0 ? ' · Người đại diện' : ''}`}>
    {index === 0 && <p>{representativeEmailRequired ? 'Nhập email của người đại diện để nhận hướng dẫn hợp đồng.' : 'Nhập email hoặc số điện thoại liên hệ của người đại diện.'}</p>}
    {cabinSummary && <p className={styles.helper}>{cabinSummary(person)}</p>}
    {publicJourney && <p className={styles.helper}>Dấu * là thông tin bắt buộc. Nhập họ tên như trên giấy tờ; các thông tin tùy chọn có thể để trống.</p>}
    <div className={styles.fields}>{fields.map(([key, label, type, maxLength]) => {
      const id = `person-${index}-${key}`
      const autoComplete = ({ fullName: 'name', dateOfBirth: 'bday', email: 'email', phoneNumber: 'tel' } as Record<string, string>)[key]
      const emailRequired = representativeEmailRequired && index === 0 && key === 'email'
      const fieldLabel = emailRequired ? 'Email *' : label
      const emailHint = emailRequired
        ? (publicJourney ? 'Bắt buộc cho người đại diện chưa đăng nhập.' : 'Bắt buộc để tiếp nhận đặt chỗ và hướng dẫn hợp đồng.')
        : undefined
      return <Field key={key} htmlFor={id} label={fieldLabel} error={errors[id]} hint={emailHint}><input id={id} type={type} maxLength={maxLength} required={key === 'fullName' || emailRequired} aria-required={emailRequired || undefined} autoComplete={publicJourney && autoComplete ? `section-traveller${index} ${autoComplete}` : undefined} value={person[key]} aria-invalid={Boolean(errors[id])} aria-describedby={errors[id] || emailRequired ? id + '-hint' : undefined} onChange={event => update(index, key, event.target.value)} /></Field>
    })}
    <Field htmlFor={`person-${index}-nationality`} label="Quốc tịch (tùy chọn)" error={errors[`person-${index}-nationality`]}>
      <select id={`person-${index}-nationality`} aria-invalid={Boolean(errors[`person-${index}-nationality`])} aria-describedby={errors[`person-${index}-nationality`] ? `person-${index}-nationality-hint` : undefined} value={person.nationality} onChange={event => update(index, 'nationality', event.target.value)}>
        <option value="">Chưa cung cấp</option>
        {person.nationality && !NATIONALITY_OPTIONS.some(([code]) => code === person.nationality) && <option value={person.nationality}>{person.nationality}</option>}
        {NATIONALITY_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </select>
    </Field>
    <Field htmlFor={`person-${index}-documentType`} label="Loại giấy tờ (tùy chọn)" error={errors[`person-${index}-documentType`]}><select id={`person-${index}-documentType`} aria-invalid={Boolean(errors[`person-${index}-documentType`])} aria-describedby={errors[`person-${index}-documentType`] ? `person-${index}-documentType-hint` : undefined} value={person.documentType} onChange={event => update(index, 'documentType', event.target.value)}><option value="">Chưa cung cấp</option><option value="NationalID">CCCD</option><option value="Passport">Hộ chiếu</option></select></Field></div>
    {index > 0 && onRemove && <Button tone="secondary" onClick={() => onRemove(index)}>Bỏ hành khách {index + 1}</Button>}
  </Panel>})}{onAdd && <Button tone="secondary" onClick={onAdd}>Thêm hành khách và chọn cabin</Button>}</div>
}
