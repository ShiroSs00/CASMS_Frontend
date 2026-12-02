import { ApiError } from '@/lib/api';

import type { PosStatusTone } from '../pos/pos-theme';
import type {
  CrewActivity,
  CrewActivityParticipation,
  CrewActivityRegistration,
  CrewActivityStatus,
  CrewAttendanceAction,
  CrewParticipationStatus,
  CrewRegistrationStatus,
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

export const crewActivityStatusMeta: Record<CrewActivityStatus, { label: string; tone: PosStatusTone }> = {
  PLANNED: { label: 'Đang chuẩn bị', tone: 'neutral' },
  OPEN: { label: 'Đang mở đăng ký', tone: 'waiting' },
  FULL: { label: 'Đã đủ chỗ', tone: 'waiting' },
  IN_PROGRESS: { label: 'Đang diễn ra', tone: 'active' },
  COMPLETED: { label: 'Hoàn tất', tone: 'completed' },
  CANCELLED: { label: 'Đã hủy', tone: 'error' },
};

export const crewRegistrationStatusMeta: Record<CrewRegistrationStatus, { label: string; tone: PosStatusTone }> = {
  PENDING: { label: 'Chờ xác nhận', tone: 'waiting' },
  CONFIRMED: { label: 'Đã xác nhận', tone: 'active' },
  COMPLETED: { label: 'Hoàn tất', tone: 'completed' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

export const crewParticipationStatusMeta: Record<CrewParticipationStatus, { label: string; tone: PosStatusTone }> = {
  REGISTERED: { label: 'Chờ điểm danh', tone: 'waiting' },
  CHECKED_IN: { label: 'Đã điểm danh vào', tone: 'active' },
  IN_PROGRESS: { label: 'Đã ghi nhận rời hoạt động', tone: 'waiting' },
  COMPLETED: { label: 'Hoàn tất tham gia', tone: 'completed' },
  NO_SHOW: { label: 'Vắng mặt', tone: 'error' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

export const crewAttendanceActionLabels: Record<CrewAttendanceAction, string> = {
  'check-in': 'Điểm danh vào',
  checkout: 'Ghi nhận rời hoạt động',
  complete: 'Hoàn tất tham gia',
  'no-show': 'Ghi nhận vắng mặt',
};

export function tourGroupSortPriority(status: TourGroupStatus): number {
  if (status === 'ASSEMBLING') return 0;
  if (status === 'DEPARTED') return 1;
  if (status === 'PLANNED') return 2;
  if (status === 'RETURNED') return 3;
  return 4;
}

export function crewActivitySortPriority(status: CrewActivityStatus): number {
  if (status === 'IN_PROGRESS') return 0;
  if (status === 'OPEN') return 1;
  if (status === 'FULL') return 2;
  if (status === 'PLANNED') return 3;
  if (status === 'COMPLETED') return 4;
  return 5;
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

/**
 * Exact Backend ActivityService.attendance() state machine:
 * - check-in: participation REGISTERED && registration CONFIRMED && activity IN_PROGRESS
 * - checkout: participation CHECKED_IN
 * - complete: participation IN_PROGRESS
 * - no-show: participation REGISTERED && activity.endTime <= now
 */
export function crewActivityAttendanceActions(
  participation: CrewActivityParticipation,
  registration: CrewActivityRegistration | undefined,
  activity: CrewActivity,
  now: number,
  canAttend: boolean,
): CrewAttendanceAction[] {
  if (!canAttend || !registration || registration.id !== participation.registrationId) return [];
  if (registration.activityId?.toLowerCase() !== activity.id.toLowerCase() || registration.excursionId) {
    return [];
  }
  const actions: CrewAttendanceAction[] = [];
  if (participation.status === 'REGISTERED') {
    if (registration.status === 'CONFIRMED' && activity.status === 'IN_PROGRESS') {
      actions.push('check-in');
    }
    const endMs = activity.endTime ? Date.parse(activity.endTime) : Number.NaN;
    if (Number.isFinite(endMs) && endMs <= now) {
      actions.push('no-show');
    }
  } else if (participation.status === 'CHECKED_IN') {
    actions.push('checkout');
  } else if (participation.status === 'IN_PROGRESS') {
    actions.push('complete');
  }
  return actions;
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

export function verifyCrewActivityAttendanceOutcome(
  before: CrewActivityParticipation,
  after: CrewActivityParticipation,
  action: CrewAttendanceAction,
): CrewActivityParticipation {
  if (after.id !== before.id || after.registrationId !== before.registrationId) {
    throw new ApiError('Kết quả điểm danh không khớp lượt tham gia.', 502, 'CREW_INVALID_RESPONSE');
  }
  if (action === 'check-in' && (after.status !== 'CHECKED_IN' || !after.checkInTime)) {
    throw new ApiError('Trạng thái điểm danh vào chưa hợp lệ.', 502, 'CREW_INVALID_RESPONSE');
  }
  if (action === 'checkout' && (after.status !== 'IN_PROGRESS' || !after.checkOutTime)) {
    throw new ApiError('Trạng thái ghi nhận rời hoạt động chưa hợp lệ.', 502, 'CREW_INVALID_RESPONSE');
  }
  if (action === 'complete' && after.status !== 'COMPLETED') {
    throw new ApiError('Trạng thái hoàn tất tham gia chưa hợp lệ.', 502, 'CREW_INVALID_RESPONSE');
  }
  if (action === 'no-show' && after.status !== 'NO_SHOW') {
    throw new ApiError('Trạng thái ghi nhận vắng mặt chưa hợp lệ.', 502, 'CREW_INVALID_RESPONSE');
  }
  return after;
}

export function crewPassengerDisplayName(row: TourGroupPassenger): string {
  const trimmed = row.passengerName?.trim();
  if (trimmed) return trimmed;
  return `Hành khách #${row.passengerId.slice(-6).toUpperCase()}`;
}

/** Short booking-passenger reference when Backend RegistrationView does not include passengerName. */
export function shortBookingPassengerReference(bookingPassengerId: string): string {
  return `Hồ sơ khách #${bookingPassengerId.slice(-6).toUpperCase()}`;
}
