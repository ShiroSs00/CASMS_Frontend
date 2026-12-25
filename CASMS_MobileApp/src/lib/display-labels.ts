/**
 * MOB09-F06 (UI-04): Centralized Vietnamese display-label mappings for backend enums
 * and operational labels without mutating backend enum contract values.
 */

const CHECKIN_STATUS_LABELS: Record<string, string> = {
  CHECKED_IN: 'Đã check-in',
  NOT_CHECKED_IN: 'Chưa check-in',
  PENDING: 'Chờ check-in',
  BOARDED: 'Đã lên tàu',
  NO_SHOW: 'Vắng mặt',
  CANCELLED: 'Đã hủy',
};

const AREA_TYPE_LABELS: Record<string, string> = {
  SERVICE: 'Khu vực dịch vụ',
  OTHER: 'Khu vực chung',
  CABIN: 'Khu vực cabin',
  DINING: 'Nhà hàng & ẩm thực',
  RESTAURANT: 'Nhà hàng',
  LOUNGE: 'Sảnh & phòng chờ',
  RECEPTION: 'Lễ tân',
  SPA: 'Spa & thư giãn',
  WELLNESS: 'Chăm sóc sức khỏe',
  POOL: 'Hồ bơi',
  SUNDECK: 'Boong ngắm cảnh',
  ENTERTAINMENT: 'Giải trí & hoạt động',
  ACTIVITY: 'Khu vực hoạt động',
  PUBLIC: 'Không gian chung',
  TECHNICAL: 'Khu vực kỹ thuật',
  CREW: 'Khu vực thủy thủ đoàn',
};

const ATTENDANCE_STATUS_LABELS: Record<string, string> = {
  ATTENDED: 'Đã điểm danh',
  PRESENT: 'Có mặt',
  CHECKED_IN: 'Đã check-in',
  ABSENT: 'Vắng mặt',
  NO_SHOW: 'Vắng mặt',
  PENDING: 'Chờ xác nhận',
};

export function checkinStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Chưa cập nhật';
  const normalized = status.trim().toUpperCase();
  return CHECKIN_STATUS_LABELS[normalized] ?? status;
}

export function areaTypeLabel(areaType: string | null | undefined): string {
  if (!areaType) return 'Khu vực trên tàu';
  const normalized = areaType.trim().toUpperCase();
  return AREA_TYPE_LABELS[normalized] ?? areaType;
}

export function attendanceStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Chưa cập nhật';
  const normalized = status.trim().toUpperCase();
  return ATTENDANCE_STATUS_LABELS[normalized] ?? status;
}
