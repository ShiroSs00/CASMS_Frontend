import { Navigate, useLocation } from 'react-router'
import { routes, workspaceFromPathname } from '@/shared/routing'
import { ShipOperationsWorkspace } from './ShipOperationsWorkspace'

export function StaffingInboxPage() {
  return <Navigate to="/hr/employees" replace />
}

export function StaffingReviewInboxPage() {
  const workspace = workspaceFromPathname(useLocation().pathname)
  if (workspace === 'ship-management') {
    return <ShipOperationsWorkspace />
  }
  return <Navigate to={routes.operations.reviews.list()} replace />
}
