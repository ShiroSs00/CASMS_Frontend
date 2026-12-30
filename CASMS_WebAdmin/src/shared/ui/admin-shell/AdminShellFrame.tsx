import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router'
import { BrandLogo } from '../BrandLogo'
import { Icon, type IconName } from '../Icon'
import controls from '../Controls.module.css'
import styles from './AdminShell.module.css'

const SIDEBAR_COLLAPSE_KEY = 'ocevie:admin-sidebar-collapsed'

function readSidebarPreference(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1'
  } catch {
    return false
  }
}

function writeSidebarPreference(collapsed: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSE_KEY, collapsed ? '1' : '0')
  } catch {
    /* ignore storage failures */
  }
}

export type AdminShellBreadcrumb = {
  label: string
  to?: string
  state?: unknown
}

export type AdminShellNavItem = {
  to: string
  label: string
  icon: IconName
  active: boolean
}

export type AdminShellNavGroup = {
  id: string
  label: string
  items: readonly AdminShellNavItem[]
}

/**
 * Pure presentational OceVie AdminShell frame reusing AdminShell.module.css and Controls.module.css directly.
 * Decoupled from legacy session/routing so both legacy AdminShell and CleanCoreShell share one canonical shell chrome.
 */
export function AdminShellFrame({
  workspaceHome,
  workspaceTitle,
  documentTitle,
  breadcrumbs,
  account,
  navGroups,
  contextualSidebar,
  hasContextualNav = false,
  sidebarFooterExtra,
  width = 'workspace',
  className = '',
  children,
}: {
  workspaceHome: string
  workspaceTitle: string
  documentTitle: string
  breadcrumbs: readonly AdminShellBreadcrumb[]
  account: ReactNode
  navGroups: readonly AdminShellNavGroup[]
  contextualSidebar?: (helpers: { closeMobileMenu: () => void }) => ReactNode
  hasContextualNav?: boolean
  sidebarFooterExtra?: ReactNode
  width?: 'workspace' | 'standard' | 'reading' | 'spatial'
  className?: string
  children: ReactNode
}) {
  const { pathname, hash } = useLocation()
  const [menu, setMenu] = useState({ path: pathname, open: false })
  const [collapsedPref, setCollapsedPref] = useState<boolean>(readSidebarPreference)
  const [navTooltip, setNavTooltip] = useState<{ label: string; top: number; left: number } | null>(null)
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 900px)').matches
      : false,
  )
  const menuButton = useRef<HTMLButtonElement>(null)
  const sidebarRef = useRef<HTMLElement>(null)
  const menuOpen = menu.path === pathname && menu.open

  // Auto-expand visually when contextual navigation is present so child links stay accessible
  const desktopCollapsed = collapsedPref && !hasContextualNav

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 900px)')
    const sync = () => setIsMobileViewport(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // Prevent hidden mobile drawer from receiving keyboard Tab focus
  useEffect(() => {
    const aside = sidebarRef.current
    if (!aside) return
    const shouldHideFromTab = isMobileViewport && !menuOpen
    if (shouldHideFromTab) {
      aside.setAttribute('inert', '')
      aside.setAttribute('aria-hidden', 'true')
    } else {
      aside.removeAttribute('inert')
      aside.removeAttribute('aria-hidden')
    }
  }, [isMobileViewport, menuOpen])

  function toggleCollapse() {
    setNavTooltip(null)
    setCollapsedPref(prev => {
      const next = !prev
      writeSidebarPreference(next)
      return next
    })
  }

  function showCollapsedTooltip(el: HTMLElement, label: string) {
    if (!desktopCollapsed) return
    const rect = el.getBoundingClientRect()
    setNavTooltip({ label, top: rect.top + rect.height / 2, left: rect.right + 12 })
  }

  // Route scroll restoration & hash navigation
  useEffect(() => {
    const resetScroll = () => {
      if (hash) {
        const target = document.getElementById(hash.slice(1))
        if (target) {
          target.scrollIntoView({ behavior: 'auto', block: 'start' })
          return
        }
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
      document.documentElement.scrollTop = 0
      document.body.scrollTop = 0
      const mainEl = document.getElementById('admin-shell-main')
      if (mainEl) {
        mainEl.scrollTop = 0
        if (mainEl.parentElement) mainEl.parentElement.scrollTop = 0
      }
    }
    resetScroll()
    const raf = requestAnimationFrame(resetScroll)
    return () => cancelAnimationFrame(raf)
  }, [pathname, hash])

  // Mobile drawer Escape & body scroll lock
  useEffect(() => {
    if (!menuOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || !menuButton.current?.getClientRects().length) return
      if (event.target instanceof Element && event.target.closest('dialog[open]')) return
      setMenu({ path: pathname, open: false })
      menuButton.current.focus()
    }
    window.addEventListener('keydown', dismissOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', dismissOnEscape)
    }
  }, [menuOpen, pathname])

  const closeMenu = () => setMenu({ path: pathname, open: false })

  return (
    <div
      className={`${styles.shell} ${controls.admin} ${className}`.trim()}
      data-collapsed={desktopCollapsed ? 'true' : 'false'}
    >
      <a href="#admin-shell-main" className={styles.skipLink}>
        Chuyển đến nội dung chính
      </a>

      <header className={styles.masthead} aria-label="Thanh tiêu đề quản trị">
        <div className={styles.headerLeft}>
          <div className={styles.mobileBar}>
            <button
              ref={menuButton}
              type="button"
              className={styles.mobileMenuBtn}
              aria-expanded={menuOpen}
              aria-controls="admin-navigation"
              aria-label={menuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
              onClick={() => setMenu({ path: pathname, open: !menuOpen })}
            >
              <Icon name={menuOpen ? 'x' : 'menu'} size={20} />
            </button>
          </div>

          <nav className={styles.breadcrumb} aria-label="Vị trí hiện tại">
            <ol>
              {breadcrumbs.map((crumb, index) => {
                const isLast = index === breadcrumbs.length - 1
                return (
                  <li key={`${crumb.label}:${index}`}>
                    {index > 0 && (
                      <span className={styles.breadcrumbSep} aria-hidden="true">
                        <Icon name="chevronRight" size={14} />
                      </span>
                    )}
                    {!isLast && crumb.to ? (
                      <Link to={crumb.to} state={crumb.state} className={styles.breadcrumbLink}>
                        {crumb.label}
                      </Link>
                    ) : (
                      <span
                        className={isLast ? styles.breadcrumbCurrent : styles.breadcrumbParent}
                        aria-current={isLast ? 'page' : undefined}
                      >
                        {crumb.label}
                      </span>
                    )}
                  </li>
                )
              })}
            </ol>
          </nav>
        </div>

        <div className={styles.account}>{account}</div>
      </header>

      {menuOpen && (
        <div
          className={styles.mobileBackdrop}
          aria-hidden="true"
          onClick={closeMenu}
        />
      )}

      <aside
        ref={sidebarRef}
        id="admin-navigation"
        className={`${styles.sidebar} ${menuOpen ? styles.sidebarOpen : ''} ${hasContextualNav ? styles.sidebarContextual : ''}`.trim()}
        aria-label="Điều hướng quản trị"
      >
        <div className={styles.brandRow}>
          <Link
            to={workspaceHome}
            className={styles.brand}
            aria-label={`Trang chủ ${workspaceTitle}`}
            onClick={closeMenu}
          >
            <BrandLogo variant="light" compact={desktopCollapsed} />
          </Link>
          {menuOpen && (
            <button
              type="button"
              className={styles.mobileCloseBtn}
              aria-label="Đóng menu điều hướng"
              onClick={() => {
                closeMenu()
                menuButton.current?.focus()
              }}
            >
              <Icon name="x" size={20} />
            </button>
          )}
        </div>

        <div className={styles.sidebarBody} onScroll={() => { if (navTooltip) setNavTooltip(null) }}>
          {contextualSidebar ? (
            contextualSidebar({ closeMobileMenu: closeMenu })
          ) : (
            <nav aria-label="Điều hướng khu vực" className={styles.navigation}>
              <div className={styles.navGroup}>
                {navGroups.map(group => (
                  <section key={group.id} className={styles.menuGroup} aria-label={group.label}>
                    {!desktopCollapsed && <h2 className={styles.groupLabel}>{group.label}</h2>}
                    <div className={styles.subMenu}>
                      {group.items.map(item => (
                        <Link
                          key={item.to}
                          to={item.to}
                          aria-current={item.active ? 'page' : undefined}
                          aria-label={desktopCollapsed ? item.label : undefined}
                          title={desktopCollapsed ? item.label : undefined}
                          className={`${styles.navItem} ${item.active ? styles.active : ''}`.trim()}
                          onMouseEnter={e => showCollapsedTooltip(e.currentTarget, item.label)}
                          onMouseLeave={() => setNavTooltip(null)}
                          onFocus={e => showCollapsedTooltip(e.currentTarget, item.label)}
                          onBlur={() => setNavTooltip(null)}
                          onClick={() => {
                            setNavTooltip(null)
                            closeMenu()
                            if (menuOpen) requestAnimationFrame(() => document.getElementById('admin-shell-main')?.focus())
                          }}
                        >
                          <Icon name={item.icon} size={20} />
                          <span className={styles.navLabel}>{item.label}</span>
                        </Link>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </nav>
          )}
          {!desktopCollapsed && sidebarFooterExtra}
        </div>

        <div className={styles.sidebarFooter}>
          <button
            type="button"
            className={styles.collapseButton}
            aria-expanded={!desktopCollapsed}
            aria-label={desktopCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
            title={desktopCollapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
            onClick={toggleCollapse}
          >
            <Icon name={desktopCollapsed ? 'panelLeftOpen' : 'panelLeftClose'} size={20} />
            <span className={styles.collapseLabel}>Thu gọn</span>
          </button>
        </div>
      </aside>

      <div className={styles.mainColumn}>
        <title>{documentTitle}</title>
        <main id="admin-shell-main" tabIndex={-1} className={`${styles.main} ${styles[`width_${width}`]}`}>
          {children}
        </main>
      </div>
      {desktopCollapsed && navTooltip && typeof document !== 'undefined' && createPortal(
        <div
          role="tooltip"
          className={styles.floatingNavTooltip}
          style={{ top: `${navTooltip.top}px`, left: `${navTooltip.left}px` }}
        >
          {navTooltip.label}
        </div>,
        document.body,
      )}
    </div>
  )
}
