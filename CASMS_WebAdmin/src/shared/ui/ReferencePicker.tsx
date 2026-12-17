import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Badge, Button, Empty, Loading, Notice } from './AdminUI'

export type ReferencePickerOption = {
  id: string
  name: string
  code?: string
  meta?: string
  badgeLabel?: string
  badgeTone?: 'neutral' | 'success' | 'warning' | 'error'
  disabled?: boolean
  disabledReason?: string
}

export function ReferencePicker({
  label,
  searchPlaceholder = 'Tìm theo tên hoặc mã…',
  changeLabel = 'Đổi lựa chọn',
  options,
  value,
  onChange,
  loading = false,
  error = null,
  emptyMessage = 'Không có dữ liệu phù hợp để chọn.',
  clearable = true,
  disabled = false,
}: {
  label: string
  searchPlaceholder?: string
  changeLabel?: string
  options: readonly ReferencePickerOption[]
  value: string
  onChange: (nextId: string) => void
  loading?: boolean
  error?: string | null
  emptyMessage?: string
  clearable?: boolean
  disabled?: boolean
}) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [query, setQuery] = useState('')
  const [focusedIdx, setFocusedIdx] = useState(0)
  const [isSearching, setIsSearching] = useState(false)

  const selectedOption = useMemo(
    () => options.find(opt => opt.id === value) ?? null,
    [options, value],
  )
  const showSearchList = !selectedOption || isSearching

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(
      opt =>
        opt.name.toLowerCase().includes(q)
        || (opt.code && opt.code.toLowerCase().includes(q))
        || (opt.meta && opt.meta.toLowerCase().includes(q)),
    )
  }, [options, query])

  function selectItem(id: string) {
    onChange(id)
    setQuery('')
    setIsSearching(false)
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape' && selectedOption && isSearching) {
      e.preventDefault()
      setIsSearching(false)
      setQuery('')
      return
    }
    if (filtered.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setFocusedIdx(prev => (prev + 1) % filtered.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setFocusedIdx(prev => (prev - 1 + filtered.length) % filtered.length)
    } else if (e.key === 'Enter') {
      const target = filtered[Math.min(focusedIdx, filtered.length - 1)]
      if (target && !target.disabled) {
        e.preventDefault()
        selectItem(target.id)
      }
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <label htmlFor={inputId} style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--navy, #0b2a4a)' }}>
          {label}
        </label>
        {selectedOption && !disabled && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <Button
              type="button"
              tone="secondary"
              size="compact"
              autoWidth
              onClick={() => {
                setIsSearching(prev => !prev)
                setFocusedIdx(0)
                setTimeout(() => inputRef.current?.focus(), 0)
              }}
            >
              {isSearching ? 'Thu gọn danh sách' : changeLabel}
            </Button>
            {clearable && (
              <Button
                type="button"
                tone="text"
                size="compact"
                autoWidth
                onClick={() => {
                  onChange('')
                  setQuery('')
                  setIsSearching(true)
                }}
              >
                Bỏ chọn
              </Button>
            )}
          </div>
        )}
      </div>

      {selectedOption && !isSearching && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            padding: '8px 10px',
            borderRadius: 6,
            border: '1px solid var(--teal, #0e6b7a)',
            background: '#f2f9fa',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <strong style={{ fontSize: '0.875rem', color: 'var(--navy, #0b2a4a)' }}>
              {selectedOption.name}
              {selectedOption.code ? ` (${selectedOption.code})` : ''}
            </strong>
            {selectedOption.meta && (
              <span style={{ fontSize: '0.78rem', color: 'var(--muted, #506777)' }}>{selectedOption.meta}</span>
            )}
          </div>
          {selectedOption.badgeLabel && (
            <Badge label={selectedOption.badgeLabel} tone={selectedOption.badgeTone ?? 'neutral'} />
          )}
        </div>
      )}

      {showSearchList && (
        <>
          <input
            ref={inputRef}
            id={inputId}
            type="search"
            value={query}
            disabled={disabled}
            placeholder={searchPlaceholder}
            onChange={e => {
              setQuery(e.target.value)
              setFocusedIdx(0)
            }}
            onKeyDown={handleKeyDown}
            aria-label={label}
          />

          {error && <Notice tone="error" title="Không tải được danh sách lựa chọn">{error}</Notice>}

          {loading ? (
            <Loading label="Đang tải danh sách lựa chọn…" />
          ) : filtered.length === 0 ? (
            <Empty title={emptyMessage} />
          ) : (
            <div
              role="listbox"
              aria-label={label}
              style={{
                maxHeight: 220,
                overflowY: 'auto',
                border: '1px solid var(--border, #d5e0e4)',
                borderRadius: 6,
                background: '#ffffff',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              {filtered.map((opt, idx) => {
                const isSelected = opt.id === value
                const isFocused = idx === focusedIdx
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={disabled || opt.disabled}
                    onClick={() => {
                      if (!opt.disabled) selectItem(opt.id)
                    }}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: 10,
                      padding: '8px 10px',
                      border: 'none',
                      borderBottom: idx < filtered.length - 1 ? '1px solid #eef3f5' : 'none',
                      background: isSelected ? '#e8f5f7' : isFocused ? '#f7fafb' : '#ffffff',
                      cursor: opt.disabled || disabled ? 'not-allowed' : 'pointer',
                      opacity: opt.disabled ? 0.6 : 1,
                      textAlign: 'left',
                      fontFamily: 'inherit',
                    }}
                  >
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <span style={{ fontSize: '0.875rem', fontWeight: isSelected ? 700 : 600, color: 'var(--navy, #0b2a4a)' }}>
                        {opt.name}
                        {opt.code ? ` (${opt.code})` : ''}
                      </span>
                      {opt.meta && (
                        <span style={{ fontSize: '0.78rem', color: 'var(--muted, #506777)' }}>{opt.meta}</span>
                      )}
                      {opt.disabled && opt.disabledReason && (
                        <span style={{ fontSize: '0.75rem', color: '#9a3412' }}>{opt.disabledReason}</span>
                      )}
                    </span>
                    {opt.badgeLabel && (
                      <Badge label={opt.badgeLabel} tone={opt.badgeTone ?? 'neutral'} />
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
