import { Button, Notice } from '@/shared/ui'
import type { Preparation } from '../staffing/staffing-api'
import type { Work } from './CruiseWorkHandoff'
import type { SourceLoadState } from '../model/preparation-review-model'
import { CrmV3Progress } from './CrmV3Progress'
import { CrmWorkforceWorkspace } from './CrmWorkforceWorkspace'
import { CrmReturnShipAction } from './CrmReturnShipAction'
import styles from './CrmCruiseWorkspace.module.css'

export function CrmV3Preparation({ cruiseId, refreshKey, preparation, source, work, workSource, canDispatch, planStatus, onReload, onBudget, onResults, onDossier }: {
  cruiseId: string; refreshKey: string
  preparation: Preparation | null; source: SourceLoadState; work: Work | null; workSource: SourceLoadState
  canDispatch: boolean; planStatus?: string | null; onReload: () => void; onBudget: () => void; onResults: () => void; onDossier: () => void
}) {
  const request = preparation?.request?.workflowVersion === 'V3' ? preparation.request : null
  const historicalReturned = preparation?.request && preparation.request.workflowVersion !== 'V3' && ['RETURNED', 'CANCELLED'].includes(preparation.request.status)
    ? preparation.request
    : null
  const verified = source === 'ready' || source === 'empty'
  const waiting = !request || ['RETURNED', 'CANCELLED'].includes(request.status)
  const status = {
    loading: 'Đang tải yêu cầu chuẩn bị…', stale: 'Đang đối chiếu tiến độ hiện hành…',
    error: 'Chưa tải được yêu cầu chuẩn bị.', denied: 'Chưa xác minh được quyền xem yêu cầu của chuyến.',
    ready: 'Đã đọc yêu cầu hiện hành.', empty: 'Chưa có yêu cầu chuẩn bị đang hiệu lực.',
  }[source]
  return <>
    <nav className={styles.coordinationNav} aria-label="Các công việc phối hợp chuyến">
      <a href="#crm-coordination-needs">Nhu cầu và định biên</a>
      <a href="#crm-coordination-teams">Đội nhân lực</a>
      <a href="#crm-coordination-managers">Người phụ trách</a>
      <a href="#crm-coordination-review">Rà soát và gửi yêu cầu</a>
      <a href="#crm-v3-preparation">Tiến độ các bộ phận</a>
    </nav>
    {historicalReturned?.returnReason && (
      <Notice title="Ghi chú từ yêu cầu trước đó" tone="warning">
        <p>{historicalReturned.returnReason}</p>
      </Notice>
    )}
    <CrmWorkforceWorkspace
      cruiseId={cruiseId}
      refreshKey={refreshKey}
      preparation={preparation}
      preparationSource={source}
      canDispatch={canDispatch}
      onReload={onReload}
      onBudget={onBudget}
    />
    <section id="crm-v3-preparation" className={styles.coordination} aria-labelledby="crm-v3-progress-title">
      <header className={styles.sectionHead}>
        <div><h2 id="crm-v3-progress-title">6. Tiến độ phối hợp các bộ phận</h2><p role="status">{status}</p></div>
        <Button tone="text" size="compact" onClick={onReload}>Cập nhật tiến độ</Button>
      </header>
      <CrmV3Progress request={request} verified={verified} asm={workSource === 'ready' ? work?.tasks.find(task => task.group === 'ASM') : undefined}
        departmentProgress={preparation?.departmentProgress}
        onResults={onResults} onDossier={onDossier} />
      <CrmReturnShipAction
        cruiseId={cruiseId}
        request={request}
        verified={verified}
        canDispatch={canDispatch}
        planStatus={planStatus}
        onReload={onReload}
      />
      <div className={styles.coordinationFooter}>
        {waiting && verified && (
          <p>{canDispatch ? 'Chọn người phụ trách, lưu ngân sách và xử lý điều kiện gửi chuẩn bị từ máy chủ. Định biên và bàn giao an toàn được hoàn thiện ở các bước tiếp theo.' : 'Yêu cầu chuẩn bị chỉ được gửi khi hồ sơ cho phép chỉnh sửa.'}</p>
        )}
        {!waiting && <p>Kết quả chuẩn bị được cập nhật theo trạng thái yêu cầu do hệ thống trả về.</p>}
        {workSource === 'error' && <p>Chưa đọc được kết quả bàn giao của các bộ phận.</p>}
      </div>
    </section>
  </>
}
