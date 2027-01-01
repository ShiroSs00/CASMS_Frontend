import { useRef, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  Field,
  Modal,
  Notice,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { formatOfflineReviewReasonLabel, formatSyncOriginKindLabel } from '@/shared/lib/clean-core-labels'
import {
  CRUISE_STATUS_LABELS,
  READINESS_GROUP_LABELS,
  REVIEW_DECISION_LABELS,
  SALE_CONTROL_LABELS,
  SALE_STATE_LABELS,
  formatFeasibilityIssueVi,
  formatVnDateTime,
  transitionCruiseLifecycle,
  type CruiseCostView,
  type CruiseDetail,
  type CruiseReadiness,
  type CruiseRegulationView,
  type CruiseReviewEventView,
  type DepartureReadinessView,
} from './planning-api'
import {
  closeCruiseSync,
  completeCruiseVoyage,
  confirmCruiseZeroSyncSources,
  markSyncSourceDiagnostic,
  reopenCruiseSync,
  resolveCruiseOfflineReview,
  startCruiseVoyage,
  type CruiseOfflineReviewItem,
  type CruiseSyncStatusView,
  type OfflineReviewResolutionAction,
  type ShipInspectionView,
  type SyncSourceSummaryView,
} from './trip-operations-api'
import {
  cruiseStatusTone,
  deriveStudioReadinessPresentation,
  formatCruiseCostDescriptionVi,
} from './planning-integrity'
import styles from './PlanningWorkspace.module.css'

const SYNC_STATUS_LABELS: Readonly<Record<string, string>> = {
  NOT_STARTED: 'Chưa bắt đầu thu thập',
  AWAITING_SYNC: 'Đang chờ đồng bộ từ thiết bị',
  COLLECTING: 'Đang thu thập dữ liệu',
  REVIEW_REQUIRED: 'Có bản ghi cần rà soát',
  READY_TO_CLOSE: 'Sẵn sàng chốt đồng bộ',
  CLOSED: 'Đã chốt đồng bộ chuyến',
}

function formatWeatherPolicyNoteVi(note: string | null | undefined): string | null {
  if (!note) return null
  const trimmed = note.trim()
  if (!trimmed) return null
  switch (trimmed.toUpperCase()) {
    case 'ADVISORY_ONLY_NO_UNAPPROVED_HARD_WEATHER_GATE':
      return 'Thông tin thời tiết chỉ mang tính khuyến nghị vận hành — không tự động chặn khởi hành khi chưa có quyết định phê duyệt.'
    default:
      if (/^[A-Z0-9_]+$/.test(trimmed)) {
        return 'Thông tin thời tiết phục vụ rà soát vận hành theo quy trình phê duyệt.'
      }
      return trimmed
  }
}

function formatSyncClosureBlockerVi(raw: string): string {
  const trimmed = raw.trim()
  const [prefix, detail] = trimmed.split(':')
  switch (prefix) {
    case 'CRUISE_NOT_COMPLETED':
      return 'Chuyến chưa hoàn thành vận hành.'
    case 'ZERO_SOURCES_NOT_CONFIRMED':
      return 'Chưa xác nhận không có nguồn thiết bị ngoại tuyến cho chuyến.'
    case 'UNRECONCILED_EXPECTED_SOURCES':
    case 'MISSING_SOURCES':
      return detail ? `Còn ${detail} nguồn thiết bị ngoại tuyến chưa hoàn tất đồng bộ.` : 'Vẫn còn nguồn ngoại tuyến chưa hoàn tất đồng bộ.'
    case 'OPEN_OFFLINE_REVIEWS':
      return detail ? `Còn ${detail} bản ghi ngoại tuyến đang chờ rà soát xử lý.` : 'Còn bản ghi ngoại tuyến chờ rà soát xử lý.'
    case 'ALREADY_CLOSED':
      return 'Đồng bộ dữ liệu chuyến đã được chốt trước đó.'
    case 'MISSING_SYNC_STATE':
      return 'Chưa có trạng thái thu thập đồng bộ cho chuyến.'
    default:
      return 'Vẫn còn điều kiện đồng bộ cần hoàn tất trước khi chốt.'
  }
}

function formatInspectionDueStatusBadge(dueStatus: string | null | undefined): { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' } {
  switch ((dueStatus ?? '').toUpperCase()) {
    case 'READY': return { label: 'Hạn kiểm tra: Đã đạt trước khởi hành', tone: 'success' }
    case 'FAILED': return { label: 'Hạn kiểm tra: Chưa đạt', tone: 'error' }
    case 'OVERDUE': return { label: 'Hạn kiểm tra: Quá hạn', tone: 'error' }
    case 'IN_PROGRESS': return { label: 'Hạn kiểm tra: Đang kiểm tra', tone: 'warning' }
    case 'DUE': return { label: 'Hạn kiểm tra: Đến hạn trước khởi hành', tone: 'warning' }
    case 'NOT_DUE': return { label: 'Hạn kiểm tra: Chưa đến hạn', tone: 'neutral' }
    default: return { label: 'Hạn kiểm tra: Chưa xác định', tone: 'neutral' }
  }
}

function formatOfflineEventTypeVi(eventType: string): string {
  switch (eventType.toUpperCase()) {
    case 'CHECK_IN': return 'Thủ tục đầu chuyến'
    case 'SERVICE_USAGE': return 'Sử dụng dịch vụ trên tàu'
    case 'ACTIVITY_ATTENDANCE': return 'Điểm danh hoạt động'
    default: return 'Sự kiện ngoại tuyến'
  }
}

function formatSyncSourceStatusVi(status: string): { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' | 'info' } {
  switch (status.toUpperCase()) {
    case 'RECONCILED':
    case 'COMPLETED': return { label: 'Đã đối chiếu', tone: 'success' }
    case 'MISSING_DIAGNOSTIC':
    case 'DIAGNOSTIC_FLAGGED':
    case 'FAILED': return { label: 'Đã đánh dấu sự cố', tone: 'error' }
    case 'UPLOADING': return { label: 'Đang tải lên', tone: 'info' }
    case 'EXPECTED':
    case 'PENDING': return { label: 'Chờ đồng bộ', tone: 'warning' }
    default: return { label: 'Đang theo dõi', tone: 'neutral' }
  }
}

function isRawAsciiEnglishSystemNote(note: string): boolean {
  return /^[A-Za-z0-9\s,;.:()/_'"-]+$/.test(note) && /[A-Za-z]{3,}/.test(note)
}

export type StudioSectionKey =
  | 'overview'
  | 'ship-time'
  | 'itinerary'
  | 'resources'
  | 'program'
  | 'packages'
  | 'pricing-economics'
  | 'review'

export type StudioSyncPendingState = {
  cruiseId: string
  actorKey: string
  kind: 'write-unverified' | 'timeout-unknown'
  message: string
}

type SaleActionKind = 'sale/open' | 'sale/suspend' | 'sale/close'

function formatSaleActionFeedback(action: SaleActionKind, updated: CruiseDetail): string {
  if (action === 'sale/open') {
    if (updated.saleState === 'NOT_YET_OPEN') {
      return 'Đã bật mở bán. Chuyến chưa đến giờ nhận đặt chỗ.'
    }
    if (updated.saleState === 'OPEN' && !updated.transactionReady) {
      return 'Đang trong thời gian bán. Chuyến chưa sẵn sàng nhận giao dịch.'
    }
    if (updated.saleState === 'OPEN' && updated.transactionReady) {
      return 'Đã bật mở bán và chuyến sẵn sàng nhận đặt chỗ.'
    }
    if (updated.saleState === 'CLOSED') {
      return 'Đã bật điều khiển mở bán, nhưng cửa sổ bán đã kết thúc.'
    }
    return `Đã cập nhật điều khiển bán (${SALE_STATE_LABELS[updated.saleState]}).`
  }
  if (action === 'sale/suspend') {
    return 'Đã tạm dừng bán chuyến du thuyền. Kế hoạch chuyến không bị thay đổi.'
  }
  return 'Đã đóng bán chuyến du thuyền. Chuyến ngừng nhận đặt chỗ mới.'
}

export function StudioReviewTab({
  cruise,
  costs = [],
  readiness,
  readinessError,
  departureReadiness,
  departureReadinessError,
  shipInspection,
  shipInspectionError,
  syncStatus,
  syncStatusError,
  offlineReviews = [],
  offlineReviewsError,
  regulations = [],
  regulationsError,
  reviewHistory,
  reviewHistoryError,
  actorMode,
  actorUserId = null,
  syncPending = null,
  retryingSync = false,
  onMarkSyncPending,
  onRetrySync,
  onReload,
  onNavigateSection,
  onMutated,
  visitedSections,
}: {
  cruise: CruiseDetail
  costs?: readonly CruiseCostView[]
  readiness: CruiseReadiness | null
  readinessError?: string | null
  departureReadiness?: DepartureReadinessView | null
  departureReadinessError?: string | null
  shipInspection?: ShipInspectionView | null
  shipInspectionError?: string | null
  syncStatus?: CruiseSyncStatusView | null
  syncStatusError?: string | null
  offlineReviews?: readonly CruiseOfflineReviewItem[]
  offlineReviewsError?: string | null
  regulations?: readonly CruiseRegulationView[]
  regulationsError?: string | null
  reviewHistory: readonly CruiseReviewEventView[]
  reviewHistoryError?: string | null
  actorMode: 'cm' | 'asm' | 'ops'
  actorUserId?: string | null
  syncPending?: StudioSyncPendingState | null
  retryingSync?: boolean
  onMarkSyncPending?: (kind: 'write-unverified' | 'timeout-unknown', message: string) => void
  onRetrySync?: () => Promise<void>
  onReload?: () => void
  onNavigateSection: (section: StudioSectionKey) => void
  onMutated: (feedback: string) => Promise<void>
  visitedSections?: readonly StudioSectionKey[]
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [openAlertPanel, setOpenAlertPanel] = useState<'inspection' | 'weather' | 'blockers' | 'attention' | null>(null)
  const [submitModalRev, setSubmitModalRev] = useState<number | null>(null)
  const [submitNote, setSubmitNote] = useState('')
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [approveModalRev, setApproveModalRev] = useState<number | null>(null)
  const [rejectModalRev, setRejectModalRev] = useState<number | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [rejectError, setRejectError] = useState<string | null>(null)
  const [saleModal, setSaleModal] = useState<{ action: SaleActionKind; rev: number } | null>(null)
  const [voyageModal, setVoyageModal] = useState<{ action: 'start' | 'complete'; rev: number } | null>(null)
  const [voyageNote, setVoyageNote] = useState('')
  const [voyageError, setVoyageError] = useState<string | null>(null)
  const [syncModal, setSyncModal] = useState<'confirm-zero' | 'close' | 'reopen' | null>(null)
  const [syncModalText, setSyncModalText] = useState('')
  const [syncModalError, setSyncModalError] = useState<string | null>(null)
  const [cancelModalRev, setCancelModalRev] = useState<number | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [diagTarget, setDiagTarget] = useState<SyncSourceSummaryView | null>(null)
  const [diagNote, setDiagNote] = useState('')
  const [diagError, setDiagError] = useState<string | null>(null)
  const [reviewResolveTarget, setReviewResolveTarget] = useState<CruiseOfflineReviewItem | null>(null)
  const [reviewResolveAction, setReviewResolveAction] = useState<OfflineReviewResolutionAction>('APPROVE_REPROCESS')
  const [reviewResolveNote, setReviewResolveNote] = useState('')
  const [reviewResolveError, setReviewResolveError] = useState<string | null>(null)

  const actionLockRef = useRef(false)
  const isSyncLocked = Boolean(syncPending)

  const canSubmit = actorMode === 'cm' && cruise.status === 'DRAFT'
  const canReviewOps = actorMode === 'ops' && cruise.status === 'PENDING_APPROVAL'
  const canControlSale = actorMode === 'ops' && cruise.status === 'APPROVED'
  const canStartVoyage = actorMode === 'ops' && cruise.status === 'APPROVED'
  const canCompleteVoyage = actorMode === 'ops' && cruise.status === 'IN_PROGRESS'
  const canCancelCruise =
    (actorMode === 'cm' && cruise.status === 'DRAFT')
    || (actorMode === 'ops' && (cruise.status === 'DRAFT' || cruise.status === 'PENDING_APPROVAL' || cruise.status === 'APPROVED' || cruise.status === 'IN_PROGRESS'))
  const isDepartureReadyEffective = Boolean(departureReadiness?.departureReady)

  async function handleCancelSubmit(e: FormEvent) {
    e.preventDefault()
    if (actionLockRef.current || busy || isSyncLocked) return
    const trimmed = cancelReason.trim()
    if (!trimmed) {
      setCancelError('Vui lòng nhập lý do hủy chuyến du thuyền.')
      return
    }
    if (trimmed.length > 1000) {
      setCancelError('Lý do hủy chuyến không vượt quá 1.000 ký tự.')
      return
    }
    actionLockRef.current = true
    setBusy(true)
    setCancelError(null)
    try {
      await transitionCruiseLifecycle({
        cruiseId: cruise.id,
        action: 'cancel',
        revision: cruise.revision,
        reason: trimmed,
      })
      setCancelModalRev(null)
      setCancelReason('')
      await onMutated('Đã hủy chuyến du thuyền và đóng nhận đặt chỗ.')
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setCancelError(
          err.message
            || 'Không thể hủy chuyến do đã có đơn đặt chỗ/giữ chỗ đang hoạt động hoặc phiên bản hồ sơ vừa thay đổi. Vui lòng kiểm tra lại.',
        )
      } else {
        setCancelError(err instanceof CleanCoreApiError ? err.message : 'Không thể hủy chuyến du thuyền.')
      }
    } finally {
      actionLockRef.current = false
      setBusy(false)
    }
  }

  async function handleMarkSourceDiagnostic(e: FormEvent) {
    e.preventDefault()
    if (!diagTarget || actionLockRef.current || busy || isSyncLocked) return
    const trimmed = diagNote.trim()
    if (!trimmed) {
      setDiagError('Vui lòng nhập ghi chú mô tả sự cố nguồn thiết bị.')
      return
    }
    if (trimmed.length > 500) {
      setDiagError('Ghi chú mô tả sự cố không được vượt quá 500 ký tự.')
      return
    }
    actionLockRef.current = true
    setBusy(true)
    setDiagError(null)
    try {
      await markSyncSourceDiagnostic({ cruiseId: cruise.id, sourceId: diagTarget.sourceId, note: trimmed })
      setDiagTarget(null)
      setDiagNote('')
      await onMutated('Đã ghi nhận đánh dấu sự cố cho nguồn thiết bị ngoại tuyến.')
    } catch (err) {
      setDiagError(err instanceof CleanCoreApiError ? err.message : 'Không thể đánh dấu sự cố nguồn.')
    } finally {
      actionLockRef.current = false
      setBusy(false)
    }
  }

  async function handleResolveOfflineReviewItem(e: FormEvent) {
    e.preventDefault()
    if (!reviewResolveTarget || actionLockRef.current || busy || isSyncLocked) return
    const trimmed = reviewResolveNote.trim()
    if (!trimmed) {
      setReviewResolveError('Vui lòng nhập ghi chú lý do xử lý bản ghi ngoại tuyến.')
      return
    }
    if (trimmed.length > 500) {
      setReviewResolveError('Ghi chú lý do xử lý không được vượt quá 500 ký tự.')
      return
    }
    actionLockRef.current = true
    setBusy(true)
    setReviewResolveError(null)
    try {
      const effectiveAction: OfflineReviewResolutionAction = reviewResolveTarget.legacyV34 ? 'REJECT_CLOSE' : reviewResolveAction
      await resolveCruiseOfflineReview({
        cruiseId: cruise.id,
        reviewId: reviewResolveTarget.reviewId,
        action: effectiveAction,
        note: trimmed,
      })
      setReviewResolveTarget(null)
      setReviewResolveNote('')
      await onMutated(
        effectiveAction === 'APPROVE_REPROCESS'
          ? 'Đã chấp nhận và xử lý lại bản ghi ngoại tuyến.'
          : 'Đã từ chối và đóng bản ghi ngoại tuyến.',
      )
    } catch (err) {
      setReviewResolveError(err instanceof CleanCoreApiError ? err.message : 'Không thể xử lý bản ghi ngoại tuyến.')
    } finally {
      actionLockRef.current = false
      setBusy(false)
    }
  }

  async function handleVoyageLifecycleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!voyageModal || actionLockRef.current || busy || isSyncLocked) return
    const trimmedNote = voyageNote.trim()
    if (trimmedNote.length > 400) {
      setVoyageError('Ghi chú vận hành không được vượt quá 400 ký tự.')
      return
    }
    actionLockRef.current = true
    setBusy(true)
    setVoyageError(null)
    setError(null)
    try {
      if (voyageModal.action === 'start') {
        await startCruiseVoyage({ cruiseId: cruise.id, revision: cruise.revision, note: trimmedNote })
      } else {
        await completeCruiseVoyage({ cruiseId: cruise.id, revision: cruise.revision, note: trimmedNote })
      }
      const successMsg =
        voyageModal.action === 'start'
          ? 'Đã chuyển chuyến du thuyền sang trạng thái Đang vận hành.'
          : 'Đã xác nhận hoàn thành vận hành chuyến du thuyền.'
      setVoyageModal(null)
      setVoyageNote('')
      try {
        await onMutated(successMsg)
      } catch {
        onMarkSyncPending?.('write-unverified', `${successMsg} Chưa tải lại được dữ liệu mới nhất — vui lòng bấm "Thử lại đồng bộ".`)
      }
    } catch (err) {
      setVoyageModal(null)
      if (err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')) {
        onMarkSyncPending?.('timeout-unknown', 'Chưa xác nhận được kết quả chuyển trạng thái vận hành do mất kết nối. Vui lòng bấm "Thử lại đồng bộ" để đối chiếu.')
      } else if (err instanceof CleanCoreApiError && (err.status === 409 || err.status === 422)) {
        setError(err.message)
        onReload?.()
      } else {
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể chuyển trạng thái vận hành chuyến.')
      }
    } finally {
      actionLockRef.current = false
      setBusy(false)
    }
  }

  async function handleSyncClosureSubmit(e: FormEvent) {
    e.preventDefault()
    if (!syncModal || actionLockRef.current || busy || isSyncLocked) return
    const trimmed = syncModalText.trim()
    if ((syncModal === 'confirm-zero' || syncModal === 'reopen') && !trimmed) {
      setSyncModalError(
        syncModal === 'confirm-zero'
          ? 'Vui lòng nhập ghi chú xác nhận không có nguồn ngoại tuyến.'
          : 'Vui lòng nhập lý do mở lại đồng bộ chuyến.',
      )
      return
    }
    if (trimmed.length > 500) {
      setSyncModalError('Nội dung ghi chú không được vượt quá 500 ký tự.')
      return
    }
    actionLockRef.current = true
    setBusy(true)
    setSyncModalError(null)
    try {
      let msg = ''
      if (syncModal === 'confirm-zero') {
        await confirmCruiseZeroSyncSources({ cruiseId: cruise.id, note: trimmed })
        msg = 'Đã xác nhận chuyến không phát sinh nguồn thiết bị ngoại tuyến.'
      } else if (syncModal === 'close') {
        await closeCruiseSync({ cruiseId: cruise.id, note: trimmed || null })
        msg = 'Đã chốt đồng bộ dữ liệu ngoại tuyến của chuyến.'
      } else {
        await reopenCruiseSync({ cruiseId: cruise.id, reason: trimmed })
        msg = 'Đã mở lại phiên đồng bộ dữ liệu chuyến.'
      }
      setSyncModal(null)
      setSyncModalText('')
      await onMutated(msg)
    } catch (err) {
      setSyncModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật trạng thái đồng bộ chuyến.')
    } finally {
      actionLockRef.current = false
      setBusy(false)
    }
  }

  const submitterUnknown = canReviewOps && !cruise.submittedBy
  const isSelfApprover = canReviewOps && Boolean(actorUserId && cruise.submittedBy && actorUserId === cruise.submittedBy)
  const approveBlockedReason = submitterUnknown
    ? 'Chưa xác minh được người gửi duyệt. Vui lòng tải lại hồ sơ trước khi phê duyệt.'
    : isSelfApprover
      ? 'Người gửi duyệt không thể tự phê duyệt cùng một hồ sơ.'
      : null

  async function executeTransition(
    action: 'submit' | 'approve' | SaleActionKind,
    fallbackSuccess: string,
  ) {
    if (actionLockRef.current || busy || isSyncLocked) return
    actionLockRef.current = true
    setBusy(true)
    setError(null)
    try {
      const updated = await transitionCruiseLifecycle({
        cruiseId: cruise.id,
        action,
        revision: cruise.revision,
      })
      const msg =
        action === 'sale/open' || action === 'sale/suspend' || action === 'sale/close'
          ? formatSaleActionFeedback(action, updated)
          : fallbackSuccess
      setApproveModalRev(null)
      setSaleModal(null)
      try {
        await onMutated(msg)
      } catch {
        const pendingMsg = `${msg} Tuy nhiên chưa tải lại được dữ liệu mới nhất — vui lòng bấm "Thử lại đồng bộ" (chỉ đọc lại, không gửi lại lệnh).`
        onMarkSyncPending?.('write-unverified', pendingMsg)
      }
    } catch (err) {
      setApproveModalRev(null)
      setSaleModal(null)
      if (err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')) {
        const timeoutMsg = 'Chưa xác nhận được kết quả từ máy chủ do mất kết nối. Không khẳng định giao dịch đã ghi — vui lòng bấm "Thử lại đồng bộ" để đối chiếu trước khi thao tác tiếp.'
        onMarkSyncPending?.('timeout-unknown', timeoutMsg)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setError('Hồ sơ chuyến đã thay đổi phiên bản. Hệ thống đang tải lại phiên bản mới nhất — vui lòng rà soát trước khi thực hiện lại.')
        onReload?.()
      } else if (err instanceof CleanCoreApiError && err.status === 422) {
        setError(`${err.message} Hệ thống đang tải lại điều kiện sẵn sàng để bạn kiểm tra.`)
        onReload?.()
      } else if (err instanceof CleanCoreApiError && err.status === 403) {
        setError(err.message || 'Bạn không có quyền thực hiện thao tác này trên hồ sơ chuyến.')
      } else {
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể thực hiện thao tác trạng thái chuyến.')
      }
    } finally {
      actionLockRef.current = false
      setBusy(false)
    }
  }

  async function handleSubmitPlan(e: FormEvent) {
    e.preventDefault()
    if (actionLockRef.current || busy || isSyncLocked) return
    if (submitModalRev !== cruise.revision || cruise.status !== 'DRAFT') {
      setSubmitError('Hồ sơ đã thay đổi phiên bản hoặc trạng thái. Vui lòng đóng hộp thoại và rà soát lại.')
      return
    }
    const trimmed = submitNote.trim()
    if (trimmed.length > 1000) {
      setSubmitError('Ghi chú gửi Quản lý vận hành không được vượt quá 1.000 ký tự.')
      return
    }
    actionLockRef.current = true
    setBusy(true)
    setSubmitError(null)
    setError(null)
    try {
      await transitionCruiseLifecycle({
        cruiseId: cruise.id,
        action: 'submit',
        revision: cruise.revision,
        reason: trimmed || undefined,
      })
      setSubmitModalRev(null)
      setSubmitNote('')
      try {
        await onMutated('Đã gửi hồ sơ kế hoạch chuyến du thuyền sang Quản lý vận hành phê duyệt.')
      } catch {
        onMarkSyncPending?.('write-unverified', 'Đã gửi hồ sơ kế hoạch phê duyệt, nhưng chưa tải lại được dữ liệu mới nhất — vui lòng bấm "Thử lại đồng bộ" (chỉ đọc lại, không gửi lại lệnh).')
      }
    } catch (err) {
      if (err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')) {
        setSubmitModalRev(null)
        onMarkSyncPending?.('timeout-unknown', 'Chưa xác nhận được kết quả gửi phê duyệt do mất kết nối. Vui lòng bấm "Thử lại đồng bộ" để đối chiếu trước khi gửi lại.')
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setSubmitError('Hồ sơ đã thay đổi phiên bản. Vui lòng đóng hộp thoại và rà soát lại.')
        onReload?.()
      } else if (err instanceof CleanCoreApiError && err.status === 422) {
        setSubmitError(`${err.message} Hệ thống đang tải lại điều kiện sẵn sàng để bạn kiểm tra.`)
        onReload?.()
      } else {
        setSubmitError(err instanceof CleanCoreApiError ? err.message : 'Không thể gửi phê duyệt kế hoạch.')
      }
    } finally {
      actionLockRef.current = false
      setBusy(false)
    }
  }

  async function handleRejectSubmit(e: FormEvent) {
    e.preventDefault()
    if (actionLockRef.current || busy || isSyncLocked) return
    if (rejectModalRev !== cruise.revision || cruise.status !== 'PENDING_APPROVAL') {
      setRejectError('Hồ sơ đã thay đổi phiên bản hoặc trạng thái. Vui lòng đóng hộp thoại và rà soát lại.')
      return
    }
    const trimmed = rejectReason.trim()
    if (!trimmed) {
      setRejectError('Vui lòng nhập lý do trả về bản nháp (không chỉ gồm khoảng trắng).')
      return
    }
    if (trimmed.length > 1000) {
      setRejectError('Lý do trả về không được vượt quá 1.000 ký tự.')
      return
    }
    actionLockRef.current = true
    setBusy(true)
    setRejectError(null)
    setError(null)
    try {
      await transitionCruiseLifecycle({
        cruiseId: cruise.id,
        action: 'reject',
        revision: cruise.revision,
        reason: trimmed,
      })
      setRejectModalRev(null)
      setRejectReason('')
      try {
        await onMutated('Đã trả hồ sơ về trạng thái Bản nháp kèm lý do chỉnh sửa.')
      } catch {
        onMarkSyncPending?.('write-unverified', 'Đã trả hồ sơ về Bản nháp, nhưng chưa tải lại được dữ liệu mới nhất — vui lòng bấm "Thử lại đồng bộ" (chỉ đọc lại, không gửi lại lệnh).')
      }
    } catch (err) {
      if (err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')) {
        setRejectModalRev(null)
        onMarkSyncPending?.('timeout-unknown', 'Chưa xác nhận được kết quả trả hồ sơ do mất kết nối. Vui lòng bấm "Thử lại đồng bộ" để đối chiếu trước khi gửi lại.')
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setRejectError('Hồ sơ đã thay đổi phiên bản. Vui lòng đóng hộp thoại và rà soát lại.')
        onReload?.()
      } else {
        setRejectError(err instanceof CleanCoreApiError ? err.message : 'Không thể trả hồ sơ về bản nháp.')
      }
    } finally {
      actionLockRef.current = false
      setBusy(false)
    }
  }

  const warningCount = readiness ? readiness.checks.reduce((sum, c) => sum + c.warningCount, 0) : 0
  const unknownCount = readiness ? readiness.checks.reduce((sum, c) => sum + c.unknownCount, 0) : 0
  const attentionChecks = readiness
    ? readiness.checks.filter(c => c.status === 'WARNING' || c.status === 'UNKNOWN')
    : []
  const attentionIssues = readiness
    ? readiness.issues.filter(i => i.severity === 'WARNING' || i.severity === 'UNKNOWN')
    : []

  const checkSectionMap: Record<string, StudioSectionKey> = {
    SHIP_AND_ASSIGNMENT: 'ship-time',
    CABIN_AND_PRICING: 'pricing-economics',
    ROUTE_AND_ITINERARY: 'itinerary',
    PORT_AND_SHORE_WINDOW: 'itinerary',
    ACTIVITY_AND_SERVICE: 'program',
    SUPPLIER_CONTRACT_AND_RATE: 'program',
    RENTAL_TEAMS: 'resources',
    PACKAGE_CAPACITY: 'packages',
    COST_COMPLETENESS: 'pricing-economics',
    REGULATIONS: 'overview',
    WEATHER_REFERENCE: 'resources',
    DEPARTURE_INSPECTION: 'overview',
    PAYMENT_READINESS: 'pricing-economics',
  }

  const isReturnedDraft =
    cruise.status === 'DRAFT'
    && (cruise.latestReviewEvent?.decision === 'RETURNED' || cruise.latestReviewEvent?.decision === 'REJECTED')
    && Boolean(cruise.latestReviewEvent?.reason)

  const openSaleLabel = cruise.saleControl === 'SUSPENDED' ? 'Tiếp tục bán' : 'Mở bán chuyến'
  const canOpenSale = canControlSale && cruise.saleControl !== 'OPEN' && cruise.saleControl !== 'CLOSED'
  const readinessPresentation = deriveStudioReadinessPresentation({
    readiness,
    loading: !readiness && !readinessError,
    error: readinessError ?? null,
    cruiseStatus: cruise.status,
  })
  const saleOpenBlockedByReadiness = !readiness || !readiness.approvalReady || readinessPresentation.state === 'inconsistent'

  return (
    <div className={styles.stack}>
      {error && !isSyncLocked && (
        <Notice tone="error" title="Thao tác chưa hoàn tất">
          <div>{error}</div>
          {onReload && (
            <div style={{ marginTop: 8 }}>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReload}>
                Tải lại hồ sơ
              </Button>
            </div>
          )}
        </Notice>
      )}

      {/* Executive Decision / Action Header */}
      {actorMode === 'ops' ? (
        <Panel title="Quyết định phê duyệt & điều khiển mở bán (Quản lý vận hành)">
          <div className={styles.stack}>
            <div className={styles.availabilityBanner}>
              <div className={styles.stack} style={{ gap: 4 }}>
                {isSyncLocked ? (
                  <div className={styles.actionRow}>
                    <Badge label="Đang chờ đồng bộ trạng thái" tone="warning" />
                    <span className={styles.metaText}>
                      Trạng thái hiển thị trước đó tạm ẩn để tránh nhầm lẫn. Vui lòng bấm "Thử lại đồng bộ" để đọc dữ liệu mới nhất từ máy chủ.
                    </span>
                  </div>
                ) : (
                  <div className={styles.actionRow}>
                    <Badge
                      label={CRUISE_STATUS_LABELS[cruise.status]}
                      tone={cruiseStatusTone(cruise.status)}
                    />
                    <Badge label={`Bán: ${SALE_STATE_LABELS[cruise.saleState]}`} tone={cruise.saleState === 'OPEN' ? 'success' : 'neutral'} />
                    <span className={styles.metaText}>
                      Điều khiển: <strong>{SALE_CONTROL_LABELS[cruise.saleControl]}</strong> · Phiên bản #{cruise.revision}
                    </span>
                  </div>
                )}
                <span className={styles.metaText}>
                  Cửa sổ bán: <strong>{formatVnDateTime(cruise.saleOpenAt)} → {formatVnDateTime(cruise.saleCloseAt)}</strong>
                </span>
                <span className={styles.metaText}>
                  {readiness
                    ? `${readinessPresentation.blockerCount} điểm chặn · ${warningCount} lưu ý (không tự chặn duyệt) · ${unknownCount} mục chưa có thông tin`
                    : readinessError
                      ? 'Chưa xác minh được danh sách điều kiện do lỗi tải dữ liệu.'
                      : 'Đang tổng hợp trạng thái sẵn sàng…'}
                </span>
              </div>

              {isSyncLocked ? (
                <div className={styles.actionRow}>
                  {onRetrySync && (
                    <Button
                      type="button"
                      tone="secondary"
                      autoWidth
                      busy={retryingSync}
                      onClick={() => void onRetrySync()}
                    >
                      Thử lại đồng bộ
                    </Button>
                  )}
                </div>
              ) : (
                <>
                  {canReviewOps && (
                    <div className={styles.actionRow}>
                      <Button
                        type="button"
                        tone="secondary"
                        autoWidth
                        disabled={busy || isSyncLocked}
                        onClick={() => { if (!isSyncLocked) { setError(null); setRejectError(null); setRejectModalRev(cruise.revision) } }}
                      >
                        Trả hồ sơ
                      </Button>
                      {canCancelCruise && (
                        <Button
                          type="button"
                          tone="danger"
                          autoWidth
                          busy={busy}
                          disabled={isSyncLocked}
                          onClick={() => {
                            if (!isSyncLocked) {
                              setCancelReason('')
                              setCancelError(null)
                              setCancelModalRev(cruise.revision)
                            }
                          }}
                        >
                          Hủy chuyến
                        </Button>
                      )}
                      <Button
                        type="button"
                        tone="primary"
                        autoWidth
                        busy={busy}
                        disabled={isSyncLocked || !readiness || !readiness.approvalReady || readinessPresentation.state === 'inconsistent' || Boolean(approveBlockedReason)}
                        onClick={() => { if (!isSyncLocked) { setError(null); setApproveModalRev(cruise.revision) } }}
                      >
                        Phê duyệt kế hoạch
                      </Button>
                    </div>
                  )}

                  {canControlSale && (
                    <div className={styles.actionRow}>
                      {canOpenSale && (
                        <Button
                          type="button"
                          tone="primary"
                          autoWidth
                          busy={busy}
                          disabled={isSyncLocked || saleOpenBlockedByReadiness}
                          onClick={() => { if (!isSyncLocked) { setError(null); setSaleModal({ action: 'sale/open', rev: cruise.revision }) } }}
                        >
                          {openSaleLabel}
                        </Button>
                      )}
                      {cruise.saleControl === 'OPEN' && (
                        <Button
                          type="button"
                          tone="secondary"
                          autoWidth
                          busy={busy}
                          disabled={isSyncLocked}
                          onClick={() => { if (!isSyncLocked) { setError(null); setSaleModal({ action: 'sale/suspend', rev: cruise.revision }) } }}
                        >
                          Tạm dừng bán
                        </Button>
                      )}
                      {cruise.saleControl !== 'CLOSED' && (
                        <Button
                          type="button"
                          tone="danger"
                          autoWidth
                          busy={busy}
                          disabled={isSyncLocked}
                          onClick={() => { if (!isSyncLocked) { setError(null); setSaleModal({ action: 'sale/close', rev: cruise.revision }) } }}
                        >
                          Đóng bán
                        </Button>
                      )}
                      {canStartVoyage && (
                        <Button
                          type="button"
                          tone="secondary"
                          autoWidth
                          busy={busy}
                          disabled={isSyncLocked || !isDepartureReadyEffective || Boolean(departureReadinessError)}
                          onClick={() => {
                            if (!isSyncLocked) {
                              setError(null)
                              setVoyageNote('')
                              setVoyageError(null)
                              setVoyageModal({ action: 'start', rev: cruise.revision })
                            }
                          }}
                        >
                          Bắt đầu khởi hành
                        </Button>
                      )}
                      {canCancelCruise && (
                        <Button
                          type="button"
                          tone="danger"
                          autoWidth
                          busy={busy}
                          disabled={isSyncLocked}
                          onClick={() => {
                            if (!isSyncLocked) {
                              setCancelReason('')
                              setCancelError(null)
                              setCancelModalRev(cruise.revision)
                            }
                          }}
                        >
                          Hủy chuyến
                        </Button>
                      )}
                    </div>
                  )}

                  {canCompleteVoyage && !canControlSale && (
                    <div className={styles.actionRow}>
                      <Button
                        type="button"
                        tone="primary"
                        autoWidth
                        busy={busy}
                        disabled={isSyncLocked}
                        onClick={() => {
                          if (!isSyncLocked) {
                            setError(null)
                            setVoyageNote('')
                            setVoyageError(null)
                            setVoyageModal({ action: 'complete', rev: cruise.revision })
                          }
                        }}
                      >
                        Hoàn thành chuyến
                      </Button>
                      {canCancelCruise && (
                        <Button
                          type="button"
                          tone="danger"
                          autoWidth
                          busy={busy}
                          disabled={isSyncLocked}
                          onClick={() => {
                            if (!isSyncLocked) {
                              setCancelReason('')
                              setCancelError(null)
                              setCancelModalRev(cruise.revision)
                            }
                          }}
                        >
                          Hủy chuyến
                        </Button>
                      )}
                    </div>
                  )}

                  {!canReviewOps && !canControlSale && !canCompleteVoyage && canCancelCruise && (
                    <div className={styles.actionRow}>
                      <Button
                        type="button"
                        tone="danger"
                        autoWidth
                        busy={busy}
                        disabled={isSyncLocked}
                        onClick={() => {
                          if (!isSyncLocked) {
                            setCancelReason('')
                            setCancelError(null)
                            setCancelModalRev(cruise.revision)
                          }
                        }}
                      >
                        Hủy chuyến
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>

            {cruise.status === 'CANCELLED' && (
              <Notice tone="warning" title="Chuyến du thuyền đã bị hủy — hồ sơ chỉ để lưu trữ & tra cứu">
                Hồ sơ ở trạng thái <strong>Đã hủy</strong> đã đóng bán và không thể phê duyệt hoặc mở bán lại.
              </Notice>
            )}

            {cruise.status === 'COMPLETED' && (
              <Notice tone="info" title="Chuyến du thuyền đã hoàn thành vận hành">
                Hồ sơ ở trạng thái <strong>Hoàn thành</strong> được giữ ở chế độ chỉ đọc để đối chiếu sau chuyến.
              </Notice>
            )}

            {actorMode === 'ops' && (cruise.status === 'IN_PROGRESS' || cruise.status === 'COMPLETED') && (() => {
              const returnedCosts = costs.filter(c => c.verificationStatus === 'RETURNED')
              const unsubmittedCosts = costs.filter(c => !c.verificationStatus || c.verificationStatus === 'MISSING' || c.actualVnd === null)
              if (returnedCosts.length === 0 && unsubmittedCosts.length === 0) return null
              return (
                <Notice
                  tone={returnedCosts.length > 0 ? 'warning' : 'info'}
                  title={
                    returnedCosts.length > 0
                      ? `Có ${returnedCosts.length} khoản chi phí thực tế bị Tài chính trả lại cần nộp lại`
                      : `Còn ${unsubmittedCosts.length} khoản chi phí thực tế chưa nộp cho Tài chính xác minh`
                  }
                >
                  <div className={styles.cardHeaderRow}>
                    <span>
                      {returnedCosts.length > 0
                        ? `Các khoản bị trả lại (${returnedCosts.map(c => formatCruiseCostDescriptionVi(c.description)).slice(0, 2).join('; ')}) cần cập nhật số liệu/chứng từ và nộp lại để không chặn lập phiếu quyết toán.`
                        : 'Vui lòng cập nhật và nộp đầy đủ chi phí thực tế cho Bộ phận tài chính xác minh trước khi lập phiếu quyết toán sau chuyến.'}
                    </span>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => onNavigateSection('pricing-economics')}
                    >
                      Đi tới nộp chi phí thực tế
                    </Button>
                  </div>
                </Notice>
              )
            })()}

            {approveBlockedReason && (
              <Notice tone="warning" title="Không thể tự phê duyệt hoặc thiếu thông tin người gửi">
                <div className={styles.cardHeaderRow}>
                  <span>{approveBlockedReason}</span>
                  {submitterUnknown && onReload && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReload}>
                      Tải lại hồ sơ
                    </Button>
                  )}
                </div>
              </Notice>
            )}

            {canControlSale && cruise.saleControl === 'OPEN' && cruise.saleState === 'NOT_YET_OPEN' && (
              <Notice tone="info" title="Đã bật mở bán nhưng chưa đến giờ nhận đặt chỗ">
                Chuyến đang ở trạng thái điều khiển <strong>Đang mở bán</strong>, nhưng cửa sổ bán chỉ bắt đầu từ <strong>{formatVnDateTime(cruise.saleOpenAt)}</strong>.
              </Notice>
            )}

            {canControlSale && cruise.saleControl === 'OPEN' && cruise.saleState === 'OPEN' && !cruise.transactionReady && (
              <Notice tone="warning" title="Đang trong thời gian bán nhưng chưa sẵn sàng nhận giao dịch">
                Chuyến đã mở bán theo cấu hình, nhưng điều kiện giao dịch chưa sẵn sàng. Bạn vẫn có thể tạm dừng bán hoặc rà soát nhóm điều kiện thanh toán & phương án đặt chỗ bên dưới.
              </Notice>
            )}

            {canControlSale && cruise.saleControl === 'OPEN' && cruise.saleState === 'CLOSED' && (
              <Notice tone="info" title="Cửa sổ bán đã kết thúc theo lịch">
                Điều khiển bán vẫn ở trạng thái mở nhưng thời hạn đóng bán (<strong>{formatVnDateTime(cruise.saleCloseAt)}</strong>) đã qua. Khác với lệnh đóng bán thủ công.
              </Notice>
            )}

            {canControlSale && (
              <p className={styles.metaText} style={{ margin: 0 }}>
                Phê duyệt kế hoạch tách biệt với điều khiển bán. Quản lý vận hành chủ động mở bán, tạm dừng hoặc đóng bán độc lập theo cửa sổ bán và trạng thái sẵn sàng thực tế.
              </p>
            )}

            {actorMode === 'ops' && visitedSections && cruise.status === 'PENDING_APPROVAL' && (() => {
              const reviewableOrder: readonly { key: StudioSectionKey; label: string }[] = [
                { key: 'overview', label: 'Tổng quan' },
                { key: 'ship-time', label: 'Tàu & thời gian' },
                { key: 'itinerary', label: 'Hải trình' },
                { key: 'resources', label: 'Nguồn lực & thời tiết' },
                { key: 'program', label: 'Chương trình' },
                { key: 'packages', label: 'Gói nghỉ dưỡng' },
                { key: 'pricing-economics', label: 'Giá & dự toán' },
              ]
              const visitedSet = new Set(visitedSections)
              const reviewedCount = reviewableOrder.filter(s => visitedSet.has(s.key)).length
              const unreviewed = reviewableOrder.filter(s => !visitedSet.has(s.key))
              return (
                <div className={styles.readinessCard}>
                  <div className={styles.cardHeaderRow}>
                    <span className={styles.metaText}>
                      <strong>Tiến độ rà soát hồ sơ trong phiên này:</strong> Đã xem <strong>{reviewedCount}/{reviewableOrder.length}</strong> phần
                      {unreviewed.length === 0 ? ' — Đã xem đầy đủ các phần trước khi duyệt.' : '.'}
                    </span>
                    <Badge
                      label={unreviewed.length === 0 ? 'Đã rà soát đủ' : `Còn ${unreviewed.length} phần chưa mở`}
                      tone={unreviewed.length === 0 ? 'success' : 'info'}
                    />
                  </div>
                  {unreviewed.length > 0 && (
                    <div className={styles.actionRow} style={{ marginTop: 4 }}>
                      <span className={styles.metaText}>Mở nhanh:</span>
                      {unreviewed.map(item => (
                        <Button
                          key={item.key}
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => onNavigateSection(item.key)}
                        >
                          {item.label}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })()}
          </div>
        </Panel>
      ) : cruise.status === 'CANCELLED' ? (
        <Panel title="Trạng thái hồ sơ chuyến">
          <Notice tone="warning" title="Chuyến du thuyền đã bị hủy — hồ sơ chỉ để lưu trữ & tra cứu">
            Hồ sơ ở trạng thái <strong>Đã hủy</strong> (Phiên bản #{cruise.revision}) đã đóng bán và không thể gửi duyệt, phê duyệt hoặc khởi hành.
          </Notice>
        </Panel>
      ) : cruise.status === 'COMPLETED' ? (
        <Panel title="Trạng thái hồ sơ chuyến">
          <Notice tone="info" title="Chuyến du thuyền đã hoàn thành vận hành">
            Hồ sơ ở trạng thái <strong>Hoàn thành</strong> (Phiên bản #{cruise.revision}) được giữ ở chế độ chỉ đọc để đối chiếu sau chuyến.
          </Notice>
        </Panel>
      ) : (
        <Panel title="Chuẩn bị & gửi phê duyệt kế hoạch">
          <div className={styles.stack}>
            {isReturnedDraft && (
              <Notice tone="warning" title="Hồ sơ đã được trả về — cần điều chỉnh trước khi gửi lại">
                <p style={{ margin: '4px 0 0' }}><strong>Lý do trả về:</strong> {cruise.latestReviewEvent?.reason}</p>
              </Notice>
            )}
            <div className={styles.availabilityBanner}>
              <div className={styles.stack} style={{ gap: 4 }}>
                <strong>
                  {readiness
                    ? (readinessPresentation.state === 'inconsistent'
                        ? 'Dữ liệu rà soát chưa nhất quán — vui lòng tải lại trước khi gửi duyệt'
                        : readinessPresentation.state === 'ready' || readinessPresentation.state === 'ready-with-warnings'
                          ? 'Hồ sơ đã đạt đủ điều kiện lập kế hoạch để gửi phê duyệt'
                          : readinessPresentation.blockerCount > 0
                            ? `Còn ${readinessPresentation.blockerCount} điểm cần hoàn thiện trước khi gửi duyệt`
                            : 'Hồ sơ chưa đạt điều kiện lập kế hoạch để gửi phê duyệt')
                    : readinessError
                      ? 'Chưa thể xác minh điều kiện gửi duyệt do lỗi tải dữ liệu'
                      : 'Đang kiểm tra điều kiện gửi duyệt…'}
                </strong>
                <span className={styles.metaText}>
                  Trạng thái hiện tại: {CRUISE_STATUS_LABELS[cruise.status]} · Phiên bản #{cruise.revision}
                  {readiness ? ` · ${warningCount} lưu ý tham khảo (không chặn gửi duyệt)` : ''}
                </span>
              </div>
              {canSubmit && !isSyncLocked && (
                <div className={styles.actionRow}>
                  <Button
                    type="button"
                    tone="danger"
                    autoWidth
                    busy={busy}
                    disabled={isSyncLocked}
                    onClick={() => {
                      setCancelReason('')
                      setCancelError(null)
                      setCancelModalRev(cruise.revision)
                    }}
                  >
                    Hủy bản nháp
                  </Button>
                  <Button
                    type="button"
                    tone="primary"
                    autoWidth
                    busy={busy}
                    disabled={isSyncLocked || !readiness || !readiness.planningReady || readinessPresentation.state === 'inconsistent' || readinessPresentation.blockerCount > 0}
                    onClick={() => {
                      if (!isSyncLocked) {
                        setSubmitNote('')
                        setSubmitError(null)
                        setSubmitModalRev(cruise.revision)
                      }
                    }}
                  >
                    Gửi phê duyệt kế hoạch
                  </Button>
                </div>
              )}
            </div>
          </div>
        </Panel>
      )}

      {/* Explicit readiness load error (never masked as 0 blockers) */}
      {!readiness && readinessError && (
        <Notice tone="error" title="Không tải được trạng thái sẵn sàng của hồ sơ">
          <div className={styles.cardHeaderRow}>
            <span>{readinessError} Các thao tác gửi duyệt, phê duyệt và mở bán tạm khóa cho đến khi dữ liệu được xác minh.</span>
            {onReload && (
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReload}>
                Tải lại
              </Button>
            )}
          </div>
        </Notice>
      )}

      {/* All 6 readiness flags strictly separated */}
      {readiness && (
        <Panel title="Tình trạng sẵn sàng triển khai & kiểm tra điều kiện hồ sơ">
          <div className={styles.stack}>
            <div className={styles.kpiGrid3}>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Sẵn sàng lập kế hoạch</span>
                <span className={styles.kpiValue}>
                  <Badge
                    label={
                      cruise.status === 'CANCELLED'
                        ? 'Đã hủy'
                        : cruise.status === 'COMPLETED'
                          ? 'Hoàn thành'
                          : readiness.planningReady
                            ? 'Đạt điều kiện gửi duyệt'
                            : 'Chưa đạt'
                    }
                    tone={
                      cruise.status === 'CANCELLED' || cruise.status === 'COMPLETED'
                        ? 'neutral'
                        : readiness.planningReady
                          ? 'success'
                          : 'warning'
                    }
                  />
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Sẵn sàng phê duyệt</span>
                <span className={styles.kpiValue}>
                  <Badge
                    label={
                      cruise.status === 'CANCELLED'
                        ? 'Đã hủy'
                        : cruise.status === 'COMPLETED'
                          ? 'Hoàn thành'
                          : readiness.approvalReady
                            ? 'Đạt điều kiện duyệt'
                            : 'Chưa đạt'
                    }
                    tone={
                      cruise.status === 'CANCELLED' || cruise.status === 'COMPLETED'
                        ? 'neutral'
                        : readiness.approvalReady
                          ? 'success'
                          : 'warning'
                    }
                  />
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Điều kiện công bố</span>
                <span className={styles.kpiValue}>
                  <Badge label={readiness.publicDisplayEligible ? 'Đủ điều kiện công bố' : 'Chưa công bố'} tone={readiness.publicDisplayEligible ? 'success' : 'neutral'} />
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Trạng thái bán hiệu lực</span>
                <span className={styles.kpiValue}>
                  <Badge label={readiness.sellable ? 'Đang nhận đặt chỗ' : SALE_STATE_LABELS[readiness.saleState]} tone={readiness.sellable ? 'success' : 'neutral'} />
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Sẵn sàng giao dịch</span>
                <span className={styles.kpiValue}>
                  <Badge label={readiness.transactionReady ? 'Sẵn sàng giao dịch' : 'Chưa sẵn sàng giao dịch'} tone={readiness.transactionReady ? 'success' : 'neutral'} />
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Sẵn sàng khởi hành</span>
                <span className={styles.kpiValue}>
                  <Badge
                    label={
                      (departureReadiness?.departureReady ?? readiness.departureReady)
                        ? 'Đã sẵn sàng'
                        : departureReadiness?.inspectionStatus === 'PENDING'
                          ? 'Chờ kiểm tra'
                          : departureReadiness?.blockers.some(b => b.code === 'SHIP_INSPECTION_MISSING')
                            || readiness.blockers.some(b => b.code === 'SHIP_INSPECTION_MISSING')
                            ? 'Chưa có hồ sơ kiểm tra tàu'
                            : 'Chưa sẵn sàng khởi hành'
                    }
                    tone={(departureReadiness?.departureReady ?? readiness.departureReady) ? 'success' : 'warning'}
                  />
                </span>
              </div>
            </div>

            {departureReadinessError && (
              <Notice tone="warning" title="Chưa thể xác minh điều kiện khởi hành">
                <div className={styles.cardHeaderRow}>
                  <span>{departureReadinessError} Thao tác bắt đầu khởi hành tạm khóa cho đến khi đối chiếu xong.</span>
                  {onReload && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReload}>
                      Thử tải lại
                    </Button>
                  )}
                </div>
              </Notice>
            )}

            {(() => {
              const hasInspectionAlert =
                cruise.status !== 'CANCELLED'
                && cruise.status !== 'COMPLETED'
                && Boolean(departureReadiness && !departureReadiness.departureReady)
              const hasWeatherAlert =
                cruise.status !== 'CANCELLED'
                && cruise.status !== 'COMPLETED'
                && Boolean(departureReadiness?.weatherAdvisory)
              const hasBlockersAlert = readinessPresentation.blockers.length > 0
              const hasAttentionAlert = attentionChecks.length > 0 || attentionIssues.length > 0
              const hasAnyToggle = hasInspectionAlert || hasWeatherAlert || hasBlockersAlert || hasAttentionAlert
              if (!hasAnyToggle) return null

              const togglePanel = (key: 'inspection' | 'weather' | 'blockers' | 'attention') => {
                setOpenAlertPanel(prev => (prev === key ? null : key))
              }
              const inspectionToneClass =
                departureReadiness?.inspectionStatus === 'PENDING'
                  ? styles.alertToggleBtnWarning
                  : styles.alertToggleBtnError
              const weatherAdvisory = departureReadiness?.weatherAdvisory
              const weatherIsWarning = Boolean(
                weatherAdvisory && (weatherAdvisory.unreviewedAlertCount > 0 || weatherAdvisory.staleOrMissingData),
              )

              return (
                <div className={styles.stack} style={{ gap: 10 }}>
                  <div className={styles.alertToggleBar} role="region" aria-label="Thông báo & lưu ý điều kiện hồ sơ">
                    {hasBlockersAlert && (
                      <button
                        type="button"
                        className={`${styles.alertToggleBtn} ${styles.alertToggleBtnError} ${openAlertPanel === 'blockers' ? styles.alertToggleBtnActive : ''}`.trim()}
                        aria-expanded={openAlertPanel === 'blockers'}
                        onClick={() => togglePanel('blockers')}
                      >
                        <span>Điểm chặn hồ sơ</span>
                        <span className={styles.alertToggleCount}>{readinessPresentation.blockers.length}</span>
                        <span className={styles.alertToggleChevron} aria-hidden="true">{openAlertPanel === 'blockers' ? '▴' : '▾'}</span>
                      </button>
                    )}
                    {hasInspectionAlert && departureReadiness && (
                      <button
                        type="button"
                        className={`${styles.alertToggleBtn} ${inspectionToneClass} ${openAlertPanel === 'inspection' ? styles.alertToggleBtnActive : ''}`.trim()}
                        aria-expanded={openAlertPanel === 'inspection'}
                        onClick={() => togglePanel('inspection')}
                      >
                        <span>Kiểm tra trước khởi hành</span>
                        <span className={styles.alertToggleCount}>
                          {departureReadiness.blockers.length > 0 ? `${departureReadiness.blockers.length} lưu ý` : 'Chưa hoàn tất'}
                        </span>
                        <span className={styles.alertToggleChevron} aria-hidden="true">{openAlertPanel === 'inspection' ? '▴' : '▾'}</span>
                      </button>
                    )}
                    {hasWeatherAlert && weatherAdvisory && (
                      <button
                        type="button"
                        className={`${styles.alertToggleBtn} ${weatherIsWarning ? styles.alertToggleBtnWarning : styles.alertToggleBtnInfo} ${openAlertPanel === 'weather' ? styles.alertToggleBtnActive : ''}`.trim()}
                        aria-expanded={openAlertPanel === 'weather'}
                        onClick={() => togglePanel('weather')}
                      >
                        <span>Khuyến nghị thời tiết</span>
                        <span className={styles.alertToggleCount}>
                          {weatherAdvisory.activeAlertCount > 0
                            ? `${weatherAdvisory.activeAlertCount} cảnh báo`
                            : weatherAdvisory.staleOrMissingData
                              ? 'Dữ liệu cũ/thiếu'
                              : 'Tham khảo'}
                        </span>
                        <span className={styles.alertToggleChevron} aria-hidden="true">{openAlertPanel === 'weather' ? '▴' : '▾'}</span>
                      </button>
                    )}
                    {hasAttentionAlert && (
                      <button
                        type="button"
                        className={`${styles.alertToggleBtn} ${styles.alertToggleBtnWarning} ${openAlertPanel === 'attention' ? styles.alertToggleBtnActive : ''}`.trim()}
                        aria-expanded={openAlertPanel === 'attention'}
                        onClick={() => togglePanel('attention')}
                      >
                        <span>Lưu ý tham khảo</span>
                        <span className={styles.alertToggleCount}>{Math.max(attentionChecks.length, attentionIssues.length)}</span>
                        <span className={styles.alertToggleChevron} aria-hidden="true">{openAlertPanel === 'attention' ? '▴' : '▾'}</span>
                      </button>
                    )}
                  </div>

                  {openAlertPanel === 'blockers' && hasBlockersAlert && (
                    <Notice tone="error" title={`Còn ${readinessPresentation.blockers.length} điểm chặn cần xử lý`}>
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                        {readinessPresentation.blockers.map((b, idx) => (
                          <li key={`${b.code}-${b.entityId ?? idx}`}>{formatFeasibilityIssueVi(b)}</li>
                        ))}
                      </ul>
                    </Notice>
                  )}

                  {openAlertPanel === 'inspection' && hasInspectionAlert && departureReadiness && (
                    <Notice
                      tone={departureReadiness.inspectionStatus === 'PENDING' ? 'warning' : 'error'}
                      title={
                        departureReadiness.inspectionReady === false
                          ? 'Hồ sơ kiểm tra tàu trước khởi hành chưa hoàn tất'
                          : 'Chưa đủ điều kiện khởi hành'
                      }
                    >
                      {departureReadiness.inspectionReady === false && (
                        <p style={{ margin: '4px 0 0' }}>
                          Tàu chưa hoàn tất kiểm tra trước khởi hành. Điều kiện khởi hành được theo dõi độc lập với phê duyệt kế hoạch.
                        </p>
                      )}
                      {(departureReadiness.confirmedPassengers !== null || departureReadiness.checkedInPassengers !== null || departureReadiness.pendingHoldsCount !== null) && (
                        <p className={styles.metaText} style={{ margin: '4px 0 0' }}>
                          Hành khách xác nhận: <strong>{departureReadiness.confirmedPassengers ?? 0}</strong> · Đã làm thủ tục: <strong>{departureReadiness.checkedInPassengers ?? 0}</strong> · Giữ chỗ đang chờ thanh toán: <strong>{departureReadiness.pendingHoldsCount ?? 0}</strong>
                        </p>
                      )}
                      {departureReadiness.blockers.length > 0 && (
                        <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                          {departureReadiness.blockers.map((b, idx) => (
                            <li key={`${b.code}-${idx}`}>
                              {formatFeasibilityIssueVi({ code: b.code, severity: 'ERROR', message: b.message, entityId: b.entityId })}
                            </li>
                          ))}
                        </ul>
                      )}
                    </Notice>
                  )}

                  {openAlertPanel === 'weather' && hasWeatherAlert && weatherAdvisory && (
                    <Notice
                      tone={weatherIsWarning ? 'warning' : 'info'}
                      title="Khuyến nghị thời tiết trước khởi hành"
                    >
                      <div>
                        Cảnh báo hoạt động: <strong>{weatherAdvisory.activeAlertCount}</strong> · Chưa rà soát: <strong>{weatherAdvisory.unreviewedAlertCount}</strong>
                        {weatherAdvisory.staleOrMissingData ? ' · Dữ liệu thời tiết cũ hoặc chưa đầy đủ' : ''}
                        {weatherAdvisory.lastFetchedAt ? ` · Cập nhật lúc ${formatVnDateTime(weatherAdvisory.lastFetchedAt)}` : ''}
                      </div>
                      {(() => {
                        const formattedNote = formatWeatherPolicyNoteVi(weatherAdvisory.policyNote)
                        return formattedNote ? (
                          <div className={styles.metaText} style={{ marginTop: 4 }}>{formattedNote}</div>
                        ) : null
                      })()}
                    </Notice>
                  )}

                  {openAlertPanel === 'attention' && hasAttentionAlert && (
                    <Notice tone="warning" title="Các mục lưu ý & thông tin chờ bổ sung (không tự chặn phê duyệt)">
                      <div className={styles.stack} style={{ gap: 6, marginTop: 6 }}>
                        {attentionChecks.map(c => (
                          <div key={c.group} className={styles.cardHeaderRow}>
                            <span>
                              <Badge label={c.status === 'WARNING' ? 'Lưu ý' : 'Chưa có thông tin'} tone={c.status === 'WARNING' ? 'warning' : 'neutral'} />{' '}
                              <strong>{READINESS_GROUP_LABELS[c.group] ?? 'Hạng mục kiểm tra khác'}</strong>
                            </span>
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              onClick={() => onNavigateSection(checkSectionMap[c.group] ?? 'overview')}
                            >
                              Xem chi tiết
                            </Button>
                          </div>
                        ))}
                        {attentionIssues.length > 0 && (
                          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                            {attentionIssues.map((iss, idx) => (
                              <li key={`${iss.code}-${idx}`}>{formatFeasibilityIssueVi(iss)}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </Notice>
                  )}
                </div>
              )
            })()}

            {/* 13 Readiness Checks Grouped by Task Domain */}
            {([
              { title: 'Hải trình & thời tiết', keys: ['ROUTE_AND_ITINERARY', 'PORT_AND_SHORE_WINDOW', 'WEATHER_REFERENCE'], section: 'itinerary' as const, asmAllowedKeys: [] as readonly string[] },
              { title: 'Nguồn lực & chương trình', keys: ['ACTIVITY_AND_SERVICE', 'SUPPLIER_CONTRACT_AND_RATE', 'RENTAL_TEAMS'], section: 'program' as const, asmAllowedKeys: ['ACTIVITY_AND_SERVICE', 'SUPPLIER_CONTRACT_AND_RATE'] as readonly string[] },
              { title: 'Gói nghỉ dưỡng, giá & chi phí', keys: ['CABIN_AND_PRICING', 'PACKAGE_CAPACITY', 'COST_COMPLETENESS'], section: 'pricing-economics' as const, asmAllowedKeys: ['PACKAGE_CAPACITY'] as readonly string[] },
              { title: 'Tàu, quy định & sẵn sàng vận hành', keys: ['SHIP_AND_ASSIGNMENT', 'REGULATIONS', 'DEPARTURE_INSPECTION', 'PAYMENT_READINESS'], section: 'ship-time' as const, asmAllowedKeys: [] as readonly string[] },
            ]).map(domain => {
              const domainChecks = readiness.checks.filter(c => domain.keys.includes(c.group))
              if (domainChecks.length === 0) return null
              const hasAssignmentBlocker = readiness.blockers.some(
                b => b.code === 'CRUISE_ASM_REQUIRED' || b.code === 'CRUISE_MANAGER_REQUIRED',
              )
              return (
                <div key={domain.title} className={styles.stack} style={{ gap: 8 }}>
                  <strong style={{ fontSize: '0.875rem', color: 'var(--ink-secondary, #3c5465)' }}>{domain.title}</strong>
                  <div className={styles.readinessGrid}>
                    {domainChecks.map(chk => {
                      const canJumpCheck =
                        cruise.status === 'DRAFT'
                        && (actorMode === 'cm' || (actorMode === 'asm' && domain.asmAllowedKeys.includes(chk.group)))
                      const targetSec: StudioSectionKey =
                        chk.group === 'SHIP_AND_ASSIGNMENT' && hasAssignmentBlocker
                          ? 'resources'
                          : (checkSectionMap[chk.group] ?? domain.section)
                      return (
                        <div key={chk.group} className={styles.readinessCard}>
                          <div className={styles.cardHeaderRow}>
                            <strong>{READINESS_GROUP_LABELS[chk.group] ?? 'Hạng mục kiểm tra khác'}</strong>
                            <Badge
                              label={chk.blockerCount > 0 ? `${chk.blockerCount} điểm chặn` : chk.warningCount > 0 ? `${chk.warningCount} lưu ý` : chk.unknownCount > 0 ? 'Chưa có thông tin' : 'Đạt'}
                              tone={chk.blockerCount > 0 ? 'error' : chk.warningCount > 0 || chk.unknownCount > 0 ? 'warning' : 'success'}
                            />
                          </div>
                          {chk.blockerCount > 0 && canJumpCheck && (
                            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => onNavigateSection(targetSec)}>
                              Đi tới sửa
                            </Button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </Panel>
      )}

      {/* Read-only Pre-departure Ship Inspection Checklist Summary */}
      {shipInspectionError && !shipInspection && (
        <Notice tone="error" title="Không tải được hồ sơ kiểm tra tàu trước khởi hành">
          <div className={styles.cardHeaderRow}>
            <span>{shipInspectionError}</span>
            {onReload && (
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReload}>
                Thử tải lại
              </Button>
            )}
          </div>
        </Notice>
      )}
      {shipInspection && (() => {
        const dueBadge = formatInspectionDueStatusBadge(shipInspection.dueStatus)
        return (
        <Panel
          title={`Hồ sơ kiểm tra tàu trước khởi hành (${shipInspection.items.filter(i => i.passed).length}/${shipInspection.items.length} hạng mục đạt)`}
          subtitle={
            shipInspection.departureReady
              ? 'Tàu đã hoàn tất tất cả hạng mục kiểm tra bắt buộc và sẵn sàng khởi hành.'
              : 'Quản lý tàu thực hiện đánh dấu kiểm tra tại màn Quản lý tàu → mục Kiểm tra trước khởi hành.'
          }
        >
          <div className={styles.stack} style={{ gap: 10 }}>
            <div className={styles.actionRow}>
              <Badge
                label={shipInspection.departureReady ? 'Đạt điều kiện khởi hành' : 'Chưa hoàn tất kiểm tra'}
                tone={shipInspection.departureReady ? 'success' : 'warning'}
              />
              {shipInspection.dueStatus && (
                <Badge label={dueBadge.label} tone={dueBadge.tone} />
              )}
            </div>
            {shipInspection.items.length === 0 ? (
              <Empty title="Chưa có hạng mục kiểm tra trước khởi hành nào được khởi tạo" />
            ) : (
              <DataTable
                label="Danh sách hạng mục kiểm tra tàu trước khởi hành"
                headers={['Hạng mục', 'Bắt buộc', 'Kết quả', 'Ghi chú minh chứng', 'Thời điểm kiểm tra']}
                compact
              >
                {shipInspection.items.map(item => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.label}</strong>
                    </td>
                    <td className={styles.nowrap}>{item.mandatory ? 'Bắt buộc' : 'Khuyến nghị'}</td>
                    <td className={styles.nowrap}>
                      <Badge label={item.passed ? 'Đạt' : 'Chưa đạt'} tone={item.passed ? 'success' : item.mandatory ? 'warning' : 'neutral'} />
                    </td>
                    <td>{item.evidenceNote ?? '—'}</td>
                    <td className={styles.nowrap}>{item.checkedAt ? formatVnDateTime(item.checkedAt) : 'Chưa kiểm tra'}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </div>
        </Panel>
        )
      })()}

      {/* OPS Offline Sync Closure & Reopen Panel (IN_PROGRESS / COMPLETED) */}
      {actorMode === 'ops' && (cruise.status === 'IN_PROGRESS' || cruise.status === 'COMPLETED') && (
        <Panel
          title="Đồng bộ dữ liệu ngoại tuyến & chốt dữ liệu chuyến"
          subtitle="Đối chiếu toàn bộ nguồn thiết bị POS / nhân sự trước khi chốt dữ liệu phục vụ quyết toán."
        >
          {syncStatusError ? (
            <Notice tone="error" title="Chưa thể tải trạng thái đồng bộ chuyến">
              <div className={styles.cardHeaderRow}>
                <span>{syncStatusError}</span>
                {onReload && (
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReload}>
                    Thử tải lại
                  </Button>
                )}
              </div>
            </Notice>
          ) : !syncStatus ? (
            <Empty title="Chưa có dữ liệu đồng bộ cho chuyến này" />
          ) : (
            <div className={styles.stack} style={{ gap: 12 }}>
              <div className={styles.availabilityBanner}>
                <div className={styles.stack} style={{ gap: 4 }}>
                  <div className={styles.actionRow}>
                    <Badge
                      label={SYNC_STATUS_LABELS[syncStatus.syncStatus] ?? 'Đang cập nhật đồng bộ'}
                      tone={syncStatus.syncStatus === 'CLOSED' ? 'success' : syncStatus.eligibleToClose ? 'info' : 'warning'}
                    />
                    <span className={styles.metaText}>
                      Nguồn đồng bộ: <strong>{syncStatus.reconciledSourceCount}/{syncStatus.expectedSourceCount}</strong> · Bản ghi chờ rà soát: <strong>{syncStatus.openReviewCount}</strong> · Chấp nhận: <strong>{syncStatus.acceptedOfflineCount}</strong> · Từ chối: <strong>{syncStatus.rejectedOfflineCount}</strong>
                    </span>
                  </div>
                  {syncStatus.closedAt && (
                    <span className={styles.metaText}>
                      Đã chốt lúc {formatVnDateTime(syncStatus.closedAt)}{syncStatus.closureNote ? ` · Ghi chú: ${syncStatus.closureNote}` : ''}
                    </span>
                  )}
                  {syncStatus.reopenedAt && (
                    <span className={styles.metaText}>
                      Mở lại gần nhất lúc {formatVnDateTime(syncStatus.reopenedAt)}{syncStatus.reopenReason ? ` · Lý do: ${syncStatus.reopenReason}` : ''}
                    </span>
                  )}
                </div>

                {!isSyncLocked && (
                  <div className={styles.actionRow}>
                    {syncStatus.syncStatus !== 'CLOSED'
                      && syncStatus.expectedSourceCount === 0
                      && syncStatus.sourceInventoryStatus !== 'VERIFIED_ZERO_SOURCES'
                      && syncStatus.sourceInventoryStatus !== 'LEGACY_PRE_V36' && (
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={busy}
                        onClick={() => {
                          setSyncModalText('')
                          setSyncModalError(null)
                          setSyncModal('confirm-zero')
                        }}
                      >
                        Xác nhận không có nguồn ngoại tuyến
                      </Button>
                    )}
                    {cruise.status === 'COMPLETED' && syncStatus.syncStatus !== 'CLOSED' && (
                      <Button
                        type="button"
                        tone="primary"
                        size="compact"
                        autoWidth
                        disabled={busy || !syncStatus.eligibleToClose}
                        onClick={() => {
                          setSyncModalText('')
                          setSyncModalError(null)
                          setSyncModal('close')
                        }}
                      >
                        Chốt đồng bộ chuyến
                      </Button>
                    )}
                    {syncStatus.syncStatus === 'CLOSED' && (
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={busy}
                        onClick={() => {
                          setSyncModalText('')
                          setSyncModalError(null)
                          setSyncModal('reopen')
                        }}
                      >
                        Mở lại đồng bộ
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {syncStatus.closureBlockers.length > 0 && syncStatus.syncStatus !== 'CLOSED' && (
                <Notice tone="warning" title="Điều kiện còn thiếu để chốt đồng bộ chuyến">
                  <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                    {syncStatus.closureBlockers.map((code, idx) => (
                      <li key={`${code}-${idx}`}>{formatSyncClosureBlockerVi(code)}</li>
                    ))}
                  </ul>
                </Notice>
              )}

              {syncStatus.sources.length > 0 && (
                <div className={styles.stack} style={{ gap: 8 }}>
                  <strong>Danh sách nguồn thiết bị / nhân sự ngoại tuyến ({syncStatus.sources.length})</strong>
                  <DataTable
                    label="Nguồn đồng bộ ngoại tuyến của chuyến"
                    headers={['Nguồn thiết bị', 'Trạng thái', 'Số sự kiện khai báo', 'Thời điểm xác nhận', 'Ghi chú chẩn đoán', '']}
                    compact
                    stickyLastColumn
                  >
                    {syncStatus.sources.map((src, idx) => {
                      const st = formatSyncSourceStatusVi(src.sourceStatus)
                      const isPosDevice = src.sourceType === 'DEVICE' || src.sourceType === 'POS_DEVICE'
                      const isReconciledSource = src.sourceStatus === 'RECONCILED' || src.sourceStatus === 'COMPLETED'
                      return (
                        <tr key={src.sourceId}>
                          <td className={styles.nowrap}>
                            <strong>{isPosDevice ? `Thiết bị POS #${idx + 1}` : `Thiết bị nhân sự #${idx + 1}`}</strong>
                            <div className={styles.metaText}>{formatSyncOriginKindLabel(src.originKind)}</div>
                          </td>
                          <td className={styles.nowrap}><Badge label={st.label} tone={st.tone} /></td>
                          <td className={styles.numericCell}>{src.declaredEventCount ?? '—'}</td>
                          <td className={styles.nowrap}>{src.acknowledgedAt ? formatVnDateTime(src.acknowledgedAt) : 'Chưa xác nhận'}</td>
                          <td>{src.diagnosticNote ?? '—'}</td>
                          <td className={styles.nowrap}>
                            {syncStatus.syncStatus !== 'CLOSED' && !isReconciledSource && !isSyncLocked && (
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                disabled={busy}
                                onClick={() => {
                                  setDiagTarget(src)
                                  setDiagNote(src.diagnosticNote ?? '')
                                  setDiagError(null)
                                }}
                              >
                                Đánh dấu sự cố
                              </Button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </DataTable>
                </div>
              )}
            </div>
          )}
        </Panel>
      )}

      {/* OPS & ASM Offline Review Resolution Workspace (S4-03) */}
      {(actorMode === 'ops' || actorMode === 'asm') && (cruise.status === 'IN_PROGRESS' || cruise.status === 'COMPLETED') && (
        <Panel
          title={`Rà soát bản ghi ngoại tuyến chờ xử lý (${offlineReviews.length})`}
          subtitle="Quản lý vận hành xử lý mọi loại bản ghi; Quản lý hoạt động & dịch vụ xử lý bản ghi sử dụng dịch vụ và điểm danh hoạt động."
        >
          {offlineReviewsError ? (
            <Notice tone="error" title="Chưa thể tải danh sách bản ghi ngoại tuyến">
              <div className={styles.cardHeaderRow}>
                <span>{offlineReviewsError}</span>
                {onReload && (
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReload}>
                    Thử tải lại
                  </Button>
                )}
              </div>
            </Notice>
          ) : offlineReviews.length === 0 ? (
            <Empty title="Không có bản ghi ngoại tuyến nào đang chờ rà soát cho chuyến này" />
          ) : (
            <DataTable
              label="Bản ghi ngoại tuyến cần xử lý"
              headers={['Loại sự kiện', 'Thời điểm ghi nhận', 'Lý do cần rà soát & ghi chú', 'Trạng thái', 'Thao tác']}
              compact
              stickyLastColumn
            >
              {offlineReviews.map(item => {
                const canActorResolve =
                  actorMode === 'ops'
                  || (actorMode === 'asm' && (item.eventType === 'SERVICE_USAGE' || item.eventType === 'ACTIVITY_ATTENDANCE'))
                const isSyncClosed = syncStatus?.syncStatus === 'CLOSED'
                const isOpenForReview = item.status === 'NEEDS_REVIEW'
                const reasonText = formatOfflineReviewReasonLabel(item.reasonCode)
                const rawNote = item.note?.trim() ?? ''
                const showExtraNote = Boolean(rawNote && rawNote !== reasonText && !isRawAsciiEnglishSystemNote(rawNote))
                return (
                  <tr key={item.reviewId}>
                    <td className={styles.nowrap}>
                      <strong>{formatOfflineEventTypeVi(item.eventType)}</strong>
                      {item.legacyV34 && <div className={styles.metaText}>Bản ghi cũ (chỉ cho phép từ chối & đóng)</div>}
                    </td>
                    <td className={styles.nowrap}>{formatVnDateTime(item.occurredAt)}</td>
                    <td>
                      <div>{reasonText}</div>
                      {showExtraNote && (
                        <div className={styles.metaText}>{rawNote}</div>
                      )}
                    </td>
                    <td className={styles.nowrap}>
                      <Badge
                        label={
                          item.status === 'NEEDS_REVIEW'
                            ? 'Chờ xử lý'
                            : item.status === 'ACCEPTED' || item.status === 'APPROVED_REPROCESSED' || item.status === 'RESOLVED'
                              ? 'Đã xử lý'
                              : item.status === 'REJECTED' || item.status === 'REJECTED_CLOSED'
                                ? 'Đã từ chối'
                                : 'Đang theo dõi'
                        }
                        tone={
                          item.status === 'NEEDS_REVIEW'
                            ? 'warning'
                            : item.status === 'ACCEPTED' || item.status === 'APPROVED_REPROCESSED' || item.status === 'RESOLVED'
                              ? 'success'
                              : 'neutral'
                        }
                      />
                    </td>
                    <td className={styles.nowrap}>
                      {canActorResolve && isOpenForReview && !isSyncClosed && !isSyncLocked ? (
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={busy}
                          onClick={() => {
                            setReviewResolveTarget(item)
                            setReviewResolveAction(item.legacyV34 ? 'REJECT_CLOSE' : 'APPROVE_REPROCESS')
                            setReviewResolveNote('')
                            setReviewResolveError(null)
                          }}
                        >
                          Xử lý
                        </Button>
                      ) : (
                        <span className={styles.metaText}>
                          {!canActorResolve ? 'Ngoài phạm vi vai trò' : isSyncClosed ? 'Đã chốt đồng bộ' : 'Đã xử lý'}
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </DataTable>
          )}
        </Panel>
      )}

      {/* Cruise Regulations */}
      <Panel title={`Quy định áp dụng cho chuyến (${regulations.length})`}>
        {regulationsError ? (
          <Notice tone="error" title="Không tải được quy định áp dụng">
            <div className={styles.cardHeaderRow}>
              <span>{regulationsError}</span>
              {onReload && (
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReload}>
                  Tải lại
                </Button>
              )}
            </div>
          </Notice>
        ) : regulations.length === 0 ? (
          <Empty title="Chưa có quy định gắn với hồ sơ chuyến này" />
        ) : (
          <div className={styles.stack} style={{ gap: 8 }}>
            {regulations.map(reg => (
              <div key={reg.regulationId} className={styles.readinessCard}>
                <div className={styles.cardHeaderRow}>
                  <strong>{reg.title}</strong>
                  <div className={styles.actionRow}>
                    <Badge label={reg.code} tone="neutral" />
                    <Badge label={`Phiên bản ${reg.version}`} tone="neutral" />
                  </div>
                </div>
                <p style={{ margin: '6px 0 0', fontSize: '0.875rem', whiteSpace: 'pre-wrap' }}>{reg.body}</p>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* Chronological Review History Timeline */}
      <Panel title={`Lịch sử gửi duyệt & phản hồi (${reviewHistory.length})`}>
        {reviewHistoryError ? (
          <Notice tone="error" title="Không thể tải lịch sử rà soát kế hoạch">
            <div className={styles.cardHeaderRow}>
              <span>{reviewHistoryError} Dữ liệu lịch sử chưa được đồng bộ.</span>
              {onReload && (
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReload}>
                  Thử tải lại
                </Button>
              )}
            </div>
          </Notice>
        ) : reviewHistory.length === 0 ? (
          <Empty title="Chưa có lịch sử gửi duyệt hoặc phê duyệt nào" />
        ) : (
          <div className={styles.timelineEventList}>
            {reviewHistory.map(ev => (
              <div key={ev.id} className={styles.timelineEventItem}>
                <div className={styles.cardHeaderRow}>
                  <Badge
                    label={REVIEW_DECISION_LABELS[ev.decision] ?? 'Sự kiện rà soát'}
                    tone={
                      ev.decision === 'APPROVED'
                        ? 'success'
                        : ev.decision === 'CANCELLED'
                          ? 'error'
                          : ev.decision === 'RETURNED' || ev.decision === 'REJECTED'
                            ? 'warning'
                            : 'neutral'
                    }
                  />
                  <span className={styles.metaText}>
                    {formatVnDateTime(ev.createdAt)} · Phiên bản #{ev.reviewedRevision}
                  </span>
                </div>
                {ev.reason && <div style={{ fontSize: '0.875rem' }}><strong>Lý do:</strong> {ev.reason}</div>}
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* CM Submit Plan Confirmation Modal (GĐ4-P0-11) */}
      {submitModalRev !== null && !isSyncLocked && (
        <Modal
          title="Xác nhận gửi phê duyệt kế hoạch chuyến"
          onClose={() => { if (!busy) setSubmitModalRev(null) }}
          busy={busy}
          dirty={Boolean(submitNote.trim())}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setSubmitModalRev(null)}>
                Quay lại
              </Button>
              <Button
                type="submit"
                form="cc-submit-plan-form"
                tone="primary"
                autoWidth
                busy={busy}
                disabled={submitModalRev !== cruise.revision || cruise.status !== 'DRAFT'}
              >
                Xác nhận gửi phê duyệt
              </Button>
            </div>
          }
        >
          <form id="cc-submit-plan-form" className={styles.formStack} onSubmit={handleSubmitPlan} noValidate>
            <p style={{ margin: 0 }}>
              Chuyến: <strong>{cruise.title}</strong> ({cruise.code}) · Phiên bản <strong>#{cruise.revision}</strong>
            </p>
            {(submitModalRev !== cruise.revision || cruise.status !== 'DRAFT') && (
              <Notice tone="error" title="Hồ sơ đã thay đổi trong lúc mở hộp thoại">
                Phiên bản hoặc trạng thái hồ sơ đã thay đổi. Vui lòng đóng hộp thoại và rà soát lại trước khi gửi duyệt.
              </Notice>
            )}
            <p style={{ margin: 0 }}>
              Sau khi gửi phê duyệt, hồ sơ chuyến sẽ chuyển sang trạng thái <strong>Chờ phê duyệt</strong> và tạm khóa chỉnh sửa cho đến khi Quản lý vận hành phê duyệt hoặc trả lại bản nháp.
            </p>
            {warningCount > 0 && (
              <Notice tone="warning" title={`Hồ sơ hiện có ${warningCount} lưu ý tham khảo`}>
                Các lưu ý này không chặn gửi duyệt nhưng sẽ được hiển thị để Quản lý vận hành xem xét.
              </Notice>
            )}
            <Field
              htmlFor="submit-plan-note"
              label="Ghi chú gửi Quản lý vận hành (tùy chọn, tối đa 1.000 ký tự)"
              hint={`${submitNote.trim().length} / 1.000 ký tự`}
              error={submitError ?? undefined}
            >
              <textarea
                id="submit-plan-note"
                rows={3}
                maxLength={1000}
                value={submitNote}
                onChange={e => { setSubmitNote(e.target.value); if (submitError) setSubmitError(null) }}
                placeholder="Ghi chú bổ sung về thay đổi hải trình, giá phòng hoặc giải trình sau khi trả hồ sơ…"
                disabled={busy}
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* OPS Approve Confirmation Modal */}
      {approveModalRev !== null && !isSyncLocked && (
        <Modal
          title="Xác nhận phê duyệt kế hoạch chuyến"
          onClose={() => { if (!busy) setApproveModalRev(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setApproveModalRev(null)}>
                Quay lại
              </Button>
              <Button
                type="button"
                tone="primary"
                autoWidth
                busy={busy}
                disabled={approveModalRev !== cruise.revision || cruise.status !== 'PENDING_APPROVAL' || Boolean(approveBlockedReason)}
                onClick={() => void executeTransition('approve', 'Đã phê duyệt kế hoạch chuyến du thuyền. Bản chụp đã được khóa; trạng thái bán vẫn độc lập và chưa tự động mở bán.')}
              >
                Xác nhận phê duyệt
              </Button>
            </div>
          }
        >
          <div className={styles.stack}>
            <p style={{ margin: 0 }}>
              Chuyến: <strong>{cruise.title}</strong> ({cruise.code}) · Phiên bản <strong>#{cruise.revision}</strong>
            </p>
            {(approveModalRev !== cruise.revision || cruise.status !== 'PENDING_APPROVAL' || Boolean(approveBlockedReason)) && (
              <Notice tone="error" title="Hồ sơ đã thay đổi trong lúc mở hộp thoại">
                {approveBlockedReason || 'Phiên bản hoặc trạng thái hồ sơ đã thay đổi. Vui lòng đóng hộp thoại và rà soát lại trước khi phê duyệt.'}
              </Notice>
            )}
            <p style={{ margin: 0 }}>
              Khi phê duyệt, hệ thống sẽ <strong>khóa bản chụp kế hoạch hiện tại</strong> (hải trình, đội ngũ thuê ngoài, chương trình hoạt động, gói nghỉ dưỡng và bảng giá).
            </p>
            <p className={styles.metaText} style={{ margin: 0 }}>
              Lưu ý: Phê duyệt không tự động mở bán chuyến. Sau khi phê duyệt, bạn chủ động điều khiển mở bán độc lập.
            </p>
            {attentionChecks.length > 0 && (
              <Notice tone="warning" title={`Hồ sơ đang có ${attentionChecks.length} mục lưu ý / chờ bổ sung`}>
                {attentionChecks.map(c => READINESS_GROUP_LABELS[c.group] ?? 'Hạng mục kiểm tra khác').join(', ')}. Các mục này không chặn phê duyệt theo quy định hệ thống.
              </Notice>
            )}
          </div>
        </Modal>
      )}

      {/* OPS Reject Modal */}
      {rejectModalRev !== null && !isSyncLocked && (
        <Modal
          title="Trả hồ sơ về trạng thái Bản nháp"
          onClose={() => { if (!busy) setRejectModalRev(null) }}
          busy={busy}
          dirty={Boolean(rejectReason.trim())}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setRejectModalRev(null)}>Hủy</Button>
              <Button type="submit" form="cc-reject-form" tone="primary" autoWidth busy={busy}>Xác nhận trả hồ sơ</Button>
            </div>
          }
        >
          <form id="cc-reject-form" className={styles.formStack} onSubmit={handleRejectSubmit} noValidate>
            <p className={styles.metaText} style={{ margin: 0 }}>
              Chuyến: <strong>{cruise.title}</strong> ({cruise.code}) · Phiên bản #{cruise.revision}
            </p>
            <Field
              htmlFor="rej-reason"
              label="Lý do trả về (bắt buộc, tối đa 1.000 ký tự) *"
              hint={`${rejectReason.trim().length} / 1.000 ký tự`}
              error={rejectError ?? undefined}
            >
              <textarea
                id="rej-reason"
                rows={4}
                maxLength={1000}
                value={rejectReason}
                onChange={e => { setRejectReason(e.target.value); if (rejectError) setRejectError(null) }}
                placeholder="Ghi rõ mục cần điều chỉnh về hải trình, chương trình, giá phòng hoặc dự toán…"
                disabled={busy}
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* OPS Sale Control Confirmation Modal */}
      {saleModal && !isSyncLocked && (
        <Modal
          title={
            saleModal.action === 'sale/open'
              ? (cruise.saleControl === 'SUSPENDED' ? 'Xác nhận tiếp tục bán chuyến' : 'Xác nhận mở bán chuyến')
              : saleModal.action === 'sale/suspend'
                ? 'Xác nhận tạm dừng bán chuyến'
                : 'Xác nhận đóng bán chuyến'
          }
          onClose={() => { if (!busy) setSaleModal(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setSaleModal(null)}>
                Hủy
              </Button>
              <Button
                type="button"
                tone={saleModal.action === 'sale/close' ? 'danger' : 'primary'}
                autoWidth
                busy={busy}
                disabled={saleModal.rev !== cruise.revision || cruise.status !== 'APPROVED'}
                onClick={() => void executeTransition(saleModal.action, 'Đã cập nhật trạng thái điều khiển bán.')}
              >
                {saleModal.action === 'sale/open' ? (cruise.saleControl === 'SUSPENDED' ? 'Xác nhận tiếp tục bán' : 'Xác nhận mở bán') : saleModal.action === 'sale/suspend' ? 'Xác nhận tạm dừng' : 'Xác nhận đóng bán'}
              </Button>
            </div>
          }
        >
          <div className={styles.stack}>
            <p style={{ margin: 0 }}>
              Chuyến: <strong>{cruise.title}</strong> ({cruise.code}) · Phiên bản <strong>#{cruise.revision}</strong>
            </p>
            <p className={styles.metaText} style={{ margin: 0 }}>
              Cửa sổ bán: {formatVnDateTime(cruise.saleOpenAt)} → {formatVnDateTime(cruise.saleCloseAt)}
            </p>
            {(saleModal.rev !== cruise.revision || cruise.status !== 'APPROVED') && (
              <Notice tone="error" title="Hồ sơ đã thay đổi phiên bản">
                Phiên bản hoặc trạng thái chuyến đã thay đổi. Vui lòng đóng hộp thoại và rà soát lại.
              </Notice>
            )}
            <p style={{ margin: 0 }}>
              {saleModal.action === 'sale/open'
                ? 'Hệ thống sẽ chuyển điều khiển bán sang Đang mở bán. Hiệu lực nhận đặt chỗ và khả năng giao dịch thực tế vẫn phụ thuộc cửa sổ bán và trạng thái sẵn sàng giao dịch.'
                : saleModal.action === 'sale/suspend'
                  ? 'Chuyến sẽ tạm ngừng nhận đặt chỗ mới cho đến khi Quản lý vận hành bật tiếp tục bán. Kế hoạch chuyến và các đơn đã ghi nhận không bị tự động hủy.'
                  : 'Chuyến sẽ ngừng nhận đặt chỗ mới. Kế hoạch chuyến đã duyệt và các đơn đã ghi nhận không bị tự động hủy hay hoàn tiền.'}
            </p>
          </div>
        </Modal>
      )}
      {/* OPS Start / Complete Voyage Modal */}
      {voyageModal && !isSyncLocked && (
        <Modal
          title={voyageModal.action === 'start' ? 'Xác nhận bắt đầu khởi hành chuyến' : 'Xác nhận hoàn thành vận hành chuyến'}
          onClose={() => { if (!busy) setVoyageModal(null) }}
          busy={busy}
          dirty={Boolean(voyageNote.trim())}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setVoyageModal(null)}>
                Hủy
              </Button>
              <Button
                type="submit"
                form="cc-voyage-lifecycle-form"
                tone="primary"
                autoWidth
                busy={busy}
                disabled={voyageModal.rev !== cruise.revision}
              >
                {voyageModal.action === 'start' ? 'Bắt đầu khởi hành' : 'Xác nhận hoàn thành'}
              </Button>
            </div>
          }
        >
          <form id="cc-voyage-lifecycle-form" className={styles.formStack} onSubmit={handleVoyageLifecycleSubmit} noValidate>
            <p style={{ margin: 0 }}>
              Chuyến: <strong>{cruise.title}</strong> ({cruise.code}) · Phiên bản <strong>#{cruise.revision}</strong>
            </p>
            <p style={{ margin: 0 }}>
              {voyageModal.action === 'start'
                ? 'Chuyến sẽ chuyển sang trạng thái Đang vận hành, ghi nhận giờ khởi hành thực tế và mở các thao tác vận hành tại cảng.'
                : 'Chuyến sẽ chuyển sang trạng thái Hoàn thành, ghi nhận giờ kết thúc thực tế và chuyển sang giai đoạn chốt đồng bộ dữ liệu, chi phí thực tế và quyết toán.'}
            </p>
            <Field
              htmlFor="voyage-note"
              label="Ghi chú vận hành (không bắt buộc)"
              hint={`${voyageNote.length} / 400 ký tự`}
              error={voyageError ?? undefined}
            >
              <input
                id="voyage-note"
                type="text"
                maxLength={400}
                value={voyageNote}
                onChange={e => { setVoyageNote(e.target.value); if (voyageError) setVoyageError(null) }}
                disabled={busy}
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* OPS Offline Sync Closure Modal */}
      {syncModal && !isSyncLocked && (
        <Modal
          title={
            syncModal === 'confirm-zero'
              ? 'Xác nhận không có nguồn ngoại tuyến'
              : syncModal === 'close'
                ? 'Chốt đồng bộ dữ liệu chuyến'
                : 'Mở lại đồng bộ dữ liệu chuyến'
          }
          onClose={() => { if (!busy) setSyncModal(null) }}
          busy={busy}
          dirty={Boolean(syncModalText.trim())}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setSyncModal(null)}>
                Hủy
              </Button>
              <Button type="submit" form="cc-sync-closure-form" tone="primary" autoWidth busy={busy}>
                Xác nhận
              </Button>
            </div>
          }
        >
          <form id="cc-sync-closure-form" className={styles.formStack} onSubmit={handleSyncClosureSubmit} noValidate>
            {syncModalError && <Notice tone="error" title="Không thể thực hiện">{syncModalError}</Notice>}
            <Field
              htmlFor="sync-closure-note"
              label={
                syncModal === 'reopen'
                  ? 'Lý do mở lại đồng bộ (bắt buộc) *'
                  : syncModal === 'confirm-zero'
                    ? 'Ghi chú xác nhận không có nguồn ngoại tuyến (bắt buộc) *'
                    : 'Ghi chú chốt đồng bộ (tùy chọn)'
              }
              hint={`${syncModalText.length} / 500 ký tự`}
            >
              <textarea
                id="sync-closure-note"
                rows={3}
                maxLength={500}
                value={syncModalText}
                onChange={e => { setSyncModalText(e.target.value); if (syncModalError) setSyncModalError(null) }}
                disabled={busy}
              />
            </Field>
          </form>
        </Modal>
      )}
      {/* Cancel Cruise Modal (S3-06) */}
      {cancelModalRev !== null && !isSyncLocked && (
        <Modal
          title="Xác nhận hủy chuyến du thuyền"
          onClose={() => { if (!busy) setCancelModalRev(null) }}
          busy={busy}
          dirty={Boolean(cancelReason.trim())}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setCancelModalRev(null)}>Quay lại</Button>
              <Button type="submit" form="cc-cancel-cruise-form" tone="danger" autoWidth busy={busy} disabled={cancelModalRev !== cruise.revision}>
                Xác nhận hủy chuyến
              </Button>
            </div>
          }
        >
          <form id="cc-cancel-cruise-form" className={styles.formStack} onSubmit={handleCancelSubmit} noValidate>
            <Notice tone="warning" title="Thao tác không thể hoàn tác">
              Chuyến <strong>{cruise.title}</strong> ({cruise.code}) sẽ chuyển sang trạng thái Đã hủy và đóng nhận đặt chỗ vĩnh viễn.
            </Notice>
            <Field
              htmlFor="cancel-cruise-reason"
              label="Lý do hủy chuyến (bắt buộc) *"
              error={cancelError ?? undefined}
            >
              <textarea
                id="cancel-cruise-reason"
                rows={3}
                maxLength={1000}
                value={cancelReason}
                onChange={e => { setCancelReason(e.target.value); if (cancelError) setCancelError(null) }}
                disabled={busy}
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* Mark Sync Source Diagnostic Modal (S4-04) */}
      {diagTarget && !isSyncLocked && (
        <Modal
          title="Đánh dấu sự cố nguồn thiết bị ngoại tuyến"
          onClose={() => { if (!busy) setDiagTarget(null) }}
          busy={busy}
          dirty={diagNote.trim() !== (diagTarget.diagnosticNote ?? '').trim()}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setDiagTarget(null)}>Hủy</Button>
              <Button type="submit" form="cc-sync-diag-form" tone="primary" autoWidth busy={busy}>Lưu ghi chú sự cố</Button>
            </div>
          }
        >
          <form id="cc-sync-diag-form" className={styles.formStack} onSubmit={handleMarkSourceDiagnostic} noValidate>
            {diagError && <Notice tone="error" title="Không thể lưu ghi chú">{diagError}</Notice>}
            <Field htmlFor="sync-diag-note" label="Mô tả sự cố / hướng xử lý đối chiếu *">
              <textarea
                id="sync-diag-note"
                rows={3}
                maxLength={500}
                value={diagNote}
                onChange={e => { setDiagNote(e.target.value); if (diagError) setDiagError(null) }}
                disabled={busy}
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* Resolve Offline Review Modal (S4-03) */}
      {reviewResolveTarget && !isSyncLocked && (
        <Modal
          title={`Xử lý bản ghi ngoại tuyến: ${formatOfflineEventTypeVi(reviewResolveTarget.eventType)}`}
          onClose={() => { if (!busy) setReviewResolveTarget(null) }}
          busy={busy}
          dirty={Boolean(reviewResolveNote.trim())}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setReviewResolveTarget(null)}>Hủy</Button>
              <Button type="submit" form="cc-studio-resolve-offline-form" tone="primary" autoWidth busy={busy}>Lưu quyết định</Button>
            </div>
          }
        >
          <form id="cc-studio-resolve-offline-form" className={styles.formStack} onSubmit={handleResolveOfflineReviewItem} noValidate>
            {reviewResolveError && <Notice tone="error" title="Không thể xử lý bản ghi">{reviewResolveError}</Notice>}
            {reviewResolveTarget.legacyV34 && (
              <Notice tone="warning" title="Bản ghi cũ không thể xử lý lại">
                Bản ghi thiếu dữ liệu đối chiếu phiên bản mới nên chỉ có thể từ chối và đóng.
              </Notice>
            )}
            <Field htmlFor="studio-resolve-action" label="Quyết định xử lý *">
              <select
                id="studio-resolve-action"
                value={reviewResolveTarget.legacyV34 ? 'REJECT_CLOSE' : reviewResolveAction}
                onChange={e => setReviewResolveAction(e.target.value as OfflineReviewResolutionAction)}
                disabled={busy || reviewResolveTarget.legacyV34}
              >
                {!reviewResolveTarget.legacyV34 && <option value="APPROVE_REPROCESS">Chấp nhận và xử lý lại</option>}
                <option value="REJECT_CLOSE">Từ chối và đóng bản ghi</option>
              </select>
            </Field>
            <Field htmlFor="studio-resolve-note" label="Ghi chú lý do xử lý (bắt buộc) *">
              <textarea
                id="studio-resolve-note"
                rows={3}
                maxLength={500}
                value={reviewResolveNote}
                onChange={e => { setReviewResolveNote(e.target.value); if (reviewResolveError) setReviewResolveError(null) }}
                disabled={busy}
              />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
