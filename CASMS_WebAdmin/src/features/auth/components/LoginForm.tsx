import { Icon } from '@/shared/ui'
import { useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/shared/api'
import type { AuthUser } from '../model/auth-types'
import styles from './Auth.module.css'

function loginMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return 'Không thể kết nối đến hệ thống. Vui lòng thử lại.'
    }
    if (error.code === 'ACCOUNT_DISABLED' || /disabled|locked|inactive/i.test(error.message)) {
      return 'Tài khoản hiện không khả dụng. Vui lòng liên hệ quản trị viên.'
    }
    if (
      error.code === 'INVALID_CREDENTIALS'
      || error.status === 401
      || /invalid username or password/i.test(error.message)
    ) {
      return 'Tên đăng nhập hoặc mật khẩu không đúng.'
    }
    if (error.status >= 500) {
      return 'Đăng nhập không thành công. Vui lòng thử lại.'
    }
  }
  if (error instanceof TypeError) {
    return 'Không thể kết nối đến hệ thống. Vui lòng thử lại.'
  }
  return 'Đăng nhập không thành công. Vui lòng thử lại.'
}

export function LoginForm({
  expired,
  login,
  onSuccess,
}: {
  expired: boolean
  login: (username: string, password: string) => Promise<AuthUser>
  onSuccess: (user: AuthUser) => void
}) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const lock = useRef(false)
  const usernameRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (lock.current) return

    const trimmedUsername = username.trim()
    const nextErrors: { username?: string; password?: string } = {}
    if (!trimmedUsername) nextErrors.username = 'Vui lòng nhập tên đăng nhập.'
    if (!password) nextErrors.password = 'Vui lòng nhập mật khẩu.'

    setFieldErrors(nextErrors)
    setFormError('')

    if (nextErrors.username) {
      usernameRef.current?.focus()
      return
    }
    if (nextErrors.password) {
      passwordRef.current?.focus()
      return
    }

    lock.current = true
    setBusy(true)
    try {
      const user = await login(trimmedUsername, password)
      setPassword('')
      setShowPassword(false)
      onSuccess(user)
    } catch (reason) {
      setFormError(loginMessage(reason))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <div className={styles.loginCard}>
      <header className={styles.loginHeader}>
        <h1>{expired ? 'Phiên đăng nhập đã hết hạn' : 'Đăng nhập'}</h1>
        <p className={styles.subtitle}>
          {expired
            ? 'Vui lòng đăng nhập lại bằng tài khoản nhân viên OceVie để tiếp tục công việc.'
            : 'Sử dụng tài khoản nhân viên OceVie để truy cập hệ thống.'}
        </p>
      </header>

      <form className={styles.loginForm} onSubmit={event => void submit(event)} noValidate>
        {formError && (
          <div className={styles.error} role="alert">
            <Icon name="circleAlert" size={18} />
            <span>{formError}</span>
          </div>
        )}

        <div className={styles.fieldGroup}>
          <label htmlFor="auth-username" className={styles.label}>
            Tên đăng nhập
          </label>
          <input
            ref={usernameRef}
            id="auth-username"
            name="username"
            type="text"
            className={styles.input}
            placeholder="Nhập tên đăng nhập"
            autoComplete="username"
            value={username}
            disabled={busy}
            required
            aria-invalid={Boolean(fieldErrors.username) || undefined}
            aria-describedby={fieldErrors.username ? 'auth-username-error' : undefined}
            onChange={event => {
              setUsername(event.target.value)
              if (fieldErrors.username) setFieldErrors(prev => ({ ...prev, username: undefined }))
              if (formError) setFormError('')
            }}
          />
          {fieldErrors.username && (
            <p id="auth-username-error" className={styles.fieldError} role="alert">
              <Icon name="circleAlert" size={14} />
              <span>{fieldErrors.username}</span>
            </p>
          )}
        </div>

        <div className={styles.fieldGroup}>
          <label htmlFor="auth-password" className={styles.label}>
            Mật khẩu
          </label>
          <div className={styles.passwordControl}>
            <input
              ref={passwordRef}
              id="auth-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              className={styles.input}
              placeholder="Nhập mật khẩu"
              autoComplete="current-password"
              value={password}
              disabled={busy}
              required
              aria-invalid={Boolean(fieldErrors.password) || undefined}
              aria-describedby={fieldErrors.password ? 'auth-password-error' : undefined}
              onChange={event => {
                setPassword(event.target.value)
                if (fieldErrors.password) setFieldErrors(prev => ({ ...prev, password: undefined }))
                if (formError) setFormError('')
              }}
            />
            <button
              type="button"
              className={styles.passwordToggle}
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              aria-pressed={showPassword}
              aria-controls="auth-password"
              title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              disabled={busy}
              onMouseDown={event => event.preventDefault()}
              onClick={() => setShowPassword(visible => !visible)}
            >
              <Icon name={showPassword ? 'eyeOff' : 'eye'} size={18} />
            </button>
          </div>
          {fieldErrors.password && (
            <p id="auth-password-error" className={styles.fieldError} role="alert">
              <Icon name="circleAlert" size={14} />
              <span>{fieldErrors.password}</span>
            </p>
          )}
        </div>

        <button type="submit" className={styles.loginButton} disabled={busy} aria-busy={busy || undefined}>
          {busy && <span className={styles.spinner} aria-hidden="true" />}
          <span>{busy ? 'Đang đăng nhập...' : 'Đăng nhập'}</span>
        </button>
      </form>

      <p className={styles.help} id="auth-help">
        Gặp sự cố đăng nhập? Liên hệ quản trị viên.
      </p>
    </div>
  )
}
