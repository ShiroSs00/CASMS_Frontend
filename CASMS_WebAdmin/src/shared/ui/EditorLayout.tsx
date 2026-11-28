import type { ReactNode } from 'react'
import styles from './EditorLayout.module.css'

export function EditorLayout({ children, width = 'form' }: {
  children: ReactNode; width?: 'form' | 'wide'
}) {
  return <div className={`${styles.layout} ${width === 'form' ? styles.form : ''}`}>
    <div className={styles.content}>{children}</div>
  </div>
}
