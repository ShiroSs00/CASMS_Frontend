import { useSessionAccess } from '@/shared/auth'
import {
  getWorkspaceRouteById,
  matchWorkspaceRoute,
  STAFF_WORKSPACES,
  workspaceLandingPath,
} from '@/shared/routing'
import {
  canRoleOpenAdminPath,
  resolveActiveWorkspace,
  roleNavigationGroups,
  staffRoleHome,
  staffRoleLabel,
  type AdminNavigationItem,
} from './admin-navigation'
import { BrandLogo } from '../BrandLogo'
import { Icon } from '../Icon'
import { ConnectionNotice } from '../ConnectionNotice'
import { Fragment, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import styles from './AdminShell.module.css'
import controls from '../Controls.module.css'
import { AdminAccountContext, AdminRoleContext } from './admin-account-context'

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

type BreadcrumbSegment = {
  label: string
  to?: string
  state?: unknown
}

export function AdminShell({
  children,
  className = '',
  topbar,
  contextNavigation,
  width = 'workspace',
}: {
  children: ReactNode
  className?: string
  topbar?: ReactNode
  width?: 'workspace' | 'standard' | 'reading' | 'spatial'
  contextNavigation?: {
    ariaLabel: string
    label: string
    description?: string
    parentTo?: string
    parentHref?: string
    parentState?: unknown
    items: { label: string; to: string; active: boolean; state?: unknown }[]
  }
}) {
  const { pathname, search, hash, state: locationState } = useLocation()
  const access = useSessionAccess()
  const roles = useContext(AdminRoleContext)
  const activeWorkspace = resolveActiveWorkspace(pathname, roles, access)
  const workspaceTitle = staffRoleLabel(roles, activeWorkspace)
  const workspaceHome =
    (activeWorkspace ? workspaceLandingPath(activeWorkspace, roles, access) : null)
    ?? staffRoleHome(roles, access)
    ?? '/'

  const [menu, setMenu] = useState({ path: pathname, open: false })
  const [collapsedPref, setCollapsedPref] = useState<boolean>(readSidebarPreference)
  const [navigationQuery, setNavigationQuery] = useState('')
  const menuButton = useRef<HTMLButtonElement>(null)
  const menuOpen = menu.path === pathname && menu.open

  // Auto-expand visually when contextual navigation is present so child links stay accessible
  const desktopCollapsed = collapsedPref && !contextNavigation

  function toggleCollapse() {
    setCollapsedPref(prev => {
      const next = !prev
      writeSidebarPreference(next)
      return next
    })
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

  const account = useContext(AdminAccountContext)
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  const matchedRoute = matchWorkspaceRoute(normalizedPath)
  const currentGroups = roleNavigationGroups(roles, access, activeWorkspace)
  const allNavItems = currentGroups.flatMap(group => group.items)

  // Determine active sidebar item directly from route registry metadata (never fragile segment slicing)
  const creatingCruise = matchedRoute?.id === 'cruiseManagement.cruises.new'
  const activeTo = creatingCruise ? '' : (matchedRoute?.navigationKey ?? '')
  const activeNavItem = allNavItems.find(item => item.to === activeTo)
  const activeLabel = creatingCruise ? 'Tạo chuyến khởi hành' : (activeNavItem?.label ?? matchedRoute?.breadcrumbLabel)

  const query = navigationQuery.trim().toLocaleLowerCase('vi-VN')
  const contextParent = allNavItems.find(item => item.to === contextNavigation?.parentTo)
  const contextIdentityMatches = Boolean(
    contextNavigation &&
      [contextNavigation.label, contextNavigation.description ?? '', contextParent?.label ?? ''].some(value =>
        value.toLocaleLowerCase('vi-VN').includes(query),
      ),
  )
  const contextItems =
    contextNavigation?.items.filter(item => contextIdentityMatches || item.label.toLocaleLowerCase('vi-VN').includes(query)) ?? []
  const visibleGroups = currentGroups
    .map(group => ({
      ...group,
      items: group.label.toLocaleLowerCase('vi-VN').includes(query)
        ? group.items
        : group.items.filter(
            item => item.label.toLocaleLowerCase('vi-VN').includes(query) || (item.to === contextParent?.to && contextItems.length > 0),
          ),
    }))
    .filter(group => group.items.length)
  const selectedContext = contextNavigation?.items.find(item => item.active)
  const pageLabel = selectedContext?.label ?? activeLabel ?? workspaceTitle

  // Build contextual header breadcrumb (never exposes raw UUIDs, technical prefixes, or query strings)
  const breadcrumbs: BreadcrumbSegment[] = (() => {
    const canLink = (to: string | undefined): string | undefined => {
      if (!to) return undefined
      try {
        const parsed = new URL(to, 'https://ocevie.invalid')
        return canRoleOpenAdminPath(roles, parsed.pathname, parsed.search, access) ? to : undefined
      } catch {
        return undefined
      }
    }

    if (contextNavigation) {
      const crumbs: BreadcrumbSegment[] = []
      if (contextParent) {
        crumbs.push({
          label: contextParent.label,
          to: canLink(contextNavigation.parentHref ?? contextParent.to),
          state: contextNavigation.parentState,
        })
      }
      crumbs.push({ label: contextNavigation.label })
      if (selectedContext && selectedContext.label !== contextNavigation.label) {
        crumbs.push({ label: selectedContext.label })
      }
      return crumbs
    }

    if (creatingCruise) {
      const cruisesItem = allNavItems.find(i => i.to === '/cruise-management/cruises')
      return cruisesItem
        ? [{ label: cruisesItem.label, to: canLink(cruisesItem.to) }, { label: 'Tạo chuyến khởi hành' }]
        : [{ label: 'Tạo chuyến khởi hành' }]
    }

    if (matchedRoute?.isWorkspaceRoot) {
      return [{ label: activeWorkspace ? STAFF_WORKSPACES[activeWorkspace].label : 'Tổng quan' }]
    }

    const searchParams = new URLSearchParams(search)
    const parentLabel = activeNavItem?.label ?? workspaceTitle
    const parentPath = activeNavItem?.to

    // Query-driven detail routes
    if ((matchedRoute?.id === 'shipManagement.shipModels' || matchedRoute?.id === 'admin.shipModels') && searchParams.get('ship')) {
      return [
        { label: parentLabel, to: canLink(parentPath) },
        { label: 'Quản lý thiết bị trên tàu' },
      ]
    }
    if (
      (matchedRoute?.id === 'hr.staffing.list' || matchedRoute?.id === 'hr.staffing.detail')
      && (searchParams.get('cruiseId') || searchParams.get('requestId') || matchedRoute.id === 'hr.staffing.detail')
    ) {
      const stateRecord = (locationState && typeof locationState === 'object' ? locationState : null) as { cruiseCode?: string } | null
      const cruiseCode = typeof stateRecord?.cruiseCode === 'string' && stateRecord.cruiseCode.trim() ? stateRecord.cruiseCode.trim() : null
      return [
        { label: parentLabel, to: canLink('/hr/staffing') },
        { label: cruiseCode ?? 'Chi tiết chuyến' },
      ]
    }
    if (
      matchedRoute?.id === 'operations.regulations.list'
      && searchParams.get('view') === 'reports'
    ) {
      return [
        { label: parentLabel, to: canLink(parentPath) },
        { label: 'Báo cáo' },
      ]
    }
    if (
      (matchedRoute?.id === 'shipManagement.staffingReviews' || matchedRoute?.id === 'operations.staffingReviews')
      && (searchParams.get('cruiseId') || searchParams.get('requestId'))
    ) {
      return [
        { label: parentLabel, to: canLink(parentPath) },
        { label: 'Chi tiết phương án' },
      ]
    }

    // Registry-driven nested routes (e.g. Chuẩn bị chuyến / Gói và giá)
    const isTopLevelItem = parentPath === normalizedPath
    if (!isTopLevelItem && parentPath && matchedRoute) {
      const crumbs: BreadcrumbSegment[] = [{ label: parentLabel, to: canLink(parentPath) }]
      const parentDef = matchedRoute.parentRouteId ? getWorkspaceRouteById(matchedRoute.parentRouteId) : undefined
      if (parentDef && !parentDef.path.includes(':') && parentDef.path !== parentPath && parentDef.breadcrumbLabel) {
        crumbs.push({ label: parentDef.breadcrumbLabel, to: canLink(parentDef.path) })
      }
      const stateRecord = (locationState && typeof locationState === 'object' ? locationState : null) as { cruiseCode?: string; entityLabel?: string } | null
      const entityLabel =
        (typeof stateRecord?.cruiseCode === 'string' && stateRecord.cruiseCode.trim())
        || (typeof stateRecord?.entityLabel === 'string' && stateRecord.entityLabel.trim())
        || null
      if (entityLabel) {
        crumbs.push({ label: entityLabel })
      }
      if (matchedRoute.breadcrumbLabel && matchedRoute.breadcrumbLabel !== parentLabel) {
        crumbs.push({ label: matchedRoute.breadcrumbLabel })
      } else if (!entityLabel) {
        crumbs.push({ label: 'Chi tiết' })
      }
      return crumbs
    }

    return [{ label: parentLabel }]
  })()

  const closeMenu = () => setMenu({ path: pathname, open: false })

  const contextContent = contextNavigation && contextItems.length > 0 && (
    <nav className={styles.contextNavigation} aria-label={contextNavigation.ariaLabel}>
      <div className={styles.contextIdentity}>
        <strong>{contextNavigation.label}</strong>
        {contextNavigation.description && <span>{contextNavigation.description}</span>}
      </div>
      {contextItems.map(item => (
        <Link
          key={item.to}
          to={item.to}
          state={item.state}
          aria-current={item.active ? 'page' : undefined}
          className={`${styles.navItem} ${styles.contextNavItem} ${item.active ? styles.active : ''}`}
          onClick={() => {
            setMenu({ path: pathname, open: false })
            requestAnimationFrame(() => document.getElementById('admin-shell-main')?.focus())
          }}
        >
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
  )

  function navigationItem(item: AdminNavigationItem) {
    const parent = Boolean(contextParent && item.to === contextParent.to)
    const active = item.to === activeTo && !parent
    return (
      <Fragment key={item.to}>
        <Link
          to={parent ? contextNavigation?.parentHref ?? item.to! : item.to!}
          state={parent ? contextNavigation?.parentState : undefined}
          aria-current={active ? 'page' : undefined}
          aria-label={desktopCollapsed ? item.label : undefined}
          title={desktopCollapsed ? item.label : undefined}
          data-tooltip={desktopCollapsed ? item.label : undefined}
          className={`${styles.navItem} ${active ? styles.active : ''} ${parent ? styles.contextParent : ''}`}
          onClick={() => {
            closeMenu()
            if (menuOpen) requestAnimationFrame(() => document.getElementById('admin-shell-main')?.focus())
          }}
        >
          <Icon name={item.icon} size={20} />
          <span className={styles.navLabel}>{item.label}</span>
        </Link>
        {parent && contextContent}
      </Fragment>
    )
  }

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

          {topbar ?? (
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
          )}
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
        id="admin-navigation"
        className={`${styles.sidebar} ${menuOpen ? styles.sidebarOpen : ''} ${contextNavigation ? styles.sidebarContextual : ''}`}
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
              onClick={closeMenu}
            >
              <Icon name="x" size={20} />
            </button>
          )}
        </div>

        <div className={styles.sidebarBody}>
          {!contextParent && contextContent}

          {!desktopCollapsed && allNavItems.length > 12 && (
            <label className={styles.navigationSearch}>
              <span>Tìm chức năng</span>
              <input
                type="search"
                value={navigationQuery}
                onChange={event => setNavigationQuery(event.target.value)}
                placeholder="Tên chức năng…"
              />
            </label>
          )}

          <nav aria-label="Điều hướng khu vực" className={styles.navigation}>
            <div className={styles.navGroup}>
              {access.status === 'loading' && !desktopCollapsed && (
                <p className={styles.unavailable}>Đang kiểm tra quyền truy cập…</p>
              )}
              {visibleGroups.map(group =>
                group.items.length === 1 || group.direct ? (
                  group.items.map(item => navigationItem(item))
                ) : (
                  <section key={group.id} className={styles.menuGroup} aria-label={group.label}>
                    {!desktopCollapsed && <h2 className={styles.groupLabel}>{group.label}</h2>}
                    <div className={styles.subMenu}>{group.items.map(item => navigationItem(item))}</div>
                  </section>
                ),
              )}
              {access.status === 'error' && !desktopCollapsed && (
                <div className={styles.unavailable}>
                  <p>Chưa tải được quyền truy cập.</p>
                  <button type="button" onClick={access.retry}>
                    Thử lại
                  </button>
                </div>
              )}
              {access.status === 'ready' && !currentGroups.length && !desktopCollapsed && (
                <p className={styles.unavailable}>Tài khoản chưa được cấp quyền truy cập chức năng.</p>
              )}
              {query && currentGroups.length > 0 && !visibleGroups.length && !desktopCollapsed && (
                <p className={styles.unavailable} role="status">
                  Không tìm thấy chức năng phù hợp.
                </p>
              )}
            </div>
          </nav>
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
        <title>{`OceVie — ${workspaceTitle}${contextNavigation ? ' / ' + contextNavigation.label : ''}${pageLabel !== workspaceTitle ? ' / ' + pageLabel : ''}`}</title>
        <main id="admin-shell-main" tabIndex={-1} className={`${styles.main} ${styles[`width_${width}`]}`}>
          <ConnectionNotice />
          {children}
        </main>
      </div>
    </div>
  )
}
