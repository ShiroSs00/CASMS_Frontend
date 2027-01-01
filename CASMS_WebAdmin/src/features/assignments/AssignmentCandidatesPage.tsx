import { useNavigate } from 'react-router'
import { Button, PageHeader, Panel } from '@/shared/ui'
import type { WebAdminCleanCoreRole } from '@/shared/api/clean-core-roles'
import {
  getAllowedCandidateRolesForActor,
  type AssignmentCandidate,
} from './assignment-candidates-api'
import { AssignmentCandidatePicker } from './AssignmentCandidatePicker'

function targetWorkspaceRoute(role: AssignmentCandidate['role']): { to: string; label: string } {
  if (role === 'SHIP_MANAGER') {
    return { to: '/ops/fleet', label: 'Phân công tại Danh sách tàu' }
  }
  if (role === 'CRUISE_MANAGER' || role === 'STAFF_MANAGER') {
    return { to: '/ops/cruises', label: 'Phân công tại Hồ sơ chuyến' }
  }
  if (role === 'ACTIVITY_SERVICE_MANAGER') {
    return { to: '/cm/cruises', label: 'Phân công tại Chuyến du thuyền' }
  }
  return { to: '/overview', label: 'Về Tổng quan' }
}

export function AssignmentCandidatesPage({ actorRole }: { actorRole: WebAdminCleanCoreRole | null }) {
  const navigate = useNavigate()
  const allowedRoles = actorRole ? getAllowedCandidateRolesForActor(actorRole) : []

  const workspaceShortcuts =
    actorRole === 'OPERATIONS_MANAGER'
      ? [
          {
            title: 'Phân công cho chuyến du thuyền',
            description: 'Giao hoặc bàn giao Quản lý chuyến và Quản lý nhân sự chuyến trong mục Nguồn lực của từng hồ sơ chuyến.',
            actionLabel: 'Mở Phê duyệt & mở bán',
            to: '/ops/cruises',
          },
          {
            title: 'Phân công phụ trách tàu',
            description: 'Giao hoặc bàn giao Quản lý tàu trực tiếp trên từng hồ sơ tàu đang khai thác.',
            actionLabel: 'Mở Danh sách tàu',
            to: '/ops/fleet',
          },
        ]
      : actorRole === 'CRUISE_MANAGER'
        ? [
            {
              title: 'Phân công Quản lý hoạt động & dịch vụ',
              description: 'Chọn hồ sơ chuyến ở trạng thái Bản nháp → mục Nguồn lực để giao phụ trách chương trình dịch vụ.',
              actionLabel: 'Mở Chuyến du thuyền',
              to: '/cm/cruises',
            },
          ]
        : []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <PageHeader
        title="Danh bạ nhân sự sẵn sàng phân công"
        description="Tra cứu nhân sự đang hoạt động theo vai trò đủ điều kiện phân công. Để thực hiện giao hoặc bàn giao phụ trách, mở trực tiếp hồ sơ tàu hoặc chuyến du thuyền tương ứng."
      />

      {workspaceShortcuts.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '12px',
          }}
        >
          {workspaceShortcuts.map(item => (
            <div
              key={item.to}
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '10px',
                padding: '14px 16px',
                borderRadius: '10px',
                border: '1px solid var(--border-default, #d5e0e4)',
                background: 'var(--surface-default, #ffffff)',
              }}
            >
              <div>
                <strong style={{ display: 'block', color: 'var(--text-primary, #0b2a4a)', marginBottom: '4px' }}>
                  {item.title}
                </strong>
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary, #506777)' }}>
                  {item.description}
                </p>
              </div>
              <div>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate(item.to)}>
                  {item.actionLabel} →
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Panel
        title="Danh sách nhân sự đang hoạt động theo vai trò"
        subtitle="Lưu ý: trạng thái “Phù hợp vai trò” xác nhận tài khoản đủ quyền nhận việc; xung đột lịch cụ thể được kiểm tra khi xác nhận trên từng tàu hoặc chuyến."
      >
        <AssignmentCandidatePicker
          allowedRoles={allowedRoles}
          renderRowAction={candidate => {
            const target = targetWorkspaceRoute(candidate.role)
            return (
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                disabled={!candidate.eligible}
                onClick={() => navigate(target.to)}
              >
                {target.label} →
              </Button>
            )
          }}
        />
      </Panel>
    </div>
  )
}
