/**
 * SC-FE-R1 FE-09: Clean Core P04 Public Cruise Catalog, Detail & Quote API adapter.
 * Kept strictly separate from legacy real-booking-api.ts.
 * Pure module (zero React/DOM imports) for direct Node testability.
 */

import { cleanCoreRequest } from '../../../shared/api/clean-core-client.ts'
import { CleanCoreApiError } from '../../../shared/api/clean-core-errors.ts'

export type PublicCruiseSaleState = 'NOT_OPEN' | 'NOT_YET_OPEN' | 'OPEN' | 'SUSPENDED' | 'CLOSED' | 'SOLD_OUT'

export type PublicCruiseSummary = {
  id: string
  code: string
  title: string
  shipName: string
  departureAt: string
  returnAt: string
  durationDays: number
  durationNights: number
  scopeCountry: string
  saleState: PublicCruiseSaleState
  publicDisplayEligible: boolean
  sellable: boolean
  transactionReady: boolean
  startingRoomPriceVnd: number | null
  startingPackagePriceVnd: number | null
  minimumEstimatedBookingPriceVnd: number | null
  availableCabins: number
  remainingPassengerCapacity: number
}

export type PublicCruiseStop = {
  seq: number
  portCode: string
  portName: string | null
  countryCode: string
  arrivalAt: string
  departureAt: string
}

export type PublicCruiseCabinType = {
  cabinTypeId: string
  cabinTypeCode: string
  cabinTypeName: string
  minOccupancy: number
  maxOccupancy: number
  availableCabins: number
  roomPriceVnd: number | null
}

export type PublicCruisePackage = {
  id: string
  code: string
  name: string
  unitPriceVnd: number
}

export type PublicCruiseDetail = PublicCruiseSummary & {
  stops: readonly PublicCruiseStop[]
  cabinTypes: readonly PublicCruiseCabinType[]
  packages: readonly PublicCruisePackage[]
}

export type PublicCruiseQuoteRequest = {
  packageId: string
  passengerCount: number
  cabinSelections: readonly { cabinTypeId: string; quantity: number }[]
}

export type PublicCruiseQuoteResponse = {
  cruiseId: string
  packageId: string
  passengerCount: number
  roomTotalVnd: number
  packageTotalVnd: number
  totalVnd: number
  currency: string
  expiresAt: string | null
}

export type PublicCruiseCtaState = {
  canRequestQuote: boolean
  label: string
  reason: string | null
}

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
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return fallback
}

function optNum(o: Record<string, unknown>, key: string): number | null {
  const v = o[key]
  if (v === null || v === undefined) return null
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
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
      return 'NOT_OPEN'
  }
}

export const PUBLIC_SALE_STATE_LABELS: Readonly<Record<PublicCruiseSaleState, string>> = {
  OPEN: 'Đang mở bán',
  NOT_OPEN: 'Chưa mở bán',
  NOT_YET_OPEN: 'Chưa mở bán',
  SUSPENDED: 'Tạm dừng bán',
  CLOSED: 'Đã đóng bán',
  SOLD_OUT: 'Đã hết chỗ',
}

/**
 * Separates public visibility (publicDisplayEligible) from booking/quote eligibility (sellable + transactionReady).
 * Never infers bookability merely from APPROVED status, and never blocks on inspection PENDING.
 */
export function resolvePublicCruiseCta(
  cruise: Pick<PublicCruiseSummary, 'sellable' | 'transactionReady' | 'saleState'>,
): PublicCruiseCtaState {
  if (!cruise.sellable) {
    const label = PUBLIC_SALE_STATE_LABELS[cruise.saleState] ?? 'Chưa mở đặt chỗ'
    return {
      canRequestQuote: false,
      label,
      reason: `Chuyến hiện đang ở trạng thái "${label}". Bạn vẫn có thể xem chi tiết hải trình nhưng chưa thể đặt chỗ.`,
    }
  }
  if (!cruise.transactionReady) {
    return {
      canRequestQuote: true,
      label: 'Xem báo giá (chưa sẵn sàng thanh toán)',
      reason: 'Kênh thanh toán trực tuyến tạm thời chưa sẵn sàng; bạn vẫn có thể lấy báo giá tham khảo.',
    }
  }
  return {
    canRequestQuote: true,
    label: 'Lấy báo giá & đặt chuyến',
    reason: null,
  }
}

/** Explicit public projection: never exposes internalNote or internal operational fields. */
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
    id: str(raw, 'id'),
    code: str(raw, 'code'),
    title: str(raw, 'title'),
    shipName: str(raw, 'shipName'),
    departureAt: str(raw, 'departureAt'),
    returnAt: str(raw, 'returnAt'),
    durationDays: num(raw, 'durationDays', 1),
    durationNights: num(raw, 'durationNights', 0),
    scopeCountry: str(raw, 'scopeCountry', 'VN'),
    saleState: normalizeSaleState(raw.saleState),
    publicDisplayEligible: Boolean(raw.publicDisplayEligible),
    sellable: Boolean(raw.sellable),
    transactionReady: Boolean(raw.transactionReady),
    startingRoomPriceVnd: optNum(raw, 'startingRoomPriceVnd'),
    startingPackagePriceVnd: optNum(raw, 'startingPackagePriceVnd'),
    minimumEstimatedBookingPriceVnd: optNum(raw, 'minimumEstimatedBookingPriceVnd'),
    availableCabins: num(raw, 'availableCabins', 0),
    remainingPassengerCapacity: num(raw, 'remainingPassengerCapacity', 0),
  }
}

export function decodePublicCruiseDetail(raw: unknown): PublicCruiseDetail {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu chi tiết chuyến du thuyền công khai không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_PUBLIC_CRUISE_DETAIL',
    })
  }
  const summary = decodePublicCruiseSummary(raw)
  const rawStops = Array.isArray(raw.stops) ? raw.stops : Array.isArray(raw.ports) ? raw.ports : []
  return {
    ...summary,
    stops: rawStops.filter(isRecord).map(s => ({
      seq: num(s, 'seq'),
      portCode: str(s, 'portCode'),
      portName: optStr(s, 'portName'),
      countryCode: str(s, 'countryCode', 'VN'),
      arrivalAt: str(s, 'arrivalAt'),
      departureAt: str(s, 'departureAt'),
    })),
    cabinTypes: Array.isArray(raw.cabinTypes)
      ? raw.cabinTypes.filter(isRecord).map(c => ({
          cabinTypeId: str(c, 'cabinTypeId'),
          cabinTypeCode: str(c, 'cabinTypeCode'),
          cabinTypeName: str(c, 'cabinTypeName'),
          minOccupancy: num(c, 'minOccupancy', 1),
          maxOccupancy: num(c, 'maxOccupancy', 2),
          availableCabins: num(c, 'availableCabins', 0),
          roomPriceVnd: optNum(c, 'roomPriceVnd'),
        }))
      : [],
    packages: Array.isArray(raw.packages)
      ? raw.packages.filter(isRecord).map(p => ({
          id: str(p, 'id'),
          code: str(p, 'code'),
          name: str(p, 'name'),
          unitPriceVnd: num(p, 'unitPriceVnd', 0),
        }))
      : [],
  }
}

export function listPublicCruises(params: {
  q?: string
  saleState?: PublicCruiseSaleState
  passengers?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | number | undefined> = {}
  if (params.q?.trim()) query.q = params.q.trim()
  if (params.saleState) query.saleState = params.saleState
  if (params.passengers !== undefined) query.passengers = params.passengers
  return cleanCoreRequest({
    method: 'GET',
    path: '/public/cruises',
    auth: 'public',
    query,
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodePublicCruiseSummary) : []),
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

export function requestPublicCruiseQuote(params: {
  cruiseId: string
  body: PublicCruiseQuoteRequest
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/public/cruises/${params.cruiseId}/quote`,
    auth: 'public',
    body: {
      packageId: params.body.packageId,
      passengerCount: params.body.passengerCount,
      cabinSelections: params.body.cabinSelections,
    },
    signal: params.signal,
    decode: (raw): PublicCruiseQuoteResponse => {
      if (!isRecord(raw)) {
        throw new CleanCoreApiError({
          message: 'Dữ liệu báo giá không hợp lệ.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_PUBLIC_QUOTE',
        })
      }
      return {
        cruiseId: str(raw, 'cruiseId', params.cruiseId),
        packageId: str(raw, 'packageId', params.body.packageId),
        passengerCount: num(raw, 'passengerCount', params.body.passengerCount),
        roomTotalVnd: num(raw, 'roomTotalVnd', 0),
        packageTotalVnd: num(raw, 'packageTotalVnd', 0),
        totalVnd: num(raw, 'totalVnd', 0),
        currency: str(raw, 'currency', 'VND'),
        expiresAt: optStr(raw, 'expiresAt'),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}
