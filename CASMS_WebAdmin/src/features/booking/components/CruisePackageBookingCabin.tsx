import { useCallback, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, Field, Notice, Panel } from '@/shared/ui'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { realBookingApi, type BookingDetail, type CabinAllocationGroupOption } from '../api/real-booking-api'
import { bookingMutationFailure } from '../model/booking-mutation'
import {
  initialCabinAllocationQueryKey,
  isInitialCabinAllocationVerified,
  reconcileInitialCabinAllocation,
  type PendingCabinAllocation,
} from '../model/initial-cabin-allocation'
import styles from './BookingAgent.module.css'

function bookingAllocationBlockerCopy(data: {
  bookingStatus: string
  cruiseStatus?: string | null
  shipId: string | null
  blockerCode?: string | null
  blockerMessage?: string | null
}): string {
  if (data.blockerMessage && data.blockerMessage.trim()) return data.blockerMessage
  if (data.blockerCode === 'BOOKING_NOT_CONFIRMED_FOR_ALLOCATION' || data.bookingStatus !== 'Confirmed') {
    return 'Chỉ được xếp phòng sau khi đặt chỗ đã ở trạng thái Đã xác nhận.'
  }
  if (data.blockerCode === 'CRUISE_CLOSED_FOR_ALLOCATION') {
    if (data.cruiseStatus === 'IN_PROGRESS') {
      return 'Chuyến khởi hành đã bắt đầu (IN_PROGRESS); không thể phân bổ cabin lần đầu.'
    }
    return 'Chuyến khởi hành đã kết thúc hoặc bị hủy; không thể phân bổ cabin.'
  }
  if (data.blockerCode === 'SHIP_NOT_ASSIGNED' || !data.shipId) {
    return 'Chuyến khởi hành chưa có tàu được phân công; chưa thể xếp phòng.'
  }
  return 'Chưa thể phân bổ cabin lần đầu cho đặt chỗ này vào lúc này.'
}

function isInconsistentGroupBlocker(code?: string | null): boolean {
  return code === 'CABIN_GROUP_PARTIALLY_ALLOCATED' || code === 'CABIN_GROUP_ASSIGNMENT_INCONSISTENT'
}

function isSelectionBlocker(code?: string | null): boolean {
  return code === 'FARE_PURCHASE_INTENT_INVALID' || code === 'CABIN_CATEGORY_MISMATCH'
}

export function CruisePackageBookingHistory({ booking }: { booking: BookingDetail }) {
  return (
    <>
      {booking.passengers
        .filter((p) => p.purchasedFare || p.selectedFare)
        .map((p) => {
          const fare = p.purchasedFare?.fare ?? p.selectedFare
          const rawAmount = fare?.amount
          const formattedAmount =
            rawAmount != null && Number.isFinite(Number(rawAmount))
              ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Number(rawAmount))
              : String(rawAmount ?? '')
          const rawCategory = fare?.logicalCategory ? cabinTypeLabel(fare.logicalCategory) : ''
          const categoryText = rawCategory
            .replace(/^Chưa xác định\s*/i, '')
            .replace(/^\((.+)\)$/, '$1')
            .trim()
          const holdLabel = categoryText || cabinTypeLabel(p.fareCabinCategory ?? '')
          return (
            <Panel key={p.bookingPassengerId} title={`Gói du thuyền · ${p.fullName}`}>
              <dl className={styles.compactFacts}>
                <div>
                  <dt>Gói đã chọn</dt>
                  <dd>
                    {fare?.templateName ?? 'Chưa xác định'}
                    {formattedAmount ? ` · ${formattedAmount} ${fare?.currencyCode ?? 'VND'}/người` : ''}
                  </dd>
                </div>
                {categoryText && (
                  <div>
                    <dt>Hạng phòng</dt>
                    <dd>{categoryText}</dd>
                  </div>
                )}
                <div>
                  <dt>Phòng đã xếp</dt>
                  <dd>
                    {p.cabinSelectionMode === 'CATEGORY_HOLD'
                      ? p.cabinNumber
                        ? `Phòng ${p.cabinNumber} · Hạng ${holdLabel}`
                        : `Chưa xếp phòng · Hạng ${holdLabel}`
                      : `Phòng ${p.cabinNumber ?? 'chưa xếp'}`}
                  </dd>
                </div>
                {p.purchasedFare && (
                  <div>
                    <dt>Trạng thái xác nhận</dt>
                    <dd>
                      Đã xác nhận lúc{' '}
                      {new Date(p.purchasedFare.fare.purchasedAt).toLocaleString('vi-VN', {
                        timeZone: 'Asia/Ho_Chi_Minh',
                      })}
                    </dd>
                  </div>
                )}
              </dl>
              {((p.purchasedFare?.benefits ?? p.selectedFare?.benefits)?.length ?? 0) > 0 && (
                <ul>
                  {(p.purchasedFare?.benefits ?? p.selectedFare?.benefits)?.map((b) => (
                    <li key={b.sourceBenefitId}>
                      {b.resourceName} ·{' '}
                      {
                        ({
                          INCLUDED: 'Đã bao gồm',
                          LIMITED_INCLUDED: 'Bao gồm có giới hạn',
                          OPTIONAL: 'Tùy chọn mua thêm',
                          NOT_INCLUDED: 'Không bao gồm',
                        })[b.inclusion]
                      }
                      {b.quantityLimit != null &&
                        ` · ${b.quantityLimit} ${b.usageUnit === 'PARTICIPATION' ? 'lượt tham gia' : b.serviceUnitCode ?? 'lượt'}`}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )
        })}
    </>
  )
}

export function CruisePackageBookingCabin({
  booking,
  onChanged,
}: {
  booking: BookingDetail
  onChanged: () => void
}) {
  const access = useSessionAccess()
  const hasCategoryHold = booking.passengers.some(
    (p) => p.farePackageOfferId && p.cabinSelectionMode === 'CATEGORY_HOLD' && p.participationStatus === 'Active',
  )
  const allowed =
    hasCategoryHold &&
    access.roles.includes('BOOKING_AGENT') &&
    access.has('BOOKING_CABIN_ASSIGN')

  if (!allowed) return null

  return (
    <CruisePackageBookingCabinScoped
      key={`${access.userId ?? 'anon'}:${booking.bookingId}`}
      userId={access.userId ?? 'anon'}
      booking={booking}
      onChanged={onChanged}
    />
  )
}

function CruisePackageBookingCabinScoped({
  userId,
  booking,
  onChanged,
}: {
  userId: string
  booking: BookingDetail
  onChanged: () => void
}) {
  const [selectedCabins, setSelectedCabins] = useState<Record<string, string>>({})
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [acked, setAcked] = useState<Record<string, boolean>>({})
  const [busyGroup, setBusyGroup] = useState<string | null>(null)
  const [uncertain, setUncertain] = useState(false)
  const [pendingOutcome, setPendingOutcome] = useState<PendingCabinAllocation | null>(null)
  const [reconciling, setReconciling] = useState(false)
  const [recoveryNotice, setRecoveryNotice] = useState<{ tone: 'success' | 'info' | 'warning'; text: string } | null>(null)
  const [error, setError] = useState('')
  const lock = useRef(false)

  const options = useReadQuery(
    initialCabinAllocationQueryKey(userId, booking.bookingId, booking.bookingStatus, true),
    useCallback(
      (signal) => realBookingApi.cabinAllocationOptions(booking.bookingId, signal),
      [booking.bookingId],
    ),
  )

  const optionsBlocked = options.loading || Boolean(options.error) || !options.data

  async function allocate(group: CabinAllocationGroupOption) {
    const cabinId = selectedCabins[group.cabinGroupKey] ?? ''
    if (
      lock.current ||
      uncertain ||
      reconciling ||
      optionsBlocked ||
      !cabinId ||
      !acked[group.cabinGroupKey] ||
      !group.eligibleCabins.some((c) => c.cabinId === cabinId)
    ) {
      return
    }
    lock.current = true
    setBusyGroup(group.cabinGroupKey)
    setError('')
    setRecoveryNotice(null)
    try {
      const saved = await realBookingApi.allocateInitialCabin(
        booking.bookingId,
        group.cabinGroupKey,
        cabinId,
        reasons[group.cabinGroupKey],
      )
      if (!isInitialCabinAllocationVerified(saved, booking.bookingId, group, cabinId)) {
        throw new ApiError('Chưa xác nhận phân bổ cabin vật lý thành công cho toàn bộ nhóm.', 502)
      }
      setSelectedCabins((prev) => ({ ...prev, [group.cabinGroupKey]: '' }))
      setAcked((prev) => ({ ...prev, [group.cabinGroupKey]: false }))
      setReasons((prev) => ({ ...prev, [group.cabinGroupKey]: '' }))
      options.retry()
      onChanged()
    } catch (value) {
      const failure = bookingMutationFailure(value)
      setError(failure.message)
      if (failure.uncertain) {
        setUncertain(true)
        setPendingOutcome({
          bookingId: booking.bookingId,
          groupKey: group.cabinGroupKey,
          cabinId,
          memberIds: group.members.map((m) => m.bookingPassengerId),
        })
      } else {
        setSelectedCabins((prev) => ({ ...prev, [group.cabinGroupKey]: '' }))
        setAcked((prev) => ({ ...prev, [group.cabinGroupKey]: false }))
        options.retry()
      }
    } finally {
      lock.current = false
      setBusyGroup(null)
    }
  }

  async function reconcileUnknownOutcome() {
    if (reconciling || lock.current) return
    setReconciling(true)
    setError('')
    try {
      const [freshBooking, freshOptions] = await Promise.all([
        realBookingApi.get(booking.bookingId),
        realBookingApi.cabinAllocationOptions(booking.bookingId),
      ])
      if (pendingOutcome) {
        const result = reconcileInitialCabinAllocation(freshBooking, freshOptions, pendingOutcome)
        if (result.status === 'COMMITTED') {
          setSelectedCabins((prev) => ({ ...prev, [pendingOutcome.groupKey]: '' }))
          setAcked((prev) => ({ ...prev, [pendingOutcome.groupKey]: false }))
          setReasons((prev) => ({ ...prev, [pendingOutcome.groupKey]: '' }))
          setRecoveryNotice({ tone: 'success', text: result.message })
        } else if (result.status === 'ALLOCATED_DIFFERENT') {
          setSelectedCabins((prev) => ({ ...prev, [pendingOutcome.groupKey]: '' }))
          setAcked((prev) => ({ ...prev, [pendingOutcome.groupKey]: false }))
          setRecoveryNotice({ tone: 'warning', text: result.message })
        } else {
          if (!result.cabinStillEligible) {
            setSelectedCabins((prev) => ({ ...prev, [pendingOutcome.groupKey]: '' }))
            setAcked((prev) => ({ ...prev, [pendingOutcome.groupKey]: false }))
          }
          setRecoveryNotice({ tone: 'info', text: result.message })
        }
      }
      setUncertain(false)
      setPendingOutcome(null)
      options.retry()
      onChanged()
    } catch (value) {
      setError(bookingMutationFailure(value).message)
    } finally {
      setReconciling(false)
    }
  }

  return (
    <Panel title="Xếp phòng cho khách">
      {options.loading && <p role="status">Đang tải danh sách phòng trống…</p>}
      {options.error && (
        <Notice title="Chưa tải được danh sách xếp phòng" tone="error">
          <p>{options.error.message}</p>
          <Button tone="secondary" onClick={options.retry}>
            Tải lại
          </Button>
        </Notice>
      )}
      {uncertain && (
        <Notice title="Cần kiểm tra kết quả xếp phòng" tone="warning">
          <p>
            Chưa xác nhận được kết quả thao tác trước. Không gửi lại yêu cầu mới trước khi đối chiếu trạng thái từ máy
            chủ.
          </p>
          <Button
            tone="secondary"
            busy={reconciling}
            disabled={busyGroup !== null || reconciling}
            onClick={() => void reconcileUnknownOutcome()}
          >
            Kiểm tra trạng thái hiện tại
          </Button>
        </Notice>
      )}
      {recoveryNotice && !uncertain && (
        <Notice title="Kết quả đối chiếu trạng thái" tone={recoveryNotice.tone}>
          {recoveryNotice.text}
        </Notice>
      )}
      {error && !uncertain && (
        <Notice title="Chưa thể xếp phòng" tone="error">
          {error}
        </Notice>
      )}
      {options.data && !options.loading && !options.error && (
        <div className={styles.sections}>
          {!options.data.canAllocate && (
            <Notice title="Chưa thể xếp phòng" tone="info">
              {bookingAllocationBlockerCopy(options.data)}
            </Notice>
          )}
          {options.data.groups.map((group) => {
            const key = group.cabinGroupKey
            const rawChosenCabinId = selectedCabins[key] ?? ''
            const chosenCabin = group.eligibleCabins.find((c) => c.cabinId === rawChosenCabinId)
            const isStaleSelection = Boolean(rawChosenCabinId) && !chosenCabin
            const chosenCabinId = isStaleSelection ? '' : rawChosenCabinId
            const isAcked = !isStaleSelection && Boolean(acked[key])
            const groupBusy = busyGroup === key
            const controlsLocked = groupBusy || uncertain || reconciling || optionsBlocked
            const groupInconsistent = !group.allocated && isInconsistentGroupBlocker(group.blockerCode)
            const groupSelectionInvalid = !group.allocated && isSelectionBlocker(group.blockerCode)
            const groupBlockedFromNormalAllocation = groupInconsistent || groupSelectionInvalid
            return (
              <section key={key} aria-label={`Nhóm khách ${key}`}>
                <div className={styles.operationButtons}>
                  <strong>Nhóm {key}</strong>
                  <Badge
                    label={
                      group.allocated
                        ? `Đã xếp phòng ${group.assignedCabinNumber ?? ''}`
                        : groupInconsistent
                          ? 'Cần đối chiếu phân bổ'
                          : groupSelectionInvalid
                            ? 'Thiếu dữ liệu gói đã mua'
                            : 'Chờ xếp phòng'
                    }
                    tone={group.allocated ? 'success' : groupBlockedFromNormalAllocation ? 'error' : 'warning'}
                  />
                </div>
                <dl className={styles.compactFacts}>
                  <div>
                    <dt>Hạng phòng đã mua</dt>
                    <dd>{cabinTypeLabel(group.cabinType ?? group.logicalCategory ?? '')}</dd>
                  </div>
                  <div>
                    <dt>Hành khách trong nhóm</dt>
                    <dd>
                      {group.members
                        .map((m) =>
                          m.assignedCabinNumber ? `${m.fullName} (Phòng ${m.assignedCabinNumber})` : m.fullName,
                        )
                        .join(', ')}
                    </dd>
                  </div>
                  <div>
                    <dt>Phòng hiện tại</dt>
                    <dd>
                      {group.allocated
                        ? `Phòng ${group.assignedCabinNumber ?? 'đã xếp'}${group.assignedDeckNumber != null ? ` (Boong ${group.assignedDeckNumber})` : ''}`
                        : groupInconsistent
                          ? 'Chưa nhất quán giữa các hành khách trong nhóm'
                          : 'Chưa xếp phòng'}
                    </dd>
                  </div>
                </dl>
                {groupInconsistent && (
                  <Notice title="Phân bổ cabin nhóm chưa nhất quán" tone="warning">
                    {group.blockerMessage ||
                      'Thông tin phân bổ cabin của nhóm chưa nhất quán. Cần đối chiếu hồ sơ trước khi tiếp tục.'}
                  </Notice>
                )}
                {groupSelectionInvalid && (
                  <Notice title="Thiếu thông tin gói đã mua" tone="error">
                    {group.blockerMessage ||
                      'Thiếu snapshot gói du thuyền đã mua cho một hoặc nhiều hành khách trong nhóm; chưa thể phân bổ cabin.'}
                  </Notice>
                )}
                {!group.allocated && !groupBlockedFromNormalAllocation && options.data?.canAllocate && (
                  <>
                    <p className={styles.helper}>
                      Xếp toàn bộ {group.members.length} hành khách vào cùng một phòng đúng hạng đã mua; giữ nguyên giá,
                      hợp đồng và quyền lợi gói.
                    </p>
                    {isStaleSelection && (
                      <Notice title="Phòng đã chọn không còn khả dụng" tone="warning">
                        <p>
                          Phòng bạn chọn trước đó không còn nằm trong danh sách phòng trống phù hợp. Vui lòng chọn phòng
                          khác và xác nhận lại.
                        </p>
                        <Button
                          tone="secondary"
                          disabled={controlsLocked}
                          onClick={() => {
                            setSelectedCabins((prev) => ({ ...prev, [key]: '' }))
                            setAcked((prev) => ({ ...prev, [key]: false }))
                            options.retry()
                          }}
                        >
                          Làm mới danh sách phòng
                        </Button>
                      </Notice>
                    )}
                    {group.eligibleCabins.length === 0 ? (
                      <Notice title="Chưa có phòng trống phù hợp" tone="warning">
                        Hiện không có phòng trống đúng hạng đáp ứng đủ sức chứa cho nhóm khách này.
                      </Notice>
                    ) : (
                      <>
                        <Field htmlFor={`alloc-cabin-${key}`} label="Chọn phòng trống *">
                          <select
                            id={`alloc-cabin-${key}`}
                            disabled={controlsLocked}
                            value={chosenCabinId}
                            onChange={(e) => {
                              setSelectedCabins((prev) => ({ ...prev, [key]: e.target.value }))
                              setAcked((prev) => ({ ...prev, [key]: false }))
                              setError('')
                              setRecoveryNotice(null)
                            }}
                          >
                            <option value="">-- Chọn phòng --</option>
                            {group.eligibleCabins.map((c) => (
                              <option key={c.cabinId} value={c.cabinId}>
                                Phòng {c.cabinNumber} · Boong {c.deckNumber ?? '?'} · {c.capacity} khách
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field htmlFor={`alloc-reason-${key}`} label="Ghi chú xếp phòng (tùy chọn)">
                          <textarea
                            id={`alloc-reason-${key}`}
                            rows={2}
                            maxLength={500}
                            disabled={controlsLocked}
                            value={reasons[key] ?? ''}
                            onChange={(e) => setReasons((prev) => ({ ...prev, [key]: e.target.value }))}
                          />
                        </Field>
                        <label>
                          <input
                            type="checkbox"
                            disabled={controlsLocked || !chosenCabinId}
                            checked={isAcked}
                            onChange={(e) => setAcked((prev) => ({ ...prev, [key]: e.target.checked }))}
                          />{' '}
                          Xác nhận xếp Phòng {chosenCabin?.cabinNumber ?? 'chưa chọn'} cho toàn bộ{' '}
                          {group.members.length} hành khách trong nhóm {key}.
                        </label>
                        <div className={styles.operationButtons}>
                          <Button
                            busy={groupBusy}
                            disabled={!chosenCabinId || !isAcked || controlsLocked}
                            onClick={() => void allocate(group)}
                          >
                            Xác nhận xếp phòng
                          </Button>
                          <Button tone="secondary" disabled={controlsLocked} onClick={options.retry}>
                            Làm mới danh sách phòng
                          </Button>
                        </div>
                      </>
                    )}
                  </>
                )}
              </section>
            )
          })}
        </div>
      )}
    </Panel>
  )
}
