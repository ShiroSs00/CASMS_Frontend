export {
  STAFF_WORKSPACES,
  STAFF_WORKSPACE_PRIORITY,
  STAFF_WORKSPACE_PREFIXES,
  ROLE_TO_WORKSPACE,
  WORKSPACE_ROUTES,
  isStaffWorkspacePath,
  workspaceFromPathname,
  getWorkspaceRouteById,
  matchWorkspaceRoute,
  canAccessCanonicalRoute,
  accessibleWorkspaces,
  workspaceLandingPath,
  type StaffWorkspaceId,
  type StaffWorkspaceDefinition,
  type StaffAccessContext,
  type WorkspaceRoute,
} from './workspace-registry'

export {
  routes,
  buildUrl,
  encodeSegment,
  activeWorkspacePrefix,
  type QueryValue,
  type QueryRecord,
} from './routes'

export { resolveLegacyAdminPath } from './legacy-resolver'
