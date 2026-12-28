import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, DataTable, Empty, Icon, Loading, Modal, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import type { DashboardPorts, DashboardTimelinePort } from './dashboard-ports'
import {
  getStaffManagerDashboard,
  listCruiseOfflineReviews,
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
  DashboardFreshnessBar,
  DashboardTabs,
  FactList,
  KpiTileStrip,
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

  const dashSeqRef = useRef(0)
  const timelineSeqRef = useRef(0)
  const reviewsSeqRef = useRef(0)

  const reqKey = `${actorId}|${reloadTick}`
  const loading = dashSnap?.reqKey !== reqKey
  const data = dashSnap?.data ?? null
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

  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!selectedCruise) return []
    return [
      {
        id: 'checkin',
        icon: 'users',
        label: 'Thủ tục đầu chuyến',
        value: `${selectedCruise.checkedInPassengers} / ${selectedCruise.confirmedPassengers}`,
        caption: `${selectedCruise.notCheckedInPassengers} khách chưa làm thủ tục`,
        tone: selectedCruise.notCheckedInPassengers > 0 && phaseGroup === 'PRE_DEPARTURE' ? 'warning' : 'info',
      },
      {
        id: 'usage',
        icon: 'conciergeBell',
        label: 'Lượt dùng dịch vụ',
        value: String(selectedCruise.validUsageEvents),
        caption: 'Tính riêng với lượt điểm danh hoạt động',
        tone: 'info',
      },
      {
        id: 'attendance',
        icon: 'checkCheck',
        label: 'Lượt điểm danh hoạt động',
        value: String(selectedCruise.attendanceEvents),
        caption: 'Ghi nhận riêng, không cộng gộp lượt dịch vụ',
        tone: 'neutral',
      },
      {
        id: 'offline-reviews',
        icon: 'clipboardList',
        label: 'Cần rà soát ngoại tuyến',
        value: String(selectedCruise.openOfflineReviews),
        caption: selectedCruise.openOfflineReviews > 0 ? 'Bấm để xem bản ghi cần đối chiếu' : 'Không còn bản ghi chờ rà soát',
        tone: selectedCruise.openOfflineReviews > 0 ? 'warning' : 'success',
        onClick: () => setReviewsOpen(true),
      },
    ]
  }, [phaseGroup, selectedCruise])

  function openPortWorkspace(cruiseId: string) {
    navigate('/staff', { state: { selectedCruiseId: cruiseId } })
  }

  return (
    <div className={styles.dashboardRoot}>
      <div className={styles.pageTop}>
        <div className={styles.pageTitleBlock}>
          <h1 className={styles.pageTitle}>Công việc trên chuyến</h1>
          <p className={styles.pageSubtitle}>
            {data
              ? `${data.assignedCruiseCount} chuyến được phân công · Tổng ${data.totalOpenOfflineReviews} bản ghi ngoại tuyến chờ rà soát`
              : 'Theo dõi thủ tục, lịch cảng và bản ghi ngoại tuyến theo từng chuyến phụ trách'}
          </p>
        </div>
        {selectedCruise && (
          <div className={styles.headerControls}>
            <Button type="button" tone="primary" autoWidth onClick={() => openPortWorkspace(selectedCruise.cruiseId)}>
              <span>Mở không gian vận hành chuyến</span>
              <Icon name="chevronRight" size={16} />
            </Button>
          </div>
        )}
      </div>

      <DashboardFreshnessBar
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => setReloadTick(t => t + 1)}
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
            <DashboardTabs
              ariaLabel="Chọn chuyến được phân công"
              activeId={selectedCruiseId}
              onChange={id => {
                setSelectedCruiseId(id)
                setReviewsOpen(false)
              }}
              items={data.cruises.map(c => ({
                id: c.cruiseId,
                label: `${c.code} · ${formatCruiseStatusLabel(c.status)}`,
                count: c.openOfflineReviews > 0 ? c.openOfflineReviews : undefined,
              }))}
            />

            {selectedCruise && (
              <>
                <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel={`Chỉ số vận hành chuyến ${selectedCruise.code}`} />

                <section className={styles.card} aria-label={`Tiến độ thủ tục đầu chuyến ${selectedCruise.code}`}>
                  <div className={styles.cardBody}>
                    <CheckinProgressRing
                      checkedIn={selectedCruise.checkedInPassengers}
                      confirmed={selectedCruise.confirmedPassengers}
                      cruiseCode={selectedCruise.code}
                    />
                  </div>
                </section>

                {phaseGroup === 'PRE_DEPARTURE' && (
                  <div className={styles.pairGrid}>
                    <section className={styles.card} aria-label="Chuẩn bị thủ tục đầu chuyến">
                      <div className={styles.cardHeader}>
                        <div className={styles.cardTitleGroup}>
                          <h2 className={styles.cardTitle}>Ưu tiên trước giờ khởi hành</h2>
                          <p className={styles.cardSubtitle}>{selectedCruise.code} · {selectedCruise.title}</p>
                        </div>
                        <Badge label={formatCruiseStatusLabel(selectedCruise.status)} tone={cruiseStatusTone(selectedCruise.status)} />
                      </div>
                      <div className={styles.cardBody}>
                        <Notice
                          tone={selectedCruise.notCheckedInPassengers > 0 ? 'warning' : 'success'}
                          title={
                            selectedCruise.notCheckedInPassengers > 0
                              ? `Còn ${selectedCruise.notCheckedInPassengers} hành khách chưa làm thủ tục đầu chuyến`
                              : 'Tất cả hành khách xác nhận đã hoàn tất thủ tục'
                          }
                        >
                          Mở không gian vận hành chuyến để theo dõi hải trình, chuẩn bị lịch dừng tại cảng và sẵn sàng cập nhật mốc thực tế khi chuyến khởi hành.
                        </Notice>
                        <div>
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => openPortWorkspace(selectedCruise.cruiseId)}>
                            Mở màn vận hành chuyến
                          </Button>
                        </div>
                      </div>
                    </section>

                    <section className={styles.card} aria-label="Ghi nhận dịch vụ và ngoại tuyến">
                      <div className={styles.cardHeader}>
                        <div className={styles.cardTitleGroup}>
                          <h2 className={styles.cardTitle}>Theo dõi ghi nhận</h2>
                          <p className={styles.cardSubtitle}>Dữ liệu cập nhật khi chuyến đi bắt đầu vận hành</p>
                        </div>
                      </div>
                      <div className={styles.rowList}>
                        <ActionRow
                          title="Bản ghi ngoại tuyến cần rà soát"
                          subtitle={`${selectedCruise.openOfflineReviews} bản ghi đang chờ đối chiếu`}
                          badgeLabel={selectedCruise.openOfflineReviews > 0 ? 'Cần rà soát' : 'Đã sạch'}
                          badgeTone={selectedCruise.openOfflineReviews > 0 ? 'warning' : 'success'}
                          onClick={() => setReviewsOpen(true)}
                        />
                      </div>
                    </section>
                  </div>
                )}

                {phaseGroup === 'IN_PROGRESS' && (
                  <div className={styles.pairGrid}>
                    <section className={styles.card} aria-label="Lịch dừng tại cảng">
                      <div className={styles.cardHeader}>
                        <div className={styles.cardTitleGroup}>
                          <h2 className={styles.cardTitle}>Điểm dừng & giờ rời cảng</h2>
                          <p className={styles.cardSubtitle}>{selectedCruise.code} · {selectedCruise.title}</p>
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
                        ) : (
                        <div className={styles.timelineList}>
                          {timeline.stops.map(stop => {
                            const effectiveArrival = stop.actualArrivalAt ?? stop.estimatedArrivalAt ?? stop.plannedArrivalAt
                            const effectiveDeparture = stop.actualDepartureAt ?? stop.estimatedDepartureAt ?? stop.plannedDepartureAt
                            const delay = stop.actualDelayMinutes ?? stop.estimatedDelayMinutes
                            return (
                              <div key={stop.stopId} className={styles.timelineStop}>
                                <div className={styles.timelineTime}>
                                  {formatVnShortDateTime(effectiveArrival)}
                                </div>
                                <div
                                  className={`${styles.timelineDot} ${stop.actualDepartureAt ? styles.timelineDotDone : delay && delay > 0 ? styles.timelineDotWarn : ''}`.trim()}
                                />
                                <div className={styles.timelineContent}>
                                  <strong>Chặng {stop.seq} · {stop.portName ?? stop.portCode}</strong>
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
                      ) : null}
                    </section>

                    <section className={styles.card} aria-label="Hoạt động bị ảnh hưởng và đồng bộ">
                      <div className={styles.cardHeader}>
                        <div className={styles.cardTitleGroup}>
                          <h2 className={styles.cardTitle}>Theo dõi trong chuyến</h2>
                          <p className={styles.cardSubtitle}>Ảnh hưởng hoạt động và đồng bộ ngoại tuyến</p>
                        </div>
                      </div>
                      <div className={styles.cardBody}>
                        {!timeline ? (
                          <p className={styles.cardSubtitle}>
                            {timelineLoading ? 'Đang đối chiếu cảnh báo…' : 'Chưa thể kiểm tra ảnh hưởng của lịch cảng. Hãy thử tải lại lịch.'}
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
                            <Notice tone="info" title="Chưa ghi nhận cảnh báo lệch giờ hoạt động">
                              Chưa có hoạt động bị cảnh báo trong lần cập nhật này.
                            </Notice>
                          )
                        })()}
                      </div>
                      <div className={styles.rowList}>
                        <ActionRow
                          eyebrow="Đồng bộ ngoại tuyến"
                          eyebrowTone={selectedCruise.openOfflineReviews > 0 ? 'warning' : 'info'}
                          title={`${selectedCruise.openOfflineReviews} bản ghi ngoại tuyến cần rà soát`}
                          subtitle="Mở danh sách đọc để kiểm tra loại sự kiện, thời điểm ghi nhận và lý do cần đối chiếu."
                          badgeLabel={selectedCruise.openOfflineReviews > 0 ? 'Xem bản ghi' : 'Đã xử lý'}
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
                        <p className={styles.cardSubtitle}>Hoàn tất đối chiếu các bản ghi ngoại tuyến còn tồn đọng</p>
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
                          { term: 'Bản ghi ngoại tuyến chờ rà soát', value: `${selectedCruise.openOfflineReviews} bản ghi` },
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
          protectChanges={false}
          title={`Bản ghi ngoại tuyến cần rà soát · ${selectedCruise.code}`}
          description="Danh sách các sự kiện đang ở trạng thái chờ đối chiếu"
          onClose={() => setReviewsOpen(false)}
          footer={
            <Button type="button" tone="secondary" autoWidth onClick={() => setReviewsOpen(false)}>
              Đóng
            </Button>
          }
        >
          <div className={styles.drawerBody}>
            {reviewsLoading && <Loading label="Đang tải bản ghi ngoại tuyến cần rà soát…" />}
            {reviewsError && (
              <Notice tone="error" title="Chưa thể tải danh sách bản ghi ngoại tuyến">
                <p style={{ margin: '0 0 8px' }}>{reviewsError}</p>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReviewsReloadTick(t => t + 1)}>
                  Thử lại
                </Button>
              </Notice>
            )}
            {!reviewsLoading && reviews && (
              reviews.length === 0 ? (
                <Empty title="Không còn bản ghi ngoại tuyến cần rà soát">
                  Tất cả bản ghi ngoại tuyến của chuyến {selectedCruise.code} đã được xử lý hoặc chưa phát sinh ngoại lệ.
                </Empty>
              ) : (
                <DataTable
                  label="Danh sách bản ghi ngoại tuyến chờ rà soát"
                  headers={['Loại sự kiện', 'Thời điểm ghi nhận (VN)', 'Lý do cần đối chiếu', 'Ghi chú']}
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
