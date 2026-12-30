/**
 * OceVie WebBooking verified local media resolver.
 * Maps real UN/LOCODE ports, Vietnamese destination names, cabin categories,
 * and service package experiences onto local assets in public/images/.
 * Pure module (zero React/DOM imports) for direct Node unit testing.
 */

export type OceVieMediaAsset = {
  readonly src: string
  readonly alt: string
}

export const COMMON_VN_DESTINATION_PORTS: readonly { readonly code: string; readonly label: string }[] = [
  { code: 'VNHLG', label: 'Vịnh Hạ Long · Quảng Ninh' },
  { code: 'VNCBA', label: 'Đảo Cát Bà · Hải Phòng' },
  { code: 'VNDAD', label: 'Đà Nẵng · Miền Trung' },
  { code: 'VNNHA', label: 'Nha Trang · Khánh Hòa' },
  { code: 'VNCDO', label: 'Côn Đảo · Bà Rịa - Vũng Tàu' },
  { code: 'VNPQC', label: 'Phú Quốc · Kiên Giang' },
]

export type FeaturedDestination = {
  readonly id: string
  readonly name: string
  readonly subtitle: string
  readonly searchQuery: string
  readonly matchKeywords: readonly string[]
  readonly image: OceVieMediaAsset
}

export const FEATURED_VN_DESTINATIONS: readonly FeaturedDestination[] = [
  {
    id: 'ha-long',
    name: 'Vịnh Hạ Long – Tuần Châu',
    subtitle: 'Di sản thiên nhiên · Đảo Ti Tốp & Hang Sáng Tối',
    searchQuery: 'Hạ Long',
    matchKeywords: ['HA LONG', 'TUAN CHAU', 'TI TOP', 'LAN HA', 'CAT BA', 'VNHLG', 'HL-'],
    image: { src: '/images/ports/ha-long-bay.webp', alt: 'Toàn cảnh di sản vịnh Hạ Long' },
  },
  {
    id: 'nha-trang',
    name: 'Vịnh Nha Trang',
    subtitle: 'Hòn Tằm · Hòn Mun · Vịnh đảo nước trong',
    searchQuery: 'Nha Trang',
    matchKeywords: ['NHA TRANG', 'HON TAM', 'HON MUN', 'CAM RANH', 'VNNHA'],
    image: { src: '/images/ports/coastal-excursion.jpg', alt: 'Hải trình vịnh đảo Nha Trang' },
  },
  {
    id: 'con-dao',
    name: 'Quần đảo Côn Đảo',
    subtitle: 'Hòn Bảy Cạnh · Hòn Cau · Nghỉ dưỡng biển khơi',
    searchQuery: 'Côn Đảo',
    matchKeywords: ['CON DAO', 'BEN DAM', 'HON BAY CANH', 'VNCDO'],
    image: { src: '/images/ports/con-dao-boutique-yacht.jpg', alt: 'Du thuyền nghỉ dưỡng quy mô vừa tại quần đảo Côn Đảo' },
  },
  {
    id: 'da-nang',
    name: 'Bờ biển Đà Nẵng',
    subtitle: 'Cảng Tiên Sa · Hành trình duyên hải miền Trung',
    searchQuery: 'Đà Nẵng',
    matchKeywords: ['DA NANG', 'TIEN SA', 'DUYEN HAI', 'HOI AN', 'CHAN MAY', 'MIEN TRUNG', 'VNDAD', 'F1-DN-'],
    image: { src: '/images/ports/da-nang-panorama.webp', alt: 'Toàn cảnh bờ biển Đà Nẵng' },
  },
]

export function matchFeaturedDestination(
  dest: FeaturedDestination,
  cruise: {
    title?: string | null
    originPortName?: string | null
    originPortCode?: string | null
    shipName?: string | null
  },
): boolean {
  const haystack = normalizeMediaKey(
    `${cruise.title ?? ''} ${cruise.originPortName ?? ''} ${cruise.originPortCode ?? ''} ${cruise.shipName ?? ''}`,
  )
  const key = normalizeMediaKey(dest.searchQuery)
  if (key && haystack.includes(key)) return true
  return dest.matchKeywords.some(kw => haystack.includes(kw))
}

export function normalizeMediaKey(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'D')
    .trim()
    .toUpperCase()
}

export function resolveVoyageHeroImage(input: {
  originPortCode?: string | null
  originPortName?: string | null
  title?: string | null
  shipName?: string | null
  itineraryPortNames?: readonly (string | null | undefined)[]
}): OceVieMediaAsset {
  const portCode = normalizeMediaKey(input.originPortCode)
  const portName = normalizeMediaKey(input.originPortName)
  const title = normalizeMediaKey(input.title)
  const shipName = normalizeMediaKey(input.shipName)
  const stops = (input.itineraryPortNames ?? []).map(normalizeMediaKey).join(' ')
  const combined = `${portCode} ${portName} ${title} ${stops}`

  // Da Nang / Central Coast / Hoi An
  if (
    portCode.startsWith('F1-DN-')
    || portCode.startsWith('VNDAD')
    || combined.includes('DA NANG')
    || combined.includes('TIEN SA')
    || combined.includes('HOI AN')
    || combined.includes('CHAN MAY')
    || combined.includes('HUE')
  ) {
    if (title.includes('HOI AN') || title.includes('MIEN TRUNG') || shipName.includes('SONG XANH')) {
      return { src: '/images/ports/da-nang-editorial.jpg', alt: 'Bờ biển Đà Nẵng và hành trình miền Trung' }
    }
    return { src: '/images/ports/da-nang-panorama.webp', alt: 'Toàn cảnh vịnh biển Đà Nẵng' }
  }

  // Nha Trang / Phu Quoc / South Central & Southern islands
  if (
    portCode.startsWith('VNNHA')
    || portCode.startsWith('VNPQC')
    || portCode.startsWith('VNCRA')
    || combined.includes('NHA TRANG')
    || combined.includes('CAM RANH')
    || combined.includes('PHU QUOC')
    || combined.includes('AN THOI')
    || combined.includes('HON THOM')
    || combined.includes('HON MAY RUT')
    || combined.includes('KIEN GIANG')
    || combined.includes('BAI SAO')
    || combined.includes('HON TAM')
    || combined.includes('HON MUN')
  ) {
    return { src: '/images/ports/coastal-excursion.jpg', alt: 'Hải trình vịnh đảo Nam Trung Bộ và Phú Quốc' }
  }

  // Con Dao / Open ocean coastal boutique yacht voyages
  if (
    portCode.startsWith('VNCDO')
    || combined.includes('CON DAO')
    || combined.includes('BEN DAM')
    || combined.includes('VUNG TAU')
    || shipName.includes('NAM HAI')
  ) {
    return { src: '/images/ports/con-dao-boutique-yacht.jpg', alt: 'Du thuyền nghỉ dưỡng quy mô vừa tại quần đảo Côn Đảo' }
  }

  // Ha Long / Tuan Chau / Cat Ba / Lan Ha
  if (
    portCode.startsWith('F1-HL-')
    || portCode.startsWith('VNHLG')
    || portCode.startsWith('VNCBA')
    || portCode.startsWith('VNHPH')
    || combined.includes('HA LONG')
    || combined.includes('TUAN CHAU')
    || combined.includes('CAT BA')
    || combined.includes('LAN HA')
    || combined.includes('HON GAI')
    || combined.includes('BAI TU LONG')
  ) {
    // Alternate editorial vs bay photography so multi-card Ha Long catalogs feel curated, not repetitive
    if (
      combined.includes('CAT BA')
      || combined.includes('LAN HA')
      || shipName.includes('THIEN LAM')
      || shipName.includes('HAI AU')
      || shipName.includes('DUYEN HAI')
      || title.includes('3N2D')
      || title.includes('4N3D')
      || title.includes('3 NGAY')
    ) {
      return { src: '/images/ports/ha-long-editorial.jpg', alt: 'Du thuyền nghỉ dưỡng trên vịnh Hạ Long – Lan Hạ' }
    }
    return { src: '/images/ports/ha-long-bay.webp', alt: 'Toàn cảnh di sản vịnh Hạ Long' }
  }

  // International regional ports if published
  if (portCode.startsWith('SGSIN') || combined.includes('SINGAPORE')) {
    return { src: '/images/ports/singapore-marina-bay.webp', alt: 'Cảng du thuyền Singapore Marina Bay' }
  }
  if (portCode.startsWith('HKHKG') || combined.includes('HONG KONG')) {
    return { src: '/images/ports/hong-kong-victoria.webp', alt: 'Cảng Victoria Hồng Kông' }
  }
  if (portCode.startsWith('KRPUS') || combined.includes('BUSAN')) {
    return { src: '/images/ports/busan-port.webp', alt: 'Cảng du thuyền Busan' }
  }
  if (portCode.startsWith('JPYOK') || combined.includes('YOKOHAMA')) {
    return { src: '/images/ports/yokohama-osanbashi.webp', alt: 'Bến cảng Yokohama Osanbashi' }
  }
  if (portCode.startsWith('JPUKB') || combined.includes('KOBE')) {
    return { src: '/images/ports/kobe-port.webp', alt: 'Cảng biển Kobe' }
  }
  if (portCode.startsWith('TWKEL') || combined.includes('KEELUNG')) {
    return { src: '/images/ports/keelung-harbour.webp', alt: 'Cảng Keelung' }
  }
  if (portCode.startsWith('MYPKG') || combined.includes('KLANG')) {
    return { src: '/images/ports/port-klang-cruise.webp', alt: 'Cảng du thuyền Port Klang' }
  }

  // Default curated OceVie ocean photography (never empty dark box)
  return { src: '/images/ports/ha-long-editorial.jpg', alt: 'Hải trình du thuyền nghỉ dưỡng OceVie' }
}

export function resolveCabinTypeImage(input: {
  code?: string | null
  name?: string | null
}): OceVieMediaAsset {
  const combined = `${normalizeMediaKey(input.code)} ${normalizeMediaKey(input.name)}`

  if (
    (combined.includes('PREMIUM') && combined.includes('SUITE'))
    || combined.includes('LEGACY')
    || combined.includes('OWNER')
    || combined.includes('GRAND')
    || combined.includes('ROYAL')
    || combined.includes('PRESIDENTIAL')
    || combined.includes('VIP')
    || combined.includes('THUONG HANG')
  ) {
    return { src: '/images/cabins/premium-suite.jpg', alt: 'Phòng Premium Suite thượng hạng toàn cảnh vịnh' }
  }

  if (
    combined.includes('SIGNATURE')
    || combined.includes('BALCONY')
    || combined.includes('BAN CONG')
    || combined.includes('TERRACE')
    || combined.includes('VERANDA')
  ) {
    return { src: '/images/cabins/balcony.jpg', alt: 'Phòng có ban công riêng ngắm biển' }
  }

  if (combined.includes('HORIZON')) {
    return { src: '/images/cabins/oceanview.jpg', alt: 'Phòng Suite hướng chân trời biển thoáng sáng' }
  }

  if (
    combined.includes('SYMPHONY')
    || combined.includes('SUITE')
    || combined.includes('EXECUTIVE')
    || combined.includes('HANG SANG')
  ) {
    return { src: '/images/cabins/suite.jpg', alt: 'Không gian phòng Suite cao cấp hướng vịnh' }
  }

  if (
    combined.includes('FAMILY') && combined.includes('TWIN')
    || combined.includes('TWIN')
    || combined.includes('2 GIUONG')
  ) {
    return { src: '/images/cabins/family-twin.jpg', alt: 'Phòng gia đình 2 giường đơn tiện nghi hướng biển' }
  }

  if (
    combined.includes('INTERIOR')
    || combined.includes('STANDARD')
    || combined.includes('NOI THAT')
    || combined.includes('TIEU CHUAN')
  ) {
    return { src: '/images/cabins/interior.jpg', alt: 'Phòng tiêu chuẩn tiện nghi ấm cúng trên du thuyền' }
  }

  if (
    combined.includes('OCEAN')
    || combined.includes('SEA')
    || combined.includes('DELUXE')
    || combined.includes('FAMILY')
    || combined.includes('HUONG BIEN')
    || combined.includes('GIA DINH')
    || combined.includes('CUA SO')
  ) {
    return { src: '/images/cabins/oceanview.jpg', alt: 'Phòng hướng biển thoáng sáng' }
  }

  return { src: '/images/cabins/interior.jpg', alt: 'Phòng tiêu chuẩn ấm cúng trên du thuyền' }
}

/**
 * Provides a concise Vietnamese description beneath English cabin-type titles (UI-07).
 * Returns null if the title is already Vietnamese or does not match a known cabin category.
 */
export function resolveCabinTypeVietnameseDescription(input: {
  code?: string | null
  name?: string | null
}): string | null {
  const rawName = (input.name ?? '').trim()
  // Skip if name already includes Vietnamese diacritics / descriptive Vietnamese words
  if (/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(rawName)) {
    return null
  }
  const combined = `${normalizeMediaKey(input.code)} ${normalizeMediaKey(input.name)}`
  if (
    (combined.includes('PREMIUM') && combined.includes('SUITE'))
    || combined.includes('LEGACY')
    || combined.includes('OWNER')
    || combined.includes('ROYAL')
    || combined.includes('PRESIDENTIAL')
  ) {
    return 'Phòng Suite thượng hạng toàn cảnh vịnh'
  }
  if (combined.includes('SIGNATURE')) {
    return 'Phòng Suite đặc trưng ban công riêng'
  }
  if (combined.includes('HORIZON')) {
    return 'Phòng Suite tầm nhìn chân trời biển'
  }
  if (combined.includes('SYMPHONY')) {
    return 'Phòng Suite cao cấp không gian rộng'
  }
  if (combined.includes('SUITE') || combined.includes('EXECUTIVE')) {
    return 'Phòng Suite rộng rãi hướng vịnh'
  }
  if (combined.includes('FAMILY') && combined.includes('TWIN')) {
    return 'Phòng gia đình 2 giường đơn'
  }
  if (combined.includes('TWIN')) {
    return 'Phòng 2 giường đơn tiện nghi'
  }
  if (combined.includes('BALCONY') || combined.includes('TERRACE') || combined.includes('VERANDA')) {
    return 'Phòng ban công riêng hướng biển'
  }
  if (combined.includes('DELUXE')) {
    return 'Phòng tiêu chuẩn cao cấp hướng biển'
  }
  if (combined.includes('OCEAN') || combined.includes('SEA')) {
    return 'Phòng cửa sổ hướng biển'
  }
  if (combined.includes('INTERIOR') || combined.includes('STANDARD')) {
    return 'Phòng tiêu chuẩn ấm cúng'
  }
  return null
}

export function resolvePackageExperienceImage(input: {
  code?: string | null
  name?: string | null
  benefitNames?: readonly (string | null | undefined)[]
}): OceVieMediaAsset {
  const combined = [
    normalizeMediaKey(input.code),
    normalizeMediaKey(input.name),
    ...(input.benefitNames ?? []).map(normalizeMediaKey),
  ].join(' ')

  if (
    combined.includes('SPA')
    || combined.includes('WELLNESS')
    || combined.includes('THU GIAN')
    || combined.includes('MASSAGE')
    || combined.includes('PREMIUM')
    || combined.includes('VIP')
    || combined.includes('TRON GOI')
    || combined.includes('ALL_IN')
  ) {
    return { src: '/images/experiences/spa-wellness.jpg', alt: 'Trải nghiệm thư giãn và chăm sóc sức khỏe trên tàu' }
  }

  if (
    combined.includes('THAM QUAN')
    || combined.includes('SHORE')
    || combined.includes('HON TAM')
    || combined.includes('HON MUN')
    || combined.includes('TI TOP')
    || combined.includes('HANG ')
    || combined.includes('CHEO KAYAK')
    || combined.includes('EXCURSION')
  ) {
    return { src: '/images/ports/coastal-excursion.jpg', alt: 'Trải nghiệm tham quan vịnh đảo trên hành trình' }
  }

  if (
    combined.includes('ENTERTAIN')
    || combined.includes('SHOW')
    || combined.includes('GIAO LUU')
    || combined.includes('GIAI TRI')
    || combined.includes('VAN HOA')
    || combined.includes('TRO CHOI')
    || combined.includes('VE TRANH')
    || combined.includes('FAMILY')
  ) {
    return { src: '/images/experiences/entertainment.jpg', alt: 'Hoạt động giải trí và giao lưu văn hóa trên tàu' }
  }

  if (
    combined.includes('DINNER')
    || combined.includes('LUNCH')
    || combined.includes('BREAKFAST')
    || combined.includes('DINING')
    || combined.includes('BUFFET')
    || combined.includes('AM THUC')
    || combined.includes('HAI SAN')
    || combined.includes('BUA TOI')
    || combined.includes('BUA TRUA')
    || combined.includes('BUA SANG')
    || combined.includes('SET TOI')
    || combined.includes('CUON NEM')
  ) {
    return { src: '/images/experiences/dining.jpg', alt: 'Trải nghiệm ẩm thực tinh tuyển trên du thuyền' }
  }

  return { src: '/images/experiences/sea-day.jpg', alt: 'Trải nghiệm hải trình nghỉ dưỡng OceVie' }
}
