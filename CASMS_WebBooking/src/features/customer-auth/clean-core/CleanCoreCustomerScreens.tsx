import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { Badge, BrandLogo, Button, Field, Notice, PageHeader, Panel } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { useCleanCoreCustomerAuth } from './clean-core-customer-context'
import {
  activateCleanCorePassenger,
  captureCleanCorePassengerActivationToken,
  registerCleanCorePassenger,
  safeCleanCoreCustomerNextPath,
  validateCustomerActivationInput,
  validateCustomerLoginInput,
  validateCustomerRegisterInput,
} from './clean-core-customer-iam'
import styles from '../CustomerLoginPage.module.css'

export function CleanCoreCustomerLoginPage() {
  const { status, session, login } = useCleanCoreCustomerAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (status === 'authenticated' && session) {
    return <Navigate to={safeCleanCoreCustomerNextPath(searchParams.get('next'))} replace />
  }

  const registered = searchParams.get('registered') === '1'
  const activated = searchParams.get('activated') === '1'

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    const errors = validateCustomerLoginInput(username, password)
    setFieldErrors(errors)
    setSubmitError(null)
    if (errors.username || errors.password) return

    setSubmitting(true)
    try {
      await login(username, password)
      navigate(safeCleanCoreCustomerNextPath(searchParams.get('next')), { replace: true })
    } catch (err) {
      setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Đăng nhập không thành công. Vui lòng thử lại.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: '460px' }}>
      <Panel>
        <BrandLogo />
        <h1>Đăng nhập hành khách OceVie</h1>
        <p>Đăng nhập bằng tài khoản hành khách để xem và quản lý chuyến du thuyền của bạn.</p>

        {status === 'expired' && (
          <Notice tone="warning" title="Phiên đăng nhập đã hết hạn">
            Vui lòng đăng nhập lại để tiếp tục.
          </Notice>
        )}
        {registered && (
          <Notice tone="success" title="Đăng ký thành công">
            Tài khoản hành khách đã được tạo. Vui lòng đăng nhập để bắt đầu.
          </Notice>
        )}
        {activated && (
          <Notice tone="success" title="Kích hoạt thành công">
            Tài khoản đã được kích hoạt. Vui lòng đăng nhập bằng mật khẩu mới.
          </Notice>
        )}
        {submitError && (
          <Notice tone="error" title="Không thể đăng nhập">
            {submitError}
          </Notice>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <Field htmlFor="cc-cust-login-username" label="Tên đăng nhập *" error={fieldErrors.username}>
            <input
              id="cc-cust-login-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={e => setUsername(e.target.value)}
              disabled={submitting}
            />
          </Field>

          <Field htmlFor="cc-cust-login-password" label="Mật khẩu *" error={fieldErrors.password}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', alignItems: 'center', width: '100%' }}>
              <input
                id="cc-cust-login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                disabled={submitting}
                style={{ width: '100%', minWidth: 0 }}
              />
              <Button
                type="button"
                tone="secondary"
                autoWidth
                aria-pressed={showPassword}
                style={{ width: 'auto', whiteSpace: 'nowrap' }}
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                {showPassword ? 'Ẩn' : 'Hiện'}
              </Button>
            </div>
          </Field>

          <Button type="submit" disabled={submitting} busy={submitting}>
            {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
          </Button>
        </form>

        <div style={{ marginTop: '16px', display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.875rem' }}>
          <Link to="/register">Đăng ký tài khoản hành khách</Link>
          <Link to="/activate">Kích hoạt bằng mã mời</Link>
        </div>
      </Panel>
      </div>
    </main>
  )
}

export function CleanCoreCustomerRegisterPage() {
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string; confirmation?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    const errors = validateCustomerRegisterInput(username, password, confirmation)
    setFieldErrors(errors)
    setSubmitError(null)
    if (errors.username || errors.password || errors.confirmation) return

    setSubmitting(true)
    try {
      await registerCleanCorePassenger({ username, password })
      navigate('/login?registered=1', { replace: true })
    } catch (err) {
      setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Đăng ký chưa thành công. Vui lòng thử lại.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: '460px' }}>
      <Panel>
        <BrandLogo />
        <h1>Đăng ký tài khoản hành khách</h1>
        <p>Tạo tài khoản hành khách mới với mật khẩu tối thiểu 12 ký tự.</p>

        {submitError && (
          <Notice tone="error" title="Không thể đăng ký">
            {submitError}
          </Notice>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <Field htmlFor="cc-cust-reg-username" label="Tên đăng nhập *" error={fieldErrors.username}>
            <input
              id="cc-cust-reg-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={e => setUsername(e.target.value)}
              disabled={submitting}
            />
          </Field>

          <Field htmlFor="cc-cust-reg-password" label="Mật khẩu (tối thiểu 12 ký tự) *" error={fieldErrors.password}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', alignItems: 'center', width: '100%' }}>
              <input
                id="cc-cust-reg-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                disabled={submitting}
                style={{ width: '100%', minWidth: 0 }}
              />
              <Button
                type="button"
                tone="secondary"
                autoWidth
                aria-pressed={showPassword}
                style={{ width: 'auto', whiteSpace: 'nowrap' }}
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                {showPassword ? 'Ẩn' : 'Hiện'}
              </Button>
            </div>
          </Field>

          <Field htmlFor="cc-cust-reg-confirm" label="Xác nhận mật khẩu *" error={fieldErrors.confirmation}>
            <input
              id="cc-cust-reg-confirm"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmation}
              onChange={e => setConfirmation(e.target.value)}
              disabled={submitting}
            />
          </Field>

          <Button type="submit" disabled={submitting} busy={submitting}>
            {submitting ? 'Đang tạo tài khoản...' : 'Đăng ký'}
          </Button>
        </form>

        <div style={{ marginTop: '16px', fontSize: '0.875rem' }}>
          Đã có tài khoản? <Link to="/login">Đăng nhập</Link>
        </div>
      </Panel>
      </div>
    </main>
  )
}

export function CleanCoreCustomerActivatePage() {
  const navigate = useNavigate()
  const [token, setToken] = useState(() => captureCleanCorePassengerActivationToken(window) ?? '')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ token?: string; password?: string; confirmation?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    const errors = validateCustomerActivationInput(token, password, confirmation)
    setFieldErrors(errors)
    setSubmitError(null)
    if (errors.token || errors.password || errors.confirmation) return

    setSubmitting(true)
    try {
      await activateCleanCorePassenger({ token, password })
      navigate('/login?activated=1', { replace: true })
    } catch (err) {
      setSubmitError(
        err instanceof CleanCoreApiError
          ? err.message
          : 'Không thể hoàn tất kích hoạt. Vui lòng thử đăng nhập hoặc yêu cầu cấp lại mã mới.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: '460px' }}>
      <Panel>
        <BrandLogo />
        <h1>Kích hoạt tài khoản hành khách</h1>
        <p>Nhập mã kích hoạt một lần và thiết lập mật khẩu mới (tối thiểu 12 ký tự).</p>

        {submitError && (
          <Notice tone="error" title="Kích hoạt chưa thành công">
            {submitError}
          </Notice>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <Field htmlFor="cc-cust-act-token" label="Mã kích hoạt *" error={fieldErrors.token}>
            <input
              id="cc-cust-act-token"
              type="text"
              autoComplete="off"
              value={token}
              onChange={e => setToken(e.target.value)}
              disabled={submitting}
            />
          </Field>

          <Field htmlFor="cc-cust-act-password" label="Mật khẩu mới (tối thiểu 12 ký tự) *" error={fieldErrors.password}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', alignItems: 'center', width: '100%' }}>
              <input
                id="cc-cust-act-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                disabled={submitting}
                style={{ width: '100%', minWidth: 0 }}
              />
              <Button
                type="button"
                tone="secondary"
                autoWidth
                aria-pressed={showPassword}
                style={{ width: 'auto', whiteSpace: 'nowrap' }}
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
              >
                {showPassword ? 'Ẩn' : 'Hiện'}
              </Button>
            </div>
          </Field>

          <Field htmlFor="cc-cust-act-confirm" label="Xác nhận mật khẩu mới *" error={fieldErrors.confirmation}>
            <input
              id="cc-cust-act-confirm"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmation}
              onChange={e => setConfirmation(e.target.value)}
              disabled={submitting}
            />
          </Field>

          <Button type="submit" disabled={submitting} busy={submitting}>
            {submitting ? 'Đang kích hoạt...' : 'Kích hoạt tài khoản'}
          </Button>
        </form>

        <div style={{ marginTop: '16px', fontSize: '0.875rem' }}>
          <Link to="/login">Quay lại trang đăng nhập</Link>
        </div>
      </Panel>
      </div>
    </main>
  )
}

export function CleanCoreCustomerHomePage() {
  const { status, session, logout } = useCleanCoreCustomerAuth()
  return (
    <main style={{ maxWidth: '840px', margin: '48px auto', padding: '0 16px' }}>
      <Panel>
        <PageHeader
          breadcrumb="OceVie"
          title="Chào mừng đến với OceVie"
          description={status === 'authenticated' && session ? `Xin chào, ${session.identity.username}` : 'Trải nghiệm du thuyền nghỉ dưỡng nội địa'}
          actions={
            status === 'authenticated' ? (
              <Button type="button" tone="secondary" onClick={logout}>Đăng xuất</Button>
            ) : (
              <Link to="/login">Đăng nhập</Link>
            )
          }
        />
        {status === 'authenticated' && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
            <Badge label="Đã đăng nhập" tone="success" />
          </div>
        )}
        <Notice tone="info" title="Tính năng khám phá và đặt chuyến đang được cập nhật">
          Tài khoản hành khách của bạn đã sẵn sàng. Danh mục chuyến du thuyền, lựa chọn phòng và đặt chỗ trực tuyến sẽ sớm được mở trên trang này.
        </Notice>
      </Panel>
    </main>
  )
}

export function CleanCoreCustomerMyBookingsPlaceholder() {
  const { status, session } = useCleanCoreCustomerAuth()
  if (status !== 'authenticated' || !session) {
    return <Navigate to="/login?next=%2Fmy-bookings" replace />
  }
  return <CleanCoreCustomerHomePage />
}

export function CleanCoreCustomerNotAvailablePage() {
  return (
    <main style={{ maxWidth: '720px', margin: '48px auto', padding: '0 16px' }}>
      <Panel>
        <PageHeader breadcrumb="OceVie" title="Trang không khả dụng" description="Nội dung hiện chưa mở" />
        <Notice tone="warning" title="Nội dung chưa sẵn sàng">
          Đường dẫn bạn truy cập hiện chưa có sẵn trên OceVie. Vui lòng quay về trang chủ.
        </Notice>
        <div style={{ marginTop: '16px' }}>
          <Link to="/">Quay về trang chủ OceVie</Link>
        </div>
      </Panel>
    </main>
  )
}
