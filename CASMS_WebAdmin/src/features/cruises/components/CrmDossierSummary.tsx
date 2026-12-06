import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { journeyTime } from '@/shared/lib/journey-time'
import { Button, Notice, RecordFacts } from '@/shared/ui'
import type { CabinProposal, CrmRead, Forecast, RegulationDocuments, SupplyCosts } from '../api/crm-v3-api'
import type { PlanView } from '../api/mainflow-api'
import type { Selection } from '../api/plan-packages'
import type { CurrentSaleTerms } from '../api/sale-terms'
import { economicsWarnings, formatDecimal, formatMoney, supplyComponents } from '../model/crm-v3-economics'
import { crmV3StatusLabel } from '../model/crm-v3-workflow'
import { saleScopeLabels, type CrmCommercialEvidence } from '../model/crm-commercial-scope'
import { selectCrmCommercialSource } from '../model/commercial-terms'
import type { DepartureSection } from '../model/preparation'
import { CommercialChargeBreakdown } from './CommercialChargeBreakdown'
import { CrmReadFeedback } from './CrmEconomics'
import styles from './CrmV3.module.css'

export type CrmDossierData = {
  sourceCode?: string | null; sourceVersion?: number | null; ship?: string | null
  departure: string; returning: string; capacity: number | null; budgetAmount: string | null
  canReadV3: boolean; canReadEconomics: boolean; historical: boolean; commercial: CrmCommercialEvidence
  forecast: CrmRead<Forecast>; cabins: CrmRead<CabinProposal[]>; regulations: CrmRead<RegulationDocuments>
  fares: CrmRead<Selection>; terms: CrmRead<CurrentSaleTerms>; supplyCosts: CrmRead<SupplyCosts>
}

export function CrmDossierSummary({ section, data, plan, planCurrent, onSection }: {
  section: 'schedule' | 'economics' | 'terms' | 'coordination' | 'regulations'
  data: CrmDossierData; plan: PlanView; planCurrent: boolean
  onSection?: (section: DepartureSection, focus?: string) => void
}) {
  if (data.historical) return null
  const go = (section: DepartureSection, label: string, focus?: string) => onSection
    && <Button tone="secondary" size="compact" onClick={() => onSection(section, focus)}>{label}</Button>
  if (section === 'schedule') return <div className={styles.section}>
    <h3>Lịch trình và tàu hiện tại</h3>
    <RecordFacts entries={[
      ['Tàu', data.ship ?? 'Chưa xác minh'],
      ['Lịch trình nguồn', data.sourceCode ?? 'Chưa có thông tin'],
      ['Phiên bản nguồn', data.sourceVersion ?? 'Chưa có thông tin'],
      ['Khởi hành', journeyTime(data.departure)],
      ['Kết thúc', journeyTime(data.returning)],
    ]} />
    <div>{go('schedule', 'Mở lịch trình')}</div>
  </div>

  if (section === 'economics') {
    const f = data.forecast.data
    const warnings = f && !data.forecast.stale ? economicsWarnings(f, data.capacity, data.budgetAmount) : []
    return <div className={styles.section}>
      <h3>Phương án kinh tế hiện tại</h3>
      {data.canReadEconomics ? <CrmReadFeedback query={data.forecast} label="dự báo hòa vốn" /> : <p>Chưa có quyền xem dự báo.</p>}
      <RecordFacts entries={[
        ['Ngân sách vận hành', formatMoney(data.budgetAmount)],
        ['Chi phí dự toán', formatMoney(f?.projectedCostVnd)],
        ['Khách tối thiểu vận hành', formatDecimal(f?.minimumOperationalPassengers, 'khách')],
        ['Khách cần để hòa vốn', formatDecimal(f?.breakEvenPassengers, 'khách')],
      ]} />
      {warnings.length > 0 && <Notice tone="warning" title="Các mốc cần cân nhắc"><ul>{warnings.map(item => <li key={item}>{item}</li>)}</ul></Notice>}
      <div>{go('overview', 'Mở phương án kinh tế', 'crm-economics')}</div>
    </div>
  }

  if (section === 'terms') {
    const fares = data.fares.data
    const commercialSource = selectCrmCommercialSource({
      planStatus: plan.planStatus,
      historical: data.historical,
      currentTerms: data.terms.data,
      submittedSnapshot: plan.submittedSnapshot,
      submittedRevision: plan.submittedRevision,
    })
    return <div className={styles.section}>
      <h3>{commercialSource.primary.context === 'submitted'
        ? 'Thương mại trong hồ sơ đã trình'
        : commercialSource.primary.context === 'approved'
          ? 'Thương mại đã chốt'
          : 'Thương mại hiện tại'}</h3>
      {commercialSource.primary.context === 'current' && <CrmReadFeedback query={data.terms} label="thuế và phí cảng" />}
      <RecordFacts entries={[
        ['Phương án thương mại', saleScopeLabels[data.commercial.scope]],
      ]} />
      <CommercialChargeBreakdown
        evidence={commercialSource.primary}
        density="compact"
        allowOpsCatalogLinks={false}
      />
      {commercialSource.previousSubmitted && (
        <details>
          <summary>Bằng chứng thuế và phí cảng của lần trình trước</summary>
          <CommercialChargeBreakdown
            evidence={commercialSource.previousSubmitted}
            density="compact"
            allowOpsCatalogLinks={false}
          />
        </details>
      )}
      {data.canReadV3 && <>
        <CrmReadFeedback query={data.cabins} label="giá phòng hiện tại" />
        {data.cabins.data?.length ? <ul>{data.cabins.data.map(row => <li key={row.cabinType}>
          {cabinTypeLabel(row.cabinType)} · {row.stale ? 'Giá cần rà soát' : formatMoney(row.enteredRoomAmountVnd ?? row.proposedRoomAmountVnd)}
        </li>)}</ul> : data.cabins.data && <p>Chưa có loại phòng được ghi nhận.</p>}
      </>}
      {data.commercial.scope === 'WHOLE_CRUISE' && plan.unifiedPackageReview && <>
        <CrmReadFeedback query={data.fares} label="gói chính thức" />
        {fares && (fares.selections.length ? <ul>{fares.selections.map(choice => {
          const offer = fares.offers.find(row => row.product.offer.id === choice.offerId)
          const price = offer?.product.prices.find(row => row.id === choice.priceRevisionId)
          const current = offer?.planEligibility.eligible && offer.eligiblePriceRevisionId === choice.priceRevisionId
          return <li key={choice.offerId}>
            {offer?.product.template.version.name ?? 'Gói không còn trong danh mục'}
            {price ? ` · Giá phiên bản ${price.revisionNumber}` : ''}{current ? '' : ' · Cần đối chiếu'}
          </li>
        })}</ul> : <p>Chưa chọn gói chính thức.</p>)}
      </>}
      <div>{go('fare-packages', 'Mở Gói và giá', 'crm-commercial-scope')}</div>
    </div>
  }

  if (section === 'coordination') {
    const request = plan.staffingApproval
    const costs = data.supplyCosts.data
    return <div className={styles.section}>
      <h3>Tiến độ chuẩn bị hiện tại</h3>
      <p>{!planCurrent ? 'Chưa xác minh tiến độ hiện hành' : request?.workflowVersion === 'V3' ? crmV3StatusLabel(request.status)
        : request ? 'Xem yêu cầu hiện hành trong Phối hợp chuyến.' : 'Chưa có yêu cầu chuẩn bị hiện hành.'}</p>
      {data.canReadEconomics && <>
        <CrmReadFeedback query={data.supplyCosts} label="giá vốn nguồn cung" />
        {costs && (costs.status === 'NO_SELECTIONS' ? <p>Chưa ghi nhận lựa chọn nguồn cung.</p> : <>
          {costs.status === 'INCOMPLETE' && <p>{costs.missingPriceCount} lựa chọn còn thiếu giá vốn.</p>}
          {costs.totals.length > 0 && <ul>{costs.totals.map(row => <li key={`${row.component}:${row.currency}`}>
            {supplyComponents[row.component] ?? 'Cấu phần chưa xác định'} · {formatMoney(row.amount, row.currency)}
          </li>)}</ul>}
        </>)}
      </>}
      <div>{go('staff', 'Mở Phối hợp chuyến', 'crm-coordination')}</div>
    </div>
  }

  const rules = data.regulations.data
  return <div className={styles.section}>
    <h3>Quy định đang áp dụng</h3>
    {data.canReadV3 ? <CrmReadFeedback query={data.regulations} label="quy định áp dụng" /> : <p>Chưa có quyền xem văn bản theo chuyến.</p>}
    {rules && <>
      <p>{rules.privateContent ? `Quy định riêng phiên bản ${rules.privateRevision}` : 'Chưa có nội dung quy định riêng.'}</p>
      {rules.documents.length ? <ul>{rules.documents.map(doc => <li key={doc.id}>{doc.titleVi} · Phiên bản {doc.version}</li>)}</ul>
        : <p>Chưa ghi nhận văn bản chung áp dụng cho chuyến.</p>}
    </>}
    <div>{go('fare-packages', 'Mở quy định áp dụng', 'crm-regulation-documents')}</div>
  </div>
}
