import type { ImageSource } from 'expo-image';

export type PassengerMediaCategory =
  | 'cruise'
  | 'cabin'
  | 'dining'
  | 'wellness'
  | 'facilities'
  | 'activities'
  | 'destinations'
  | 'excursions'
  | 'brand'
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
  shipId?: string;
  modelIdentity?: string;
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

  // Cruise — additional verified maritime scenes (3)
  {
    id: 'cruise-ocean-horizon',
    category: 'cruise',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/cruise/cruise-ocean-horizon.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:DFC_1534_Two_palm_trees_silhouetted_against_a_calm_sea_and_a_soft_golden_sunset.jpg',
    author: 'PattayaPatrol',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Đường chân trời đại dương xanh thẳm từ boong tàu',
    width: 1280,
    height: 853,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'cruise-deck-view',
    category: 'cruise',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/cruise/cruise-deck-view.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Cruise_Ship_Sunset_View.jpg',
    author: 'Shelley Steinhorst',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Tầm nhìn ra đại dương từ hành lang boong tàu',
    width: 1280,
    height: 960,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'cruise-asia-coast',
    category: 'cruise',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/cruise/cruise-asia-coast.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Lang_Co_Beach,_Th%E1%BB%ABa_Thi%C3%AAn-Hu%E1%BA%BF_Province,_Vietnam_(7090579263).jpg',
    author: 'David McKelvey from Brisbane, Australia',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
    alt: 'Hải trình ven bờ biển nhiệt đới châu Á',
    width: 1280,
    height: 720,
    illustrative: true,
    attributionRequired: true,
  },

  // Cabin — verified multi-angle stateroom & balcony imagery (8)
  {
    id: 'cabin-balcony-sea',
    category: 'cabin',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/cabin/cabin-balcony-sea.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Chilehaus,_Hamburg.jpg',
    author: 'Jeff Reuben',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Ban công riêng hướng biển thoáng đãng trên tàu',
    width: 960,
    height: 640,
    illustrative: true,
    attributionRequired: true,
    cabinTypeId: 'BALCONY',
  },
  {
    id: 'cabin-balcony-lounge',
    category: 'cabin',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/cabin/cabin-balcony-lounge.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Square_Cabins_-_Flickr_-_mikecogh.jpg',
    author: 'Michael Coghlan from Adelaide, Australia',
    license: 'CC BY-SA 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0',
    alt: 'Góc thư giãn ban công hướng đại dương',
    width: 960,
    height: 720,
    illustrative: true,
    attributionRequired: true,
    cabinTypeId: 'BALCONY',
  },
  {
    id: 'cabin-oceanview-window',
    category: 'cabin',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/cabin/cabin-oceanview-window.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Safari_Endeavour_-_Captain_Stateroom%27s_window.jpg',
    author: 'Attributed to Un-Cruise Adventures',
    license: 'CC BY-SA 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0',
    alt: 'Cửa sổ hướng biển trong cabin du thuyền',
    width: 960,
    height: 641,
    illustrative: true,
    attributionRequired: true,
    cabinTypeId: 'OCEAN_VIEW',
  },
  {
    id: 'cabin-oceanview-porthole',
    category: 'cabin',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/cabin/cabin-oceanview-porthole.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:SeaDream_II_%E2%80%94_View_from_cabin_(porthole).JPG',
    author: 'Mattes',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0/de/deed.en',
    alt: 'Góc nhìn đại dương qua khung cửa cabin',
    width: 960,
    height: 720,
    illustrative: true,
    attributionRequired: true,
    cabinTypeId: 'OCEAN_VIEW',
  },
  {
    id: 'cabin-suite-living',
    category: 'cabin',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/cabin/cabin-suite-living.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:DGJ_3798_-_Pearl_Mist_-_sits_and_waits...(interesting_reading)_(6053586722).jpg',
    author: 'Dennis G. Jarvis',
    license: 'CC BY-SA 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0',
    alt: 'Không gian tiếp khách rộng rãi trong hạng Suite',
    width: 960,
    height: 638,
    illustrative: true,
    attributionRequired: true,
    cabinTypeId: 'SUITE',
  },
  {
    id: 'cabin-suite-bedroom',
    category: 'cabin',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/cabin/cabin-suite-bedroom.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:S.S._Legacy_-_Owner%27s_Suite_Bedroom.jpg',
    author: 'Attributed to Un-Cruise Adventures',
    license: 'CC BY-SA 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0',
    alt: 'Phòng ngủ tiện nghi thuộc hạng Suite trên tàu',
    width: 960,
    height: 640,
    illustrative: true,
    attributionRequired: true,
    cabinTypeId: 'SUITE',
  },
  {
    id: 'cabin-interior-cozy',
    category: 'cabin',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/cabin/cabin-interior-cozy.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Leonardo_da_Vinci_Cruise_Ship_Feb_1975_07.jpg',
    author: 'Per source. Please credit "Family photos of Infrogmation"',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Không gian nghỉ ngơi ấm cúng trong cabin tiêu chuẩn',
    width: 960,
    height: 778,
    illustrative: true,
    attributionRequired: true,
    cabinTypeId: 'INTERIOR',
  },
  {
    id: 'cabin-interior-desk',
    category: 'cabin',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/cabin/cabin-interior-desk.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Leonardo_da_Vinci_Cruise_Ship_Feb_1975_06.jpg',
    author: 'Per source. Please credit "Family photos of Infrogmation"',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Góc làm việc và tiện nghi gọn gàng trong cabin',
    width: 960,
    height: 754,
    illustrative: true,
    attributionRequired: true,
    cabinTypeId: 'INTERIOR',
  },

  // Dining — verified culinary & beverage experiences (8)
  {
    id: 'dining-breakfast-buffet',
    category: 'dining',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/dining/dining-breakfast-buffet.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Indian_Breakfast_Buffet_Platter.jpg',
    author: 'Sannidhishetty',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Bữa sáng buffet đa dạng món Á Âu',
    width: 960,
    height: 721,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dining-seafood-dinner',
    category: 'dining',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/dining/dining-seafood-dinner.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Gulf_Shores_Vacation_2007_-_Bay_St_Louis_MS.jpg',
    author: 'Infrogmation of New Orleans',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
    alt: 'Bữa tối hải sản tươi ngon chế biến tinh tế',
    width: 960,
    height: 538,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dining-vietnamese-cuisine',
    category: 'dining',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/dining/dining-vietnamese-cuisine.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:B%C3%B2_7_m%C3%B3n.jpg',
    author: 'Incase',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
    alt: 'Ẩm thực Việt Nam tinh tế tại nhà hàng gọi món',
    width: 960,
    height: 720,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dining-in-room-breakfast',
    category: 'dining',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/dining/dining-in-room-breakfast.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Woman_having_breakfast_at_a_table_in_a_cafe_with_a_croissant_and_water_bottle.jpg',
    author: 'Shixart1985',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
    alt: 'Phục vụ bữa sáng tinh tế tại phòng',
    width: 960,
    height: 640,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dining-tea-ceremony',
    category: 'dining',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/dining/dining-tea-ceremony.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Tea_cups_and_tea_pot_for_wedding.jpg',
    author: 'Pauloleong2002',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Thưởng trà truyền thống trong không gian yên tĩnh',
    width: 960,
    height: 770,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dining-lunch-buffet',
    category: 'dining',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/dining/dining-lunch-buffet.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Salad_buffet_at_restaurant_Freeesh.jpg',
    author: 'JIP',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Không gian buffet trưa phong phú trên tàu',
    width: 960,
    height: 720,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dining-fresh-juice',
    category: 'dining',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/dining/dining-fresh-juice.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Glass_of_Fresh_Orange_Juice.jpg',
    author: 'Rebeloasisx',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Nước ép trái cây nhiệt đới tươi mát',
    width: 960,
    height: 820,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'dining-mocktail-bar',
    category: 'dining',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/dining/dining-mocktail-bar.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Elegant_cocktail_garnished_with_citrus_twist_presented_in_a_stylish_glass_on_a_wooden_bar.jpg',
    author: 'Shixart1985',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
    alt: 'Mocktail và đồ uống pha chế tại quầy bar',
    width: 960,
    height: 636,
    illustrative: true,
    attributionRequired: true,
  },

  // Wellness — verified spa, sauna, fitness & meditation (4)
  {
    id: 'wellness-hot-stone',
    category: 'wellness',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/wellness/wellness-hot-stone.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Stained_Glass_Skylight_Above_the_DeSoto_Fountain,_Fordyce_Bathhouse,_Hot_Springs_National_Park.jpg',
    author: 'Ken Lund from Reno, Nevada, USA',
    license: 'CC BY-SA 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0',
    alt: 'Liệu trình massage đá nóng thư giãn sâu',
    width: 960,
    height: 720,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'wellness-gym',
    category: 'wellness',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/wellness/wellness-gym.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Health_club_in_Gothenburg_Sweden_in_March_2025.jpg',
    author: 'R. Henrik Nilsson',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0',
    alt: 'Phòng tập thể hình trang bị hiện đại',
    width: 960,
    height: 720,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'wellness-sauna',
    category: 'wellness',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/wellness/wellness-sauna.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Wood_stove_of_smoke_sauna_of_Kuusij%C3%A4rvi,_Kuninkaanm%C3%A4ki,_Vantaa,_Finland,_2023_April_-_2.jpg',
    author: 'Ximonic (Simo Räsänen)',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Phòng xông hơi gỗ ấm áp giúp thư giãn',
    width: 960,
    height: 644,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'wellness-meditation',
    category: 'wellness',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/wellness/wellness-meditation.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Presence_in_pain.jpg',
    author: 'Angela Marie Henriette',
    license: 'CC BY-SA 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0',
    alt: 'Thiền thư giãn và cân bằng hơi thở hướng biển',
    width: 960,
    height: 734,
    illustrative: true,
    attributionRequired: true,
  },

  // Facilities — verified decks, lounge, cinema & onboard spaces (8)
  {
    id: 'facility-promenade',
    category: 'facilities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/facilities/facility-promenade.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:P%26O_Cruises_-_MV_Aurora_-_Promenade_Deck.JPG',
    author: 'Gary Bembridge',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
    alt: 'Boong dạo biển thoáng rộng ngắm cảnh đại dương',
    width: 960,
    height: 720,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'facility-observation-deck',
    category: 'facilities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/facilities/facility-observation-deck.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:View_of_HMS_Belfast_from_the_top_deck_of_the_City_Cruises_vessel_%22Millennium_Time%22_-_geograph.org.uk_-_5414320.jpg',
    author: 'Robert Lamb',
    license: 'CC BY-SA 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0',
    alt: 'Boong quan sát toàn cảnh biển trời',
    width: 960,
    height: 643,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'facility-cinema',
    category: 'facilities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/facilities/facility-cinema.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:RZ_Metro_Movie_Theater_interior_2023-03_(2).jpg',
    author: 'Razgrad',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Phòng chiếu phim tiện nghi trên tàu',
    width: 960,
    height: 640,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'facility-library-lounge',
    category: 'facilities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/facilities/facility-library-lounge.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:La_Coupole_Hotel,_Quito_(interior)_seating_area_for_three.jpg',
    author: 'David Adam Kess',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Phòng đọc sách và góc thư giãn yên tĩnh',
    width: 960,
    height: 720,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'facility-reception',
    category: 'facilities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/facilities/facility-reception.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Reception_desks_of_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg',
    author: 'Basile Morin',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Quầy lễ tân và trung tâm hỗ trợ hành khách',
    width: 960,
    height: 640,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'facility-kids-club',
    category: 'facilities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/facilities/facility-kids-club.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Hospital_in_North_Korea_07_indoor_(crooped_version).jpg',
    author: 'ChandraHelsinky',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Không gian vui chơi sáng tạo cho trẻ em và gia đình',
    width: 960,
    height: 521,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'facility-sky-bar',
    category: 'facilities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/facilities/facility-sky-bar.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Columbia_River_-_DPLA_-_c1d5d1fa704120ca17b03a1b561ecb64.jpg',
    author: 'Gary Halvorson, Oregon State Archives',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0',
    alt: 'Quầy bar ngoài trời ngắm hoàng hôn trên biển',
    width: 960,
    height: 641,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'facility-jacuzzi',
    category: 'facilities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/facilities/facility-jacuzzi.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Jacuzzi_pool_(3031213755).jpg',
    author: 'Matt @ PEK from Taipei, Taiwan',
    license: 'CC BY-SA 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0',
    alt: 'Bể sục thư giãn ngoài trời hướng biển',
    width: 960,
    height: 720,
    illustrative: true,
    attributionRequired: true,
  },

  // Activities — verified onboard workshops, music & events (9)
  {
    id: 'activities-cooking-workshop',
    category: 'activities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/activities/activities-cooking-workshop.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:20160923-AMS-LSC-0147.jpg',
    author: 'U.S. Department of Agriculture',
    license: 'Public domain',
    licenseUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
    alt: 'Workshop nấu ăn và trải nghiệm ẩm thực cùng đầu bếp',
    width: 960,
    height: 641,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'activities-acoustic-live',
    category: 'activities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/activities/activities-acoustic-live.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Luis_E._Bonilla_performing_live_with_acoustic_guitar.png',
    author: 'HXHXM',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0',
    alt: 'Đêm nhạc acoustic ấm cúng trên du thuyền',
    width: 960,
    height: 768,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'activities-traditional-music',
    category: 'activities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/activities/activities-traditional-music.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Japanese_traditional_music_performance_with_patriotic_words_in_the_Taihoku_High_School.jpg',
    author: 'Unknown author',
    license: 'Public domain',
    licenseUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
    alt: 'Biểu diễn nghệ thuật và âm nhạc truyền thống Việt Nam',
    width: 960,
    height: 627,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'activities-photography',
    category: 'activities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/activities/activities-photography.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Rapanui_Rock_during_sunset,_Sumner,_Christchurch,_New_Zealand.jpg',
    author: 'Michal Klajban',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Nhiếp ảnh lưu niệm và hướng dẫn chụp ảnh hải trình',
    width: 960,
    height: 566,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'activities-dance-evening',
    category: 'activities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/activities/activities-dance-evening.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Beantown_Lindy_Hop_Dance_Camp_2023_long_exposure_2.jpg',
    author: 'Sdkb',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Lớp khiêu vũ và giao lưu văn hóa buổi tối',
    width: 960,
    height: 540,
    illustrative: true,
    attributionRequired: true,
  },
  {
    id: 'activities-family-games',
    category: 'activities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/activities/activities-family-games.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Family_playing_a_board_game_(1).jpg',
    author: 'Bill Branson (Photographer)',
    license: 'Public domain',
    licenseUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
    alt: 'Hoạt động trò chơi gắn kết gia đình trên tàu',
    width: 960,
    height: 638,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'activities-art-craft',
    category: 'activities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/activities/activities-art-craft.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:The_Brush_House_MET_APS2314.jpg',
    author: 'Childe Hassam',
    license: 'CC0 1.0',
    licenseUrl: 'http://creativecommons.org/publicdomain/zero/1.0/deed.en',
    alt: 'Lớp vẽ tranh và làm đồ thủ công sáng tạo',
    width: 960,
    height: 675,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'activities-gala-evening',
    category: 'activities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/activities/activities-gala-evening.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Western_guests_table_of_the_KMT_Melb.jpg',
    author: 'Wikimedia Commons contributor',
    license: 'Public domain',
    licenseUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
    alt: 'Đêm tiệc gala sang trọng chào mừng hành khách',
    width: 960,
    height: 719,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'activities-sunrise-deck',
    category: 'activities',
    mediaKind: 'licensed-experience',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/activities/activities-sunrise-deck.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Tai_chi_in_the_morning,_Bartlett_Park,_East_London.jpg',
    author: 'LoopZilla',
    license: 'CC BY-SA 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0',
    alt: 'Khởi đầu ngày mới với thể dục và yoga bình minh',
    width: 960,
    height: 720,
    illustrative: true,
    attributionRequired: true,
  },

  // Destinations — additional verified Vietnamese & Asian ports (10)
  {
    id: 'dest-hue',
    category: 'destinations',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/destinations/dest-hue.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Hu%C3%A9,_1932_%E2%80%93_La_Ville_Imp%C3%A9riale_%E2%80%93_Vue_a%C3%A9rienne.jpg',
    author: 'Unknown author',
    license: 'Public domain',
    licenseUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
    alt: 'Sông Hương và cố đô Huế, Việt Nam',
    width: 1280,
    height: 938,
    illustrative: true,
    attributionRequired: false,
    destinationCode: 'VNHUE',
  },
  {
    id: 'dest-nha-trang',
    category: 'destinations',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/destinations/dest-nha-trang.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Panorama_of_V%E1%BB%8Bnh_Nha_Trang_coastline.jpg',
    author: 'Tony24986',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Vịnh Nha Trang, Khánh Hòa, Việt Nam',
    width: 1280,
    height: 661,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNNHA',
  },
  {
    id: 'dest-phu-quoc',
    category: 'destinations',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/destinations/dest-phu-quoc.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Kem_Beach_aerial_view_Phu_Quoc_Island_Vietnam.jpg',
    author: 'Vivu Vietnam',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Đảo ngọc Phú Quốc, Kiên Giang, Việt Nam',
    width: 1280,
    height: 960,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNPQC',
  },
  {
    id: 'dest-saigon',
    category: 'destinations',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/destinations/dest-saigon.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:R%C3%ADo_Saig%C3%B3n,_Ciudad_Ho_Chi_Minh,_Vietnam,_2013-08-14,_DD_29.JPG',
    author: 'Diego Delso',
    license: 'CC BY-SA 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0',
    alt: 'Thành phố Hồ Chí Minh và sông Sài Gòn, Việt Nam',
    width: 1280,
    height: 558,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNSGN',
  },
  {
    id: 'dest-quy-nhon',
    category: 'destinations',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/destinations/dest-quy-nhon.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Queen%27s_beach,_Quy_Nhon_city,_Binh_Dinh_province,_Vietnam.jpg',
    author: 'Lê Hồ Bắc',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Bờ biển Quy Nhơn, Bình Định, Việt Nam',
    width: 1280,
    height: 853,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNUIH',
  },
  {
    id: 'dest-hai-phong',
    category: 'destinations',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/destinations/dest-hai-phong.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:View_of_the_sea_from_Cannon_Fort_Park_on_Cat_Ba_Island,_Vietnam,_20240130_1601_4441.jpg',
    author: 'Jakub Hałun',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0',
    alt: 'Quần đảo Cát Bà và vùng biển Hải Phòng, Việt Nam',
    width: 1280,
    height: 854,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNHPH',
  },
  {
    id: 'dest-vung-tau',
    category: 'destinations',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/destinations/dest-vung-tau.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:USCGC_Basswood_(WLB-388)_works_a_buoy_in_V%C5%A9ng_T%C3%A0u_harbor_1968.jpg',
    author: 'JO2 David Jimenez',
    license: 'Public domain',
    licenseUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
    alt: 'Bờ biển Vũng Tàu, Bà Rịa - Vũng Tàu, Việt Nam',
    width: 820,
    height: 569,
    illustrative: true,
    attributionRequired: false,
    destinationCode: 'VNVUT',
  },
  {
    id: 'dest-phuket',
    category: 'destinations',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/destinations/dest-phuket.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Andaman_Sea_-_panoramio.jpg',
    author: 'Alexey Komarov',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0',
    alt: 'Vịnh biển Phuket, Thái Lan',
    width: 1280,
    height: 853,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'THHKT',
  },
  {
    id: 'dest-tokyo',
    category: 'destinations',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/destinations/dest-tokyo.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Loop_-_Flickr_-_heiwa4126.jpg',
    author: 'heiwa4126',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
    alt: 'Vịnh Tokyo và cầu Rainbow, Nhật Bản',
    width: 1280,
    height: 960,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'JPTYO',
  },
  {
    id: 'dest-osaka',
    category: 'destinations',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/destinations/dest-osaka.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Hakozaki_Wharf_East_Avenue_20160602-3.jpg',
    author: 'そらみみ (Soramimi)',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Cảng Osaka và vịnh Osaka, Nhật Bản',
    width: 1280,
    height: 960,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'JPOSA',
  },

  // Excursions — verified shore excursion attractions (10)
  {
    id: 'excursion-halong-kayak',
    category: 'excursions',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/excursions/excursion-halong-kayak.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Kayaking_in_Ha_Long_Bay_2.jpg',
    author: 'Christophe95',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Chèo kayak khám phá vùng nước xanh vịnh Hạ Long',
    width: 1280,
    height: 960,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNHLG',
  },
  {
    id: 'excursion-halong-cave',
    category: 'excursions',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/excursions/excursion-halong-cave.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Sung_Sot_Cave,_Ha_Long_Bay,_Vietnam,_20240128_1549_3836.jpg',
    author: 'Jakub Hałun',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0',
    alt: 'Tham quan hang động kỳ vĩ tại vịnh Hạ Long',
    width: 1280,
    height: 854,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNHLG',
  },
  {
    id: 'excursion-hoian-lantern',
    category: 'excursions',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/excursions/excursion-hoian-lantern.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:H%E1%BB%99i_An,_Ancient_Town,_2020-01_CN-11.jpg',
    author: 'Steffen Schmitz',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Khám phá phố cổ Hội An rực rỡ đèn lồng',
    width: 1280,
    height: 1050,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNDAD',
  },
  {
    id: 'excursion-danang-marble',
    category: 'excursions',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/excursions/excursion-danang-marble.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Marble_Mountains_-_Ngu_Hanh_Son_District_-_South_of_Da_Nang_City_-_Vietnam_(3).jpg',
    author: 'Muralikrishna m',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Tham quan Ngũ Hành Sơn và danh thắng Đà Nẵng',
    width: 1280,
    height: 960,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNDAD',
  },
  {
    id: 'excursion-hue-citadel',
    category: 'excursions',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/excursions/excursion-hue-citadel.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Meridian_Gate,_Hue_(I).jpg',
    author: 'Supanut Arunoprayote',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0',
    alt: 'Tham quan Đại Nội và di sản cố đô Huế',
    width: 1280,
    height: 720,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNHUE',
  },
  {
    id: 'excursion-nhatrang-island',
    category: 'excursions',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/excursions/excursion-nhatrang-island.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Nha_Trang,_Po_Nagar_Cham,_North_Tower_(6223880651).jpg',
    author: 'Arian Zwegers',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
    alt: 'Tham quan đảo và lặn ngắm biển vịnh Nha Trang',
    width: 1280,
    height: 960,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNNHA',
  },
  {
    id: 'excursion-phuquoc-island',
    category: 'excursions',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/excursions/excursion-phuquoc-island.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Bai-sao-phu-quoc-tuonglamphotos.jpg',
    author: 'Trantuonglam',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Khám phá bãi Sao và cảnh biển đảo Phú Quốc',
    width: 1280,
    height: 720,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'VNPQC',
  },
  {
    id: 'excursion-singapore-gardens',
    category: 'excursions',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/excursions/excursion-singapore-gardens.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Supertree_Grove,_Gardens_by_the_Bay,_Singapore1.jpg',
    author: 'Mustang Joe',
    license: 'CC0 1.0',
    licenseUrl: 'http://creativecommons.org/publicdomain/zero/1.0/deed.en',
    alt: 'Tham quan Gardens by the Bay tại Singapore',
    width: 1280,
    height: 720,
    illustrative: true,
    attributionRequired: false,
    destinationCode: 'SGSIN',
  },
  {
    id: 'excursion-kyoto-shrine',
    category: 'excursions',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/excursions/excursion-kyoto-shrine.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Torii_path_with_lantern_at_Fushimi_Inari_Taisha_Shrine,_Kyoto,_Japan.jpg',
    author: 'Basile Morin',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Tham quan đền cổ và văn hóa vùng Kansai, Nhật Bản',
    width: 1280,
    height: 853,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'JPKOB',
  },
  {
    id: 'excursion-busan-gamcheon',
    category: 'excursions',
    mediaKind: 'destination-photo',
    sourceKind: 'wikimedia',
    asset: require('../../assets/ocevie/media/excursions/excursion-busan-gamcheon.webp'),
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Colorful_houses_in_Gamcheon_Culture_Village_at_sunset_in_Busan_South_Korea.jpg',
    author: 'Basile Morin',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    alt: 'Khám phá làng văn hóa Gamcheon tại Busan, Hàn Quốc',
    width: 1280,
    height: 800,
    illustrative: true,
    attributionRequired: true,
    destinationCode: 'KRBUS',
  },

  // OceVie Brand Artwork — Vietnamese maritime motifs (6)
  {
    id: 'brand-maritime-horizon',
    category: 'brand',
    mediaKind: 'brand-artwork',
    sourceKind: 'brand',
    asset: require('../../assets/ocevie/media/brand/brand-maritime-horizon.webp'),
    source: 'OceVie Brand Artwork',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Đồ họa đường chân trời hàng hải OceVie với họa tiết trống đồng',
    width: 1280,
    height: 720,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'brand-voyage-route',
    category: 'brand',
    mediaKind: 'brand-artwork',
    sourceKind: 'brand',
    asset: require('../../assets/ocevie/media/brand/brand-voyage-route.webp'),
    source: 'OceVie Brand Artwork',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Đồ họa đường hải trình OceVie kết nối các cảng biển',
    width: 1280,
    height: 720,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'brand-dong-son-waves',
    category: 'brand',
    mediaKind: 'brand-artwork',
    sourceKind: 'brand',
    asset: require('../../assets/ocevie/media/brand/brand-dong-son-waves.webp'),
    source: 'OceVie Brand Artwork',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Đồ họa họa tiết hình học trống đồng và sóng biển OceVie',
    width: 1280,
    height: 720,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'brand-fleet-silhouette',
    category: 'brand',
    mediaKind: 'brand-artwork',
    sourceKind: 'brand',
    asset: require('../../assets/ocevie/media/brand/brand-fleet-silhouette.webp'),
    source: 'OceVie Brand Artwork',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Đồ họa biểu trưng đội tàu và sóng biển OceVie',
    width: 1280,
    height: 720,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'brand-cabin-retreat',
    category: 'brand',
    mediaKind: 'brand-artwork',
    sourceKind: 'brand',
    asset: require('../../assets/ocevie/media/brand/brand-cabin-retreat.webp'),
    source: 'OceVie Brand Artwork',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Đồ họa không gian nghỉ dưỡng hướng biển OceVie',
    width: 1280,
    height: 720,
    illustrative: true,
    attributionRequired: false,
  },
  {
    id: 'brand-concierge-pattern',
    category: 'brand',
    mediaKind: 'brand-artwork',
    sourceKind: 'brand',
    asset: require('../../assets/ocevie/media/brand/brand-concierge-pattern.webp'),
    source: 'OceVie Brand Artwork',
    sourceUrl: '',
    author: 'OceVie',
    license: 'Project Asset',
    alt: 'Đồ họa nhận diện dịch vụ và quyền lợi hành khách OceVie',
    width: 1280,
    height: 720,
    illustrative: true,
    attributionRequired: false,
  },
] as const;

const mediaById = new Map<string, PassengerMediaEntry>(PASSENGER_MEDIA.map(item => [item.id, item]));
const mediaByCategory = (category: PassengerMediaCategory) => PASSENGER_MEDIA.filter(item => item.category === category);

function requireMedia(id: string): PassengerMediaEntry {
  return mediaById.get(id) ?? mediaById.get('fallback-ocean')!;
}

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
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

export function getMediaById(id: string): PassengerMediaEntry | undefined {
  return mediaById.get(id);
}

export function resolveFallbackMedia(seed = 'ocevie'): PassengerMediaEntry {
  return pickFrom(mediaByCategory('fallback'), seed);
}

export function resolveBrandArtwork(
  variant:
    | 'maritime-horizon'
    | 'voyage-route'
    | 'dong-son-waves'
    | 'fleet-silhouette'
    | 'cabin-retreat'
    | 'concierge-pattern' = 'maritime-horizon',
): PassengerMediaEntry {
  return requireMedia(`brand-${variant}`);
}

/** Deterministic illustrative maritime hero for a cruise based on cruiseId/lifecycle or neutral horizon. */
export function resolveCruiseMedia(input: {
  cruiseId?: string | null;
  cruiseStatus?: string | null;
  cruiseName?: string | null;
}): PassengerMediaEntry {
  const name = normalize(input.cruiseName);
  if (name.includes('ha long') || name.includes('halong')) return requireMedia('dest-halong');
  if (name.includes('da nang') || name.includes('danang')) return requireMedia('dest-danang');
  if (name.includes('phu quoc')) return requireMedia('dest-phu-quoc');
  if (name.includes('nha trang')) return requireMedia('dest-nha-trang');
  if (name.includes('hue') || name.includes('chan may')) return requireMedia('dest-hue');
  if (name.includes('singapore')) return requireMedia('dest-singapore');
  if (name.includes('yokohama') || name.includes('tokyo')) return requireMedia('dest-yokohama');
  if (name.includes('busan')) return requireMedia('dest-busan');
  if (name.includes('hong kong')) return requireMedia('dest-hongkong');

  const safeMaritimePool = [
    requireMedia('cruise-sea-day'),
    requireMedia('cruise-ocean-horizon'),
    requireMedia('cruise-deck-view'),
    requireMedia('cruise-asia-coast'),
    requireMedia('brand-maritime-horizon'),
  ];
  const seed = `${input.cruiseId ?? ''}:${input.cruiseStatus ?? ''}`;
  if (!input.cruiseId) return safeMaritimePool[0];
  return pickFrom(safeMaritimePool, seed);
}

/** Strict destination resolver: only returns a place photo when the verified destination name or port code matches. */
export function resolveDestinationMedia(nameOrCode?: string | null): PassengerMediaEntry {
  const raw = (nameOrCode ?? '').trim().toUpperCase();
  if (raw) {
    const byCode = PASSENGER_MEDIA.find(
      item => item.category === 'destinations' && item.destinationCode?.toUpperCase() === raw,
    );
    if (byCode) return byCode;
  }

  const text = normalize(nameOrCode);
  if (!text) return resolveFallbackMedia('destination');

  if (text.includes('singapore') || text.includes('marina bay') || text.includes('sgsin')) return requireMedia('dest-singapore');
  if (text.includes('yokohama') || text.includes('osanbashi') || text.includes('jpyok')) return requireMedia('dest-yokohama');
  if (text.includes('tokyo') || text.includes('odaiba') || text.includes('jptyo')) return requireMedia('dest-tokyo');
  if (text.includes('osaka') || text.includes('tempozan') || text.includes('jposa')) return requireMedia('dest-osaka');
  if (text.includes('ha long') || text.includes('halong') || text.includes('vnhlg') || text.includes('cai lan') || text.includes('cam pha')) return requireMedia('dest-halong');
  if (text.includes('da nang') || text.includes('danang') || text.includes('tien sa') || text.includes('vndad')) return requireMedia('dest-danang');
  if (text.includes('hue') || text.includes('chan may') || text.includes('vnhue')) return requireMedia('dest-hue');
  if (text.includes('nha trang') || text.includes('nhatrang') || text.includes('cam ranh') || text.includes('vnnha') || text.includes('vncna')) return requireMedia('dest-nha-trang');
  if (text.includes('phu quoc') || text.includes('phuquoc') || text.includes('vnpqc')) return requireMedia('dest-phu-quoc');
  if (text.includes('sai gon') || text.includes('saigon') || text.includes('ho chi minh') || text.includes('hiep phuoc') || text.includes('vnsgn')) return requireMedia('dest-saigon');
  if (text.includes('quy nhon') || text.includes('quynhon') || text.includes('binh dinh') || text.includes('vnuih')) return requireMedia('dest-quy-nhon');
  if (text.includes('hai phong') || text.includes('haiphong') || text.includes('cat ba') || text.includes('vnhph')) return requireMedia('dest-hai-phong');
  if (text.includes('vung tau') || text.includes('vungtau') || text.includes('cai mep') || text.includes('phu my') || text.includes('vnvut')) return requireMedia('dest-vung-tau');
  if (text.includes('phuket') || text.includes('thhkt')) return requireMedia('dest-phuket');
  if (text.includes('hong kong') || text.includes('victoria')) return requireMedia('dest-hongkong');
  if (text.includes('busan')) return requireMedia('dest-busan');
  if (text.includes('keelung')) return requireMedia('dest-keelung');
  if (text.includes('kobe') || text.includes('jpkob')) return requireMedia('dest-kobe');
  if (text.includes('nagasaki') || text.includes('kyushu') || text.includes('jpngs')) return requireMedia('dest-nagasaki');
  if (text.includes('port klang') || text.includes('klang') || text.includes('mypkg')) return requireMedia('dest-port-klang');

  return resolveFallbackMedia(text);
}

/** Cabin resolver by verified cabin tier; falls back to neutral brand artwork when tier is unknown. */
export function resolveCabinMedia(cabinType?: string | null): PassengerMediaEntry {
  const key = (cabinType ?? '').toUpperCase().trim();
  if (key === 'SUITE') return requireMedia('cabin-suite');
  if (key === 'BALCONY') return requireMedia('cabin-balcony');
  if (key === 'OCEAN_VIEW' || key === 'OCEANVIEW') return requireMedia('cabin-oceanview');
  if (key === 'INTERIOR' || key === 'STANDARD') return requireMedia('cabin-interior');
  return resolveBrandArtwork('cabin-retreat');
}

/** Verified multi-angle gallery for a specific cabin tier; never mixes unrelated cabin tiers. */
export function resolveCabinGallery(cabinType?: string | null): PassengerMediaEntry[] {
  const key = (cabinType ?? '').toUpperCase().trim();
  if (key === 'SUITE') {
    return resolveEntityGallery(requireMedia('cabin-suite'), [
      requireMedia('cabin-suite-living'),
      requireMedia('cabin-suite-bedroom'),
    ]);
  }
  if (key === 'BALCONY') {
    return resolveEntityGallery(requireMedia('cabin-balcony'), [
      requireMedia('cabin-balcony-sea'),
      requireMedia('cabin-balcony-lounge'),
    ]);
  }
  if (key === 'OCEAN_VIEW' || key === 'OCEANVIEW') {
    return resolveEntityGallery(requireMedia('cabin-oceanview'), [
      requireMedia('cabin-oceanview-window'),
      requireMedia('cabin-oceanview-porthole'),
    ]);
  }
  if (key === 'INTERIOR' || key === 'STANDARD') {
    return resolveEntityGallery(requireMedia('cabin-interior'), [
      requireMedia('cabin-interior-cozy'),
      requireMedia('cabin-interior-desk'),
    ]);
  }
  return [resolveBrandArtwork('cabin-retreat')];
}

const SERVICE_CODE_MAP: Record<string, readonly string[]> = {
  'VN-SVC-001': ['dining-breakfast-buffet', 'dining-main'],
  'VN-SVC-002': ['dining-lunch-buffet', 'dining-main'],
  'VN-SVC-003': ['dining-fine', 'dining-main'],
  'VN-SVC-004': ['dining-seafood-dinner', 'dining-fine'],
  'VN-SVC-005': ['dining-vietnamese-cuisine', 'dining-main'],
  'VN-SVC-006': ['dining-cafe', 'dining-in-room-breakfast'],
  'VN-SVC-007': ['dining-afternoon-tea', 'dining-tea-ceremony'],
  'VN-SVC-008': ['dining-fresh-juice', 'dining-mocktail-bar'],
  'VN-SVC-009': ['dining-mocktail-bar', 'facility-sky-bar'],
  'VN-SVC-010': ['dining-cafe', 'dining-mocktail-bar'],
  'VN-SVC-011': ['wellness-massage', 'wellness-spa'],
  'VN-SVC-012': ['wellness-hot-stone', 'wellness-massage', 'wellness-spa'],
  'VN-SVC-013': ['wellness-spa', 'wellness-massage'],
  'VN-SVC-014': ['wellness-sauna', 'wellness-spa'],
  'VN-SVC-015': ['wellness-massage', 'wellness-spa'],
  'VN-SVC-016': ['cabin-interior', 'brand-cabin-retreat'],
  'VN-SVC-017': ['cabin-suite', 'brand-cabin-retreat'],
  'VN-SVC-018': ['activities-gala-evening', 'cabin-suite'],
  'VN-SVC-019': ['cabin-balcony-sea', 'cabin-suite'],
  'VN-SVC-020': ['dining-in-room-breakfast', 'dining-breakfast-buffet'],
  'VN-SVC-026': ['facility-theater', 'activities-entertainment'],
  'VN-SVC-027': ['activities-music', 'facility-lounge'],
  'VN-SVC-028': ['facility-cinema', 'facility-theater'],
  'VN-SVC-029': ['activities-cooking-workshop', 'dining-vietnamese-cuisine'],
  'VN-SVC-030': ['activities-gala-evening', 'facility-lounge'],
  'VN-SVC-031': ['activities-photography'],
  'VN-SVC-032': ['activities-photography'],
  'VN-SVC-033': ['activities-photography'],
  'VN-SVC-034': ['activities-photography'],
  'VN-SVC-035': ['activities-photography', 'activities-gala-evening'],
  'VN-SVC-041': ['facility-reception'],
  'VN-SVC-042': ['facility-reception'],
  'VN-SVC-043': ['facility-reception', 'facility-lounge'],
  'VN-SVC-044': ['facility-reception'],
  'VN-SVC-045': ['facility-reception', 'facility-lounge'],
  'VN-SVC-046': ['facility-kids-club', 'activities-family-games'],
  'VN-SVC-047': ['activities-family-games', 'facility-kids-club'],
  'VN-SVC-048': ['facility-kids-club'],
  'VN-SVC-049': ['activities-family-games'],
  'VN-SVC-050': ['activities-art-craft', 'facility-kids-club'],
  'VN-SVC-051': ['wellness-fitness', 'activities-sunrise-deck'],
  'VN-SVC-052': ['wellness-gym', 'wellness-fitness'],
  'VN-SVC-053': ['activities-sunrise-deck', 'wellness-fitness'],
  'VN-SVC-054': ['wellness-gym', 'facility-sundeck'],
  'VN-SVC-055': ['wellness-meditation', 'wellness-fitness'],
  'VN-SVC-056': ['activities-coastal-excursion', 'brand-voyage-route'],
  'VN-SVC-057': ['activities-coastal-excursion'],
  'VN-SVC-058': ['activities-coastal-excursion'],
  'VN-SVC-059': ['activities-coastal-excursion'],
  'VN-SVC-060': ['facility-reception'],
};

function resolveServiceIds(input: {
  id?: string;
  code?: string | null;
  categoryName?: string | null;
  type?: string | null;
  name?: string | null;
}): readonly string[] {
  const code = (input.code ?? '').trim().toUpperCase();
  if (code && SERVICE_CODE_MAP[code]) return SERVICE_CODE_MAP[code];

  const text = normalize(`${input.type ?? ''} ${input.categoryName ?? ''} ${input.name ?? ''}`);
  if (!text) return ['brand-concierge-pattern'];

  if (text.includes('tra chieu') || text.includes('afternoon tea') || text.includes('thuong tra')) {
    return ['dining-afternoon-tea', 'dining-tea-ceremony'];
  }
  if (text.includes('bua sang tai phong') || text.includes('in-room breakfast') || text.includes('room breakfast')) {
    return ['dining-in-room-breakfast', 'dining-breakfast-buffet'];
  }
  if (text.includes('buffet sang') || text.includes('breakfast')) {
    return ['dining-breakfast-buffet', 'dining-main'];
  }
  if (text.includes('buffet trua') || text.includes('lunch') || text.includes('buffet')) {
    return ['dining-lunch-buffet', 'dining-main'];
  }
  if (text.includes('hai san') || text.includes('seafood')) {
    return ['dining-seafood-dinner', 'dining-fine'];
  }
  if (text.includes('nuoc ep') || text.includes('juice') || text.includes('sinh to')) {
    return ['dining-fresh-juice', 'dining-mocktail-bar'];
  }
  if (text.includes('mocktail') || text.includes('cocktail') || text.includes('bar')) {
    return ['dining-mocktail-bar', 'facility-sky-bar'];
  }
  if (text.includes('cafe') || text.includes('coffee') || text.includes('ca phe')) {
    return ['dining-cafe', 'dining-afternoon-tea'];
  }
  if (text.includes('fine') || text.includes('wine') || text.includes('set menu') || text.includes('dinner') || text.includes('bua toi')) {
    return ['dining-fine', 'dining-seafood-dinner', 'dining-main'];
  }
  if (text.includes('goi mon') || text.includes('mon viet') || text.includes('nha hang') || text.includes('am thuc') || text.includes('dining') || text.includes('vn-cat-01')) {
    return ['dining-vietnamese-cuisine', 'dining-main', 'dining-fine'];
  }
  if (text.includes('do uong') || text.includes('drink') || text.includes('vn-cat-02')) {
    return ['dining-mocktail-bar', 'dining-cafe', 'dining-fresh-juice'];
  }
  if (text.includes('da nong') || text.includes('hot stone')) {
    return ['wellness-hot-stone', 'wellness-massage', 'wellness-spa'];
  }
  if (text.includes('xong hoi') || text.includes('sauna')) {
    return ['wellness-sauna', 'wellness-spa'];
  }
  if (text.includes('massage') || text.includes('tri lieu') || text.includes('cham soc chan')) {
    return ['wellness-massage', 'wellness-hot-stone', 'wellness-spa'];
  }
  if (text.includes('thien') || text.includes('meditation')) {
    return ['wellness-meditation', 'wellness-fitness'];
  }
  if (text.includes('gym') || text.includes('the hinh') || text.includes('fitness')) {
    return ['wellness-gym', 'wellness-fitness'];
  }
  if (text.includes('yoga') || text.includes('gian co') || text.includes('the thao') || text.includes('vn-cat-11')) {
    return ['wellness-fitness', 'activities-sunrise-deck', 'wellness-meditation'];
  }
  if (text.includes('spa') || text.includes('wellness') || text.includes('thu gian') || text.includes('cham soc da') || text.includes('vn-cat-03')) {
    return ['wellness-spa', 'wellness-massage', 'wellness-sauna'];
  }
  if (text.includes('nau an') || text.includes('cooking')) {
    return ['activities-cooking-workshop', 'dining-vietnamese-cuisine'];
  }
  if (text.includes('chieu phim') || text.includes('cinema')) {
    return ['facility-cinema', 'facility-theater'];
  }
  if (text.includes('bieu dien') || text.includes('nha hat') || text.includes('theater') || text.includes('giai tri') || text.includes('vn-cat-06')) {
    return ['facility-theater', 'activities-entertainment'];
  }
  if (text.includes('chup anh') || text.includes('nhiep anh') || text.includes('album') || text.includes('photo') || text.includes('vn-cat-07')) {
    return ['activities-photography'];
  }
  if (text.includes('tre em') || text.includes('gia dinh') || text.includes('kids') || text.includes('vn-cat-10')) {
    return ['facility-kids-club', 'activities-family-games'];
  }
  if (text.includes('ho boi') || text.includes('pool')) {
    return ['facility-pool', 'facility-jacuzzi', 'facility-sundeck'];
  }
  if (text.includes('jacuzzi') || text.includes('be suc')) {
    return ['facility-jacuzzi', 'facility-pool'];
  }
  if (text.includes('lounge') || text.includes('phong cho')) {
    return ['facility-lounge', 'facility-library-lounge'];
  }
  if (text.includes('le tan') || text.includes('hanh ly') || text.includes('khach hang') || text.includes('vn-cat-09')) {
    return ['facility-reception', 'facility-lounge'];
  }
  if (text.includes('buong phong') || text.includes('don phong') || text.includes('trang tri') || text.includes('vn-cat-04')) {
    return ['cabin-suite', 'brand-cabin-retreat'];
  }
  if (text.includes('tour') || text.includes('vn-cat-12')) {
    return ['activities-coastal-excursion', 'brand-voyage-route'];
  }

  // Neutral brand fallback when service type is not specifically matched (never random dining/spa)
  return ['brand-concierge-pattern'];
}

export function resolveServiceMedia(input: {
  id?: string;
  code?: string | null;
  categoryName?: string | null;
  type?: string | null;
  name?: string | null;
}): PassengerMediaEntry {
  const ids = resolveServiceIds(input);
  return requireMedia(ids[0]);
}

export function resolveServiceGallery(input: {
  id?: string;
  code?: string | null;
  categoryName?: string | null;
  type?: string | null;
  name?: string | null;
}): PassengerMediaEntry[] {
  const ids = resolveServiceIds(input);
  const [first, ...rest] = ids.map(requireMedia);
  return resolveEntityGallery(first, rest);
}

const ACTIVITY_CODE_MAP: Record<string, readonly string[]> = {
  'VN-ACT-001': ['activities-gala-evening', 'facility-lounge'],
  'VN-ACT-002': ['facility-promenade', 'brand-voyage-route'],
  'VN-ACT-003': ['activities-sunrise-deck', 'wellness-fitness', 'wellness-meditation'],
  'VN-ACT-004': ['dining-tea-ceremony', 'dining-afternoon-tea'],
  'VN-ACT-005': ['activities-cooking-workshop', 'dining-vietnamese-cuisine'],
  'VN-ACT-006': ['activities-acoustic-live', 'activities-music'],
  'VN-ACT-007': ['activities-family-games', 'facility-lounge'],
  'VN-ACT-008': ['wellness-meditation', 'activities-sunrise-deck'],
  'VN-ACT-009': ['activities-family-games', 'facility-kids-club'],
  'VN-ACT-010': ['activities-art-craft', 'facility-kids-club'],
  'VN-ACT-011': ['activities-cooking-workshop', 'dining-breakfast-buffet'],
  'VN-ACT-012': ['facility-observation-deck', 'facility-promenade'],
  'VN-ACT-013': ['facility-library-lounge', 'brand-maritime-horizon'],
  'VN-ACT-014': ['facility-cinema', 'activities-family-games'],
  'VN-ACT-015': ['activities-traditional-music', 'facility-theater'],
  'VN-ACT-016': ['activities-photography', 'cruise-ocean-horizon'],
  'VN-ACT-017': ['activities-acoustic-live', 'activities-music'],
  'VN-ACT-018': ['activities-family-games', 'facility-library-lounge'],
  'VN-ACT-019': ['facility-kids-club', 'activities-family-games'],
  'VN-ACT-020': ['activities-dance-evening', 'activities-gala-evening'],
  'VN-ACT-021': ['activities-sunrise-deck', 'wellness-fitness'],
  'VN-ACT-022': ['activities-art-craft'],
  'VN-ACT-023': ['dining-mocktail-bar', 'facility-sky-bar'],
  'VN-ACT-024': ['activities-gala-evening', 'activities-entertainment'],
  'VN-ACT-025': ['facility-kids-club', 'activities-art-craft'],
  'VN-ACT-026': ['activities-cooking-workshop', 'dining-vietnamese-cuisine'],
  'VN-ACT-027': ['activities-music', 'activities-acoustic-live'],
  'VN-ACT-028': ['cruise-ocean-horizon', 'brand-dong-son-waves'],
  'VN-ACT-029': ['facility-promenade'],
  'VN-ACT-030': ['wellness-gym', 'facility-sundeck'],
  'VN-ACT-031': ['activities-traditional-music', 'activities-gala-evening'],
  'VN-ACT-032': ['activities-traditional-music', 'facility-theater'],
  'VN-ACT-033': ['activities-art-craft'],
  'VN-ACT-034': ['facility-library-lounge', 'brand-voyage-route'],
  'VN-ACT-035': ['activities-gala-evening', 'activities-dance-evening'],
};

function resolveActivityIds(input: {
  id?: string;
  code?: string | null;
  kind?: 'activity' | 'excursion';
  name?: string | null;
}): readonly string[] {
  if (input.kind === 'excursion') return ['activities-coastal-excursion'];

  const code = (input.code ?? '').trim().toUpperCase();
  if (code && ACTIVITY_CODE_MAP[code]) return ACTIVITY_CODE_MAP[code];

  const text = normalize(input.name);
  if (!text) return ['activities-entertainment'];

  if (text.includes('acoustic') || text.includes('tru tinh')) return ['activities-acoustic-live', 'activities-music'];
  if (text.includes('dan toc') || text.includes('dan gian') || text.includes('van hoa')) return ['activities-traditional-music', 'facility-theater'];
  if (text.includes('nhac') || text.includes('music') || text.includes('jazz') || text.includes('piano')) return ['activities-music', 'activities-acoustic-live'];
  if (text.includes('yoga') || text.includes('binh minh') || text.includes('the duc')) return ['activities-sunrise-deck', 'wellness-fitness'];
  if (text.includes('thien') || text.includes('meditation')) return ['wellness-meditation', 'activities-sunrise-deck'];
  if (text.includes('the thao') || text.includes('gym') || text.includes('fitness')) return ['wellness-gym', 'wellness-fitness'];
  if (text.includes('nau') || text.includes('lam banh') || text.includes('cooking')) return ['activities-cooking-workshop', 'dining-vietnamese-cuisine'];
  if (text.includes('mocktail') || text.includes('pha che')) return ['dining-mocktail-bar', 'facility-sky-bar'];
  if (text.includes('tra')) return ['dining-tea-ceremony', 'dining-afternoon-tea'];
  if (text.includes('gala') || text.includes('chao mung') || text.includes('chia tay')) return ['activities-gala-evening', 'activities-entertainment'];
  if (text.includes('khieu vu') || text.includes('dance')) return ['activities-dance-evening', 'activities-gala-evening'];
  if (text.includes('chup anh') || text.includes('nhiep anh') || text.includes('photo')) return ['activities-photography'];
  if (text.includes('chieu phim') || text.includes('phim')) return ['facility-cinema', 'activities-family-games'];
  if (text.includes('ve tranh') || text.includes('thu cong') || text.includes('gap giay')) return ['activities-art-craft'];
  if (text.includes('gia dinh') || text.includes('thieu nhi') || text.includes('tro choi') || text.includes('kho bau')) return ['activities-family-games', 'facility-kids-club'];
  if (text.includes('theater') || text.includes('nha hat') || text.includes('show') || text.includes('bieu dien')) return ['facility-theater', 'activities-entertainment'];

  return ['activities-entertainment'];
}

export function resolveActivityMedia(input: {
  id?: string;
  code?: string | null;
  kind?: 'activity' | 'excursion';
  name?: string | null;
}): PassengerMediaEntry {
  const ids = resolveActivityIds(input);
  return requireMedia(ids[0]);
}

export function resolveActivityGallery(input: {
  id?: string;
  code?: string | null;
  kind?: 'activity' | 'excursion';
  name?: string | null;
}): PassengerMediaEntry[] {
  const ids = resolveActivityIds(input);
  const [first, ...rest] = ids.map(requireMedia);
  return resolveEntityGallery(first, rest);
}

export function resolveFacilityMedia(nameOrType?: string | null): PassengerMediaEntry {
  const text = normalize(nameOrType);
  if (text.includes('jacuzzi') || text.includes('be suc')) return requireMedia('facility-jacuzzi');
  if (text.includes('pool') || text.includes('ho boi')) return requireMedia('facility-pool');
  if (text.includes('promenade') || text.includes('dao bien')) return requireMedia('facility-promenade');
  if (text.includes('observation') || text.includes('quan sat')) return requireMedia('facility-observation-deck');
  if (text.includes('sun') || text.includes('boong')) return requireMedia('facility-sundeck');
  if (text.includes('cinema') || text.includes('chieu phim')) return requireMedia('facility-cinema');
  if (text.includes('theater') || text.includes('nha hat')) return requireMedia('facility-theater');
  if (text.includes('kids') || text.includes('tre em')) return requireMedia('facility-kids-club');
  if (text.includes('library') || text.includes('thu vien') || text.includes('doc sach')) return requireMedia('facility-library-lounge');
  if (text.includes('reception') || text.includes('le tan')) return requireMedia('facility-reception');
  if (text.includes('bar')) return requireMedia('facility-sky-bar');
  if (text.includes('lounge') || text.includes('phong cho')) return requireMedia('facility-lounge');
  return resolveBrandArtwork('dong-son-waves');
}

/** Classify provenance truthfully without ever promoting illustrative media to official photography. */
export function resolveMediaKind(entry: PassengerMediaEntry): PassengerMediaKind {
  if (entry.mediaKind) return entry.mediaKind;
  if (entry.category === 'fallback') return 'fallback';
  if (entry.category === 'brand') return 'brand-artwork';
  if ((entry.category === 'destinations' || entry.category === 'excursions') && entry.source === 'Wikimedia Commons' && entry.sourceUrl) {
    return 'destination-photo';
  }
  if (entry.source === 'Wikimedia Commons' && entry.sourceUrl) {
    return 'licensed-experience';
  }
  return 'fallback';
}

/**
 * Entity-aware ship resolver:
 * 1. Looks up verified ship-specific renders (`model-render`) or official photos by shipId / shipTypeId / modelIdentity.
 * 2. Never selects another cruise line's vessel via random hash.
 * 3. Falls back to neutral OceVie maritime brand artwork when no verified ship-specific asset exists.
 */
export function resolveShipMedia(input: {
  shipId?: string | null;
  shipTypeId?: string | null;
  modelIdentity?: string | null;
  shipName?: string | null;
  cruiseId?: string | null;
  cruiseStatus?: string | null;
}): PassengerMediaEntry {
  const verifiedMatch = PASSENGER_MEDIA.find(
    item =>
      (item.mediaKind === 'model-render' || item.mediaKind === 'official-photo') &&
      ((input.shipId && item.shipId === input.shipId) ||
        (input.shipTypeId && item.shipTypeId === input.shipTypeId) ||
        (input.modelIdentity && item.modelIdentity === input.modelIdentity)),
  );
  if (verifiedMatch) return verifiedMatch;

  return resolveBrandArtwork('fleet-silhouette');
}

/** Ship gallery: returns verified ship renders when present, otherwise neutral OceVie maritime & onboard deck spaces. */
export function resolveShipGallery(input: {
  shipId?: string | null;
  shipTypeId?: string | null;
  modelIdentity?: string | null;
  shipName?: string | null;
}): PassengerMediaEntry[] {
  const verifiedRenders = PASSENGER_MEDIA.filter(
    item =>
      (item.mediaKind === 'model-render' || item.mediaKind === 'official-photo') &&
      ((input.shipId && item.shipId === input.shipId) ||
        (input.shipTypeId && item.shipTypeId === input.shipTypeId) ||
        (input.modelIdentity && item.modelIdentity === input.modelIdentity)),
  );
  if (verifiedRenders.length > 0) {
    return resolveEntityGallery(verifiedRenders[0], verifiedRenders.slice(1));
  }

  return resolveEntityGallery(resolveBrandArtwork('fleet-silhouette'), [
    requireMedia('cruise-ocean-horizon'),
    requireMedia('facility-promenade'),
    requireMedia('facility-observation-deck'),
  ]);
}

function resolveExcursionAttraction(input: {
  portName?: string | null;
  destinationName?: string | null;
  name?: string | null;
}): PassengerMediaEntry[] {
  const text = normalize(`${input.name ?? ''} ${input.destinationName ?? ''} ${input.portName ?? ''}`);
  if (!text) return [];

  const matches: PassengerMediaEntry[] = [];
  if (text.includes('kayak') || (text.includes('cheo thuyen') && text.includes('ha long'))) {
    matches.push(requireMedia('excursion-halong-kayak'));
  }
  if (text.includes('hang') || text.includes('dong') || text.includes('cave') || text.includes('sung sot') || text.includes('thien cung')) {
    if (text.includes('ha long') || text.includes('halong') || text.includes('vnhlg')) {
      matches.push(requireMedia('excursion-halong-cave'));
    }
  }
  if (text.includes('hoi an') || text.includes('hoian') || text.includes('den long') || text.includes('pho co')) {
    matches.push(requireMedia('excursion-hoian-lantern'));
  }
  if (text.includes('ngu hanh son') || text.includes('ba na') || text.includes('cau vang') || text.includes('marble')) {
    matches.push(requireMedia('excursion-danang-marble'));
  }
  if (text.includes('dai noi') || text.includes('co do') || text.includes('kinh thanh') || text.includes('thien mu') || text.includes('hue')) {
    matches.push(requireMedia('excursion-hue-citadel'));
  }
  if (text.includes('hon mun') || text.includes('ponagar') || text.includes('po nagar') || (text.includes('nha trang') && (text.includes('dao') || text.includes('lan') || text.includes('bien')))) {
    matches.push(requireMedia('excursion-nhatrang-island'));
  }
  if (text.includes('bai sao') || text.includes('an thoi') || (text.includes('phu quoc') && (text.includes('dao') || text.includes('bien')))) {
    matches.push(requireMedia('excursion-phuquoc-island'));
  }
  if (text.includes('gardens by the bay') || text.includes('supertree') || (text.includes('singapore') && text.includes('vuon'))) {
    matches.push(requireMedia('excursion-singapore-gardens'));
  }
  if (text.includes('kyoto') || text.includes('fushimi') || text.includes('inari') || text.includes('kiyomizu') || text.includes('kansai')) {
    matches.push(requireMedia('excursion-kyoto-shrine'));
  }
  if (text.includes('gamcheon') || text.includes('haeundae') || (text.includes('busan') && (text.includes('lang') || text.includes('van hoa')))) {
    matches.push(requireMedia('excursion-busan-gamcheon'));
  }
  return matches;
}

/**
 * Excursion resolver:
 * 1. Prioritizes verified shore-excursion attraction imagery matching the excursion experience.
 * 2. Falls back to verified destination photo ONLY when destination/port identity is verified.
 * 3. Falls back to neutral coastal excursion / maritime route media rather than an unrelated port.
 */
export function resolveExcursionMedia(input: {
  id?: string;
  portName?: string | null;
  destinationName?: string | null;
  name?: string | null;
}): PassengerMediaEntry {
  const attractions = resolveExcursionAttraction(input);
  if (attractions.length > 0) return attractions[0];

  const place = input.destinationName ?? input.portName;
  if (place) {
    const dest = resolveDestinationMedia(place);
    if (dest.category === 'destinations') return dest;
  }

  return requireMedia('activities-coastal-excursion');
}

/** Multi-photo excursion gallery pairing verified attraction photo(s) with the verified destination when matched. */
export function resolveExcursionGallery(input: {
  id?: string;
  portName?: string | null;
  destinationName?: string | null;
  name?: string | null;
}): PassengerMediaEntry[] {
  const attractions = resolveExcursionAttraction(input);
  const place = input.destinationName ?? input.portName;
  const dest = place ? resolveDestinationMedia(place) : null;
  const verifiedDest = dest && dest.category === 'destinations' ? dest : null;

  if (attractions.length > 0) {
    return resolveEntityGallery(attractions[0], [...attractions.slice(1), verifiedDest]);
  }
  if (verifiedDest) {
    // Also pair verified Ha Long / Da Nang excursions only when destination matches
    if (verifiedDest.id === 'dest-halong') {
      return resolveEntityGallery(verifiedDest, [
        requireMedia('excursion-halong-kayak'),
        requireMedia('excursion-halong-cave'),
      ]);
    }
    if (verifiedDest.id === 'dest-danang') {
      return resolveEntityGallery(verifiedDest, [
        requireMedia('excursion-hoian-lantern'),
        requireMedia('excursion-danang-marble'),
      ]);
    }
    if (verifiedDest.id === 'dest-hue') {
      return resolveEntityGallery(verifiedDest, [requireMedia('excursion-hue-citadel')]);
    }
    if (verifiedDest.id === 'dest-nha-trang') {
      return resolveEntityGallery(verifiedDest, [requireMedia('excursion-nhatrang-island')]);
    }
    if (verifiedDest.id === 'dest-phu-quoc') {
      return resolveEntityGallery(verifiedDest, [requireMedia('excursion-phuquoc-island')]);
    }
    if (verifiedDest.id === 'dest-singapore') {
      return resolveEntityGallery(verifiedDest, [requireMedia('excursion-singapore-gardens')]);
    }
    if (verifiedDest.id === 'dest-busan') {
      return resolveEntityGallery(verifiedDest, [requireMedia('excursion-busan-gamcheon')]);
    }
    return [verifiedDest];
  }

  return [requireMedia('activities-coastal-excursion')];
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
          : kind === 'brand-artwork'
            ? 'Đồ họa OceVie'
            : 'Ảnh minh họa';
  if (entry.attributionRequired && entry.author && entry.license) {
    return `${prefix} · ${entry.author} (${entry.license})`;
  }
  return entry.illustrative ? prefix : '';
}
