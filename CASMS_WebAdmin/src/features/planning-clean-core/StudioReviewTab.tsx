import { useRef, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  Empty,
  Field,
  Modal,
  Notice,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  CRUISE_STATUS_LABELS,
  READINESS_GROUP_LABELS,
  REVIEW_DECISION_LABELS,
  SALE_CONTROL_LABELS,
  SALE_STATE_LABELS,
  formatFeasibilityIssueVi,
  formatVnDateTime,
  transitionCruiseLifecycle,
  type CruiseDetail,
  type CruiseReadiness,
  type CruiseRegulationView,
  type CruiseReviewEventView,
  type DepartureReadinessView,
} from './planning-api'
import { deriveStudioReadinessPresentation } from './planning-integrity'
import styles from './PlanningWorkspace.module.css'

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
  readiness,
  readinessError,
  departureReadiness,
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
}: {
  cruise: CruiseDetail
  readiness: CruiseReadiness | null
  readinessError?: string | null
  departureReadiness?: DepartureReadinessView | null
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
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [approveModalRev, setApproveModalRev] = useState<number | null>(null)
  const [rejectModalRev, setRejectModalRev] = useState<number | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [rejectError, setRejectError] = useState<string | null>(null)
  const [saleModal, setSaleModal] = useState<{ action: SaleActionKind; rev: number } | null>(null)

  const actionLockRef = useRef(false)
  const isSyncLocked = Boolean(syncPending)

  const canSubmit = actorMode === 'cm' && cruise.status === 'DRAFT'
  const canReviewOps = actorMode === 'ops' && cruise.status === 'PENDING_APPROVAL'
  const canControlSale = actorMode === 'ops' && cruise.status === 'APPROVED'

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
                      tone={cruise.status === 'APPROVED' ? 'success' : cruise.status === 'PENDING_APPROVAL' ? 'warning' : 'neutral'}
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
                    </div>
                  )}
                </>
              )}
            </div>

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

            {(attentionChecks.length > 0 || attentionIssues.length > 0) && (
              <div className={styles.readinessCard}>
                <div className={styles.cardHeaderRow}>
                  <strong>Các mục lưu ý & thông tin chờ bổ sung trước khi ra quyết định</strong>
                  <span className={styles.metaText}>Không tự chặn phê duyệt</span>
                </div>
                <div className={styles.stack} style={{ gap: 6, marginTop: 8 }}>
                  {attentionChecks.map(c => (
                    <div key={c.group} className={styles.cardHeaderRow}>
                      <span className={styles.metaText}>
                        <Badge label={c.status === 'WARNING' ? 'Lưu ý' : 'Chưa có thông tin'} tone={c.status === 'WARNING' ? 'warning' : 'neutral'} />{' '}
                        <strong>{READINESS_GROUP_LABELS[c.group] ?? c.group}</strong>
                      </span>
                      <Button
                        type="button"
                        tone="text"
                        size="compact"
                        autoWidth
                        onClick={() => onNavigateSection(checkSectionMap[c.group] ?? 'overview')}
                      >
                        Xem chi tiết →
                      </Button>
                    </div>
                  ))}
                  {attentionIssues.length > 0 && (
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                      {attentionIssues.map((iss, idx) => (
                        <li key={`${iss.code}-${idx}`} className={styles.metaText}>{iss.message}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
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
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  busy={busy}
                  disabled={isSyncLocked || !readiness || !readiness.planningReady || readinessPresentation.state === 'inconsistent' || readinessPresentation.blockerCount > 0}
                  onClick={() => void executeTransition('submit', 'Đã gửi hồ sơ kế hoạch chuyến du thuyền sang Quản lý vận hành phê duyệt.')}
                >
                  Gửi phê duyệt kế hoạch
                </Button>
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
            <div className={styles.kpiGrid}>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Sẵn sàng lập kế hoạch</span>
                <span className={styles.kpiValue}>
                  <Badge label={readiness.planningReady ? 'Đạt điều kiện gửi duyệt' : 'Chưa đạt'} tone={readiness.planningReady ? 'success' : 'warning'} />
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Sẵn sàng phê duyệt</span>
                <span className={styles.kpiValue}>
                  <Badge label={readiness.approvalReady ? 'Đạt điều kiện duyệt' : 'Chưa đạt'} tone={readiness.approvalReady ? 'success' : 'warning'} />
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

            {departureReadiness && !departureReadiness.departureReady && (
              <Notice
                tone={departureReadiness.inspectionStatus === 'PENDING' ? 'warning' : 'error'}
                title={
                  departureReadiness.inspectionStatus === 'PENDING'
                    ? 'Hồ sơ kiểm tra tàu: Chờ kiểm tra'
                    : 'Chưa đủ điều kiện khởi hành'
                }
              >
                <p style={{ margin: '4px 0 0' }}>
                  Tàu chưa hoàn tất kiểm tra trước khởi hành. Điều kiện khởi hành được theo dõi độc lập với phê duyệt kế hoạch.
                </p>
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

            {readinessPresentation.blockers.length > 0 && (
              <Notice tone="error" title={`Còn ${readinessPresentation.blockers.length} điểm chặn cần xử lý`}>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {readinessPresentation.blockers.map((b, idx) => (
                    <li key={`${b.code}-${b.entityId ?? idx}`}>{formatFeasibilityIssueVi(b)}</li>
                  ))}
                </ul>
              </Notice>
            )}

            {/* 13 Readiness Checks Grouped by Task Domain */}
            {([
              { title: 'Hải trình & thời tiết', keys: ['ROUTE_AND_ITINERARY', 'PORT_AND_SHORE_WINDOW', 'WEATHER_REFERENCE'], section: 'itinerary' as const, asmAllowedKeys: [] as readonly string[] },
              { title: 'Nguồn lực & chương trình', keys: ['ACTIVITY_AND_SERVICE', 'SUPPLIER_CONTRACT_AND_RATE', 'RENTAL_TEAMS'], section: 'program' as const, asmAllowedKeys: ['ACTIVITY_AND_SERVICE', 'SUPPLIER_CONTRACT_AND_RATE'] as readonly string[] },
              { title: 'Gói nghỉ dưỡng, giá & chi phí', keys: ['CABIN_AND_PRICING', 'PACKAGE_CAPACITY', 'COST_COMPLETENESS'], section: 'pricing-economics' as const, asmAllowedKeys: ['PACKAGE_CAPACITY'] as readonly string[] },
              { title: 'Tàu, quy định & sẵn sàng vận hành', keys: ['SHIP_AND_ASSIGNMENT', 'REGULATIONS', 'DEPARTURE_INSPECTION', 'PAYMENT_READINESS'], section: 'ship-time' as const, asmAllowedKeys: [] as readonly string[] },
            ]).map(domain => {
              const domainChecks = readiness.checks.filter(c => domain.keys.includes(c.group))
              if (domainChecks.length === 0) return null
              const canJump = cruise.status === 'DRAFT' && (actorMode === 'cm' || (actorMode === 'asm' && domainChecks.some(c => domain.asmAllowedKeys.includes(c.group))))
              return (
                <div key={domain.title} className={styles.stack} style={{ gap: 8 }}>
                  <strong style={{ fontSize: '0.875rem', color: 'var(--ink-secondary, #3c5465)' }}>{domain.title}</strong>
                  <div className={styles.readinessGrid}>
                    {domainChecks.map(chk => {
                      const targetSec: StudioSectionKey =
                        chk.group === 'RENTAL_TEAMS' || chk.group === 'WEATHER_REFERENCE'
                          ? 'resources'
                          : chk.group === 'PACKAGE_CAPACITY'
                            ? 'packages'
                            : domain.section
                      return (
                        <div key={chk.group} className={styles.readinessCard}>
                          <div className={styles.cardHeaderRow}>
                            <strong>{READINESS_GROUP_LABELS[chk.group] ?? chk.group}</strong>
                            <Badge
                              label={chk.blockerCount > 0 ? `${chk.blockerCount} điểm chặn` : chk.warningCount > 0 ? `${chk.warningCount} lưu ý` : chk.unknownCount > 0 ? 'Chưa có thông tin' : 'Đạt'}
                              tone={chk.blockerCount > 0 ? 'error' : chk.warningCount > 0 || chk.unknownCount > 0 ? 'warning' : 'success'}
                            />
                          </div>
                          {chk.blockerCount > 0 && canJump && (
                            <Button type="button" tone="text" size="compact" autoWidth onClick={() => onNavigateSection(targetSec)}>
                              Đi đến khu vực cần sửa →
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
                    tone={ev.decision === 'APPROVED' ? 'success' : ev.decision === 'RETURNED' || ev.decision === 'REJECTED' ? 'warning' : 'neutral'}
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
                {attentionChecks.map(c => READINESS_GROUP_LABELS[c.group] ?? c.group).join(', ')}. Các mục này không chặn phê duyệt theo quy định hệ thống.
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
    </div>
  )
}
