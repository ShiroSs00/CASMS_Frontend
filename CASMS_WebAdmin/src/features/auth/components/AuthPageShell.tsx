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
                {'Quản lý hoạt động kinh doanh và vận hành du\u00A0thuyền.'}
              </p>
            </div>
          </div>
        </aside>

        <main className={styles.authPanel}>
          <svg
            className={styles.contourTopRight}
            viewBox="0 0 420 260"
            fill="none"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M40 -10C110 42 195 72 285 64C345 58 390 36 435 12" stroke="currentColor" strokeWidth="1.2" />
            <path d="M75 -10C148 56 232 96 324 88C374 84 410 66 440 46" stroke="currentColor" strokeWidth="1.2" />
            <path d="M115 -10C188 72 272 122 362 114C398 110 422 98 445 84" stroke="currentColor" strokeWidth="1.2" />
            <path d="M160 -10C230 88 312 148 398 142C420 140 434 134 448 126" stroke="currentColor" strokeWidth="1.2" />
          </svg>

          <svg
            className={styles.contourBottomLeft}
            viewBox="0 0 420 240"
            fill="none"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M-20 110C48 92 122 96 196 132C264 165 328 202 396 250" stroke="currentColor" strokeWidth="1.2" />
            <path d="M-20 144C42 128 110 132 178 166C238 196 292 224 344 252" stroke="currentColor" strokeWidth="1.2" />
            <path d="M-20 178C34 166 92 170 150 198C198 221 242 238 286 254" stroke="currentColor" strokeWidth="1.2" />
            <path d="M-20 212C24 204 72 208 118 228C152 243 184 250 220 256" stroke="currentColor" strokeWidth="1.2" />
          </svg>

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
