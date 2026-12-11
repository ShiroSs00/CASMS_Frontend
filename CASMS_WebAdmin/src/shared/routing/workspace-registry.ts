import {
  actionInWorkScope,
  hasPermissions,
  type PermissionRequirement,
} from '@/shared/auth'

export type StaffWorkspaceId =
  | 'admin'
  | 'ship-management'
  | 'cruise-management'
  | 'asm'
  | 'hr'
  | 'operations'
  | 'booking-agent'
  | 'finance'
  | 'checkin'
  | 'customer-service'

export type StaffAccessContext = {
  status: string
  permissions: readonly string[]
  roles?: readonly string[]
}

export type StaffWorkspaceDefinition = {
  id: StaffWorkspaceId
  role: string
  prefix: string
  label: string
  shortLabel: string
  defaultLandingPath: string
}

export const STAFF_WORKSPACES: Readonly<Record<StaffWorkspaceId, StaffWorkspaceDefinition>> = {
  admin: {
    id: 'admin',
    role: 'ADMIN',
    prefix: '/admin',
    label: 'Quản trị hệ thống',
    shortLabel: 'Quản trị',
    defaultLandingPath: '/admin/system',
  },
  'ship-management': {
    id: 'ship-management',
    role: 'SHIP_MANAGER',
    prefix: '/ship-management',
    label: 'Quản lý tàu',
    shortLabel: 'Quản lý tàu',
    defaultLandingPath: '/ship-management/ships',
  },
  'cruise-management': {
    id: 'cruise-management',
    role: 'CRUISE_MANAGER',
    prefix: '/cruise-management',
    label: 'Quản lý lịch trình',
    shortLabel: 'Lịch trình',
    defaultLandingPath: '/cruise-management/trips',
  },
  asm: {
    id: 'asm',
    role: 'ACTIVITY_SERVICE_MANAGER',
    prefix: '/asm',
    label: 'Quản lý hoạt động và dịch vụ',
    shortLabel: 'Hoạt động & Dịch vụ',
    defaultLandingPath: '/asm/preparation',
  },
  hr: {
    id: 'hr',
    role: 'HR_MANAGER',
    prefix: '/hr',
    label: 'Quản lý nhân sự',
    shortLabel: 'Nhân sự',
    defaultLandingPath: '/hr/employees',
  },
  operations: {
    id: 'operations',
    role: 'OPERATIONS_MANAGER',
    prefix: '/operations',
    label: 'Quản lý vận hành',
    shortLabel: 'Vận hành',
    defaultLandingPath: '/operations/reviews',
  },
  'booking-agent': {
    id: 'booking-agent',
    role: 'BOOKING_AGENT',
    prefix: '/booking-agent',
    label: 'Nhân viên đặt chỗ',
    shortLabel: 'Đặt chỗ',
    defaultLandingPath: '/booking-agent/bookings',
  },
  finance: {
    id: 'finance',
    role: 'FINANCE_OFFICER',
    prefix: '/finance',
    label: 'Chuyên viên tài chính',
    shortLabel: 'Tài chính',
    defaultLandingPath: '/finance/transactions',
  },
  checkin: {
    id: 'checkin',
    role: 'CHECKIN_STAFF',
    prefix: '/checkin',
    label: 'Nhân viên đón khách',
    shortLabel: 'Đón khách',
    defaultLandingPath: '/checkin',
  },
  'customer-service': {
    id: 'customer-service',
    role: 'CUSTOMER_SERVICE',
    prefix: '/customer-service',
    label: 'Chăm sóc khách hàng',
    shortLabel: 'Chăm sóc khách',
    defaultLandingPath: '/customer-service/bookings',
  },
}

export const STAFF_WORKSPACE_PRIORITY: readonly StaffWorkspaceId[] = [
  'admin',
  'cruise-management',
  'hr',
  'operations',
  'ship-management',
  'asm',
  'booking-agent',
  'customer-service',
  'checkin',
  'finance',
]

export const ROLE_TO_WORKSPACE: Readonly<Record<string, StaffWorkspaceId>> = {
  ADMIN: 'admin',
  SHIP_MANAGER: 'ship-management',
  CRUISE_MANAGER: 'cruise-management',
  ACTIVITY_SERVICE_MANAGER: 'asm',
  HR_MANAGER: 'hr',
  OPERATIONS_MANAGER: 'operations',
  BOOKING_AGENT: 'booking-agent',
  FINANCE_OFFICER: 'finance',
  CHECKIN_STAFF: 'checkin',
  CUSTOMER_SERVICE: 'customer-service',
}

export const STAFF_WORKSPACE_PREFIXES: readonly string[] = Object.values(STAFF_WORKSPACES).map(w => w.prefix)

export function isStaffWorkspacePath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/'
  return STAFF_WORKSPACE_PREFIXES.some(prefix => clean === prefix || clean.startsWith(`${prefix}/`))
}

export function workspaceFromPathname(pathname: string): StaffWorkspaceId | null {
  const clean = pathname.replace(/\/+$/, '') || '/'
  for (const ws of Object.values(STAFF_WORKSPACES)) {
    if (clean === ws.prefix || clean.startsWith(`${ws.prefix}/`)) return ws.id
  }
  return null
}

export type WorkspaceRoute = {
  id: string
  workspace: StaffWorkspaceId
  path: string
  allowedRoles: readonly string[]
  permissionRequirements: readonly PermissionRequirement[]
  /** If set, at least one of these permissions must pass actionInWorkScope for the user's roles. */
  actionPermissions?: readonly string[]
  navigationKey?: string
  breadcrumbLabel?: string
  parentRouteId?: string
  isWorkspaceRoot?: boolean
}

type CompiledWorkspaceRoute = WorkspaceRoute & {
  regex: RegExp
}

function compileRoutePattern(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/:[^/]+/g, '[^/]+')
  return new RegExp(`^${escaped}$`)
}

function route(def: WorkspaceRoute): CompiledWorkspaceRoute {
  return { ...def, regex: compileRoutePattern(def.path) }
}

const ALL_REQ = (permissions: readonly string[], roles?: readonly string[]): PermissionRequirement => ({
  mode: 'ALL',
  permissions,
  roles,
})

const ANY_REQ = (permissions: readonly string[], roles?: readonly string[]): PermissionRequirement => ({
  mode: 'ANY',
  permissions,
  roles,
})

/**
 * Single source of truth for canonical Web Admin role-based routes.
 * Ordered with static paths before parameterized paths within each workspace.
 */
export const WORKSPACE_ROUTES: readonly CompiledWorkspaceRoute[] = [
  // =========================================================================
  // ADMIN (/admin)
  // =========================================================================
  route({
    id: 'admin.root',
    workspace: 'admin',
    path: '/admin',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [],
    breadcrumbLabel: 'Tổng quan',
    isWorkspaceRoot: true,
  }),
  route({
    id: 'admin.system',
    workspace: 'admin',
    path: '/admin/system',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [ANY_REQ(['USER_READ'])],
    navigationKey: '/admin/system',
    breadcrumbLabel: 'Tài khoản và phân quyền',
  }),
  route({
    id: 'admin.shipTypes.list',
    workspace: 'admin',
    path: '/admin/ship-types',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [ALL_REQ([], ['ADMIN'])],
    navigationKey: '/admin/ship-types',
    breadcrumbLabel: 'Loại tàu',
  }),
  route({
    id: 'admin.shipTypes.new',
    workspace: 'admin',
    path: '/admin/ship-types/new',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [ALL_REQ(['SHIP_CREATE', 'SHIP_MODEL_CREATE', 'SHIP_MODEL_READ'], ['ADMIN'])],
    navigationKey: '/admin/ship-types',
    breadcrumbLabel: 'Tạo loại tàu',
    parentRouteId: 'admin.shipTypes.list',
  }),
  route({
    id: 'admin.shipTypes.edit',
    workspace: 'admin',
    path: '/admin/ship-types/:typeId/edit',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [ALL_REQ(['SHIP_CREATE', 'SHIP_MODEL_CREATE', 'SHIP_MODEL_READ'], ['ADMIN'])],
    navigationKey: '/admin/ship-types',
    breadcrumbLabel: 'Chỉnh sửa loại tàu',
    parentRouteId: 'admin.shipTypes.list',
  }),
  route({
    id: 'admin.shipTypes.detail',
    workspace: 'admin',
    path: '/admin/ship-types/:typeId',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [ALL_REQ([], ['ADMIN'])],
    navigationKey: '/admin/ship-types',
    breadcrumbLabel: 'Chi tiết loại tàu',
    parentRouteId: 'admin.shipTypes.list',
  }),
  route({
    id: 'admin.shipImport',
    workspace: 'admin',
    path: '/admin/ship-import',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [ALL_REQ(['SHIP_CREATE', 'SHIP_MODEL_CREATE', 'SHIP_MODEL_READ'], ['ADMIN'])],
    navigationKey: '/admin/ship-types',
    breadcrumbLabel: 'Nhập hồ sơ tàu',
    parentRouteId: 'admin.shipTypes.list',
  }),
  route({
    id: 'admin.ships.list',
    workspace: 'admin',
    path: '/admin/ships',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [ANY_REQ(['SHIP_READ'])],
    navigationKey: '/admin/ships',
    breadcrumbLabel: 'Danh sách tàu',
  }),
  route({
    id: 'admin.ships.edit',
    workspace: 'admin',
    path: '/admin/ships/:shipId/edit',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [ANY_REQ(['SHIP_UPDATE']), ANY_REQ(['SHIP_READ'])],
    actionPermissions: ['SHIP_UPDATE'],
    navigationKey: '/admin/ships',
    breadcrumbLabel: 'Chỉnh sửa tàu',
    parentRouteId: 'admin.ships.list',
  }),
  route({
    id: 'admin.ships.detail',
    workspace: 'admin',
    path: '/admin/ships/:shipId',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [ANY_REQ(['SHIP_READ'])],
    navigationKey: '/admin/ships',
    breadcrumbLabel: 'Chi tiết tàu',
    parentRouteId: 'admin.ships.list',
  }),
  route({
    id: 'admin.shipModels',
    workspace: 'admin',
    path: '/admin/ship-models',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [ALL_REQ(['SHIP_READ', 'SHIP_MODEL_READ'])],
    navigationKey: '/admin/ships',
    breadcrumbLabel: 'Mô hình 3D và thiết bị',
    parentRouteId: 'admin.ships.list',
  }),
  route({
    id: 'admin.fleetDashboard',
    workspace: 'admin',
    path: '/admin/fleet-dashboard',
    allowedRoles: ['ADMIN'],
    permissionRequirements: [ANY_REQ(['SHIP_READ'])],
    navigationKey: '/admin/ships',
    breadcrumbLabel: 'Tổng quan tàu',
    parentRouteId: 'admin.ships.list',
  }),

  // =========================================================================
  // SHIP MANAGEMENT (/ship-management)
  // =========================================================================
  route({
    id: 'shipManagement.root',
    workspace: 'ship-management',
    path: '/ship-management',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [],
    breadcrumbLabel: 'Quản lý tàu',
    isWorkspaceRoot: true,
  }),
  route({
    id: 'shipManagement.ships.list',
    workspace: 'ship-management',
    path: '/ship-management/ships',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['SHIP_READ'])],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Danh sách tàu',
  }),
  route({
    id: 'shipManagement.ships.new',
    workspace: 'ship-management',
    path: '/ship-management/ships/new',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ALL_REQ(['SHIP_READ'], ['SHIP_MANAGER'])],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Tạo tàu mới',
    parentRouteId: 'shipManagement.ships.list',
  }),
  route({
    id: 'shipManagement.ships.edit',
    workspace: 'ship-management',
    path: '/ship-management/ships/:id/edit',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['SHIP_UPDATE']), ANY_REQ(['SHIP_READ'])],
    actionPermissions: ['SHIP_UPDATE'],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Chỉnh sửa tàu',
    parentRouteId: 'shipManagement.ships.list',
  }),
  route({
    id: 'shipManagement.ships.regulations',
    workspace: 'ship-management',
    path: '/ship-management/ships/:shipId/regulations',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['SHIP_REGULATION_READ'])],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Quy định áp dụng',
    parentRouteId: 'shipManagement.ships.list',
  }),
  route({
    id: 'shipManagement.ships.detail',
    workspace: 'ship-management',
    path: '/ship-management/ships/:id',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['SHIP_READ'])],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Chi tiết tàu',
    parentRouteId: 'shipManagement.ships.list',
  }),
  route({
    id: 'shipManagement.shipTypes.detail',
    workspace: 'ship-management',
    path: '/ship-management/ship-types/:typeId',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ALL_REQ([], ['SHIP_MANAGER'])],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Chi tiết loại tàu',
    parentRouteId: 'shipManagement.ships.list',
  }),
  route({
    id: 'shipManagement.decks.list',
    workspace: 'ship-management',
    path: '/ship-management/decks',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['DECK_READ', 'CABIN_READ'])],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Boong',
    parentRouteId: 'shipManagement.ships.list',
  }),
  route({
    id: 'shipManagement.decks.new',
    workspace: 'ship-management',
    path: '/ship-management/decks/new',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['DECK_CREATE'])],
    actionPermissions: ['DECK_CREATE'],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Tạo boong',
    parentRouteId: 'shipManagement.decks.list',
  }),
  route({
    id: 'shipManagement.decks.edit',
    workspace: 'ship-management',
    path: '/ship-management/decks/:id/edit',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['DECK_UPDATE']), ANY_REQ(['DECK_READ', 'CABIN_READ'])],
    actionPermissions: ['DECK_UPDATE'],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Chỉnh sửa boong',
    parentRouteId: 'shipManagement.decks.list',
  }),
  route({
    id: 'shipManagement.decks.detail',
    workspace: 'ship-management',
    path: '/ship-management/decks/:id',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['DECK_READ', 'CABIN_READ'])],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Chi tiết boong',
    parentRouteId: 'shipManagement.decks.list',
  }),
  route({
    id: 'shipManagement.cabins.list',
    workspace: 'ship-management',
    path: '/ship-management/cabins',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['CABIN_READ'])],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Cabin',
    parentRouteId: 'shipManagement.ships.list',
  }),
  route({
    id: 'shipManagement.cabins.new',
    workspace: 'ship-management',
    path: '/ship-management/cabins/new',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['CABIN_CREATE'])],
    actionPermissions: ['CABIN_CREATE'],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Tạo cabin',
    parentRouteId: 'shipManagement.cabins.list',
  }),
  route({
    id: 'shipManagement.cabins.edit',
    workspace: 'ship-management',
    path: '/ship-management/cabins/:id/edit',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['CABIN_UPDATE']), ANY_REQ(['CABIN_READ'])],
    actionPermissions: ['CABIN_UPDATE'],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Chỉnh sửa cabin',
    parentRouteId: 'shipManagement.cabins.list',
  }),
  route({
    id: 'shipManagement.cabins.detail',
    workspace: 'ship-management',
    path: '/ship-management/cabins/:id',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['CABIN_READ'])],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Chi tiết cabin',
    parentRouteId: 'shipManagement.cabins.list',
  }),
  route({
    id: 'shipManagement.shipModels',
    workspace: 'ship-management',
    path: '/ship-management/ship-models',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ALL_REQ(['SHIP_READ', 'SHIP_MODEL_READ'])],
    navigationKey: '/ship-management/ship-models',
    breadcrumbLabel: 'Thiết bị định vị',
  }),
  route({
    id: 'shipManagement.fleetDashboard',
    workspace: 'ship-management',
    path: '/ship-management/fleet-dashboard',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ANY_REQ(['SHIP_READ'])],
    navigationKey: '/ship-management/ships',
    breadcrumbLabel: 'Tổng quan tàu',
  }),
  route({
    id: 'shipManagement.preparation.list',
    workspace: 'ship-management',
    path: '/ship-management/preparation',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ALL_REQ(['CRUISE_PREPARATION_READ'])],
    navigationKey: '/ship-management/staffing-reviews',
    breadcrumbLabel: 'Xét duyệt tàu cho chuyến',
  }),
  route({
    id: 'shipManagement.preparation.detail',
    workspace: 'ship-management',
    path: '/ship-management/preparation/:cruiseId',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ALL_REQ(['CRUISE_PREPARATION_READ']), ANY_REQ(['CRUISE_READ'])],
    navigationKey: '/ship-management/staffing-reviews',
    breadcrumbLabel: 'Phương án chuyến',
    parentRouteId: 'shipManagement.staffingReviews',
  }),
  route({
    id: 'shipManagement.serviceLocations',
    workspace: 'ship-management',
    path: '/ship-management/service-locations',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ALL_REQ(['CRUISE_PREPARATION_READ'])],
    navigationKey: '/ship-management/staffing-reviews',
    breadcrumbLabel: 'Bố trí dịch vụ',
    parentRouteId: 'shipManagement.staffingReviews',
  }),
  route({
    id: 'shipManagement.staffingReviews',
    workspace: 'ship-management',
    path: '/ship-management/staffing-reviews',
    allowedRoles: ['SHIP_MANAGER'],
    permissionRequirements: [ALL_REQ(['CRUISE_PREPARATION_READ'])],
    navigationKey: '/ship-management/staffing-reviews',
    breadcrumbLabel: 'Phương án phục vụ chuyến',
  }),

  // =========================================================================
  // CRUISE MANAGEMENT (/cruise-management)
  // =========================================================================
  route({
    id: 'cruiseManagement.root',
    workspace: 'cruise-management',
    path: '/cruise-management',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [],
    breadcrumbLabel: 'Quản lý lịch trình',
    isWorkspaceRoot: true,
  }),
  route({
    id: 'cruiseManagement.trips.list',
    workspace: 'cruise-management',
    path: '/cruise-management/trips',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [ALL_REQ(['TRIP_READ'])],
    navigationKey: '/cruise-management/trips',
    breadcrumbLabel: 'Khung chuyến',
  }),
  route({
    id: 'cruiseManagement.trips.new',
    workspace: 'cruise-management',
    path: '/cruise-management/trips/new',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [ALL_REQ(['TRIP_READ', 'TRIP_CREATE'])],
    actionPermissions: ['TRIP_CREATE'],
    navigationKey: '/cruise-management/trips',
    breadcrumbLabel: 'Tạo khung chuyến',
    parentRouteId: 'cruiseManagement.trips.list',
  }),
  route({
    id: 'cruiseManagement.trips.geography',
    workspace: 'cruise-management',
    path: '/cruise-management/trips/geography',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [ALL_REQ(['TRIP_READ'], ['CRUISE_MANAGER'])],
    navigationKey: '/cruise-management/trips/geography',
    breadcrumbLabel: 'Phạm vi hành trình',
  }),
  route({
    id: 'cruiseManagement.trips.info',
    workspace: 'cruise-management',
    path: '/cruise-management/trips/:tripId/info',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [ALL_REQ(['TRIP_READ'])],
    navigationKey: '/cruise-management/trips',
    breadcrumbLabel: 'Thông tin khung chuyến',
    parentRouteId: 'cruiseManagement.trips.list',
  }),
  route({
    id: 'cruiseManagement.trips.schedule',
    workspace: 'cruise-management',
    path: '/cruise-management/trips/:tripId/schedule',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [ALL_REQ(['TRIP_READ'])],
    navigationKey: '/cruise-management/trips',
    breadcrumbLabel: 'Lịch trình mẫu',
    parentRouteId: 'cruiseManagement.trips.list',
  }),
  route({
    id: 'cruiseManagement.cruises.list',
    workspace: 'cruise-management',
    path: '/cruise-management/cruises',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_READ'])],
    navigationKey: '/cruise-management/cruises',
    breadcrumbLabel: 'Chuyến khởi hành',
  }),
  route({
    id: 'cruiseManagement.cruises.new',
    workspace: 'cruise-management',
    path: '/cruise-management/cruises/new',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_CREATE'])],
    actionPermissions: ['CRUISE_CREATE'],
    navigationKey: '/cruise-management/cruises',
    breadcrumbLabel: 'Tạo chuyến khởi hành',
    parentRouteId: 'cruiseManagement.cruises.list',
  }),
  route({
    id: 'cruiseManagement.cruises.edit',
    workspace: 'cruise-management',
    path: '/cruise-management/cruises/:cruiseId/edit',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_UPDATE_DRAFT']), ANY_REQ(['CRUISE_READ'])],
    actionPermissions: ['CRUISE_UPDATE_DRAFT'],
    navigationKey: '/cruise-management/cruises',
    breadcrumbLabel: 'Chỉnh sửa chuyến',
    parentRouteId: 'cruiseManagement.cruises.list',
  }),
  route({
    id: 'cruiseManagement.cruises.regulations',
    workspace: 'cruise-management',
    path: '/cruise-management/cruises/:cruiseId/regulations',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_REGULATION_READ'])],
    navigationKey: '/cruise-management/cruises',
    breadcrumbLabel: 'Quy định áp dụng',
    parentRouteId: 'cruiseManagement.cruises.list',
  }),
  route({
    id: 'cruiseManagement.cruises.detail',
    workspace: 'cruise-management',
    path: '/cruise-management/cruises/:cruiseId',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_READ'])],
    navigationKey: '/cruise-management/cruises',
    breadcrumbLabel: 'Chi tiết chuyến',
    parentRouteId: 'cruiseManagement.cruises.list',
  }),
  route({
    id: 'cruiseManagement.itineraryHistory',
    workspace: 'cruise-management',
    path: '/cruise-management/itinerary-history',
    allowedRoles: ['CRUISE_MANAGER'],
    permissionRequirements: [ANY_REQ(['ITINERARY_CHANGE_READ'])],
    navigationKey: '/cruise-management/itinerary-history',
    breadcrumbLabel: 'Lịch sử thay đổi',
  }),

  // =========================================================================
  // ASM (/asm)
  // =========================================================================
  route({
    id: 'asm.root',
    workspace: 'asm',
    path: '/asm',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [],
    breadcrumbLabel: 'Quản lý hoạt động và dịch vụ',
    isWorkspaceRoot: true,
  }),
  route({
    id: 'asm.preparation.list',
    workspace: 'asm',
    path: '/asm/preparation',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ALL_REQ(['TOUR_PACKAGE_MANAGE'])],
    navigationKey: '/asm/preparation',
    breadcrumbLabel: 'Chuẩn bị chuyến',
  }),
  route({
    id: 'asm.preparation.program',
    workspace: 'asm',
    path: '/asm/preparation/:cruiseId/program',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_READ'])],
    navigationKey: '/asm/preparation',
    breadcrumbLabel: 'Chương trình',
    parentRouteId: 'asm.preparation.list',
  }),
  route({
    id: 'asm.preparation.locations',
    workspace: 'asm',
    path: '/asm/preparation/:cruiseId/locations',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_READ'])],
    navigationKey: '/asm/preparation',
    breadcrumbLabel: 'Đề nghị bố trí',
    parentRouteId: 'asm.preparation.list',
  }),
  route({
    id: 'asm.preparation.packages',
    workspace: 'asm',
    path: '/asm/preparation/:cruiseId/packages',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_READ'])],
    navigationKey: '/asm/preparation',
    breadcrumbLabel: 'Gói và giá',
    parentRouteId: 'asm.preparation.list',
  }),
  route({
    id: 'asm.preparation.handoff',
    workspace: 'asm',
    path: '/asm/preparation/:cruiseId/handoff',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_READ'])],
    navigationKey: '/asm/preparation',
    breadcrumbLabel: 'Bàn giao',
    parentRouteId: 'asm.preparation.list',
  }),
  route({
    id: 'asm.preparation.detail',
    workspace: 'asm',
    path: '/asm/preparation/:cruiseId',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_READ'])],
    navigationKey: '/asm/preparation',
    breadcrumbLabel: 'Chi tiết chuẩn bị chuyến',
    parentRouteId: 'asm.preparation.list',
  }),
  route({
    id: 'asm.programs.list',
    workspace: 'asm',
    path: '/asm/programs',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['ACTIVITY_READ', 'EXCURSION_READ'])],
    navigationKey: '/asm/programs',
    breadcrumbLabel: 'Quản lý chương trình',
  }),
  route({
    id: 'asm.programs.activityEdit',
    workspace: 'asm',
    path: '/asm/programs/:cruiseId/activities/:activityId/edit',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['ACTIVITY_UPDATE']), ANY_REQ(['ACTIVITY_READ'])],
    actionPermissions: ['ACTIVITY_UPDATE'],
    navigationKey: '/asm/programs',
    breadcrumbLabel: 'Chỉnh sửa hoạt động',
    parentRouteId: 'asm.programs.detail',
  }),
  route({
    id: 'asm.programs.activityDetail',
    workspace: 'asm',
    path: '/asm/programs/:cruiseId/activities/:activityId',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['ACTIVITY_READ'])],
    navigationKey: '/asm/programs',
    breadcrumbLabel: 'Hoạt động trên tàu',
    parentRouteId: 'asm.programs.detail',
  }),
  route({
    id: 'asm.programs.groupNew',
    workspace: 'asm',
    path: '/asm/programs/:cruiseId/excursions/:excursionId/groups/new',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_GROUP_CREATE'])],
    actionPermissions: ['TOUR_GROUP_CREATE'],
    navigationKey: '/asm/programs',
    breadcrumbLabel: 'Tạo nhóm khách',
    parentRouteId: 'asm.programs.excursionDetail',
  }),
  route({
    id: 'asm.programs.groupEdit',
    workspace: 'asm',
    path: '/asm/programs/:cruiseId/excursions/:excursionId/groups/:groupId/edit',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_GROUP_UPDATE']), ANY_REQ(['TOUR_GROUP_READ'])],
    actionPermissions: ['TOUR_GROUP_UPDATE'],
    navigationKey: '/asm/programs',
    breadcrumbLabel: 'Chỉnh sửa nhóm khách',
    parentRouteId: 'asm.programs.excursionDetail',
  }),
  route({
    id: 'asm.programs.groupDetail',
    workspace: 'asm',
    path: '/asm/programs/:cruiseId/excursions/:excursionId/groups/:groupId',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_GROUP_READ'])],
    navigationKey: '/asm/programs',
    breadcrumbLabel: 'Nhóm khách',
    parentRouteId: 'asm.programs.excursionDetail',
  }),
  route({
    id: 'asm.programs.groupsList',
    workspace: 'asm',
    path: '/asm/programs/:cruiseId/excursions/:excursionId/groups',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_GROUP_READ'])],
    navigationKey: '/asm/programs',
    breadcrumbLabel: 'Nhóm khách',
    parentRouteId: 'asm.programs.excursionDetail',
  }),
  route({
    id: 'asm.programs.excursionEdit',
    workspace: 'asm',
    path: '/asm/programs/:cruiseId/excursions/:excursionId/edit',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['EXCURSION_UPDATE']), ANY_REQ(['EXCURSION_READ'])],
    actionPermissions: ['EXCURSION_UPDATE'],
    navigationKey: '/asm/programs',
    breadcrumbLabel: 'Chỉnh sửa tour trên bờ',
    parentRouteId: 'asm.programs.detail',
  }),
  route({
    id: 'asm.programs.excursionDetail',
    workspace: 'asm',
    path: '/asm/programs/:cruiseId/excursions/:excursionId',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['EXCURSION_READ'])],
    navigationKey: '/asm/programs',
    breadcrumbLabel: 'Tour trên bờ',
    parentRouteId: 'asm.programs.detail',
  }),
  route({
    id: 'asm.programs.detail',
    workspace: 'asm',
    path: '/asm/programs/:cruiseId',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['ACTIVITY_READ', 'EXCURSION_READ'])],
    navigationKey: '/asm/programs',
    breadcrumbLabel: 'Chương trình chuyến',
    parentRouteId: 'asm.programs.list',
  }),
  // ASM Catalog
  route({
    id: 'asm.catalog.services.list',
    workspace: 'asm',
    path: '/asm/catalog/services',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['SERVICE_READ'])],
    navigationKey: '/asm/catalog/services',
    breadcrumbLabel: 'Dịch vụ và mặt hàng',
  }),
  route({
    id: 'asm.catalog.services.new',
    workspace: 'asm',
    path: '/asm/catalog/services/new',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['SERVICE_CREATE'])],
    actionPermissions: ['SERVICE_CREATE'],
    navigationKey: '/asm/catalog/services',
    breadcrumbLabel: 'Tạo dịch vụ',
    parentRouteId: 'asm.catalog.services.list',
  }),
  route({
    id: 'asm.catalog.services.edit',
    workspace: 'asm',
    path: '/asm/catalog/services/:id/edit',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['SERVICE_UPDATE']), ANY_REQ(['SERVICE_READ'])],
    actionPermissions: ['SERVICE_UPDATE'],
    navigationKey: '/asm/catalog/services',
    breadcrumbLabel: 'Chỉnh sửa dịch vụ',
    parentRouteId: 'asm.catalog.services.list',
  }),
  route({
    id: 'asm.catalog.services.detail',
    workspace: 'asm',
    path: '/asm/catalog/services/:id',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['SERVICE_READ'])],
    navigationKey: '/asm/catalog/services',
    breadcrumbLabel: 'Chi tiết dịch vụ',
    parentRouteId: 'asm.catalog.services.list',
  }),
  route({
    id: 'asm.catalog.products.list',
    workspace: 'asm',
    path: '/asm/catalog/products',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['PRODUCT_MANAGE'])],
    navigationKey: '/asm/catalog/services',
    breadcrumbLabel: 'Mặt hàng',
    parentRouteId: 'asm.catalog.services.list',
  }),
  route({
    id: 'asm.catalog.products.new',
    workspace: 'asm',
    path: '/asm/catalog/products/new',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['PRODUCT_MANAGE'])],
    actionPermissions: ['PRODUCT_MANAGE'],
    navigationKey: '/asm/catalog/services',
    breadcrumbLabel: 'Tạo mặt hàng',
    parentRouteId: 'asm.catalog.services.list',
  }),
  route({
    id: 'asm.catalog.products.edit',
    workspace: 'asm',
    path: '/asm/catalog/products/:id/edit',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['PRODUCT_MANAGE'])],
    actionPermissions: ['PRODUCT_MANAGE'],
    navigationKey: '/asm/catalog/services',
    breadcrumbLabel: 'Chỉnh sửa mặt hàng',
    parentRouteId: 'asm.catalog.services.list',
  }),
  route({
    id: 'asm.catalog.products.detail',
    workspace: 'asm',
    path: '/asm/catalog/products/:id',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['PRODUCT_MANAGE'])],
    navigationKey: '/asm/catalog/services',
    breadcrumbLabel: 'Chi tiết mặt hàng',
    parentRouteId: 'asm.catalog.services.list',
  }),
  route({
    id: 'asm.catalog.activities.list',
    workspace: 'asm',
    path: '/asm/catalog/activities',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['ACTIVITY_READ'])],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Hoạt động và tour',
  }),
  route({
    id: 'asm.catalog.activities.new',
    workspace: 'asm',
    path: '/asm/catalog/activities/new',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['ACTIVITY_CREATE'])],
    actionPermissions: ['ACTIVITY_CREATE'],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Tạo hoạt động mẫu',
    parentRouteId: 'asm.catalog.activities.list',
  }),
  route({
    id: 'asm.catalog.activities.edit',
    workspace: 'asm',
    path: '/asm/catalog/activities/:activityId/edit',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['ACTIVITY_UPDATE']), ANY_REQ(['ACTIVITY_READ'])],
    actionPermissions: ['ACTIVITY_UPDATE'],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Chỉnh sửa hoạt động',
    parentRouteId: 'asm.catalog.activities.list',
  }),
  route({
    id: 'asm.catalog.activities.detail',
    workspace: 'asm',
    path: '/asm/catalog/activities/:activityId',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['ACTIVITY_READ'])],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Chi tiết hoạt động',
    parentRouteId: 'asm.catalog.activities.list',
  }),
  route({
    id: 'asm.catalog.excursions.list',
    workspace: 'asm',
    path: '/asm/catalog/excursions',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['EXCURSION_READ'])],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Tour trên bờ',
    parentRouteId: 'asm.catalog.activities.list',
  }),
  route({
    id: 'asm.catalog.excursions.new',
    workspace: 'asm',
    path: '/asm/catalog/excursions/new',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['EXCURSION_CREATE'])],
    actionPermissions: ['EXCURSION_CREATE'],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Tạo tour trên bờ',
    parentRouteId: 'asm.catalog.activities.list',
  }),
  route({
    id: 'asm.catalog.excursions.edit',
    workspace: 'asm',
    path: '/asm/catalog/excursions/:excursionId/edit',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['EXCURSION_UPDATE']), ANY_REQ(['EXCURSION_READ'])],
    actionPermissions: ['EXCURSION_UPDATE'],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Chỉnh sửa tour trên bờ',
    parentRouteId: 'asm.catalog.activities.list',
  }),
  route({
    id: 'asm.catalog.excursions.detail',
    workspace: 'asm',
    path: '/asm/catalog/excursions/:excursionId',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['EXCURSION_READ'])],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Chi tiết tour trên bờ',
    parentRouteId: 'asm.catalog.activities.list',
  }),
  route({
    id: 'asm.catalog.tourGroups.list',
    workspace: 'asm',
    path: '/asm/catalog/tour-groups',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_GROUP_READ'])],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Nhóm khách',
    parentRouteId: 'asm.catalog.activities.list',
  }),
  route({
    id: 'asm.catalog.tourGroups.new',
    workspace: 'asm',
    path: '/asm/catalog/tour-groups/new',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_GROUP_CREATE'])],
    actionPermissions: ['TOUR_GROUP_CREATE'],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Tạo nhóm khách',
    parentRouteId: 'asm.catalog.activities.list',
  }),
  route({
    id: 'asm.catalog.tourGroups.edit',
    workspace: 'asm',
    path: '/asm/catalog/tour-groups/:groupId/edit',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_GROUP_UPDATE']), ANY_REQ(['TOUR_GROUP_READ'])],
    actionPermissions: ['TOUR_GROUP_UPDATE'],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Chỉnh sửa nhóm khách',
    parentRouteId: 'asm.catalog.activities.list',
  }),
  route({
    id: 'asm.catalog.tourGroups.detail',
    workspace: 'asm',
    path: '/asm/catalog/tour-groups/:groupId',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_GROUP_READ'])],
    navigationKey: '/asm/catalog/activities',
    breadcrumbLabel: 'Chi tiết nhóm khách',
    parentRouteId: 'asm.catalog.activities.list',
  }),
  route({
    id: 'asm.catalog.servicePackages.list',
    workspace: 'asm',
    path: '/asm/catalog/service-packages',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_PACKAGE_MANAGE', 'PACKAGE_COMPONENT_MANAGE'])],
    navigationKey: '/asm/catalog/service-packages',
    breadcrumbLabel: 'Gói dịch vụ bổ sung',
  }),
  route({
    id: 'asm.catalog.servicePackages.new',
    workspace: 'asm',
    path: '/asm/catalog/service-packages/new',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_PACKAGE_MANAGE'])],
    actionPermissions: ['TOUR_PACKAGE_MANAGE'],
    navigationKey: '/asm/catalog/service-packages',
    breadcrumbLabel: 'Tạo gói dịch vụ',
    parentRouteId: 'asm.catalog.servicePackages.list',
  }),
  route({
    id: 'asm.catalog.servicePackages.edit',
    workspace: 'asm',
    path: '/asm/catalog/service-packages/:id/edit',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_PACKAGE_MANAGE']), ANY_REQ(['TOUR_PACKAGE_MANAGE', 'PACKAGE_COMPONENT_MANAGE'])],
    actionPermissions: ['TOUR_PACKAGE_MANAGE'],
    navigationKey: '/asm/catalog/service-packages',
    breadcrumbLabel: 'Chỉnh sửa gói dịch vụ',
    parentRouteId: 'asm.catalog.servicePackages.list',
  }),
  route({
    id: 'asm.catalog.servicePackages.detail',
    workspace: 'asm',
    path: '/asm/catalog/service-packages/:id',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_PACKAGE_MANAGE', 'PACKAGE_COMPONENT_MANAGE'])],
    navigationKey: '/asm/catalog/service-packages',
    breadcrumbLabel: 'Chi tiết gói dịch vụ',
    parentRouteId: 'asm.catalog.servicePackages.list',
  }),
  route({
    id: 'asm.catalog.cruisePackageTemplates',
    workspace: 'asm',
    path: '/asm/catalog/cruise-package-templates',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ALL_REQ(['TOUR_PACKAGE_MANAGE'])],
    navigationKey: '/asm/catalog/cruise-package-templates',
    breadcrumbLabel: 'Mẫu gói du thuyền',
  }),
  route({
    id: 'asm.suppliers.list',
    workspace: 'asm',
    path: '/asm/suppliers',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['SUPPLIER_READ'])],
    navigationKey: '/asm/suppliers',
    breadcrumbLabel: 'Nhà cung cấp',
  }),
  route({
    id: 'asm.suppliers.new',
    workspace: 'asm',
    path: '/asm/suppliers/new',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['SUPPLIER_CREATE'])],
    actionPermissions: ['SUPPLIER_CREATE'],
    navigationKey: '/asm/suppliers',
    breadcrumbLabel: 'Tạo nhà cung cấp',
    parentRouteId: 'asm.suppliers.list',
  }),
  route({
    id: 'asm.suppliers.edit',
    workspace: 'asm',
    path: '/asm/suppliers/:supplierId/edit',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['SUPPLIER_UPDATE']), ANY_REQ(['SUPPLIER_READ'])],
    actionPermissions: ['SUPPLIER_UPDATE'],
    navigationKey: '/asm/suppliers',
    breadcrumbLabel: 'Chỉnh sửa nhà cung cấp',
    parentRouteId: 'asm.suppliers.list',
  }),
  route({
    id: 'asm.suppliers.detail',
    workspace: 'asm',
    path: '/asm/suppliers/:supplierId',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['SUPPLIER_READ'])],
    navigationKey: '/asm/suppliers',
    breadcrumbLabel: 'Chi tiết nhà cung cấp',
    parentRouteId: 'asm.suppliers.list',
  }),
  route({
    id: 'asm.packageAssignments',
    workspace: 'asm',
    path: '/asm/package-assignments',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['TOUR_PACKAGE_ASSIGN', 'BOOKING_READ'])],
    navigationKey: '/asm/catalog/service-packages',
    breadcrumbLabel: 'Phân bổ gói dịch vụ',
  }),
  route({
    id: 'asm.activityRegistrations',
    workspace: 'asm',
    path: '/asm/activity-registrations',
    allowedRoles: ['ACTIVITY_SERVICE_MANAGER'],
    permissionRequirements: [ANY_REQ(['ACTIVITY_ATTENDANCE', 'ACTIVITY_REGISTRATION'])],
    navigationKey: '/asm/programs',
    breadcrumbLabel: 'Đăng ký và điểm danh',
  }),

  // =========================================================================
  // HR (/hr)
  // =========================================================================
  route({
    id: 'hr.root',
    workspace: 'hr',
    path: '/hr',
    allowedRoles: ['HR_MANAGER'],
    permissionRequirements: [],
    breadcrumbLabel: 'Quản lý nhân sự',
    isWorkspaceRoot: true,
  }),
  route({
    id: 'hr.employees',
    workspace: 'hr',
    path: '/hr/employees',
    allowedRoles: ['HR_MANAGER'],
    permissionRequirements: [ANY_REQ(['USER_READ'])],
    navigationKey: '/hr/employees',
    breadcrumbLabel: 'Quản lý nhân viên',
  }),

  route({
    id: 'hr.staffing.list', workspace: 'hr', path: '/hr/staffing', allowedRoles: ['HR_MANAGER'],
    permissionRequirements: [ALL_REQ(['CRUISE_STAFF_ASSIGN','CRUISE_STAFF_READ'])],
    navigationKey: '/hr/staffing', breadcrumbLabel: 'Phân công nhân sự',
  }),
  route({
    id: 'hr.staffing.detail', workspace: 'hr', path: '/hr/staffing/:cruiseId', allowedRoles: ['HR_MANAGER'],
    permissionRequirements: [ALL_REQ(['CRUISE_STAFF_ASSIGN','CRUISE_STAFF_READ'])],
    navigationKey: '/hr/staffing', breadcrumbLabel: 'Phân công theo khung vận hành', parentRouteId: 'hr.staffing.list',
  }),

  // =========================================================================
  // OPERATIONS (/operations)
  // =========================================================================
  route({
    id: 'operations.root',
    workspace: 'operations',
    path: '/operations',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [],
    breadcrumbLabel: 'Quản lý vận hành',
    isWorkspaceRoot: true,
  }),
  route({
    id: 'operations.reviews.list',
    workspace: 'operations',
    path: '/operations/reviews',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['CRUISE_READ', 'ITINERARY_APPROVE'])],
    navigationKey: '/operations/reviews',
    breadcrumbLabel: 'Hồ sơ chuyến',
  }),
  route({
    id: 'operations.reviews.detail',
    workspace: 'operations',
    path: '/operations/reviews/:cruiseId',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['CRUISE_READ', 'ITINERARY_APPROVE'])],
    navigationKey: '/operations/reviews',
    breadcrumbLabel: 'Xét duyệt hồ sơ chuyến',
    parentRouteId: 'operations.reviews.list',
  }),
  route({
    id: 'operations.staffingReviews',
    workspace: 'operations',
    path: '/operations/staffing-reviews',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['CRUISE_VALIDATE'], ['OPERATIONS_MANAGER'])],
    navigationKey: '/operations/staffing-reviews',
    breadcrumbLabel: 'Duyệt nhân sự',
  }),
  route({
    id: 'operations.cruises.list',
    workspace: 'operations',
    path: '/operations/cruises',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_READ'])],
    navigationKey: '/operations/cruises',
    breadcrumbLabel: 'Chuyến khởi hành',
  }),
  route({
    id: 'operations.cruises.regulations',
    workspace: 'operations',
    path: '/operations/cruises/:cruiseId/regulations',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['CRUISE_REGULATION_READ'])],
    navigationKey: '/operations/cruises',
    breadcrumbLabel: 'Quy định áp dụng',
    parentRouteId: 'operations.cruises.list',
  }),
  route({
    id: 'operations.cruises.detail',
    workspace: 'operations',
    path: '/operations/cruises/:cruiseId',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['CRUISE_READ', 'ITINERARY_APPROVE'])],
    navigationKey: '/operations/cruises',
    breadcrumbLabel: 'Chi tiết chuyến',
    parentRouteId: 'operations.cruises.list',
  }),
  route({
    id: 'operations.issues.list',
    workspace: 'operations',
    path: '/operations/issues',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['OPERATIONAL_ISSUE_READ'])],
    navigationKey: '/operations/issues',
    breadcrumbLabel: 'Sự cố vận hành',
  }),
  route({
    id: 'operations.issues.new',
    workspace: 'operations',
    path: '/operations/issues/new',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['OPERATIONAL_ISSUE_CREATE'])],
    actionPermissions: ['OPERATIONAL_ISSUE_CREATE'],
    navigationKey: '/operations/issues',
    breadcrumbLabel: 'Ghi nhận sự cố',
    parentRouteId: 'operations.issues.list',
  }),
  route({
    id: 'operations.issues.edit',
    workspace: 'operations',
    path: '/operations/issues/:issueId/edit',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['OPERATIONAL_ISSUE_UPDATE']), ANY_REQ(['OPERATIONAL_ISSUE_READ'])],
    actionPermissions: ['OPERATIONAL_ISSUE_UPDATE'],
    navigationKey: '/operations/issues',
    breadcrumbLabel: 'Chỉnh sửa sự cố',
    parentRouteId: 'operations.issues.list',
  }),
  route({
    id: 'operations.issues.detail',
    workspace: 'operations',
    path: '/operations/issues/:issueId',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['OPERATIONAL_ISSUE_READ'])],
    navigationKey: '/operations/issues',
    breadcrumbLabel: 'Chi tiết sự cố',
    parentRouteId: 'operations.issues.list',
  }),
  route({
    id: 'operations.ports.list',
    workspace: 'operations',
    path: '/operations/ports',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['PORT_READ'])],
    navigationKey: '/operations/ports',
    breadcrumbLabel: 'Cảng ghé',
  }),
  route({
    id: 'operations.ports.new',
    workspace: 'operations',
    path: '/operations/ports/new',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['PORT_CREATE'], ['OPERATIONS_MANAGER'])],
    actionPermissions: ['PORT_CREATE'],
    navigationKey: '/operations/ports',
    breadcrumbLabel: 'Tạo cảng ghé',
    parentRouteId: 'operations.ports.list',
  }),
  route({
    id: 'operations.ports.edit',
    workspace: 'operations',
    path: '/operations/ports/:portId/edit',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['PORT_UPDATE'], ['OPERATIONS_MANAGER']), ANY_REQ(['PORT_READ'])],
    actionPermissions: ['PORT_UPDATE'],
    navigationKey: '/operations/ports',
    breadcrumbLabel: 'Chỉnh sửa cảng ghé',
    parentRouteId: 'operations.ports.list',
  }),
  route({
    id: 'operations.ports.detail',
    workspace: 'operations',
    path: '/operations/ports/:portId',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['PORT_READ'])],
    navigationKey: '/operations/ports',
    breadcrumbLabel: 'Chi tiết cảng ghé',
    parentRouteId: 'operations.ports.list',
  }),
  route({
    id: 'operations.destinations.list',
    workspace: 'operations',
    path: '/operations/destinations',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['DESTINATION_READ'])],
    navigationKey: '/operations/destinations',
    breadcrumbLabel: 'Điểm đến',
  }),
  route({
    id: 'operations.destinations.new',
    workspace: 'operations',
    path: '/operations/destinations/new',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['DESTINATION_CREATE'], ['OPERATIONS_MANAGER'])],
    actionPermissions: ['DESTINATION_CREATE'],
    navigationKey: '/operations/destinations',
    breadcrumbLabel: 'Tạo điểm đến',
    parentRouteId: 'operations.destinations.list',
  }),
  route({
    id: 'operations.destinations.edit',
    workspace: 'operations',
    path: '/operations/destinations/:destinationId/edit',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['DESTINATION_UPDATE'], ['OPERATIONS_MANAGER']), ANY_REQ(['DESTINATION_READ'])],
    actionPermissions: ['DESTINATION_UPDATE'],
    navigationKey: '/operations/destinations',
    breadcrumbLabel: 'Chỉnh sửa điểm đến',
    parentRouteId: 'operations.destinations.list',
  }),
  route({
    id: 'operations.destinations.detail',
    workspace: 'operations',
    path: '/operations/destinations/:destinationId',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['DESTINATION_READ'])],
    navigationKey: '/operations/destinations',
    breadcrumbLabel: 'Chi tiết điểm đến',
    parentRouteId: 'operations.destinations.list',
  }),
  route({
    id: 'operations.taxRates', workspace: 'operations', path: '/operations/tax-rates',
    allowedRoles: ['OPERATIONS_MANAGER'], permissionRequirements: [ANY_REQ(['PORT_READ'])],
    navigationKey: '/operations/tax-rates', breadcrumbLabel: 'Thuế và phí cảng',
  }),
  route({
    id: 'operations.portPassengerFees', workspace: 'operations', path: '/operations/port-passenger-fees',
    allowedRoles: ['OPERATIONS_MANAGER'], permissionRequirements: [ANY_REQ(['PORT_READ'])],
    navigationKey: '/operations/tax-rates', breadcrumbLabel: 'Phí hành khách tại cảng', parentRouteId: 'operations.taxRates',
  }),
  route({
    id: 'operations.regulationDocuments', workspace: 'operations', path: '/operations/regulation-documents',
    allowedRoles: ['OPERATIONS_MANAGER'], permissionRequirements: [ANY_REQ(['REGULATION_READ'])],
    navigationKey: '/operations/regulation-documents', breadcrumbLabel: 'Văn bản quy định',
  }),
  route({
    id: 'operations.regulationDocuments.new', workspace: 'operations', path: '/operations/regulation-documents/new',
    allowedRoles: ['OPERATIONS_MANAGER'], permissionRequirements: [ANY_REQ(['REGULATION_CREATE'])],
    navigationKey: '/operations/regulation-documents', breadcrumbLabel: 'Tạo văn bản', parentRouteId: 'operations.regulationDocuments',
  }),
  route({
    id: 'operations.regulationDocuments.edit', workspace: 'operations', path: '/operations/regulation-documents/:documentId/edit',
    allowedRoles: ['OPERATIONS_MANAGER'], permissionRequirements: [ANY_REQ(['REGULATION_UPDATE']), ANY_REQ(['REGULATION_READ'])],
    navigationKey: '/operations/regulation-documents', breadcrumbLabel: 'Chỉnh sửa bản nháp', parentRouteId: 'operations.regulationDocuments',
  }),
  route({
    id: 'operations.regulationDocuments.detail', workspace: 'operations', path: '/operations/regulation-documents/:documentId',
    allowedRoles: ['OPERATIONS_MANAGER'], permissionRequirements: [ANY_REQ(['REGULATION_READ'])],
    navigationKey: '/operations/regulation-documents', breadcrumbLabel: 'Chi tiết văn bản', parentRouteId: 'operations.regulationDocuments',
  }),
  route({
    id: 'operations.regulations.list',
    workspace: 'operations',
    path: '/operations/regulations',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['REGULATION_READ'])],
    navigationKey: '/operations/regulation-documents',
    breadcrumbLabel: 'Quy tắc vận hành',
  }),
  route({
    id: 'operations.regulations.new',
    workspace: 'operations',
    path: '/operations/regulations/new',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['REGULATION_CREATE'])],
    actionPermissions: ['REGULATION_CREATE'],
    navigationKey: '/operations/regulation-documents',
    breadcrumbLabel: 'Tạo quy định',
    parentRouteId: 'operations.regulations.list',
  }),
  route({
    id: 'operations.regulations.edit',
    workspace: 'operations',
    path: '/operations/regulations/:regulationId/edit',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['REGULATION_UPDATE']), ANY_REQ(['REGULATION_READ'])],
    actionPermissions: ['REGULATION_UPDATE'],
    navigationKey: '/operations/regulation-documents',
    breadcrumbLabel: 'Chỉnh sửa quy định',
    parentRouteId: 'operations.regulations.list',
  }),
  route({
    id: 'operations.regulations.detail',
    workspace: 'operations',
    path: '/operations/regulations/:regulationId',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['REGULATION_READ'])],
    navigationKey: '/operations/regulation-documents',
    breadcrumbLabel: 'Chi tiết quy định',
    parentRouteId: 'operations.regulations.list',
  }),
  route({
    id: 'operations.ships.regulations',
    workspace: 'operations',
    path: '/operations/ships/:shipId/regulations',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['SHIP_REGULATION_READ'])],
    navigationKey: '/operations/regulation-documents',
    breadcrumbLabel: 'Quy định theo tàu',
    parentRouteId: 'operations.regulations.list',
  }),
  route({
    id: 'operations.itineraryHistory',
    workspace: 'operations',
    path: '/operations/itinerary-history',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ANY_REQ(['ITINERARY_CHANGE_READ'])],
    navigationKey: '/operations/itinerary-history',
    breadcrumbLabel: 'Lịch sử thay đổi',
  }),
  route({
    id: 'operations.passengerTracking',
    workspace: 'operations',
    path: '/operations/passenger-tracking',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['SHIP_READ', 'BLE_TELEMETRY_READ'])],
    navigationKey: '/operations/passenger-tracking',
    breadcrumbLabel: 'Hành khách trên tàu',
  }),
  route({
    id: 'operations.suppliers.list',
    workspace: 'operations',
    path: '/operations/suppliers',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['SUPPLIER_READ'], ['OPERATIONS_MANAGER'])],
    navigationKey: '/operations/suppliers',
    breadcrumbLabel: 'Nhà cung ứng',
  }),
  route({
    id: 'operations.suppliers.new',
    workspace: 'operations',
    path: '/operations/suppliers/new',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['SUPPLIER_CREATE'], ['OPERATIONS_MANAGER'])],
    navigationKey: '/operations/suppliers',
    breadcrumbLabel: 'Thêm nhà cung ứng',
    parentRouteId: 'operations.suppliers.list',
  }),
  route({ id: 'operations.suppliers.catalog.new', workspace: 'operations', path: '/operations/suppliers/:supplierId/catalog/:contractId/new', allowedRoles: ['OPERATIONS_MANAGER'], permissionRequirements: [ALL_REQ(['SUPPLIER_READ','SUPPLIER_UPDATE'], ['OPERATIONS_MANAGER'])], navigationKey: '/operations/suppliers', breadcrumbLabel: 'Tạo danh mục', parentRouteId: 'operations.suppliers.detail' }),
  route({ id: 'operations.suppliers.catalog.edit', workspace: 'operations', path: '/operations/suppliers/:supplierId/catalog/:contractId/:menuId/edit', allowedRoles: ['OPERATIONS_MANAGER'], permissionRequirements: [ALL_REQ(['SUPPLIER_READ','SUPPLIER_UPDATE'], ['OPERATIONS_MANAGER'])], navigationKey: '/operations/suppliers', breadcrumbLabel: 'Chỉnh sửa danh mục', parentRouteId: 'operations.suppliers.detail' }),
  route({ id: 'operations.suppliers.catalog.detail', workspace: 'operations', path: '/operations/suppliers/:supplierId/catalog/:contractId/:menuId', allowedRoles: ['OPERATIONS_MANAGER'], permissionRequirements: [ALL_REQ(['SUPPLIER_READ'], ['OPERATIONS_MANAGER'])], navigationKey: '/operations/suppliers', breadcrumbLabel: 'Chi tiết danh mục', parentRouteId: 'operations.suppliers.detail' }),
  route({
    id: 'operations.suppliers.detail',
    workspace: 'operations',
    path: '/operations/suppliers/:supplierId',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['SUPPLIER_READ'], ['OPERATIONS_MANAGER'])],
    navigationKey: '/operations/suppliers',
    breadcrumbLabel: 'Chi tiết nhà cung ứng',
    parentRouteId: 'operations.suppliers.list',
  }),
  route({
    id: 'operations.suppliers.edit',
    workspace: 'operations',
    path: '/operations/suppliers/:supplierId/edit',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['SUPPLIER_UPDATE'], ['OPERATIONS_MANAGER'])],
    navigationKey: '/operations/suppliers',
    breadcrumbLabel: 'Chỉnh sửa nhà cung ứng',
    parentRouteId: 'operations.suppliers.detail',
  }),
  route({
    id: 'operations.workforceRequirements',
    workspace: 'operations',
    path: '/operations/workforce-requirements',
    allowedRoles: ['OPERATIONS_MANAGER'],
    permissionRequirements: [ALL_REQ(['SUPPLIER_READ'], ['OPERATIONS_MANAGER'])],
    navigationKey: '/operations/workforce-requirements',
    breadcrumbLabel: 'Định biên nhân lực tàu',
  }),

  // =========================================================================
  // BOOKING AGENT (/booking-agent)
  // =========================================================================
  route({
    id: 'bookingAgent.root',
    workspace: 'booking-agent',
    path: '/booking-agent',
    allowedRoles: ['BOOKING_AGENT'],
    permissionRequirements: [],
    breadcrumbLabel: 'Đặt chỗ và đón khách',
    isWorkspaceRoot: true,
  }),
  route({
    id: 'bookingAgent.bookings.list',
    workspace: 'booking-agent',
    path: '/booking-agent/bookings',
    allowedRoles: ['BOOKING_AGENT'],
    permissionRequirements: [ANY_REQ(['BOOKING_READ'])],
    navigationKey: '/booking-agent/bookings',
    breadcrumbLabel: 'Danh sách đặt chỗ',
  }),
  route({
    id: 'bookingAgent.bookings.lookup',
    workspace: 'booking-agent',
    path: '/booking-agent/bookings/lookup',
    allowedRoles: ['BOOKING_AGENT'],
    permissionRequirements: [ANY_REQ(['BOOKING_READ'])],
    navigationKey: '/booking-agent/bookings/lookup',
    breadcrumbLabel: 'Tra cứu đặt chỗ',
  }),
  route({
    id: 'bookingAgent.bookings.cruises',
    workspace: 'booking-agent',
    path: '/booking-agent/bookings/cruises',
    allowedRoles: ['BOOKING_AGENT'],
    permissionRequirements: [ANY_REQ(['BOOKING_READ'])],
    navigationKey: '/booking-agent/bookings/cruises',
    breadcrumbLabel: 'Chuyến mở bán',
  }),
  route({
    id: 'bookingAgent.bookings.new',
    workspace: 'booking-agent',
    path: '/booking-agent/bookings/new',
    allowedRoles: ['BOOKING_AGENT'],
    permissionRequirements: [ANY_REQ(['BOOKING_CREATE'])],
    actionPermissions: ['BOOKING_CREATE'],
    navigationKey: '/booking-agent/bookings',
    breadcrumbLabel: 'Tạo đặt chỗ',
    parentRouteId: 'bookingAgent.bookings.list',
  }),
  route({
    id: 'bookingAgent.bookings.detail',
    workspace: 'booking-agent',
    path: '/booking-agent/bookings/:bookingId',
    allowedRoles: ['BOOKING_AGENT'],
    permissionRequirements: [ANY_REQ(['BOOKING_READ'])],
    navigationKey: '/booking-agent/bookings',
    breadcrumbLabel: 'Chi tiết đặt chỗ',
    parentRouteId: 'bookingAgent.bookings.list',
  }),
  route({
    id: 'bookingAgent.checkin',
    workspace: 'booking-agent',
    path: '/booking-agent/checkin',
    allowedRoles: ['BOOKING_AGENT'],
    permissionRequirements: [ANY_REQ(['CHECKIN_READ', 'CHECKIN_CREATE', 'CHECKIN_UPDATE'])],
    navigationKey: '/booking-agent/checkin',
    breadcrumbLabel: 'Check-in',
  }),

  // =========================================================================
  // =========================================================================

  // =========================================================================
  // FINANCE (/finance)
  // =========================================================================
  route({
    id: 'finance.root',
    workspace: 'finance',
    path: '/finance',
    allowedRoles: ['FINANCE_OFFICER'],
    permissionRequirements: [],
    breadcrumbLabel: 'Tài chính',
    isWorkspaceRoot: true,
  }),
  route({
    id: 'finance.transactions',
    workspace: 'finance',
    path: '/finance/transactions',
    allowedRoles: ['FINANCE_OFFICER'],
    permissionRequirements: [ANY_REQ(['PAYMENT_READ', 'PAYMENT_REPORT'])],
    navigationKey: '/finance/transactions',
    breadcrumbLabel: 'Tài chính',
  }),
  route({
    id: 'finance.bookings.list',
    workspace: 'finance',
    path: '/finance/bookings',
    allowedRoles: ['FINANCE_OFFICER'],
    permissionRequirements: [ANY_REQ(['BOOKING_READ'])],
    navigationKey: '/finance/bookings',
    breadcrumbLabel: 'Danh sách đặt chỗ',
  }),
  route({
    id: 'finance.bookings.detail',
    workspace: 'finance',
    path: '/finance/bookings/:bookingId',
    allowedRoles: ['FINANCE_OFFICER'],
    permissionRequirements: [ANY_REQ(['BOOKING_READ'])],
    navigationKey: '/finance/bookings',
    breadcrumbLabel: 'Chi tiết đặt chỗ',
    parentRouteId: 'finance.bookings.list',
  }),
  route({
    id: 'finance.insurance.list',
    workspace: 'finance',
    path: '/finance/insurance',
    allowedRoles: ['FINANCE_OFFICER'],
    permissionRequirements: [ALL_REQ([], ['FINANCE_OFFICER'])],
    navigationKey: '/finance/insurance',
    breadcrumbLabel: 'Bảo hiểm chuyến đi',
  }),
  route({
    id: 'finance.insurance.detail',
    workspace: 'finance',
    path: '/finance/insurance/:cruiseId',
    allowedRoles: ['FINANCE_OFFICER'],
    permissionRequirements: [ALL_REQ([], ['FINANCE_OFFICER'])],
    navigationKey: '/finance/insurance',
    breadcrumbLabel: 'Xác nhận bảo hiểm chuyến đi',
    parentRouteId: 'finance.insurance.list',
  }),

  // =========================================================================
  // CHECKIN STAFF (/checkin) — Legacy role compatibility
  // =========================================================================
  route({
    id: 'checkin.root',
    workspace: 'checkin',
    path: '/checkin',
    allowedRoles: ['CHECKIN_STAFF'],
    permissionRequirements: [ANY_REQ(['CHECKIN_READ', 'CHECKIN_CREATE', 'CHECKIN_UPDATE'])],
    navigationKey: '/checkin',
    breadcrumbLabel: 'Check-in',
    isWorkspaceRoot: true,
  }),
  route({
    id: 'checkin.bookings.list',
    workspace: 'checkin',
    path: '/checkin/bookings',
    allowedRoles: ['CHECKIN_STAFF'],
    permissionRequirements: [ANY_REQ(['BOOKING_READ'])],
    navigationKey: '/checkin/bookings',
    breadcrumbLabel: 'Danh sách đặt chỗ',
  }),
  route({
    id: 'checkin.bookings.detail',
    workspace: 'checkin',
    path: '/checkin/bookings/:bookingId',
    allowedRoles: ['CHECKIN_STAFF'],
    permissionRequirements: [ANY_REQ(['BOOKING_READ'])],
    navigationKey: '/checkin/bookings',
    breadcrumbLabel: 'Chi tiết đặt chỗ',
    parentRouteId: 'checkin.bookings.list',
  }),
  route({
    id: 'checkin.passengerTracking',
    workspace: 'checkin',
    path: '/checkin/passenger-tracking',
    allowedRoles: ['CHECKIN_STAFF'],
    permissionRequirements: [ALL_REQ(['SHIP_READ', 'BLE_TELEMETRY_READ'])],
    navigationKey: '/checkin/passenger-tracking',
    breadcrumbLabel: 'Hành khách trên tàu',
  }),

  // =========================================================================
  // CUSTOMER SERVICE (/customer-service) — Legacy role compatibility
  // =========================================================================
  route({
    id: 'customerService.root',
    workspace: 'customer-service',
    path: '/customer-service',
    allowedRoles: ['CUSTOMER_SERVICE'],
    permissionRequirements: [],
    breadcrumbLabel: 'Chăm sóc khách hàng',
    isWorkspaceRoot: true,
  }),
  route({
    id: 'customerService.bookings.list',
    workspace: 'customer-service',
    path: '/customer-service/bookings',
    allowedRoles: ['CUSTOMER_SERVICE'],
    permissionRequirements: [ANY_REQ(['BOOKING_READ'])],
    navigationKey: '/customer-service/bookings',
    breadcrumbLabel: 'Danh sách đặt chỗ',
  }),
  route({
    id: 'customerService.bookings.detail',
    workspace: 'customer-service',
    path: '/customer-service/bookings/:bookingId',
    allowedRoles: ['CUSTOMER_SERVICE'],
    permissionRequirements: [ANY_REQ(['BOOKING_READ'])],
    navigationKey: '/customer-service/bookings',
    breadcrumbLabel: 'Chi tiết đặt chỗ',
    parentRouteId: 'customerService.bookings.list',
  }),
  route({
    id: 'customerService.serviceRequests.list',
    workspace: 'customer-service',
    path: '/customer-service/service-requests',
    allowedRoles: ['CUSTOMER_SERVICE'],
    permissionRequirements: [ANY_REQ(['SERVICE_REQUEST_READ', 'SERVICE_REQUEST_CREATE'])],
    navigationKey: '/customer-service/service-requests',
    breadcrumbLabel: 'Yêu cầu dịch vụ',
  }),
  route({
    id: 'customerService.serviceRequests.detail',
    workspace: 'customer-service',
    path: '/customer-service/service-requests/:id',
    allowedRoles: ['CUSTOMER_SERVICE'],
    permissionRequirements: [ANY_REQ(['SERVICE_REQUEST_READ', 'SERVICE_REQUEST_CREATE'])],
    navigationKey: '/customer-service/service-requests',
    breadcrumbLabel: 'Chi tiết yêu cầu dịch vụ',
    parentRouteId: 'customerService.serviceRequests.list',
  }),
  route({
    id: 'customerService.issues.list',
    workspace: 'customer-service',
    path: '/customer-service/issues',
    allowedRoles: ['CUSTOMER_SERVICE'],
    permissionRequirements: [ANY_REQ(['OPERATIONAL_ISSUE_READ'])],
    navigationKey: '/customer-service/issues',
    breadcrumbLabel: 'Sự cố vận hành',
  }),
  route({
    id: 'customerService.issues.detail',
    workspace: 'customer-service',
    path: '/customer-service/issues/:issueId',
    allowedRoles: ['CUSTOMER_SERVICE'],
    permissionRequirements: [ANY_REQ(['OPERATIONAL_ISSUE_READ'])],
    navigationKey: '/customer-service/issues',
    breadcrumbLabel: 'Chi tiết sự cố',
    parentRouteId: 'customerService.issues.list',
  }),
]

const routesById = new Map<string, CompiledWorkspaceRoute>(WORKSPACE_ROUTES.map(r => [r.id, r]))

export function getWorkspaceRouteById(id: string): WorkspaceRoute | undefined {
  return routesById.get(id)
}

export function matchWorkspaceRoute(pathname: string): WorkspaceRoute | null {
  // This reserved legacy entry must reach the authorized provisioning redirect,
  // rather than matching the generic Administrator ship-detail route with id="new".
  if (pathname === '/admin/ships/new') return null
  if (!pathname || pathname.includes('\\') || pathname.includes('%') || (pathname.length > 1 && pathname.endsWith('/'))) {
    return null
  }
  for (const def of WORKSPACE_ROUTES) {
    if (def.regex.test(pathname)) return def
  }
  return null
}

/**
 * Evaluate whether the given roles + session access may open a canonical staff workspace path.
 * Fail-closed: unknown paths return false.
 */
export function canAccessCanonicalRoute(
  roles: readonly string[],
  pathname: string,
  access?: StaffAccessContext,
): boolean {
  const currentRoles = access?.roles ?? roles
  if (!currentRoles.length || access?.status !== 'ready') return false
  const matched = matchWorkspaceRoute(pathname)
  if (!matched) return false
  if (!matched.allowedRoles.some(role => currentRoles.includes(role))) return false
  if (matched.isWorkspaceRoot && matched.permissionRequirements.length === 0) return true
  if (matched.actionPermissions?.length) {
    const allowedAction = matched.actionPermissions.some(perm => actionInWorkScope(currentRoles, perm))
    if (!allowedAction) return false
  }
  return matched.permissionRequirements.every(req =>
    hasPermissions({ ...access, roles: currentRoles }, req),
  )
}

/**
 * Return the list of workspaces a user actually has at least one authorized landing route for.
 */
export function accessibleWorkspaces(
  roles: readonly string[],
  access?: StaffAccessContext,
): StaffWorkspaceDefinition[] {
  const currentRoles = access?.roles ?? roles
  if (!currentRoles.length || access?.status !== 'ready') return []
  const result: StaffWorkspaceDefinition[] = []
  for (const id of STAFF_WORKSPACE_PRIORITY) {
    const ws = STAFF_WORKSPACES[id]
    if (!currentRoles.includes(ws.role)) continue
    if (workspaceLandingPath(id, currentRoles, access)) {
      result.push(ws)
    }
  }
  return result
}

/**
 * First authorized landing route inside a specific workspace.
 * Never returns a route the user lacks permission for.
 */
export function workspaceLandingPath(
  workspace: StaffWorkspaceId,
  roles: readonly string[],
  access?: StaffAccessContext,
): string | null {
  const currentRoles = access?.roles ?? roles
  const ws = STAFF_WORKSPACES[workspace]
  if (!ws || !currentRoles.includes(ws.role) || access?.status !== 'ready') return null
  if (canAccessCanonicalRoute(currentRoles, ws.defaultLandingPath, access)) {
    return ws.defaultLandingPath
  }
  const fallback = WORKSPACE_ROUTES.find(
    r =>
      r.workspace === workspace
      && !r.isWorkspaceRoot
      && !r.path.includes(':')
      && canAccessCanonicalRoute(currentRoles, r.path, access),
  )
  return fallback?.path ?? null
}
