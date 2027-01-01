import type { MaterialIconName } from '@/components/passenger/MaterialIcon';
import { ApiError } from '@/lib/api';

/**
 * Maps ship area types and Vietnamese/English display names to semantic icons
 * for Ship Explorer deck carousels.
 */
export function areaSemanticIcon(
  areaType: string | null | undefined,
  displayName: string | null | undefined,
): MaterialIconName {
  const haystack = `${areaType ?? ''} ${displayName ?? ''}`.toLowerCase();
  if (/spa|wellness|massage|sauna|gym|fitness/.test(haystack)) return 'spa';
  if (/reception|lễ tân|le tan|lobby|sảnh|sanh|concierge/.test(haystack)) return 'concierge';
  if (/technical|kỹ thuật|ky thuat|engine|máy|utility|crew|hậu cần|hau can|hệ thống|storage|kho/.test(haystack)) return 'build';
  if (/restaurant|dining|nhà hàng|nha hang|bar|cafe|cà phê|lounge|ẩm thực|buffet|bếp/.test(haystack)) return 'restaurant';
  if (/service|dịch vụ|dich vu|shop|boutique|store/.test(haystack)) return 'room_service';
  if (/deck|boong|pool|hồ bơi|ho boi|sun|ngoài trời/.test(haystack)) return 'sailing';
  return 'explore';
}

export type ShipMapErrorCopy = {
  title: string;
  message: string;
};

/**
 * Maps ship-map API / decoder errors to user-safe Vietnamese copy without
 * exposing raw contract codes, URLs, byte limits, or server diagnostics.
 */
export function resolveShipMapErrorCopy(
  error: unknown,
  isOfflineMode = false,
): ShipMapErrorCopy {
  const code = error instanceof ApiError
    ? error.code
    : (typeof error === 'object' && error !== null && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
        ? (error as { code: string }).code
        : undefined);
  const status = error instanceof ApiError
    ? error.status
    : (typeof error === 'object' && error !== null && 'status' in error && typeof (error as { status?: unknown }).status === 'number'
        ? (error as { status: number }).status
        : undefined);

  if (code === 'OFFLINE_SHIP_MAP_UNAVAILABLE') {
    return {
      title: 'Chưa có bản đồ ngoại tuyến',
      message: 'Chưa có sơ đồ đã lưu cho chuyến này.',
    };
  }
  if (code === 'CONTRACT_VIOLATION') {
    return {
      title: 'Bản đồ tàu chưa sẵn sàng',
      message: 'Bản đồ tàu chưa sẵn sàng trên thiết bị này. Thử lại hoặc quay về chuyến đi.',
    };
  }
  if (status === 401 || status === 403 || code === 'UNAUTHORIZED' || code === 'FORBIDDEN') {
    return {
      title: 'Không thể truy cập sơ đồ tàu',
      message: 'Tài khoản hiện không có quyền xem sơ đồ tàu cho chuyến đi này.',
    };
  }
  if (isOfflineMode || status === 0 || code === 'NETWORK_ERROR' || code === 'TIMEOUT') {
    return {
      title: 'Chưa thể kết nối',
      message: 'Không thể tải sơ đồ tàu lúc này. Kiểm tra kết nối mạng rồi thử lại.',
    };
  }
  return {
    title: 'Chưa tải được bản đồ tàu',
    message: 'Sơ đồ tàu tạm thời chưa khả dụng. Vui lòng thử lại hoặc quay về chuyến đi.',
  };
}
