import { ApiError } from '@/lib/api';

import type { PosStatusTone } from '../pos/pos-theme';
import type {
  TourGroup,
  TourGroupPassenger,
  TourGroupPassengerAssignmentStatus,
  TourGroupStatus,
} from './crew-contracts';

export const tourGroupStatusMeta: Record<TourGroupStatus, { label: string; tone: PosStatusTone }> = {
  PLANNED: { label: 'Đang chuẩn bị', tone: 'neutral' },
  ASSEMBLING: { label: 'Đang tập trung', tone: 'waiting' },
  DEPARTED: { label: 'Đã khởi hành', tone: 'active' },
  RETURNED: { label: 'Đã quay về', tone: 'completed' },
  CANCELLED: { label: 'Đã hủy', tone: 'error' },
};

export const passengerAssignmentStatusMeta: Record<
  TourGroupPassengerAssignmentStatus,
  { label: string; shortLabel: string; tone: PosStatusTone }
> = {
  ASSIGNED: {
    label: 'Chưa điểm danh khởi hành',
    shortLabel: 'Chưa điểm danh',
    tone: 'waiting',
  },
  CHECKED_IN: {
    label: 'Đã điểm danh khởi hành',
    shortLabel: 'Đã có mặt',
    tone: 'active',
  },
  COMPLETED: {
    label: 'Đã xác nhận quay về',
    shortLabel: 'Đã xác nhận quay về',
    tone: 'completed',
  },
  CANCELLED: {
    label: 'Đã hủy phân bổ',
    shortLabel: 'Đã hủy',
    tone: 'neutral',
  },
};

export function tourGroupSortPriority(status: TourGroupStatus): number {
  if (status === 'ASSEMBLING') return 0;
  if (status === 'DEPARTED') return 1;
  if (status === 'PLANNED') return 2;
  if (status === 'RETURNED') return 3;
  return 4;
}

/** Exact Backend TourGroupPassengerService.recordDeparture() contract: ASSIGNED + ASSEMBLING. */
export function canRecordDeparture(
  group: TourGroup,
  passenger: TourGroupPassenger,
  canAttend: boolean,
): boolean {
  return canAttend && group.status === 'ASSEMBLING' && passenger.assignmentStatus === 'ASSIGNED';
}

/** Exact Backend TourGroupPassengerService.recordReturn() contract: CHECKED_IN + (DEPARTED | RETURNED). */
export function canRecordReturn(
  group: TourGroup,
  passenger: TourGroupPassenger,
  canAttend: boolean,
): boolean {
  return (
    canAttend &&
    (group.status === 'DEPARTED' || group.status === 'RETURNED') &&
    passenger.assignmentStatus === 'CHECKED_IN'
  );
}

export function verifyDepartureOutcome(
  before: TourGroupPassenger,
  after: TourGroupPassenger,
): TourGroupPassenger {
  if (
    after.tourGroupPassengerId !== before.tourGroupPassengerId ||
    after.tourGroupId !== before.tourGroupId ||
    after.shoreExcursionId !== before.shoreExcursionId ||
    after.passengerId !== before.passengerId ||
    after.assignmentStatus !== 'CHECKED_IN' ||
    !after.checkedInAt
  ) {
    throw new ApiError('Kết quả điểm danh khởi hành không khớp hồ sơ hành khách.', 502, 'CREW_INVALID_RESPONSE');
  }
  return after;
}

export function verifyReturnOutcome(
  before: TourGroupPassenger,
  after: TourGroupPassenger,
): TourGroupPassenger {
  if (
    after.tourGroupPassengerId !== before.tourGroupPassengerId ||
    after.tourGroupId !== before.tourGroupId ||
    after.shoreExcursionId !== before.shoreExcursionId ||
    after.passengerId !== before.passengerId ||
    after.assignmentStatus !== 'COMPLETED' ||
    !after.returnedAt
  ) {
    throw new ApiError('Kết quả điểm danh quay về không khớp hồ sơ hành khách.', 502, 'CREW_INVALID_RESPONSE');
  }
  return after;
}

export function crewPassengerDisplayName(row: TourGroupPassenger): string {
  const trimmed = row.passengerName?.trim();
  if (trimmed) return trimmed;
  return `Hành khách #${row.passengerId.slice(-6).toUpperCase()}`;
}
