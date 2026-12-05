import { buildPreparationReviewModel } from '../model/preparation-review-model'
import { useSessionAccess } from '@/shared/auth'
import { staffingHrBeforeShip,staffingWorkflowTeams } from './v2-workflow'
import { useCallback, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { Badge, Button, Loading, Notice } from '@/shared/ui'
import { positionLabels, staffingApi, staffingError, staffingNeedsReview, staffingStatusLabel, type Preparation } from './staffing-api'
import { StaffingV2 } from './StaffingV2'
import styles from './Staffing.module.css'
import workspaceStyles from '../components/ManagerWorkspace.module.css'

const v2WaitingCopy: Record<string, string> = {
  PENDING_ASM: 'Quản lý dịch vụ đang phụ trách chuẩn bị chương trình và xác định số nhân viên cần cho từng dịch vụ, hoạt động.',
  PENDING_SHIP_REVIEW: 'Đang chờ Quản lý tàu mở khu vực, gắn máy POS và bố trí dịch vụ, rồi chuyển Quản lý nhân sự phân công.',
  SENT_TO_HR: 'Đang chờ Quản lý nhân sự phân công đủ nhân viên cho từng dịch vụ, khu vực và ca hoạt động.',
  HR_SUBMITTED: 'Quản lý nhân sự đã hoàn tất phân công. Rà soát phương án bên dưới hoặc mở Hồ sơ chuyến để gửi duyệt đồng bộ cho Quản lý vận hành.',
  PLANNER_CONFIRMED: 'Hồ sơ chuyến và phương án nhân sự đã gửi đồng bộ cho Quản lý vận hành xét duyệt.',
}

export function StaffingPreparation({ presentation = 'full', readOnly = false, canStart = true, cruiseId, refreshKey, onStarted, onBudgetRequired, onRefresh, providedQuery }: {
  presentation?: 'full' | 'coordination' | 'actions'; readOnly?: boolean; canStart?:boolean; cruiseId: string; refreshKey: string; onStarted: () => void; onBudgetRequired: () => void; onRefresh?: () => void
  providedQuery?: { data: Preparation | null; loading: boolean; refreshing?: boolean; error: Error | null; retry: () => void }
}) {
  const access = useSessionAccess()
  const provided = Boolean(providedQuery)
  const fallback = useReadQuery(
    'staffing-preparation:' + cruiseId + ':' + refreshKey,
    useCallback(signal => provided ? Promise.resolve(null) : staffingApi.preparation(cruiseId, signal), [cruiseId, provided]),
  )
  const query = providedQuery ?? fallback
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [reviewOpen,setReviewOpen]=useState(false)
  const data = query.data
  if (query.error instanceof ApiError && query.error.status === 403) return presentation === 'coordination' ? <Notice title="Chưa có quyền xem tiến độ"><p>Không thể xác minh tình trạng phối hợp của chuyến.</p></Notice> : null
  if (query.loading && !data) return <Loading label="Đang tải phương án nhân sự…" />
  if (!data) {
    return (
      <Notice tone="error" title="Chưa tải được phương án nhân sự">
        <p>{staffingError(query.error)}</p>
        <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Thử lại</Button>
      </Notice>
    )
  }
  const current = data.request
  if (current?.workflowVersion === 'V3') return <p>{staffingStatusLabel(current)}</p>
  const active = current && !['RETURNED', 'CANCELLED'].includes(current.status)
  const v2 = current?.workflowVersion === 'V2'
  const actionable = current?.status === 'SHIP_REVIEWED'
    || (current?.workflowVersion === 'V2' && current?.status === 'HR_SUBMITTED')
    || current?.status === 'SHIP_CONFIRMED'
    || (current && staffingHrBeforeShip(current) && current.status === 'PLANNER_CONFIRMED')
    || current?.status === 'OPS_APPROVED' || (current?.shipPlanStale && current.status === 'PLANNER_CONFIRMED')

  async function start() {
    if (!canStart || readOnly || !access.canDo('CRUISE_PREPARATION_SUBMIT') || lock.current || query.refreshing || query.error || !data?.hasOperatingBudget) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await staffingApi.send(cruiseId, { workflowVersion: 'V2' })
      onStarted()
      query.retry()
    } catch (cause) {
      setError(staffingError(cause))
      if (cause instanceof ApiError && cause.code === 'PREPARATION_BUDGET_REQUIRED') {
        onBudgetRequired()
        query.retry()
      } else if (cause instanceof ApiError && cause.status === 409) {
        query.retry()
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const legacyConfirmation = current && !v2 && !readOnly && current.status === 'SHIP_CONFIRMED' && !current.shipReviewWorkflow && <Button busy={busy} disabled={query.refreshing || Boolean(query.error)} autoWidth
          onClick={async () => {
            if (lock.current || readOnly || query.refreshing || query.error || !access.canDo('CRUISE_PREPARATION_SUBMIT')) return
            lock.current = true
            setBusy(true)
            setError('')
            try {
              await staffingApi.transition(current, 'PLANNER_CONFIRMED')
              query.retry()
            } catch (cause) {
              setError(staffingError(cause))
            } finally {
              setBusy(false)
              lock.current = false
            }
          }}>Gửi phương án cho Quản lý vận hành</Button>
  const stageFacts = buildPreparationReviewModel({ staffing: data, sources: { staffing: query.error ? 'error' : query.refreshing ? 'stale' : current ? 'ready' : 'empty' } })
  if (presentation === 'actions') return <>
    {v2&&(actionable||reviewOpen)&&<><Button disabled={readOnly||Boolean(query.refreshing||query.error)} tone="secondary" size="compact" aria-expanded={reviewOpen} onClick={()=>setReviewOpen(value=>!value)}>Rà soát phương án</Button>{reviewOpen&&<StaffingV2 readOnly={readOnly} request={current!} coordinator presentation="coordination" unavailable={Boolean(query.refreshing||query.error)} onChanged={()=>{}} onCompleted={()=>{query.retry();onRefresh?.()}}/>}</>}
    {legacyConfirmation}
    {!active&&!readOnly&&access.canDo('CRUISE_PREPARATION_SUBMIT')&&<Button busy={busy} disabled={!canStart||Boolean(query.refreshing||query.error)||!data.hasOperatingBudget} onClick={()=>void start()}>{data.requiresReplanning?'Gửi lại yêu cầu phối hợp':'Gửi yêu cầu phối hợp'}</Button>}
    {error&&<Notice title="Chưa hoàn tất thao tác" tone="error">{error}</Notice>}
  </>
  if (presentation === 'coordination') return <section aria-label="Tổng hợp phối hợp chuyến" className={workspaceStyles.deptUnitBox}>
    {query.refreshing && <p role="status">Đang cập nhật tiến độ…</p>}
    {query.error && <Notice title="Chưa cập nhật được tiến độ" tone="error"><p>{staffingError(query.error)}</p><Button onClick={query.retry}>Thử lại</Button></Notice>}
    {current ? <>
      <p><Badge label={staffingStatusLabel(current)} tone={current.status === 'OPS_APPROVED' ? 'success' : 'info'} /></p>
      <dl className={workspaceStyles.coordinationFacts}><div><dt>Quản lý nhân sự</dt><dd>{query.error || query.refreshing ? 'Chưa xác minh được' : stageFacts.hr.stageCompleted ? 'Đã hoàn thành bước phân công' : current.status === 'SENT_TO_HR' ? 'Đang xử lý' : 'Theo tiến độ phương án'}</dd></div><div><dt>Quản lý tàu</dt><dd>{query.error || query.refreshing ? 'Chưa xác minh được' : stageFacts.ship.stageCompleted ? 'Đã hoàn thành bước rà soát' : current.status === 'PENDING_SHIP_REVIEW' ? 'Đang xử lý' : 'Theo tiến độ phương án'}</dd></div></dl>
      <ol className={workspaceStyles.coordinationTeams}>{staffingWorkflowTeams(current).map(team => <li key={team}>{team}</li>)}</ol>
      {current.returnReason && <Notice title="Nội dung cần bổ sung" tone="warning">{current.returnReason}</Notice>}
      {!readOnly && actionable && <StaffingV2 request={current} coordinator presentation="coordination" unavailable={Boolean(query.refreshing || query.error)} onChanged={() => {}} onCompleted={() => { query.retry(); onRefresh?.() }} />}
      {legacyConfirmation}
    </> : <p>Chưa có yêu cầu phối hợp đã được ghi nhận.</p>}
    {!active && !readOnly && access.canDo('CRUISE_PREPARATION_SUBMIT') && <><Button busy={busy} disabled={Boolean(query.refreshing || query.error) || !data.hasOperatingBudget} onClick={() => void start()}>Gửi yêu cầu phối hợp</Button>{!data.hasOperatingBudget && <p>Lưu ngân sách vận hành trước khi gửi yêu cầu.</p>}</>}
    {error && <Notice title="Chưa hoàn tất thao tác" tone="error">{error}</Notice>}
  </section>

  return (
    <section className={workspaceStyles.deptUnitBox} aria-label="Điều phối chuẩn bị chuyến">
      {query.error && <Notice tone="error" title="Chưa cập nhật được phương án nhân sự">
        <p>Đang hiển thị phương án gần nhất. Tải lại thành công trước khi xác nhận hoặc chuyển bước.</p>
        <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Thử lại</Button>
      </Notice>}
      {(!providedQuery || !active) && (
        <header className={workspaceStyles.deptUnitHeader}>
          <div>
            {!providedQuery && (
              <div className={workspaceStyles.deptUnitTitle}>
                <h4>Chương trình, tàu và nhân sự</h4>
                <Badge
                  label={current ? staffingStatusLabel(current) : data.requiresReplanning ? 'Cần lập lại phương án' : 'Chưa bắt đầu'}
                  tone={
                    current?.status === 'OPS_APPROVED'
                      ? (staffingNeedsReview(current) ? 'warning' : 'success')
                      : actionable
                        ? 'warning'
                        : 'neutral'
                  }
                />
              </div>
            )}
            {!active && <p className={workspaceStyles.sectionMeta}>Giao công việc chuẩn bị cho Dịch vụ, Tàu và Nhân sự.</p>}
          </div>
        </header>
      )}
      {active && v2 && v2WaitingCopy[current.status] && (
        <p className={workspaceStyles.sectionMeta}>{v2WaitingCopy[current.status]}</p>
      )}
      {current?.returnReason && <Notice title="Yêu cầu cần bổ sung" tone="warning">{current.returnReason}</Notice>}
      {active && v2 && actionable && (
        <StaffingV2
          key={current.status}
          request={current}
          coordinator
          unavailable={Boolean(query.refreshing || query.error)}
          onChanged={() => {}}
          onCompleted={query.retry}
        />
      )}
      {active && v2 && !actionable && (
        <div className={styles.section}>
          {(current.serviceNeeds?.length || current.needs?.length) ? (
            <ul className={styles.rows}>
              {(current.serviceNeeds ?? []).map(item => {
                const gap = Math.max(0, item.requiredCount - item.assignedUserIds.length)
                return (
                  <li className={styles.row} key={`svc:${item.serviceId}`}>
                    <div className={styles.rowMain}>
                      <strong>{item.serviceName} · {item.areaName}</strong>
                      <span className={styles.subtle}>{item.assignedUserIds.length}/{item.requiredCount} nhân viên phục vụ</span>
                    </div>
                    <Badge
                      label={gap === 0 ? 'Đủ người' : `Thiếu ${gap} người`}
                      tone={gap === 0 ? 'success' : 'warning'}
                    />
                  </li>
                )
              })}
              {(current.needs ?? []).map(need => {
                const gap = Math.max(0, need.requiredCount - need.assignedUserIds.length)
                return (
                  <li className={styles.row} key={need.needId}>
                    <div className={styles.rowMain}>
                      <strong>{need.areaName} · {positionLabels[need.positionCode] ?? need.positionCode}</strong>
                      <span className={styles.subtle}>{need.assignedUserIds.length}/{need.requiredCount} đã phân công</span>
                    </div>
                    <Badge
                      label={gap === 0 ? 'Đủ người' : `Thiếu ${gap} người`}
                      tone={gap === 0 ? 'success' : 'warning'}
                    />
                  </li>
                )
              })}
            </ul>
          ) : null}
          {!current.serviceNeeds?.length && !current.needs?.length && <p className={workspaceStyles.sectionMeta}>
            Chưa có danh sách vị trí hoặc nhân viên được phân công trong phương án hiện tại.
          </p>}
        </div>
      )}
      {active && !v2 && <>
        <ul className={styles.rows}>
          {current.requirements.map(row => <li className={styles.row} key={row.serviceId}>
            <strong>{row.serviceName}</strong><span>{row.assigned}/{row.required} đã bố trí</span>
          </li>)}
        </ul>
        {legacyConfirmation}
      </>}
      {!active && <div className={workspaceStyles.coordinationStart}>
        {data.requiresReplanning && <Notice title="Phương án trước không còn hiệu lực" tone="warning">
          Khởi tạo lại phương án tàu và nhân sự theo chương trình hiện tại.
        </Notice>}
        <Button busy={busy} disabled={query.refreshing || Boolean(query.error) || !data.hasOperatingBudget} autoWidth onClick={() => void start()}>
            {data.requiresReplanning ? 'Lập lại phương án tàu và nhân sự' : 'Bắt đầu chuẩn bị chuyến'}
        </Button>
        {!data.hasOperatingBudget && <p className={workspaceStyles.sectionMeta}>Lưu ngân sách dự kiến trước khi giao việc.</p>}
      </div>}
      {error && <Notice tone="error" title="Chưa hoàn tất thao tác">{error}</Notice>}
      {current && <Button tone="text" size="compact" autoWidth busy={Boolean(query.refreshing)} disabled={busy} onClick={() => {
        if (onRefresh) onRefresh()
        else query.retry()
      }}>
        Cập nhật tiến độ
      </Button>}
    </section>
  )
}
