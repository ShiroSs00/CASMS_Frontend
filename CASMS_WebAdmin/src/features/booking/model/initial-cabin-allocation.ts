import type { BookingDetail, CabinAllocationGroupOption, CabinAllocationOptions } from '../api/real-booking-api'

export interface PendingCabinAllocation {
  bookingId: string
  groupKey: string
  cabinId: string
  memberIds: string[]
}

export type ReconciliationOutcome =
  | { status: 'COMMITTED'; message: string }
  | { status: 'ALLOCATED_DIFFERENT'; assignedCabinNumber?: string | null; message: string }
  | { status: 'NOT_COMMITTED'; cabinStillEligible: boolean; message: string }

/** User- and booking-scoped query key preventing cross-account or cross-booking cache reuse. */
export function initialCabinAllocationQueryKey(
  userId: string | null | undefined,
  bookingId: string,
  bookingStatus: string,
  allowed: boolean,
): string {
  return `initial-cabin-allocation:${userId ?? 'anon'}:${bookingId}:${bookingStatus}:${allowed}`
}

function normalizedAllocationGroup(groupKey?: string | null): string {
  const trimmed = groupKey?.trim() ?? ''
  return trimmed || 'BOOKING_GROUP'
}

/** Verifies bookingId, cabinGroupKey, active members' cabinId, and preserved CATEGORY_HOLD mode. */
export function isInitialCabinAllocationVerified(
  saved: BookingDetail,
  bookingId: string,
  group: Pick<CabinAllocationGroupOption, 'cabinGroupKey' | 'members'>,
  cabinId: string,
): boolean {
  if (!saved || saved.bookingId !== bookingId || !cabinId || !group.members.length) return false
  const expectedGroup = normalizedAllocationGroup(group.cabinGroupKey)
  return group.members.every((member) =>
    saved.passengers.some(
      (p) =>
        p.bookingPassengerId === member.bookingPassengerId &&
        p.participationStatus === 'Active' &&
        p.cabinId === cabinId &&
        p.cabinSelectionMode === 'CATEGORY_HOLD' &&
        normalizedAllocationGroup(p.cabinGroupKey) === expectedGroup,
    ),
  )
}

/** Reconciles an unknown PUT outcome by cross-checking persisted booking detail and live allocation options. */
export function reconcileInitialCabinAllocation(
  freshBooking: BookingDetail,
  freshOptions: CabinAllocationOptions,
  pending: PendingCabinAllocation,
): ReconciliationOutcome {
  const expectedGroup = normalizedAllocationGroup(pending.groupKey)
  const freshGroup = freshOptions.groups.find(
    (g) => normalizedAllocationGroup(g.cabinGroupKey) === expectedGroup,
  )
  const membersMatched =
    freshBooking.bookingId === pending.bookingId &&
    pending.memberIds.length > 0 &&
    pending.memberIds.every((id) =>
      freshBooking.passengers.some(
        (p) =>
          p.bookingPassengerId === id &&
          p.participationStatus === 'Active' &&
          p.cabinId === pending.cabinId &&
          p.cabinSelectionMode === 'CATEGORY_HOLD' &&
          normalizedAllocationGroup(p.cabinGroupKey) === expectedGroup,
      ),
    )

  if (membersMatched && (!freshGroup || (freshGroup.allocated && freshGroup.assignedCabinId === pending.cabinId))) {
    return {
      status: 'COMMITTED',
      message: `Đã đối chiếu hệ thống: nhóm ${pending.groupKey} đã được xếp phòng thành công.`,
    }
  }

  if (freshGroup?.allocated) {
    return {
      status: 'ALLOCATED_DIFFERENT',
      assignedCabinNumber: freshGroup.assignedCabinNumber,
      message: `Nhóm ${pending.groupKey} hiện đã được xếp Phòng ${freshGroup.assignedCabinNumber ?? 'khác'} trên hệ thống. Không thực hiện xếp lại.`,
    }
  }

  const cabinStillEligible = Boolean(
    freshGroup?.eligibleCabins.some((c) => c.cabinId === pending.cabinId),
  )
  return {
    status: 'NOT_COMMITTED',
    cabinStillEligible,
    message: cabinStillEligible
      ? `Đã đối chiếu hệ thống: chưa ghi nhận xếp phòng cho nhóm ${pending.groupKey}. Bạn có thể xác nhận thử lại.`
      : `Đã đối chiếu hệ thống: chưa ghi nhận xếp phòng cho nhóm ${pending.groupKey} và phòng đã chọn không còn trống. Vui lòng chọn phòng khác.`,
  }
}
