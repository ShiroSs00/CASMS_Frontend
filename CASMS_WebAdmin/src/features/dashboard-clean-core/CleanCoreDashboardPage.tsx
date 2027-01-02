import { useEffect } from 'react'
import { Notice, PageHeader, Panel } from '@/shared/ui'
import type { DashboardPorts, DashboardSessionPort } from './dashboard-ports'
import { AdminOverviewView } from './AdminOverviewView'
import { ActivityServiceOverviewView } from './ActivityServiceOverviewView'
import { CruiseManagerOverviewView } from './CruiseManagerOverviewView'
import { FinanceOverviewView } from './FinanceOverviewView'
import { OperationsOverviewView } from './OperationsOverviewView'
import { ShipManagerOverviewView } from './ShipManagerOverviewView'
import { StaffManagerOverviewView } from './StaffManagerOverviewView'
import { SupplierOverviewView } from './SupplierOverviewView'

/**
 * Single authenticated /overview entrypoint for all 8 WebAdmin Clean Core roles.
 * Strictly reads role from authenticated session prop (NEVER from URL params or query strings)
 * and keys each role view by session generation + actorId + role to guarantee zero flash
 * of stale data across user switches or logout.
 */
export function CleanCoreDashboardPage({
  session,
  ports,
}: {
  session: DashboardSessionPort | null
  ports: DashboardPorts
}) {
  useEffect(() => {
    document.title = 'Tổng quan — OceVie'
  }, [])
  if (!session) {
    return (
      <Panel>
        <PageHeader title="Tổng quan" description="Đang xác thực phiên làm việc" />
        <Notice tone="info" title="Yêu cầu đăng nhập">
          Vui lòng đăng nhập để xem không gian tổng quan theo vai trò của bạn.
        </Notice>
      </Panel>
    )
  }

  const { role, actorId, generation, supplierCapabilities } = session
  const sessionKey = `${generation}:${actorId}:${role}`

  switch (role) {
    case 'OPERATIONS_MANAGER':
      return <OperationsOverviewView key={sessionKey} actorId={actorId} ports={ports} />
    case 'FINANCE_OFFICER':
      return <FinanceOverviewView key={sessionKey} actorId={actorId} ports={ports} />
    case 'CRUISE_MANAGER':
      return <CruiseManagerOverviewView key={sessionKey} actorId={actorId} />
    case 'ACTIVITY_SERVICE_MANAGER':
      return <ActivityServiceOverviewView key={sessionKey} actorId={actorId} ports={ports} />
    case 'SHIP_MANAGER':
      return <ShipManagerOverviewView key={sessionKey} actorId={actorId} ports={ports} />
    case 'STAFF_MANAGER':
      return <StaffManagerOverviewView key={sessionKey} actorId={actorId} ports={ports} />
    case 'SUPPLIER':
      return (
        <SupplierOverviewView
          key={sessionKey}
          actorId={actorId}
          ports={ports}
          supplierCapabilities={supplierCapabilities}
        />
      )
    case 'ADMIN':
      return <AdminOverviewView key={sessionKey} actorId={actorId} ports={ports} />
  }
}
