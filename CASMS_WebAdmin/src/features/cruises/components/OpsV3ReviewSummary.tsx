import { useCallback, useEffect, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { routes } from '@/shared/routing'
import { journeyTime } from '@/shared/lib/journey-time'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, ButtonLink, DataTable, Loading, Notice, Panel, RecordFacts, SafeMarkdown, Tabs } from '@/shared/ui'
import type { RegulationDocument } from '../api/crm-v3-api'
import { cruiseServiceBundleApi } from '../api/cruise-service-bundle-api'
import type { PlanView } from '../api/mainflow-api'
import { staffingApi } from '../staffing/staffing-api'
import { evidenceRow, evidenceText } from '../model/plan-evidence'
import { crmV3StatusLabel } from '../model/crm-v3-workflow'
import { resolveCommercialFromSnapshot } from '../model/commercial-terms'
import {
  decodeSubmittedRegulationEvidence,
  formatEffectivePeriod,
  REGULATION_SCOPE_LABELS,
} from '../model/cruise-regulation-evidence'
import { CommercialChargeBreakdown } from './CommercialChargeBreakdown'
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
  const bundlesActive = tab === 'commercial' && current
  const serviceBundles = useReadQuery(
    `ops-v3-service-bundles:${plan.cruiseId}:${plan.revision}:${bundlesActive}`,
    useCallback(
      signal => (bundlesActive ? cruiseServiceBundleApi.list(plan.cruiseId, signal).catch(() => []) : Promise.resolve([])),
      [bundlesActive, plan.cruiseId],
    ),
  )
  const snapshotObj = evidenceRow(snapshot)
  const workforceReqV3 = evidenceRow(snapshotObj.workforceRequirementV3)
  const workforceTeamsV3 = Array.isArray(snapshotObj.workforceTeamsV3) ? snapshotObj.workforceTeamsV3 as Record<string, unknown>[] : []
  const menuPricesV3 = Array.isArray(snapshotObj.menuPricesV3) ? snapshotObj.menuPricesV3 as Record<string, unknown>[] : []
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
        <FrozenPlanPackages snapshot={snapshot} showSaleCaps showTermsSummary={false}/>
        <FrozenChargeCatalog snapshot={snapshot} submittedRevision={plan.submittedRevision}/>
        {menuPricesV3.length > 0 && (
          <Panel title="Giá thực đơn đã trình (V3)">
            <DataTable
              label="Danh sách giá thực đơn đã trình"
              headers={['Món', 'Nhà cung cấp', 'Giá vốn', 'Giá bán duyệt']}
              numericColumns={[2, 3]}
            >
              {menuPricesV3.map((row, idx) => (
                <tr key={String(row.selectionId ?? idx)}>
                  <td>{evidenceText(row.displayName) || evidenceText(row.itemCode) || '—'}</td>
                  <td>{evidenceText(row.supplierName) || '—'}</td>
                  <td data-numeric="true">{row.unitCostSnapshotVnd != null ? `${Number(row.unitCostSnapshotVnd).toLocaleString('vi-VN')} ₫` : '—'}</td>
                  <td data-numeric="true">{row.approvedSaleAmountVnd != null ? `${Number(row.approvedSaleAmountVnd).toLocaleString('vi-VN')} ₫` : row.proposedSaleAmountVnd != null ? `${Number(row.proposedSaleAmountVnd).toLocaleString('vi-VN')} ₫` : '—'}</td>
                </tr>
              ))}
            </DataTable>
          </Panel>
        )}
        {(serviceBundles.data?.length ?? 0) > 0 && (
          <Panel title="Gói dịch vụ độc lập trên tàu (V3)">
            <DataTable
              label="Danh sách gói dịch vụ độc lập"
              headers={['Gói dịch vụ', 'Thành phần', 'Giá bán thuần', 'Trạng thái']}
              numericColumns={[1, 2]}
            >
              {(serviceBundles.data ?? []).map(b => (
                <tr key={b.packageId}>
                  <td><strong>{b.packageName}</strong> ({b.packageCode})</td>
                  <td data-numeric="true">{b.components.length}</td>
                  <td data-numeric="true">{b.netPrice != null ? `${Number(b.netPrice).toLocaleString('vi-VN')} ₫` : '—'}</td>
                  <td><Badge label={b.status} tone={b.status === 'ACTIVE' ? 'success' : 'neutral'} /></td>
                </tr>
              ))}
            </DataTable>
          </Panel>
        )}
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
          ['Đội vận hành thuê ngoài', workforceTeamsV3.length > 0
            ? `${workforceTeamsV3.length} đội nhân lực đã ghi nhận trong bản trình${workforceReqV3.minimumHeadcount != null ? ` (định biên tối thiểu ${workforceReqV3.minimumHeadcount})` : ''}`
            : 'Kiểm tra điều kiện READY do máy chủ trả về.'],
        ]}/>
        {workforceTeamsV3.length > 0 && (
          <DataTable
            label="Đội nhân lực thuê ngoài trong bản trình"
            headers={['Đội nhân lực', 'Nhà cung cấp', 'Quân số', 'Trạng thái']}
            numericColumns={[2]}
          >
            {workforceTeamsV3.map((row, idx) => (
              <tr key={String(row.assignmentId ?? row.teamId ?? idx)}>
                <td>{evidenceText(row.teamName) || evidenceText(row.teamCode) || '—'}</td>
                <td>{evidenceText(row.supplierName) || '—'}</td>
                <td data-numeric="true">{row.headcount != null ? String(row.headcount) : '—'}</td>
                <td><Badge label={evidenceText(row.status) || 'ASSIGNED'} tone="info" /></td>
              </tr>
            ))}
          </DataTable>
        )}
        {details.loading && current && <Loading label="Đang đối chiếu phương án tàu…"/>}
        {onReload && <Button tone="secondary" size="compact" onClick={onReload}>Làm mới hồ sơ</Button>}
      </Panel>}
      {tab === 'regulations' && (snapshot ? <><PlanSnapshot snapshot={snapshot} includePricing={false} section="regulations"/><SubmittedDocuments cruiseId={plan.cruiseId} snapshot={snapshot}/></> :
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

function FrozenChargeCatalog({ snapshot, submittedRevision }: { snapshot: unknown; submittedRevision?: number | null }) {
  const evidence = resolveCommercialFromSnapshot(snapshot, {
    context: 'submitted',
    revision: submittedRevision,
  })
  return (
    <Panel>
      <CommercialChargeBreakdown evidence={evidence} allowOpsCatalogLinks />
    </Panel>
  )
}

type ResolvedDocEntry =
  | { status: 'loading' }
  | { status: 'ready'; doc: RegulationDocument }
  | { status: 'error'; message: string }

const opsDocCache = new Map<string, RegulationDocument>()
const OPS_DOC_CONCURRENCY = 4

async function fetchOpsRegulationVersion(id: string, signal: AbortSignal): Promise<RegulationDocument> {
  const row = await apiRequest<RegulationDocument>('/regulation-documents/' + encodeURIComponent(id), { signal })
  if (
    row?.id !== id
    || typeof row.contentVi !== 'string'
    || typeof row.titleVi !== 'string'
    || typeof row.documentCode !== 'string'
    || !Number.isSafeInteger(row.version)
    || row.version < 1
    || typeof row.effectiveFrom !== 'string'
    || !['ALL', 'DOMESTIC', 'INTERNATIONAL'].includes(row.scope)
  ) {
    throw new ApiError('Chưa xác minh được đúng phiên bản văn bản.', 502)
  }
  return row
}

function SubmittedDocuments({ cruiseId, snapshot }: { cruiseId: string; snapshot: unknown }) {
  const access = useSessionAccess()
  const decoded = decodeSubmittedRegulationEvidence(snapshot)
  const ids = decoded.documentVersions.ids
  const authorized = access.roles.includes('OPERATIONS_MANAGER') && access.has('REGULATION_READ')
  const sessionKey = `${access.userId ?? 'anon'}:${cruiseId}`
  const idsKey = ids.join(',')
  const [entries, setEntries] = useState<Record<string, ResolvedDocEntry>>({})
  const [expandedId, setExpandedId] = useState<string>('')
  const [reloadNonce, setReloadNonce] = useState(0)

  useEffect(() => {
    if (!authorized || !ids.length) return
    const controller = new AbortController()
    let active = true

    const toFetch = ids.filter(id => !opsDocCache.has(`${sessionKey}:${id}`))
    if (!toFetch.length) return () => { active = false; controller.abort() }

    let cursor = 0
    const worker = async () => {
      while (active && cursor < toFetch.length) {
        const currentId = toFetch[cursor]
        cursor += 1
        try {
          const doc = await fetchOpsRegulationVersion(currentId, controller.signal)
          if (!active) return
          opsDocCache.set(`${sessionKey}:${currentId}`, doc)
          setEntries(prev => ({ ...prev, [`${sessionKey}:${currentId}`]: { status: 'ready', doc } }))
        } catch (cause) {
          if (!active || controller.signal.aborted) return
          const message = cause instanceof Error && cause.message.trim()
            ? cause.message
            : 'Máy chủ chưa trả được nội dung của phiên bản được tham chiếu.'
          setEntries(prev => ({ ...prev, [`${sessionKey}:${currentId}`]: { status: 'error', message } }))
        }
      }
    }

    const workers = Array.from({ length: Math.min(OPS_DOC_CONCURRENCY, toFetch.length) }, () => worker())
    void Promise.all(workers)

    return () => {
      active = false
      controller.abort()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authorized, sessionKey, idsKey, reloadNonce])

  if (!ids.length) return null

  const entryFor = (id: string): ResolvedDocEntry => {
    const cacheKey = `${sessionKey}:${id}`
    const cached = opsDocCache.get(cacheKey)
    if (cached) return { status: 'ready', doc: cached }
    return entries[cacheKey] ?? { status: 'loading' }
  }

  const retrySingle = (id: string) => {
    const cacheKey = `${sessionKey}:${id}`
    opsDocCache.delete(cacheKey)
    setEntries(prev => {
      const next = { ...prev }
      delete next[cacheKey]
      return next
    })
    setReloadNonce(n => n + 1)
  }

  const readyCount = ids.filter(id => entryFor(id).status === 'ready').length
  const errorCount = ids.filter(id => entryFor(id).status === 'error').length
  const loadingCount = ids.filter(id => entryFor(id).status === 'loading').length

  return (
    <Panel title="Văn bản chính sách chung trong hồ sơ đã trình">
      {!authorized ? (
        <p>Chưa có quyền đọc nội dung phiên bản văn bản được tham chiếu.</p>
      ) : (
        <div className={styles.stack}>
          <div className={styles.summaryStrip} role="status">
            <span>Tổng tham chiếu: <strong>{ids.length}</strong></span>
            <span>Đã xác minh: <strong>{readyCount}</strong></span>
            {errorCount > 0 && <span>Chưa đọc được: <strong>{errorCount}</strong></span>}
          </div>
          {loadingCount > 0 && <Loading label={`Đang đối chiếu ${loadingCount} phiên bản văn bản…`} />}
          <div className={styles.docList}>
            {ids.map((id, index) => {
              const entry = entryFor(id)
              if (entry.status === 'loading') {
                return (
                  <article key={id} className={styles.docCard}>
                    <p className={styles.docMeta}>Đang tải phiên bản văn bản #{index + 1}…</p>
                  </article>
                )
              }
              if (entry.status === 'error') {
                return (
                  <article key={id} className={styles.docCard}>
                    <Notice title={`Chưa xác minh được văn bản tham chiếu #${index + 1}`} tone="warning">
                      <p>{entry.message}</p>
                      <Button tone="secondary" size="compact" onClick={() => retrySingle(id)}>Thử tải lại</Button>
                    </Notice>
                  </article>
                )
              }
              const { doc } = entry
              const isOpen = expandedId === id
              return (
                <article key={id} className={styles.docCard}>
                  <div className={styles.docHeader}>
                    <div className={styles.docHeading}>
                      <h4>{doc.titleVi}</h4>
                      <div className={styles.docMeta}>
                        {doc.documentCode && <span className={styles.docCode}>{doc.documentCode}</span>}
                        <span>Phiên bản {doc.version}</span>
                        <span>{REGULATION_SCOPE_LABELS[doc.scope] ?? doc.scope}</span>
                        <span>{formatEffectivePeriod(doc.effectiveFrom, doc.effectiveTo)}</span>
                      </div>
                    </div>
                    <div className={styles.docActions}>
                      <Badge label="Đúng phiên bản đã trình" tone="info" />
                      <Button
                        tone="secondary"
                        size="compact"
                        aria-expanded={isOpen}
                        onClick={() => setExpandedId(current => current === id ? '' : id)}
                      >
                        {isOpen ? 'Thu gọn nội dung' : 'Xem nội dung'}
                      </Button>
                      <ButtonLink
                        tone="text"
                        size="compact"
                        autoWidth
                        to={routes.operations.regulationDocuments.detail(doc.id)}
                      >
                        Xem chi tiết phiên bản
                      </ButtonLink>
                    </div>
                  </div>
                  {isOpen && (
                    <div className={styles.docBody}>
                      <SafeMarkdown content={doc.contentVi} emptyLabel="Văn bản chưa có nội dung." />
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        </div>
      )}
    </Panel>
  )
}
