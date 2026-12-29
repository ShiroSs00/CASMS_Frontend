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
import {
  CRUISE_STATUS_LABELS,
  formatVnDateTime,
  listCruises,
  type CruiseDetail,
} from './planning-api'
import {
  ACTUAL_STOP_EVENT_TYPE_LABELS,
  commitOperationalEstimate,
  getOperationalTimeline,
  isDefinitiveNonCreatedError,
  listActualStopEvents,
  normalizeActualEventType,
  patchTimingIncident,
  previewOperationalEstimate,
  recordActualStopEvent,
  reportTimingIncident,
  TIMING_INCIDENT_CATEGORY_LABELS,
  type ActualStopEventType,
  type ActualStopEventView,
  type OperationalEstimatePayloadInput,
  type OperationalEstimatePreviewResponse,
  type OperationalTimelineView,
  type TimingIncidentCategory,
  type TimingIncidentView,
} from './trip-operations-api'
import { formatStrictMinutes, toIctDateTimeLocal, toIctOffsetTimestamp } from './draft-leg-preview-helpers'
import styles from './PlanningWorkspace.module.css'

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
      listActualStopEvents({ cruiseId: selectedCruiseId, signal: controller.signal }).catch(() => [] as ActualStopEventView[]),
    ])
      .then(([res, events]) => {
        if (!controller.signal.aborted) {
          setTimeline(res)
          setActualEvents(events.length > 0 ? events : res.actualEvents)
          setError(null)
          setSettledTimelineKey(timelineKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setTimeline(null)
        setActualEvents([])
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải dòng thời gian vận hành tại cảng.')
        setSettledTimelineKey(timelineKey)
      })
    return () => controller.abort()
  }, [selectedCruiseId, timelineKey])

  const selectedCruise = cruises.find(c => c.id === selectedCruiseId) ?? null
  const cruiseStatus = timeline?.cruiseStatus ?? selectedCruise?.status ?? ''
  const canWrite = (actorRole === 'STAFF_MANAGER' || actorRole === 'OPERATIONS_MANAGER') && cruiseStatus === 'IN_PROGRESS' && !loadingTimeline && timeline?.cruiseId === selectedCruiseId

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
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể ghi nhận sự cố thời gian.')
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
        setModalError('Sự cố đã thay đổi phiên bản. Đang tải lại dữ liệu mới nhất.')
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
    }
    const seq = ++previewSeq.current
    setBusy(true)
    setModalError(null)
    setEstPreview(null)
    try {
      const input: OperationalEstimatePayloadInput = {
        baseRevision: targetStop.estimateRevision,
        stopId: estStopId,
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
      if (err instanceof CleanCoreApiError && err.status === 409) setReloadTick(t => t + 1)
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước tác động cập nhật dự kiến.')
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
        setModalError('Phiên bản dòng thời gian đã thay đổi. Vui lòng tải lại và xem trước lại trước khi lưu.')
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
        err instanceof CleanCoreApiError && err.status === 422
          ? 'Mốc thời gian thực tế không hợp lệ theo trình tự chuyến (rời cảng trước ≤ đến cảng ≤ xuống bờ < trở lại tàu ≤ rời cảng ≤ đến cảng sau).'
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
          actorRole === 'STAFF_MANAGER' || actorRole === 'OPERATIONS_MANAGER'
            ? 'Theo dõi kế hoạch đã duyệt, báo sự cố trễ, cập nhật dự kiến sau khi xem trước và ghi nhận mốc thực tế cho chuyến đang vận hành.'
            : 'Theo dõi dòng thời gian vận hành và cảnh báo hoạt động bị ảnh hưởng (chỉ xem; không tự thay đổi giờ hoạt động hay quyền lợi hành khách).'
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
            <div style={{ flex: '1 1 440px', minWidth: 'min(320px, 100%)' }}>
              <Field htmlFor="ops-cruise-select" label="Chuyến du thuyền">
                <select
                  id="ops-cruise-select"
                  value={selectedCruiseId}
                  onChange={e => setSelectedCruiseId(e.target.value)}
                >
                  {cruises.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.title} ({CRUISE_STATUS_LABELS[c.status] ?? 'Đang cập nhật'})
                    </option>
                  ))}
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
                  tone="primary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    estimateAttemptRef.current.reset()
                    setEstStopId(timeline.stops[0]?.stopId ?? '')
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
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    actualAttemptRef.current.reset()
                    setActStopId(timeline.stops[0]?.stopId ?? '')
                    setActEventType('ACTUAL_ARRIVAL')
                    setActOccurredLocal('')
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

      {selectedCruise && !canWrite && (actorRole === 'STAFF_MANAGER' || actorRole === 'OPERATIONS_MANAGER') && (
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
                  <li key={`${c.code}-${idx}`}>{c.message}</li>
                ))}
              </ul>
            </Notice>
          )}

          <Panel title={`Dòng thời gian vận hành (${timeline.stops.length} điểm dừng${timeline.revision > 0 ? ` · Phiên bản #${timeline.revision}` : ''})`}>
            <DataTable
              label="So sánh Kế hoạch đã duyệt, Dự kiến cập nhật và Thực tế"
              headers={['Điểm dừng', 'Kế hoạch đã duyệt', 'Dự kiến cập nhật', 'Thực tế', 'Độ trễ']}
              compact
            >
              {timeline.stops.map(s => (
                <tr key={s.stopId}>
                  <td style={{ minWidth: 150, maxWidth: 210 }}>
                    <strong>#{s.seq} {s.portName ?? s.portCode}</strong>
                    <div className={styles.metaText}>{s.portCode}</div>
                    {s.overdueNeedsReport && (
                      <div style={{ marginTop: 4 }}><Badge label="Quá giờ — cần báo cáo" tone="warning" /></div>
                    )}
                    {s.arrivalExceedsMaxSpeed && (
                      <div style={{ marginTop: 4 }}><Badge label="Cảnh báo tốc độ thực tế" tone="error" /></div>
                    )}
                    {s.arrivalDiscrepancyNote && (
                      <div className={styles.metaText}>{s.arrivalDiscrepancyNote}</div>
                    )}
                  </td>
                  <td style={{ fontSize: '0.8125rem' }}>
                    <div className={styles.nowrap}>Đến: {formatVnDateTime(s.plannedArrivalAt)}</div>
                    <div className={styles.nowrap}>Rời: {formatVnDateTime(s.plannedDepartureAt)}</div>
                  </td>
                  <td style={{ fontSize: '0.8125rem' }}>
                    <div className={styles.nowrap}>Đến: <strong>{formatVnDateTime(s.estimatedArrivalAt)}</strong></div>
                    <div className={styles.nowrap}>Rời: <strong>{formatVnDateTime(s.estimatedDepartureAt)}</strong></div>
                  </td>
                  <td style={{ fontSize: '0.8125rem' }}>
                    <div className={styles.nowrap}>Đến: <strong>{formatVnDateTime(s.actualArrivalAt)}</strong></div>
                    <div className={styles.nowrap}>Rời: <strong>{formatVnDateTime(s.actualDepartureAt)}</strong></div>
                  </td>
                  <td style={{ minWidth: 140 }}>
                    {s.actualArrivalAt ? (
                      <>
                        <div>
                          Trễ thực tế: <strong>{formatStrictMinutes(s.actualDelayMinutes)}</strong>
                        </div>
                        {s.estimatedDelayMinutes !== null && (
                          <div className={styles.metaText}>
                            Dự kiến trước đó: {formatStrictMinutes(s.estimatedDelayMinutes)}
                          </div>
                        )}
                      </>
                    ) : (
                      <div>
                        Trễ dự kiến: <strong>{formatStrictMinutes(s.estimatedDelayMinutes)}</strong>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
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
                <DataTable label="Hoạt động bị ảnh hưởng" headers={['Hoạt động', 'Khung giờ gốc', 'Lý do ảnh hưởng']}>
                  {activeAffected.map((act, idx) => (
                    <tr key={`${act.windowId ?? 'w'}-${idx}`}>
                      <td><strong>{act.offeringName}</strong></td>
                      <td className={styles.nowrap}>{formatVnDateTime(act.plannedStartsAt)} → {formatVnDateTime(act.plannedEndsAt)}</td>
                      <td>{act.impactReason.replace(/ASM\s*\/\s*Staff Manager/gi, 'Quản lý hoạt động & dịch vụ và Quản lý nhân sự chuyến')}</td>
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
                      <Badge label={inc.status === 'RESOLVED' ? 'Đã xử lý' : 'Đang theo dõi'} tone={inc.status === 'RESOLVED' ? 'success' : 'warning'} />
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

          {actualEvents.length > 0 && (() => {
            const stopLabelById = new Map(timeline.stops.map(s => [s.stopId, `#${s.seq} ${s.portName ?? s.portCode}`]))
            const supersededIds = new Set(actualEvents.map(ev => ev.supersedesEventId).filter((id): id is string => Boolean(id)))
            return (
            <Panel title={`Sự kiện thực tế đã ghi nhận (${actualEvents.length})`}>
              <DataTable label="Sự kiện thực tế tại cảng" headers={['Điểm dừng', 'Loại', 'Thời điểm thực tế', 'Đính chính', 'Ghi chú vận hành', 'Thao tác']}>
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
                      <td>{ev.internalNote ?? '—'}</td>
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
            <Field htmlFor="inc-internal" label="Ghi chú nội bộ (chỉ nhân sự vận hành thấy) *">
              <input id="inc-internal" type="text" value={incInternalNote} onChange={e => { incidentAttemptRef.current.reset(); setIncInternalNote(e.target.value) }} />
            </Field>
            <Field htmlFor="inc-public" label="Tóm tắt an toàn được phép công khai cho hành khách (tùy chọn)">
              <input id="inc-public" type="text" value={incPublicSummary} onChange={e => { incidentAttemptRef.current.reset(); setIncPublicSummary(e.target.value) }} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Edit / Resolve Incident Modal (FE-OPS-04) */}
      {modal === 'edit-incident' && editIncidentTarget && timeline && (
        <Modal
          title="Cập nhật / Đóng sự cố thời gian"
          description={`Nguyên nhân: ${TIMING_INCIDENT_CATEGORY_LABELS[editIncidentTarget.category]} · Phiên bản #${editIncidentTarget.revision}`}
          onClose={() => { if (!busy) setModal(null) }}
          busy={busy}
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
            <Field htmlFor="edit-inc-internal" label="Ghi chú nội bộ (chỉ nhân sự vận hành thấy)">
              <input id="edit-inc-internal" type="text" value={editIncInternalNote} onChange={e => setEditIncInternalNote(e.target.value)} disabled={busy} />
            </Field>
            <Field htmlFor="edit-inc-public" label="Tóm tắt an toàn công khai cho hành khách (tùy chọn)">
              <input id="edit-inc-public" type="text" value={editIncPublicSummary} onChange={e => setEditIncPublicSummary(e.target.value)} disabled={busy} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Estimate Modal (Preview -> Commit) */}
      {modal === 'estimate' && timeline && (
        <Modal
          title="Cập nhật dự kiến thời gian tại cảng"
          description="Chọn một trong hai cách nhập: số phút thay đổi hoặc mốc giờ tuyệt đối (không gửi cả hai). Luôn xem trước tác động trước khi lưu."
          onClose={() => { if (!busy) setModal(null) }}
          busy={busy}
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
            <Field htmlFor="est-stop" label="Điểm dừng *">
              <select id="est-stop" value={estStopId} onChange={e => { invalidateEstimate(); setEstStopId(e.target.value) }}>
                {timeline.stops.map(s => <option key={s.stopId} value={s.stopId}>#{s.seq} {s.portName ?? s.portCode}</option>)}
              </select>
            </Field>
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
              <Field htmlFor="est-internal" label="Ghi chú nội bộ vận hành (chỉ nội bộ thấy)">
                <input id="est-internal" type="text" value={estInternalNote} onChange={e => { invalidateEstimate(); setEstInternalNote(e.target.value) }} />
              </Field>
              <Field htmlFor="est-public" label="Thông báo công khai cho hành khách (tùy chọn)">
                <input id="est-public" type="text" value={estPublicNotice} onChange={e => { invalidateEstimate(); setEstPublicNotice(e.target.value) }} />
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
                  {estPreview.notice && <div>{estPreview.notice}</div>}
                  {estPreview.warnings.length > 0 && (
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                      {estPreview.warnings.map((w, i) => <li key={i}>{w}</li>)}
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
      )}

      {/* Actual Event / Correction Modal */}
      {modal === 'actual' && timeline && (
        <Modal
          title={actSupersedesEvent ? 'Đính chính sự kiện thực tế tại cảng' : 'Ghi nhận sự kiện thực tế tại cảng'}
          description={actSupersedesEvent ? 'Bản đính chính liên kết với bản ghi gốc và không ghi đè dữ liệu lịch sử.' : 'Ghi nhận thời điểm cập cảng hoặc rời cảng thực tế.'}
          onClose={() => { if (!busy) setModal(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-actual-form" tone="primary" autoWidth busy={busy}>
                {actSupersedesEvent ? 'Lưu bản đính chính' : 'Lưu sự kiện thực tế'}
              </Button>
            </div>
          }
        >
          <form id="cc-actual-form" className={styles.formStack} onSubmit={handleSubmitActualEvent} noValidate>
            {modalError && <Notice tone="error" title="Không thể ghi nhận sự kiện">{modalError}</Notice>}
            <div className={styles.formGrid}>
              <Field htmlFor="act-stop" label="Điểm dừng *">
                <select id="act-stop" value={actStopId} disabled={Boolean(actSupersedesEvent)} onChange={e => { actualAttemptRef.current.reset(); setActStopId(e.target.value) }}>
                  {timeline.stops.map(s => <option key={s.stopId} value={s.stopId}>#{s.seq} {s.portName ?? s.portCode}</option>)}
                </select>
              </Field>
              <Field htmlFor="act-type" label="Loại sự kiện *">
                <select id="act-type" value={actEventType} disabled={Boolean(actSupersedesEvent)} onChange={e => { actualAttemptRef.current.reset(); setActEventType(e.target.value as ActualStopEventType) }}>
                  {(Object.keys(ACTUAL_STOP_EVENT_TYPE_LABELS) as ActualStopEventType[]).map(evType => (
                    <option key={evType} value={evType}>{ACTUAL_STOP_EVENT_TYPE_LABELS[evType]}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field htmlFor="act-time" label="Thời điểm thực tế *">
              <CleanCoreDateTimeInput id="act-time" emitSentinels value={actOccurredLocal} onChangeLocal={next => { actualAttemptRef.current.reset(); setActOccurredLocal(next) }} />
            </Field>
            {actSupersedesEvent && (
              <Field htmlFor="act-corr-reason" label="Lý do đính chính *">
                <input id="act-corr-reason" type="text" value={actCorrectionReason} onChange={e => { actualAttemptRef.current.reset(); setActCorrectionReason(e.target.value) }} />
              </Field>
            )}
            <Field htmlFor="act-internal" label="Ghi chú vận hành nội bộ (tùy chọn)">
              <input id="act-internal" type="text" value={actInternalNote} onChange={e => { actualAttemptRef.current.reset(); setActInternalNote(e.target.value) }} />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
