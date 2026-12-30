import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Navigate, useBlocker, useNavigate, useParams } from 'react-router'
import { Badge, Button, CleanCoreDateInput, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import { CLEAN_CORE_COUNTRIES, getCleanCoreCountryLabel } from '@/shared/lib/clean-core-countries'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { getCleanCoreAccessToken } from '@/shared/api/clean-core-session'
import {
  getPublicCruiseAvailableCabins,
  getPublicCruiseDetail,
  requestPublicCruiseQuote,
  type PublicCruiseDetail,
  type PublicCruiseQuoteResponse,
} from '../api/clean-core-public-booking-api'
import {
  createCleanCoreBooking,
  getCleanCoreBookingDetail,
} from '../api/clean-core-bookings-api'
import { getPassengerProfile, type PassengerProfileView } from '../api/clean-core-passenger-api'
import {
  buildBookingCreateSubmissionFromState,
  resolveBookingApiFieldTarget,
  validateCheckoutForm,
  validatePassengerSlot,
  type PassengerFieldErrors,
  type SubmittedBookingSnapshot,
} from '../lib/booking-selection'
import {
  createBookingSubmitOrchestrator,
  type AmbiguousBookingSubmit,
  type BookingSubmitOutcome,
  type PendingBookingReadback,
} from '../lib/booking-submit-orchestrator'
import { formatDateTimeIct, formatDeckLabelVi, formatLocalDateVn, formatVnd, isUuid, maskEmail } from '../lib/clean-core-format'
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
  const [submitErrorCode, setSubmitErrorCode] = useState<string | null>(null)
  const [unavailableCabinNotice, setUnavailableCabinNotice] = useState<string | null>(null)
  const [ambiguousSubmit, setAmbiguousSubmit] = useState<AmbiguousBookingSubmit | null>(null)
  const [createdPendingReadback, setCreatedPendingReadback] = useState<PendingBookingReadback | null>(null)

  const submitAbortRef = useRef<AbortController | null>(null)
  const quoteCheckAbortRef = useRef<AbortController | null>(null)
  const submitOrchestratorRef = useRef(
    createBookingSubmitOrchestrator({
      recheckQuote: requestPublicCruiseQuote,
      postBooking: createCleanCoreBooking,
      readbackBooking: getCleanCoreBookingDetail,
    }),
  )

  const mountedCheckoutKeyRef = useRef<string | null>(null)
  useEffect(() => {
    const nextKey = `${cruiseId ?? ''}|${isAuthenticated ? '1' : '0'}`
    const isInitialMount = mountedCheckoutKeyRef.current === null
    const keyChanged = !isInitialMount && mountedCheckoutKeyRef.current !== nextKey
    mountedCheckoutKeyRef.current = nextKey

    let cancelled = false
    if (keyChanged) {
      submitOrchestratorRef.current.clearAmbiguousSubmit()
      queueMicrotask(() => {
        if (cancelled) return
        setAmbiguousSubmit(null)
        setCreatedPendingReadback(null)
        setSubmitError(null)
        setSubmitErrorCode(null)
        setReviewedQuote(null)
        setStep('passengers')
      })
    }
    return () => {
      cancelled = true
      submitAbortRef.current?.abort()
      quoteCheckAbortRef.current?.abort()
    }
  }, [cruiseId, isAuthenticated])

  // Ensure passenger slots exist
  useEffect(() => {
    if (state.cruiseId === cruiseId && state.rooms.length > 0) {
      dispatch({ type: 'SYNC_PASSENGER_SLOTS' })
    }
  }, [cruiseId, dispatch, state.cruiseId, state.rooms.length])

  const validCruiseId = isUuid(cruiseId)
  // Warn before accidental browser reload/close while filling passenger details (keeps zero-PII storage intact)
  const hasEnteredCheckoutDraft = useMemo(
    () =>
      !createdPendingReadback
      && (Boolean(state.bookerContactEmail.trim())
        || state.passengers.some(
          p =>
            Boolean(p.fullName.trim())
            || Boolean(p.dateOfBirth.trim())
            || Boolean(p.identityDocumentNumber.trim())
            || Boolean(p.contactPhone.trim()),
        )),
    [createdPendingReadback, state.bookerContactEmail, state.passengers],
  )

  const canRenderCheckoutWorkspace = Boolean(
    isAuthenticated
      && validCruiseId
      && state.cruiseId === cruiseId
      && state.rooms.length > 0
      && state.servicePackageId,
  )

  const checkoutBlocker = useBlocker(({ nextLocation }) => {
    if (!getCleanCoreAccessToken()) return false
    if (!canRenderCheckoutWorkspace) return false
    if (/^\/my-bookings\/[0-9a-f-]{36}$/i.test(nextLocation.pathname)) return false
    if (nextLocation.pathname === '/my-bookings' && (ambiguousSubmit || createdPendingReadback)) return false
    if (
      cruiseId
      && nextLocation.pathname === `/cruises/${cruiseId}`
      && !ambiguousSubmit
      && !createdPendingReadback
    ) {
      return false
    }
    return Boolean(ambiguousSubmit || createdPendingReadback || (hasEnteredCheckoutDraft && !submitting))
  })

  useEffect(() => {
    if (!hasEnteredCheckoutDraft && !ambiguousSubmit && !createdPendingReadback) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [ambiguousSubmit, createdPendingReadback, hasEnteredCheckoutDraft])

  const detailRequestKey = `${cruiseId ?? ''}|${isAuthenticated ? username : ''}`
  const loadingDetail = Boolean(validCruiseId && isAuthenticated) && detailSettledKey !== detailRequestKey

  // Load cruise detail + optional profile for "Tôi cũng là hành khách"
  useEffect(() => {
    if (!validCruiseId || !isAuthenticated) return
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
  }, [cruiseId, detailRequestKey, isAuthenticated, validCruiseId])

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
        if (errs.identityDocumentType) {
          items.push({ id: `${slot.slotId}-doc-type`, targetId: `${slot.slotId}-doc-type`, text: `${prefix} · Loại giấy tờ: ${errs.identityDocumentType}` })
        }
        if (errs.identityDocumentNumber) {
          items.push({ id: `${slot.slotId}-doc-num`, targetId: `${slot.slotId}-doc-num`, text: `${prefix} · Số giấy tờ: ${errs.identityDocumentNumber}` })
        }
        if (errs.contactPhone) {
          items.push({ id: `${slot.slotId}-phone`, targetId: `${slot.slotId}-phone`, text: `${prefix} · Số điện thoại: ${errs.contactPhone}` })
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
    if (unavailableCabinNotice || state.unassignedPassengers.length > 0) {
      return (
        <div className={styles.container}>
          <Notice tone="warning" title="Phòng bạn chọn vừa không còn trống">
            <p style={{ margin: '0 0 10px' }}>
              {unavailableCabinNotice ?? 'Phòng trong lựa chọn hiện tại vừa được đặt hết.'}
            </p>
            {state.unassignedPassengers.length > 0 && (
              <p className={styles.mutedText} style={{ margin: '0 0 12px' }}>
                Hệ thống đã giữ nguyên thông tin của {state.unassignedPassengers.length} hành khách để bạn chọn phòng thay thế mà không cần nhập lại.
              </p>
            )}
            <Button type="button" tone="primary" autoWidth onClick={() => navigate(`/cruises/${cruiseId}`)}>
              Chọn phòng thay thế
            </Button>
          </Notice>
        </div>
      )
    }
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

  function handleStructuredBookingError(params: {
    code?: string
    field?: string
    message: string
    snapshot?: SubmittedBookingSnapshot | null
  }) {
    const { code, field, message, snapshot = null } = params
    setSubmitErrorCode(code ?? null)

    if (code === 'PASSENGER_INVALID') {
      const target = resolveBookingApiFieldTarget(field, snapshot)
      setStep('passengers')
      setReviewedQuote(null)
      dispatch({ type: 'INVALIDATE_QUOTE' })

      if (target.kind === 'booker_email') {
        setBookerEmailError('Email liên hệ người đặt chỗ chưa hợp lệ. Vui lòng kiểm tra lại.')
        setFormSummaryError(null)
        window.setTimeout(() => focusErrorTarget(target.targetId), 40)
        return
      }
      if (target.kind === 'passenger_field') {
        setPassengerErrors(prev => ({
          ...prev,
          [target.slotId]: {
            ...prev[target.slotId],
            [target.fieldName]: message,
          },
        }))
        setFormSummaryError(null)
        setCollapsedSlots(prev => {
          const next = new Set(prev)
          next.delete(target.slotId)
          return next
        })
        window.setTimeout(() => focusErrorTarget(target.targetId), 40)
        return
      }
      setFormSummaryError(message)
      return
    }

    if (code === 'BOOKING_ROOMS_INVALID' || code === 'ROOM_OCCUPANCY_INVALID') {
      const target = resolveBookingApiFieldTarget(field, snapshot)
      setReviewedQuote(null)
      dispatch({ type: 'INVALIDATE_QUOTE' })
      const roomNote =
        target.kind === 'room'
          ? `Phòng ${target.cabinCode}: ${message}`
          : message
      setSubmitError(roomNote)
      setFormSummaryError(roomNote)
      return
    }

    if (code === 'CABIN_UNAVAILABLE' && cruiseId) {
      const target = resolveBookingApiFieldTarget(field, snapshot)
      setStep('passengers')
      setReviewedQuote(null)
      dispatch({ type: 'INVALIDATE_QUOTE' })
      const cabinNote =
        target.kind === 'room'
          ? `Phòng ${target.cabinCode} vừa không còn trống. Hệ thống đang cập nhật danh sách phòng trống và giữ lại thông tin hành khách đã nhập.`
          : message
      setUnavailableCabinNotice(cabinNote)
      setSubmitError(cabinNote)
      setFormSummaryError(cabinNote)
      void getPublicCruiseAvailableCabins({ cruiseId })
        .then(res => {
          dispatch({ type: 'RECONCILE_INVENTORY', availableCabins: res.cabins })
        })
        .catch(() => {
          // Keep warning notice even if refresh fails
        })
      return
    }

    if (code === 'SALE_UNAVAILABLE' && cruiseId) {
      setReviewedQuote(null)
      dispatch({ type: 'INVALIDATE_QUOTE' })
      setSubmitError(message)
      setFormSummaryError(message)
      void getPublicCruiseDetail({ cruiseId })
        .then(fresh => setDetail(fresh))
        .catch(() => {
          // Keep stop message even if detail refresh fails
        })
      return
    }

    if (code === 'CRUISE_CAPACITY_EXCEEDED' || code === 'OFFERING_CAPACITY_EXCEEDED') {
      setReviewedQuote(null)
      dispatch({ type: 'INVALIDATE_QUOTE' })
      setSubmitError(message)
      setFormSummaryError(message)
      return
    }

    // 503 PAYMENT_UNAVAILABLE & fallback: keep selection & reference price intact
    setSubmitError(message)
    setFormSummaryError(message)
  }

  async function handleGoToReview(event: FormEvent) {
    event.preventDefault()
    if (!cruiseId || !state.servicePackageId || refreshingQuote) return
    if (detail && (!detail.sellable || !detail.transactionReady)) {
      setFormSummaryError('Chuyến này hiện chưa mở nhận đặt chỗ mới. Vui lòng kiểm tra lại trạng thái chuyến.')
      return
    }
    const result = validateCheckoutForm(state)
    setPassengerErrors(result.passengerErrors)
    setBookerEmailError(result.bookerEmailError)
    setFormSummaryError(result.summaryError ?? null)
    setSubmitError(null)
    setSubmitErrorCode(null)
    setUnavailableCabinNotice(null)
    setPriceChangedNotice(null)
    if (!result.valid) {
      // Automatically expand any passenger cards that have validation errors and focus the first invalid control
      setCollapsedSlots(prev => {
        const next = new Set(prev)
        for (const slotId of Object.keys(result.passengerErrors)) {
          next.delete(slotId)
        }
        return next
      })
      const fieldSuffixMap: Record<string, string> = {
        fullName: 'name',
        dateOfBirth: 'dob',
        nationality: 'nat',
        identityDocumentType: 'doc-type',
        identityDocumentNumber: 'doc-num',
        contactPhone: 'phone',
      }
      let firstTargetId: string | undefined = result.bookerEmailError ? 'cc-booker-email' : undefined
      if (!firstTargetId) {
        for (const slot of state.passengers) {
          const slotErrs = result.passengerErrors[slot.slotId]
          if (!slotErrs) continue
          const firstKey = Object.keys(fieldSuffixMap).find(k => Boolean(slotErrs[k as keyof typeof slotErrs]))
          if (firstKey) {
            firstTargetId = `${slot.slotId}-${fieldSuffixMap[firstKey]}`
            break
          }
        }
      }
      if (firstTargetId) {
        window.setTimeout(() => focusErrorTarget(firstTargetId), 40)
      }
      return
    }

    const submission = buildBookingCreateSubmissionFromState(state)
    const previousTotalVnd = reviewedQuote?.totalAmountVnd ?? state.quote?.totalAmountVnd ?? null
    quoteCheckAbortRef.current?.abort()
    const quoteController = new AbortController()
    quoteCheckAbortRef.current = quoteController
    setRefreshingQuote(true)
    try {
      const freshQuote = await requestPublicCruiseQuote({
        cruiseId,
        body: {
          servicePackageId: state.servicePackageId,
          rooms: state.rooms.map(r => ({ cruiseCabinId: r.cruiseCabinId, passengerCount: r.passengerCount })),
        },
        signal: quoteController.signal,
      })
      if (quoteController.signal.aborted) return
      dispatch({ type: 'SET_QUOTE', quote: freshQuote, forVersion: state.selectionVersion })
      setReviewedQuote(freshQuote)
      if (!freshQuote.sellable || !freshQuote.transactionReady) {
        setFormSummaryError(
          'Chuyến du thuyền hiện tạm dừng nhận giữ chỗ mới hoặc chỉ hỗ trợ xem giá tham khảo. Lựa chọn của bạn vẫn được giữ nguyên.',
        )
        return
      }
      if (previousTotalVnd !== null && freshQuote.totalAmountVnd !== previousTotalVnd) {
        const diffVnd = freshQuote.totalAmountVnd - previousTotalVnd
        setPriceChangedNotice(
          `Tổng tiền vừa cập nhật ${diffVnd > 0 ? '+' : ''}${formatVnd(diffVnd)} (từ ${formatVnd(previousTotalVnd)} sang ${formatVnd(freshQuote.totalAmountVnd)}). Vui lòng kiểm tra kỹ trước khi xác nhận giữ chỗ.`,
        )
      }
      setStep('review')
    } catch (err) {
      if (quoteController.signal.aborted) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      if (err instanceof CleanCoreApiError) {
        handleStructuredBookingError({
          code: err.code,
          field: err.field,
          message: err.message,
          snapshot: submission?.snapshot ?? null,
        })
      } else {
        setFormSummaryError('Không thể kiểm tra lại báo giá trước khi xem lại.')
      }
    } finally {
      if (quoteCheckAbortRef.current === quoteController) {
        quoteCheckAbortRef.current = null
      }
      if (!quoteController.signal.aborted) setRefreshingQuote(false)
    }
  }

  function applySubmitOutcome(result: BookingSubmitOutcome) {
    switch (result.outcome) {
      case 'ignored_in_flight':
      case 'aborted':
        return
      case 'completed':
        setAmbiguousSubmit(null)
        setCreatedPendingReadback(null)
        setSubmitErrorCode(null)
        dispatch({ type: 'RESET_ALL' })
        navigate(`/my-bookings/${result.bookingId}`, {
          replace: true,
          state: result.priceDiffNote ? { priceDiffNote: result.priceDiffNote } : undefined,
        })
        return
      case 'blocked_pending_readback':
        setCreatedPendingReadback(result.pendingReadback)
        return
      case 'readback_failed':
        setAmbiguousSubmit(null)
        setCreatedPendingReadback(result.pendingReadback)
        setSubmitError(result.message)
        return
      case 'not_sellable':
        setReviewedQuote(result.latestQuote)
        setSubmitError(result.message)
        return
      case 'price_changed':
        setReviewedQuote(result.latestQuote)
        dispatch({ type: 'SET_QUOTE', quote: result.latestQuote, forVersion: state.selectionVersion })
        setPriceChangedNotice(result.message)
        return
      case 'post_ambiguous':
      case 'blocked_ambiguous_unresolved':
        setAmbiguousSubmit(result.ambiguousSubmit)
        setSubmitError(result.message)
        return
      case 'idempotency_conflict':
        setAmbiguousSubmit(result.ambiguousSubmit)
        setSubmitErrorCode('IDEMPOTENCY_CONFLICT')
        setSubmitError(result.message)
        return
      case 'quote_failed':
      case 'post_failed':
        handleStructuredBookingError({
          code: result.code,
          field: result.field,
          message: result.message,
          snapshot: result.snapshot ?? null,
        })
        return
      case 'quote_missing':
      case 'payload_changed':
        setSubmitError(result.message)
        return
    }
  }

  async function handleConfirmBooking() {
    if (!cruiseId || submitting) return
    const submission = buildBookingCreateSubmissionFromState(state)
    if (!submission) {
      setSubmitError('Dữ liệu đặt chỗ chưa đầy đủ. Vui lòng quay lại kiểm tra.')
      return
    }
    submitAbortRef.current?.abort()
    const controller = new AbortController()
    submitAbortRef.current = controller

    setSubmitting(true)
    setSubmitError(null)
    setSubmitErrorCode(null)
    setPriceChangedNotice(null)
    try {
      const result = await submitOrchestratorRef.current.submitFresh({
        cruiseId,
        requestBody: submission.requestBody,
        snapshot: submission.snapshot,
        reviewedQuote,
        signal: controller.signal,
      })
      if (!controller.signal.aborted) applySubmitOutcome(result)
    } finally {
      if (!controller.signal.aborted) setSubmitting(false)
    }
  }

  async function handleRetryAmbiguousPost() {
    if (submitting) return
    submitAbortRef.current?.abort()
    const controller = new AbortController()
    submitAbortRef.current = controller

    setSubmitting(true)
    setSubmitError(null)
    setPriceChangedNotice(null)
    try {
      const result = await submitOrchestratorRef.current.retryAmbiguousPost({
        reviewedQuote,
        signal: controller.signal,
      })
      if (!controller.signal.aborted) applySubmitOutcome(result)
    } finally {
      if (!controller.signal.aborted) setSubmitting(false)
    }
  }

  async function handleRetryReadback() {
    if (!createdPendingReadback || submitting) return
    submitAbortRef.current?.abort()
    const controller = new AbortController()
    submitAbortRef.current = controller

    setSubmitting(true)
    setSubmitError(null)
    try {
      const result = await submitOrchestratorRef.current.retryReadbackOnly({ signal: controller.signal })
      if (!controller.signal.aborted) applySubmitOutcome(result)
    } finally {
      if (!controller.signal.aborted) setSubmitting(false)
    }
  }

  const profileHasAutofillData = Boolean(
    profile && (
      profile.fullName?.trim()
      || profile.dateOfBirth?.trim()
      || profile.nationality?.trim()
      || profile.normalizedPhone?.trim()
    ),
  )

  function clearPassengerFieldError(slotId: string, field: keyof PassengerFieldErrors) {
    setPassengerErrors(prev => {
      let changed = false
      const nextAll: Record<string, PassengerFieldErrors> = { ...prev }
      const current = prev[slotId]
      if (current && current[field]) {
        const nextSlot: PassengerFieldErrors = { ...current }
        delete nextSlot[field]
        if (field === 'identityDocumentType') delete nextSlot.identityDocumentNumber
        if (field === 'identityDocumentNumber') delete nextSlot.identityDocumentType
        if (Object.keys(nextSlot).length === 0) delete nextAll[slotId]
        else nextAll[slotId] = nextSlot
        changed = true
      }
      if (field === 'contactPhone') {
        for (const [otherId, otherErrs] of Object.entries(nextAll)) {
          if (otherErrs.contactPhone?.includes('trùng với hành khách khác')) {
            const cleaned: PassengerFieldErrors = { ...otherErrs }
            delete cleaned.contactPhone
            if (Object.keys(cleaned).length === 0) delete nextAll[otherId]
            else nextAll[otherId] = cleaned
            changed = true
          }
        }
      }
      return changed ? nextAll : prev
    })
  }

  function handleApplyMyProfile() {
    if (!profile || !profileHasAutofillData || state.passengers.length === 0) return
    const firstSlotId = state.passengers[0].slotId
    dispatch({ type: 'SET_BOOKER_IS_PASSENGER', value: true })
    dispatch({ type: 'APPLY_PROFILE_TO_PASSENGER', slotId: firstSlotId, profile })
    setPassengerErrors(prev => {
      if (!prev[firstSlotId]) return prev
      const next = { ...prev }
      delete next[firstSlotId]
      return next
    })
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
        <Notice tone="error" title={!validCruiseId ? 'Mã chuyến đi không hợp lệ' : 'Không thể tải thông tin chuyến'}>
          <p style={{ margin: '0 0 12px' }}>
            {!validCruiseId
              ? 'Đường dẫn đặt chỗ không hợp lệ. Vui lòng chọn một chuyến du thuyền từ danh mục công bố.'
              : (detailError ?? 'Chuyến du thuyền không khả dụng.')}
          </p>
          <Button type="button" tone="secondary" autoWidth onClick={() => navigate(validCruiseId ? `/cruises/${cruiseId}` : '/cruises')}>
            {validCruiseId ? 'Quay lại chi tiết chuyến' : 'Quay về danh sách chuyến'}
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
          <Button
            type="button"
            tone="secondary"
            size="compact"
            autoWidth
            disabled={submitting || Boolean(ambiguousSubmit)}
            onClick={() => navigate(`/cruises/${cruiseId}`)}
          >
            ← Sửa chọn phòng / gói
          </Button>
          <ol className={styles.checkoutSteps} aria-label="Tiến trình đặt chỗ">
            <li className={`${styles.checkoutStep} ${styles.checkoutStepDone}`}>
              <span className={styles.checkoutStepIndex} aria-hidden="true">1</span>
              <span>Chọn phòng &amp; báo giá</span>
            </li>
            <li
              className={`${styles.checkoutStep} ${step === 'passengers' ? styles.checkoutStepActive : styles.checkoutStepDone}`}
              aria-current={step === 'passengers' ? 'step' : undefined}
            >
              <span className={styles.checkoutStepIndex} aria-hidden="true">2</span>
              <span>Nhập hành khách</span>
            </li>
            <li
              className={`${styles.checkoutStep} ${step === 'review' ? styles.checkoutStepActive : ''}`}
              aria-current={step === 'review' ? 'step' : undefined}
            >
              <span className={styles.checkoutStepIndex} aria-hidden="true">3</span>
              <span>Xem lại &amp; giữ chỗ</span>
            </li>
          </ol>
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
                    maxLength={254}
                    placeholder="vidu@email.com"
                    value={state.bookerContactEmail}
                    onChange={e => {
                      dispatch({ type: 'SET_BOOKER_EMAIL', email: e.target.value })
                      if (bookerEmailError) setBookerEmailError(undefined)
                      if (formSummaryError) setFormSummaryError(null)
                    }}
                  />
                </Field>

                <div className={styles.actionRow}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={state.bookerIsPassenger}
                      onChange={e => {
                        const checked = e.target.checked
                        dispatch({ type: 'SET_BOOKER_IS_PASSENGER', value: checked })
                        if (!checked) setProfileApplied(false)
                      }}
                    />
                    <span>Tôi cũng là một trong các hành khách tham gia chuyến này</span>
                  </label>
                  {state.bookerIsPassenger && profileHasAutofillData && !profileApplied && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={handleApplyMyProfile}>
                      Điền từ hồ sơ của tôi vào Hành khách 1
                    </Button>
                  )}
                </div>
                {state.bookerIsPassenger && profileApplied && (
                  <p className={styles.mutedText}>
                    Đã điền thông tin có sẵn từ hồ sơ cá nhân vào Hành khách 1. Bạn có thể chỉnh sửa lại nếu cần.
                  </p>
                )}
                {state.bookerIsPassenger && profile && !profileHasAutofillData && (
                  <p className={styles.mutedText}>
                    Hồ sơ cá nhân của bạn chưa có sẵn họ tên, ngày sinh hoặc SĐT — vui lòng điền trực tiếp ở Hành khách 1 bên dưới.
                  </p>
                )}
                {state.bookerIsPassenger && !profile?.normalizedPhone && (
                  <p className={styles.mutedText}>
                    Lưu ý: Hệ thống tự động liên kết chuyến đi cá nhân theo số điện thoại của hành khách. Hãy nhập chính xác số điện thoại của bạn ở phiếu hành khách bên dưới.
                  </p>
                )}
                {unavailableCabinNotice && (
                  <Notice tone="warning" title="Danh sách phòng trống vừa thay đổi">
                    {unavailableCabinNotice}
                  </Notice>
                )}
                {state.unassignedPassengers.length > 0 && (
                  <Notice tone="error" title={`Còn ${state.unassignedPassengers.length} hành khách chưa được xếp phòng`}>
                    <p style={{ margin: '0 0 8px' }}>
                      Một phòng đã chọn trước đó vừa hết chỗ nên {state.unassignedPassengers.length} hành khách chưa có phòng. Vui lòng quay lại trang chuyến để chọn thêm phòng trống hoặc điều chỉnh số khách.
                    </p>
                    {cruiseId && (
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate(`/cruises/${cruiseId}`)}>
                        Quay lại chọn phòng bổ sung
                      </Button>
                    )}
                  </Notice>
                )}
              </div>
            </Panel>

            {state.rooms.map(room => {
              const roomPassengers = state.passengers.filter(p => p.cruiseCabinId === room.cruiseCabinId)
              const deckLabel = formatDeckLabelVi(room.deckName, room.deckCode)
              return (
                <Panel
                  key={room.cruiseCabinId}
                  title={`Phòng ${room.cabinCode} — ${room.cabinTypeName}${deckLabel ? ` · ${deckLabel}` : ''}`}
                  subtitle={`${room.passengerCount} hành khách · Sức chứa ${room.minOccupancy}–${room.maxOccupancy} khách · ${formatVnd(room.approvedRoomPriceVnd)}`}
                >
                  <div style={{ display: 'grid', gap: 14 }}>
                    {roomPassengers.map((slot, idx) => {
                      const errs = passengerErrors[slot.slotId] ?? {}
                      const slotCheck = validatePassengerSlot(slot)
                      const isComplete = Object.keys(slotCheck).length === 0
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
                                        setReviewedQuote(null)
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
                                  maxLength={200}
                                  value={slot.fullName}
                                  onChange={e => {
                                    dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { fullName: e.target.value } })
                                    clearPassengerFieldError(slot.slotId, 'fullName')
                                  }}
                                />
                              </Field>

                              <Field htmlFor={`${slot.slotId}-dob`} label="Ngày sinh (dd/MM/yyyy) *" error={errs.dateOfBirth}>
                                <CleanCoreDateInput
                                  id={`${slot.slotId}-dob`}
                                  value={slot.dateOfBirth}
                                  onChangeIso={nextIso => {
                                    dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { dateOfBirth: nextIso } })
                                    clearPassengerFieldError(slot.slotId, 'dateOfBirth')
                                  }}
                                />
                              </Field>

                              <Field htmlFor={`${slot.slotId}-nat`} label="Quốc tịch *" error={errs.nationality}>
                                <select
                                  id={`${slot.slotId}-nat`}
                                  value={slot.nationality}
                                  onChange={e => {
                                    dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { nationality: e.target.value } })
                                    clearPassengerFieldError(slot.slotId, 'nationality')
                                  }}
                                >
                                  {CLEAN_CORE_COUNTRIES.map(c => (
                                    <option key={c.code} value={c.code}>{c.label} ({c.code})</option>
                                  ))}
                                  {slot.nationality && !CLEAN_CORE_COUNTRIES.some(c => c.code === slot.nationality) && (
                                    <option value={slot.nationality}>{slot.nationality}</option>
                                  )}
                                </select>
                              </Field>

                              <Field htmlFor={`${slot.slotId}-doc-type`} label="Loại giấy tờ (không bắt buộc)" error={errs.identityDocumentType}>
                                <select
                                  id={`${slot.slotId}-doc-type`}
                                  value={slot.identityDocumentType}
                                  onChange={e => {
                                    dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { identityDocumentType: e.target.value } })
                                    clearPassengerFieldError(slot.slotId, 'identityDocumentType')
                                  }}
                                >
                                  <option value="">Chưa cung cấp</option>
                                  <option value="CCCD">CCCD</option>
                                  <option value="PASSPORT">Hộ chiếu</option>
                                </select>
                              </Field>

                              <Field htmlFor={`${slot.slotId}-doc-num`} label="Số giấy tờ (không bắt buộc)" error={errs.identityDocumentNumber}>
                                <input
                                  id={`${slot.slotId}-doc-num`}
                                  type="text"
                                  maxLength={80}
                                  value={slot.identityDocumentNumber}
                                  onChange={e => {
                                    dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { identityDocumentNumber: e.target.value } })
                                    clearPassengerFieldError(slot.slotId, 'identityDocumentNumber')
                                  }}
                                />
                              </Field>

                              <Field
                                htmlFor={`${slot.slotId}-phone`}
                                label="Số điện thoại hành khách (không bắt buộc)"
                                hint="Nhập SĐT riêng để hành khách tự động nhận lịch trình và mã lên tàu. Trẻ em dưới 18 tuổi có thể để trống để người đặt quản lý trực tiếp; không dùng trùng SĐT giữa 2 hành khách."
                                error={errs.contactPhone}
                              >
                                <input
                                  id={`${slot.slotId}-phone`}
                                  type="tel"
                                  maxLength={40}
                                  value={slot.contactPhone}
                                  onChange={e => {
                                    dispatch({ type: 'UPDATE_PASSENGER', slotId: slot.slotId, patch: { contactPhone: e.target.value } })
                                    clearPassengerFieldError(slot.slotId, 'contactPhone')
                                  }}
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
            <Panel title="Tóm tắt lựa chọn & báo giá">
              <ul className={styles.summaryList}>
                {state.rooms.map(room => (
                  <li key={room.cruiseCabinId} className={styles.summaryRow}>
                    <span>Phòng {room.cabinCode} ({room.passengerCount} khách)</span>
                    <span className={styles.priceValue}>{formatVnd(room.approvedRoomPriceVnd)}</span>
                  </li>
                ))}
                {reviewedQuote ? (
                  <>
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
                  </>
                ) : (
                  <li className={styles.mutedText} style={{ paddingTop: 6 }}>
                    Hệ thống sẽ cập nhật lại báo giá chính xác khi bạn bấm <strong>Xem lại thông tin</strong>.
                  </li>
                )}
              </ul>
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

            {(submitError || ambiguousSubmit) && (
              <Notice tone={ambiguousSubmit ? 'warning' : 'error'} title={ambiguousSubmit ? 'Chưa xác nhận được kết quả đặt chỗ' : 'Chưa thể hoàn tất giữ chỗ'}>
                <p style={{ margin: '0 0 10px' }}>
                  {submitError ?? 'Yêu cầu đặt chỗ trước đó chưa rõ kết quả do gián đoạn kết nối. Vui lòng kiểm tra "Đơn tôi đặt" trước khi tạo yêu cầu mới.'}
                </p>
                {unavailableCabinNotice && state.unassignedPassengers.length > 0 && (
                  <p className={styles.mutedText} style={{ margin: '0 0 10px' }}>
                    Đã giữ nguyên thông tin của {state.unassignedPassengers.length} hành khách chưa xếp phòng để bạn chọn phòng thay thế.
                  </p>
                )}
                <div className={styles.actionRow}>
                  {ambiguousSubmit && (
                    <>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/my-bookings')}>
                        Kiểm tra đơn tôi đặt
                      </Button>
                      {!ambiguousSubmit.conflictFromServer && (
                        <Button
                          type="button"
                          tone="primary"
                          size="compact"
                          autoWidth
                          disabled={submitting}
                          onClick={() => void handleRetryAmbiguousPost()}
                        >
                          Thử gửi lại đúng yêu cầu này
                        </Button>
                      )}
                      <Button
                        type="button"
                        tone="text"
                        size="compact"
                        autoWidth
                        disabled={submitting}
                        onClick={() => {
                          submitOrchestratorRef.current.clearAmbiguousSubmit()
                          setAmbiguousSubmit(null)
                          setSubmitError(null)
                          setSubmitErrorCode(null)
                        }}
                      >
                        Đã kiểm tra, tạo yêu cầu mới
                      </Button>
                    </>
                  )}
                  {(submitErrorCode === 'BOOKING_ROOMS_INVALID'
                    || submitErrorCode === 'ROOM_OCCUPANCY_INVALID'
                    || submitErrorCode === 'CABIN_UNAVAILABLE'
                    || submitErrorCode === 'CRUISE_CAPACITY_EXCEEDED'
                    || submitErrorCode === 'OFFERING_CAPACITY_EXCEEDED') && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate(`/cruises/${cruiseId}`)}>
                      Quay lại chọn phòng / gói
                    </Button>
                  )}
                  {(submitErrorCode === 'SALE_UNAVAILABLE' || submitErrorCode === 'CRUISE_CAPACITY_EXCEEDED') && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/cruises')}>
                      Xem chuyến khác
                    </Button>
                  )}
                </div>
              </Notice>
            )}

            <Panel title="Hành trình & gói dịch vụ">
              <div style={{ display: 'grid', gap: 6 }}>
                <div><strong>{detail.title}</strong></div>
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
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={submitting || Boolean(ambiguousSubmit)}
                    onClick={() => navigate(`/cruises/${cruiseId}`)}
                  >
                    Sửa chọn phòng / gói
                  </Button>
                </div>
              </div>
            </Panel>

            <Panel title="Danh sách hành khách theo phòng">
              <div style={{ display: 'grid', gap: 12 }}>
                {state.rooms.map(room => {
                  const pax = state.passengers.filter(p => p.cruiseCabinId === room.cruiseCabinId)
                  const deckLabel = formatDeckLabelVi(room.deckName, room.deckCode)
                  return (
                    <div key={room.cruiseCabinId} className={styles.passengerCard}>
                      <div className={styles.metaRow}>
                        <strong>Phòng {room.cabinCode} ({room.cabinTypeName}{deckLabel ? ` · ${deckLabel}` : ''})</strong>
                        <span className={styles.priceValue}>{formatVnd(room.approvedRoomPriceVnd)}</span>
                      </div>
                      <ul className={styles.benefitList}>
                        {pax.map(p => {
                          const docRaw = p.identityDocumentNumber.trim()
                          const docTypeLabel = p.identityDocumentType === 'PASSPORT' ? 'Hộ chiếu' : p.identityDocumentType === 'CCCD' ? 'CCCD' : 'Giấy tờ'
                          const docMasked = docRaw
                            ? (docRaw.length > 4 ? `${docTypeLabel} ••••${docRaw.slice(-4)}` : `${docTypeLabel} ${docRaw}`)
                            : ''
                          const phoneRaw = p.contactPhone.trim()
                          const phoneMasked = phoneRaw
                            ? (phoneRaw.length > 4 ? `SĐT ••••${phoneRaw.slice(-4)}` : `SĐT ${phoneRaw}`)
                            : ''
                          return (
                            <li key={p.slotId}>
                              <strong>{p.fullName}</strong> · Sinh ngày {formatLocalDateVn(p.dateOfBirth)} · Quốc tịch {getCleanCoreCountryLabel(p.nationality)}
                              {docMasked ? ` · ${docMasked}` : ''}
                              {phoneMasked ? ` · ${phoneMasked}` : ''}
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )
                })}
                <div>
                  <Button type="button" tone="secondary" size="compact" autoWidth disabled={submitting || Boolean(ambiguousSubmit)} onClick={() => setStep('passengers')}>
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
                  disabled={submitting || !reviewedQuote || Boolean(ambiguousSubmit)}
                  onClick={() => void handleConfirmBooking()}
                >
                  {submitting ? 'Đang tạo đơn giữ chỗ…' : 'Xác nhận giữ chỗ'}
                </Button>
                <Button type="button" tone="secondary" disabled={submitting || Boolean(ambiguousSubmit)} onClick={() => setStep('passengers')}>
                  Quay lại chỉnh sửa
                </Button>
              </div>
            </Panel>
          </aside>
        </div>
      )}

      {checkoutBlocker.state === 'blocked' && (
        <Modal
          title={
            ambiguousSubmit || createdPendingReadback
              ? 'Xác nhận rời trang khi đang theo dõi kết quả đặt chỗ?'
              : 'Rời trang đặt chỗ khi chưa hoàn tất?'
          }
          protectChanges={false}
          onClose={() => checkoutBlocker.reset()}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, width: '100%', flexWrap: 'wrap' }}>
              <Button type="button" tone="secondary" autoWidth onClick={() => checkoutBlocker.reset()}>
                Ở lại trang đặt chỗ
              </Button>
              <Button type="button" tone="danger" autoWidth onClick={() => checkoutBlocker.proceed()}>
                Vẫn rời trang
              </Button>
            </div>
          }
        >
          <p style={{ margin: 0 }}>
            {ambiguousSubmit || createdPendingReadback
              ? 'Đơn đặt chỗ của bạn vừa được gửi hoặc đã tạo nhưng chưa tải xong chi tiết. Bạn nên kiểm tra "Đơn tôi đặt" để tránh đặt trùng.'
              : 'Thông tin hành khách bạn vừa nhập sẽ chỉ giữ tạm trong phiên hiện tại. Nếu muốn chỉnh sửa phòng hoặc gói dịch vụ, hãy dùng nút "Sửa chọn phòng / gói".'}
          </p>
        </Modal>
      )}
    </div>
  )
}
