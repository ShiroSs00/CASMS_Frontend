/**
 * P04 Clean Core Public Cruise Catalog, Detail, Available Cabins & Quote API adapter.
 * Verified against BE CruiseApi.java, CruiseDtos.java, BookingApi.java, BookingDtos.java @ 32eaa1f5.
 * Pure module (zero React/DOM imports) for direct Node testability.
 */

import { cleanCoreRequest } from '../../../shared/api/clean-core-client.ts'
import { CleanCoreApiError } from '../../../shared/api/clean-core-errors.ts'

export type PublicCruiseSaleState = 'NOT_OPEN' | 'NOT_YET_OPEN' | 'OPEN' | 'SUSPENDED' | 'CLOSED' | 'SOLD_OUT'

export type PublicCruiseSort =
  | 'DEPARTURE_ASC'
  | 'DEPARTURE_DESC'
  | 'PRICE_ASC'
  | 'PRICE_DESC'
  | 'DURATION_ASC'

export const PUBLIC_CRUISE_SORT_OPTIONS: readonly { value: PublicCruiseSort; label: string }[] = [
  { value: 'DEPARTURE_ASC', label: 'Khởi hành sớm nhất' },
  { value: 'DEPARTURE_DESC', label: 'Khởi hành muộn nhất' },
  { value: 'PRICE_ASC', label: 'Giá phòng từ thấp đến cao' },
  { value: 'PRICE_DESC', label: 'Giá phòng từ cao đến thấp' },
  { value: 'DURATION_ASC', label: 'Thời lượng ngắn nhất' },
]

export const PUBLIC_SALE_STATE_LABELS: Readonly<Record<PublicCruiseSaleState, string>> = {
  OPEN: 'Đang mở bán',
  NOT_OPEN: 'Chưa mở bán',
  NOT_YET_OPEN: 'Sắp mở bán',
  SUSPENDED: 'Tạm dừng bán',
  CLOSED: 'Đã đóng bán',
  SOLD_OUT: 'Đã hết chỗ',
}

export type PublicCruiseAvailabilityBadge = {
  label: string
  tone: 'success' | 'info' | 'warning' | 'neutral'
  canRequestQuote: boolean
  canProceedBooking: boolean
  reason: string | null
}

export const BENEFIT_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  ONBOARD_SERVICE: 'Dịch vụ trên tàu',
  ONBOARD_ACTIVITY: 'Hoạt động trên tàu',
  SHORE_ACTIVITY: 'Hoạt động trên bờ',
  SHIP_INCLUDED: 'Quyền lợi chung của tàu',
}

export const COVERAGE_MODE_LABELS: Readonly<Record<string, string>> = {
  FULL_VOYAGE: 'Xuyên suốt hành trình',
  SCHEDULED_WINDOWS: 'Theo khung giờ công bố',
}

export type PublicCruiseSummary = {
  id: string
  code: string
  title: string
  departureAt: string
  returnAt: string
  saleOpenAt: string | null
  saleCloseAt: string | null
  scopeCountry: string
  maxPassengers: number
  saleState: PublicCruiseSaleState
  sellable: boolean
  transactionReady: boolean
  startingRoomPriceVnd: number | null
  durationDays: number
  originPortCode: string | null
  originPortName: string | null
  shipName: string
  availableCabins: number
  remainingPassengerCapacity: number
  startingPackagePriceVnd: number | null
  minimumEstimatedBookingPriceVnd: number | null
  publicDisplayEligible: boolean
}

export type PublicShipSummary = {
  shipId: string
  code: string
  name: string
  operatingCapacity: number
}

export type PublicProgramWindow = {
  windowId: string
  seq: number
  cruisePortId: string | null
  startsAt: string
  endsAt: string
  capacity: number
}

export type PublicBenefitItem = {
  cruiseOfferingId: string
  benefitCategory: string
  name: string
  description: string | null
  locationSummary: string | null
  coverageMode: string | null
  usageConditions: string | null
  scheduledWindows: readonly PublicProgramWindow[]
}

export type PublicRegulationView = {
  code: string
  version: number
  scopeKind: string
  title: string
  body: string
}

export type PublicPortCall = {
  seq: number
  portCode: string
  portName: string | null
  countryCode: string
  arrivalAt: string | null
  departureAt: string | null
  earliestDisembarkAt: string | null
  allAboardDeadlineAt: string | null
}

export type PublicCabinType = {
  cabinTypeId: string
  code: string
  name: string
  minOccupancy: number
  maxOccupancy: number
  availableCabins: number
  roomPriceVnd: number | null
}

export type PublicPackage = {
  packageId: string
  code: string
  name: string
  unitPriceVnd: number
  benefits: readonly PublicBenefitItem[] | null
}

export type PublicCruiseDetail = {
  id: string
  code: string
  title: string
  departureAt: string
  returnAt: string
  saleOpenAt: string | null
  saleCloseAt: string | null
  scopeCountry: string
  maxPassengers: number
  saleState: PublicCruiseSaleState
  sellable: boolean
  transactionReady: boolean
  itinerary: readonly PublicPortCall[]
  cabinTypes: readonly PublicCabinType[]
  packages: readonly PublicPackage[]
  durationDays: number
  shipSummary: PublicShipSummary | null
  remainingPassengerCapacity: number
  shipIncludedBenefits: readonly PublicBenefitItem[]
  regulations: readonly PublicRegulationView[]
  publicDisplayEligible: boolean
}

export type PublicAvailableCabin = {
  cruiseCabinId: string
  cabinTypeId: string
  cabinTypeCode: string
  cabinTypeName: string
  cabinCode: string
  minOccupancy: number
  maxOccupancy: number
  approvedRoomPriceVnd: number
  available: boolean
  deckCode?: string | null
  deckName?: string | null
}

export type PublicAvailableCabinsResponse = {
  cruiseId: string
  saleState: PublicCruiseSaleState
  sellable: boolean
  transactionReady: boolean
  remainingPassengerCapacity: number
  eligibilityNote: string | null
  cabins: readonly PublicAvailableCabin[]
}

export type PublicCruiseQuoteRoomInput = {
  cruiseCabinId: string
  passengerCount: number
}

export type PublicCruiseQuoteRequest = {
  servicePackageId: string
  rooms: readonly PublicCruiseQuoteRoomInput[]
}

export type PublicCruiseQuoteRoomLine = {
  cruiseCabinId: string
  cabinTypeId: string
  cabinCode: string
  cabinTypeName: string
  minOccupancy: number
  maxOccupancy: number
  passengerCount: number
  roomPriceVnd: number
}

export type PublicCruiseQuoteResponse = {
  cruiseId: string
  servicePackageId: string
  packageCode: string
  packageName: string
  passengerCount: number
  roomTotalVnd: number
  packageUnitPriceVnd: number
  packageTotalVnd: number
  totalAmountVnd: number
  currency: string
  sellable: boolean
  transactionReady: boolean
  rooms: readonly PublicCruiseQuoteRoomLine[]
}

export type PublicCruiseCtaState = {
  canRequestQuote: boolean
  canProceedBooking: boolean
  label: string
  reason: string | null
}

export type PublicCruiseListParams = {
  q?: string
  departureFrom?: string
  departureTo?: string
  minDays?: number
  maxDays?: number
  originPortCode?: string
  destinationPortCode?: string
  country?: string
  minPriceVnd?: number
  maxPriceVnd?: number
  saleState?: PublicCruiseSaleState
  passengers?: number
  sort?: PublicCruiseSort
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const VALID_SORTS = new Set<string>(['DEPARTURE_ASC', 'DEPARTURE_DESC', 'PRICE_ASC', 'PRICE_DESC', 'DURATION_ASC'])

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function str(o: Record<string, unknown>, key: string, fallback = ''): string {
  const v = o[key]
  return typeof v === 'string' ? v : fallback
}

function optStr(o: Record<string, unknown>, key: string): string | null {
  const v = o[key]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

function num(o: Record<string, unknown>, key: string, fallback = 0): number {
  const v = o[key]
  if (typeof v === 'number' && Number.isFinite(v)) return v
  return fallback
}

function optNum(o: Record<string, unknown>, key: string): number | null {
  const v = o[key]
  if (v === null || v === undefined) return null
  if (typeof v === 'number' && Number.isFinite(v)) return v
  return null
}

function requireStrictBoolean(o: Record<string, unknown>, key: string, errorCode: string): boolean {
  const v = o[key]
  if (typeof v !== 'boolean') {
    throw new CleanCoreApiError({
      message: 'Dữ liệu trạng thái mở bán từ máy chủ không hợp lệ. Vui lòng tải lại.',
      status: 502,
      kind: 'malformed',
      code: errorCode,
    })
  }
  return v
}

function requireNonNegativeSafeInt(o: Record<string, unknown>, key: string, errorCode: string): number {
  const v = o[key]
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu giá hoặc số lượng từ máy chủ không hợp lệ. Vui lòng tải lại.',
      status: 502,
      kind: 'malformed',
      code: errorCode,
    })
  }
  return v
}

function requireUuid(o: Record<string, unknown>, key: string, errorCode: string): string {
  const v = o[key]
  if (typeof v !== 'string' || !STRICT_UUID.test(v)) {
    throw new CleanCoreApiError({
      message: 'Mã định danh dữ liệu từ máy chủ không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: errorCode,
    })
  }
  return v
}

function normalizeSaleState(raw: unknown): PublicCruiseSaleState {
  switch (raw) {
    case 'OPEN':
    case 'NOT_OPEN':
    case 'NOT_YET_OPEN':
    case 'SUSPENDED':
    case 'CLOSED':
    case 'SOLD_OUT':
      return raw
    default:
      throw new CleanCoreApiError({
        message: 'Trạng thái mở bán chuyến du thuyền từ máy chủ không hợp lệ.',
        status: 502,
        kind: 'malformed',
        code: 'INVALID_SALE_STATE',
      })
  }
}

function decodeProgramWindow(raw: unknown): PublicProgramWindow | null {
  if (!isRecord(raw)) return null
  return {
    windowId: str(raw, 'windowId'),
    seq: num(raw, 'seq', 0),
    cruisePortId: optStr(raw, 'cruisePortId'),
    startsAt: str(raw, 'startsAt'),
    endsAt: str(raw, 'endsAt'),
    capacity: num(raw, 'capacity', 0),
  }
}

function decodeBenefitItem(raw: unknown): PublicBenefitItem | null {
  if (!isRecord(raw)) return null
  const windows = Array.isArray(raw.scheduledWindows)
    ? raw.scheduledWindows.map(decodeProgramWindow).filter((w): w is PublicProgramWindow => w !== null)
    : []
  return {
    cruiseOfferingId: str(raw, 'cruiseOfferingId'),
    benefitCategory: str(raw, 'benefitCategory'),
    name: str(raw, 'name'),
    description: optStr(raw, 'description'),
    locationSummary: optStr(raw, 'locationSummary'),
    coverageMode: optStr(raw, 'coverageMode'),
    usageConditions: optStr(raw, 'usageConditions'),
    scheduledWindows: windows,
  }
}

function decodeRegulation(raw: unknown): PublicRegulationView | null {
  if (!isRecord(raw)) return null
  return {
    code: str(raw, 'code'),
    version: num(raw, 'version', 1),
    scopeKind: str(raw, 'scopeKind'),
    title: str(raw, 'title'),
    body: str(raw, 'body'),
  }
}

/**
 * Single customer-facing availability & CTA presenter answering "Tôi đặt được ngay không?" (R1-02).
 * Never labels a transactionReady=false cruise as "Đang mở bán".
 */
export function resolvePublicCruiseAvailabilityView(cruise: {
  publicDisplayEligible?: unknown
  sellable?: unknown
  transactionReady?: unknown
  saleState?: PublicCruiseSaleState
}): PublicCruiseAvailabilityBadge {
  if (
    typeof cruise.sellable !== 'boolean'
    || typeof cruise.transactionReady !== 'boolean'
    || (cruise.publicDisplayEligible !== undefined && typeof cruise.publicDisplayEligible !== 'boolean')
  ) {
    return {
      label: 'Chưa xác định khả năng đặt chỗ',
      tone: 'warning',
      canRequestQuote: false,
      canProceedBooking: false,
      reason: 'Thông tin trạng thái mở bán chưa đầy đủ. Vui lòng tải lại trang trước khi tiếp tục.',
    }
  }
  if (cruise.publicDisplayEligible === false) {
    return {
      label: 'Không khả dụng',
      tone: 'neutral',
      canRequestQuote: false,
      canProceedBooking: false,
      reason: 'Chuyến này hiện không còn hiển thị công khai.',
    }
  }
  if (!cruise.sellable) {
    const label = (cruise.saleState && PUBLIC_SALE_STATE_LABELS[cruise.saleState]) || 'Chưa mở bán'
    return {
      label,
      tone: cruise.saleState === 'NOT_YET_OPEN' || cruise.saleState === 'NOT_OPEN' ? 'warning' : 'neutral',
      canRequestQuote: false,
      canProceedBooking: false,
      reason: `Chuyến hiện ở trạng thái "${label}". Bạn có thể xem lịch trình công khai nhưng chưa thể xem báo giá hay giữ chỗ.`,
    }
  }
  if (!cruise.transactionReady) {
    return {
      label: 'Chỉ xem giá · Chưa nhận đặt chỗ',
      tone: 'info',
      canRequestQuote: true,
      canProceedBooking: false,
      reason: 'Bạn có thể chọn thử gói, phòng và xem báo giá. Chuyến này hiện chưa nhận đặt chỗ.',
    }
  }
  return {
    label: 'Đang mở bán',
    tone: 'success',
    canRequestQuote: true,
    canProceedBooking: true,
    reason: null,
  }
}

/**
 * Resolves customer-facing CTA capabilities from verified boolean flags.
 * Delegates to resolvePublicCruiseAvailabilityView for full consistency across list, detail & checkout.
 */
export function resolvePublicCruiseCta(
  cruise: Pick<PublicCruiseSummary, 'sellable' | 'transactionReady' | 'saleState'>,
): PublicCruiseCtaState {
  const view = resolvePublicCruiseAvailabilityView(cruise)
  return {
    canRequestQuote: view.canRequestQuote,
    canProceedBooking: view.canProceedBooking,
    label: view.canRequestQuote ? 'Xem báo giá' : view.label,
    reason: view.reason,
  }
}

/** Explicit public catalog projection: never leaks internalNote or internal operational fields. */
export function decodePublicCruiseSummary(raw: unknown): PublicCruiseSummary {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu chuyến du thuyền công khai không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_PUBLIC_CRUISE',
    })
  }
  return {
    id: requireUuid(raw, 'id', 'INVALID_PUBLIC_CRUISE_ID'),
    code: str(raw, 'code'),
    title: str(raw, 'title'),
    departureAt: str(raw, 'departureAt'),
    returnAt: str(raw, 'returnAt'),
    saleOpenAt: optStr(raw, 'saleOpenAt'),
    saleCloseAt: optStr(raw, 'saleCloseAt'),
    scopeCountry: str(raw, 'scopeCountry', 'VN'),
    maxPassengers: num(raw, 'maxPassengers', 0),
    saleState: normalizeSaleState(raw.saleState),
    sellable: requireStrictBoolean(raw, 'sellable', 'INVALID_SELLABLE_FLAG'),
    transactionReady: requireStrictBoolean(raw, 'transactionReady', 'INVALID_TRANSACTION_READY_FLAG'),
    startingRoomPriceVnd: optNum(raw, 'startingRoomPriceVnd'),
    durationDays: num(raw, 'durationDays', 1),
    originPortCode: optStr(raw, 'originPortCode'),
    originPortName: optStr(raw, 'originPortName'),
    shipName: str(raw, 'shipName'),
    availableCabins: num(raw, 'availableCabins', 0),
    remainingPassengerCapacity: num(raw, 'remainingPassengerCapacity', 0),
    startingPackagePriceVnd: optNum(raw, 'startingPackagePriceVnd'),
    minimumEstimatedBookingPriceVnd: optNum(raw, 'minimumEstimatedBookingPriceVnd'),
    publicDisplayEligible: requireStrictBoolean(raw, 'publicDisplayEligible', 'INVALID_DISPLAY_ELIGIBLE_FLAG'),
  }
}

/** Explicit public detail decoder: independent of PublicCruiseSummary. */
export function decodePublicCruiseDetail(raw: unknown): PublicCruiseDetail {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu chi tiết chuyến du thuyền công khai không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_PUBLIC_CRUISE_DETAIL',
    })
  }
  const shipSummaryRaw = raw.shipSummary
  let shipSummary: PublicShipSummary | null = null
  if (isRecord(shipSummaryRaw)) {
    shipSummary = {
      shipId: str(shipSummaryRaw, 'shipId'),
      code: str(shipSummaryRaw, 'code'),
      name: str(shipSummaryRaw, 'name'),
      operatingCapacity: num(shipSummaryRaw, 'operatingCapacity', 0),
    }
  }

  const itinerary: PublicPortCall[] = Array.isArray(raw.itinerary)
    ? raw.itinerary.filter(isRecord).map(s => ({
        seq: num(s, 'seq', 0),
        portCode: str(s, 'portCode'),
        portName: optStr(s, 'portName'),
        countryCode: str(s, 'countryCode', 'VN'),
        arrivalAt: optStr(s, 'arrivalAt'),
        departureAt: optStr(s, 'departureAt'),
        earliestDisembarkAt: optStr(s, 'earliestDisembarkAt'),
        allAboardDeadlineAt: optStr(s, 'allAboardDeadlineAt'),
      }))
    : []

  const cabinTypes: PublicCabinType[] = Array.isArray(raw.cabinTypes)
    ? raw.cabinTypes.filter(isRecord).map(c => ({
        cabinTypeId: str(c, 'cabinTypeId'),
        code: str(c, 'code'),
        name: str(c, 'name'),
        minOccupancy: num(c, 'minOccupancy', 1),
        maxOccupancy: num(c, 'maxOccupancy', 2),
        availableCabins: num(c, 'availableCabins', 0),
        roomPriceVnd: optNum(c, 'roomPriceVnd'),
      }))
    : []

  const packages: PublicPackage[] = Array.isArray(raw.packages)
    ? raw.packages.filter(isRecord).map(p => ({
        packageId: str(p, 'packageId'),
        code: str(p, 'code'),
        name: str(p, 'name'),
        unitPriceVnd: num(p, 'unitPriceVnd', 0),
        benefits: Array.isArray(p.benefits)
          ? p.benefits.map(decodeBenefitItem).filter((b): b is PublicBenefitItem => b !== null)
          : null,
      }))
    : []

  const shipIncludedBenefits: PublicBenefitItem[] = Array.isArray(raw.shipIncludedBenefits)
    ? raw.shipIncludedBenefits.map(decodeBenefitItem).filter((b): b is PublicBenefitItem => b !== null)
    : []

  const regulations: PublicRegulationView[] = Array.isArray(raw.regulations)
    ? raw.regulations.map(decodeRegulation).filter((r): r is PublicRegulationView => r !== null)
    : []

  return {
    id: requireUuid(raw, 'id', 'INVALID_PUBLIC_CRUISE_ID'),
    code: str(raw, 'code'),
    title: str(raw, 'title'),
    departureAt: str(raw, 'departureAt'),
    returnAt: str(raw, 'returnAt'),
    saleOpenAt: optStr(raw, 'saleOpenAt'),
    saleCloseAt: optStr(raw, 'saleCloseAt'),
    scopeCountry: str(raw, 'scopeCountry', 'VN'),
    maxPassengers: num(raw, 'maxPassengers', 0),
    saleState: normalizeSaleState(raw.saleState),
    sellable: requireStrictBoolean(raw, 'sellable', 'INVALID_SELLABLE_FLAG'),
    transactionReady: requireStrictBoolean(raw, 'transactionReady', 'INVALID_TRANSACTION_READY_FLAG'),
    itinerary,
    cabinTypes,
    packages,
    durationDays: num(raw, 'durationDays', 1),
    shipSummary,
    remainingPassengerCapacity: num(raw, 'remainingPassengerCapacity', 0),
    shipIncludedBenefits,
    regulations,
    publicDisplayEligible: requireStrictBoolean(raw, 'publicDisplayEligible', 'INVALID_DISPLAY_ELIGIBLE_FLAG'),
  }
}

export function decodePublicAvailableCabins(raw: unknown, expectedCruiseId: string): PublicAvailableCabinsResponse {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu danh sách cabin trống không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_AVAILABLE_CABINS',
    })
  }
  const cruiseId = requireUuid(raw, 'cruiseId', 'INVALID_AVAILABLE_CABINS_CRUISE_ID')
  if (cruiseId.toLowerCase() !== expectedCruiseId.toLowerCase()) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu cabin trả về không khớp với chuyến đang xem.',
      status: 502,
      kind: 'malformed',
      code: 'MISMATCHED_CRUISE_ID',
    })
  }
  const cabins: PublicAvailableCabin[] = Array.isArray(raw.cabins)
    ? raw.cabins.filter(isRecord).map(c => ({
        cruiseCabinId: requireUuid(c, 'cruiseCabinId', 'INVALID_CRUISE_CABIN_ID'),
        cabinTypeId: requireUuid(c, 'cabinTypeId', 'INVALID_CABIN_TYPE_ID'),
        cabinTypeCode: str(c, 'cabinTypeCode'),
        cabinTypeName: str(c, 'cabinTypeName'),
        cabinCode: str(c, 'cabinCode'),
        minOccupancy: requireNonNegativeSafeInt(c, 'minOccupancy', 'INVALID_CABIN_OCCUPANCY'),
        maxOccupancy: requireNonNegativeSafeInt(c, 'maxOccupancy', 'INVALID_CABIN_OCCUPANCY'),
        approvedRoomPriceVnd: requireNonNegativeSafeInt(c, 'approvedRoomPriceVnd', 'INVALID_CABIN_PRICE'),
        available: requireStrictBoolean(c, 'available', 'INVALID_CABIN_AVAILABLE_FLAG'),
        deckCode: optStr(c, 'deckCode'),
        deckName: optStr(c, 'deckName'),
      }))
    : []

  return {
    cruiseId,
    saleState: normalizeSaleState(raw.saleState),
    sellable: requireStrictBoolean(raw, 'sellable', 'INVALID_SELLABLE_FLAG'),
    transactionReady: requireStrictBoolean(raw, 'transactionReady', 'INVALID_TRANSACTION_READY_FLAG'),
    remainingPassengerCapacity: num(raw, 'remainingPassengerCapacity', 0),
    eligibilityNote: optStr(raw, 'eligibilityNote'),
    cabins,
  }
}

export function decodePublicCruiseQuote(
  raw: unknown,
  expectedCruiseId: string,
  expectedServicePackageId: string,
): PublicCruiseQuoteResponse {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu báo giá từ máy chủ không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_PUBLIC_QUOTE',
    })
  }
  const cruiseId = requireUuid(raw, 'cruiseId', 'INVALID_QUOTE_CRUISE_ID')
  const servicePackageId = requireUuid(raw, 'servicePackageId', 'INVALID_QUOTE_PACKAGE_ID')
  if (cruiseId.toLowerCase() !== expectedCruiseId.toLowerCase() || servicePackageId.toLowerCase() !== expectedServicePackageId.toLowerCase()) {
    throw new CleanCoreApiError({
      message: 'Báo giá nhận được không khớp với chuyến hoặc gói dịch vụ đã chọn.',
      status: 502,
      kind: 'malformed',
      code: 'MISMATCHED_QUOTE_RESPONSE',
    })
  }
  const passengerCount = requireNonNegativeSafeInt(raw, 'passengerCount', 'INVALID_QUOTE_PASSENGER_COUNT')
  if (passengerCount < 1) {
    throw new CleanCoreApiError({
      message: 'Số lượng hành khách trong báo giá không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_QUOTE_PASSENGER_COUNT',
    })
  }
  const roomTotalVnd = requireNonNegativeSafeInt(raw, 'roomTotalVnd', 'INVALID_QUOTE_ROOM_TOTAL')
  const packageUnitPriceVnd = requireNonNegativeSafeInt(raw, 'packageUnitPriceVnd', 'INVALID_QUOTE_PACKAGE_UNIT')
  const packageTotalVnd = requireNonNegativeSafeInt(raw, 'packageTotalVnd', 'INVALID_QUOTE_PACKAGE_TOTAL')
  const totalAmountVnd = requireNonNegativeSafeInt(raw, 'totalAmountVnd', 'INVALID_QUOTE_TOTAL_AMOUNT')
  const sellable = requireStrictBoolean(raw, 'sellable', 'INVALID_QUOTE_SELLABLE')
  const transactionReady = requireStrictBoolean(raw, 'transactionReady', 'INVALID_QUOTE_TX_READY')

  if (!Array.isArray(raw.rooms) || raw.rooms.length === 0) {
    throw new CleanCoreApiError({
      message: 'Báo giá thiếu danh sách phòng chi tiết.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_QUOTE_ROOMS',
    })
  }

  const rooms: PublicCruiseQuoteRoomLine[] = raw.rooms.map(item => {
    if (!isRecord(item)) {
      throw new CleanCoreApiError({
        message: 'Dòng phòng trong báo giá không hợp lệ.',
        status: 502,
        kind: 'malformed',
        code: 'INVALID_QUOTE_ROOM_LINE',
      })
    }
    return {
      cruiseCabinId: requireUuid(item, 'cruiseCabinId', 'INVALID_QUOTE_CABIN_ID'),
      cabinTypeId: requireUuid(item, 'cabinTypeId', 'INVALID_QUOTE_CABIN_TYPE_ID'),
      cabinCode: str(item, 'cabinCode'),
      cabinTypeName: str(item, 'cabinTypeName'),
      minOccupancy: requireNonNegativeSafeInt(item, 'minOccupancy', 'INVALID_QUOTE_OCCUPANCY'),
      maxOccupancy: requireNonNegativeSafeInt(item, 'maxOccupancy', 'INVALID_QUOTE_OCCUPANCY'),
      passengerCount: requireNonNegativeSafeInt(item, 'passengerCount', 'INVALID_QUOTE_ROOM_PAX'),
      roomPriceVnd: requireNonNegativeSafeInt(item, 'roomPriceVnd', 'INVALID_QUOTE_ROOM_PRICE'),
    }
  })

  const rawCurrency = typeof raw.currency === 'string' ? raw.currency.trim().toUpperCase() : ''
  if (rawCurrency !== 'VND') {
    throw new CleanCoreApiError({
      message: 'Đơn vị tiền tệ báo giá không được hỗ trợ hoặc thiếu thông tin. Vui lòng thử lại.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_QUOTE_CURRENCY',
    })
  }

  return {
    cruiseId,
    servicePackageId,
    packageCode: str(raw, 'packageCode'),
    packageName: str(raw, 'packageName'),
    passengerCount,
    roomTotalVnd,
    packageUnitPriceVnd,
    packageTotalVnd,
    totalAmountVnd,
    currency: rawCurrency,
    sellable,
    transactionReady,
    rooms,
  }
}

export type PublicCruiseFilterErrors = {
  departureFrom?: string
  departureTo?: string
  departureRange?: string
  daysRange?: string
  priceRange?: string
  passengers?: string
}

function isSentinelOrInvalidFilterDate(raw: string | undefined): boolean {
  if (!raw) return false
  const trimmed = raw.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('INVALID:') || trimmed.startsWith('PARTIAL:')) return true
  return !ISO_DATE.test(trimmed)
}

export function validatePublicCruiseFilters(params: {
  departureFrom?: string
  departureTo?: string
  minDays?: number
  maxDays?: number
  minPriceVnd?: number
  maxPriceVnd?: number
  passengers?: number
}): PublicCruiseFilterErrors {
  const errors: PublicCruiseFilterErrors = {}
  if (isSentinelOrInvalidFilterDate(params.departureFrom)) {
    errors.departureFrom = 'Ngày khởi hành từ chưa hợp lệ (định dạng dd/MM/yyyy).'
  }
  if (isSentinelOrInvalidFilterDate(params.departureTo)) {
    errors.departureTo = 'Ngày khởi hành đến chưa hợp lệ (định dạng dd/MM/yyyy).'
  }
  if (params.departureFrom && params.departureTo && ISO_DATE.test(params.departureFrom) && ISO_DATE.test(params.departureTo)) {
    if (params.departureFrom > params.departureTo) {
      errors.departureRange = 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.'
    }
  }
  if (
    (params.minDays !== undefined && (!Number.isInteger(params.minDays) || params.minDays < 1))
    || (params.maxDays !== undefined && (!Number.isInteger(params.maxDays) || params.maxDays < 1))
  ) {
    errors.daysRange = 'Số ngày phải là số nguyên dương (từ 1 trở lên).'
  } else if (params.minDays !== undefined && params.maxDays !== undefined && params.minDays > params.maxDays) {
    errors.daysRange = 'Số ngày tối thiểu không được lớn hơn số ngày tối đa.'
  }
  if (
    (params.minPriceVnd !== undefined && (!Number.isFinite(params.minPriceVnd) || params.minPriceVnd < 0))
    || (params.maxPriceVnd !== undefined && (!Number.isFinite(params.maxPriceVnd) || params.maxPriceVnd < 0))
  ) {
    errors.priceRange = 'Giá phòng phải lớn hơn hoặc bằng 0.'
  } else if (params.minPriceVnd !== undefined && params.maxPriceVnd !== undefined && params.minPriceVnd > params.maxPriceVnd) {
    errors.priceRange = 'Giá phòng tối thiểu không được lớn hơn giá tối đa.'
  }
  if (params.passengers !== undefined && (!Number.isInteger(params.passengers) || params.passengers < 1)) {
    errors.passengers = 'Số hành khách phải là số nguyên dương (từ 1 trở lên).'
  }
  return errors
}

export function listPublicCruises(params: PublicCruiseListParams = {}) {
  const query: Record<string, string | number | undefined> = {}
  if (params.q?.trim()) query.q = params.q.trim()
  if (params.departureFrom && ISO_DATE.test(params.departureFrom)) query.departureFrom = params.departureFrom
  if (params.departureTo && ISO_DATE.test(params.departureTo)) query.departureTo = params.departureTo
  if (params.minDays !== undefined && Number.isInteger(params.minDays) && params.minDays >= 1) query.minDays = params.minDays
  if (params.maxDays !== undefined && Number.isInteger(params.maxDays) && params.maxDays >= 1) query.maxDays = params.maxDays
  if (params.originPortCode?.trim()) query.originPortCode = params.originPortCode.trim()
  if (params.destinationPortCode?.trim()) query.destinationPortCode = params.destinationPortCode.trim()
  if (params.country?.trim()) query.country = params.country.trim().toUpperCase()
  if (params.minPriceVnd !== undefined && Number.isFinite(params.minPriceVnd) && params.minPriceVnd >= 0) {
    query.minPriceVnd = Math.round(params.minPriceVnd)
  }
  if (params.maxPriceVnd !== undefined && Number.isFinite(params.maxPriceVnd) && params.maxPriceVnd >= 0) {
    query.maxPriceVnd = Math.round(params.maxPriceVnd)
  }
  if (params.saleState) query.saleState = params.saleState
  if (params.passengers !== undefined && Number.isInteger(params.passengers) && params.passengers >= 1) {
    query.passengers = params.passengers
  }
  if (params.sort && VALID_SORTS.has(params.sort)) query.sort = params.sort
  if (params.page !== undefined && Number.isInteger(params.page) && params.page >= 0) query.page = params.page
  if (params.size !== undefined && Number.isInteger(params.size) && params.size >= 1 && params.size <= 100) {
    query.size = params.size
  }

  return cleanCoreRequest({
    method: 'GET',
    path: '/public/cruises',
    auth: 'public',
    query,
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) {
        throw new CleanCoreApiError({
          message: 'Danh sách chuyến du thuyền trả về không đúng định dạng.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_PUBLIC_CRUISE_LIST',
        })
      }
      return raw.map(decodePublicCruiseSummary)
    },
    fetchImpl: params.fetchImpl,
  })
}

export function getPublicCruiseDetail(params: {
  cruiseId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/public/cruises/${params.cruiseId}`,
    auth: 'public',
    signal: params.signal,
    decode: decodePublicCruiseDetail,
    fetchImpl: params.fetchImpl,
  })
}

export function getPublicCruiseAvailableCabins(params: {
  cruiseId: string
  cabinTypeId?: string
  requestedOccupancy?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const query: Record<string, string | number | undefined> = {}
  if (params.cabinTypeId && STRICT_UUID.test(params.cabinTypeId)) {
    query.cabinTypeId = params.cabinTypeId
  }
  if (params.requestedOccupancy !== undefined && Number.isInteger(params.requestedOccupancy) && params.requestedOccupancy >= 1) {
    query.requestedOccupancy = params.requestedOccupancy
  }
  return cleanCoreRequest({
    method: 'GET',
    path: `/public/cruises/${params.cruiseId}/available-cabins`,
    auth: 'public',
    query,
    signal: params.signal,
    decode: raw => decodePublicAvailableCabins(raw, params.cruiseId),
    fetchImpl: params.fetchImpl,
  })
}

/**
 * Exact BE QuoteRequest contract:
 * POST /api/public/cruises/{cruiseId}/quote
 * Body: { servicePackageId, rooms: [{ cruiseCabinId, passengerCount }] }
 * Never sends legacy packageId / passengerCount / cabinSelections shape.
 */
export async function requestPublicCruiseQuote(params: {
  cruiseId: string
  body: PublicCruiseQuoteRequest
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  if (!STRICT_UUID.test(params.body.servicePackageId)) {
    return Promise.reject(
      new CleanCoreApiError({
        message: 'Gói dịch vụ không hợp lệ.',
        status: 400,
        kind: 'config',
        code: 'INVALID_SERVICE_PACKAGE_ID',
      }),
    )
  }
  if (!Array.isArray(params.body.rooms) || params.body.rooms.length === 0) {
    return Promise.reject(
      new CleanCoreApiError({
        message: 'Vui lòng chọn ít nhất một phòng trước khi lấy báo giá.',
        status: 400,
        kind: 'config',
        code: 'EMPTY_QUOTE_ROOMS',
      }),
    )
  }
  const seen = new Set<string>()
  const rooms = params.body.rooms.map(r => {
    const id = r.cruiseCabinId.trim()
    if (!STRICT_UUID.test(id)) {
      throw new CleanCoreApiError({
        message: 'Mã phòng không hợp lệ.',
        status: 400,
        kind: 'config',
        code: 'INVALID_CRUISE_CABIN_ID',
      })
    }
    if (seen.has(id.toLowerCase())) {
      throw new CleanCoreApiError({
        message: 'Không thể chọn trùng một phòng nhiều lần.',
        status: 400,
        kind: 'config',
        code: 'DUPLICATE_CRUISE_CABIN_ID',
      })
    }
    seen.add(id.toLowerCase())
    if (!Number.isInteger(r.passengerCount) || r.passengerCount < 1) {
      throw new CleanCoreApiError({
        message: 'Số hành khách cho mỗi phòng phải là số nguyên dương.',
        status: 400,
        kind: 'config',
        code: 'INVALID_ROOM_PASSENGER_COUNT',
      })
    }
    return {
      cruiseCabinId: id,
      passengerCount: r.passengerCount,
    }
  })

  return cleanCoreRequest({
    method: 'POST',
    path: `/public/cruises/${params.cruiseId}/quote`,
    auth: 'public',
    context: 'quote',
    body: {
      servicePackageId: params.body.servicePackageId,
      rooms,
    },
    signal: params.signal,
    decode: raw => decodePublicCruiseQuote(raw, params.cruiseId, params.body.servicePackageId),
    fetchImpl: params.fetchImpl,
  })
}
