import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { BrandLogo, Button, Field, Modal, Notice, PageHeader, Panel } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { useCleanCoreAuth } from './clean-core-auth-context'
import {
  CLEAN_CORE_ROLE_HOME,
  CLEAN_CORE_ROLE_LABELS,
  changeCleanCorePassword,
  type WebAdminCleanCoreRole,
} from './clean-core-iam'
import styles from './CleanCoreShell.module.css'

type CleanCoreNavItem = {
  to: string
  label: string
}

type CleanCoreNavGroup = {
  title: string
  items: readonly CleanCoreNavItem[]
}

function getCleanCoreNavGroups(role: WebAdminCleanCoreRole): readonly CleanCoreNavGroup[] {
  switch (role) {
    case 'ADMIN':
      return [{
        title: 'Quản trị',
        items: [
          { to: '/admin/users', label: 'Quản lý tài khoản' },
          { to: '/admin/models', label: 'Mô hình tàu' },
        ],
      }]
    case 'OPERATIONS_MANAGER':
      return [{
        title: 'Vận hành',
        items: [
          { to: '/ops/cruises', label: 'Phê duyệt & mở bán' },
          { to: '/ops/route-legs', label: 'Chặng di chuyển' },
          { to: '/ops/fleet', label: 'Đội tàu' },
          { to: '/ops/cabin-types', label: 'Danh mục hạng phòng' },
          { to: '/ops/ports', label: 'Cảng và điểm đến' },
          { to: '/assignments/candidates', label: 'Ứng viên phân công' },
        ],
      }]
    case 'CRUISE_MANAGER':
      return [{
        title: 'Kế hoạch chuyến',
        items: [
          { to: '/cm/cruises', label: 'Chuyến du thuyền' },
          { to: '/cm/templates', label: 'Khung chuyến' },
          { to: '/cm/route-legs', label: 'Tra cứu chặng' },
          { to: '/assignments/candidates', label: 'Ứng viên phân công' },
        ],
      }]
    case 'ACTIVITY_SERVICE_MANAGER':
      return [{
        title: 'Dịch vụ và đối tác',
        items: [
          { to: '/asm/cruises', label: 'Chuyến được phân công' },
          { to: '/asm/suppliers', label: 'Đối tác cung ứng' },
          { to: '/asm/ship-activities', label: 'Hoạt động trên tàu' },
          { to: '/asm/placements', label: 'Bố trí dịch vụ' },
          { to: '/asm/ports', label: 'Cảng và điểm đến' },
        ],
      }]
    case 'SHIP_MANAGER':
      return [{
        title: 'Quản lý tàu',
        items: [
          { to: '/ship/fleet', label: 'Tàu của tôi' },
          { to: '/ship/cabin-types', label: 'Danh mục hạng phòng' },
        ],
      }]
    case 'STAFF_MANAGER':
      return [{
        title: 'Nhân sự chuyến',
        items: [{ to: '/staff', label: 'Không gian làm việc' }],
      }]
    case 'FINANCE_OFFICER':
      return [{
        title: 'Tài chính',
        items: [{ to: '/finance/contracts', label: 'Hợp đồng và đơn giá' }],
      }]
    case 'SUPPLIER':
      return [{
        title: 'Không gian cung ứng',
        items: [
          { to: '/supplier/offerings', label: 'Dịch vụ và hoạt động' },
          { to: '/supplier/products', label: 'Sản phẩm / món' },
          { to: '/supplier/menus', label: 'Thực đơn' },
          { to: '/supplier/contracts', label: 'Hợp đồng và đơn giá' },
          { to: '/supplier/teams', label: 'Đội thuê ngoài' },
        ],
      }]
  }
}

export type CleanCoreContextualNavItem = {
  key: string
  label: string
  badge?: string
}

export type CleanCoreContextualNavGroup = {
  title: string
  items: readonly CleanCoreContextualNavItem[]
}

export type CleanCoreContextualNav = {
  backTo: string
  backLabel: string
  title: string
  subtitle?: string
  activeKey: string
  groups: readonly CleanCoreContextualNavGroup[]
  onSelect: (key: string) => void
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
  const [navOpen, setNavOpen] = useState(false)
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
    if (newPassword.length < 12) {
      setPwdError('Mật khẩu mới phải có ít nhất 12 ký tự.')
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
    } catch (err) {
      setPwdError(err instanceof CleanCoreApiError ? err.message : 'Không thể đổi mật khẩu.')
    } finally {
      setPwdBusy(false)
    }
  }

  if (status !== 'authenticated' || !session) {
    const returnTo = encodeURIComponent(location.pathname)
    return <Navigate to={`/login?returnTo=${returnTo}`} replace />
  }

  const currentRole = session.identity.role
  const navGroups = getCleanCoreNavGroups(currentRole)
  const isAllowed = allowedRoles.includes(currentRole)
  const ownHome = CLEAN_CORE_ROLE_HOME[currentRole]

  return (
    <div className={styles.shell}>
      <a href="#cc-main-content" className={styles.skipLink}>
        Chuyển tới nội dung chính
      </a>

      <header className={styles.masthead}>
        <div className={styles.mastheadLeft}>
          <button
            type="button"
            className={styles.menuToggle}
            aria-expanded={navOpen}
            aria-controls="cc-sidebar-nav"
            onClick={() => setNavOpen(open => !open)}
          >
            {navOpen ? 'Đóng menu' : 'Menu'}
          </button>
          <BrandLogo variant="light" compact />
          <span style={{ fontFamily: 'var(--font-heading, Sora, sans-serif)', fontWeight: 600, fontSize: '0.9375rem', letterSpacing: '0.02em', color: '#ffffff' }}>
            OceVie
          </span>
        </div>

        <div className={styles.mastheadRight}>
          <div className={styles.accountMeta}>
            <span className={styles.accountUser}>{session.identity.username}</span>
            <span className={styles.accountRole}>{CLEAN_CORE_ROLE_LABELS[currentRole]}</span>
          </div>
          <button
            type="button"
            className={styles.logoutButton}
            onClick={() => {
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
          >
            Đổi mật khẩu
          </button>
          <button type="button" className={styles.logoutButton} onClick={logout}>
            Đăng xuất
          </button>
        </div>
      </header>

      <div className={styles.body}>
        <aside
          id="cc-sidebar-nav"
          className={`${styles.sidebar} ${navOpen ? styles.sidebarOpen : ''}`.trim()}
          aria-label="Điều hướng công việc"
        >
          {contextualNav ? (
            <nav aria-label="Điều hướng theo ngữ cảnh hồ sơ">
              <Link
                to={contextualNav.backTo}
                className={styles.contextBackLink}
                onClick={() => setNavOpen(false)}
              >
                ← {contextualNav.backLabel}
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
                              setNavOpen(false)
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
              <div className={styles.contextDivider}>
                <Link
                  to={ownHome}
                  className={styles.contextBackLink}
                  onClick={() => setNavOpen(false)}
                >
                  Danh mục chung
                </Link>
              </div>
            </nav>
          ) : (
            <nav aria-label="Danh mục chức năng">
              {navGroups.map(group => (
                <div key={group.title}>
                  <p className={styles.navSectionLabel}>{group.title}</p>
                  <ul className={styles.navList}>
                    {group.items.map(item => {
                      const active = location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)
                      return (
                        <li key={item.to}>
                          <Link
                            to={item.to}
                            className={`${styles.navLink} ${active ? styles.navLinkActive : ''}`.trim()}
                            aria-current={active ? 'page' : undefined}
                            onClick={() => setNavOpen(false)}
                          >
                            {item.label}
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </nav>
          )}

          <div className={styles.sidebarFoot}>
            Vì lý do bảo mật, phiên đăng nhập sẽ kết thúc khi bạn đóng hoặc tải lại trang.
          </div>
        </aside>

        <main id="cc-main-content" className={styles.main}>
          {isAllowed ? (
            children
          ) : (
            <Panel>
              <PageHeader
                title="Bạn không có quyền truy cập trang này"
                description="Quyền truy cập theo vai trò tài khoản"
              />
              <Notice tone="error" title="Không có quyền truy cập">
                Tài khoản hiện tại có vai trò{' '}
                <strong>{CLEAN_CORE_ROLE_LABELS[currentRole]}</strong> và không có quyền mở trang này.
              </Notice>
              <div style={{ marginTop: '16px', display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                <Link to={ownHome}>Về không gian làm việc của bạn</Link>
                <Button type="button" tone="secondary" autoWidth onClick={logout}>
                  Đăng xuất
                </Button>
              </div>
            </Panel>
          )}
        </main>
      </div>

      {pwdOpen && (
        <Modal
          title="Đổi mật khẩu tài khoản"
          onClose={() => {
            if (pwdBusy) return
            if (pwdSuccess) {
              setPwdOpen(false)
              logout()
              return
            }
            setPwdOpen(false)
          }}
          busy={pwdBusy}
          footer={
            pwdSuccess ? (
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  onClick={() => {
                    setPwdOpen(false)
                    logout()
                  }}
                >
                  Đăng nhập lại ngay
                </Button>
              </div>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <Button type="button" tone="secondary" autoWidth disabled={pwdBusy} onClick={() => setPwdOpen(false)}>
                  Hủy
                </Button>
                <Button
                  type="submit"
                  form="cc-change-pwd-form"
                  tone="primary"
                  autoWidth
                  busy={pwdBusy}
                  disabled={!currentPassword || newPassword.length < 12 || newPassword !== confirmPassword}
                >
                  Lưu mật khẩu mới
                </Button>
              </div>
            )
          }
        >
          {pwdSuccess ? (
            <Notice tone="success" title="Đã đổi mật khẩu thành công">
              Phiên đăng nhập cũ đã được thu hồi để bảo mật. Vui lòng đăng nhập lại bằng mật khẩu mới.
            </Notice>
          ) : (
            <form id="cc-change-pwd-form" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} onSubmit={handleChangePassword} noValidate>
              {pwdError && <Notice tone="error" title="Không thể đổi mật khẩu">{pwdError}</Notice>}
              <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>
                Sau khi đổi mật khẩu thành công, phiên hiện tại sẽ kết thúc và bạn cần đăng nhập lại bằng mật khẩu mới.
              </p>
              <Field htmlFor="cc-cur-pwd" label="Mật khẩu hiện tại *">
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="cc-cur-pwd"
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
                    onClick={() => setShowCurrentPwd(v => !v)}
                  >
                    {showCurrentPwd ? 'Ẩn' : 'Hiện'}
                  </Button>
                </div>
              </Field>
              <Field
                htmlFor="cc-new-pwd"
                label="Mật khẩu mới *"
                hint={
                  newPassword.length > 0 && newPassword.length < 12
                    ? `Còn thiếu ${12 - newPassword.length} ký tự (tối thiểu 12 ký tự).`
                    : 'Tối thiểu 12 ký tự, nên kết hợp chữ hoa, chữ thường, số và ký tự đặc biệt.'
                }
              >
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="cc-new-pwd"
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
                    onClick={() => setShowNewPwd(v => !v)}
                  >
                    {showNewPwd ? 'Ẩn' : 'Hiện'}
                  </Button>
                </div>
              </Field>
              <Field
                htmlFor="cc-cfm-pwd"
                label="Xác nhận mật khẩu mới *"
                error={confirmPassword && confirmPassword !== newPassword ? 'Xác nhận mật khẩu mới chưa khớp.' : undefined}
              >
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="cc-cfm-pwd"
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
    </div>
  )
}
