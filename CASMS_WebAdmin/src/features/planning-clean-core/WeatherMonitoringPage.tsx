import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import {
  ActionOverflowMenu,
  Badge,
  Button,
  CleanCoreDateTimeInput,
  DataTable,
  Empty,
  Field,
  HrPagination,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
  Tabs,
  type OverflowMenuItem,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { isIncompleteOrInvalidDateSentinel } from '@/shared/lib/clean-core-date-input'
import { formatVnDateTime } from './planning-api'
import { toIctOffsetTimestamp } from './draft-leg-preview-helpers'
import type { PlanningPortOption } from './RouteLegsPage'
import {
  acknowledgeWeatherAlert,
  createWeatherBulletin,
  formatWeatherAlertStatusVi,
  formatWeatherHazardTypeVi,
  formatWeatherPriorityVi,
  isWeatherAlertActionable,
  listWeatherAlertHistory,
  listWeatherAlerts,
  listWeatherBulletins,
  previewWeatherReschedule,
  retractWeatherBulletin,
  reviewWeatherAlert,
  runWeatherMonitoring,
  sanitizeWeatherTextVi,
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
    case 'LOW':
    case 'INFO': return 'info'
    default: return 'neutral'
  }
}

function alertStatusTone(status: string): 'success' | 'warning' | 'info' | 'neutral' {
  switch (status.toUpperCase()) {
    case 'RESOLVED': return 'success'
    case 'ACKNOWLEDGED': return 'info'
    case 'OPEN':
    case 'REVIEW_REQUIRED': return 'warning'
    default: return 'neutral'
  }
}

function sourceClassificationLabel(source: string): { label: string; tone: 'warning' | 'info' } {
  return source.trim().toUpperCase() === 'OFFICIAL_BULLETIN'
    ? { label: 'Bản tin chính thức', tone: 'warning' }
    : { label: 'Mô hình dự báo', tone: 'info' }
}

function forecastCoverageLabel(coverage: string | null): string {
  switch ((coverage ?? '').trim().toUpperCase()) {
    case 'OUTSIDE_HORIZON': return 'Vượt chân trời dự báo 7 ngày (chưa có dữ liệu mô hình)'
    case 'WITHIN_FORECAST_HORIZON': return 'Trong phạm vi dự báo 7 ngày'
    default: return 'Chưa xác định phạm vi dự báo'
  }
}

function reviewDecisionLabel(decision: string): string {
  switch (decision.toUpperCase()) {
    case 'MONITOR':
    case 'MONITOR_CLOSELY': return 'Tiếp tục theo dõi sát'
    case 'KEEP_SCHEDULE': return 'Giữ nguyên lịch trình'
    case 'PROCEED_WITH_MITIGATION': return 'Vận hành kèm biện pháp giảm nhẹ'
    case 'ADJUST_ITINERARY': return 'Đề xuất điều chỉnh hải trình'
    case 'RESCHEDULE_CONSIDERED': return 'Xem xét dời lịch khởi hành'
    case 'CANCEL_CONSIDERED': return 'Xem xét hủy chuyến'
    default: return 'Đã ghi nhận'
  }
}

function severityBadgeMeta(severity: string): { label: string; tone: 'error' | 'warning' | 'info' | 'success' | 'neutral' } {
  switch (severity.trim().toUpperCase()) {
    case 'EMERGENCY': return { label: 'Khẩn cấp', tone: 'error' }
    case 'WARNING': return { label: 'Cảnh báo', tone: 'warning' }
    case 'WATCH': return { label: 'Cảnh giác', tone: 'warning' }
    case 'ADVISORY': return { label: 'Theo dõi', tone: 'info' }
    case 'NORMAL':
    case 'CLEAR':
    case 'GOOD':
    case 'SAFE': return { label: 'Ổn định / Tốt', tone: 'success' }
    default: return { label: 'Đang theo dõi', tone: 'neutral' }
  }
}

function formatWeatherRegionVi(regionCode: string | null | undefined): string | null {
  const code = (regionCode ?? '').trim().toUpperCase()
  if (!code) return null
  switch (code) {
    case 'VN_COASTAL':
    case 'VN-MARITIME': return 'Vùng biển Việt Nam'
    case 'VINH-BAC-BO': return 'Vịnh Bắc Bộ'
    case 'BAC-TRUNG-BO': return 'Bắc Trung Bộ'
    case 'TRUNG-TRUNG-BO': return 'Trung Trung Bộ'
    case 'NAM-TRUNG-BO': return 'Nam Trung Bộ'
    case 'BIEN-NAM-BO': return 'Biển Nam Bộ'
    case 'VINH-THAI-LAN': return 'Vịnh Thái Lan'
    case 'BIEN-DONG': return 'Biển Đông'
    default: return regionCode?.trim() || null
  }
}

function bulletinStatusLabel(status: string): string {
  switch (status.toUpperCase()) {
    case 'ACTIVE': return 'Đang hiệu lực'
    case 'UNMAPPED_REGION_REQUIRES_OPS_MAPPING': return 'Chưa gán cảng'
    case 'SUPERSEDED': return 'Đã có bản mới hơn'
    case 'RETRACTED': return 'Đã thu hồi'
    default: return 'Đang cập nhật'
  }
}

function bulletinStatusTone(status: string): 'warning' | 'info' | 'neutral' {
  switch (status.toUpperCase()) {
    case 'ACTIVE': return 'warning'
    case 'UNMAPPED_REGION_REQUIRES_OPS_MAPPING': return 'info'
    default: return 'neutral'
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
    case 'RETRACTED': return 'Thu hồi bản tin'
    case 'REOPENED': return 'Mở lại cảnh báo'
    case 'ESCALATED': return 'Nâng mức ưu tiên'
    default: return 'Cập nhật trạng thái'
  }
}

type BulletinFieldKey =
  | 'externalEventId'
  | 'issuer'
  | 'hazardType'
  | 'officialSeverity'
  | 'sourceUrl'
  | 'title'
  | 'effectiveFrom'
  | 'expiresAt'

const BULLETIN_FIELD_INPUT_IDS: Readonly<Record<BulletinFieldKey, string>> = {
  externalEventId: 'bul-ext',
  issuer: 'bul-issuer',
  hazardType: 'bul-hazard',
  officialSeverity: 'bul-sev',
  sourceUrl: 'bul-source-url',
  title: 'bul-title',
  effectiveFrom: 'bul-from',
  expiresAt: 'bul-to',
}

export function WeatherMonitoringPage({
  loadPorts,
}: {
  loadPorts: (signal?: AbortSignal) => Promise<readonly PlanningPortOption[]>
}) {
  const navigate = useNavigate()
  const ALERTS_PAGE_SIZE = 30
  const [tab, setTab] = useState<WeatherTab>('alerts')
  const [reloadTick, setReloadTick] = useState(0)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [sweepError, setSweepError] = useState<string | null>(null)
  const [runSummary, setRunSummary] = useState<WeatherMonitoringRunResult | null>(null)

  // Alerts
  const [alertStatusFilter, setAlertStatusFilter] = useState('')
  const [alertPriorityFilter, setAlertPriorityFilter] = useState('')
  const [alertsPageIdx, setAlertsPageIdx] = useState(0)
  const [alertsPage, setAlertsPage] = useState<WeatherAlertPage | null>(null)
  const [alertsErrorState, setAlertsErrorState] = useState<{ key: string; message: string } | null>(null)

  // Bulletins
  const [bulletinStatusFilter, setBulletinStatusFilter] = useState('')
  const [bulletins, setBulletins] = useState<readonly WeatherBulletinView[]>([])
  const [bulletinsLoaded, setBulletinsLoaded] = useState(false)
  const [bulletinsErrorState, setBulletinsErrorState] = useState<{ key: string; message: string } | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [ports, setPorts] = useState<readonly PlanningPortOption[]>([])
  const [portsError, setPortsError] = useState<string | null>(null)
  const [portsReloadTick, setPortsReloadTick] = useState(0)

  const loadKey = `${tab}|${alertStatusFilter}|${alertPriorityFilter}|${alertsPageIdx}|${bulletinStatusFilter}|${reloadTick}`
  const alertsLoading = tab === 'alerts' && settledKey !== loadKey
  const bulletinsLoading = tab === 'bulletins' && settledKey !== loadKey
  const alertsError = alertsErrorState?.key === loadKey ? alertsErrorState.message : null
  const bulletinsError = bulletinsErrorState?.key === loadKey ? bulletinsErrorState.message : null

  // Modals
  const [busy, setBusy] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [detailBulletin, setDetailBulletin] = useState<WeatherBulletinView | null>(null)
  const [detailAlert, setDetailAlert] = useState<WeatherAlertView | null>(null)
  const [detailAlertTab, setDetailAlertTab] = useState<'info' | 'history'>('info')
  const [ackTarget, setAckTarget] = useState<WeatherAlertView | null>(null)
  const [ackNote, setAckNote] = useState('')
  const [reviewTarget, setReviewTarget] = useState<WeatherAlertView | null>(null)
  const [reviewDecision, setReviewDecision] = useState('MONITOR')
  const [reviewRationale, setReviewRationale] = useState('')
  const [historyTarget, setHistoryTarget] = useState<WeatherAlertView | null>(null)
  const [historyReloadTick, setHistoryReloadTick] = useState(0)
  const [historyState, setHistoryState] = useState<{
    key: string
    items: readonly WeatherAlertHistoryItem[]
    error: string | null
  }>({ key: '', items: [], error: null })
  const historyAlert = historyTarget ?? (detailAlert && detailAlertTab === 'history' ? detailAlert : null)
  const historyReqKey = historyAlert ? `${historyAlert.id}|${historyReloadTick}` : ''
  const historyLoading = Boolean(historyReqKey) && historyState.key !== historyReqKey
  const historyItems = historyState.key === historyReqKey ? historyState.items : []
  const historyError = historyState.key === historyReqKey ? historyState.error : null

  useEffect(() => {
    if (!historyAlert || !historyReqKey) return
    const controller = new AbortController()
    listWeatherAlertHistory({ alertId: historyAlert.id, signal: controller.signal })
      .then(items => {
        if (!controller.signal.aborted) {
          setHistoryState({ key: historyReqKey, items, error: null })
        }
      })
      .catch(err => {
        if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
        setHistoryState({
          key: historyReqKey,
          items: [],
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải lịch sử cảnh báo.',
        })
      })
    return () => controller.abort()
  }, [historyAlert, historyReqKey])
  const [rescheduleTarget, setRescheduleTarget] = useState<WeatherAlertView | null>(null)
  const [rescheduleDepLocal, setRescheduleDepLocal] = useState('')
  const [rescheduleReason, setRescheduleReason] = useState('')
  const [rescheduleResult, setRescheduleResult] = useState<WeatherReschedulePreviewResponse | null>(null)

  const [bulletinCreateOpen, setBulletinCreateOpen] = useState(false)
  const [bulExtId, setBulExtId] = useState('')
  const [bulIssuer, setBulIssuer] = useState('Trung tâm Dự báo KTTV Quốc gia')
  const [bulSourceRef, setBulSourceRef] = useState('')
  const [bulSourceUrl, setBulSourceUrl] = useState('')
  const [bulRegionCode, setBulRegionCode] = useState('VN-MARITIME')
  const [bulHazard, setBulHazard] = useState('STORM')
  const [bulSeverity, setBulSeverity] = useState('WARNING')
  const [bulTitle, setBulTitle] = useState('')
  const [bulSummary, setBulSummary] = useState('')
  const [bulPortIds, setBulPortIds] = useState<readonly string[]>([])
  const [bulFromLocal, setBulFromLocal] = useState('')
  const [bulToLocal, setBulToLocal] = useState('')
  const [bulFieldErrors, setBulFieldErrors] = useState<Partial<Record<BulletinFieldKey, string>>>({})
  const [retractTarget, setRetractTarget] = useState<WeatherBulletinView | null>(null)
  const [retractReason, setRetractReason] = useState('')

  const activePorts = ports.filter(p => p.status !== 'RETIRED')

  useEffect(() => {
    const controller = new AbortController()
    loadPorts(controller.signal)
      .then(list => {
        if (!controller.signal.aborted) {
          setPorts(list)
          setPortsError(null)
        }
      })
      .catch(err => {
        if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
        setPortsError(err instanceof CleanCoreApiError ? err.message : 'Chưa tải được danh sách cảng chịu ảnh hưởng.')
      })
    return () => controller.abort()
  }, [loadPorts, portsReloadTick])

  useEffect(() => {
    const controller = new AbortController()
    if (tab === 'alerts') {
      listWeatherAlerts({
        status: alertStatusFilter || undefined,
        priority: alertPriorityFilter || undefined,
        page: alertsPageIdx,
        size: ALERTS_PAGE_SIZE,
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
      listWeatherBulletins({
        status: bulletinStatusFilter || undefined,
        signal: controller.signal,
      })
        .then(items => {
          if (!controller.signal.aborted) {
            setBulletins(items)
            setBulletinsLoaded(true)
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
  }, [tab, alertStatusFilter, alertPriorityFilter, alertsPageIdx, bulletinStatusFilter, reloadTick, loadKey])

  async function handleRunSweep() {
    if (busy) return
    setBusy(true)
    setFeedback(null)
    setSweepError(null)
    try {
      const res = await runWeatherMonitoring()
      setRunSummary(res)
      setFeedback(`Đã hoàn tất quét thời tiết trên ${res.cruisesEvaluated} chuyến (tạo mới ${res.alertsCreated}, cập nhật ${res.alertsUpdatedOrReopened}, đóng ${res.alertsResolved} cảnh báo).`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setSweepError(err instanceof CleanCoreApiError ? err.message : 'Không thể chạy quét giám sát thời tiết.')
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

  function closeHistoryModal() {
    setHistoryTarget(null)
  }

  function handleOpenHistory(alert: WeatherAlertView) {
    setHistoryTarget(alert)
    setHistoryReloadTick(t => t + 1)
  }

  async function handlePreviewReschedule(e: FormEvent) {
    e.preventDefault()
    if (!rescheduleTarget || busy) return
    if (isIncompleteOrInvalidDateSentinel(rescheduleDepLocal)) {
      setModalError('Thời điểm khởi hành đề xuất chưa hợp lệ (định dạng dd/MM/yyyy HH:mm theo giờ VN).')
      document.getElementById('wx-resch-dep')?.focus()
      return
    }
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

  function clearBulFieldError(key: BulletinFieldKey) {
    setBulFieldErrors(prev => (prev[key] ? { ...prev, [key]: undefined } : prev))
  }

  function focusFirstBulError(nextErrors: Partial<Record<BulletinFieldKey, string>>) {
    const order: readonly BulletinFieldKey[] = [
      'externalEventId',
      'issuer',
      'hazardType',
      'officialSeverity',
      'sourceUrl',
      'title',
      'effectiveFrom',
      'expiresAt',
    ]
    for (const key of order) {
      if (nextErrors[key]) {
        document.getElementById(BULLETIN_FIELD_INPUT_IDS[key])?.focus()
        return
      }
    }
  }

  async function handleCreateBulletin(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const nextErrors: Partial<Record<BulletinFieldKey, string>> = {}
    if (!bulExtId.trim()) {
      nextErrors.externalEventId = 'Vui lòng nhập mã bản tin / sự kiện.'
    } else if (bulExtId.trim().length > 120) {
      nextErrors.externalEventId = 'Mã bản tin / sự kiện không vượt quá 120 ký tự.'
    }
    if (!bulIssuer.trim()) {
      nextErrors.issuer = 'Vui lòng nhập tên cơ quan ban hành.'
    } else if (bulIssuer.trim().length > 200) {
      nextErrors.issuer = 'Tên cơ quan ban hành không vượt quá 200 ký tự.'
    }
    if (!bulHazard.trim()) {
      nextErrors.hazardType = 'Vui lòng chọn loại hình thời tiết.'
    }
    if (!bulSeverity.trim()) {
      nextErrors.officialSeverity = 'Vui lòng chọn mức cảnh báo chính thức.'
    }
    if (bulSourceUrl.trim() && !/^https?:\/\/\S+$/i.test(bulSourceUrl.trim())) {
      nextErrors.sourceUrl = 'Đường dẫn bản tin gốc phải bắt đầu bằng http:// hoặc https://.'
    }
    if (!bulTitle.trim()) {
      nextErrors.title = 'Vui lòng nhập tiêu đề bản tin.'
    } else if (bulTitle.trim().length > 300) {
      nextErrors.title = 'Tiêu đề bản tin không vượt quá 300 ký tự.'
    }
    const fromIso = isIncompleteOrInvalidDateSentinel(bulFromLocal) ? null : toIctOffsetTimestamp(bulFromLocal)
    if (!fromIso) {
      nextErrors.effectiveFrom = 'Vui lòng nhập thời điểm hiệu lực từ hợp lệ (dd/MM/yyyy HH:mm).'
    }
    const toIso = isIncompleteOrInvalidDateSentinel(bulToLocal) ? null : toIctOffsetTimestamp(bulToLocal)
    if (!toIso) {
      nextErrors.expiresAt = 'Vui lòng nhập thời điểm hết hiệu lực hợp lệ (dd/MM/yyyy HH:mm).'
    } else if (fromIso && Date.parse(toIso) <= Date.parse(fromIso)) {
      nextErrors.expiresAt = 'Thời điểm hết hiệu lực phải sau thời điểm bắt đầu hiệu lực.'
    }
    if (Object.keys(nextErrors).length > 0) {
      setBulFieldErrors(nextErrors)
      setModalError('Vui lòng kiểm tra lại các trường đánh dấu lỗi trước khi lưu.')
      focusFirstBulError(nextErrors)
      return
    }
    const effectiveRegionCode = bulRegionCode.trim().toUpperCase() || null
    const effectiveSourceRef = bulSourceRef.trim() || null
    const effectiveSummary = bulSummary.trim() || null
    setBusy(true)
    setBulFieldErrors({})
    setModalError(null)
    try {
      const created = await createWeatherBulletin({
        externalEventId: bulExtId,
        issuer: bulIssuer,
        sourceReference: effectiveSourceRef,
        sourceUrl: bulSourceUrl.trim() || null,
        regionCode: effectiveRegionCode,
        hazardType: bulHazard,
        officialSeverity: bulSeverity,
        affectedPortIds: bulPortIds,
        title: bulTitle,
        summary: effectiveSummary,
        issuedAt: new Date().toISOString(),
        effectiveFrom: fromIso!,
        expiresAt: toIso!,
      })
      setBulletinCreateOpen(false)
      setFeedback(
        created.status === 'UNMAPPED_REGION_REQUIRES_OPS_MAPPING'
          ? `Đã lưu bản tin "${created.title}" ở trạng thái Chưa gán cảng (chưa phát cảnh báo tới chuyến nào).`
          : `Đã ghi nhận bản tin chính thức "${created.title}" (${created.impactedCruiseAlertCount} cảnh báo chuyến được cập nhật).`,
      )
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError) {
        const codeFieldMap: Readonly<Record<string, BulletinFieldKey>> = {
          EXTERNAL_EVENT_ID_REQUIRED: 'externalEventId',
          ISSUER_REQUIRED: 'issuer',
          HAZARD_TYPE_REQUIRED: 'hazardType',
          OFFICIAL_SEVERITY_REQUIRED: 'officialSeverity',
          TITLE_REQUIRED: 'title',
          EFFECTIVE_FROM_REQUIRED: 'effectiveFrom',
          EXPIRES_AT_REQUIRED: 'expiresAt',
          INVALID_BULLETIN_WINDOW: 'expiresAt',
        }
        const matchedKey =
          (err.code && codeFieldMap[err.code])
          || (err.field && Object.prototype.hasOwnProperty.call(BULLETIN_FIELD_INPUT_IDS, err.field)
            ? (err.field as BulletinFieldKey)
            : undefined)
        if (matchedKey) {
          const serverErrors: Partial<Record<BulletinFieldKey, string>> = { [matchedKey]: err.message }
          setBulFieldErrors(serverErrors)
          focusFirstBulError(serverErrors)
        }
        setModalError(err.message)
      } else {
        setModalError('Không thể tạo bản tin thời tiết chính thức.')
      }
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
                  setBulSourceRef('')
                  setBulSourceUrl('')
                  setBulRegionCode('VN-MARITIME')
                  setBulTitle('')
                  setBulSummary('')
                  setBulPortIds([])
                  setBulFromLocal('')
                  setBulToLocal('')
                  setBulFieldErrors({})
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
      {sweepError && (
        <Notice tone="error" title="Chưa thể chạy quét thời tiết">
          {sweepError}
        </Notice>
      )}
      {runSummary?.coverageNote && <Notice tone="info" title="Ghi chú phạm vi quét gần nhất">{sanitizeWeatherTextVi(runSummary.coverageNote)}</Notice>}

      <Tabs<WeatherTab>
        id="ops-weather"
        label="Nhóm giám sát thời tiết"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'alerts', label: `Cảnh báo theo chuyến${alertsPage ? ` (${alertsPage.total})` : ''}` },
          { key: 'bulletins', label: `Bản tin chính thức${bulletinsLoaded ? ` (${bulletins.length})` : ''}` },
        ]}
      />

      {tab === 'alerts' && (
        <Panel title={`Hộp thư cảnh báo thời tiết (${alertsPage?.total ?? 0})`}>
          <div className={styles.actionRow} style={{ marginBottom: 12, alignItems: 'flex-end' }}>
            <Field htmlFor="wx-alert-status" label="Trạng thái xử lý">
              <select
                id="wx-alert-status"
                value={alertStatusFilter}
                onChange={e => {
                  setAlertStatusFilter(e.target.value)
                  setAlertsPageIdx(0)
                }}
              >
                <option value="">Tất cả trạng thái</option>
                <option value="OPEN">Chưa xử lý</option>
                <option value="REVIEW_REQUIRED">Cần rà soát lại</option>
                <option value="ACKNOWLEDGED">Đã xác nhận / rà soát</option>
                <option value="RESOLVED">Đã đóng</option>
                <option value="RETRACTED">Đã thu hồi</option>
                <option value="SUPERSEDED">Đã thay thế</option>
                <option value="EXPIRED">Đã hết hiệu lực</option>
              </select>
            </Field>
            <Field htmlFor="wx-alert-prio" label="Mức ưu tiên">
              <select
                id="wx-alert-prio"
                value={alertPriorityFilter}
                onChange={e => {
                  setAlertPriorityFilter(e.target.value)
                  setAlertsPageIdx(0)
                }}
              >
                <option value="">Tất cả mức</option>
                <option value="CRITICAL">Khẩn cấp</option>
                <option value="HIGH">Cao</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="LOW">Thấp</option>
                <option value="INFO">Thông tin dữ liệu</option>
              </select>
            </Field>
            {(alertStatusFilter || alertPriorityFilter) && (
              <Button
                type="button"
                tone="text"
                autoWidth
                onClick={() => {
                  setAlertStatusFilter('')
                  setAlertPriorityFilter('')
                  setAlertsPageIdx(0)
                }}
              >
                Đặt lại
              </Button>
            )}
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
            <>
              <DataTable
                label="Danh sách cảnh báo thời tiết vận hành"
                headers={['Chuyến', 'Loại nguy cơ & lý do', 'Ưu tiên', 'Khung ảnh hưởng', 'Trạng thái', 'Thao tác']}
                compact
                stickyLastColumn
              >
                {alertsPage.items.map(al => {
                  const actionable = isWeatherAlertActionable(al.alertStatus)
                  const srcMeta = sourceClassificationLabel(al.sourceClassification)
                  const overflowItems: OverflowMenuItem[] = [
                    {
                      id: 'detail',
                      label: 'Xem chi tiết cảnh báo',
                      onSelect: () => { setDetailAlertTab('info'); setDetailAlert(al) },
                    },
                  ]
                  if (al.alertStatus === 'OPEN' || al.alertStatus === 'REVIEW_REQUIRED') {
                    overflowItems.push({
                      id: 'ack',
                      label: 'Xác nhận đã xem',
                      onSelect: () => { setAckTarget(al); setAckNote(''); setModalError(null) },
                    })
                  }
                  if (actionable) {
                    overflowItems.push({
                      id: 'open-cruise',
                      label: 'Mở hồ sơ chuyến',
                      onSelect: () => navigate(`/ops/cruises/${al.cruiseId}`),
                    })
                  }
                  overflowItems.push({
                    id: 'reschedule',
                    label: 'Mô phỏng dời lịch',
                    onSelect: () => { setRescheduleTarget(al); setRescheduleDepLocal(''); setRescheduleReason(''); setRescheduleResult(null); setModalError(null) },
                  })
                  overflowItems.push({
                    id: 'history',
                    label: 'Lịch sử cảnh báo',
                    onSelect: () => { handleOpenHistory(al) },
                  })
                  const cleanReason = sanitizeWeatherTextVi(al.reason)
                  return (
                  <tr key={al.id}>
                    <td style={{ minWidth: 110, maxWidth: 148 }}>
                      <Button
                        type="button"
                        tone="text"
                        size="compact"
                        autoWidth
                        style={{ padding: 0, minHeight: 'auto', justifyContent: 'flex-start' }}
                        onClick={() => navigate(`/ops/cruises/${al.cruiseId}`)}
                      >
                        <strong>{al.cruiseCode}</strong>
                      </Button>
                      <div
                        className={styles.metaText}
                        title={al.cruiseTitle}
                        style={{
                          marginTop: 2,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {al.cruiseTitle}
                      </div>
                    </td>
                    <td style={{ minWidth: 195, maxWidth: 270 }}>
                      <div className={styles.actionRow} style={{ gap: 6, marginBottom: 4 }}>
                        <strong>{formatWeatherHazardTypeVi(al.hazardType)}</strong>
                        <Badge label={srcMeta.label} tone={srcMeta.tone} />
                        {al.alertRevision > 1 && (
                          <Badge label={`v${al.alertRevision}`} tone="neutral" />
                        )}
                      </div>
                      <div
                        className={styles.metaText}
                        title={cleanReason}
                        style={{
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {cleanReason}
                      </div>
                      {al.reviewDecision && <div className={styles.metaText}>Quyết định: {reviewDecisionLabel(al.reviewDecision)}</div>}
                    </td>
                    <td className={styles.nowrap} style={{ minWidth: 78 }}>
                      <Badge label={formatWeatherPriorityVi(al.reviewPriority)} tone={priorityTone(al.reviewPriority)} />
                    </td>
                    <td className={styles.nowrap} style={{ fontSize: '0.78rem', lineHeight: 1.45 }}>
                      <div><strong>{formatVnDateTime(al.affectedStartsAt)}</strong></div>
                      <div className={styles.metaText}>→ {formatVnDateTime(al.affectedEndsAt)}</div>
                    </td>
                    <td className={styles.nowrap}><Badge label={formatWeatherAlertStatusVi(al.alertStatus)} tone={alertStatusTone(al.alertStatus)} /></td>
                    <td className={styles.nowrap}>
                      <div className={styles.actionRow} style={{ flexWrap: 'nowrap', gap: 6 }}>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { setDetailAlertTab('info'); setDetailAlert(al) }}>
                          Chi tiết
                        </Button>
                        {actionable && (
                          <Button type="button" tone="primary" size="compact" autoWidth onClick={() => { setReviewTarget(al); setReviewDecision('MONITOR'); setReviewRationale(''); setModalError(null) }}>
                            Ghi quyết định
                          </Button>
                        )}
                        <ActionOverflowMenu items={overflowItems} label={`Thao tác cảnh báo ${al.cruiseCode}`} />
                      </div>
                    </td>
                  </tr>
                  )
                })}
              </DataTable>
              {alertsPage.total > ALERTS_PAGE_SIZE && (
                <HrPagination
                  page={alertsPageIdx + 1}
                  pageSize={ALERTS_PAGE_SIZE}
                  totalItems={alertsPage.total}
                  itemLabel="cảnh báo thời tiết"
                  ariaLabel="Phân trang cảnh báo thời tiết"
                  onPageChange={next1Based => setAlertsPageIdx(Math.max(0, next1Based - 1))}
                />
              )}
            </>
          )}
        </Panel>
      )}

      {tab === 'bulletins' && (
        <Panel title={`Bản tin khí tượng chính thức (${bulletins.length})`}>
          <div className={styles.actionRow} style={{ marginBottom: 12, alignItems: 'flex-end' }}>
            <Field htmlFor="wx-bul-status" label="Trạng thái bản tin">
              <select
                id="wx-bul-status"
                value={bulletinStatusFilter}
                onChange={e => setBulletinStatusFilter(e.target.value)}
              >
                <option value="">Tất cả trạng thái</option>
                <option value="ACTIVE">Đang hiệu lực</option>
                <option value="UNMAPPED_REGION_REQUIRES_OPS_MAPPING">Chưa gán cảng</option>
                <option value="SUPERSEDED">Đã có bản mới hơn</option>
                <option value="RETRACTED">Đã thu hồi</option>
              </select>
            </Field>
            {bulletinStatusFilter && (
              <Button type="button" tone="text" autoWidth onClick={() => setBulletinStatusFilter('')}>
                Đặt lại
              </Button>
            )}
          </div>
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
            <Empty title={bulletinStatusFilter ? 'Không có bản tin nào khớp trạng thái đã chọn' : 'Chưa có bản tin chính thức nào được lưu'} />
          ) : (
            <DataTable label="Bản tin khí tượng chính thức" headers={['Tiêu đề & cơ quan', 'Mức độ & nguy cơ', 'Hiệu lực', 'Chuyến ảnh hưởng', 'Trạng thái', 'Thao tác']} numericColumns={[3]} compact stickyLastColumn>
              {bulletins.map(b => {
                const sev = severityBadgeMeta(b.officialSeverity)
                const regionLabel = formatWeatherRegionVi(b.regionCode)
                const canRetract = b.status === 'ACTIVE' || b.status === 'UNMAPPED_REGION_REQUIRES_OPS_MAPPING'
                return (
                <tr key={b.id}>
                  <td>
                    <strong>{b.title}</strong>
                    <div className={styles.metaText}>
                      {b.issuer} · Phiên bản {b.bulletinVersion}
                      {regionLabel ? ` · ${regionLabel}` : ''}
                    </div>
                  </td>
                  <td>
                    <div className={styles.actionRow} style={{ gap: 6 }}>
                      <Badge label={sev.label} tone={sev.tone} />
                      <span className={styles.metaText}>{formatWeatherHazardTypeVi(b.hazardType)}</span>
                    </div>
                  </td>
                  <td>
                    <div className={styles.nowrap}>Từ: {formatVnDateTime(b.effectiveFrom)}</div>
                    <div className={styles.nowrap}>Đến: {formatVnDateTime(b.expiresAt)}</div>
                  </td>
                  <td className={styles.numericCell}>{b.impactedCruiseAlertCount}</td>
                  <td className={styles.nowrap}>
                    <Badge label={bulletinStatusLabel(b.status)} tone={bulletinStatusTone(b.status)} />
                  </td>
                  <td className={styles.nowrap}>
                    <div className={styles.actionRow}>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setDetailBulletin(b)}>
                        Xem chi tiết
                      </Button>
                      {canRetract && (
                        <Button type="button" tone="danger" size="compact" autoWidth onClick={() => { setRetractTarget(b); setRetractReason(''); setModalError(null) }}>
                          Thu hồi
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
                )
              })}
            </DataTable>
          )}
        </Panel>
      )}

      {detailBulletin && (() => {
        const sev = severityBadgeMeta(detailBulletin.officialSeverity)
        const regionLabel = formatWeatherRegionVi(detailBulletin.regionCode)
        const portNames = detailBulletin.affectedPortIds
          .map(pid => {
            const p = ports.find(item => item.id === pid)
            return p ? `${p.name} (${p.code})` : null
          })
          .filter((v): v is string => Boolean(v))
        const canRetract = detailBulletin.status === 'ACTIVE' || detailBulletin.status === 'UNMAPPED_REGION_REQUIRES_OPS_MAPPING'
        return (
          <Modal
            title="Chi tiết bản tin khí tượng chính thức"
            description={`${detailBulletin.issuer} · Phiên bản ${detailBulletin.bulletinVersion}`}
            wide
            protectChanges={false}
            onClose={() => setDetailBulletin(null)}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth onClick={() => setDetailBulletin(null)}>Đóng</Button>
                {canRetract && (
                  <Button
                    type="button"
                    tone="danger"
                    autoWidth
                    onClick={() => {
                      const target = detailBulletin
                      setDetailBulletin(null)
                      setRetractTarget(target)
                      setRetractReason('')
                      setModalError(null)
                    }}
                  >
                    Thu hồi bản tin
                  </Button>
                )}
              </div>
            }
          >
            <div className={styles.stack} style={{ gap: 12 }}>
              <div className={styles.actionRow} style={{ gap: 8 }}>
                <Badge label={sev.label} tone={sev.tone} />
                <Badge label={formatWeatherHazardTypeVi(detailBulletin.hazardType)} tone="neutral" />
                <Badge label={bulletinStatusLabel(detailBulletin.status)} tone={bulletinStatusTone(detailBulletin.status)} />
              </div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--fg, #0b2a4a)' }}>{detailBulletin.title}</h3>
              <div className={styles.kpiGrid}>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Thời gian hiệu lực</span>
                  <span className={styles.metaText} style={{ color: 'var(--fg, #0b2a4a)', fontWeight: 600 }}>
                    {formatVnDateTime(detailBulletin.effectiveFrom)} → {formatVnDateTime(detailBulletin.expiresAt)}
                  </span>
                </div>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Khu vực & ảnh hưởng</span>
                  <span className={styles.metaText} style={{ color: 'var(--fg, #0b2a4a)', fontWeight: 600 }}>
                    {regionLabel ?? 'Chưa chỉ định vùng'} · {detailBulletin.impactedCruiseAlertCount} cảnh báo chuyến
                  </span>
                </div>
              </div>
              <div className={styles.readinessCard}>
                <strong>Nội dung chi tiết</strong>
                <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>
                  {sanitizeWeatherTextVi(detailBulletin.summary) || 'Không có mô tả chi tiết bổ sung.'}
                </p>
              </div>
              {portNames.length > 0 && (
                <div className={styles.readinessCard}>
                  <strong>Cảng chịu ảnh hưởng ({portNames.length})</strong>
                  <div className={styles.metaText} style={{ marginTop: 4 }}>{portNames.join(' · ')}</div>
                </div>
              )}
              {(detailBulletin.sourceReference || detailBulletin.sourceUrl) && (
                <div className={styles.readinessCard}>
                  <strong>Nguồn dẫn chiếu</strong>
                  {detailBulletin.sourceReference && (
                    <div className={styles.metaText} style={{ marginTop: 4 }}>
                      {sanitizeWeatherTextVi(detailBulletin.sourceReference)}
                    </div>
                  )}
                  {detailBulletin.sourceUrl && (
                    <div style={{ marginTop: 4 }}>
                      <a href={detailBulletin.sourceUrl} target="_blank" rel="noreferrer">
                        Mở đường dẫn bản tin gốc
                      </a>
                    </div>
                  )}
                </div>
              )}
              {detailBulletin.status === 'RETRACTED' && (detailBulletin.retractionReason || detailBulletin.retractedAt) && (
                <Notice tone="warning" title="Bản tin đã được thu hồi">
                  {detailBulletin.retractedAt ? `Thời điểm thu hồi: ${formatVnDateTime(detailBulletin.retractedAt)}. ` : ''}
                  Lý do: {detailBulletin.retractionReason ?? 'Theo cập nhật mới nhất'}.
                </Notice>
              )}
            </div>
          </Modal>
        )
      })()}

      {detailAlert && (() => {
        const srcMeta = sourceClassificationLabel(detailAlert.sourceClassification)
        const actionable = isWeatherAlertActionable(detailAlert.alertStatus)
        const canAcknowledge = detailAlert.alertStatus === 'OPEN' || detailAlert.alertStatus === 'REVIEW_REQUIRED'
        return (
          <Modal
            title={`Chi tiết cảnh báo thời tiết — ${detailAlert.cruiseCode}`}
            description={detailAlert.cruiseTitle}
            wide
            protectChanges={false}
            onClose={() => { setDetailAlert(null); setDetailAlertTab('info') }}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss onClick={() => { setDetailAlert(null); setDetailAlertTab('info') }}>
                  Đóng
                </Button>
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  onClick={() => {
                    const target = detailAlert
                    setDetailAlert(null)
                    setDetailAlertTab('info')
                    navigate(`/ops/cruises/${target.cruiseId}`)
                  }}
                >
                  Mở hồ sơ chuyến
                </Button>
                {canAcknowledge && (
                  <Button
                    type="button"
                    tone="secondary"
                    autoWidth
                    onClick={() => {
                      const target = detailAlert
                      setDetailAlert(null)
                      setDetailAlertTab('info')
                      setAckTarget(target)
                      setAckNote('')
                      setModalError(null)
                    }}
                  >
                    Xác nhận đã xem
                  </Button>
                )}
                {actionable && (
                  <Button
                    type="button"
                    tone="primary"
                    autoWidth
                    onClick={() => {
                      const target = detailAlert
                      setDetailAlert(null)
                      setDetailAlertTab('info')
                      setReviewTarget(target)
                      setReviewDecision('MONITOR')
                      setReviewRationale('')
                      setModalError(null)
                    }}
                  >
                    Ghi quyết định rà soát
                  </Button>
                )}
              </div>
            }
          >
            <div className={styles.stack} style={{ gap: 12 }}>
              <Tabs<'info' | 'history'>
                id="wx-detail-alert-tabs"
                label="Chế độ xem chi tiết cảnh báo"
                value={detailAlertTab}
                onChange={nextTab => {
                  setDetailAlertTab(nextTab)
                  if (nextTab === 'history') {
                    setHistoryReloadTick(t => t + 1)
                  }
                }}
                items={[
                  { key: 'info', label: 'Thông tin cảnh báo' },
                  { key: 'history', label: 'Lịch sử cảnh báo' },
                ]}
              />

              {detailAlertTab === 'info' ? (
                <>
                  <div className={styles.actionRow} style={{ gap: 8 }}>
                    <Badge label={formatWeatherPriorityVi(detailAlert.reviewPriority)} tone={priorityTone(detailAlert.reviewPriority)} />
                    <Badge label={formatWeatherAlertStatusVi(detailAlert.alertStatus)} tone={alertStatusTone(detailAlert.alertStatus)} />
                    <Badge label={srcMeta.label} tone={srcMeta.tone} />
                    {detailAlert.alertRevision > 1 && <Badge label={`Phiên bản v${detailAlert.alertRevision}`} tone="neutral" />}
                  </div>
                  <div className={styles.kpiGrid}>
                    <div className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>Loại nguy cơ</span>
                      <span className={styles.metaText} style={{ color: 'var(--fg, #0b2a4a)', fontWeight: 600 }}>
                        {formatWeatherHazardTypeVi(detailAlert.hazardType)}
                      </span>
                    </div>
                    <div className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>Khung thời gian ảnh hưởng</span>
                      <span className={styles.metaText} style={{ color: 'var(--fg, #0b2a4a)', fontWeight: 600 }}>
                        {formatVnDateTime(detailAlert.affectedStartsAt)} → {formatVnDateTime(detailAlert.affectedEndsAt)}
                      </span>
                    </div>
                  </div>
                  <div className={styles.readinessCard}>
                    <strong>Diễn giải & nguyên nhân cảnh báo</strong>
                    <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>
                      {sanitizeWeatherTextVi(detailAlert.reason) || 'Không có ghi chú bổ sung.'}
                    </p>
                  </div>
                  {detailAlert.acknowledgementNote && (
                    <div className={styles.readinessCard}>
                      <strong>Ghi chú tiếp nhận</strong>
                      <div className={styles.metaText} style={{ marginTop: 4 }}>
                        {detailAlert.acknowledgedAt ? `${formatVnDateTime(detailAlert.acknowledgedAt)} · ` : ''}
                        {detailAlert.acknowledgementNote}
                      </div>
                    </div>
                  )}
                  {detailAlert.reviewDecision && (
                    <div className={styles.readinessCard}>
                      <strong>Quyết định rà soát hiện tại</strong>
                      <div className={styles.metaText} style={{ marginTop: 4 }}>
                        <strong>{reviewDecisionLabel(detailAlert.reviewDecision)}</strong>
                        {detailAlert.reviewedAt ? ` (${formatVnDateTime(detailAlert.reviewedAt)})` : ''}
                        {detailAlert.reviewRationale ? ` — ${detailAlert.reviewRationale}` : ''}
                      </div>
                    </div>
                  )}
                </>
              ) : historyLoading ? (
                <Loading label="Đang tải lịch sử cảnh báo…" />
              ) : historyError ? (
                <Notice tone="error" title="Không thể tải lịch sử cảnh báo">
                  <div>{historyError}</div>
                  <div style={{ marginTop: 8 }}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setHistoryReloadTick(t => t + 1)}>
                      Thử lại
                    </Button>
                  </div>
                </Notice>
              ) : historyItems.length === 0 ? (
                <Empty title="Chưa có lịch sử cập nhật cho cảnh báo này" />
              ) : (
                <DataTable label="Lịch sử cảnh báo thời tiết" headers={['Thời điểm', 'Phiên bản', 'Sự kiện', 'Trạng thái', 'Ghi chú']} compact>
                  {historyItems.map(it => (
                    <tr key={it.id}>
                      <td className={styles.nowrap}>{formatVnDateTime(it.recordedAt)}</td>
                      <td>v{it.alertRevision}</td>
                      <td><strong>{historyEventLabel(it.eventType)}</strong></td>
                      <td>{formatWeatherAlertStatusVi(it.alertStatus)}</td>
                      <td>{it.note ? sanitizeWeatherTextVi(it.note) : '—'}</td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </div>
          </Modal>
        )
      })()}

      {ackTarget && (
        <Modal
          title={`Xác nhận tiếp nhận cảnh báo — ${ackTarget.cruiseCode}`}
          onClose={() => { if (!busy) setAckTarget(null) }}
          busy={busy}
          dirty={Boolean(ackNote.trim())}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setAckTarget(null)}>Hủy</Button>
              <Button type="submit" form="cc-wx-ack-form" tone="primary" autoWidth busy={busy}>Xác nhận</Button>
            </div>
          }
        >
          <form id="cc-wx-ack-form" className={styles.formStack} onSubmit={handleAcknowledge} noValidate>
            {modalError && <Notice tone="error" title="Không thể xác nhận">{modalError}</Notice>}
            <Field htmlFor="wx-ack-note" label="Ghi chú tiếp nhận (tùy chọn)" hint={`${ackNote.length} / 1.000 ký tự`}>
              <textarea id="wx-ack-note" rows={3} maxLength={1000} value={ackNote} onChange={e => setAckNote(e.target.value)} disabled={busy} />
            </Field>
          </form>
        </Modal>
      )}

      {reviewTarget && (
        <Modal
          title={`Ghi nhận quyết định rà soát — ${reviewTarget.cruiseCode}`}
          onClose={() => { if (!busy) setReviewTarget(null) }}
          busy={busy}
          dirty={Boolean(reviewRationale.trim() || reviewDecision !== 'MONITOR')}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setReviewTarget(null)}>Hủy</Button>
              <Button type="submit" form="cc-wx-review-form" tone="primary" autoWidth busy={busy}>Lưu quyết định</Button>
            </div>
          }
        >
          <form id="cc-wx-review-form" className={styles.formStack} onSubmit={handleReview} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu quyết định">{modalError}</Notice>}
            <Field htmlFor="wx-rev-decision" label="Quyết định rà soát *">
              <select id="wx-rev-decision" value={reviewDecision} onChange={e => setReviewDecision(e.target.value)} disabled={busy}>
                <option value="MONITOR">Tiếp tục theo dõi sát</option>
                <option value="PROCEED_WITH_MITIGATION">Vận hành kèm biện pháp giảm nhẹ</option>
                <option value="ADJUST_ITINERARY">Đề xuất điều chỉnh hải trình</option>
                <option value="RESCHEDULE_CONSIDERED">Xem xét dời lịch khởi hành</option>
                <option value="CANCEL_CONSIDERED">Xem xét hủy chuyến</option>
              </select>
            </Field>
            <Field htmlFor="wx-rev-rationale" label="Căn cứ quyết định *" hint={`${reviewRationale.length} / 1.000 ký tự`}>
              <textarea id="wx-rev-rationale" rows={4} maxLength={1000} value={reviewRationale} onChange={e => setReviewRationale(e.target.value)} disabled={busy} />
            </Field>
          </form>
        </Modal>
      )}

      {historyTarget && (
        <Modal
          title={`Lịch sử cảnh báo — ${historyTarget.cruiseCode}`}
          wide
          protectChanges={false}
          onClose={closeHistoryModal}
          footer={<Button type="button" tone="secondary" autoWidth onClick={closeHistoryModal}>Đóng</Button>}
        >
          {historyLoading ? (
            <Loading label="Đang tải lịch sử cảnh báo…" />
          ) : historyError ? (
            <Notice tone="error" title="Không thể tải lịch sử cảnh báo">
              <div>{historyError}</div>
              <div style={{ marginTop: 8 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setHistoryReloadTick(t => t + 1)}>
                  Thử lại
                </Button>
              </div>
            </Notice>
          ) : historyItems.length === 0 ? (
            <Empty title="Chưa có lịch sử cập nhật cho cảnh báo này" />
          ) : (
            <DataTable label="Lịch sử cảnh báo thời tiết" headers={['Thời điểm', 'Phiên bản', 'Sự kiện', 'Trạng thái', 'Ghi chú']} compact>
              {historyItems.map(it => (
                <tr key={it.id}>
                  <td className={styles.nowrap}>{formatVnDateTime(it.recordedAt)}</td>
                  <td>v{it.alertRevision}</td>
                  <td><strong>{historyEventLabel(it.eventType)}</strong></td>
                  <td>{formatWeatherAlertStatusVi(it.alertStatus)}</td>
                  <td>{it.note ? sanitizeWeatherTextVi(it.note) : '—'}</td>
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
          dirty={Boolean(rescheduleDepLocal.trim() || rescheduleReason.trim())}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setRescheduleTarget(null)}>Đóng</Button>
              <Button type="submit" form="cc-wx-reschedule-form" tone="primary" autoWidth busy={busy}>Chạy mô phỏng</Button>
            </div>
          }
        >
          <form id="cc-wx-reschedule-form" className={styles.formStack} onSubmit={handlePreviewReschedule} noValidate>
            {modalError && <Notice tone="error" title="Không thể mô phỏng dời lịch">{modalError}</Notice>}
            <Field htmlFor="wx-resch-dep" label="Thời điểm khởi hành đề xuất mới (Giờ VN) *">
              <CleanCoreDateTimeInput id="wx-resch-dep" emitSentinels value={rescheduleDepLocal} onChangeLocal={setRescheduleDepLocal} disabled={busy} />
            </Field>
            <Field htmlFor="wx-resch-reason" label="Lý do xem xét dời lịch" hint={`${rescheduleReason.length} / 500 ký tự`}>
              <input id="wx-resch-reason" type="text" maxLength={500} value={rescheduleReason} onChange={e => setRescheduleReason(e.target.value)} disabled={busy} />
            </Field>
            {rescheduleResult && (
              <Notice tone={rescheduleResult.conflicts.length > 0 ? 'warning' : 'info'} title={`Kết quả mô phỏng: ${rescheduleResult.cruiseCode}`}>
                <div>Khung mới dự kiến: <strong>{formatVnDateTime(rescheduleResult.proposedDepartureAt)} → {formatVnDateTime(rescheduleResult.proposedReturnAt)}</strong></div>
                <div>Phạm vi dự báo ngày đề xuất: <strong>{forecastCoverageLabel(rescheduleResult.proposedDateForecastCoverage)}</strong></div>
                <div>
                  Đơn đang hiệu lực: <strong>{rescheduleResult.activeBookingCount}</strong> (đã thanh toán: <strong>{rescheduleResult.paidBookingCount}</strong>, ảnh hưởng <strong>{rescheduleResult.affectedPassengerCount}</strong> khách
                  {rescheduleResult.activeEntitlementCount > 0 ? `, ${rescheduleResult.activeEntitlementCount} quyền lợi dịch vụ` : ''})
                </div>
                {rescheduleResult.staleWeatherReviewCount > 0 && (
                  <div>Bản rà soát thời tiết cũ sẽ cần đánh giá lại: <strong>{rescheduleResult.staleWeatherReviewCount}</strong></div>
                )}
                {rescheduleResult.conflicts.length > 0 && (
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {rescheduleResult.conflicts.map((c, idx) => <li key={idx}>{sanitizeWeatherTextVi(c)}</li>)}
                  </ul>
                )}
                {rescheduleResult.advisories.length > 0 && (
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {rescheduleResult.advisories.map((a, idx) => <li key={idx}>{sanitizeWeatherTextVi(a)}</li>)}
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
          dirty={Boolean(
            bulExtId.trim()
            || bulSourceRef.trim()
            || bulSourceUrl.trim()
            || bulTitle.trim()
            || bulSummary.trim()
            || bulFromLocal.trim()
            || bulToLocal.trim()
            || bulPortIds.length > 0,
          )}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setBulletinCreateOpen(false)}>Hủy</Button>
              <Button type="submit" form="cc-wx-bul-form" tone="primary" autoWidth busy={busy}>Lưu bản tin</Button>
            </div>
          }
        >
          <form id="cc-wx-bul-form" className={styles.formStack} onSubmit={handleCreateBulletin} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo bản tin">{modalError}</Notice>}
            <div className={styles.formGrid}>
              <Field htmlFor="bul-ext" label="Mã bản tin / sự kiện *" error={bulFieldErrors.externalEventId}>
                <input
                  id="bul-ext"
                  type="text"
                  maxLength={120}
                  placeholder="VD: NCHMF-2026-STORM-05"
                  value={bulExtId}
                  onChange={e => { setBulExtId(e.target.value); clearBulFieldError('externalEventId') }}
                  disabled={busy}
                />
              </Field>
              <Field htmlFor="bul-issuer" label="Cơ quan ban hành *" error={bulFieldErrors.issuer}>
                <input
                  id="bul-issuer"
                  type="text"
                  maxLength={200}
                  value={bulIssuer}
                  onChange={e => { setBulIssuer(e.target.value); clearBulFieldError('issuer') }}
                  disabled={busy}
                />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="bul-hazard" label="Loại hình thời tiết *" error={bulFieldErrors.hazardType}>
                <select
                  id="bul-hazard"
                  value={bulHazard}
                  onChange={e => { setBulHazard(e.target.value); clearBulFieldError('hazardType') }}
                  disabled={busy}
                >
                  <option value="STORM">Bão / Áp thấp nhiệt đới</option>
                  <option value="STRONG_WIND">Gió giật mạnh</option>
                  <option value="HIGH_WAVE">Sóng lớn / Biển động</option>
                  <option value="THUNDERSTORM">Dông lốc</option>
                  <option value="FOG">Sương mù / Tầm nhìn hạn chế</option>
                  <option value="HEAVY_RAIN">Mưa lớn</option>
                  <option value="PORT_CLOSURE">Lệnh cấm biển / đóng cảng</option>
                </select>
              </Field>
              <Field htmlFor="bul-sev" label="Mức cảnh báo chính thức *" error={bulFieldErrors.officialSeverity}>
                <select
                  id="bul-sev"
                  value={bulSeverity}
                  onChange={e => { setBulSeverity(e.target.value); clearBulFieldError('officialSeverity') }}
                  disabled={busy}
                >
                  <option value="ADVISORY">Tin theo dõi</option>
                  <option value="WATCH">Cảnh giác</option>
                  <option value="WARNING">Cảnh báo</option>
                  <option value="EMERGENCY">Khẩn cấp</option>
                </select>
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="bul-region" label="Mã vùng biển / khu vực (tùy chọn)" hint="Bỏ trống sẽ mặc định VN_COASTAL (tối đa 64 ký tự).">
                <input
                  id="bul-region"
                  type="text"
                  list="wx-region-presets"
                  maxLength={64}
                  placeholder="VD: VINH-BAC-BO"
                  value={bulRegionCode}
                  onChange={e => setBulRegionCode(e.target.value)}
                  disabled={busy}
                />
                <datalist id="wx-region-presets">
                  <option value="VINH-BAC-BO">Vịnh Bắc Bộ (Hạ Long / Hải Phòng)</option>
                  <option value="BAC-TRUNG-BO">Bắc Trung Bộ</option>
                  <option value="TRUNG-TRUNG-BO">Trung Trung Bộ (Đà Nẵng / Huế)</option>
                  <option value="NAM-TRUNG-BO">Nam Trung Bộ (Nha Trang / Cam Ranh)</option>
                  <option value="BIEN-NAM-BO">Biển Nam Bộ (Côn Đảo / Vũng Tàu)</option>
                  <option value="VINH-THAI-LAN">Vịnh Thái Lan (Phú Quốc)</option>
                  <option value="BIEN-DONG">Toàn vùng Biển Đông</option>
                </datalist>
              </Field>
              <Field htmlFor="bul-source-ref" label="Số hiệu / nguồn dẫn chiếu (tùy chọn)" hint="Để trống sẽ tự điền từ đường dẫn bản tin hoặc mã sự kiện.">
                <input id="bul-source-ref" type="text" maxLength={500} placeholder="VD: Công văn KTTV số 12/NCHMF" value={bulSourceRef} onChange={e => setBulSourceRef(e.target.value)} disabled={busy} />
              </Field>
            </div>
            <Field htmlFor="bul-source-url" label="Đường dẫn bản tin gốc (tùy chọn)" error={bulFieldErrors.sourceUrl}>
              <input
                id="bul-source-url"
                type="url"
                maxLength={500}
                placeholder="https://nchmf.gov.vn/..."
                value={bulSourceUrl}
                onChange={e => { setBulSourceUrl(e.target.value); clearBulFieldError('sourceUrl') }}
                disabled={busy}
              />
            </Field>
            <Field htmlFor="bul-title" label="Tiêu đề bản tin *" hint={`${bulTitle.length} / 300 ký tự`} error={bulFieldErrors.title}>
              <input
                id="bul-title"
                type="text"
                maxLength={300}
                value={bulTitle}
                onChange={e => { setBulTitle(e.target.value); clearBulFieldError('title') }}
                disabled={busy}
              />
            </Field>
            <Field htmlFor="bul-summary" label="Nội dung tóm tắt (tùy chọn)" hint={`Để trống sẽ dùng tiêu đề bản tin (${bulSummary.length} / 2.000 ký tự).`}>
              <textarea id="bul-summary" rows={3} maxLength={2000} value={bulSummary} onChange={e => setBulSummary(e.target.value)} disabled={busy} />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="bul-from" label="Hiệu lực từ (Giờ VN) *" error={bulFieldErrors.effectiveFrom}>
                <CleanCoreDateTimeInput
                  id="bul-from"
                  emitSentinels
                  value={bulFromLocal}
                  onChangeLocal={next => {
                    setBulFromLocal(next)
                    clearBulFieldError('effectiveFrom')
                    const fromIso = isIncompleteOrInvalidDateSentinel(next) ? null : toIctOffsetTimestamp(next)
                    const toIso = isIncompleteOrInvalidDateSentinel(bulToLocal) ? null : toIctOffsetTimestamp(bulToLocal)
                    if (fromIso && toIso && Date.parse(toIso) <= Date.parse(fromIso)) {
                      setBulFieldErrors(prev => ({
                        ...prev,
                        expiresAt: 'Thời điểm hết hiệu lực phải sau thời điểm bắt đầu hiệu lực.',
                      }))
                    } else {
                      clearBulFieldError('expiresAt')
                    }
                  }}
                  disabled={busy}
                />
              </Field>
              <Field htmlFor="bul-to" label="Hết hiệu lực (Giờ VN) *" error={bulFieldErrors.expiresAt}>
                <CleanCoreDateTimeInput
                  id="bul-to"
                  emitSentinels
                  value={bulToLocal}
                  onChangeLocal={next => {
                    setBulToLocal(next)
                    const fromIso = isIncompleteOrInvalidDateSentinel(bulFromLocal) ? null : toIctOffsetTimestamp(bulFromLocal)
                    const toIso = isIncompleteOrInvalidDateSentinel(next) ? null : toIctOffsetTimestamp(next)
                    if (fromIso && toIso && Date.parse(toIso) <= Date.parse(fromIso)) {
                      setBulFieldErrors(prev => ({
                        ...prev,
                        expiresAt: 'Thời điểm hết hiệu lực phải sau thời điểm bắt đầu hiệu lực.',
                      }))
                    } else {
                      clearBulFieldError('expiresAt')
                    }
                  }}
                  disabled={busy}
                />
              </Field>
            </div>
            <div className={styles.stack} style={{ gap: 6 }}>
              <strong>Chọn cảng chịu ảnh hưởng (để phát cảnh báo đúng tuyến)</strong>
              {portsError && (
                <Notice tone="warning" title="Chưa tải được danh sách cảng">
                  <div>{portsError}</div>
                  <div style={{ marginTop: 8 }}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setPortsReloadTick(t => t + 1)}>
                      Tải lại danh sách cảng
                    </Button>
                  </div>
                </Notice>
              )}
              {bulPortIds.length === 0 && (
                <Notice tone="info" title="Chưa chọn cảng chịu ảnh hưởng">
                  Nếu lưu khi chưa chọn cảng nào, bản tin sẽ nằm ở trạng thái <strong>Chưa gán cảng</strong> và hệ thống sẽ không tự động phát cảnh báo tới bất kỳ chuyến nào.
                </Notice>
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {activePorts.map(p => {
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
          dirty={Boolean(retractReason.trim())}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setRetractTarget(null)}>Hủy</Button>
              <Button type="submit" form="cc-wx-retract-form" tone="danger" autoWidth busy={busy}>Xác nhận thu hồi</Button>
            </div>
          }
        >
          <form id="cc-wx-retract-form" className={styles.formStack} onSubmit={handleRetractBulletin} noValidate>
            {modalError && <Notice tone="error" title="Không thể thu hồi">{modalError}</Notice>}
            <Field htmlFor="bul-retract-reason" label="Lý do thu hồi bản tin" hint={`${retractReason.length} / 500 ký tự`}>
              <input id="bul-retract-reason" type="text" maxLength={500} value={retractReason} onChange={e => setRetractReason(e.target.value)} disabled={busy} />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
