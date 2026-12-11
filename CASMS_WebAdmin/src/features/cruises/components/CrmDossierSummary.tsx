import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { journeyTime } from '@/shared/lib/journey-time'
import { Button, Notice, RecordFacts, SafeMarkdown } from '@/shared/ui'
import type { CabinProposal, CrmRead, Forecast, RegulationDocuments, SupplyCosts } from '../api/crm-v3-api'
import type { PlanView } from '../api/mainflow-api'
import type { Selection } from '../api/plan-packages'
import type { CurrentSaleTerms } from '../api/sale-terms'
import { decimalText, economicsWarnings, forecastModeLabel, formatDecimal, formatEconomicsBlocker, formatEconomicsWarning, formatMoney, formatPercent, supplyComponents } from '../model/crm-v3-economics'
import { crmV3StatusLabel } from '../model/crm-v3-workflow'
import { saleScopeLabels, type CrmCommercialEvidence } from '../model/crm-commercial-scope'
import { selectCrmCommercialSource } from '../model/commercial-terms'
import { HISTORICAL_UNAVAILABLE_CRM_COPY, selectCruiseRegulationSource } from '../model/cruise-regulation-evidence'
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
    const effectiveBudget = data.budgetAmount ?? (f?.effectiveOperatingBudgetVnd != null ? decimalText(f.effectiveOperatingBudgetVnd) : null)
    const effectiveMinPax = f?.effectiveMinimumOperationalPassengers ?? f?.minimumOperationalPassengers ?? null
    const localWarnings = f && !data.forecast.stale ? economicsWarnings(f, data.capacity, effectiveBudget) : []
    const backendWarnings = f && !data.forecast.stale ? (f.warnings ?? []).map(formatEconomicsWarning) : []
    const warnings = Array.from(new Set([...backendWarnings, ...localWarnings]))
    const forecastBlockers = f && !data.forecast.stale ? (f.blockers ?? []) : []
    return <div className={styles.section}>
      <h3>Phương án kinh tế hiện tại</h3>
      {data.canReadEconomics ? <CrmReadFeedback query={data.forecast} label="dự toán kinh tế" /> : <p>Chưa có quyền xem dự toán.</p>}
      <RecordFacts entries={[
        ['Ngân sách vận hành', effectiveBudget ? `${formatMoney(effectiveBudget)} (${forecastModeLabel(f?.operatingBudgetMode)})` : 'Chưa xác định'],
        ...(f?.totalRevenueVnd != null ? [['Doanh thu dự kiến', formatMoney(f.totalRevenueVnd)] as [string, string]] : []),
        ['Chi phí dự kiến', formatMoney(f?.projectedCostVnd)],
        ...(f?.projectedProfitVnd != null ? [['Lợi nhuận dự kiến', formatMoney(f.projectedProfitVnd)] as [string, string]] : []),
        ...(f?.profitMarginPercent != null ? [['Tỷ suất lợi nhuận', formatPercent(f.profitMarginPercent)] as [string, string]] : []),
        ...(f?.plannedRoomsTotal != null ? [['Cơ cấu phòng dự kiến', `${formatDecimal(f.plannedRoomsTotal, 'phòng')} (${forecastModeLabel(f.roomMixMode)})`] as [string, string]] : []),
        ...(f?.effectivePackageCount != null ? [['Dự kiến bán gói dịch vụ', `${formatDecimal(f.effectivePackageCount, 'gói')} (${forecastModeLabel(f.packageForecastMode)})`] as [string, string]] : []),
        ...(f?.derivedAvgOccupancy != null ? [['Công suất bình quân', `${formatDecimal(f.derivedAvgOccupancy)} khách/phòng`] as [string, string]] : []),
        ['Khách tối thiểu vận hành', effectiveMinPax == null ? 'Chưa xác định' : `${formatDecimal(effectiveMinPax, 'khách')} (${forecastModeLabel(f?.minPassengersMode)})`],
        ['Điểm hòa vốn', formatDecimal(f?.breakEvenPassengers, 'khách')],
      ]} />
      {forecastBlockers.length > 0 && (
        <Notice tone="warning" title="Điều kiện kinh tế cần xử lý">
          <ul>{forecastBlockers.map(code => <li key={code}>{formatEconomicsBlocker(code)}</li>)}</ul>
        </Notice>
      )}
      {warnings.length > 0 && <Notice tone="warning" title="Các mốc cần cân nhắc"><ul>{warnings.map(item => <li key={item}>{item}</li>)}</ul></Notice>}
      <div>{go('overview', 'Mở dự toán kinh tế', 'crm-economics')}</div>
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

  const regulationEvidence = selectCruiseRegulationSource({
    planStatus: plan.planStatus,
    historical: data.historical,
    currentDocs: data.regulations.data,
    submittedSnapshot: plan.submittedSnapshot,
    submittedRevision: plan.submittedRevision,
  })
  const rules = data.regulations.data

  if (regulationEvidence.mode === 'unavailable') {
    return <div className={styles.section}>
      <h3>{regulationEvidence.heading}</h3>
      <Notice tone="warning" title={regulationEvidence.badgeLabel}>
        <p>{regulationEvidence.contextNote}</p>
      </Notice>
      <div>{go('regulations', 'Mở quy định áp dụng', 'crm-regulation-documents')}</div>
    </div>
  }

  if ((regulationEvidence.mode === 'submitted' || regulationEvidence.mode === 'approved' || regulationEvidence.mode === 'historical')
    && regulationEvidence.submitted && regulationEvidence.submittedResolution) {
    const { submitted, submittedResolution } = regulationEvidence
    return <div className={styles.section}>
      <h3>{regulationEvidence.heading}</h3>
      <p className={styles.muted}>{regulationEvidence.contextNote}</p>
      {submitted.privateRegulation.state === 'present' ? (
        <div>
          <p><strong>Quy định riêng (Phiên bản {submitted.privateRegulation.revision})</strong></p>
          <SafeMarkdown content={submitted.privateRegulation.content} emptyLabel="Hồ sơ không có nội dung quy định riêng." />
        </div>
      ) : (
        <p>Hồ sơ đã lưu không ghi nhận nội dung quy định riêng.</p>
      )}
      {submittedResolution.total > 0 ? (
        <>
          <p>
            Văn bản chính sách chung: {submittedResolution.total} tham chiếu · Đã đối chiếu {submittedResolution.resolved.length} · Chưa đọc lại được {submittedResolution.unresolvedIds.length}
          </p>
          {submittedResolution.resolved.length > 0 && (
            <ul>
              {submittedResolution.resolved.map(doc => (
                <li key={doc.id}>
                  {doc.titleVi}{doc.documentCode ? ` (${doc.documentCode})` : ''} · Phiên bản {doc.version}
                </li>
              ))}
            </ul>
          )}
          {submittedResolution.unresolvedIds.length > 0 && (
            <Notice tone="warning" title={HISTORICAL_UNAVAILABLE_CRM_COPY}>
              <p>Một số phiên bản văn bản đã lưu không thể đọc trực tiếp bằng quyền hiện tại.</p>
            </Notice>
          )}
        </>
      ) : (
        <p>Hồ sơ đã lưu không ghi nhận văn bản chính sách chung nào.</p>
      )}
      {submitted.structuredRules.state === 'present' && submitted.structuredRules.rows.length > 0 && (
        <p>Quy tắc vận hành có cấu trúc trong hồ sơ: {submitted.structuredRules.rows.length} quy tắc.</p>
      )}
      <div>{go('regulations', 'Mở quy định áp dụng', 'crm-regulation-documents')}</div>
    </div>
  }

  return <div className={styles.section}>
    <h3>{regulationEvidence.heading}</h3>
    {data.canReadV3 ? <CrmReadFeedback query={data.regulations} label="quy định áp dụng" /> : <p>Chưa có quyền xem văn bản theo chuyến.</p>}
    {rules && <>
      {rules.privateContent ? (
        <div>
          <p><strong>Quy định riêng (Phiên bản {rules.privateRevision})</strong></p>
          <SafeMarkdown content={rules.privateContent} />
        </div>
      ) : (
        <p>Chưa có nội dung quy định riêng.</p>
      )}
      {rules.documents.length ? <ul>{rules.documents.map(doc => <li key={doc.id}>
        {doc.titleVi}{doc.documentCode ? ` (${doc.documentCode})` : ''} · Phiên bản {doc.version}
      </li>)}</ul>
        : <p>Chưa ghi nhận văn bản chung áp dụng cho chuyến.</p>}
    </>}
    {regulationEvidence.previousSubmitted && (
      <details>
        <summary>
          Đối chiếu quy định của lần trình trước
          {regulationEvidence.previousSubmitted.revision != null ? ` (Bản #${regulationEvidence.previousSubmitted.revision})` : ''}
        </summary>
        {regulationEvidence.previousSubmitted.snapshot.privateRegulation.state === 'present' ? (
          <SafeMarkdown
            content={regulationEvidence.previousSubmitted.snapshot.privateRegulation.content}
            emptyLabel="Lần trình trước không có nội dung quy định riêng."
          />
        ) : (
          <p>Lần trình trước không ghi nhận quy định riêng.</p>
        )}
        <p>
          Văn bản chính sách chung lần trình trước: {regulationEvidence.previousSubmitted.resolution.total} tham chiếu
          {regulationEvidence.previousSubmitted.resolution.unresolvedIds.length > 0
            ? ` (${regulationEvidence.previousSubmitted.resolution.unresolvedIds.length} phiên bản chưa đọc lại được bằng quyền hiện tại)`
            : ''}
        </p>
      </details>
    )}
    <div>{go('regulations', 'Mở quy định áp dụng', 'crm-regulation-documents')}</div>
  </div>
}
