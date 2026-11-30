import { serviceNoteFingerprint } from './onboard-contracts';
import type { PendingServiceOperation } from './service-operation-store';
import type { ServiceRequest } from './passenger-types';

/** Mirrors CheckinService.normalizeAndValidateE164Phone; never invent a country prefix. */
export function emergencyContact(name: string, phone: string) {
  const contactName = name.trim();
  let contactPhone = phone.trim().replace(/[\s\-.()]+/g, '');
  if (contactPhone.startsWith('00')) contactPhone = '+' + contactPhone.slice(2);
  else if (/^0[1-9]\d{8,9}$/.test(contactPhone)) contactPhone = '+84' + contactPhone.slice(1);
  const nameError = !contactName ? 'Nhập họ tên người liên hệ.'
    : Array.from(contactName).length > 255 ? 'Họ tên tối đa 255 ký tự.' : undefined;
  const phoneError = !phone.trim() ? 'Nhập số điện thoại người liên hệ.'
    : !/^\+[1-9]\d{6,14}$/.test(contactPhone) ? 'Nhập số Việt Nam bắt đầu bằng 0 hoặc số quốc tế có mã quốc gia, ví dụ +84….' : undefined;
  return { name: contactName, phone: contactPhone, nameError, phoneError, valid: !nameError && !phoneError };
}

/** Clearing a durable intent requires the complete original payload, not just its resource. */
export function verifyServiceRecovery(row: ServiceRequest, pending: PendingServiceOperation) {
  if (!pending.payload) throw new Error('Thao tác cũ thiếu nội dung để đối chiếu. Giữ mã yêu cầu và liên hệ quầy hỗ trợ kiểm tra.');
  if (row.bookingId !== pending.bookingId || row.bookingPassengerId !== pending.bookingPassengerId
    || row.serviceId !== pending.serviceId || row.quantity !== pending.payload.quantity
    || (row.scheduleId ?? null) !== pending.payload.scheduleId
    || serviceNoteFingerprint(row.note ?? '') !== pending.payload.noteFingerprint)
    throw new Error('Yêu cầu đã lưu chưa khớp toàn bộ nội dung thao tác. Mã yêu cầu được giữ để tiếp tục đối chiếu.');
}

export function sameProgramSchedule(expected: { startTime: string; endTime: string }, current: { startTime: string; endTime: string }) {
  return Date.parse(expected.startTime) === Date.parse(current.startTime)
    && Date.parse(expected.endTime) === Date.parse(current.endTime);
}

export function registrationTimingError(kind: 'confirm' | 'edit' | 'cancel', resource: { startTime: string; endTime: string; status: string } | undefined, now = Date.now()) {
  if (!resource) return undefined; // Read grants differ; Backend still checks the target under lock.
  if (kind === 'cancel' && Date.parse(resource.startTime) <= now) return 'Hoạt động hoặc tour đã bắt đầu, không thể hủy đăng ký.';
  if (kind === 'confirm' && (!['OPEN', 'FULL'].includes(resource.status) || !(Date.parse(resource.endTime) > now)))
    return 'Hoạt động hoặc tour không còn nhận xác nhận tham gia.';
  return undefined;
}

export function mayClearRejectedServiceIntent(status: number, newKey: string | undefined, persistedKey: string) {
  // A rejection of a replay says nothing about the outcome of the earlier attempt.
  return !!newKey && newKey === persistedKey && [400, 403, 422].includes(status);
}
