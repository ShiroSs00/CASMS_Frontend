import { useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { BrandLogo, Button, Notice, PageHeader, Panel } from '@/shared/ui'
import { useCleanCoreAuth } from './clean-core-auth-context'
import {
  CLEAN_CORE_ROLE_HOME,
  CLEAN_CORE_ROLE_LABELS,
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
    </div>
  )
}
