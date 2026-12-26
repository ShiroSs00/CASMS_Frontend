import type { MaterialIconName } from '@/components/passenger/MaterialIcon';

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
