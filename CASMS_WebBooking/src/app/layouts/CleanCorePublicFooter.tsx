import { Link } from 'react-router'
import { BrandLogo } from '@/shared/ui'
import styles from './PublicFooter.module.css'

/**
 * Restored OceVie 4-column responsive footer for Clean Core WebBooking (R2-02).
 * Uses canonical PublicFooter.module.css layout (4 cols desktop, 2 cols tablet, 1 col mobile)
 * with strictly valid Clean Core routes and zero legacy/dead links.
 */
export function CleanCorePublicFooter({ isAuthenticated }: { isAuthenticated: boolean }) {
  return (
    <footer className={styles.footer} id="help">
      <div className={styles.footerInner}>
        <div className={styles.footerAbout}>
          <Link to="/" className={styles.brand} aria-label="OceVie">
            <BrandLogo variant="dark" tagline />
          </Link>
          <p>
            Khám phá lịch trình công bố, so sánh quyền lợi gói dịch vụ và chuẩn bị cho chuyến du thuyền OceVie của bạn.
          </p>
        </div>

        <nav aria-label="Khám phá">
          <span>KHÁM PHÁ</span>
          <Link to="/">Trang chủ</Link>
          <Link to="/cruises">Chuyến du thuyền</Link>
        </nav>

        <nav aria-label="Đặt chỗ">
          <span>ĐẶT CHỖ</span>
          {isAuthenticated ? (
            <>
              <Link to="/my-bookings">Đơn tôi đặt</Link>
              <Link to="/my-trips">Chuyến tôi tham gia</Link>
              <Link to="/profile">Hồ sơ cá nhân</Link>
            </>
          ) : (
            <>
              <Link to="/login">Đăng nhập</Link>
              <Link to="/register">Đăng ký tài khoản</Link>
              <Link to="/activate">Kích hoạt tài khoản</Link>
            </>
          )}
        </nav>

        <nav aria-label="Hỗ trợ">
          <span>HỖ TRỢ</span>
          {isAuthenticated ? (
            <Link to="/profile">Hồ sơ &amp; đổi mật khẩu</Link>
          ) : (
            <>
              <Link to="/forgot-password">Khôi phục mật khẩu</Link>
              <Link to="/reset-password">Đặt lại mật khẩu</Link>
            </>
          )}
        </nav>

        <small>
          OceVie · 2026 ·{' '}
          <a href="/images/ports/credits.html" target="_blank" rel="noopener noreferrer">
            Nguồn ảnh &amp; giấy phép
          </a>
        </small>
      </div>
    </footer>
  )
}
