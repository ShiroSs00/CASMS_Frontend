import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, ScrollRestoration, useLocation, useNavigate, useNavigation } from 'react-router'
import { useCleanCoreCustomerAuth } from '@/features/customer-auth/clean-core'
import { BrandLogo, Button, Modal } from '@/shared/ui'
import { CleanCorePublicFooter } from './CleanCorePublicFooter'
import styles from './PublicLayout.module.css'
import experience from '@/shared/ui/Experience.module.css'

export function CleanCoreBookingLayout() {
  const navigation = useNavigation()
  const location = useLocation()
  const navigate = useNavigate()
  const { status, session, logout } = useCleanCoreCustomerAuth()
  const [menuLocation, setMenuLocation] = useState<string | null>(null)
  const menuOpen = menuLocation === location.key
  const desktopNav = useRef<HTMLElement>(null)

  const isAuthenticated = status === 'authenticated' && session !== null
  const authNextQuery =
    location.pathname
    && location.pathname !== '/login'
    && location.pathname !== '/register'
    && location.pathname !== '/'
      ? `?next=${encodeURIComponent(`${location.pathname}${location.search}`)}`
      : ''

  useEffect(() => {
    if (!location.hash) window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [location.pathname, location.hash])

  useEffect(() => {
    const path = location.pathname
    if (path === '/profile') return
    if (path === '/') {
      document.title = 'OceVie — Khám phá và đặt chuyến du thuyền'
    } else if (path === '/cruises') {
      document.title = 'Khám phá chuyến du thuyền — OceVie'
    } else if (/^\/cruises\/[^/]+\/checkout$/i.test(path)) {
      document.title = 'Đặt chỗ & thanh toán — OceVie'
    } else if (path.startsWith('/cruises/')) {
      document.title = 'Chi tiết chuyến du thuyền — OceVie'
    } else if (path === '/my-bookings') {
      document.title = 'Đơn tôi đặt — OceVie'
    } else if (path.startsWith('/my-bookings/')) {
      document.title = 'Chi tiết đơn đặt chỗ — OceVie'
    } else if (path === '/my-trips') {
      document.title = 'Chuyến tôi tham gia — OceVie'
    } else if (path.startsWith('/my-trips/')) {
      document.title = 'Hành trình cá nhân — OceVie'
    }
  }, [location.pathname])

  useEffect(() => {
    if (!menuOpen) return
    const desktop = matchMedia('(min-width: 881px)')
    const closeMenu = () => setMenuLocation(null)
    const closeOnDesktop = () => {
      if (!desktop.matches) return
      closeMenu()
      requestAnimationFrame(() => {
        const nav = desktopNav.current
        const link = nav?.querySelector<HTMLElement>('a[aria-current="page"]') ?? nav?.querySelector('a')
        link?.focus({ preventScroll: true })
      })
    }
    desktop.addEventListener('change', closeOnDesktop)
    window.addEventListener('popstate', closeMenu)
    return () => {
      desktop.removeEventListener('change', closeOnDesktop)
      window.removeEventListener('popstate', closeMenu)
    }
  }, [menuOpen])

  function handleLogout() {
    setMenuLocation(null)
    logout()
    if (
      location.pathname.startsWith('/my-bookings')
      || location.pathname.startsWith('/my-trips')
      || location.pathname.startsWith('/profile')
      || location.pathname.endsWith('/checkout')
    ) {
      navigate('/', { replace: true })
    }
  }

  return (
    <div className={`${styles.pageShell} ${experience.booking}`}>
      <a className={styles.skipLink} href="#main-content">Chuyển đến nội dung chính</a>
      <header className={styles.header}>
        <div className={styles.brandNav}>
          <NavLink className={styles.brand} to="/" end aria-label="Trang chủ OceVie">
            <BrandLogo />
          </NavLink>
          <nav ref={desktopNav} aria-label="Điều hướng chính" className={styles.desktopNav}>
            <NavLink to="/cruises">Khám phá chuyến</NavLink>
            {isAuthenticated && (
              <>
                <NavLink to="/my-bookings">Đơn tôi đặt</NavLink>
                <NavLink to="/my-trips">Chuyến tôi tham gia</NavLink>
                <NavLink to="/profile">Hồ sơ</NavLink>
              </>
            )}
          </nav>
        </div>

        <div className={styles.accountNav}>
          {isAuthenticated && session.identity.username && (
            <span className={styles.headerUser} title={session.identity.username}>
              {session.identity.username}
            </span>
          )}
          {status === 'restoring' ? (
            <span className={styles.headerUser} role="status" aria-live="polite">
              Đang kiểm tra phiên…
            </span>
          ) : isAuthenticated ? (
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              className={styles.headerLogout}
              aria-label={`Đăng xuất tài khoản ${session.identity.username}`}
              onClick={handleLogout}
            >
              Đăng xuất
            </Button>
          ) : (
            <>
              <NavLink to={`/login${authNextQuery}`} className={styles.loginLink}>
                Đăng nhập
              </NavLink>
              <NavLink to={`/register${authNextQuery}`} className={styles.registerLink}>
                Đăng ký
              </NavLink>
            </>
          )}
          <Button
            tone="secondary"
            autoWidth
            className={styles.menuTrigger}
            aria-label="Mở menu điều hướng"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            onClick={event => {
              event.currentTarget.focus({ preventScroll: true })
              setMenuLocation(location.key)
            }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
              <path d="M3 6h18M3 12h18M3 18h18" />
            </svg>
          </Button>
        </div>
        <div className={styles.navigationStatus} role="status">
          {navigation.state !== 'idle' && <span>Đang chuyển trang…</span>}
        </div>
      </header>

      {menuOpen && (
        <Modal title="Điều hướng OceVie" variant="drawer" protectChanges={false} onClose={() => setMenuLocation(null)}>
          <nav className={styles.drawerNav} aria-label="Điều hướng di động">
            <NavLink to="/" end onClick={() => setMenuLocation(null)}>Trang chủ</NavLink>
            <NavLink to="/cruises" onClick={() => setMenuLocation(null)}>Khám phá chuyến</NavLink>
            {isAuthenticated ? (
              <>
                <NavLink to="/my-bookings" onClick={() => setMenuLocation(null)}>Đơn tôi đặt</NavLink>
                <NavLink to="/my-trips" onClick={() => setMenuLocation(null)}>Chuyến tôi tham gia</NavLink>
                <NavLink to="/profile" onClick={() => setMenuLocation(null)}>Hồ sơ cá nhân</NavLink>
                <Button tone="secondary" autoWidth onClick={handleLogout}>
                  Đăng xuất ({session.identity.username})
                </Button>
              </>
            ) : (
              <>
                <NavLink to={`/login${authNextQuery}`} onClick={() => setMenuLocation(null)}>
                  Đăng nhập
                </NavLink>
                <NavLink to={`/register${authNextQuery}`} onClick={() => setMenuLocation(null)}>
                  Đăng ký tài khoản
                </NavLink>
              </>
            )}
          </nav>
        </Modal>
      )}

      <main id="main-content" tabIndex={-1}>
        <Outlet />
      </main>
      <CleanCorePublicFooter isAuthenticated={isAuthenticated} />
      <ScrollRestoration />
    </div>
  )
}
