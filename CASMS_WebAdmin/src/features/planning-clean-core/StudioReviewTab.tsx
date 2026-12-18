import { useState, type FormEvent } from 'react'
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

export function StudioReviewTab({
  cruise,
  readiness,
  readinessError,
  departureReadiness,
  regulations = [],
  regulationsError,
  reviewHistory,
  actorMode,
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
  actorMode: 'cm' | 'asm' | 'ops'
  onReload?: () => void
  onNavigateSection: (section: StudioSectionKey) => void
  onMutated: (feedback: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [approveOpen, setApproveOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectReason, setRejectReason] = useState('')

  const canSubmit = actorMode === 'cm' && cruise.status === 'DRAFT'
  const canReviewOps = actorMode === 'ops' && cruise.status === 'PENDING_APPROVAL'
  const canControlSale = actorMode === 'ops' && cruise.status === 'APPROVED'

  async function handleAction(
    action: 'submit' | 'approve' | 'sale/open' | 'sale/suspend' | 'sale/close',
    successMessage: string,
  ) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await transitionCruiseLifecycle({ cruiseId: cruise.id, action, revision: cruise.revision })
      await onMutated(successMessage)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setError('Hồ sơ chuyến đã thay đổi phiên bản. Hệ thống đã tải lại dữ liệu mới nhất — vui lòng rà soát trước khi thực hiện lại.')
        await onMutated('Đã tải lại hồ sơ phiên bản mới nhất.')
      } else {
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể thực hiện thao tác trạng thái chuyến.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleRejectSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!rejectReason.trim()) {
      setError('Vui lòng nhập lý do trả lại bản nháp để người lập kế hoạch biết cần chỉnh sửa nội dung nào.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await transitionCruiseLifecycle({
        cruiseId: cruise.id,
        action: 'reject',
        revision: cruise.revision,
        reason: rejectReason,
      })
      setRejectOpen(false)
      setRejectReason('')
      await onMutated('Đã trả lại kế hoạch về trạng thái Bản nháp kèm lý do cụ thể.')
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể trả lại kế hoạch.')
    } finally {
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

  return (
    <div className={styles.stack}>
      {error && <Notice tone="error" title="Thao tác chưa hoàn tất">{error}</Notice>}

      {/* Sub-prompt F: Role-specific Executive Decision / Action Header */}
      {actorMode === 'ops' ? (
        <Panel title="Quyết định phê duyệt & điều khiển mở bán (Quản lý vận hành)">
          <div className={styles.stack}>
            <div className={styles.availabilityBanner}>
              <div className={styles.stack} style={{ gap: 4 }}>
                <div className={styles.actionRow}>
                  <Badge
                    label={CRUISE_STATUS_LABELS[cruise.status]}
                    tone={cruise.status === 'APPROVED' ? 'success' : cruise.status === 'PENDING_APPROVAL' ? 'warning' : 'neutral'}
                  />
                  <Badge label={`Bán: ${SALE_STATE_LABELS[cruise.saleState]}`} tone={cruise.saleState === 'OPEN' ? 'success' : 'neutral'} />
                  {SALE_CONTROL_LABELS[cruise.saleControl] !== SALE_STATE_LABELS[cruise.saleState] && (
                    <span className={styles.metaText}>Điều khiển: {SALE_CONTROL_LABELS[cruise.saleControl]}</span>
                  )}
                </div>
                <span className={styles.metaText}>
                  {readiness
                    ? `${readiness.blockers.length} điểm chặn · ${warningCount} lưu ý (không tự chặn duyệt) · ${unknownCount} mục chưa có thông tin`
                    : 'Đang tổng hợp trạng thái sẵn sàng…'}
                </span>
              </div>

              {canReviewOps && (
                <div className={styles.actionRow}>
                  <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => { setError(null); setRejectOpen(true) }}>
                    Trả hồ sơ
                  </Button>
                  <Button
                    type="button"
                    tone="primary"
                    autoWidth
                    busy={busy}
                    disabled={!readiness || !readiness.approvalReady}
                    onClick={() => { setError(null); setApproveOpen(true) }}
                  >
                    Phê duyệt kế hoạch
                  </Button>
                </div>
              )}

              {canControlSale && (
                <div className={styles.actionRow}>
                  {cruise.saleControl !== 'OPEN' && cruise.saleControl !== 'CLOSED' && (
                    <Button type="button" tone="primary" autoWidth busy={busy} onClick={() => void handleAction('sale/open', 'Đã mở bán chuyến du thuyền.')}>
                      Mở bán chuyến
                    </Button>
                  )}
                  {cruise.saleControl === 'OPEN' && (
                    <Button type="button" tone="secondary" autoWidth busy={busy} onClick={() => void handleAction('sale/suspend', 'Đã tạm dừng bán chuyến du thuyền.')}>
                      Tạm dừng bán
                    </Button>
                  )}
                  {cruise.saleControl !== 'CLOSED' && (
                    <Button type="button" tone="danger" autoWidth busy={busy} onClick={() => void handleAction('sale/close', 'Đã đóng bán chuyến du thuyền.')}>
                      Đóng bán
                    </Button>
                  )}
                </div>
              )}
            </div>
            {canControlSale && (
              <p className={styles.metaText} style={{ margin: 0 }}>
                Phê duyệt kế hoạch không tự động mở bán. Bản chụp hải trình đã phê duyệt được khóa cố định và không bị thay đổi khi tốc độ tàu master cập nhật. Quản lý vận hành chủ động mở bán, tạm dừng hoặc đóng bán độc lập.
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
            {cruise.latestReviewEvent?.decision === 'REJECTED' && cruise.latestReviewEvent.reason && cruise.status === 'DRAFT' && (
              <Notice tone="warning" title="Hồ sơ đã bị trả lại — cần điều chỉnh trước khi gửi lại">
                <p style={{ margin: '4px 0 0' }}><strong>Lý do trả lại:</strong> {cruise.latestReviewEvent.reason}</p>
              </Notice>
            )}
            <div className={styles.availabilityBanner}>
              <div className={styles.stack} style={{ gap: 4 }}>
                <strong>
                  {readiness
                    ? (readiness.planningReady
                        ? 'Hồ sơ đã đạt đủ điều kiện lập kế hoạch để gửi phê duyệt'
                        : `Còn ${readiness.blockers.length} điểm cần hoàn thiện trước khi gửi duyệt`)
                    : readinessError
                      ? 'Chưa thể xác minh điều kiện gửi duyệt do lỗi tải dữ liệu'
                      : 'Đang kiểm tra điều kiện gửi duyệt…'}
                </strong>
                <span className={styles.metaText}>
                  Trạng thái hiện tại: {CRUISE_STATUS_LABELS[cruise.status]}
                  {readiness ? ` · ${warningCount} lưu ý tham khảo (không chặn gửi duyệt)` : ''}
                </span>
              </div>
              {canSubmit && (
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  busy={busy}
                  disabled={!readiness || !readiness.planningReady}
                  onClick={() => void handleAction('submit', 'Đã gửi hồ sơ kế hoạch chuyến du thuyền sang Quản lý vận hành phê duyệt.')}
                >
                  Gửi phê duyệt kế hoạch
                </Button>
              )}
            </div>
          </div>
        </Panel>
      )}

      {/* Batch 01C: Explicit readiness load error (never masked as 0 blockers) */}
      {!readiness && readinessError && (
        <Notice tone="error" title="Không tải được trạng thái sẵn sàng của hồ sơ">
          <div className={styles.cardHeaderRow}>
            <span>{readinessError} Các thao tác gửi duyệt và phê duyệt tạm khóa cho đến khi dữ liệu được xác minh.</span>
            {onReload && (
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReload}>
                Tải lại
              </Button>
            )}
          </div>
        </Notice>
      )}

      {/* UXF-05/06 & TASK 05: All 6 readiness flags strictly separated, business-task language */}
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
                <span className={styles.kpiLabel}>Trạng thái mở bán</span>
                <span className={styles.kpiValue}>
                  <Badge label={readiness.sellable ? 'Đang mở bán' : SALE_STATE_LABELS[readiness.saleState]} tone={readiness.sellable ? 'success' : 'neutral'} />
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Sẵn sàng thanh toán</span>
                <span className={styles.kpiValue}>
                  <Badge label={readiness.transactionReady ? 'Sẵn sàng thanh toán' : 'Chưa sẵn sàng thanh toán'} tone={readiness.transactionReady ? 'success' : 'neutral'} />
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
                  Tàu chưa hoàn tất kiểm tra trước khởi hành. Bạn vẫn có thể phê duyệt kế hoạch nếu các điều kiện khác đã đáp ứng.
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

            {readiness.blockers.length > 0 && (
              <Notice tone="error" title={`Còn ${readiness.blockers.length} điểm chặn cần xử lý`}>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {readiness.blockers.map((b, idx) => (
                    <li key={`${b.code}-${idx}`}>{b.message}</li>
                  ))}
                </ul>
              </Notice>
            )}

            {/* 13 Readiness Checks Grouped by Task Domain with exact contextual section links */}
            {([
              { title: 'Hải trình & thời tiết', keys: ['ROUTE_AND_ITINERARY', 'PORT_AND_SHORE_WINDOW', 'WEATHER_REFERENCE'], section: 'itinerary' as const, asmAllowed: false },
              { title: 'Nguồn lực & chương trình', keys: ['ACTIVITY_AND_SERVICE', 'SUPPLIER_CONTRACT_AND_RATE', 'RENTAL_TEAMS'], section: 'program' as const, asmAllowed: true },
              { title: 'Gói nghỉ dưỡng, giá & chi phí', keys: ['CABIN_AND_PRICING', 'PACKAGE_CAPACITY', 'COST_COMPLETENESS'], section: 'pricing-economics' as const, asmAllowed: true },
              { title: 'Tàu, quy định & sẵn sàng vận hành', keys: ['SHIP_AND_ASSIGNMENT', 'REGULATIONS', 'DEPARTURE_INSPECTION', 'PAYMENT_READINESS'], section: 'ship-time' as const, asmAllowed: false },
            ]).map(domain => {
              const domainChecks = readiness.checks.filter(c => domain.keys.includes(c.group))
              if (domainChecks.length === 0) return null
              const canJump = cruise.status === 'DRAFT' && (actorMode === 'cm' || (actorMode === 'asm' && domain.asmAllowed))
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

      {/* Batch 02H: Cruise Regulations (actual title, version, scope & body from GET /cruises/{id}/regulations) */}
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
                    {reg.scopeKind && <Badge label={reg.scopeKind} tone="neutral" />}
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
        {reviewHistory.length === 0 ? (
          <Empty title="Chưa có lịch sử gửi duyệt hoặc phê duyệt nào" />
        ) : (
          <div className={styles.timelineEventList}>
            {reviewHistory.map(ev => (
              <div key={ev.id} className={styles.timelineEventItem}>
                <div className={styles.cardHeaderRow}>
                  <Badge
                    label={REVIEW_DECISION_LABELS[ev.decision] ?? ev.decision}
                    tone={ev.decision === 'APPROVED' ? 'success' : ev.decision === 'REJECTED' ? 'error' : 'neutral'}
                  />
                  <span className={styles.metaText}>
                    {formatVnDateTime(ev.createdAt)} · Phiên bản #{ev.reviewedRevision}
                  </span>
                </div>
                {ev.reason && <div style={{ fontSize: '0.875rem' }}><strong>Lý do:</strong> {ev.reason}</div>}
                <div className={styles.metaText}>
                  Mã tài khoản thực hiện: {ev.actorUserId.slice(0, 8)}…
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* OPS Approve Confirmation Modal (explains snapshot freeze & independent sale control) */}
      {approveOpen && (
        <Modal
          title="Xác nhận phê duyệt kế hoạch chuyến"
          onClose={() => { if (!busy) setApproveOpen(false) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setApproveOpen(false)}>
                Quay lại
              </Button>
              <Button
                type="button"
                tone="primary"
                autoWidth
                busy={busy}
                onClick={async () => {
                  setApproveOpen(false)
                  await handleAction('approve', 'Đã phê duyệt kế hoạch chuyến du thuyền. Bản chụp đã được khóa; trạng thái bán vẫn độc lập và chưa tự động mở bán.')
                }}
              >
                Xác nhận phê duyệt
              </Button>
            </div>
          }
        >
          <div className={styles.stack}>
            <p style={{ margin: 0 }}>
              Khi phê duyệt, hệ thống sẽ <strong>khóa bản chụp kế hoạch hiện tại</strong> (hải trình, đội ngũ thuê ngoài, chương trình hoạt động, gói nghỉ dưỡng và bảng giá) để làm căn cứ mở bán và vận hành.
            </p>
            <p className={styles.metaText} style={{ margin: 0 }}>
              Lưu ý: Phê duyệt không tự động mở bán chuyến. Sau khi phê duyệt, bạn có thể chủ động chọn <strong>Mở bán chuyến</strong> khi sẵn sàng.
            </p>
            {attentionChecks.length > 0 && (
              <Notice tone="warning" title={`Hồ sơ đang có ${attentionChecks.length} mục lưu ý / chờ bổ sung`}>
                {attentionChecks.map(c => READINESS_GROUP_LABELS[c.group] ?? c.group).join(', ')}. Các mục này không chặn phê duyệt theo quy định hệ thống.
              </Notice>
            )}
          </div>
        </Modal>
      )}

      {/* OPS Reject Modal (mandatory reason) */}
      {rejectOpen && (
        <Modal
          title="Trả hồ sơ về trạng thái Bản nháp"
          onClose={() => { if (!busy) setRejectOpen(false) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setRejectOpen(false)}>Hủy</Button>
              <Button type="submit" form="cc-reject-form" tone="primary" autoWidth busy={busy}>Xác nhận trả hồ sơ</Button>
            </div>
          }
        >
          <form id="cc-reject-form" className={styles.formStack} onSubmit={handleRejectSubmit} noValidate>
            <Field htmlFor="rej-reason" label="Lý do trả lại (bắt buộc) *">
              <textarea
                id="rej-reason"
                rows={3}
                value={rejectReason}
                onChange={e => setRejectReason(e.target.value)}
                placeholder="Ghi rõ mục cần điều chỉnh về hải trình, chương trình, giá phòng hoặc dự toán…"
              />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
