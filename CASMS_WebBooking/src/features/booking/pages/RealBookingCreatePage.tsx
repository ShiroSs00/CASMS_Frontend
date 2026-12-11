import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { useSessionAccess } from '@/shared/auth'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { Button, ButtonLink, Field, Notice, Panel } from '@/shared/ui'
import { cruisePackageApi } from '@/domain/cruise-package'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { bookingCruisePackageSelectionErrors, bookingFieldErrors, bookingPackageErrors, bookingSaleModeLabels, realBookingApi, resolveBookingSaleMode, type BookingSaleMode } from '../api/real-booking-api'
import { buildRecoveryEvidence, createQuotedBooking, quoteSelection, reconcileRecoveredBooking, recoverQuotedBooking, requestBookingQuote } from '../api/booking-quote-api'
import { bookingV3AddonsErrors, clearV3Addons, v3AddonsApi } from '../api/v3-addons-api'
import { V3OptionalAddonsSection } from '../components/V3OptionalAddonsSection'
import { reconcilePreviewWithQuote, requestCabinPricePreview } from '../api/cabin-price-preview-api'
import { PassengerDetailsFields } from '../components/LiveBookingFields'
import { BookingReadState, RealBookingFrame } from '../components/RealBookingUI'
import { CruisePackageCabinSelection } from '../components/CruisePackageCabinSelection'
import { BookingPartyStep } from '../components/BookingPartyStep'
import { BookingFlowLayout } from '../components/BookingFlowLayout'
import { BookingReviewStep } from '../components/BookingReviewStep'
import { BookingReceipt } from '../components/BookingReceipt'
import { bookingMutationFailure, bookingTransactionFailure } from '../model/booking-mutation'
import { initialLiveBooking, useLiveBooking } from '../model/live-booking-context'
import { availableBookingStage } from '../model/booking-progress'
import { bookingStagePaths, bookingPlanLabels, catalogReturn, type BookingStage } from '../model/live-booking-navigation'
import { groupPassengers } from '../model/booking-party'
import { eligibleCabins } from '../model/booking-cabin-selection'
import { bookingNow, quoteUsable, transactionState } from '../model/booking-transaction'
import { pendingOwnerScope, readDurableBookingPending, writeDurableBookingPending, type DurableBookingPending } from '../model/booking-recovery'
import { financialMoney } from '../model/booking-financials'
import { bookingWhen } from '../model/real-booking-view'
import { primaryPhotoForCruise } from '../model/cruise-port-photos'
import styles from '../components/LiveBooking.module.css'
import flow from '../components/BookingParty.module.css'
import type { BookingModelRenderer } from '../components/BookingShipModel'

export function RealBookingCreatePage({ step = 2, renderShipModel }: { step?: BookingStage; renderShipModel?: BookingModelRenderer }) {
  const [params] = useSearchParams(), navigate = useNavigate(), access = useSessionAccess()
  const meQuery = useReadQuery(
    'booking-me:' + (access.userId ?? 'anon'),
    useCallback(
      signal => access.userId
        ? apiRequest<{
            fullName?: string | null
            email?: string | null
            phoneNumber?: string | null
            dateOfBirth?: string | null
            nationality?: string | null
            documentType?: 'Passport' | 'NationalID' | null
            documentNumber?: string | null
          }>('/auth/me', { signal }).catch(() => null)
        : Promise.resolve(null),
      [access.userId],
    ),
  )
  const customerUser = meQuery.data
  const { draft, setDraft, saved, setSaved, uncertain, setUncertain, busy, setBusy, submitError: error,
    setSubmitError: setError, errors, setErrors, submissionLockRef, quoteIntent, setQuoteIntent,
    quoteUnknown, setQuoteUnknown, partyConfirmed, setPartyConfirmed, setPersonIds } = useLiveBooking()
  const heading = useRef<HTMLHeadingElement>(null), recovery = useRef<HTMLDivElement>(null)
  const [validationAttempt, setValidationAttempt] = useState(0), [clock, setClock] = useState(Date.now)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [quoteError, setQuoteError] = useState('')
  const [planFallbackNotice, setPlanFallbackNotice] = useState('')
  const [priceMismatchNotice, setPriceMismatchNotice] = useState('')
  const [priceMismatchAccepted, setPriceMismatchAccepted] = useState(false)
  const [changingCruise, setChangingCruise] = useState(false)
  const lastAutoQuotedRef = useRef<string>('')
  const ownerScope = pendingOwnerScope(access.userId)
  const [pendingState, setPendingState] = useState<{ scope: string; record: DurableBookingPending | null; storageError: boolean }>(() => {
    const initial = readDurableBookingPending(ownerScope)
    return { scope: ownerScope, ...initial }
  })
  const currentPending = pendingState.scope === ownerScope
    ? pendingState
    : { scope: ownerScope, ...readDurableBookingPending(ownerScope) }
  const pendingRecovery = currentPending.record
  const pendingStorageError = currentPending.storageError
  const state = transactionState({ busy, quoteUnknown, uncertain: uncertain || Boolean(pendingRecovery) || pendingStorageError, saved })
  const locked = state !== 'editable'
  const back = catalogReturn(params.get('from')), requestedCruise = params.get('cruiseId'), requestedOfferId = params.get('offerId')
  const appliedRequestedOfferRef = useRef<string>('')
  // If user opens booking flow for a new cruise after finishing a previous booking, clear the old receipt
  useEffect(() => {
    if (saved && requestedCruise && requestedCruise !== saved.cruiseId) {
      setDraft({ ...initialLiveBooking(), cruiseId: requestedCruise })
      setPersonIds([crypto.randomUUID()])
      setPartyConfirmed(false)
      setSaved(null)
      setQuoteIntent(null)
      setErrors({})
      setError('')
      setUncertain(false)
      setQuoteUnknown(false)
      submissionLockRef.current = false
      appliedRequestedOfferRef.current = ''
    }
  }, [saved, requestedCruise, setDraft, setPersonIds, setPartyConfirmed, setSaved, setQuoteIntent, setErrors, setError, setUncertain, setQuoteUnknown, submissionLockRef])
  // Auto-prefill full verified passenger profile on Step 3 so returning customers do not trigger 409 mismatch
  useEffect(() => {
    if (!customerUser || locked || draft.bookForOthers) return
    setDraft(current => {
      if (current.bookForOthers) return current
      const lead = current.passengers[0]
      if (!lead) return current
      const nextFullName = lead.fullName || customerUser.fullName || ''
      const nextEmail = lead.email || customerUser.email || ''
      const nextPhone = lead.phoneNumber || customerUser.phoneNumber || ''
      const nextDob = lead.dateOfBirth || customerUser.dateOfBirth || ''
      const rawNat = (customerUser.nationality || '').trim()
      const normalizedNat = /^vietnam/i.test(rawNat) ? 'VN' : rawNat
      const nextNationality = lead.nationality || normalizedNat
      const nextDocType = lead.documentType || customerUser.documentType || ''
      const nextDocNumber = lead.documentNumber || customerUser.documentNumber || ''
      if (
        nextFullName === lead.fullName
        && nextEmail === lead.email
        && nextPhone === lead.phoneNumber
        && nextDob === lead.dateOfBirth
        && nextNationality === lead.nationality
        && nextDocType === lead.documentType
        && nextDocNumber === lead.documentNumber
      ) return current
      const nextPassengers = [...current.passengers]
      nextPassengers[0] = {
        ...lead,
        fullName: nextFullName,
        email: nextEmail,
        phoneNumber: nextPhone,
        dateOfBirth: nextDob,
        nationality: nextNationality,
        documentType: nextDocType,
        documentNumber: nextDocNumber,
      }
      return { ...current, passengers: nextPassengers }
    })
  }, [customerUser, locked, draft.bookForOthers, setDraft])
  useEffect(() => {
    if (!quoteIntent?.quote.expiresAt) return
    const remaining = Date.parse(quoteIntent.quote.expiresAt) - Date.now()
    const timer = setTimeout(() => setClock(Date.now()), Math.max(0, remaining + 1))
    return () => clearTimeout(timer)
  }, [quoteIntent])
  useEffect(() => {
    if (requestedCruise && requestedCruise !== draft.cruiseId && !locked) {
      setDraft(d => ({ ...d, cruiseId: requestedCruise, currency: 'VND', passengers: d.passengers.map(p => clearV3Addons({ ...p, cabinId: '', tourPackageId: '', cabinSelectionMode: undefined, farePackageOfferId: undefined, farePackagePriceRevisionId: undefined })) }))
      setPartyConfirmed(false); setErrors({})
    }
  }, [requestedCruise, draft.cruiseId, locked, setDraft, setErrors, setPartyConfirmed])
  useEffect(() => {
    if (uncertain || quoteUnknown) recovery.current?.focus()
    else {
      const first = document.querySelector<HTMLElement>('[aria-invalid="true"]')
      if (first) first.focus()
      else heading.current?.focus()
    }
  }, [step, validationAttempt, saved, uncertain, quoteUnknown])
  const dirty = !saved && (
    partyConfirmed
    || draft.passengers.length > 1
    || Boolean(draft.notes.trim())
    || draft.passengers.some(p => p.fullName || p.email || p.phoneNumber || p.documentNumber || p.cabinId || p.farePackageOfferId || p.tourPackageId)
  )
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const cruises = useReadQuery('booking-published-cruises:' + (requestedCruise ?? 'all'), realBookingApi.cruises)
  const cabins = useReadQuery('booking-available-cabins:' + draft.cruiseId, useCallback(signal => draft.cruiseId ? realBookingApi.cabins(draft.cruiseId, signal) : Promise.resolve(null), [draft.cruiseId]))
  const packages = useReadQuery('booking-cruise-packages:' + draft.cruiseId, useCallback(signal => realBookingApi.packagesForCruise(draft.cruiseId, signal), [draft.cruiseId]))
  const fares = useReadQuery('booking-fares:' + draft.cruiseId, useCallback(signal => draft.cruiseId ? cruisePackageApi.available(draft.cruiseId, signal) : Promise.resolve(null), [draft.cruiseId]))
  const selected = cruises.data?.find(c => c.cruiseId === draft.cruiseId)
  const saleMode = resolveBookingSaleMode(selected, fares.data, cabins.data)
  const isCabinOnly = saleMode === 'cabin-only'
  const v3AddonsCruiseId = isCabinOnly ? draft.cruiseId : ''
  const v3Bundles = useReadQuery('booking-v3-bundles:' + v3AddonsCruiseId, useCallback(signal => v3AddonsCruiseId ? v3AddonsApi.availableBundles(v3AddonsCruiseId, signal) : Promise.resolve(null), [v3AddonsCruiseId]))
  const v3Insurance = useReadQuery('booking-v3-insurance:' + v3AddonsCruiseId, useCallback(signal => v3AddonsCruiseId ? v3AddonsApi.optionalInsuranceAddons(v3AddonsCruiseId, signal) : Promise.resolve(null), [v3AddonsCruiseId]))
  const isUnverifiedMode = Boolean(selected) && !cruises.loading && !cabins.loading && !fares.loading && saleMode === 'unverified'
  const usable = saleMode !== 'unverified' && quoteUsable(draft, quoteIntent, clock, { cabinOnly: isCabinOnly })
  const prevSaleModeRef = useRef<{ cruiseId: string; mode: BookingSaleMode } | null>(null)
  const [modeChangedNotice, setModeChangedNotice] = useState('')
  // Mode-change safety (HF16): invalidate unused quote/preview and revalidate cabins if authoritative sale mode changes while editable.
  useEffect(() => {
    if (!selected || locked || cruises.loading || cabins.loading || fares.loading) return
    const prev = prevSaleModeRef.current
    if (prev && prev.cruiseId === selected.cruiseId && prev.mode !== saleMode) {
      setQuoteIntent(null)
      lastAutoQuotedRef.current = ''
      setPriceMismatchNotice('')
      setPriceMismatchAccepted(false)
      setModeChangedNotice('Phương thức bán của chuyến vừa thay đổi từ máy chủ. Vui lòng kiểm tra lại phòng và báo giá trước khi tiếp tục.')
      if (saleMode !== 'unverified') {
        setDraft(current => {
          const nextPassengers = current.passengers.map((p, i) => {
            const base = saleMode !== 'cabin-only' ? clearV3Addons(p) : p
            if (!base.cabinId || base.cabinSelectionMode === 'CATEGORY_HOLD') return base
            const ok = eligibleCabins(cabins.data ?? [], current.passengers, i, saleMode === 'fare' ? fares.data : null, { cabinOnly: saleMode === 'cabin-only' }).some(c => c.cabinId === base.cabinId)
            return ok ? base : { ...base, cabinId: '' }
          })
          return { ...current, passengers: nextPassengers }
        })
      }
    }
    prevSaleModeRef.current = { cruiseId: selected.cruiseId, mode: saleMode }
  }, [selected, saleMode, locked, cruises.loading, cabins.loading, fares.loading, cabins.data, fares.data, setQuoteIntent, setDraft])
  useEffect(() => {
    const currency = selected?.saleCurrency === 'USD' ? 'USD' : 'VND'
    if (selected && !locked && draft.currency !== currency) setDraft(current => ({ ...current, currency }))
  }, [selected, locked, draft.currency, setDraft])
  // Pre-select requested offerId from Cruise Detail ("Đặt gói này") when fare catalog loads
  useEffect(() => {
    if (!requestedOfferId || locked || !fares.data?.offers.length) return
    const key = `${draft.cruiseId}:${requestedOfferId}`
    if (appliedRequestedOfferRef.current === key) return
    const match = fares.data.offers.find(o => o.selection.offerId === requestedOfferId)
    if (!match) return
    appliedRequestedOfferRef.current = key
    setDraft(current => ({
      ...current,
      passengers: current.passengers.map(p =>
        p.farePackageOfferId
          ? p
          : {
              ...p,
              farePackageOfferId: match.selection.offerId,
              farePackagePriceRevisionId: match.selection.priceRevisionId,
              tourPackageId: '',
            },
      ),
    }))
  }, [requestedOfferId, locked, fares.data, draft.cruiseId, setDraft])
  const choicesLoading = cruises.loading || cabins.loading || packages.loading || fares.loading
  const readError = cruises.error || cabins.error || fares.error
  const available = availableBookingStage(draft, partyConfirmed, selected, cabins.data, packages.data, fares.data, !access.userId || Boolean(draft.bookForOthers), clock)
  function path(next: number, cruiseId = draft.cruiseId) {
    const query = new URLSearchParams({ from: back })
    if (cruiseId) query.set('cruiseId', cruiseId)
    if (requestedOfferId && cruiseId === requestedCruise) query.set('offerId', requestedOfferId)
    return bookingStagePaths[next - 1] + '?' + query
  }
  function validate(stage: BookingStage) {
    let invalid: Record<string, string> = {}
    if (stage === 1) {
      if (!selected?.sellable || Date.parse(selected.departureDatetime) <= bookingNow() || !draft.passengers.length) invalid['real-booking-cruise'] = 'Chọn chuyến đang mở bán và ít nhất một hành khách.'
      else if (isUnverifiedMode) invalid['real-booking-cruise'] = 'Chưa thể xác minh phương thức bán của chuyến khởi hành. Vui lòng tải lại dữ liệu trước khi tiếp tục.'
    } else {
      const mode = stage === 2 ? 1 : stage === 3 ? 2 : 3
      invalid = bookingFieldErrors(draft, selected, cabins.data, undefined, mode, fares.data)
      if (mode !== 1 && (!access.userId || Boolean(draft.bookForOthers)) && !draft.passengers[0]?.email.trim()) invalid['person-0-email'] = 'Nhập email người đại diện để nhận hướng dẫn hợp đồng.'
      if (mode !== 2) {
        Object.assign(invalid, bookingPackageErrors(draft, packages.data), isCabinOnly ? {} : bookingCruisePackageSelectionErrors(draft, fares.data))
        if (isCabinOnly) Object.assign(invalid, bookingV3AddonsErrors(draft.passengers, draft.cruiseId, v3Bundles.data, v3Insurance.data, {
          bundlesUnavailable: v3Bundles.loading || Boolean(v3Bundles.error),
          insuranceUnavailable: v3Insurance.loading || Boolean(v3Insurance.error),
        }))
        const effectiveCatalog = saleMode === 'fare' ? fares.data : null
        draft.passengers.forEach((p, i) => {
          if (p.cabinSelectionMode !== 'CATEGORY_HOLD' && !eligibleCabins(cabins.data ?? [], draft.passengers, i, effectiveCatalog, { cabinOnly: isCabinOnly }).some(c => c.cabinId === p.cabinId)) invalid[`person-${i}-cabinId`] = 'Cabin không còn phù hợp với lựa chọn của cả nhóm. Vui lòng chọn lại.'
        })
      }
    }
    setErrors(invalid)
    if (Object.keys(invalid).length) setValidationAttempt(n => n + 1)
    return invalid
  }
  function showInvalid(invalid: Record<string, string>) {
    const id = Object.keys(invalid)[0]
    const target = id === 'real-booking-cruise' ? 1 : /-(cabinId|tourPackageId|farePackageOfferId|cabinSelectionMode|cabinGroupKey|servicePackageId|packageVoucherCode|optionalInsuranceSelectionId)$/.test(id) ? 2 : 3
    if (target !== step) navigate(path(target))
  }
  async function submit() {
    if (submissionLockRef.current || locked || pendingRecovery || pendingStorageError || saleMode === 'unverified' || !quoteIntent || !quoteUsable(draft, quoteIntent, bookingNow(), { cabinOnly: isCabinOnly })) return
    if (priceMismatchNotice && !priceMismatchAccepted) {
      setError('Giá phòng đã cập nhật so với lúc xem trước. Vui lòng xác nhận đã rà soát báo giá mới trước khi tạo đặt chỗ.')
      return
    }
    const invalid = validate(4)
    if (Object.keys(invalid).length) { showInvalid(invalid); return }
    const existing = readDurableBookingPending(ownerScope)
    if (existing.record || existing.storageError) {
      setPendingState({ scope: ownerScope, ...existing })
      setUncertain(true)
      setError('Đang có yêu cầu đặt chỗ chưa được đối chiếu. Vui lòng kiểm tra kết quả trước khi tạo đặt chỗ mới.')
      return
    }
    submissionLockRef.current = true; setBusy(true); setError('')
    let unknown = false
    let writeStarted = false
    const pendingRecord: DurableBookingPending = {
      schemaVersion: 2,
      ownerScope,
      ...buildRecoveryEvidence(quoteIntent.quote, {
        cruiseId: draft.cruiseId,
        idempotencyKey: quoteIntent.idempotencyKey,
        guestToken: quoteIntent.guestToken,
      }),
      quoteId: quoteIntent.quote.quoteId,
      fingerprint: quoteIntent.quote.fingerprint,
      createdAt: new Date().toISOString(),
      state: 'PENDING_WRITE',
    }
    try {
      const created = await createQuotedBooking(draft, quoteIntent, {
        cabinOnly: isCabinOnly,
        authenticatedUser: Boolean(access.userId),
        beforeWrite: () => {
          const persisted = writeDurableBookingPending(ownerScope, pendingRecord)
          if (!persisted) {
            setPendingState({ scope: ownerScope, record: null, storageError: true })
            throw new ApiError('Không thể lưu trạng thái chống trùng giao dịch trên trình duyệt. Đặt chỗ chưa được gửi để đảm bảo an toàn.', 500, 'STORAGE_WRITE_FAILED')
          }
          writeStarted = true
          setPendingState({ scope: ownerScope, record: pendingRecord, storageError: false })
        },
      })
      const cleared = writeDurableBookingPending(ownerScope, null)
      setPendingState({ scope: ownerScope, record: cleared ? null : pendingRecord, storageError: !cleared })
      if (!cleared) {
        setRecoveryFeedback('Đặt chỗ đã được ghi nhận thành công, nhưng trình duyệt chưa xóa được bản ghi chống trùng cục bộ. Không tạo thêm đặt chỗ mới trước khi làm mới phiên.')
      } else if (pendingRecord.hasOptionalInsurance) {
        setRecoveryFeedback('Đặt chỗ đã được tiếp nhận và đối chiếu phòng/tổng tiền. Hồ sơ chi tiết chưa hiển thị định danh bảo hiểm bổ sung đã mua (D06-BE-02).')
      }
      setSaved(created)
    }
    catch (value) {
      const failure = bookingMutationFailure(value)
      unknown = writeStarted && failure.uncertain
      if (unknown) {
        const uncertainRecord: DurableBookingPending = { ...pendingRecord, state: 'UNCERTAIN' }
        const updated = writeDurableBookingPending(ownerScope, uncertainRecord)
        // HF03-A: Never discard the previous durable record if the replacement write fails
        setPendingState({ scope: ownerScope, record: updated ? uncertainRecord : pendingRecord, storageError: !updated })
      } else if (writeStarted) {
        const cleared = writeDurableBookingPending(ownerScope, null)
        setPendingState({ scope: ownerScope, record: cleared ? null : pendingRecord, storageError: !cleared })
      }
      setUncertain(unknown)
      setError(!writeStarted && value instanceof ApiError && value.code === 'STORAGE_WRITE_FAILED' ? value.message : failure.message)
      if (!unknown) { setQuoteIntent(null); lastAutoQuotedRef.current = ''; cabins.retry(); packages.retry(); cruises.retry(); fares.retry(); if (isCabinOnly) { v3Bundles.retry(); v3Insurance.retry() } }
      requestAnimationFrame(() => heading.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    } finally { submissionLockRef.current = unknown; setBusy(false) }
  }

  const runAutoQuote = useCallback(async (targetDraft: typeof draft, cabinOnly: boolean) => {
    if (submissionLockRef.current || locked) return
    const key = quoteSelection(targetDraft, { cabinOnly })
    lastAutoQuotedRef.current = key
    setQuoteLoading(true)
    setQuoteError('')
    setPriceMismatchNotice('')
    setPriceMismatchAccepted(false)
    try {
      const preview = cabinOnly
        ? await requestCabinPricePreview(targetDraft.cruiseId, targetDraft.passengers, { cabins: cabins.data })
        : null
      const nextIntent = await requestBookingQuote(targetDraft, { cabinOnly })
      if (preview) {
        const check = reconcilePreviewWithQuote(preview, nextIntent.quote)
        if (!check.matched) setPriceMismatchNotice(check.reason ?? 'Giá phòng vừa cập nhật. Vui lòng rà soát lại báo giá mới.')
      }
      const eligible = nextIntent.quote.eligiblePaymentPlans
      if (eligible.length > 0 && !eligible.includes(targetDraft.paymentPlan)) {
        const fallbackPlan = eligible.includes('DEPOSIT')
          ? 'DEPOSIT'
          : eligible.includes('FULL')
            ? 'FULL'
            : eligible[0]
        const adjustedDraft = { ...targetDraft, paymentPlan: fallbackPlan }
        setDraft(current => (current.paymentPlan === fallbackPlan ? current : { ...current, paymentPlan: fallbackPlan }))
        setPlanFallbackNotice(`Phương án "${bookingPlanLabels[targetDraft.paymentPlan]}" không áp dụng do ngày khởi hành gần mốc thanh toán; hệ thống đã tự động chuyển sang "${bookingPlanLabels[fallbackPlan]}".`)
        const adjustedIntent = await requestBookingQuote(adjustedDraft, { cabinOnly })
        lastAutoQuotedRef.current = quoteSelection(adjustedDraft, { cabinOnly })
        setQuoteIntent(adjustedIntent)
        setClock(bookingNow())
        return
      }
      setQuoteIntent(nextIntent)
      setClock(bookingNow())
    } catch (value) {
      const unknown = mutationOutcomeUnknown(value)
      if (unknown) {
        setQuoteUnknown(true)
      } else if (value instanceof ApiError && [400, 409, 422].includes(value.status)) {
        setQuoteIntent(null)
        cabins.retry()
        fares.retry()
        if (cabinOnly) {
          v3Bundles.retry()
          v3Insurance.retry()
        }
      }
      setQuoteError(bookingTransactionFailure(value))
    } finally {
      setQuoteLoading(false)
    }
  }, [cabins, fares, locked, setDraft, setQuoteIntent, setQuoteUnknown, submissionLockRef, v3Bundles, v3Insurance])

  // Never keep a stale quote after economic selection changes
  const currentQuoteKey = quoteSelection(draft, { cabinOnly: isCabinOnly })
  const activeQuoteIntent = quoteIntent && quoteIntent.selection === currentQuoteKey ? quoteIntent : null
  // Auto-fetch authoritative quote when entering Step 4 or switching payment plan — NO manual "Kiểm tra giá" click needed!
  useEffect(() => {
    if (step !== 4 || locked || choicesLoading || Boolean(readError) || saleMode === 'unverified' || usable || quoteLoading) return
    if (lastAutoQuotedRef.current === currentQuoteKey) return
    void runAutoQuote(draft, isCabinOnly)
  }, [step, locked, choicesLoading, readError, saleMode, usable, quoteLoading, currentQuoteKey, draft, isCabinOnly, runAutoQuote])

  function handleSelectPlanOnReview(plan: typeof draft.paymentPlan) {
    if (plan === draft.paymentPlan || locked) return
    const nextDraft = { ...draft, paymentPlan: plan }
    setPlanFallbackNotice('')
    setDraft(nextDraft)
    setQuoteIntent(null)
    lastAutoQuotedRef.current = ''
  }

  function handleRefreshQuote() {
    if (locked || quoteLoading || saleMode === 'unverified') return
    setQuoteIntent(null)
    lastAutoQuotedRef.current = ''
    void runAutoQuote(draft, isCabinOnly)
  }

  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [termsError, setTermsError] = useState('')
  const [recovering, setRecovering] = useState(false)
  const [recoveryFeedback, setRecoveryFeedback] = useState('')
  const termsCheckboxRef = useRef<HTMLInputElement>(null)
  async function handleRecoverBooking() {
    const activeEvidence = pendingRecovery ?? (quoteIntent ? buildRecoveryEvidence(quoteIntent.quote, {
      cruiseId: draft.cruiseId,
      idempotencyKey: quoteIntent.idempotencyKey,
      guestToken: quoteIntent.guestToken,
    }) : null)
    if (!activeEvidence || recovering || busy) return
    setRecovering(true)
    setRecoveryFeedback('')
    try {
      const recovered = await recoverQuotedBooking(activeEvidence)
      const check = reconcileRecoveredBooking(activeEvidence, recovered)
      if (!check.verified && !check.partial && check.mismatchReason) {
        setRecoveryFeedback(check.mismatchReason + ' Không tự tạo đặt chỗ khác.')
        return
      }
      const cleared = writeDurableBookingPending(ownerScope, null)
      setPendingState({ scope: ownerScope, record: cleared ? null : pendingRecovery, storageError: !cleared })
      if (!cleared) {
        setRecoveryFeedback('Đã đối chiếu đặt chỗ thành công nhưng trình duyệt chưa xóa được bản ghi chống trùng cục bộ. Không tạo thêm đặt chỗ mới trước khi làm mới phiên.')
      } else if (check.partial && check.missingAttributions.length > 0) {
        setRecoveryFeedback(`Đã đối chiếu đặt chỗ (xác minh một phần): ${check.missingAttributions.join(' ')}`)
      }
      submissionLockRef.current = false
      setSaved(recovered)
      setUncertain(false)
      setError('')
    } catch (value) {
      if (value instanceof ApiError && value.status === 404) {
        setRecoveryFeedback('Chưa tìm thấy kết quả cho mã giao dịch này. Yêu cầu trước có thể chưa hoàn tất; không tự tạo đặt chỗ mới — hãy kiểm tra lại sau hoặc tra cứu đặt chỗ.')
      } else {
        setRecoveryFeedback(bookingTransactionFailure(value))
      }
    } finally {
      setRecovering(false)
    }
  }
  async function next(event: FormEvent) {
    event.preventDefault()
    if (locked || submissionLockRef.current) return
    const invalid = validate(step)
    if (Object.keys(invalid).length) { showInvalid(invalid); return }
    setError('')
    if (step < 4) {
      if (step === 1) setPartyConfirmed(true)
      navigate(path(step + 1)); return
    }
    if (!acceptedTerms) {
      setTermsError('Vui lòng tích xác nhận thông tin hành khách và đồng ý điều kiện đặt chỗ trước khi gửi.')
      termsCheckboxRef.current?.focus()
      return
    }
    setTermsError('')
    if (usable) {
      await submit()
      return
    }
    await runAutoQuote(draft, isCabinOnly)
  }
  if (saved) return <RealBookingFrame>{recoveryFeedback && <Notice title="Lưu ý đối chiếu đặt chỗ" tone={pendingStorageError ? 'warning' : 'info'}>{recoveryFeedback}</Notice>}<BookingReceipt booking={saved} headingRef={heading} onNew={() => {
    if (pendingStorageError) return
    setDraft(initialLiveBooking()); setPersonIds([crypto.randomUUID()]); setPartyConfirmed(false); setSaved(null); setQuoteIntent(null); setErrors({}); setError(''); setRecoveryFeedback(''); setUncertain(false); setQuoteUnknown(false); submissionLockRef.current = false; navigate('/cruises')
  }} /></RealBookingFrame>
  if (!locked && !choicesLoading && !readError && (!requestedCruise || requestedCruise === draft.cruiseId) && step > available) return <Navigate to={path(available)} replace />
  const selectedPhoto = selected ? primaryPhotoForCruise({
    title: selected.cruiseName,
    departurePort: selected.departurePortName,
    returnPort: selected.returnPortName,
  }) : null
  const selectedBenefits = [...new Map(
    draft.passengers
      .map(p => fares.data?.offers.find(o => o.selection.offerId === p.farePackageOfferId)?.selection)
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .flatMap(s => s.benefits)
      .filter(b => b.inclusion === 'INCLUDED' || b.inclusion === 'LIMITED_INCLUDED')
      .map(b => [b.resourceName, b.resourceName]),
  ).values()]
  const selectedOfferTotal = draft.passengers.reduce((sum, p) => {
    const offer = fares.data?.offers.find(o => o.selection.offerId === p.farePackageOfferId)
    return sum + (offer ? Number(offer.selection.amount) : 0)
  }, 0)
  const hasEstimatedTotal = selectedOfferTotal > 0 && draft.passengers.every(p => Boolean(p.farePackageOfferId))
  const summaryCurrency = activeQuoteIntent?.quote.currency ?? selected?.saleCurrency ?? draft.currency
  const formatSummaryMoney = (amount: number | null | undefined) => financialMoney(amount, summaryCurrency)
  const maxCabinCapacity = cabins.data?.length
    ? Math.max(...cabins.data.map(c => c.remainingCapacity).filter(n => Number.isFinite(n) && n > 0))
    : null
  return <RealBookingFrame><BookingFlowLayout stage={step} available={available} locked={locked} path={path} back={back} headingRef={heading} summary={<>
    {selectedPhoto && <div className={flow.summaryMedia}>
      <img src={selectedPhoto.image} alt={selected?.cruiseName ?? selectedPhoto.caption} width="800" height="500" />
      <div className={flow.summaryMediaOverlay}>
        {selected?.shipName && <span className={flow.summaryShipBadge}>{selected.shipName}</span>}
        {selected?.cruiseCode && <span className={flow.summaryCodeBadge}>{selected.cruiseCode}</span>}
      </div>
    </div>}
    <div className={flow.summaryBody}>
      <p className={flow.summaryEyebrow}>HÀNH TRÌNH CỦA BẠN</p>
      <h2>{selected?.cruiseName ?? 'Chọn chuyến khởi hành'}</h2>
      {selected?.departurePortName && (
        <p className={flow.summaryRouteLine}>
          {selected.departurePortName}{selected.returnPortName ? ` → ${selected.returnPortName}` : ''}
        </p>
      )}
      <div className={flow.summaryDateGrid}>
        <div>
          <span>Khởi hành</span>
          <strong>{bookingWhen(selected?.departureDatetime)}</strong>
        </div>
        <div>
          <span>Trở về</span>
          <strong>{bookingWhen(selected?.returnDatetime)}</strong>
        </div>
      </div>
      <div className={flow.summaryPartyPill}>
        <span>Phương thức bán</span>
        <strong>{choicesLoading ? 'Đang tải thông tin giá và phòng…' : bookingSaleModeLabels[saleMode]}</strong>
      </div>
      <div className={flow.summaryPartyPill}>
        <span>Hành khách &amp; phòng</span>
        <strong>{draft.passengers.length} khách · {groupPassengers(draft.passengers).length} phòng</strong>
      </div>
      {selectedBenefits.length > 0 && <details className={flow.summaryInclusions}>
        <summary>Bao gồm trong gói đã chọn ({selectedBenefits.length})</summary>
        <ul>{selectedBenefits.map(item => <li key={item}>{item}</li>)}</ul>
      </details>}
      {usable && quoteIntent && <div className={flow.summaryBreakdown}>
        {quoteIntent.quote.subtotalAmount != null && <div className={flow.summaryBreakdownRow}>
          <span>Giá gói ({draft.passengers.length} khách)</span>
          <strong>{formatSummaryMoney(quoteIntent.quote.subtotalAmount)}</strong>
        </div>}
        {quoteIntent.quote.taxesAndFeesAmount != null && <div className={flow.summaryBreakdownRow}>
          <span>Thuế &amp; phí cảng</span>
          <strong>{formatSummaryMoney(quoteIntent.quote.taxesAndFeesAmount)}</strong>
        </div>}
      </div>}
      <div className={flow.summaryTotalCard}>
        <span>{usable && quoteIntent ? 'Tổng báo giá chính thức' : hasEstimatedTotal ? 'Tạm tính tiền gói' : 'Tổng tiền dự kiến'}</span>
        <strong>
          {usable && quoteIntent
            ? formatSummaryMoney(quoteIntent.quote.totalAmount)
            : hasEstimatedTotal
              ? formatSummaryMoney(selectedOfferTotal)
              : 'Chọn gói để xem tạm tính'}
        </strong>
      </div>
      {usable && quoteIntent && quoteIntent.quote.installments.length > 0 && (
        <div className={flow.summaryDepositPill}>
          <span>{quoteIntent.quote.installments.length > 1 ? 'Cần đóng Đợt 1 (Đặt cọc)' : 'Cần thanh toán'}</span>
          <strong>{formatSummaryMoney(quoteIntent.quote.installments[0].amount)}</strong>
        </div>
      )}
    </div>
  </>}>
    {(uncertain || Boolean(pendingRecovery) || pendingStorageError || quoteUnknown) && <div ref={recovery} tabIndex={-1} role="region" aria-label="Cần đối chiếu kết quả"><Notice title={pendingStorageError ? 'Không đọc được trạng thái đối chiếu đặt chỗ' : (uncertain || pendingRecovery) ? 'Cần kiểm tra kết quả trước khi đặt lại' : 'Chưa nhận được kết quả báo giá'} tone="warning"><p>{pendingStorageError ? 'Trình duyệt không đọc hoặc không ghi được bản ghi chống trùng giao dịch. Đã khóa gửi đặt chỗ để đảm bảo an toàn; vui lòng tra cứu đặt chỗ hoặc liên hệ hỗ trợ.' : (uncertain || pendingRecovery) ? 'Hệ thống có thể đã tiếp nhận yêu cầu trước đó (trạng thái được giữ nguyên ngay cả khi tải lại trang). Đã khóa gửi lại để tránh tạo trùng. Bấm đối chiếu kết quả bằng mã giao dịch trước khi thử lại.' : 'Chưa có mã báo giá để đối chiếu. Thông tin đã nhập được giữ; vui lòng liên hệ bộ phận hỗ trợ trước khi tiếp tục.'}</p>{recoveryFeedback && <p role="alert">{recoveryFeedback}</p>}<div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>{(uncertain || pendingRecovery) && (pendingRecovery || quoteIntent) && <Button tone="primary" disabled={recovering} onClick={() => void handleRecoverBooking()}>{recovering ? 'Đang đối chiếu…' : 'Đối chiếu kết quả đặt chỗ'}</Button>}<ButtonLink tone="secondary" to="/booking/lookup">Tra cứu khi đã có mã</ButtonLink></div></Notice></div>}
    {!uncertain && recoveryFeedback && <Notice title="Đã đối chiếu trạng thái" tone="info">{recoveryFeedback}</Notice>}
    {modeChangedNotice && !uncertain && <Notice title="Phương thức bán đã cập nhật" tone="warning">{modeChangedNotice}</Notice>}
    {isUnverifiedMode && !readError && <Notice title="Chưa thể xác minh phương thức bán" tone="warning">Dữ liệu giá hoặc danh mục gói của chuyến chưa đồng nhất để xác định phương thức bán. Vui lòng tải lại hoặc chọn hành trình khác.</Notice>}
    {error && !uncertain && !quoteUnknown && <Notice title="Chưa hoàn tất yêu cầu" tone="error">{error}</Notice>}
    <form noValidate onSubmit={next}>
      {Object.keys(errors).length > 0 && <Notice title="Vui lòng kiểm tra thông tin" tone="error"><ul>{Object.entries(errors).map(([id, message]) => <li key={id}><button type="button" className={styles.errorLink} onClick={() => { const field = document.getElementById(id); if (field) field.focus(); else showInvalid({ [id]: message }) }}>{message}</button></li>)}</ul></Notice>}
      <fieldset disabled={locked} className={styles.draftFields}><div className={flow.section}>
        <BookingReadState {...cruises} publicResource="danh sách hành trình" />
        {step === 1 && <>
          {selected && !changingCruise ? (
            <section className={flow.selectedCruiseBanner} aria-label="Chuyến khởi hành đang chọn">
              {selectedPhoto && (
                <div className={flow.selectedCruiseThumb}>
                  <img src={selectedPhoto.image} alt={selected.cruiseName} width="320" height="200" />
                </div>
              )}
              <div className={flow.selectedCruiseInfo}>
                <div className={flow.selectedCruiseTags}>
                  {selected.cruiseCode && <span className={flow.selectedCruiseCode}>{selected.cruiseCode}</span>}
                  {selected.shipName && <span className={flow.selectedCruiseShip}>Tàu {selected.shipName}</span>}
                </div>
                <h2>{selected.cruiseName}</h2>
                <p className={flow.muted}>
                  {selected.departurePortName ?? ''}{selected.returnPortName ? ` → ${selected.returnPortName}` : ''}
                  {' · '}Khởi hành {bookingWhen(selected.departureDatetime)}
                </p>
              </div>
              <Button tone="secondary" size="compact" autoWidth onClick={() => setChangingCruise(true)}>
                Đổi chuyến
              </Button>
            </section>
          ) : (
            <Panel title="Chọn chuyến khởi hành">
              <div className={flow.section}>
                <Field htmlFor="real-booking-cruise" label="Hành trình đang mở bán *" error={errors['real-booking-cruise']}>
                  <select id="real-booking-cruise" value={draft.cruiseId} onChange={e => {
                    navigate(path(1, e.target.value))
                    setChangingCruise(false)
                    if (!e.target.value) {
                      setDraft(d => ({ ...d, cruiseId: '', passengers: d.passengers.map(p => ({ ...p, cabinId: '', tourPackageId: '', farePackageOfferId: undefined, farePackagePriceRevisionId: undefined, cabinSelectionMode: undefined })) }))
                      setPartyConfirmed(false); setErrors({})
                    }
                  }}>
                    <option value="">Chọn hành trình</option>
                    {cruises.data?.map(c => <option key={c.cruiseId} value={c.cruiseId}>{c.cruiseName} ({c.cruiseCode})</option>)}
                  </select>
                </Field>
                {selected && <Button tone="text" size="compact" autoWidth onClick={() => setChangingCruise(false)}>Giữ nguyên chuyến hiện tại</Button>}
              </div>
            </Panel>
          )}
          <BookingPartyStep maxCabinCapacity={maxCabinCapacity} cabinOnly={isCabinOnly} />
        </>}
        {step === 2 && <>
          <BookingReadState {...cabins} publicResource="phòng trống" />{!isCabinOnly && <BookingReadState {...fares} publicResource="gói du thuyền" />}
          {!isCabinOnly && packages.error && <Notice title="Chưa tải được gói dịch vụ tùy chọn" tone="warning"><Button tone="secondary" onClick={packages.retry}>Tải lại gói</Button></Notice>}
          {!choicesLoading && !readError && !isUnverifiedMode && fares.data && cabins.data && <CruisePackageCabinSelection cabinOnly={isCabinOnly} saleMode={saleMode} catalog={fares.data} cabins={cabins.data} shipId={selected?.shipId} render={renderShipModel} packages={packages.data} />}
          {!choicesLoading && !readError && isCabinOnly && cabins.data && (
            <V3OptionalAddonsSection
              cruiseId={draft.cruiseId}
              passengers={draft.passengers}
              cabins={cabins.data}
              bundles={v3Bundles.data}
              bundlesLoading={v3Bundles.loading}
              bundlesError={v3Bundles.error}
              onRetryBundles={v3Bundles.retry}
              insuranceAddons={v3Insurance.data}
              insuranceLoading={v3Insurance.loading}
              insuranceError={v3Insurance.error}
              onRetryInsurance={v3Insurance.retry}
              errors={errors}
              disabled={locked}
              onUpdatePassenger={(pIndex, updater) => {
                setQuoteIntent(null)
                lastAutoQuotedRef.current = ''
                setDraft(current => ({
                  ...current,
                  passengers: current.passengers.map((p, i) => (i === pIndex ? updater(p) : p)),
                }))
                setErrors({})
              }}
            />
          )}
        </>}
        {step === 3 && <>
          <PassengerDetailsFields
            publicJourney
            representativeEmailRequired={!access.userId || Boolean(draft.bookForOthers)}
            canSwitchLeadProfile={Boolean(access.userId)}
            usingOwnProfile={!draft.bookForOthers}
            onSelectLeadMode={useOwn => {
              if (locked) return
              setDraft(current => {
                const nextPassengers = [...current.passengers]
                if (nextPassengers[0]) {
                  nextPassengers[0] = useOwn
                    ? {
                        ...nextPassengers[0],
                        fullName: customerUser?.fullName || '',
                        email: customerUser?.email || '',
                        phoneNumber: customerUser?.phoneNumber || '',
                        dateOfBirth: customerUser?.dateOfBirth || '',
                        nationality: customerUser?.nationality || '',
                        documentType: customerUser?.documentType || '',
                        documentNumber: customerUser?.documentNumber || '',
                      }
                    : { ...nextPassengers[0], fullName: '', email: '', phoneNumber: '', dateOfBirth: '', nationality: '', documentType: '', documentNumber: '' }
                }
                return { ...current, bookForOthers: !useOwn, passengers: nextPassengers }
              })
            }}
          />
          <Panel title="Kế hoạch thanh toán"><div className={flow.section}>
            <div>
              <p className={flow.choiceGroupLabel}>Chọn hình thức thanh toán *</p>
              <div id="real-booking-plan" tabIndex={-1} className={flow.choiceCardGrid} role="group" aria-label="Kế hoạch thanh toán" aria-invalid={Boolean(errors['real-booking-plan'])}>
                {(Object.entries(bookingPlanLabels) as [typeof draft.paymentPlan, string][]).map(([key, label]) => {
                  const active = draft.paymentPlan === key
                  const desc = key === 'FULL'
                    ? 'Thanh toán toàn bộ 1 lần theo đúng báo giá và thời hạn giữ chỗ từ hệ thống.'
                    : key === 'DEPOSIT'
                      ? 'Đặt cọc đợt 1 để giữ cabin và thanh toán phần còn lại trước ngày khởi hành theo chính sách giá của chuyến.'
                      : 'Chia nhiều đợt thanh toán theo chính sách giá của chuyến; tỷ lệ và hạn từng đợt hiển thị chính xác ở bước Xác nhận.'
                  return <button
                    key={key}
                    type="button"
                    className={`${flow.choiceCard} ${active ? flow.choiceCardActive : ''}`}
                    aria-pressed={active}
                    onClick={() => setDraft(d => ({ ...d, paymentPlan: key }))}
                  >
                    <div className={flow.choiceCardHead}>
                      <span className={flow.choiceCardTitle}>{label}</span>
                      <span className={flow.choiceCardCheck} aria-hidden="true">✓</span>
                    </div>
                    <span className={flow.choiceCardDesc}>{desc}</span>
                  </button>
                })}
              </div>
              {errors['real-booking-plan'] && <p className={flow.inlineError} role="alert">{errors['real-booking-plan']}</p>}
            </div>
            <Field htmlFor="real-booking-notes" label="Ghi chú đặc biệt (tùy chọn)" error={errors['real-booking-notes']}><textarea id="real-booking-notes" maxLength={500} placeholder="Ví dụ: yêu cầu chế độ ăn, kỷ niệm ngày cưới, hỗ trợ di chuyển…" value={draft.notes} onChange={e => setDraft(d => ({ ...d, notes: e.target.value }))} /></Field>
          </div></Panel>
        </>}
        {step === 4 && (
          <>
            {priceMismatchNotice && (
              <Notice title="Giá phòng đã được cập nhật" tone="warning">
                <p>{priceMismatchNotice}</p>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={priceMismatchAccepted}
                    onChange={e => { setPriceMismatchAccepted(e.target.checked); if (e.target.checked) setError('') }}
                  />
                  <span>Tôi đã rà soát giá phòng mới và đồng ý tiếp tục tạo đặt chỗ.</span>
                </label>
              </Notice>
            )}
            {planFallbackNotice && (
              <Notice title="Đã điều chỉnh kế hoạch thanh toán" tone="info">
                {planFallbackNotice}
              </Notice>
            )}
            <BookingReviewStep
              draft={draft}
              cruise={selected}
              cabins={cabins.data}
              fares={fares.data}
              packages={packages.data}
              intent={quoteIntent}
              usable={usable}
              quoteLoading={quoteLoading}
              quoteError={quoteError}
              onSelectPlan={handleSelectPlanOnReview}
              onRefreshQuote={handleRefreshQuote}
              path={path}
            />
            <div>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '14px 16px', background: 'var(--ui-surface, #fff)', border: `1px solid ${termsError ? 'var(--status-error, #b42318)' : 'var(--ui-border, #d5e0e4)'}`, borderRadius: '8px', cursor: 'pointer', fontSize: '14px', lineHeight: 1.55 }}>
                <input
                  ref={termsCheckboxRef}
                  id="booking-accept-terms"
                  type="checkbox"
                  checked={acceptedTerms}
                  aria-invalid={Boolean(termsError)}
                  aria-describedby={termsError ? 'booking-accept-terms-error' : undefined}
                  onChange={e => { setAcceptedTerms(e.target.checked); if (e.target.checked) { setTermsError(''); setError('') } }}
                  style={{ marginTop: '2px' }}
                />
                <span>Tôi xác nhận thông tin hành khách là chính xác và đồng ý với điều kiện đặt chỗ, lịch thanh toán và chính sách hợp đồng của OceVie Cruises. *</span>
              </label>
              {termsError && <p id="booking-accept-terms-error" className={flow.inlineError} role="alert">{termsError}</p>}
            </div>
          </>
        )}
        {readError && step > 2 && <><BookingReadState {...cabins} publicResource="phòng trống" /><BookingReadState {...fares} publicResource="gói du thuyền" /></>}
        {(() => {
          const submitDisabledReason = locked
            ? 'Yêu cầu đặt chỗ đang được xử lý hoặc cần đối chiếu kết quả trước khi gửi lại.'
            : choicesLoading
              ? 'Đang tải dữ liệu chuyến, phòng trống và gói du thuyền từ máy chủ…'
              : readError
                ? 'Không tải đủ dữ liệu bắt buộc từ máy chủ. Vui lòng thử tải lại trước khi tiếp tục.'
                : isUnverifiedMode
                  ? 'Chưa thể xác minh phương thức bán của chuyến khởi hành từ máy chủ.'
                  : step === 4 && quoteLoading
                  ? 'Đang lấy báo giá và lịch thanh toán chính thức từ máy chủ…'
                  : step === 4 && !usable
                    ? 'Cần báo giá còn hiệu lực từ máy chủ trước khi xác nhận đặt chỗ.'
                    : step === 4 && Boolean(priceMismatchNotice) && !priceMismatchAccepted
                      ? 'Vui lòng xác nhận đã rà soát giá phòng mới trước khi tạo đặt chỗ.'
                      : ''
          return (
            <div className={flow.actions}>
              {step > 1 && <Button tone="secondary" onClick={() => navigate(path(step - 1))}>Quay lại</Button>}
              <Button
                type="submit"
                busy={busy || quoteLoading}
                disabled={Boolean(submitDisabledReason)}
                aria-describedby={submitDisabledReason ? 'booking-submit-disabled-hint' : undefined}
              >
                {step === 1
                  ? 'Tiếp tục chọn gói & cabin'
                  : step === 2
                    ? 'Tiếp tục nhập thông tin'
                    : step === 3
                      ? 'Xem xác nhận & lịch thanh toán'
                      : 'Tạo đặt chỗ'}
              </Button>
              {submitDisabledReason && (
                <p id="booking-submit-disabled-hint" className={styles.helper} role="status" aria-live="polite">
                  {submitDisabledReason}
                </p>
              )}
            </div>
          )
        })()}
      </div></fieldset>
    </form>
  </BookingFlowLayout></RealBookingFrame>
}
