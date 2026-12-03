import { useMemo, useState } from 'react'
import { Badge, Button, DataTable, Empty, Loading, Notice } from '@/shared/ui'
import { HrPagination } from '@/shared/ui/HrPagination'
import { formatHrDate, formatHrTime24 } from './hr-staffing-model'
import { staffingError, type ReviewDetails, type WorkPlan } from './staffing-api'
import schedStyles from './HrStaffingSchedule.module.css'
import detailStyles from './HrStaffingDetail.module.css'

const LIST_PAGE_OPTIONS = [10, 20] as const

export type ScheduleItemKind = 'SERVICE_WINDOW' | 'ONBOARD_ACTIVITY' | 'SHORE_EXCURSION'

export type HrScheduleItem = {
  key: string
  kind: ScheduleItemKind
  name: string
  dateKey: string | null // dd/MM/yyyy in Asia/Ho_Chi_Minh, null if unknown
  startMinutes: number | null // 0..1440 on dateKey
  endMinutes: number | null // 0..1440 (clamped to 1440 if crosses midnight)
  crossesMidnight: boolean
  fullTimeLabel: string
  startsAtMs: number
  requiredCount: number | null
  assignedIds: string[]
  staffNames: Map<string, string>
  windowId?: string
  resourceId?: string
  definitionId?: string
}

const vnHourMinFmt = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Ho_Chi_Minh',
  hourCycle: 'h23',
})

function minutesOfDayVn(iso: string): number | null {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  const parts = vnHourMinFmt.format(new Date(ms)).split(':')
  const h = Number(parts[0])
  const m = Number(parts[1])
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  return h * 60 + m
}

function kindLabel(kind: ScheduleItemKind): string {
  if (kind === 'SERVICE_WINDOW') return 'Dịch vụ'
  if (kind === 'SHORE_EXCURSION') return 'Tour bờ'
  return 'Hoạt động trên tàu'
}

export function HrStaffingSchedule({
  details,
  workPlan,
  workPlanLoading,
  workPlanError,
  onRetryWorkPlan,
  canAssignNeeds,
  disabled,
  optionsLoading,
  shiftRemoveBusy,
  staffName,
  onOpenServiceWindowModal,
  onRemoveServiceWindow,
  onOpenActivityShiftModal,
  onRemoveActivityShift,
}: {
  details: ReviewDetails
  workPlan: WorkPlan | null | undefined
  workPlanLoading: boolean
  workPlanError: unknown
  onRetryWorkPlan: () => void
  canAssignNeeds: boolean
  disabled: boolean
  optionsLoading: boolean
  shiftRemoveBusy: boolean
  staffName: (userId: string) => string
  onOpenServiceWindowModal: (item: HrScheduleItem) => void
  onRemoveServiceWindow: (windowId: string, userId: string) => void
  onOpenActivityShiftModal: (item: HrScheduleItem) => void
  onRemoveActivityShift: (kind: 'ONBOARD' | 'SHORE', resourceId: string, userId: string) => void
}) {
  const [viewMode, setViewMode] = useState<'timeline' | 'list'>('timeline')
  const [kindFilter, setKindFilter] = useState<'ALL' | ScheduleItemKind>('ALL')
  const [onlyShortfall, setOnlyShortfall] = useState(false)
  const [selectedDay, setSelectedDay] = useState<string>('')
  const [selectedShiftKey, setSelectedShiftKey] = useState<string>('')
  const [listPage, setListPage] = useState(1)
  const [listPageSize, setListPageSize] = useState<number>(10)

  const allItems = useMemo<HrScheduleItem[]>(() => {
    const items: HrScheduleItem[] = []
    const coveredActivities = new Set<string>()

    for (const win of workPlan?.windows ?? []) {
      const kind: ScheduleItemKind =
        win.kind === 'SERVICE'
          ? 'SERVICE_WINDOW'
          : win.kind === 'SHORE'
            ? 'SHORE_EXCURSION'
            : 'ONBOARD_ACTIVITY'

      const dStart = formatHrDate(win.startsAt)
      const dEnd = formatHrDate(win.endsAt)
      const tStart = formatHrTime24(win.startsAt)
      const tEnd = formatHrTime24(win.endsAt)
      const startMin = minutesOfDayVn(win.startsAt)
      const rawEndMin = minutesOfDayVn(win.endsAt)
      const crossesMidnight = Boolean(dStart && dEnd && dStart !== dEnd)
      const endMin =
        startMin !== null && rawEndMin !== null
          ? crossesMidnight
            ? 1440
            : Math.max(startMin + 15, rawEndMin)
          : null

      const fullTimeLabel =
        dStart && tStart && tEnd
          ? crossesMidnight
            ? `${dStart} ${tStart} – ${dEnd} ${tEnd}`
            : `${tStart} – ${tEnd}`
          : 'Chưa xác định'

      const staffNames = new Map<string, string>()
      for (const s of win.staff ?? []) {
        if (s.fullName?.trim()) staffNames.set(s.userId, s.fullName.trim())
      }

      if (win.kind === 'ONBOARD' || win.kind === 'SHORE') {
        coveredActivities.add(`${win.kind}:${win.name}`)
      }

      items.push({
        key: `win:${win.windowId}`,
        kind,
        name: win.name,
        dateKey: dStart || null,
        startMinutes: startMin,
        endMinutes: endMin,
        crossesMidnight,
        fullTimeLabel,
        startsAtMs: Date.parse(win.startsAt) || Number.MAX_SAFE_INTEGER,
        requiredCount: typeof win.requiredStaffCount === 'number' ? win.requiredStaffCount : 1,
        assignedIds: win.userIds ?? [],
        staffNames,
        windowId: win.windowId,
        resourceId: win.resourceId,
        definitionId: win.definitionId,
      })
    }

    for (const act of details.activities) {
      const actKind = act.kind === 'SHORE' ? 'SHORE' : 'ONBOARD'
      if (coveredActivities.has(`${actKind}:${act.name}`)) continue
      items.push({
        key: `act:${act.activityId}`,
        kind: actKind === 'SHORE' ? 'SHORE_EXCURSION' : 'ONBOARD_ACTIVITY',
        name: act.name,
        dateKey: null,
        startMinutes: null,
        endMinutes: null,
        crossesMidnight: false,
        fullTimeLabel: 'Chưa xác định',
        startsAtMs: Number.MAX_SAFE_INTEGER,
        requiredCount:
          typeof act.requiredStaffCount === 'number' && Number.isInteger(act.requiredStaffCount) && act.requiredStaffCount > 0
            ? act.requiredStaffCount
            : null,
        assignedIds: act.staffIds,
        staffNames: new Map(),
      })
    }

    return items.sort((a, b) => a.startsAtMs - b.startsAtMs || a.name.localeCompare(b.name, 'vi'))
  }, [workPlan, details.activities])

  const filteredItems = useMemo(
    () =>
      allItems.filter(item => {
        if (kindFilter !== 'ALL' && item.kind !== kindFilter) return false
        if (onlyShortfall) {
          if (item.requiredCount === null) return true
          return item.assignedIds.length < item.requiredCount
        }
        return true
      }),
    [allItems, kindFilter, onlyShortfall],
  )

  const availableDays = useMemo(() => {
    const days: string[] = []
    for (const item of filteredItems) {
      if (item.dateKey && !days.includes(item.dateKey)) days.push(item.dateKey)
    }
    return days
  }, [filteredItems])

  const activeDay = selectedDay && availableDays.includes(selectedDay) ? selectedDay : availableDays[0] ?? ''
  const dayIndex = availableDays.indexOf(activeDay)

  const dayScheduledItems = useMemo(
    () => filteredItems.filter(item => item.dateKey === activeDay && item.startMinutes !== null && item.endMinutes !== null),
    [filteredItems, activeDay],
  )

  const unscheduledItems = useMemo(
    () => filteredItems.filter(item => item.dateKey === null || item.startMinutes === null || item.endMinutes === null),
    [filteredItems],
  )

  // Dynamic 24h range for timeline (supports full 00:00..24:00 based on actual data)
  const { startHour, endHour } = useMemo(() => {
    if (dayScheduledItems.length === 0) return { startHour: 6, endHour: 22 }
    let minM = 24 * 60
    let maxM = 0
    for (const item of dayScheduledItems) {
      if (item.startMinutes !== null && item.startMinutes < minM) minM = item.startMinutes
      if (item.endMinutes !== null && item.endMinutes > maxM) maxM = item.endMinutes
    }
    const sH = Math.max(0, Math.floor(minM / 60) - 1)
    const eH = Math.min(24, Math.max(sH + 4, Math.ceil(maxM / 60) + 1))
    return { startHour: sH, endHour: eH }
  }, [dayScheduledItems])

  const hours = useMemo(
    () => Array.from({ length: endHour - startHour }, (_, i) => startHour + i),
    [startHour, endHour],
  )
  const spanMinutes = Math.max(60, (endHour - startHour) * 60)

  const selectedShift = filteredItems.find(item => item.key === selectedShiftKey) ?? null

  // List view pagination
  const listItems = activeDay && viewMode === 'list'
    ? filteredItems
    : filteredItems
  const listTotalPages = Math.max(1, Math.ceil(listItems.length / listPageSize))
  const safeListPage = Math.min(listPage, listTotalPages)
  const pagedListItems = listItems.slice((safeListPage - 1) * listPageSize, safeListPage * listPageSize)

  if (workPlanLoading) {
    return <Loading label="Đang tải lịch làm việc…" />
  }

  if (workPlanError) {
    return (
      <Notice tone="error" title="Chưa tải được lịch làm việc">
        <p>{staffingError(workPlanError)}</p>
        <Button tone="secondary" size="compact" autoWidth onClick={onRetryWorkPlan}>
          Thử lại
        </Button>
      </Notice>
    )
  }

  if (allItems.length === 0) {
    return <Empty title="Không có khung giờ hoặc ca làm việc cho chuyến này" />
  }

  return (
    <div className={schedStyles.scheduler}>
      {/* Scheduler Toolbar */}
      <div className={schedStyles.toolbar}>
        <div className={schedStyles.toolbarGroup}>
          {viewMode === 'timeline' && availableDays.length > 0 && (
            <>
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                disabled={dayIndex <= 0}
                aria-label="Ngày trước"
                onClick={() => {
                  if (dayIndex > 0) setSelectedDay(availableDays[dayIndex - 1])
                }}
              >
                Trước
              </Button>
              <select
                aria-label="Chọn ngày xem lịch"
                className={schedStyles.dateSelect}
                value={activeDay}
                onChange={event => setSelectedDay(event.target.value)}
              >
                {availableDays.map(day => (
                  <option key={day} value={day}>
                    Ngày {day}
                  </option>
                ))}
              </select>
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                disabled={dayIndex < 0 || dayIndex >= availableDays.length - 1}
                aria-label="Ngày sau"
                onClick={() => {
                  if (dayIndex >= 0 && dayIndex < availableDays.length - 1) {
                    setSelectedDay(availableDays[dayIndex + 1])
                  }
                }}
              >
                Sau
              </Button>
            </>
          )}

          <select
            aria-label="Lọc loại công việc"
            className={schedStyles.filterSelect}
            value={kindFilter}
            onChange={event => {
              setKindFilter(event.target.value as 'ALL' | ScheduleItemKind)
              setListPage(1)
            }}
          >
            <option value="ALL">Tất cả loại</option>
            <option value="SERVICE_WINDOW">Dịch vụ</option>
            <option value="ONBOARD_ACTIVITY">Hoạt động trên tàu</option>
            <option value="SHORE_EXCURSION">Tour bờ</option>
          </select>

          <Button
            size="compact"
            autoWidth
            tone={onlyShortfall ? 'primary' : 'secondary'}
            onClick={() => {
              setOnlyShortfall(prev => !prev)
              setListPage(1)
            }}
          >
            {onlyShortfall ? 'Đang lọc: Còn thiếu' : 'Còn thiếu'}
          </Button>
        </div>

        <div className={schedStyles.viewToggle} role="group" aria-label="Chế độ hiển thị lịch">
          <button
            type="button"
            className={`${schedStyles.viewToggleBtn} ${viewMode === 'timeline' ? schedStyles.viewToggleBtnActive : ''}`}
            aria-pressed={viewMode === 'timeline'}
            onClick={() => setViewMode('timeline')}
          >
            Lịch ngày
          </button>
          <button
            type="button"
            className={`${schedStyles.viewToggleBtn} ${viewMode === 'list' ? schedStyles.viewToggleBtnActive : ''}`}
            aria-pressed={viewMode === 'list'}
            onClick={() => setViewMode('list')}
          >
            Danh sách
          </button>
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <Empty title="Không có ca làm việc khớp bộ lọc">
          <Button
            tone="secondary"
            size="compact"
            autoWidth
            onClick={() => {
              setKindFilter('ALL')
              setOnlyShortfall(false)
              setListPage(1)
            }}
          >
            Xóa lọc
          </Button>
        </Empty>
      ) : viewMode === 'timeline' ? (
        <>
          {dayScheduledItems.length > 0 && (
            <div className={schedStyles.timelineWrap} role="region" aria-label={`Lịch làm việc ngày ${activeDay}`}>
              <div className={schedStyles.timelineInner}>
                <div className={schedStyles.timelineHeader}>
                  <div className={schedStyles.timelineLabelCol}>Công việc</div>
                  <div
                    className={schedStyles.hourAxis}
                    style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}
                  >
                    {hours.map(h => (
                      <div key={h} className={schedStyles.hourCell}>
                        {String(h).padStart(2, '0')}:00
                      </div>
                    ))}
                  </div>
                </div>

                {dayScheduledItems.map(item => {
                  const leftPct = Math.max(0, (((item.startMinutes ?? startHour * 60) - startHour * 60) / spanMinutes) * 100)
                  const rawWidthPct = (((item.endMinutes ?? 0) - (item.startMinutes ?? 0)) / spanMinutes) * 100
                  const widthPct = Math.max(4, Math.min(100 - leftPct, rawWidthPct))
                  const isSelected = selectedShiftKey === item.key
                  const knownReq = item.requiredCount !== null
                  const isMet = knownReq && item.assignedIds.length >= item.requiredCount!
                  const toneClass = !knownReq
                    ? schedStyles.shiftBlockUnknown
                    : isMet
                      ? schedStyles.shiftBlockMet
                      : schedStyles.shiftBlockShortfall

                  return (
                    <div key={item.key} className={schedStyles.timelineRow}>
                      <div className={schedStyles.rowTitleCell}>
                        <span className={schedStyles.rowTitle}>{item.name}</span>
                        <span className={schedStyles.rowType}>{kindLabel(item.kind)}</span>
                      </div>
                      <div
                        className={schedStyles.trackCell}
                        style={{ backgroundSize: `${100 / hours.length}% 100%` }}
                      >
                        <button
                          type="button"
                          className={`${schedStyles.shiftBlock} ${toneClass} ${isSelected ? schedStyles.shiftBlockSelected : ''}`}
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          title={`${item.name} (${item.fullTimeLabel})`}
                          aria-pressed={isSelected}
                          onClick={() => setSelectedShiftKey(prev => (prev === item.key ? '' : item.key))}
                        >
                          <span className={schedStyles.shiftBlockText}>{item.fullTimeLabel}</span>
                          <span className={schedStyles.shiftBlockRatio}>
                            {knownReq ? `${item.assignedIds.length}/${item.requiredCount}` : '?'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Selected Shift Detail Panel */}
          {selectedShift && (
            <section className={schedStyles.selectedShiftPanel} aria-label="Chi tiết ca đang chọn">
              <div className={schedStyles.selectedShiftHeader}>
                <div>
                  <h3 className={schedStyles.selectedShiftTitle}>{selectedShift.name}</h3>
                  <div className={schedStyles.selectedShiftMeta}>
                    <span>{kindLabel(selectedShift.kind)}</span>
                    {selectedShift.dateKey && <span>Ngày {selectedShift.dateKey}</span>}
                    <span>Giờ: {selectedShift.fullTimeLabel}</span>
                    <span>
                      Nhu cầu:{' '}
                      {selectedShift.requiredCount !== null
                        ? `${selectedShift.assignedIds.length}/${selectedShift.requiredCount} người`
                        : 'Chưa xác định'}
                    </span>
                  </div>
                </div>
                <Button tone="text" size="compact" autoWidth onClick={() => setSelectedShiftKey('')}>
                  Đóng
                </Button>
              </div>

              <div className={schedStyles.selectedShiftBody}>
                <div>
                  {selectedShift.assignedIds.length === 0 ? (
                    <span className={detailStyles.cellSecondary}>Chưa phân công nhân viên</span>
                  ) : (
                    <div className={detailStyles.staffChips}>
                      {selectedShift.assignedIds.map(uid => {
                        const label = selectedShift.staffNames.get(uid) || staffName(uid)
                        return (
                          <span key={uid} className={detailStyles.staffChip}>
                            <span>{label}</span>
                            {canAssignNeeds && selectedShift.kind === 'SERVICE_WINDOW' && selectedShift.windowId && (
                              <button
                                type="button"
                                className={detailStyles.chipRemoveBtn}
                                disabled={disabled}
                                aria-label={`Gỡ ${label} khỏi ${selectedShift.name}`}
                                onClick={() => onRemoveServiceWindow(selectedShift.windowId!, uid)}
                              >
                                Gỡ
                              </button>
                            )}
                            {canAssignNeeds &&
                              (selectedShift.kind === 'ONBOARD_ACTIVITY' || selectedShift.kind === 'SHORE_EXCURSION') &&
                              selectedShift.resourceId && (
                                <button
                                  type="button"
                                  className={detailStyles.chipRemoveBtn}
                                  disabled={disabled || shiftRemoveBusy}
                                  aria-label={`Gỡ ${label} khỏi ca ${selectedShift.name}`}
                                  onClick={() =>
                                    onRemoveActivityShift(
                                      selectedShift.kind === 'SHORE_EXCURSION' ? 'SHORE' : 'ONBOARD',
                                      selectedShift.resourceId!,
                                      uid,
                                    )
                                  }
                                >
                                  Gỡ
                                </button>
                              )}
                          </span>
                        )
                      })}
                    </div>
                  )}
                </div>

                {canAssignNeeds && (
                  <div>
                    {selectedShift.kind === 'SERVICE_WINDOW' && selectedShift.windowId ? (
                      <Button
                        size="compact"
                        autoWidth
                        disabled={disabled || optionsLoading}
                        onClick={() => onOpenServiceWindowModal(selectedShift)}
                      >
                        Chọn người
                      </Button>
                    ) : (selectedShift.kind === 'ONBOARD_ACTIVITY' || selectedShift.kind === 'SHORE_EXCURSION') &&
                      selectedShift.resourceId &&
                      selectedShift.definitionId ? (
                      <Button
                        size="compact"
                        autoWidth
                        disabled={disabled}
                        onClick={() => onOpenActivityShiftModal(selectedShift)}
                      >
                        Phân ca
                      </Button>
                    ) : null}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Unscheduled items (without valid start/end time, never placed at 00:00) */}
          {unscheduledItems.length > 0 && (
            <div className={schedStyles.unscheduledSection}>
              <h3 className={schedStyles.unscheduledTitle}>Chưa xác định thời gian ({unscheduledItems.length})</h3>
              <DataTable
                label="Ca làm việc chưa xác định thời gian"
                headers={['Công việc', 'Loại', 'Nhu cầu', 'Người phụ trách']}
              >
                {unscheduledItems.map(item => (
                  <tr key={item.key}>
                    <th scope="row">{item.name}</th>
                    <td>{kindLabel(item.kind)}</td>
                    <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {item.requiredCount !== null ? `${item.assignedIds.length}/${item.requiredCount}` : 'Chưa xác định'}
                    </td>
                    <td>
                      {item.assignedIds.length === 0
                        ? <span className={detailStyles.cellSecondary}>Chưa phân công</span>
                        : item.assignedIds.map(uid => item.staffNames.get(uid) || staffName(uid)).join(', ')}
                    </td>
                  </tr>
                ))}
              </DataTable>
            </div>
          )}
        </>
      ) : (
        /* List View (shared data, paginated 10/20) */
        <>
          <DataTable
            label="Danh sách ca làm việc"
            headers={
              canAssignNeeds
                ? ['Công việc', 'Loại', 'Giờ làm việc (24h)', 'Nhân sự', 'Thao tác']
                : ['Công việc', 'Loại', 'Giờ làm việc (24h)', 'Nhân sự']
            }
          >
            {pagedListItems.map(item => {
              const knownReq = item.requiredCount !== null
              const met = knownReq && item.assignedIds.length >= item.requiredCount!
              return (
                <tr key={item.key}>
                  <th scope="row">{item.name}</th>
                  <td>{kindLabel(item.kind)}</td>
                  <td style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {item.dateKey && <span className={detailStyles.cellPrimary}>{item.dateKey}</span>}
                    <span className={detailStyles.cellSecondary}>{item.fullTimeLabel}</span>
                  </td>
                  <td>
                    <div style={{ display: 'grid', gap: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                          {knownReq ? `${item.assignedIds.length}/${item.requiredCount}` : 'Chưa xác định'}
                        </span>
                        {knownReq && !met && <Badge label="Thiếu" tone="warning" />}
                      </div>
                      {item.assignedIds.length > 0 && (
                        <div className={detailStyles.staffChips}>
                          {item.assignedIds.map(uid => {
                            const label = item.staffNames.get(uid) || staffName(uid)
                            return (
                              <span key={uid} className={detailStyles.staffChip}>
                                <span>{label}</span>
                                {canAssignNeeds && item.kind === 'SERVICE_WINDOW' && item.windowId && (
                                  <button
                                    type="button"
                                    className={detailStyles.chipRemoveBtn}
                                    disabled={disabled}
                                    onClick={() => onRemoveServiceWindow(item.windowId!, uid)}
                                  >
                                    Gỡ
                                  </button>
                                )}
                                {canAssignNeeds &&
                                  (item.kind === 'ONBOARD_ACTIVITY' || item.kind === 'SHORE_EXCURSION') &&
                                  item.resourceId && (
                                    <button
                                      type="button"
                                      className={detailStyles.chipRemoveBtn}
                                      disabled={disabled || shiftRemoveBusy}
                                      onClick={() =>
                                        onRemoveActivityShift(
                                          item.kind === 'SHORE_EXCURSION' ? 'SHORE' : 'ONBOARD',
                                          item.resourceId!,
                                          uid,
                                        )
                                      }
                                    >
                                      Gỡ
                                    </button>
                                  )}
                              </span>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </td>
                  {canAssignNeeds && (
                    <td>
                      {item.kind === 'SERVICE_WINDOW' && item.windowId ? (
                        <Button
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={disabled || optionsLoading}
                          onClick={() => onOpenServiceWindowModal(item)}
                        >
                          Chọn người
                        </Button>
                      ) : (item.kind === 'ONBOARD_ACTIVITY' || item.kind === 'SHORE_EXCURSION') &&
                        item.resourceId &&
                        item.definitionId ? (
                        <Button
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={disabled}
                          onClick={() => onOpenActivityShiftModal(item)}
                        >
                          Phân ca
                        </Button>
                      ) : (
                        <span className={detailStyles.cellSecondary}>—</span>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
          </DataTable>

          <HrPagination
            page={safeListPage}
            pageSize={listPageSize}
            totalItems={listItems.length}
            pageSizeOptions={LIST_PAGE_OPTIONS}
            itemLabel="ca làm việc"
            ariaLabel="Phân trang danh sách ca làm việc"
            onPageChange={setListPage}
            onPageSizeChange={size => {
              setListPageSize(size)
              setListPage(1)
            }}
          />
        </>
      )}
    </div>
  )
}
