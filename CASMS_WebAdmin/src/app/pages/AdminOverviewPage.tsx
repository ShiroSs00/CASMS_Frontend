import { Navigate } from 'react-router'
import { useSessionAccess } from '@/shared/auth'
import { workspaceLandingPath, type StaffWorkspaceId } from '@/shared/routing'
import { AdminShell, staffRoleHome } from '@/shared/ui/admin-shell'
import { Button, Notice, PageHeader } from '@/shared/ui'

export function WorkspaceRootRedirect({ workspace }: { workspace?: StaffWorkspaceId } = {}) {
  const access = useSessionAccess()
  const target = workspace
    ? workspaceLandingPath(workspace, access.roles, access) ?? staffRoleHome(access.roles, access)
    : staffRoleHome(access.roles, access)

  if (target && target !== `/${workspace ?? 'admin'}`) {
    return <Navigate to={target} replace />
  }

  return (
    <AdminShell>
      <div style={{ display: 'grid', gap: 'var(--space-5)' }}>
        <PageHeader title="Tổng quan" />
        <Notice title="Tài khoản chưa được cấp quyền truy cập chức năng" tone="warning">
          <p>Liên hệ quản trị hệ thống để được cấp quyền phù hợp với công việc, sau đó thử tải lại quyền.</p>
          <div style={{ marginTop: 'var(--space-3)' }}>
            <Button tone="secondary" autoWidth onClick={access.retry}>Thử tải lại quyền</Button>
          </div>
        </Notice>
      </div>
    </AdminShell>
  )
}

export function AdminOverviewPage() {
  return <WorkspaceRootRedirect workspace="admin" />
}
