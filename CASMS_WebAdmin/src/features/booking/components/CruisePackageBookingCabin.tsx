import { useCallback, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, Field, Notice, Panel, RecordFacts } from '@/shared/ui'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { realBookingApi, type BookingDetail, type CabinAllocationGroupOption } from '../api/real-booking-api'
import { bookingMutationFailure } from '../model/booking-mutation'
import styles from './BookingAgent.module.css'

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
              <p>
                {fare?.templateName}
                {categoryText ? ` · ${categoryText}` : ''}
                {formattedAmount ? ` · ${formattedAmount} ${fare?.currencyCode ?? 'VND'}/người` : ''}
              </p>
              <p>
                {p.purchasedFare
                  ? 'Nội dung gói du thuyền đã mua được lưu tại thời điểm xác nhận.'
                  : 'Lựa chọn theo báo giá đã chốt; đặt chỗ chưa xác nhận mua.'}
              </p>
              <details>
                <summary>Tham chiếu phiên bản gói và giá</summary>
                <p>Phiên bản mẫu: {p.purchasedFare?.fare.templateVersionId ?? p.selectedFare?.templateVersionId}</p>
                <p>Phiên bản giá: {p.purchasedFare?.fare.priceRevisionId ?? p.selectedFare?.priceRevisionId}</p>
                {p.purchasedFare && (
                  <p>
                    Mua lúc:{' '}
                    {new Date(p.purchasedFare.fare.purchasedAt).toLocaleString('vi-VN', {
                      timeZone: 'Asia/Ho_Chi_Minh',
                    })}{' '}
                    (giờ tàu)
                  </p>
                )}
              </details>
              <p>
                {p.cabinSelectionMode === 'CATEGORY_HOLD'
                  ? p.cabinNumber
                    ? `Cabin vật lý đã phân: ${p.cabinNumber} · Giữ chỗ theo hạng ${holdLabel}`
                    : `Đang chờ phân bổ cabin vật lý · giữ nguyên nhóm theo hạng ${holdLabel}`
                  : `Cabin vật lý: ${p.cabinNumber ?? 'Chưa phân Cabin'}`}
              </p>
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
                      ` · ${b.quantityLimit} ${b.usageUnit === 'PARTICIPATION' ? 'lượt tham gia' : b.serviceUnitCode ?? 'đơn vị chưa xác định'}`}{' '}
                    · {b.eligibility}
                  </li>
                ))}
              </ul>
              <p>Mua gói du thuyền không tự giữ chỗ hoạt động/dịch vụ. Cần đăng ký riêng theo chỗ phục vụ còn trống.</p>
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

  const [selectedCabins, setSelectedCabins] = useState<Record<string, string>>({})
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [acked, setAcked] = useState<Record<string, boolean>>({})
  const [busyGroup, setBusyGroup] = useState<string | null>(null)
  const [uncertain, setUncertain] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)

  const options = useReadQuery(
    `initial-cabin-allocation:${booking.bookingId}:${booking.bookingStatus}:${allowed}`,
    useCallback(
      (signal) =>
        allowed ? realBookingApi.cabinAllocationOptions(booking.bookingId, signal) : Promise.resolve(null),
      [allowed, booking.bookingId],
    ),
  )

  if (!allowed) return null

  async function allocate(group: CabinAllocationGroupOption) {
    const cabinId = selectedCabins[group.cabinGroupKey] ?? ''
    if (
      lock.current ||
      uncertain ||
      !cabinId ||
      !acked[group.cabinGroupKey] ||
      !group.eligibleCabins.some((c) => c.cabinId === cabinId)
    ) {
      return
    }
    lock.current = true
    setBusyGroup(group.cabinGroupKey)
    setError('')
    try {
      const saved = await realBookingApi.allocateInitialCabin(
        booking.bookingId,
        group.cabinGroupKey,
        cabinId,
        reasons[group.cabinGroupKey],
      )
      const allAssigned = group.members.every((member) =>
        saved.passengers.some(
          (p) =>
            p.bookingPassengerId === member.bookingPassengerId &&
            p.cabinId === cabinId &&
            p.cabinSelectionMode === 'CATEGORY_HOLD',
        ),
      )
      if (!allAssigned) {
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
      if (failure.uncertain) setUncertain(true)
      if (failure.conflict) options.retry()
    } finally {
      lock.current = false
      setBusyGroup(null)
    }
  }

  return (
    <Panel title="Phân bổ cabin vật lý lần đầu (CATEGORY_HOLD)">
      {options.loading && <p role="status">Đang tải danh sách nhóm giữ chỗ và cabin khả dụng…</p>}
      {options.error && (
        <Notice title="Chưa đọc được dữ liệu phân bổ cabin" tone="error">
          <p>{options.error.message}</p>
          <Button tone="secondary" onClick={options.retry}>
            Tải lại
          </Button>
        </Notice>
      )}
      {uncertain && (
        <Notice title="Cần đối chiếu kết quả phân bổ" tone="warning">
          <p>Không chắc chắn hệ thống đã ghi nhận thao tác trước. Tải lại dữ liệu trước khi thử lại.</p>
          <Button
            tone="secondary"
            disabled={busyGroup !== null}
            onClick={() => {
              setUncertain(false)
              setError('')
              options.retry()
              onChanged()
            }}
          >
            Đối chiếu trạng thái hiện tại
          </Button>
        </Notice>
      )}
      {error && !uncertain && (
        <Notice title="Chưa thể phân bổ cabin" tone="error">
          {error}
        </Notice>
      )}
      {options.data && !options.loading && !options.error && (
        <div className={styles.sections}>
          {!options.data.canAllocate && (
            <Notice title="Chưa đủ điều kiện phân bổ cabin" tone="info">
              Chỉ được phân bổ cabin vật lý lần đầu sau khi đặt chỗ đã ở trạng thái <strong>Confirmed</strong>.
            </Notice>
          )}
          {options.data.groups.map((group) => {
            const key = group.cabinGroupKey
            const chosenCabinId = selectedCabins[key] ?? ''
            const chosenCabin = group.eligibleCabins.find((c) => c.cabinId === chosenCabinId)
            const groupBusy = busyGroup === key
            return (
              <section key={key} aria-label={`Nhóm giữ chỗ ${key}`}>
                <div className={styles.operationButtons}>
                  <strong>Nhóm {key}</strong>
                  <Badge
                    label={group.allocated ? `Đã phân Cabin ${group.assignedCabinNumber ?? ''}` : 'Chờ phân cabin'}
                    tone={group.allocated ? 'success' : 'warning'}
                  />
                </div>
                <RecordFacts
                  entries={[
                    ['Hạng phòng đã mua', cabinTypeLabel(group.cabinType ?? group.logicalCategory ?? '')],
                    ['Hành khách trong nhóm', group.members.map((m) => m.fullName).join(', ')],
                    [
                      'Cabin hiện tại',
                      group.allocated
                        ? `${group.assignedCabinNumber ?? 'Đã phân'}${group.assignedDeckNumber != null ? ` (Boong ${group.assignedDeckNumber})` : ''}`
                        : 'Chưa phân cabin vật lý',
                    ],
                  ]}
                />
                {!group.allocated && options.data?.canAllocate && (
                  <>
                    <p className={styles.helper}>
                      Phân nguyên nhóm {group.members.length} hành khách vào cùng một cabin đúng hạng đã mua; giữ
                      nguyên giá, hợp đồng, quyền lợi và chế độ CATEGORY_HOLD.
                    </p>
                    {group.eligibleCabins.length === 0 ? (
                      <Notice title="Chưa có cabin khả dụng" tone="warning">
                        Không có cabin trống đúng hạng đáp ứng toàn bộ nhóm hoặc bảo toàn các nhóm giữ chỗ còn lại.
                      </Notice>
                    ) : (
                      <>
                        <Field htmlFor={`alloc-cabin-${key}`} label="Chọn cabin vật lý đủ điều kiện *">
                          <select
                            id={`alloc-cabin-${key}`}
                            disabled={groupBusy || uncertain}
                            value={chosenCabinId}
                            onChange={(e) => {
                              setSelectedCabins((prev) => ({ ...prev, [key]: e.target.value }))
                              setAcked((prev) => ({ ...prev, [key]: false }))
                              setError('')
                            }}
                          >
                            <option value="">-- Chọn cabin vật lý --</option>
                            {group.eligibleCabins.map((c) => (
                              <option key={c.cabinId} value={c.cabinId}>
                                Cabin {c.cabinNumber} · Boong {c.deckNumber ?? '?'} · Sức chứa {c.capacity} chỗ
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field htmlFor={`alloc-reason-${key}`} label="Ghi chú phân bổ (tùy chọn)">
                          <textarea
                            id={`alloc-reason-${key}`}
                            rows={2}
                            maxLength={500}
                            disabled={groupBusy || uncertain}
                            value={reasons[key] ?? ''}
                            onChange={(e) => setReasons((prev) => ({ ...prev, [key]: e.target.value }))}
                          />
                        </Field>
                        <label>
                          <input
                            type="checkbox"
                            disabled={groupBusy || uncertain || !chosenCabinId}
                            checked={Boolean(acked[key])}
                            onChange={(e) => setAcked((prev) => ({ ...prev, [key]: e.target.checked }))}
                          />{' '}
                          Xác nhận phân bổ Cabin {chosenCabin?.cabinNumber ?? 'chưa chọn'} cho toàn bộ{' '}
                          {group.members.length} hành khách trong nhóm {key}.
                        </label>
                        <div className={styles.operationButtons}>
                          <Button
                            busy={groupBusy}
                            disabled={!chosenCabinId || !acked[key] || uncertain || groupBusy}
                            onClick={() => void allocate(group)}
                          >
                            Xác nhận phân bổ cabin
                          </Button>
                          <Button tone="secondary" disabled={groupBusy} onClick={options.retry}>
                            Làm mới danh sách cabin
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
