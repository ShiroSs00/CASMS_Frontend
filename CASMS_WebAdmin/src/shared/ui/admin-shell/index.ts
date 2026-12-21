export { AdminShell } from './AdminShell'
export {
  AdminShellFrame,
  type AdminShellBreadcrumb,
  type AdminShellNavGroup,
  type AdminShellNavItem,
} from './AdminShellFrame'
export { AdminAccountContext, AdminRoleContext } from './admin-account-context'
export {
  adminWorkspaces,
  canOpenAdminItem,
  canEnterWorkspace,
  workspaceForPath,
  resolveActiveWorkspace,
  type WorkspaceId,
} from './admin-navigation'

export {
  primaryStaffRole,
  staffRoleHome,
  staffRoleLabel,
  roleNavigationItems,
  roleNavigationGroups,
  canRoleOpenAdminPath,
  roleSafeAdminReturnTo,
} from './admin-navigation'
