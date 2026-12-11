import { Button, Loading, Notice } from '@/shared/ui'
import { useId, useState } from 'react'
import { useSources } from '../hooks'
import styles from '../Planning.module.css'

export function CatalogChoices({
  catalog,
  values,
  onChange,
  disabled = false,
}: {
  catalog: ReturnType<typeof useSources>
  values: string[]
  onChange: (values: string[]) => void
  disabled?: boolean
}) {
  const [search, setSearch] = useState('')
  const searchId = useId()
  if (catalog.loading) return <Loading label="Đang tải danh mục…" />
  if (catalog.error) return <Notice title="Chưa tải được danh mục" tone="error">{catalog.error}<Button type="button" tone="secondary" onClick={catalog.retry}>Thử lại</Button></Notice>
  const known = new Set(catalog.data.map(item => item.id))
  const options = [...catalog.data, ...values.filter(value => !known.has(value)).map(id => ({ id, label: `${id} · Đã lưu` }))]
  const optionMap = new Map(options.map(item => [item.id, item.label]))
  const searchable = options.length > 8
  const matches = searchable
    ? options.filter(option => `${option.label} ${option.id}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))
    : options
  const toggle = (id: string) => {
    if (disabled) return
    onChange(values.includes(id) ? values.filter(item => item !== id) : [...values, id])
  }

  if (!searchable) {
    return (
      <div className={styles.catalogChoices}>
        <div className={styles.regionPillGrid}>
          {options.map(option => {
            const selected = values.includes(option.id)
            return (
              <label key={option.id} className={styles.regionPill} data-selected={selected}>
                <input
                  type="checkbox"
                  checked={selected}
                  disabled={disabled}
                  onChange={() => toggle(option.id)}
                />
                <span>{option.label}</span>
              </label>
            )
          })}
        </div>
        {!options.length && <span className={styles.muted}>Danh mục hiện chưa có lựa chọn.</span>}
      </div>
    )
  }

  return (
    <div className={styles.catalogChoices}>
      {values.length > 0 && (
        <div className={styles.selectedChips} aria-label="Các mục đã chọn">
          {values.map(id => (
            <span key={id} className={styles.selectedChip}>
              <span>{optionMap.get(id) ?? id}</span>
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Bỏ chọn ${optionMap.get(id) ?? id}`}
                  onClick={() => toggle(id)}
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      <label htmlFor={searchId} className={styles.muted}>Tìm quốc gia · Đã chọn {values.length}</label>
      <input
        id={searchId}
        type="search"
        value={search}
        disabled={disabled}
        placeholder="Tên hoặc mã quốc gia…"
        onChange={event => setSearch(event.target.value)}
      />
      <div className={styles.checks}>
        {matches.map(option => (
          <label key={option.id}>
            <input
              type="checkbox"
              checked={values.includes(option.id)}
              disabled={disabled}
              onChange={() => toggle(option.id)}
            />
            {option.label}
          </label>
        ))}
      </div>
      {search && !matches.length && <p role="status" className={styles.muted}>Không tìm thấy quốc gia phù hợp.</p>}
      {!options.length && <span className={styles.muted}>Danh mục hiện chưa có lựa chọn.</span>}
    </div>
  )
}
