import { Icon } from './Icon'
import { Children, Fragment, cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FieldContext, type FieldAccessibilityContext } from './field-context'
import { Link } from 'react-router'
import { PermissionLink } from './PermissionLink'
import { AdminShell } from './admin-shell'
import styles from './AdminUI.module.css'
export { Modal } from './Overlay'

export function AdminFrame({ children, className = '', topbar }: { children: ReactNode; className?: string; topbar?: ReactNode }) {
  return <AdminShell className={className} topbar={topbar}>{children}</AdminShell>
}

export function Button({ tone = 'primary', size = 'regular', autoWidth = false, fullWidth = false, className = '', type = 'button', busy = false, disabled, children, ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & {
    tone?: 'primary' | 'secondary' | 'danger' | 'text'
    busy?: boolean
    size?: 'regular' | 'compact'
    autoWidth?: boolean
    fullWidth?: boolean
  }) {
  const sizeClass = size === 'compact' ? styles.compact : ''
  const widthClass = fullWidth ? styles.fullWidth : autoWidth ? styles.autoWidth : ''
  return <button type={type} className={`${styles.button} ${styles[tone]} ${sizeClass} ${widthClass} ${className}`.trim()} {...props} disabled={disabled || busy} aria-busy={busy || props['aria-busy']}>
    {busy && <span className={styles.btnSpinner} aria-hidden="true" />}
    {children}
  </button>
}
export function ButtonLink({ to, children, tone = 'primary', size = 'regular', autoWidth = false, fullWidth = false, className = '', 'aria-label': ariaLabel }: {
  to: string
  'aria-label'?: string
  children: ReactNode
  tone?: 'primary' | 'secondary' | 'danger' | 'text'
  size?: 'regular' | 'compact'
  autoWidth?: boolean
  fullWidth?: boolean
  className?: string
}) {
  const sizeClass = size === 'compact' ? styles.compact : ''
  const widthClass = fullWidth ? styles.fullWidth : autoWidth ? styles.autoWidth : ''
  return <PermissionLink hideWhenDenied to={to} aria-label={ariaLabel} className={`${styles.button} ${styles[tone]} ${styles.buttonLink} ${sizeClass} ${widthClass} ${className}`.trim()}>{children}</PermissionLink>
}
export function PageHeader({ title, description, meta, breadcrumbItems = [], actions, variant = 'default' }:
  {
    title: string
    description?: string
    meta?: ReactNode
    breadcrumbItems?: ReadonlyArray<{ label: string; to: string }>
    actions?: ReactNode
    variant?: 'default' | 'detail'
  }) {
  const ancestors = breadcrumbItems.filter(item => item.label.toLocaleLowerCase('vi-VN') !== title.toLocaleLowerCase('vi-VN'))
  const isDetail = variant === 'detail'
  return <header className={styles.header}>
    {ancestors.length > 0 && <nav className={styles.breadcrumb} aria-label="Đường dẫn trang"><ol>{ancestors.map((item, index) => {
      return <li key={`${item.label}-${index}`}><Link to={item.to}>{item.label}</Link></li>
    })}</ol></nav>}
    <div className={`${styles.headerBody} ${isDetail ? styles.headerBodyDetail : ''}`.trim()}>
      <div className={styles.headerCopy}>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
        {meta && <div className={styles.headerMeta}>{meta}</div>}
      </div>
      {actions && <div className={`${styles.actions} ${isDetail ? styles.actionsDetail : ''}`.trim()}>{actions}</div>}
    </div>
  </header>
}
export function Panel({ title, subtitle, actions, children, className = '', id }: { title?: string; subtitle?: string; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  const titleId = useId()
  return <section id={id} className={`${styles.panel} ${className}`.trim()} aria-labelledby={title ? titleId : undefined}>
    {(title || subtitle || actions) && (
      <div className={`${styles.panelHeading} ${actions ? styles.panelHeadingRow : ''}`.trim()}>
        <div className={styles.panelHeadingCopy}>
          {title && <h2 id={titleId}>{title}</h2>}
          {subtitle && <p className={styles.muted}>{subtitle}</p>}
        </div>
        {actions && <div className={styles.panelHeadingActions}>{actions}</div>}
      </div>
    )}
    {children}
  </section>
}

export type OverflowMenuItem = {
  id: string
  label: string
  onSelect: () => void
  disabled?: boolean
  danger?: boolean
  dividerBefore?: boolean
}

export function ActionOverflowMenu({
  items,
  label = 'Thao tác khác',
  disabled = false,
  busy = false,
  align = 'end',
}: {
  items: readonly OverflowMenuItem[]
  label?: string
  disabled?: boolean
  busy?: boolean
  align?: 'end' | 'start'
}) {
  const [open, setOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null)
  const [portalTarget, setPortalTarget] = useState<Element | null>(null)
  const menuId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const margin = 8
    const gap = 4

    // Close if trigger scrolled completely outside the viewport
    if (rect.bottom < 0 || rect.top > viewportH || rect.right < 0 || rect.left > viewportW) {
      setOpen(false)
      return
    }

    const menuEl = menuRef.current
    const menuWidth = menuEl?.offsetWidth || 220
    const menuHeight = menuEl?.offsetHeight || Math.min(items.length * 40 + 16, viewportH - margin * 2)

    const spaceBelow = viewportH - rect.bottom - margin
    const spaceAbove = rect.top - margin
    let top: number
    if (spaceBelow >= menuHeight + gap || spaceBelow >= spaceAbove) {
      top = Math.min(rect.bottom + gap, viewportH - menuHeight - margin)
    } else {
      top = Math.max(margin, rect.top - gap - menuHeight)
    }
    top = Math.max(margin, top)

    let left = align === 'start' ? rect.left : rect.right - menuWidth
    left = Math.max(margin, Math.min(left, viewportW - menuWidth - margin))

    setMenuPos({ top, left })
  }, [align, items.length])

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (
        wrapRef.current && !wrapRef.current.contains(target)
        && (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onReposition = () => updatePosition()
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onReposition, true)
    window.addEventListener('resize', onReposition)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onReposition, true)
      window.removeEventListener('resize', onReposition)
    }
  }, [open, updatePosition])

  if (items.length === 0) return null

  const focusEnabled = (startIndex: number, step: 1 | -1) => {
    const total = items.length
    for (let offset = 0; offset < total; offset += 1) {
      const idx = (startIndex + offset * step + total) % total
      if (!items[idx]?.disabled) {
        itemRefs.current[idx]?.focus()
        return
      }
    }
  }

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const activeIndex = itemRefs.current.findIndex(el => el === document.activeElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusEnabled(activeIndex < 0 ? 0 : activeIndex + 1, 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusEnabled(activeIndex < 0 ? items.length - 1 : activeIndex - 1, -1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusEnabled(0, 1)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusEnabled(items.length - 1, -1)
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  const menuContent = open ? (
    <div
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-label={label}
      className={`${styles.overflowMenu} ${styles.overflowMenuPortal}`.trim()}
      style={
        menuPos
          ? { top: `${menuPos.top}px`, left: `${menuPos.left}px` }
          : { top: '-9999px', left: '-9999px', visibility: 'hidden' }
      }
      onKeyDown={handleMenuKeyDown}
    >
      {items.map((item, idx) => {
        const showDivider = Boolean(item.dividerBefore) || (Boolean(item.danger) && idx > 0 && !items[idx - 1]?.danger)
        return (
          <Fragment key={item.id}>
            {showDivider && <hr role="separator" className={styles.overflowDivider} />}
            <button
              ref={el => { itemRefs.current[idx] = el }}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className={`${styles.overflowItem} ${item.danger ? styles.overflowItemDanger : ''}`.trim()}
              onClick={() => {
                setOpen(false)
                triggerRef.current?.focus()
                item.onSelect()
              }}
            >
              {item.label}
            </button>
          </Fragment>
        )
      })}
    </div>
  ) : null

  return (
    <div ref={wrapRef} className={styles.overflowWrap}>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.button} ${styles.secondary} ${styles.compact} ${styles.autoWidth}`.trim()}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        disabled={disabled || busy}
        aria-busy={busy || undefined}
        onClick={() => {
          const next = !open
          if (next) {
            setPortalTarget(wrapRef.current?.closest('dialog') ?? (typeof document !== 'undefined' ? document.body : null))
          } else {
            setMenuPos(null)
            setPortalTarget(null)
          }
          setOpen(next)
          if (next) {
            requestAnimationFrame(() => focusEnabled(0, 1))
          }
        }}
      >
        {busy ? <span className={styles.btnSpinner} aria-hidden="true" /> : <span aria-hidden="true">⋯</span>}
      </button>
      {menuContent && (typeof document !== 'undefined' ? createPortal(menuContent, portalTarget ?? document.body) : menuContent)}
    </div>
  )
}
export function Notice({ title, children, tone = 'neutral', role }:
  { title: string; children: ReactNode; tone?: 'info' | 'success' | 'warning' | 'error' | 'neutral'; role?: 'alert' | 'status' }) {
  return <div className={`${styles.notice} ${styles[`notice_${tone}`]}`} role={role ?? (tone === 'error' ? 'alert' : 'status')}>
    <span className={styles.noticeIcon} aria-hidden="true"><Icon name={tone==='warning'?'triangleAlert':tone==='success'?'circleCheck':tone==='error'?'circleAlert':'info'} size={22}/></span>
    <div className={styles.noticeContent}><strong>{title}</strong><div>{children}</div></div>
  </div>
}
function connectFieldControls(nodes: ReactNode, htmlFor: string, label: string, hint: string | undefined, error: string | undefined, state: { bound: boolean; controlId?: string }): ReactNode {
  return Children.map(nodes, child => {
    if (!isValidElement<{ id?: string; children?: ReactNode; 'aria-describedby'?: string; 'aria-errormessage'?: string; 'aria-invalid'?: boolean | 'true' | 'false'; 'aria-required'?: boolean; required?: boolean }>(child)) return child
    if (child.type === Fragment || (typeof child.type === 'string' && !['input', 'select', 'textarea'].includes(child.type) && child.props.children !== undefined)) {
      return cloneElement(child, undefined, connectFieldControls(child.props.children, htmlFor, label, hint, error, state))
    }
    if (typeof child.type !== 'string' || !['input', 'select', 'textarea'].includes(child.type)) return child
    const describedBy = new Set((child.props['aria-describedby'] ?? '').split(/\s+/).filter(Boolean))
    if (hint) describedBy.add(`${htmlFor}-hint`)
    else describedBy.delete(`${htmlFor}-hint`)
    if (error) describedBy.add(`${htmlFor}-error`)
    else describedBy.delete(`${htmlFor}-error`)
    const assignId = !state.bound ? (child.props.id ?? htmlFor) : child.props.id
    if (!state.bound) state.controlId = assignId
    state.bound = true
    return cloneElement(child, {
      id: assignId,
      'aria-invalid': error ? true : child.props['aria-invalid'],
      'aria-errormessage': error ? `${htmlFor}-error` : undefined,
      'aria-describedby': [...describedBy].join(' ') || undefined,
      'aria-required': child.props['aria-required'] ?? (child.props.required || label.trim().endsWith('*') || undefined),
    })
  })
}
export function Field({ htmlFor, label, error, hint, children }:
  { htmlFor: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  const binding = { bound: false, controlId: htmlFor }
  const controls = connectFieldControls(children, htmlFor, label, hint, error, binding)
  const labelId = `${htmlFor}-label`
  const hintId = hint ? `${htmlFor}-hint` : undefined
  const errorId = error ? `${htmlFor}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  const contextValue: FieldAccessibilityContext = {
    htmlFor,
    labelId,
    hintId,
    errorId,
    describedBy,
    invalid: Boolean(error),
    required: label.trim().endsWith('*'),
  }
  return <div className={styles.field} data-invalid={Boolean(error)}>
    <label id={labelId} htmlFor={binding.controlId}>{label}</label>
    <FieldContext.Provider value={contextValue}>{controls}</FieldContext.Provider>
    {(hint || error) && <div className={styles.fieldMessages}>
      {hint && <span id={hintId} className={styles.muted}>{hint}</span>}
      {error && <span id={errorId} className={styles.error}>{error}</span>}
    </div>}
  </div>
}
export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'success' | 'warning' | 'info' | 'error' }) {
  return <span className={`${styles.badge} ${styles[`badge_${tone}`]}`}>{label}</span>
}
export function FormErrorSummary({ errors }: { errors: Record<string, string | undefined> }) {
  const issues = Object.values(errors).filter((message): message is string => Boolean(message))
  const messages = [...new Set(issues)]
  if (issues.length === 0) return null
  return <section className={styles.errorSummary} role="alert" tabIndex={-1} aria-label="Thông tin cần kiểm tra">
    <strong>Kiểm tra {issues.length} thông tin trước khi lưu</strong>
    <ul>{messages.map(message => <li key={message}>{message}</li>)}</ul>
    <Button tone="text" onClick={event => event.currentTarget.closest('form')?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()}>Đến trường cần kiểm tra</Button>
  </section>
}
export function DataTable({
  headers,
  children,
  label,
  numericColumns = [],
  stickyLastColumn = false,
  compact = false,
}: {
  headers: string[]
  children: ReactNode
  label: string
  numericColumns?: readonly number[]
  stickyLastColumn?: boolean
  compact?: boolean
}) {
  return <div className={styles.tableScroll} tabIndex={0} role="region" aria-label={label}>
    <table className={`${styles.table} ${stickyLastColumn ? styles.tableStickyLast : ''} ${compact ? styles.tableCompact : ''}`.trim()}><caption className={styles.srOnly}>{label}</caption><thead><tr>{headers.map((header, index) => <th scope="col" data-numeric={numericColumns.includes(index) || undefined} key={`${header}-${index}`}>{header || <span className={styles.srOnly}>Thao tác</span>}</th>)}</tr></thead><tbody>{children}</tbody></table>
  </div>
}
export function DateRangeCell({
  from,
  to,
  fromPrefix,
  toPrefix = '→ ',
}: {
  from: string
  to?: string | null
  fromPrefix?: string
  toPrefix?: string
}) {
  return (
    <span className={styles.dateRangeCell}>
      <span className={styles.dateRangeLine}>{fromPrefix ? `${fromPrefix}${from}` : from}</span>
      {to && <span className={styles.dateRangeSubline}>{toPrefix}{to}</span>}
    </span>
  )
}
export function EntityIdentity({
  name,
  code,
  meta,
  emptyLabel = '—',
}: {
  name?: ReactNode
  code?: string | null
  meta?: string | null
  emptyLabel?: string
}) {
  const normalizedName = typeof name === 'string' ? name.trim() : name
  const hasName = typeof normalizedName === 'string' ? normalizedName.length > 0 : normalizedName !== null && normalizedName !== undefined && normalizedName !== false
  const normalizedCode = code?.trim() || null
  const normalizedMeta = meta?.trim() || null
  const isDuplicateCode =
    typeof normalizedName === 'string'
    && Boolean(normalizedCode)
    && normalizedName.toLocaleLowerCase('vi-VN') === normalizedCode!.toLocaleLowerCase('vi-VN')
  if (!hasName && !normalizedCode) {
    return <span className={styles.entityIdentity}><span className={styles.entityCode}>{emptyLabel}</span></span>
  }
  return (
    <span className={styles.entityIdentity} data-entity-identity="">
      {hasName ? (
        <span className={styles.entityName} data-entity-name="">{normalizedName}</span>
      ) : (
        <span className={styles.entityName} data-entity-code="">{normalizedCode}</span>
      )}
      {hasName && normalizedCode && !isDuplicateCode && (
        <span className={styles.entityCode} data-entity-code="">{normalizedCode}</span>
      )}
      {normalizedMeta && (
        <span className={styles.entityCode} data-entity-meta="">{normalizedMeta}</span>
      )}
    </span>
  )
}
export function Loading({ label = 'Đang tải dữ liệu…' }: { label?: string }) {
  return <div className={`${styles.empty} ${styles.loadingState}`} role="status"><span className={styles.spinner} aria-hidden="true" /><strong>{label}</strong></div>
}
export function Empty({ title = 'Không có kết quả phù hợp', children, className = '' }: { title?: string; children?: ReactNode; className?: string }) {
  return <div className={`${styles.empty} ${className}`.trim()}><strong>{title}</strong>{children}</div>
}
