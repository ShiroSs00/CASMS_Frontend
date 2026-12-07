import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { routes } from '@/shared/routing'
import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, Button, ButtonLink, Loading, Notice, PageHeader, Panel, RecordFacts, Tabs, UnsavedForms } from '@/shared/ui'
import { useCruiseDetail } from '../hooks/useCruiseDetail'
import { usePlanQuery } from '../hooks/usePlanQuery'
import { usePageActivation } from '@/shared/lib/usePageActivation'
import { cruiseStatusLabels } from '../model/cruise-view'
import { cruiseListReturn, type DepartureSection } from '../model/preparation'
import { planReviewStates } from '../model/plan-review'
import { preparationApi, formatOperatingBudget, type OperatingBudget as Budget } from '../api/preparation-api'
import { crmV3Api } from '../api/crm-v3-api'
import { planPackages } from '../api/plan-packages'
import { saleTermsApi } from '../api/sale-terms'
import {
  isInitialPlanSubmission,
  saleScopeLabels,
  submittedSaleScope,
  supportsCommercialScope,
  type SaleScope,
} from '../model/crm-commercial-scope'
import { selectCrmCommercialSource } from '../model/commercial-terms'
import { CruiseFrame } from './CruiseUI'
import { OperatingBudget } from './OperatingBudget'
import { PlanSnapshot } from './PlanSnapshot'
import { CruisePlanReview } from './CruisePlanReview'
import { CrmCommercialPackages, FrozenPlanPackages } from './PlanPackageSelection'
import { CommercialChargeBreakdown } from './CommercialChargeBreakdown'
import { CrmCommercialScope } from './CrmCommercialScope'
import { DepartureScheduleRead } from './DepartureData'
import { DepartureDelayHistory } from './DepartureDelayHistory'
import { CrmEconomics, CrmReadFeedback } from './CrmEconomics'
import { CrmCabinRateProposals } from './CrmCabinRateProposals'
import { CrmRegulationDocuments } from './CrmRegulationDocuments'
import { CrmCoordination } from './CrmCoordination'
import { CrmProgramResults } from './CrmProgramResults'
import styles from './CrmCruiseWorkspace.module.css'

type Tab = 'overview' | 'schedule' | 'coordination' | 'packages' | 'regulations' | 'dossier'
function crmTab(section: string | null, review: boolean, focus: string | null): Tab {
  if (review || section === 'preparation') return 'dossier'
  if (section === 'schedule' || section === 'changes') return 'schedule'
  if (section === 'resources' || focus === 'crm-regulation-documents') return 'regulations'
  if (section === 'fare-packages') return 'packages'
  if (section === 'program' || section === 'staff' || section === 'handoff') return 'coordination'
  return 'overview'
}
const sections: Record<Tab, DepartureSection> = {
  overview: 'overview',
  schedule: 'schedule',
  coordination: 'staff',
  packages: 'fare-packages',
  regulations: 'resources',
  dossier: 'preparation',
}

/** CRM composes planning and coordination; department editors remain in their workspaces. */
export const CrmCruiseWorkspace: (props: { renderRegulationAssignment?: (id: string, onSaved: () => void) => ReactNode }) => ReactNode = function CrmCruiseWorkspace() {
  const { cruiseId = '' } = useParams()
  const access = useSessionAccess()
  const [params, setParams] = useSearchParams()
  const { state, refresh } = useCruiseDetail(cruiseId, 'crm')
  const [epoch, setEpoch] = useState(0)
  const [resultsOpen, setResultsOpen] = useState(params.get('section') === 'program' || params.has('result'))
  const [proposedScope, setProposedScope] = useState<SaleScope>('WHOLE_CRUISE')
  const tab = crmTab(params.get('section'), params.get('step') === 'review', params.get('focus'))
  const [visited, setVisited] = useState<Tab[]>([tab])
  if (!visited.includes(tab)) setVisited([...visited, tab])

  const liveBudget = Boolean(state.data && !['COMPLETED', 'CANCELLED'].includes(state.data.cruise.status))
  const canReadV3 = access.has('CRUISE_PREPARATION_SUBMIT')
  const liveV3 = liveBudget && canReadV3
  const needsSupply = liveV3 && (visited.includes('overview') || visited.includes('coordination') || visited.includes('dossier'))
  const needsCabins = liveV3 && (visited.includes('overview') || visited.includes('packages') || visited.includes('dossier'))
  const needsProgram = liveV3 && (resultsOpen || params.get('section') === 'program')
  const needsCommercial = liveBudget && (visited.includes('packages') || visited.includes('dossier'))
  const needsRegulations = liveV3 && (visited.includes('regulations') || visited.includes('dossier'))

  const budget = useReadQuery(
    `crm-budget:${cruiseId}:${epoch}:${liveBudget}`,
    useCallback(signal => (liveBudget ? preparationApi.operatingBudget(cruiseId, signal) : Promise.resolve(null)), [cruiseId, liveBudget]),
    `crm-budget:${cruiseId}`,
  )
  const supplyCosts = useReadQuery(
    `crm-supply-costs:${cruiseId}:${epoch}:${needsSupply}`,
    useCallback(signal => (needsSupply ? crmV3Api.supplyCosts(cruiseId, signal) : Promise.resolve(null)), [cruiseId, needsSupply]),
    `crm-supply-costs:${cruiseId}`,
  )
  const cabinProposals = useReadQuery(
    `crm-cabin-rates:${cruiseId}:${epoch}:${needsCabins}`,
    useCallback(signal => (needsCabins ? crmV3Api.cabinProposals(cruiseId, signal) : Promise.resolve(null)), [cruiseId, needsCabins]),
    `crm-cabin-rates:${cruiseId}`,
  )
  const program = useReadQuery(
    `crm-program-results:${cruiseId}:${epoch}:${needsProgram}`,
    useCallback(signal => (needsProgram ? crmV3Api.programResults(cruiseId, signal) : Promise.resolve(null)), [cruiseId, needsProgram]),
    `crm-program-results:${cruiseId}`,
  )
  const terms = useReadQuery(
    `crm-sale-terms:${cruiseId}:${epoch}:${needsCommercial}`,
    useCallback(signal => (needsCommercial ? saleTermsApi.readCurrent(cruiseId, signal) : Promise.resolve(null)), [cruiseId, needsCommercial]),
    `crm-sale-terms:${cruiseId}`,
  )
  const fares = useReadQuery(
    `crm-fares:${cruiseId}:${epoch}:${needsCommercial}`,
    useCallback(signal => (needsCommercial ? planPackages(cruiseId, signal) : Promise.resolve(null)), [cruiseId, needsCommercial]),
    `crm-fares:${cruiseId}`,
  )
  const regulations = useReadQuery(
    `crm-regulations:${cruiseId}:${epoch}:${needsRegulations}`,
    useCallback(signal => (needsRegulations ? crmV3Api.regulations(cruiseId, signal) : Promise.resolve(null)), [cruiseId, needsRegulations]),
    `crm-regulations:${cruiseId}`,
  )
  const plan = usePlanQuery(cruiseId, String(epoch), access.has('CRUISE_READ'))

  const reload = () => {
    setEpoch(value => value + 1)
    plan.retry()
    void refresh()
  }
  const refreshCommercial = () => {
    fares.retry()
    terms.retry()
    cabinProposals.retry()
    plan.retry()
  }
  usePageActivation(reload, Boolean(cruiseId), ['STAFFING_', 'CRUISE_'])

  const onSection = (section: DepartureSection, focus?: string) => {
    const next = new URLSearchParams(params)
    next.set('section', section)
    next.delete('step')
    next.delete('stage')
    if (focus) next.set('focus', focus)
    else next.delete('focus')
    setParams(next, { preventScrollReset: true })
  }
  const focusId = params.get('focus')
  const detailLoaded = Boolean(state.data)
  useEffect(() => {
    if (!focusId || !detailLoaded || !['crm-budget', 'crm-economics', 'crm-room-rates', 'crm-regulation-documents', 'crm-program-results', 'crm-coordination'].includes(focusId)) return
    const target = document.getElementById(focusId === 'crm-coordination' ? 'crm-cruise-panel-coordination' : focusId)
    if (target) {
      target.tabIndex = -1
      target.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'start' })
    }
  }, [focusId, tab, detailLoaded])

  const showResults = () => {
    setResultsOpen(true)
    onSection('program', 'crm-program-results')
  }
  const showBudget = () => onSection('overview', 'crm-budget')

  if (!state.data) {
    return (
      <CruiseFrame>
        {state.status === 'error' ? (
          <Notice title="Chưa mở được chuyến khởi hành" tone="error">
            <p>{state.error}</p>
            <Button onClick={reload}>Thử lại</Button>
          </Notice>
        ) : (
          <Loading label="Đang tải chuyến khởi hành…" />
        )}
      </CruiseFrame>
    )
  }

  const detail = state.data
  const cruise = detail.cruise
  const historical = cruise.status === 'COMPLETED' || cruise.status === 'CANCELLED'
  const verified = state.status === 'ready' && !plan.loading && !plan.refreshing && !plan.error && Boolean(plan.data)
  const editable = verified && cruise.status === 'DRAFT' && Boolean(plan.data && ['DRAFT', 'WITHDRAWN', 'REVISION_REQUESTED'].includes(plan.data.planStatus))
  const refreshKey = `${epoch}:${cruise.revision}`
  const canEditV3 = editable && access.canDo('CRUISE_PREPARATION_SUBMIT')
  const submitted = Boolean(plan.data && ['SUBMITTED', 'APPROVED'].includes(plan.data.planStatus))
  const preparing = Boolean(plan.data && isInitialPlanSubmission(plan.data.planStatus))
  const commercialSupported = supportsCommercialScope(plan.data)
  const savedScope = submittedSaleScope(plan.data?.submittedSnapshot)
  const scope: SaleScope = savedScope ?? (commercialSupported ? proposedScope : 'WHOLE_CRUISE')
  const isV3Commercial = commercialSupported || plan.data?.staffingApproval?.workflowVersion === 'V3'
  const hasLegacyFareSelections = (fares.data?.selections.length ?? 0) > 0

  return <CruiseFrame><UnsavedForms><div className={styles.workspace}>
    <PageHeader title={cruise.cruiseName} breadcrumbItems={[{ label: 'Chuyến khởi hành', to: cruiseListReturn(params.get('returnTo')) }]} actions={<>
      <ButtonLink tone="secondary" to={cruiseListReturn(params.get('returnTo'))}>Danh sách chuyến</ButtonLink>
      {editable && access.canDo('CRUISE_UPDATE_DRAFT') && <ButtonLink to={routes.cruiseManagement.cruises.edit(cruiseId, { returnTo: routes.cruiseManagement.cruises.detail(cruiseId, Object.fromEntries(params.entries())) })}>Chỉnh sửa chuyến</ButtonLink>}
    </>} />
    <section className={styles.cruiseIdentity} aria-label="Thông tin chuyến khởi hành">
      <div className={styles.identityStatus}>
        <strong>{cruise.cruiseCode}</strong>
        <Badge label={cruiseStatusLabels[cruise.status]} tone={historical ? 'neutral' : 'info'} />
        {historical && <Badge label="Bản lịch sử · Chỉ xem" tone="neutral" />}
        {plan.data && !plan.error && <Badge label={planReviewStates[plan.data.planStatus].title} tone={planReviewStates[plan.data.planStatus].tone} />}
      </div>
      <dl className={styles.identityFacts}>
        <div><dt>Tàu</dt><dd>{detail.ship?.shipName ?? (cruise.shipId ? 'Chưa xác minh được tàu' : 'Chưa chọn tàu')}</dd></div>
        <div><dt>Khởi hành</dt><dd>{journeyTime(cruise.departureDatetime)}</dd></div>
        <div><dt>Kết thúc</dt><dd>{journeyTime(cruise.returnDatetime)}</dd></div>
        <div><dt>Khách dự kiến</dt><dd>{cruise.expectedPassengerCount == null ? 'Chưa thiết lập' : `${cruise.expectedPassengerCount} khách`}</dd></div>
      </dl>
    </section>
    {state.status === 'error' && <Notice title="Chưa cập nhật được thông tin chuyến" tone="error"><p>{state.error}</p><Button onClick={reload}>Tải lại</Button></Notice>}
    {plan.error && <Notice title="Chưa xác minh được trạng thái hồ sơ" tone="error"><p>{plan.error.message}</p><Button onClick={plan.retry}>Thử lại</Button></Notice>}
    <Tabs
      id="crm-cruise"
      label="Nội dung chuyến khởi hành"
      value={tab}
      onChange={next => onSection(sections[next])}
      items={[
        { key: 'overview', label: 'Tổng quan' },
        { key: 'schedule', label: 'Lịch trình' },
        { key: 'coordination', label: 'Phối hợp chuyến' },
        { key: 'packages', label: 'Gói và giá' },
        { key: 'regulations', label: 'Quy định' },
        { key: 'dossier', label: 'Hồ sơ xét duyệt' },
      ]}
    />
    {visited.includes('overview') && <section hidden={tab !== 'overview'} role="tabpanel" id="crm-cruise-panel-overview" aria-labelledby="crm-cruise-tab-overview" className={styles.panel}>
      <div className={styles.overviewGrid}>
        <section className={styles.overviewSection}>
          <h2>Tàu được chọn</h2>
          <RecordFacts entries={[['Tàu', detail.ship?.shipName ?? 'Chưa xác minh'], ['Sức chứa', detail.ship?.totalCapacity == null ? 'Chưa xác minh' : `${detail.ship.totalCapacity} khách`]]} />
          {editable && ['CRUISE_ASSIGN_SHIP', 'CRUISE_CHANGE_SHIP'].some(permission => access.canDo(permission)) && (
            <ButtonLink tone="secondary" to={routes.cruiseManagement.cruises.edit(cruiseId, { returnTo: routes.cruiseManagement.cruises.detail(cruiseId, Object.fromEntries(params.entries())) })}>
              Chọn hoặc đổi tàu
            </ButtonLink>
          )}
        </section>
        <div id="crm-budget" tabIndex={-1} className={styles.overviewSection}>
          <CrmBudget query={budget} cruiseId={cruiseId} editable={editable} onChanged={reload} historical={historical} snapshot={plan.data?.submittedSnapshot} />
        </div>
        <section className={styles.overviewSection}>
          <h2>Lịch trình nguồn</h2>
          <p>{cruise.sourceTripCode ?? 'Chưa có thông tin nguồn'}{cruise.sourceVersionNumber != null ? ` · Phiên bản ${cruise.sourceVersionNumber}` : ''}</p>
          {cruise.sourceTripId && cruise.sourceVersionId && (
            <ButtonLink tone="secondary" to={`${routes.cruiseManagement.trips.list()}/${encodeURIComponent(cruise.sourceTripId)}/schedule?${new URLSearchParams({ versionId: cruise.sourceVersionId, returnTo: routes.cruiseManagement.cruises.detail(cruiseId) })}`}>
              Xem lịch trình mẫu
            </ButtonLink>
          )}
        </section>
        <section className={styles.overviewSection}>
          <h2>Bước tiếp theo</h2>
          <p>{historical ? 'Chuyến đã kết thúc hoặc đã hủy; dữ liệu ở chế độ chỉ xem.' : plan.data?.planStatus === 'APPROVED' ? 'Hồ sơ đã được phê duyệt. Theo dõi trạng thái mở bán tại Hồ sơ xét duyệt.' : 'Hoàn thiện nhân lực, kinh tế và điều kiện thương mại trước khi nộp hồ sơ xét duyệt.'}</p>
          <Button tone="secondary" autoWidth onClick={() => onSection('preparation')}>Mở hồ sơ xét duyệt</Button>
        </section>
      </div>
      {!historical && canReadV3 && (
        <CrmEconomics
          anchorId="crm-economics"
          cruiseId={cruiseId}
          refreshKey={refreshKey}
          canEdit={canEditV3 && !budget.stale && budget.data?.canEdit === true}
          onChanged={reload}
          shipId={cruise.shipId}
          shipCapacity={detail.ship?.totalCapacity ?? null}
          expectedPassengers={cruise.expectedPassengerCount}
          budgetQuery={budget}
          supplyCostsQuery={supplyCosts}
          cabinProposalsQuery={cabinProposals}
          isV3Workflow={isV3Commercial}
          onBudget={showBudget}
        />
      )}
    </section>}
    {visited.includes('schedule') && <section hidden={tab !== 'schedule'} role="tabpanel" id="crm-cruise-panel-schedule" aria-labelledby="crm-cruise-tab-schedule" className={styles.panel}>
      <DepartureScheduleRead cruise={cruise} readOnly presentation="crm" toolbarAction={<Button tone="text" onClick={showResults}>Xem kết quả chương trình</Button>} />
      <DepartureDelayHistory id={cruiseId} userId={access.userId ?? ''} refreshKey={epoch} />
    </section>}
    {visited.includes('coordination') && <section hidden={tab !== 'coordination'} role="tabpanel" id="crm-cruise-panel-coordination" aria-labelledby="crm-cruise-tab-coordination" className={styles.panel}>
      {historical ? (
        <Panel title="Kết quả phối hợp lịch sử">
          <p>Chuyến đã kết thúc hoặc đã hủy. Xem tóm tắt bằng chứng phối hợp trong hồ sơ đã nộp.</p>
          {plan.data?.submittedSnapshot != null ? (
            <Button autoWidth onClick={() => onSection('preparation')}>Xem hồ sơ đã gửi</Button>
          ) : (
            <p>Chưa có dữ liệu lịch sử được xác minh.</p>
          )}
        </Panel>
      ) : (
        <CrmCoordination
          budget={budget}
          plan={plan}
          providedSupplyCosts={supplyCosts}
          onBudget={showBudget}
          onResults={showResults}
          onDossier={() => onSection('preparation')}
          cruiseId={cruiseId}
          refreshKey={refreshKey}
          editable={canEditV3}
          onChanged={reload}
        />
      )}
      {!historical && (resultsOpen || params.get('section') === 'program') ? <CrmProgramResults query={program} /> : null}
    </section>}
    {visited.includes('packages') && <section hidden={tab !== 'packages'} role="tabpanel" id="crm-cruise-panel-packages" aria-labelledby="crm-cruise-tab-packages" className={styles.panel}>
      {(historical || submitted) ? (
        plan.data?.submittedSnapshot != null ? (
          <>
            <p>Phương án {plan.data.planStatus === 'APPROVED' ? 'đã duyệt' : 'đã trình'} · {saleScopeLabels[scope]}</p>
            <FrozenPlanPackages snapshot={plan.data.submittedSnapshot} showTermsSummary={false} />
            <Panel title="Thuế và phí cảng trong hồ sơ">
              <CommercialChargeBreakdown
                evidence={selectCrmCommercialSource({
                  planStatus: plan.data.planStatus,
                  historical,
                  currentTerms: terms.data,
                  submittedSnapshot: plan.data.submittedSnapshot,
                  submittedRevision: plan.data.submittedRevision,
                }).primary}
                allowOpsCatalogLinks={false}
              />
            </Panel>
            <PlanSnapshot snapshot={plan.data.submittedSnapshot} audience="crm" section="cabin-rates" />
          </>
        ) : (
          <Notice title="Chưa có bản gói và giá đã gửi">Hồ sơ hiện không có dữ liệu thương mại đã trình để đối chiếu.</Notice>
        )
      ) : isV3Commercial ? (
        <>
          {canReadV3 && (
            <CrmCabinRateProposals
              anchorId="crm-room-rates"
              cruiseId={cruiseId}
              refreshKey={refreshKey}
              canEdit={canEditV3}
              onChanged={() => { cabinProposals.retry(); plan.retry() }}
              providedQuery={cabinProposals}
            />
          )}
          <Panel title="Thuế và phí cảng áp dụng">
            <CrmReadFeedback query={terms} label="thuế và phí cảng" />
            {terms.data && (
              <CommercialChargeBreakdown
                evidence={selectCrmCommercialSource({
                  planStatus: plan.data?.planStatus ?? 'DRAFT',
                  historical: false,
                  currentTerms: terms.data,
                  submittedSnapshot: null,
                  submittedRevision: null,
                }).primary}
                allowOpsCatalogLinks={false}
              />
            )}
          </Panel>
          {hasLegacyFareSelections && plan.data && (
            <CrmCommercialPackages
              cruiseId={cruiseId}
              scope="CABIN_ONLY"
              query={fares}
              terms={terms}
              refreshKey={String(cruise.revision)}
              readOnly={!editable}
              onSaved={refreshCommercial}
            />
          )}
        </>
      ) : (
        <>
          {preparing && (
            <CrmCommercialScope
              value={scope}
              onChange={setProposedScope}
              locked={!editable || !preparing}
              cabinAvailable={commercialSupported && !terms.stale && terms.data?.currency === 'VND'}
              reason={
                !commercialSupported
                  ? 'Bán phòng độc lập áp dụng cho chuyến dùng quy trình chuẩn bị mới.'
                  : terms.stale || !terms.data
                    ? 'Chưa xác minh được tiền tệ dùng cho phương án bán.'
                    : terms.data.currency !== 'VND'
                      ? 'Bán phòng độc lập áp dụng cho chuyến dùng VND.'
                      : undefined
              }
            />
          )}
          {plan.data && (
            <CrmCommercialPackages
              cruiseId={cruiseId}
              scope={scope}
              query={fares}
              terms={terms}
              refreshKey={String(cruise.revision)}
              readOnly={!editable}
              onSaved={refreshCommercial}
            />
          )}
          {canReadV3 && (
            <CrmCabinRateProposals
              anchorId="crm-room-rates"
              cruiseId={cruiseId}
              refreshKey={refreshKey}
              canEdit={canEditV3}
              onChanged={() => { cabinProposals.retry(); plan.retry() }}
              providedQuery={cabinProposals}
            />
          )}
        </>
      )}
    </section>}
    {visited.includes('regulations') && <section hidden={tab !== 'regulations'} role="tabpanel" id="crm-cruise-panel-regulations" aria-labelledby="crm-cruise-tab-regulations" className={styles.panel}>
      <CrmRegulationDocuments
        anchorId="crm-regulation-documents"
        cruiseId={cruiseId}
        query={regulations}
        canRead={canReadV3}
        canEdit={canEditV3}
        planStatus={plan.data?.planStatus}
        submittedSnapshot={plan.data?.submittedSnapshot}
        submittedRevision={plan.data?.submittedRevision}
        historical={historical}
        onChanged={() => { regulations.retry(); plan.retry() }}
      />
    </section>}
    {visited.includes('dossier') && <section hidden={tab !== 'dossier'} role="tabpanel" id="crm-cruise-panel-dossier" aria-labelledby="crm-cruise-tab-dossier" className={styles.panel}>
      <CruisePlanReview
        providedBudget={budget}
        providedSupplyCosts={supplyCosts}
        providedCabinProposals={cabinProposals}
        providedTerms={terms}
        providedRegulations={regulations}
        cruiseId={cruiseId}
        itineraryMode={cruise.itineraryMode}
        refreshKey={refreshKey}
        mode="dossier"
        packageSelectionPlacement="external"
        historical={historical}
        readOnly={historical || !verified}
        onSection={onSection}
        onChanged={reload}
      />
    </section>}
  </div></UnsavedForms></CruiseFrame>
}

function CrmBudget({ cruiseId, query, editable, onChanged, historical, snapshot }: {
  cruiseId: string
  query: { data: Budget | null; loading: boolean; refreshing?: boolean; error: Error | null; retry: () => void }
  editable: boolean
  onChanged: () => void
  historical: boolean
  snapshot: unknown
}) {
  if (historical) {
    const source = snapshot && typeof snapshot === 'object' && 'cruise' in snapshot ? snapshot.cruise : null
    const amount = source && typeof source === 'object' && 'operating_budget_vnd' in source ? source.operating_budget_vnd : null
    return (
      <>
        <h2>Ngân sách trong hồ sơ đã gửi</h2>
        <p>{typeof amount === 'string' && /^[1-9][0-9]{0,17}$/.test(amount) ? formatOperatingBudget(amount) : 'Chưa có bằng chứng ngân sách lịch sử.'}</p>
      </>
    )
  }
  if (query.error instanceof ApiError && query.error.status === 403) {
    return (
      <>
        <h2>Ngân sách vận hành</h2>
        <p>Chưa xác minh được quyền xem ngân sách của chuyến.</p>
      </>
    )
  }
  return (
    <>
      <h2>Ngân sách vận hành</h2>
      <OperatingBudget
        cruiseId={cruiseId}
        budget={query.data}
        loading={query.loading || Boolean(query.refreshing)}
        loadError={query.error}
        retry={query.retry}
        onSaved={onChanged}
        readOnly={!editable}
      />
    </>
  )
}
