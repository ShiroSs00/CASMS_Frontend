import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router'
import {
  Badge,
  Button,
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
import {
  CRUISE_STATUS_LABELS,
  formatVnDateTime,
  listCruises,
  type CruiseDetail,
} from './planning-api'
import {
  commitOperationalEstimate,
  getOperationalTimeline,
  previewOperationalEstimate,
  recordActualStopEvent,
  reportTimingIncident,
  TIMING_INCIDENT_CATEGORY_LABELS,
  type ActualStopEventView,
  type OperationalEstimatePreviewResponse,
  type OperationalTimelineView,
  type TimingIncidentCategory,
} from './trip-operations-api'
import { formatStrictMinutes, toIctDateTimeLocal, toIctOffsetTimestamp } from './draft-leg-preview-helpers'
import styles from './PlanningWorkspace.module.css'

export function PortOperationsWorkspacePage({
  actorRole,
}: {
  actorRole: 'STAFF_MANAGER' | 'ACTIVITY_SERVICE_MANAGER'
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
  const [modal, setModal] = useState<'incident' | 'estimate' | 'actual' | null>(null)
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

  // Estimate form (mutually exclusive: delayDeltaMinutes vs absolute timestamps; never sends shiftActivities)
  const [estStopId, setEstStopId] = useState('')
  const [estMode, setEstMode] = useState<'DELTA' | 'ABSOLUTE'>('DELTA')
  const [estDeltaMin, setEstDeltaMin] = useState('')
  const [estArrLocal, setEstArrLocal] = useState('')
  const [estDepLocal, setEstDepLocal] = useState('')
  const [estReason, setEstReason] = useState('')
  const [estInternalNote, setEstInternalNote] = useState('')
  const [estPublicNotice, setEstPublicNotice] = useState('')
  const [estPreview, setEstPreview] = useState<OperationalEstimatePreviewResponse | null>(null)
  const estimateAttemptRef = useRef(createIdempotencyAttempt())

  // Actual stop event / correction form
  const [actStopId, setActStopId] = useState('')
  const [actEventType, setActEventType] = useState<'ARRIVAL' | 'DEPARTURE'>('ARRIVAL')
  const [actOccurredLocal, setActOccurredLocal] = useState('')
  const [actSupersedesEvent, setActSupersedesEvent] = useState<ActualStopEventView | null>(null)
  const [actCorrectionReason, setActCorrectionReason] = useState('')
  const [actInternalNote, setActInternalNote] = useState('')
  const [actPublicNotice, setActPublicNotice] = useState('')
  const actualAttemptRef = useRef(createIdempotencyAttempt())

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
          setSelectedCruiseId(prev => (prev && list.some(c => c.id === prev) ? prev : preferred?.id ?? ''))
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
    getOperationalTimeline({ cruiseId: selectedCruiseId, signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) {
          setTimeline(res)
          setError(null)
          setSettledTimelineKey(timelineKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setTimeline(null)
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải dòng thời gian vận hành tại cảng.')
        setSettledTimelineKey(timelineKey)
      })
    return () => controller.abort()
  }, [selectedCruiseId, timelineKey])

  const selectedCruise = cruises.find(c => c.id === selectedCruiseId) ?? null
  const cruiseStatus = timeline?.cruiseStatus ?? selectedCruise?.status ?? ''
  const canWrite = actorRole === 'STAFF_MANAGER' && cruiseStatus === 'IN_PROGRESS' && Boolean(timeline)

  async function handleSubmitIncident(e: FormEvent) {
    e.preventDefault()
    if (busy || !timeline || !canWrite) return
    const occurredAt = toIctOffsetTimestamp(incOccurredLocal)
    if (!occurredAt) {
      setModalError('Vui lòng nhập thời điểm xảy ra sự cố hợp lệ.')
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
    const clientRequestId = incidentAttemptRef.current.keyFor(fingerprint)
    setBusy(true)
    setModalError(null)
    try {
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
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể ghi nhận sự cố thời gian.')
    } finally {
      setBusy(false)
    }
  }

  async function handlePreviewEstimate(e: FormEvent) {
    e.preventDefault()
    if (busy || !timeline || !canWrite) return
    setBusy(true)
    setModalError(null)
    try {
      const preview = await previewOperationalEstimate({
        cruiseId: timeline.cruiseId,
        input: {
          baseRevision: timeline.revision,
          stopId: estStopId,
          mode: estMode,
          delayDeltaMinutes: estMode === 'DELTA' ? Number(estDeltaMin) : undefined,
          estimatedArrivalAt: estMode === 'ABSOLUTE' ? toIctOffsetTimestamp(estArrLocal) : undefined,
          estimatedDepartureAt: estMode === 'ABSOLUTE' ? toIctOffsetTimestamp(estDepLocal) : undefined,
          reason: estReason || null,
          internalNote: estInternalNote || null,
          publicNotice: estPublicNotice || null,
        },
      })
      setEstPreview(preview)
    } catch (err) {
      setEstPreview(null)
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước tác động cập nhật dự kiến.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCommitEstimate() {
    if (busy || !timeline || !estPreview || !canWrite) return
    const payloadInput = {
      baseRevision: timeline.revision,
      stopId: estStopId,
      mode: estMode,
      delayDeltaMinutes: estMode === 'DELTA' ? Number(estDeltaMin) : undefined,
      estimatedArrivalAt: estMode === 'ABSOLUTE' ? toIctOffsetTimestamp(estArrLocal) : undefined,
      estimatedDepartureAt: estMode === 'ABSOLUTE' ? toIctOffsetTimestamp(estDepLocal) : undefined,
      reason: estReason || null,
      internalNote: estInternalNote || null,
      publicNotice: estPublicNotice || null,
    }
    const fingerprint = JSON.stringify({ cruiseId: timeline.cruiseId, ...payloadInput })
    const clientRequestId = estimateAttemptRef.current.keyFor(fingerprint)
    setBusy(true)
    setModalError(null)
    try {
      const updated = await commitOperationalEstimate({
        cruiseId: timeline.cruiseId,
        input: { ...payloadInput, clientRequestId },
      })
      estimateAttemptRef.current.reset()
      setTimeline(updated)
      setEstPreview(null)
      setModal(null)
      setFeedback('Đã cập nhật mốc dự kiến vận hành. Kế hoạch gốc và giờ hoạt động không bị tự động thay đổi.')
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setEstPreview(null)
        setModalError('Phiên bản dòng thời gian đã thay đổi. Vui lòng tải lại và xem trước lại trước khi lưu.')
        setReloadTick(t => t + 1)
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
    const occurredIso = toIctOffsetTimestamp(actOccurredLocal)
    if (!actStopId || !occurredIso) {
      setModalError('Vui lòng chọn điểm dừng và nhập thời điểm thực tế hợp lệ.')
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
    })
    const clientEventId = actualAttemptRef.current.keyFor(fingerprint)
    setBusy(true)
    setModalError(null)
    try {
      await recordActualStopEvent({
        cruiseId: timeline.cruiseId,
        stopId: actStopId,
        clientEventId,
        eventType: actEventType,
        occurredAt: occurredIso,
        supersedesEventId: actSupersedesEvent?.id ?? null,
        correctionReason: actSupersedesEvent ? actCorrectionReason : null,
        internalNote: actInternalNote || null,
        publicNotice: actPublicNotice || null,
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
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể ghi nhận sự kiện thực tế.')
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
            ? 'Theo dõi kế hoạch đã duyệt, báo sự cố trễ, cập nhật dự kiến sau khi xem trước và ghi nhận mốc thực tế cho chuyến đang vận hành.'
            : 'Theo dõi dòng thời gian vận hành và cảnh báo hoạt động bị ảnh hưởng (chỉ xem; không tự thay đổi giờ hoạt động hay quyền lợi hành khách).'
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {error && <Notice tone="error" title="Không thể tải dữ liệu vận hành">{error}</Notice>}

      <Panel title="Chọn chuyến du thuyền đang phụ trách">
        {loadingList ? (
          <Loading label="Đang tải danh sách chuyến…" />
        ) : cruises.length === 0 ? (
          <Empty title="Chưa có chuyến du thuyền nào trong phạm vi phân công" />
        ) : (
          <div className={styles.actionRow}>
            <Field htmlFor="ops-cruise-select" label="Chuyến du thuyền">
              <select
                id="ops-cruise-select"
                value={selectedCruiseId}
                onChange={e => setSelectedCruiseId(e.target.value)}
              >
                {cruises.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title} ({CRUISE_STATUS_LABELS[c.status] ?? c.status})
                  </option>
                ))}
              </select>
            </Field>
            {canWrite && timeline && (
              <>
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
                    setEstReason('')
                    setEstInternalNote('')
                    setEstPublicNotice('')
                    setEstPreview(null)
                    setModalError(null)
                    setModal('estimate')
                  }}
                >
                  Cập nhật dự kiến (ETA/ETD)
                </Button>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    actualAttemptRef.current.reset()
                    setActStopId(timeline.stops[0]?.stopId ?? '')
                    setActEventType('ARRIVAL')
                    setActOccurredLocal('')
                    setActSupersedesEvent(null)
                    setActCorrectionReason('')
                    setActInternalNote('')
                    setActPublicNotice('')
                    setModalError(null)
                    setModal('actual')
                  }}
                >
                  Ghi nhận thực tế
                </Button>
              </>
            )}
          </div>
        )}
      </Panel>

      {selectedCruise && !canWrite && actorRole === 'STAFF_MANAGER' && (
        <Notice tone="info" title="Chỉ cho phép cập nhật khi chuyến đang vận hành">
          Chuyến hiện đang ở trạng thái <strong>{CRUISE_STATUS_LABELS[selectedCruise.status] ?? selectedCruise.status}</strong>. Các thao tác ghi chỉ mở khi chuyến đang vận hành và bạn được phân công phụ trách.
        </Notice>
      )}

      {loadingTimeline ? (
        <Panel><Loading label="Đang tải dòng thời gian vận hành…" /></Panel>
      ) : timeline ? (
        <>
          <Panel title={`Dòng thời gian vận hành (${timeline.stops.length} điểm dừng · Phiên bản #${timeline.revision})`}>
            <DataTable
              label="So sánh Kế hoạch đã duyệt, Dự kiến cập nhật và Thực tế"
              headers={['Điểm dừng', 'Kế hoạch đã duyệt', 'Dự kiến cập nhật', 'Thực tế', 'Độ trễ']}
            >
              {timeline.stops.map(s => (
                <tr key={s.stopId}>
                  <td className={styles.nowrap}>
                    <strong>#{s.seq} {s.portName ?? s.portCode}</strong> ({s.portCode})
                  </td>
                  <td className={styles.nowrap}>
                    <div>Đến: {formatVnDateTime(s.plannedArrivalAt)}</div>
                    <div>Rời: {formatVnDateTime(s.plannedDepartureAt)}</div>
                  </td>
                  <td className={styles.nowrap}>
                    <div>Đến: <strong>{formatVnDateTime(s.estimatedArrivalAt)}</strong></div>
                    <div>Rời: <strong>{formatVnDateTime(s.estimatedDepartureAt)}</strong></div>
                  </td>
                  <td className={styles.nowrap}>
                    <div>Đến: <strong>{formatVnDateTime(s.actualArrivalAt)}</strong></div>
                    <div>Rời: <strong>{formatVnDateTime(s.actualDepartureAt)}</strong></div>
                  </td>
                  <td className={styles.nowrap}>
                    {s.actualArrivalAt ? (
                      <>
                        <div>
                          Trễ thực tế: <strong>{formatStrictMinutes(s.actualDelayMinutes)}</strong>
                        </div>
                        {s.estimatedDelayMinutes !== null && (
                          <div className={styles.metaText}>
                            Trễ dự kiến trước đó: {formatStrictMinutes(s.estimatedDelayMinutes)}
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

          {timeline.affectedActivities.length > 0 && (
            <Panel title={`Cảnh báo hoạt động bị ảnh hưởng (${timeline.affectedActivities.length})`}>
              <Notice tone="warning" title="Không tự động đổi giờ hoạt động hoặc quyền lợi hành khách">
                Các hoạt động dưới đây cần Quản lý hoạt động & dịch vụ rà soát và phối hợp xử lý thủ công theo quy định.
              </Notice>
              <DataTable label="Hoạt động bị ảnh hưởng" headers={['Hoạt động', 'Khung giờ gốc', 'Lý do ảnh hưởng']}>
                {timeline.affectedActivities.map((act, idx) => (
                  <tr key={`${act.windowId ?? idx}`}>
                    <td><strong>{act.offeringName}</strong></td>
                    <td className={styles.nowrap}>{formatVnDateTime(act.plannedStartsAt)} → {formatVnDateTime(act.plannedEndsAt)}</td>
                    <td>{act.impactReason}</td>
                  </tr>
                ))}
              </DataTable>
            </Panel>
          )}

          {timeline.actualEvents.length > 0 && (
            <Panel title={`Sự kiện thực tế đã ghi nhận (${timeline.actualEvents.length})`}>
              <DataTable label="Sự kiện thực tế tại cảng" headers={['Loại', 'Thời điểm thực tế', 'Đính chính', 'Ghi chú nội bộ', 'Thông báo công khai', 'Thao tác']}>
                {timeline.actualEvents.map(ev => (
                  <tr key={ev.id}>
                    <td className={styles.nowrap}>
                      <Badge label={ev.eventType === 'ARRIVAL' ? 'Cập cảng' : 'Rời cảng'} tone="neutral" />
                    </td>
                    <td className={styles.nowrap}><strong>{formatVnDateTime(ev.occurredAt)}</strong></td>
                    <td>{ev.supersedesEventId ? `Đính chính (${ev.correctionReason ?? '—'})` : 'Bản gốc'}</td>
                    <td>{ev.internalNote ?? '—'}</td>
                    <td>{ev.publicNotice ?? '—'}</td>
                    <td>
                      {canWrite ? (
                        <Button
                          type="button"
                          tone="text"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            actualAttemptRef.current.reset()
                            setActStopId(ev.stopId)
                            setActEventType(ev.eventType === 'DEPARTURE' ? 'DEPARTURE' : 'ARRIVAL')
                            setActOccurredLocal('')
                            setActSupersedesEvent(ev)
                            setActCorrectionReason('')
                            setActInternalNote('')
                            setActPublicNotice('')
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
                ))}
              </DataTable>
            </Panel>
          )}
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
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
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
              <input
                id="inc-occurred"
                type="datetime-local"
                value={incOccurredLocal}
                onChange={e => { incidentAttemptRef.current.reset(); setIncOccurredLocal(e.target.value) }}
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

      {/* Estimate Modal (Preview -> Commit) */}
      {modal === 'estimate' && timeline && (
        <Modal
          title="Cập nhật dự kiến thời gian (ETA / ETD)"
          description="Chọn một trong hai cách nhập: số phút thay đổi hoặc mốc giờ tuyệt đối (không gửi cả hai). Luôn xem trước tác động trước khi lưu."
          onClose={() => { if (!busy) setModal(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-estimate-form" tone="secondary" autoWidth busy={busy}>Xem trước tác động</Button>
              <Button type="button" tone="primary" autoWidth busy={busy} disabled={!estPreview} onClick={() => void handleCommitEstimate()}>
                Lưu mốc dự kiến
              </Button>
            </div>
          }
        >
          <form id="cc-estimate-form" className={styles.formStack} onSubmit={handlePreviewEstimate} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật dự kiến">{modalError}</Notice>}
            <Field htmlFor="est-stop" label="Điểm dừng *">
              <select id="est-stop" value={estStopId} onChange={e => { estimateAttemptRef.current.reset(); setEstPreview(null); setEstStopId(e.target.value) }}>
                {timeline.stops.map(s => <option key={s.stopId} value={s.stopId}>#{s.seq} {s.portName ?? s.portCode}</option>)}
              </select>
            </Field>
            <Field htmlFor="est-mode" label="Phương thức cập nhật *">
              <select id="est-mode" value={estMode} onChange={e => { estimateAttemptRef.current.reset(); setEstPreview(null); setEstMode(e.target.value as 'DELTA' | 'ABSOLUTE') }}>
                <option value="DELTA">Dời theo số phút thay đổi (VD: +30 phút)</option>
                <option value="ABSOLUTE">Nhập mốc giờ dự kiến tuyệt đối</option>
              </select>
            </Field>
            {estMode === 'DELTA' ? (
              <Field htmlFor="est-delta" label="Số phút thay đổi (khác 0) *">
                <input id="est-delta" type="number" step={1} placeholder="VD: 30" value={estDeltaMin} onChange={e => { estimateAttemptRef.current.reset(); setEstPreview(null); setEstDeltaMin(e.target.value) }} />
              </Field>
            ) : (
              <div className={styles.formGrid}>
                <Field htmlFor="est-arr" label="Giờ đến dự kiến mới">
                  <input id="est-arr" type="datetime-local" value={estArrLocal} onChange={e => { estimateAttemptRef.current.reset(); setEstPreview(null); setEstArrLocal(e.target.value) }} />
                </Field>
                <Field htmlFor="est-dep" label="Giờ rời dự kiến mới">
                  <input id="est-dep" type="datetime-local" value={estDepLocal} onChange={e => { estimateAttemptRef.current.reset(); setEstPreview(null); setEstDepLocal(e.target.value) }} />
                </Field>
              </div>
            )}
            <Field htmlFor="est-reason" label="Lý do cập nhật">
              <input id="est-reason" type="text" value={estReason} onChange={e => { estimateAttemptRef.current.reset(); setEstPreview(null); setEstReason(e.target.value) }} />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="est-internal" label="Ghi chú nội bộ">
                <input id="est-internal" type="text" value={estInternalNote} onChange={e => { estimateAttemptRef.current.reset(); setEstPreview(null); setEstInternalNote(e.target.value) }} />
              </Field>
              <Field htmlFor="est-public" label="Thông báo công khai (tùy chọn)">
                <input id="est-public" type="text" value={estPublicNotice} onChange={e => { estimateAttemptRef.current.reset(); setEstPreview(null); setEstPublicNotice(e.target.value) }} />
              </Field>
            </div>
            {estPreview && (
              <Notice tone="info" title={`Xem trước tác động (${estPreview.affectedActivities.length} hoạt động bị ảnh hưởng)`}>
                Kế hoạch đã duyệt gốc và giờ hoạt động sẽ không bị tự động thay đổi. Bấm <strong>Lưu mốc dự kiến</strong> để xác nhận.
              </Notice>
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
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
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
                <select id="act-type" value={actEventType} disabled={Boolean(actSupersedesEvent)} onChange={e => { actualAttemptRef.current.reset(); setActEventType(e.target.value as 'ARRIVAL' | 'DEPARTURE') }}>
                  <option value="ARRIVAL">Cập cảng thực tế</option>
                  <option value="DEPARTURE">Rời cảng thực tế</option>
                </select>
              </Field>
            </div>
            <Field htmlFor="act-time" label="Thời điểm thực tế *">
              <input id="act-time" type="datetime-local" value={actOccurredLocal} onChange={e => { actualAttemptRef.current.reset(); setActOccurredLocal(e.target.value) }} />
            </Field>
            {actSupersedesEvent && (
              <Field htmlFor="act-corr-reason" label="Lý do đính chính *">
                <input id="act-corr-reason" type="text" value={actCorrectionReason} onChange={e => { actualAttemptRef.current.reset(); setActCorrectionReason(e.target.value) }} />
              </Field>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="act-internal" label="Ghi chú nội bộ">
                <input id="act-internal" type="text" value={actInternalNote} onChange={e => { actualAttemptRef.current.reset(); setActInternalNote(e.target.value) }} />
              </Field>
              <Field htmlFor="act-public" label="Thông báo công khai (tùy chọn)">
                <input id="act-public" type="text" value={actPublicNotice} onChange={e => { actualAttemptRef.current.reset(); setActPublicNotice(e.target.value) }} />
              </Field>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
