import { useId, useState, type ReactNode } from 'react'
import { dossierGroups, type DossierGroup } from '../hooks/useCrmDossierNavigation'
import { Button } from '@/shared/ui'
import styles from './CrmCruiseWorkspace.module.css'

export function CrmDossierNavigation({
  current,
  onChange,
}: {
  current: DossierGroup
  onChange: (key: DossierGroup) => void
}) {
  const selectId = useId()
  return (
    <div className={styles.dossierNavWrap}>
      <div className={styles.dossierNavMobile}>
        <label htmlFor={selectId} className={styles.dossierNavLabel}>Mục hồ sơ xét duyệt</label>
        <select
          id={selectId}
          aria-label="Chọn phần hồ sơ xét duyệt"
          value={current}
          onChange={event => onChange(event.target.value as DossierGroup)}
          className={styles.dossierNavSelect}
        >
          {dossierGroups.map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
      </div>
      <nav className={styles.dossierNavigation} aria-label="Các phần hồ sơ xét duyệt">
        {dossierGroups.map(([key, label]) => (
          <Button
            key={key}
            tone="text"
            size="compact"
            className={styles.dossierNavItem}
            aria-current={current === key ? 'page' : undefined}
            aria-controls={`crm-dossier-${key}`}
            onClick={() => onChange(key)}
          >
            {label}
          </Button>
        ))}
      </nav>
    </div>
  )
}

export function CrmDossierSection({
  name,
  current,
  enabled,
  children,
}: {
  name: DossierGroup
  current: DossierGroup
  enabled: boolean
  children: ReactNode
}) {
  const active = !enabled || name === current
  const [visited, setVisited] = useState(active)
  if (active && !visited) setVisited(true)
  if (!visited) return null
  if (!enabled) return <>{children}</>
  return (
    <section id={`crm-dossier-${name}`} hidden={!active} className={styles.dossierSection}>
      {children}
    </section>
  )
}
