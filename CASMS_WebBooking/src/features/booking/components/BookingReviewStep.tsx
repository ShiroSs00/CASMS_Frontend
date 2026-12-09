import { Link } from 'react-router'
import { Badge, Button, Loading, Notice, Panel } from '@/shared/ui'
import type { CruisePackageCatalog } from '@/domain/cruise-package'
import type { AvailableCabin, BookingCruiseOption, BookingDraft } from '../api/real-booking-api'
import type { BookingQuoteIntent } from '../api/booking-quote-api'
import type { BookingPackageOption } from './LiveBookingFields'
import { groupPassengers } from '../model/booking-party'
import { cabinTypeName } from '../model/booking-presentation'
import { buildQuoteTaxFeeRows, financialMoney } from '../model/booking-financials'
import { bookingBirthDate, bookingNationalityName, bookingWhen } from '../model/real-booking-view'
import { bookingPlanLabels } from '../model/live-booking-navigation'
import { UsdReference } from './UsdReference'
import styles from './BookingParty.module.css'

function guestInitials(fullName: string, index: number) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `K${index + 1}`
}

const planShortCopy: Record<BookingDraft['paymentPlan'], string> = {
  FULL: 'Thanh toán toàn bộ trong 1 đợt theo báo giá chính thức của chuyến.',
  DEPOSIT: 'Đặt cọc đợt đầu và tất toán phần còn lại theo chính sách thương mại của chuyến.',
  STAGES: 'Chia nhiều đợt thanh toán theo lịch chính thức do hệ thống tính toán.',
}

export function BookingReviewStep({
  draft, cruise, cabins, fares, packages, intent, usable, quoteLoading, quoteError,
  onSelectPlan, onRefreshQuote, path,
}: {
  draft: BookingDraft
  cruise?: BookingCruiseOption
  cabins: AvailableCabin[] | null
  fares?: CruisePackageCatalog | null
  packages: BookingPackageOption[] | null
  intent: BookingQuoteIntent | null
  usable: boolean
  quoteLoading: boolean
  quoteError: string
  onSelectPlan: (plan: BookingDraft['paymentPlan']) => void
  onRefreshQuote: () => void
  path: (stage: number) => string
}) {
  const quote = usable && intent ? intent.quote : null
  const isCabinOnly = cruise?.saleScope === 'CABIN_ONLY'
  const quoteCurrency = quote ? quote.currency : draft.currency
  const fmt = (amount: number | null | undefined) => financialMoney(amount, quoteCurrency)
  const fmtCatalog = (amount: number | null | undefined) => financialMoney(amount, draft.currency)
  const eligiblePlans = quote?.eligiblePaymentPlans?.length ? quote.eligiblePaymentPlans : null
  const milestones = quote?.installments ?? []
  const taxFeeRows = quote ? buildQuoteTaxFeeRows(quote, quote.currency) : []

  return <div className={styles.section}>
    <Panel title="Thông tin hành trình">
      <div className={styles.reviewHead}>
        <div>
          <h3>{cruise?.cruiseName ?? 'Hành trình của bạn'}</h3>
          <p className={styles.muted}>
            Khởi hành: {bookingWhen(cruise?.departureDatetime)} · Giờ Việt Nam
            {cruise?.shipName ? ` · Tàu ${cruise.shipName}` : ''}
          </p>
        </div>
        <div className={styles.reviewEditLinks}>
          <Link to={path(1)}>Sửa chuyến &amp; số khách</Link>
        </div>
      </div>
    </Panel>

    {groupPassengers(draft.passengers).map(group => <Panel key={group.key} title={`${group.label} · ${group.members.length} hành khách`}>
      <div className={styles.section}>
        <ol className={styles.reviewGuestGrid}>
          {group.members.map(i => {
            const p = draft.passengers[i]
            const fare = fares?.offers.find(o => o.selection.offerId === p.farePackageOfferId)?.selection
            const cabin = cabins?.find(c => c.cabinId === p.cabinId)
            const legacyPack = p.tourPackageId ? packages?.find(pack => pack.id === p.tourPackageId) : undefined
            return <li key={i} className={styles.reviewGuestCard}>
              <div className={styles.reviewGuestTop}>
                <div className={styles.reviewGuestIdentity}>
                  <span className={styles.guestAvatar} aria-hidden="true">{guestInitials(p.fullName, i)}</span>
                  <strong>{p.fullName || `Hành khách ${i + 1}`}</strong>
                  {i === 0 && <span className={styles.leadTag}>Người đại diện</span>}
                </div>
                <Badge
                  label={p.cabinSelectionMode === 'CATEGORY_HOLD'
                    ? 'Để OceVie bố trí phòng'
                    : cabin ? `Cabin ${cabin.cabinNumber}` : 'Cần kiểm tra cabin'}
                  tone={p.cabinSelectionMode === 'CATEGORY_HOLD' ? 'info' : cabin ? 'success' : 'warning'}
                />
              </div>
              <dl className={styles.reviewMetaGrid}>
                {fare && <div>
                  <dt>Gói du thuyền</dt>
                  <dd>{fare.templateName} ({cabinTypeName(fare.cabinType)})</dd>
                </div>}
                {isCabinOnly ? (quote?.lineItems?.[i]?.cabinPrice != null && (
                  <div>
                    <dt>Giá phòng</dt>
                    <dd>{quote.lineItems[i].cabinPrice > 0 ? fmt(quote.lineItems[i].cabinPrice) : 'Đã bao gồm trong giá nguyên phòng'}</dd>
                  </div>
                )) : (quote?.lineItems?.[i]?.itemTotal != null || fare?.amount != null) && <div>
                  <dt>{quote?.lineItems?.[i]?.itemTotal != null ? 'Giá gói theo báo giá mỗi khách' : 'Giá gói tham khảo mỗi khách'}</dt>
                  <dd>{quote?.lineItems?.[i]?.itemTotal != null ? fmt(quote.lineItems[i].itemTotal) : fmtCatalog(Number(fare?.amount))}</dd>
                </div>}
                {isCabinOnly && quote?.lineItems?.[i]?.servicePackageId && (
                  <div>
                    <dt>Gói dịch vụ bổ sung</dt>
                    <dd>
                      {quote.lineItems[i].packageName ?? quote.lineItems[i].servicePackageId}
                      {quote.lineItems[i].packagePrice != null ? ` · ${fmt(quote.lineItems[i].packagePrice)}` : ''}
                    </dd>
                  </div>
                )}
                {isCabinOnly && quote?.lineItems?.[i]?.optionalInsuranceSelectionId && (
                  <div>
                    <dt>Bảo hiểm bổ sung</dt>
                    <dd>{fmt(quote.lineItems[i].optionalInsuranceAmount)}</dd>
                  </div>
                )}
                {legacyPack && <div>
                  <dt>Gói dịch vụ</dt>
                  <dd>{legacyPack.name}</dd>
                </div>}
                {(p.email || p.phoneNumber) && <div>
                  <dt>Liên hệ</dt>
                  <dd>{[p.email, p.phoneNumber].filter(Boolean).join(' · ')}</dd>
                </div>}
                {p.dateOfBirth && <div>
                  <dt>Ngày sinh</dt>
                  <dd>{bookingBirthDate(p.dateOfBirth)}</dd>
                </div>}
                {p.nationality && <div>
                  <dt>Quốc tịch</dt>
                  <dd>{bookingNationalityName(p.nationality)}</dd>
                </div>}
                {p.documentNumber && <div>
                  <dt>{p.documentType === 'Passport' ? 'Hộ chiếu' : 'CCCD'}</dt>
                  <dd>••••{p.documentNumber.slice(-4)}</dd>
                </div>}
              </dl>
            </li>
          })}
        </ol>
        <div className={styles.reviewEditLinks}>
          <Link to={path(2)}>Sửa gói &amp; cabin</Link>
          <Link to={path(3)}>Sửa thông tin hành khách</Link>
        </div>
      </div>
    </Panel>)}

    <Panel title="Kế hoạch thanh toán &amp; lộ trình từng đợt">
      <div className={styles.section}>
        <div className={styles.choiceCardGrid} role="group" aria-label="Chọn kế hoạch thanh toán">
          {(Object.entries(bookingPlanLabels) as [BookingDraft['paymentPlan'], string][]).map(([key, label]) => {
            const active = draft.paymentPlan === key
            const disabled = Boolean(eligiblePlans && !eligiblePlans.includes(key))
            return <button
              key={key}
              type="button"
              disabled={disabled || quoteLoading}
              className={`${styles.choiceCard} ${active ? styles.choiceCardActive : ''} ${disabled ? styles.choiceCardDisabled : ''}`}
              aria-pressed={active}
              onClick={() => onSelectPlan(key)}
            >
              <div className={styles.choiceCardHead}>
                <span className={styles.choiceCardTitle}>{label}</span>
                <span className={styles.choiceCardCheck} aria-hidden="true">✓</span>
              </div>
              <span className={styles.choiceCardDesc}>
                {disabled ? 'Không áp dụng do ngày khởi hành quá gần mốc thanh toán.' : planShortCopy[key]}
              </span>
            </button>
          })}
        </div>

        {quoteLoading && <Loading label="Đang tự động tính giá &amp; lịch thanh toán từng đợt…" />}
        {quoteError && !quoteLoading && (
          <Notice title="Chưa tải được báo giá tự động" tone="warning">
            <p>{quoteError}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={onRefreshQuote}>Tính lại báo giá</Button>
          </Notice>
        )}

        {quote && !quoteLoading && (() => {
          const lines = quote.lineItems ?? []
          const hasBundle = lines.some(l => Boolean(l.servicePackageId)) || (quote.subtotalPackageAmount ?? 0) > 0 || (quote.subtotalPackageGrossAmount ?? 0) > 0
          const hasInsurance = lines.some(l => Boolean(l.optionalInsuranceSelectionId)) || (quote.subtotalInsuranceAmount ?? 0) > 0
          const cabinSubtotal = quote.subtotalCabinAmount ?? (isCabinOnly ? lines.reduce((sum, l) => sum + (l.cabinPrice ?? 0), 0) : null)
          const packageGross = quote.subtotalPackageGrossAmount ?? (hasBundle ? lines.reduce((sum, l) => sum + (l.servicePackageGrossPrice ?? l.packagePrice ?? 0), 0) : null)
          const packageDiscount = quote.packageDiscountAmount ?? (hasBundle ? lines.reduce((sum, l) => sum + (l.servicePackageDiscountAmount ?? 0), 0) : null)
          const packageNet = quote.subtotalPackageAmount ?? (hasBundle ? lines.reduce((sum, l) => sum + (l.packagePrice ?? 0), 0) : null)
          const insuranceTotal = quote.subtotalInsuranceAmount ?? (hasInsurance ? lines.reduce((sum, l) => sum + (l.optionalInsuranceAmount ?? 0), 0) : null)
          return <>
          <dl className={styles.quoteBreakdown}>
            {isCabinOnly ? <>
              {cabinSubtotal != null && <div className={styles.quoteRow}>
                <dt>Giá phòng ({groupPassengers(draft.passengers).length} phòng)</dt>
                <dd>{fmt(cabinSubtotal)}</dd>
              </div>}
              {hasBundle && packageGross != null && <div className={styles.quoteRow}>
                <dt>Giá gói dịch vụ trước ưu đãi</dt>
                <dd>{fmt(packageGross)}</dd>
              </div>}
              {hasBundle && (packageDiscount ?? 0) > 0 && <div className={styles.quoteRow}>
                <dt>Ưu đãi gói dịch vụ</dt>
                <dd>-{fmt(packageDiscount)}</dd>
              </div>}
              {hasBundle && packageNet != null && <div className={styles.quoteRow}>
                <dt>Giá gói dịch vụ sau ưu đãi</dt>
                <dd>{fmt(packageNet)}</dd>
              </div>}
              {hasInsurance && insuranceTotal != null && <div className={styles.quoteRow}>
                <dt>Bảo hiểm bổ sung</dt>
                <dd>{fmt(insuranceTotal)}</dd>
              </div>}
            </> : quote.subtotalAmount != null && <div className={styles.quoteRow}>
              <dt>{`Tạm tính gói du thuyền (${draft.passengers.length} khách)`}</dt>
              <dd>{fmt(quote.subtotalAmount)}</dd>
            </div>}
            {taxFeeRows.map(row => (
              <div key={row.key} className={styles.quoteRow}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
            <div className={styles.quoteTotalRow}>
              <dt>Tổng tiền thanh toán</dt>
              <dd><p className={styles.price}>{fmt(quote.totalAmount)}</p></dd>
            </div>
          </dl>
          <UsdReference amount={quote.totalAmount} currency={quote.currency} />

          {milestones.length > 0 && (
            <div role="region" aria-label="Lịch thanh toán từng đợt dự kiến">
              <p className={styles.choiceGroupLabel}>Lịch thanh toán cụ thể ({milestones.length} đợt)</p>
              <ol className={styles.planTimeline}>
                {milestones.map((m, idx) => (
                  <li key={m.sequenceNo} className={`${styles.planMilestone} ${idx === 0 ? styles.planMilestoneFirst : ''}`}>
                    <div className={styles.planMilestoneRail} aria-hidden="true">
                      <span className={styles.planMilestoneNode}>{m.sequenceNo}</span>
                    </div>
                    <div className={styles.planMilestoneBody}>
                      <div className={styles.planMilestoneTitle}>
                        <strong>
                          {m.label}{m.percentage != null ? ` (${m.percentage}%)` : ''}
                        </strong>
                        <span>
                          {idx === 0
                            ? (isCabinOnly
                              ? <>Mốc tham chiếu đợt đầu từ báo giá: <strong>{bookingWhen(m.dueAt)}</strong> · Giờ Việt Nam (hạn giữ phòng chính thức do máy chủ cấp khi tạo đặt chỗ)</>
                              : <>Hạn giữ phòng dự kiến: <strong>trong 30 phút sau khi xác nhận tạo đặt chỗ</strong> (mốc tham chiếu từ báo giá: {bookingWhen(m.dueAt)} · Giờ Việt Nam)</>)
                            : <>Hạn thanh toán: <strong>{bookingWhen(m.dueAt)}</strong> · Giờ Việt Nam</>}
                        </span>
                      </div>
                      <div className={styles.planMilestoneAmount}>
                        <strong>{fmt(m.amount)}</strong>
                        <span>{idx === 0 ? 'Thanh toán trong hạn giữ phòng sau khi tạo đặt chỗ' : 'Đóng theo lịch hợp đồng sau khi xác nhận'}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <p className={styles.muted}>Báo giá tự động có hiệu lực đến {bookingWhen(quote.expiresAt ?? undefined)} · Giờ Việt Nam.</p>
        </>
        })()}

        {intent && !usable && !quoteLoading && (
          <Notice title="Báo giá vừa hết hiệu lực" tone="warning">
            <p>Lựa chọn hoặc thời hạn báo giá đã thay đổi.</p>
            <Button tone="secondary" size="compact" autoWidth onClick={onRefreshQuote}>Cập nhật lại giá</Button>
          </Notice>
        )}
        {draft.notes && <p className={styles.muted}>Ghi chú của bạn: {draft.notes}</p>}
      </div>
    </Panel>
  </div>
}
