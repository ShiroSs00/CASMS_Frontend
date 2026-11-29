import type { IconName } from '../Icon'
import { hasPermissions, hasWorkScope, actionInWorkScope, ROLE_WORK_MODULES, type PermissionRequirement } from '@/shared/auth'
import { businessCopy } from '@/shared/i18n/business-copy'
/** Access = union of role work scopes AND current /auth/me permissions. */
export type AdminNavigationItem = { icon: IconName; label: string; to?: string; permissions?: readonly string[]; permissionMode?: 'ANY' | 'ALL'; roles?: readonly string[] }
export type WorkspaceId = 'schedule' | 'operations' | 'services'
export type AdminAccess = { status: string; permissions: readonly string[]; roles?: readonly string[] }
export type AdminWorkspace = {
  id: WorkspaceId; title: string; shortTitle: string; description: string; responsibility: string;
  permissions: readonly string[]; tools: readonly string[]; steps: readonly string[];
  action: { label: string; to: string; permission: string };
}
const tools: readonly AdminNavigationItem[] = [
  { icon: 'clipboardCheck', label: 'Hồ sơ chuyến', to: '/admin/cruise-plan-reviews', permissionMode: 'ALL', permissions: ['CRUISE_READ', 'ITINERARY_APPROVE'] },
  { icon: 'route', label: 'Khung chuyến', to: '/admin/trips', permissionMode: 'ALL', permissions: ['TRIP_READ'] },
  { icon: 'radar', label: 'Hành khách trên tàu', to: '/admin/passenger-tracking', permissionMode: 'ALL', permissions: ['SHIP_READ', 'BLE_TELEMETRY_READ'] },
  { icon: 'radar', label: 'Thiết bị định vị', to: '/admin/ship-models', permissionMode: 'ALL', permissions: ['SHIP_READ', 'SHIP_MODEL_READ'] },
  { icon: 'ship', label: 'Tổng quan tàu', to: '/admin/fleet-dashboard', permissionMode: 'ANY', permissions: ['SHIP_READ'] },
  { icon: 'layers', label: 'Loại tàu', to: '/admin/ship-types', permissionMode: 'ALL', permissions: [], roles: ['ADMIN'] },
  { icon: 'users', label: 'Nhân viên', to: '/admin/system', permissionMode: 'ANY', permissions: ['USER_READ'] },
  { icon: 'calendarCheck', label: 'Phân công nhân sự', to: '/admin/staffing', permissionMode: 'ANY', permissions: ['CRUISE_STAFF_ASSIGN'] },
  { icon: 'userRoundCheck', label: 'Duyệt nhân sự', to: '/admin/staffing-reviews', permissionMode: 'ANY', permissions: ['CRUISE_PREPARATION_READ', 'CRUISE_VALIDATE'] },
  { icon: 'mapPin', label: 'Bố trí dịch vụ', to: '/admin/service-locations', permissionMode: 'ALL', permissions: ['CRUISE_PREPARATION_READ'] },
  { icon: 'clipboardList', label: 'Xét duyệt tàu cho chuyến', to: '/admin/preparation-requests', permissionMode: 'ANY', permissions: ['CRUISE_PREPARATION_READ', 'TOUR_PACKAGE_MANAGE'] },
  { icon: 'bookOpen', label: 'Danh sách đặt chỗ', to: '/admin/bookings', permissionMode: 'ANY', permissions: ['BOOKING_READ'] },
  { icon: 'calendarDays', label: 'Chuyến mở bán', to: '/admin/bookings/cruises', permissionMode: 'ANY', permissions: ['BOOKING_READ'] },
  { icon: 'search', label: 'Tra cứu đặt chỗ', to: '/admin/bookings/lookup', permissionMode: 'ANY', permissions: ['BOOKING_READ'] },
  { icon: 'mapPin', label: 'Điểm đến', to: '/admin/destinations', permissionMode: 'ANY', permissions: ['DESTINATION_READ'] },
  { icon: 'anchor', label: 'Cảng ghé', to: '/admin/ports', permissionMode: 'ANY', permissions: ['PORT_READ'] },
  { icon: 'ship', label: 'Danh sách tàu', to: '/admin/ships', permissionMode: 'ANY', permissions: ['SHIP_READ'] },
  { icon: 'layers', label: 'Boong', to: '/admin/decks', permissionMode: 'ANY', permissions: ['DECK_READ', 'CABIN_READ'] },
  { icon: 'bedDouble', label: 'Cabin', to: '/admin/cabins', permissionMode: 'ANY', permissions: ['CABIN_READ'] },
  { icon: 'calendarDays', label: 'Chuyến khởi hành', to: '/admin/cruises', permissionMode: 'ANY', permissions: ['CRUISE_READ'] },
  { icon: 'history', label: 'Lịch sử thay đổi', to: '/admin/itinerary-history', permissionMode: 'ANY', permissions: ['ITINERARY_CHANGE_READ'] },
  { icon: 'shieldCheck', label: 'Quy định', to: '/admin/regulations', permissionMode: 'ANY', permissions: ['REGULATION_READ'] },
  { icon: 'triangleAlert', label: 'Sự cố vận hành', to: '/admin/issues', permissionMode: 'ANY', permissions: ['OPERATIONAL_ISSUE_READ'] },
  { icon: 'building2', label: 'Nhà cung cấp', to: '/admin/suppliers', permissionMode: 'ANY', permissions: ['SUPPLIER_READ'] },
  { icon: 'bus', label: 'Tour trên bờ', to: '/admin/shore-excursions', permissionMode: 'ANY', permissions: ['EXCURSION_READ'] },
  { icon: 'contactRound', label: 'Nhóm khách', to: '/admin/tour-groups', permissionMode: 'ANY', permissions: ['TOUR_GROUP_READ'] },
  { icon: 'ticket', label: 'Đăng ký và điểm danh', to: '/admin/activity-registrations', permissionMode: 'ANY', permissions: ['ACTIVITY_ATTENDANCE', 'ACTIVITY_REGISTRATION'] },
  { icon: 'calendarRange', label: 'Hoạt động trên tàu', to: '/admin/activities', permissionMode: 'ANY', permissions: ['ACTIVITY_READ'] },
  { icon: 'conciergeBell', label: 'Dịch vụ', to: '/admin/services', permissionMode: 'ANY', permissions: ['SERVICE_READ'] },
  { icon: 'package', label: 'Mặt hàng', to: '/admin/products', permissionMode: 'ANY', permissions: ['PRODUCT_MANAGE'] },
  { icon: 'gift', label: 'Gói dịch vụ bổ sung', to: '/admin/service-packages', permissionMode: 'ANY', permissions: ['TOUR_PACKAGE_MANAGE', 'PACKAGE_COMPONENT_MANAGE'] },
  { icon: 'gift', label: 'Mẫu gói du thuyền', to: '/admin/cruise-package-templates', permissionMode: 'ALL', permissions: ['TOUR_PACKAGE_MANAGE'] },
  { icon: 'clipboardList', label: 'Yêu cầu dịch vụ', to: '/admin/service-requests', permissionMode: 'ANY', permissions: ['SERVICE_REQUEST_READ', 'SERVICE_REQUEST_CREATE'] },
  { icon: 'ticket', label: 'Phân bổ gói dịch vụ', to: '/admin/package-assignments', permissionMode: 'ANY', permissions: ['TOUR_PACKAGE_ASSIGN', 'BOOKING_READ'] },
  { icon: 'scanLine', label: 'Check-in', to: '/admin/staff/checkin', permissionMode: 'ANY', permissions: ['CHECKIN_READ', 'CHECKIN_CREATE', 'CHECKIN_UPDATE'] },
  { icon: 'wallet', label: 'Tài chính', to: '/admin/staff/finance', permissionMode: 'ANY', permissions: ['PAYMENT_READ', 'PAYMENT_REPORT'] },
]
export const adminWorkspaces: readonly AdminWorkspace[] = [
  {
    id: 'schedule', title: 'Quản lý lịch trình', shortTitle: 'Lịch trình',
    description: 'Lập và chốt lịch trình mẫu; gửi kế hoạch khởi hành để Quản lý vận hành xét duyệt.',
    responsibility: 'Khung chuyến, lịch trình và chuyến khởi hành', permissions: ['TRIP_READ', 'CRUISE_READ'],
    tools: ['trips', 'cruises'],
    steps: ['Tạo thông tin chuyến và chọn thời lượng, phạm vi.', 'Sắp xếp các ngày và lần ghé cảng.', 'Bổ sung hoạt động, tham quan và khung phục vụ.', businessCopy('workspace.crm.finalizeStep'), businessCopy('workspace.crm.departureStep')],
    action: { label: 'Tạo chuyến đi', to: '/admin/trips/new', permission: 'TRIP_CREATE' }
  },
  {
    id: 'operations', title: 'Quản lý vận hành', shortTitle: 'Vận hành',
    description: businessCopy('workspace.ops.description'),
    responsibility: 'Đội tàu · Điều phối · Tuân thủ', permissions: ['SHIP_READ', 'REGULATION_READ', 'OPERATIONAL_ISSUE_READ'],
    tools: ['ships', 'decks', 'cabins', 'bookings', 'issues', 'regulations'],
    steps: ['Kiểm tra tàu, boong và cabin.', 'Rà soát lịch trình và thông tin chuyến.', 'Theo dõi quy định áp dụng và sự cố.', 'Phối hợp xử lý, xác minh và báo cáo.'],
    action: { label: 'Ghi nhận sự cố', to: '/admin/issues/new', permission: 'OPERATIONAL_ISSUE_CREATE' }
  },
  {
    id: 'services', title: 'Quản lý hoạt động và dịch vụ', shortTitle: 'Hoạt động và dịch vụ',
    description: 'Quản lý hoạt động, dịch vụ trên tàu và tour trên bờ trong cùng một khu vực.',
    responsibility: 'Hoạt động · Dịch vụ · Tour trên bờ', permissions: ['ACTIVITY_READ', 'SERVICE_READ', 'EXCURSION_READ'],
    tools: ['activities', 'services', 'products', 'service-packages', 'cruise-package-templates', 'service-requests', 'package-assignments', 'suppliers', 'shore-excursions', 'tour-groups'],
    steps: ['Chuẩn bị hoạt động trên tàu và tour ghé cảng.', 'Cấu hình dịch vụ, sản phẩm, gói và quyền lợi.', 'Quản lý đăng ký, phân nhóm và điểm danh.', 'Theo dõi yêu cầu phục vụ và trạng thái hoạt động.'],
    action: { label: 'Tạo hoạt động mẫu', to: '/admin/activities/new', permission: 'ACTIVITY_CREATE' }
  },
]
export function canOpenAdminItem(item: AdminNavigationItem, access: AdminAccess) {
  return Boolean(item.to) && access.status === 'ready' && Boolean(item.permissionMode && item.permissions && hasPermissions(access, { mode: item.permissionMode, permissions: item.permissions, roles: item.roles }))
}
export function canEnterWorkspace(workspace: AdminWorkspace, access: AdminAccess) {
  return access.status === 'ready' && hasPermissions(access, { mode: 'ANY', permissions: workspace.permissions })
}
export function workspaceForPath(pathname: string) {
  const section = pathname.split('/')[2]
  if (pathname.split('/').includes('regulations')) return adminWorkspaces[1]
  if (section === 'workspaces') return adminWorkspaces.find(w => w.id === pathname.split('/')[3])
  if (section === 'activity-registrations') return adminWorkspaces[2]
  if (['cruises', 'itineraries', 'itinerary-history'].includes(section)) return adminWorkspaces[1]
  return adminWorkspaces.find(w => w.tools.includes(section))
}
const staffRolePriority = ['ADMIN', 'CRUISE_MANAGER', 'HR_MANAGER', 'OPERATIONS_MANAGER', 'SHIP_MANAGER', 'ACTIVITY_SERVICE_MANAGER', 'ONBOARD_STAFF', 'BOOKING_AGENT', 'CUSTOMER_SERVICE', 'CHECKIN_STAFF', 'FINANCE_OFFICER'] as const
export function primaryStaffRole(roles: readonly string[]) { return staffRolePriority.find(r => roles.includes(r)) }
export function staffRoleHome(roles: readonly string[], access?: AdminAccess) {
  if (!primaryStaffRole(access?.roles ?? roles) || access?.status !== 'ready') return null
  if (primaryStaffRole(access.roles ?? roles) === 'ONBOARD_STAFF') return roleNavigationItems(roles, access).find(item => item.to === '/admin/service-requests')?.to ?? null
  if (primaryStaffRole(access.roles ?? roles) === 'ACTIVITY_SERVICE_MANAGER') return roleNavigationItems(roles, access).find(item => item.to !== '/admin/cruises')?.to ?? null
  return roleNavigationItems(roles, access)[0]?.to ?? null
}
export function staffRoleLabel(roles: readonly string[]) {
  const role = primaryStaffRole(roles)
  const labels: Record<string, string> = {
    ADMIN: 'Quản trị hệ thống', CRUISE_MANAGER: 'Quản lý lịch trình', SHIP_MANAGER: 'Quản lý tàu', HR_MANAGER: 'Quản lý nhân sự',
    OPERATIONS_MANAGER: 'Quản lý vận hành', ACTIVITY_SERVICE_MANAGER: 'Quản lý hoạt động và dịch vụ',
    BOOKING_AGENT: 'Nhân viên đặt chỗ', CUSTOMER_SERVICE: 'Chăm sóc khách hàng',
    CHECKIN_STAFF: 'Làm thủ tục', ONBOARD_STAFF: 'Nhân viên trên tàu', FINANCE_OFFICER: 'Nhân viên tài chính',
  }
  return role ? labels[role] : 'Khu vực nhân sự'
}
const mutationPermissions: Record<string, readonly [readonly string[], readonly string[]]> = {
  trips: [['TRIP_READ', 'TRIP_CREATE'], ['TRIP_READ', 'TRIP_UPDATE']],
  bookings: [['BOOKING_CREATE'], []], ships: [['SHIP_CREATE'], ['SHIP_UPDATE']], decks: [['DECK_CREATE'], ['DECK_UPDATE']],
  cabins: [['CABIN_CREATE'], ['CABIN_UPDATE']], cruises: [['CRUISE_CREATE'], ['CRUISE_UPDATE_DRAFT']],
  itineraries: [['ITINERARY_CREATE'], ['ITINERARY_UPDATE_DRAFT']], destinations: [['DESTINATION_CREATE'], ['DESTINATION_UPDATE']],
  ports: [['PORT_CREATE'], ['PORT_UPDATE']], issues: [['OPERATIONAL_ISSUE_CREATE'], ['OPERATIONAL_ISSUE_UPDATE']],
  regulations: [['REGULATION_CREATE'], ['REGULATION_UPDATE']], suppliers: [['SUPPLIER_CREATE'], ['SUPPLIER_UPDATE']],
  'shore-excursions': [['EXCURSION_CREATE'], ['EXCURSION_UPDATE']], 'tour-groups': [['TOUR_GROUP_CREATE'], ['TOUR_GROUP_UPDATE']],
  activities: [['ACTIVITY_CREATE'], ['ACTIVITY_UPDATE']], services: [['SERVICE_CREATE'], ['SERVICE_UPDATE']],
  products: [['PRODUCT_MANAGE'], ['PRODUCT_MANAGE']], 'service-packages': [['TOUR_PACKAGE_MANAGE'], ['TOUR_PACKAGE_MANAGE']],
  'service-requests': [['SERVICE_REQUEST_CREATE'], ['SERVICE_REQUEST_CREATE', 'SERVICE_REQUEST_EXECUTE']],
}
export function adminPathPermissions(pathname: string, search = ''): readonly string[] {
  void search // BE uses the same read authority for both registration targets.
  const section = pathname.split('/')[2], parts = pathname.split('/')
  if (parts.includes('regulations') && section !== 'regulations') return [section === 'ships' ? 'SHIP_REGULATION_READ' : 'CRUISE_REGULATION_READ']
  if (section === 'activity-registrations') return ['ACTIVITY_ATTENDANCE', 'ACTIVITY_REGISTRATION']
  if (section === 'itinerary-history') return ['ITINERARY_CHANGE_READ']
  if (parts[3] === 'new') return mutationPermissions[section]?.[0] ?? []
  if (parts[4] === 'edit') return mutationPermissions[section]?.[1] ?? []
  if (section === 'decks' && !parts[3]) return ['DECK_READ', 'CABIN_READ']
  return tools.find(item => item.to === ('/admin/' + section + (section === 'staff' ? '/' + parts[3] : '')))?.permissions ?? []
}
export function adminPathRequirements(pathname: string, search = ''): readonly PermissionRequirement[] {
  if (pathname === '/admin/trips/geography') return [{ mode: 'ALL', permissions: ['TRIP_READ'], roles: ['CRUISE_MANAGER'] }]
  if (/^\/admin\/(?:ship-import|ship-types\/new|ship-types\/[^/]+\/edit)$/.test(pathname)) {
    return [{ mode: 'ALL', roles: ['ADMIN'], permissions: ['SHIP_CREATE', 'SHIP_MODEL_CREATE', 'SHIP_MODEL_READ'] }]
  }
  if (pathname === '/admin/ship-types') return [{ mode: 'ALL', roles: ['ADMIN'], permissions: [] }]
  if (/^\/admin\/ship-types\/[^/]+$/.test(pathname)) return [{ mode: 'ALL', roles: ['ADMIN', 'SHIP_MANAGER'], permissions: [] }]
  if (pathname === '/admin/ships/new') return [{ mode: 'ALL', roles: ['SHIP_MANAGER'], permissions: ['SHIP_READ'] }]
  const permissions = adminPathPermissions(pathname, search)
  if (!permissions.length) return []
  const section = pathname.split('/')[2]
  const tool = tools.find(item => item.to === '/admin/' + section)
  const requirements: PermissionRequirement[] = [{ mode: tool?.permissionMode ?? 'ANY', permissions }]
  if (['ports', 'destinations'].includes(section) && (pathname.split('/')[3] === 'new' || pathname.split('/')[4] === 'edit')) requirements.push({ mode: 'ALL', permissions: [], roles: ['OPERATIONS_MANAGER'] })
  if (section === 'passenger-tracking') requirements.push({ mode: 'ALL', permissions: [], roles: ['SHIP_MANAGER'] })
  // Edit screens load the saved record before exposing mutations: read AND edit.
  const parts = pathname.split('/')
  if (parts[4] === 'edit') {
    const read = tools.find(item => item.to === '/admin/' + parts[2])
    if (read?.permissions) requirements.push({ mode: read.permissionMode ?? 'ANY', permissions: read.permissions })
  }
  return requirements
}
function workModuleForPath(pathname: string): string | null {
  const parts = pathname.split('/')
  if (parts[2] === 'trips') return /^\/admin\/trips(?:\/new|\/geography|\/[^/]+\/(?:info|schedule))?$/.test(pathname) ? 'trips' : null
  if (parts.includes('regulations') && parts[2] !== 'regulations') {
    return /^\/admin\/(ships|cruises)\/[^/]+\/regulations$/.test(pathname) ? (parts[2] === 'ships' ? 'ship-regulations' : 'cruise-regulations') : null
  }
  if (parts[2] === 'staff') return /^\/admin\/staff\/(checkin|finance)$/.test(pathname) ? 'staff/' + parts[3] : null
  if (parts.length === 3 && (tools.some(item => item.to === pathname) || ['activity-registrations', 'itinerary-history'].includes(parts[2]))) return parts[2]
  if (mutationPermissions[parts[2]] && (parts.length === 4 || (parts.length === 5 && parts[4] === 'edit'))) return parts[2]
  return null
}
export function canRoleOpenAdminPath(roles: readonly string[], pathname: string, search = '', access?: AdminAccess) {
  const currentRoles = access?.roles ?? roles
  if (!primaryStaffRole(currentRoles) || access?.status !== 'ready' || pathname.includes(String.fromCharCode(92)) || pathname.includes('%') || pathname.endsWith('/')) return false
  if (pathname === '/admin') return true
  const shipWorkflow = /^\/admin\/(?:ship-import|ship-types(?:\/[^/]+(?:\/edit)?)?|ships\/new)$/.test(pathname)
  const adminShipDetail = currentRoles.includes('ADMIN') && /^\/admin\/ships\/[^/]+(?:\/edit)?$/.test(pathname)
  if (shipWorkflow || adminShipDetail) {
    const requirements = adminPathRequirements(pathname, search)
    return requirements.length > 0 && requirements.every(requirement => hasPermissions({ ...access, roles: currentRoles }, requirement))
  }
  const module = workModuleForPath(pathname)
  const parts = pathname.split('/')
  const cruiseDetail = module === 'cruises' && parts.length === 4 && parts[3] !== 'new'
  const opsReview = cruiseDetail && currentRoles.includes('OPERATIONS_MANAGER')
    && access.permissions.includes('ITINERARY_APPROVE')
  const shipPreparation = cruiseDetail && currentRoles.includes('SHIP_MANAGER')
    && access.permissions.includes('CRUISE_PREPARATION_READ')
  if (!module || (!hasWorkScope(currentRoles, module) && !opsReview && !shipPreparation)) return false
  if (module === 'staffing') return currentRoles.includes('HR_MANAGER') && access.permissions.includes('CRUISE_STAFF_ASSIGN')
  if (module === 'staffing-reviews') return [
    ['SHIP_MANAGER', 'CRUISE_PREPARATION_READ'], ['OPERATIONS_MANAGER', 'CRUISE_VALIDATE'],
  ].some(([role, permission]) => currentRoles.includes(role) && access.permissions.includes(permission))
  if (module === 'preparation-requests') return [
    ['ACTIVITY_SERVICE_MANAGER', 'TOUR_PACKAGE_MANAGE'], ['SHIP_MANAGER', 'CRUISE_PREPARATION_READ'],
  ].some(([role, permission]) => currentRoles.includes(role) && access.permissions.includes(permission))
  const requirements = adminPathRequirements(pathname, search)
  if (parts[2] === 'trips' && parts[3] === 'new' && !actionInWorkScope(currentRoles, 'TRIP_CREATE')) return false
  if ((parts[3] === 'new' || parts[4] === 'edit') && !adminPathPermissions(pathname, search).some(permission => actionInWorkScope(currentRoles, permission))) return false
  return requirements.length > 0 && requirements.every(requirement => hasPermissions({ ...access, roles: currentRoles }, requirement))
}
export function roleNavigationItems(roles: readonly string[], access: AdminAccess) {
  const currentRoles = access.roles ?? roles
  const primaryRole = primaryStaffRole(currentRoles)
  const orderedRoles = [primaryRole, ...currentRoles.filter(role => role !== primaryRole)].filter((role): role is string => Boolean(role))
  const sections = [...new Set(orderedRoles.flatMap(role => ROLE_WORK_MODULES[role] ?? []))]
  const ordered = sections.flatMap(section => tools.filter(item => item.to === '/admin/' + section))
  if (currentRoles.includes('CRUISE_MANAGER')) {
    const index = ordered.findIndex(item => item.to === '/admin/trips')
    ordered.splice(index < 0 ? ordered.length : index + 1, 0, { icon: 'globe', label: 'Phạm vi khai thác', to: '/admin/trips/geography', permissionMode: 'ALL', permissions: ['TRIP_READ'], roles: ['CRUISE_MANAGER'] })
  }
  if (currentRoles.includes('BOOKING_AGENT')) ordered.push(...tools.filter(item => ['/admin/bookings/cruises', '/admin/bookings/lookup'].includes(item.to ?? '')))
  return ordered.filter(item => canOpenAdminItem(item, access) && canRoleOpenAdminPath(currentRoles, item.to!, '', access))
    .map(item => primaryRole === 'SHIP_MANAGER' && item.to === '/admin/fleet-dashboard' ? { ...item, label: 'Tàu được phân công' } : primaryRole === 'SHIP_MANAGER' && item.to === '/admin/decks' ? { ...item, label: 'Boong và phòng' } : primaryRole === 'SHIP_MANAGER' && item.to === '/admin/preparation-requests' ? { ...item, label: 'Xác nhận tàu' } : primaryRole === 'SHIP_MANAGER' && item.to === '/admin/service-locations' ? { ...item, label: 'Bố trí dịch vụ' } : primaryRole === 'SHIP_MANAGER' && item.to === '/admin/staffing-reviews' ? { ...item, label: 'Khu vực và nhân sự' } : item)
    .filter(item => primaryRole !== 'SHIP_MANAGER' || !['/admin/fleet-dashboard', '/admin/decks', '/admin/cabins'].includes(item.to!))
}
export type AdminNavigationGroup = { id: string; label: string; items: AdminNavigationItem[]; direct?: boolean }
const navigationGroups = [
  { id: 'experiences', label: 'Hoạt động và tour', sections: ['activities', 'shore-excursions', 'tour-groups'] },
  { id: 'services', label: 'Dịch vụ, mặt hàng và gói', sections: ['services', 'products', 'service-packages', 'cruise-package-templates', 'service-requests', 'package-assignments'] },
  { id: 'locations', label: 'Điểm đến và đối tác', sections: ['destinations', 'ports', 'suppliers'] },
  { id: 'fleet', label: 'Quản lý tàu', sections: ['ships', 'decks', 'cabins'] },
  { id: 'schedule', label: 'Lập lịch trình', sections: ['trips'] },
  { id: 'cruise-operations', label: 'Chuyến khởi hành', sections: ['cruises', 'itinerary-history'] },
  { id: 'bookings', label: 'Đặt chỗ và đón khách', sections: ['bookings', 'staff/checkin'] },
  { id: 'operations', label: 'Vận hành và tuân thủ', sections: ['issues', 'regulations'] },
]
export function roleNavigationGroups(roles: readonly string[], access: AdminAccess): AdminNavigationGroup[] {
  if (primaryStaffRole(access.roles ?? roles) === 'ONBOARD_STAFF') {
    const items = roleNavigationItems(roles, access)
    const tasks = [
      ['/admin/service-requests', 'Công việc phục vụ'],
      ['/admin/activities', 'Hoạt động được phân công'],
      ['/admin/shore-excursions', 'Tour trên bờ được giao'],
      ['/admin/tour-groups', 'Nhóm khách được giao'],
    ]
    return tasks.flatMap(([path, label]) => items.filter(item => item.to === path).map(item => ({ id: path, label, items: [{ ...item, label }], direct: true })))
  }
  if (primaryStaffRole(access.roles ?? roles) === 'HR_MANAGER') {
    const items = roleNavigationItems(roles, access)
    const result: AdminNavigationGroup[] = []
    const staffingItem = items.find(i => i.to === '/admin/staffing')
    if (staffingItem) {
      result.push({
        id: 'hr-staffing',
        label: 'Phân công nhân sự',
        items: [
          { ...staffingItem, label: 'Phân công quản lý tàu', to: '/admin/staffing?tab=ship-manager' },
          { ...staffingItem, label: 'Phân công nhân viên', to: '/admin/staffing?tab=assign' },
          { ...staffingItem, label: 'Theo dõi tiến độ', to: '/admin/staffing?tab=tracking' },
        ],
      })
    }
    for (const item of items.filter(i => i.to !== '/admin/staffing')) {
      const label = item.to === '/admin/system' ? 'Nhân viên' : item.label
      result.push({
        id: item.to!.replace('/admin/', ''),
        label,
        items: [{ ...item, label }],
        direct: true,
      })
    }
    return result
  }
  if (primaryStaffRole(access.roles ?? roles) === 'SHIP_MANAGER') {
    const items = roleNavigationItems(roles, access)
    const coordPaths = ['/admin/preparation-requests', '/admin/service-locations', '/admin/staffing-reviews']
    const coordItems = coordPaths.flatMap(path => items.filter(item => item.to === path))
    const directItems = items.filter(item => !coordPaths.includes(item.to ?? ''))
    const result: AdminNavigationGroup[] = directItems.map(item => ({
      id: item.to!.replace('/admin/', ''),
      label: item.label,
      items: [item],
      direct: true,
    }))
    if (coordItems.length > 0) {
      result.push({
        id: 'ship-coordination',
        label: 'Phối hợp chuyến',
        items: coordItems,
      })
    }
    return result
  }
  if (primaryStaffRole(access.roles ?? roles) === 'ACTIVITY_SERVICE_MANAGER') {
    const items = roleNavigationItems(roles, access).map(item =>
      item.to === '/admin/cruises'
        ? { ...item, label: 'Gói và dịch vụ theo chuyến' }
        : item.to === '/admin/preparation-requests'
          ? { ...item, label: 'Chuẩn bị chương trình' }
          : item)
    const groups = [
      { id: 'preparation', label: 'Chuẩn bị cho chuyến', sections: ['preparation-requests', 'cruises', 'activities', 'shore-excursions'] },
      { id: 'catalog', label: 'Danh mục và mẫu gói', sections: ['cruise-package-templates', 'services', 'products', 'service-packages', 'package-assignments'] },
      { id: 'fulfillment', label: 'Đăng ký và phục vụ', sections: ['activity-registrations', 'tour-groups', 'service-requests'] },
      { id: 'partners', label: 'Đối tác', sections: ['suppliers'] },
    ]
    const result: AdminNavigationGroup[] = groups.map(g => ({ id: g.id, label: g.label, items: g.sections.flatMap(section => items.filter(i => i.to === '/admin/' + section)) })).filter(g => g.items.length > 0)
    const covered = new Set(result.flatMap(g => g.items.map(i => i.to)))
    const remaining = items.filter(i => !covered.has(i.to))
    if (remaining.length) result.push({ id: 'other', label: 'Công việc khác được cấp quyền', items: remaining })
    return result
  }
  const role = primaryStaffRole(access.roles ?? roles)
  const roleGroups: Record<string, readonly { id: string; label: string; paths: readonly string[] }[]> = {
    ADMIN: [
      { id: 'accounts', label: 'Tài khoản và phân quyền', paths: ['system'] },
      { id: 'designs', label: 'Thiết kế tàu', paths: ['ship-types', 'ship-models'] },
      { id: 'fleet', label: 'Tra cứu đội tàu', paths: ['ships', 'fleet-dashboard'] },
    ],
    CRUISE_MANAGER: [
      { id: 'planning', label: 'Thiết kế hành trình', paths: ['trips', 'trips/geography'] },
      { id: 'departures', label: 'Tổ chức chuyến', paths: ['cruises', 'staffing-reviews', 'itinerary-history'] },
      { id: 'reference', label: 'Dữ liệu tham chiếu', paths: ['destinations', 'ports', 'suppliers', 'regulations'] },
    ],
    OPERATIONS_MANAGER: [
      { id: 'decisions', label: 'Hồ sơ cần quyết định', paths: ['cruise-plan-reviews', 'staffing-reviews'] },
      { id: 'operations', label: 'Điều hành chuyến', paths: ['cruises', 'issues', 'itinerary-history', 'passenger-tracking'] },
      { id: 'reference', label: 'Cảng, đối tác và quy định', paths: ['destinations', 'ports', 'suppliers', 'regulations'] },
    ],
    BOOKING_AGENT: [{ id: 'bookings', label: 'Đặt chỗ và đón khách', paths: ['bookings', 'bookings/cruises', 'bookings/lookup', 'staff/checkin'] }],
    CHECKIN_STAFF: [{ id: 'arrival', label: 'Đón khách', paths: ['staff/checkin', 'bookings', 'passenger-tracking'] }],
    CUSTOMER_SERVICE: [{ id: 'guests', label: 'Phục vụ hành khách', paths: ['bookings', 'service-requests', 'issues'] }],
    FINANCE_OFFICER: [{ id: 'finance', label: 'Thu tiền và đối soát', paths: ['staff/finance', 'bookings'] }],
  }
  const taskGroups = role ? roleGroups[role] : undefined
  if (taskGroups) {
    const items = roleNavigationItems(roles, access)
    const result = taskGroups.map(group => ({ id: group.id, label: group.label, items: group.paths.flatMap(path => items.filter(item => item.to === '/admin/' + path)) })).filter(group => group.items.length)
    const covered = new Set(result.flatMap(group => group.items.map(item => item.to)))
    const remaining = items.filter(item => !covered.has(item.to))
    if (remaining.length) result.push({ id: 'additional', label: 'Công việc được cấp thêm', items: remaining })
    return result
  }
  const groups = new Map<string, AdminNavigationGroup>()
  for (const item of roleNavigationItems(roles, access)) {
    const section = item.to!.replace('/admin/', '')
    const category = navigationGroups.find(group => group.sections.includes(section))
    const id = category?.id ?? section
    if (!groups.has(id)) groups.set(id, { id, label: category?.label ?? item.label, items: [], direct: id === 'schedule' })
    groups.get(id)!.items.push(item)
  }
  return [...groups.values()].map(group =>
    group.id === 'locations' && !group.items.some(i => i.to === '/admin/suppliers')
      ? { ...group, label: 'Điểm đến và cảng' }
      : group,
  )
}
export function roleSafeAdminReturnTo(roles: readonly string[], value: string | null, access?: AdminAccess) {
  const home = staffRoleHome(roles, access)
  if (!value || value.includes('\\') || [...value].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return home
  try {
    const url = new URL(value, 'https://ocevie.invalid')
    return url.origin === 'https://ocevie.invalid' && canRoleOpenAdminPath(roles, url.pathname, url.search, access) ? url.pathname + url.search + url.hash : home
  } catch { return home }
}
