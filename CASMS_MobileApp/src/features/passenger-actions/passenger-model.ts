import type { BookingDetail, BookingPassenger, Package, Registration, Service, UserMe } from './passenger-types';
import type { PersonalVoyage } from './passenger-api';

export function personalPermissions(owner: string | undefined, me: UserMe | undefined): string[] | null {
  if (!owner || !me || me.userId !== owner || me.status !== 'ACTIVE' || !me.roles.length || !me.roles.every(r => r === 'PASSENGER')) return null;
  return me.effectivePermissions;
}

export function voyagePassenger(voyage: PersonalVoyage | undefined, booking: BookingDetail | undefined, passengerId?: string | null) {
  if (!voyage || !booking || booking.bookingId !== voyage.bookingId || booking.cruiseId !== voyage.cruiseId
    || booking.bookingStatus !== 'Confirmed') return undefined;
  return booking.passengers.find(person => person.bookingPassengerId === voyage.bookingPassengerId
    && person.participationStatus === 'Active' && person.ownedByCurrentUser !== false
    && (!passengerId || person.passengerId === passengerId));
}

export function voyageAllowsActions(status?: PersonalVoyage['cruiseStatus']) {
  return !!status && status !== 'COMPLETED' && status !== 'CANCELLED';
}
export function positiveQuantity(value: string): number {
  if (!/^\d+$/.test(value.trim())) throw new Error('Số lượng phải là số nguyên dương.');
  const quantity = Number(value);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2147483647) throw new Error('Số lượng không hợp lệ.');
  return quantity;
}
export function quantityError(value: string): string | undefined {
  try { positiveQuantity(value); return undefined; }
  catch (error) { return error instanceof Error ? error.message : 'Số lượng không hợp lệ.'; }
}
export function usablePassengers(booking: BookingDetail | undefined, confirmed = true): BookingPassenger[] {
  if (!booking || (confirmed ? booking.bookingStatus !== 'Confirmed' : booking.bookingStatus === 'Cancelled')) return [];
  // Ownership is checked by BE. Never substitute a user UUID for bookingPassengerId.
  return booking.passengers.filter(p => p.participationStatus === 'Active');
}
export function packageFits(p: Package, booking: BookingDetail) {
  if (p.status !== 'ACTIVE' || booking.bookingStatus !== 'Draft') return false;
  const start = booking.departureDatetime.slice(0, 10); const end = booking.returnDatetime.slice(0, 10);
  return (!p.startDate || p.startDate <= start) && (!p.endDate || p.endDate >= end);
}
export function canRegister(status: string, endTime: string, available: number | null, quantity: number, now = Date.now()) {
  return status === 'OPEN' && Date.parse(endTime) > now && (available === null || available >= quantity);
}
export function registrationActions(row: Registration): ('confirm' | 'edit' | 'cancel')[] {
  if (row.status === 'PENDING') return ['confirm', 'edit', 'cancel'];
  return row.status === 'CONFIRMED' ? ['cancel'] : [];
}
export function serviceRequestActions(status: string): ('edit' | 'cancel')[] {
  return status === 'REQUESTED' ? ['edit', 'cancel'] : status === 'ACCEPTED' ? ['cancel'] : [];
}
export function serviceRequestInput(service: Service, quantity: string, note: string) {
  const amount = positiveQuantity(quantity);
  if (service.status !== 'ACTIVE') throw new Error('Dịch vụ hiện không tiếp nhận yêu cầu.');
  if (service.capacity !== null && amount > service.capacity) throw new Error('Số lượng vượt quá khả năng tiếp nhận của dịch vụ.');
  if (note.length > 500) throw new Error('Ghi chú tối đa 500 ký tự.');
  return { quantity: amount, note: note.trim() };
}
export function money(amount: number | null | undefined, currency: string | null | undefined) {
  if (amount === null || amount === undefined || !Number.isFinite(amount) || !currency) return 'Chưa có giá';
  try { return new Intl.NumberFormat('vi-VN', { style: 'currency', currency }).format(amount); }
  catch { return `${amount.toLocaleString('vi-VN')} ${currency}`; }
}
export function priceLabel(amount: number | null | undefined, currency: string | null | undefined) {
  if (amount === 0) return 'Miễn phí';
  return money(amount, currency);
}
export function dateTime(value: string | null | undefined, timeZone?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa cập nhật';
  const date = new Date(value);
  if (!timeZone) {
    try {
      const timePart = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
      const datePart = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
      return `${timePart} · ${datePart}`;
    } catch {
      return `${new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }).format(date)}`;
    }
  }
  const options = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
  try {
    return new Intl.DateTimeFormat('vi-VN', { ...options, timeZone, timeZoneName: 'shortOffset' }).format(date).replace('GMT', 'UTC');
  } catch {
    return `${new Intl.DateTimeFormat('vi-VN', { ...options, timeZone: 'UTC' }).format(date)} UTC`;
  }
}
const programStatuses: Record<string, string> = {
  PLANNED: 'Sắp diễn ra',
  OPEN: 'Đang nhận đăng ký',
  FULL: 'Hết chỗ',
  CLOSED: 'Đã đóng đăng ký',
  IN_PROGRESS: 'Đang diễn ra',
  COMPLETED: 'Đã kết thúc',
  CANCELLED: 'Đã hủy',
};
export const programStatusLabel = (status: string) => programStatuses[status.toUpperCase()] ?? statusText(status);

const serviceRequestStatuses: Record<string, string> = {
  REQUESTED: 'Đang chờ tiếp nhận',
  ACCEPTED: 'Đã tiếp nhận',
  IN_PROGRESS: 'Đang phục vụ',
  COMPLETED: 'Hoàn tất',
  REJECTED: 'Đã từ chối',
  CANCELLED: 'Đã hủy',
};
export const serviceRequestStatusLabel = (status: string) => serviceRequestStatuses[status.toUpperCase()] ?? statusText(status);
const statuses: Record<string, string> = { BASIC: 'Cơ bản', PREMIUM: 'Cao cấp', ADVANCED: 'Nâng cao', DINING: 'Ẩm thực', WELLNESS: 'Thư giãn', LAUNDRY: 'Giặt ủi', Draft: 'Nháp', Confirmed: 'Đã xác nhận', Cancelled: 'Đã hủy', REQUESTED: 'Đang chờ', ACCEPTED: 'Đã tiếp nhận', IN_PROGRESS: 'Đang thực hiện', COMPLETED: 'Hoàn tất', REJECTED: 'Đã từ chối', CANCELLED: 'Đã hủy', PENDING: 'Chờ xác nhận', CONFIRMED: 'Đã xác nhận', OPEN: 'Đang mở', FULL: 'Hết chỗ', PLANNED: 'Đã lên kế hoạch', ACTIVE: 'Đang hoạt động', INACTIVE: 'Ngừng hoạt động', PAID: 'Đã thanh toán', OVERDUE: 'Quá hạn', INTERIOR: 'Phòng trong', OCEAN_VIEW: 'Phòng cửa sổ biển', BALCONY: 'Phòng ban công', SUITE: 'Suite', INCLUDED: 'Đã bao gồm', OPTIONAL: 'Tùy chọn' };
export const statusText = (status: string) => statuses[status] ?? status;
