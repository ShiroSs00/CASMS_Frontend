import { BrandLogo, ConnectionNotice } from '@/shared/ui'
import type { ReactNode } from 'react'
import styles from './StaffAccess.module.css'

export function AuthPageShell({ children, expired = false }: { children: ReactNode; expired?: boolean }) {
  return (
    <div className={styles.authPage}>
      <title>OceVie — Đăng nhập quản trị</title>
      <ConnectionNotice />
      <div className={styles.splitLayout}>
        <aside className={styles.brandPanel} aria-label="Nhận diện thương hiệu OceVie">
          <img
            src="/images/auth/login-cruise-hero.webp"
            alt=""
            aria-hidden="true"
            className={styles.brandBackdrop}
          />
          <div className={styles.brandScrim} aria-hidden="true" />

          <div className={styles.brandInner}>
            <div className={styles.brandLogoWrap}>
              <BrandLogo variant="dark" />
            </div>

            <div className={styles.brandCopy}>
              <h2 className={styles.brandHeading}>
                {'Hệ thống quản\u00A0trị du\u00A0thuyền'}
              </h2>
              <p className={styles.brandSubtext}>
                Quản lý hoạt động kinh doanh và vận hành du thuyền.
              </p>
            </div>
          </div>
        </aside>

        <main className={styles.authPanel}>
          <section
            className={styles.formZone}
            aria-label={expired ? 'Phiên đăng nhập hết hạn' : 'Đăng nhập tài khoản nhân viên'}
          >
            <div className={styles.mobileBrand}>
              <BrandLogo variant="light" />
            </div>
            {children}
          </section>
        </main>
      </div>
    </div>
  )
}
