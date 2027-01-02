import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router'
import {
  Badge,
  Button,
  CleanCoreDateTimeInput,
  DataTable,
  Empty,
  Field,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { createIdempotencyAttempt } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { isIncompleteOrInvalidDateSentinel } from '@/shared/lib/clean-core-date-input'
import { formatOfflineReviewReasonLabel } from '@/shared/lib/clean-core-labels'
import {
  CRUISE_STATUS_LABELS,
  formatVnDateTime,
  listCruises,
  type CruiseDetail,
} from './planning-api'
import {
  ACTUAL_STOP_EVENT_TYPE_LABELS,
  commitOperationalEstimate,
  evaluateAllowedActualStopEvents,
  getOperationalTimeline,
  isDefinitiveNonCreatedError,
  listActualStopEvents,
  listCruiseOfflineReviewsForStudio,
  normalizeActualEventType,
  patchTimingIncident,
  previewOperationalEstimate,
  recordActualStopEvent,
  reportTimingIncident,
  resolveCruiseOfflineReview,
  sanitizeOpsNarrativeVi,
  TIMING_INCIDENT_CATEGORY_LABELS,
  type ActualStopEventType,
  type ActualStopEventView,
  type CruiseOfflineReviewItem,
  type OfflineReviewResolutionAction,
  type OperationalEstimatePayloadInput,
  type OperationalEstimatePreviewResponse,
  type OperationalTimelineView,
  type TimingIncidentCategory,
  type TimingIncidentView,
} from './trip-operations-api'
import { formatStrictMinutes, toIctDateTimeLocal, toIctOffsetTimestamp } from './draft-leg-preview-helpers'
import styles from './PlanningWorkspace.module.css'

function formatPortOfflineEventTypeVi(eventType: string): string {
  switch (eventType.trim().toUpperCase()) {
    case 'CHECKIN':
    case 'BOARDING_CHECKIN':
      return 'Thủ tục đầu chuyến'
    case 'ACTIVITY_ATTENDANCE':
    case 'ATTENDANCE':
      return 'Điểm danh hoạt động'
    case 'SERVICE_USAGE':
      return 'Lượt dùng dịch vụ'
    default:
      return 'Sự kiện ngoại tuyến'
  }
}

export function PortOperationsWorkspacePage({
  actorRole,
}: {
  actorRole: 'STAFF_MANAGER' | 'ACTIVITY_SERVICE_MANAGER' | 'OPERATIONS_MANAGER'
}) {
  const location = useLocation()
  const requestedCruiseId = (() => {
    const st = location.state as { selectedCruiseId?: unknown } | null
    if (st && typeof st.selectedCruiseId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(st.selectedCruiseId)) {
      return st.selectedCruiseId
    }
    return null
  })()
  const [cruises, setCruises] = useState<readonly CruiseDetail[]>([])
  const [selectedCruiseId, setSelectedCruiseId] = useState('')
  const [timeline, setTimeline] = useState<OperationalTimelineView | null>(null)
  const [loadingList, setLoadingList] = useState(true)
  const [settledTimelineKey, setSettledTimelineKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const timelineKey = selectedCruiseId ? `${selectedCruiseId}|${reloadTick}` : ''
  const loadingTimeline = Boolean(timelineKey) && settledTimelineKey !== timelineKey

  // Modals
  const [modal, setModal] = useState<'incident' | 'edit-incident' | 'estimate' | 'actual' | null>(null)
  const [busy, setBusy] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  // Inline Offline Reviews modal on /staff (FE-ADM-05 #2)
  const [offlineReviewsOpen, setOfflineReviewsOpen] = useState(false)
  const [offlineReviewsReloadTick, setOfflineReviewsReloadTick] = useState(0)
  const [offlineReviewsSnap, setOfflineReviewsSnap] = useState<{
    key: string
    items: readonly CruiseOfflineReviewItem[] | null
    error: string | null
  } | null>(null)
  const [offlineResolveTarget, setOfflineResolveTarget] = useState<CruiseOfflineReviewItem | null>(null)
  const [offlineResolveAction, setOfflineResolveAction] = useState<OfflineReviewResolutionAction>('APPROVE_REPROCESS')
  const [offlineResolveNote, setOfflineResolveNote] = useState('')
  const [offlineResolveBusy, setOfflineResolveBusy] = useState(false)
  const [offlineResolveError, setOfflineResolveError] = useState<string | null>(null)
  const [offlineResolveSuccess, setOfflineResolveSuccess] = useState<string | null>(null)

  const offlineReviewsKey =
    offlineReviewsOpen && selectedCruiseId ? `${selectedCruiseId}|${offlineReviewsReloadTick}` : ''
  const offlineReviewsLoading = Boolean(offlineReviewsKey) && offlineReviewsSnap?.key !== offlineReviewsKey
  const offlineReviews = offlineReviewsKey && offlineReviewsSnap?.key === offlineReviewsKey ? offlineReviewsSnap.items : null
  const offlineReviewsError = offlineReviewsKey && offlineReviewsSnap?.key === offlineReviewsKey ? offlineReviewsSnap.error : null

  useEffect(() => {
    if (!offlineReviewsKey || !selectedCruiseId) return
    const controller = new AbortController()
    listCruiseOfflineReviewsForStudio({
      cruiseId: selectedCruiseId,
      status: 'NEEDS_REVIEW',
      signal: controller.signal,
    })
      .then(items => {
        if (!controller.signal.aborted) {
          setOfflineReviewsSnap({ key: offlineReviewsKey, items, error: null })
        }
      })
      .catch(err => {
        if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
        setOfflineReviewsSnap({
          key: offlineReviewsKey,
          items: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách bản ghi ngoại tuyến cần rà soát.',
        })
      })
    return () => controller.abort()
  }, [offlineReviewsKey, selectedCruiseId])

  async function handleResolveOfflineReviewOnStaff(e: FormEvent) {
    e.preventDefault()
    if (!selectedCruiseId || !offlineResolveTarget || offlineResolveBusy) return
    if (!offlineResolveNote.trim()) {
      setOfflineResolveError('Vui lòng nhập ghi chú lý do xử lý bản ghi ngoại tuyến.')
      return
    }
    setOfflineResolveBusy(true)
    setOfflineResolveError(null)
    try {
      const effectiveAction: OfflineReviewResolutionAction = offlineResolveTarget.legacyV34
        ? 'REJECT_CLOSE'
        : offlineResolveAction
      await resolveCruiseOfflineReview({
        cruiseId: selectedCruiseId,
        reviewId: offlineResolveTarget.reviewId,
        action: effectiveAction,
        note: offlineResolveNote,
      })
      setOfflineResolveSuccess(
        effectiveAction === 'APPROVE_REPROCESS'
          ? 'Đã chấp nhận xử lý lại bản ghi ngoại tuyến.'
          : 'Đã từ chối và đóng bản ghi ngoại tuyến.',
      )
      setOfflineResolveTarget(null)
      setOfflineResolveNote('')
      setOfflineReviewsReloadTick(t => t + 1)
      setReloadTick(t => t + 1)
    } catch (err) {
      setOfflineResolveError(err instanceof CleanCoreApiError ? err.message : 'Không thể xử lý bản ghi ngoại tuyến.')
    } finally {
      setOfflineResolveBusy(false)
    }
  }

  // Incident form (R1.1-02: exact TimingIncidentCreateRequest contract)
  const [incPortId, setIncPortId] = useState('')
  const [incCategory, setIncCategory] = useState<TimingIncidentCategory>('OPERATIONAL')
  const [incDelayKnown, setIncDelayKnown] = useState(false)
  const [incReportedDelayMin, setIncReportedDelayMin] = useState('')
  const [incOccurredLocal, setIncOccurredLocal] = useState('')
  const [incInternalNote, setIncInternalNote] = useState('')
  const [incPublicSummary, setIncPublicSummary] = useState('')
  const incidentAttemptRef = useRef(createIdempotencyAttempt())

  // Edit / resolve existing incident form (FE-OPS-04)
  const [editIncidentTarget, setEditIncidentTarget] = useState<TimingIncidentView | null>(null)
  const [editIncStatus, setEditIncStatus] = useState<'OPEN' | 'MONITORING' | 'RESOLVED'>('OPEN')
  const [editIncDelayKnown, setEditIncDelayKnown] = useState(false)
  const [editIncDelayMin, setEditIncDelayMin] = useState('')
  const [editIncInternalNote, setEditIncInternalNote] = useState('')
  const [editIncPublicSummary, setEditIncPublicSummary] = useState('')

  // Estimate form (mutually exclusive: delayDeltaMinutes vs absolute timestamps; never sends shiftActivities)
  const [estStopId, setEstStopId] = useState('')
  const [estIncidentId, setEstIncidentId] = useState('')
  const [estMode, setEstMode] = useState<'DELTA' | 'ABSOLUTE'>('DELTA')
  const [estDeltaMin, setEstDeltaMin] = useState('')
  const [estArrLocal, setEstArrLocal] = useState('')
  const [estDepLocal, setEstDepLocal] = useState('')
  const [estInternalNote, setEstInternalNote] = useState('')
  const [estPublicNotice, setEstPublicNotice] = useState('')
  const [estConfirmStopIds, setEstConfirmStopIds] = useState<readonly string[]>([])
  const [previewResult, setEstPreview] = useState<{
    value: OperationalEstimatePreviewResponse
    input: OperationalEstimatePayloadInput
    timeline: OperationalTimelineView
    key: string
  } | null>(null)
  const previewSeq = useRef(0)
  function invalidateEstimate() {
    previewSeq.current += 1
    estimateAttemptRef.current.reset()
    setEstPreview(null)
    setEstConfirmStopIds([])
    setModalError(null)
  }
  const estimateAttemptRef = useRef(createIdempotencyAttempt())

  // Actual stop event / correction form
  const [actStopId, setActStopId] = useState('')
  const [actEventType, setActEventType] = useState<ActualStopEventType>('ACTUAL_ARRIVAL')
  const [actOccurredLocal, setActOccurredLocal] = useState('')
  const [actSupersedesEvent, setActSupersedesEvent] = useState<ActualStopEventView | null>(null)
  const [actCorrectionReason, setActCorrectionReason] = useState('')
  const [actInternalNote, setActInternalNote] = useState('')
  const actualAttemptRef = useRef(createIdempotencyAttempt())
  const [actualEvents, setActualEvents] = useState<readonly ActualStopEventView[]>([])
  const [actualEventsError, setActualEventsError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    listCruises({ signal: controller.signal })
      .then(list => {
        if (!controller.signal.aborted) {
          setCruises(list)
          const matchedFromState = requestedCruiseId
            ? list.find(c => c.id === requestedCruiseId) ?? null
            : null
          const preferred = matchedFromState ?? list.find(c => c.status === 'IN_PROGRESS') ?? list[0]
          setSelectedCruiseId(prev => {
            if (matchedFromState) return matchedFromState.id
            return prev && list.some(c => c.id === prev) ? prev : preferred?.id ?? ''
          })
          setLoadingList(false)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chuyến được phân công.')
        setLoadingList(false)
      })
    return () => controller.abort()
  }, [requestedCruiseId])

  useEffect(() => {
    if (!selectedCruiseId || !timelineKey) return
    const controller = new AbortController()
    Promise.all([
      getOperationalTimeline({ cruiseId: selectedCruiseId, signal: controller.signal }),
      listActualStopEvents({ cruiseId: selectedCruiseId, signal: controller.signal })
        .then(items => ({ ok: true as const, items }))
        .catch(err => {
          if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) {
            return { ok: true as const, items: [] as ActualStopEventView[] }
          }
          return {
            ok: false as const,
            error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải đầy đủ lịch sử sự kiện thực tế tại cảng.',
          }
        }),
    ])
      .then(([res, eventsRes]) => {
        if (!controller.signal.aborted) {
          setTimeline(res)
          if (eventsRes.ok) {
            setActualEvents(eventsRes.items.length > 0 ? eventsRes.items : res.actualEvents)
            setActualEventsError(null)
          } else {
            setActualEvents(res.actualEvents)
            setActualEventsError(eventsRes.error)
          }
          setError(null)
          setSettledTimelineKey(timelineKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setTimeline(null)
        setActualEvents([])
        setActualEventsError(null)
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải dòng thời gian vận hành tại cảng.')
        setSettledTimelineKey(timelineKey)
      })
    return () => controller.abort()
  }, [selectedCruiseId, timelineKey])

  const selectedCruise = cruises.find(c => c.id === selectedCruiseId) ?? null
  const cruiseStatus = timeline?.cruiseStatus ?? selectedCruise?.status ?? ''
  // BE PR #163 (BE-02 + R02): Only assigned STAFF_MANAGER may write actual events, timing incidents,
  // or preview/commit operational estimates; OPERATIONS_MANAGER has read-only access.
  const canWrite = actorRole === 'STAFF_MANAGER' && cruiseStatus === 'IN_PROGRESS' && !loadingTimeline && timeline?.cruiseId === selectedCruiseId
  const maxStopSeq = timeline && timeline.stops.length > 0 ? Math.max(...timeline.stops.map(s => s.seq)) : 0

  async function handleSubmitIncident(e: FormEvent) {
    e.preventDefault()
    if (busy || !timeline || !canWrite) return
    if (isIncompleteOrInvalidDateSentinel(incOccurredLocal)) {
      setModalError('Thời điểm phát sinh sự cố chưa hợp lệ (định dạng dd/MM/yyyy HH:mm).')
      document.getElementById('inc-occurred')?.focus()
      return
    }
    const occurredAt = toIctOffsetTimestamp(incOccurredLocal)
    if (!occurredAt) {
      setModalError('Vui lòng nhập thời điểm xảy ra sự cố hợp lệ.')
      document.getElementById('inc-occurred')?.focus()
      return
    }
    if (Date.parse(occurredAt) > Date.now() + 5 * 60_000) {
      setModalError('Thời điểm phát sinh sự cố không được ở tương lai (cho phép sai lệch đồng hồ tối đa 5 phút).')
      document.getElementById('inc-occurred')?.focus()
      return
    }
    if (!incInternalNote.trim() && !incPublicSummary.trim()) {
      setModalError('Vui lòng nhập ghi chú nội bộ hoặc tóm tắt công khai cho sự cố.')
      return
    }
    let reportedDelayMinutes: number | null = null
    if (incDelayKnown) {
      const parsed = Number(incReportedDelayMin)
      if (!incReportedDelayMin.trim() || !Number.isInteger(parsed) || parsed < 0) {
        setModalError('Số phút trễ phải là số nguyên không âm (hoặc bỏ chọn đã xác định thời gian trễ).')
        return
      }
      reportedDelayMinutes = parsed
    }
    const fingerprint = JSON.stringify({
      cruiseId: timeline.cruiseId,
      cruisePortId: incPortId || null,
      category: incCategory,
      delayKnown: incDelayKnown,
      reportedDelayMinutes,
      occurredAt,
      internalNote: incInternalNote.trim(),
      publicSafeSummary: incPublicSummary.trim(),
    })
    setBusy(true)
    setModalError(null)
    try {
      const clientRequestId = incidentAttemptRef.current.keyFor(fingerprint)
      await reportTimingIncident({
        cruiseId: timeline.cruiseId,
        cruisePortId: incPortId || null,
        cruiseLegId: null,
        category: incCategory,
        delayKnown: incDelayKnown,
        reportedDelayMinutes,
        publicSafeSummary: incPublicSummary || null,
        internalNote: incInternalNote || null,
        occurredAt,
        clientRequestId,
      })
      incidentAttemptRef.current.reset()
      setModal(null)
      setFeedback('Đã ghi nhận sự cố thời gian. Kế hoạch đã duyệt gốc được giữ nguyên.')
      setReloadTick(t => t + 1)
    } catch (err) {
      // FE-OPS-03: Preserve Idempotency-Key across timeout/network/5xx retries to avoid duplicates
      if (isDefinitiveNonCreatedError(err)) incidentAttemptRef.current.reset()
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError('Không thể ghi nhận sự cố vì chuyến không còn ở trạng thái Đang vận hành hoặc kỳ đồng bộ ngoại tuyến đã đóng (Quản lý vận hành có thể mở lại kỳ đồng bộ trong không gian chuyến nếu cần hiệu chỉnh).')
      } else if (err instanceof CleanCoreApiError && err.status === 422) {
        setModalError('Thời điểm phát sinh sự cố không được ở tương lai (cho phép sai lệch đồng hồ tối đa 5 phút).')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể ghi nhận sự cố thời gian.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleUpdateIncident(e: FormEvent) {
    e.preventDefault()
    if (busy || !timeline || !canWrite || !editIncidentTarget) return
    let reportedDelayMinutes: number | null = null
    if (editIncDelayKnown) {
      const parsed = Number(editIncDelayMin)
      if (!editIncDelayMin.trim() || !Number.isInteger(parsed) || parsed < 0) {
        setModalError('Số phút trễ phải là số nguyên không âm (hoặc bỏ chọn đã xác định thời gian trễ).')
        return
      }
      reportedDelayMinutes = parsed
    }
    setBusy(true)
    setModalError(null)
    try {
      await patchTimingIncident({
        cruiseId: timeline.cruiseId,
        incidentId: editIncidentTarget.id,
        revision: editIncidentTarget.revision,
        status: editIncStatus,
        delayKnown: editIncDelayKnown,
        reportedDelayMinutes,
        internalNote: editIncInternalNote,
        publicSafeSummary: editIncPublicSummary,
      })
      setModal(null)
      setEditIncidentTarget(null)
      setFeedback(editIncStatus === 'RESOLVED' ? 'Đã đóng sự cố thời gian.' : 'Đã cập nhật thông tin sự cố thời gian.')
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError('Sự cố đã thay đổi phiên bản hoặc kỳ đồng bộ ngoại tuyến của chuyến đã đóng. Đang tải lại dữ liệu mới nhất.')
        setReloadTick(t => t + 1)
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật sự cố thời gian.')
      }
    } finally {
      setBusy(false)
    }
  }

  const targetStop = timeline?.stops.find(stop => stop.stopId === estStopId)
  const previewMatches = previewResult && previewResult.timeline === timeline
    && previewResult.key === timelineKey && previewResult.input.stopId === estStopId
    && previewResult.input.baseRevision === targetStop?.estimateRevision
  const estPreview = previewMatches ? previewResult.value : null

  async function handlePreviewEstimate(e: FormEvent) {
    e.preventDefault()
    if (busy || !timeline || !canWrite || targetStop?.estimateRevision == null) return
    if (estMode === 'DELTA') {
      const deltaNum = Number(estDeltaMin)
      if (!estDeltaMin.trim() || !Number.isInteger(deltaNum) || deltaNum === 0) {
        setModalError('Số phút thay đổi phải là số nguyên khác 0 (ví dụ: 30 hoặc -15).')
        document.getElementById('est-delta')?.focus()
        return
      }
    }
    if (estMode === 'ABSOLUTE') {
      if (isIncompleteOrInvalidDateSentinel(estArrLocal)) {
        setModalError('Giờ đến dự kiến mới chưa hợp lệ (định dạng dd/MM/yyyy HH:mm).')
        document.getElementById('est-arr')?.focus()
        return
      }
      if (isIncompleteOrInvalidDateSentinel(estDepLocal)) {
        setModalError('Giờ rời dự kiến mới chưa hợp lệ (định dạng dd/MM/yyyy HH:mm).')
        document.getElementById('est-dep')?.focus()
        return
      }
      const arrIso = estArrLocal ? toIctOffsetTimestamp(estArrLocal) : undefined
      const depIso = estDepLocal ? toIctOffsetTimestamp(estDepLocal) : undefined
      if (!arrIso && !depIso) {
        setModalError('Vui lòng nhập ít nhất một mốc giờ đến hoặc giờ rời dự kiến mới.')
        document.getElementById('est-arr')?.focus()
        return
      }
      if (arrIso && depIso && Date.parse(depIso) <= Date.parse(arrIso)) {
        setModalError('Giờ rời dự kiến mới phải sau giờ đến dự kiến mới.')
        document.getElementById('est-dep')?.focus()
        return
      }
    }
    const seq = ++previewSeq.current
    setBusy(true)
    setModalError(null)
    setEstPreview(null)
    try {
      const input: OperationalEstimatePayloadInput = {
        baseRevision: targetStop.estimateRevision,
        stopId: estStopId,
        incidentId: estIncidentId || null,
        mode: estMode,
        delayDeltaMinutes: estMode === 'DELTA' ? Number(estDeltaMin) : undefined,
        estimatedArrivalAt: estMode === 'ABSOLUTE' ? toIctOffsetTimestamp(estArrLocal) : undefined,
        estimatedDepartureAt: estMode === 'ABSOLUTE' ? toIctOffsetTimestamp(estDepLocal) : undefined,
        internalNote: estInternalNote || null,
        publicNotice: estPublicNotice || null,
      }
      const value = await previewOperationalEstimate({ cruiseId: timeline.cruiseId, input })
      if (seq === previewSeq.current) {
        setEstPreview({ value, input, timeline, key: timelineKey })
        // Pre-select downstream stops whose projected estimate differs from current timeline
        const currentByStop = new Map(timeline.stops.map(s => [s.stopId, s]))
        const shiftedDownstream = value.stops
          .filter(ps => {
            if (ps.stopId === estStopId) return false
            const cur = currentByStop.get(ps.stopId)
            return Boolean(
              cur
                && (ps.estimatedArrivalAt !== cur.estimatedArrivalAt
                  || ps.estimatedDepartureAt !== cur.estimatedDepartureAt),
            )
          })
          .map(ps => ps.stopId)
        setEstConfirmStopIds(shiftedDownstream)
      }
    } catch (err) {
      if (seq !== previewSeq.current) return
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setReloadTick(t => t + 1)
        setModalError('Không thể xem trước tác động vì chuyến không còn ở trạng thái Đang vận hành, phiên bản lịch đã thay đổi hoặc kỳ đồng bộ ngoại tuyến đã đóng. Đang tải lại dữ liệu mới nhất.')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước tác động cập nhật dự kiến.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleCommitEstimate() {
    if (busy || !timeline || !previewResult || estPreview?.feasible !== true || !canWrite) return
    const payloadInput: OperationalEstimatePayloadInput = {
      ...previewResult.input,
      ...(estConfirmStopIds.length > 0 ? { confirmStopIds: estConfirmStopIds } : {}),
    }
    const fingerprint = JSON.stringify({ cruiseId: timeline.cruiseId, ...payloadInput })
    setBusy(true)
    setModalError(null)
    try {
      const clientRequestId = estimateAttemptRef.current.keyFor(fingerprint)
      const updated = await commitOperationalEstimate({
        cruiseId: timeline.cruiseId,
        input: { ...payloadInput, clientRequestId },
      })
      estimateAttemptRef.current.reset()
      setTimeline(updated)
      setEstPreview(null)
      setEstConfirmStopIds([])
      setModal(null)
      setFeedback('Đã cập nhật mốc dự kiến vận hành. Kế hoạch gốc và giờ hoạt động không bị tự động thay đổi.')
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        estimateAttemptRef.current.reset()
        setEstPreview(null)
        setModalError('Phiên bản dòng thời gian đã thay đổi hoặc kỳ đồng bộ ngoại tuyến của chuyến đã đóng. Đang tải lại dữ liệu mới nhất để đối chiếu trước khi lưu.')
        setReloadTick(t => t + 1)
      } else if (isDefinitiveNonCreatedError(err)) {
        estimateAttemptRef.current.reset()
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu mốc dự kiến vận hành.')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu mốc dự kiến vận hành.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmitActualEvent(e: FormEvent) {
    e.preventDefault()
    if (busy || !timeline || !canWrite) return
    if (isIncompleteOrInvalidDateSentinel(actOccurredLocal)) {
      setModalError('Thời điểm thực tế chưa hợp lệ (định dạng dd/MM/yyyy HH:mm).')
      document.getElementById('act-time')?.focus()
      return
    }
    const occurredIso = toIctOffsetTimestamp(actOccurredLocal)
    if (!actStopId || !occurredIso) {
      setModalError('Vui lòng chọn điểm dừng và nhập thời điểm thực tế hợp lệ.')
      document.getElementById('act-time')?.focus()
      return
    }
    if (actSupersedesEvent && !actCorrectionReason.trim()) {
      setModalError('Khi đính chính sự kiện thực tế phải nhập lý do đính chính.')
      return
    }
    const fingerprint = JSON.stringify({
      cruiseId: timeline.cruiseId,
      stopId: actStopId,
      eventType: actEventType,
      occurredAt: occurredIso,
      supersedesEventId: actSupersedesEvent?.id ?? null,
      correctionReason: actCorrectionReason.trim(),
      operationalNote: actInternalNote.trim() || null,
    })
    setBusy(true)
    setModalError(null)
    try {
      const clientEventId = actualAttemptRef.current.keyFor(fingerprint)
      await recordActualStopEvent({
        cruiseId: timeline.cruiseId,
        stopId: actStopId,
        clientEventId,
        eventType: actEventType,
        occurredAt: occurredIso,
        supersedesEventId: actSupersedesEvent?.id ?? null,
        correctionReason: actSupersedesEvent ? actCorrectionReason : null,
        internalNote: actInternalNote || null,
      })
      actualAttemptRef.current.reset()
      setModal(null)
      setActSupersedesEvent(null)
      setFeedback(
        actSupersedesEvent
          ? 'Đã ghi nhận bản đính chính sự kiện thực tế (bản gốc vẫn được lưu vết).'
          : 'Đã ghi nhận mốc thời gian thực tế tại cảng.',
      )
      setReloadTick(t => t + 1)
    } catch (err) {
      if (isDefinitiveNonCreatedError(err)) actualAttemptRef.current.reset()
      setModalError(
        err instanceof CleanCoreApiError && err.code
          ? err.message
          : err instanceof CleanCoreApiError && err.status === 422
            ? 'Mốc thời gian thực tế không hợp lệ theo trình tự chuyến (rời cảng trước ≤ đến cảng ≤ xuống bờ < trở lại tàu ≤ rời cảng ≤ đến cảng sau).'
            : err instanceof CleanCoreApiError && err.status === 409
              ? 'Không thể ghi nhận sự kiện vì chuyến không còn Đang vận hành hoặc kỳ đồng bộ ngoại tuyến đã đóng (Quản lý vận hành có thể mở lại kỳ đồng bộ trong không gian chuyến nếu cần hiệu chỉnh).'
              : err instanceof CleanCoreApiError
                ? err.message
                : 'Không thể ghi nhận sự kiện thực tế.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Vận hành tại cảng & cập nhật thời gian chuyến"
        description={
          actorRole === 'STAFF_MANAGER'
            ? 'Theo dõi kế hoạch đã duyệt, báo sự cố trễ, cập nhật dự kiến sau khi xem trước và ghi nhận mốc thực tế cho chuyến đang vận hành được phân công.'
            : actorRole === 'OPERATIONS_MANAGER'
              ? 'Theo dõi dòng thời gian vận hành tại cảng, sự cố và mốc thực tế các chuyến (chế độ chỉ xem; Quản lý nhân sự chuyến phụ trách thực hiện ghi nhận).'
              : 'Theo dõi dòng thời gian vận hành và cảnh báo hoạt động bị ảnh hưởng (chỉ xem; không tự thay đổi giờ hoạt động hay quyền lợi hành khách).'
        }
        actions={
          actorRole === 'STAFF_MANAGER' ? (
            <Button
              type="button"
              tone="secondary"
              autoWidth
              disabled={!selectedCruiseId}
              onClick={() => {
                setOfflineResolveTarget(null)
                setOfflineResolveError(null)
                setOfflineResolveSuccess(null)
                setOfflineReviewsOpen(true)
              }}
            >
              Rà soát bản ghi ngoại tuyến
            </Button>
          ) : undefined
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {error && <Notice tone="error" title="Không thể tải dữ liệu vận hành">{error}</Notice>}

      <Panel title="Chọn chuyến du thuyền đang phụ trách">
        {loadingList ? (
          <Loading label="Đang tải danh sách chuyến…" />
        ) : error && cruises.length === 0 ? null : cruises.length === 0 ? (
          <Empty title="Chưa có chuyến du thuyền nào trong phạm vi phân công" />
        ) : (
          <div className={styles.actionRow} style={{ alignItems: 'flex-end', gap: 12 }}>
            <div style={{ flex: '1 1 540px', minWidth: 'min(340px, 100%)' }}>
              <Field htmlFor="ops-cruise-select" label="Chuyến du thuyền">
                <select
                  id="ops-cruise-select"
                  value={selectedCruiseId}
                  onChange={e => {
                    setSelectedCruiseId(e.target.value)
                    setOfflineReviewsOpen(false)
                    setFeedback(null)
                    setError(null)
                  }}
                >
                  {(() => {
                    const inProgress = cruises.filter(c => c.status === 'IN_PROGRESS')
                    const others = cruises.filter(c => c.status !== 'IN_PROGRESS')
                    if (inProgress.length > 0 && others.length > 0) {
                      return (
                        <>
                          <optgroup label={`Đang vận hành — cho phép ghi nhận (${inProgress.length})`}>
                            {inProgress.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.code} · {CRUISE_STATUS_LABELS[c.status] ?? 'Đang vận hành'} — {c.title}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label={`Các chuyến khác — chỉ xem (${others.length})`}>
                            {others.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.code} · {CRUISE_STATUS_LABELS[c.status] ?? 'Đang cập nhật'} — {c.title}
                              </option>
                            ))}
                          </optgroup>
                        </>
                      )
                    }
                    return cruises.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {CRUISE_STATUS_LABELS[c.status] ?? 'Đang cập nhật'} — {c.title}
                      </option>
                    ))
                  })()}
                </select>
              </Field>
            </div>
            {canWrite && timeline && (
              <div className={styles.actionRow} style={{ flexShrink: 0 }}>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    incidentAttemptRef.current.reset()
                    setIncPortId(timeline.stops[0]?.stopId ?? '')
                    setIncCategory('OPERATIONAL')
                    setIncDelayKnown(false)
                    setIncReportedDelayMin('')
                    setIncOccurredLocal(toIctDateTimeLocal(new Date().toISOString()))
                    setIncInternalNote('')
                    setIncPublicSummary('')
                    setModalError(null)
                    setModal('incident')
                  }}
                >
                  Báo sự cố thời gian
                </Button>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    estimateAttemptRef.current.reset()
                    setEstStopId(timeline.stops[0]?.stopId ?? '')
                    setEstIncidentId('')
                    setEstMode('DELTA')
                    setEstDeltaMin('')
                    setEstArrLocal('')
                    setEstDepLocal('')
                    setEstInternalNote('')
                    setEstPublicNotice('')
                    setEstConfirmStopIds([])
                    setEstPreview(null)
                    setModalError(null)
                    setModal('estimate')
                  }}
                >
                  Cập nhật giờ dự kiến
                </Button>
                <Button
                  type="button"
                  tone="primary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    actualAttemptRef.current.reset()
                    const firstStop = timeline.stops[0] ?? null
                    const allowance = firstStop ? evaluateAllowedActualStopEvents(firstStop, maxStopSeq) : null
                    setActStopId(firstStop?.stopId ?? '')
                    setActEventType(allowance?.recommendedNext ?? allowance?.allowedTypes[0] ?? 'ACTUAL_ARRIVAL')
                    setActOccurredLocal(toIctDateTimeLocal(new Date().toISOString()))
                    setActSupersedesEvent(null)
                    setActCorrectionReason('')
                    setActInternalNote('')
                    setModalError(null)
                    setModal('actual')
                  }}
                >
                  Ghi nhận thực tế
                </Button>
              </div>
            )}
          </div>
        )}
      </Panel>

      {selectedCruise && !canWrite && actorRole === 'STAFF_MANAGER' && (
        <Notice tone="info" title="Chỉ cho phép cập nhật khi chuyến đang vận hành">
          Chuyến hiện đang ở trạng thái <strong>{CRUISE_STATUS_LABELS[selectedCruise.status] ?? 'Đang cập nhật'}</strong>. Các thao tác ghi chỉ mở khi chuyến đang vận hành và bạn được phân công phụ trách.
        </Notice>
      )}

      {loadingTimeline ? (
        <Panel><Loading label="Đang tải dòng thời gian vận hành…" /></Panel>
      ) : timeline ? (
        <>
          {timeline.downstreamConflicts.length > 0 && (
            <Notice tone="warning" title={`Cảnh báo xung đột các chặng kế tiếp (${timeline.downstreamConflicts.length})`}>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                {timeline.downstreamConflicts.map((c, idx) => (
                  <li key={`${c.code}-${idx}`}>{sanitizeOpsNarrativeVi(c.message)}</li>
                ))}
              </ul>
            </Notice>
          )}

          <Panel title={`Dòng thời gian vận hành (${timeline.stops.length} điểm dừng${timeline.revision > 0 ? ` · Phiên bản #${timeline.revision}` : ''})`}>
            <DataTable
              label="So sánh Kế hoạch đã duyệt, Dự kiến cập nhật và Thực tế"
              headers={canWrite ? ['Điểm dừng', 'Kế hoạch đã duyệt', 'Dự kiến cập nhật', 'Thực tế', 'Độ trễ', 'Thao tác nhanh'] : ['Điểm dừng', 'Kế hoạch đã duyệt', 'Dự kiến cập nhật', 'Thực tế', 'Độ trễ']}
              compact
              stickyLastColumn={canWrite}
            >
              {timeline.stops.map(s => {
                const stopAllowance = evaluateAllowedActualStopEvents(s, maxStopSeq)
                const nextRecommendedEvent = stopAllowance.recommendedNext ?? stopAllowance.allowedTypes[0] ?? null
                const quickActionLabel =
                  nextRecommendedEvent === 'ACTUAL_ARRIVAL'
                    ? 'Ghi đến'
                    : nextRecommendedEvent === 'ACTUAL_DEPARTURE'
                      ? 'Ghi rời'
                      : nextRecommendedEvent === 'ACTUAL_RETURN_TO_SHIP'
                        ? 'Ghi lên tàu'
                        : 'Ghi thực tế'
                return (
                <tr key={s.stopId}>
                  <td style={{ minWidth: 110, maxWidth: 148 }}>
                    <strong>#{s.seq} {s.portName ?? s.portCode}</strong>
                    <div className={styles.metaText}>{s.portCode}</div>
                    {s.overdueNeedsReport && (
                      <div style={{ marginTop: 4 }}><Badge label="Quá giờ — cần báo cáo" tone="warning" /></div>
                    )}
                    {s.arrivalExceedsMaxSpeed && (
                      <div style={{ marginTop: 4 }}><Badge label="Cảnh báo tốc độ thực tế" tone="error" /></div>
                    )}
                    {s.arrivalDiscrepancyNote && (
                      <div className={styles.metaText}>{sanitizeOpsNarrativeVi(s.arrivalDiscrepancyNote)}</div>
                    )}
                  </td>
                  <td style={{ fontSize: '0.75rem', lineHeight: 1.45, paddingInline: 8 }}>
                    <div className={styles.nowrap}>Đến: {formatVnDateTime(s.plannedArrivalAt)}</div>
                    <div className={styles.nowrap}>Rời: {formatVnDateTime(s.plannedDepartureAt)}</div>
                  </td>
                  <td style={{ fontSize: '0.75rem', lineHeight: 1.45, paddingInline: 8 }}>
                    <div className={styles.nowrap}>Đến: <strong>{formatVnDateTime(s.estimatedArrivalAt)}</strong></div>
                    <div className={styles.nowrap}>Rời: <strong>{formatVnDateTime(s.estimatedDepartureAt)}</strong></div>
                  </td>
                  <td style={{ fontSize: '0.75rem', lineHeight: 1.45, paddingInline: 8 }}>
                    <div className={styles.nowrap}>Đến: <strong>{formatVnDateTime(s.actualArrivalAt)}</strong></div>
                    {s.actualDisembarkAt && (
                      <div className={styles.nowrap}>Xuống bờ: <strong>{formatVnDateTime(s.actualDisembarkAt)}</strong></div>
                    )}
                    {s.actualReturnToShipAt && (
                      <div className={styles.nowrap}>Lên lại tàu: <strong>{formatVnDateTime(s.actualReturnToShipAt)}</strong></div>
                    )}
                    <div className={styles.nowrap}>Rời: <strong>{formatVnDateTime(s.actualDepartureAt)}</strong></div>
                  </td>
                  <td style={{ minWidth: 102, fontSize: '0.75rem', lineHeight: 1.45, paddingInline: 8 }}>
                    {s.actualArrivalAt ? (
                      <>
                        <div className={styles.nowrap}>
                          Thực tế: <strong>{formatStrictMinutes(s.actualDelayMinutes)}</strong>
                        </div>
                        {s.estimatedDelayMinutes !== null && (
                          <div className={`${styles.metaText} ${styles.nowrap}`}>
                            Dự kiến: {formatStrictMinutes(s.estimatedDelayMinutes)}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className={styles.nowrap}>
                        Dự kiến: <strong>{formatStrictMinutes(s.estimatedDelayMinutes)}</strong>
                      </div>
                    )}
                  </td>
                  {canWrite && (
                    <td className={styles.nowrap} style={{ minWidth: 136, paddingInline: 8 }}>
                      <div className={styles.actionRow} style={{ flexWrap: 'nowrap', gap: 6 }}>
                        {nextRecommendedEvent && (
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              actualAttemptRef.current.reset()
                              setActStopId(s.stopId)
                              setActEventType(nextRecommendedEvent)
                              setActOccurredLocal(toIctDateTimeLocal(new Date().toISOString()))
                              setActSupersedesEvent(null)
                              setActCorrectionReason('')
                              setActInternalNote('')
                              setModalError(null)
                              setModal('actual')
                            }}
                          >
                            {quickActionLabel}
                          </Button>
                        )}
                        <Button
                          type="button"
                          tone="text"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            estimateAttemptRef.current.reset()
                            setEstStopId(s.stopId)
                            setEstIncidentId('')
                            setEstMode('DELTA')
                            setEstDeltaMin('')
                            setEstArrLocal('')
                            setEstDepLocal('')
                            setEstInternalNote('')
                            setEstPublicNotice('')
                            setEstConfirmStopIds([])
                            setEstPreview(null)
                            setModalError(null)
                            setModal('estimate')
                          }}
                        >
                          Dự kiến
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
                )
              })}
            </DataTable>
          </Panel>

          {(() => {
            const activeAffected = timeline.affectedActivities.filter(a => !a.status || a.status === 'ACTIVE')
            if (activeAffected.length === 0) return null
            return (
              <Panel title={`Cảnh báo hoạt động bị ảnh hưởng (${activeAffected.length})`}>
                <Notice tone="warning" title="Không tự động đổi giờ hoạt động hoặc quyền lợi hành khách">
                  Các hoạt động dưới đây cần Quản lý hoạt động & dịch vụ rà soát và phối hợp xử lý thủ công theo quy định.
                </Notice>
                <DataTable label="Hoạt động bị ảnh hưởng" headers={['Hoạt động', 'Khung giờ gốc', 'Lý do ảnh hưởng']} compact>
                  {activeAffected.map((act, idx) => (
                    <tr key={`${act.windowId ?? 'w'}-${idx}`}>
                      <td><strong>{act.offeringName}</strong></td>
                      <td className={styles.nowrap}>{formatVnDateTime(act.plannedStartsAt)} → {formatVnDateTime(act.plannedEndsAt)}</td>
                      <td>{sanitizeOpsNarrativeVi(act.impactReason)}</td>
                    </tr>
                  ))}
                </DataTable>
              </Panel>
            )
          })()}

          {timeline.incidents.length > 0 && (() => {
            const stopLabelById = new Map(timeline.stops.map(s => [s.stopId, `#${s.seq} ${s.portName ?? s.portCode}`]))
            return (
            <Panel title={`Sự cố thời gian đã ghi nhận (${timeline.incidents.length})`}>
              <DataTable label="Sự cố thời gian tại cảng" headers={['Điểm dừng', 'Thời điểm', 'Nguyên nhân', 'Trễ ghi nhận', 'Tóm tắt công khai', 'Ghi chú nội bộ', 'Trạng thái', 'Thao tác']} compact stickyLastColumn>
                {timeline.incidents.map(inc => (
                  <tr key={inc.id}>
                    <td className={styles.nowrap}>
                      {inc.cruisePortId ? (stopLabelById.get(inc.cruisePortId) ?? 'Điểm dừng') : 'Toàn chuyến'}
                    </td>
                    <td className={styles.nowrap}>{formatVnDateTime(inc.occurredAt)}</td>
                    <td className={styles.nowrap}>{TIMING_INCIDENT_CATEGORY_LABELS[inc.category]}</td>
                    <td className={styles.nowrap}>
                      {inc.delayKnown && inc.reportedDelayMinutes !== null
                        ? formatStrictMinutes(inc.reportedDelayMinutes)
                        : 'Chưa xác định'}
                    </td>
                    <td>{inc.publicSafeSummary ?? '—'}</td>
                    <td>{inc.internalNote ?? '—'}</td>
                    <td className={styles.nowrap}>
                      <Badge
                        label={
                          inc.status === 'RESOLVED'
                            ? 'Đã xử lý'
                            : inc.status === 'MONITORING'
                              ? 'Đang theo dõi'
                              : 'Đang mở'
                        }
                        tone={
                          inc.status === 'RESOLVED'
                            ? 'success'
                            : inc.status === 'MONITORING'
                              ? 'warning'
                              : 'error'
                        }
                      />
                    </td>
                    <td className={styles.nowrap}>
                      {canWrite && inc.status !== 'RESOLVED' ? (
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            setEditIncidentTarget(inc)
                            setEditIncStatus(inc.status === 'RESOLVED' ? 'RESOLVED' : inc.status === 'MONITORING' ? 'MONITORING' : 'OPEN')
                            setEditIncDelayKnown(inc.delayKnown)
                            setEditIncDelayMin(inc.reportedDelayMinutes !== null ? String(inc.reportedDelayMinutes) : '')
                            setEditIncInternalNote(inc.internalNote ?? '')
                            setEditIncPublicSummary(inc.publicSafeSummary ?? '')
                            setModalError(null)
                            setModal('edit-incident')
                          }}
                        >
                          Cập nhật / Đóng
                        </Button>
                      ) : (
                        <span className={styles.metaText}>—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </DataTable>
            </Panel>
            )
          })()}

          {actualEventsError && (
            <Notice tone="warning" title="Chưa tải được đầy đủ danh sách sự kiện thực tế tại cảng">
              <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{actualEventsError} Vui lòng tải lại để đối chiếu trước khi ghi nhận mốc mới tránh trùng lặp.</span>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                  Thử tải lại
                </Button>
              </div>
            </Notice>
          )}

          {actualEvents.length > 0 && (() => {
            const stopLabelById = new Map(timeline.stops.map(s => [s.stopId, `#${s.seq} ${s.portName ?? s.portCode}`]))
            const supersededIds = new Set(actualEvents.map(ev => ev.supersedesEventId).filter((id): id is string => Boolean(id)))
            return (
            <Panel title={`Sự kiện thực tế đã ghi nhận (${actualEvents.length})`}>
              <DataTable label="Sự kiện thực tế tại cảng" headers={['Điểm dừng', 'Loại', 'Thời điểm thực tế', 'Đính chính', 'Ghi chú vận hành', 'Thao tác']} compact stickyLastColumn>
                {actualEvents.map(ev => {
                  const normalizedType = normalizeActualEventType(ev.eventType)
                  const isSuperseded = supersededIds.has(ev.id)
                  return (
                    <tr key={ev.id}>
                      <td className={styles.nowrap}>{stopLabelById.get(ev.stopId) ?? 'Điểm dừng'}</td>
                      <td className={styles.nowrap}>
                        <Badge label={ACTUAL_STOP_EVENT_TYPE_LABELS[normalizedType]} tone="neutral" />
                      </td>
                      <td className={styles.nowrap}><strong>{formatVnDateTime(ev.occurredAt)}</strong></td>
                      <td>
                        {isSuperseded
                          ? <Badge label="Đã có bản đính chính mới hơn" tone="neutral" />
                          : ev.supersedesEventId
                            ? `Đính chính (${ev.correctionReason ?? '—'})`
                            : 'Bản gốc'}
                      </td>
                      <td>
                        <div>{ev.internalNote ?? '—'}</div>
                        {ev.exceedsMaxSpeed && (
                          <div style={{ marginTop: 4 }}>
                            <Badge label="Cảnh báo tốc độ tối đa" tone="error" />
                          </div>
                        )}
                        {ev.discrepancyNote && (
                          <div className={styles.metaText} style={{ marginTop: 4 }}>
                            {sanitizeOpsNarrativeVi(ev.discrepancyNote)}
                          </div>
                        )}
                      </td>
                      <td>
                        {canWrite && !isSuperseded ? (
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              actualAttemptRef.current.reset()
                              setActStopId(ev.stopId)
                              setActEventType(normalizedType)
                              setActOccurredLocal(toIctDateTimeLocal(ev.occurredAt))
                              setActSupersedesEvent(ev)
                              setActCorrectionReason('')
                              setActInternalNote(ev.internalNote ?? '')
                              setModalError(null)
                              setModal('actual')
                            }}
                          >
                            Đính chính
                          </Button>
                        ) : (
                          <span className={styles.metaText}>—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </DataTable>
            </Panel>
            )
          })()}
        </>
      ) : null}

      {/* Incident Modal (R1.1-02) */}
      {modal === 'incident' && timeline && (
        <Modal
          title="Báo sự cố thời gian tại cảng"
          onClose={() => { if (!busy) setModal(null) }}
          busy={busy}
          dirty={Boolean(incDelayKnown || incReportedDelayMin.trim() || incInternalNote.trim() || incPublicSummary.trim())}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-incident-form" tone="primary" autoWidth busy={busy}>Ghi nhận sự cố</Button>
            </div>
          }
        >
          <form id="cc-incident-form" className={styles.formStack} onSubmit={handleSubmitIncident} noValidate>
            {modalError && <Notice tone="error" title="Không thể ghi nhận sự cố">{modalError}</Notice>}
            <div className={styles.formGrid}>
              <Field htmlFor="inc-stop" label="Điểm dừng liên quan">
                <select id="inc-stop" value={incPortId} onChange={e => { incidentAttemptRef.current.reset(); setIncPortId(e.target.value) }}>
                  <option value="">Toàn chuyến</option>
                  {timeline.stops.map(s => <option key={s.stopId} value={s.stopId}>#{s.seq} {s.portName ?? s.portCode}</option>)}
                </select>
              </Field>
              <Field htmlFor="inc-category" label="Nhóm nguyên nhân *">
                <select
                  id="inc-category"
                  value={incCategory}
                  onChange={e => { incidentAttemptRef.current.reset(); setIncCategory(e.target.value as TimingIncidentCategory) }}
                >
                  {(Object.keys(TIMING_INCIDENT_CATEGORY_LABELS) as TimingIncidentCategory[]).map(cat => (
                    <option key={cat} value={cat}>{TIMING_INCIDENT_CATEGORY_LABELS[cat]}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field htmlFor="inc-occurred" label="Thời điểm phát sinh sự cố *">
              <CleanCoreDateTimeInput
                id="inc-occurred"
                emitSentinels
                value={incOccurredLocal}
                onChangeLocal={next => { incidentAttemptRef.current.reset(); setIncOccurredLocal(next) }}
              />
            </Field>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={!incDelayKnown}
                onChange={e => { incidentAttemptRef.current.reset(); setIncDelayKnown(!e.target.checked) }}
              />
              Chưa xác định thời gian trễ (không tự điền 0 phút)
            </label>
            {incDelayKnown && (
              <Field htmlFor="inc-delay" label="Số phút trễ ghi nhận *">
                <input
                  id="inc-delay"
                  type="number"
                  min={0}
                  step={1}
                  value={incReportedDelayMin}
                  onChange={e => { incidentAttemptRef.current.reset(); setIncReportedDelayMin(e.target.value) }}
                />
              </Field>
            )}
            <Field htmlFor="inc-internal" label="Ghi chú nội bộ (chỉ nhân sự vận hành thấy) *" hint={`${incInternalNote.length} / 1.000 ký tự`}>
              <input id="inc-internal" type="text" maxLength={1000} value={incInternalNote} onChange={e => { incidentAttemptRef.current.reset(); setIncInternalNote(e.target.value) }} />
            </Field>
            <Field htmlFor="inc-public" label="Tóm tắt an toàn được phép công khai cho hành khách (tùy chọn)" hint={`${incPublicSummary.length} / 500 ký tự`}>
              <input id="inc-public" type="text" maxLength={500} value={incPublicSummary} onChange={e => { incidentAttemptRef.current.reset(); setIncPublicSummary(e.target.value) }} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Edit / Resolve Incident Modal (FE-OPS-04) */}
      {modal === 'edit-incident' && editIncidentTarget && timeline && (() => {
        const origStatus = editIncidentTarget.status === 'RESOLVED' ? 'RESOLVED' : editIncidentTarget.status === 'MONITORING' ? 'MONITORING' : 'OPEN'
        const origDelay = editIncidentTarget.reportedDelayMinutes !== null ? String(editIncidentTarget.reportedDelayMinutes) : ''
        const editIncDirty =
          editIncStatus !== origStatus
          || editIncDelayKnown !== editIncidentTarget.delayKnown
          || editIncDelayMin !== origDelay
          || editIncInternalNote !== (editIncidentTarget.internalNote ?? '')
          || editIncPublicSummary !== (editIncidentTarget.publicSafeSummary ?? '')
        return (
        <Modal
          title="Cập nhật / Đóng sự cố thời gian"
          description={`Nguyên nhân: ${TIMING_INCIDENT_CATEGORY_LABELS[editIncidentTarget.category]} · Phiên bản #${editIncidentTarget.revision}`}
          onClose={() => { if (!busy) setModal(null) }}
          busy={busy}
          dirty={editIncDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-edit-incident-form" tone="primary" autoWidth busy={busy}>Lưu cập nhật</Button>
            </div>
          }
        >
          <form id="cc-edit-incident-form" className={styles.formStack} onSubmit={handleUpdateIncident} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật sự cố">{modalError}</Notice>}
            <Field htmlFor="edit-inc-status" label="Trạng thái xử lý *">
              <select id="edit-inc-status" value={editIncStatus} onChange={e => setEditIncStatus(e.target.value as 'OPEN' | 'MONITORING' | 'RESOLVED')} disabled={busy}>
                <option value="OPEN">Đang mở</option>
                <option value="MONITORING">Đang theo dõi</option>
                <option value="RESOLVED">Đã xử lý (đóng sự cố)</option>
              </select>
            </Field>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={!editIncDelayKnown}
                onChange={e => setEditIncDelayKnown(!e.target.checked)}
                disabled={busy}
              />
              Chưa xác định thời gian trễ (không tự điền 0 phút)
            </label>
            {editIncDelayKnown && (
              <Field htmlFor="edit-inc-delay" label="Số phút trễ ghi nhận *">
                <input
                  id="edit-inc-delay"
                  type="number"
                  min={0}
                  step={1}
                  value={editIncDelayMin}
                  onChange={e => setEditIncDelayMin(e.target.value)}
                  disabled={busy}
                />
              </Field>
            )}
            <Field htmlFor="edit-inc-internal" label="Ghi chú nội bộ (chỉ nhân sự vận hành thấy)" hint={`${editIncInternalNote.length} / 1.000 ký tự`}>
              <input id="edit-inc-internal" type="text" maxLength={1000} value={editIncInternalNote} onChange={e => setEditIncInternalNote(e.target.value)} disabled={busy} />
            </Field>
            <Field htmlFor="edit-inc-public" label="Tóm tắt an toàn công khai cho hành khách (tùy chọn)" hint={`${editIncPublicSummary.length} / 500 ký tự`}>
              <input id="edit-inc-public" type="text" maxLength={500} value={editIncPublicSummary} onChange={e => setEditIncPublicSummary(e.target.value)} disabled={busy} />
            </Field>
          </form>
        </Modal>
        )
      })()}

      {/* Estimate Modal (Preview -> Commit) */}
      {modal === 'estimate' && timeline && (() => {
        const openIncidents = timeline.incidents.filter(i => i.status !== 'RESOLVED')
        const estDirty = Boolean(
          estDeltaMin.trim()
          || estArrLocal.trim()
          || estDepLocal.trim()
          || estInternalNote.trim()
          || estPublicNotice.trim()
          || estIncidentId
          || estPreview,
        )
        return (
        <Modal
          title="Cập nhật dự kiến thời gian tại cảng"
          description="Chọn một trong hai cách nhập: số phút thay đổi hoặc mốc giờ tuyệt đối (không gửi cả hai). Luôn xem trước tác động trước khi lưu."
          onClose={() => { if (!busy) setModal(null) }}
          busy={busy}
          dirty={estDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-estimate-form" disabled={!canWrite || targetStop?.estimateRevision == null} tone="secondary" autoWidth busy={busy}>Xem trước tác động</Button>
              <Button type="button" tone="primary" autoWidth busy={busy} disabled={!canWrite || estPreview?.feasible !== true} onClick={() => void handleCommitEstimate()}>
                Lưu mốc dự kiến
              </Button>
            </div>
          }
        >
          <form id="cc-estimate-form" className={styles.formStack} onSubmit={handlePreviewEstimate} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật dự kiến">{modalError}</Notice>}
            {targetStop?.estimateRevision == null && !loadingTimeline && (
              <Notice tone="warning" title="Chưa xác định được phiên bản giờ dự kiến">
                <Button type="button" tone="secondary" autoWidth onClick={() => setReloadTick(t => t + 1)}>Tải lại lịch cảng</Button>
              </Notice>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="est-stop" label="Điểm dừng *">
                <select id="est-stop" value={estStopId} onChange={e => { invalidateEstimate(); setEstStopId(e.target.value) }}>
                  {timeline.stops.map(s => <option key={s.stopId} value={s.stopId}>#{s.seq} {s.portName ?? s.portCode}</option>)}
                </select>
              </Field>
              {openIncidents.length > 0 && (
                <Field htmlFor="est-incident" label="Sự cố liên kết (tùy chọn)">
                  <select id="est-incident" value={estIncidentId} onChange={e => { invalidateEstimate(); setEstIncidentId(e.target.value) }}>
                    <option value="">Không gắn sự cố cụ thể</option>
                    {openIncidents.map(inc => (
                      <option key={inc.id} value={inc.id}>
                        {TIMING_INCIDENT_CATEGORY_LABELS[inc.category]} ({formatVnDateTime(inc.occurredAt)})
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            <Field htmlFor="est-mode" label="Phương thức cập nhật *">
              <select id="est-mode" value={estMode} onChange={e => { invalidateEstimate(); setEstMode(e.target.value as 'DELTA' | 'ABSOLUTE') }}>
                <option value="DELTA">Dời theo số phút thay đổi (VD: +30 phút)</option>
                <option value="ABSOLUTE">Nhập mốc giờ dự kiến tuyệt đối</option>
              </select>
            </Field>
            {estMode === 'DELTA' ? (
              <Field htmlFor="est-delta" label="Số phút thay đổi (khác 0) *">
                <input id="est-delta" type="number" step={1} placeholder="VD: 30" value={estDeltaMin} onChange={e => { invalidateEstimate(); setEstDeltaMin(e.target.value) }} />
              </Field>
            ) : (
              <div className={styles.formGrid}>
                <Field htmlFor="est-arr" label="Giờ đến dự kiến mới">
                  <CleanCoreDateTimeInput id="est-arr" emitSentinels value={estArrLocal} onChangeLocal={next => { invalidateEstimate(); setEstArrLocal(next) }} />
                </Field>
                <Field htmlFor="est-dep" label="Giờ rời dự kiến mới">
                  <CleanCoreDateTimeInput id="est-dep" emitSentinels value={estDepLocal} onChangeLocal={next => { invalidateEstimate(); setEstDepLocal(next) }} />
                </Field>
              </div>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="est-internal" label="Ghi chú nội bộ vận hành (chỉ nội bộ thấy)" hint={`${estInternalNote.length} / 1.000 ký tự`}>
                <input id="est-internal" type="text" maxLength={1000} value={estInternalNote} onChange={e => { invalidateEstimate(); setEstInternalNote(e.target.value) }} />
              </Field>
              <Field htmlFor="est-public" label="Thông báo công khai cho hành khách (tùy chọn)" hint={`${estPublicNotice.length} / 500 ký tự`}>
                <input id="est-public" type="text" maxLength={500} value={estPublicNotice} onChange={e => { invalidateEstimate(); setEstPublicNotice(e.target.value) }} />
              </Field>
            </div>
            {estPreview && (
              <div className={styles.stack} style={{ gap: 10 }}>
                <Notice
                  tone={estPreview.feasible ? 'info' : 'error'}
                  title={
                    estPreview.feasible
                      ? `Xem trước tác động (${estPreview.affectedActivities.length} hoạt động bị ảnh hưởng)`
                      : 'Mốc dự kiến không khả thi — không thể lưu'
                  }
                >
                  {estPreview.notice && <div>{sanitizeOpsNarrativeVi(estPreview.notice)}</div>}
                  {estPreview.warnings.length > 0 && (
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                      {estPreview.warnings.map((w, i) => <li key={i}>{sanitizeOpsNarrativeVi(w)}</li>)}
                    </ul>
                  )}
                  {estPreview.feasible && (
                    <div>Kế hoạch đã duyệt gốc và giờ hoạt động sẽ không bị tự động thay đổi. Kiểm tra bảng giờ dự kiến mới bên dưới rồi bấm <strong>Lưu mốc dự kiến</strong>.</div>
                  )}
                </Notice>
                {estPreview.stops.length > 0 && (
                  <DataTable
                    label="Mốc giờ dự kiến sau khi áp dụng"
                    headers={['Áp dụng', 'Điểm dừng', 'Kế hoạch gốc', 'Dự kiến mới']}
                    compact
                  >
                    {estPreview.stops.map(ps => {
                      const isTarget = ps.stopId === estStopId
                      const checked = isTarget || estConfirmStopIds.includes(ps.stopId)
                      return (
                        <tr key={ps.stopId}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Xác nhận cập nhật điểm dừng ${ps.portName ?? ps.portCode}`}
                              checked={checked}
                              disabled={isTarget || !estPreview.feasible || busy}
                              onChange={e => {
                                const nextChecked = e.target.checked
                                estimateAttemptRef.current.reset()
                                setEstConfirmStopIds(prev =>
                                  nextChecked
                                    ? (prev.includes(ps.stopId) ? prev : [...prev, ps.stopId])
                                    : prev.filter(id => id !== ps.stopId),
                                )
                              }}
                            />
                          </td>
                          <td>
                            <strong>#{ps.seq} {ps.portName ?? ps.portCode}</strong>
                            {isTarget && <div className={styles.metaText}>Điểm dừng chọn sửa</div>}
                          </td>
                          <td style={{ fontSize: '0.8125rem' }}>
                            <div className={styles.nowrap}>Đến: {formatVnDateTime(ps.plannedArrivalAt)}</div>
                            <div className={styles.nowrap}>Rời: {formatVnDateTime(ps.plannedDepartureAt)}</div>
                          </td>
                          <td style={{ fontSize: '0.8125rem' }}>
                            <div className={styles.nowrap}>Đến: <strong>{formatVnDateTime(ps.estimatedArrivalAt ?? ps.effectiveArrivalAt)}</strong></div>
                            <div className={styles.nowrap}>Rời: <strong>{formatVnDateTime(ps.estimatedDepartureAt ?? ps.effectiveDepartureAt)}</strong></div>
                          </td>
                        </tr>
                      )
                    })}
                  </DataTable>
                )}
              </div>
            )}
          </form>
        </Modal>
        )
      })()}

      {/* Actual Event / Correction Modal */}
      {modal === 'actual' && timeline && (() => {
        const selectedActStop = timeline.stops.find(s => s.stopId === actStopId) ?? null
        const actAllowance = selectedActStop ? evaluateAllowedActualStopEvents(selectedActStop, maxStopSeq) : null
        const selectedDisallowedReason = !actSupersedesEvent && actAllowance
          ? actAllowance.disallowedReasons[actEventType]
          : undefined
        return (
        <Modal
          title={actSupersedesEvent ? 'Đính chính sự kiện thực tế tại cảng' : 'Ghi nhận sự kiện thực tế tại cảng'}
          description={actSupersedesEvent ? 'Bản đính chính liên kết với bản ghi gốc và không ghi đè dữ liệu lịch sử.' : 'Ghi nhận thời điểm cập cảng, xuống bờ, trở lại tàu hoặc rời cảng thực tế theo đúng trình tự điểm dừng.'}
          onClose={() => { if (!busy) setModal(null) }}
          busy={busy}
          dirty={Boolean(
            actCorrectionReason.trim()
            || (actSupersedesEvent ? actInternalNote !== (actSupersedesEvent.internalNote ?? '') : actInternalNote.trim()),
          )}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
              <Button
                type="submit"
                form="cc-actual-form"
                tone="primary"
                autoWidth
                busy={busy}
                disabled={Boolean(selectedDisallowedReason)}
              >
                {actSupersedesEvent ? 'Lưu bản đính chính' : 'Lưu sự kiện thực tế'}
              </Button>
            </div>
          }
        >
          <form id="cc-actual-form" className={styles.formStack} onSubmit={handleSubmitActualEvent} noValidate>
            {modalError && <Notice tone="error" title="Không thể ghi nhận sự kiện">{modalError}</Notice>}
            {selectedDisallowedReason && (
              <Notice tone="warning" title="Loại sự kiện chưa phù hợp với trạng thái điểm dừng">
                {selectedDisallowedReason}
              </Notice>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="act-stop" label="Điểm dừng *">
                <select
                  id="act-stop"
                  value={actStopId}
                  disabled={Boolean(actSupersedesEvent)}
                  onChange={e => {
                    actualAttemptRef.current.reset()
                    const nextStopId = e.target.value
                    setActStopId(nextStopId)
                    if (!actSupersedesEvent) {
                      const nextStop = timeline.stops.find(s => s.stopId === nextStopId) ?? null
                      if (nextStop) {
                        const nextAllow = evaluateAllowedActualStopEvents(nextStop, maxStopSeq)
                        const nextEvt = nextAllow.recommendedNext ?? nextAllow.allowedTypes[0]
                        if (nextEvt) setActEventType(nextEvt)
                      }
                    }
                  }}
                >
                  {timeline.stops.map(s => <option key={s.stopId} value={s.stopId}>#{s.seq} {s.portName ?? s.portCode}</option>)}
                </select>
              </Field>
              <Field htmlFor="act-type" label="Loại sự kiện *">
                <select id="act-type" value={actEventType} disabled={Boolean(actSupersedesEvent)} onChange={e => { actualAttemptRef.current.reset(); setActEventType(e.target.value as ActualStopEventType) }}>
                  {(Object.keys(ACTUAL_STOP_EVENT_TYPE_LABELS) as ActualStopEventType[]).map(evType => {
                    const reason = !actSupersedesEvent ? actAllowance?.disallowedReasons[evType] : undefined
                    return (
                      <option key={evType} value={evType} disabled={Boolean(reason)}>
                        {ACTUAL_STOP_EVENT_TYPE_LABELS[evType]}{reason ? ` (${reason})` : ''}
                      </option>
                    )
                  })}
                </select>
              </Field>
            </div>
            <Field htmlFor="act-time" label="Thời điểm thực tế *">
              <CleanCoreDateTimeInput id="act-time" emitSentinels value={actOccurredLocal} onChangeLocal={next => { actualAttemptRef.current.reset(); setActOccurredLocal(next) }} />
            </Field>
            {actSupersedesEvent && (
              <Field htmlFor="act-corr-reason" label="Lý do đính chính *" hint={`${actCorrectionReason.length} / 500 ký tự`}>
                <input id="act-corr-reason" type="text" maxLength={500} value={actCorrectionReason} onChange={e => { actualAttemptRef.current.reset(); setActCorrectionReason(e.target.value) }} />
              </Field>
            )}
            <Field htmlFor="act-internal" label="Ghi chú vận hành nội bộ (tùy chọn)" hint={`${actInternalNote.length} / 1000 ký tự`}>
              <input id="act-internal" type="text" maxLength={1000} value={actInternalNote} onChange={e => { actualAttemptRef.current.reset(); setActInternalNote(e.target.value) }} />
            </Field>
          </form>
        </Modal>
        )
      })()}

      {offlineReviewsOpen && selectedCruise && (
        <Modal
          wide
          busy={offlineResolveBusy}
          protectChanges={Boolean(offlineResolveTarget && offlineResolveNote.trim())}
          title={`Bản ghi ngoại tuyến cần rà soát · ${selectedCruise.code}`}
          description="Đối chiếu và xử lý trực tiếp các bản ghi ngoại tuyến phát sinh trên chuyến đang chọn."
          onClose={() => {
            if (!offlineResolveBusy) {
              setOfflineReviewsOpen(false)
              setOfflineResolveTarget(null)
              setOfflineResolveSuccess(null)
            }
          }}
          footer={
            <Button
              type="button"
              tone="secondary"
              autoWidth
              data-overlay-dismiss
              disabled={offlineResolveBusy}
              onClick={() => {
                setOfflineReviewsOpen(false)
                setOfflineResolveTarget(null)
                setOfflineResolveSuccess(null)
              }}
            >
              Đóng
            </Button>
          }
        >
          <div className={styles.stack} style={{ gap: 12 }}>
            {offlineResolveSuccess && <Notice tone="success" title="Đã xử lý">{offlineResolveSuccess}</Notice>}
            {offlineReviewsLoading && <Loading label="Đang tải bản ghi ngoại tuyến cần rà soát…" />}
            {offlineReviewsError && (
              <Notice tone="error" title="Chưa thể tải danh sách bản ghi ngoại tuyến">
                <p style={{ margin: '0 0 8px' }}>{offlineReviewsError}</p>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setOfflineReviewsReloadTick(t => t + 1)}>
                  Thử lại
                </Button>
              </Notice>
            )}
            {offlineResolveTarget && (
              <form
                onSubmit={handleResolveOfflineReviewOnStaff}
                noValidate
                className={styles.formStack}
                style={{
                  padding: 14,
                  borderRadius: 10,
                  border: '1px solid var(--border-soft, #d5e0e4)',
                  background: 'var(--surface-warm, #f3ebdd)',
                }}
              >
                <strong>
                  Xử lý bản ghi: {formatPortOfflineEventTypeVi(offlineResolveTarget.eventType)} ({formatVnDateTime(offlineResolveTarget.occurredAt)})
                </strong>
                {offlineResolveError && <Notice tone="error" title="Chưa thể lưu xử lý">{offlineResolveError}</Notice>}
                {offlineResolveTarget.legacyV34 && (
                  <Notice tone="warning" title="Bản ghi cũ không đủ dữ liệu xử lý lại">
                    Bản ghi này thiếu dữ liệu đối chiếu phiên bản mới nên chỉ cho phép từ chối và đóng.
                  </Notice>
                )}
                <Field htmlFor="port-resolve-offline-action" label="Quyết định xử lý *">
                  <select
                    id="port-resolve-offline-action"
                    value={offlineResolveTarget.legacyV34 ? 'REJECT_CLOSE' : offlineResolveAction}
                    onChange={e => setOfflineResolveAction(e.target.value as OfflineReviewResolutionAction)}
                    disabled={offlineResolveBusy || offlineResolveTarget.legacyV34}
                  >
                    {!offlineResolveTarget.legacyV34 && <option value="APPROVE_REPROCESS">Chấp nhận và xử lý lại</option>}
                    <option value="REJECT_CLOSE">Từ chối và đóng bản ghi</option>
                  </select>
                </Field>
                <Field htmlFor="port-resolve-offline-note" label="Ghi chú lý do xử lý (bắt buộc) *" hint={`${offlineResolveNote.length} / 500 ký tự`}>
                  <textarea
                    id="port-resolve-offline-note"
                    rows={3}
                    maxLength={500}
                    value={offlineResolveNote}
                    onChange={e => { setOfflineResolveNote(e.target.value); if (offlineResolveError) setOfflineResolveError(null) }}
                    placeholder="Ghi rõ căn cứ đối chiếu tại quầy / trên tàu…"
                    disabled={offlineResolveBusy}
                  />
                </Field>
                <div className={styles.actionRow}>
                  <Button type="submit" tone="primary" size="compact" autoWidth busy={offlineResolveBusy}>
                    Lưu quyết định
                  </Button>
                  <Button type="button" tone="secondary" size="compact" autoWidth disabled={offlineResolveBusy} onClick={() => { setOfflineResolveTarget(null); setOfflineResolveError(null) }}>
                    Hủy
                  </Button>
                </div>
              </form>
            )}
            {!offlineReviewsLoading && offlineReviews && (
              offlineReviews.length === 0 ? (
                <Empty title="Không còn bản ghi ngoại tuyến cần rà soát">
                  Tất cả bản ghi ngoại tuyến của chuyến {selectedCruise.code} đã được xử lý hoặc chưa phát sinh ngoại lệ.
                </Empty>
              ) : (
                <DataTable
                  label="Danh sách bản ghi ngoại tuyến chờ rà soát"
                  compact
                  headers={['Loại sự kiện', 'Thời điểm (VN)', 'Lý do & ghi chú đối chiếu', 'Thao tác']}
                >
                  {offlineReviews.map(item => (
                    <tr key={item.reviewId}>
                      <td style={{ minWidth: 124 }}><strong>{formatPortOfflineEventTypeVi(item.eventType)}</strong></td>
                      <td className={styles.nowrap} style={{ minWidth: 146 }}>
                        <div>{formatVnDateTime(item.occurredAt)}</div>
                        {item.receivedAt && <div className={styles.metaText}>Đồng bộ: {formatVnDateTime(item.receivedAt)}</div>}
                      </td>
                      <td style={{ minWidth: 210 }}>
                        <div>{formatOfflineReviewReasonLabel(item.reasonCode)}</div>
                        <div className={styles.metaText} style={{ marginTop: 2 }}>
                          {item.note || 'Không có ghi chú thêm'}
                        </div>
                      </td>
                      <td style={{ minWidth: 108 }}>
                        {item.eventType === 'SERVICE_USAGE' ? (
                          <span className={styles.metaText}>Do Quản lý vận hành / dịch vụ xử lý</span>
                        ) : (
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={offlineResolveBusy}
                            onClick={() => {
                              setOfflineResolveTarget(item)
                              setOfflineResolveAction(item.legacyV34 ? 'REJECT_CLOSE' : 'APPROVE_REPROCESS')
                              setOfflineResolveNote('')
                              setOfflineResolveError(null)
                              setOfflineResolveSuccess(null)
                            }}
                          >
                            Xử lý
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </DataTable>
              )
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
