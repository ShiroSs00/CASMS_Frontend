import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, DataTable, Empty, Field, Icon, Loading, Modal, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import type { DashboardPorts, DashboardTimelinePort } from './dashboard-ports'
import {
  getStaffManagerDashboard,
  listCruiseOfflineReviews,
  resolveDashboardOfflineReview,
  type OfflineReviewItemView,
  type StaffManagerCruiseItem,
  type StaffManagerDashboardView,
} from './dashboard-api'
import {
  cruiseStatusTone,
  formatCruiseStatusLabel,
  formatOfflineEventTypeLabel,
  formatOfflineReviewReasonLabel,
  formatVnDateTime,
  formatVnShortDateTime,
} from './dashboard-format'
import {
  getStaffCruisePhaseGroup,
  isActiveActivityImpactWarning,
  selectDefaultStaffCruise,
} from './dashboard-logic'
import {
  ActionRow,
  DashboardHeader,
  FactList,
  KpiTileStrip,
  PriorityAlertStrip,
  type KpiTileEntry,
} from './DashboardPrimitives'
import { CheckinProgressRing } from './DashboardCharts'
import styles from './Dashboard.module.css'

type StaffDashSnap = {
  reqKey: string
  data: StaffManagerDashboardView | null
  error: string | null
  staleNotice: string | null
}

type TimelineSnap = {
  key: string
  data: DashboardTimelinePort | null
  error: string | null
}

type ReviewsSnap = {
  key: string
  items: readonly OfflineReviewItemView[] | null
  error: string | null
}

export function StaffManagerOverviewView({ actorId, ports }: { actorId: string; ports: DashboardPorts }) {
  const navigate = useNavigate()
  const [reloadTick, setReloadTick] = useState(0)
  const [dashSnap, setDashSnap] = useState<StaffDashSnap | null>(null)

  const [selectedCruiseId, setSelectedCruiseId] = useState<string>('')
  const [timelineReloadTick, setTimelineReloadTick] = useState(0)
  const [timelineSnap, setTimelineSnap] = useState<TimelineSnap | null>(null)

  const [reviewsOpen, setReviewsOpen] = useState(false)
  const [reviewsReloadTick, setReviewsReloadTick] = useState(0)
  const [reviewsSnap, setReviewsSnap] = useState<ReviewsSnap | null>(null)
  const [resolveTarget, setResolveTarget] = useState<OfflineReviewItemView | null>(null)
  const [resolveAction, setResolveAction] = useState<'APPROVE_REPROCESS' | 'REJECT_CLOSE'>('APPROVE_REPROCESS')
  const [resolveNote, setResolveNote] = useState('')
  const [resolveBusy, setResolveBusy] = useState(false)
  const [resolveError, setResolveError] = useState<string | null>(null)
  const [resolveSuccess, setResolveSuccess] = useState<string | null>(null)

  const dashSeqRef = useRef(0)
  const timelineSeqRef = useRef(0)
  const reviewsSeqRef = useRef(0)

  const reqKey = `${actorId}|${reloadTick}`
  const sameActorDash = dashSnap && dashSnap.reqKey.startsWith(`${actorId}|`) ? dashSnap : null
  const loading = dashSnap?.reqKey !== reqKey
  const data = sameActorDash?.data ?? null
  const error = dashSnap?.reqKey === reqKey ? dashSnap.error : null
  const staleNotice = dashSnap?.reqKey === reqKey ? dashSnap.staleNotice : null

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++dashSeqRef.current

    getStaffManagerDashboard({ signal: controller.signal })
      .then(res => {
        if (controller.signal.aborted || seq !== dashSeqRef.current) return
        setDashSnap({ reqKey, data: res, error: null, staleNotice: null })
        setSelectedCruiseId(prev => {
          if (prev && res.cruises.some(c => c.cruiseId === prev)) return prev
          return selectDefaultStaffCruise(res.cruises)?.cruiseId ?? ''
        })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== dashSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const msg = err instanceof CleanCoreApiError ? err.message : 'Không thể tải tổng quan công việc trên chuyến.'
        setDashSnap({ reqKey, data: null, error: msg, staleNotice: null })
        setTimelineSnap(null)
        setReviewsSnap(null)
        setReviewsOpen(false)
      })

    return () => controller.abort()
  }, [reqKey])

  const cruisesList = useMemo(() => data?.cruises ?? [], [data])

  const selectedCruise: StaffManagerCruiseItem | null = useMemo(
    () => cruisesList.find(c => c.cruiseId === selectedCruiseId) ?? null,
    [cruisesList, selectedCruiseId],
  )

  const phaseGroup = selectedCruise ? getStaffCruisePhaseGroup(selectedCruise.status) : null

  const timelineKey = selectedCruise && selectedCruise.status === 'IN_PROGRESS'
    ? `${selectedCruise.cruiseId}|${timelineReloadTick}`
    : ''
  const timelineLoading = Boolean(timelineKey) && timelineSnap?.key !== timelineKey
  const timeline = timelineKey && timelineSnap?.key === timelineKey ? timelineSnap.data : null
  const timelineError = timelineKey && timelineSnap?.key === timelineKey ? timelineSnap.error : null

  const selectedCruiseIdForEffect = selectedCruise?.cruiseId ?? ''
  useEffect(() => {
    if (!timelineKey || !selectedCruiseIdForEffect) return
    const controller = new AbortController()
    const seq = ++timelineSeqRef.current

    ports.loadOperationalTimeline(selectedCruiseIdForEffect, controller.signal)
      .then(res => {
        if (controller.signal.aborted || seq !== timelineSeqRef.current) return
        setTimelineSnap({ key: timelineKey, data: res, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== timelineSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setTimelineSnap({
          key: timelineKey,
          data: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải lịch cập cảng của chuyến.',
        })
      })

    return () => controller.abort()
  }, [ports, selectedCruiseIdForEffect, timelineKey])

  const reviewsKey = reviewsOpen && selectedCruise
    ? `${selectedCruise.cruiseId}|${reviewsReloadTick}`
    : ''
  const reviewsLoading = Boolean(reviewsKey) && reviewsSnap?.key !== reviewsKey
  const reviews = reviewsKey && reviewsSnap?.key === reviewsKey ? reviewsSnap.items : null
  const reviewsError = reviewsKey && reviewsSnap?.key === reviewsKey ? reviewsSnap.error : null

  useEffect(() => {
    if (!reviewsKey || !selectedCruiseIdForEffect) return
    const controller = new AbortController()
    const seq = ++reviewsSeqRef.current

    listCruiseOfflineReviews({
      cruiseId: selectedCruiseIdForEffect,
      status: 'NEEDS_REVIEW',
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== reviewsSeqRef.current) return
        setReviewsSnap({ key: reviewsKey, items: res, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== reviewsSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setReviewsSnap({
          key: reviewsKey,
          items: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách bản ghi ngoại tuyến cần rà soát.',
        })
      })

    return () => controller.abort()
  }, [reviewsKey, selectedCruiseIdForEffect])

  // Phase-aware operational KPIs beside Check-in Ring: hide 0 usage/attendance metrics before departure
  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!selectedCruise) return []
    if (phaseGroup === 'PRE_DEPARTURE') {
      return [
        {
          id: 'not-checked-in',
          icon: 'users',
          label: 'Chưa làm thủ tục',
          value: String(selectedCruise.notCheckedInPassengers),
          caption: selectedCruise.notCheckedInPassengers > 0
            ? 'Khách dự kiến check-in tại bến'
            : 'Tất cả khách đã hoàn tất thủ tục',
          tone: selectedCruise.notCheckedInPassengers > 0 ? 'info' : 'success',
        },
        {
          id: 'confirmed-pax',
          icon: 'checkCheck',
          label: 'Khách đã xác nhận',
          value: String(selectedCruise.confirmedPassengers),
          caption: 'Sẵn sàng đối chiếu danh sách lên tàu',
          tone: 'neutral',
        },
        {
          id: 'offline-reviews',
          icon: 'clipboardList',
          label: 'Ngoại tuyến chờ rà soát',
          value: String(selectedCruise.openOfflineReviews),
          caption: selectedCruise.openOfflineReviews > 0 ? 'Bấm để mở danh sách xử lý' : 'Không còn bản ghi tồn',
          tone: selectedCruise.openOfflineReviews > 0 ? 'warning' : 'success',
          onClick: () => setReviewsOpen(true),
        },
      ]
    }
    return [
      {
        id: 'usage',
        icon: 'conciergeBell',
        label: 'Lượt dùng dịch vụ',
        value: String(selectedCruise.validUsageEvents),
        caption: 'Tính riêng với điểm danh hoạt động',
        tone: 'info',
      },
      {
        id: 'attendance',
        icon: 'checkCheck',
        label: 'Điểm danh hoạt động',
        value: String(selectedCruise.attendanceEvents),
        caption: 'Ghi nhận riêng, không cộng gộp',
        tone: 'neutral',
      },
      {
        id: 'offline-reviews',
        icon: 'clipboardList',
        label: 'Ngoại tuyến chờ rà soát',
        value: String(selectedCruise.openOfflineReviews),
        caption: selectedCruise.openOfflineReviews > 0 ? 'Bấm để mở danh sách xử lý' : 'Không còn bản ghi tồn',
        tone: selectedCruise.openOfflineReviews > 0 ? 'warning' : 'success',
        onClick: () => setReviewsOpen(true),
      },
    ]
  }, [phaseGroup, selectedCruise])

  const activeTimelineWarnings = useMemo(
    () => (timeline?.affectedActivities.filter(isActiveActivityImpactWarning) ?? []),
    [timeline],
  )

  function openPortWorkspace(cruiseId: string) {
    navigate('/staff', { state: { selectedCruiseId: cruiseId } })
  }

  async function handleResolveOfflineReview(e: FormEvent) {
    e.preventDefault()
    if (!selectedCruise || !resolveTarget || resolveBusy) return
    if (!resolveNote.trim()) {
      setResolveError('Vui lòng nhập ghi chú lý do xử lý bản ghi ngoại tuyến.')
      return
    }
    setResolveBusy(true)
    setResolveError(null)
    try {
      await resolveDashboardOfflineReview({
        cruiseId: selectedCruise.cruiseId,
        reviewId: resolveTarget.reviewId,
        action: resolveAction,
        note: resolveNote,
      })
      setResolveSuccess(
        resolveAction === 'APPROVE_REPROCESS'
          ? 'Đã chấp nhận xử lý lại bản ghi ngoại tuyến.'
          : 'Đã từ chối và đóng bản ghi ngoại tuyến.',
      )
      setResolveTarget(null)
      setResolveNote('')
      setReviewsReloadTick(t => t + 1)
      setReloadTick(t => t + 1)
    } catch (err) {
      setResolveError(err instanceof CleanCoreApiError ? err.message : 'Không thể xử lý bản ghi ngoại tuyến.')
    } finally {
      setResolveBusy(false)
    }
  }

  return (
    <div className={styles.dashboardRoot}>
      <DashboardHeader
        title="Công việc trên chuyến"
        subtitle={
          data
            ? `${data.assignedCruiseCount} chuyến được phân công · ${data.totalOpenOfflineReviews} bản ghi ngoại tuyến chờ rà soát`
            : 'Theo dõi thủ tục, lịch cảng và bản ghi ngoại tuyến theo chuyến phụ trách'
        }
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => {
          setReloadTick(t => t + 1)
          setTimelineReloadTick(t => t + 1)
        }}
        primaryAction={selectedCruise ? (
          <Button type="button" tone="primary" autoWidth onClick={() => openPortWorkspace(selectedCruise.cruiseId)}>
            <span>Vận hành chuyến</span>
            <Icon name="chevronRight" size={16} />
          </Button>
        ) : undefined}
      />

      {error && !data && (
        <Notice tone="error" title="Chưa thể tải tổng quan nhân sự chuyến">
          <p style={{ margin: '0 0 10px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && !data ? (
        <Loading label="Đang tải danh sách chuyến được phân công…" />
      ) : data && (
        data.cruises.length === 0 ? (
          <Empty title="Bạn chưa được phân công chuyến đi nào">
            Khi Quản lý vận hành phân công chuyến cho tài khoản của bạn, danh sách công việc sẽ hiển thị tại đây.
          </Empty>
        ) : (
          <>
            {/* Visible Assigned-Cruise Switcher (horizontal pills when <= 6, compact selector when > 6) */}
            {data.cruises.length <= 6 ? (
              <nav className={styles.cruiseChipStrip} aria-label="Chọn chuyến phụ trách">
                {data.cruises.map(c => {
                  const isActive = c.cruiseId === selectedCruiseId
                  return (
                    <button
                      key={c.cruiseId}
                      type="button"
                      className={`${styles.cruiseChipBtn} ${isActive ? styles.cruiseChipBtnActive : ''}`.trim()}
                      aria-current={isActive ? 'true' : undefined}
                      onClick={() => {
                        setSelectedCruiseId(c.cruiseId)
                        setReviewsOpen(false)
                      }}
                    >
                      <strong>{c.code}</strong>
                      <Badge label={formatCruiseStatusLabel(c.status)} tone={cruiseStatusTone(c.status)} />
                      {c.openOfflineReviews > 0 && (
                        <Badge label={`${c.openOfflineReviews} rà soát`} tone="warning" />
                      )}
                    </button>
                  )
                })}
              </nav>
            ) : (
              <section className={styles.compactFilterBar} aria-label="Chọn chuyến du thuyền phụ trách">
                <div className={styles.compactFilterPrimary}>
                  <div className={styles.compactFilterGroup} style={{ flex: '1 1 360px' }}>
                    <label htmlFor="staff-cruise-select" className={styles.filterLabel}>Chuyến phụ trách:</label>
                    <select
                      id="staff-cruise-select"
                      className={styles.compactSelect}
                      style={{ flex: '1 1 280px', maxWidth: 520 }}
                      value={selectedCruiseId}
                      onChange={e => {
                        setSelectedCruiseId(e.target.value)
                        setReviewsOpen(false)
                      }}
                    >
                      {data.cruises.map(c => (
                        <option key={c.cruiseId} value={c.cruiseId}>
                          {c.code} · {formatCruiseStatusLabel(c.status)} — {c.title}
                          {c.openOfflineReviews > 0 ? ` (${c.openOfflineReviews} cần rà soát)` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  {selectedCruise && (
                    <div className={styles.compactFilterGroup}>
                      <Badge label={formatCruiseStatusLabel(selectedCruise.status)} tone={cruiseStatusTone(selectedCruise.status)} />
                      {selectedCruise.openOfflineReviews > 0 && (
                        <Badge label={`${selectedCruise.openOfflineReviews} cần rà soát`} tone="warning" />
                      )}
                    </div>
                  )}
                </div>
              </section>
            )}

            {selectedCruise && (
              <>
                {/* Urgent Operational Alert Strip: Port Activity Conflicts > Pending Offline Sync Reviews */}
                {activeTimelineWarnings.length > 0 ? (
                  <PriorityAlertStrip
                    tone="warning"
                    title={`${activeTimelineWarnings.length} hoạt động bị ảnh hưởng bởi lịch cảng · ${selectedCruise.code}`}
                    description={`Ưu tiên rà soát ${activeTimelineWarnings[0].offeringName} và phối hợp cập nhật lịch dừng tại cảng.`}
                    primaryLabel="Mở vận hành chuyến"
                    onPrimary={() => openPortWorkspace(selectedCruise.cruiseId)}
                    secondaryAction={selectedCruise.openOfflineReviews > 0 ? (
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReviewsOpen(true)}>
                        Rà soát ngoại tuyến ({selectedCruise.openOfflineReviews})
                      </Button>
                    ) : undefined}
                  />
                ) : selectedCruise.openOfflineReviews > 0 ? (
                  <PriorityAlertStrip
                    tone="warning"
                    title={`Có ${selectedCruise.openOfflineReviews} bản ghi đồng bộ ngoại tuyến cần rà soát · ${selectedCruise.code}`}
                    description="Đối chiếu và chốt các bản ghi thủ tục hoặc điểm danh bị lệch thời điểm đồng bộ."
                    primaryLabel="Xử lý ngay"
                    onPrimary={() => setReviewsOpen(true)}
                  />
                ) : null}

                {/* Unified Command Row: Compact Check-in Ring (35%) + 3 Phase-Aware Operational KPIs (65%) */}
                <div className={styles.staffCommandGrid}>
                  <section className={styles.card} aria-label={`Tiến độ thủ tục đầu chuyến ${selectedCruise.code}`}>
                    <div className={styles.cardBody} style={{ height: '100%', alignContent: 'center' }}>
                      <CheckinProgressRing
                        compact
                        checkedIn={selectedCruise.checkedInPassengers}
                        confirmed={selectedCruise.confirmedPassengers}
                        cruiseCode={selectedCruise.code}
                      />
                    </div>
                  </section>

                  <KpiTileStrip entries={kpiEntries} layout="row3" ariaLabel={`Chỉ số vận hành chuyến ${selectedCruise.code}`} />
                </div>

                {phaseGroup === 'PRE_DEPARTURE' && (
                  <section className={styles.card} aria-label="Chuẩn bị thủ tục đầu chuyến">
                    <div className={styles.cardHeader}>
                      <div className={styles.cardTitleGroup}>
                        <h2 className={styles.cardTitle}>Chuẩn bị trước giờ khởi hành · {selectedCruise.code}</h2>
                        <p className={styles.cardSubtitle}>{selectedCruise.title}</p>
                      </div>
                      <Badge label={formatCruiseStatusLabel(selectedCruise.status)} tone={cruiseStatusTone(selectedCruise.status)} />
                    </div>
                    <div className={styles.cardBody}>
                      <Notice
                        tone={selectedCruise.confirmedPassengers > 0 && selectedCruise.notCheckedInPassengers === 0 ? 'success' : 'info'}
                        title={
                          selectedCruise.confirmedPassengers === 0
                            ? 'Chưa có hành khách xác nhận trên chuyến này'
                            : selectedCruise.notCheckedInPassengers > 0
                              ? `${selectedCruise.notCheckedInPassengers}/${selectedCruise.confirmedPassengers} hành khách sẽ làm thủ tục khi đến ngày khởi hành`
                              : 'Tất cả hành khách xác nhận đã hoàn tất thủ tục'
                        }
                      >
                        Mở không gian vận hành chuyến để theo dõi hải trình, chuẩn bị lịch dừng tại cảng và sẵn sàng cập nhật mốc thực tế khi chuyến khởi hành.
                      </Notice>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => openPortWorkspace(selectedCruise.cruiseId)}>
                          Mở không gian vận hành chuyến
                        </Button>
                        {selectedCruise.openOfflineReviews > 0 && (
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReviewsOpen(true)}>
                            Rà soát {selectedCruise.openOfflineReviews} bản ghi ngoại tuyến
                          </Button>
                        )}
                      </div>
                    </div>
                  </section>
                )}

                {phaseGroup === 'IN_PROGRESS' && (
                  <div className={styles.commandSplitGrid}>
                    <section className={styles.card} aria-label="Lịch dừng tại cảng">
                      <div className={styles.cardHeader}>
                        <div className={styles.cardTitleGroup}>
                          <h2 className={styles.cardTitle}>Điểm dừng &amp; giờ rời cảng · {selectedCruise.code}</h2>
                          <p className={styles.cardSubtitle}>{selectedCruise.title}</p>
                        </div>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => openPortWorkspace(selectedCruise.cruiseId)}>
                          Cập nhật tại cảng
                        </Button>
                      </div>

                      {timelineLoading ? (
                        <div className={styles.cardBody}>
                          <Loading label="Đang tải các điểm dừng tại cảng…" />
                        </div>
                      ) : timelineError ? (
                        <div className={styles.cardBody}>
                          <Notice tone="error" title="Chưa thể tải lịch cảng">
                            <p style={{ margin: '0 0 8px' }}>{timelineError}</p>
                            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setTimelineReloadTick(t => t + 1)}>
                              Thử lại
                            </Button>
                          </Notice>
                        </div>
                      ) : timeline ? (
                        timeline.stops.length === 0 ? (
                          <div className={styles.cardBody}>
                            <Empty title="Chưa có điểm dừng nào trong lịch trình chuyến">
                              Mở không gian vận hành chuyến để kiểm tra cấu hình hải trình.
                            </Empty>
                          </div>
                        ) : (() => {
                          const dockedStopId = timeline.stops.find(s => Boolean(s.actualArrivalAt) && !s.actualDepartureAt)?.stopId ?? null
                          const nextStopId = dockedStopId
                            ? null
                            : (timeline.stops.find(s => !s.actualDepartureAt)?.stopId ?? null)
                          return (
                            <div className={styles.timelineList}>
                              {timeline.stops.map(stop => {
                                const effectiveArrival = stop.actualArrivalAt ?? stop.estimatedArrivalAt ?? stop.plannedArrivalAt
                                const effectiveDeparture = stop.actualDepartureAt ?? stop.estimatedDepartureAt ?? stop.plannedDepartureAt
                                const delay = stop.actualDelayMinutes ?? stop.estimatedDelayMinutes
                                const isDocked = stop.stopId === dockedStopId
                                const isNext = stop.stopId === nextStopId
                                const isDone = Boolean(stop.actualDepartureAt)
                                return (
                                  <div
                                    key={stop.stopId}
                                    className={`${styles.timelineStop} ${isDocked ? styles.timelineStopCurrent : isNext ? styles.timelineStopNext : ''}`.trim()}
                                  >
                                    <div className={styles.timelineTime}>
                                      {formatVnShortDateTime(effectiveArrival)}
                                    </div>
                                    <div
                                      className={`${styles.timelineDot} ${isDone ? styles.timelineDotDone : delay && delay > 0 ? styles.timelineDotWarn : ''}`.trim()}
                                    />
                                    <div className={styles.timelineContent}>
                                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                                        <strong>Chặng {stop.seq} · {stop.portName ?? stop.portCode}</strong>
                                        {isDocked && <Badge label="Đang tại cảng" tone="info" />}
                                        {isNext && <Badge label="Điểm dừng kế tiếp" tone="warning" />}
                                        {isDone && <Badge label="Đã rời cảng" tone="success" />}
                                      </div>
                                      <span className={styles.tableCellSub}>
                                        Kế hoạch: {formatVnShortDateTime(stop.plannedArrivalAt)} – {formatVnShortDateTime(stop.plannedDepartureAt)}
                                      </span>
                                      <span className={styles.tableCellSub}>
                                        Giờ rời cảng (hiệu lực): <strong>{formatVnShortDateTime(effectiveDeparture)}</strong>
                                        {delay && delay > 0 ? ` · Lệch ${delay} phút` : ''}
                                      </span>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )
                        })()
                      ) : null}
                    </section>

                    <section className={styles.card} aria-label="Hoạt động bị ảnh hưởng và đồng bộ">
                      <div className={styles.cardHeader}>
                        <div className={styles.cardTitleGroup}>
                          <h2 className={styles.cardTitle}>Cảnh báo &amp; đồng bộ</h2>
                          <p className={styles.cardSubtitle}>Ảnh hưởng lịch cảng và bản ghi ngoại tuyến</p>
                        </div>
                      </div>
                      <div className={styles.cardBody}>
                        {!timeline ? (
                          <p className={styles.cardSubtitle}>
                            {timelineLoading ? 'Đang đối chiếu cảnh báo…' : 'Chưa thể kiểm tra ảnh hưởng của lịch cảng. Hãy thử tải lại.'}
                          </p>
                        ) : (() => {
                          const activeWarnings = timeline.affectedActivities.filter(isActiveActivityImpactWarning)
                          return activeWarnings.length > 0 ? (
                            <Notice tone="warning" title={`${activeWarnings.length} hoạt động bị ảnh hưởng bởi lịch cảng`}>
                              <ul style={{ margin: 0, paddingLeft: 18 }}>
                                {activeWarnings.map((w, i) => (
                                  <li key={w.windowId ?? `${w.offeringName}-${i}`}>
                                    <strong>{w.offeringName}</strong>:{' '}
                                    {(w.impactReason || `${formatVnShortDateTime(w.plannedStartsAt)} – ${formatVnShortDateTime(w.plannedEndsAt)}`)
                                      .replace(/ASM\/Staff Manager/gi, 'quản lý hoạt động và vận hành')}
                                  </li>
                                ))}
                              </ul>
                            </Notice>
                          ) : (
                            <Notice tone="info" title="Không có cảnh báo lệch giờ hoạt động">
                              Các hoạt động trên chuyến đang khớp lịch dừng tại cảng.
                            </Notice>
                          )
                        })()}
                      </div>
                      <div className={styles.rowList}>
                        <ActionRow
                          compact
                          eyebrow="Đồng bộ ngoại tuyến"
                          eyebrowTone={selectedCruise.openOfflineReviews > 0 ? 'warning' : 'info'}
                          title={`${selectedCruise.openOfflineReviews} bản ghi cần rà soát`}
                          subtitle="Xem loại sự kiện và xử lý các bản ghi thuộc phạm vi nhân sự chuyến."
                          badgeLabel={selectedCruise.openOfflineReviews > 0 ? 'Xử lý' : 'Đã sạch'}
                          badgeTone={selectedCruise.openOfflineReviews > 0 ? 'warning' : 'success'}
                          onClick={() => setReviewsOpen(true)}
                        />
                      </div>
                    </section>
                  </div>
                )}

                {phaseGroup === 'POST_TRIP' && (
                  <section className={styles.card} aria-label="Rà soát sau chuyến">
                    <div className={styles.cardHeader}>
                      <div className={styles.cardTitleGroup}>
                        <h2 className={styles.cardTitle}>Rà soát sau chuyến · {selectedCruise.code}</h2>
                        <p className={styles.cardSubtitle}>{selectedCruise.title} · Hoàn tất đối chiếu bản ghi ngoại tuyến còn tồn đọng</p>
                      </div>
                      <Badge
                        label={selectedCruise.openOfflineReviews > 0 ? `${selectedCruise.openOfflineReviews} cần rà soát` : 'Không còn bản ghi tồn'}
                        tone={selectedCruise.openOfflineReviews > 0 ? 'warning' : 'success'}
                      />
                    </div>
                    <div className={styles.cardBody}>
                      <FactList
                        items={[
                          { term: 'Trạng thái chuyến', value: formatCruiseStatusLabel(selectedCruise.status) },
                          { term: 'Hành khách làm thủ tục / xác nhận', value: `${selectedCruise.checkedInPassengers} / ${selectedCruise.confirmedPassengers}` },
                          { term: 'Lượt sử dụng dịch vụ hợp lệ', value: `${selectedCruise.validUsageEvents} lượt` },
                          { term: 'Lượt điểm danh hoạt động', value: `${selectedCruise.attendanceEvents} lượt` },
                        ]}
                      />
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReviewsOpen(true)}>
                          Mở danh sách bản ghi ngoại tuyến
                        </Button>
                        {selectedCruise.status !== 'CANCELLED' && (
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => openPortWorkspace(selectedCruise.cruiseId)}>
                            Xem vận hành chuyến
                          </Button>
                        )}
                      </div>
                    </div>
                  </section>
                )}
              </>
            )}
          </>
        )
      )}

      {reviewsOpen && selectedCruise && (
        <Modal
          variant="drawer"
          large
          protectChanges={Boolean(resolveTarget)}
          dirty={Boolean(resolveTarget && resolveNote.trim())}
          busy={resolveBusy}
          title={`Bản ghi ngoại tuyến cần rà soát · ${selectedCruise.code}`}
          description={
            reviews && reviews.length > 0
              ? reviews.some(item => item.eventType !== 'SERVICE_USAGE')
                ? 'Danh sách bản ghi chờ đối chiếu — bạn có thể xử lý các bản ghi thủ tục và điểm danh thuộc phạm vi nhân sự chuyến.'
                : 'Danh sách bản ghi chờ đối chiếu (chỉ xem đối với lượt dùng dịch vụ — do Quản lý vận hành hoặc Quản lý dịch vụ xử lý).'
              : 'Theo dõi các bản ghi ngoại tuyến cần đối chiếu trên chuyến này.'
          }
          onClose={() => { if (!resolveBusy) { setReviewsOpen(false); setResolveTarget(null); setResolveSuccess(null) } }}
          footer={
            <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={resolveBusy} onClick={() => { setReviewsOpen(false); setResolveTarget(null); setResolveSuccess(null) }}>
              Đóng
            </Button>
          }
        >
          <div className={styles.drawerBody}>
            {resolveSuccess && <Notice tone="success" title="Đã xử lý">{resolveSuccess}</Notice>}
            {reviewsLoading && <Loading label="Đang tải bản ghi ngoại tuyến cần rà soát…" />}
            {reviewsError && (
              <Notice tone="error" title="Chưa thể tải danh sách bản ghi ngoại tuyến">
                <p style={{ margin: '0 0 8px' }}>{reviewsError}</p>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReviewsReloadTick(t => t + 1)}>
                  Thử lại
                </Button>
              </Notice>
            )}
            {resolveTarget && (
              <form
                onSubmit={handleResolveOfflineReview}
                noValidate
                style={{
                  display: 'grid',
                  gap: 10,
                  padding: 14,
                  borderRadius: 10,
                  border: '1px solid var(--border-soft, #d5e0e4)',
                  background: 'var(--surface-warm, #f3ebdd)',
                }}
              >
                <strong>Xử lý bản ghi: {formatOfflineEventTypeLabel(resolveTarget.eventType)} ({formatVnDateTime(resolveTarget.occurredAt)})</strong>
                {resolveError && <Notice tone="error" title="Chưa thể lưu xử lý">{resolveError}</Notice>}
                {resolveTarget.legacyV34 && (
                  <Notice tone="warning" title="Bản ghi cũ không đủ dữ liệu xử lý lại">
                    Bản ghi này thiếu dữ liệu đối chiếu phiên bản mới nên chỉ cho phép từ chối và đóng.
                  </Notice>
                )}
                <Field htmlFor="resolve-offline-action" label="Quyết định xử lý *">
                  <select
                    id="resolve-offline-action"
                    value={resolveTarget.legacyV34 ? 'REJECT_CLOSE' : resolveAction}
                    onChange={e => setResolveAction(e.target.value as 'APPROVE_REPROCESS' | 'REJECT_CLOSE')}
                    disabled={resolveBusy || resolveTarget.legacyV34}
                  >
                    {!resolveTarget.legacyV34 && <option value="APPROVE_REPROCESS">Chấp nhận và xử lý lại</option>}
                    <option value="REJECT_CLOSE">Từ chối và đóng bản ghi</option>
                  </select>
                </Field>
                <Field htmlFor="resolve-offline-note" label="Ghi chú lý do xử lý (bắt buộc) *" hint={`${resolveNote.length} / 500 ký tự`}>
                  <textarea
                    id="resolve-offline-note"
                    rows={3}
                    maxLength={500}
                    value={resolveNote}
                    onChange={e => { setResolveNote(e.target.value); if (resolveError) setResolveError(null) }}
                    placeholder="Ghi rõ căn cứ đối chiếu tại quầy / trên tàu…"
                    disabled={resolveBusy}
                  />
                </Field>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Button type="submit" tone="primary" size="compact" autoWidth busy={resolveBusy}>
                    Lưu quyết định
                  </Button>
                  <Button type="button" tone="secondary" size="compact" autoWidth disabled={resolveBusy} onClick={() => { setResolveTarget(null); setResolveError(null) }}>
                    Hủy
                  </Button>
                </div>
              </form>
            )}
            {!reviewsLoading && reviews && (
              reviews.length === 0 ? (
                <Empty title="Không còn bản ghi ngoại tuyến cần rà soát">
                  Tất cả bản ghi ngoại tuyến của chuyến {selectedCruise.code} đã được xử lý hoặc chưa phát sinh ngoại lệ.
                </Empty>
              ) : (
                <DataTable
                  label="Danh sách bản ghi ngoại tuyến chờ rà soát"
                  compact
                  stickyLastColumn
                  headers={['Loại sự kiện', 'Thời điểm ghi nhận (VN)', 'Lý do cần đối chiếu', 'Ghi chú', 'Thao tác']}
                >
                  {reviews.map(item => (
                    <tr key={item.reviewId}>
                      <td><strong>{formatOfflineEventTypeLabel(item.eventType)}</strong></td>
                      <td>
                        <div className={styles.tableCellStack}>
                          <span>{formatVnDateTime(item.occurredAt)}</span>
                          {item.receivedAt && (
                            <span className={styles.tableCellSub}>Đồng bộ: {formatVnShortDateTime(item.receivedAt)}</span>
                          )}
                        </div>
                      </td>
                      <td>{formatOfflineReviewReasonLabel(item.reasonCode)}</td>
                      <td>{item.note || 'Không có ghi chú thêm'}</td>
                      <td>
                        {item.eventType === 'SERVICE_USAGE' ? (
                          <span className={styles.tableCellSub}>Do Quản lý vận hành / dịch vụ xử lý</span>
                        ) : (
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={resolveBusy}
                            onClick={() => {
                              setResolveTarget(item)
                              setResolveAction(item.legacyV34 ? 'REJECT_CLOSE' : 'APPROVE_REPROCESS')
                              setResolveNote('')
                              setResolveError(null)
                              setResolveSuccess(null)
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
