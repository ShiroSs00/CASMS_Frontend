import { Navigate, useLocation } from 'react-router'
import { routes, workspaceFromPathname } from '@/shared/routing'
import { ButtonLink, Notice } from '@/shared/ui'
import { CruiseFrame } from '../components/CruiseUI'
import { ShipOperationsWorkspace } from './ShipOperationsWorkspace'

export function StaffingInboxPage() {
  return <Navigate to="/hr/employees" replace />
}

export function StaffingReviewInboxPage() {
  const workspace = workspaceFromPathname(useLocation().pathname)
  if (workspace === 'ship-management') {
    return <ShipOperationsWorkspace />
  }
  return (
    <CruiseFrame>
      <Notice title="Phê duyệt chuẩn bị chuyến nằm trong hồ sơ xét duyệt" tone="info">
        <p>Quản lý vận hành rà soát toàn bộ phương án tàu, vị trí phục vụ và nhân lực trực tiếp trong hồ sơ xét duyệt chuyến.</p>
        <ButtonLink to={routes.operations.reviews.list()} tone="secondary" autoWidth>
          Mở danh sách hồ sơ xét duyệt
        </ButtonLink>
      </Notice>
    </CruiseFrame>
  )
}
