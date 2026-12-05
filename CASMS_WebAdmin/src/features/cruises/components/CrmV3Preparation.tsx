import { Button, Notice } from '@/shared/ui'
import type { Preparation } from '../staffing/staffing-api'
import type { Work } from './CruiseWorkHandoff'
import type { SourceLoadState } from '../model/preparation-review-model'
import { CrmV3Progress } from './CrmV3Progress'
import styles from './CrmCruiseWorkspace.module.css'

export function CrmV3Preparation({ preparation, source, work, workSource, canDispatch, onReload, onBudget, onResults, onDossier }: {
  preparation: Preparation | null; source: SourceLoadState; work: Work | null; workSource: SourceLoadState
  canDispatch: boolean; onReload: () => void; onBudget: () => void; onResults: () => void; onDossier: () => void
}) {
  const request = preparation?.request?.workflowVersion === 'V3' ? preparation.request : null
  const verified = source === 'ready' || source === 'empty'
  const waiting = !request || ['RETURNED', 'CANCELLED'].includes(request.status)
  const received = verified && !waiting && request != null
  const finished = received && ['SHIP_REVIEWED', 'PLANNER_CONFIRMED', 'OPS_APPROVED'].includes(request.status)
  const status = {
    loading: 'Đang tải yêu cầu chuẩn bị…', stale: 'Đang đối chiếu tiến độ hiện hành…',
    error: 'Chưa tải được yêu cầu chuẩn bị.', denied: 'Chưa xác minh được quyền xem yêu cầu của chuyến.',
    ready: finished ? 'Đã tiếp nhận kết quả chuẩn bị của các bộ phận.' : received ? 'Yêu cầu đã được tiếp nhận.' : 'Yêu cầu cần được chuẩn bị lại.',
    empty: 'Chưa có yêu cầu chuẩn bị đang hiệu lực.',
  }[source]
  return <>
    <section id="crm-v3-preparation" className={styles.coordination} aria-labelledby="crm-v3-progress-title">
      <header className={styles.sectionHead}>
        <div><h2 id="crm-v3-progress-title">Yêu cầu chuẩn bị chuyến V3</h2><p role="status">{status}</p></div>
        <Button tone="text" size="compact" onClick={onReload}>Cập nhật tiến độ</Button>
      </header>
      {request && <CrmV3Progress request={request} verified={verified} asm={workSource === 'ready' ? work?.tasks.find(task => task.group === 'ASM') : undefined}
        onResults={onResults} onDossier={onDossier} />}
      <div className={styles.coordinationFooter}>
        {waiting && verified && <div>
          <Notice title="Chưa có nguồn lựa chọn người phụ trách" tone="warning">
            <p>CRM cần nguồn xác minh người phụ trách Tài chính, Quản lý tàu và Quản lý vận hành trước khi gửi yêu cầu V3.</p>
          </Notice>
          {preparation?.requiresReplanning && <p>Cần đối chiếu yêu cầu trước đó đã bị hủy.</p>}
          {canDispatch && preparation?.hasOperatingBudget === false && <Button tone="secondary" size="compact" onClick={onBudget}>Nhập ngân sách vận hành</Button>}
        </div>}
        {received && <details><summary>Chi tiết phân công và đội thuê ngoài</summary><p>CRM xem được tiến độ yêu cầu. Dữ liệu hiện tại chưa cho phép tra cứu đầy đủ chi tiết phân công và đội thuê ngoài.</p></details>}
        {waiting && verified && <p>Chưa có nguồn tra cứu ứng viên và phân công đội vận hành thuê ngoài theo chuyến.</p>}
        {waiting && <Button tone="text" size="compact" onClick={onResults}>Xem chương trình hiện có</Button>}
        {workSource === 'error' && <p>Chưa đọc được kết quả bàn giao của các bộ phận.</p>}
      </div>
    </section>
  </>
}
