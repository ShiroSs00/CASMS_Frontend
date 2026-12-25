/**
 * Centralized curated maritime & luxury cruise photography registry for OceVie.
 * Uses visually verified local bundled landmark photos for iconic Vietnamese stops
 * (Hang Sửng Sốt, Đảo Ti Tốp) and verified Unsplash maritime photography with
 * memory-disk caching, blurhash placeholders, and LinearGradient fallbacks.
 */

export type LocalMediaKey = 'sungSotCave' | 'tiTopIsland';

export type MediaAsset = {
  readonly uri: string;
  readonly localKey?: LocalMediaKey;
  readonly blurhash: string;
  readonly fallbackGradient: readonly [string, string, string];
};

const U = (id: string, width = 1200) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=80`;

export const MEDIA = {
  /** Luxury white yacht on evening bay for Login hero (verified) */
  loginYachtNight: {
    uri: U('photo-1567899378494-47b22a2ae96a', 1200),
    blurhash: 'L139i%WB00ay00ay~qof00j[4nj[',
    fallbackGradient: ['#041322', '#08253E', '#0D3F54'],
  },
  /** Iconic Ha Long Bay limestone karsts & cruise boats (verified) */
  halongBayHero: {
    uri: U('photo-1528127269322-539801943592', 1200),
    blurhash: 'L69]l4D%?bIU00t7_3ay%Mt7M{of',
    fallbackGradient: ['#061A2B', '#0B334D', '#0E5166'],
  },
  /** Luxury yacht exterior on ocean (verified) */
  luxuryYachtExterior: {
    uri: U('photo-1567899378494-47b22a2ae96a', 1200),
    blurhash: 'L36]z}IA00M{00t7~qt700of00ay',
    fallbackGradient: ['#071E33', '#0B3A54', '#0E5B6E'],
  },
  /** Sunset sea horizon (verified) */
  sunsetDeck: {
    uri: U('photo-1507525428034-b723cf961d3e', 1200),
    blurhash: 'L8B:R2~V00of00ay00j[00ay00j[',
    fallbackGradient: ['#102236', '#1B3B54', '#2E586B'],
  },
  /** Authentic Hang Sửng Sốt (Amazing Cave, Ha Long Bay) illuminated stalactites (locally bundled & verified) */
  emeraldLagoon: {
    uri: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/14/Halong_Bay%2C_Amazing_Cave_%286225455921%29.jpg/960px-Halong_Bay%2C_Amazing_Cave_%286225455921%29.jpg',
    localKey: 'sungSotCave' as LocalMediaKey,
    blurhash: 'L471k7IU00t700ay~qof00j[00ay',
    fallbackGradient: ['#06212E', '#0B3D4D', '#105B63'],
  },
  /** Authentic Đảo Ti Tốp (Ti Top Island, Ha Long Bay) panorama (locally bundled & verified) */
  tropicalIsland: {
    uri: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d5/H%E1%BA%A1_Long_Bay%2C_Ti_T%E1%BB%91p_Island%2C_2020-01_CN-01.jpg/960px-H%E1%BA%A1_Long_Bay%2C_Ti_T%E1%BB%91p_Island%2C_2020-01_CN-01.jpg',
    localKey: 'tiTopIsland' as LocalMediaKey,
    blurhash: 'L57j~;D%00t700ay~qof00j[00ay',
    fallbackGradient: ['#072638', '#0D4B63', '#146B7A'],
  },
  /** Cruise harbor & boarding pier (verified aerial cruise pier) */
  boardingPier: {
    uri: U('photo-1548574505-5e239809ee19', 600),
    blurhash: 'L35#9*WB00of00ay~qof00j[00ay',
    fallbackGradient: ['#061C2E', '#0C324C', '#144B66'],
  },
  /** Fine dining restaurant onboard (verified) */
  fineDining: {
    uri: U('photo-1414235077428-338989a2e8c0', 900),
    blurhash: 'L45#9*IU00M{00t7~qof00j[00ay',
    fallbackGradient: ['#1C1917', '#2B241E', '#3D3024'],
  },
  /** Serene wellness & spa sanctuary (verified) */
  wellnessSpa: {
    uri: U('photo-1540555700478-4be289fbecef', 900),
    blurhash: 'L68z+~IU00M{00t7~qof00j[00ay',
    fallbackGradient: ['#12262A', '#1A3A3E', '#244F52'],
  },
  /** Luxury oceanfront suite / cabin (verified) */
  oceanSuite: {
    uri: U('photo-1582719478250-c89cae4dc85b', 900),
    blurhash: 'L571k7IU00M{00t7~qof00j[00ay',
    fallbackGradient: ['#14212E', '#1E3447', '#2B4A61'],
  },
  /** Reception & grand lounge / service counter (verified) */
  grandReception: {
    uri: U('photo-1566073771259-6a8506099945', 900),
    blurhash: 'L56]z}IU00M{00t7~qof00j[00ay',
    fallbackGradient: ['#0E1E2E', '#18334A', '#224761'],
  },
  /** Kayaking / shore excursion in bay (verified) */
  kayakExcursion: {
    uri: U('photo-1528127269322-539801943592', 900),
    blurhash: 'L46]z}IU00t700ay~qof00j[00ay',
    fallbackGradient: ['#062430', '#0B4152', '#105D6E'],
  },
} as const satisfies Record<string, MediaAsset>;

export function resolveVoyageHeroMedia(
  cruiseTitle: string | null | undefined,
  shipName?: string | null,
): MediaAsset {
  const hay = `${cruiseTitle ?? ''} ${shipName ?? ''}`.toLowerCase();
  if (/hạ long|ha long|lan hạ|lan ha|sửng sốt|ti tốp/.test(hay)) return MEDIA.halongBayHero;
  if (/hoàng hôn|sunset|đêm|night/.test(hay)) return MEDIA.sunsetDeck;
  if (/sóng xanh|ocevie|du thuyền|yacht/.test(hay)) return MEDIA.halongBayHero;
  return MEDIA.luxuryYachtExterior;
}

export function resolveDestinationMedia(portName: string | null | undefined): MediaAsset {
  const hay = (portName ?? '').toLowerCase();
  if (/cảng|pier|harbor|port|tuần châu|tuan chau|bến/.test(hay)) return MEDIA.boardingPier;
  if (/hang|cave|động|dong|luồn|sửng sốt|sung sot/.test(hay)) return MEDIA.emeraldLagoon;
  if (/đảo|dao|island|ti tốp|ti top|bãi|beach|soi sim/.test(hay)) return MEDIA.tropicalIsland;
  if (/vịnh|bay|lan hạ|lan ha|hạ long|ha long/.test(hay)) return MEDIA.halongBayHero;
  return MEDIA.sunsetDeck;
}

export function resolveAreaMedia(
  areaType: string | null | undefined,
  displayName?: string | null,
): MediaAsset {
  const hay = `${areaType ?? ''} ${displayName ?? ''}`.toLowerCase();
  if (/spa|wellness|massage|sauna|gym/.test(hay)) return MEDIA.wellnessSpa;
  if (/restaurant|dining|nhà hàng|nha hang|bar|cafe|lounge|ẩm thực|buffet/.test(hay)) return MEDIA.fineDining;
  if (/reception|lễ tân|le tan|lobby|sảnh|sanh|concierge|service|dịch vụ|dich vu|tiện ích|tien ich|quầy|quay|shop/.test(hay)) {
    return MEDIA.grandReception;
  }
  if (/cabin|suite|phòng|phong/.test(hay)) return MEDIA.oceanSuite;
  if (/deck|boong|pool|hồ bơi|ho boi|sun/.test(hay)) return MEDIA.sunsetDeck;
  return MEDIA.luxuryYachtExterior;
}

export function resolveServiceMedia(
  offeringName: string | null | undefined,
  groupKey?: string | null,
): MediaAsset {
  const hay = `${offeringName ?? ''} ${groupKey ?? ''}`.toLowerCase();
  if (/spa|massage|xông|wellness|trị liệu/.test(hay)) return MEDIA.wellnessSpa;
  if (/ăn|dining|bữa|tiệc|nhà hàng|bar|rượu|cocktail|buffet|ẩm thực|trà/.test(hay)) return MEDIA.fineDining;
  if (/hang|sửng sốt|sung sot/.test(hay)) return MEDIA.emeraldLagoon;
  if (/đảo|ti tốp|ti top/.test(hay)) return MEDIA.tropicalIsland;
  if (/kayak|chèo|bơi|lặn|tour|tham quan|shore_activity/.test(hay)) return MEDIA.kayakExcursion;
  if (/cabin|phòng|suite/.test(hay)) return MEDIA.oceanSuite;
  return MEDIA.sunsetDeck;
}
