import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { Badge, BrandLogo, Button, CleanCoreDateInput, Field, Loading, Notice, PageHeader, Panel } from '@/shared/ui'
import { CLEAN_CORE_COUNTRIES } from '@/shared/lib/clean-core-countries'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  activateCleanCorePassenger,
  activateCleanCorePassengerByPhone,
  changeCleanCorePassword,
  getCleanCoreCustomerProfile,
  peekCleanCorePassengerActivationToken,
  registerCleanCorePassenger,
  registerCleanCorePassengerByPhone,
  requestCleanCoreForgotPassword,
  resendCleanCorePassengerActivation,
  resetCleanCorePassword,
  safeCleanCoreCustomerNextPath,
  scrubCleanCorePassengerActivationUrl,
  updateCleanCoreCustomerProfile,
  utf8ByteLength,
  validateCustomerActivationInput,
  validateCustomerLoginInput,
  validateCustomerRegisterInput,
  validatePasswordStrength,
  validatePhoneInput,
  type CustomerProfileView,
} from './clean-core-customer-iam'
import { useCleanCoreCustomerAuth } from './clean-core-customer-context'
import styles from '../CustomerLoginPage.module.css'

const DEFAULT_BOOKING_TITLE = 'OceVie — Đặt chuyến du thuyền'

function useDocumentTitle(title: string) {
  useEffect(() => {
    const prev = document.title
    document.title = title
    return () => {
      document.title = prev || DEFAULT_BOOKING_TITLE
    }
  }, [title])
}

export function CleanCoreCustomerLoginPage() {
  useDocumentTitle('Đăng nhập — OceVie')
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
  const resetDone = searchParams.get('reset') === '1'
  const passwordChanged = searchParams.get('passwordChanged') === '1'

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
          <p>Đăng nhập để xác nhận giữ chỗ, theo dõi đơn đặt chỗ và xem chuyến du thuyền của bạn.</p>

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
          {resetDone && (
            <Notice tone="success" title="Đặt lại mật khẩu thành công">
              Bạn có thể đăng nhập bằng mật khẩu mới ngay bây giờ.
            </Notice>
          )}
          {passwordChanged && (
            <Notice tone="success" title="Đổi mật khẩu thành công">
              Mật khẩu đã được cập nhật. Vui lòng đăng nhập lại bằng mật khẩu mới.
            </Notice>
          )}
          {submitError && (
            <Notice tone="error" title="Không thể đăng nhập">
              {submitError}
            </Notice>
          )}

          <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '16px', marginTop: '16px' }}>
            <Field htmlFor="cc-cust-login-username" label="Tên đăng nhập hoặc số điện thoại *" error={fieldErrors.username}>
              <input
                id="cc-cust-login-username"
                type="text"
                autoComplete="username"
                placeholder="Tên đăng nhập hoặc số điện thoại đã đăng ký"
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

            <div style={{ paddingTop: '4px' }}>
              <Button type="submit" fullWidth disabled={submitting} busy={submitting}>
                {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </Button>
            </div>
          </form>

          <div style={{ marginTop: '16px', display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.875rem' }}>
            <Link to={searchParams.get('next') ? `/register?next=${encodeURIComponent(searchParams.get('next')!)}` : '/register'}>Đăng ký tài khoản</Link>
            <Link to={searchParams.get('next') ? `/activate?next=${encodeURIComponent(searchParams.get('next')!)}` : '/activate'}>Kích hoạt tài khoản</Link>
            <Link to="/forgot-password">Quên mật khẩu</Link>
            <Link to="/cruises">Khám phá chuyến</Link>
          </div>
        </Panel>
      </div>
    </main>
  )
}

export function CleanCoreCustomerRegisterPage() {
  useDocumentTitle('Đăng ký tài khoản — OceVie')
  const navigate = useNavigate()
  const [mode, setMode] = useState<'username' | 'phone'>('username')
  const [username, setUsername] = useState('')
  const [phone, setPhone] = useState('')
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; phone?: string; password?: string; confirmation?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    setSubmitError(null)

    if (mode === 'username') {
      const errors = validateCustomerRegisterInput(username, password, confirmation)
      setFieldErrors(errors)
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
      return
    }

    const phoneErr = validatePhoneInput(phone)
    const passErr = validatePasswordStrength(password)
    const confirmErr = !confirmation ? 'Vui lòng nhập lại mật khẩu.' : confirmation !== password ? 'Mật khẩu xác nhận chưa khớp.' : undefined
    setFieldErrors({ phone: phoneErr, password: passErr, confirmation: confirmErr })
    if (phoneErr || passErr || confirmErr) return

    setSubmitting(true)
    try {
      await registerCleanCorePassengerByPhone({ phone, password, fullName })
      navigate('/login?registered=1', { replace: true })
    } catch (err) {
      setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Đăng ký bằng số điện thoại chưa thành công.')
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

          <div style={{ display: 'flex', gap: 8, marginBottom: 14 }} role="tablist" aria-label="Phương thức đăng ký">
            <Button
              type="button"
              role="tab"
              aria-selected={mode === 'username'}
              tone={mode === 'username' ? 'primary' : 'secondary'}
              size="compact"
              autoWidth
              onClick={() => { setMode('username'); setFieldErrors({}); setSubmitError(null) }}
            >
              Tên đăng nhập
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={mode === 'phone'}
              tone={mode === 'phone' ? 'primary' : 'secondary'}
              size="compact"
              autoWidth
              onClick={() => { setMode('phone'); setFieldErrors({}); setSubmitError(null) }}
            >
              Số điện thoại
            </Button>
          </div>

          {submitError && (
            <Notice tone="error" title="Không thể đăng ký">
              {submitError}
            </Notice>
          )}

          <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '16px', marginTop: '16px' }}>
            {mode === 'username' ? (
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
            ) : (
              <>
                <Field htmlFor="cc-cust-reg-phone" label="Số điện thoại *" error={fieldErrors.phone}>
                  <input
                    id="cc-cust-reg-phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="0901234567"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    disabled={submitting}
                  />
                </Field>
                <Field htmlFor="cc-cust-reg-fullname" label="Họ và tên (không bắt buộc)">
                  <input
                    id="cc-cust-reg-fullname"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={e => setFullName(e.target.value)}
                    disabled={submitting}
                  />
                </Field>
              </>
            )}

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
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', alignItems: 'center', width: '100%' }}>
                <input
                  id="cc-cust-reg-confirm"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmation}
                  onChange={e => setConfirmation(e.target.value)}
                  disabled={submitting}
                  style={{ width: '100%', minWidth: 0 }}
                />
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  aria-pressed={showConfirmPassword}
                  style={{ width: 'auto', whiteSpace: 'nowrap' }}
                  onClick={() => setShowConfirmPassword(v => !v)}
                  aria-label={showConfirmPassword ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                >
                  {showConfirmPassword ? 'Ẩn' : 'Hiện'}
                </Button>
              </div>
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
  useDocumentTitle('Kích hoạt tài khoản — OceVie')
  const navigate = useNavigate()
  const [token, setToken] = useState(() => peekCleanCorePassengerActivationToken(window) ?? '')
  const [mode, setMode] = useState<'token' | 'phone'>(() =>
    peekCleanCorePassengerActivationToken(window) ? 'token' : 'phone',
  )
  const [phone, setPhone] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ token?: string; phone?: string; otpCode?: string; password?: string; confirmation?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [resendInfo, setResendInfo] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [resending, setResending] = useState(false)
  const [resendCooldownSec, setResendCooldownSec] = useState(0)

  useEffect(() => {
    scrubCleanCorePassengerActivationUrl(window)
  }, [])

  useEffect(() => {
    if (resendCooldownSec <= 0) return
    const timer = window.setInterval(() => {
      setResendCooldownSec(sec => (sec <= 1 ? 0 : sec - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendCooldownSec])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    setSubmitError(null)

    if (mode === 'token') {
      const errors = validateCustomerActivationInput(token, password, confirmation)
      setFieldErrors(errors)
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
      return
    }

    const phoneErr = validatePhoneInput(phone)
    const otpErr = !otpCode.trim() ? 'Vui lòng nhập mã OTP kích hoạt.' : undefined
    const passErr = validatePasswordStrength(password, 'Mật khẩu mới')
    const confirmErr = !confirmation ? 'Vui lòng nhập lại mật khẩu mới.' : confirmation !== password ? 'Mật khẩu xác nhận chưa khớp.' : undefined
    setFieldErrors({ phone: phoneErr, otpCode: otpErr, password: passErr, confirmation: confirmErr })
    if (phoneErr || otpErr || passErr || confirmErr) return

    setSubmitting(true)
    try {
      await activateCleanCorePassengerByPhone({ phone, otpCode, password })
      navigate('/login?activated=1', { replace: true })
    } catch (err) {
      setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Kích hoạt bằng OTP chưa thành công.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleResendOtp() {
    if (resending || submitting || resendCooldownSec > 0) return
    const phoneErr = validatePhoneInput(phone)
    if (phoneErr) {
      setFieldErrors(prev => ({ ...prev, phone: phoneErr }))
      return
    }
    setSubmitError(null)
    setResendInfo(null)
    setResending(true)
    try {
      const res = await resendCleanCorePassengerActivation({ phone })
      setResendInfo(res.message)
      setResendCooldownSec(60)
    } catch (err) {
      setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Chưa thể gửi lại mã kích hoạt lúc này.')
    } finally {
      setResending(false)
    }
  }

  return (
    <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: '460px' }}>
        <Panel>
          <BrandLogo />
          <h1>Kích hoạt tài khoản hành khách</h1>
          <p>Thiết lập mật khẩu mới (tối thiểu 12 ký tự) bằng mã mời hoặc OTP kích hoạt tài khoản.</p>

          <div style={{ display: 'flex', gap: 8, marginBottom: 14 }} role="tablist" aria-label="Hình thức kích hoạt">
            <Button
              type="button"
              role="tab"
              aria-selected={mode === 'phone'}
              tone={mode === 'phone' ? 'primary' : 'secondary'}
              size="compact"
              autoWidth
              onClick={() => { setMode('phone'); setFieldErrors({}); setSubmitError(null) }}
            >
              OTP số điện thoại
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={mode === 'token'}
              tone={mode === 'token' ? 'primary' : 'secondary'}
              size="compact"
              autoWidth
              onClick={() => { setMode('token'); setFieldErrors({}); setSubmitError(null) }}
            >
              Mã mời kích hoạt
            </Button>
          </div>

          {resendInfo && <Notice tone="info" title="Yêu cầu đã được tiếp nhận">{resendInfo}</Notice>}
          {submitError && (
            <Notice tone="error" title="Kích hoạt chưa thành công">
              {submitError}
            </Notice>
          )}

          <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '16px', marginTop: '16px' }}>
            {mode === 'token' ? (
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
            ) : (
              <>
                <Field htmlFor="cc-cust-act-phone" label="Số điện thoại *" error={fieldErrors.phone}>
                  <input
                    id="cc-cust-act-phone"
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    disabled={submitting}
                  />
                </Field>
                <Field htmlFor="cc-cust-act-otp" label="Mã OTP kích hoạt tài khoản *" error={fieldErrors.otpCode}>
                  <input
                    id="cc-cust-act-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={otpCode}
                    onChange={e => setOtpCode(e.target.value)}
                    disabled={submitting}
                  />
                </Field>
              </>
            )}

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
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', alignItems: 'center', width: '100%' }}>
                <input
                  id="cc-cust-act-confirm"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmation}
                  onChange={e => setConfirmation(e.target.value)}
                  disabled={submitting}
                  style={{ width: '100%', minWidth: 0 }}
                />
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  aria-pressed={showConfirmPassword}
                  style={{ width: 'auto', whiteSpace: 'nowrap' }}
                  onClick={() => setShowConfirmPassword(v => !v)}
                  aria-label={showConfirmPassword ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                >
                  {showConfirmPassword ? 'Ẩn' : 'Hiện'}
                </Button>
              </div>
            </Field>

            <div style={{ display: 'grid', gap: 10 }}>
              <Button type="submit" disabled={submitting} busy={submitting}>
                {submitting ? 'Đang kích hoạt...' : 'Kích hoạt tài khoản'}
              </Button>
              {mode === 'phone' && (
                <Button
                  type="button"
                  tone="secondary"
                  disabled={submitting || resending || resendCooldownSec > 0}
                  busy={resending}
                  onClick={() => void handleResendOtp()}
                >
                  {resending
                    ? 'Đang gửi lại mã OTP…'
                    : resendCooldownSec > 0
                      ? `Gửi lại mã OTP sau ${resendCooldownSec}s`
                      : 'Gửi lại mã OTP kích hoạt'}
                </Button>
              )}
            </div>
          </form>

          <div style={{ marginTop: '16px', fontSize: '0.875rem' }}>
            <Link to="/login">Quay lại trang đăng nhập</Link>
          </div>
        </Panel>
      </div>
    </main>
  )
}

export function CleanCoreCustomerForgotPasswordPage() {
  useDocumentTitle('Khôi phục mật khẩu — OceVie')
  const [phone, setPhone] = useState('')
  const [phoneError, setPhoneError] = useState<string | undefined>()
  const [submitting, setSubmitting] = useState(false)
  const [resultMsg, setResultMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting) return
    const err = validatePhoneInput(phone)
    setPhoneError(err)
    setError(null)
    if (err) return
    setSubmitting(true)
    try {
      const res = await requestCleanCoreForgotPassword({ phone })
      setResultMsg(res.message)
    } catch (e2) {
      setError(e2 instanceof CleanCoreApiError ? e2.message : 'Chưa thể gửi yêu cầu khôi phục mật khẩu.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: '460px' }}>
        <Panel>
          <BrandLogo />
          <h1>Khôi phục mật khẩu</h1>
          <p>Nhập số điện thoại đã đăng ký để nhận mã OTP khôi phục mật khẩu.</p>

          {resultMsg && (
            <Notice tone="info" title="Yêu cầu đã được tiếp nhận">
              <p style={{ margin: '0 0 8px' }}>{resultMsg}</p>
              <Link to="/reset-password">Tiếp tục nhập mã khôi phục mật khẩu</Link>
            </Notice>
          )}
          {error && <Notice tone="error" title="Không thể gửi yêu cầu">{error}</Notice>}

          <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '16px', marginTop: '16px' }}>
            <Field htmlFor="cc-forgot-phone" label="Số điện thoại *" error={phoneError}>
              <input
                id="cc-forgot-phone"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                disabled={submitting}
              />
            </Field>
            <Button type="submit" disabled={submitting} busy={submitting}>
              {submitting ? 'Đang gửi yêu cầu…' : 'Gửi mã khôi phục mật khẩu'}
            </Button>
          </form>

          <div style={{ marginTop: 16, display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.875rem' }}>
            <Link to="/reset-password">Đã có mã khôi phục?</Link>
            <Link to="/login">Quay lại đăng nhập</Link>
          </div>
        </Panel>
      </div>
    </main>
  )
}

export function CleanCoreCustomerResetPasswordPage() {
  useDocumentTitle('Đặt lại mật khẩu — OceVie')
  const navigate = useNavigate()
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [errors, setErrors] = useState<{ phone?: string; code?: string; newPassword?: string; confirm?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting) return
    const phoneErr = validatePhoneInput(phone)
    const codeErr = !code.trim() ? 'Vui lòng nhập mã khôi phục OTP.' : undefined
    const passErr = validatePasswordStrength(newPassword, 'Mật khẩu mới')
    const confirmErr = !confirm ? 'Vui lòng nhập lại mật khẩu mới.' : confirm !== newPassword ? 'Mật khẩu xác nhận chưa khớp.' : undefined
    setErrors({ phone: phoneErr, code: codeErr, newPassword: passErr, confirm: confirmErr })
    setSubmitError(null)
    if (phoneErr || codeErr || passErr || confirmErr) return

    setSubmitting(true)
    try {
      await resetCleanCorePassword({ phone, code, newPassword })
      navigate('/login?reset=1', { replace: true })
    } catch (err) {
      setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Đặt lại mật khẩu chưa thành công.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: '460px' }}>
        <Panel>
          <BrandLogo />
          <h1>Đặt lại mật khẩu</h1>
          <p>Nhập mã OTP khôi phục mật khẩu và thiết lập mật khẩu mới (tối thiểu 12 ký tự).</p>

          {submitError && <Notice tone="error" title="Không thể đặt lại mật khẩu">{submitError}</Notice>}

          <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '16px', marginTop: '16px' }}>
            <Field htmlFor="cc-reset-phone" label="Số điện thoại *" error={errors.phone}>
              <input id="cc-reset-phone" type="tel" value={phone} onChange={e => setPhone(e.target.value)} disabled={submitting} />
            </Field>
            <Field htmlFor="cc-reset-code" label="Mã OTP khôi phục mật khẩu *" error={errors.code}>
              <input id="cc-reset-code" type="text" inputMode="numeric" value={code} onChange={e => setCode(e.target.value)} disabled={submitting} />
            </Field>
            <Field htmlFor="cc-reset-pass" label="Mật khẩu mới (tối thiểu 12 ký tự) *" error={errors.newPassword}>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', alignItems: 'center', width: '100%' }}>
                <input id="cc-reset-pass" type={showNewPassword ? 'text' : 'password'} autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} disabled={submitting} style={{ width: '100%', minWidth: 0 }} />
                <Button type="button" tone="secondary" autoWidth aria-pressed={showNewPassword} style={{ width: 'auto', whiteSpace: 'nowrap' }} onClick={() => setShowNewPassword(v => !v)} aria-label={showNewPassword ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}>
                  {showNewPassword ? 'Ẩn' : 'Hiện'}
                </Button>
              </div>
            </Field>
            <Field htmlFor="cc-reset-confirm" label="Xác nhận mật khẩu mới *" error={errors.confirm}>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', alignItems: 'center', width: '100%' }}>
                <input id="cc-reset-confirm" type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} disabled={submitting} style={{ width: '100%', minWidth: 0 }} />
                <Button type="button" tone="secondary" autoWidth aria-pressed={showConfirmPassword} style={{ width: 'auto', whiteSpace: 'nowrap' }} onClick={() => setShowConfirmPassword(v => !v)} aria-label={showConfirmPassword ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}>
                  {showConfirmPassword ? 'Ẩn' : 'Hiện'}
                </Button>
              </div>
            </Field>
            <Button type="submit" disabled={submitting} busy={submitting}>
              {submitting ? 'Đang cập nhật…' : 'Đặt lại mật khẩu'}
            </Button>
          </form>

          <div style={{ marginTop: 16, fontSize: '0.875rem' }}>
            <Link to="/login">Quay lại đăng nhập</Link>
          </div>
        </Panel>
      </div>
    </main>
  )
}

export function CleanCoreCustomerProfilePage() {
  useDocumentTitle('Hồ sơ hành khách — OceVie')
  const { status, session, logout } = useCleanCoreCustomerAuth()
  const navigate = useNavigate()
  const [profile, setProfile] = useState<CustomerProfileView | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const [fullName, setFullName] = useState('')
  const [dateOfBirth, setDateOfBirth] = useState('')
  const [nationality, setNationality] = useState('')
  const [personalEmail, setPersonalEmail] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pwBusy, setPwBusy] = useState(false)
  const [pwMessage, setPwMessage] = useState<string | null>(null)
  const [pwError, setPwError] = useState<string | null>(null)

  const requestKey = `${session?.identity.id ?? 'anon'}|${reloadTick}`
  const loading = status === 'authenticated' && session !== null && settledKey !== requestKey

  useEffect(() => {
    if (status !== 'authenticated' || !session) return
    const controller = new AbortController()
    getCleanCoreCustomerProfile({ signal: controller.signal })
      .then(p => {
        if (controller.signal.aborted) return
        setProfile(p)
        setFullName(p.fullName ?? '')
        setDateOfBirth(p.dateOfBirth ?? '')
        setNationality(p.nationality ?? '')
        setPersonalEmail(p.personalEmail ?? '')
        setError(null)
        setSettledKey(requestKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải hồ sơ cá nhân.')
        setSettledKey(requestKey)
      })
    return () => controller.abort()
  }, [requestKey, session, status])

  if (status !== 'authenticated' || !session) {
    return <Navigate to="/login?next=%2Fprofile" replace />
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault()
    if (!profile || saving) return
    setSaveError(null)
    setSaveMessage(null)
    const trimmedDob = dateOfBirth.trim()
    if (trimmedDob.startsWith('PARTIAL:') || trimmedDob.startsWith('INVALID:')) {
      setSaveError('Ngày sinh chưa hợp lệ. Vui lòng nhập đầy đủ theo định dạng dd/MM/yyyy hoặc để trống.')
      return
    }
    setSaving(true)
    try {
      const updated = await updateCleanCoreCustomerProfile({
        body: {
          revision: profile.revision,
          fullName: fullName.trim() || null,
          dateOfBirth: trimmedDob || null,
          nationality: nationality.trim().toUpperCase() || null,
          personalEmail: personalEmail.trim() || null,
        },
      })
      setProfile(updated)
      setSaveMessage('Đã lưu thay đổi hồ sơ cá nhân.')
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setSaveError(err.message)
        setReloadTick(t => t + 1)
      } else {
        setSaveError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu hồ sơ lúc này.')
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault()
    if (pwBusy) return
    setPwError(null)
    setPwMessage(null)
    if (!currentPassword) {
      setPwError('Vui lòng nhập mật khẩu hiện tại.')
      return
    }
    if (utf8ByteLength(currentPassword) > 72) {
      setPwError('Mật khẩu hiện tại không đúng định dạng.')
      return
    }
    const passErr = validatePasswordStrength(newPassword, 'Mật khẩu mới')
    if (passErr) {
      setPwError(passErr)
      return
    }
    if (newPassword === currentPassword) {
      setPwError('Mật khẩu mới phải khác mật khẩu hiện tại.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPwError('Mật khẩu xác nhận chưa khớp.')
      return
    }
    setPwBusy(true)
    try {
      await changeCleanCorePassword({ currentPassword, newPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPwMessage('Đã đổi mật khẩu thành công. Đang chuyển về trang đăng nhập…')
      logout()
      navigate('/login?passwordChanged=1', { replace: true })
    } catch (err) {
      setPwError(err instanceof CleanCoreApiError ? err.message : 'Đổi mật khẩu chưa thành công.')
    } finally {
      setPwBusy(false)
    }
  }

  return (
    <div style={{ maxWidth: 880, margin: '0 auto', padding: '24px 16px 48px', display: 'grid', gap: 20 }}>
      <PageHeader
        breadcrumb="OceVie / Hồ sơ"
        title="Hồ sơ hành khách"
        description={`Tài khoản: ${session.identity.username}`}
      />

      {loading ? (
        <Loading label="Đang tải hồ sơ cá nhân…" />
      ) : error || !profile ? (
        <Notice tone="error" title="Không thể tải hồ sơ">
          <p style={{ margin: '0 0 8px' }}>{error ?? 'Chưa có dữ liệu hồ sơ.'}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      ) : (
        <>
          <Panel title="Thông tin cá nhân">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
              {profile.normalizedPhone && <Badge label={`SĐT: ${profile.normalizedPhone}`} tone={profile.phoneVerified ? 'success' : 'neutral'} />}
              <Badge label={profile.phoneVerified ? 'Đã xác minh SĐT' : 'Chưa xác minh SĐT'} tone={profile.phoneVerified ? 'success' : 'warning'} />
            </div>

            {saveMessage && <Notice tone="success" title="Cập nhật thành công">{saveMessage}</Notice>}
            {saveError && <Notice tone="error" title="Chưa thể lưu hồ sơ">{saveError}</Notice>}

            <form onSubmit={handleSaveProfile} noValidate style={{ display: 'grid', gap: 12, marginTop: 12 }}>
              <Field htmlFor="cc-prof-name" label="Họ và tên">
                <input id="cc-prof-name" type="text" value={fullName} onChange={e => setFullName(e.target.value)} disabled={saving} />
              </Field>
              <Field htmlFor="cc-prof-dob" label="Ngày sinh (dd/MM/yyyy)" hint="Định dạng ngày/tháng/năm, không quy đổi theo múi giờ.">
                <CleanCoreDateInput id="cc-prof-dob" value={dateOfBirth} onChangeIso={setDateOfBirth} disabled={saving} />
              </Field>
              <Field htmlFor="cc-prof-nat" label="Quốc tịch">
                <select id="cc-prof-nat" value={nationality} onChange={e => setNationality(e.target.value)} disabled={saving}>
                  <option value="">Chưa chọn quốc tịch</option>
                  {CLEAN_CORE_COUNTRIES.map(c => (
                    <option key={c.code} value={c.code}>{c.label} ({c.code})</option>
                  ))}
                  {nationality && !CLEAN_CORE_COUNTRIES.some(c => c.code === nationality) && (
                    <option value={nationality}>{nationality}</option>
                  )}
                </select>
              </Field>
              <Field htmlFor="cc-prof-email" label="Email cá nhân">
                <input id="cc-prof-email" type="email" value={personalEmail} onChange={e => setPersonalEmail(e.target.value)} disabled={saving} />
              </Field>
              <div>
                <Button type="submit" tone="primary" autoWidth busy={saving}>
                  {saving ? 'Đang lưu…' : 'Lưu thay đổi'}
                </Button>
              </div>
            </form>
          </Panel>

          <Panel title="Đổi mật khẩu">
            {pwMessage && <Notice tone="success" title="Thành công">{pwMessage}</Notice>}
            {pwError && <Notice tone="error" title="Không thể đổi mật khẩu">{pwError}</Notice>}
            <form onSubmit={handleChangePassword} noValidate style={{ display: 'grid', gap: 12, marginTop: 12 }}>
              <Field htmlFor="cc-pw-current" label="Mật khẩu hiện tại *">
                <input id="cc-pw-current" type="password" autoComplete="current-password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} disabled={pwBusy} />
              </Field>
              <Field htmlFor="cc-pw-new" label="Mật khẩu mới (tối thiểu 12 ký tự) *">
                <input id="cc-pw-new" type="password" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} disabled={pwBusy} />
              </Field>
              <Field htmlFor="cc-pw-confirm" label="Xác nhận mật khẩu mới *">
                <input id="cc-pw-confirm" type="password" autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} disabled={pwBusy} />
              </Field>
              <div>
                <Button type="submit" tone="secondary" autoWidth busy={pwBusy}>
                  {pwBusy ? 'Đang cập nhật…' : 'Cập nhật mật khẩu'}
                </Button>
              </div>
            </form>
          </Panel>
        </>
      )}
    </div>
  )
}

export function CleanCoreCustomerNotAvailablePage() {
  return (
    <div style={{ maxWidth: '720px', margin: '48px auto', padding: '0 16px' }}>
      <Panel>
        <PageHeader breadcrumb="OceVie" title="Trang không khả dụng" description="Nội dung hiện chưa mở" />
        <Notice tone="warning" title="Nội dung chưa sẵn sàng">
          Đường dẫn bạn truy cập hiện chưa có sẵn trên OceVie. Vui lòng quay về trang chủ.
        </Notice>
        <div style={{ marginTop: '16px' }}>
          <Link to="/">Quay về trang chủ OceVie</Link>
        </div>
      </Panel>
    </div>
  )
}
