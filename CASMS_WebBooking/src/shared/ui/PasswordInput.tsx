import { useState, type InputHTMLAttributes } from 'react'
import styles from './PasswordInput.module.css'

export type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  showLabel?: string
  hideLabel?: string
  /** Optional controlled visibility (defaults to internal per-input toggle state). */
  visible?: boolean
  onVisibleChange?: (next: boolean) => void
}

function EyeIcon({ off }: { off: boolean }) {
  return off ? (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
      <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
      <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
      <path d="m2 2 20 20" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

export function PasswordInput({
  showLabel = 'Hiện mật khẩu',
  hideLabel = 'Ẩn mật khẩu',
  visible,
  onVisibleChange,
  disabled,
  className = '',
  ...props
}: PasswordInputProps) {
  const [internalVisible, setInternalVisible] = useState(false)
  const isVisible = visible ?? internalVisible

  function toggle() {
    const next = !isVisible
    if (onVisibleChange) onVisibleChange(next)
    else setInternalVisible(next)
  }

  return (
    <div className={styles.wrap}>
      <input
        {...props}
        type={isVisible ? 'text' : 'password'}
        disabled={disabled}
        className={`${styles.input} ${className}`.trim()}
      />
      <button
        type="button"
        className={styles.toggle}
        disabled={disabled}
        aria-pressed={isVisible}
        aria-label={isVisible ? hideLabel : showLabel}
        title={isVisible ? hideLabel : showLabel}
        onClick={toggle}
      >
        <EyeIcon off={isVisible} />
      </button>
    </div>
  )
}

PasswordInput.acceptsFieldAria = true
