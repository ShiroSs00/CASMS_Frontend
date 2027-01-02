import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useBlocker, useLocation, useNavigate, useSearchParams } from 'react-router'
import { Badge, BrandLogo, Button, CleanCoreDateInput, Field, Loading, Modal, Notice, PageHeader, Panel, PasswordInput } from '@/shared/ui'
import { CLEAN_CORE_COUNTRIES } from '@/shared/lib/clean-core-countries'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { getCleanCoreAccessToken } from '@/shared/api/clean-core-session'
import {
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
  validateCustomerLoginInput,
  validateCustomerRegisterInput,
  validatePasswordStrength,
  validatePhoneInput,
  type CustomerProfileView,
} from './clean-core-customer-iam'
import { useCleanCoreCustomerAuth } from './clean-core-customer-context'
import { isValidRealCalendarDate, todayIctIsoDate } from '@/shared/lib/clean-core-date-input'
import styles from '../CustomerLoginPage.module.css'

const DEFAULT_BOOKING_TITLE = 'OceVie — Đặt chuyến du thuyền'

function passwordLengthHint(value: string): string {
  if (value.length === 0) return 'Tối thiểu 12 ký tự.'
  if (value.length < 12) return `Đã nhập ${value.length}/12 ký tự (cần thêm ${12 - value.length} ký tự).`
  return `Đạt độ dài tối thiểu (${value.length} ký tự).`
}

function passwordConfirmHint(password: string, confirmation: string): string | undefined {
  if (confirmation.length === 0) return undefined
  return confirmation === password ? 'Đã khớp với mật khẩu mới.' : 'Chưa khớp với mật khẩu mới.'
}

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
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (status === 'restoring') {
    return (
      <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: '460px' }}>
          <Panel>
            <Loading label="Đang kiểm tra phiên đăng nhập…" />
          </Panel>
        </div>
      </main>
    )
  }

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
          <Link to="/" aria-label="Về trang chủ OceVie" style={{ display: 'inline-block', textDecoration: 'none' }}>
            <BrandLogo />
          </Link>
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
                maxLength={100}
                placeholder="Tên đăng nhập hoặc SĐT"
                value={username}
                onChange={e => {
                  setUsername(e.target.value)
                  if (fieldErrors.username) setFieldErrors(prev => ({ ...prev, username: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
              />
            </Field>

            <Field htmlFor="cc-cust-login-password" label="Mật khẩu *" error={fieldErrors.password}>
              <PasswordInput
                id="cc-cust-login-password"
                autoComplete="current-password"
                value={password}
                onChange={e => {
                  setPassword(e.target.value)
                  if (fieldErrors.password) setFieldErrors(prev => ({ ...prev, password: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
              />
            </Field>

            <div style={{ paddingTop: '4px' }}>
              <Button type="submit" fullWidth disabled={submitting} busy={submitting}>
                {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </Button>
            </div>
          </form>

          <div style={{ marginTop: '16px', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px 16px', fontSize: '0.875rem' }}>
            {(() => {
              const rawNext = searchParams.get('next')
              const safeNextParam = rawNext ? `?next=${encodeURIComponent(safeCleanCoreCustomerNextPath(rawNext))}` : ''
              return (
                <>
                  <Link to={`/register${safeNextParam}`}>Đăng ký tài khoản</Link>
                  <Link to={`/activate${safeNextParam}`}>Kích hoạt tài khoản</Link>
                  <Link to={`/forgot-password${safeNextParam}`}>Quên mật khẩu</Link>
                  <Link to="/cruises">Khám phá chuyến</Link>
                </>
              )
            })()}
          </div>
        </Panel>
      </div>
    </main>
  )
}

export function CleanCoreCustomerRegisterPage() {
  useDocumentTitle('Đăng ký tài khoản — OceVie')
  const { status, session } = useCleanCoreCustomerAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const rawNext = searchParams.get('next')
  const safeNextPath = safeCleanCoreCustomerNextPath(rawNext)
  const safeNextQuery = rawNext ? `&next=${encodeURIComponent(safeNextPath)}` : ''
  const loginLink = rawNext ? `/login?next=${encodeURIComponent(safeNextPath)}` : '/login'
  const activateLink = rawNext ? `/activate?next=${encodeURIComponent(safeNextPath)}` : '/activate'
  const forgotLink = rawNext ? `/forgot-password?next=${encodeURIComponent(safeNextPath)}` : '/forgot-password'
  const [mode, setMode] = useState<'phone' | 'username'>('phone')
  const [username, setUsername] = useState('')
  const [phone, setPhone] = useState('')
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; phone?: string; fullName?: string; password?: string; confirmation?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [phoneConflict, setPhoneConflict] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  if (status === 'restoring') {
    return (
      <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: '460px' }}>
          <Panel>
            <Loading label="Đang kiểm tra phiên đăng nhập…" />
          </Panel>
        </div>
      </main>
    )
  }

  if (status === 'authenticated' && session) {
    return <Navigate to={safeNextPath} replace />
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    setSubmitError(null)
    setPhoneConflict(false)

    if (mode === 'username') {
      const errors = validateCustomerRegisterInput(username, password, confirmation)
      setFieldErrors(errors)
      if (errors.username || errors.password || errors.confirmation) return
      setSubmitting(true)
      try {
        await registerCleanCorePassenger({ username, password })
        navigate(`/login?registered=1${safeNextQuery}`, { replace: true })
      } catch (err) {
        setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Đăng ký chưa thành công. Vui lòng thử lại.')
      } finally {
        setSubmitting(false)
      }
      return
    }

    const phoneErr = validatePhoneInput(phone)
    const trimmedFullName = fullName.trim()
    const fullNameErr = trimmedFullName.length > 200 ? 'Họ và tên không được vượt quá 200 ký tự.' : undefined
    const passErr = validatePasswordStrength(password)
    const confirmErr = !confirmation ? 'Vui lòng nhập lại mật khẩu.' : confirmation !== password ? 'Mật khẩu xác nhận chưa khớp.' : undefined
    setFieldErrors({ phone: phoneErr, fullName: fullNameErr, password: passErr, confirmation: confirmErr })
    if (phoneErr || fullNameErr || passErr || confirmErr) return

    setSubmitting(true)
    try {
      await registerCleanCorePassengerByPhone({ phone, password, fullName })
      navigate(`/login?registered=1${safeNextQuery}`, { replace: true })
    } catch (err) {
      setPhoneConflict(err instanceof CleanCoreApiError && err.status === 409)
      setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Đăng ký bằng số điện thoại chưa thành công.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: '460px' }}>
        <Panel>
          <Link to="/" aria-label="Về trang chủ OceVie" style={{ display: 'inline-block', textDecoration: 'none' }}>
            <BrandLogo />
          </Link>
          <h1>Đăng ký tài khoản hành khách</h1>
          <p>Tạo tài khoản hành khách mới với mật khẩu tối thiểu 12 ký tự.</p>

          <div className={styles.authTabs} role="tablist" aria-label="Phương thức đăng ký">
            <button
              id="cc-reg-tab-phone"
              type="button"
              role="tab"
              aria-selected={mode === 'phone'}
              tabIndex={mode === 'phone' ? 0 : -1}
              className={styles.authTab}
              onClick={() => { setMode('phone'); setFieldErrors({}); setSubmitError(null) }}
              onKeyDown={e => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'End') {
                  e.preventDefault()
                  setMode('username')
                  setFieldErrors({})
                  setSubmitError(null)
                  document.getElementById('cc-reg-tab-username')?.focus()
                }
              }}
            >
              Số điện thoại (Khuyên dùng)
            </button>
            <button
              id="cc-reg-tab-username"
              type="button"
              role="tab"
              aria-selected={mode === 'username'}
              tabIndex={mode === 'username' ? 0 : -1}
              className={styles.authTab}
              onClick={() => { setMode('username'); setFieldErrors({}); setSubmitError(null) }}
              onKeyDown={e => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home') {
                  e.preventDefault()
                  setMode('phone')
                  setFieldErrors({})
                  setSubmitError(null)
                  document.getElementById('cc-reg-tab-phone')?.focus()
                }
              }}
            >
              Tên đăng nhập
            </button>
          </div>
          <p className={styles.authHint}>
            {mode === 'phone'
              ? 'Đăng ký bằng số điện thoại giúp tự động nhận chuyến đi được đặt hộ, liên kết chuyến bằng mã đơn và khôi phục mật khẩu qua OTP.'
              : 'Tài khoản tên đăng nhập không gắn số điện thoại nên không tự động nhận chuyến đặt hộ, không liên kết chuyến bằng mã đơn qua OTP và không khôi phục mật khẩu qua OTP.'}
          </p>

          {submitError && (
            <Notice tone="error" title="Không thể đăng ký">
              <p style={{ margin: 0 }}>{submitError}</p>
              {phoneConflict && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 14px', marginTop: '8px', fontSize: '0.875rem' }}>
                  <Link to={loginLink}>Đăng nhập ngay</Link>
                  <Link to={activateLink}>Kích hoạt bằng OTP</Link>
                  <Link to={forgotLink}>Quên mật khẩu</Link>
                </div>
              )}
            </Notice>
          )}

          <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '16px', marginTop: '16px' }}>
            {mode === 'username' ? (
              <Field htmlFor="cc-cust-reg-username" label="Tên đăng nhập *" error={fieldErrors.username}>
                <input
                  id="cc-cust-reg-username"
                  type="text"
                  autoComplete="username"
                  maxLength={100}
                  value={username}
                  onChange={e => {
                    setUsername(e.target.value)
                    if (fieldErrors.username) setFieldErrors(prev => ({ ...prev, username: undefined }))
                    if (submitError) setSubmitError(null)
                  }}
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
                    maxLength={40}
                    placeholder="0901234567"
                    value={phone}
                    onChange={e => {
                      setPhone(e.target.value)
                      if (fieldErrors.phone) setFieldErrors(prev => ({ ...prev, phone: undefined }))
                      if (submitError) setSubmitError(null)
                      if (phoneConflict) setPhoneConflict(false)
                    }}
                    disabled={submitting}
                  />
                </Field>
                <Field htmlFor="cc-cust-reg-fullname" label="Họ và tên (không bắt buộc)" error={fieldErrors.fullName}>
                  <input
                    id="cc-cust-reg-fullname"
                    type="text"
                    autoComplete="name"
                    maxLength={200}
                    value={fullName}
                    onChange={e => {
                      setFullName(e.target.value)
                      if (fieldErrors.fullName) setFieldErrors(prev => ({ ...prev, fullName: undefined }))
                      if (submitError) setSubmitError(null)
                    }}
                    disabled={submitting}
                  />
                </Field>
              </>
            )}

            <Field
              htmlFor="cc-cust-reg-password"
              label="Mật khẩu (tối thiểu 12 ký tự) *"
              hint={passwordLengthHint(password)}
              error={fieldErrors.password}
            >
              <PasswordInput
                id="cc-cust-reg-password"
                autoComplete="new-password"
                value={password}
                onChange={e => {
                  setPassword(e.target.value)
                  if (fieldErrors.password) setFieldErrors(prev => ({ ...prev, password: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
              />
            </Field>

            <Field
              htmlFor="cc-cust-reg-confirm"
              label="Xác nhận mật khẩu *"
              hint={passwordConfirmHint(password, confirmation)}
              error={fieldErrors.confirmation}
            >
              <PasswordInput
                id="cc-cust-reg-confirm"
                autoComplete="new-password"
                value={confirmation}
                onChange={e => {
                  setConfirmation(e.target.value)
                  if (fieldErrors.confirmation) setFieldErrors(prev => ({ ...prev, confirmation: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
                showLabel="Hiện mật khẩu xác nhận"
                hideLabel="Ẩn mật khẩu xác nhận"
              />
            </Field>

            <Button type="submit" disabled={submitting} busy={submitting}>
              {submitting ? 'Đang tạo tài khoản...' : 'Đăng ký'}
            </Button>
          </form>

          <div style={{ marginTop: '16px', display: 'grid', gap: '8px', fontSize: '0.875rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px 16px' }}>
              <span>Đã có tài khoản? <Link to={loginLink}>Đăng nhập</Link></span>
              <Link to="/cruises">Khám phá chuyến</Link>
            </div>
            <div>
              Đã được người thân đặt hộ? <Link to={activateLink}>Kích hoạt tài khoản bằng OTP</Link>
            </div>
          </div>
        </Panel>
      </div>
    </main>
  )
}

export function CleanCoreCustomerActivatePage() {
  useDocumentTitle('Kích hoạt tài khoản — OceVie')
  const { status, session } = useCleanCoreCustomerAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const rawNext = searchParams.get('next')
  const safeNextPath = safeCleanCoreCustomerNextPath(rawNext)
  const safeNextQuery = rawNext ? `&next=${encodeURIComponent(safeNextPath)}` : ''
  const loginLink = rawNext ? `/login?next=${encodeURIComponent(safeNextPath)}` : '/login'
  const [hadLegacyHashToken] = useState(() => Boolean(peekCleanCorePassengerActivationToken(window)))
  const [phone, setPhone] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ phone?: string; otpCode?: string; password?: string; confirmation?: string }>({})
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

  if (status === 'restoring') {
    return (
      <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: '460px' }}>
          <Panel>
            <Loading label="Đang kiểm tra phiên đăng nhập…" />
          </Panel>
        </div>
      </main>
    )
  }

  if (status === 'authenticated' && session) {
    return <Navigate to={safeNextPath} replace />
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    setSubmitError(null)

    const phoneErr = validatePhoneInput(phone)
    const trimmedOtp = otpCode.trim()
    const otpErr = !trimmedOtp
      ? 'Vui lòng nhập mã OTP kích hoạt.'
      : trimmedOtp.length > 16
        ? 'Mã OTP tối đa 16 ký tự.'
        : undefined
    const passErr = validatePasswordStrength(password, 'Mật khẩu mới')
    const confirmErr = !confirmation ? 'Vui lòng nhập lại mật khẩu mới.' : confirmation !== password ? 'Mật khẩu xác nhận chưa khớp.' : undefined
    setFieldErrors({ phone: phoneErr, otpCode: otpErr, password: passErr, confirmation: confirmErr })
    if (phoneErr || otpErr || passErr || confirmErr) return

    setSubmitting(true)
    try {
      await activateCleanCorePassengerByPhone({ phone, otpCode: trimmedOtp, password })
      navigate(`/login?activated=1${safeNextQuery}`, { replace: true })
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
          <Link to="/" aria-label="Về trang chủ OceVie" style={{ display: 'inline-block', textDecoration: 'none' }}>
            <BrandLogo />
          </Link>
          <h1>Kích hoạt tài khoản hành khách</h1>
          <p>Thiết lập mật khẩu mới (tối thiểu 12 ký tự) bằng mã OTP gửi về số điện thoại đã đăng ký.</p>

          {hadLegacyHashToken && (
            <Notice tone="info" title="Kích hoạt bằng OTP số điện thoại">
              Tài khoản hành khách sử dụng mã OTP gửi tới số điện thoại đã đặt chỗ để kích hoạt. Nếu bạn là nhân sự hoặc đối tác, vui lòng mở cổng vận hành OceVie.
            </Notice>
          )}
          {resendInfo && <Notice tone="info" title="Yêu cầu đã được tiếp nhận">{resendInfo}</Notice>}
          {submitError && (
            <Notice tone="error" title="Kích hoạt chưa thành công">
              {submitError}
            </Notice>
          )}

          <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '16px', marginTop: '16px' }}>
            <Field htmlFor="cc-cust-act-phone" label="Số điện thoại *" error={fieldErrors.phone}>
              <input
                id="cc-cust-act-phone"
                type="tel"
                autoComplete="tel"
                maxLength={40}
                value={phone}
                onChange={e => {
                  setPhone(e.target.value)
                  if (fieldErrors.phone) setFieldErrors(prev => ({ ...prev, phone: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
              />
            </Field>
            <Field htmlFor="cc-cust-act-otp" label="Mã OTP kích hoạt tài khoản *" error={fieldErrors.otpCode}>
              <input
                id="cc-cust-act-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={16}
                value={otpCode}
                onChange={e => {
                  setOtpCode(e.target.value)
                  if (fieldErrors.otpCode) setFieldErrors(prev => ({ ...prev, otpCode: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
              />
            </Field>

            <Field
              htmlFor="cc-cust-act-password"
              label="Mật khẩu mới (tối thiểu 12 ký tự) *"
              hint={passwordLengthHint(password)}
              error={fieldErrors.password}
            >
              <PasswordInput
                id="cc-cust-act-password"
                autoComplete="new-password"
                value={password}
                onChange={e => {
                  setPassword(e.target.value)
                  if (fieldErrors.password) setFieldErrors(prev => ({ ...prev, password: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
                showLabel="Hiện mật khẩu mới"
                hideLabel="Ẩn mật khẩu mới"
              />
            </Field>

            <Field
              htmlFor="cc-cust-act-confirm"
              label="Xác nhận mật khẩu mới *"
              hint={passwordConfirmHint(password, confirmation)}
              error={fieldErrors.confirmation}
            >
              <PasswordInput
                id="cc-cust-act-confirm"
                autoComplete="new-password"
                value={confirmation}
                onChange={e => {
                  setConfirmation(e.target.value)
                  if (fieldErrors.confirmation) setFieldErrors(prev => ({ ...prev, confirmation: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
                showLabel="Hiện mật khẩu xác nhận"
                hideLabel="Ẩn mật khẩu xác nhận"
              />
            </Field>

            <div style={{ display: 'grid', gap: 10 }}>
              <Button type="submit" disabled={submitting} busy={submitting}>
                {submitting ? 'Đang kích hoạt...' : 'Kích hoạt tài khoản'}
              </Button>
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
            </div>
          </form>

          <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px 16px', fontSize: '0.875rem' }}>
            <Link to={loginLink}>Quay lại trang đăng nhập</Link>
            <Link to="/cruises">Khám phá chuyến</Link>
          </div>
        </Panel>
      </div>
    </main>
  )
}

export function CleanCoreCustomerForgotPasswordPage() {
  useDocumentTitle('Khôi phục mật khẩu — OceVie')
  const { status, session } = useCleanCoreCustomerAuth()
  const [searchParams] = useSearchParams()
  const rawNext = searchParams.get('next')
  const safeNextPath = safeCleanCoreCustomerNextPath(rawNext)
  const nextQueryOnly = rawNext ? `?next=${encodeURIComponent(safeNextPath)}` : ''
  const [phone, setPhone] = useState('')
  const [phoneError, setPhoneError] = useState<string | undefined>()
  const [submitting, setSubmitting] = useState(false)
  const [cooldownSec, setCooldownSec] = useState(0)
  const [resultMsg, setResultMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (cooldownSec <= 0) return
    const timer = window.setInterval(() => {
      setCooldownSec(sec => (sec <= 1 ? 0 : sec - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldownSec])

  if (status === 'restoring') {
    return (
      <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: '460px' }}>
          <Panel>
            <Loading label="Đang kiểm tra phiên đăng nhập…" />
          </Panel>
        </div>
      </main>
    )
  }

  if (status === 'authenticated' && session) {
    return <Navigate to={safeNextPath} replace />
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting || cooldownSec > 0) return
    const err = validatePhoneInput(phone)
    setPhoneError(err)
    setError(null)
    if (err) return
    setSubmitting(true)
    try {
      const res = await requestCleanCoreForgotPassword({ phone })
      setResultMsg(res.message)
      setCooldownSec(60)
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
          <Link to="/" aria-label="Về trang chủ OceVie" style={{ display: 'inline-block', textDecoration: 'none' }}>
            <BrandLogo />
          </Link>
          <h1>Khôi phục mật khẩu</h1>
          <p>Nhập số điện thoại đã đăng ký để nhận mã OTP khôi phục mật khẩu.</p>
          <p className={styles.authHint}>
            Khôi phục mật khẩu qua OTP áp dụng cho tài khoản đã đăng ký hoặc gắn số điện thoại. Nếu bạn dùng tài khoản tên đăng nhập chưa có số điện thoại, vui lòng liên hệ bộ phận hỗ trợ OceVie.
          </p>

          {resultMsg && (
            <Notice tone="info" title="Yêu cầu đã được tiếp nhận">
              <p style={{ margin: '0 0 8px' }}>{resultMsg}</p>
              <Link to={`/reset-password${nextQueryOnly}`} state={{ phone: phone.trim() }}>
                Tiếp tục nhập mã khôi phục mật khẩu
              </Link>
            </Notice>
          )}
          {error && <Notice tone="error" title="Không thể gửi yêu cầu">{error}</Notice>}

          <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '16px', marginTop: '16px' }}>
            <Field htmlFor="cc-forgot-phone" label="Số điện thoại *" error={phoneError}>
              <input
                id="cc-forgot-phone"
                type="tel"
                autoComplete="tel"
                maxLength={40}
                value={phone}
                onChange={e => {
                  setPhone(e.target.value)
                  if (phoneError) setPhoneError(undefined)
                  if (error) setError(null)
                }}
                disabled={submitting}
              />
            </Field>
            <Button type="submit" disabled={submitting || cooldownSec > 0} busy={submitting}>
              {submitting
                ? 'Đang gửi yêu cầu…'
                : cooldownSec > 0
                  ? `Gửi lại mã sau ${cooldownSec}s`
                  : 'Gửi mã khôi phục mật khẩu'}
            </Button>
          </form>

          <div style={{ marginTop: 16, display: 'flex', gap: '8px 16px', flexWrap: 'wrap', fontSize: '0.875rem' }}>
            <Link to={`/reset-password${nextQueryOnly}`} state={phone.trim() ? { phone: phone.trim() } : undefined}>Đã có mã khôi phục?</Link>
            <Link to={`/login${nextQueryOnly}`}>Quay lại đăng nhập</Link>
            <Link to="/cruises">Khám phá chuyến</Link>
          </div>
        </Panel>
      </div>
    </main>
  )
}

export function CleanCoreCustomerResetPasswordPage() {
  useDocumentTitle('Đặt lại mật khẩu — OceVie')
  const { status, session } = useCleanCoreCustomerAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const rawNext = searchParams.get('next')
  const safeNextPath = safeCleanCoreCustomerNextPath(rawNext)
  const safeNextAmp = rawNext ? `&next=${encodeURIComponent(safeNextPath)}` : ''
  const loginLink = rawNext ? `/login?next=${encodeURIComponent(safeNextPath)}` : '/login'
  const initialPhone =
    location.state && typeof (location.state as { phone?: unknown }).phone === 'string'
      ? (location.state as { phone: string }).phone
      : ''
  const [phone, setPhone] = useState(initialPhone)
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ phone?: string; code?: string; newPassword?: string; confirm?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [resendInfo, setResendInfo] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [resending, setResending] = useState(false)
  const [resendCooldownSec, setResendCooldownSec] = useState(0)

  useEffect(() => {
    if (resendCooldownSec <= 0) return
    const timer = window.setInterval(() => {
      setResendCooldownSec(sec => (sec <= 1 ? 0 : sec - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendCooldownSec])

  if (status === 'restoring') {
    return (
      <main className={styles.page} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: '460px' }}>
          <Panel>
            <Loading label="Đang kiểm tra phiên đăng nhập…" />
          </Panel>
        </div>
      </main>
    )
  }

  if (status === 'authenticated' && session) {
    return <Navigate to={safeNextPath} replace />
  }

  async function handleResendOtp() {
    if (resending || resendCooldownSec > 0) return
    const phoneErr = validatePhoneInput(phone)
    setErrors(prev => ({ ...prev, phone: phoneErr }))
    setSubmitError(null)
    setResendInfo(null)
    if (phoneErr) return
    setResending(true)
    try {
      const res = await requestCleanCoreForgotPassword({ phone })
      setResendInfo(res.message)
      setResendCooldownSec(60)
    } catch (err) {
      setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Chưa thể gửi lại mã khôi phục OTP.')
    } finally {
      setResending(false)
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting) return
    const phoneErr = validatePhoneInput(phone)
    const trimmedCode = code.trim()
    const codeErr = !trimmedCode
      ? 'Vui lòng nhập mã khôi phục OTP.'
      : trimmedCode.length > 16
        ? 'Mã OTP tối đa 16 ký tự.'
        : undefined
    const passErr = validatePasswordStrength(newPassword, 'Mật khẩu mới')
    const confirmErr = !confirm ? 'Vui lòng nhập lại mật khẩu mới.' : confirm !== newPassword ? 'Mật khẩu xác nhận chưa khớp.' : undefined
    setErrors({ phone: phoneErr, code: codeErr, newPassword: passErr, confirm: confirmErr })
    setSubmitError(null)
    if (phoneErr || codeErr || passErr || confirmErr) return

    setSubmitting(true)
    try {
      await resetCleanCorePassword({ phone, code: trimmedCode, newPassword })
      navigate(`/login?reset=1${safeNextAmp}`, { replace: true })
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
          <Link to="/" aria-label="Về trang chủ OceVie" style={{ display: 'inline-block', textDecoration: 'none' }}>
            <BrandLogo />
          </Link>
          <h1>Đặt lại mật khẩu</h1>
          <p>Nhập mã OTP khôi phục mật khẩu và thiết lập mật khẩu mới (tối thiểu 12 ký tự).</p>

          {submitError && <Notice tone="error" title="Không thể đặt lại mật khẩu">{submitError}</Notice>}
          {resendInfo && <Notice tone="info" title="Đã gửi lại yêu cầu OTP">{resendInfo}</Notice>}

          <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '16px', marginTop: '16px' }}>
            <Field htmlFor="cc-reset-phone" label="Số điện thoại *" error={errors.phone}>
              <input
                id="cc-reset-phone"
                type="tel"
                autoComplete="tel"
                maxLength={40}
                value={phone}
                onChange={e => {
                  setPhone(e.target.value)
                  if (errors.phone) setErrors(prev => ({ ...prev, phone: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
              />
            </Field>
            <Field htmlFor="cc-reset-code" label="Mã OTP khôi phục mật khẩu *" error={errors.code}>
              <input
                id="cc-reset-code"
                type="text"
                inputMode="numeric"
                maxLength={16}
                value={code}
                onChange={e => {
                  setCode(e.target.value)
                  if (errors.code) setErrors(prev => ({ ...prev, code: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
              />
            </Field>
            <Field
              htmlFor="cc-reset-pass"
              label="Mật khẩu mới (tối thiểu 12 ký tự) *"
              hint={passwordLengthHint(newPassword)}
              error={errors.newPassword}
            >
              <PasswordInput
                id="cc-reset-pass"
                autoComplete="new-password"
                value={newPassword}
                onChange={e => {
                  setNewPassword(e.target.value)
                  if (errors.newPassword) setErrors(prev => ({ ...prev, newPassword: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
                showLabel="Hiện mật khẩu mới"
                hideLabel="Ẩn mật khẩu mới"
              />
            </Field>
            <Field
              htmlFor="cc-reset-confirm"
              label="Xác nhận mật khẩu mới *"
              hint={passwordConfirmHint(newPassword, confirm)}
              error={errors.confirm}
            >
              <PasswordInput
                id="cc-reset-confirm"
                autoComplete="new-password"
                value={confirm}
                onChange={e => {
                  setConfirm(e.target.value)
                  if (errors.confirm) setErrors(prev => ({ ...prev, confirm: undefined }))
                  if (submitError) setSubmitError(null)
                }}
                disabled={submitting}
                showLabel="Hiện mật khẩu xác nhận"
                hideLabel="Ẩn mật khẩu xác nhận"
              />
            </Field>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <Button type="submit" disabled={submitting} busy={submitting}>
                {submitting ? 'Đang cập nhật…' : 'Đặt lại mật khẩu'}
              </Button>
              <Button
                type="button"
                tone="secondary"
                autoWidth
                disabled={submitting || resending || resendCooldownSec > 0}
                busy={resending}
                onClick={handleResendOtp}
              >
                {resending
                  ? 'Đang gửi lại…'
                  : resendCooldownSec > 0
                    ? `Gửi lại mã sau ${resendCooldownSec}s`
                    : 'Gửi lại mã OTP'}
              </Button>
            </div>
          </form>

          <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px 16px', fontSize: '0.875rem' }}>
            <Link to={loginLink}>Quay lại đăng nhập</Link>
            <Link to="/cruises">Khám phá chuyến</Link>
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
  const [profileFieldErrors, setProfileFieldErrors] = useState<{
    fullName?: string
    dateOfBirth?: string
    personalEmail?: string
  }>({})
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pwFieldErrors, setPwFieldErrors] = useState<{
    currentPassword?: string
    newPassword?: string
    confirmPassword?: string
  }>({})
  const [pwBusy, setPwBusy] = useState(false)
  const [pwMessage, setPwMessage] = useState<string | null>(null)
  const [pwError, setPwError] = useState<string | null>(null)
  const [passwordChangedRedirect, setPasswordChangedRedirect] = useState(false)

  const requestKey = `${session?.identity.id ?? 'anon'}|${reloadTick}`
  const loading = status === 'authenticated' && session !== null && settledKey !== requestKey

  const isProfileDirty = Boolean(
    profile && (
      fullName.trim() !== (profile.fullName ?? '').trim()
      || dateOfBirth.trim() !== (profile.dateOfBirth ?? '').trim()
      || nationality.trim().toUpperCase() !== (profile.nationality ?? '').trim().toUpperCase()
      || personalEmail.trim() !== (profile.personalEmail ?? '').trim()
    ),
  )

  const blocker = useBlocker(() => {
    if (!getCleanCoreAccessToken()) return false
    return status === 'authenticated' && session !== null && isProfileDirty && !saving && !passwordChangedRedirect
  })

  useEffect(() => {
    if (!isProfileDirty || saving || passwordChangedRedirect) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isProfileDirty, passwordChangedRedirect, saving])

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
        setProfileFieldErrors({})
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

  if (status === 'restoring') {
    return (
      <div style={{ maxWidth: 880, margin: '48px auto', padding: '0 16px' }}>
        <Loading label="Đang khôi phục phiên đăng nhập…" />
      </div>
    )
  }

  if (status !== 'authenticated' || !session) {
    return <Navigate to={passwordChangedRedirect ? '/login?passwordChanged=1' : '/login?next=%2Fprofile'} replace />
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault()
    if (!profile || saving || !isProfileDirty) return
    setSaveError(null)
    setSaveMessage(null)
    const nextFieldErrors: { fullName?: string; dateOfBirth?: string; personalEmail?: string } = {}
    const trimmedName = fullName.trim()
    if (trimmedName && trimmedName.length > 200) {
      nextFieldErrors.fullName = 'Họ và tên không được vượt quá 200 ký tự.'
    }
    const trimmedDob = dateOfBirth.trim()
    if (trimmedDob) {
      if (trimmedDob.startsWith('PARTIAL:') || trimmedDob.startsWith('INVALID:') || !isValidRealCalendarDate(trimmedDob)) {
        nextFieldErrors.dateOfBirth = 'Ngày sinh chưa hợp lệ. Vui lòng nhập đầy đủ theo định dạng dd/MM/yyyy hoặc để trống.'
      } else if (trimmedDob > todayIctIsoDate()) {
        nextFieldErrors.dateOfBirth = 'Ngày sinh không được ở tương lai.'
      }
    }
    const trimmedEmail = personalEmail.trim()
    if (trimmedEmail && (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(trimmedEmail) || trimmedEmail.length > 254)) {
      nextFieldErrors.personalEmail = 'Email cá nhân chưa đúng định dạng.'
    }
    setProfileFieldErrors(nextFieldErrors)
    if (nextFieldErrors.fullName || nextFieldErrors.dateOfBirth || nextFieldErrors.personalEmail) {
      return
    }
    setSaving(true)
    try {
      const updated = await updateCleanCoreCustomerProfile({
        body: {
          revision: profile.revision,
          fullName: trimmedName || null,
          dateOfBirth: trimmedDob || null,
          nationality: nationality.trim().toUpperCase() || null,
          personalEmail: trimmedEmail || null,
        },
      })
      setProfile(updated)
      setFullName(updated.fullName ?? '')
      setDateOfBirth(updated.dateOfBirth ?? '')
      setNationality(updated.nationality ?? '')
      setPersonalEmail(updated.personalEmail ?? '')
      setProfileFieldErrors({})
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
    const nextPwErrors: {
      currentPassword?: string
      newPassword?: string
      confirmPassword?: string
    } = {}
    if (!currentPassword) {
      nextPwErrors.currentPassword = 'Vui lòng nhập mật khẩu hiện tại.'
    } else if (utf8ByteLength(currentPassword) > 72) {
      nextPwErrors.currentPassword = 'Mật khẩu hiện tại không đúng định dạng.'
    }
    const passErr = validatePasswordStrength(newPassword, 'Mật khẩu mới')
    if (passErr) {
      nextPwErrors.newPassword = passErr
    } else if (currentPassword && newPassword === currentPassword) {
      nextPwErrors.newPassword = 'Mật khẩu mới phải khác mật khẩu hiện tại.'
    }
    if (!confirmPassword) {
      nextPwErrors.confirmPassword = 'Vui lòng nhập lại mật khẩu mới.'
    } else if (newPassword !== confirmPassword) {
      nextPwErrors.confirmPassword = 'Mật khẩu xác nhận chưa khớp.'
    }
    setPwFieldErrors(nextPwErrors)
    if (nextPwErrors.currentPassword || nextPwErrors.newPassword || nextPwErrors.confirmPassword) {
      return
    }
    setPwBusy(true)
    try {
      await changeCleanCorePassword({ currentPassword, newPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPwFieldErrors({})
      setPasswordChangedRedirect(true)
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
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
              {profile.normalizedPhone ? (
                <>
                  <Badge label={`SĐT: ${profile.normalizedPhone}`} tone={profile.phoneVerified ? 'success' : 'neutral'} />
                  <Badge
                    label={profile.phoneVerified ? 'Đã xác minh SĐT' : 'SĐT chưa xác minh OTP'}
                    tone={profile.phoneVerified ? 'success' : 'neutral'}
                  />
                  {!profile.phoneVerified && (
                    <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary, #506777)' }}>
                      Không bắt buộc để đặt chuyến; SĐT sẽ tự động xác minh khi bạn kích hoạt hoặc nhận vé qua OTP.
                    </span>
                  )}
                </>
              ) : (
                <>
                  <Badge label="Tài khoản đăng nhập bằng tên người dùng" tone="neutral" />
                  <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary, #506777)' }}>
                    Tài khoản tên đăng nhập không gắn số điện thoại nên không thể tự nhận chuyến đặt hộ qua OTP. Nếu cần nhận vé được đặt hộ, vui lòng sử dụng tài khoản đăng ký/kích hoạt bằng số điện thoại hoặc liên hệ bộ phận hỗ trợ OceVie.
                  </span>
                </>
              )}
            </div>

            {saveMessage && <Notice tone="success" title="Cập nhật thành công">{saveMessage}</Notice>}
            {saveError && <Notice tone="error" title="Chưa thể lưu hồ sơ">{saveError}</Notice>}

            <form onSubmit={handleSaveProfile} noValidate style={{ display: 'grid', gap: 12, marginTop: 12 }}>
              <Field htmlFor="cc-prof-name" label="Họ và tên" error={profileFieldErrors.fullName}>
                <input
                  id="cc-prof-name"
                  type="text"
                  maxLength={200}
                  value={fullName}
                  onChange={e => {
                    setFullName(e.target.value)
                    if (profileFieldErrors.fullName) setProfileFieldErrors(prev => ({ ...prev, fullName: undefined }))
                    if (saveError) setSaveError(null)
                    if (saveMessage) setSaveMessage(null)
                  }}
                  disabled={saving}
                />
              </Field>
              <Field
                htmlFor="cc-prof-dob"
                label="Ngày sinh (dd/MM/yyyy)"
                hint="Định dạng ngày/tháng/năm, không quy đổi theo múi giờ."
                error={profileFieldErrors.dateOfBirth}
              >
                <CleanCoreDateInput
                  id="cc-prof-dob"
                  value={dateOfBirth}
                  onChangeIso={next => {
                    setDateOfBirth(next)
                    if (profileFieldErrors.dateOfBirth) setProfileFieldErrors(prev => ({ ...prev, dateOfBirth: undefined }))
                    if (saveError) setSaveError(null)
                    if (saveMessage) setSaveMessage(null)
                  }}
                  disabled={saving}
                />
              </Field>
              <Field htmlFor="cc-prof-nat" label="Quốc tịch">
                <select
                  id="cc-prof-nat"
                  value={nationality}
                  onChange={e => {
                    setNationality(e.target.value)
                    if (saveError) setSaveError(null)
                    if (saveMessage) setSaveMessage(null)
                  }}
                  disabled={saving}
                >
                  <option value="">Chưa chọn quốc tịch</option>
                  {CLEAN_CORE_COUNTRIES.map(c => (
                    <option key={c.code} value={c.code}>{c.label} ({c.code})</option>
                  ))}
                  {nationality && !CLEAN_CORE_COUNTRIES.some(c => c.code === nationality) && (
                    <option value={nationality}>{nationality}</option>
                  )}
                </select>
              </Field>
              <Field htmlFor="cc-prof-email" label="Email cá nhân" error={profileFieldErrors.personalEmail}>
                <input
                  id="cc-prof-email"
                  type="email"
                  maxLength={254}
                  value={personalEmail}
                  onChange={e => {
                    setPersonalEmail(e.target.value)
                    if (profileFieldErrors.personalEmail) setProfileFieldErrors(prev => ({ ...prev, personalEmail: undefined }))
                    if (saveError) setSaveError(null)
                    if (saveMessage) setSaveMessage(null)
                  }}
                  disabled={saving}
                />
              </Field>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                <Button type="submit" tone="primary" autoWidth disabled={!isProfileDirty || saving} busy={saving}>
                  {saving ? 'Đang lưu…' : 'Lưu thay đổi'}
                </Button>
                {!isProfileDirty && (
                  <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary, #506777)' }}>
                    Chưa có thay đổi mới so với hồ sơ đã lưu.
                  </span>
                )}
              </div>
            </form>
          </Panel>

          <Panel title="Đổi mật khẩu">
            {pwMessage && <Notice tone="success" title="Thành công">{pwMessage}</Notice>}
            {pwError && <Notice tone="error" title="Không thể đổi mật khẩu">{pwError}</Notice>}
            <form onSubmit={handleChangePassword} noValidate style={{ display: 'grid', gap: 12, marginTop: 12 }}>
              <Field htmlFor="cc-pw-current" label="Mật khẩu hiện tại *" error={pwFieldErrors.currentPassword}>
                <PasswordInput
                  id="cc-pw-current"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={e => {
                    setCurrentPassword(e.target.value)
                    if (pwFieldErrors.currentPassword) setPwFieldErrors(prev => ({ ...prev, currentPassword: undefined }))
                    if (pwError) setPwError(null)
                  }}
                  disabled={pwBusy}
                  showLabel="Hiện mật khẩu hiện tại"
                  hideLabel="Ẩn mật khẩu hiện tại"
                />
              </Field>
              <Field
                htmlFor="cc-pw-new"
                label="Mật khẩu mới (tối thiểu 12 ký tự) *"
                hint={passwordLengthHint(newPassword)}
                error={pwFieldErrors.newPassword}
              >
                <PasswordInput
                  id="cc-pw-new"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={e => {
                    setNewPassword(e.target.value)
                    if (pwFieldErrors.newPassword) setPwFieldErrors(prev => ({ ...prev, newPassword: undefined }))
                    if (pwError) setPwError(null)
                  }}
                  disabled={pwBusy}
                  showLabel="Hiện mật khẩu mới"
                  hideLabel="Ẩn mật khẩu mới"
                />
              </Field>
              <Field
                htmlFor="cc-pw-confirm"
                label="Xác nhận mật khẩu mới *"
                hint={passwordConfirmHint(newPassword, confirmPassword)}
                error={pwFieldErrors.confirmPassword}
              >
                <PasswordInput
                  id="cc-pw-confirm"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={e => {
                    setConfirmPassword(e.target.value)
                    if (pwFieldErrors.confirmPassword) setPwFieldErrors(prev => ({ ...prev, confirmPassword: undefined }))
                    if (pwError) setPwError(null)
                  }}
                  disabled={pwBusy}
                  showLabel="Hiện mật khẩu xác nhận"
                  hideLabel="Ẩn mật khẩu xác nhận"
                />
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
      {blocker.state === 'blocked' && (
        <Modal
          title="Rời khỏi trang khi chưa lưu thay đổi?"
          description="Thông tin cá nhân bạn vừa chỉnh sửa chưa được lưu lại."
          protectChanges={false}
          onClose={() => blocker.reset()}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, width: '100%' }}>
              <Button type="button" tone="secondary" autoWidth onClick={() => blocker.reset()}>
                Tiếp tục chỉnh sửa
              </Button>
              <Button type="button" tone="danger" autoWidth onClick={() => blocker.proceed()}>
                Bỏ thay đổi và rời trang
              </Button>
            </div>
          }
        >
          <p>Nếu rời khỏi trang lúc này, các chỉnh sửa trên hồ sơ cá nhân của bạn sẽ không được lưu.</p>
        </Modal>
      )}
    </div>
  )
}

export function CleanCoreCustomerNotAvailablePage() {
  useDocumentTitle('Trang không khả dụng — OceVie')
  const navigate = useNavigate()
  return (
    <div style={{ maxWidth: '720px', margin: '48px auto', padding: '0 16px' }}>
      <Panel>
        <PageHeader breadcrumb="OceVie" title="Trang không khả dụng" description="Nội dung hiện chưa mở" />
        <Notice tone="warning" title="Nội dung chưa sẵn sàng">
          Đường dẫn bạn truy cập hiện chưa có sẵn trên OceVie. Vui lòng quay về trang chủ.
        </Notice>
        <div style={{ marginTop: '16px' }}>
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/')}>
            Quay về trang chủ OceVie
          </Button>
        </div>
      </Panel>
    </div>
  )
}
