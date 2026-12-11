import type { PersonalVoyage } from '../passenger-actions/passenger-api';
import type { DayDto } from '../itinerary/itinerary-client';
import { dateAt, validTimeZone } from '../itinerary/api-format';

/** Matches Backend CheckinService.ONLINE_CHECKIN_LEAD (3 hours before departure). */
export const ONLINE_CHECKIN_LEAD_MS = 3 * 60 * 60 * 1000;

export const voyageLabel: Record<PersonalVoyage['cruiseStatus'], string> = {
  DRAFT: 'Đang chuẩn bị', PUBLISHED: 'Sắp khởi hành', IN_PROGRESS: 'Đang diễn ra',
  COMPLETED: 'Đã kết thúc', CANCELLED: 'Đã hủy',
};

export type CheckInWindow =
  | { state: 'unknown' }
  | { state: 'before-window'; opensAtMs: number; departureMs: number }
  | { state: 'open'; opensAtMs: number; departureMs: number }
  | { state: 'closed'; opensAtMs: number; departureMs: number };

export function checkInWindowState(departureDatetime: string | null | undefined, now: number): CheckInWindow {
  if (!departureDatetime) return { state: 'unknown' };
  const departureMs = Date.parse(departureDatetime);
  if (!Number.isFinite(departureMs)) return { state: 'unknown' };
  const opensAtMs = departureMs - ONLINE_CHECKIN_LEAD_MS;
  if (now < opensAtMs) return { state: 'before-window', opensAtMs, departureMs };
  if (now < departureMs) return { state: 'open', opensAtMs, departureMs };
  return { state: 'closed', opensAtMs, departureMs };
}

export type HomeLifecycleStage = 'pre-departure' | 'checkin-open' | 'checkin-closed' | 'boarding-ready' | 'onboard' | 'closed';

export function homeLifecycleStage(input: {
  cruiseStatus?: PersonalVoyage['cruiseStatus'];
  departureDatetime?: string | null;
  checkinStatus?: string | null;
  now: number;
}): HomeLifecycleStage {
  const { cruiseStatus, departureDatetime, checkinStatus, now } = input;
  if (cruiseStatus === 'COMPLETED' || cruiseStatus === 'CANCELLED') return 'closed';
  if (cruiseStatus === 'IN_PROGRESS') return 'onboard';
  if (cruiseStatus !== 'PUBLISHED') return 'pre-departure';
  if (checkinStatus === 'BoardingReady') return 'boarding-ready';
  const window = checkInWindowState(departureDatetime, now);
  if (window.state === 'open') return 'checkin-open';
  if (window.state === 'closed') return 'checkin-closed';
  return 'pre-departure';
}

export function itineraryToday(days: readonly DayDto[], now: number) {
  const moment = new Date(now).toISOString();
  const matches = days.filter(day => {
    const zone = validTimeZone(day.shipTimeZoneId);
    return zone && day.date === dateAt(moment, zone);
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export function isActivityOnDay(startTime: string | null | undefined, day: DayDto | undefined) {
  if (!startTime || !day) return false;
  const zone = validTimeZone(day.shipTimeZoneId);
  return dateAt(startTime, zone) === day.date;
}

export function nextRegisteredActivity(voyage: PersonalVoyage | undefined, now: number) {
  if (!voyage || ['COMPLETED', 'CANCELLED'].includes(voyage.cruiseStatus)) return;
  const upcoming = voyage.registeredActivities.filter(item =>
    item.startTime && Date.parse(item.startTime) >= now
    && item.registrationStatus === 'CONFIRMED'
    && !['CANCELLED', 'COMPLETED'].includes(item.activityStatus));
  return upcoming.sort((a, b) => Date.parse(a.startTime ?? '') - Date.parse(b.startTime ?? ''))[0];
}

export function itineraryDaySelection(days: readonly DayDto[], requested: string | undefined, now: number) {
  const today = itineraryToday(days, now);
  const selected = days.find(day => day.itineraryDayId === requested);
  return { today, day: selected ?? today ?? days[0], removedDay: !!requested && !selected };
}
