import { useRef, useState } from 'react'
import { ApiError } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, Modal, Notice } from '@/shared/ui'
import { staffingApi, staffingError, type Preparation } from '../staffing/staffing-api'
import { CoordinatorStaffingActions } from '../staffing/CoordinatorStaffingActions'
import type { Work } from './CruiseWorkHandoff'
import type { SourceLoadState } from '../model/preparation-review-model'
import { crmV3StatusLabel, evaluateV3DispatchEligibility } from '../model/crm-v3-workflow'
import { describeWorkforceMutationError } from '../model/supplier-workforce'
import { useSupplierWorkforce } from '../hooks/useSupplierWorkforce'
import { CrmV3Progress } from './CrmV3Progress'
import { CrmWorkforceWorkspace } from './CrmWorkforceWorkspace'
import styles from './CrmCruiseWorkspace.module.css'
import wfStyles from './CrmWorkforceWorkspace.module.css'

export function CrmV3Preparation({
  cruiseId,
  refreshKey,
  preparation,
  source,
  work,
  workSource,
  canDispatch,
  onReload,
  onBudget,
  onResults,
  onDossier,
}: {
  cruiseId: string
  refreshKey: string
  preparation: Preparation | null
  source: SourceLoadState
  work: Work | null
  workSource: SourceLoadState
  canDispatch: boolean
  onReload: () => void
  onBudget: () => void
  onResults: () => void
  onDossier: () => void
}) {
  const access = useSessionAccess()
  const request = preparation?.request?.workflowVersion === 'V3' ? preparation.request : null
  const verified = source === 'ready' || source === 'empty'
  const waiting = !request || ['RETURNED', 'CANCELLED'].includes(request.status)
  const received = verified && !waiting && request != null
  const finished = received && ['SHIP_REVIEWED', 'PLANNER_CONFIRMED', 'OPS_APPROVED'].includes(request.status)

  const canReadOptions = access.roles.includes('CRUISE_MANAGER') && access.has('CRUISE_PREPARATION_SUBMIT')
  const canReadWorkforce = canReadOptions
    || ['OPERATIONS_MANAGER', 'SHIP_MANAGER', 'FINANCE_OFFICER'].some(r => access.roles.includes(r))
  const canEditWorkforce = canDispatch && waiting && verified && canReadOptions

  const workforce = useSupplierWorkforce({
    cruiseId,
    refreshKey,
    enabled: Boolean(cruiseId) && canReadWorkforce,
    canEditOptions: canReadOptions,
    onChanged: onReload,
  })

  const dispatchLock = useRef(false)
  const [dispatchOpen, setDispatchOpen] = useState(false)
  const [dispatchBusy, setDispatchBusy] = useState(false)
  const [dispatchError, setDispatchError] = useState('')
  const [dispatchSuccess, setDispatchSuccess] = useState('')

  const summary = workforce.summaryQuery.data
  const managersDraft = summary ? {
    financeOfficerId: summary.managers.financeOfficerId ?? '',
    shipManagerId: summary.managers.shipManagerId ?? '',
    operationsManagerId: summary.managers.operationsManagerId ?? '',
  } : null

  const dispatchGate = evaluateV3DispatchEligibility({
    canDispatch,
    sourceReady: verified,
    hasOperatingBudget: Boolean(preparation?.hasOperatingBudget),
    hasOpenRequest: !waiting,
    cruiseStatusValid: verified,
    candidateSourceAvailable: Boolean(workforce.optionsQuery.data),
    candidateSourceStale: workforce.optionsQuery.stale,
    assignedManagersVerifiedByServer: Boolean(
      summary?.managers.financeOfficerId
      && summary?.managers.shipManagerId
      && summary?.managers.operationsManagerId
      && workforce.readiness.summaryVerified,
    ),
    managers: managersDraft,
    mutationPending: dispatchBusy,
    workforceSummaryVerified: workforce.readiness.summaryVerified,
    workforceSummaryStale: workforce.summaryQuery.stale,
    workforceBlockers: workforce.readiness.blockers,
    workforceInconsistent: workforce.readiness.inconsistent,
    workforceMutationPending: workforce.mutationPending,
    workforceMutationUncertain: workforce.mutationUncertain,
  })

  const handleDispatch = async () => {
    if (!dispatchGate.eligible || dispatchLock.current || !preparation || !summary) return
    dispatchLock.current = true
    setDispatchBusy(true)
    setDispatchError('')
    setDispatchSuccess('')
    try {
      const managers = {
        financeOfficerId: summary.managers.financeOfficerId!,
        shipManagerId: summary.managers.shipManagerId!,
        operationsManagerId: summary.managers.operationsManagerId!,
      }
      await staffingApi.send(cruiseId, {
        workflowVersion: 'V3',
        expectedScheduleRevision: preparation.scheduleRevision,
        managers,
      })
      setDispatchOpen(false)
      setDispatchSuccess('Đã bàn giao yêu cầu chuẩn bị chuyến cho bộ phận Quản lý hoạt động và dịch vụ.')
      workforce.reloadAll()
    } catch (cause) {
      setDispatchOpen(false)
      setDispatchError(
        cause instanceof ApiError && cause.code === 'STAFFING_V2_CREATION_RETIRED'
          ? staffingError(cause)
          : describeWorkforceMutationError(cause),
      )
      workforce.reloadAll()
      if (cause instanceof ApiError && cause.code === 'CRUISE_WORKFORCE_INCOMPLETE') {
        const el = document.getElementById('crm-workforce-workspace')
        if (el) {
          el.tabIndex = -1
          el.focus({ preventScroll: true })
          el.scrollIntoView({ block: 'start' })
        }
      }
    } finally {
      dispatchLock.current = false
      setDispatchBusy(false)
    }
  }

  const status = {
    loading: 'Đang tải yêu cầu chuẩn bị…', stale: 'Đang đối chiếu tiến độ hiện hành…',
    error: 'Chưa tải được yêu cầu chuẩn bị.', denied: 'Chưa xác minh được quyền xem yêu cầu của chuyến.',
    ready: finished
      ? 'Đã tiếp nhận kết quả chuẩn bị của các bộ phận.'
      : received
        ? crmV3StatusLabel(request.status)
        : 'Yêu cầu cần được chuẩn bị lại.',
    empty: 'Chưa có yêu cầu chuẩn bị đang hiệu lực.',
  }[source]

  const dispatchBar = waiting && verified ? (
    <div className={wfStyles.dispatchBar} role="region" aria-label="Bàn giao chuẩn bị chuyến">
      <div className={wfStyles.dispatchInfo}>
        <strong>Bàn giao chuẩn bị chuyến</strong>
        <p className={wfStyles.muted}>
          {dispatchGate.eligible
            ? 'Đủ điều kiện bàn giao: đã hoàn tất ngân sách, 3 người phụ trách và 3 nhóm nhân lực thuê ngoài. Sẵn sàng chuyển cho Quản lý hoạt động và dịch vụ.'
            : dispatchGate.reason}
        </p>
        {preparation?.requiresReplanning && <p className={wfStyles.muted}>Cần đối chiếu yêu cầu trước đó đã bị hủy.</p>}
      </div>
      <div className={wfStyles.btnGroup}>
        {canDispatch && preparation?.hasOperatingBudget === false && (
          <Button tone="secondary" size="compact" onClick={onBudget}>Nhập ngân sách vận hành</Button>
        )}
        {canDispatch && (
          <Button
            tone="primary"
            size="compact"
            busy={dispatchBusy}
            disabled={!dispatchGate.eligible || dispatchBusy}
            onClick={() => setDispatchOpen(true)}
          >
            Gửi yêu cầu chuẩn bị
          </Button>
        )}
      </div>
    </div>
  ) : null

  return <>
    <section id="crm-v3-preparation" className={styles.coordination} aria-labelledby="crm-v3-progress-title">
      <header className={styles.sectionHead}>
        <div><h2 id="crm-v3-progress-title">Yêu cầu chuẩn bị chuyến</h2><p role="status">{status}</p></div>
        <Button tone="text" size="compact" onClick={() => { onReload(); workforce.reloadAll() }}>Cập nhật tiến độ</Button>
      </header>
      {request && <CrmV3Progress request={request} verified={verified} asm={workSource === 'ready' ? work?.tasks.find(task => task.group === 'ASM') : undefined}
        onResults={onResults} onDossier={onDossier} />}
      {dispatchSuccess && <Notice tone="success" title="Đã bàn giao yêu cầu chuẩn bị"><p>{dispatchSuccess}</p></Notice>}
      {dispatchError && <Notice tone="error" title="Chưa thể bàn giao yêu cầu chuẩn bị"><p>{dispatchError}</p></Notice>}
      <div className={styles.coordinationFooter}>
        {!canReadWorkforce && dispatchBar}
        {request && verified && ['SHIP_REVIEWED', 'PLANNER_CONFIRMED'].includes(request.status) && (
          <CoordinatorStaffingActions
            request={request}
            disabled={!canDispatch || !verified || dispatchBusy}
            onChanged={() => { onReload(); workforce.reloadAll() }}
          />
        )}
        {waiting && <Button tone="text" size="compact" onClick={onResults}>Xem chương trình hiện có</Button>}
        {workSource === 'error' && <p>Chưa đọc được kết quả bàn giao của các bộ phận.</p>}
      </div>
    </section>

    {canReadWorkforce && (
      <CrmWorkforceWorkspace workforce={workforce} editable={canEditWorkforce} footer={dispatchBar} />
    )}

    {dispatchOpen && (
      <Modal
        title="Xác nhận bàn giao chuẩn bị chuyến"
        busy={dispatchBusy}
        onClose={() => setDispatchOpen(false)}
        footer={
          <>
            <Button tone="secondary" disabled={dispatchBusy} onClick={() => setDispatchOpen(false)}>Quay lại</Button>
            <Button tone="primary" busy={dispatchBusy} disabled={!dispatchGate.eligible || dispatchBusy} onClick={() => void handleDispatch()}>
              Xác nhận gửi yêu cầu
            </Button>
          </>
        }
      >
        <p>
          Gửi yêu cầu chuẩn bị chuyến với 3 người phụ trách và danh sách nhân lực đã lưu. Sau khi bàn giao thành công, hồ sơ sẽ chuyển sang bộ phận Quản lý hoạt động và dịch vụ chuẩn bị chương trình và khóa chỉnh sửa nhân lực.
        </p>
      </Modal>
    )}
  </>
}
