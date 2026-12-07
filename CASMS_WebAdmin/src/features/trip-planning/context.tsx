import { useRef, type ReactNode } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { AdminShell } from '@/shared/ui/admin-shell'
import { liveGateway } from './api/live'
import { Context } from './planning-context'
import styles from './Planning.module.css'

export function PlanningProvider({ children }: { children: ReactNode }) {
  const access = useSessionAccess()
  const unsavedRef = useRef(false)
  const can = (permission: string) => access.canDo(permission)

  return (
    <AdminShell>
      <div className={styles.workspace}>
        <Context
          value={{
            gateway: liveGateway,
            root: '/cruise-management/trips',
            can,
            actorId: access.userId ?? '',
            unsavedRef,
          }}
        >
          {children}
        </Context>
      </div>
    </AdminShell>
  )
}
