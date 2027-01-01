import type {
  PersonalTripDetailView,
  TripEntitlementDetail,
  TripServiceMenuView,
  TripStopSchedule,
} from './passenger-clean-core-types';

export type EntitlementDisplayStatus =
  | 'ACTIVE_NOW'
  | 'UPCOMING'
  | 'EXPIRED'
  | 'REVOKED_OR_INACTIVE'
  | 'SCHEDULED_INFO'
  | 'UNKNOWN';

export type EntitlementGroupKey =
  | 'ONBOARD_SERVICE'
  | 'ONBOARD_ACTIVITY'
  | 'SHORE_ACTIVITY'
  | 'SHIP_INCLUDED'
  | 'OTHER';

export const SYNC_COMPLETENESS_LABELS: Record<string, string> = {
  NOT_STARTED: 'Chưa bắt đầu chuyến đi',
  IN_PROGRESS_SYNC_INCOMPLETE: 'Đang trong chuyến · dữ liệu đồng bộ chưa đầy đủ',
  COMPLETED_VOYAGE: 'Chuyến đi đã hoàn thành',
  COMPLETED_NO_RECORDED_EVENTS: 'Đã hoàn thành · không có sự kiện ghi nhận',
  SYNCHRONIZED_AND_CLOSED: 'Đã đồng bộ đầy đủ và chốt dữ liệu',
  UNDER_RECONCILIATION: 'Đang đối soát dữ liệu',
  COMPLETED_AWAITING_POS_SYNC: 'Đã hoàn thành · chờ thiết bị dịch vụ đồng bộ',
  COMPLETED_SYNC_STATUS_UNKNOWN: 'Đã hoàn thành · chưa xác định trạng thái đồng bộ',
  NO_RECORDED_EVENTS_SYNC_UNKNOWN: 'Chưa có sự kiện ghi nhận · chưa rõ trạng thái đồng bộ',
};

export function syncCompletenessLabel(status: string | null | undefined): string {
  if (!status) return 'Chưa rõ trạng thái đồng bộ';
  return SYNC_COMPLETENESS_LABELS[status] ?? status;
}

export function timingStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'ON_SCHEDULE': return 'Đúng lịch trình';
    case 'DELAYED_ESTIMATE': return 'Dự kiến chậm lịch';
    case 'ACTUAL_RECORDED': return 'Đã ghi nhận thực tế';
    case 'ACTUAL_DELAYED': return 'Thực tế chậm lịch';
    default: return status ?? 'Chưa cập nhật';
  }
}

export function menuProvenanceLabel(provenance: string | null | undefined): string {
  switch (provenance) {
    case 'CURRENT_INFORMATIONAL':
      return 'Thực đơn tham khảo hiện tại (có thể thay đổi)';
    case 'APPROVED_SNAPSHOT':
      return 'Thực đơn đã chốt theo chuyến đi';
    default:
      return provenance ?? 'Chưa rõ nguồn thực đơn';
  }
}

/**
 * Exact Backend entitlementSource values from BookingPaymentService.java:
 * - SERVICE_PACKAGE
 * - SHIP_INCLUDED
 */
export function entitlementSourceLabel(source: string | null | undefined): string {
  switch (source) {
    case 'SERVICE_PACKAGE': return 'Theo gói dịch vụ';
    case 'SHIP_INCLUDED': return 'Quyền lợi có sẵn trên tàu';
    default: return source ?? 'Chưa rõ nguồn';
  }
}

export function formatEntitlementValidity(
  validFrom: string | null | undefined,
  validTo: string | null | undefined,
): string | null {
  const fromParsed = parseStrictIsoTimestamp(validFrom);
  const toParsed = parseStrictIsoTimestamp(validTo);
  if (fromParsed === 'MALFORMED' || toParsed === 'MALFORMED') {
    return 'Chưa xác minh thời gian hiệu lực';
  }
  if (fromParsed !== null && toParsed !== null && fromParsed > toParsed) {
    return 'Khoảng thời gian hiệu lực không hợp lệ';
  }
  if (fromParsed !== null && toParsed !== null) {
    return `${formatVietnamDateTime(validFrom)} → ${formatVietnamDateTime(validTo)}`;
  }
  if (fromParsed !== null) {
    return `Từ ${formatVietnamDateTime(validFrom)}`;
  }
  if (toParsed !== null) {
    return `Đến ${formatVietnamDateTime(validTo)}`;
  }
  return null;
}

function parseStrictIsoTimestamp(value: string | null | undefined): number | null | 'MALFORMED' {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !value.trim()) return 'MALFORMED';
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 'MALFORMED';
}

/**
 * Strict entitlement validity classification (FIX-R07):
 * - Malformed timestamps or inverted validFrom > validTo NEVER produce ACTIVE_NOW.
 * - HAS_ENTITLEMENT with inactive status NEVER produces ACTIVE_NOW.
 * - currentlyScheduled NEVER grants availability authorization.
 */
export function classifyEntitlement(
  item: TripEntitlementDetail,
  nowMs = Date.now(),
): { key: EntitlementDisplayStatus; label: string } {
  const status = (item.status ?? '').toUpperCase();

  if (['REVOKED', 'CANCELLED', 'VOID', 'INACTIVE', 'DISABLED'].includes(status)) {
    return { key: 'REVOKED_OR_INACTIVE', label: 'Không còn hiệu lực' };
  }

  const validFrom = parseStrictIsoTimestamp(item.validFrom);
  const validTo = parseStrictIsoTimestamp(item.validTo);
  if (validFrom === 'MALFORMED' || validTo === 'MALFORMED') {
    return { key: 'UNKNOWN', label: 'Chưa xác minh thời gian hiệu lực' };
  }
  if (validFrom !== null && validTo !== null && validFrom > validTo) {
    return { key: 'UNKNOWN', label: 'Khoảng thời gian hiệu lực không hợp lệ' };
  }
  if (validTo !== null && nowMs > validTo) {
    return { key: 'EXPIRED', label: 'Đã hết hiệu lực' };
  }
  if (validFrom !== null && nowMs < validFrom) {
    return { key: 'UPCOMING', label: 'Chưa đến thời gian sử dụng' };
  }

  // Only explicit status === 'ACTIVE' (within validFrom..validTo) is ACTIVE_NOW.
  if (status === 'ACTIVE') {
    return { key: 'ACTIVE_NOW', label: 'Đang có hiệu lực' };
  }
  if (item.currentlyScheduled) {
    return { key: 'SCHEDULED_INFO', label: 'Đang trong khung tổ chức' };
  }
  return { key: 'UNKNOWN', label: item.status || 'Chưa rõ trạng thái' };
}

/**
 * Exact Backend benefitCategory values from CruisePlanningService.java:
 * - ONBOARD_SERVICE
 * - ONBOARD_ACTIVITY
 * - SHORE_ACTIVITY
 * - SHIP_INCLUDED
 */
export function groupEntitlementKey(item: TripEntitlementDetail): EntitlementGroupKey {
  switch ((item.benefitCategory ?? '').toUpperCase()) {
    case 'ONBOARD_SERVICE': return 'ONBOARD_SERVICE';
    case 'ONBOARD_ACTIVITY': return 'ONBOARD_ACTIVITY';
    case 'SHORE_ACTIVITY': return 'SHORE_ACTIVITY';
    case 'SHIP_INCLUDED': return 'SHIP_INCLUDED';
    default: return 'OTHER';
  }
}

export const ENTITLEMENT_GROUP_LABELS: Record<EntitlementGroupKey, string> = {
  ONBOARD_SERVICE: 'Dịch vụ trên tàu',
  ONBOARD_ACTIVITY: 'Hoạt động trên tàu',
  SHORE_ACTIVITY: 'Hoạt động trên bờ',
  SHIP_INCLUDED: 'Quyền lợi có sẵn trên tàu',
  OTHER: 'Quyền lợi khác',
};

/** Join menus strictly by cruiseOfferingId — never by offeringName or array index. */
export function menusForOffering(
  menus: readonly TripServiceMenuView[],
  cruiseOfferingId: string,
): TripServiceMenuView[] {
  const target = cruiseOfferingId.toLowerCase();
  return menus.filter(menu => menu.cruiseOfferingId.toLowerCase() === target);
}

/**
 * Resolve current or next pending stop from actual Backend itinerary contract (FIX-R05).
 * Backend actualStatus is 'RECORDED' | 'NOT_RECORDED' with actualArrivedAt / actualDepartedAt.
 * Already-departed stops (actualDepartedAt != null) are NEVER returned as upcoming.
 */
export function resolveNextStop(itinerary: readonly TripStopSchedule[]): {
  kind: 'current-port' | 'next-pending' | 'none';
  stop: TripStopSchedule | null;
} {
  if (!itinerary.length) return { kind: 'none', stop: null };
  const sorted = itinerary.slice().sort((a, b) => a.seq - b.seq);

  // 1. Currently docked: actualArrivedAt recorded and actualDepartedAt is null.
  const currentPort = sorted.find(stop => Boolean(stop.actualArrivedAt) && !stop.actualDepartedAt);
  if (currentPort) return { kind: 'current-port', stop: currentPort };

  // 2. Next pending stop: actualDepartedAt is null (not yet departed).
  const nextPending = sorted.find(stop => !stop.actualDepartedAt);
  if (nextPending) return { kind: 'next-pending', stop: nextPending };

  return { kind: 'none', stop: null };
}

/**
 * Format timestamp strictly in Asia/Ho_Chi_Minh (UTC+7).
 * Never silently falls back to arbitrary device local timezone.
 */
export function formatVietnamDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Chưa cập nhật';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Chưa cập nhật';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    const vn = new Date(ms + 7 * 60 * 60 * 1000);
    const hh = String(vn.getUTCHours()).padStart(2, '0');
    const mm = String(vn.getUTCMinutes()).padStart(2, '0');
    const dd = String(vn.getUTCDate()).padStart(2, '0');
    const mo = String(vn.getUTCMonth() + 1).padStart(2, '0');
    return `${hh}:${mm} ${dd}/${mo}/${vn.getUTCFullYear()}`;
  }
}

export function validateTripDetailMatch(
  detail: PersonalTripDetailView | undefined,
  expectedBookingId: string | null | undefined,
): PersonalTripDetailView | null {
  if (!detail || !expectedBookingId) return null;
  if (detail.bookingId.toLowerCase() !== expectedBookingId.toLowerCase()) return null;
  return detail;
}

export type ServicesFilter = 'ALL' | 'SERVICE' | 'ACTIVITY' | 'ACTIVE' | 'SCHEDULED';

export function filterEntitlements(
  items: readonly TripEntitlementDetail[],
  filter: ServicesFilter,
  nowMs = Date.now(),
): TripEntitlementDetail[] {
  return items.filter(item => {
    if (filter === 'ALL') return true;
    const group = groupEntitlementKey(item);
    if (filter === 'SERVICE') return group === 'ONBOARD_SERVICE' || group === 'SHIP_INCLUDED' || group === 'OTHER';
    if (filter === 'ACTIVITY') return group === 'ONBOARD_ACTIVITY' || group === 'SHORE_ACTIVITY';
    if (filter === 'ACTIVE') return classifyEntitlement(item, nowMs).key === 'ACTIVE_NOW';
    if (filter === 'SCHEDULED') return item.currentlyScheduled;
    return true;
  });
}

export type UsageHistoryPresentation = {
  isMissing: boolean;
  isPartial: boolean;
  usageCountText: string;
  attendanceCountText: string;
  usageCountLabel: string;
  attendanceCountLabel: string;
  usageEmptyText: string;
  attendanceEmptyText: string;
  partialBannerText: string | null;
};

/**
 * V5.1 R05: Truthful presentation for passenger usage & attendance history
 * distinguishing missing/unsynced vs PARTIAL vs COMPLETE known zero.
 */
export function describeUsageHistoryState(
  usage: {
    syncCompleteness?: string | null;
    validUsageCount?: number | null;
    attendanceCount?: number | null;
  } | null | undefined,
): UsageHistoryPresentation {
  if (!usage) {
    return {
      isMissing: true,
      isPartial: false,
      usageCountText: '—',
      attendanceCountText: '—',
      usageCountLabel: 'Lượt dùng dịch vụ',
      attendanceCountLabel: 'Lượt điểm danh',
      usageEmptyText: 'Chưa có dữ liệu đồng bộ.',
      attendanceEmptyText: 'Chưa có dữ liệu đồng bộ.',
      partialBannerText: null,
    };
  }
  const normalized = (usage.syncCompleteness ?? '').trim().toUpperCase();
  const usageCountText =
    typeof usage.validUsageCount === 'number' && Number.isFinite(usage.validUsageCount)
      ? String(usage.validUsageCount)
      : '—';
  const attendanceCountText =
    typeof usage.attendanceCount === 'number' && Number.isFinite(usage.attendanceCount)
      ? String(usage.attendanceCount)
      : '—';

  if (normalized === 'PARTIAL') {
    return {
      isMissing: false,
      isPartial: true,
      usageCountText,
      attendanceCountText,
      usageCountLabel: 'Lượt dịch vụ đã đồng bộ',
      attendanceCountLabel: 'Lượt điểm danh đã đồng bộ',
      usageEmptyText: 'Chưa có sự kiện sử dụng dịch vụ đã đồng bộ.',
      attendanceEmptyText: 'Chưa có sự kiện điểm danh đã đồng bộ.',
      partialBannerText: 'Một phần dữ liệu ngoại tuyến có thể đang chờ đồng bộ lên máy chủ.',
    };
  }
  if (normalized === 'COMPLETE') {
    return {
      isMissing: false,
      isPartial: false,
      usageCountText,
      attendanceCountText,
      usageCountLabel: 'Lượt dùng dịch vụ',
      attendanceCountLabel: 'Lượt điểm danh',
      usageEmptyText: 'Chưa có sự kiện sử dụng dịch vụ.',
      attendanceEmptyText: 'Chưa có sự kiện điểm danh hoạt động.',
      partialBannerText: null,
    };
  }
  return {
    isMissing: false,
    isPartial: false,
    usageCountText,
    attendanceCountText,
    usageCountLabel: 'Lượt dịch vụ đã ghi nhận',
    attendanceCountLabel: 'Lượt điểm danh đã ghi nhận',
    usageEmptyText: 'Chưa có sự kiện sử dụng dịch vụ đã ghi nhận.',
    attendanceEmptyText: 'Chưa có sự kiện điểm danh đã ghi nhận.',
    partialBannerText: null,
  };
}
