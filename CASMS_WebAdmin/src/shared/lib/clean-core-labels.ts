/**
 * Shared pure Vietnamese label helpers for Clean Core WebAdmin.
 * Single source of truth across Role Dashboards, Fleet, and Cruise Planning Studio.
 * Zero React/DOM imports for direct Node testability.
 */

const DECK_TOKEN_VI: Readonly<Record<string, string>> = {
  MAIN: 'Boong chính',
  UPPER: 'Boong trên',
  TERRACE: 'Boong sân hiên',
  SUN: 'Boong tắm nắng',
  SUNDECK: 'Boong tắm nắng',
  SKY: 'Boong thượng',
  LOWER: 'Boong dưới',
  POOL: 'Boong hồ bơi',
  OBSERVATION: 'Boong quan sát',
  MEZZANINE: 'Boong lửng',
  SPIRIT: 'Boong Spirit',
  BRIDGE: 'Boong lái',
  PROMENADE: 'Boong dạo biển',
  LOUNGE: 'Boong sảnh',
}

const VENUE_DECK_EN_TO_VI: readonly [RegExp, string][] = [
  [/\bObservation\s+Deck\b/gi, 'Boong quan sát'],
  [/\bTerrace\s+Deck\b/gi, 'Boong sân hiên'],
  [/\bPool\s+Deck\b/gi, 'Boong hồ bơi'],
  [/\bSun\s*Deck\b/gi, 'Boong tắm nắng'],
  [/\bSky\s+Deck\b/gi, 'Boong thượng'],
  [/\bUpper\s+Deck\b/gi, 'Boong trên'],
  [/\bMain\s+Deck\b/gi, 'Boong chính'],
  [/\bLower\s+Deck\b/gi, 'Boong dưới'],
  [/\bMezzanine\s+Deck\b/gi, 'Boong lửng'],
  [/\bSpirit\s+Deck\b/gi, 'Boong Spirit'],
]

/**
 * Formats a deck display name or raw technical deck code (e.g. D01_MAIN, D04_SPIRIT,
 * BHAYA_SOUL_DECK_02_UPPER, Main Deck) into clean Vietnamese without exposing internal tokens.
 */
export function formatDeckLabelVi(deckName?: string | null, deckCode?: string | null): string | null {
  const candidates = [deckName, deckCode]
  for (const raw of candidates) {
    if (!raw) continue
    const trimmed = raw.trim()
    if (!trimmed) continue

    const upper = trimmed.toUpperCase()
    const directSuffix = DECK_TOKEN_VI[upper.replace(/_DECK$/, '')]
    if (directSuffix) return directSuffix

    // Strip internal model prefix such as BHAYA_SOUL_DECK_01_MAIN or OCV_DECK_D04_SPIRIT
    const strippedUpper = upper.replace(/^[A-Z0-9_]+_DECK_/, 'DECK_')

    const codeMatch = /^(?:D|DECK_?)0*(\d+)(?:[_-]([A-Z]+))?$/.exec(strippedUpper)
    if (codeMatch) {
      const deckNum = codeMatch[1]
      const suffix = codeMatch[2]
      if (suffix && DECK_TOKEN_VI[suffix]) return `${DECK_TOKEN_VI[suffix]} (Tầng ${deckNum})`
      return `Boong ${deckNum}`
    }

    const prefixedTokenMatch = /^DECK_([A-Z]+)$/.exec(strippedUpper)
    if (prefixedTokenMatch && DECK_TOKEN_VI[prefixedTokenMatch[1]]) {
      return DECK_TOKEN_VI[prefixedTokenMatch[1]]
    }

    let localized = trimmed
    for (const [pattern, replacement] of VENUE_DECK_EN_TO_VI) {
      localized = localized.replace(pattern, replacement)
    }
    localized = localized.replace(/\b[A-Z0-9]+(?:_[A-Z0-9]+)*_DECK_0*(\d+)(?:_([A-Z]+))?\b/g, (_m, num: string, suffix?: string) => {
      return suffix && DECK_TOKEN_VI[suffix] ? `${DECK_TOKEN_VI[suffix]} (Tầng ${num})` : `Boong ${num}`
    })
    localized = localized.replace(/\bD0*(\d+)_([A-Z]+)\b/g, (_match, num: string, suffix: string) => {
      return DECK_TOKEN_VI[suffix] ? `${DECK_TOKEN_VI[suffix]} (Tầng ${num})` : `Boong ${num}`
    })
    if (localized) return localized
  }
  return null
}

/**
 * Formats a deck code with a safe Vietnamese fallback and never duplicates the "Boong" prefix.
 */
export function formatDeckCodeOrFallback(
  deckCode: string | null | undefined,
  deckName?: string | null,
): string {
  const label = formatDeckLabelVi(deckName, deckCode)
  if (label) return label
  const trimmed = deckCode?.trim()
  if (!trimmed) return 'Chưa rõ boong'
  return /^boong\b/i.test(trimmed) ? trimmed : `Boong ${trimmed}`
}

/**
 * Canonical Vietnamese mapping for all Backend OfflineSyncService review reason codes.
 * Shared across Role Dashboards and Cruise Planning Studio.
 */
export function formatOfflineReviewReasonLabel(reasonCode: string | null | undefined): string {
  if (!reasonCode) return 'Cần đối chiếu thủ công'
  switch (reasonCode.trim().toUpperCase()) {
    case 'UPLOAD_OUTSIDE_GRACE_PERIOD':
      return 'Đồng bộ quá thời hạn cho phép sau chuyến'
    case 'FUTURE_OCCURRENCE_TIMESTAMP':
      return 'Thời điểm ghi nhận vượt quá giờ hiện tại của máy chủ'
    case 'OCCURRENCE_BEFORE_CAPTURE_AUTHORIZATION':
      return 'Thời điểm ghi nhận trước mốc mở phiên thiết bị'
    case 'OCCURRENCE_OUTSIDE_VOYAGE_WINDOW':
      return 'Thời điểm ghi nhận nằm ngoài khung vận hành chuyến'
    case 'OCCURRENCE_BEFORE_VOYAGE_START':
      return 'Thời điểm ghi nhận trước khi chuyến khởi hành'
    case 'OCCURRENCE_BEFORE_CHECKIN_WINDOW':
      return 'Thời điểm ghi nhận trước khung giờ làm thủ tục'
    case 'INVALID_PAYLOAD':
      return 'Dữ liệu bản ghi ngoại tuyến không hợp lệ'
    case 'INVALID_CREDENTIAL_OR_QR':
      return 'Mã hành khách hoặc khóa thiết bị không hợp lệ'
    case 'NOT_ENTITLED_OR_FORBIDDEN':
      return 'Hành khách không có quyền lợi hoặc vượt phạm vi thiết bị'
    case 'RESOURCE_NOT_FOUND':
      return 'Không tìm thấy hành khách, dịch vụ hoặc khung giờ tương ứng'
    case 'STATE_CONFLICT':
      return 'Xung đột trạng thái khi đồng bộ (trùng hoặc đã hủy)'
    case 'BUSINESS_RULE_VIOLATION':
      return 'Chưa đáp ứng quy tắc nghiệp vụ của chuyến đi'
    case 'DATA_INTEGRITY_CONFLICT':
      return 'Xung đột toàn vẹn dữ liệu khi đồng bộ'
    case 'VALIDATION_FAILED':
      return 'Dữ liệu không vượt qua kiểm tra hợp lệ'
    case 'STALE_SNAPSHOT':
      return 'Dữ liệu đồng bộ từ bản chụp cũ'
    case 'DUPLICATE_CONFLICT':
      return 'Trùng sự kiện cần xác minh'
    case 'ENTITLEMENT_MISMATCH':
      return 'Quyền lợi không khớp tại thời điểm đồng bộ'
    case 'WINDOW_OUT_OF_RANGE':
      return 'Thời điểm ghi nhận lệch khung giờ hoạt động'
    case 'INVALID_CREDENTIAL':
      return 'Mã hành khách hoặc phiên thiết bị cần xác minh'
    case 'CREDENTIAL_INVALID_AT_OCCURRENCE':
      return 'Khóa thiết bị POS không còn hiệu lực tại thời điểm ghi nhận'
    case 'HISTORICAL_PLACEMENT_CONFLICT':
      return 'Thiết bị POS không được bố trí tại khu vực tương ứng vào thời điểm ghi nhận'
    case 'OFFERING_NOT_IN_SNAPSHOT':
      return 'Dịch vụ không nằm trong bản chụp vận hành đã cấp cho thiết bị'
    case 'PASSENGER_NOT_IN_SNAPSHOT':
      return 'Hành khách hoặc quyền lợi dịch vụ không có trong bản chụp vận hành'
    case 'PRODUCT_NOT_IN_SNAPSHOT':
      return 'Sản phẩm/món không được bật trong thực đơn của bản chụp vận hành'
    case 'QR_REVOKED_BEFORE_OCCURRENCE':
      return 'Mã QR hành khách đã bị thu hồi trước thời điểm quét'
    default:
      return 'Cần nhân sự phụ trách đối chiếu'
  }
}

export function formatSyncOriginKindLabel(originKind: string | null | undefined): string {
  switch ((originKind ?? '').trim().toUpperCase()) {
    case 'PREPARATION_FROZEN':
      return 'Đã chốt danh sách trước khởi hành'
    case 'SESSION_REGISTERED':
      return 'Phát sinh theo phiên đồng bộ'
    case 'EXPECTED_SNAPSHOT':
    case 'SNAPSHOT':
      return 'Đã cấp bản chụp chuyến'
    case 'DISCOVERED_UPLOAD':
    case 'UPLOAD':
      return 'Phát sinh khi tải lên'
    case 'POS_APP':
    case 'POS':
      return 'Ứng dụng POS'
    case 'STAFF_APP':
    case 'MOBILE':
      return 'Ứng dụng nhân sự'
    default:
      return 'Nguồn đồng bộ chuyến'
  }
}

/**
 * Derives clean 2-letter avatar initials from a username/display name without picking
 * numeric suffix digits (e.g. "fin-01" -> "FI", "st-01" -> "ST", "minh.nguyen" -> "MN").
 */
export function deriveAccountInitials(username: string): string {
  const cleaned = username.trim()
  if (!cleaned) return 'NV'
  const words = cleaned.split(/[\s._-]+/).filter(Boolean)
  const alphaWords = words.filter(w => /^[A-Za-zÀ-ỹ]+$/.test(w))
  if (alphaWords.length >= 2) {
    return `${alphaWords[0][0]}${alphaWords[alphaWords.length - 1][0]}`.toLocaleUpperCase('vi-VN')
  }
  if (alphaWords.length === 1) {
    return alphaWords[0].slice(0, 2).toLocaleUpperCase('vi-VN')
  }
  const lettersOnly = cleaned.replace(/[^A-Za-zÀ-ỹ]/g, '')
  if (lettersOnly.length >= 2) {
    return lettersOnly.slice(0, 2).toLocaleUpperCase('vi-VN')
  }
  return cleaned.slice(0, 2).toLocaleUpperCase('vi-VN')
}

/**
 * Formats internal model cabin codes (e.g. BHAYA_SOUL_CABIN_0101, OCV_CABIN_204)
 * into clean Vietnamese room labels without exposing raw model/snake_case prefixes.
 */
export function formatModelCabinCodeVi(code: string | null | undefined): string {
  const trimmed = code?.trim()
  if (!trimmed) return '—'
  const cabinMatch = /^[A-Z0-9_]+_CABIN_0*(\d+[A-Z0-9-]*)$/i.exec(trimmed)
  if (cabinMatch) {
    return `Phòng ${cabinMatch[1]}`
  }
  const simpleCabinMatch = /^CABIN_0*(\d+[A-Z0-9-]*)$/i.exec(trimmed)
  if (simpleCabinMatch) {
    return `Phòng ${simpleCabinMatch[1]}`
  }
  return trimmed
}

/**
 * Maps internal regulation codes (e.g. CHECKIN, ONBOARD-SAFETY, SHORE-TIME) to Vietnamese category labels.
 */
export function formatRegulationCodeVi(code: string | null | undefined): string | null {
  const norm = (code ?? '').trim().toUpperCase().replace(/_/g, '-')
  if (!norm) return null
  switch (norm) {
    case 'CHECKIN':
    case 'CHECK-IN':
    case 'BOARDING':
      return 'Thủ tục lên tàu'
    case 'ONBOARD-SAFETY':
    case 'SAFETY':
    case 'MARITIME-SAFETY':
      return 'An toàn trên tàu'
    case 'SHORE-TIME':
    case 'SHORE-EXCURSION':
    case 'SHORE-RETURN':
      return 'Giờ lên xuống bờ'
    case 'BAGGAGE':
      return 'Quy định hành lý'
    case 'CANCELLATION':
    case 'REFUND':
      return 'Chính sách hủy & hoàn'
    case 'ENVIRONMENT':
      return 'Bảo vệ môi trường vịnh'
    default:
      return null
  }
}

/**
 * Deduplicates POS device type & model names (e.g. "Máy tính bảng" + "Máy tính bảng POS" -> "Máy tính bảng POS").
 */
export function formatPosDeviceModelVi(typeLabel: string, deviceModel?: string | null): string {
  const cleanType = typeLabel.trim()
  const cleanModel = deviceModel?.trim() ?? ''
  if (!cleanModel) return cleanType || 'Thiết bị POS'
  if (!cleanType) return cleanModel
  const normType = cleanType.toLocaleLowerCase('vi-VN')
  const normModel = cleanModel.toLocaleLowerCase('vi-VN')
  if (normModel.includes(normType)) return cleanModel
  if (normType.includes(normModel)) return cleanType
  return `${cleanType} · ${cleanModel}`
}
