import { useContext } from 'react'
import { Link, useResolvedPath, type LinkProps } from 'react-router'
import { useSessionAccess } from '@/shared/auth'
import { isStaffWorkspacePath } from '@/shared/routing'
import { AdminRoleContext } from './admin-shell/admin-account-context'
import { canRoleOpenAdminPath } from './admin-shell/admin-navigation'

/** Protected links use the same route requirements as the guard across all staff workspaces. */
export function PermissionLink({
  hideWhenDenied = true,
  children,
  ...props
}: LinkProps & { hideWhenDenied?: boolean }) {
  const access = useSessionAccess()
  const roles = useContext(AdminRoleContext)
  const resolved = useResolvedPath(props.to)
  const target = resolved.pathname
  if (isStaffWorkspacePath(target)) {
    if (!canRoleOpenAdminPath(roles, target, resolved.search, access)) {
      return hideWhenDenied ? null : <span className={props.className}>{children}</span>
    }
  }
  return <Link {...props}>{children}</Link>
}
