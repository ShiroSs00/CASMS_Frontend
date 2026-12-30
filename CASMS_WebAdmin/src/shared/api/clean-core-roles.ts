/**
 * Canonical Clean Core V25 HumanRole definitions & Vietnamese display labels (P01-A).
 * Pure module (no DOM/React/feature dependencies) for safe sharing across API modules and Node tests.
 * Verified against BE HumanRole.java @ 9d2cbd76 (V25 RBAC-R2).
 * Technical 9-role recognition is required by BE V25; PO role ownership decision CF-01 remains OPEN.
 */

export const CLEAN_CORE_HUMAN_ROLES = [
  'ADMIN',
  'CRUISE_MANAGER',
  'OPERATIONS_MANAGER',
  'ACTIVITY_SERVICE_MANAGER',
  'SHIP_MANAGER',
  'STAFF_MANAGER',
  'FINANCE_OFFICER',
  'SUPPLIER',
  'PASSENGER',
] as const

export type CleanCoreHumanRole = (typeof CLEAN_CORE_HUMAN_ROLES)[number]

export const WEBADMIN_CLEAN_CORE_ROLES = [
  'ADMIN',
  'CRUISE_MANAGER',
  'OPERATIONS_MANAGER',
  'ACTIVITY_SERVICE_MANAGER',
  'SHIP_MANAGER',
  'STAFF_MANAGER',
  'FINANCE_OFFICER',
  'SUPPLIER',
] as const

export type WebAdminCleanCoreRole = (typeof WEBADMIN_CLEAN_CORE_ROLES)[number]

export const CLEAN_CORE_ROLE_HOME: Readonly<Record<WebAdminCleanCoreRole, string>> = {
  ADMIN: '/overview',
  CRUISE_MANAGER: '/overview',
  OPERATIONS_MANAGER: '/overview',
  ACTIVITY_SERVICE_MANAGER: '/overview',
  SHIP_MANAGER: '/overview',
  STAFF_MANAGER: '/overview',
  FINANCE_OFFICER: '/overview',
  SUPPLIER: '/overview',
}

export const CLEAN_CORE_ROLE_ALLOWED_PATHS: Readonly<Record<WebAdminCleanCoreRole, readonly string[]>> = {
  ADMIN: ['/overview', '/admin', '/admin/users', '/admin/models', '/admin/cabin-types'],
  CRUISE_MANAGER: ['/overview', '/cruise-manager', '/cm/cruises', '/cm/cruises/new', '/cm/templates', '/cm/route-legs', '/assignments/candidates'],
  OPERATIONS_MANAGER: [
    '/overview',
    '/ops',
    '/ops/fleet',
    '/ops/cabin-types',
    '/ops/ports',
    '/ops/route-legs',
    '/ops/templates',
    '/ops/governance',
    '/ops/weather',
    '/ops/port-operations',
    '/ops/cruises',
    '/assignments/candidates',
  ],
  ACTIVITY_SERVICE_MANAGER: ['/overview', '/asm', '/asm/suppliers', '/asm/ship-activities', '/asm/placements', '/asm/ports', '/asm/cruises'],
  SHIP_MANAGER: ['/overview', '/ship', '/ship/fleet', '/ship/cabin-types'],
  STAFF_MANAGER: ['/overview', '/staff'],
  FINANCE_OFFICER: ['/overview', '/finance', '/finance/contracts', '/finance/operations'],
  SUPPLIER: [
    '/overview',
    '/supplier',
    '/supplier/workspace',
    '/supplier/offerings',
    '/supplier/products',
    '/supplier/menus',
    '/supplier/contracts',
    '/supplier/teams',
    '/supplier/shore-confirmations',
  ],
}

export const CLEAN_CORE_ROLE_LABELS: Readonly<Record<CleanCoreHumanRole, string>> = {
  ADMIN: 'Quản trị hệ thống',
  CRUISE_MANAGER: 'Quản lý chuyến du thuyền',
  OPERATIONS_MANAGER: 'Quản lý vận hành',
  ACTIVITY_SERVICE_MANAGER: 'Quản lý hoạt động và dịch vụ',
  SHIP_MANAGER: 'Quản lý tàu',
  STAFF_MANAGER: 'Quản lý nhân sự chuyến',
  FINANCE_OFFICER: 'Quản lý tài chính',
  SUPPLIER: 'Đối tác cung ứng',
  PASSENGER: 'Hành khách',
}
