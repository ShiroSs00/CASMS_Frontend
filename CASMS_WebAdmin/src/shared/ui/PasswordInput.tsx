import { useState, type InputHTMLAttributes } from 'react'
import { Icon } from './Icon'
import { useFieldContext } from './field-context'
import styles from './PasswordInput.module.css'

export type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  showLabel?: string
  hideLabel?: string
  /** Optional controlled visibility (defaults to internal per-input toggle state). */
  visible?: boolean
  onVisibleChange?: (next: boolean) => void
}

export function PasswordInput({
  showLabel = 'Hiện mật khẩu',
  hideLabel = 'Ẩn mật khẩu',
  visible,
  onVisibleChange,
  disabled,
  className = '',
  id,
  'aria-describedby': ariaDescribedBy,
  'aria-errormessage': ariaErrorMessage,
  'aria-invalid': ariaInvalid,
  'aria-required': ariaRequired,
  required,
  ...props
}: PasswordInputProps) {
  const field = useFieldContext()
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
        id={id ?? field?.htmlFor}
        type={isVisible ? 'text' : 'password'}
        disabled={disabled}
        required={required}
        aria-invalid={ariaInvalid ?? (field?.invalid ? true : undefined)}
        aria-errormessage={ariaErrorMessage ?? (field?.invalid ? field.errorId : undefined)}
        aria-describedby={ariaDescribedBy ?? field?.describedBy}
        aria-required={ariaRequired ?? (required || field?.required || undefined)}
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
        <Icon name={isVisible ? 'eyeOff' : 'eye'} size={20} />
      </button>
    </div>
  )
}

PasswordInput.acceptsFieldAria = true
