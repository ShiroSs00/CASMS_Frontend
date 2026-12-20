import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { Badge, Button, CleanCoreDateInput, Field, Loading, Notice, Panel } from '@/shared/ui'
import { CLEAN_CORE_COUNTRIES, getCleanCoreCountryLabel } from '@/shared/lib/clean-core-countries'
import { createIdempotencyAttempt } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  getPublicCruiseDetail,
  requestPublicCruiseQuote,
  type PublicCruiseDetail,
  type PublicCruiseQuoteResponse,
} from '../api/clean-core-public-booking-api'
import {
  buildBookingCreatePayload,
  createCleanCoreBooking,
  fingerprintBookingPayload,
  getCleanCoreBookingDetail,
} from '../api/clean-core-bookings-api'
import { getPassengerProfile, type PassengerProfileView } from '../api/clean-core-passenger-api'
import {
  buildBookingCreateRequestFromState,
  validateCheckoutForm,
  validatePassengerSlot,
  type PassengerFieldErrors,
} from '../lib/booking-selection'
import { formatDateTimeIct, formatLocalDateVn, formatVnd, maskEmail } from '../lib/clean-core-format'
import { useCleanCoreBookingSession } from '../state/booking-session-hooks'
import styles from './CleanCoreBooking.module.css'

type CheckoutStep = 'passengers' | 'review'

export function CleanCoreCheckoutPage({
  isAuthenticated,
  username,
}: {
  isAuthenticated: boolean
  username: string
}) {
  const { cruiseId } = useParams<{ cruiseId: string }>()
  const navigate = useNavigate()
  const { state, dispatch } = useCleanCoreBookingSession()

  const [step, setStep] = useState<CheckoutStep>('passengers')
  const [detail, setDetail] = useState<PublicCruiseDetail | null>(null)
  const [detailSettledKey, setDetailSettledKey] = useState('')
  const [detailError, setDetailError] = useState<string | null>(null)

  const [profile, setProfile] = useState<PassengerProfileView | null>(null)
  const [profileApplied, setProfileApplied] = useState(false)
  const [reviewedQuote, setReviewedQuote] = useState<PublicCruiseQuoteResponse | null>(state.quote)
  const [refreshingQuote, setRefreshingQuote] = useState(false)
  const [priceChangedNotice, setPriceChangedNotice] = useState<string | null>(null)

  const [passengerErrors, setPassengerErrors] = useState<Record<string, PassengerFieldErrors>>({})
  const [bookerEmailError, setBookerEmailError] = useState<string | undefined>(undefined)
  const [formSummaryError, setFormSummaryError] = useState<string | null>(null)
  const [collapsedSlots, setCollapsedSlots] = useState<ReadonlySet<string>>(() => new Set())

  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [ambiguousSubmit, setAmbiguousSubmit] = useState<{
    key: string
    fingerprint: string
    payload: NonNullable<ReturnType<typeof buildBookingCreateRequestFromState>>
  } | null>(null)
  const [createdPendingReadback, setCreatedPendingReadback] = useState<{
    bookingId: string
    bookingCode: string
    priceDiffNote: string | null
  } | null>(null)

  const idempotencyRef = useRef(createIdempotencyAttempt())

  // Ensure passenger slots exist
  useEffect(() => {
    if (state.cruiseId === cruiseId && state.rooms.length > 0) {
      dispatch({ type: 'SYNC_PASSENGER_SLOTS' })
    }
  }, [cruiseId, dispatch, state.cruiseId, state.rooms.length])

  const detailRequestKey = `${cruiseId ?? ''}|${isAuthenticated ? username : ''}`
  const loadingDetail = Boolean(cruiseId && isAuthenticated) && detailSettledKey !== detailRequestKey

  // Load cruise detail + optional profile for "Tôi cũng là hành khách"
  useEffect(() => {
    if (!cruiseId || !isAuthenticated) return
    const controller = new AbortController()
    getPublicCruiseDetail({ cruiseId, signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) {
          setDetail(res)
          setDetailError(null)
          setDetailSettledKey(detailRequestKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải thông tin chuyến du thuyền.')
        setDetailSettledKey(detailRequestKey)
      })

    getPassengerProfile({ signal: controller.signal })
      .then(p => {
        if (!controller.signal.aborted) setProfile(p)
      })
      .catch(() => {
        // Profile autofill is strictly optional
      })

    return () => controller.abort()
  }, [cruiseId, detailRequestKey, isAuthenticated])

  const detailedErrorItems = useMemo(() => {
    const items: { id: string; targetId?: string; text: string }[] = []
    if (formSummaryError) {
      items.push({ id: 'summary', text: formSummaryError })
    }
    if (bookerEmailError) {
      items.push({
        id: 'booker-email',
        targetId: 'cc-booker-email',
        text: `Liên hệ người đặt · Email: ${bookerEmailError}`,
      })
    }
    for (const room of state.rooms) {
      const roomPassengers = state.passengers.filter(p => p.cruiseCabinId === room.cruiseCabinId)
      roomPassengers.forEach((slot, idx) => {
        const errs = passengerErrors[slot.slotId]
        if (!errs) return
        const prefix = `Phòng ${room.cabinCode} · Hành khách ${idx + 1}`
        if (errs.fullName) {
          items.push({ id: `${slot.slotId}-name`, targetId: `${slot.slotId}-name`, text: `${prefix} · Họ và tên: ${errs.fullName}` })
        }
        if (errs.dateOfBirth) {
          items.push({ id: `${slot.slotId}-dob`, targetId: `${slot.slotId}-dob`, text: `${prefix} · Ngày sinh: ${errs.dateOfBirth}` })
        }
        if (errs.nationality) {
          items.push({ id: `${slot.slotId}-nat`, targetId: `${slot.slotId}-nat`, text: `${prefix} · Quốc tịch: ${errs.nationality}` })
        }
      })
    }
    return items
  }, [bookerEmailError, formSummaryError, passengerErrors, state.passengers, state.rooms])

  function focusErrorTarget(targetId?: string) {
    if (!targetId) return
    const slotMatch = /^(pax-slot-\d+)-/.exec(targetId)
    if (slotMatch && collapsedSlots.has(slotMatch[1])) {
      setCollapsedSlots(prev => {
        const next = new Set(prev)
        next.delete(slotMatch[1])
        return next
      })
      window.setTimeout(() => {
        const el = document.getElementById(targetId)
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el?.focus()
      }, 30)
      return
    }
    const el = document.getElementById(targetId)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el?.focus()
  }

  if (!cruiseId) {
    return <Navigate to="/cruises" replace />
  }

  if (!isAuthenticated) {
    return <Navigate to={`/login?next=${encodeURIComponent(`/cruises/${cruiseId}/checkout`)}`} replace />
  }

  if (state.cruiseId !== cruiseId || state.rooms.length === 0 || !state.servicePackageId) {
    return (
      <div className={styles.container}>
        <Notice tone="warning" title="Phiên chọn phòng chưa có dữ liệu">
          <p style={{ margin: '0 0 12px' }}>
            Lựa chọn phòng chỉ được lưu trong phiên trình duyệt hiện tại. Vui lòng quay lại trang chi tiết chuyến để chọn gói dịch vụ và phòng trước khi đặt chỗ.
          </p>
          <Button type="button" tone="primary" autoWidth onClick={() => navigate(`/cruises/${cruiseId}`, { replace: true })}>
            Quay lại chi tiết chuyến
          </Button>
        </Notice>
      </div>
    )
  }

  async function handleGoToReview(event: FormEvent) {
    event.preventDefault()
    if (!cruiseId || !state.servicePackageId) return
    const result = validateCheckoutForm(state)
    setPassengerErrors(result.passengerErrors)
    setBookerEmailError(result.bookerEmailError)
    setFormSummaryError(result.summaryError ?? null)
    setSubmitError(null)
    setPriceChangedNotice(null)
    if (!result.valid) {
      // Automatically expand any passenger cards that have validation errors
      setCollapsedSlots(prev => {
        const next = new Set(prev)
        for (const slotId of Object.keys(result.passengerErrors)) {
          next.delete(slotId)
        }
        return next
      })
      return
    }

    setRefreshingQuote(true)
    try {
      const freshQuote = await requestPublicCruiseQuote({
        cruiseId,
        body: {
          servicePackageId: state.servicePackageId,
          rooms: state.rooms.map(r => ({ cruiseCabinId: r.cruiseCabinId, passengerCount: r.passengerCount })),
        },
      })
      dispatch({ type: 'SET_QUOTE', quote: freshQuote, forVersion: state.selectionVersion })
      setReviewedQuote(freshQuote)
      setStep('review')
    } catch (err) {
      setFormSummaryError(err instanceof CleanCoreApiError ? err.message : 'Không thể kiểm tra lại báo giá trước khi xem lại.')
    } finally {
      setRefreshingQuote(false)
    }
  }

  async function executeCreateBooking(
    requestBody: NonNullable<ReturnType<typeof buildBookingCreateRequestFromState>>,
    retryKey?: string,
  ) {
    if (!cruiseId || submitting) return
    setSubmitting(true)
    setSubmitError(null)
    setPriceChangedNotice(null)

    try {
      // Re-check quote right before fresh submission (skip if retrying an exact ambiguous snapshot)
      if (!retryKey && reviewedQuote) {
        const latestQuote = await requestPublicCruiseQuote({
          cruiseId,
          body: {
            servicePackageId: requestBody.servicePackageId,
            rooms: requestBody.rooms.map(r => ({
              cruiseCabinId: r.cruiseCabinId,
              passengerCount: r.passengers.length,
            })),
          },
        })
        if (!latestQuote.sellable || !latestQuote.transactionReady) {
          setReviewedQuote(latestQuote)
          setSubmitError('Chuyến du thuyền hiện tạm dừng nhận giữ chỗ mới. Lựa chọn của bạn vẫn được giữ nguyên.')
          return
        }
        if (latestQuote.totalAmountVnd !== reviewedQuote.totalAmountVnd) {
          const diff = latestQuote.totalAmountVnd - reviewedQuote.totalAmountVnd
          setReviewedQuote(latestQuote)
          dispatch({ type: 'SET_QUOTE', quote: latestQuote, forVersion: state.selectionVersion })
          setPriceChangedNotice(
            `Giá vừa thay đổi ${diff > 0 ? '+' : ''}${formatVnd(diff)} (từ ${formatVnd(reviewedQuote.totalAmountVnd)} sang ${formatVnd(latestQuote.totalAmountVnd)}). Vui lòng xem lại tổng tiền mới trước khi xác nhận giữ chỗ.`,
          )
          return
        }
      }

      const serialized = buildBookingCreatePayload(requestBody)
      const fingerprint = fingerprintBookingPayload(serialized)
      const idempotencyKey = retryKey ?? idempotencyRef.current.keyFor(fingerprint)

      const created = await createCleanCoreBooking({
        body: requestBody,
        idempotencyKey,
      })

      // 201 created! Clear idempotency attempt & ambiguous state.
      idempotencyRef.current.reset()
      setAmbiguousSubmit(null)

      const priceDiffNote =
        reviewedQuote && created.totalAmountVnd !== reviewedQuote.totalAmountVnd
          ? `Số tiền đơn vừa tạo (${formatVnd(created.totalAmountVnd)}) khác báo giá vừa xem (${formatVnd(reviewedQuote.totalAmountVnd)}). Vui lòng kiểm tra kỹ trước khi chuyển khoản.`
          : null

      // Readback GET /bookings/{id} before opening payment instructions
      try {
        await getCleanCoreBookingDetail({ bookingId: created.id })
        dispatch({ type: 'RESET_ALL' })
        navigate(`/my-bookings/${created.id}`, {
          replace: true,
          state: priceDiffNote ? { priceDiffNote } : undefined,
        })
      } catch {
        // Readback failed AFTER 201 -> preserve bookingCode/id and allow GET retry ONLY (NEVER re-POST!)
        setCreatedPendingReadback({
          bookingId: created.id,
          bookingCode: created.bookingCode,
          priceDiffNote,
        })
      }
    } catch (err) {
      if (err instanceof CleanCoreApiError) {
        if (err.kind === 'timeout' || err.kind === 'network') {
          const serialized = buildBookingCreatePayload(requestBody)
          const fingerprint = fingerprintBookingPayload(serialized)
          const usedKey = retryKey ?? idempotencyRef.current.keyFor(fingerprint)
          setAmbiguousSubmit({ key: usedKey, fingerprint, payload: requestBody })
          setSubmitError(
            'Chưa xác định được kết quả đặt chỗ do gián đoạn mạng hoặc quá thời gian chờ. Bạn nên kiểm tra "Đơn của tôi" trước hoặc thử gửi lại đúng yêu cầu này.',
          )
        } else if (err.code === 'IDEMPOTENCY_PAYLOAD_CHANGED') {
          setSubmitError(
            'Thông tin đã thay đổi so với lần gửi trước chưa rõ kết quả. Vui lòng kiểm tra "Đơn của tôi" để tránh tạo trùng đơn trước khi bắt đầu yêu cầu mới.',
          )
        } else {
          setSubmitError(err.message)
        }
      } else {
        setSubmitError('Không thể xác nhận giữ chỗ lúc này. Vui lòng kiểm tra lại.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function handleConfirmBooking() {
    const requestBody = buildBookingCreateRequestFromState(state)
    if (!requestBody) {
      setSubmitError('Dữ liệu đặt chỗ chưa đầy đủ. Vui lòng quay lại kiểm tra.')
      return
    }
    await executeCreateBooking(requestBody)
  }

  async function handleRetryReadback() {
    if (!createdPendingReadback) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      await getCleanCoreBookingDetail({ bookingId: createdPendingReadback.bookingId })
      const target = `/my-bookings/${createdPendingReadback.bookingId}`
      const note = createdPendingReadback.priceDiffNote
      dispatch({ type: 'RESET_ALL' })
      navigate(target, { replace: true, state: note ? { priceDiffNote: note } : undefined })
    } catch (err) {
      setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Chưa tải được chi tiết đơn vừa tạo. Vui lòng thử lại.')
    } finally {
      setSubmitting(false)
    }
  }

  function handleApplyMyProfile() {
    if (!profile || state.passengers.length === 0) return
    dispatch({ type: 'SET_BOOKER_IS_PASSENGER', value: true })
    dispatch({ type: 'APPLY_PROFILE_TO_PASSENGER', slotId: state.passengers[0].slotId, profile })
    setProfileApplied(true)
  }

  if (loadingDetail) {
    return (
      <div className={styles.container}>
        <Loading label="Đang chuẩn bị thông tin đặt chỗ…" />
      </div>
    )
  }

  if (detailError || !detail) {
    return (
      <div className={styles.container}>
        <Notice tone="error" title="Không thể tải thông tin chuyến">
          <p style={{ margin: '0 0 12px' }}>{detailError ?? 'Chuyến du thuyền không khả dụng.'}</p>
          <Button type="button" tone="secondary" autoWidth onClick={() => navigate(`/cruises/${cruiseId}`)}>
            Quay lại chi tiết chuyến
          </Button>
        </Notice>
      </div>
    )
  }

  if (!detail.sellable || !detail.transactionReady) {
    return (
      <div className={styles.container}>
        <Notice tone="warning" title="Chuyến này hiện chưa nhận đặt chỗ">
          <p style={{ margin: '0 0 12px' }}>
            Trạng thái chuyến vừa thay đổi hoặc chuyến hiện chỉ hỗ trợ xem giá tham khảo. Hệ thống không tạo đơn giữ chỗ cho chuyến này.
          </p>
          <Button type="button" tone="secondary" autoWidth onClick={() => navigate(`/cruises/${cruiseId}`)}>
            Quay lại chi tiết chuyến
          </Button>
        </Notice>
      </div>
    )
  }

  return (
    <div className={styles.container}>
      <header className={styles.pageHeader}>
        <div className={styles.actionRow}>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate(`/cruises/${cruiseId}`)}>
            ← Sửa chọn phòng / gói
          </Button>
          <Badge label={step === 'passengers' ? 'Bước 1/2: Nhập hành khách' : 'Bước 2/2: Xem lại & giữ chỗ'} tone="info" />
        </div>
        <h1 className={styles.pageHeading}>Thông tin đặt chỗ</h1>
        <p className={styles.pageCruiseTitle}>{detail.title}</p>
        <p className={styles.mutedText}>
          Người đặt: <strong>{username}</strong> · {state.rooms.length} phòng · {state.totalPassengers} hành khách · Khởi hành {formatDateTimeIct(detail.departureAt)}
        </p>
      </header>

      {createdPendingReadback && (
        <Notice tone="success" title={`Đơn ${createdPendingReadback.bookingCode} đã được tạo`}>
          <p style={{ margin: '0 0 12px' }}>
            Hệ thống đã giữ chỗ thành công với mã <strong>{createdPendingReadback.bookingCode}</strong>, nhưng chưa tải kịp chi tiết đơn. Không cần đặt lại — bấm nút dưới để tải chi tiết đơn.
          </p>
          <div className={styles.actionRow}>
            <Button type="button" tone="primary" autoWidth busy={submitting} onClick={() => void handleRetryReadback()}>
              Tải chi tiết đơn {createdPendingReadback.bookingCode}
            </Button>
            <Button type="button" tone="secondary" autoWidth onClick={() => navigate('/my-bookings')}>
              Mở danh sách đơn của tôi
            </Button>
          </div>
        </Notice>
      )}

      {!createdPendingReadback && step === 'passengers' && (
        <form onSubmit={handleGoToReview} noValidate className={styles.twoColLayout}>
          <div className={styles.mainStack}>
            {detailedErrorItems.length > 0 && (
              <Notice tone="error" title={`Cần kiểm tra ${detailedErrorItems.length} thông tin trước khi tiếp tục`}>
                <ul className={styles.benefitList} style={{ marginTop: 6 }}>
                  {detailedErrorItems.map(item => (
                    <li key={item.id}>
                      {item.targetId ? (
                        <button
                          type="button"
                          onClick={() => focusErrorTarget(item.targetId)}
                          style={{
                            background: 'transparent',
                            border: 0,
                            padding: 0,
                            color: 'inherit',
                            textDecoration: 'underline',
                            cursor: 'pointer',
                            textAlign: 'left',
                            font: 'inherit',
                          }}
                        >
                          {item.text}
                        </button>
                      ) : (
                        item.text
                      )}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}

            <Panel
              title="Liên hệ người đặt chỗ"
              subtitle="Người đặt có thể đi cùng chuyến hoặc đặt hộ cho gia đình/bạn bè."
            >
              <div style={{ display: 'grid', gap: 12 }}>
                <Field
                  htmlFor="cc-booker-email"
                  label="Email nhận thông báo đơn (không bắt buộc)"
                  error={bookerEmailError}
                >
                  <input
                    id="cc-booker-email"
                    type="email"
                    autoComplete="email"
                    placeholder="vidu@email.com"
                    value={state.bookerContactEmail}
                    onChange={e => dispatch({ type: 'SET_BOOKER_EMAIL', email: e.target.value })}
                  />
                </Field>

                <div className={styles.actionRow}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={state.bookerIsPassenger}
                      onChange={e => dispatch({ type: 'SET_BOOKER_IS_PASSENGER', value: e.target.checked })}
                    />
                    <span>Tôi cũng là một trong các hành khách tham gia chuyến này</span>
                  </label>
                  {state.bookerIsPassenger && profile && !profileApplied && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={handleApplyMyProfile}>
                      Điền từ hồ sơ của tôi vào Hành khách 1
                    </Button>
                  )}
                </div>
                {profileApplied && (
                  <p className={styles.mutedText}>
                    Đã điền thông tin từ hồ sơ cá nhân vào Hành khách 1. Bạn có thể chỉnh sửa lại nếu cần.
                  </p>
                )}
              </div>
            </Panel>

            {state.rooms.map(room => {
              const roomPassengers = state.passengers.filter(p => p.cruiseCabinId === room.cruiseCabinId)
              return (
                <Panel
                  key={room.cruiseCabinId}
                  title={`Phòng ${room.cabinCode} — ${room.cabinTypeName}`}
                  subtitle={`${room.passengerCount} hành khách · Sức chứa ${room.minOccupancy}–${room.maxOccupancy} khách · ${formatVnd(room.approvedRoomPriceVnd)}`}
                >
                  <div style={{ display: 'grid', gap: 14 }}>
                    {roomPassengers.map((slot, idx) => {
                      const errs = passengerErrors[slot.slotId] ?? {}
                      const slotCheck = validatePassengerSlot(slot)
                      const isComplete = !slotCheck.fullName && !slotCheck.dateOfBirth && !slotCheck.nationality
                      const isCollapsed = isComplete && collapsedSlots.has(slot.slotId)
                      const canMoveTargets = state.rooms.filter(other => {
                        if (other.cruiseCabinId === room.cruiseCabinId) return false
                        const otherCount = state.passengers.filter(p => p.cruiseCabinId === other.cruiseCabinId).length
                        return roomPassengers.length - 1 >= room.minOccupancy && otherCount + 1 <= other.maxOccupancy
                      })
                      return (
                        <div key={slot.slotId} className={styles.passengerCard}>
                          <div className={styles.metaRow}>
                            <div className={styles.actionRow}>
                              <strong>Hành khách {idx + 1} (Phòng {room.cabinCode})</strong>
                              {isComplete && <Badge label="Đã nhập đủ" tone="success" />}
                            </div>
                            <div className={styles.actionRow}>
                              {isComplete && (
                                <Button
                                  type="button"
                                  tone="text"
                                  size="compact"
                                  autoWidth
                                  onClick={() =>
                                    setCollapsedSlots(prev => {
                                      const next = new Set(prev)
                                      if (next.has(slot.slotId)) next.delete(slot.slotId)
                                      else next.add(slot.slotId)
                                      return next
                                    })
                                  }
                                >
                                  {isCollapsed ? 'Chỉnh sửa' : 'Thu gọn'}
                                </Button>
                              )}
                              {!isCollapsed && canMoveTargets.length > 0 && (
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.85rem' }}>
                                  <span>Chuyển sang:</span>
                                  <select
                                    aria-label={`Chuyển Hành khách ${idx + 1} phòng ${room.cabinCode} sang phòng khác`}
                                    value=""
                                    onChange={e => {
                                      if (e.target.value) {
                                        dispatch({
                                          type: 'MOVE_PASSENGER_TO_ROOM',
                                          slotId: slot.slotId,
                                          targetCabinId: e.target.value,
                                        })
                                      }
                                    }}
                                  >
                                    <option value="">Giữ nguyên phòng {room.cabinCode}</option>
                                    {canMoveTargets.map(target => (
                                      <option key={target.cruiseCabinId} value={target.cruiseCabinId}>
                                        Phòng {target.cabinCode} ({target.cabinTypeName})
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              )}
                            </div>
                          </div>

                          {isCollapsed ? (
                            <p className={styles.mutedText}>
                              <strong>{slot.fullName}</strong> · Sinh ngày {formatLocalDateVn(slot.dateOfBirth)} · Quốc tịch {getCleanCoreCountryLabel(slot.nationality)}
                            </p>
                          ) : (
                            <div className={styles.formGrid}>
                              <Field htmlFor={`${slot.slotId}-name`} label="Họ và tên *" error={errs.fullName}>
                                <input
                                  id={`${slot.slotId}-name`}
                                  type="text"
                                  value={slot.fullName}
                                  onChange={e => dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { fullName: e.target.value } })}
                                />
                              </Field>

                              <Field htmlFor={`${slot.slotId}-dob`} label="Ngày sinh (dd/MM/yyyy) *" error={errs.dateOfBirth}>
                                <CleanCoreDateInput
                                  id={`${slot.slotId}-dob`}
                                  value={slot.dateOfBirth}
                                  onChangeIso={nextIso => dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { dateOfBirth: nextIso } })}
                                />
                              </Field>

                              <Field htmlFor={`${slot.slotId}-nat`} label="Quốc tịch *" error={errs.nationality}>
                                <select
                                  id={`${slot.slotId}-nat`}
                                  value={slot.nationality}
                                  onChange={e => dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { nationality: e.target.value } })}
                                >
                                  {CLEAN_CORE_COUNTRIES.map(c => (
                                    <option key={c.code} value={c.code}>{c.label} ({c.code})</option>
                                  ))}
                                  {slot.nationality && !CLEAN_CORE_COUNTRIES.some(c => c.code === slot.nationality) && (
                                    <option value={slot.nationality}>{slot.nationality}</option>
                                  )}
                                </select>
                              </Field>

                              <Field htmlFor={`${slot.slotId}-doc-type`} label="Loại giấy tờ (không bắt buộc)">
                                <select
                                  id={`${slot.slotId}-doc-type`}
                                  value={slot.identityDocumentType}
                                  onChange={e => dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { identityDocumentType: e.target.value } })}
                                >
                                  <option value="">Chưa cung cấp</option>
                                  <option value="CCCD">CCCD</option>
                                  <option value="PASSPORT">Hộ chiếu</option>
                                </select>
                              </Field>

                              <Field htmlFor={`${slot.slotId}-doc-num`} label="Số giấy tờ (không bắt buộc)">
                                <input
                                  id={`${slot.slotId}-doc-num`}
                                  type="text"
                                  value={slot.identityDocumentNumber}
                                  onChange={e => dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { identityDocumentNumber: e.target.value } })}
                                />
                              </Field>

                              <Field htmlFor={`${slot.slotId}-phone`} label="Số điện thoại hành khách (không bắt buộc)">
                                <input
                                  id={`${slot.slotId}-phone`}
                                  type="tel"
                                  value={slot.contactPhone}
                                  onChange={e => dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { contactPhone: e.target.value } })}
                                />
                              </Field>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </Panel>
              )
            })}

            <div className={styles.actionRow}>
              <Button type="submit" tone="primary" autoWidth busy={refreshingQuote}>
                {refreshingQuote ? 'Đang kiểm tra báo giá…' : 'Xem lại thông tin'}
              </Button>
            </div>
          </div>

          <aside className={styles.stickyAside}>
            <Panel title="Tóm tắt báo giá">
              {reviewedQuote ? (
                <ul className={styles.summaryList}>
                  <li className={styles.summaryRow}>
                    <span>Gói dịch vụ</span>
                    <strong>{reviewedQuote.packageName}</strong>
                  </li>
                  <li className={styles.summaryRow}>
                    <span>Tổng tiền phòng</span>
                    <span className={styles.priceValue}>{formatVnd(reviewedQuote.roomTotalVnd)}</span>
                  </li>
                  <li className={styles.summaryRow}>
                    <span>Gói ({formatVnd(reviewedQuote.packageUnitPriceVnd)} × {reviewedQuote.passengerCount})</span>
                    <span className={styles.priceValue}>{formatVnd(reviewedQuote.packageTotalVnd)}</span>
                  </li>
                  <li className={`${styles.summaryRow} ${styles.summaryTotal}`}>
                    <span>Tổng dự kiến</span>
                    <span className={styles.tabular}>{formatVnd(reviewedQuote.totalAmountVnd)}</span>
                  </li>
                </ul>
              ) : (
                <p className={styles.mutedText}>Hệ thống sẽ kiểm tra lại báo giá chính xác khi bạn sang bước xem lại.</p>
              )}
              <p className={styles.priceNote} style={{ marginTop: 10 }}>
                Chưa giữ phòng ở bước nhập thông tin.
              </p>
            </Panel>
          </aside>
        </form>
      )}

      {!createdPendingReadback && step === 'review' && (
        <div className={styles.twoColLayout}>
          <div className={styles.mainStack}>
            <Notice tone="info" title="Kiểm tra kỹ trước khi xác nhận giữ chỗ">
              Chỉ sau khi bạn bấm <strong>Xác nhận giữ chỗ</strong>, hệ thống mới giữ phòng và tạo hướng dẫn chuyển khoản.
            </Notice>

            {priceChangedNotice && (
              <Notice tone="warning" title="Giá chuyến vừa cập nhật">
                {priceChangedNotice}
              </Notice>
            )}

            {submitError && (
              <Notice tone="error" title="Chưa thể hoàn tất giữ chỗ">
                <p style={{ margin: '0 0 10px' }}>{submitError}</p>
                {ambiguousSubmit && (
                  <div className={styles.actionRow}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/my-bookings')}>
                      Kiểm tra đơn của tôi
                    </Button>
                    <Button
                      type="button"
                      tone="primary"
                      size="compact"
                      autoWidth
                      disabled={submitting}
                      onClick={() => void executeCreateBooking(ambiguousSubmit.payload, ambiguousSubmit.key)}
                    >
                      Thử gửi lại đúng yêu cầu này
                    </Button>
                    <Button
                      type="button"
                      tone="text"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        idempotencyRef.current.reset()
                        setAmbiguousSubmit(null)
                        setSubmitError(null)
                      }}
                    >
                      Đã kiểm tra, tạo yêu cầu mới
                    </Button>
                  </div>
                )}
              </Notice>
            )}

            <Panel title="Hành trình & gói dịch vụ">
              <div style={{ display: 'grid', gap: 6 }}>
                <div><strong>{detail.title}</strong> ({detail.code})</div>
                <div className={styles.mutedText}>
                  Tàu: {detail.shipSummary?.name ?? '—'} · Khởi hành: {formatDateTimeIct(detail.departureAt)} → {formatDateTimeIct(detail.returnAt)}
                </div>
                {reviewedQuote && (
                  <div>Gói dịch vụ chung: <strong>{reviewedQuote.packageName}</strong> ({formatVnd(reviewedQuote.packageUnitPriceVnd)}/khách)</div>
                )}
                {state.bookerContactEmail.trim() && (
                  <div className={styles.mutedText}>Email liên hệ: {maskEmail(state.bookerContactEmail)}</div>
                )}
                <div style={{ marginTop: 8 }}>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate(`/cruises/${cruiseId}`)}>
                    Sửa chọn phòng / gói
                  </Button>
                </div>
              </div>
            </Panel>

            <Panel title="Danh sách hành khách theo phòng">
              <div style={{ display: 'grid', gap: 12 }}>
                {state.rooms.map(room => {
                  const pax = state.passengers.filter(p => p.cruiseCabinId === room.cruiseCabinId)
                  return (
                    <div key={room.cruiseCabinId} className={styles.passengerCard}>
                      <div className={styles.metaRow}>
                        <strong>Phòng {room.cabinCode} ({room.cabinTypeName})</strong>
                        <span className={styles.priceValue}>{formatVnd(room.approvedRoomPriceVnd)}</span>
                      </div>
                      <ul className={styles.benefitList}>
                        {pax.map(p => (
                          <li key={p.slotId}>
                            <strong>{p.fullName}</strong> · Sinh ngày {formatLocalDateVn(p.dateOfBirth)} · Quốc tịch {getCleanCoreCountryLabel(p.nationality)}
                            {p.identityDocumentNumber ? ` · Giấy tờ đã cung cấp` : ''}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                })}
                <div>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setStep('passengers')}>
                    Chỉnh sửa thông tin hành khách
                  </Button>
                </div>
              </div>
            </Panel>
          </div>

          <aside className={styles.stickyAside}>
            <Panel title="Xác nhận tổng tiền">
              {reviewedQuote && (
                <ul className={styles.summaryList}>
                  <li className={styles.summaryRow}>
                    <span>Tổng tiền phòng</span>
                    <span className={styles.priceValue}>{formatVnd(reviewedQuote.roomTotalVnd)}</span>
                  </li>
                  <li className={styles.summaryRow}>
                    <span>Gói ({formatVnd(reviewedQuote.packageUnitPriceVnd)} × {reviewedQuote.passengerCount})</span>
                    <span className={styles.priceValue}>{formatVnd(reviewedQuote.packageTotalVnd)}</span>
                  </li>
                  <li className={`${styles.summaryRow} ${styles.summaryTotal}`}>
                    <span>Tổng thanh toán ({reviewedQuote.currency})</span>
                    <span className={styles.tabular}>{formatVnd(reviewedQuote.totalAmountVnd)}</span>
                  </li>
                </ul>
              )}

              <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
                <Button
                  type="button"
                  tone="primary"
                  busy={submitting}
                  disabled={submitting || !reviewedQuote}
                  onClick={() => void handleConfirmBooking()}
                >
                  {submitting ? 'Đang tạo đơn giữ chỗ…' : 'Xác nhận giữ chỗ'}
                </Button>
                <Button type="button" tone="secondary" disabled={submitting} onClick={() => setStep('passengers')}>
                  Quay lại chỉnh sửa
                </Button>
              </div>
            </Panel>
          </aside>
        </div>
      )}
    </div>
  )
}
