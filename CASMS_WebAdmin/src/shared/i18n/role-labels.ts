import { CLEAN_CORE_ROLE_LABELS } from '@/shared/api/clean-core-roles'

/** Presentation labels only; this map does not create roles or grant work scope. */
export const roleLabels: Record<string, string> = {
  ...CLEAN_CORE_ROLE_LABELS,
  HR_MANAGER: 'Quản lý nhân sự',
  ONBOARD_STAFF: 'Nhân viên trên tàu',
  BOOKING_AGENT: 'Nhân viên đặt chỗ',
  CUSTOMER_SERVICE: 'Chăm sóc khách hàng',
  CHECKIN_STAFF: 'Nhân viên làm thủ tục',
  POS: 'Thiết bị bán hàng',
}
