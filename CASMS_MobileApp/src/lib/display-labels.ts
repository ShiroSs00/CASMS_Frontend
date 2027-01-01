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
  SERVICE_AREA: 'Khu vực dịch vụ',
  OTHER: 'Khu vực chung',
  CABIN: 'Khu vực cabin',
  CABIN_AREA: 'Khu vực cabin',
  DINING: 'Nhà hàng & ẩm thực',
  RESTAURANT: 'Nhà hàng',
  BAR: 'Quầy bar & đồ uống',
  LOUNGE: 'Sảnh & phòng chờ',
  RECEPTION: 'Lễ tân',
  SPA: 'Spa & thư giãn',
  WELLNESS: 'Chăm sóc sức khỏe',
  POOL: 'Hồ bơi',
  DECK: 'Boong tàu',
  SUNDECK: 'Boong ngắm cảnh',
  ENTERTAINMENT: 'Giải trí & hoạt động',
  ACTIVITY: 'Khu vực hoạt động',
  ACTIVITY_SPACE: 'Khu vực hoạt động',
  PUBLIC: 'Không gian chung',
  TECHNICAL: 'Khu vực kỹ thuật',
  CREW: 'Khu vực thủy thủ đoàn',
};

const CRUISE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Bản nháp',
  PENDING_APPROVAL: 'Chờ phê duyệt',
  APPROVED: 'Đã phê duyệt',
  OPEN_FOR_SALE: 'Đang mở bán',
  READY: 'Sẵn sàng khởi hành',
  IN_PROGRESS: 'Đang diễn ra',
  COMPLETED: 'Đã hoàn thành',
  CANCELLED: 'Đã hủy',
};

const PASSENGER_STATUS_LABELS: Record<string, string> = {
  CONFIRMED: 'Đã xác nhận',
  ACTIVE: 'Đang hoạt động',
  PENDING: 'Chờ xác nhận',
  HOLD: 'Đang giữ chỗ',
  CANCELLED: 'Đã hủy',
  NO_SHOW: 'Vắng mặt',
};

const POS_DEVICE_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Hoạt động',
  INACTIVE: 'Ngưng hoạt động',
  REVOKED: 'Đã thu hồi',
  MAINTENANCE: 'Đang bảo trì',
};

const ATTENDANCE_STATUS_LABELS: Record<string, string> = {
  ATTENDED: 'Đã điểm danh',
  PRESENT: 'Có mặt',
  CHECKED_IN: 'Đã check-in',
  ABSENT: 'Vắng mặt',
  NO_SHOW: 'Vắng mặt',
  PENDING: 'Chờ xác nhận',
};

const DECK_CODE_LABELS: Record<string, string> = {
  D01_MAIN: 'Boong chính',
  D02_UPPER: 'Boong trên',
  D03_TERRACE: 'Boong sân hiên',
  D04_SUN: 'Boong tắm nắng',
};

const REGULATION_SCOPE_LABELS: Record<string, string> = {
  COMMON: 'Áp dụng chung',
  SHIP: 'Áp dụng trên tàu',
  CRUISE: 'Áp dụng cho chuyến đi',
  CABIN: 'Áp dụng cho cabin',
  PORT: 'Áp dụng tại cảng',
};

const NUMERIC_DECK_CODE_PATTERN = /^D0*([1-9]\d?)$/;

export function deckDisplayLabel(
  deckCode: string | null | undefined,
  displayName?: string | null,
): string | null {
  const serverName = displayName?.trim();
  if (serverName) return serverName;
  const rawCode = deckCode?.trim();
  if (!rawCode) return null;
  const normalized = rawCode.toUpperCase();
  if (DECK_CODE_LABELS[normalized]) return DECK_CODE_LABELS[normalized];
  const numericMatch = NUMERIC_DECK_CODE_PATTERN.exec(normalized);
  if (numericMatch) return `Boong ${numericMatch[1]}`;
  return 'Boong chưa xác định';
}

export function cruiseStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Chưa cập nhật';
  const normalized = status.trim().toUpperCase();
  return CRUISE_STATUS_LABELS[normalized] ?? status;
}

export function passengerStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Chưa cập nhật';
  const normalized = status.trim().toUpperCase();
  return PASSENGER_STATUS_LABELS[normalized] ?? status;
}

export function posDeviceStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Chưa xác định';
  const normalized = status.trim().toUpperCase();
  return POS_DEVICE_STATUS_LABELS[normalized] ?? status;
}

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

export function regulationScopeLabel(scopeKind: string | null | undefined): string {
  if (!scopeKind) return 'Áp dụng chung';
  const normalized = scopeKind.trim().toUpperCase();
  return REGULATION_SCOPE_LABELS[normalized] ?? 'Phạm vi áp dụng';
}
