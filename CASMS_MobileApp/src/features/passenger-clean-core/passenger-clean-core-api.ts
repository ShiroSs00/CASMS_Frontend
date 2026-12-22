import { api, ApiError } from '@/lib/api';
import { formatVietnamDateTime, timingStatusLabel } from './passenger-services-model';
import type {
  BookingDetail,
  ChangePasswordRequest,
  PassengerHomeTripCard,
  PassengerHomeView,
  PassengerProfileUpdateRequest,
  PassengerProfileView,
  PersonalTripDetailView,
  PersonalTripView,
  QrWorkspaceMetadata,
} from './passenger-clean-core-types';

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNullableString(value: unknown): boolean {
  return value === null || value === undefined || typeof value === 'string';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function contractError(detail: string): ApiError {
  return new ApiError(`Dữ liệu từ máy chủ không đúng định dạng (${detail}).`, 502, 'CONTRACT_VIOLATION');
}

export function assertBookingUuid(bookingId: string): string {
  const trimmed = bookingId.trim();
  if (!UUID_PATTERN.test(trimmed)) {
    throw new ApiError('Mã chuyến đặt không hợp lệ.', 400, 'INVALID_BOOKING_ID');
  }
  return trimmed;
}

function validateOfferingWindow(win: unknown): void {
  if (
    !isObject(win)
    || !isUuid(win.windowId)
    || !isFiniteNumber(win.seq)
    || typeof win.startsAt !== 'string'
    || typeof win.endsAt !== 'string'
    || !isFiniteNumber(win.capacity)
  ) {
    throw contractError('scheduled-window');
  }
}

export function validateQrWorkspaceMetadata(raw: unknown): QrWorkspaceMetadata {
  if (
    !isObject(raw)
    || typeof raw.qrIssuanceEligible !== 'boolean'
    || !isNullableString(raw.activeCredentialStatus)
    || !isNullableString(raw.activeCredentialExpiresAt)
    || !Array.isArray(raw.allowedActions)
    || !raw.allowedActions.every(a => typeof a === 'string')
  ) {
    throw contractError('qrMetadata');
  }
  return raw as unknown as QrWorkspaceMetadata;
}

function validateHomeTripCard(raw: unknown): PassengerHomeTripCard {
  if (
    !isObject(raw)
    || !isUuid(raw.bookingId)
    || typeof raw.bookingCode !== 'string'
    || !isUuid(raw.cruiseId)
    || typeof raw.cruiseTitle !== 'string'
    || typeof raw.cruiseStatus !== 'string'
    || typeof raw.isParticipant !== 'boolean'
    || typeof raw.isBooker !== 'boolean'
  ) {
    throw contractError('home-trip-card');
  }
  return raw as unknown as PassengerHomeTripCard;
}

export function validatePassengerHomeResponse(raw: unknown, expectedUserId?: string): PassengerHomeView {
  if (!isObject(raw)) throw contractError('passenger-home');
  if (typeof raw.currentTripConflict !== 'boolean') throw contractError('home-conflict-flag');
  if (raw.profile !== null && raw.profile !== undefined) {
    validateProfileResponse(raw.profile, expectedUserId);
  }
  if (raw.currentTrip !== null && raw.currentTrip !== undefined) {
    validateHomeTripCard(raw.currentTrip);
  }
  if (raw.nearestUpcomingTrip !== null && raw.nearestUpcomingTrip !== undefined) {
    validateHomeTripCard(raw.nearestUpcomingTrip);
  }
  return raw as unknown as PassengerHomeView;
}

export function validatePersonalTripsListResponse(raw: unknown): PersonalTripView[] {
  if (!Array.isArray(raw)) throw contractError('trips-array');
  for (const item of raw) {
    if (
      !isObject(item)
      || !isUuid(item.bookingId)
      || typeof item.bookingCode !== 'string'
      || !isUuid(item.cruiseId)
      || typeof item.cruiseTitle !== 'string'
      || typeof item.cruiseStatus !== 'string'
      || !isUuid(item.shipId)
      || typeof item.isBooker !== 'boolean'
      || (item.myEntitlements !== undefined && !Array.isArray(item.myEntitlements))
      || (item.managedCompanions !== undefined && !Array.isArray(item.managedCompanions))
    ) {
      throw contractError('trip-list-item');
    }
    if (Array.isArray(item.managedCompanions)) {
      for (const comp of item.managedCompanions) {
        if (!isObject(comp) || !isUuid(comp.bookingPassengerId) || typeof comp.fullName !== 'string') {
          throw contractError('trip-list-managed-companion');
        }
      }
    }
  }
  return raw as unknown as PersonalTripView[];
}

export function validateTripDetailResponse(raw: unknown, expectedBookingId: string): PersonalTripDetailView {
  if (!isObject(raw)) throw contractError('trip-detail-object');
  if (!isUuid(raw.bookingId)) throw contractError('bookingId');
  if (raw.bookingId.toLowerCase() !== expectedBookingId.toLowerCase()) {
    throw contractError('bookingId-mismatch');
  }
  if (!isUuid(raw.cruiseId) || typeof raw.cruiseTitle !== 'string') throw contractError('cruise-identity');
  if (!Array.isArray(raw.itinerary)) throw contractError('itinerary-array');
  if (!Array.isArray(raw.entitlements)) throw contractError('entitlements-array');
  if (!Array.isArray(raw.menus)) throw contractError('menus-array');
  if (!Array.isArray(raw.regulations)) throw contractError('regulations-array');
  if (!Array.isArray(raw.travelCompanions)) throw contractError('travelCompanions-array');
  if (!Array.isArray(raw.managedCompanions)) throw contractError('managedCompanions-array');

  for (const stop of raw.itinerary) {
    if (!isObject(stop) || !isFiniteNumber(stop.seq) || typeof stop.portName !== 'string') {
      throw contractError('itinerary-stop');
    }
  }
  for (const ent of raw.entitlements) {
    if (
      !isObject(ent)
      || !isUuid(ent.entitlementId)
      || !isUuid(ent.cruiseOfferingId)
      || typeof ent.offeringName !== 'string'
      || !Array.isArray(ent.scheduledWindows)
    ) {
      throw contractError('entitlement-item');
    }
    for (const win of ent.scheduledWindows) {
      validateOfferingWindow(win);
    }
  }
  for (const menu of raw.menus) {
    if (
      !isObject(menu)
      || !isUuid(menu.menuId)
      || !isUuid(menu.cruiseOfferingId)
      || !Array.isArray(menu.items)
    ) {
      throw contractError('menu-item');
    }
    for (const mi of menu.items) {
      if (!isObject(mi) || !isUuid(mi.menuItemId) || typeof mi.displayName !== 'string') {
        throw contractError('menu-entry');
      }
    }
  }
  for (const comp of raw.managedCompanions) {
    if (!isObject(comp) || !isUuid(comp.bookingPassengerId) || typeof comp.fullName !== 'string') {
      throw contractError('managed-companion');
    }
  }
  for (const tc of raw.travelCompanions) {
    if (!isObject(tc) || !isUuid(tc.bookingPassengerId) || typeof tc.displayName !== 'string') {
      throw contractError('travel-companion');
    }
  }
  if (raw.qrMetadata !== null && raw.qrMetadata !== undefined) {
    validateQrWorkspaceMetadata(raw.qrMetadata);
  }
  if (raw.usageHistory !== null && raw.usageHistory !== undefined) {
    if (
      !isObject(raw.usageHistory)
      || !Array.isArray(raw.usageHistory.usageEvents)
      || !Array.isArray(raw.usageHistory.attendanceEvents)
    ) {
      throw contractError('usageHistory');
    }
    for (const ev of raw.usageHistory.usageEvents) {
      if (!isObject(ev) || !isUuid(ev.usageEventId) || typeof ev.offeringName !== 'string') {
        throw contractError('usage-event');
      }
    }
    for (const att of raw.usageHistory.attendanceEvents) {
      if (!isObject(att) || !isUuid(att.attendanceId) || typeof att.offeringName !== 'string') {
        throw contractError('attendance-event');
      }
    }
  }
  return raw as unknown as PersonalTripDetailView;
}

export function validateProfileResponse(raw: unknown, expectedUserId?: string): PassengerProfileView {
  if (!isObject(raw) || !isUuid(raw.userId) || typeof raw.username !== 'string' || typeof raw.revision !== 'number') {
    throw contractError('profile');
  }
  if (expectedUserId && raw.userId.toLowerCase() !== expectedUserId.toLowerCase()) {
    throw contractError('profile-owner-mismatch');
  }
  return raw as unknown as PassengerProfileView;
}

export function validateBookingDetailResponse(
  raw: unknown,
  expectedBookingId?: string,
  expectedBookerUserId?: string,
): BookingDetail {
  if (!isObject(raw) || !isUuid(raw.id)) {
    throw contractError('booking-detail');
  }
  if (expectedBookingId && raw.id.toLowerCase() !== expectedBookingId.toLowerCase()) {
    throw contractError('booking-detail-id-mismatch');
  }
  if (expectedBookerUserId) {
    if (!isUuid(raw.bookerUserId) || raw.bookerUserId.toLowerCase() !== expectedBookerUserId.toLowerCase()) {
      throw contractError('booking-owner-mismatch');
    }
  }
  if (!Array.isArray(raw.rooms) || !Array.isArray(raw.passengers)) {
    throw contractError('booking-arrays');
  }
  for (const room of raw.rooms) {
    if (!isObject(room) || !isUuid(room.id)) {
      throw contractError('booking-room-item');
    }
  }
  for (const pax of raw.passengers) {
    if (!isObject(pax) || !isUuid(pax.id) || typeof pax.fullName !== 'string') {
      throw contractError('booking-passenger-item');
    }
  }
  return raw as unknown as BookingDetail;
}

export function validateMyBookingsListResponse(raw: unknown, expectedBookerUserId?: string): BookingDetail[] {
  if (!Array.isArray(raw)) throw contractError('bookings-array');
  return raw.map(item => validateBookingDetailResponse(item, undefined, expectedBookerUserId));
}

export function formatVnd(amount: number | null | undefined): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '—';
  return `${Math.round(amount).toLocaleString('vi-VN')} ₫`;
}

export const formatTripDateTime = formatVietnamDateTime;
export { timingStatusLabel };

export function tripStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'IN_PROGRESS': return 'Đang diễn ra';
    case 'APPROVED': return 'Sắp khởi hành';
    case 'COMPLETED': return 'Đã hoàn thành';
    case 'CANCELLED': return 'Đã hủy';
    case 'DRAFT': return 'Bản nháp';
    case 'PENDING_REVIEW': return 'Đang xem xét';
    default: return status ?? 'Chưa cập nhật';
  }
}

export function bookingStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'CONFIRMED': return 'Đã xác nhận';
    case 'PENDING_PAYMENT': return 'Chờ thanh toán';
    case 'EXPIRED': return 'Đã hết hạn';
    case 'CANCELLED': return 'Đã hủy';
    default: return status ?? 'Chưa cập nhật';
  }
}

export function paymentStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'PAID': return 'Đã thanh toán';
    case 'UNPAID': return 'Chưa thanh toán';
    case 'EXCEPTION': return 'Cần đối soát';
    case 'REFUND_REQUIRED': return 'Cần hoàn tiền';
    default: return status ?? 'Chưa cập nhật';
  }
}

export async function getPassengerHome(signal?: AbortSignal, expectedUserId?: string): Promise<PassengerHomeView> {
  const raw = await api.request<unknown>('/passenger/me/home', { method: 'GET', signal });
  return validatePassengerHomeResponse(raw, expectedUserId);
}

export async function listPassengerTrips(signal?: AbortSignal): Promise<PersonalTripView[]> {
  const raw = await api.request<unknown>('/passenger/me/trips', { method: 'GET', signal });
  return validatePersonalTripsListResponse(raw);
}

/**
 * FIX-08: Tracks the ACTUAL transport-level start timestamp of the latest getPassengerTripDetail request per bookingId.
 * Prevents React Query in-flight promise deduplication from tricking QR reconciliation into accepting a pre-mutation fetch.
 */
const tripDetailLastRequestStartedAt = new Map<string, number>();
let tripDetailRequestGeneration = 0;

export function getLastTripDetailRequestStartMs(bookingId: string): number | null {
  return tripDetailLastRequestStartedAt.get(bookingId.trim().toLowerCase()) ?? null;
}

export function clearTripDetailRequestStartTracking(): void {
  tripDetailLastRequestStartedAt.clear();
}

export type TripDetailFetchResult = {
  data: PersonalTripDetailView;
  requestStartedAtMs: number;
  requestGeneration: number;
};

/**
 * G0.4: Attaches actual transport request generation and start timestamp directly to the returned result.
 */
export async function getPassengerTripDetailWithMeta(
  bookingId: string,
  signal?: AbortSignal,
): Promise<TripDetailFetchResult> {
  const validId = assertBookingUuid(bookingId);
  const requestGeneration = ++tripDetailRequestGeneration;
  const requestStartedAtMs = Date.now();
  tripDetailLastRequestStartedAt.set(validId.toLowerCase(), requestStartedAtMs);
  const raw = await api.request<unknown>(`/passenger/me/trips/${validId}`, { method: 'GET', signal });
  return {
    data: validateTripDetailResponse(raw, validId),
    requestStartedAtMs,
    requestGeneration,
  };
}

export async function getPassengerTripDetail(bookingId: string, signal?: AbortSignal): Promise<PersonalTripDetailView> {
  const res = await getPassengerTripDetailWithMeta(bookingId, signal);
  return res.data;
}

export async function listMyBookings(signal?: AbortSignal, expectedBookerUserId?: string): Promise<BookingDetail[]> {
  const raw = await api.request<unknown>('/bookings/me', { method: 'GET', signal });
  return validateMyBookingsListResponse(raw, expectedBookerUserId);
}

export async function getBookingDetail(
  bookingId: string,
  signal?: AbortSignal,
  expectedBookerUserId?: string,
): Promise<BookingDetail> {
  const validId = assertBookingUuid(bookingId);
  const raw = await api.request<unknown>(`/bookings/${validId}`, { method: 'GET', signal });
  return validateBookingDetailResponse(raw, validId, expectedBookerUserId);
}

export async function getPassengerProfile(signal?: AbortSignal, expectedUserId?: string): Promise<PassengerProfileView> {
  const raw = await api.request<unknown>('/passenger/me/profile', { method: 'GET', signal });
  return validateProfileResponse(raw, expectedUserId);
}

export async function updatePassengerProfile(
  body: PassengerProfileUpdateRequest,
  expectedUserId?: string,
): Promise<PassengerProfileView> {
  const raw = await api.request<unknown>('/passenger/me/profile', {
    method: 'PATCH',
    body,
  });
  return validateProfileResponse(raw, expectedUserId);
}

export function changePassengerPassword(body: ChangePasswordRequest): Promise<void> {
  return api.request<void>('/auth/change-password', {
    method: 'POST',
    body,
  });
}
