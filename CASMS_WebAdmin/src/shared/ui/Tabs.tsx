import type { ReactNode } from 'react'
import styles from './Tabs.module.css'

type Tab<Key extends string> = { key: Key; label: ReactNode; disabled?: boolean }

/** Automatic activation; panels use `${id}-panel-${key}` and their matching tab label. */
export function Tabs<Key extends string>({ id, label, value, items, onChange }: {
  id: string
  label: string
  value: Key
  items: readonly Tab<Key>[]
  onChange: (key: Key) => void
}) {
  const enabled = items.filter(item => !item.disabled)
  return <div className={styles.tabs} role="tablist" aria-label={label}>
    {items.map(item => <button key={item.key} type="button" role="tab" id={`${id}-tab-${item.key}`}
      aria-controls={`${id}-panel-${item.key}`} aria-selected={value === item.key}
      disabled={item.disabled} tabIndex={value === item.key || !enabled.some(tab => tab.key === value) && item === enabled[0] ? 0 : -1}
      onClick={() => onChange(item.key)} onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || !enabled.length) return
        event.preventDefault()
        const index = enabled.findIndex(tab => tab.key === item.key)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? enabled.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + enabled.length) % enabled.length
        const target = enabled[next].key
        onChange(target)
        document.getElementById(`${id}-tab-${target}`)?.focus()
      }}>{item.label}</button>)}
  </div>
}
