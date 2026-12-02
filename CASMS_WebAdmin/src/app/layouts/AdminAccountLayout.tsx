import { useState } from 'react'
import { Outlet } from 'react-router'
import { AdminAccountActions, useAuth } from '@/features/auth'
import { NotificationBell } from '@/features/notifications'
import { AdminAccountContext, AdminRoleContext } from '@/shared/ui/admin-shell'
import { useSessionAccess } from '@/shared/auth'

function HeaderAccountControls() {
  const [activePopover, setActivePopover] = useState<'none' | 'notifications' | 'account'>('none')
  return (
    <>
      <NotificationBell
        variant="light"
        open={activePopover === 'notifications'}
        onOpenChange={open => setActivePopover(open ? 'notifications' : 'none')}
      />
      <span
        aria-hidden="true"
        style={{
          width: '1px',
          height: '24px',
          background: 'var(--border-default)',
          flex: 'none',
        }}
      />
      <AdminAccountActions
        open={activePopover === 'account'}
        onOpenChange={open => setActivePopover(open ? 'account' : 'none')}
      />
    </>
  )
}

export function AdminAccountLayout() {
  const { user } = useAuth()
  const access = useSessionAccess()
  const roles = access.status === 'ready' && access.userId === user?.id ? access.roles : []
  return (
    <AdminRoleContext value={roles}>
      <AdminAccountContext value={<HeaderAccountControls key={user?.id ?? 'anonymous'} />}>
        <Outlet key={user?.id ?? 'anonymous'} />
      </AdminAccountContext>
    </AdminRoleContext>
  )
}
