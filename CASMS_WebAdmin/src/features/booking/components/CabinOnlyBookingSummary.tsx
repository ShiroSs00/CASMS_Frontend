import { Notice, Panel, RecordFacts } from '@/shared/ui'
import type { AvailableCabin } from '../api/real-booking-api'
import type { CabinPricePreview } from '../api/cabin-only-api'
import type { Quote } from '../api/quote-contract'
import { bookingMoney, cabinTypeName } from '../model/booking-presentation'
import { bookingWhen } from '../model/real-booking-view'
import styles from './CabinOnlyBooking.module.css'

const money = (value: number | null | undefined) => value == null ? 'Chưa cung cấp' : bookingMoney(value, 'VND')

export function CabinOnlyPricePreview({ preview, cabins }: { preview: CabinPricePreview; cabins: AvailableCabin[] }) {
  const names = new Map(cabins.map(cabin => [cabin.cabinId, cabin.cabinNumber]))
  return <div className={styles.groups} aria-label="Giá phòng tạm tính">
    <RecordFacts entries={preview.rooms.map(room => [
      `Phòng ${names.get(room.cabinId) ?? cabinTypeName(room.cabinType)} · ${room.passengerCount} khách`,
      money(room.roomAmountVnd),
    ])} />
    <strong className={styles.amount}>Tổng giá {preview.rooms.length} phòng · {preview.rooms.reduce((count, room) => count + room.passengerCount, 0)} khách · {money(preview.roomSubtotalVnd)}</strong>
    <p>Chưa bao gồm thuế và phí. Phòng chưa được giữ cho đến khi tạo đặt chỗ thành công.</p>
  </div>
}

export function CabinOnlyBookingSummary({ quote, paymentPlan, priceChanged }: { quote: Quote; paymentPlan: string; priceChanged: boolean }) {
  const rooms = new Map<string, { number: string; type: string; count: number; amount: number }>()
  for (const line of quote.lineItems ?? []) {
    if (!line.cabinId || !line.cabinNumber || !line.cabinType || line.cabinPrice == null) continue
    const room = rooms.get(line.cabinId)
    if (room) room.count++
    else rooms.set(line.cabinId, { number: line.cabinNumber, type: line.cabinType, count: 1, amount: line.cabinPrice })
  }
  return <Panel title="Báo giá theo phòng">
    <div className={styles.groups}>
      {priceChanged && <Notice tone="warning" title="Báo giá đã thay đổi">Giá hoặc phiên bản phê duyệt khác với lần tính tạm. Hãy kiểm tra giá mới theo từng phòng và tổng tiền trước khi xác nhận.</Notice>}
      <RecordFacts entries={[...rooms.values()].map(room => [
        `Phòng ${room.number} · ${cabinTypeName(room.type)} · ${room.count} khách`,
        money(room.amount),
      ])} />
      <RecordFacts entries={[
        ['Tổng giá phòng cả chuyến', money(quote.subtotalAmount)],
        ['Thuế', money(quote.taxesAmount)],
        ['Phí cảng', money(quote.portFeesAmount)],
        ['Tổng tiền báo giá', <strong className={styles.amount}>{money(quote.totalAmount)}</strong>],
        ['Hình thức thanh toán', paymentPlan],
        ['Cần thanh toán trước', money(quote.depositAmount)],
        ['Còn lại', money(quote.remainingAmount)],
        ...(quote.remainingAmount ? [['Hạn thanh toán phần còn lại', bookingWhen(quote.finalPaymentDueAt ?? undefined)]] as const : []),
        ['Hiệu lực báo giá đến', bookingWhen(quote.expiresAt ?? undefined)],
      ]} />
      <p>Phòng được giữ sau khi đặt chỗ được hệ thống ghi nhận.</p>
    </div>
  </Panel>
}
