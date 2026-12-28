import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { Badge, Icon, BrandLogo, Button, Field, Notice, PageHeader, Panel } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { useCleanCoreAuth } from './clean-core-auth-context'
import {
  activateCleanCoreAccount,
  CLEAN_CORE_ROLE_HOME,
  CLEAN_CORE_ROLE_LABELS,
  peekCleanCoreActivationToken,
  safeCleanCoreStaffReturnTo,
  scrubCleanCoreActivationUrl,
  validateCleanCoreActivationInput,
  validateCleanCoreLoginInput,
  type WebAdminCleanCoreRole,
} from './clean-core-iam'
import { CleanCoreShell } from './CleanCoreShell'
import styles from './CleanCoreAuth.module.css'

export function CleanCoreLoginPage() {
  const { status, session, login } = useCleanCoreAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    const prevTitle = document.title
    document.title = 'Đăng nhập cổng vận hành — OceVie'
    return () => { document.title = prevTitle }
  }, [])

  if (status === 'authenticated' && session) {
    const dest = safeCleanCoreStaffReturnTo(searchParams.get('returnTo'), session.identity.role)
    return <Navigate to={dest} replace />
  }

  const activatedNotice = searchParams.get('activated') === '1'
  const passwordChangedNotice = searchParams.get('passwordChanged') === '1'

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    const errors = validateCleanCoreLoginInput(username, password)
    setFieldErrors(errors)
    setSubmitError(null)
    if (errors.username || errors.password) return

    setSubmitting(true)
    try {
      const next = await login(username, password)
      const dest = safeCleanCoreStaffReturnTo(searchParams.get('returnTo'), next.identity.role)
      navigate(dest, { replace: true })
    } catch (err) {
      setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Đăng nhập không thành công. Vui lòng thử lại.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={styles.authPage}>
      <Panel className={styles.authCard}>
        <div className={styles.authHeader}>
          <BrandLogo />
          <h1>Đăng nhập cổng vận hành OceVie</h1>
          <p>Dành cho nhân sự vận hành và đối tác cung ứng OceVie.</p>
        </div>

        {status === 'expired' && (
          <Notice tone="warning" title="Phiên đăng nhập đã hết hạn">
            Vui lòng đăng nhập lại để tiếp tục công việc.
          </Notice>
        )}
        {activatedNotice && (
          <Notice tone="success" title="Kích hoạt tài khoản thành công">
            Bạn có thể đăng nhập bằng mật khẩu mới vừa thiết lập.
          </Notice>
        )}
        {passwordChangedNotice && (
          <Notice tone="success" title="Đổi mật khẩu thành công">
            Phiên đăng nhập cũ đã được kết thúc để đảm bảo an toàn. Vui lòng đăng nhập lại bằng mật khẩu mới.
          </Notice>
        )}
        {submitError && (
          <Notice tone="error" title="Không thể đăng nhập">
            {submitError}
          </Notice>
        )}

        <form onSubmit={handleSubmit} noValidate className={styles.authForm}>
          <Field htmlFor="cc-login-username" label="Tên đăng nhập *" error={fieldErrors.username}>
            <input
              id="cc-login-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={e => setUsername(e.target.value)}
              disabled={submitting}
            />
          </Field>

          <Field htmlFor="cc-login-password" label="Mật khẩu *" error={fieldErrors.password}>
            <div className={styles.passwordRow}>
              <input
                id="cc-login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                disabled={submitting}
              />
              <Button
                type="button"
                tone="text"
                autoWidth
                disabled={submitting}
                aria-pressed={showPassword}
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={20} />
              </Button>
            </div>
          </Field>

          <Button type="submit" disabled={submitting} busy={submitting}>
            {submitting ? 'Đang xác thực...' : 'Đăng nhập'}
          </Button>
        </form>

        <div style={{ marginTop: '16px', display: 'grid', gap: '8px', fontSize: '0.875rem' }}>
          <div>
            Có mã kích hoạt tài khoản? <Link to="/activate">Kích hoạt tài khoản</Link>
          </div>
          <p style={{ margin: 0, color: 'var(--text-muted, #4a6173)' }}>
            Quên mật khẩu? Liên hệ <strong>Quản trị hệ thống</strong> để được cấp mã đặt lại mật khẩu và nhập tại mục Kích hoạt tài khoản.
          </p>
        </div>
      </Panel>
    </main>
  )
}

export function CleanCoreActivatePage() {
  const navigate = useNavigate()
  const [token, setToken] = useState(() => peekCleanCoreActivationToken(window) ?? '')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ token?: string; password?: string; confirmation?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    scrubCleanCoreActivationUrl(window)
    const prevTitle = document.title
    document.title = 'Kích hoạt tài khoản — OceVie'
    return () => { document.title = prevTitle }
  }, [])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    const errors = validateCleanCoreActivationInput(token, password, confirmation)
    setFieldErrors(errors)
    setSubmitError(null)
    if (errors.token || errors.password || errors.confirmation) return

    setSubmitting(true)
    try {
      await activateCleanCoreAccount({ token, password })
      navigate('/login?activated=1', { replace: true })
    } catch (err) {
      setSubmitError(
        err instanceof CleanCoreApiError
          ? err.message
          : 'Không thể hoàn tất kích hoạt. Nếu mất kết nối, vui lòng thử đăng nhập hoặc yêu cầu quản trị cấp lại mã.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={styles.authPage}>
      <Panel className={styles.authCard}>
        <div className={styles.authHeader}>
          <BrandLogo />
          <h1>Kích hoạt tài khoản</h1>
          <p>Nhập mã kích hoạt một lần từ quản trị viên và đặt mật khẩu tối thiểu 12 ký tự.</p>
        </div>

        {submitError && (
          <Notice tone="error" title="Kích hoạt chưa thành công">
            {submitError}
          </Notice>
        )}

        <form onSubmit={handleSubmit} noValidate className={styles.authForm}>
          <Field htmlFor="cc-activate-token" label="Mã kích hoạt *" error={fieldErrors.token}>
            <input
              id="cc-activate-token"
              type="text"
              autoComplete="off"
              value={token}
              onChange={e => setToken(e.target.value)}
              disabled={submitting}
            />
          </Field>

          <Field htmlFor="cc-activate-password" label="Mật khẩu mới (tối thiểu 12 ký tự) *" error={fieldErrors.password}>
            <div className={styles.passwordRow}>
              <input
                id="cc-activate-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                disabled={submitting}
              />
              <Button
                type="button"
                tone="text"
                autoWidth
                disabled={submitting}
                aria-pressed={showPassword}
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={20} />
              </Button>
            </div>
          </Field>

          <Field htmlFor="cc-activate-confirm" label="Xác nhận mật khẩu mới *" error={fieldErrors.confirmation}>
            <div className={styles.passwordRow}>
              <input
                id="cc-activate-confirm"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmation}
                onChange={e => setConfirmation(e.target.value)}
                disabled={submitting}
              />
              <Button
                type="button"
                tone="text"
                autoWidth
                disabled={submitting}
                aria-pressed={showConfirmPassword}
                onClick={() => setShowConfirmPassword(v => !v)}
                aria-label={showConfirmPassword ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
              >
                <Icon name={showConfirmPassword ? 'eyeOff' : 'eye'} size={20} />
              </Button>
            </div>
          </Field>

          <Button type="submit" disabled={submitting} busy={submitting}>
            {submitting ? 'Đang kích hoạt...' : 'Hoàn tất kích hoạt'}
          </Button>
        </form>

        <div style={{ marginTop: '16px', fontSize: '0.875rem' }}>
          <Link to="/login">Quay lại trang đăng nhập</Link>
        </div>
      </Panel>
    </main>
  )
}

export function CleanCoreRoleWorkspacePlaceholder({ requiredRole }: { requiredRole: WebAdminCleanCoreRole }) {
  const { session } = useCleanCoreAuth()
  const hasCandidateLookup = requiredRole === 'OPERATIONS_MANAGER' || requiredRole === 'CRUISE_MANAGER'

  return (
    <CleanCoreShell allowedRoles={[requiredRole]}>
      <Panel>
        <PageHeader
          title={CLEAN_CORE_ROLE_LABELS[requiredRole]}
          description={session ? `Tài khoản: ${session.identity.username}` : undefined}
        />
        {session?.identity.supplierId && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
            <Badge label="Đã liên kết đơn vị cung ứng" tone="info" />
          </div>
        )}
        <Notice tone="info" title="Không gian làm việc đang được hoàn thiện">
          Tài khoản của bạn đã sẵn sàng sử dụng trên hệ thống OceVie. Các chức năng nghiệp vụ chuyên sâu
          dành cho vai trò <strong>{CLEAN_CORE_ROLE_LABELS[requiredRole]}</strong> đang được tiếp tục
          cập nhật.
        </Notice>
        {hasCandidateLookup && (
          <div style={{ marginTop: '16px' }}>
            <Link to="/assignments/candidates">Tra cứu danh sách nhân viên đủ điều kiện phân công</Link>
          </div>
        )}
      </Panel>
    </CleanCoreShell>
  )
}

export function CleanCoreRootRedirect() {
  const { status, session } = useCleanCoreAuth()
  if (status === 'authenticated' && session) {
    return <Navigate to={CLEAN_CORE_ROLE_HOME[session.identity.role]} replace />
  }
  return <Navigate to="/login" replace />
}

export function CleanCoreNotAvailablePage() {
  const { status, session } = useCleanCoreAuth()
  const home = status === 'authenticated' && session ? CLEAN_CORE_ROLE_HOME[session.identity.role] : '/login'
  return (
    <main style={{ maxWidth: '720px', margin: '48px auto', padding: '0 16px' }}>
      <Panel>
        <PageHeader title="Trang này hiện chưa sẵn sàng" description="Tính năng đang được cập nhật" />
        <Notice tone="warning" title="Nội dung chưa khả dụng">
          Đường dẫn bạn truy cập hiện chưa có chức năng khả dụng trên hệ thống OceVie. Vui lòng quay lại không gian làm việc của bạn.
        </Notice>
        <div style={{ marginTop: '16px' }}>
          <Link to={home}>{status === 'authenticated' ? 'Quay về không gian làm việc của bạn' : 'Đi tới trang đăng nhập'}</Link>
        </div>
      </Panel>
    </main>
  )
}
