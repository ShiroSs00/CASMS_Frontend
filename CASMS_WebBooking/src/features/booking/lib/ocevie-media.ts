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
  readonly image: OceVieMediaAsset
}

export const FEATURED_VN_DESTINATIONS: readonly FeaturedDestination[] = [
  {
    id: 'ha-long',
    name: 'Vịnh Hạ Long – Tuần Châu',
    subtitle: 'Di sản thiên nhiên · Đảo Ti Tốp & Hang Sáng Tối',
    searchQuery: 'Tuần Châu',
    image: { src: '/images/ports/ha-long-bay.webp', alt: 'Toàn cảnh di sản vịnh Hạ Long' },
  },
  {
    id: 'nha-trang',
    name: 'Vịnh Nha Trang',
    subtitle: 'Hòn Tằm · Hòn Mun · Vịnh đảo nước trong',
    searchQuery: 'Nha Trang',
    image: { src: '/images/ports/coastal-excursion.jpg', alt: 'Hải trình vịnh đảo Nha Trang' },
  },
  {
    id: 'con-dao',
    name: 'Quần đảo Côn Đảo',
    subtitle: 'Hòn Bảy Cạnh · Hòn Cau · Nghỉ dưỡng biển khơi',
    searchQuery: 'Côn Đảo',
    image: { src: '/images/experiences/sea-day.jpg', alt: 'Hải trình du thuyền Côn Đảo' },
  },
  {
    id: 'da-nang',
    name: 'Bờ biển Đà Nẵng',
    subtitle: 'Cảng Tiên Sa · Hành trình duyên hải miền Trung',
    searchQuery: 'Đà Nẵng',
    image: { src: '/images/ports/da-nang-panorama.webp', alt: 'Toàn cảnh bờ biển Đà Nẵng' },
  },
]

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

  // Nha Trang / Phu Quoc / South Central islands
  if (
    portCode.startsWith('VNNHA')
    || portCode.startsWith('VNPQC')
    || portCode.startsWith('VNCRA')
    || combined.includes('NHA TRANG')
    || combined.includes('CAM RANH')
    || combined.includes('PHU QUOC')
    || combined.includes('HON TAM')
    || combined.includes('HON MUN')
  ) {
    return { src: '/images/ports/coastal-excursion.jpg', alt: 'Hải trình vịnh đảo Nam Trung Bộ' }
  }

  // Con Dao / Open ocean sea-day voyages
  if (
    portCode.startsWith('VNCDO')
    || combined.includes('CON DAO')
    || combined.includes('BEN DAM')
    || combined.includes('VUNG TAU')
  ) {
    return { src: '/images/experiences/sea-day.jpg', alt: 'Hải trình nghỉ dưỡng Côn Đảo trên biển khơi' }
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
      || title.includes('3N2D')
      || title.includes('4N3D')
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
    combined.includes('SUITE')
    || combined.includes('ROYAL')
    || combined.includes('PRESIDENTIAL')
    || combined.includes('EXECUTIVE')
    || combined.includes('VIP')
    || combined.includes('HANG SANG')
    || combined.includes('THUONG HANG')
  ) {
    return { src: '/images/cabins/suite.jpg', alt: 'Không gian phòng Suite cao cấp hướng vịnh' }
  }

  if (
    combined.includes('BALCONY')
    || combined.includes('BAN CONG')
    || combined.includes('TERRACE')
    || combined.includes('VERANDA')
  ) {
    return { src: '/images/cabins/balcony.jpg', alt: 'Phòng có ban công riêng ngắm biển' }
  }

  if (
    combined.includes('TWIN')
    || combined.includes('INTERIOR')
    || combined.includes('STANDARD')
    || combined.includes('NOI THAT')
    || combined.includes('TIEU CHUAN')
  ) {
    return { src: '/images/cabins/interior.jpg', alt: 'Phòng giường đôi tiện nghi ấm cúng trên du thuyền' }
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
