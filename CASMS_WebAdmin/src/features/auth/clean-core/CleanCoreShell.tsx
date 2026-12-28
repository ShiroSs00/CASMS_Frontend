import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { Button, Field, Icon, Modal, Notice, PageHeader, Panel } from '@/shared/ui'
import {
  AdminShellFrame,
  type AdminShellNavGroup,
} from '@/shared/ui/admin-shell'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { useCleanCoreAuth } from './clean-core-auth-context'
import {
  CLEAN_CORE_ROLE_HOME,
  CLEAN_CORE_ROLE_LABELS,
  changeCleanCorePassword,
  utf8ByteLength,
  type WebAdminCleanCoreRole,
} from './clean-core-iam'
import {
  buildCleanCoreBreadcrumbs,
  getCleanCoreNavGroups,
  type CleanCoreContextualNav,
  type CleanCoreContextualNavGroup,
  type CleanCoreContextualNavItem,
} from './clean-core-nav'
import accountStyles from '../components/AdminAccountActions.module.css'
import styles from './CleanCoreShell.module.css'

export type { CleanCoreContextualNav, CleanCoreContextualNavGroup, CleanCoreContextualNavItem }

function deriveInitials(username: string): string {
  const cleaned = username.trim()
  if (!cleaned) return 'NV'
  const words = cleaned.split(/[\s._-]+/).filter(Boolean)
  if (words.length >= 2) {
    return `${words[0][0]}${words[words.length - 1][0]}`.toLocaleUpperCase('vi-VN')
  }
  return cleaned.slice(0, 2).toLocaleUpperCase('vi-VN')
}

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
  const menuId = useId()

  useEffect(() => {
    if (!open) return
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
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  const initials = deriveInitials(username)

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
      >
        <span className={accountStyles.avatar} aria-hidden="true">
          {initials}
        </span>
        <span className={accountStyles.identity}>
          <span className={accountStyles.username}>{username}</span>
          <span className={accountStyles.role}>{roleLabel}</span>
        </span>
        <span className={accountStyles.chevron} aria-hidden="true">
          <Icon name="chevronDown" size={16} />
        </span>
      </button>

      {open && (
        <div id={menuId} role="menu" aria-label="Thông tin tài khoản" className={accountStyles.menu}>
          <div className={accountStyles.menuHeader}>
            <strong className={accountStyles.menuName}>{username}</strong>
            <span className={accountStyles.menuRole}>{roleLabel}</span>
            <span className={accountStyles.email}>
              Phiên đăng nhập sẽ kết thúc khi bạn đóng hoặc tải lại trang.
            </span>
          </div>

          <div className={accountStyles.menuDivider} role="separator" />

          <button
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
  const [showCurrentPwd, setShowCurrentPwd] = useState(false)
  const [showNewPwd, setShowNewPwd] = useState(false)
  const [showConfirmPwd, setShowConfirmPwd] = useState(false)
  const [pwdSuccess, setPwdSuccess] = useState(false)
  const [pwdBusy, setPwdBusy] = useState(false)
  const [pwdError, setPwdError] = useState<string | null>(null)

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault()
    if (pwdBusy) return
    if (!currentPassword) {
      setPwdError('Vui lòng nhập mật khẩu hiện tại.')
      return
    }
    if (utf8ByteLength(currentPassword) > 72) {
      setPwdError('Mật khẩu hiện tại quá dài (tối đa 72 byte UTF-8).')
      return
    }
    if (newPassword.length < 12) {
      setPwdError('Mật khẩu mới phải có ít nhất 12 ký tự.')
      return
    }
    if (utf8ByteLength(newPassword) > 72) {
      setPwdError('Mật khẩu mới quá dài (tối đa 72 byte UTF-8). Vui lòng dùng mật khẩu ngắn hơn.')
      return
    }
    if (newPassword === currentPassword) {
      setPwdError('Mật khẩu mới phải khác mật khẩu hiện tại.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPwdError('Xác nhận mật khẩu mới không khớp.')
      return
    }
    setPwdBusy(true)
    setPwdError(null)
    try {
      await changeCleanCorePassword({ currentPassword, newPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setShowCurrentPwd(false)
      setShowNewPwd(false)
      setShowConfirmPwd(false)
      setPwdSuccess(true)
      setPwdOpen(false)
      // BE increments auth_version on password change, invalidating the old JWT immediately.
      logout()
      navigate('/login?passwordChanged=1', { replace: true })
    } catch (err) {
      setPwdError(err instanceof CleanCoreApiError ? err.message : 'Không thể đổi mật khẩu.')
    } finally {
      setPwdBusy(false)
    }
  }

  if (status !== 'authenticated' || !session) {
    const returnTo = encodeURIComponent(`${location.pathname}${location.search}`)
    return <Navigate to={`/login?returnTo=${returnTo}`} replace />
  }

  const currentRole = session.identity.role
  const roleLabel = CLEAN_CORE_ROLE_LABELS[currentRole]
  const rawGroups = getCleanCoreNavGroups(currentRole)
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
              setShowCurrentPwd(false)
              setShowNewPwd(false)
              setShowConfirmPwd(false)
              setPwdSuccess(false)
              setPwdError(null)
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
              <Field htmlFor="cc-pwd-current" label="Mật khẩu hiện tại *">
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    id="cc-pwd-current"
                    type={showCurrentPwd ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={e => setCurrentPassword(e.target.value)}
                    disabled={pwdBusy}
                    style={{ flex: 1 }}
                  />
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    aria-pressed={showCurrentPwd}
                    disabled={pwdBusy}
                    onClick={() => setShowCurrentPwd(v => !v)}
                  >
                    {showCurrentPwd ? 'Ẩn' : 'Hiện'}
                  </Button>
                </div>
              </Field>
              <Field htmlFor="cc-pwd-new" label="Mật khẩu mới *" hint="Ít nhất 12 ký tự.">
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    id="cc-pwd-new"
                    type={showNewPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    disabled={pwdBusy}
                    style={{ flex: 1 }}
                  />
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    aria-pressed={showNewPwd}
                    disabled={pwdBusy}
                    onClick={() => setShowNewPwd(v => !v)}
                  >
                    {showNewPwd ? 'Ẩn' : 'Hiện'}
                  </Button>
                </div>
              </Field>
              <Field htmlFor="cc-pwd-confirm" label="Xác nhận mật khẩu mới *">
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    id="cc-pwd-confirm"
                    type={showConfirmPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    disabled={pwdBusy}
                    style={{ flex: 1 }}
                  />
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    aria-pressed={showConfirmPwd}
                    disabled={pwdBusy}
                    onClick={() => setShowConfirmPwd(v => !v)}
                  >
                    {showConfirmPwd ? 'Ẩn' : 'Hiện'}
                  </Button>
                </div>
              </Field>
            </form>
          )}
        </Modal>
      )}
    </>
  )
}
