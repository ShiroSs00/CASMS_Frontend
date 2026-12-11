import { useCallback, useId, useState } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { useReadQuery } from '@/shared/api'
import { Badge, Button, ButtonLink, Empty, Field, PageHeader, RecordFacts } from '@/shared/ui'
import { cruisePackageApi } from '@/domain/cruise-package'
import { bookingSaleLabels, bookingSaleMode } from '../model/cabin-only-booking'
import { bookingMoney, cabinTypeName } from '../model/booking-presentation'
import { realBookingApi, type BookingCruiseOption } from '../api/real-booking-api'
import { BookingReadState, RealBookingFrame } from '../components/RealBookingUI'
import { bookingWhen } from '../model/real-booking-view'
import styles from '../components/BookingAgent.module.css'

const saleLabels: Record<string, string> = {
  STOPPED: 'Đã tạm dừng nhận đặt chỗ', NOT_YET_OPEN: 'Chưa đến thời gian nhận đặt chỗ', DEPARTED: 'Chuyến đã khởi hành',
  SOLD_OUT: 'Đã hết chỗ', DRAFT: 'Chuyến chưa công bố', CANCELLED: 'Chuyến đã hủy', OPEN_FOR_SALE: 'Đang nhận đặt chỗ',
}

function CruiseSaleRow({ cruise, canCreate }: { cruise: BookingCruiseOption; canCreate: boolean }) {
  const fareId = cruise.sellable && cruise.saleCurrency && bookingSaleMode(cruise) !== 'cabin-only' ? cruise.cruiseId : ''
  const catalog = useReadQuery('booking-sale-row-fares:' + fareId, useCallback(signal =>
    fareId ? cruisePackageApi.available(fareId, signal) : Promise.resolve(null), [fareId]))
  const mode = bookingSaleMode(cruise, catalog.stale ? null : catalog.data)
  const plans = fareId && (catalog.loading || catalog.refreshing) ? 'Đang xác minh' : bookingSaleLabels[mode]
  const roomPrices = cruise.cabinTypes?.filter(type => type.sellable && type.approvedRoomPriceVnd != null && type.approvedRoomPriceVnd > 0) ?? []
  const legacy = mode === 'legacy' || mode === 'legacy-cabin-only'
  const basePrices = legacy ? cruise.cabinTypes?.filter(type => type.sellable && type.baseFare != null) : undefined
  const packagePrices = mode === 'fare' ? catalog.data?.offers.map(({ selection }) =>
    `${selection.templateName} · ${bookingMoney(Number(selection.amount), selection.currencyCode)} / khách`) : undefined
  const durationMs = Date.parse(cruise.returnDatetime ?? '') - Date.parse(cruise.departureDatetime)
  const hours = Number.isFinite(durationMs) && durationMs > 0 ? Math.floor(durationMs / 3600000) : 0
  const duration = hours >= 24 ? `${Math.floor(hours / 24)} ngày${hours % 24 ? ` ${hours % 24} giờ` : ''}` : hours > 0 ? `${hours} giờ` : 'Chưa cung cấp'
  return <li>
    <div className={styles.saleIdentity}>
      <h3>{cruise.cruiseName}</h3>
      <p>{cruise.cruiseCode} · {cruise.shipName ?? 'Chưa có tên tàu'}</p>
    </div>
    <RecordFacts entries={[
      ['Khởi hành', bookingWhen(cruise.departureDatetime)],
      ['Thời lượng', duration],
      ['Phương án bán', plans],
      ['Chỗ còn nhận đặt', cruise.remainingCapacity == null ? 'Chưa có dữ liệu' : cruise.remainingCapacity.toLocaleString('vi-VN')],
      ...(mode === 'cabin-only' && roomPrices.length ? [['Giá phòng cả chuyến', <ul>{roomPrices.map(type =>
        <li key={type.cabinType}>{cabinTypeName(type.cabinType)} · {bookingMoney(type.approvedRoomPriceVnd!, 'VND')}</li>)}</ul>]] as const : []),
      ...(packagePrices?.length ? [['Giá gói', <ul>{packagePrices.map((price, index) => <li key={catalog.data!.offers[index].selection.offerId}>{price}</li>)}</ul>]] as const : []),
      ...(basePrices?.length && cruise.saleCurrency ? [['Giá cơ bản theo khách', <ul>{basePrices.map(type =>
        <li key={type.cabinType}>{cabinTypeName(type.cabinType)} · {bookingMoney(type.baseFare!, cruise.saleCurrency!)}</li>)}</ul>]] as const : []),
      ...(legacy && cruise.saleCurrency ? [['Tiền tệ báo giá', cruise.saleCurrency]] as const : []),
    ]} />
    <div className={styles.saleAction}>
      <Badge tone={cruise.sellable ? 'success' : 'warning'} label={cruise.sellable ? 'Có thể đặt chỗ' : saleLabels[cruise.saleState ?? ''] ?? 'Hiện không nhận đặt chỗ'} />
      {!cruise.sellable && cruise.stopReason && <p>{cruise.stopReason}</p>}
      {fareId && catalog.error && <Button tone="text" autoWidth onClick={catalog.retry}>Tải lại phương án bán</Button>}
      {cruise.sellable && mode !== 'unverified' && (mode !== 'fare' || Boolean(packagePrices?.length)) && canCreate && <ButtonLink tone="secondary" autoWidth
        to={'/booking-agent/bookings/new?cruiseId=' + encodeURIComponent(cruise.cruiseId)}>Tạo đặt chỗ</ButtonLink>}
    </div>
  </li>
}

export function BookingSaleCruises() {
  return <RealBookingFrame><div className={styles.workspace}>
    <PageHeader title="Chuyến đang mở bán"
      actions={<ButtonLink to="/booking-agent/bookings" tone="secondary">Về danh sách đặt chỗ</ButtonLink>} />
    <BookingSaleCatalogue />
  </div></RealBookingFrame>
}

export function BookingSaleCatalogue({ inDrawer = false }: { inDrawer?: boolean }) {
  const access = useSessionAccess()
  const headingId = useId()
  const filterId = useId()
  const result = useReadQuery('booking-sale-cruises:' + access.userId, realBookingApi.saleCruises)
  const [availability, setAvailability] = useState('all')
  const [search, setSearch] = useState('')
  const [departure, setDeparture] = useState('')
  const hasFilters=Boolean(search||departure||availability!=='all')
  const resetFilters=()=>{setSearch('');setDeparture('');setAvailability('all')}
  const cruises = result.data?.filter(cruise => (availability === 'all' || cruise.sellable === (availability === 'available'))
    && (!search.trim() || [cruise.cruiseName, cruise.cruiseCode, cruise.shipName].some(value => value?.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi'))))
    && (!departure || new Date(cruise.departureDatetime).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) === departure))
  return <section className={inDrawer ? styles.saleDrawer : styles.register} aria-labelledby={headingId}>
      <div className={styles.registerHeading}>
        <div><h2 id={headingId}>Danh sách chuyến</h2>
          {!result.loading && !result.error && cruises && <p aria-live="polite">{cruises.length} chuyến</p>}</div>
      </div>
      <div className={styles.registerFilters} role="group" aria-label="Bộ lọc chuyến">
      <div className={styles.saleToolbar}>
        <Field htmlFor={`${filterId}-search`} label="Tìm chuyến hoặc tàu"><input id={`${filterId}-search`} type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Tên chuyến, mã chuyến, tên tàu" /></Field>
        <Field htmlFor={`${filterId}-date`} label="Ngày khởi hành · giờ Việt Nam"><input id={`${filterId}-date`} type="date" value={departure} onChange={event => setDeparture(event.target.value)} /></Field>
        <Field htmlFor={filterId} label="Nhận đặt chỗ">
          <select id={filterId} value={availability} onChange={event => setAvailability(event.target.value)}>
            <option value="all">Tất cả trạng thái</option>
            <option value="available">Có thể đặt chỗ</option>
            <option value="unavailable">Hiện không nhận đặt chỗ</option>
          </select>
        </Field>
        <Button tone="secondary" autoWidth onClick={result.retry}>Tải lại chuyến</Button>
        {(search || departure || availability !== 'all') && <Button tone="text" autoWidth onClick={resetFilters}>Xóa bộ lọc</Button>}
      </div>
      </div>
      <div className={styles.registerResults}>
      <BookingReadState {...result} publicResource="chuyến đang mở bán" />
      {!result.loading && !result.error && cruises && (cruises.length ? <ul className={styles.saleRows} aria-label="Chuyến đang mở bán">
        {cruises.map(cruise => <CruiseSaleRow key={cruise.cruiseId} cruise={cruise} canCreate={access.canDo('BOOKING_CREATE') && !result.stale} />)}
      </ul> : <Empty className={styles.registerEmpty} title={!hasFilters ? 'Chưa có chuyến mở bán trong phạm vi xem' : 'Không có chuyến phù hợp bộ lọc'}>
        {!hasFilters ? 'Tải lại danh sách khi cần kiểm tra tình trạng nhận đặt chỗ.' :
          <Button tone="secondary" onClick={resetFilters}>Xóa bộ lọc</Button>}
      </Empty>)}
      </div>
    </section>
}
