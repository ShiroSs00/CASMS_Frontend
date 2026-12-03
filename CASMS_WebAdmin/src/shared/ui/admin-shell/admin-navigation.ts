import type { IconName } from '../Icon'
import { hasPermissions } from '@/shared/auth'
import { businessCopy } from '@/shared/i18n/business-copy'
import { roleLabels } from '@/shared/i18n/role-labels'
import {
  accessibleWorkspaces,
  canAccessCanonicalRoute,
  resolveLegacyAdminPath,
  ROLE_TO_WORKSPACE,
  STAFF_WORKSPACES,
  workspaceFromPathname,
  workspaceLandingPath,
  type StaffWorkspaceId,
} from '@/shared/routing'

/** Access = union of role work scopes AND current /auth/me permissions. */
export type AdminNavigationItem = {
  icon: IconName
  label: string
  to?: string
  permissions?: readonly string[]
  permissionMode?: 'ANY' | 'ALL'
  roles?: readonly string[]
}
export type WorkspaceId = 'schedule' | 'operations' | 'services'
export type AdminAccess = { status: string; permissions: readonly string[]; roles?: readonly string[] }
export type AdminWorkspace = {
  id: WorkspaceId
  title: string
  shortTitle: string
  description: string
  responsibility: string
  permissions: readonly string[]
  tools: readonly string[]
  steps: readonly string[]
  action: { label: string; to: string; permission: string }
}

export type AdminNavigationGroup = {
  id: string
  label: string
  items: AdminNavigationItem[]
  direct?: boolean
}

const staffRolePriority = [
  'ADMIN',
  'CRUISE_MANAGER',
  'HR_MANAGER',
  'OPERATIONS_MANAGER',
  'SHIP_MANAGER',
  'ACTIVITY_SERVICE_MANAGER',
  'ONBOARD_STAFF',
  'BOOKING_AGENT',
  'CUSTOMER_SERVICE',
  'CHECKIN_STAFF',
  'FINANCE_OFFICER',
] as const

export function primaryStaffRole(roles: readonly string[]) {
  return staffRolePriority.find(r => roles.includes(r))
}

/**
 * Resolve the active workspace from the current pathname (for multi-role users),
 * falling back to the user's first accessible workspace or primary role.
 */
export function resolveActiveWorkspace(
  pathname: string,
  roles: readonly string[],
  access?: AdminAccess,
): StaffWorkspaceId | null {
  const currentRoles = access?.roles ?? roles
  const fromPath = workspaceFromPathname(pathname)
  if (fromPath && currentRoles.includes(STAFF_WORKSPACES[fromPath].role)) {
    return fromPath
  }
  if (access?.status === 'ready') {
    const first = accessibleWorkspaces(currentRoles, access)[0]
    if (first) return first.id
  }
  const primary = primaryStaffRole(currentRoles)
  return primary ? ROLE_TO_WORKSPACE[primary] ?? null : null
}

export function staffRoleHome(roles: readonly string[], access?: AdminAccess): string | null {
  const currentRoles = access?.roles ?? roles
  if (!primaryStaffRole(currentRoles) || access?.status !== 'ready') return null
  const workspaces = accessibleWorkspaces(currentRoles, access)
  for (const ws of workspaces) {
    const landing = workspaceLandingPath(ws.id, currentRoles, access)
    if (landing) return landing
  }
  return null
}

export function staffRoleLabel(roles: readonly string[], activeWorkspace?: StaffWorkspaceId | null) {
  if (activeWorkspace && STAFF_WORKSPACES[activeWorkspace]) {
    return STAFF_WORKSPACES[activeWorkspace].label
  }
  const role = primaryStaffRole(roles)
  return role ? roleLabels[role] : 'Khu vực nhân sự'
}

export const adminWorkspaces: readonly AdminWorkspace[] = [
  {
    id: 'schedule',
    title: 'Quản lý lịch trình',
    shortTitle: 'Lịch trình',
    description: 'Lập và chốt lịch trình mẫu; gửi kế hoạch khởi hành để Quản lý vận hành xét duyệt.',
    responsibility: 'Khung chuyến, lịch trình và chuyến khởi hành',
    permissions: ['TRIP_READ', 'CRUISE_READ'],
    tools: ['trips', 'cruises'],
    steps: [
      'Tạo thông tin chuyến và chọn thời lượng, phạm vi.',
      'Sắp xếp các ngày và lần ghé cảng.',
      'Bổ sung hoạt động, tham quan và khung phục vụ.',
      businessCopy('workspace.crm.finalizeStep'),
      businessCopy('workspace.crm.departureStep'),
    ],
    action: { label: 'Tạo chuyến đi', to: '/cruise-management/trips/new', permission: 'TRIP_CREATE' },
  },
  {
    id: 'operations',
    title: 'Quản lý vận hành',
    shortTitle: 'Vận hành',
    description: businessCopy('workspace.ops.description'),
    responsibility: 'Tàu · Điều phối · Tuân thủ',
    permissions: ['SHIP_READ', 'REGULATION_READ', 'OPERATIONAL_ISSUE_READ'],
    tools: ['ships', 'decks', 'cabins', 'bookings', 'issues', 'regulations'],
    steps: [
      'Kiểm tra tàu, boong và cabin.',
      'Rà soát lịch trình và thông tin chuyến.',
      'Theo dõi quy định áp dụng và sự cố.',
      'Phối hợp xử lý, xác minh và báo cáo.',
    ],
    action: { label: 'Ghi nhận sự cố', to: '/operations/issues/new', permission: 'OPERATIONAL_ISSUE_CREATE' },
  },
  {
    id: 'services',
    title: 'Quản lý hoạt động và dịch vụ',
    shortTitle: 'Hoạt động và dịch vụ',
    description: 'Quản lý hoạt động, dịch vụ trên tàu và tour trên bờ trong cùng một khu vực.',
    responsibility: 'Hoạt động · Dịch vụ · Tour trên bờ',
    permissions: ['ACTIVITY_READ', 'SERVICE_READ', 'EXCURSION_READ'],
    tools: [
      'activities',
      'services',
      'products',
      'service-packages',
      'cruise-package-templates',
      'service-requests',
      'package-assignments',
      'suppliers',
      'shore-excursions',
      'tour-groups',
    ],
    steps: [
      'Chuẩn bị hoạt động trên tàu và tour ghé cảng.',
      'Cấu hình dịch vụ, sản phẩm, gói và quyền lợi.',
      'Quản lý đăng ký, phân nhóm và điểm danh.',
      'Theo dõi yêu cầu phục vụ và trạng thái hoạt động.',
    ],
    action: { label: 'Tạo hoạt động mẫu', to: '/asm/catalog/activities/new', permission: 'ACTIVITY_CREATE' },
  },
]

export function canOpenAdminItem(item: AdminNavigationItem, access: AdminAccess) {
  return (
    Boolean(item.to)
    && access.status === 'ready'
    && Boolean(
      item.permissionMode
      && item.permissions
      && hasPermissions(access, {
        mode: item.permissionMode,
        permissions: item.permissions,
        roles: item.roles,
      }),
    )
  )
}

export function canEnterWorkspace(workspace: AdminWorkspace, access: AdminAccess) {
  return access.status === 'ready' && hasPermissions(access, { mode: 'ANY', permissions: workspace.permissions })
}

export function workspaceForPath(pathname: string) {
  const ws = workspaceFromPathname(pathname)
  if (ws === 'cruise-management') return adminWorkspaces[0]
  if (ws === 'asm') return adminWorkspaces[2]
  if (ws === 'operations' || ws === 'ship-management') return adminWorkspaces[1]
  return undefined
}

/**
 * Unified route authorization check for both canonical workspace paths and legacy `/admin/*` paths.
 * Fail-closed: unknown or unauthorized routes return false.
 */
export function canRoleOpenAdminPath(
  roles: readonly string[],
  pathname: string,
  search = '',
  access?: AdminAccess,
): boolean {
  const currentRoles = access?.roles ?? roles
  if (!primaryStaffRole(currentRoles) || access?.status !== 'ready') return false
  if (!pathname || pathname.includes('\\') || pathname.includes('%')) return false
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname

  if (canAccessCanonicalRoute(currentRoles, cleanPath, access)) {
    return true
  }

  // Legacy `/admin` entry for non-ADMIN staff redirects to their authorized workspace home
  if (cleanPath === '/admin') {
    return Boolean(staffRoleHome(currentRoles, access))
  }

  // Legacy `/admin/*` compatibility paths are allowed only if they resolve to an authorized canonical target
  if (cleanPath.startsWith('/admin/')) {
    return Boolean(resolveLegacyAdminPath(cleanPath, search, '', currentRoles, access))
  }

  return false
}

type WorkspaceNavGroupSpec = {
  id: string
  label: string
  direct?: boolean
  items: readonly AdminNavigationItem[]
}

const WORKSPACE_NAV_GROUPS: Readonly<Record<StaffWorkspaceId, readonly WorkspaceNavGroupSpec[]>> = {
  admin: [
    {
      id: 'accounts',
      label: 'Tài khoản và phân quyền',
      items: [
        { icon: 'users', label: 'Nhân viên', to: '/admin/system', permissionMode: 'ANY', permissions: ['USER_READ'] },
      ],
    },
    {
      id: 'designs',
      label: 'Thiết kế tàu',
      items: [
        { icon: 'layers', label: 'Loại tàu', to: '/admin/ship-types', permissionMode: 'ALL', permissions: [], roles: ['ADMIN'] },
        { icon: 'radar', label: 'Thiết bị định vị', to: '/admin/ship-models', permissionMode: 'ALL', permissions: ['SHIP_READ', 'SHIP_MODEL_READ'] },
      ],
    },
    {
      id: 'fleet',
      label: 'Tra cứu tàu',
      items: [
        { icon: 'ship', label: 'Danh sách tàu', to: '/admin/ships', permissionMode: 'ANY', permissions: ['SHIP_READ'] },
        { icon: 'ship', label: 'Tổng quan tàu', to: '/admin/fleet-dashboard', permissionMode: 'ANY', permissions: ['SHIP_READ'] },
      ],
    },
  ],
  'ship-management': [
    {
      id: 'ships',
      label: 'Quản lý tàu',
      direct: true,
      items: [
        { icon: 'ship', label: 'Quản lý tàu', to: '/ship-management/ships', permissionMode: 'ANY', permissions: ['SHIP_READ'] },
      ],
    },
    {
      id: 'ship-models',
      label: 'Thiết bị định vị',
      direct: true,
      items: [
        { icon: 'radar', label: 'Thiết bị định vị', to: '/ship-management/ship-models', permissionMode: 'ALL', permissions: ['SHIP_READ', 'SHIP_MODEL_READ'] },
      ],
    },
    {
      id: 'staffing-reviews',
      label: 'Phương án vận hành',
      direct: true,
      items: [
        { icon: 'clipboardList', label: 'Phương án vận hành', to: '/ship-management/staffing-reviews', permissionMode: 'ALL', permissions: ['CRUISE_PREPARATION_READ'] },
      ],
    },
  ],
  'cruise-management': [
    {
      id: 'planning',
      label: 'Thiết kế hành trình',
      items: [
        { icon: 'route', label: 'Khung chuyến', to: '/cruise-management/trips', permissionMode: 'ALL', permissions: ['TRIP_READ'] },
        { icon: 'globe', label: 'Phạm vi tour', to: '/cruise-management/trips/geography', permissionMode: 'ALL', permissions: ['TRIP_READ'], roles: ['CRUISE_MANAGER'] },
      ],
    },
    {
      id: 'departures',
      label: 'Tổ chức chuyến',
      items: [
        { icon: 'calendarDays', label: 'Chuyến khởi hành', to: '/cruise-management/cruises', permissionMode: 'ANY', permissions: ['CRUISE_READ'] },
        { icon: 'history', label: 'Lịch sử thay đổi', to: '/cruise-management/itinerary-history', permissionMode: 'ANY', permissions: ['ITINERARY_CHANGE_READ'] },
      ],
    },
  ],
  asm: [
    {
      id: 'cruise-management',
      label: 'Quản lý chuyến',
      items: [
        { icon: 'clipboardList', label: 'Chuẩn bị chuyến', to: '/asm/preparation', permissionMode: 'ALL', permissions: ['TOUR_PACKAGE_MANAGE'] },
        { icon: 'calendarCheck', label: 'Quản lý chương trình', to: '/asm/programs', permissionMode: 'ANY', permissions: ['ACTIVITY_READ', 'EXCURSION_READ'] },
      ],
    },
    {
      id: 'catalog',
      label: 'Danh mục',
      items: [
        { icon: 'conciergeBell', label: 'Dịch vụ và mặt hàng', to: '/asm/catalog/services', permissionMode: 'ANY', permissions: ['SERVICE_READ'] },
        { icon: 'calendarRange', label: 'Hoạt động và tour', to: '/asm/catalog/activities', permissionMode: 'ANY', permissions: ['ACTIVITY_READ'] },
        { icon: 'gift', label: 'Gói dịch vụ bổ sung', to: '/asm/catalog/service-packages', permissionMode: 'ANY', permissions: ['TOUR_PACKAGE_MANAGE', 'PACKAGE_COMPONENT_MANAGE'] },
        { icon: 'layers', label: 'Mẫu gói du thuyền', to: '/asm/catalog/cruise-package-templates', permissionMode: 'ALL', permissions: ['TOUR_PACKAGE_MANAGE'] },
        { icon: 'building2', label: 'Nhà cung cấp', to: '/asm/suppliers', permissionMode: 'ANY', permissions: ['SUPPLIER_READ'] },
      ],
    },
  ],
  hr: [
    {
      id: 'staffing',
      label: 'Phân công nhân sự',
      direct: true,
      items: [
        { icon: 'clipboardList', label: 'Phân công nhân sự', to: '/hr/staffing', permissionMode: 'ALL', permissions: ['CRUISE_STAFF_ASSIGN'] },
      ],
    },
    {
      id: 'employees',
      label: 'Quản lý nhân viên',
      direct: true,
      items: [
        { icon: 'usersRound', label: 'Quản lý nhân viên', to: '/hr/employees', permissionMode: 'ANY', permissions: ['USER_READ'] },
      ],
    },
  ],
  operations: [
    {
      id: 'decisions',
      label: 'Hồ sơ cần quyết định',
      items: [
        { icon: 'clipboardCheck', label: 'Hồ sơ chuyến', to: '/operations/reviews', permissionMode: 'ALL', permissions: ['CRUISE_READ', 'ITINERARY_APPROVE'] },
        { icon: 'userRoundCheck', label: 'Duyệt nhân sự', to: '/operations/staffing-reviews', permissionMode: 'ALL', permissions: ['CRUISE_VALIDATE'] },
      ],
    },
    {
      id: 'operations',
      label: 'Điều hành chuyến',
      items: [
        { icon: 'calendarDays', label: 'Chuyến khởi hành', to: '/operations/cruises', permissionMode: 'ANY', permissions: ['CRUISE_READ'] },
        { icon: 'triangleAlert', label: 'Sự cố vận hành', to: '/operations/issues', permissionMode: 'ANY', permissions: ['OPERATIONAL_ISSUE_READ'] },
        { icon: 'history', label: 'Lịch sử thay đổi', to: '/operations/itinerary-history', permissionMode: 'ANY', permissions: ['ITINERARY_CHANGE_READ'] },
        { icon: 'radar', label: 'Hành khách trên tàu', to: '/operations/passenger-tracking', permissionMode: 'ALL', permissions: ['SHIP_READ', 'BLE_TELEMETRY_READ'] },
      ],
    },
    {
      id: 'reference',
      label: 'Cảng, đối tác và quy định',
      items: [
        { icon: 'mapPin', label: 'Điểm đến', to: '/operations/destinations', permissionMode: 'ANY', permissions: ['DESTINATION_READ'] },
        { icon: 'anchor', label: 'Cảng ghé', to: '/operations/ports', permissionMode: 'ANY', permissions: ['PORT_READ'] },
        { icon: 'shieldCheck', label: 'Quy định', to: '/operations/regulations', permissionMode: 'ANY', permissions: ['REGULATION_READ'] },
      ],
    },
  ],
  'booking-agent': [
    {
      id: 'bookings',
      label: 'Đặt chỗ và đón khách',
      items: [
        { icon: 'bookOpen', label: 'Danh sách đặt chỗ', to: '/booking-agent/bookings', permissionMode: 'ANY', permissions: ['BOOKING_READ'] },
        { icon: 'calendarDays', label: 'Chuyến mở bán', to: '/booking-agent/bookings/cruises', permissionMode: 'ANY', permissions: ['BOOKING_READ'] },
        { icon: 'search', label: 'Tra cứu đặt chỗ', to: '/booking-agent/bookings/lookup', permissionMode: 'ANY', permissions: ['BOOKING_READ'] },
        { icon: 'scanLine', label: 'Check-in', to: '/booking-agent/checkin', permissionMode: 'ANY', permissions: ['CHECKIN_READ', 'CHECKIN_CREATE', 'CHECKIN_UPDATE'] },
      ],
    },
  ],
  'onboard-staff': [
    {
      id: 'service-requests',
      label: 'Công việc phục vụ',
      direct: true,
      items: [
        { icon: 'clipboardList', label: 'Công việc phục vụ', to: '/onboard-staff/service-requests', permissionMode: 'ANY', permissions: ['SERVICE_REQUEST_READ', 'SERVICE_REQUEST_CREATE'] },
      ],
    },
    {
      id: 'activities',
      label: 'Hoạt động được phân công',
      direct: true,
      items: [
        { icon: 'calendarRange', label: 'Hoạt động được phân công', to: '/onboard-staff/activities', permissionMode: 'ANY', permissions: ['ACTIVITY_READ'] },
      ],
    },
    {
      id: 'excursions',
      label: 'Tour trên bờ được giao',
      direct: true,
      items: [
        { icon: 'bus', label: 'Tour trên bờ được giao', to: '/onboard-staff/excursions', permissionMode: 'ANY', permissions: ['EXCURSION_READ'] },
      ],
    },
    {
      id: 'tour-groups',
      label: 'Nhóm khách được giao',
      direct: true,
      items: [
        { icon: 'contactRound', label: 'Nhóm khách được giao', to: '/onboard-staff/tour-groups', permissionMode: 'ANY', permissions: ['TOUR_GROUP_READ'] },
      ],
    },
  ],
  finance: [
    {
      id: 'finance',
      label: 'Thu tiền và đối soát',
      items: [
        { icon: 'wallet', label: 'Tài chính', to: '/finance/transactions', permissionMode: 'ANY', permissions: ['PAYMENT_READ', 'PAYMENT_REPORT'] },
        { icon: 'bookOpen', label: 'Danh sách đặt chỗ', to: '/finance/bookings', permissionMode: 'ANY', permissions: ['BOOKING_READ'] },
      ],
    },
  ],
  checkin: [
    {
      id: 'arrival',
      label: 'Đón khách',
      items: [
        { icon: 'scanLine', label: 'Check-in', to: '/checkin', permissionMode: 'ANY', permissions: ['CHECKIN_READ', 'CHECKIN_CREATE', 'CHECKIN_UPDATE'] },
        { icon: 'bookOpen', label: 'Danh sách đặt chỗ', to: '/checkin/bookings', permissionMode: 'ANY', permissions: ['BOOKING_READ'] },
        { icon: 'radar', label: 'Hành khách trên tàu', to: '/checkin/passenger-tracking', permissionMode: 'ALL', permissions: ['SHIP_READ', 'BLE_TELEMETRY_READ'] },
      ],
    },
  ],
  'customer-service': [
    {
      id: 'guests',
      label: 'Phục vụ hành khách',
      items: [
        { icon: 'bookOpen', label: 'Danh sách đặt chỗ', to: '/customer-service/bookings', permissionMode: 'ANY', permissions: ['BOOKING_READ'] },
        { icon: 'clipboardList', label: 'Yêu cầu dịch vụ', to: '/customer-service/service-requests', permissionMode: 'ANY', permissions: ['SERVICE_REQUEST_READ', 'SERVICE_REQUEST_CREATE'] },
        { icon: 'triangleAlert', label: 'Sự cố vận hành', to: '/customer-service/issues', permissionMode: 'ANY', permissions: ['OPERATIONAL_ISSUE_READ'] },
      ],
    },
  ],
}

export function roleNavigationGroups(
  roles: readonly string[],
  access: AdminAccess,
  activeWorkspace?: StaffWorkspaceId | null,
): AdminNavigationGroup[] {
  const currentRoles = access.roles ?? roles
  if (access.status !== 'ready' || !currentRoles.length) return []
  const targetWorkspace =
    activeWorkspace && currentRoles.includes(STAFF_WORKSPACES[activeWorkspace].role)
      ? activeWorkspace
      : accessibleWorkspaces(currentRoles, access)[0]?.id
        ?? (primaryStaffRole(currentRoles) ? ROLE_TO_WORKSPACE[primaryStaffRole(currentRoles)!] : null)
  if (!targetWorkspace) return []
  const specs = WORKSPACE_NAV_GROUPS[targetWorkspace] ?? []
  return specs
    .map(group => ({
      id: group.id,
      label: group.label,
      direct: group.direct,
      items: group.items.filter(
        item =>
          Boolean(item.to)
          && canOpenAdminItem(item, access)
          && canAccessCanonicalRoute(currentRoles, item.to!, access),
      ),
    }))
    .filter(group => group.items.length > 0)
}

export function roleNavigationItems(
  roles: readonly string[],
  access: AdminAccess,
  activeWorkspace?: StaffWorkspaceId | null,
): AdminNavigationItem[] {
  return roleNavigationGroups(roles, access, activeWorkspace).flatMap(group => group.items)
}

export function roleSafeAdminReturnTo(
  roles: readonly string[],
  value: string | null,
  access?: AdminAccess,
): string | null {
  const currentRoles = access?.roles ?? roles
  const home = staffRoleHome(currentRoles, access)
  if (
    !value
    || !value.startsWith('/')
    || value.startsWith('//')
    || value.includes('\\')
    || [...value].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  ) {
    return home
  }
  try {
    const url = new URL(value, 'https://ocevie.invalid')
    if (url.origin !== 'https://ocevie.invalid') return home
    const cleanPath = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname

    // Canonical workspace route check
    if (canAccessCanonicalRoute(currentRoles, cleanPath, access)) {
      if (cleanPath === '/admin' && !currentRoles.includes('ADMIN')) return home
      return `${cleanPath}${url.search}${url.hash}`
    }

    // Legacy /admin/* compatibility resolution
    if (cleanPath.startsWith('/admin/')) {
      const resolved = resolveLegacyAdminPath(cleanPath, url.search, url.hash, currentRoles, access)
      if (resolved) return resolved
    }

    return home
  } catch {
    return home
  }
}
