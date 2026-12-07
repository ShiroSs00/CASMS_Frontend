import { Badge, Button, Icon, Notice } from '@/shared/ui'
import { crmV3Stages, crmV3StatusLabel } from '../model/crm-v3-workflow'
import type { StaffingRequest } from '../staffing/staffing-api'
import type { Work } from './CruiseWorkHandoff'
import styles from './CrmCruiseWorkspace.module.css'

export function CrmV3Progress({ request, verified, asm, departmentProgress, onResults, onDossier }: {
  request: Pick<StaffingRequest, 'status' | 'returnReason' | 'shipPlanStale'> | null; verified: boolean; asm?: Work['tasks'][number]
  departmentProgress?: { department: string; status: string; incompleteCount: number; blockers: string[] }[]
  onResults: () => void; onDossier: () => void
}) {
  const stage = request?.status === 'OPS_APPROVED' ? crmV3Stages.length : crmV3Stages.findIndex(([status]) => status === request?.status)
  const deptMap = new Map((departmentProgress ?? []).map(item => [item.department, item]))
  const deptByStage = ['ASM', 'FINANCE_OFFICER', 'SHIP_MANAGER', 'CRUISE_MANAGER', 'OPERATIONS_MANAGER'] as const
  return <>
    {request?.returnReason && <Notice tone="warning" title="Nội dung cần bổ sung">{request.returnReason}</Notice>}
    {request?.shipPlanStale && <Notice tone="warning" title="Phương án tàu cần được xác minh lại">
      Cấu hình hiện tại đã thay đổi. Đối chiếu tiến độ và điều kiện trình hồ sơ với Quản lý tàu.
    </Notice>}
    <ol className={styles.departmentList} aria-label="Các bước chuẩn bị chuyến V3">
      {crmV3Stages.map(([status, label], index) => {
        const needsReview = index === 2 && request?.shipPlanStale
        const complete = verified && !needsReview && stage > index
        const current = verified && stage === index
        const progress = verified ? deptMap.get(deptByStage[index] ?? '') : undefined
        const state = !verified ? 'Chưa xác minh' : needsReview ? 'Cần rà soát lại' : complete ? 'Hoàn thành'
          : current ? 'Đang chờ xử lý' : !request || stage >= 0 ? 'Chưa đến bước này' : 'Cần xem trạng thái yêu cầu'
        return <li className={styles.departmentRow} key={status} aria-current={current ? 'step' : undefined}>
          <span className={styles.departmentMark} aria-hidden="true"><Icon name={complete ? 'circleCheck' : 'clock'} size={22} /></span>
          <div className={styles.departmentBody}>
            <div className={styles.sectionHead}><h3>{label}</h3><Badge label={state} tone={complete ? 'success' : needsReview ? 'warning' : 'neutral'} /></div>
            {progress && progress.blockers.length > 0 && (
              <p>Còn {progress.incompleteCount > 0 ? progress.incompleteCount : progress.blockers.length} hạng mục cần hoàn thiện.</p>
            )}
            {index === 0 && <>
              {asm?.assignee && <p>{asm.assignee}</p>}
              {asm?.response && <p>{asm.response}</p>}
              <div><Button tone="text" size="compact" autoWidth onClick={onResults}>Xem kết quả chương trình</Button></div>
            </>}
            {index === 3 && <div><Button tone={current ? 'secondary' : 'text'} size="compact" autoWidth onClick={onDossier}>Mở hồ sơ xét duyệt</Button></div>}
          </div>
        </li>
      })}
    </ol>
    {request && stage < 0 && <p role="status">{crmV3StatusLabel(request.status)}</p>}
  </>
}
