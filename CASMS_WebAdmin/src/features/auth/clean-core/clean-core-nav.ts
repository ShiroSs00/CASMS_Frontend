import type { IconName } from '../../../shared/ui/Icon.tsx'
import type { AdminShellBreadcrumb } from '../../../shared/ui/admin-shell/AdminShellFrame.tsx'
import {
  CLEAN_CORE_ROLE_HOME,
  CLEAN_CORE_ROLE_LABELS,
  type WebAdminCleanCoreRole,
} from './clean-core-iam.ts'

export type CleanCoreNavItem = {
  to: string
  label: string
  icon: IconName
}

export type CleanCoreNavGroup = {
  title: string
  items: readonly CleanCoreNavItem[]
}

export type CleanCoreContextualNavItem = {
  key: string
  label: string
  badge?: string
}

export type CleanCoreContextualNavGroup = {
  title: string
  items: readonly CleanCoreContextualNavItem[]
}

export type CleanCoreContextualNav = {
  backTo: string
  backLabel: string
  title: string
  subtitle?: string
  activeKey: string
  groups: readonly CleanCoreContextualNavGroup[]
  onSelect: (key: string) => void
}

export function getCleanCoreNavGroups(role: WebAdminCleanCoreRole): readonly CleanCoreNavGroup[] {
  switch (role) {
    case 'ADMIN':
      return [{
        title: 'Quản trị',
        items: [
          { to: '/overview', label: 'Tổng quan', icon: 'layoutGrid' },
          { to: '/admin/users', label: 'Quản lý tài khoản', icon: 'users' },
          { to: '/admin/models', label: 'Mô hình tàu', icon: 'ship' },
          { to: '/admin/cabin-types', label: 'Danh mục hạng phòng', icon: 'bedDouble' },
        ],
      }]
    case 'OPERATIONS_MANAGER':
      return [{
        title: 'Vận hành',
        items: [
          { to: '/overview', label: 'Tổng quan', icon: 'layoutGrid' },
          { to: '/ops/cruises', label: 'Phê duyệt & mở bán', icon: 'calendarCheck' },
          { to: '/ops/weather', label: 'Giám sát thời tiết', icon: 'radar' },
          { to: '/ops/port-operations', label: 'Vận hành cảng', icon: 'clock' },
          { to: '/ops/templates', label: 'Khung chuyến', icon: 'clipboardList' },
          { to: '/ops/route-legs', label: 'Chặng di chuyển', icon: 'route' },
          { to: '/ops/governance', label: 'Quy định & mẫu T-3', icon: 'clipboardCheck' },
          { to: '/ops/fleet', label: 'Danh sách tàu', icon: 'anchor' },
          { to: '/ops/cabin-types', label: 'Danh mục hạng phòng', icon: 'bedDouble' },
          { to: '/ops/ports', label: 'Cảng và điểm đến', icon: 'mapPin' },
          { to: '/assignments/candidates', label: 'Phân công nhân viên', icon: 'userRoundCheck' },
        ],
      }]
    case 'CRUISE_MANAGER':
      return [{
        title: 'Kế hoạch chuyến',
        items: [
          { to: '/overview', label: 'Tổng quan', icon: 'layoutGrid' },
          { to: '/cm/cruises', label: 'Chuyến du thuyền', icon: 'calendarRange' },
          { to: '/cm/templates', label: 'Khung chuyến', icon: 'clipboardList' },
          { to: '/cm/route-legs', label: 'Tra cứu chặng', icon: 'route' },
          { to: '/assignments/candidates', label: 'Phân công nhân viên', icon: 'userRoundCheck' },
        ],
      }]
    case 'ACTIVITY_SERVICE_MANAGER':
      return [{
        title: 'Dịch vụ và đối tác',
        items: [
          { to: '/overview', label: 'Tổng quan', icon: 'layoutGrid' },
          { to: '/asm/cruises', label: 'Chuyến phụ trách', icon: 'calendarCheck' },
          { to: '/asm/suppliers', label: 'Đối tác cung ứng', icon: 'building2' },
          { to: '/asm/ship-activities', label: 'Hoạt động trên tàu', icon: 'conciergeBell' },
          { to: '/asm/placements', label: 'Bố trí dịch vụ', icon: 'layers' },
          { to: '/asm/ports', label: 'Cảng và điểm đến', icon: 'mapPin' },
        ],
      }]
    case 'SHIP_MANAGER':
      return [{
        title: 'Quản lý tàu',
        items: [
          { to: '/overview', label: 'Tổng quan', icon: 'layoutGrid' },
          { to: '/ship/fleet', label: 'Tàu của tôi', icon: 'ship' },
          { to: '/ship/cabin-types', label: 'Danh mục hạng phòng', icon: 'bedDouble' },
        ],
      }]
    case 'STAFF_MANAGER':
      return [{
        title: 'Nhân sự chuyến',
        items: [
          { to: '/overview', label: 'Tổng quan', icon: 'layoutGrid' },
          { to: '/staff', label: 'Vận hành chuyến', icon: 'usersRound' },
        ],
      }]
    case 'FINANCE_OFFICER':
      return [{
        title: 'Tài chính',
        items: [
          { to: '/overview', label: 'Tổng quan', icon: 'layoutGrid' },
          { to: '/finance/operations', label: 'Chi phí & quyết toán', icon: 'receiptText' },
          { to: '/finance/contracts', label: 'Hợp đồng và đơn giá', icon: 'wallet' },
        ],
      }]
    case 'SUPPLIER':
      return [{
        title: 'Không gian cung ứng',
        items: [
          { to: '/overview', label: 'Tổng quan', icon: 'layoutGrid' },
          { to: '/supplier/offerings', label: 'Dịch vụ và hoạt động', icon: 'conciergeBell' },
          { to: '/supplier/products', label: 'Sản phẩm / món', icon: 'package' },
          { to: '/supplier/menus', label: 'Thực đơn', icon: 'bookOpen' },
          { to: '/supplier/contracts', label: 'Hợp đồng và đơn giá', icon: 'receiptText' },
          { to: '/supplier/teams', label: 'Đội nhân sự', icon: 'usersRound' },
          { to: '/supplier/shore-confirmations', label: 'Xác nhận tour bờ', icon: 'calendarCheck' },
        ],
      }]
  }
}

export type SupplierNavCapabilityProfile = {
  readonly kind: 'SERVICE_ACTIVITY' | 'CREW' | 'COMBINED'
  readonly capabilities: readonly string[]
  readonly canCreateTeam?: boolean
}

/**
 * Filters SUPPLIER sidebar navigation strictly by supplier kind and capabilities (fail-closed).
 * - Before profile loads (`null`): hides `/supplier/teams` and `/supplier/shore-confirmations` so non-eligible suppliers never see them.
 * - `CREW` suppliers (ship crew / housekeeping): shows Overview, Contracts, and Crew Teams only.
 * - `COMBINED` suppliers: shows service items plus Teams (when authorized) and Shore Confirmations (when `SHORE_ACTIVITY` granted).
 * - `SERVICE_ACTIVITY` suppliers: hides Crew Teams, and hides Shore Confirmations unless `SHORE_ACTIVITY` is granted.
 */
export function filterSupplierNavGroups(
  groups: readonly CleanCoreNavGroup[],
  profile: SupplierNavCapabilityProfile | null | undefined,
): readonly CleanCoreNavGroup[] {
  return groups
    .map(group => ({
      ...group,
      items: group.items.filter(item => {
        if (!profile) {
          return item.to !== '/supplier/teams' && item.to !== '/supplier/shore-confirmations'
        }
        if (profile.kind === 'CREW') {
          return item.to === '/overview' || item.to === '/supplier/contracts' || item.to === '/supplier/teams'
        }
        if (profile.kind === 'COMBINED') {
          if (item.to === '/supplier/teams') {
            return profile.canCreateTeam === true
              || profile.capabilities.includes('SHIP_CREW')
              || profile.capabilities.includes('HOUSEKEEPING_CREW')
          }
          if (item.to === '/supplier/shore-confirmations' && !profile.capabilities.includes('SHORE_ACTIVITY')) {
            return false
          }
          return true
        }
        if (item.to === '/supplier/teams') return false
        if (item.to === '/supplier/shore-confirmations' && !profile.capabilities.includes('SHORE_ACTIVITY')) {
          return false
        }
        return true
      }),
    }))
    .filter(group => group.items.length > 0)
}

export function buildCleanCoreBreadcrumbs(params: {
  pathname: string
  role: WebAdminCleanCoreRole
  navGroups: readonly CleanCoreNavGroup[]
  contextualNav?: CleanCoreContextualNav | null
  isAllowed: boolean
}): AdminShellBreadcrumb[] {
  const { pathname, role, navGroups, contextualNav, isAllowed } = params
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  const roleLabel = CLEAN_CORE_ROLE_LABELS[role]
  const allItems = navGroups.flatMap(g => g.items)
  const matchedItem = allItems.find(
    item => normalized === item.to || normalized.startsWith(`${item.to}/`),
  )

  if (!isAllowed) {
    return [{ label: roleLabel, to: CLEAN_CORE_ROLE_HOME[role] }, { label: 'Không có quyền truy cập' }]
  }

  if (contextualNav) {
    const activeSub = contextualNav.groups
      .flatMap(g => g.items)
      .find(item => item.key === contextualNav.activeKey)
    const backAllowed = allItems.some(
      i => contextualNav.backTo === i.to || contextualNav.backTo.startsWith(`${i.to}/`),
    )
    const crumbs: AdminShellBreadcrumb[] = [
      {
        label: matchedItem?.label ?? contextualNav.backLabel,
        to: backAllowed ? contextualNav.backTo : undefined,
      },
      { label: contextualNav.title },
    ]
    if (activeSub && activeSub.label !== contextualNav.title) {
      crumbs.push({ label: activeSub.label })
    }
    return crumbs
  }

  if (matchedItem) {
    if (normalized === matchedItem.to) {
      return [{ label: matchedItem.label }]
    }
    if (normalized.endsWith('/new')) {
      return [{ label: matchedItem.label, to: matchedItem.to }, { label: 'Tạo mới' }]
    }
    return [{ label: matchedItem.label, to: matchedItem.to }, { label: 'Chi tiết' }]
  }

  return [{ label: roleLabel }]
}
