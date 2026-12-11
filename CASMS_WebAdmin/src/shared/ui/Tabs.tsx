import { useEffect, useRef, type ReactNode } from 'react'
import styles from './Tabs.module.css'

type Tab<Key extends string> = { key: Key; label: ReactNode; disabled?: boolean }

/** Manual activation avoids route changes and requests while users explore with arrows. */
export function Tabs<Key extends string>({ id, label, value, items, onChange, activation = 'manual' }: {
  id: string
  label: string
  value: Key
  items: readonly Tab<Key>[]
  onChange: (key: Key) => void
  activation?: 'manual' | 'automatic'
}) {
  const list = useRef<HTMLDivElement>(null)
  const enabled = items.filter(item => !item.disabled)
  useEffect(() => {
    const container = list.current
    const selected = container?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!container || !selected) return
    // Scroll this navigation strip only; never move the document or its sticky shell.
    const left = selected.offsetLeft - container.offsetLeft
    if (left < container.scrollLeft) container.scrollLeft = left
    else if (left + selected.offsetWidth > container.scrollLeft + container.clientWidth) container.scrollLeft = left + selected.offsetWidth - container.clientWidth
  }, [value])
  return <div ref={list} className={styles.tabs} role="tablist" aria-label={label}>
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
        if (activation === 'automatic') onChange(target)
        document.getElementById(`${id}-tab-${target}`)?.focus()
      }}>{item.label}</button>)}
  </div>
}
