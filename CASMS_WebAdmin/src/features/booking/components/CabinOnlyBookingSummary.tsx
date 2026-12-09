import { Notice, Panel, RecordFacts } from '@/shared/ui'
import type { AvailableCabin } from '../api/real-booking-api'
import type { CabinPricePreview } from '../api/cabin-only-api'
import type { Quote } from '../api/quote-contract'
import { bookingMoney, buildQuoteTaxFeeRows, cabinTypeName, quoteMoney, quotePaymentPlanLabel } from '../model/booking-presentation'
import { bookingWhen } from '../model/real-booking-view'
import styles from './CabinOnlyBooking.module.css'

const previewMoney = (value: number | null | undefined) => value == null ? 'Chưa cung cấp' : bookingMoney(value, 'VND')

export function CabinOnlyPricePreview({ preview, cabins }: { preview: CabinPricePreview; cabins: AvailableCabin[] }) {
  const names = new Map(cabins.map(cabin => [cabin.cabinId, cabin.cabinNumber]))
  return <div className={styles.groups} aria-label="Giá phòng tạm tính">
    <RecordFacts entries={preview.rooms.map(room => [
      `Phòng ${names.get(room.cabinId) ?? cabinTypeName(room.cabinType)} · ${room.passengerCount} khách`,
      previewMoney(room.roomAmountVnd),
    ])} />
    <strong className={styles.amount}>Giá phòng tạm tính ({preview.rooms.length} phòng · {preview.rooms.reduce((count, room) => count + room.passengerCount, 0)} khách) · {previewMoney(preview.roomSubtotalVnd)}</strong>
    <p>Đây là giá phòng tạm tính, chưa phải báo giá thanh toán cuối cùng và chưa bao gồm thuế, phí cảng. Phòng chưa được giữ cho đến khi tạo đặt chỗ thành công.</p>
  </div>
}

export function CabinOnlyBookingSummary({ quote, paymentPlan, priceChanged }: { quote: Quote; paymentPlan: string; priceChanged: boolean }) {
  const rooms = new Map<string, { number: string; type: string; count: number; amount: number }>()
  let derivedCabinSubtotal = 0
  let derivedPackageSubtotal = 0
  let derivedPackageGross = 0
  let derivedPackageDiscount = 0
  let derivedInsuranceSubtotal = 0
  let hasBundle = false
  let hasInsurance = false
  for (const line of quote.lineItems ?? []) {
    if (line.servicePackageId) hasBundle = true
    if (line.optionalInsuranceSelectionId) hasInsurance = true
    derivedCabinSubtotal += line.cabinPrice ?? 0
    derivedPackageSubtotal += line.packagePrice ?? 0
    derivedPackageGross += line.servicePackageGrossPrice ?? line.packagePrice ?? 0
    derivedPackageDiscount += line.servicePackageDiscountAmount ?? 0
    derivedInsuranceSubtotal += line.optionalInsuranceAmount ?? 0
    if (!line.cabinId || !line.cabinNumber || !line.cabinType || line.cabinPrice == null) continue
    const room = rooms.get(line.cabinId)
    if (room) {
      room.count++
      if (line.cabinPrice > 0) room.amount = line.cabinPrice
    } else {
      rooms.set(line.cabinId, { number: line.cabinNumber, type: line.cabinType, count: 1, amount: line.cabinPrice })
    }
  }
  const fmt = (value: number | null | undefined) => quoteMoney(value, quote.currency)
  const taxFeeRows = buildQuoteTaxFeeRows(quote, quote.currency)
  const cabinSubtotal = quote.subtotalCabinAmount ?? derivedCabinSubtotal
  const packageGross = quote.subtotalPackageGrossAmount ?? (hasBundle ? derivedPackageGross : null)
  const packageDiscount = quote.packageDiscountAmount ?? (hasBundle ? derivedPackageDiscount : null)
  const packageNet = quote.subtotalPackageAmount ?? (hasBundle ? derivedPackageSubtotal : null)
  const insuranceTotal = quote.subtotalInsuranceAmount ?? (hasInsurance ? derivedInsuranceSubtotal : null)

  return <Panel title="Báo giá thanh toán chính thức">
    <div className={styles.groups}>
      {priceChanged && <Notice tone="warning" title="Báo giá đã thay đổi">Giá hoặc phiên bản phê duyệt khác với lần tính tạm. Hãy kiểm tra giá mới theo từng phòng và tổng tiền trước khi xác nhận.</Notice>}
      <RecordFacts entries={[...rooms.values()].map(room => [
        `Phòng ${room.number} · ${cabinTypeName(room.type)} · ${room.count} khách`,
        fmt(room.amount),
      ])} />
      <RecordFacts entries={[
        ['Giá phòng', fmt(cabinSubtotal)],
        ...(hasBundle || (packageGross ?? 0) > 0 ? [['Giá gói dịch vụ trước ưu đãi', fmt(packageGross)]] as const : []),
        ...((packageDiscount ?? 0) > 0 ? [['Ưu đãi gói dịch vụ', `-${fmt(packageDiscount)}`]] as const : []),
        ...(hasBundle || (packageNet ?? 0) > 0 ? [['Giá gói dịch vụ sau ưu đãi', fmt(packageNet)]] as const : []),
        ...(hasInsurance || (insuranceTotal ?? 0) > 0 ? [['Bảo hiểm bổ sung', fmt(insuranceTotal)]] as const : []),
        ...taxFeeRows,
        ['Tổng tiền thanh toán', <strong className={styles.amount}>{fmt(quote.totalAmount)}</strong>],
        ['Hình thức thanh toán', quotePaymentPlanLabel(paymentPlan || quote.paymentPlan)],
        ['Cần thanh toán trước', fmt(quote.depositAmount)],
        ['Còn lại', fmt(quote.remainingAmount)],
        ...(quote.remainingAmount ? [['Hạn thanh toán phần còn lại', bookingWhen(quote.finalPaymentDueAt ?? undefined)]] as const : []),
        ['Hiệu lực báo giá đến', bookingWhen(quote.expiresAt ?? undefined)],
      ]} />
      <p>Phòng được giữ sau khi đặt chỗ được hệ thống ghi nhận.</p>
    </div>
  </Panel>
}
