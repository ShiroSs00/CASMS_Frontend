import { useCallback, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { routes } from '@/shared/routing'
import { journeyTime } from '@/shared/lib/journey-time'
import { useSessionAccess } from '@/shared/auth'
import { Button, ButtonLink, Loading, Notice, Panel, RecordFacts, Tabs } from '@/shared/ui'
import { formatMoney, formatDecimal } from '../model/crm-v3-economics'
import type { PlanView } from '../api/mainflow-api'
import { staffingApi } from '../staffing/staffing-api'
import { evidenceRow, evidenceText } from '../model/plan-evidence'
import { crmV3StatusLabel } from '../model/crm-v3-workflow'
import { snapshotChargeCatalog } from '../model/ops-v3-review'
import { PlanSnapshot } from './PlanSnapshot'
import { FrozenPlanPackages } from './PlanPackageSelection'
import { OpsV3ProgramPrices } from './OpsV3ProgramPrices'
import styles from './OpsV3.module.css'

export function OpsV3ReviewSummary({ plan, current, onReload }: { plan: PlanView; current: boolean; onReload?: () => void }) {
  const [tab, setTab] = useState<'overview' | 'program' | 'commercial' | 'preparation' | 'regulations'>('overview')
  const snapshot = plan.submittedSnapshot
  const submittedCruise = evidenceRow(evidenceRow(snapshot).cruise)
  const shipVerified = !!plan.shipId && submittedCruise.ship_id === plan.shipId
  const approval = plan.staffingApproval
  const requestId = approval?.requestId
  const active = tab === 'preparation' && current && !!requestId
  const details = useReadQuery(`ops-v3-ship-plan:${plan.cruiseId}:${requestId}:${approval?.revision}:${plan.revision}:${active}`, useCallback(
    signal => active && requestId ? staffingApi.reviewDetails(requestId, signal) : Promise.resolve(null), [requestId, active]))
  const shipPlan = !details.stale && details.data?.request.cruiseId === plan.cruiseId && details.data.request.workflowVersion === 'V3'
    && details.data.request.revision === approval?.revision ? details.data : null
  const phase = approval?.status ?? ''
  const afterAsm = ['PENDING_FINANCE','PENDING_SHIP_REVIEW','SHIP_REVIEWED','PLANNER_CONFIRMED','OPS_APPROVED'].includes(phase)
  const afterFinance = ['PENDING_SHIP_REVIEW','SHIP_REVIEWED','PLANNER_CONFIRMED','OPS_APPROVED'].includes(phase)
  const afterShip = ['SHIP_REVIEWED','PLANNER_CONFIRMED','OPS_APPROVED'].includes(phase)
  return <section className={styles.stack} aria-label="Rà soát hồ sơ đã trình">
    <Tabs id="ops-v3-dossier" label="Nội dung rà soát" value={tab} onChange={setTab} items={[
      { key: 'overview', label: 'Tổng quan' }, { key: 'program', label: 'Lịch trình và chương trình' },
      { key: 'commercial', label: 'Phương án thương mại' }, { key: 'preparation', label: 'Kết quả chuẩn bị' }, { key: 'regulations', label: 'Quy định' },
    ]}/>
    <div id={`ops-v3-dossier-panel-${tab}`} role="tabpanel" aria-labelledby={`ops-v3-dossier-tab-${tab}`} className={styles.stack}>
      {tab === 'overview' && <Panel title="Thông tin hồ sơ">
        <RecordFacts entries={[[ 'Chuyến khởi hành', plan.cruiseName ?? plan.cruiseCode ], ['Tàu hiện hành', plan.shipName ?? 'Chưa xác minh tên tàu'],
          ['Đối chiếu với tàu trong bản đã trình', shipVerified ? 'Cùng tàu theo mã tham chiếu' : 'Chưa xác minh trùng với tàu hiện hành'],
          ['Bản đã trình', plan.submittedRevision == null ? 'Chưa có' : String(plan.submittedRevision)],
          ['Người trình', plan.submittedByName ?? 'Chưa có dữ liệu'], ['Trạng thái chuẩn bị', crmV3StatusLabel(phase)]]}/>
        {snapshot ? <PlanSnapshot snapshot={snapshot} includePricing={false} section="summary"/> : <p>Chưa có bản đã trình để đối chiếu.</p>}
      </Panel>}
      {tab === 'program' && (snapshot ? <>
        <PlanSnapshot snapshot={snapshot} includePricing={false} section="schedule"/>
        <OpsV3ProgramPrices snapshot={snapshot}/>
        <details><summary>Lịch hoạt động, tour bờ và phục vụ đã trình</summary>
          <PlanSnapshot snapshot={snapshot} includePricing={false} showProgramPrices={false} section="program"/>
        </details>
      </> : <p>Chưa có bản chương trình đã trình.</p>)}
      {tab === 'commercial' && (snapshot ? <>
        <PlanSnapshot snapshot={snapshot} includePricing={false} section="cabin-rates"/>
        <FrozenPlanPackages snapshot={snapshot} showSaleCaps/>
        <FrozenChargeCatalog snapshot={snapshot}/>
      </> : <p>Chưa có phương án thương mại đã trình.</p>)}
      {tab === 'preparation' && <Panel title="Kết quả chuẩn bị hiện hành">
        {!current && <Notice title="Chưa xác minh dữ liệu hiện hành" tone="warning">Tải lại hồ sơ để kiểm tra trạng thái chuẩn bị.</Notice>}
        <RecordFacts entries={[
          ['Chương trình', afterAsm ? 'Đã qua bước bàn giao ASM' : 'Chưa xác minh đã bàn giao'],
          ['Bước Tài chính', afterFinance ? 'Hồ sơ đã qua bước xác nhận bảo hiểm' : 'Chưa xác minh đã xác nhận'],
          ['Hiệu lực bảo hiểm', 'Nguồn OPS hiện không cung cấp bằng chứng chi tiết để đối chiếu'],
          ['Bước Quản lý tàu', afterShip ? 'Đã qua bước xác nhận phương án tàu' : 'Chưa xác minh đã xác nhận'],
          ['Điều kiện phương án tàu', shipPlan?.request.shipPlanStale === true ? 'Phương án cần rà soát lại' :
            shipPlan?.shipPlanReady === true ? 'Máy chủ ghi nhận phương án sẵn sàng' : shipPlan?.shipPlanReady === false ? 'Máy chủ ghi nhận chưa sẵn sàng' : 'Chưa xác minh'],
          ['Đội vận hành thuê ngoài', 'Kiểm tra điều kiện READY do máy chủ trả về. Chưa có chi tiết phân công trong nguồn này.'],
        ]}/>
        {details.loading && current && <Loading label="Đang đối chiếu phương án tàu…"/>}
        {onReload && <Button tone="secondary" size="compact" onClick={onReload}>Làm mới hồ sơ</Button>}
      </Panel>}
      {tab === 'regulations' && (snapshot ? <><PlanSnapshot snapshot={snapshot} includePricing={false} section="regulations"/><SubmittedDocuments snapshot={snapshot}/></> :
        <p>Chưa có bản quy định đã trình.</p>)}
    </div>
    {!!plan.recentEvents?.length && <details>
      <summary>Lịch sử quyết định</summary>
      <ol>{plan.recentEvents.map(event => <li key={event.eventId}>
        <strong>{decisionLabel[event.action] ?? 'Cập nhật hồ sơ'}</strong>
        {' · Bản ' + event.revision}{event.occurredAt && ' · ' + journeyTime(event.occurredAt)}
        {event.actorId === plan.submittedBy && plan.submittedByName && <span> · {plan.submittedByName}</span>}
        {evidenceText(event.reason) && <p>{event.reason}</p>}
      </li>)}</ol>
    </details>}
  </section>
}

const decisionLabel: Record<string, string> = {
  SUBMIT: 'Trình hồ sơ', SUPPLEMENT_PREPARATION: 'Gửi bổ sung hồ sơ', WITHDRAW: 'Thu hồi hồ sơ',
  APPROVE: 'Phê duyệt', REJECT: 'Từ chối', REQUEST_REVISION: 'Yêu cầu bổ sung', SET_READY: 'Xác nhận sẵn sàng',
}

function FrozenChargeCatalog({ snapshot }: { snapshot: unknown }) {
  const data = evidenceRow(snapshot)
  if (data.saleTermsCatalog == null) return null
  const catalog = snapshotChargeCatalog(data.saleTermsCatalog)
  if (!catalog) return <Notice title="Chưa xác minh được căn cứ danh mục trong bản đã gửi" tone="warning">Tải lại hồ sơ trước khi rà soát căn cứ.</Notice>
  return <Panel title="Căn cứ danh mục trong bản đã trình">
      {catalog.tax && <p>Thuế {catalog.tax.data.nameVi} · {formatDecimal(catalog.tax.data.rate * 100)}% · {catalog.tax.data.sourceRef}</p>}
      {catalog.internalFeeTax && <p>Thuế của phí nội bộ · {catalog.internalFeeTax.data.nameVi} · {catalog.internalFeeTax.data.sourceRef}</p>}
      {!!catalog.fees.length && <ul>{catalog.fees.map((fee,index) => <li key={fee.tariff.id + ':' + index}>
        {fee.portName} · {fee.event === 'ARRIVAL' ? 'Đến cảng' : 'Rời cảng'} · {fee.tariff.data.nameVi} · {formatMoney(fee.tariff.data.amount, fee.tariff.data.currencyCode)} · {fee.tariff.data.sourceRef}
      </li>)}</ul>}
      {data.cabinMappingEvidence != null && <p>Bản đã gửi có bằng chứng ánh xạ cabin.</p>}
      {catalog.blockers.map((blocker,index) => <p key={blocker.code + ':' + index}>{blocker.portName && blocker.portName + ' · '}{blocker.reason}</p>)}
  </Panel>
}

function SubmittedDocuments({ snapshot }: { snapshot: unknown }) {
  const access = useSessionAccess()
  const refs = evidenceRow(snapshot).regulationDocumentVersions
  const ids = Array.isArray(refs) ? refs.filter((id): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)) : []
  const [selected, setSelected] = useState('')
  const authorized = access.roles.includes('OPERATIONS_MANAGER') && access.has('REGULATION_READ')
  const target = authorized && ids.includes(selected) ? selected : ''
  const query = useReadQuery('ops-snapshot-document:' + target, useCallback(
    async signal => {
      if (!target) return null
      const row = await apiRequest<{ id: string; titleVi: string; documentCode: string; contentVi: string; version: number; effectiveFrom: string }>(
        '/regulation-documents/' + encodeURIComponent(target), { signal })
      if (row?.id !== target || typeof row.contentVi !== 'string' || typeof row.titleVi !== 'string' ||
          typeof row.documentCode !== 'string' || !Number.isSafeInteger(row.version) || typeof row.effectiveFrom !== 'string') {
        throw new ApiError('Chưa xác minh được đúng phiên bản văn bản.', 502)
      }
      return row
    }, [target]))
  if (!ids.length) return null
  return <Panel title="Đối chiếu văn bản theo phiên bản">
    {authorized ? <div className={styles.actions}>{ids.map((id,index) => <Button key={id} tone="secondary" size="compact"
      aria-pressed={selected === id} onClick={() => setSelected(id)}>Đọc văn bản {index + 1}</Button>)}</div> :
      <p>Chưa có quyền đọc nội dung phiên bản được tham chiếu.</p>}
    {target && query.loading && <Loading label="Đang đọc đúng phiên bản…"/>}
    {target && query.error && <Notice title="Chưa xác minh được văn bản đã trình" tone="warning">Máy chủ chưa trả được nội dung của phiên bản được tham chiếu.</Notice>}
    {!query.stale && query.data && <>
      <h3>{query.data.titleVi}</h3><p>{query.data.documentCode} · phiên bản {query.data.version} · hiệu lực từ {query.data.effectiveFrom.split('-').reverse().join('/')}</p>
      <div className={styles.document}>{query.data.contentVi}</div>
      <ButtonLink tone="secondary" size="compact" autoWidth to={routes.operations.regulationDocuments.detail(query.data.id)}>Xem chi tiết phiên bản</ButtonLink>
    </>}
  </Panel>
}
