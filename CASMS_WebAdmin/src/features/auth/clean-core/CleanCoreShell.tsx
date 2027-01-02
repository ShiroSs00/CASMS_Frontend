import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { Button, Field, Icon, Loading, Modal, Notice, PageHeader, Panel, PasswordInput } from '@/shared/ui'
import {
  AdminShellFrame,
  type AdminShellNavGroup,
} from '@/shared/ui/admin-shell'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { deriveAccountInitials } from '@/shared/lib/clean-core-labels'
import { useCleanCoreAuth } from './clean-core-auth-context'
import {
  CLEAN_CORE_ROLE_HOME,
  CLEAN_CORE_ROLE_LABELS,
  changeCleanCorePassword,
  fetchOwnSupplierNavProfile,
  utf8ByteLength,
  type WebAdminCleanCoreRole,
} from './clean-core-iam'
import {
  buildCleanCoreBreadcrumbs,
  filterSupplierNavGroups,
  getCleanCoreNavGroups,
  type CleanCoreContextualNav,
  type CleanCoreContextualNavGroup,
  type CleanCoreContextualNavItem,
  type SupplierNavCapabilityProfile,
} from './clean-core-nav'
import accountStyles from '../components/AdminAccountActions.module.css'
import styles from './CleanCoreShell.module.css'

const supplierProfileCache = new Map<string, SupplierNavCapabilityProfile>()

export type { CleanCoreContextualNav, CleanCoreContextualNavGroup, CleanCoreContextualNavItem }

function CleanCoreAccountMenu({
  username,
  roleLabel,
  onOpenChangePassword,
  onLogout,
}: {
  username: string
  roleLabel: string
  onOpenChangePassword: () => void
  onLogout: () => void
}) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const raf = requestAnimationFrame(() => {
      itemRefs.current[0]?.focus()
    })
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = itemRefs.current.filter((el): el is HTMLButtonElement => Boolean(el))
    if (items.length === 0) return
    const activeIndex = items.findIndex(el => el === document.activeElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[(activeIndex + 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[(activeIndex - 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1]?.focus()
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  const initials = deriveAccountInitials(username)

  return (
    <div ref={containerRef} className={accountStyles.account} data-open={open ? 'true' : 'false'}>
      <button
        ref={triggerRef}
        type="button"
        className={accountStyles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Tài khoản ${username}, ${roleLabel}`}
        onClick={() => setOpen(prev => !prev)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <span className={accountStyles.avatar} aria-hidden="true">
          {initials}
        </span>
        <span className={accountStyles.identity}>
          <span className={accountStyles.username} title={username}>{username}</span>
          <span className={accountStyles.role} title={roleLabel}>{roleLabel}</span>
        </span>
        <span className={accountStyles.chevron} aria-hidden="true">
          <Icon name="chevronDown" size={16} />
        </span>
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Thông tin tài khoản"
          className={accountStyles.menu}
          onKeyDown={handleMenuKeyDown}
        >
          <div className={accountStyles.menuHeader}>
            <strong className={accountStyles.menuName}>{username}</strong>
            <span className={accountStyles.menuRole}>{roleLabel}</span>
            <span className={accountStyles.email}>
              Phiên đăng nhập được duy trì trong tab hiện tại và tự động kết thúc khi đóng tab hoặc hết hạn.
            </span>
          </div>

          <div className={accountStyles.menuDivider} role="separator" />

          <button
            ref={el => { itemRefs.current[0] = el }}
            type="button"
            role="menuitem"
            className={accountStyles.workspaceBtn}
            onClick={() => {
              setOpen(false)
              onOpenChangePassword()
            }}
          >
            <span>Đổi mật khẩu</span>
            <Icon name="shieldCheck" size={15} />
          </button>

          <button
            ref={el => { itemRefs.current[1] = el }}
            type="button"
            role="menuitem"
            className={accountStyles.logoutBtn}
            onClick={() => {
              setOpen(false)
              onLogout()
            }}
          >
            <Icon name="logOut" size={15} />
            <span>Đăng xuất</span>
          </button>
        </div>
      )}
    </div>
  )
}

export function CleanCoreShell({
  allowedRoles,
  contextualNav,
  children,
}: {
  allowedRoles: readonly WebAdminCleanCoreRole[]
  contextualNav?: CleanCoreContextualNav | null
  children: ReactNode
}) {
  const { status, session, logout } = useCleanCoreAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [pwdOpen, setPwdOpen] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pwdSuccess, setPwdSuccess] = useState(false)
  const [passwordChangedRedirect, setPasswordChangedRedirect] = useState(false)
  const [pwdBusy, setPwdBusy] = useState(false)
  const [pwdError, setPwdError] = useState<string | null>(null)
  const [pwdFieldErrors, setPwdFieldErrors] = useState<{
    current?: string
    next?: string
    confirm?: string
  }>({})
  const identitySupplierNavProfile: SupplierNavCapabilityProfile | null =
    status === 'authenticated'
      && session?.identity.role === 'SUPPLIER'
      && session.identity.supplierKind
      ? {
          kind: session.identity.supplierKind,
          capabilities: session.identity.supplierCapabilities ?? [],
          canCreateTeam: session.identity.canCreateTeam,
        }
      : null
  const hasIdentitySupplierNavProfile = identitySupplierNavProfile !== null
  const supplierCacheKey =
    status === 'authenticated' && session?.identity.role === 'SUPPLIER' && session.identity.supplierId
      ? `${session.identity.id}:${session.identity.supplierId}`
      : null
  const [supplierNavState, setSupplierNavState] = useState<{
    key: string
    profile: SupplierNavCapabilityProfile
  } | null>(() => {
    if (!supplierCacheKey) return null
    const cached = supplierProfileCache.get(supplierCacheKey)
    return cached ? { key: supplierCacheKey, profile: cached } : null
  })

  useEffect(() => {
    if (!supplierCacheKey || !session?.identity.supplierId || hasIdentitySupplierNavProfile) return
    if (supplierProfileCache.has(supplierCacheKey)) return
    const controller = new AbortController()
    fetchOwnSupplierNavProfile({ supplierId: session.identity.supplierId, signal: controller.signal })
      .then(profile => {
        if (controller.signal.aborted) return
        const summary: SupplierNavCapabilityProfile = {
          kind: profile.kind,
          capabilities: profile.capabilities,
          canCreateTeam: profile.canCreateTeam,
        }
        supplierProfileCache.set(supplierCacheKey, summary)
        setSupplierNavState({ key: supplierCacheKey, profile: summary })
      })
      .catch(() => {
        // Fail-closed: keep hidden restricted items until profile is verified
      })
    return () => controller.abort()
  }, [supplierCacheKey, session?.identity.supplierId, hasIdentitySupplierNavProfile])

  const ownSupplierNavProfile =
    identitySupplierNavProfile
    ?? (supplierCacheKey
      ? supplierProfileCache.get(supplierCacheKey)
        ?? (supplierNavState?.key === supplierCacheKey ? supplierNavState.profile : null)
      : null)

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault()
    if (pwdBusy) return
    const nextErrors: { current?: string; next?: string; confirm?: string } = {}
    if (!currentPassword) {
      nextErrors.current = 'Vui lòng nhập mật khẩu hiện tại.'
    } else if (utf8ByteLength(currentPassword) > 72) {
      nextErrors.current = 'Mật khẩu hiện tại quá dài (tối đa 72 byte UTF-8).'
    }
    if (!newPassword) {
      nextErrors.next = 'Vui lòng nhập mật khẩu mới.'
    } else if (!newPassword.trim()) {
      nextErrors.next = 'Mật khẩu mới không được chỉ gồm khoảng trắng.'
    } else if (newPassword.length < 12) {
      nextErrors.next = 'Mật khẩu mới phải có ít nhất 12 ký tự.'
    } else if (utf8ByteLength(newPassword) > 72) {
      nextErrors.next = 'Mật khẩu mới quá dài (tối đa 72 byte UTF-8). Vui lòng dùng mật khẩu ngắn hơn.'
    } else if (newPassword === currentPassword) {
      nextErrors.next = 'Mật khẩu mới phải khác mật khẩu hiện tại.'
    }
    if (!confirmPassword) {
      nextErrors.confirm = 'Vui lòng nhập lại mật khẩu mới.'
    } else if (newPassword !== confirmPassword) {
      nextErrors.confirm = 'Xác nhận mật khẩu mới không khớp.'
    }

    setPwdFieldErrors(nextErrors)
    if (nextErrors.current || nextErrors.next || nextErrors.confirm) {
      setPwdError(null)
      return
    }
    setPwdBusy(true)
    setPwdError(null)
    try {
      await changeCleanCorePassword({ currentPassword, newPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPwdFieldErrors({})
      setPwdSuccess(true)
      setPwdOpen(false)
      // BE increments auth_version on password change, invalidating the old JWT immediately.
      setPasswordChangedRedirect(true)
      logout()
    } catch (err) {
      setPwdError(err instanceof CleanCoreApiError ? err.message : 'Không thể đổi mật khẩu.')
    } finally {
      setPwdBusy(false)
    }
  }

  if (passwordChangedRedirect) {
    return <Navigate to="/login?passwordChanged=1" replace />
  }

  if (status === 'restoring') {
    return (
      <main style={{ minHeight: '60dvh', display: 'grid', placeItems: 'center', padding: '24px' }}>
        <Loading label="Đang khôi phục phiên đăng nhập…" />
      </main>
    )
  }

  if (status !== 'authenticated' || !session) {
    const returnTo = encodeURIComponent(`${location.pathname}${location.search}`)
    return <Navigate to={`/login?returnTo=${returnTo}`} replace />
  }

  const currentRole = session.identity.role
  const roleLabel = CLEAN_CORE_ROLE_LABELS[currentRole]
  const baseGroups = getCleanCoreNavGroups(currentRole)
  const rawGroups = currentRole === 'SUPPLIER'
    ? filterSupplierNavGroups(baseGroups, ownSupplierNavProfile)
    : baseGroups
  const isAllowed = allowedRoles.includes(currentRole)
  const ownHome = CLEAN_CORE_ROLE_HOME[currentRole]

  const frameNavGroups: AdminShellNavGroup[] = rawGroups.map(group => ({
    id: group.title,
    label: group.title,
    items: group.items.map(item => ({
      to: item.to,
      label: item.label,
      icon: item.icon,
      active: location.pathname === item.to || location.pathname.startsWith(`${item.to}/`),
    })),
  }))

  const breadcrumbs = buildCleanCoreBreadcrumbs({
    pathname: location.pathname,
    role: currentRole,
    navGroups: rawGroups,
    contextualNav,
    isAllowed,
  })
  const currentCrumb = breadcrumbs[breadcrumbs.length - 1]?.label ?? roleLabel
  const documentTitle = `OceVie — ${roleLabel}${currentCrumb !== roleLabel ? ` / ${currentCrumb}` : ''}`

  return (
    <>
      <AdminShellFrame
        workspaceHome={ownHome}
        workspaceTitle={roleLabel}
        documentTitle={documentTitle}
        breadcrumbs={breadcrumbs}
        navGroups={frameNavGroups}
        hasContextualNav={Boolean(contextualNav)}
        account={
          <CleanCoreAccountMenu
            username={session.identity.username}
            roleLabel={roleLabel}
            onOpenChangePassword={() => {
              setCurrentPassword('')
              setNewPassword('')
              setConfirmPassword('')
              setPwdSuccess(false)
              setPwdError(null)
              setPwdFieldErrors({})
              setPwdOpen(true)
            }}
            onLogout={logout}
          />
        }
        contextualSidebar={
          contextualNav
            ? ({ closeMobileMenu }) => (
                <nav aria-label="Điều hướng theo ngữ cảnh hồ sơ">
                  <Link
                    to={contextualNav.backTo}
                    className={styles.contextBackLink}
                    onClick={closeMobileMenu}
                  >
                    <Icon name="arrowLeft" size={16} />
                    <span>{contextualNav.backLabel}</span>
                  </Link>
                  <div className={styles.contextHeader}>
                    <div className={styles.contextTitle}>{contextualNav.title}</div>
                    {contextualNav.subtitle && (
                      <div className={styles.contextSubtitle}>{contextualNav.subtitle}</div>
                    )}
                  </div>
                  {contextualNav.groups.map(group => (
                    <div key={group.title} className={styles.contextGroup}>
                      <p className={styles.navSectionLabel}>{group.title}</p>
                      <ul className={styles.navList}>
                        {group.items.map(item => {
                          const active = contextualNav.activeKey === item.key
                          return (
                            <li key={item.key}>
                              <button
                                type="button"
                                className={`${styles.navLink} ${styles.contextNavBtn} ${active ? styles.navLinkActive : ''}`.trim()}
                                aria-current={active ? 'page' : undefined}
                                onClick={() => {
                                  contextualNav.onSelect(item.key)
                                  closeMobileMenu()
                                  requestAnimationFrame(() => document.getElementById('admin-shell-main')?.focus())
                                }}
                              >
                                <span>{item.label}</span>
                                {item.badge && <span className={styles.contextBadge}>{item.badge}</span>}
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  ))}
                </nav>
              )
            : undefined
        }
      >
        {isAllowed ? (
          children
        ) : (
          <div style={{ display: 'grid', gap: '20px', maxWidth: '720px' }}>
            <PageHeader
              title="Không có quyền truy cập"
              description="Tài khoản hiện tại không được phân quyền truy cập màn hình này."
            />
            <Panel title="Điều hướng về không gian làm việc của bạn">
              <Notice tone="warning" title={`Vai trò hiện tại: ${roleLabel}`}>
                Vui lòng quay về màn hình làm việc được cấp quyền hoặc đăng xuất để chuyển tài khoản khác.
              </Notice>
              <div style={{ marginTop: '16px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                <Button type="button" tone="primary" autoWidth onClick={() => navigate(ownHome)}>
                  Về màn hình của tôi
                </Button>
                <Button type="button" tone="secondary" autoWidth onClick={logout}>
                  Đăng xuất
                </Button>
              </div>
            </Panel>
          </div>
        )}
      </AdminShellFrame>

      {pwdOpen && (
        <Modal
          title="Đổi mật khẩu tài khoản"
          description="Cập nhật mật khẩu đăng nhập mới (tối thiểu 12 ký tự). Sau khi đổi mật khẩu, bạn sẽ cần đăng nhập lại bằng mật khẩu mới."
          onClose={() => {
            if (!pwdBusy) setPwdOpen(false)
          }}
          busy={pwdBusy}
          protectChanges={!pwdSuccess}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', width: '100%' }}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={pwdBusy} onClick={() => setPwdOpen(false)}>
                Đóng
              </Button>
              {!pwdSuccess && (
                <Button type="submit" form="cc-change-password-form" tone="primary" autoWidth busy={pwdBusy}>
                  {pwdBusy ? 'Đang cập nhật…' : 'Lưu mật khẩu mới'}
                </Button>
              )}
            </div>
          }
        >
          {pwdSuccess ? (
            <Notice tone="success" title="Đã đổi mật khẩu thành công">
              Mật khẩu mới đã được áp dụng cho các lần đăng nhập tiếp theo của tài khoản <strong>{session.identity.username}</strong>.
            </Notice>
          ) : (
            <form id="cc-change-password-form" onSubmit={handleChangePassword} noValidate style={{ display: 'grid', gap: '14px' }}>
              {pwdError && (
                <Notice tone="error" title="Chưa thể đổi mật khẩu">
                  {pwdError}
                </Notice>
              )}
              <Field htmlFor="cc-pwd-current" label="Mật khẩu hiện tại *" error={pwdFieldErrors.current}>
                <PasswordInput
                  id="cc-pwd-current"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={e => {
                    setCurrentPassword(e.target.value)
                    if (pwdError) setPwdError(null)
                    if (pwdFieldErrors.current) setPwdFieldErrors(prev => ({ ...prev, current: undefined }))
                  }}
                  disabled={pwdBusy}
                  showLabel="Hiện mật khẩu hiện tại"
                  hideLabel="Ẩn mật khẩu hiện tại"
                />
              </Field>
              <Field
                htmlFor="cc-pwd-new"
                label="Mật khẩu mới *"
                error={pwdFieldErrors.next}
                hint={
                  newPassword.length === 0
                    ? 'Ít nhất 12 ký tự, không chỉ gồm khoảng trắng.'
                    : !newPassword.trim()
                      ? 'Mật khẩu mới không được chỉ gồm khoảng trắng.'
                      : newPassword.length < 12
                        ? `Đã nhập ${newPassword.length}/12 ký tự (cần thêm ${12 - newPassword.length} ký tự).`
                        : `Đạt độ dài tối thiểu (${newPassword.length} ký tự).`
                }
              >
                <PasswordInput
                  id="cc-pwd-new"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={e => {
                    setNewPassword(e.target.value)
                    if (pwdError) setPwdError(null)
                    if (pwdFieldErrors.next) setPwdFieldErrors(prev => ({ ...prev, next: undefined }))
                  }}
                  disabled={pwdBusy}
                  showLabel="Hiện mật khẩu mới"
                  hideLabel="Ẩn mật khẩu mới"
                />
              </Field>
              <Field
                htmlFor="cc-pwd-confirm"
                label="Xác nhận mật khẩu mới *"
                error={pwdFieldErrors.confirm}
                hint={
                  confirmPassword.length > 0
                    ? confirmPassword === newPassword
                      ? 'Đã khớp với mật khẩu mới.'
                      : 'Chưa khớp với mật khẩu mới.'
                    : undefined
                }
              >
                <PasswordInput
                  id="cc-pwd-confirm"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={e => {
                    setConfirmPassword(e.target.value)
                    if (pwdError) setPwdError(null)
                    if (pwdFieldErrors.confirm) setPwdFieldErrors(prev => ({ ...prev, confirm: undefined }))
                  }}
                  disabled={pwdBusy}
                  showLabel="Hiện mật khẩu xác nhận"
                  hideLabel="Ẩn mật khẩu xác nhận"
                />
              </Field>
            </form>
          )}
        </Modal>
      )}
    </>
  )
}
