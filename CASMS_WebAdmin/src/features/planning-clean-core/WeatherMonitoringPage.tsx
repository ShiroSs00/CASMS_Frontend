import { useEffect, useState, type FormEvent } from 'react'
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
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { formatVnDateTime } from './planning-api'
import { toIctOffsetTimestamp } from './draft-leg-preview-helpers'
import type { PlanningPortOption } from './RouteLegsPage'
import {
  acknowledgeWeatherAlert,
  createWeatherBulletin,
  listWeatherAlertHistory,
  listWeatherAlerts,
  listWeatherBulletins,
  previewWeatherReschedule,
  retractWeatherBulletin,
  reviewWeatherAlert,
  runWeatherMonitoring,
  type WeatherAlertHistoryItem,
  type WeatherAlertPage,
  type WeatherAlertView,
  type WeatherBulletinView,
  type WeatherMonitoringRunResult,
  type WeatherReschedulePreviewResponse,
} from './weather-monitoring-api'
import styles from './PlanningWorkspace.module.css'

type WeatherTab = 'alerts' | 'bulletins'

function priorityTone(priority: string): 'error' | 'warning' | 'info' | 'neutral' {
  switch (priority.toUpperCase()) {
    case 'CRITICAL':
    case 'HIGH': return 'error'
    case 'MEDIUM': return 'warning'
    case 'LOW': return 'info'
    default: return 'neutral'
  }
}

function alertStatusLabel(status: string): string {
  switch (status.toUpperCase()) {
    case 'OPEN': return 'Chưa xử lý'
    case 'ACKNOWLEDGED': return 'Đã xác nhận xem'
    case 'REVIEWED': return 'Đã rà soát'
    case 'RESOLVED': return 'Đã đóng'
    default: return 'Đang theo dõi'
  }
}

function priorityLabel(priority: string): string {
  switch (priority.toUpperCase()) {
    case 'CRITICAL': return 'Khẩn cấp'
    case 'HIGH': return 'Cao'
    case 'MEDIUM': return 'Trung bình'
    case 'LOW': return 'Thấp'
    default: return 'Đang đánh giá'
  }
}

function hazardTypeLabel(hazard: string): string {
  switch (hazard.toUpperCase()) {
    case 'STORM': return 'Bão / Áp thấp nhiệt đới'
    case 'STRONG_WIND':
    case 'HIGH_WIND': return 'Gió giật mạnh'
    case 'HIGH_WAVE': return 'Sóng lớn / Biển động'
    case 'THUNDERSTORM': return 'Dông lốc'
    case 'FOG':
    case 'LOW_VISIBILITY': return 'Sương mù / Tầm nhìn hạn chế'
    case 'HEAVY_RAIN': return 'Mưa lớn'
    case 'PORT_CLOSURE': return 'Lệnh cấm biển / Đóng cảng'
    default: return 'Cảnh báo thời tiết'
  }
}

function reviewDecisionLabel(decision: string): string {
  switch (decision.toUpperCase()) {
    case 'MONITOR': return 'Tiếp tục theo dõi'
    case 'PROCEED_WITH_MITIGATION': return 'Vận hành kèm biện pháp giảm nhẹ'
    case 'ADJUST_ITINERARY': return 'Đề xuất điều chỉnh hải trình'
    case 'RESCHEDULE_CONSIDERED': return 'Xem xét dời lịch khởi hành'
    case 'CANCEL_CONSIDERED': return 'Xem xét hủy chuyến'
    default: return 'Đã ghi nhận'
  }
}

function severityLabel(severity: string): string {
  switch (severity.toUpperCase()) {
    case 'EMERGENCY': return 'Khẩn cấp'
    case 'WARNING': return 'Cảnh báo'
    case 'ADVISORY': return 'Tin theo dõi'
    case 'WATCH': return 'Cảnh giác'
    default: return 'Đang theo dõi'
  }
}

function historyEventLabel(eventType: string): string {
  switch (eventType.toUpperCase()) {
    case 'CREATED':
    case 'OPENED': return 'Khởi tạo cảnh báo'
    case 'ACKNOWLEDGED': return 'Đã xác nhận xem'
    case 'REVIEWED': return 'Đã ghi quyết định'
    case 'UPDATED': return 'Cập nhật cảnh báo'
    case 'RESOLVED': return 'Đã đóng cảnh báo'
    case 'REOPENED': return 'Mở lại cảnh báo'
    case 'ESCALATED': return 'Nâng mức ưu tiên'
    default: return 'Cập nhật trạng thái'
  }
}

export function WeatherMonitoringPage({
  loadPorts,
}: {
  loadPorts: (signal?: AbortSignal) => Promise<readonly PlanningPortOption[]>
}) {
  const [tab, setTab] = useState<WeatherTab>('alerts')
  const [reloadTick, setReloadTick] = useState(0)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [runSummary, setRunSummary] = useState<WeatherMonitoringRunResult | null>(null)

  // Alerts
  const [alertStatusFilter, setAlertStatusFilter] = useState('')
  const [alertPriorityFilter, setAlertPriorityFilter] = useState('')
  const [alertsPage, setAlertsPage] = useState<WeatherAlertPage | null>(null)
  const [alertsErrorState, setAlertsErrorState] = useState<{ key: string; message: string } | null>(null)

  // Bulletins
  const [bulletins, setBulletins] = useState<readonly WeatherBulletinView[]>([])
  const [bulletinsErrorState, setBulletinsErrorState] = useState<{ key: string; message: string } | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [ports, setPorts] = useState<readonly PlanningPortOption[]>([])

  const loadKey = `${tab}|${alertStatusFilter}|${alertPriorityFilter}|${reloadTick}`
  const alertsLoading = tab === 'alerts' && settledKey !== loadKey
  const bulletinsLoading = tab === 'bulletins' && settledKey !== loadKey
  const alertsError = alertsErrorState?.key === loadKey ? alertsErrorState.message : null
  const setAlertsError = (message: string | null) => setAlertsErrorState(message ? { key: loadKey, message } : null)
  const bulletinsError = bulletinsErrorState?.key === loadKey ? bulletinsErrorState.message : null

  // Modals
  const [busy, setBusy] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [ackTarget, setAckTarget] = useState<WeatherAlertView | null>(null)
  const [ackNote, setAckNote] = useState('')
  const [reviewTarget, setReviewTarget] = useState<WeatherAlertView | null>(null)
  const [reviewDecision, setReviewDecision] = useState('MONITOR')
  const [reviewRationale, setReviewRationale] = useState('')
  const [historyTarget, setHistoryTarget] = useState<WeatherAlertView | null>(null)
  const [historyItems, setHistoryItems] = useState<readonly WeatherAlertHistoryItem[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [rescheduleTarget, setRescheduleTarget] = useState<WeatherAlertView | null>(null)
  const [rescheduleDepLocal, setRescheduleDepLocal] = useState('')
  const [rescheduleReason, setRescheduleReason] = useState('')
  const [rescheduleResult, setRescheduleResult] = useState<WeatherReschedulePreviewResponse | null>(null)

  const [bulletinCreateOpen, setBulletinCreateOpen] = useState(false)
  const [bulExtId, setBulExtId] = useState('')
  const [bulIssuer, setBulIssuer] = useState('Trung tâm Dự báo KTTV Quốc gia')
  const [bulHazard, setBulHazard] = useState('STORM')
  const [bulSeverity, setBulSeverity] = useState('WARNING')
  const [bulTitle, setBulTitle] = useState('')
  const [bulSummary, setBulSummary] = useState('')
  const [bulPortIds, setBulPortIds] = useState<readonly string[]>([])
  const [bulFromLocal, setBulFromLocal] = useState('')
  const [bulToLocal, setBulToLocal] = useState('')
  const [retractTarget, setRetractTarget] = useState<WeatherBulletinView | null>(null)
  const [retractReason, setRetractReason] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    loadPorts(controller.signal).then(list => {
      if (!controller.signal.aborted) setPorts(list)
    }).catch(() => {})
    return () => controller.abort()
  }, [loadPorts])

  useEffect(() => {
    const controller = new AbortController()
    if (tab === 'alerts') {
      listWeatherAlerts({
        status: alertStatusFilter || undefined,
        priority: alertPriorityFilter || undefined,
        page: 0,
        size: 30,
        signal: controller.signal,
      })
        .then(res => {
          if (!controller.signal.aborted) {
            setAlertsPage(res)
            setAlertsErrorState(null)
            setSettledKey(loadKey)
          }
        })
        .catch(err => {
          if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
          setAlertsErrorState({ key: loadKey, message: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách cảnh báo thời tiết.' })
          setSettledKey(loadKey)
        })
    } else {
      listWeatherBulletins({ signal: controller.signal })
        .then(items => {
          if (!controller.signal.aborted) {
            setBulletins(items)
            setBulletinsErrorState(null)
            setSettledKey(loadKey)
          }
        })
        .catch(err => {
          if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
          setBulletinsErrorState({ key: loadKey, message: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách bản tin thời tiết chính thức.' })
          setSettledKey(loadKey)
        })
    }
    return () => controller.abort()
  }, [tab, alertStatusFilter, alertPriorityFilter, reloadTick, loadKey])

  async function handleRunSweep() {
    if (busy) return
    setBusy(true)
    setFeedback(null)
    try {
      const res = await runWeatherMonitoring()
      setRunSummary(res)
      setFeedback(`Đã hoàn tất quét thời tiết trên ${res.cruisesEvaluated} chuyến (tạo mới ${res.alertsCreated}, cập nhật ${res.alertsUpdatedOrReopened}, đóng ${res.alertsResolved} cảnh báo).`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setAlertsError(err instanceof CleanCoreApiError ? err.message : 'Không thể chạy quét giám sát thời tiết.')
    } finally {
      setBusy(false)
    }
  }

  async function handleAcknowledge(e: FormEvent) {
    e.preventDefault()
    if (!ackTarget || busy) return
    setBusy(true)
    setModalError(null)
    try {
      await acknowledgeWeatherAlert({
        alertId: ackTarget.id,
        expectedAlertRevision: ackTarget.alertRevision,
        note: ackNote,
      })
      setAckTarget(null)
      setAckNote('')
      setFeedback(`Đã xác nhận tiếp nhận cảnh báo cho chuyến ${ackTarget.cruiseCode}.`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể xác nhận cảnh báo thời tiết.')
    } finally {
      setBusy(false)
    }
  }

  async function handleReview(e: FormEvent) {
    e.preventDefault()
    if (!reviewTarget || busy) return
    if (!reviewRationale.trim()) {
      setModalError('Vui lòng nhập căn cứ rà soát quyết định.')
      return
    }
    setBusy(true)
    setModalError(null)
    try {
      await reviewWeatherAlert({
        alertId: reviewTarget.id,
        expectedAlertRevision: reviewTarget.alertRevision,
        decision: reviewDecision,
        rationale: reviewRationale,
      })
      setReviewTarget(null)
      setReviewRationale('')
      setFeedback(`Đã ghi nhận quyết định rà soát cảnh báo cho chuyến ${reviewTarget.cruiseCode}.`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể ghi nhận quyết định rà soát.')
    } finally {
      setBusy(false)
    }
  }

  async function handleOpenHistory(alert: WeatherAlertView) {
    setHistoryTarget(alert)
    setHistoryItems([])
    setHistoryLoading(true)
    setModalError(null)
    try {
      const items = await listWeatherAlertHistory({ alertId: alert.id })
      setHistoryItems(items)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải lịch sử cảnh báo.')
    } finally {
      setHistoryLoading(false)
    }
  }

  async function handlePreviewReschedule(e: FormEvent) {
    e.preventDefault()
    if (!rescheduleTarget || busy) return
    const depIso = toIctOffsetTimestamp(rescheduleDepLocal)
    if (!depIso) {
      setModalError('Vui lòng nhập thời điểm khởi hành dự kiến mới hợp lệ (Giờ VN).')
      return
    }
    setBusy(true)
    setModalError(null)
    setRescheduleResult(null)
    try {
      const res = await previewWeatherReschedule({
        cruiseId: rescheduleTarget.cruiseId,
        proposedDepartureAt: depIso,
        reason: rescheduleReason,
      })
      setRescheduleResult(res)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể mô phỏng dời lịch do thời tiết.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateBulletin(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const fromIso = toIctOffsetTimestamp(bulFromLocal)
    const toIso = toIctOffsetTimestamp(bulToLocal)
    if (!bulExtId.trim() || !bulIssuer.trim() || !bulTitle.trim() || !bulSummary.trim() || !fromIso || !toIso || bulPortIds.length === 0) {
      setModalError('Vui lòng nhập đầy đủ mã sự kiện, cơ quan ban hành, tiêu đề, tóm tắt, thời gian hiệu lực và chọn tối thiểu 1 cảng chịu ảnh hưởng.')
      return
    }
    if (Date.parse(toIso) <= Date.parse(fromIso)) {
      setModalError('Thời điểm hết hiệu lực phải sau thời điểm bắt đầu hiệu lực.')
      return
    }
    setBusy(true)
    setModalError(null)
    try {
      const created = await createWeatherBulletin({
        externalEventId: bulExtId,
        issuer: bulIssuer,
        hazardType: bulHazard,
        officialSeverity: bulSeverity,
        affectedPortIds: bulPortIds,
        title: bulTitle,
        summary: bulSummary,
        issuedAt: new Date().toISOString(),
        effectiveFrom: fromIso,
        expiresAt: toIso,
      })
      setBulletinCreateOpen(false)
      setFeedback(`Đã ghi nhận bản tin chính thức "${created.title}" (${created.impactedCruiseAlertCount} cảnh báo chuyến được cập nhật).`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo bản tin thời tiết chính thức.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRetractBulletin(e: FormEvent) {
    e.preventDefault()
    if (!retractTarget || busy) return
    setBusy(true)
    setModalError(null)
    try {
      await retractWeatherBulletin({ bulletinId: retractTarget.id, reason: retractReason || 'Thu hồi theo cập nhật mới nhất' })
      setRetractTarget(null)
      setRetractReason('')
      setFeedback(`Đã thu hồi bản tin "${retractTarget.title}".`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể thu hồi bản tin thời tiết.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Giám sát thời tiết & bản tin vận hành"
        description="Theo dõi cảnh báo thời tiết theo hải trình chuyến, ghi nhận quyết định rà soát, mô phỏng tác động dời lịch và quản lý bản tin khí tượng chính thức."
        actions={
          <div className={styles.actionRow}>
            <Button type="button" tone="secondary" autoWidth busy={busy} onClick={() => void handleRunSweep()}>
              Chạy quét thời tiết
            </Button>
            {tab === 'bulletins' && (
              <Button
                type="button"
                tone="primary"
                autoWidth
                onClick={() => {
                  setBulExtId('')
                  setBulTitle('')
                  setBulSummary('')
                  setBulPortIds([])
                  setBulFromLocal('')
                  setBulToLocal('')
                  setModalError(null)
                  setBulletinCreateOpen(true)
                }}
              >
                Tạo bản tin chính thức
              </Button>
            )}
          </div>
        }
      />

      <Notice tone="info" title="Nguyên tắc hỗ trợ quyết định thời tiết">
        Hệ thống chỉ tổng hợp cảnh báo và mô phỏng tác động, tuyệt đối không tự động hủy chuyến, không tự đổi giờ lịch trình và không khẳng định an toàn thay con người.
      </Notice>

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {runSummary?.coverageNote && <Notice tone="info" title="Ghi chú phạm vi quét gần nhất">{runSummary.coverageNote}</Notice>}

      <div className={styles.actionRow} role="tablist" aria-label="Nhóm giám sát thời tiết">
        <Button type="button" tone={tab === 'alerts' ? 'primary' : 'secondary'} size="compact" autoWidth onClick={() => setTab('alerts')}>
          Cảnh báo theo chuyến{alertsPage ? ` (${alertsPage.total})` : ''}
        </Button>
        <Button type="button" tone={tab === 'bulletins' ? 'primary' : 'secondary'} size="compact" autoWidth onClick={() => setTab('bulletins')}>
          Bản tin chính thức ({bulletins.length})
        </Button>
      </div>

      {tab === 'alerts' && (
        <Panel title={`Hộp thư cảnh báo thời tiết (${alertsPage?.total ?? 0})`}>
          <div className={styles.actionRow} style={{ marginBottom: 12, alignItems: 'flex-end' }}>
            <Field htmlFor="wx-alert-status" label="Trạng thái xử lý">
              <select id="wx-alert-status" value={alertStatusFilter} onChange={e => setAlertStatusFilter(e.target.value)}>
                <option value="">Tất cả</option>
                <option value="OPEN">Chưa xử lý</option>
                <option value="ACKNOWLEDGED">Đã xác nhận xem</option>
                <option value="REVIEWED">Đã rà soát</option>
                <option value="RESOLVED">Đã đóng</option>
              </select>
            </Field>
            <Field htmlFor="wx-alert-prio" label="Mức ưu tiên">
              <select id="wx-alert-prio" value={alertPriorityFilter} onChange={e => setAlertPriorityFilter(e.target.value)}>
                <option value="">Tất cả</option>
                <option value="CRITICAL">Khẩn cấp</option>
                <option value="HIGH">Cao</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="LOW">Thấp</option>
              </select>
            </Field>
          </div>

          {alertsError && (
            <Notice tone="error" title="Không thể tải cảnh báo thời tiết">
              <div>{alertsError}</div>
              <div style={{ marginTop: 8 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>Thử lại</Button>
              </div>
            </Notice>
          )}
          {alertsLoading ? (
            <Loading label="Đang tải cảnh báo thời tiết…" />
          ) : alertsError && (!alertsPage || alertsPage.items.length === 0) ? null : !alertsPage || alertsPage.items.length === 0 ? (
            <Empty title="Chưa có cảnh báo thời tiết nào khớp bộ lọc" />
          ) : (
            <DataTable
              label="Danh sách cảnh báo thời tiết vận hành"
              headers={['Chuyến', 'Loại nguy cơ & lý do', 'Ưu tiên', 'Khung ảnh hưởng', 'Trạng thái', 'Thao tác']}
              compact
            >
              {alertsPage.items.map(al => (
                <tr key={al.id}>
                  <td>
                    <strong>{al.cruiseCode}</strong>
                    <div className={styles.metaText}>{al.cruiseTitle}</div>
                  </td>
                  <td>
                    <div><strong>{hazardTypeLabel(al.hazardType)}</strong></div>
                    <div className={styles.metaText}>{al.reason}</div>
                    {al.reviewDecision && <div className={styles.metaText}>Quyết định: {reviewDecisionLabel(al.reviewDecision)}{al.reviewRationale ? ` — ${al.reviewRationale}` : ''}</div>}
                  </td>
                  <td><Badge label={priorityLabel(al.reviewPriority)} tone={priorityTone(al.reviewPriority)} /></td>
                  <td className={styles.nowrap}>
                    {formatVnDateTime(al.affectedStartsAt)} → {formatVnDateTime(al.affectedEndsAt)}
                  </td>
                  <td><Badge label={alertStatusLabel(al.alertStatus)} tone={al.alertStatus === 'RESOLVED' || al.alertStatus === 'REVIEWED' ? 'success' : 'warning'} /></td>
                  <td>
                    <div className={styles.actionRow}>
                      {al.alertStatus === 'OPEN' && (
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { setAckTarget(al); setAckNote(''); setModalError(null) }}>
                          Xác nhận xem
                        </Button>
                      )}
                      {al.alertStatus !== 'RESOLVED' && (
                        <Button type="button" tone="primary" size="compact" autoWidth onClick={() => { setReviewTarget(al); setReviewDecision('MONITOR'); setReviewRationale(''); setModalError(null) }}>
                          Ghi quyết định
                        </Button>
                      )}
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { setRescheduleTarget(al); setRescheduleDepLocal(''); setRescheduleReason(''); setRescheduleResult(null); setModalError(null) }}>
                        Mô phỏng dời lịch
                      </Button>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void handleOpenHistory(al)}>
                        Lịch sử
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
        </Panel>
      )}

      {tab === 'bulletins' && (
        <Panel title={`Bản tin khí tượng chính thức (${bulletins.length})`}>
          {bulletinsError && (
            <Notice tone="error" title="Chưa thể tải danh sách bản tin chính thức">
              <div>{bulletinsError}</div>
              <div style={{ marginTop: 8 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>Thử lại</Button>
              </div>
            </Notice>
          )}
          {bulletinsLoading ? (
            <Loading label="Đang tải bản tin thời tiết chính thức…" />
          ) : bulletinsError && bulletins.length === 0 ? null : bulletins.length === 0 ? (
            <Empty title="Chưa có bản tin chính thức nào được lưu" />
          ) : (
            <DataTable label="Bản tin khí tượng chính thức" headers={['Tiêu đề & cơ quan', 'Nguy cơ / Mức độ', 'Hiệu lực', 'Chuyến bị ảnh hưởng', 'Trạng thái', '']}>
              {bulletins.map(b => (
                <tr key={b.id}>
                  <td>
                    <strong>{b.title}</strong>
                    <div className={styles.metaText}>{b.issuer} · Phiên bản {b.bulletinVersion}</div>
                    <div className={styles.metaText}>{b.summary}</div>
                  </td>
                  <td>{hazardTypeLabel(b.hazardType)} · {severityLabel(b.officialSeverity)}</td>
                  <td className={styles.nowrap}>{formatVnDateTime(b.effectiveFrom)} → {formatVnDateTime(b.expiresAt)}</td>
                  <td className={styles.numericCell}>{b.impactedCruiseAlertCount} cảnh báo</td>
                  <td><Badge label={b.status === 'ACTIVE' ? 'Đang hiệu lực' : 'Đã thu hồi'} tone={b.status === 'ACTIVE' ? 'warning' : 'neutral'} /></td>
                  <td>
                    {b.status === 'ACTIVE' && (
                      <Button type="button" tone="danger" size="compact" autoWidth onClick={() => { setRetractTarget(b); setRetractReason(''); setModalError(null) }}>
                        Thu hồi
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
        </Panel>
      )}

      {ackTarget && (
        <Modal
          title={`Xác nhận tiếp nhận cảnh báo — ${ackTarget.cruiseCode}`}
          onClose={() => { if (!busy) setAckTarget(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setAckTarget(null)}>Hủy</Button>
              <Button type="submit" form="cc-wx-ack-form" tone="primary" autoWidth busy={busy}>Xác nhận</Button>
            </div>
          }
        >
          <form id="cc-wx-ack-form" className={styles.formStack} onSubmit={handleAcknowledge} noValidate>
            {modalError && <Notice tone="error" title="Không thể xác nhận">{modalError}</Notice>}
            <Field htmlFor="wx-ack-note" label="Ghi chú tiếp nhận (tùy chọn)">
              <textarea id="wx-ack-note" rows={3} maxLength={500} value={ackNote} onChange={e => setAckNote(e.target.value)} disabled={busy} />
            </Field>
          </form>
        </Modal>
      )}

      {reviewTarget && (
        <Modal
          title={`Ghi nhận quyết định rà soát — ${reviewTarget.cruiseCode}`}
          onClose={() => { if (!busy) setReviewTarget(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setReviewTarget(null)}>Hủy</Button>
              <Button type="submit" form="cc-wx-review-form" tone="primary" autoWidth busy={busy}>Lưu quyết định</Button>
            </div>
          }
        >
          <form id="cc-wx-review-form" className={styles.formStack} onSubmit={handleReview} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu quyết định">{modalError}</Notice>}
            <Field htmlFor="wx-rev-decision" label="Quyết định rà soát *">
              <select id="wx-rev-decision" value={reviewDecision} onChange={e => setReviewDecision(e.target.value)} disabled={busy}>
                <option value="MONITOR">Tiếp tục theo dõi</option>
                <option value="PROCEED_WITH_MITIGATION">Vận hành kèm biện pháp giảm nhẹ</option>
                <option value="ADJUST_ITINERARY">Đề xuất điều chỉnh hải trình</option>
                <option value="RESCHEDULE_CONSIDERED">Xem xét dời lịch khởi hành</option>
              </select>
            </Field>
            <Field htmlFor="wx-rev-rationale" label="Căn cứ quyết định *">
              <textarea id="wx-rev-rationale" rows={4} maxLength={1000} value={reviewRationale} onChange={e => setReviewRationale(e.target.value)} disabled={busy} />
            </Field>
          </form>
        </Modal>
      )}

      {historyTarget && (
        <Modal
          title={`Lịch sử cảnh báo — ${historyTarget.cruiseCode}`}
          wide
          onClose={() => setHistoryTarget(null)}
          footer={<Button type="button" tone="secondary" autoWidth onClick={() => setHistoryTarget(null)}>Đóng</Button>}
        >
          {historyLoading ? (
            <Loading label="Đang tải lịch sử cảnh báo…" />
          ) : historyItems.length === 0 ? (
            <Empty title="Chưa có lịch sử cập nhật cho cảnh báo này" />
          ) : (
            <DataTable label="Lịch sử cảnh báo thời tiết" headers={['Thời điểm', 'Phiên bản', 'Sự kiện', 'Trạng thái', 'Ghi chú']} compact>
              {historyItems.map(it => (
                <tr key={it.id}>
                  <td className={styles.nowrap}>{formatVnDateTime(it.recordedAt)}</td>
                  <td>v{it.alertRevision}</td>
                  <td><strong>{historyEventLabel(it.eventType)}</strong></td>
                  <td>{alertStatusLabel(it.alertStatus)}</td>
                  <td>{it.note ?? '—'}</td>
                </tr>
              ))}
            </DataTable>
          )}
        </Modal>
      )}

      {rescheduleTarget && (
        <Modal
          title={`Mô phỏng dời lịch thời tiết — ${rescheduleTarget.cruiseCode}`}
          description="Chỉ mô phỏng tác động (không tự thay đổi lịch trình hoặc đơn đặt chỗ)."
          wide
          onClose={() => { if (!busy) setRescheduleTarget(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setRescheduleTarget(null)}>Đóng</Button>
              <Button type="submit" form="cc-wx-reschedule-form" tone="primary" autoWidth busy={busy}>Chạy mô phỏng</Button>
            </div>
          }
        >
          <form id="cc-wx-reschedule-form" className={styles.formStack} onSubmit={handlePreviewReschedule} noValidate>
            {modalError && <Notice tone="error" title="Không thể mô phỏng dời lịch">{modalError}</Notice>}
            <Field htmlFor="wx-resch-dep" label="Thời điểm khởi hành đề xuất mới (Giờ VN) *">
              <CleanCoreDateTimeInput id="wx-resch-dep" value={rescheduleDepLocal} onChangeLocal={setRescheduleDepLocal} disabled={busy} />
            </Field>
            <Field htmlFor="wx-resch-reason" label="Lý do xem xét dời lịch">
              <input id="wx-resch-reason" type="text" maxLength={500} value={rescheduleReason} onChange={e => setRescheduleReason(e.target.value)} disabled={busy} />
            </Field>
            {rescheduleResult && (
              <Notice tone={rescheduleResult.conflicts.length > 0 ? 'warning' : 'info'} title={`Kết quả mô phỏng: ${rescheduleResult.cruiseCode}`}>
                <div>Khung mới dự kiến: <strong>{formatVnDateTime(rescheduleResult.proposedDepartureAt)} → {formatVnDateTime(rescheduleResult.proposedReturnAt)}</strong></div>
                <div>Đơn đang hiệu lực: <strong>{rescheduleResult.activeBookingCount}</strong> (đã thanh toán: <strong>{rescheduleResult.paidBookingCount}</strong>, ảnh hưởng <strong>{rescheduleResult.affectedPassengerCount}</strong> khách)</div>
                {rescheduleResult.conflicts.length > 0 && (
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {rescheduleResult.conflicts.map((c, idx) => <li key={idx}>{c}</li>)}
                  </ul>
                )}
                {rescheduleResult.advisories.length > 0 && (
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {rescheduleResult.advisories.map((a, idx) => <li key={idx}>{a}</li>)}
                  </ul>
                )}
              </Notice>
            )}
          </form>
        </Modal>
      )}

      {bulletinCreateOpen && (
        <Modal
          title="Tạo bản tin thời tiết chính thức"
          wide
          onClose={() => { if (!busy) setBulletinCreateOpen(false) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setBulletinCreateOpen(false)}>Hủy</Button>
              <Button type="submit" form="cc-wx-bul-form" tone="primary" autoWidth busy={busy}>Lưu bản tin</Button>
            </div>
          }
        >
          <form id="cc-wx-bul-form" className={styles.formStack} onSubmit={handleCreateBulletin} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo bản tin">{modalError}</Notice>}
            <div className={styles.formGrid}>
              <Field htmlFor="bul-ext" label="Mã bản tin / sự kiện *">
                <input id="bul-ext" type="text" maxLength={120} placeholder="VD: NCHMF-2026-STORM-05" value={bulExtId} onChange={e => setBulExtId(e.target.value)} disabled={busy} />
              </Field>
              <Field htmlFor="bul-issuer" label="Cơ quan ban hành *">
                <input id="bul-issuer" type="text" maxLength={200} value={bulIssuer} onChange={e => setBulIssuer(e.target.value)} disabled={busy} />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="bul-hazard" label="Loại hình thời tiết *">
                <select id="bul-hazard" value={bulHazard} onChange={e => setBulHazard(e.target.value)} disabled={busy}>
                  <option value="STORM">Bão / Áp thấp nhiệt đới</option>
                  <option value="STRONG_WIND">Gió giật mạnh</option>
                  <option value="HIGH_WAVE">Sóng lớn / Biển động</option>
                  <option value="THUNDERSTORM">Dông lốc</option>
                  <option value="PORT_CLOSURE">Lệnh cấm biển / đóng cảng</option>
                </select>
              </Field>
              <Field htmlFor="bul-sev" label="Mức cảnh báo chính thức *">
                <select id="bul-sev" value={bulSeverity} onChange={e => setBulSeverity(e.target.value)} disabled={busy}>
                  <option value="ADVISORY">Tin theo dõi</option>
                  <option value="WARNING">Cảnh báo</option>
                  <option value="EMERGENCY">Khẩn cấp</option>
                </select>
              </Field>
            </div>
            <Field htmlFor="bul-title" label="Tiêu đề bản tin *">
              <input id="bul-title" type="text" maxLength={255} value={bulTitle} onChange={e => setBulTitle(e.target.value)} disabled={busy} />
            </Field>
            <Field htmlFor="bul-summary" label="Nội dung tóm tắt *">
              <textarea id="bul-summary" rows={3} value={bulSummary} onChange={e => setBulSummary(e.target.value)} disabled={busy} />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="bul-from" label="Hiệu lực từ (Giờ VN) *">
                <CleanCoreDateTimeInput id="bul-from" value={bulFromLocal} onChangeLocal={setBulFromLocal} disabled={busy} />
              </Field>
              <Field htmlFor="bul-to" label="Hết hiệu lực (Giờ VN) *">
                <CleanCoreDateTimeInput id="bul-to" value={bulToLocal} onChangeLocal={setBulToLocal} disabled={busy} />
              </Field>
            </div>
            <div className={styles.stack} style={{ gap: 6 }}>
              <strong>Chọn cảng chịu ảnh hưởng *</strong>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {ports.map(p => {
                  const checked = bulPortIds.includes(p.id)
                  return (
                    <label key={p.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={busy}
                        onChange={e => {
                          const next = e.target.checked
                          setBulPortIds(prev => (next ? [...prev, p.id] : prev.filter(id => id !== p.id)))
                        }}
                      />
                      <span>{p.name} ({p.code})</span>
                    </label>
                  )
                })}
              </div>
            </div>
          </form>
        </Modal>
      )}

      {retractTarget && (
        <Modal
          title={`Thu hồi bản tin: ${retractTarget.title}`}
          onClose={() => { if (!busy) setRetractTarget(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setRetractTarget(null)}>Hủy</Button>
              <Button type="submit" form="cc-wx-retract-form" tone="danger" autoWidth busy={busy}>Xác nhận thu hồi</Button>
            </div>
          }
        >
          <form id="cc-wx-retract-form" className={styles.formStack} onSubmit={handleRetractBulletin} noValidate>
            {modalError && <Notice tone="error" title="Không thể thu hồi">{modalError}</Notice>}
            <Field htmlFor="bul-retract-reason" label="Lý do thu hồi bản tin">
              <input id="bul-retract-reason" type="text" maxLength={500} value={retractReason} onChange={e => setRetractReason(e.target.value)} disabled={busy} />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
