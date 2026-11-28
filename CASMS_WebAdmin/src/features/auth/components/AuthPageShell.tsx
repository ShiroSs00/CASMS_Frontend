import { BrandLogo, ConnectionNotice } from '@/shared/ui'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import styles from './StaffAccess.module.css'

export function AuthPageShell({ children, expired = false }: { children: ReactNode; expired?: boolean }) {
  return <div className={styles.authPage}>
    <title>OceVie — Tài khoản</title>
    <ConnectionNotice />
    <main className={styles.body}>
      <section className={styles.formZone} aria-label={expired ? 'Phiên đăng nhập hết hạn' : 'Tài khoản nhân viên'}><Link className={styles.brand} to="/admin" aria-label="OceVie"><BrandLogo variant="light" /></Link>{children}</section>
    </main>
  </div>
}
