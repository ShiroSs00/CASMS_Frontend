import { useCallback, useState } from 'react'
import { Notice, PageHeader, Panel } from '@/shared/ui'
import { CLEAN_CORE_ROLE_LABELS, type WebAdminCleanCoreRole } from '@/shared/api/clean-core-roles'
import {
  getAllowedCandidateRolesForActor,
  type AssignmentCandidate,
} from './assignment-candidates-api'
import { AssignmentCandidatePicker } from './AssignmentCandidatePicker'

function targetWorkspaceGuidance(role: AssignmentCandidate['role']): string {
  if (role === 'SHIP_MANAGER') {
    return 'Để giao phụ trách tàu, mở mục Danh sách tàu → chọn hồ sơ tàu cần bàn giao.'
  }
  if (role === 'CRUISE_MANAGER' || role === 'STAFF_MANAGER') {
    return 'Để phân công cho chuyến du thuyền, mở mục Phê duyệt & mở bán → chọn hồ sơ chuyến → mục Nguồn lực.'
  }
  if (role === 'ACTIVITY_SERVICE_MANAGER') {
    return 'Để giao phụ trách chương trình dịch vụ, mở mục Chuyến du thuyền → chọn hồ sơ chuyến bản nháp → mục Nguồn lực.'
  }
  return 'Mở hồ sơ tàu hoặc chuyến du thuyền tương ứng để xác nhận phân công.'
}

export function AssignmentCandidatesPage({ actorRole }: { actorRole: WebAdminCleanCoreRole | null }) {
  const [selectionState, setSelectionState] = useState<{
    actorRole: WebAdminCleanCoreRole | null
    candidate: AssignmentCandidate
  } | null>(null)
  const allowedRoles = actorRole ? getAllowedCandidateRolesForActor(actorRole) : []
  const selected = selectionState && selectionState.actorRole === actorRole ? selectionState.candidate : null

  const clearSelection = useCallback(() => {
    setSelectionState(null)
  }, [])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <PageHeader
        title="Phân công nhân viên"
        description="Tra cứu nhân sự đang hoạt động phù hợp vai trò để chuẩn bị phân công phụ trách tàu và chuyến du thuyền. Chọn tại đây chỉ để tra cứu và chưa tạo phân công."
      />

      {selected && (
        <Notice tone="info" title="Đã chọn để tra cứu (chưa lưu phân công)">
          <div>
            <strong>{selected.username}</strong> — {CLEAN_CORE_ROLE_LABELS[selected.role]}.
          </div>
          <div style={{ marginTop: 4 }}>
            {targetWorkspaceGuidance(selected.role)} Lưu ý: “Phù hợp vai trò” chưa đảm bảo không xung đột lịch khi giao việc.
          </div>
        </Notice>
      )}

      <Panel title="Danh sách nhân sự phù hợp vai trò">
        <AssignmentCandidatePicker
          allowedRoles={allowedRoles}
          selectedId={selected?.id ?? null}
          onSelect={candidate => setSelectionState({ actorRole, candidate })}
          onSelectionInvalidated={clearSelection}
        />
      </Panel>
    </div>
  )
}
