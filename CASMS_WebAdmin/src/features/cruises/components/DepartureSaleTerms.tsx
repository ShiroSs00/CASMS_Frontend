import { useCallback, useEffect, useRef } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, Loading, Notice, Panel, RecordFacts } from '@/shared/ui'
import { journeyTime } from '@/shared/lib/journey-time'
import { saleTermsApi, type Charge, type CurrentTerms, type Resolution, type Tax } from '../api/sale-terms'
import styles from './DeparturePricingPolicy.module.css'

const labels = { READY: 'Đủ dữ liệu danh mục', MISSING: 'Thiếu cấu hình', APPROVED: 'Đã chốt theo hồ sơ' }
const historyStates = { MISSING: 'Chưa cấu hình', DRAFT: 'Bản nháp', PENDING_APPROVAL: 'Chờ duyệt', APPROVED: 'Đã duyệt', RETURNED: 'Cần chỉnh sửa' }
const historyLabels: Record<string, string> = {
  SAVE: 'Lưu bản nháp', SUBMIT: 'Gửi duyệt', APPROVE: 'Phê duyệt', RETURN: 'Trả về chỉnh sửa',
  FREEZE_CATALOG_WITH_PLAN: 'Chốt danh mục cùng hồ sơ',
}
const eventLabels = { ARRIVAL: 'Đến cảng (ARRIVAL)', DEPARTURE: 'Rời cảng (DEPARTURE)' }
const sourceLabels = {
  PUBLISHED: 'Công bố (PUBLISHED)', CONTRACT: 'Hợp đồng (CONTRACT)',
  INTERNAL_POLICY: 'Quy ước nội bộ CASMS (INTERNAL_POLICY)',
}
const dateText = (value: string) => value.split('-').reverse().join('/')
const percent = (value: number) => new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 8 }).format(value)
const money = (value: number | null, currency?: string) => value === null ? 'Chưa đủ dữ liệu'
  : `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(value)} ${currency || '· Chưa xác định tiền tệ'}`

function SourceReference({ reference, url }: { reference: string; url?: string | null }) {
  return <p className={styles.version}>Tài liệu tham chiếu: {reference}
    {url && <><br/>{/^https?:\/\//i.test(url)
      ? <a href={url} target="_blank" rel="noopener noreferrer">Xem nguồn tham chiếu</a> : url}</>}
  </p>
}

function TaxDetails({ tax, title }: { tax: Tax | null; title: string }) {
  return <section className={styles.group}>
    <h3>{title}</h3>
    {tax ? <>
      <RecordFacts entries={[
        ['Tên thuế', tax.data.nameVi], ['Tên tiếng Anh', tax.data.nameEn],
        ['Mã thuế', tax.data.taxCode], ['Quốc gia', tax.data.countryCode], ['Thuế suất', percent(tax.data.rate)],
        ['Hiệu lực từ', dateText(tax.data.effectiveFrom)],
        ['Ngày ngừng hiệu lực', tax.data.effectiveTo ? `${dateText(tax.data.effectiveTo)} (không bao gồm ngày này)` : 'Chưa có ngày kết thúc'],
        ['Nguồn tham chiếu', tax.data.sourceRef], ['Ghi chú áp dụng', tax.data.applicabilityNote],
        ['Cập nhật nguồn', journeyTime(tax.updatedAt)],
      ]}/>
      <SourceReference reference={tax.data.sourceRef} url={tax.data.sourceUrl}/>
    </> : <p>Chưa có dữ liệu thuế trong bản này.</p>}
  </section>
}

function CatalogDetails({ catalog }: { catalog: Resolution }) {
  return <>
    <RecordFacts entries={[
      ['Phạm vi hành trình', catalog.trafficScope === 'DOMESTIC' ? 'Nội địa' : 'Quốc tế'],
      ['Đối tượng hành khách', catalog.passengerScope === 'CRUISE_PASSENGER' ? 'Khách du thuyền' : 'Khách du lịch qua cảng'],
      ['Đơn vị tiền tệ', catalog.currency],
    ]}/>
    <div className={styles.review}><TaxDetails tax={catalog.tax} title="Thuế giá vé"/></div>
    {catalog.internalFeeTax && <div className={styles.review}><TaxDetails tax={catalog.internalFeeTax} title="Thuế áp dụng cho phí nội bộ"/></div>}
    <section className={styles.review}>
      <h3>Phí theo từng lượt cảng ({catalog.fees.length})</h3>
      {catalog.fees.length ? <ol>{catalog.fees.map((line, index) => <li key={`${line.stopId ?? 'boundary'}:${line.portId}:${line.event}:${line.effectiveOn}:${index}`}>
        <section className={styles.review}>
          <h4>Lượt {index + 1}: {line.portName} ({line.portCode}) · {eventLabels[line.event]}</h4>
          <RecordFacts entries={[
            ['Ngày áp dụng theo lượt', dateText(line.effectiveOn)],
            ['Tên biểu phí', line.tariff.data.nameVi], ['Mã biểu phí', line.tariff.data.feeCode],
            ['Số tiền biểu phí', money(line.tariff.data.amount, line.tariff.data.currencyCode)],
            ['VAT trong biểu phí', line.tariff.data.vatIncluded ? 'Đã bao gồm VAT' : 'Chưa bao gồm VAT'],
            ['Tiền thuế của lượt', money(line.feeTaxAmount, line.tariff.data.currencyCode)],
            ['Tổng phải trả của lượt', money(line.payableAmount, line.tariff.data.currencyCode)],
            ['Loại nguồn', sourceLabels[line.tariff.data.sourceKind]],
            ['Biểu phí hiệu lực từ', dateText(line.tariff.data.effectiveFrom)],
            ['Ngày ngừng hiệu lực', line.tariff.data.effectiveTo ? `${dateText(line.tariff.data.effectiveTo)} (không bao gồm ngày này)` : 'Chưa có ngày kết thúc'],
            ['Ghi chú áp dụng', line.tariff.data.applicabilityNote], ['Cập nhật nguồn', journeyTime(line.tariff.updatedAt)],
          ]}/>
          <SourceReference reference={line.tariff.data.sourceRef} url={line.tariff.data.sourceUrl}/>
        </section>
      </li>)}</ol> : <p>Chưa có dòng phí cảng trong bản này.</p>}
    </section>
    <section className={styles.review}>
      <h3>Tổng phí cảng mỗi khách</h3>
      <p>{catalog.totalFeePerPassenger === null ? 'Chưa đủ dữ liệu tính tổng.' : money(catalog.totalFeePerPassenger, catalog.currency)}</p>
    </section>
    <section className={styles.review}>
      <h3>Cấu hình cần bổ sung</h3>
      {catalog.blockers.length ? <ul>{catalog.blockers.map((blocker, index) => <li key={`${blocker.code}:${index}`}>
        <p>{blocker.reason}</p>
        <RecordFacts entries={[
          ['Cảng', blocker.portName || blocker.portCode
            ? `${blocker.portName ?? 'Chưa có tên cảng'}${blocker.portCode ? ` (${blocker.portCode})` : ''}`
            : 'Phạm vi chung của hành trình'],
          ['Lượt qua cảng', blocker.event ? eventLabels[blocker.event] : 'Không gắn với một lượt cảng'],
          ['Ngày hiệu lực cần đối chiếu', dateText(blocker.effectiveOn)],
        ]}/>
      </li>)}</ul> : <p>Không có cấu hình cần bổ sung trong bản này.</p>}
    </section>
  </>
}

function SavedTerms({ terms, currency }: { terms: CurrentTerms | null; currency?: string }) {
  const describe = (charge: Charge | null, tax: boolean) => !charge ? 'Chưa có dữ liệu đã lưu'
    : charge.applicability === 'NOT_APPLICABLE' ? 'Không áp dụng'
      : charge.value === null ? 'Chưa có dữ liệu đã lưu' : tax ? percent(charge.value) : money(charge.value, currency)
  return terms ? <dl className={styles.terms}>
    {(['tax', 'portFee'] as const).map(key => <div key={key}>
      <dt>{key === 'tax' ? 'Thuế đã lưu' : 'Phí cảng mỗi khách đã lưu'}</dt>
      <dd>{describe(terms[key], key === 'tax')}
        {terms[key]?.reason && <p>Lý do: {terms[key].reason}</p>}
        {terms[key]?.evidence && <p>Căn cứ: {terms[key].evidence}</p>}
      </dd>
    </div>)}
  </dl> : <p>Không có điều khoản đã lưu trong bản này.</p>
}

type DepartureSaleTermsProps = {
  cruiseId: string; refreshKey: string | number; focusOnMount?: boolean
}

export function DepartureSaleTerms({ cruiseId, refreshKey, focusOnMount }: DepartureSaleTermsProps) {
  const access = useSessionAccess()
  const allowed = access.roles.includes('OPERATIONS_MANAGER') && access.has('CRUISE_PRICING_APPROVE')
  const key = `${access.userId}:${cruiseId}:${refreshKey}:${allowed}`
  const terms = useReadQuery('sale-terms:' + key, useCallback(signal => allowed ? saleTermsApi.readCurrent(cruiseId, signal) : Promise.resolve(null), [allowed, cruiseId]))
  const history = useReadQuery('sale-terms-history:' + key, useCallback(signal => allowed ? saleTermsApi.history(cruiseId, signal) : Promise.resolve(null), [allowed, cruiseId]))
  const section = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focusOnMount && allowed) {
      section.current?.focus({ preventScroll: true })
      section.current?.scrollIntoView({ block: 'start' })
    }
  }, [focusOnMount, allowed, cruiseId])
  if (!allowed) return null
  const data = terms.data
  return <section ref={section} id="departure-sale-terms" tabIndex={-1} aria-label="Điều kiện thương mại mở bán">
    <Panel className={styles.policy}
      title="Điều kiện thương mại mở bán (Thuế & Phí cảng)"
      subtitle="Thuế và phí cảng được lấy từ danh mục dùng chung, chốt khi phê duyệt hồ sơ chuyến.">
      {(terms.loading || terms.refreshing) && <Loading label="Đang tải điều kiện mở bán…"/>}
      {terms.error && <Notice tone="error" title="Chưa tải được điều kiện mở bán">{terms.error.message} <Button tone="secondary" onClick={terms.retry}>Tải lại điều kiện</Button></Notice>}
      {data && !terms.error && <>
        <Badge label={labels[data.status]} tone={data.status === 'APPROVED' ? 'success' : data.status === 'MISSING' ? 'warning' : 'info'}/>
        <p>{data.status === 'READY' ? 'Đã đủ dữ liệu danh mục. Hồ sơ chuyến vẫn cần được phê duyệt.'
          : data.status === 'APPROVED' ? 'Đang hiển thị snapshot thuế và phí cảng đã chốt theo hồ sơ được phê duyệt.'
            : 'Thiếu cấu hình thuế hoặc phí cảng. Đối chiếu các lý do bên dưới; các công việc chuẩn bị khác vẫn có thể tiếp tục.'}</p>
        <p className={styles.version}>Phiên bản {data.revision}{data.reviewedAt ? ` · Xét duyệt lúc ${journeyTime(data.reviewedAt)}` : ''}</p>
        {data.catalog ? <CatalogDetails catalog={data.catalog}/> : <>
          <p>{data.status === 'APPROVED' ? 'Dữ liệu lịch sử legacy: hồ sơ này lưu điều khoản thuế/phí, không có catalog.' : 'Bản này không có dữ liệu catalog hoặc chi tiết blockers để đối chiếu.'}</p>
          <p>Đơn vị tiền tệ: {data.currency}</p>
          <SavedTerms terms={data.terms} currency={data.currency}/>
        </>}
      </>}
      <details className={styles.review}>
        <summary>Lịch sử xét duyệt</summary>
        {(history.loading || history.refreshing) && <Loading label="Đang tải lịch sử…"/>}
        {history.error && <Notice tone="error" title="Chưa tải được lịch sử">{history.error.message} <Button tone="secondary" onClick={history.retry}>Tải lại lịch sử</Button></Notice>}
        {!history.error && history.data && (history.data.length ? <ul>{history.data.map((event, index) => {
          const snapshot = event.evidence.snapshot
          return <li key={`${event.recordedAt}:${index}`}>
            <section className={styles.review}>
              <h3>{historyLabels[event.action] ?? 'Cập nhật'} · Phiên bản {snapshot.revision}</h3>
              <p>{historyStates[snapshot.status]} · {journeyTime(event.recordedAt)}{event.actorId === access.userId ? ' · Bạn' : ''}</p>
              {snapshot.catalog ? <CatalogDetails catalog={snapshot.catalog}/> : <>
                <p>Dữ liệu lịch sử legacy: bản này không có catalog. Hiển thị điều khoản đã lưu.</p>
                <SavedTerms terms={snapshot.terms} currency={snapshot.currency}/>
              </>}
              {event.evidence.reason && <p>Lý do: {event.evidence.reason}</p>}
            </section>
          </li>
        })}</ul> : <p>Chưa có lịch sử.</p>)}
      </details>
    </Panel>
  </section>
}
