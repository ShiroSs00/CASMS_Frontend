import { Navigate, useLocation } from 'react-router'
import { activeWorkspacePrefix } from '@/shared/routing'

export function FleetDashboardPage() {
  const { pathname } = useLocation()
  return <Navigate to={`${activeWorkspacePrefix(pathname, 'ship-management')}/ships`} replace />
}
