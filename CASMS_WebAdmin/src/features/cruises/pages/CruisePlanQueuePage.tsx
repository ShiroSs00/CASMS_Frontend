import { OperationsPlanningTasks } from '../components/OperationsPlanningTasks'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { domainStatus } from '@/shared/i18n/business-copy'
import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Icon, Loading, Modal, Notice, PageHeader, Panel, Tabs } from '@/shared/ui'
import { mainflowApi, type PlanView } from '../api/mainflow-api'
import { saleTermsApi, type SaleTermsSetup } from '../api/sale-terms'
import { CruiseShipTag, ShipHullIcon } from '../components/CruiseShipTag'
import { CruiseFrame } from '../components/CruiseUI'
import { DepartureSaleTerms } from '../components/DepartureSaleTerms'
import { SubmittedPreparationGroups, type SubmittedGroupItem } from '../components/SubmittedPreparationGroups'
import {
  collectShipOptions,
  groupItemsByShip,
  shipDisplayName,
  shipGroupKey,
} from '../model/ship-grouping'
import styles from '../components/Cruises.module.css'

import { planQueueConditions, queueCount, queueSelection, type QueueMode } from '../model/operations-queue'
type FilterKey = 'pending' | 'reviewed' | 'returned'
type SortKey = 'newest' | 'oldest' | 'ship' | 'code'
type ReadinessFilter = 'ALL' | 'CLEAN' | 'HAS_BLOCKERS'
type TimeWindowFilter = 'ALL' | '24H' | '7D' | '30D'

const filterOrder: FilterKey[] = ['pending', 'reviewed', 'returned']
const filterLabels: Record<FilterKey, string> = {
  pending: 'Chờ xét duyệt',
  reviewed: 'Đã xét duyệt',
  returned: 'Trả bổ sung',
}

function matchesFilter(plan: PlanView, key: FilterKey) {
  if (key === 'pending') return plan.planStatus === 'SUBMITTED'
  if (key === 'returned') return plan.planStatus === 'REVISION_REQUESTED'
  return plan.planStatus === 'APPROVED' || plan.planStatus === 'REJECTED'
}

function statusTone(status: PlanView['planStatus']): 'neutral' | 'success' | 'warning' | 'info' | 'error' {
  if (status === 'APPROVED') return 'success'
  if (status === 'REJECTED') return 'error'
  if (status === 'SUBMITTED' || status === 'REVISION_REQUESTED') return 'warning'
  return 'neutral'
}

export function CruisePlanQueuePage() {
  const access = useSessionAccess()
  const allowed = access.roles.includes('OPERATIONS_MANAGER') && access.has('CRUISE_READ')
  const canConfirmGroups = allowed && access.has('CRUISE_PREPARATION_CONFIRM')
  const canSetFees = allowed && access.has('CRUISE_PRICING_APPROVE')

  const [searchParams, setSearchParams] = useSearchParams()
  const { mode: resolvedMode, filter } = queueSelection(searchParams)

  const query = useReadQuery(
    `received-plans:${access.userId}:${allowed}`,
    useCallback(signal => (allowed ? mainflowApi.queue(signal, true) : Promise.resolve(null)), [allowed]),
  )
  const shouldLoadGroups = canConfirmGroups
  const groupsQuery = useReadQuery(
    `submitted-groups-overview:${access.userId}:${shouldLoadGroups}`,
    useCallback(
      signal => (shouldLoadGroups ? apiRequest<SubmittedGroupItem[]>('/cruise-preparation-reviews', { signal }) : Promise.resolve(null)),
      [shouldLoadGroups],
    ),
  )
  const shouldLoadFees = canSetFees
  const requests = useReadQuery(
    `sale-terms-requests:${access.userId}:${shouldLoadFees}`,
    useCallback(signal => (shouldLoadFees ? saleTermsApi.setupRequests(signal) : Promise.resolve(null)), [shouldLoadFees]),
  )
  const retryPlans = query.retry
  const retryGroups = groupsQuery.retry
  const retryFees = requests.retry
  useEffect(() => {
    if (!allowed) return
    const refreshQueues = () => {
      retryPlans()
      if (canConfirmGroups) retryGroups()
      if (canSetFees) retryFees()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshQueues()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', refreshQueues)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', refreshQueues)
    }
  }, [allowed, canConfirmGroups, canSetFees, retryPlans, retryGroups, retryFees])
  const [selected, setSelected] = useState<SaleTermsSetup | null>(null)
  const [saved, setSaved] = useState('')
  const selectMode = (next: QueueMode) => {
    const q = new URLSearchParams(searchParams)
    q.set('mode', next)
    setSearchParams(q, { replace: true })
  }
  const selectFilter = (next: FilterKey) => {
    setShipFilter('ALL')
    setPage(1)
    const q = new URLSearchParams(searchParams)
    q.set('mode', 'tour-dossiers')
    q.set('filter', next)
    setSearchParams(q, { replace: true })
  }
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [shipFilter, setShipFilter] = useState('ALL')
  const [groupByShip, setGroupByShip] = useState(false)
  const [search, setSearch] = useState('')
  const [senderFilter, setSenderFilter] = useState('ALL')
  const [readinessFilter, setReadinessFilter] = useState<ReadinessFilter>('ALL')
  const [timeWindow, setTimeWindow] = useState<TimeWindowFilter>('ALL')
  const [sortBy, setSortBy] = useState<SortKey>('oldest')
  const [feeShipFilter, setFeeShipFilter] = useState('ALL')
  const [pageSize, setPageSize] = useState(20)
  const [page, setPage] = useState(1)

  const allPlans = useMemo(() => query.data ?? [], [query.data])
  const allGroups = useMemo(() => groupsQuery.data ?? [], [groupsQuery.data])
  const feeRequests = useMemo(() => requests.data ?? [], [requests.data])

  const pendingPlansCount = useMemo(() => allPlans.filter(p => p.planStatus === 'SUBMITTED').length, [allPlans])
  const pendingGroupsCount = useMemo(() => allGroups.filter(g => g.status === 'SUBMITTED').length, [allGroups])
  const pendingFeesCount = feeRequests.length

  const queueTabs = (() => {
    const items: { id: QueueMode; label: string; icon: 'tour' | 'groups' | 'fees'; badge: string; pending: boolean }[] = [
      {
        id: 'tour-dossiers',
        label: 'Kế hoạch chuyến',
        icon: 'tour',
        badge: queueCount(query.data, query.loading, query.error, pendingPlansCount, 'chờ xét duyệt'),
        pending: pendingPlansCount > 0,
      },
    ]
    if (canConfirmGroups) {
      items.push({id: 'planning-tasks',label:'Trả khách và quy định',icon:'tour',badge:'',pending:false})
      items.push({
        id: 'section-groups',
        label: 'Chuẩn bị theo bộ phận',
        icon: 'groups',
        badge: queueCount(groupsQuery.data, shouldLoadGroups && groupsQuery.loading, groupsQuery.error, pendingGroupsCount, 'chờ xác nhận'),
        pending: pendingGroupsCount > 0,
      })
    }
    if (canSetFees) {
      items.push({
        id: 'port-fees',
        label: 'Thuế và phí cảng',
        icon: 'fees',
        badge: queueCount(requests.data, shouldLoadFees && requests.loading, requests.error, pendingFeesCount, 'yêu cầu'),
        pending: pendingFeesCount > 0,
      })
    }
    return items
  })()

  // Default to primary cruise dossier review queue unless user explicitly picks another permitted tab via URL/click
  const activeMode: QueueMode = queueTabs.some(tab => tab.id === resolvedMode)
    ? resolvedMode
    : (queueTabs[0]?.id ?? 'tour-dossiers')

  const tabPlans = useMemo(() => allPlans.filter(plan => matchesFilter(plan, filter)), [allPlans, filter])
  const shipOptions = useMemo(() => collectShipOptions(tabPlans), [tabPlans])
  const feeShipOptions = useMemo(() => collectShipOptions(feeRequests), [feeRequests])
  const filteredFeeRequests = useMemo(
    () => (feeShipFilter === 'ALL' ? feeRequests : feeRequests.filter(item => shipGroupKey(item.shipName) === feeShipFilter)),
    [feeRequests, feeShipFilter],
  )

  const senderOptions = useMemo(() => {
    const set = new Set<string>()
    for (const plan of allPlans) {
      if (plan.submittedByName) set.add(plan.submittedByName)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'))
  }, [allPlans])

  const normalizedSearch = search.trim().toLowerCase()

  const filteredPlans = useMemo(() => {
    const matched = tabPlans.filter(plan => {
      if (shipFilter !== 'ALL' && shipGroupKey(plan.shipName) !== shipFilter) return false
      if (senderFilter !== 'ALL' && (plan.submittedByName ?? '') !== senderFilter) return false

      const blockerCount = planQueueConditions(plan).length
      if (readinessFilter === 'CLEAN' && blockerCount > 0) return false
      if (readinessFilter === 'HAS_BLOCKERS' && blockerCount === 0) return false

      if (timeWindow !== 'ALL') {
        const submittedMs = plan.submittedAt ? Date.parse(plan.submittedAt) : 0
        const windowMs =
          timeWindow === '24H'
            ? 24 * 3600 * 1000
            : timeWindow === '7D'
              ? 7 * 24 * 3600 * 1000
              : 30 * 24 * 3600 * 1000
        if (!submittedMs || nowMs - submittedMs > windowMs) return false
      }

      if (!normalizedSearch) return true
      return [plan.shipName ?? '', plan.cruiseName ?? '', plan.cruiseCode, plan.submittedByName ?? '', plan.reason ?? '']
        .join(' ')
        .toLowerCase()
        .includes(normalizedSearch)
    })

    return [...matched].sort((a, b) => {
      if (sortBy === 'ship') {
        const shipCmp = shipDisplayName(a.shipName).localeCompare(shipDisplayName(b.shipName), 'vi')
        if (shipCmp !== 0) return shipCmp
      }
      if (sortBy === 'code') {
        return a.cruiseCode.localeCompare(b.cruiseCode, 'vi')
      }
      const timeA = a.submittedAt ? Date.parse(a.submittedAt) : 0
      const timeB = b.submittedAt ? Date.parse(b.submittedAt) : 0
      return sortBy === 'oldest' ? timeA - timeB : timeB - timeA
    })
  }, [nowMs, tabPlans, shipFilter, senderFilter, readinessFilter, timeWindow, normalizedSearch, sortBy])

  const totalPages = Math.max(1, Math.ceil(filteredPlans.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const startIndex = (safePage - 1) * pageSize
  const pagedPlans = filteredPlans.slice(startIndex, startIndex + pageSize)
  const groupedPagedPlans = useMemo(() => groupItemsByShip(pagedPlans), [pagedPlans])
  const hasActiveFilters = Boolean(
    normalizedSearch || shipFilter !== 'ALL' || senderFilter !== 'ALL' || readinessFilter !== 'ALL' || timeWindow !== 'ALL',
  )

  const resetFilters = () => {
    setShipFilter('ALL')
    setSearch('')
    setSenderFilter('ALL')
    setReadinessFilter('ALL')
    setTimeWindow('ALL')
    setPage(1)
  }

  const renderPlanRow = (plan: PlanView) => {
    const blockerCount = planQueueConditions(plan).length
    const revNumber = plan.submittedRevision ?? plan.revision
    return (
      <tr key={plan.cruiseId}>
        <td>
          <CruiseShipTag shipName={plan.shipName} />
        </td>
        <td>
          <div className={styles.queuePrimaryCell}>
            <strong>{plan.cruiseName?.trim() || plan.cruiseCode}</strong>
            <div className={styles.queueMetaRow}>
              <span className={styles.queueCodeBadge}>
                {plan.cruiseCode} · Bản #{revNumber}
              </span>
              {plan.departureDatetime && (
                <span className={styles.queueDepDate}>Khởi hành: {journeyTime(plan.departureDatetime)}</span>
              )}
            </div>
          </div>
        </td>
        <td>
          <div className={styles.queuePrimaryCell}>
            <strong>{({ cruise_manager: 'Quản lý lịch trình', operations_manager: 'Quản lý vận hành', ops_manager: 'Quản lý vận hành', activity_manager: 'Quản lý dịch vụ & hoạt động', ship_manager: 'Quản lý tàu', hr_manager: 'Quản lý nhân sự', admin: 'Quản trị viên' } as Record<string, string>)[(plan.submittedByName ?? '').toLowerCase()] ?? (plan.submittedByName ?? '—')}</strong>
            <span className={styles.queueTime}>
              {plan.submittedAt ? journeyTime(plan.submittedAt) : '—'}
            </span>
          </div>
        </td>
        <td>
          <div className={styles.queueStatusStack}>
            <div className={styles.queueStatusBadges}>
              <Badge
                label={domainStatus('cruise.plan', plan.planStatus)}
                tone={statusTone(plan.planStatus)}
              />
              {plan.staffingApproval && (
                <Badge
                  label={
                    plan.staffingApproval.status === 'OPS_APPROVED'
                      ? 'Nhân sự: Quản lý vận hành đã duyệt'
                      : plan.staffingApproval.status === 'PLANNER_CONFIRMED' || plan.staffingApproval.status === 'HR_APPROVED'
                        ? 'Nhân sự: Chờ Quản lý vận hành duyệt'
                        : 'Nhân sự: Chưa sẵn sàng'
                  }
                  tone={
                    plan.staffingApproval.status === 'OPS_APPROVED'
                      ? 'success'
                      : plan.staffingApproval.status === 'PLANNER_CONFIRMED' || plan.staffingApproval.status === 'HR_APPROVED'
                        ? 'info'
                        : 'warning'
                  }
                />
              )}
              {blockerCount === 0 ? (
                <span className={styles.queueConditionText}>Sẵn sàng duyệt</span>
              ) : (
                <span className={styles.queueConditionText}>Còn {blockerCount} điều kiện</span>
              )}
            </div>
            {plan.reason && <span className={styles.muted}>{plan.planStatus === 'REVISION_REQUESTED' ? 'Nội dung cần bổ sung' : plan.planStatus === 'REJECTED' ? 'Lý do từ chối' : 'Ghi nhận quyết định'}: {plan.reason}</span>}
          </div>
        </td>
        <td className={styles.queueActionCell}>
          <ButtonLink
            tone={filter === 'pending' && blockerCount === 0 ? 'primary' : 'secondary'}
            size="compact"
            autoWidth
            to={`/operations/reviews/${encodeURIComponent(plan.cruiseId)}?work=review&step=review&section=overview`}
          >
            {filter === 'pending' ? 'Xét duyệt' : 'Xem kế hoạch'}
          </ButtonLink>
        </td>
      </tr>
    )
  }

  function refreshAll() {
    setNowMs(Date.now())
    query.retry()
    if (canConfirmGroups) groupsQuery.retry()
    if (canSetFees) requests.retry()
  }

  return (
    <CruiseFrame>
      <div className={styles.content}>
        <PageHeader
          title="Xét duyệt và kiểm soát chuyến"
          actions={
            allowed ? (
              <Button tone="secondary" size="compact" onClick={refreshAll}>
                <span>Làm mới dữ liệu</span>
              </Button>
            ) : undefined
          }
        />

        {access.status === 'loading' ? <Loading label="Đang kiểm tra quyền xét duyệt…" /> : access.status === 'error' ? <Notice title="Chưa kiểm tra được quyền truy cập" tone="error"><p>{access.error}</p><Button tone="secondary" onClick={access.retry}>Kiểm tra lại quyền</Button></Notice> : !allowed ? (
          <Notice title="Bạn không có quyền xem hồ sơ">{null}</Notice>
        ) : (
          <>
            {saved && <Notice tone="success" title={`Đã lưu thuế và phí cảng cho ${saved}`}>{null}</Notice>}

            <Tabs id="ops-queue" label="Nhóm công việc xét duyệt" value={activeMode} onChange={selectMode}
              items={queueTabs.map(tab => ({ key: tab.id, label: <>{tab.label}{tab.badge && <span className={styles.queueCount}> ({tab.badge})</span>}</> }))} />

            <div role="tabpanel" id={`ops-queue-panel-${activeMode}`} aria-labelledby={`ops-queue-tab-${activeMode}`}>


            {activeMode === 'planning-tasks' && canConfirmGroups && <OperationsPlanningTasks/>}
            {activeMode === 'section-groups' && canConfirmGroups && (
              <SubmittedPreparationGroups
                externalGroups={groupsQuery.data}
                externalLoading={groupsQuery.loading}
                externalError={groupsQuery.error}
                onExternalRetry={groupsQuery.retry}
              />
            )}


            {activeMode === 'tour-dossiers' && (
              <section className={styles.queueWorkspace} aria-label="Hồ sơ kế hoạch">
                {/* Status Filter Segmented Controls & Ship Grouping Toggle (no nested tablist) */}
                <div className={styles.queueStatusBar}>
                  <div className={styles.queueTabs} role="group" aria-label="Lọc theo tiến độ xét duyệt">
                    {filterOrder.map((key) => {
                      const count = allPlans.filter(plan => matchesFilter(plan, key)).length
                      const active = filter === key
                      return (
                        <button
                          key={key}
                          type="button"
                          className={styles.queueTab}
                          aria-pressed={active}
                          onClick={() => selectFilter(key)}
                        >
                          <span>{filterLabels[key]}</span>
                          {!query.loading && !query.error && query.data !== null && <span className={styles.queueTabCount}>{count}</span>}
                        </button>
                      )
                    })}
                  </div>

                  <div className={styles.queueToolbarRight}>
                    <button
                      type="button"
                      className={styles.queueGroupToggle}
                      aria-pressed={groupByShip}
                      onClick={() => setGroupByShip(prev => !prev)}
                    >
                      <Icon name="layers" size={16} className={styles.queueIconSm} />
                      <span>{groupByShip ? 'Đang gom theo tàu' : 'Gom nhóm theo tàu'}</span>
                    </button>
                  </div>
                </div>

                {/* Primary Filter Bar + Progressive Disclosure for Secondary Filters */}
                <div className={styles.queueFilterGrid}>
                  <Field htmlFor="ops-plan-ship" label="Lọc theo tàu">
                    <select
                      id="ops-plan-ship"
                      value={shipFilter}
                      onChange={event => {
                        setShipFilter(event.target.value)
                        setPage(1)
                      }}
                    >
                      <option value="ALL">Tất cả tàu</option>
                      {shipOptions.map(ship => (
                        <option key={ship.key} value={ship.key}>
                          {ship.label} ({ship.count})
                        </option>
                      ))}
                    </select>
                  </Field>

                  <div className={styles.queueFilterSearch}>
                    <Field htmlFor="ops-plan-search" label="Tìm kiếm hồ sơ">
                      <input
                        id="ops-plan-search"
                        type="search"
                        placeholder="Tên tàu, mã/tên chuyến…"
                        value={search}
                        onChange={event => {
                          setSearch(event.target.value)
                          setPage(1)
                        }}
                      />
                    </Field>
                  </div>
                </div>

                <details className={styles.queueAdvancedFilters}>
                  <summary>Bộ lọc nâng cao &amp; sắp xếp</summary>
                  <div className={styles.queueFilterGrid}>
                    <Field htmlFor="ops-plan-sender" label="Người gửi hồ sơ">
                      <select
                        id="ops-plan-sender"
                        value={senderFilter}
                        onChange={event => {
                          setSenderFilter(event.target.value)
                          setPage(1)
                        }}
                      >
                        <option value="ALL">Tất cả người gửi</option>
                        {senderOptions.map(sender => (
                          <option key={sender} value={sender}>
                            {({ cruise_manager: 'Quản lý lịch trình', operations_manager: 'Quản lý vận hành', ops_manager: 'Quản lý vận hành', activity_manager: 'Quản lý dịch vụ & hoạt động', ship_manager: 'Quản lý tàu', admin: 'Quản trị viên' } as Record<string, string>)[sender.toLowerCase()] ?? sender}
                          </option>
                        ))}
                      </select>
                    </Field>

                    <Field htmlFor="ops-plan-readiness" label="Đối chiếu điều kiện">
                      <select
                        id="ops-plan-readiness"
                        value={readinessFilter}
                        onChange={event => {
                          setReadinessFilter(event.target.value as ReadinessFilter)
                          setPage(1)
                        }}
                      >
                        <option value="ALL">Tất cả</option>
                        <option value="CLEAN">Không có điều kiện kế hoạch đang chặn</option>
                        <option value="HAS_BLOCKERS">Có điều kiện cần đối chiếu</option>
                      </select>
                    </Field>

                    <Field htmlFor="ops-plan-time" label="Thời gian gửi">
                      <select
                        id="ops-plan-time"
                        value={timeWindow}
                        onChange={event => {
                          setTimeWindow(event.target.value as TimeWindowFilter)
                          setPage(1)
                        }}
                      >
                        <option value="ALL">Mọi thời điểm</option>
                        <option value="24H">24 giờ gần nhất</option>
                        <option value="7D">7 ngày gần nhất</option>
                        <option value="30D">30 ngày gần nhất</option>
                      </select>
                    </Field>

                    <Field htmlFor="ops-plan-sort" label="Sắp xếp">
                      <select
                        id="ops-plan-sort"
                        value={sortBy}
                        onChange={event => {
                          setSortBy(event.target.value as SortKey)
                          setPage(1)
                        }}
                      >
                        <option value="newest">Mới gửi gần đây nhất</option>
                        <option value="oldest">Chờ lâu nhất trước</option>
                        <option value="ship">Theo tên tàu (A → Z)</option>
                        <option value="code">Theo mã chuyến (A → Z)</option>
                      </select>
                    </Field>
                  </div>
                </details>

                {/* Summary & Reset Row */}
                {!query.loading && !query.error && (
                  <div className={styles.queueSummaryBar}>
                    <span className={styles.queueCount}>
                      {filteredPlans.length === 0
                        ? `0 hồ sơ ${filterLabels[filter].toLowerCase()}`
                        : `Hiển thị ${startIndex + 1}–${Math.min(startIndex + pageSize, filteredPlans.length)} trong số ${filteredPlans.length} hồ sơ ${filterLabels[filter].toLowerCase()}`}
                    </span>
                    {hasActiveFilters && (
                      <Button tone="secondary" size="compact" autoWidth onClick={resetFilters}>
                        Đặt lại bộ lọc
                      </Button>
                    )}
                  </div>
                )}

                {query.loading && <Loading label="Đang tải hồ sơ chuyến khởi hành…" />}
                {query.error && (
                  <Notice title="Chưa tải được hồ sơ" tone="error">
                    <Button tone="secondary" size="compact" onClick={query.retry}>
                      Thử lại
                    </Button>
                  </Notice>
                )}
                {!query.loading && !query.error && filteredPlans.length === 0 && (
                  <Empty
                    title={
                      hasActiveFilters
                        ? 'Không tìm thấy hồ sơ khớp điều kiện lọc'
                        : `Chưa có hồ sơ ${filterLabels[filter].toLowerCase()}`
                    }
                  >
                    {hasActiveFilters && (
                      <Button tone="secondary" size="compact" autoWidth onClick={resetFilters}>
                        Đặt lại bộ lọc
                      </Button>
                    )}
                  </Empty>
                )}
                {pagedPlans.length > 0 && (
                  <>
                    <DataTable
                      label="Hồ sơ chuyến khởi hành"
                      headers={[
                        'Tàu',
                        'Chuyến khởi hành',
                        'Người gửi & Thời gian',
                        'Điều kiện & Trạng thái',
                        'Thao tác',
                      ]}
                    >
                      {groupByShip
                        ? groupedPagedPlans.map(bucket => (
                            <Fragment key={bucket.key}>
                              <tr className={styles.shipGroupRow}>
                                <td colSpan={5}>
                                  <div className={styles.shipGroupHeader}>
                                    <span className={styles.shipGroupTitle}>
                                      <ShipHullIcon />
                                      <span>{bucket.label}</span>
                                    </span>
                                    <span className={styles.shipGroupMeta}>
                                      {bucket.items.length} hồ sơ
                                    </span>
                                  </div>
                                </td>
                              </tr>
                              {bucket.items.map(renderPlanRow)}
                            </Fragment>
                          ))
                        : pagedPlans.map(renderPlanRow)}
                    </DataTable>

                    {/* Pagination Controls */}
                    <div className={styles.queuePaginationBar}>
                      <div className={styles.queuePageSizeControl}>
                        <label htmlFor="ops-plan-page-size">Số dòng / trang:</label>
                        <select
                          id="ops-plan-page-size"
                          value={pageSize}
                          onChange={e => {
                            setPageSize(Number(e.target.value))
                            setPage(1)
                          }}
                        >
                          <option value={10}>10 dòng</option>
                          <option value={20}>20 dòng</option>
                          <option value={50}>50 dòng</option>
                          <option value={100}>100 dòng</option>
                        </select>
                      </div>

                      <div className={styles.queuePageButtons}>
                        <Button
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={safePage <= 1}
                          onClick={() => setPage(1)}
                        >
                          Đầu
                        </Button>
                        <Button
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={safePage <= 1}
                          onClick={() => setPage(p => Math.max(1, p - 1))}
                        >
                          Trước
                        </Button>
                        <span className={styles.queuePageIndicator}>
                          Trang {safePage} / {totalPages}
                        </span>
                        <Button
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={safePage >= totalPages}
                          onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                        >
                          Tiếp
                        </Button>
                        <Button
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={safePage >= totalPages}
                          onClick={() => setPage(totalPages)}
                        >
                          Cuối
                        </Button>
                      </div>
                    </div>
                  </>
                )}
              </section>
            )}

            {/* HÀNG ĐỢI 3: YÊU CẦU CẤU HÌNH THUẾ VÀ PHÍ CẢNG */}
            {activeMode === 'port-fees' && canSetFees && (
              <Panel
                title="Yêu cầu cấu hình thuế và phí cảng"
              >
                {requests.loading && <Loading label="Đang tải yêu cầu…" />}
                {requests.error && (
                  <Notice title="Chưa tải được yêu cầu" tone="error">
                    <Button tone="secondary" size="compact" onClick={requests.retry}>
                      Thử lại
                    </Button>
                  </Notice>
                )}
                {!requests.loading && !requests.error && feeRequests.length === 0 && (
                  <Empty title="Chưa có yêu cầu cấu hình thuế và phí cảng nào đang chờ" />
                )}
                {feeRequests.length > 0 && (
                  <>
                    {feeShipOptions.length > 1 && (
                      <div className={styles.queueFilterGrid}>
                        <Field htmlFor="ops-fees-ship" label="Lọc theo tàu">
                          <select
                            id="ops-fees-ship"
                            value={feeShipFilter}
                            onChange={event => setFeeShipFilter(event.target.value)}
                          >
                            <option value="ALL">Tất cả tàu</option>
                            {feeShipOptions.map(ship => (
                              <option key={ship.key} value={ship.key}>
                                {ship.label} ({ship.count})
                              </option>
                            ))}
                          </select>
                        </Field>
                        {feeShipFilter !== 'ALL' && (
                          <div style={{ alignSelf: 'end' }}>
                            <Button tone="secondary" size="compact" autoWidth onClick={() => setFeeShipFilter('ALL')}>
                              Đặt lại bộ lọc
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                    {filteredFeeRequests.length === 0 ? (
                      <Empty title="Không tìm thấy yêu cầu khớp bộ lọc tàu">
                        <Button tone="secondary" size="compact" autoWidth onClick={() => setFeeShipFilter('ALL')}>
                          Đặt lại bộ lọc
                        </Button>
                      </Empty>
                    ) : (
                      <DataTable
                        label="Yêu cầu cấu hình thuế và phí cảng"
                        headers={['Tàu', 'Chuyến khởi hành', 'Cảng đi và cảng về', 'Thao tác']}
                      >
                        {filteredFeeRequests.map(item => (
                          <tr key={item.cruiseId}>
                            <td>
                              <CruiseShipTag shipName={item.shipName} />
                            </td>
                            <td>
                              <div className={styles.queuePrimaryCell}>
                                <strong>{item.cruiseName}</strong>
                                <div className={styles.queueMetaRow}>
                                  <span className={styles.queueCodeBadge}>{item.cruiseCode}</span>
                                  {item.departureDatetime && (
                                    <span className={styles.queueDepDate}>Khởi hành: {journeyTime(item.departureDatetime)}</span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td>
                              {item.departurePort} · {item.returnPort}
                            </td>
                            <td>
                              <Button tone="primary" size="compact" autoWidth onClick={() => setSelected(item)}>
                                Cấu hình thuế và phí
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </DataTable>
                    )}
                  </>
                )}
              </Panel>
            )}
            </div>
          </>
        )}

        {selected && canSetFees && (
          <Modal
            variant="drawer"
            title="Thuế và phí cảng"
            description={`${selected.cruiseName} · ${selected.cruiseCode}`}
            onClose={() => setSelected(null)}
          >
            <div>
              <p>
                <strong>Cảng đi</strong> · {selected.departurePort}
              </p>
              <p>
                <strong>Cảng về</strong> · {selected.returnPort}
              </p>
              {selected.ports.length > 0 && (
                <p>
                  <strong>Cảng ghé</strong> · {selected.ports.join(', ')}
                </p>
              )}
            </div>
            <DepartureSaleTerms
              cruiseId={selected.cruiseId}
              refreshKey={0}
              setupOnly
              unified
              onChanged={() => {
                setSaved(selected.cruiseCode)
                setSelected(null)
                requests.retry()
              }}
            />
          </Modal>
        )}
      </div>
    </CruiseFrame>
  )
}
