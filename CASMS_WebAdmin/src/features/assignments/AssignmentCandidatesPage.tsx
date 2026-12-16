import { useState } from 'react'
import { Notice, PageHeader, Panel } from '@/shared/ui'
import { CLEAN_CORE_ROLE_LABELS, type WebAdminCleanCoreRole } from '@/shared/api/clean-core-roles'
import {
  getAllowedCandidateRolesForActor,
  type AssignmentCandidate,
} from './assignment-candidates-api'
import { AssignmentCandidatePicker } from './AssignmentCandidatePicker'

export function AssignmentCandidatesPage({ actorRole }: { actorRole: WebAdminCleanCoreRole | null }) {
  const [selected, setSelected] = useState<AssignmentCandidate | null>(null)
  const allowedRoles = actorRole ? getAllowedCandidateRolesForActor(actorRole) : []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <PageHeader
        title="Ứng viên phân công"
        description="Tra cứu danh sách nhân sự đang hoạt động đủ điều kiện để chuẩn bị phân công phụ trách tàu và chuyến du thuyền."
      />

      {selected && (
        <Notice tone="success" title="Ứng viên đang chọn">
          <strong>{selected.username}</strong> — {CLEAN_CORE_ROLE_LABELS[selected.role]}.
        </Notice>
      )}

      <Panel title="Danh sách nhân sự đủ điều kiện">
        <AssignmentCandidatePicker
          allowedRoles={allowedRoles}
          selectedId={selected?.id ?? null}
          onSelect={candidate => setSelected(candidate)}
        />
      </Panel>
    </div>
  )
}
