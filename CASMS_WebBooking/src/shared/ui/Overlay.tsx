import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import experience from './Experience.module.css'
import styles from './Overlay.module.css'

let openCount = 0
let previousOverflow = ''

export function Modal({ title, description, onClose, busy = false, wide = false, large = false, children, footer, variant = 'modal', quiet = false, protectChanges = true, dirty: dirtyProp }:
  { title: string; description?: string; onClose: () => void; busy?: boolean; wide?: boolean; large?: boolean; children: ReactNode; footer?: ReactNode; variant?: 'modal' | 'drawer'; quiet?: boolean; protectChanges?: boolean; dirty?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const dirty = useRef(false)
  const isDirty = () => (dirtyProp !== undefined ? dirtyProp : dirty.current)
  const lastControl = useRef<HTMLElement | null>(null)
  const dismiss = useRef<HTMLButtonElement>(null)
  const closeControl = useRef<HTMLButtonElement>(null)
  const wasConfirming = useRef(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const titleId = useId(), descriptionId = useId(), discardId = useId()
  useEffect(() => {
    const element = dialog.current!
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (openCount++ === 0) {
      previousOverflow = document.documentElement.style.overflow
      document.documentElement.style.overflow = 'hidden'
    }
    if (!element.open) element.showModal()
    return () => {
      dirty.current = false
      if (element.open) element.close()
      openCount = Math.max(0, openCount - 1)
      if (openCount === 0) document.documentElement.style.overflow = previousOverflow
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    if (confirmDiscard) dismiss.current?.focus()
    else if (wasConfirming.current) {
      if (lastControl.current?.isConnected && !lastControl.current.matches(':disabled')) lastControl.current.focus({ preventScroll: true })
      else closeControl.current?.focus({ preventScroll: true })
    }
    wasConfirming.current = confirmDiscard
  }, [confirmDiscard])
  function requestClose() {
    if (busy) return
    if (protectChanges && isDirty()) setConfirmDiscard(true)
    else onClose()
  }
  function continueEditing() {
    if (busy) return
    setConfirmDiscard(false)
  }
  function keepTabFocus(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (confirmDiscard) continueEditing()
      else requestClose()
      return
    }
    if (event.key !== 'Tab') return
    const element = event.currentTarget
    const controls = Array.from(element.querySelectorAll<HTMLElement>(
      'button, input, select, textarea, a[href], summary, [tabindex], [contenteditable="true"]',
    )).filter(control => control.tabIndex >= 0 && !control.matches(':disabled, input[type="hidden"]')
      && !control.closest('[inert]')
      && (typeof control.checkVisibility === 'function' ? control.checkVisibility({ visibilityProperty: true }) : control.offsetParent !== null))
    const first = controls[0]
    const last = controls.at(-1)
    const active = document.activeElement
    const boundary = event.shiftKey ? first : last
    if (!first || !last || active === element || !element.contains(active)
      || active === boundary) {
      event.preventDefault()
      const next = event.shiftKey ? last : first
      next?.focus()
    }
  }
  return <dialog ref={dialog} aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined} aria-busy={busy || undefined}
    className={`${experience.overlay} ${styles.dialog} ${large ? styles.large : wide ? styles.wide : ''} ${variant === 'drawer' ? styles.drawer : ''} ${quiet ? styles.quiet : ''}`}
    onChangeCapture={event => {
      const target = event.target
      const isSearchOrIgnored = (target instanceof HTMLInputElement && (target.type === 'search' || target.getAttribute('role') === 'searchbox'))
        || (target instanceof Element && Boolean(target.closest('[data-no-dirty]')))
      if (!isSearchOrIgnored) dirty.current = true
      if (target instanceof HTMLElement) lastControl.current = target
    }}
    onClickCapture={event => {
      if (event.target instanceof Element && event.target.closest('[role="radio"][aria-checked="false"]')) {
        dirty.current = true
        lastControl.current = event.target.closest<HTMLElement>('[role="radio"]')
      }
      const target = event.target instanceof Element ? event.target.closest('[data-overlay-dismiss]') : null
      if (target && (busy || (protectChanges && isDirty()))) { event.preventDefault(); event.stopPropagation(); requestClose() }
    }}
    onKeyDown={keepTabFocus}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); if (confirmDiscard) continueEditing(); else requestClose() }}>
    <div className={`${styles.frame} ${confirmDiscard ? styles.confirming : ''}`}>
      <header className={styles.header}><div><h2 id={titleId}>{title}</h2>{description && <p id={descriptionId}>{description}</p>}</div>
        <button ref={closeControl} type="button" aria-label="Đóng hộp thoại" disabled={busy} className={styles.close} onClick={requestClose}>
          {quiet ? 'Đóng' : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          )}
        </button>
      </header>
      <div className={styles.body} inert={confirmDiscard}>{children}</div>
      {footer && <footer className={styles.footer} inert={confirmDiscard}>{footer}</footer>}
      {confirmDiscard && <section className={styles.discard} aria-label="Thay đổi chưa lưu">
        <div className={styles.discardHeading}>
          <span className={styles.discardIcon} aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.1l-8-14a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/></svg></span>
          <p id={discardId}>Bỏ thay đổi chưa lưu?</p>
        </div>
        <div className={styles.discardActions}>
          <button ref={dismiss} type="button" className={styles.keepEditing} aria-describedby={discardId} disabled={busy} onClick={continueEditing}>Tiếp tục chỉnh sửa</button>
          <button type="button" className={styles.discardButton} aria-describedby={discardId} disabled={busy} onClick={onClose}>Bỏ thay đổi</button>
        </div>
      </section>}
    </div>
  </dialog>
}
