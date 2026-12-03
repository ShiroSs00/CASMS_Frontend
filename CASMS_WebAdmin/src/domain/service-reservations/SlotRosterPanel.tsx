import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Modal, Notice, RecordFacts } from '@/shared/ui'
import { fixedReservationsApi, type EligibleAssignee } from './api'
import {
  canRecordNoShow,
  reservationMessage,
  rosterStatusLabel,
  rosterStatusTone,
  type FixedReservation,
  type RosterRequest,
} from './model'
import styles from './FixedServiceReservations.module.css'

const UNIT_LABELS: Record<string, string> = {
  MEAL: 'bữa ăn', GLASS: 'ly', DRINK: 'đồ uống', SESSION: 'buổi', DAY: 'ngày', NIGHT: 'đêm',
  HOUR: 'giờ', ITEM: 'sản phẩm', USE: 'lượt', VISIT: 'lượt', TIME: 'lần', PERSON: 'khách',
  CABIN: 'phòng', PACKAGE: 'gói', SERVICE: 'dịch vụ', PHOTO: 'ảnh', GB: 'GB', MB: 'MB',
}

function unitLabel(code?: string | null) {
  if (!code) return ''
  return UNIT_LABELS[code.trim().toUpperCase()] ?? code
}

function rosterErrorCopy(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return 'Bạn không có quyền xem hoặc thao tác danh sách khách của lượt này trên chuyến đang chọn.'
    if (error.status === 401) return 'Phiên làm việc đã hết hạn. Đăng nhập lại trước khi tiếp tục.'
    if (error.code) return reservationMessage(error.code)
  }
  return 'Chưa xác nhận được kết quả từ máy chủ. Giữ nguyên thông tin và tải lại danh sách trước khi thao tác tiếp.'
}

function assigneeName(userId: string | null, staff: EligibleAssignee[] | null | undefined): string {
  if (!userId) return 'Chưa phân công'
  const found = staff?.find(s => s.userId === userId)
  if (!found) return 'Đã phân công nhân viên'
  return found.fullName ? `${found.fullName} (${found.username})` : found.username
}

export function SlotRosterPanel({
  cruiseId,
  serviceName,
  slot,
  slotTimeText,
  onBack,
  onChanged,
}: {
  cruiseId: string
  serviceName: string
  slot: FixedReservation
  slotTimeText: string
  onBack: () => void
  onChanged: () => void
}) {
  const access = useSessionAccess()
  const scheduleId = slot.id!
  const [page, setPage] = useState(0)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])

  const roster = useReadQuery(
    `slot-roster:${access.userId}:${cruiseId}:${scheduleId}:${page}`,
    useCallback(signal => fixedReservationsApi.roster(cruiseId, scheduleId, page, 20, signal), [cruiseId, scheduleId, page]),
  )

  const isManager = access.roles.includes('ADMIN') || access.roles.includes('OPERATIONS_MANAGER')
  const canAssign = isManager && access.canDo('SERVICE_REQUEST_ASSIGN')
  const canNoShow = (isManager || access.roles.includes('ONBOARD_STAFF')) && access.canDo('SERVICE_REQUEST_EXECUTE')

  const assignees = useReadQuery(
    `slot-assignees:${access.userId}:${cruiseId}:${canAssign}`,
    useCallback(
      signal => (canAssign ? fixedReservationsApi.eligibleAssignees(cruiseId, signal) : Promise.resolve([])),
      [cruiseId, canAssign],
    ),
  )

  const [noShowTarget, setNoShowTarget] = useState<RosterRequest | null>(null)
  const [assignTarget, setAssignTarget] = useState<RosterRequest | null>(null)
  const [selectedAssigneeId, setSelectedAssigneeId] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
  const lock = useRef(false)

  const isForbidden = roster.error instanceof ApiError && roster.error.status === 403
  const items = roster.data?.content ?? []
  const totalElements = roster.data?.totalElements ?? 0
  const totalPages = roster.data?.totalPages ?? 0
  const slotLocation = items.find(r => r.location)?.location ?? 'Theo địa điểm lượt phục vụ'

  async function submitNoShow() {
    if (!noShowTarget || lock.current) return
    lock.current = true
    setBusy(true)
    setActionError('')
    setActionSuccess('')
    try {
      const updated = await fixedReservationsApi.markNoShow(cruiseId, scheduleId, noShowTarget.id)
      const guest = updated.passengerName || 'khách đã chọn'
      setNoShowTarget(null)
      setActionSuccess(`Đã ghi nhận ${guest} không đến và tính sử dụng ${updated.fulfilledQuantity ?? updated.quantity} ${unitLabel(updated.fulfillmentUnitCode ?? updated.unitCode) || 'suất'}.`)
      roster.retry()
      onChanged()
    } catch (cause) {
      setActionError(rosterErrorCopy(cause))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function submitAssign() {
    if (!assignTarget || lock.current) return
    if (!selectedAssigneeId) {
      setActionError(reservationMessage('SERVICE_ASSIGNEE_REQUIRED'))
      return
    }
    lock.current = true
    setBusy(true)
    setActionError('')
    setActionSuccess('')
    try {
      const updated = await fixedReservationsApi.assignRequest(assignTarget.id, selectedAssigneeId)
      const staffLabel = assigneeName(updated.assignedUserId, assignees.data)
      setAssignTarget(null)
      setSelectedAssigneeId('')
      setActionSuccess(`Đã phân công ${staffLabel} phục vụ ${updated.passengerName || 'khách đã chọn'}.`)
      roster.retry()
      onChanged()
    } catch (cause) {
      // Keep selection so operator can review and pick another eligible employee.
      setActionError(rosterErrorCopy(cause))
      assignees.retry()
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const benefitText = (row: RosterRequest) => {
    const unit = unitLabel(row.fulfillmentUnitCode ?? row.unitCode)
    const price = row.unitPriceSnapshot != null && row.currencySnapshot
      ? `${row.unitPriceSnapshot.toLocaleString('vi-VN')} ${row.currencySnapshot}`
      : null
    if (row.fareBenefitSnapshotId) {
      return `Quyền lợi gói du thuyền${unit ? ` (${unit})` : ''}`
    }
    return price ? `Dịch vụ lẻ · ${price}` : 'Theo đặt chỗ đã xác nhận'
  }

  const rowActions = (row: RosterRequest) => {
    const assignable = canAssign && (row.status === 'REQUESTED' || row.status === 'ACCEPTED')
    const showNoShow = canNoShow && canRecordNoShow(row, slot.endsAt, now)
    return (
      <div className={styles.rowActions}>
        {assignable && (
          <Button
            tone="secondary"
            size="compact"
            autoWidth
            disabled={busy}
            onClick={() => {
              setActionError('')
              setActionSuccess('')
              setAssignTarget(row)
              setSelectedAssigneeId(row.assignedUserId ?? '')
            }}
          >
            {row.assignedUserId ? 'Đổi người phụ trách' : 'Phân công'}
          </Button>
        )}
        {showNoShow && (
          <Button
            tone="danger"
            size="compact"
            autoWidth
            disabled={busy}
            onClick={() => {
              setActionError('')
              setActionSuccess('')
              setNoShowTarget(row)
            }}
          >
            Ghi nhận không đến
          </Button>
        )}
        <ButtonLink tone="secondary" size="compact" autoWidth to={`/customer-service/service-requests/${row.id}`}>
          Chi tiết
        </ButtonLink>
      </div>
    )
  }

  return (
    <div className={styles.stack} aria-label="Danh sách khách theo lượt phục vụ">
      <div className={styles.toolbar}>
        <div>
          <h3 className={styles.rosterTitle}>Danh sách khách đã đặt lượt</h3>
          <p className={styles.rosterSub}>
            {slot.status === 'CLOSED'
              ? 'Lượt đang tạm đóng nhận khách mới; các yêu cầu đã đặt vẫn được phục vụ bình thường trong khung giờ.'
              : 'Theo dõi khách, phân công nhân viên trên tàu và ghi nhận kết quả phục vụ đúng phạm vi.'}
          </p>
        </div>
        <div className={styles.actions}>
          <Button tone="secondary" size="compact" autoWidth onClick={onBack}>
            ← Quay lại danh sách lượt
          </Button>
          <Button tone="secondary" size="compact" autoWidth disabled={roster.loading || busy} onClick={roster.retry}>
            Tải lại danh sách
          </Button>
        </div>
      </div>

      <RecordFacts
        entries={[
          ['Dịch vụ', serviceName],
          ['Giờ phục vụ', slotTimeText],
          ['Địa điểm', slotLocation],
          ['Đã đặt / Tổng chỗ', `${slot.reserved}/${slot.capacity} chỗ`],
        ]}
      />

      {actionSuccess && <Notice tone="success" title="Đã cập nhật">{actionSuccess}</Notice>}
      {actionError && !noShowTarget && !assignTarget && (
        <Notice tone="error" title="Chưa thể thực hiện">{actionError}</Notice>
      )}

      {roster.loading && <Loading label="Đang tải danh sách khách đã đặt…" />}

      {isForbidden && (
        <Notice tone="error" title="Không có quyền truy cập danh sách khách">
          <p>{rosterErrorCopy(roster.error)}</p>
        </Notice>
      )}

      {roster.error && !isForbidden && (
        <Notice tone="error" title="Chưa tải được danh sách khách">
          <p>{rosterErrorCopy(roster.error)}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={roster.retry}>
            Thử tải lại
          </Button>
        </Notice>
      )}

      {!roster.loading && !roster.error && items.length === 0 && (
        <Empty title="Chưa có khách đặt lượt này">
          <p>
            {isManager
              ? 'Chưa có yêu cầu dịch vụ nào được ghi nhận cho lượt phục vụ này.'
              : 'Bạn chưa được phân công phục vụ yêu cầu nào trong lượt này.'}
          </p>
        </Empty>
      )}

      {!roster.loading && !roster.error && items.length > 0 && (
        <>
          <div className={styles.desktopList}>
            <DataTable
              label="Danh sách khách đã đặt lượt dịch vụ"
              headers={['Khách & Mã đặt chỗ', 'Số lượng', 'Quyền lợi / Nguồn', 'Người phụ trách', 'Trạng thái', 'Thao tác']}
            >
              {items.map(row => {
                const unit = unitLabel(row.fulfillmentUnitCode ?? row.unitCode)
                return (
                  <tr key={row.id}>
                    <th scope="row">
                      <div>{row.passengerName || 'Chưa ghi tên khách'}</div>
                      <small className={styles.metaText}>{row.bookingReference || 'Chưa có mã đặt chỗ'}</small>
                    </th>
                    <td className={styles.number}>
                      {row.quantity}{unit ? ` ${unit}` : ''}
                    </td>
                    <td>{benefitText(row)}</td>
                    <td>{assigneeName(row.assignedUserId, assignees.data)}</td>
                    <td>
                      <Badge label={rosterStatusLabel(row.status)} tone={rosterStatusTone(row.status)} />
                      {row.status === 'NO_SHOW' && row.noShowAt && (
                        <p className={styles.metaText}>Ghi nhận lúc {journeyTime(row.noShowAt, slot.timeZoneId)}</p>
                      )}
                    </td>
                    <td>{rowActions(row)}</td>
                  </tr>
                )
              })}
            </DataTable>
          </div>

          <div className={styles.mobileList} aria-label="Danh sách khách trên màn hình nhỏ">
            {items.map(row => {
              const unit = unitLabel(row.fulfillmentUnitCode ?? row.unitCode)
              return (
                <article key={row.id} className={styles.mobileSlot}>
                  <div className={styles.mobileHeader}>
                    <div>
                      <h4>{row.passengerName || 'Chưa ghi tên khách'}</h4>
                      <small className={styles.metaText}>{row.bookingReference || 'Chưa có mã đặt chỗ'}</small>
                    </div>
                    <Badge label={rosterStatusLabel(row.status)} tone={rosterStatusTone(row.status)} />
                  </div>
                  <p>
                    <strong>{row.quantity}{unit ? ` ${unit}` : ''}</strong> · {benefitText(row)}
                  </p>
                  <p className={styles.metaText}>
                    Phụ trách: {assigneeName(row.assignedUserId, assignees.data)}
                    {row.status === 'NO_SHOW' && row.noShowAt ? ` · Ghi nhận lúc ${journeyTime(row.noShowAt, slot.timeZoneId)}` : ''}
                  </p>
                  {rowActions(row)}
                </article>
              )
            })}
          </div>

          {totalPages > 1 && (
            <div className={styles.pagination} aria-label="Phân trang danh sách khách">
              <span>Trang {page + 1} / {totalPages} · {totalElements} khách</span>
              <div className={styles.actions}>
                <Button tone="secondary" size="compact" autoWidth disabled={page === 0 || roster.loading} onClick={() => setPage(p => Math.max(0, p - 1))}>
                  Trang trước
                </Button>
                <Button tone="secondary" size="compact" autoWidth disabled={page + 1 >= totalPages || roster.loading} onClick={() => setPage(p => p + 1)}>
                  Trang sau
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {noShowTarget && (
        <Modal
          title="Xác nhận khách không đến"
          busy={busy}
          onClose={() => { if (!busy) { setNoShowTarget(null); setActionError('') } }}
          footer={
            <>
              <Button tone="secondary" disabled={busy} onClick={() => { setNoShowTarget(null); setActionError('') }}>
                Quay lại
              </Button>
              <Button tone="danger" busy={busy} disabled={busy} onClick={() => void submitNoShow()}>
                Xác nhận khách không đến
              </Button>
            </>
          }
        >
          <div className={styles.stack}>
            <p>
              Khách: <strong>{noShowTarget.passengerName || 'Chưa ghi tên khách'}</strong>
              {noShowTarget.bookingReference ? ` (${noShowTarget.bookingReference})` : ''}
            </p>
            <p>
              Lượt phục vụ: <strong>{serviceName}</strong> · {slotTimeText}
            </p>
            <p>
              Số lượng sẽ tính đã sử dụng quyền lợi:{' '}
              <strong>
                {noShowTarget.quantity} {unitLabel(noShowTarget.fulfillmentUnitCode ?? noShowTarget.unitCode) || 'suất'}
              </strong>
              .
            </p>
            <Notice tone="warning" title="Lưu ý nghiệp vụ">
              Khách không đến sẽ được chuyển sang trạng thái <strong>Khách không đến · Đã tính quyền lợi</strong>. Hệ thống không hoàn quyền lợi và không phát sinh khoản thu mới.
            </Notice>
            {actionError && <Notice tone="error" title="Chưa thể ghi nhận">{actionError}</Notice>}
          </div>
        </Modal>
      )}

      {assignTarget && (
        <Modal
          title="Phân công nhân viên phục vụ"
          busy={busy}
          onClose={() => { if (!busy) { setAssignTarget(null); setActionError('') } }}
          footer={
            <>
              <Button tone="secondary" disabled={busy} onClick={() => { setAssignTarget(null); setActionError('') }}>
                Quay lại
              </Button>
              <Button busy={busy} disabled={busy || !selectedAssigneeId} onClick={() => void submitAssign()}>
                Xác nhận phân công
              </Button>
            </>
          }
        >
          <div className={styles.stack}>
            <p>
              Khách: <strong>{assignTarget.passengerName || 'Chưa ghi tên khách'}</strong> · {slotTimeText}
            </p>
            {assignees.loading && <Loading label="Đang tải danh sách nhân viên trên tàu…" />}
            {assignees.error && (
              <Notice tone="error" title="Chưa tải được nhân viên trên tàu">
                <p>Tải lại danh sách phân công chuyến trước khi gán người phụ trách.</p>
                <Button tone="secondary" size="compact" autoWidth onClick={assignees.retry}>Tải lại nhân viên</Button>
              </Notice>
            )}
            <Field
              htmlFor="roster-assignee-select"
              label="Nhân viên trên tàu phụ trách *"
              hint="Chỉ chọn nhân viên đang hoạt động (ONBOARD_STAFF) thuộc danh sách phân công của chuyến này."
            >
              <select
                id="roster-assignee-select"
                value={selectedAssigneeId}
                disabled={busy || assignees.loading}
                onChange={event => { setSelectedAssigneeId(event.target.value); setActionError('') }}
              >
                <option value="">-- Chọn nhân viên trên tàu --</option>
                {(assignees.data ?? []).map(staff => (
                  <option key={staff.userId} value={staff.userId}>
                    {staff.fullName ? `${staff.fullName} (${staff.username})` : staff.username}
                  </option>
                ))}
              </select>
            </Field>
            {!assignees.loading && !assignees.error && (assignees.data?.length ?? 0) === 0 && (
              <Notice tone="warning" title="Chưa có nhân viên trên tàu đang hoạt động">
                Kiểm tra danh sách nhân sự được phân công cho chuyến khởi hành trước khi gán yêu cầu.
              </Notice>
            )}
            {actionError && <Notice tone="error" title="Chưa thể phân công">{actionError}</Notice>}
          </div>
        </Modal>
      )}
    </div>
  )
}
