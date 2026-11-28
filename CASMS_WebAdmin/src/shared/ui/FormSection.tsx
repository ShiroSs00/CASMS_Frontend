import { useId, type ReactNode } from 'react'
import styles from './FormSection.module.css'

export function FormSection({ title, description, columns = 2, children }: { title?: string; description?: string; columns?: 1 | 2 | 3; children: ReactNode }) {
  const titleId = useId()
  return <section className={styles.section} aria-labelledby={title ? titleId : undefined}>
    {(title || description) && <header>{title && <h3 id={titleId}>{title}</h3>}{description && <p>{description}</p>}</header>}
    <div className={`${styles.fields} ${columns === 1 ? styles.cols1 : columns === 3 ? styles.cols3 : ''}`.trim()}>{children}</div>
  </section>
}
