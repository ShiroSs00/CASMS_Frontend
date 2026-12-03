import { useSessionAccess } from '@/shared/auth'
import {
  canAccessCanonicalRoute,
  isStaffWorkspacePath,
  resolveLegacyAdminPath,
} from '@/shared/routing'
import { AdminShell, staffRoleHome } from '@/shared/ui/admin-shell'
import { BrandLogo, Button, ButtonLink, Loading, Notice, PageHeader } from '@/shared/ui'
import { Navigate, Outlet, useLocation } from 'react-router'
import { useState } from 'react'
import { useAuth } from './useAuth'
import { safeStaffReturnTo } from './model/auth-types'
import styles from './components/Auth.module.css'

export function SessionBoundary() {
  const auth = useAuth()
  const location = useLocation()
  if (auth.status === 'loading') {
    return (
      <div className={styles.loading}>
        <BrandLogo />
        <Loading label="Đang khôi phục phiên đăng nhập…" />
      </div>
    )
  }
  if (auth.status === 'expired' && isStaffWorkspacePath(location.pathname)) {
    const query = new URLSearchParams({ reason: 'expired' })
    const returnTo = safeStaffReturnTo(`${location.pathname}${location.search}${location.hash}`)
    if (returnTo) query.set('returnTo', returnTo)
    return <Navigate to={`/login?${query}`} replace />
  }
  return <Outlet />
}

export function AdminGuard() {
  const auth = useAuth()
  const access = useSessionAccess()
  const location = useLocation()
  const [admission, setAdmission] = useState<string | null>(null)
  const boundary = auth.user ? JSON.stringify([auth.user.id, location.pathname, location.search]) : null

  const normalizedPath = location.pathname.length > 1 ? location.pathname.replace(/\/+$/, '') : location.pathname
  const accessReady = Boolean(auth.user && auth.isStaff && access.status === 'ready' && access.userId === auth.user.id)

  // Check canonical authorization first
  const canonicalGranted = accessReady && canAccessCanonicalRoute(access.roles, normalizedPath, access)

  // Legacy /admin/* and / root compatibility redirect (fail-closed: only if resolved target is authorized)
  const legacyRedirect =
    accessReady && !canonicalGranted && normalizedPath.startsWith('/admin/')
      ? resolveLegacyAdminPath(normalizedPath, location.search, location.hash, access.roles, access)
      : accessReady && (normalizedPath === '/' || (normalizedPath === '/admin' && !access.roles.includes('ADMIN')))
        ? staffRoleHome(access.roles, access)
        : null

  const granted = canonicalGranted || Boolean(legacyRedirect)
  const refreshing = Boolean(
    auth.user
    && auth.isStaff
    && access.status === 'loading'
    && access.userId === auth.user.id
    && admission === boundary,
  )
  const nextAdmission = granted || refreshing ? boundary : null
  if (admission !== nextAdmission) setAdmission(nextAdmission)

  if (!auth.user) {
    const returnTo = safeStaffReturnTo(`${location.pathname}${location.search}${location.hash}`)
    const query = new URLSearchParams()
    if (returnTo) query.set('returnTo', returnTo)
    return <Navigate to={query.size ? `/login?${query}` : '/login'} replace />
  }
  if (!auth.isStaff) return <Navigate to="/403" replace />
  if (refreshing) return <Outlet key={auth.user.id} />
  if (access.status === 'anonymous' || access.status === 'loading') {
    return (
      <AdminShell>
        <Loading label="Đang kiểm tra quyền truy cập…" />
      </AdminShell>
    )
  }
  if (access.status === 'error') {
    return (
      <AdminShell>
        <Notice title="Chưa tải được quyền truy cập" tone="error">
          <p>{access.error}</p>
          <Button onClick={access.retry}>Thử lại</Button>
        </Notice>
      </AdminShell>
    )
  }
  if (legacyRedirect && legacyRedirect !== `${location.pathname}${location.search}${location.hash}`) {
    return <Navigate to={legacyRedirect} replace />
  }
  if (!canonicalGranted) {
    const home = staffRoleHome(access.roles, access)
    return (
      <AdminShell>
        <PageHeader
          title="Bạn không có quyền truy cập"
          description={
            home
              ? 'Tài khoản chưa được cấp quyền sử dụng chức năng này.'
              : 'Tài khoản chưa được cấp quyền truy cập chức năng.'
          }
          actions={home ? <ButtonLink to={home}>Về chức năng được phép</ButtonLink> : undefined}
        />
      </AdminShell>
    )
  }
  return <Outlet key={access.userId} />
}
