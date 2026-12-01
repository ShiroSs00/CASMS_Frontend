import type { ImageSource } from 'expo-image';

export type PassengerMediaCategory =
  | 'cruise'
  | 'cabin'
  | 'dining'
  | 'wellness'
  | 'facilities'
  | 'activities'
  | 'destinations'
  | 'fallback';

export type PassengerMediaKind =
  | 'official-photo'
  | 'model-render'
  | 'destination-photo'
  | 'licensed-experience'
  | 'brand-artwork'
  | 'fallback';

export type PassengerMediaSourceKind =
  | 'project'
  | 'wikimedia'
  | 'pexels'
  | 'unsplash'
  | 'model-render'
  | 'brand';

export type PassengerMediaEntry = {
  id: string;
  category: PassengerMediaCategory;
  mediaKind?: PassengerMediaKind;
  sourceKind?: PassengerMediaSourceKind;
  asset: ImageSource;
  source: string;
  sourceUrl: string;
  author: string;
  license: string;
  licenseUrl?: string;
  alt: string;
  width: number;
  height: number;
  illustrative: boolean;
  attributionRequired: boolean;
  modified?: boolean;
  destinationCode?: string;
  cabinTypeId?: string;
  shipTypeId?: string;
};

/** Centralized verified media registry for OceVie Passenger App (offline-ready bundled WebP). */
export const PASSENGER_MEDIA: readonly PassengerMediaEntry[] = [
  // Cruise (5)
  {
    id: 'cruise-sea-day',
    category: 'cruise',
    asset: require('../../assets/ocevie/media/cruise/cruise-sea-day.webp'),
    source: 'CASMS Project Media',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Trải nghiệm ngày trên biển và không gian đại dương',
    width: 1280,
    height: 714,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'cruise-sunset',
    category: 'cruise',
    asset: require('../../assets/ocevie/media/cruise/cruise-sunset.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Burning_Sky_Cruise_Ship_(5638749068).jpg',
    author: 'Aah-Yeah',
    license: 'CC BY 2.0',
    alt: 'Du thuyền trên biển lúc hoàng hôn',
    width: 1280,
    height: 889,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'cruise-harbor',
    category: 'cruise',
    asset: require('../../assets/ocevie/media/cruise/cruise-harbor.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:A_cruise_ship_sails_past_Cochin_Port,_Vallarpadam_Island.jpg',
    author: 'Rangan Datta Wiki',
    license: 'CC BY-SA 4.0',
    alt: 'Du thuyền neo đậu tại cảng biển',
    width: 1280,
    height: 848,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'cruise-halong-editorial',
    category: 'cruise',
    asset: require('../../assets/ocevie/media/cruise/cruise-halong-editorial.webp'),
    source: 'CASMS Project Media',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Hải trình du thuyền qua vịnh biển châu Á',
    width: 1280,
    height: 714,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'cruise-danang-editorial',
    category: 'cruise',
    asset: require('../../assets/ocevie/media/cruise/cruise-danang-editorial.webp'),
    source: 'CASMS Project Media',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Hải trình ven biển miền Trung lúc nắng đẹp',
    width: 1280,
    height: 714,
    illustrative: true,
    attributionRequired: false,
  },

  // Cabin (4)
  {
    id: 'cabin-interior',
    category: 'cabin',
    asset: require('../../assets/ocevie/media/cabin/cabin-interior.webp'),
    source: 'CASMS Project Media',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Không gian cabin tiêu chuẩn trên du thuyền OceVie',
    width: 900,
    height: 502,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'cabin-oceanview',
    category: 'cabin',
    asset: require('../../assets/ocevie/media/cabin/cabin-oceanview.webp'),
    source: 'CASMS Project Media',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Cabin cửa sổ hướng biển trên du thuyền OceVie',
    width: 900,
    height: 502,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'cabin-balcony',
    category: 'cabin',
    asset: require('../../assets/ocevie/media/cabin/cabin-balcony.webp'),
    source: 'CASMS Project Media',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Cabin có ban công riêng hướng đại dương',
    width: 900,
    height: 502,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'cabin-suite',
    category: 'cabin',
    asset: require('../../assets/ocevie/media/cabin/cabin-suite.webp'),
    source: 'CASMS Project Media',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Không gian Suite cao cấp trên du thuyền',
    width: 900,
    height: 502,
    illustrative: true,
    attributionRequired: false,
  },

  // Dining (4)
  {
    id: 'dining-main',
    category: 'dining',
    asset: require('../../assets/ocevie/media/dining/dining-main.webp'),
    source: 'CASMS Project Media',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Không gian ẩm thực nhà hàng chính trên du thuyền',
    width: 900,
    height: 502,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'dining-afternoon-tea',
    category: 'dining',
    asset: require('../../assets/ocevie/media/dining/dining-afternoon-tea.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:2023-09-16_in_Bristol,_Wikipedia_Hannover_meets_other_Wikipedians_in_The_Library_Afternoon_Tea_Parler_01.jpg',
    author: 'Bernd Schwabe',
    license: 'CC BY-SA 4.0',
    alt: 'Trà chiều và bánh ngọt tinh tế',
    width: 860,
    height: 484,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dining-fine',
    category: 'dining',
    asset: require('../../assets/ocevie/media/dining/dining-fine.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:DZ6_2629_A_cozy_table_for_two_-_soft_lights_a_single_orchid_and_the_promise_of_a_perfect_evening.jpg',
    author: 'PattayaPatrol',
    license: 'CC BY-SA 4.0',
    alt: 'Nhà hàng fine dining sang trọng',
    width: 860,
    height: 572,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dining-cafe',
    category: 'dining',
    asset: require('../../assets/ocevie/media/dining/dining-cafe.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:A_person_holds_a_cup_of_cappuccino_featuring_intricate_latte_art,_sitting_at_a_caf%C3%A9_table.jpg',
    author: 'Shixart1985',
    license: 'CC BY 2.0',
    alt: 'Không gian café và đồ uống trên tàu',
    width: 860,
    height: 574,
    illustrative: true,
    attributionRequired: true,
  },

  // Wellness (3)
  {
    id: 'wellness-spa',
    category: 'wellness',
    asset: require('../../assets/ocevie/media/wellness/wellness-spa.webp'),
    source: 'CASMS Project Media',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Không gian spa và thư giãn trên tàu',
    width: 900,
    height: 502,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'wellness-massage',
    category: 'wellness',
    asset: require('../../assets/ocevie/media/wellness/wellness-massage.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:11_Private_SPA_Cottage.jpg',
    author: 'Park Weggis (Nutzungsrechteinhaber)',
    license: 'CC BY-SA 3.0 de',
    alt: 'Trị liệu thư giãn và chăm sóc sức khỏe',
    width: 860,
    height: 574,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'wellness-fitness',
    category: 'wellness',
    asset: require('../../assets/ocevie/media/wellness/wellness-fitness.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Morning_Yoga_(134921595).jpeg',
    author: 'Baruc Acosta',
    license: 'CC BY-SA 3.0',
    alt: 'Tập luyện buổi sáng và cân bằng năng lượng',
    width: 860,
    height: 573,
    illustrative: true,
    attributionRequired: true,
  },

  // Facilities (4)
  {
    id: 'facility-pool',
    category: 'facilities',
    asset: require('../../assets/ocevie/media/facilities/facility-pool.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:DZ6_3557_Sun-drenched_poolside_palms_overlooking_the_calm_blue_sea_at_Klaeng_Kachet_Rayong_-_a_perfect_tropical_escape.jpg',
    author: 'PattayaPatrol',
    license: 'CC BY-SA 4.0',
    alt: 'Hồ bơi hướng biển trên boong tàu',
    width: 900,
    height: 599,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'facility-sundeck',
    category: 'facilities',
    asset: require('../../assets/ocevie/media/facilities/facility-sundeck.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Here_Comes_The_Sun_-_Flickr_-_A_Guy_Named_Nyal.jpg',
    author: 'A Guy Named Nyal',
    license: 'CC BY-SA 2.0',
    alt: 'Boong tắm nắng nhìn ra đại dương',
    width: 900,
    height: 600,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'facility-lounge',
    category: 'facilities',
    asset: require('../../assets/ocevie/media/facilities/facility-lounge.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Lobby,_Royal_Hawaiian_Hotel,_Kalakaua_Avenue,_Waikiki,_Honolulu,_HI.jpg',
    author: 'w_lemay',
    license: 'CC BY-SA 2.0',
    alt: 'Phòng chờ thư giãn sang trọng',
    width: 900,
    height: 675,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'facility-theater',
    category: 'facilities',
    asset: require('../../assets/ocevie/media/facilities/facility-theater.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:D%C3%BClmen,_Buldern,_D%C3%BClmener_Sommer_--_2018_--_8825.jpg',
    author: 'Dietmar Rabich',
    license: 'CC BY-SA 4.0',
    alt: 'Nhà hát biểu diễn nghệ thuật',
    width: 900,
    height: 600,
    illustrative: true,
    attributionRequired: true,
  },

  // Activities (3)
  {
    id: 'activities-entertainment',
    category: 'activities',
    asset: require('../../assets/ocevie/media/activities/activities-entertainment.webp'),
    source: 'CASMS Project Media',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Chương trình giải trí buổi tối trên du thuyền',
    width: 900,
    height: 502,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'activities-coastal-excursion',
    category: 'activities',
    asset: require('../../assets/ocevie/media/activities/activities-coastal-excursion.webp'),
    source: 'CASMS Project Media',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Trải nghiệm tham quan ven biển trong hành trình',
    width: 900,
    height: 502,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'activities-music',
    category: 'activities',
    asset: require('../../assets/ocevie/media/activities/activities-music.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:USAFE_Jazz_Band_in_Ukraine_-_Chernivtsi_Concert_(5832283).jpg',
    author: 'U.S. Air Force photo by Airman 1st Class Jennifer Zima',
    license: 'Public domain',
    alt: 'Biểu diễn âm nhạc trực tiếp buổi tối',
    width: 860,
    height: 547,
    illustrative: true,
    attributionRequired: false,
  },

  // Destinations (10 verified Asian ports)
  {
    id: 'dest-singapore',
    category: 'destinations',
    asset: require('../../assets/ocevie/media/destinations/singapore-marina-bay.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Costa_Victoria_approaching_MBCCS.JPG',
    author: '7',
    license: 'CC BY-SA 3.0',
    alt: 'Cảng du thuyền Marina Bay, Singapore',
    width: 1200,
    height: 654,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dest-yokohama',
    category: 'destinations',
    asset: require('../../assets/ocevie/media/destinations/yokohama-osanbashi.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Osanbashi_Pier_Building.jpg',
    author: 'Fred Cherrygarden',
    license: 'CC BY-SA 4.0',
    alt: 'Bến cảng Osanbashi, Yokohama, Nhật Bản',
    width: 1200,
    height: 800,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dest-halong',
    category: 'destinations',
    asset: require('../../assets/ocevie/media/destinations/ha-long-bay.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:20190926_Ha_Long_Bay-12.jpg',
    author: 'Balon Greyjoy',
    license: 'CC0 1.0',
    alt: 'Vịnh Hạ Long, Việt Nam',
    width: 1200,
    height: 800,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'dest-danang',
    category: 'destinations',
    asset: require('../../assets/ocevie/media/destinations/da-nang-panorama.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Han_River_in_Da_Nang_at_sunrise.jpg',
    author: 'Christophe95',
    license: 'CC BY-SA 4.0',
    alt: 'Đà Nẵng lúc bình minh, Việt Nam',
    width: 1200,
    height: 619,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dest-hongkong',
    category: 'destinations',
    asset: require('../../assets/ocevie/media/destinations/hong-kong-victoria.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Panorama_of_Hong_Kong_Harbour_from_The_Peak_dllu.jpg',
    author: 'Dllu',
    license: 'CC BY-SA 4.0',
    alt: 'Cảng Victoria, Hồng Kông',
    width: 1200,
    height: 477,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dest-busan',
    category: 'destinations',
    asset: require('../../assets/ocevie/media/destinations/busan-port.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Busan_Port_in_2018.jpg',
    author: 'Christophe95',
    license: 'CC BY-SA 4.0',
    alt: 'Cảng Busan, Hàn Quốc',
    width: 1200,
    height: 828,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dest-keelung',
    category: 'destinations',
    asset: require('../../assets/ocevie/media/destinations/keelung-harbour.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Keelung_Inner_Harbor_20230717.jpg',
    author: 'Bigmorr',
    license: 'CC BY-SA 4.0',
    alt: 'Cảng Keelung',
    width: 1200,
    height: 675,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dest-kobe',
    category: 'destinations',
    asset: require('../../assets/ocevie/media/destinations/kobe-port.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:151229_Kobe_Port_Japan02bs.jpg',
    author: '663highland',
    license: 'CC BY-SA 3.0',
    alt: 'Cảng Kobe, Nhật Bản',
    width: 1200,
    height: 800,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dest-nagasaki',
    category: 'destinations',
    asset: require('../../assets/ocevie/media/destinations/kyushu-nagasaki.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:20190202_Nagasaki_harbor-2.jpg',
    author: 'Balon Greyjoy',
    license: 'CC0 1.0',
    alt: 'Cảng Nagasaki, Kyushu, Nhật Bản',
    width: 1200,
    height: 798,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'dest-port-klang',
    category: 'destinations',
    asset: require('../../assets/ocevie/media/destinations/port-klang-cruise.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:MY-port-klang-cruise-center.jpg',
    author: 'Balou46',
    license: 'CC BY-SA 4.0',
    alt: 'Cảng du thuyền Port Klang, Malaysia',
    width: 1200,
    height: 761,
    illustrative: true,
    attributionRequired: true,
  },

  // Fallback (2)
  {
    id: 'fallback-ocean',
    category: 'fallback',
    asset: require('../../assets/ocevie/media/fallback/fallback-ocean.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:DZ6_0643_Twilight_over_a_calm_sea_dotted_with_silhouetted_boats_as_the_sun_slips_beneath_a_dramatic_cloud-streaked_sky.jpg',
    author: 'PattayaPatrol',
    license: 'CC BY-SA 4.0',
    alt: 'Mặt biển xanh dịu và đường chân trời',
    width: 1280,
    height: 852,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'fallback-waves',
    category: 'fallback',
    asset: require('../../assets/ocevie/media/fallback/fallback-waves.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Maug_Island_-_as_seen_from_Navy_P-3_cockpit_on_SAR_mission_-_1988.jpg',
    author: 'Mark Thorngren',
    license: 'CC BY-SA 4.0',
    alt: 'Sóng biển xanh thẳm đại dương',
    width: 1280,
    height: 891,
    illustrative: true,
    attributionRequired: true,
  },
] as const;

const mediaById = new Map<string, PassengerMediaEntry>(PASSENGER_MEDIA.map(item => [item.id, item]));
const mediaByCategory = (category: PassengerMediaCategory) => PASSENGER_MEDIA.filter(item => item.category === category);

function hashSeed(seed: string) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function pickFrom<T>(items: readonly T[], seed: string): T {
  return items[hashSeed(seed) % items.length];
}

function normalize(value: string | null | undefined) {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function getMediaById(id: string): PassengerMediaEntry | undefined {
  return mediaById.get(id);
}

export function resolveFallbackMedia(seed = 'ocevie'): PassengerMediaEntry {
  return pickFrom(mediaByCategory('fallback'), seed);
}

/** Deterministic illustrative cruise hero based on verified cruiseId and lifecycle. */
export function resolveCruiseMedia(input: { cruiseId?: string | null; cruiseStatus?: string | null }): PassengerMediaEntry {
  const pool = mediaByCategory('cruise');
  const seed = `${input.cruiseId ?? ''}:${input.cruiseStatus ?? ''}`;
  if (!input.cruiseId) return pool[0];
  return pickFrom(pool, seed);
}

/** Strict destination resolver: only returns a place photo when the verified destination name matches. */
export function resolveDestinationMedia(nameOrCode?: string | null): PassengerMediaEntry {
  const text = normalize(nameOrCode);
  if (text.includes('singapore') || text.includes('marina bay')) return mediaById.get('dest-singapore')!;
  if (text.includes('yokohama') || text.includes('osanbashi')) return mediaById.get('dest-yokohama')!;
  if (text.includes('ha long') || text.includes('halong')) return mediaById.get('dest-halong')!;
  if (text.includes('da nang') || text.includes('danang')) return mediaById.get('dest-danang')!;
  if (text.includes('hong kong') || text.includes('victoria')) return mediaById.get('dest-hongkong')!;
  if (text.includes('busan')) return mediaById.get('dest-busan')!;
  if (text.includes('keelung')) return mediaById.get('dest-keelung')!;
  if (text.includes('kobe')) return mediaById.get('dest-kobe')!;
  if (text.includes('nagasaki') || text.includes('kyushu')) return mediaById.get('dest-nagasaki')!;
  if (text.includes('port klang') || text.includes('klang')) return mediaById.get('dest-port-klang')!;
  return resolveFallbackMedia(text || 'destination');
}

export function resolveCabinMedia(cabinType?: string | null): PassengerMediaEntry {
  const key = (cabinType ?? '').toUpperCase();
  if (key === 'SUITE') return mediaById.get('cabin-suite')!;
  if (key === 'BALCONY') return mediaById.get('cabin-balcony')!;
  if (key === 'OCEAN_VIEW') return mediaById.get('cabin-oceanview')!;
  return mediaById.get('cabin-interior')!;
}

export function resolveServiceMedia(input: { id?: string; categoryName?: string | null; type?: string | null; name?: string | null }): PassengerMediaEntry {
  const text = normalize(`${input.type ?? ''} ${input.categoryName ?? ''} ${input.name ?? ''}`);
  if (text.includes('tra chieu') || text.includes('tea')) return mediaById.get('dining-afternoon-tea')!;
  if (text.includes('cafe') || text.includes('coffee') || text.includes('ca phe') || text.includes('drink') || text.includes('do uong')) {
    return mediaById.get('dining-cafe')!;
  }
  if (text.includes('fine') || text.includes('wine') || text.includes('dinner') || text.includes('toi')) {
    return mediaById.get('dining-fine')!;
  }
  if (text.includes('dining') || text.includes('am thuc') || text.includes('nha hang') || text.includes('buffet') || text.includes('food')) {
    return mediaById.get('dining-main')!;
  }
  if (text.includes('massage') || text.includes('tri lieu')) return mediaById.get('wellness-massage')!;
  if (text.includes('yoga') || text.includes('gym') || text.includes('fitness')) return mediaById.get('wellness-fitness')!;
  if (text.includes('spa') || text.includes('wellness') || text.includes('thu gian')) return mediaById.get('wellness-spa')!;
  if (text.includes('pool') || text.includes('ho boi')) return mediaById.get('facility-pool')!;
  if (text.includes('lounge')) return mediaById.get('facility-lounge')!;
  return pickFrom([...mediaByCategory('dining'), ...mediaByCategory('wellness'), ...mediaByCategory('facilities')], input.id ?? text);
}

export function resolveActivityMedia(input: { id?: string; kind?: 'activity' | 'excursion'; name?: string | null }): PassengerMediaEntry {
  if (input.kind === 'excursion') return mediaById.get('activities-coastal-excursion')!;
  const text = normalize(input.name);
  if (text.includes('nhac') || text.includes('music') || text.includes('jazz') || text.includes('piano')) {
    return mediaById.get('activities-music')!;
  }
  if (text.includes('yoga') || text.includes('the duc') || text.includes('fitness')) {
    return mediaById.get('wellness-fitness')!;
  }
  if (text.includes('theater') || text.includes('nha hat') || text.includes('show') || text.includes('bieu dien')) {
    return mediaById.get('facility-theater')!;
  }
  return pickFrom(mediaByCategory('activities'), input.id ?? text);
}

export function resolveFacilityMedia(nameOrType?: string | null): PassengerMediaEntry {
  const text = normalize(nameOrType);
  if (text.includes('pool') || text.includes('ho boi')) return mediaById.get('facility-pool')!;
  if (text.includes('sun') || text.includes('boong')) return mediaById.get('facility-sundeck')!;
  if (text.includes('theater') || text.includes('nha hat')) return mediaById.get('facility-theater')!;
  if (text.includes('lounge') || text.includes('phong cho')) return mediaById.get('facility-lounge')!;
  return pickFrom(mediaByCategory('facilities'), text || 'facility');
}

/** Classify provenance truthfully without ever promoting illustrative media to official photography. */
export function resolveMediaKind(entry: PassengerMediaEntry): PassengerMediaKind {
  if (entry.mediaKind) return entry.mediaKind;
  if (entry.category === 'fallback') return 'fallback';
  if (entry.category === 'destinations' && entry.source === 'Wikimedia Commons' && entry.sourceUrl) {
    return 'destination-photo';
  }
  if (entry.source === 'Wikimedia Commons' && entry.sourceUrl) {
    return 'licensed-experience';
  }
  return 'brand-artwork';
}

/** Entity-aware ship resolver: deterministic, never claims illustrative photos are official ship photos. */
export function resolveShipMedia(input: {
  shipId?: string | null;
  shipTypeId?: string | null;
  shipName?: string | null;
  cruiseId?: string | null;
  cruiseStatus?: string | null;
}): PassengerMediaEntry {
  const seed = input.shipId ?? input.shipTypeId ?? input.cruiseId ?? input.shipName ?? '';
  if (!seed) return mediaById.get('cruise-sea-day')!;
  return resolveCruiseMedia({ cruiseId: seed, cruiseStatus: input.cruiseStatus });
}

/** Strict destination-first excursion resolver: uses verified destination photo only when port matches. */
export function resolveExcursionMedia(input: {
  id?: string;
  portName?: string | null;
  destinationName?: string | null;
  name?: string | null;
}): PassengerMediaEntry {
  const place = input.destinationName ?? input.portName;
  if (place) {
    const dest = resolveDestinationMedia(place);
    if (dest.category === 'destinations') return dest;
  }
  return resolveActivityMedia({ id: input.id, kind: 'excursion', name: input.name });
}

/** Deduplicate verified media entries for galleries; never fabricate a multi-photo gallery by repeating one image. */
export function resolveEntityGallery(
  primary: PassengerMediaEntry,
  extras: readonly (PassengerMediaEntry | null | undefined)[] = [],
): PassengerMediaEntry[] {
  const seen = new Set<string>([primary.id]);
  const result: PassengerMediaEntry[] = [primary];
  for (const item of extras) {
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

export function formatMediaAttribution(entry: PassengerMediaEntry): string {
  const kind = resolveMediaKind(entry);
  const prefix =
    kind === 'destination-photo'
      ? 'Ảnh địa danh'
      : kind === 'model-render'
        ? 'Mô hình không gian'
        : kind === 'official-photo'
          ? 'Ảnh chính thức'
          : 'Ảnh minh họa';
  if (entry.attributionRequired && entry.author && entry.license) {
    return `${prefix} · ${entry.author} (${entry.license})`;
  }
  return entry.illustrative ? prefix : '';
}
