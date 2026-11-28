import { externalAppUrl } from '@/shared/lib/external-app'
import { BrandLogo, ConnectionNotice } from '@/shared/ui'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import styles from './StaffAccess.module.css'

export function AuthPageShell({ children, expired = false, editorialTitle = 'Điều hành du thuyền', editorialDescription = 'Dành cho nhân sự OceVie. Các chức năng được hiển thị theo quyền và công việc được phân công.' }: { children: ReactNode; expired?: boolean; editorialTitle?: string; editorialDescription?: string }) {
  const bookingUrl = externalAppUrl(import.meta.env.VITE_BOOKING_APP_URL)
  return <div className={styles.authPage}>
    <title>OceVie — Tài khoản</title>
    <header className={styles.topbar}><Link className={styles.brand} to="/admin" aria-label="OceVie"><BrandLogo variant="dark" /></Link><nav>{bookingUrl && <a href={bookingUrl}>Website đặt chuyến</a>}<a href="#auth-help">Trợ giúp</a></nav></header>
    <ConnectionNotice />
    <main className={styles.body}>
      <section className={styles.formZone} aria-label={expired ? 'Phiên đăng nhập hết hạn' : 'Tài khoản nhân viên'}>{children}</section>
      <aside className={styles.context} aria-label="Cổng điều hành OceVie"><h2>{editorialTitle}</h2><p>{editorialDescription}</p></aside>
    </main>
  </div>
}
